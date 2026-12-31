// The bulk chemistry of habitats, ocean and atmosphere. Each pool
// represents a whole reservoir. The local swimming grid is in world.js.
// Transfers move compounds between pools by mixing, gas exchange,
// outgassing, burial and other sources and sinks.
// Chemical reactions run at their local rates, with stoichiometry
// supplied by chem.js. Populations contribute the exchange of their
// cells through biology.js.
// The planet's pools change by every transfer and reaction at once, in one implicit step (System), so that what is far faster than
// the step, as water mixing and gases crossing into the air are on the planet's clock, settles at its balance within it, and what is
// slower goes at its own pace. Transfers and reactions say how fast they move each compound as the pools stand (flow) for that.
// A pool holds each compound as a concentration, as the window's water does, and a unit of concentration is the same number of
// molecules in every pool, water or air: HOLDS of them for each unit of depth. Depth is how much water or air stands over each patch
// of the pool, against a biome's water. A transfer counts what it moves per patch of the pool it is seen from (a), so a's
// concentration changes by what moves over a's depth; where a covers only a share of b's area, b changes by that share of it.
import { IX, NF, HOLDS, RX, isEquation } from './chem.js';
import { routesEquation, solvent } from './reservoirs.js';

const NONE = new Float64Array(NF);
// Subnormal concentrations cannot retain relative precision through
// the two different volume conversions of a passive exchange. Leave
// that gradient in the original pools. No stock is rounded to zero.
const MIN_NORMAL = Number.MIN_VALUE / Number.EPSILON;
const ALL = Object.freeze(Array.from({ length: NF }, (_, i) => i));
// A reaction slows to nothing as anything it takes runs out, below about this concentration, so that no step can take more than there is
const GUARD = 1e-12;

export class Pool {
  // c: each compound's concentration, an array that others may share. o.depth: how much stands over each patch, against a biome's
  // water. o.rest: the pool as it is at rest, which rate laws can go by. o.capacity: a constant multiplier for each compound.
  // o.storage: nonlinear inventory laws, indexed by compound. o.most: the highest any
  // concentration goes. o.endless: too big for anything here to change, as rock, the mantle and space are; its c may still follow
  // the planet. o.pH, for rate laws.
  constructor(id, c = new Float64Array(NF), o = {}) {
    this.id = id; this.c = c; this.depth = o.depth ?? 1; this.rest = o.rest || NONE; this.capacity = o.capacity; this.storage = o.storage; this.most = o.most ?? Infinity;
    this.endless = !!o.endless; this.pH = o.pH ?? 7;
    this.liquid = 1;
  }
  // Depth measures the whole column. Solutes occupy its liquid part.
  // Freezing and evaporation change concentrations, never the number of
  // molecules. Ice and vapour still belong to the planet's solvent stock.
  get wetDepth() { return this.depth * this.liquid; }
  partition(fraction) {
    if (!(fraction > 0 && fraction <= 1)) throw RangeError('Liquid fraction in ' + this.id);
    if (this.liquid === fraction) return;
    const ratio = this.liquid / fraction;
    for (let i = 0; i < this.c.length; i++) writeLevel(this,i,this.level(i) * ratio);
    this.liquid = fraction;
  }
  scale(i) { return this.wetDepth * (this.capacity?.[i] ?? 1); }
  // Newton's unknown is inventory per unit capacity. Only rate laws,
  // save files and the rest of the game need the concentration.
  level(i, c = this.c[i]) {
    const law = this.storage?.[i];
    return law ? law.amount(c) : c;
  }
  change(i, start) {
    const law = this.storage?.[i];
    return law ? law.change(this.c[i], start) : this.c[i] - start;
  }
  // The total stored and the instantaneous slope differ in buffered pools.
  amount(i, c) { return this.scale(i) * this.level(i, c); }
  holds(i) { return this.scale(i) * (this.storage?.[i]?.slope(this.c[i]) ?? 1); }
  available(i) { return this.endless ? Infinity : this.amount(i); }
  space(i) { return this.endless || this.most === Infinity ? Infinity : this.amount(i, this.most) - this.amount(i); }
}

function writeLevel(pool, i, q) {
  const law = pool.storage?.[i];
  pool.c[i] = law ? law.concentration(q) : q;
}

// Post only a previously bounded leg of a transfer or reaction. The
// extent is limited once, before writing either side. A clamp here would
// silently discard overflow or let another pool receive unpaid material.
function post(pool, i, delta) {
  if (pool.endless || delta === 0) return;
  const q = pool.level(i), next = q + delta / pool.scale(i);
  if (!Number.isFinite(next) || next < -1e-12 * q) throw RangeError('Invalid posting to ' + pool.id);
  writeLevel(pool, i, Math.max(0, next));
}

// k, a rate for each compound: a number for every one, an array, or a function of the compound, read each time it runs, for rates
// that change as the planet does. A compound with no rate does not move.
function rateOf(k, i) {
  const x = (typeof k === 'function' ? k(i) : typeof k === 'number' ? k : k[i]) ?? 0;
  if (!(x >= 0 && Number.isFinite(x))) throw RangeError('Invalid transfer coefficient');
  return x;
}

export class Transfer {
  // a, b: the pools. k: how fast a evens out with b, as a share of the gap each second, seen from a. o.share: how much of b's area a
  // covers, 1 if the same. o.eq(i, v): a's concentration that is even with v in b (v if not given).
  // o.reads: pools its rates look at beside a and b. o.flux(i): a source instead, which moves this much from b into a each second,
  // per patch of a (from a into b if negative), whatever either holds. o.of: which compounds a source moves (all with a rate if not).
  constructor(id, a, b, k, o = {}) {
    this.id = id; this.a = a; this.b = b; this.k = k ?? 0; this.share = o.share ?? 1; this.eq = o.eq || null;
    if (!a || !b || 'gone' in o || !(this.share >= 0 && Number.isFinite(this.share)))
      throw TypeError('Transfers need both endpoints and a finite area ratio');
    this.flux = o.flux || null; this.of = o.of || null; this.moved = new Float64Array(NF); // what it moved into a, the last time it ran
    // Opt in only when changing concentration i cannot affect any other
    // compound's flux, including through rate, equilibrium and capacity.
    this.independent = !!o.independent;
    this.batch = o.batch;
    this.compounds = this.of ? Object.freeze(ALL.filter(i => this.of.includes(i))) : ALL;
    if (this.of && this.of.length !== this.compounds.length) throw TypeError('Invalid transfer compounds');
    this.endpoints = o.endpoints && Object.freeze(o.endpoints);
    this.outputs = this.compounds;
    // Optional list of concentrations that can affect this transfer in any
    // of its pools. Unspecified rate laws can depend on every compound.
    this.dependsOn = o.dependsOn ?? (this.independent ? this.of : null);
    this.reads = [a, b, ...(o.reads || [])]; // the pools its rates look at: o.reads, any beside its own
  }
  // Over h seconds. Returns what it moved, into a.
  run(h) {
    const { a, b, moved } = this; moved.fill(0);
    const compounds = this.compounds;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j];
      let m; // into a, per patch of a
      if (this.flux) m = this.flux(i) * h;
      else {
        const k = rateOf(this.k, i); if (!(k > 0)) continue;
        const v = b.c[i], e = this.eq ? this.eq(i, v) : v, gap = e - a.c[i]; if (gap === 0) continue;
        // as b's side moves too, how far a's equilibrium shifts for each unit a gains, so that the two even out exactly however long h is
        const s = b.endless ? 0 : slope(this.eq, i, v) * a.holds(i) * this.share / b.holds(i);
        m = gap * -Math.expm1(-k * (1 + s) * h) / (1 + s) * a.holds(i);
      }
      if (!Number.isFinite(m)) throw RangeError('Invalid transfer ' + this.id);
      if (!m) continue;
      // Zero area describes an absent habitat with zero global weight.
      if (m > 0) m = Math.min(m, a.space(i), this.share ? b.available(i) / this.share : Infinity);
      else m = -Math.min(-m, a.available(i), this.share ? b.space(i) / this.share : Infinity);
      post(a, i, m);
      post(b, i, -m * this.share);
      moved[i] = m;
    }
    return moved;
  }
  // How fast it moves each compound as the pools stand, per second: add(pool, i, amount per patch of that pool). A source that takes
  // out of a takes in proportion to what a has, against what it had as the step began (c0), so that it never takes more than there is.
  flow(add) {
    const { a, b, batch } = this;
    if (batch) batch.refresh();
    const rates = batch ? batch.coefficients : this.k, eq = batch ? batch.eq : this.eq;
    const compounds = this.compounds;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j];
      let m;
      if (this.flux) { m = this.flux(i); if (m < 0) m *= a.c0 && a.c0[i] > 0 ? Math.max(0, a.c[i]) / a.c0[i] : 0; }
      else {
        const k = rateOf(rates, i);
        if (!(k > 0)) continue;
        const gap = (eq ? eq(i, b.c[i]) : b.c[i]) - a.c[i];
        if (Math.abs(gap) < MIN_NORMAL) continue;
        m = k * gap * a.holds(i);
      }
      if (m === 0) continue;
      add(a, i, m); add(b, i, -m * this.share);
    }
  }
  // What it moved into a over a step of h, as the step ended
  record(into, h, more) { for (let i = 0; i < NF; i++) this.moved[i] = (more ? this.moved[i] : 0) + (into ? into[i] * h : 0); }
  // Positive relaxation coefficient in pool a with pool b held fixed.
  // An imposed source is independent of a's concentration.
  relaxation(i) { return this.flux ? 0 : Math.max(0, rateOf(this.k, i)); }
  // How fast it would change compound i's concentration in a, each second, with a's concentrations ca and b's cb
  pace(i, ca = this.a.c, cb = this.b.c) {
    const a = this.a;
    if (this.of && !this.of.includes(i)) return 0;
    if (this.flux) return this.flux(i) / a.holds(i);
    const k = rateOf(this.k, i); return k > 0 ? k * ((this.eq ? this.eq(i, cb[i]) : cb[i]) - ca[i]) : 0;
  }
}
// How fast an equilibrium moves with b's concentration
function slope(eq, i, v) {
  if (!eq) return 1;
  const d = Math.max(1e-9, v * 1e-4); return (eq(i, v + d) - eq(i, v)) / d;
}

export class Reaction {
  // key: the reaction, as chem.js writes it ('ch4+o2>co2+h2o'). pool: where it runs. rate(c, pool): how many times it runs each second,
  // in molecules per unit of concentration, by the instance's rate law. o.reads: other pools its rate law looks at.
  constructor(key, pool, rate, o = {}) {
    const rx = typeof key === 'string' ? RX[key] : key;
    if (!isEquation(rx)) throw TypeError('Expected a balanced equation');
    if ('excluded' in o || (o.terms ? !routesEquation(o.terms, rx) : rx.abiotic))
      throw TypeError('Expected a complete route for ' + rx.key);
    // A rate can count molecules of one species (units per balance),
    // and be expressed per patch for sources specified in global mol/yr.
    this.units = o.units ?? 1;
    this.depth = o.perPatch ? 1 : pool.depth;
    this.route = Object.freeze({ ...o.route });
    this.terms = o.terms;
    if (!(this.units > 0 && Number.isFinite(this.units))) throw RangeError('Invalid reaction units');
    // A mass-action rate already vanishes with either reactant. Applying
    // GUARD again makes trace reactants disappear quadratically.
    this.massAction = !!o.massAction;
    // One coefficient list drives concentration rows, solvent and
    // stock claims. A rate law can choose only the extent.
    const terms = this.terms;
    const included = ([i]) => !terms || terms.some(t => t.i === i && t.bulk);
    const water = side => side.find(([i]) => i === IX.h2o)?.[1] ?? 0;
    this.water = terms ? terms.find(t => t.stock === solvent)?.n ?? 0 : water(rx.pr) - water(rx.re);
    this.substrates = Object.freeze(rx.reL.filter(included));
    this.outputs = Object.freeze(this.substrates.concat(rx.prL.filter(included)).map(([i]) => i));
    // For rates with declared modifiers, include the reactants as well:
    // even a constant rate can be limited by any missing substrate.
    if (o.modifiers) this.dependsOn = [...this.substrates.map(([i]) => i), ...o.modifiers];
    this.rx = rx; this.key = rx.key; this.pool = pool; this.rate = rate;
    this.channels = Object.freeze(this.outputs.map(i => {
      const dest = this.route[i] || pool;
      const share = dest === pool ? 1 : o.share ?? 1;
      if (!(dest instanceof Pool) || dest.endless || !Number.isFinite(share) || share < 0)
        throw TypeError('Invalid reaction destination for ' + rx.key);
      return Object.freeze([i, this.of(i) / this.units * share, dest]);
    }));
    this.reads = [...new Set([pool, ...Object.values(this.route), ...(o.reads || [])])];
    this.limit = Infinity; // maximum basis units per second from finite stocks
    this.now = 0; this.ran = 0; // how many times it ran, the last step
  }
  // A routed reactant draws on the same reservoir the rate law sees.
  extent(h) {
    const p = this.pool;
    let x = this.rate(p.c, p);
    // Invalid trial rates must reach the residual, even at a stock
    // limit. Treating NaN as a zero rate can accept an unpaid product.
    if (!(x >= 0 && Number.isFinite(x))) x = NaN;
    if (!h || this.constrained) x = Math.min(x,this.limit);
    if (!this.massAction) for (const [i] of this.substrates) {
      const v = Math.max(0, (this.route[i] || p).c[i]);
      x *= v / (v + GUARD);
    }
    this.now = x / this.units;
    return x;
  }
  flow(add, trial, column, h) {
    const x = this.extent(h);
    if (x === 0) return;
    for (const [i, n, pool] of this.channels) add(pool, i, n * x * this.depth / HOLDS[i]);
  }
  // Explicit substeps of the buffered carbon cycle. Limit the whole
  // extent together, including products and solvent, if a substrate runs out.
  run(h, more = false) {
    let x = Math.min(this.rate(this.pool.c, this.pool),this.limit) * h / this.units;
    if (!(x >= 0 && Number.isFinite(x))) throw RangeError('Invalid extent for ' + this.key);
    for (const [i,n,p] of this.channels) if (n) {
      const room = n < 0 ? p.available(i) : p.space(i);
      x = Math.min(x, room * HOLDS[i] / (Math.abs(n) * this.units * this.depth));
    }
    for (const [i,n,p] of this.channels) post(p, i, n * this.units * x * this.depth / HOLDS[i]);
    this.ran = (more ? this.ran : 0) + x;
  }
  // A failed step calls record with zero elapsed time. Its last trial
  // can be non-finite and must not contaminate accepted solvent transfers.
  record(into, h, more) { this.ran = (more ? this.ran : 0) + (h ? this.now * h : 0); }
  // How fast it would change compound i's concentration in its pool, each second, with the pool's concentrations c
  pace(i, c = this.pool.c) {
    const channel = this.channels.find(([j]) => i === j);
    if (!channel) return 0;
    return channel[1] * Math.min(this.rate(c, this.pool),this.limit) * this.depth / HOLDS[i] / channel[2].holds(i);
  }
  // How much of compound i one run takes (negative) or makes
  of(i) { for (const [j, n] of this.rx.re) if (j === i) return -n; for (const [j, n] of this.rx.pr) if (j === i) return n; return 0; }
}

// One implicit step for pools and the processes between them (backward Euler): over a step h, each pool's concentrations c become those
// for which amount(c) - amount(c0) = h R(c), where c0 is what it held as the step began and R what every process moves into it each second at
// c, found by Newton's method. Trial values are provisional. PlanetSystem checks the accepted result with the corresponding
// bodies, solvent, stocks and external fluxes before committing the step.
// How each process's flow changes with each concentration is found by trying it a little different, in only the processes that read
// that pool. leaves: pools each touching only core pools, as each biome's water touches the sea and air; each is solved on its own and
// folded into the core's equations (block elimination). procs: anything with flow(add), reads (the pools its rates look at) and
// record(into, h, more), told what it moved into its first pool once the step is done (with more, added to what it moved earlier in
// the step). A step whose Newton's method gets nowhere near settling is undone and taken in two halves, and those likewise, so that
// a short transient can take much smaller steps. Bound the total work as well as the depth. Retrying identical failed
// subdivisions from unchanged pools can otherwise stall an entire simulation.
// A coarse difference can cross a change of limiting substrate.
// Try a finer local slope when the usual estimate stalls.
const FINE = 1e-11;
const PROBE_INTERVAL = 8;
// A process writes only its outputs. Reset just those entries of a row.
function clear(row, outputs) {
  if (outputs.length === NF) row.fill(0);
  else for (let t = 0; t < outputs.length; t++) row[outputs[t]] = 0;
}
const ABS_TOL = 1e-14, REL_TOL = 1e-10;
export const tolerance = (value, initial) => REL_TOL * Math.max(Math.abs(value), initial) + ABS_TOL;
// Trial concentrations must support the cubic concentration terms in
// mineral rate laws. A divergent correction can overflow those terms
// well before the concentration itself becomes infinite.
const validTrial = v => Number.isFinite(v * v * v);
const MAX_DEPTH = 40;
const UNSETTLED = 1e5; // fallback ceiling in units of the residual tolerance
// Linear mixing is stiff enough to lose the entire flux to rounding
// when computed as k times a difference of nearly equal endpoints.
// Eliminate a column at a time, with chemical and biological rates at
// the current Newton trial. The solve remains simultaneous.
class Mixing {
  constructor(system) {
    // Local gas exchange already has a restoring slope towards
    // partition equilibrium. During a feeding transient the provisional
    // dry projection can switch off all its neighbours on alternate
    // Newton passes. Keep that slope until the final funding check.
    this.partition = new Uint8Array(system.N);
    for (const { proc } of system.flows) if (proc.batch?.eq && system.at.has(proc.a))
      for (const i of proc.compounds) this.partition[system.at.get(proc.a) * NF + i] = 1;
    this.edges = [];
    this.plan = [];
    this.rates = [];
    const { order, at, nl } = system;
    const graph = order.map(() => new Map());
    const link = (k,j) => {
      if (!graph[k].has(j)) {
        const rate = new Float64Array(NF);
        this.rates.push(rate);
        graph[k].set(j, { k:j, offset:j*NF, pool:order[j], rate, gap:new Float64Array(NF) });
      }
      return graph[k].get(j);
    };
    for (const f of system.flows) {
      const p = f.proc;
      if (!(p instanceof Transfer) || p.flux || p.eq || p.batch?.eq || p.flow !== Transfer.prototype.flow ||
          (typeof p.k === 'function' && !p.batch) || p.a.storage || p.b.storage ||
          !at.has(p.a) || !at.has(p.b) || p.a === p.b) continue;
      const k = at.get(p.a), j = at.get(p.b);
      if (k < nl && j < nl) throw Error('Direct interaction between leaf pools');
      f.mix = true;
      this.edges.push({ p, into:f.destinations.get(p.a).base, out:f.destinations.get(p.b).base,
        forward:link(k,j), reverse:link(j,k), conductance:new Float64Array(NF) });
    }
    // Eliminate leaves before core rows. In a loop, eliminating a site
    // connects every pair of remaining neighbours through it. Choose the
    // lowest degree to keep this small. The graph is built only once.
    const todo = new Set(graph.keys());
    while (todo.size) {
      let k;
      for (const u of todo) {
        if (k < nl && u >= nl) break;
        if (k === undefined || graph[u].size < graph[k].size) k = u;
      }
      todo.delete(k);
      const neighbours = [...graph[k].values()];
      if (!neighbours.length) continue;
      for (const e of neighbours) {
        const j = e.k;
        e.back = graph[j].get(k);
        graph[j].delete(k);
        e.via = [];
        for (const other of neighbours) if (other !== e)
          e.via.push({ other, route:link(j,other.k) });
      }
      this.plan.push({ k, neighbours, inverse:new Float64Array(NF), empty:new Uint8Array(NF) });
    }
  }

  evaluate(system, h, only) {
    const { c0, R, H } = system;
    for (const row of this.rates) row.fill(0);
    for (const { p, forward, reverse, conductance } of this.edges) {
      p.batch?.refresh();
      const coefficients = p.batch?.coefficients ?? p.k;
      for (const i of p.compounds) {
        // Disable both legs at the same time. Keep the coupling for
        // empty pairs so a new input can mix on the very first trial.
        const peak = Math.max(p.a.c[i], p.b.c[i], c0[reverse.offset+i], c0[forward.offset+i]);
        const rate = rateOf(coefficients,i);
        const k = peak > 0 && peak < MIN_NORMAL ? 0 : rate, g = k * H[reverse.offset+i];
        conductance[i] = g;
        forward.rate[i] += k;
        reverse.rate[i] += p.share * g / H[forward.offset+i];
      }
    }
    // A = opening stock + h times all other local rates. The balance
    // with neighbours b_j is a = (A + h Σ k_j b_j) / (1 + h Σ k_j).
    // Substitute this expression in each neighbour's incoming rate.
    for (const { k, neighbours, inverse, empty } of this.plan) {
      if (only !== undefined && k !== only) continue;
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i, other = R[r] / H[r];
        let sum = 0, incoming = 0, net = 0;
        for (const e of neighbours) {
          const v = e.rate[i], b = e.pool.c[i];
          sum += v;
          incoming += v * b;
          net += v * (b - c0[r]);
        }
        // If this trial predicts a negative stock, supply nothing to
        // the remaining neighbours. Earlier substitutions stay in R.
        // Leave the deficit in this row for Newton to resolve.
        const dry = +(!(system.rapid && this.partition[r]) && c0[r] + h * (other + incoming) < 0);
        if (sum && dry !== empty[i]) system.h = undefined;
        empty[i] = dry;
        const weight = inverse[i] = 1 / (1 + h * sum);
        R[r] = dry ? R[r] + H[r] * incoming : (R[r] + H[r] * net) * weight;
        for (const e of neighbours) {
          const t = e.offset + i, b = e.pool.c[i];
          const d = e.gap[i] = dry ? b : weight * (b - c0[r] - h * other);
          R[t] -= H[t] * e.back.rate[i] * d;
          if (!dry) for (const {other,route} of e.via)
            route.rate[i] += e.back.rate[i] * (h * other.rate[i] * weight);
        }
      }
    }
    if (only !== undefined) return;
    // Recover each signed difference without subtracting the endpoints:
    // b_j − a = weight × (b_j − A + h Σ k_l (b_j − b_l)).
    for (let j = this.plan.length - 1; j >= 0; j--) {
      const { neighbours, inverse, empty } = this.plan[j];
      for (const e of neighbours) for (let i = 0; i < NF; i++) {
        if (!empty[i]) for (const {other,route} of e.via)
          e.gap[i] -= h * other.rate[i] * inverse[i] * route.gap[i];
        e.back.gap[i] = -e.gap[i];
      }
    }
    for (const { p, forward, into, out, conductance } of this.edges) for (const i of p.compounds) {
      into[i] = conductance[i] * forward.gap[i];
      out[i] = -p.share * into[i];
    }
  }

  // Scaling a row by w can hide a substantial imbalance between other
  // processes. Ask for a fresh correction if undoing that scaling puts
  // the error above tolerance and the level can still move.
  needsPolish({ F, order, c0 }) {
    for (const { k, inverse, empty } of this.plan) for (let i = 0; i < NF; i++) {
      if (empty[i] || inverse[i] === 1) continue;
      const r = k * NF + i, q = order[k].c[i];
      const rounding = Number.EPSILON * Math.max(q, c0[r]);
      if (Math.abs(F[r]) > Math.max(rounding, inverse[i] * tolerance(q, c0[r]))) return true;
    }
    return false;
  }

  // Apply the same substitutions to the derivatives of the balance.
  // The effective links depend only on the fixed transfer coefficients.
  jacobian(system,h) {
    const { J, N, nl, nc } = system, L = nl * NF;
    for (const { k, neighbours, inverse, empty } of this.plan) for (let i = 0; i < NF; i++) {
      const r = k*NF+i;
      if (empty[i]) {
        for (const e of neighbours) {
          const t = e.offset+i;
          J[system.jacobianIndex(r,t)] -= h * e.rate[i];
          J[system.jacobianIndex(t,t)] += h * e.back.rate[i];
        }
        continue;
      }
      const width = r < L ? NF + nc : N;
      const first = system.jacobianIndex(r, r < L ? k*NF : 0);
      const diagonal = r < L ? i : r;
      const w = inverse[i];
      for (let j = 0; j < width; j++) {
        const v = J[first+j];
        // A zero on the diagonal still has an identity term to remove.
        if (v === 0 && j !== diagonal) continue;
        const col = r >= L ? j : j < NF ? k*NF+j : L+j-NF;
        if (v !== +(col === r)) for (const e of neighbours)
          J[system.jacobianIndex(e.offset+i,col)] += h * e.back.rate[i] * w * (v - (col === r));
        J[first+j] = v * w;
      }
      for (const e of neighbours) {
        const t = e.offset+i, coeff = h * e.rate[i] * w;
        J[system.jacobianIndex(r,r)] += coeff;
        J[system.jacobianIndex(r,t)] -= coeff;
        J[system.jacobianIndex(t,t)] += h * e.back.rate[i] * w;
      }
    }
  }
}

export class System {
  // Only accepted transfers change the balance available to the next
  // substep. Newton's concentrations are also used by the rate laws.
  #booked;

  constructor(leaves, core, procs) {
    const order = this.order = [...leaves, ...core], at = this.at = new Map(order.map((p, k) => [p, k])), N = this.N = order.length * NF;
    if (at.size !== order.length) throw TypeError('Duplicate reservoir');
    this.populations = procs.filter(p => typeof p.forecast === 'function');
    this.reactions = procs.filter(p => p instanceof Reaction);
    this.nl = leaves.length; this.nc = core.length * NF; this.procs = procs;
    // Pair base and trial fluxes by destination so a process that starts
    // or stops moving a compound still contributes its full derivative.
    this.flows = procs.map(proc => {
      const rows = [], destinations = new Map();
      function destination(pool) {
        if (!at.has(pool)) return;
        let row = destinations.get(pool);
        if (!row) {
          row = { offset: at.get(pool) * NF, base: new Float64Array(NF), trial: new Float64Array(NF) };
          destinations.set(pool, row);
          rows.push(row);
        }
        return row;
      }
      // A reaction changes only its substrates and products. Deduplicate
      // the indices as each row already sums all terms for that compound.
      const outputs = proc.outputs ? ALL.filter(i => proc.outputs.includes(i)) : ALL;
      // A balanced reaction has one extent and fixed stoichiometry.
      // Map each unique output directly to a solver row instead of
      // clearing and filling every compound of every destination.
      const channels = proc instanceof Reaction && new Set(proc.outputs).size === proc.outputs.length
        ? proc.channels.filter(([, , p]) => at.has(p)).map(([i, n, p]) => ({
          row: at.get(p) * NF + i, n, holds: HOLDS[i], value: 0,
        })) : null;
      // Compile the two endpoints once. A pool outside the solve takes
      // part in the rate law but has no row of its own.
      function adder(field) {
        // Direct reaction channels need no buffers unless a replacement
        // flow actually writes to a row through this callback.
        const first = channels ? null : proc.a || proc.pool, second = proc.b;
        const a = destination(first)?.[field], b = destination(second)?.[field];
        return (pool, i, v) => {
          const row = pool === first ? a : pool === second ? b : destination(pool)?.[field];
          if (row) row[i] += v;
        };
      }
      const inputs = proc.dependsOn ? ALL.filter(i => proc.dependsOn.includes(i)) : ALL;
      return { proc, rows, destinations, outputs, channels, inputs, base: adder('base'), trial: adder('trial') };
    });
    // Trials of an independent transfer can perturb all compounds in the
    // same pool together. Each output sees only its own concentration.
    this.mixing = new Mixing(this);
    this.original = new Float64Array(NF);
    this.raised = new Float64Array(NF);
    this.readers = order.map(pool => this.flows.filter(f => f.proc.reads.includes(pool)));
    this.c0 = new Float64Array(N); this.H = new Float64Array(N); this.R = new Float64Array(N); this.F = new Float64Array(N);
    // A leaf only touches its own compounds and the core. The last nc
    // rows span the entire planet. There are no leaf-to-leaf blocks.
    const L = this.nl * NF, nc = this.nc;
    this.J = new Float64Array(L * (NF + nc) + nc * N);
    // Reuse the factor blocks and right-hand sides. Each leaf only
    // allocates space for the core columns it has needed so far.
    // Each factor works directly on its part of the correction.
    this.dx = new Float64Array(N);
    this.leaf = leaves.map((_, k) => ({
      A: new Float64Array(NF * NF), Y: new Float64Array(0),
      piv: new Int32Array(NF), y: this.dx.subarray(k * NF, (k + 1) * NF),
      // Active columns of B and individual entries of C, in matrix order.
      m: 0, cols: new Int32Array(nc), cn: 0, ca: [], cr: [], C: [],
    }));
    this.S = new Float64Array(nc * nc); this.Sp = new Int32Array(nc);
    this.coreRhs = this.dx.subarray(L);
    this.refine = null; // optional accuracy check after convergence, before committing any flow; it must not change any process
    this.ptc = false; // optional fallback for stiff planetary histories
    this.misses = 0; // steps that ended before Newton's method had settled
    this.carry = Infinity; // the substep limit at the end of the last whole step (step)
    this.increment = new Float64Array(N);
    this.calm = 0; // substeps settled since the last failure
  }
  // Offset of a derivative in the packed Jacobian.
  jacobianIndex(r, c) {
    const L = this.nl * NF, width = NF + this.nc;
    if (r >= L) return L * width + (r - L) * this.N + c;
    if (c >= L) return r * width + NF + (c - L);
    if (Math.floor(r / NF) !== Math.floor(c / NF)) throw Error('Direct interaction between leaf pools');
    return r * width + c % NF;
  }
  // Balance inventory changes against accepted flux, in inventory units.
  // A backtracking trial may test just the pool that failed last. Its
  // error bounds the full residual from below and can only reject a trial.
  residual(h, only) {
    if (only !== undefined && only >= this.nl && this.mixing.plan.length) only = undefined;
    const { order, R, F, c0, H } = this; R.fill(0);
    for (const f of only === undefined ? this.flows : this.screens[only]) {
      if (f.mix) continue;
      if (f.channels && f.proc.flow === Reaction.prototype.flow) {
        const p = f.proc, x = p.extent(h);
        for (let i = 0; i < f.channels.length; i++) {
          const ch = f.channels[i];
          ch.value = ch.n * x * p.depth / ch.holds;
          R[ch.row] += ch.value;
        }
        continue;
      }
      const { rows, outputs } = f, no = outputs.length;
      for (let q = 0; q < rows.length; q++) clear(rows[q].base, outputs);
      f.proc.flow(f.base, false, undefined, h);
      for (let q = 0; q < rows.length; q++) {
        const { offset, base } = rows[q];
        for (let t = 0; t < no; t++) { const i = outputs[t]; R[offset + i] += base[i]; }
      }
    }
    this.mixing.evaluate(this,h,only);
    let worst = 0;
    const end = only === undefined ? order.length : only + 1;
    for (let k = only ?? 0; k < end; k++) {
      const p = order[k], previous = worst;
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i, q = p.level(i);
        F[r] = q - c0[r] - h * R[r] / H[r];
        worst = Math.max(worst, Math.abs(F[r]) / tolerance(q, c0[r]));
      }
      if (worst > previous) this.worstPool = k;
    }
    return Number.isFinite(worst) ? worst : Infinity; // at most 1 once settled
  }
  // For rapid exchange the change in flux between adjacent representable
  // concentrations can exceed the ordinary residual tolerance. Stop only
  // if every unresolved row is within that rounding error and the whole
  // solution already meets the usual end-of-iteration acceptance test.
  atPrecision() {
    const { order, J, F, c0 } = this;
    for (let k = 0; k < order.length; k++) {
      const pool = order[k];
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i, error = Math.abs(F[r]);
        if (error <= tolerance(pool.level(i), c0[r])) continue;
        const slope = Math.abs(J[this.jacobianIndex(r, r)]);
        if (!Number.isFinite(slope)) return false;
        if (error <= slope * Math.abs(pool.level(i)) * Number.EPSILON) continue;
        // In a tightly coupled reaction, a single ulp of another
        // substrate can dominate the residual. Propagate the rounding
        // bound through this whole row, keeping the outer error test.
        let bound = 0;
        for (let j = 0; j < order.length; j++) {
          if (j !== k && j < this.nl && k < this.nl) continue;
          const row = this.jacobianIndex(r, j * NF);
          for (let t = 0; t < NF; t++) bound += Math.abs(J[row + t] * order[j].level(t));
        }
        if (!Number.isFinite(bound) || error > bound * Number.EPSILON) return false;
      }
    }
    return true;
  }
  // dF/d(inventory), trying each concentration of each pool a little different in the processes that read it
  jacobian(h, relative = 1e-7, probe = 1e-200, lagFeedingIn = -1) {
    const { order, J, N, H, original, raised } = this;
    J.fill(0);
    for (let r = 0; r < N; r++) J[this.jacobianIndex(r, r)] = 1;
    for (let k = 0; k < order.length; k++) {
      const c = order[k].c, start = k * NF;
      original.set(c);
      for (let i = 0; i < NF; i++) raised[i] = c[i] + (relative * Math.abs(c[i]) + probe);
      // Each column must accumulate in process order. Visiting all
      // columns of one process together also keeps its operands hot.
      for (const f of this.readers[k]) {
        const p = f.proc;
        if (f.mix || (k === lagFeedingIn && p.forecast)) continue;
        if (p.independent) {
          c.set(raised);
          for (let q = 0; q < f.rows.length; q++) clear(f.rows[q].trial, f.outputs);
          p.flow(f.trial);
          // Use the actual representable increment in the pool's array.
          for (const { offset, base, trial } of f.rows) for (let t = 0; t < f.inputs.length; t++) {
            const i = f.inputs[t], dv = trial[i] - base[i];
            if (dv && !p.unchanged?.(i)) J[this.jacobianIndex(offset + i, start + i)] -= h * dv / order[k].change(i, original[i]) / H[offset + i];
          }
          c.set(original);
          continue;
        }
        for (let t = 0; t < f.inputs.length; t++) {
          const i = f.inputs[t];
          if (p.unchanged?.(i)) continue;
          const v = c[i], col = start + i;
          c[i] = raised[i];
          const d = order[k].change(i, v);
          if (f.channels && p.flow === Reaction.prototype.flow) {
            const x = p.extent(h);
            for (let r = 0; r < f.channels.length; r++) {
              const ch = f.channels[r];
              const dv = ch.n * x * p.depth / ch.holds - ch.value;
              if (dv) J[this.jacobianIndex(ch.row, col)] -= h * dv / d / H[ch.row];
            }
          } else {
            for (let q = 0; q < f.rows.length; q++) clear(f.rows[q].trial, f.outputs);
            p.flow(f.trial, true, i, h);
            for (const { offset, base, trial } of f.rows) for (let r = 0; r < f.outputs.length; r++) {
              const n = f.outputs[r], dv = trial[n] - base[n];
              if (dv) J[this.jacobianIndex(offset + n, col)] -= h * dv / d / H[offset + n];
            }
          }
          c[i] = v;
        }
      }
    }
    this.mixing.jacobian(this,h);
  }
  // Is the stalled solve dominated by one leaf? Rapid gas exchange
  // can leave smaller residuals in the other pools. This comparison
  // selects an integration method, never a convergence tolerance.
  dominantLeaf(error) {
    if (!Number.isFinite(error)) return;
    const threshold = Math.max(UNSETTLED, error * 1e-3);
    let leaf;
    for (let k = 0; k < this.order.length; k++) {
      const pool = this.order[k];
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i;
        if (Math.abs(this.F[r]) <= threshold * tolerance(pool.level(i), this.c0[r])) continue;
        if (k >= this.nl || leaf) return;
        leaf = pool;
        break;
      }
    }
    return leaf;
  }
  // c0 is the beginning of a Newton substep. Keep a separate checkpoint
  // for the whole interval so an unsuccessful sibling also undoes every
  // accepted substep before it. Calls with more=true share this ledger.
  checkpoint() {
    this.before ??= this.order.map(() => new Float64Array(NF));
    this.order.forEach((pool, k) => this.before[k].set(pool.c));
    return this.before;
  }
  forgetPrediction() {
    this.h = this.lastH = undefined;
    this.increment.fill(0);
    this.carry = Infinity;
    this.trend = null;
  }
  discard() {
    this.order.forEach((pool, k) => pool.c.set(this.before[k]));
    this.forgetPrediction();
    this.#booked = undefined;
    for (const p of this.procs) p.record(null, 0, false);
  }
  step(h, more = false, depth = 0) {
    if (depth) return this.solveStep(h, more, depth);
    if (!(h >= 0 && Number.isFinite(h))) throw RangeError('Invalid step duration');
    if (!more || !this.before) this.checkpoint();
    this.interval = h;
    this.rapid = this.populations.some(life => life.fastTurnover?.(h));
    this.skipped = 0;
    this.rejects = this.substeps = this.calm = 0;
    // Reuse a chemical step size while a transient lasts. A rapidly
    // turning over population can change its whole diet between calls,
    // so give each new community a chance at the full interval.
    if (this.rapid) this.carry = Infinity;
    this.known = this.carry;
    this.maxStep = 2 * this.carry;
    this.trend = null;
    this.continuing = false;
    let committed = false;
    try {
      const out = this.solveStep(h, more, depth);
      if (!this.skipped) {
        this.carry = this.maxStep < h ? this.maxStep : Infinity;
        this.lastH = h;
        committed = true;
      }
      return out;
    } finally {
      if (!committed) this.discard();
    }
  }
  #restore() {
    for (const p of this.order) p.c.set(p.c0);
  }
  #shorten(h) {
    this.rejects++;
    this.maxStep = Math.min(this.maxStep, h / 2);
    this.known = Math.min(this.known, h / 2);
    this.calm = 0;
  }
  solveStep(h, more, depth) {
    this.onSubstep?.(h);
    const { order, c0, H, F } = this;
    // In a stiff transient, use the last successful step size and test a
    // larger one periodically instead of rediscovering the limit each time.
    if (h > this.maxStep) return this.split(h, more, depth);
    // A short substep can spend more than its time-proportional share.
    // Only accepted extents reduce the remaining whole-step budget.
    for (const r of this.reactions) if (r.budget < Infinity)
      r.limit = Math.max(0,r.budget - (more ? r.ran * r.units : 0)) / h;
    for (let k = 0; k < order.length; k++) {
      const p = order[k];
      (p.c0 ??= new Float64Array(NF)).set(p.c);
      for (let i = 0; i < NF; i++) {
        const q = p.level(i), scale = p.scale(i);
        if (!(q >= 0 && Number.isFinite(q) && scale > 0 && Number.isFinite(scale)))
          throw RangeError('Invalid reservoir ' + p.id + ' at slot ' + i);
        const r = k * NF + i;
        c0[r] = more && this.#booked ? this.#booked[r] : q;
        H[r] = scale;
      }
    }
    for (const life of this.populations) life.forecast(h, true, this.interval);
    // Successive whole steps often repeat the same change. Predict
    // the first trial only, leaving the equations and limits alone.
    if (depth === 0 && h === this.lastH && !this.rapid) {
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) {
        const r = k * NF + i;
        writeLevel(order[k], i, Math.max(c0[r] + this.increment[r], 1e-3 * c0[r]));
      }
    }
    // A slowly moving balance can be very steep. When subdivisions
    // keep stalling, extrapolate from the last accepted substep for
    // the initial guess only. The residual still starts from c0.
    if (this.trend) {
      for (let k = 0; k < order.length; k++) {
        const p = order[k];
        for (let i = 0; i < NF; i++) {
          const delta = h * this.trend[k * NF + i], q = p.level(i);
          if (Math.abs(delta) <= 0.25 * q) writeLevel(p, i, q + delta);
        }
      }
    }
    // Newton's method with one Jacobian for as long as it keeps closing in fast, from step to step, the bulk being nearly linear
    let n = 0, was = Infinity, was2 = Infinity, e, valid = true, stalls = 0, stalled = false, polished = false;
    for (; n < 16; n++) {
      e = this.residual(h);
      if (e <= 1) {
        // A trace exchange or a fast mixed row may need a fresh slope
        // even after the scaled residual meets the usual tolerance.
        if (!e || (polished && n >= 3)) break;
        const trace = F.some((v, r) => Math.abs(v) > REL_TOL * Math.max(c0[r], Math.abs(h * this.R[r] / H[r])));
        if (!trace && !this.mixing.needsPolish(this)) break;
        polished = true;
        if (n < 3) this.h = undefined;
      } else if (n >= 2 && e <= UNSETTLED) {
        // A rapid turnover trial can stall inside the fallback ceiling.
        // Stop iterating there. conserve() must still fund every flux.
        if (this.atPrecision() || (this.rapid && e >= was / 2)) break;
      }
      // Once a transient is underway a stalled local site can often
      // settle in two shorter steps. In a sustained stall, keep that
      // smaller limit across siblings. Deep failures still reach the
      // full Newton rescue sequence.
      if (!this.rapid && depth && depth < 16 && this.substeps && this.refine && (this.rejects < 32 || this.continuing)
          && n >= 5 && e > UNSETTLED && e > 0.5 * was && this.dominantLeaf(e)) {
        // Near ATP maintenance, repeated halving can cross the same
        // growth/starvation boundary thousands of times. Once the stall
        // persists, backtrack the correction before shortening time again.
        if (this.continuing && this.ptc) {
          if (this.retry(h, FINE * ABS_TOL, true)) break;
        }
        this.rejects++;
        if (this.continuing) this.maxStep = h / 2;
        this.#restore();
        return this.split(h, more, depth);
      }
      // Repeated failure to halve a large error points to a cycle.
      // Give a changing diet one extra pass to switch limiting nutrients.
      // Compare with the better of the last two errors, so that a 2-cycle
      // (high, low, high, ...) counts as a stall too.
      stalls = e > UNSETTLED && e > 0.5 * Math.min(was, was2) ? stalls + 1 : 0;
      if (this.rapid ? n >= 8 && stalls >= 3 : n >= 6 && stalls >= 2) { stalled = true; break; }
      if (h !== this.h || e > 0.03 * was) { this.jacobian(h, n >= 4 ? FINE : undefined); this.factor(); this.h = h; }
      was2 = was; was = e;
      valid = this.correct(n >= (this.rapid ? 1 : 4));
      if (!valid) break;
      // A predicted point can have a larger residual while still
      // revealing a missing slope. Try that slope before declaring a stall.
      if (this.h === undefined) { was = was2 = Infinity; stalls = 0; }
    }
    let settled = valid && n < 16 && !stalled;
    if (!settled) {
      this.misses++;
      // After a rejection require normal convergence or an error
      // consistent with the precision of the inputs.
      if (valid) {
        e = this.residual(h);
        settled = e <= 1 || (e <= UNSETTLED && (!this.rejects || this.atPrecision()));
      }
    }
    if (!settled) {
      // The relative probe vanishes in exhausted pools. An absolute
      // increment scaled by the residual tolerance can reveal a slope
      // hidden by cancellation against a replenishing flux. Only the
      // Jacobian uses this increment, never the acceptance test.
      this.continuing = !!(this.refine && this.substeps && this.rejects >= 16);
      // An early shortage can make known tiny. When subsequent steps
      // keep stalling, try damped corrections at the larger size too.
      // Otherwise even a brief shortage can pin a whole interval.
      const rescue = this.continuing || (this.rapid
        ? depth >= 5 && this.rejects % 4 === 3
        : h <= this.known);
      settled = rescue && (this.retry(h, FINE * ABS_TOL)
        || (this.ptc && this.stabilize(h))
        || (depth === 8 && this.continueStep(h))
        || (depth === 0 && this.ptc && this.retry(h, FINE * ABS_TOL, true)));
      // Retain the original relative probe as a fallback when a
      // substrate response is narrower than the usual increment.
      if (!settled && depth === MAX_DEPTH) {
        settled = this.retry(h);
        // A sudden release into an exhausted pool can cross the entire
        // substrate response below ABS_TOL. Try a secant across that
        // range and require the full residual tolerance on this last try.
        if (!settled) settled = this.retry(h, ABS_TOL) && this.residual(h) <= 1;
      }
      if (!settled) this.#shorten(h);
    }
    // Check the accuracy of the proposed activity at the solved
    // endpoint. An accuracy split leaves the next step limit alone.
    if (!settled || this.refine?.(h)) {
      // The caller may already need to shorten the entire update.
      // Avoid refining a coarse solution it would discard. step()
      // rolls back the trial, including every process receipt.
      if (!depth && settled && this.rapid && this.retryInterval?.(h)) {
        this.skipped++;
        return F;
      }
      this.#restore();
      // A turnover transient is typically concentrated at the start.
      // Approach the long interval on a logarithmic grid instead of
      // rediscovering each shorter scale by solving and rejecting its
      // parent. Each piece still has to pass the usual checks.
      if (!depth && this.rapid) {
        let elapsed = 0;
        for (const fraction of [0.001, 0.01, 0.1, 1]) {
          const end = h * fraction;
          this.maxStep = Infinity;
          this.solveStep(end - elapsed, more || elapsed > 0, depth + 1);
          if (this.skipped) break;
          elapsed = end;
        }
        return F;
      }
      return this.split(h, more, depth);
    }
    if (!this.conserve(h)) {
      this.#shorten(h);
      this.#restore();
      return this.split(h, more, depth);
    }
    // A fast transient can have enormous trial rates while its implicit
    // endpoint spends almost nothing. Activate a stock bound only if the
    // converged rate needs it, then re-solve before recording any change.
    let retry = false;
    for (const r of this.reactions) if (!r.constrained && r.now * r.units > r.limit) {
      r.constrained = true;
      retry = true;
    }
    if (retry) {
      this.#restore();
      this.h = undefined;
      return this.solveStep(h, more, depth);
    }
    if (this.continuing && h) {
      this.trend ??= new Float64Array(this.N);
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++)
        this.trend[k * NF + i] = (order[k].level(i) - c0[k * NF + i]) / h;
    }
    // Accumulate the accepted changes in inventory units. Subtracting
    // two rounded endpoints would include the solver error in the next
    // prediction and can erase small transfers into a large reservoir.
    if (!this.substeps) this.increment.fill(0);
    const booked = this.#booked ??= new Float64Array(this.N);
    for (let r = 0; r < this.N; r++) {
      const d = h * this.R[r] / H[r];
      this.increment[r] += d;
      booked[r] = Math.max(0, c0[r] + d);
    }
    this.substeps++;
    // A pending sibling can be smaller than the raised limit. Keep the
    // increase until the recursion reaches a larger interval or it fails.
    // Raise it after eight settled substeps, or after each success
    // during rapid turnover when a brief nutrient pulse can end abruptly.
    if (this.rapid) this.maxStep *= 2;
    else if (++this.calm % 8 === 0) this.maxStep *= 2;
    for (const { proc, destinations } of this.flows) proc.record(destinations.get(proc.a || proc.pool)?.base, h, more);
    return F;
  }
  // A fast exchange can move a measurable amount between two machine
  // numbers. Interpolate the whole transfer only if those rates bracket
  // the required flux. Both endpoints and record() use the same amount.
  // Processes with a separate extent or population ledger keep that
  // ledger authoritative. Their pools will follow its entries below.
  #roundFlux(k, i, h) {
    const { order, F, R, H, J } = this, pool = order[k], r = k * NF + i;
    const slope = J[this.jacobianIndex(r, r)], value = pool.c[i];
    // A transfer subtracts two rounded levels. Allow for one rounding
    // of each input, but require the actual rates to straddle the root.
    const spacing = 2 * Number.EPSILON;
    if (!(Math.abs(F[r]) <= Math.abs(slope * pool.level(i)) * spacing)) return;
    for (const f of this.readers[k]) {
      if (f.mix || f.proc.forecast || f.proc instanceof Reaction) continue;
      const dest = f.destinations.get(pool);
      if (!dest || !f.outputs.includes(i)) continue;
      for (const row of f.rows) clear(row.trial, f.outputs);
      pool.c[i] = value - Math.sign(F[r] * slope) * value * spacing;
      try { f.proc.flow(f.trial, true, i, h); }
      finally { pool.c[i] = value; }
      const gap = dest.trial[i] - dest.base[i];
      const fraction = F[r] * H[r] / (h * gap);
      if (!(fraction > 0 && fraction <= 1)) continue;
      for (const { offset, base, trial } of f.rows) for (const j of f.outputs) {
        const change = fraction * (trial[j] - base[j]);
        base[j] += change;
        R[offset + j] += change;
        F[offset + j] -= h * change / H[offset + j];
      }
      return;
    }
  }
  // Gross supply distinguishes subtraction noise between large flows
  // from consuming a trace stock that was never there.
  #income(k, i) {
    const r = k * NF + i;
    let income = 0;
    for (const f of this.readers[k]) {
      const v = f.channels && f.proc.flow === Reaction.prototype.flow
        ? f.channels.find(ch => ch.row === r)?.value
        : f.destinations.get(this.order[k])?.base[i];
      if (v > 0) income += v;
    }
    return income;
  }
  // Even an absolutely converged trace concentration can overdraw a
  // pool. Hold deliveries and fractional loss fixed to predict a funded
  // endpoint q = (start + in) / (1 + out / q_trial). If a withdrawal
  // remains unfunded try the empty pool. Re-evaluate all reactions and
  // cells at the proposed levels. Only their final rates can be booked.
  conserve(h) {
    const { order, F, R, c0, H } = this;
    for (let pass = 0; ; pass++) {
      let changed = false;
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) {
        const r = k * NF + i, q = order[k].level(i);
        if (Math.abs(F[r]) > tolerance(q, c0[r])) this.#roundFlux(k, i, h);
      }
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) {
        const r = k * NF + i, net = h * R[r] / H[r], next = c0[r] + net;
        if (next >= -REL_TOL * c0[r]) continue;
        if (Math.abs(F[r]) > ABS_TOL) return false;
        const input = h * this.#income(k,i) / H[r];
        if (next >= -REL_TOL * input) continue;
        const p = order[k], q = p.level(i);
        if (!q) return false;
        writeLevel(p, i, pass > 1 ? 0 : q * ((c0[r] + input) / (q + input - net)));
        changed = true;
      }
      if (!changed) break;
      if (pass >= this.N || this.residual(h) > UNSETTLED || this.refine?.(h)) return false;
    }
    for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) {
      const p = order[k], r = k * NF + i, q = p.level(i);
      if (F[r] === 0) continue;
      const d = h * R[r] / H[r], next = c0[r] + d;
      const error = Math.abs(F[r]);
      if (!Number.isFinite(next) || !(error <= UNSETTLED * tolerance(q, c0[r]))) return false;
      // A nearly exhausted donor can have a much more accurate kinetic
      // concentration than the difference of its opening stock and loss.
      // Check it against BOTH this transfer and the whole interval's net
      // change. A large pulse which flows back out earns no error budget.
      const slope = Math.abs(this.J[this.jacobianIndex(r, r)]);
      const initial = this.before ? p.level(i, this.before[k][i]) : c0[r];
      if (error <= REL_TOL * Math.min(Math.abs(d), Math.abs(q - initial), Math.max(q,c0[r]))
          && (Math.abs(d) > q || slope * error > tolerance(q,c0[r]))) continue;
      // When a stiff source and sink cancel to machine precision, the
      // rate law may resolve a trace even when the booked net is zero.
      if (!c0[r] && !next && q <= ABS_TOL && slope * Number.EPSILON >= 1) continue;
      writeLevel(p, i, Math.max(0, next));
      F[r] = p.level(i) - c0[r] - h * R[r] / H[r];
    }
    return true;
  }
  split(h, more, depth) {
    if (depth < MAX_DEPTH && this.rejects <= 512 && this.substeps < 16384) {
      const skipped = this.skipped;
      this.step(h / 2, more, depth + 1);
      if (this.skipped === skipped) this.step(h / 2, true, depth + 1);
    } else {
      this.skipped = (this.skipped || 0) + 1;
    }
    return this.F;
  }
  // Before subdividing beyond 1/256 of a step, try continuation. Follow the solution of
  // amount(c) - amount(c0) = t R(c) from very small t to h. Keep c0 fixed:
  // these are initial guesses, only the final solution advances time.
  continueStep(h) {
    this.#restore();
    for (let power = 40; power >= 0; power--) {
      const t = h / 2 ** power;
      for (let n = 0; ; n++) {
        const e = this.residual(t);
        if (e <= 1 || (n === 31 && e <= UNSETTLED)) break;
        if (n === 31 || !Number.isFinite(e)) return false;
        this.jacobian(t); this.factor(); this.h = t;
        if (!this.correct()) return false;
      }
    }
    return true;
  }
  correct(usePrediction = false) {
    const dx = this.solve();
    // A kink in a rate law can make Newton alternate across the kink.
    // On slow convergence let the process suggest a better trial point.
    // This never changes the residual, acceptance test, or recorded flux.
    if (usePrediction) {
      this.predict?.(dx);
      // Crossing a flat stretch changes the uptake slope even if
      // the new point has a much smaller residual.
      for (const life of this.populations)
        if (life.predict?.(dx, this.at.get(life.pool) * NF)) this.h = undefined;
    }
    for (let k = 0; k < this.order.length; k++) {
      const p = this.order[k];
      for (let i = 0; i < NF; i++) {
        const q = p.level(i), v = q + dx[k * NF + i];
        // Stiff exchange can overflow a Newton correction. Retry from
        // the opening pools before a rate expression sees an invalid trial.
        if (!validTrial(v)) {
          this.h = undefined;
          this.#restore();
          return false;
        }
        // Preserve a positive Newton root even if it spends nearly
        // all of a trace stock in one correction.
        writeLevel(p, i, q <= ABS_TOL && v > 0 ? v : Math.max(v, 1e-3 * q));
      }
    }
    return true;
  }
  // Near depletion a clipped Newton step can alternate between two concentrations.
  // Retry from the original pools with a fresh Jacobian and backtrack until the
  // residual decreases. Only split the time step if this also fails.
  retry(h, probe, extend = false) {
    const { order, N } = this, base = new Float64Array(N);
    this.#restore();
    let e = this.residual(h);
    for (let n = 0; n < 48 && e > 1; n++) {
      this.jacobian(h, FINE, probe); this.factor(); this.h = h;
      // Within UNSETTLED and limited by rounding: no correction can do better.
      if (e <= UNSETTLED && this.atPrecision()) break;
      const dx = this.solve();
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) base[k * NF + i] = order[k].level(i);
      let next, screen;
      // Shorten the entire correction before a scarce reactant would go
      // negative. Clipping that row alone breaks coupled transfer balances.
      let limit = 1;
      for (let i = 0; i < N; i++) if (dx[i] < 0 && base[i] > 1e-25) limit = Math.min(limit, -0.99 * base[i] / dx[i]);
      // Near maintenance a tiny change in ATP can switch a whole
      // population between two limiting inputs. On the final
      // full-step attempt allow smaller corrections before splitting.
      const smallest = limit * (extend ? Math.sqrt(Number.EPSILON) : 1 / 4096);
      for (let scale = limit; scale >= smallest && scale > 0; scale /= 2) {
        for (let k = 0; k < order.length; k++) {
          for (let i = 0; i < NF; i++) {
            const j = k * NF + i, q = Math.max(base[j] + scale * dx[j], 1e-3 * base[j]);
            if (!validTrial(q)) return false;
            writeLevel(order[k], i, q);
          }
        }
        // If the same pool still fails, halve the correction without
        // evaluating the other habitats. A success and the last point
        // before returning both need the whole balance for record().
        if (screen !== undefined && this.residual(h, screen) >= e) continue;
        next = this.residual(h);
        if (next < e) break;
        if (this.screens) screen = this.worstPool;
      }
      if (!(next < e)) break;
      e = next;
    }
    return this.residual(h) <= UNSETTLED;
  }
  // Optional pseudo-transient continuation for stiff chemistry. A large
  // diagonal term initially damps Newton updates. Remove it as the guess
  // settles. Only the original backward Euler residual can accept a step.
  stabilize(h) {
    // Bound the extra work when many subdivisions fail in the same step.
    if (this.rejects > 16 && this.rejects % PROBE_INTERVAL !== 0) return false;
    this.#restore();
    let was = Infinity, stalls = 0;
    for (let n = 0; n < 72; n++) {
      const e = this.residual(h);
      if (e <= 1 || (n === 71 && e <= UNSETTLED)) return true;
      if (!Number.isFinite(e) || n === 71) return false;
      // Once the diagonal term is gone (n >= 48) this is Newton's method.
      // Stop once it twice cannot reach UNSETTLED by the last iteration at
      // its present rate: the last iteration would reject it too.
      stalls = n > 48 && e > UNSETTLED && e * (e / was) ** (71 - n) > UNSETTLED ? stalls + 1 : 0;
      if (stalls >= 2) return false;
      was = e;
      const boost = n < 48 ? 2 ** (40 - n) : 0;
      // Crossing a diet's saturation point can flip the Newton correction
      // back and forth. While damping, hold feeding fixed in the worst
      // pool's derivative only. Every residual still uses the full diet.
      this.jacobian(h, FINE, undefined, boost ? this.worstPool : -1);
      for (let i = 0; i < this.N; i++) this.J[this.jacobianIndex(i, i)] += boost;
      this.factor();
      this.h = undefined; // never reuse a regularised factorisation
      const dx = this.solve();
      for (let k = 0; k < this.order.length; k++) {
        const p = this.order[k];
        for (let i = 0; i < NF; i++) {
          const d = dx[k * NF + i], q = p.level(i);
          // Below half the current amount, continue the linear update
          // with a positive hyperbola matching its value and slope.
          if (!validTrial(d)) return false;
          if (d >= -0.5 * q) writeLevel(p, i, q + d);
          else if (q > 0) writeLevel(p, i, q * 0.5 / (1 + (-d / q - 0.5) * 2));
        }
      }
    }
    return false;
  }
  // Factors of J by blocks: each leaf's own block A and A⁻¹B (B, how it feels the core), and the core's block once the leaves are
  // folded in, S = D - Σ C A⁻¹B (C, how the core feels the leaf)
  // Only a few core concentrations affect each leaf. Pack those columns
  // together so all blocks use the same LU solve. Rebuild the list every
  // time, since even a dormant exchange can start again on the next trial.
  factor() {
    const { J, N, nl, nc, S } = this, L = nl * NF;
    const width = NF + nc, core = L * width;
    for (let a = 0; a < nc; a++) for (let b = 0; b < nc; b++) S[a * nc + b] = J[core + a * N + L + b];
    for (let l = 0; l < nl; l++) {
      const o = l * NF, leaf = this.leaf[l], { A, C, piv, cols, ca, cr } = leaf;
      let m = 0;
      for (let b = 0; b < nc; b++) {
        for (let r = 0; r < NF; r++) if (J[(o + r) * width + NF + b] !== 0) {
          cols[m++] = b;
          break;
        }
      }
      leaf.m = m;
      if (leaf.Y.length < NF * m) leaf.Y = new Float64Array(NF * m);
      const Y = leaf.Y;
      for (let r = 0; r < NF; r++) {
        const row = (o + r) * width;
        for (let q = 0; q < NF; q++) A[r * NF + q] = J[row + q];
        for (let j = 0; j < m; j++) Y[r * m + j] = J[row + NF + cols[j]];
      }
      lu(A, NF, piv);
      if (m) luSolve(A, piv, NF, Y, m);
      // Keep the nonzeros of C for every right-hand side that reuses
      // this factorisation. Sum each row in its original compound order.
      let n = 0;
      for (let a = 0; a < nc; a++) {
        const row = core + a * N + o;
        for (let r = 0; r < NF; r++) {
          const v = J[row + r];
          if (v === 0) continue;
          ca[n] = a; cr[n] = r; C[n++] = v;
          for (let j = 0; j < m; j++) S[a * nc + cols[j]] -= v * Y[r * m + j];
        }
      }
      leaf.cn = n;
    }
    lu(S, nc, this.Sp);
  }
  // Solve J dx = -F with them: each leaf on its own, then the core with what the leaves leave it, then the leaves again
  solve() {
    const { leaf: leaves, nc, dx, coreRhs: g } = this;
    dx.set(this.F);
    for (const { A, piv, C, ca, cr, cn, y } of leaves) {
      luSolve(A, piv, NF, y, 1);
      for (let t = 0; t < cn;) {
        const a = ca[t];
        let s = 0;
        for (; t < cn && ca[t] === a; t++) s += C[t] * y[cr[t]];
        g[a] -= s;
      }
    }
    for (let a = 0; a < nc; a++) g[a] = -g[a];
    luSolve(this.S, this.Sp, nc, g, 1);
    for (const { Y, y, cols, m } of leaves) {
      for (let r = 0; r < NF; r++) {
        let s = y[r];
        for (let j = 0; j < m; j++) s += Y[r * m + j] * g[cols[j]];
        y[r] = -s;
      }
    }
    return dx;
  }
}
// Row-major LU factorisation with partial pivoting. Apply the same
// row exchanges to each right-hand side before substitution.
function swapRows(a, width, i, j) {
  if (i === j) return;
  for (let k = 0; k < width; k++) {
    const t = a[i * width + k];
    a[i * width + k] = a[j * width + k];
    a[j * width + k] = t;
  }
}
function lu(A, n, piv) {
  for (let k = 0; k < n; k++) {
    let p = k, largest = Math.abs(A[k * n + k]);
    for (let r = k + 1; r < n; r++) {
      const v = Math.abs(A[r * n + k]);
      if (v > largest) { p = r; largest = v; }
    }
    piv[k] = p;
    swapRows(A, n, k, p);
    const d = A[k * n + k];
    if (!d) continue;
    for (let r = k + 1; r < n; r++) {
      if (A[r * n + k] === 0) continue;
      const f = A[r * n + k] / d;
      A[r * n + k] = f;
      if (f) for (let q = k + 1; q < n; q++) A[r * n + q] -= f * A[k * n + q];
    }
  }
}
function luSolve(A, piv, n, B, m) {
  for (let k = 0; k < n; k++) swapRows(B, m, k, piv[k]);
  for (let k = 0; k < n; k++) for (let r = k + 1; r < n; r++) {
    const f = A[r * n + k];
    if (f) for (let q = 0; q < m; q++) B[r * m + q] -= f * B[k * m + q];
  }
  // Traverse right-hand sides together, skipping zero coefficients.
  for (let k = n - 1; k >= 0; k--) {
    const d = A[k * n + k];
    for (let r = k + 1; r < n; r++) {
      const f = A[k * n + r];
      if (f) for (let q = 0; q < m; q++) B[k * m + q] -= f * B[r * m + q];
    }
    for (let q = 0; q < m; q++) B[k * m + q] = d ? B[k * m + q] / d : 0;
  }
}
