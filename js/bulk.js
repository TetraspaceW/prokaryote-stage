// The bulk: everything that changes compounds outside a cell, in the window's water, each biome's water, the sea at large and the
// air. Pools hold compounds, and two kinds of thing change them, each one class with many instances:
//   A transfer moves compounds between two pools. Mostly it evens them out: each compound flows from the side with more of it, as
//   the two sides' equilibrium has it, to the side with less, at a rate; a source moves them one way only, at a rate of its own.
//   Diffusion through the window and its drift towards the water behind it, what makes a biome's water new, gases between water and
//   air, the air's loss to rock and space, volcanoes, burial, sediment settling out, and food welling up or spilling from
//   flakes and dead cells are all transfers (world.js, planet.js).
//   A reaction is one of chemistry's reactions (chem.js) running in a pool with no cell to drive it, as fast as its rate law says:
//   weathering, precipitation, rusting iron and burning methane. The reaction says what goes in and what
//   comes out, so the rate law is all an instance has of its own.
// The third kind of change, reactions that cells' complexes run, is cell.js's, and out of sight it reaches a biome's water through
// its species' exchange (planet.js).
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
  }
  scale(i) { return this.depth * (this.capacity?.[i] ?? 1); }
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
const rateOf = (k, i) => (typeof k === 'function' ? k(i) : typeof k === 'number' ? k : k[i] || 0);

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
        const v = b.c[i], e = this.eq ? this.eq(i, v) : v, gap = e - a.c[i]; if (!gap) continue;
        // as b's side moves too, how far a's equilibrium shifts for each unit a gains, so that the two even out exactly however long h is
        const s = b.endless ? 0 : slope(this.eq, i, v) * a.holds(i) * this.share / b.holds(i);
        m = gap * (1 - Math.exp(-k * (1 + s) * h)) / (1 + s) * a.holds(i);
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
      else { const k = rateOf(rates, i); if (!(k > 0)) continue; m = k * ((eq ? eq(i, b.c[i]) : b.c[i]) - a.c[i]) * a.holds(i); }
      if (!m) continue;
      add(a, i, m); add(b, i, -m * this.share);
    }
  }
  // flow() for the solver: what it moves into a goes to row A, and into b to
  // row B, either of them null for a pool outside the solve.
  flowTo(A, B) {
    const { a, b, batch, flux } = this;
    if (batch?.kinds && !flux) return this.exchangeTo(A, B);
    if (batch) batch.refresh();
    const rates = batch ? batch.coefficients : this.k, eq = batch ? batch.eq : this.eq;
    const compounds = this.compounds;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j];
      let m;
      if (flux) { m = flux(i); if (m < 0) m *= a.c0 && a.c0[i] > 0 ? Math.max(0, a.c[i]) / a.c0[i] : 0; }
      else { const k = rateOf(rates, i); if (!(k > 0)) continue; m = k * ((eq ? eq(i, b.c[i]) : b.c[i]) - a.c[i]) * a.holds(i); }
      if (!m) continue;
      if (A) A[i] += m;
      if (B) B[i] += -m * this.share;
    }
  }
  // flowTo for the residual: write every output of rows A and B (0 where
  // nothing moves) and add the same amounts to R at offsets oa and ob.
  // Each output receives one term, so R sums exactly as a copy of A and B.
  flowInto(A, B, R, oa, ob) {
    const { a, b, batch, flux } = this;
    if (batch?.kinds && !flux) return this.exchangeInto(A, B, R, oa, ob);
    if (batch) batch.refresh();
    const rates = batch ? batch.coefficients : this.k, eq = batch ? batch.eq : this.eq;
    const compounds = this.compounds, share = this.share;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j];
      let m;
      if (flux) { m = flux(i); if (m < 0) m *= a.c0 && a.c0[i] > 0 ? Math.max(0, a.c[i]) / a.c0[i] : 0; }
      else { const k = rateOf(rates, i); m = k > 0 ? k * ((eq ? eq(i, b.c[i]) : b.c[i]) - a.c[i]) * a.holds(i) : 0; }
      if (!m) {
        if (A) A[i] = 0;
        if (B) B[i] = 0;
        continue;
      }
      if (A) { A[i] = m; R[oa + i] += m; }
      if (B) { const v = B[i] = -m * share; R[ob + i] += v; }
    }
  }
  // flowTo and flowInto for gas exchange with a table of equilibrium laws
  // (processes.js exchange): the same arithmetic without a closure for most
  // compounds. rateOf(coefficients, i) is coefficients[i] || 0.
  exchangeTo(A, B) {
    const { a, b, batch } = this;
    batch.refresh();
    const rates = batch.coefficients, kinds = batch.kinds, ratios = batch.ratios, ac = a.c, bc = b.c;
    const compounds = this.compounds, share = this.share;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j], k = rates[i] || 0;
      if (!(k > 0)) continue;
      const v = bc[i], kind = kinds[i];
      const m = k * ((kind === 1 ? ratios[i] * v : kind === 2 ? batch.carbonate(v) : kind === 3 ? batch.eqs[i](v) : v) - ac[i]) * a.holds(i);
      if (!m) continue;
      if (A) A[i] += m;
      if (B) B[i] += -m * share;
    }
  }
  exchangeInto(A, B, R, oa, ob) {
    const { a, b, batch } = this;
    batch.refresh();
    const rates = batch.coefficients, kinds = batch.kinds, ratios = batch.ratios, ac = a.c, bc = b.c;
    const compounds = this.compounds, share = this.share;
    for (let j = 0; j < compounds.length; j++) {
      const i = compounds[j], k = rates[i] || 0;
      let m = 0;
      if (k > 0) {
        const v = bc[i], kind = kinds[i];
        m = k * ((kind === 1 ? ratios[i] * v : kind === 2 ? batch.carbonate(v) : kind === 3 ? batch.eqs[i](v) : v) - ac[i]) * a.holds(i);
      }
      if (!m) {
        if (A) A[i] = 0;
        if (B) B[i] = 0;
        continue;
      }
      if (A) { A[i] = m; R[oa + i] += m; }
      if (B) { const v = B[i] = -m * share; R[ob + i] += v; }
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
    if (!x) return;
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
// A net rate change of ~1e-10 copies per cell per assay second can
// double a population over a geological step. A coarse difference can
// cross that entire growth transition, or overstep a limiting substrate.
// Try a finer local slope if the usual, less noisy estimate stalls.
const FINE = 1e-11;
const PROBE_INTERVAL = 8;
// Call a transfer's rows directly unless its flow has been replaced.
const TRANSFER_FLOW = Transfer.prototype.flow;
// A process writes only its outputs. Reset just those entries of a row.
function clear(row, outputs) {
  if (outputs.length === NF) row.fill(0);
  else for (let t = 0; t < outputs.length; t++) row[outputs[t]] = 0;
}
const ABS_TOL = 1e-14;
export const tolerance = (value, initial) => 1e-8 * Math.max(Math.abs(value), initial) + ABS_TOL;
// Trial concentrations must support the cubic concentration terms in
// mineral rate laws. A divergent correction can overflow those terms
// well before the concentration itself becomes infinite.
const validTrial = v => Number.isFinite(v * v * v);
const MAX_DEPTH = 40;
const UNSETTLED = 1e5; // a step that leaves no concentration further from solving it than a thousandth of itself is near enough
export class System {
  constructor(leaves, core, procs) {
    const order = this.order = [...leaves, ...core], at = this.at = new Map(order.map((p, k) => [p, k])), N = this.N = order.length * NF;
    this.reactions = procs.filter(p => p instanceof Reaction);
    this.nl = leaves.length; this.nc = core.length * NF; this.procs = procs;
    // Pair base and trial fluxes by destination so a process that starts
    // or stops moving a compound still contributes its full derivative.
    this.flows = procs.map(proc => {
      const rows = [], destinations = new Map();
      function adder(field) {
        // Most calls target the same one or two pools. Other destinations
        // (e.g. carbon supplied by a third pool) still use the map.
        const first = proc.a || proc.pool, second = proc.b;
        let a, b;
        return (pool, i, v) => {
          if (pool === first && a) { a[i] += v; return; }
          if (pool === second && b) { b[i] += v; return; }
          let row = destinations.get(pool);
          if (!row) {
            const k = at.get(pool);
            if (k === undefined) return;
            row = { offset: k * NF, base: new Float64Array(NF), trial: new Float64Array(NF) };
            destinations.set(pool, row);
            rows.push(row);
          }
          if (pool === first) a = row[field];
          if (pool === second) b = row[field];
          row[field][i] += v;
        };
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
      const inputs = proc.dependsOn ? ALL.filter(i => proc.dependsOn.includes(i)) : ALL;
      const f = { proc, rows, destinations, outputs, channels, inputs, base: adder('base'), trial: adder('trial'),
        transfer: proc instanceof Transfer, rowA: null, rowB: null };
      if (f.transfer) {
        // Rows in the order flow() would first reach them: a, then b.
        for (const pool of [proc.a, proc.b]) {
          const k = at.get(pool);
          if (k === undefined || destinations.has(pool)) continue;
          const row = { offset: k * NF, base: new Float64Array(NF), trial: new Float64Array(NF) };
          destinations.set(pool, row);
          rows.push(row);
        }
        f.rowA = destinations.get(proc.a) ?? null;
        f.rowB = destinations.get(proc.b) ?? null;
      }
      return f;
    });
    // Trials of an independent transfer can perturb all compounds in the
    // same pool together. Each output sees only its own concentration.
    this.original = new Float64Array(NF);
    this.raised = new Float64Array(NF);
    this.readers = order.map(pool => this.flows.filter(f => f.proc.reads.includes(pool)));
    this.c0 = new Float64Array(N); this.H = new Float64Array(N); this.R = new Float64Array(N); this.F = new Float64Array(N); this.J = new Float64Array(N * N);
    // Dimensions do not change during a history. Refill the same factor
    // blocks and local right-hand sides on every Newton solve.
    const nc = this.nc;
    this.leaf = leaves.map(() => ({
      A: new Float64Array(NF * NF), Y: new Float64Array(NF * nc), C: new Float64Array(nc * NF),
      piv: new Int32Array(NF), y: new Float64Array(NF),
      // Sparsity of the current factors (factor, pattern).
      sparse: false, m: 0, cols: new Int32Array(nc), cn: 0, ca: new Int32Array(nc * NF), cr: new Int32Array(nc * NF),
      nf: 0, fk: new Int32Array(NF * NF), fr: new Int32Array(NF * NF), fv: new Float64Array(NF * NF),
      br: new Int32Array(NF * NF), bv: new Float64Array(NF * NF), bs: new Int32Array(NF), be: new Int32Array(NF),
      diag: new Float64Array(NF),
    }));
    this.S = new Float64Array(nc * nc); this.Sp = new Int32Array(nc);
    this.coreRhs = new Float64Array(nc);
    this.dx = new Float64Array(N);
    this.refine = null; // optional accuracy check after convergence, before committing any flow; it must not change any process
    this.ptc = false; // optional fallback for stiff planetary histories
    this.misses = 0; // steps that ended before Newton's method had settled
    this.carry = Infinity; // the substep limit at the end of the last whole step (step)
    this.start = new Float64Array(N); this.increment = new Float64Array(N); this.drift = new Float64Array(N); this.lastH = undefined; this.predicted = null; // step's first trial point
    this.calm = 0; // substeps settled since the last failure
    // Processes that solve for unknowns of their own inside their pool's
    // block (couple, mismatch, schur, adjust, advance), e.g. populations.
    this.coupled = procs.filter(p => typeof p.couple === 'function');
    this.coupling = false; this.coupledError = 0;
    this.delta = new Float64Array(N); this.moved = new Float64Array(N); this.saved = new Float64Array(N);
  }
  // Balance inventory changes against accepted flux, in inventory units.
  residual(h, smooth = 0) {
    const { order, R, F, c0, H } = this; R.fill(0);
    this.hNow = h;
    for (const f of this.flows) {
      if (f.channels && f.proc.flow === Reaction.prototype.flow) {
        const p = f.proc, x = p.extent(h);
        for (let i = 0; i < f.channels.length; i++) {
          const ch = f.channels[i];
          ch.value = x ? ch.n * x * p.depth / ch.holds : 0;
          R[ch.row] += ch.value;
        }
        continue;
      }
      const { rows, outputs } = f, no = outputs.length;
      if (f.transfer && f.proc.flow === TRANSFER_FLOW && rows.length === (f.rowA ? 1 : 0) + (f.rowB ? 1 : 0)) {
        f.proc.flowInto(f.rowA && f.rowA.base, f.rowB && f.rowB.base, R, f.rowA ? f.rowA.offset : 0, f.rowB ? f.rowB.offset : 0);
        continue;
      }
      for (let q = 0; q < rows.length; q++) clear(rows[q].base, outputs);
      if (f.transfer && f.proc.flow === TRANSFER_FLOW) f.proc.flowTo(f.rowA && f.rowA.base, f.rowB && f.rowB.base);
      else f.proc.flow(f.base, false, undefined, h, smooth);
      for (let q = 0; q < rows.length; q++) {
        const { offset, base } = rows[q];
        for (let t = 0; t < no; t++) { const i = outputs[t]; R[offset + i] += base[i]; }
      }
    }
    let worst = 0;
    for (let k = 0; k < order.length; k++) {
      const p = order[k];
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i, q = p.level(i);
        F[r] = q - c0[r] - h * R[r] / H[r];
        worst = Math.max(worst, Math.abs(F[r]) / tolerance(q, c0[r]));
      }
    }
    if (this.coupling) {
      let g = 0;
      for (const p of this.coupled) g = Math.max(g, p.mismatch());
      this.coupledError = g;
      worst = Math.max(worst, g);
    }
    return Number.isFinite(worst) ? worst : Infinity; // at most 1 once settled
  }
  // For rapid exchange the change in flux between adjacent representable
  // concentrations can exceed the ordinary residual tolerance. Stop only
  // if every unresolved row is within that rounding error and the whole
  // solution already meets the usual end-of-iteration acceptance test.
  atPrecision() {
    const { order, N, J, F, c0 } = this;
    if (this.coupling && !(this.coupledError <= 1)) return false;
    for (let k = 0; k < order.length; k++) {
      const pool = order[k];
      for (let i = 0; i < NF; i++) {
        const r = k * NF + i, error = Math.abs(F[r]);
        if (error <= tolerance(pool.level(i), c0[r])) continue;
        const slope = Math.abs(J[r * (N + 1)]);
        if (!Number.isFinite(slope)) return false;
        if (error <= slope * Math.abs(pool.level(i)) * Number.EPSILON) continue;
        if (!this.continuing) return false;
        // In a tightly coupled reaction, a single ulp of another
        // substrate can dominate the residual. Propagate the rounding
        // bound through this whole row, keeping the outer error test.
        let bound = 0;
        for (let j = 0; j < order.length; j++) {
          for (let t = 0; t < NF; t++) bound += Math.abs(J[r * N + j * NF + t] * order[j].level(t));
        }
        if (!Number.isFinite(bound) || error > bound * Number.EPSILON) return false;
      }
    }
    return true;
  }
  // dF/d(inventory), trying each concentration of each pool a little different in the processes that read it
  jacobian(h, relative = 1e-7, probe = 1e-200, smooth = 0) {
    const { order, J, N, H, original, raised } = this;
    // factor() reads only each leaf's own columns and the core's, and
    // nothing outside those blocks: leave the rest of J alone.
    const L = this.nl * NF;
    for (let l = 0; l < this.nl; l++) for (let r = l * NF; r < (l + 1) * NF; r++) {
      J.fill(0, r * N + l * NF, r * N + (l + 1) * NF);
      J.fill(0, r * N + L, (r + 1) * N);
    }
    J.fill(0, L * N);
    for (let r = 0; r < N; r++) J[r * N + r] = 1;
    for (let k = 0; k < order.length; k++) {
      const c = order[k].c, start = k * NF;
      original.set(c);
      for (let i = 0; i < NF; i++) raised[i] = c[i] + (relative * Math.abs(c[i]) + probe);
      if (this.coupling) for (let i = 0; i < NF; i++) {
        c[i] = raised[i]; this.delta[start + i] = order[k].change(i, original[i]); c[i] = original[i];
      }
      // Each column must accumulate in process order. Visiting all
      // columns of one process together also keeps its operands hot.
      for (const f of this.readers[k]) {
        const p = f.proc;
        if (p.independent) {
          c.set(raised);
          for (let q = 0; q < f.rows.length; q++) clear(f.rows[q].trial, f.outputs);
          if (f.transfer && p.flow === TRANSFER_FLOW) p.flowTo(f.rowA && f.rowA.trial, f.rowB && f.rowB.trial);
          else p.flow(f.trial);
          // Use the actual representable increment in the pool's array.
          for (const { offset, base, trial } of f.rows) for (let t = 0; t < f.inputs.length; t++) {
            const i = f.inputs[t], dv = trial[i] - base[i];
            if (dv && !p.unchanged?.(i)) J[(offset + i) * N + start + i] -= h * dv / order[k].change(i, original[i]) / H[offset + i];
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
              const dv = (x ? ch.n * x * p.depth / ch.holds : 0) - ch.value;
              if (dv) J[ch.row * N + col] -= h * dv / d / H[ch.row];
            }
          } else {
            for (let q = 0; q < f.rows.length; q++) clear(f.rows[q].trial, f.outputs);
            if (f.transfer && p.flow === TRANSFER_FLOW) p.flowTo(f.rowA && f.rowA.trial, f.rowB && f.rowB.trial);
            else p.flow(f.trial, true, i, h, smooth);
            for (const { offset, base, trial } of f.rows) for (let r = 0; r < f.outputs.length; r++) {
              const n = f.outputs[r], dv = trial[n] - base[n];
              if (dv) J[(offset + n) * N + col] -= h * dv / d / H[offset + n];
            }
          }
          c[i] = v;
        }
      }
    }
    if (this.coupling) for (const p of this.coupled) p.schur(J, N, H, h, this.delta, this.at.get(p.pool) * NF);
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
  step(h, more = false, depth = 0, allowLocal = true) {
    if (depth) return this.solveStep(h, more, depth, allowLocal);
    // Successive whole steps often repeat the same change: the biomes draw
    // the air's CO2 down through fast exchange and the carbon cycle refills
    // it between steps. Start Newton's method from the last step's change
    // (same length only). This moves only the first trial point, never the
    // equations, the tolerance or the acceptance tests. Keep the change in
    // Newton's own unknowns (level): a conserving step stays conserving.
    const { order } = this, start = this.start;
    for (let k = 0; k < order.length; k++) { const p = order[k]; for (let i = 0; i < NF; i++) start[k * NF + i] = p.level(i); }
    this.predicted = this.lastH === h ? this.increment : null;
    const drift = this.drift.fill(0);
    const out = this.solveStep(h, more, depth, allowLocal);
    this.carry = this.maxStep < h ? this.maxStep : Infinity;
    // Predict what the accepted fluxes moved (h R / holds), leaving out
    // the residual each substep was accepted with. A start accepted as it
    // stands would otherwise carry that error into the next prediction,
    // and a closed balance would drift a little further every step.
    const inc = this.increment;
    for (let k = 0; k < order.length; k++) { const p = order[k]; for (let i = 0; i < NF; i++) { const r = k * NF + i; inc[r] = p.level(i) - start[r] - drift[r]; } }
    this.lastH = h; this.predicted = null;
    return out;
  }
  solveStep(h, more, depth, allowLocal) {
    const { order, c0, H, F } = this;
    if (depth === 0) {
      this.rejects = 0; this.substeps = 0; this.calm = 0;
      // A transient usually lasts several whole steps. Start from twice the
      // substep the last one ended on, rather than rediscovering the limit
      // by failing at every larger size first, and rescue a failed solve
      // only at sizes that settled then: above them, split straight away.
      this.known = this.carry;
      this.maxStep = this.carry < Infinity ? 2 * this.carry : Infinity;
      this.trend = null;
      this.continuing = false;
    }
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
        c0[k * NF + i] = p.level(i);
        H[k * NF + i] = p.scale(i);
      }
    }
    if (depth === 0 && this.predicted) {
      const inc = this.predicted; this.predicted = null;
      for (let k = 0; k < order.length; k++) { const p = order[k]; for (let i = 0; i < NF; i++) { const r = k * NF + i; writeLevel(p, i, Math.max(c0[r] + inc[r], 1e-3 * c0[r])); } }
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
    // Processes with unknowns of their own (couple) solve them with the
    // pools in this iteration only. Every rescue below goes back to the
    // processes' own fluxes at the trial concentrations.
    this.couple(true);
    // Newton's method with one Jacobian for as long as it keeps closing in fast, from step to step, the bulk being nearly linear
    let n = 0, was = Infinity, was2 = Infinity, e, valid = true, cancel, leaf, revisions = 0, stalls = 0, stalled = false;
    for (; n < 16; n++) {
      e = this.residual(h);
      if (e <= 1 || (n >= 2 && e <= UNSETTLED && this.atPrecision())) {
        // Coupled reactions can return food during a local pulse. Feed
        // the solved rates back to its provisional history, then require
        // convergence from scratch. Bound the number of corrections
        // before reverting to the ordinary coupled solve.
        if (leaf && revisions < 4 && this.revisePulse?.(leaf, h, this.R.subarray(this.at.get(leaf) * NF))) {
          revisions++;
          n = -1;
          was = was2 = Infinity;
          this.h = undefined;
          continue;
        }
        break;
      }
      // A food pulse in a single isolated water body can switch from
      // growth to starvation and back on successive Newton trials. Try
      // resolving that site's exchanges on a finer clock. Require the
      // coupled residual and accuracy checks again before committing.
      if (n >= 3 && !depth && !more && allowLocal && this.subcycle && e > UNSETTLED && e > 0.03 * was) {
        const pool = this.dominantLeaf(e);
        if (pool) {
          allowLocal = false;
          cancel = this.subcycle(pool, h);
          if (cancel) { leaf = pool; this.h = undefined; stalls = 0; continue; }
          // A declined attempt may have reused the process's scratch
          // space. Restore the base fluxes before differencing them.
          this.residual(h);
        }
      }
      // Once subdivision is necessary, the first Newton prediction can
      // already show that activity changes too much for one interval.
      // Use that prediction only to request smaller steps, at every
      // substep: a binary subdivision tries each larger interval before
      // the ones it accepts. refine only reads the processes, so the
      // base fluxes stay valid if continuing.
      if (depth && depth < MAX_DEPTH && n === 1 && this.refine) {
        if (this.refine(h)) {
          for (const p of order) p.c.set(p.c0);
          return this.split(h, more, depth);
        }
      }
      // Once a transient is underway a stalled local site can often
      // settle in two shorter steps. In a sustained stall, keep that
      // smaller limit across siblings. Deep failures still reach the
      // full Newton rescue sequence.
      if (depth && depth < 16 && this.substeps && this.refine && (this.rejects < 32 || this.continuing)
          && n >= 5 && e > UNSETTLED && e > 0.5 * was && this.dominantLeaf(e)) {
        // Near ATP maintenance, repeated halving can cross the same
        // growth/starvation boundary thousands of times. Once the stall
        // persists, backtrack the correction before shortening time again.
        if (this.continuing && this.ptc) {
          this.couple(false);
          if (this.retry(h, FINE * ABS_TOL, true)) break;
        }
        this.rejects++;
        if (this.continuing) this.maxStep = h / 2;
        for (const p of order) p.c.set(p.c0);
        return this.split(h, more, depth);
      }
      // Newton's method that has twice running failed to halve an error
      // beyond UNSETTLED, even after the kink prediction (n >= 4) has had
      // a chance, is cycling or crawling far from any solution: give its
      // remaining iterations to the rescues and splits.
      // Compare with the better of the last two errors, so that a 2-cycle
      // (high, low, high, ...) counts as a stall too.
      stalls = e > UNSETTLED && e > 0.5 * Math.min(was, was2) ? stalls + 1 : 0;
      if (n >= 6 && stalls >= 2) { stalled = true; break; }
      if (h !== this.h || e > 0.03 * was) { this.jacobian(h, n >= 4 ? FINE : undefined); this.factor(); this.h = h; }
      was2 = was; was = e;
      valid = this.correct(n >= 4 ? this.predict : undefined);
      if (!valid) break;
    }
    // Newton convergence certifies the implicit endpoint only. Before
    // committing any flow (or trying expensive fallbacks), check whether
    // the endpoint rates can represent the interval. Accuracy splits do
    // not lower the step limit once the transient has passed.
    let settled = valid && n < 16 && !stalled;
    if (!settled) {
      this.misses++;
      // Short steps can hide an alternation between living and dead
      // cells under the loose last-iteration tolerance. In a transient
      // require normal convergence before accepting an undamped trial.
      if (valid) {
        e = this.residual(h);
        settled = e <= 1 || (e <= UNSETTLED && (!this.rejects || this.atPrecision()));
      }
    }
    let refine = this.refine?.(h);
    if (cancel && (!settled || refine)) {
      cancel();
      for (const p of order) p.c.set(p.c0);
      this.h = undefined;
      return this.step(h, more, depth, false);
    }
    if (!settled && (!refine || depth === MAX_DEPTH)) {
      this.couple(false);
      // The relative probe vanishes in exhausted pools. An absolute
      // increment scaled by the residual tolerance can reveal a slope
      // hidden by cancellation against a replenishing flux. Only the
      // Jacobian uses this increment, never the acceptance test.
      // For sustained stalls such as alternating growth constraints,
      // remember the local trend. Try smoothing on the same schedule
      // as stabilization instead of at every failed subdivision.
      this.continuing = !!(this.refine && this.substeps && this.rejects >= 16);
      const rescue = h <= this.known;
      settled = rescue && ((this.continuing && this.rejects % PROBE_INTERVAL === 0 && this.continueGrowth(h))
        || this.retry(h, FINE * ABS_TOL) || (this.ptc && this.stabilize(h))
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
      if (settled) refine = this.refine?.(h);
      else {
        // Halve the substep limit after every failure, and grow it again
        // only after a run of successes (calm), rather than after a fixed
        // number of failures and substeps.
        this.rejects++;
        this.maxStep = Math.min(this.maxStep, h / 2);
        this.known = Math.min(this.known, h / 2);
        this.calm = 0;
      }
    }
    if (!settled || refine) {
      for (const p of order) p.c.set(p.c0);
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
      cancel?.();
      for (const p of order) p.c.set(p.c0);
      this.h = undefined;
      return this.step(h, more, depth, allowLocal);
    }
    if (!this.conserve(h)) {
      this.rejects++;
      this.maxStep = Math.min(this.maxStep, h / 2);
      this.known = Math.min(this.known, h / 2);
      this.calm = 0;
      cancel?.();
      for (const p of order) p.c.set(p.c0);
      return this.split(h, more, depth);
    }
    if (this.continuing && h) {
      this.trend ??= new Float64Array(this.N);
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++)
        this.trend[k * NF + i] = (order[k].level(i) - c0[k * NF + i]) / h;
    }
    this.substeps++;
    for (let r = 0; r < this.N; r++) this.drift[r] += F[r];
    // A pending sibling can be smaller than the raised limit. Keep the
    // increase until the recursion reaches a larger interval or it fails.
    // Raise it after every 8 substeps that settled since the last failure,
    // as often as a sustained stall that set a provisional limit needs.
    if (++this.calm % 8 === 0) this.maxStep *= 2;
    for (const p of order) for (let i = 0; i < NF; i++) if (p.c[i] < 0) p.c[i] = 0; // what is left of rounding below nothing
    for (const { proc, destinations } of this.flows) proc.record(destinations.get(proc.a || proc.pool)?.base, h, more);
    this.couple(false);
    return F;
  }
  // An endpoint can be accepted beyond tolerance: near enough to the
  // implicit one (UNSETTLED) after a stall, or where a single rounding of
  // one input moves another pool's fluxes by more than its tolerance.
  // record() books the fluxes of the accepted residual, so the pools
  // would gain or lose the rest of it. Such an endpoint solves no pool:
  // move every one to exactly the change those fluxes make, by at most
  // its residual, unless rounding of its own level explains the residual
  // (atPrecision): through its own steep flux the implicit level is the
  // closer one. Split a step that would empty a pool instead.
  conserve(h) {
    const { order, F, R, c0, H, J, N } = this, last = order.length * NF;
    const own = r => Math.abs(F[r]) <= Math.abs(J[r * (N + 1)] * order[Math.floor(r / NF)].level(r % NF)) * Number.EPSILON;
    let loose = false;
    for (let r = 0; r < last && !loose; r++)
      loose = Math.abs(F[r]) > tolerance(order[Math.floor(r / NF)].level(r % NF), c0[r]) && !own(r);
    if (!loose) return true;
    for (let r = 0; r < last; r++) if (!own(r) && c0[r] + h * R[r] / H[r] < -tolerance(0, c0[r])) return false;
    for (let r = 0; r < last; r++) {
      if (!F[r] || own(r)) continue;
      const pool = order[Math.floor(r / NF)], i = r % NF;
      writeLevel(pool, i, Math.max(0, c0[r] + h * R[r] / H[r]));
      F[r] = pool.level(i) - c0[r] - h * R[r] / H[r];
    }
    return true;
  }
  couple(on) {
    if (!this.coupled.length || (!on && !this.coupling)) return;
    this.coupling = on;
    for (const p of this.coupled) p.couple(on);
  }
  split(h, more, depth) {
    if (depth < MAX_DEPTH && this.rejects <= 512 && this.substeps < 16384) {
      const skipped = this.skipped;
      this.step(h / 2, more, depth + 1);
      if (this.skipped === skipped) this.step(h / 2, true, depth + 1);
    } else {
      this.skipped = (this.skipped || 0) + 1;
      this.couple(false);
      for (const q of this.procs) q.record(null, 0, more);
    }
    return this.F;
  }
  // Before subdividing beyond 1/256 of a step, try continuation. Follow the solution of
  // amount(c) - amount(c0) = t R(c) from very small t to h. Keep c0 fixed:
  // these are initial guesses, only the final solution advances time.
  continueStep(h) {
    const { order } = this;
    for (const p of order) p.c.set(p.c0);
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
  correct(predict) {
    const coupling = this.coupling, { F, H } = this;
    let dx;
    if (coupling) {
      this.saved.set(F);
      for (const p of this.coupled) p.adjust(F, this.hNow, H, this.at.get(p.pool) * NF);
      dx = this.solve();
      F.set(this.saved);
    } else dx = this.solve();
    // A kink in a rate law can make Newton alternate across the kink.
    // On slow convergence let the process suggest a better trial point.
    // This never changes the residual, acceptance test, or recorded flux.
    predict?.(dx);
    for (let k = 0; k < this.order.length; k++) {
      const p = this.order[k];
      for (let i = 0; i < NF; i++) {
        const q = p.level(i), v = q + dx[k * NF + i];
        // Stiff exchange can overflow a Newton correction. Retry from
        // the opening pools before a rate expression sees an invalid trial.
        if (!validTrial(v)) {
          this.h = undefined;
          for (const p of this.order) p.c.set(p.c0);
          return false;
        }
        writeLevel(p, i, Math.max(v, 1e-3 * q));
        if (coupling) this.moved[k * NF + i] = p.level(i) - q;
      }
    }
    if (coupling) for (const p of this.coupled) p.advance(this.moved, this.at.get(p.pool) * NF);
    return true;
  }
  // Large cohorts can alternate between two limiting nutrients on
  // successive Newton iterations. Approach the sharp minimum through
  // progressively narrower rounded ones. Only the original equations
  // may accept a step, and only their fluxes reach record().
  continueGrowth(h) {
    for (const p of this.order) p.c.set(p.c0);
    this.h = undefined; // never reuse a regularised factorisation
    for (const smooth of [0.3, 0.1, 0.03, 0.01, 0.003, 0.001, 0]) {
      for (let n = 0; n < 9; n++) {
        if (this.residual(h, smooth) <= 1) break;
        this.jacobian(h, undefined, undefined, smooth);
        this.factor();
        if (!this.correct()) return false;
      }
    }
    return this.residual(h) <= 1;
  }
  // Near depletion a clipped Newton step can alternate between two concentrations.
  // Retry from the original pools with a fresh Jacobian and backtrack until the
  // residual decreases. Only split the time step if this also fails.
  retry(h, probe, extend = false) {
    const { order, N } = this, base = new Float64Array(N);
    for (const p of order) p.c.set(p.c0);
    let e = this.residual(h);
    for (let n = 0; n < 48 && e > 1; n++) {
      this.jacobian(h, FINE, probe); this.factor(); this.h = h;
      // Within UNSETTLED and limited by rounding: no correction can do better.
      if (e <= UNSETTLED && this.atPrecision()) break;
      const dx = this.solve();
      for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) base[k * NF + i] = order[k].level(i);
      let next;
      // Shorten the entire correction before a scarce reactant would go
      // negative. Clipping that row alone breaks coupled transfer balances.
      let limit = 1;
      for (let i = 0; i < N; i++) if (dx[i] < 0 && base[i] > 1e-25) limit = Math.min(limit, -0.99 * base[i] / dx[i]);
      // Near maintenance a tiny change in ATP can switch a whole
      // population between growth and starvation. On the final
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
        next = this.residual(h);
        if (next < e) break;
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
    for (const p of this.order) p.c.set(p.c0);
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
      this.jacobian(h, FINE);
      const boost = n < 48 ? 2 ** (40 - n) : 0;
      for (let i = 0; i < this.N; i++) this.J[i * (this.N + 1)] += boost;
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
  // A leaf block holds a few dozen of its 324 entries and touches only some
  // core compounds. Visit only the nonzero terms, in the order the dense
  // loops would, so every nonzero partial sum is the same as theirs.
  factor() {
    const { J, N, nl, nc, S } = this, L = nl * NF;
    for (let a = 0; a < nc; a++) for (let b = 0; b < nc; b++) S[a * nc + b] = J[(L + a) * N + L + b];
    for (let l = 0; l < nl; l++) {
      const o = l * NF, leaf = this.leaf[l], { A, Y, C, piv, cols } = leaf;
      let finite = true;
      for (let r = 0; r < NF; r++) {
        const row = (o + r) * N;
        for (let q = 0; q < NF; q++) A[r * NF + q] = J[row + o + q];
        for (let b = 0; b < nc; b++) { const v = Y[r * nc + b] = J[row + L + b]; if (!Number.isFinite(v)) finite = false; }
      }
      let cn = 0;
      for (let a = 0; a < nc; a++) {
        const row = (L + a) * N;
        for (let r = 0; r < NF; r++) {
          const v = C[a * NF + r] = J[row + o + r];
          if (v) { leaf.ca[cn] = a; leaf.cr[cn] = r; cn++; }
          if (!Number.isFinite(v)) finite = false;
        }
      }
      leaf.cn = cn;
      lu(A, NF, piv);
      for (let k = 0; k < NF * NF; k++) if (!Number.isFinite(A[k])) finite = false;
      leaf.sparse = finite;
      if (!finite) {
        // Keep the dense arithmetic, including any NaN it propagates.
        luSolve(A, piv, NF, Y, nc);
        for (let a = 0; a < nc; a++) for (let r = 0; r < NF; r++) { const Ca = C[a * NF + r]; if (Ca) for (let b = 0; b < nc; b++) S[a * nc + b] -= Ca * Y[r * nc + b]; }
        continue;
      }
      pattern(A, NF, leaf);
      // A column of B with no entries stays zero through the solve.
      let m = 0;
      for (let b = 0; b < nc; b++) {
        let any = false;
        for (let r = 0; r < NF; r++) if (Y[r * nc + b]) { any = true; break; }
        if (any) cols[m++] = b;
      }
      leaf.m = m;
      sparseSolve(leaf, piv, Y, nc, cols, m);
      for (let t = 0; t < cn; t++) {
        const a = leaf.ca[t], r = leaf.cr[t], Ca = C[a * NF + r];
        for (let j = 0; j < m; j++) { const b = cols[j]; S[a * nc + b] -= Ca * Y[r * nc + b]; }
      }
    }
    lu(S, nc, this.Sp);
  }
  // Solve J dx = -F with them: each leaf on its own, then the core with what the leaves leave it, then the leaves again
  solve() {
    const { F, nl, nc, leaf: leaves } = this, L = nl * NF, g = this.coreRhs, dx = this.dx;
    for (let a = 0; a < nc; a++) g[a] = F[L + a];
    for (let l = 0; l < nl; l++) {
      const leaf = leaves[l], { A, piv, C, y } = leaf;
      let finite = true;
      for (let i = 0; i < NF; i++) { const v = y[i] = F[l * NF + i]; if (!Number.isFinite(v)) finite = false; }
      if (leaf.sparse && finite) {
        sparseSolve(leaf, piv, y, 1, ONE, 1);
        for (let i = 0; i < NF; i++) if (!Number.isFinite(y[i])) finite = false;
      } else luSolve(A, piv, NF, y, 1);
      if (leaf.sparse && finite) {
        // Each core row subtracts its own sum, accumulated in leaf order.
        for (let t = 0, cn = leaf.cn; t < cn;) {
          const a = leaf.ca[t];
          let s = 0;
          for (; t < cn && leaf.ca[t] === a; t++) { const r = leaf.cr[t]; s += C[a * NF + r] * y[r]; }
          g[a] -= s;
        }
      } else for (let a = 0; a < nc; a++) { let s = 0; for (let r = 0; r < NF; r++) s += C[a * NF + r] * y[r]; g[a] -= s; }
    }
    for (let a = 0; a < nc; a++) g[a] = -g[a]; luSolve(this.S, this.Sp, nc, g, 1);
    let finite = true;
    for (let a = 0; a < nc; a++) { dx[L + a] = g[a]; if (!Number.isFinite(g[a])) finite = false; }
    for (let l = 0; l < nl; l++) {
      const leaf = leaves[l], { Y, y, cols } = leaf, m = leaf.sparse && finite ? leaf.m : -1;
      for (let r = 0; r < NF; r++) {
        let s = y[r];
        if (m < 0) for (let b = 0; b < nc; b++) s += Y[r * nc + b] * g[b];
        else for (let j = 0; j < m; j++) { const b = cols[j]; s += Y[r * nc + b] * g[b]; }
        dx[l * NF + r] = -s;
      }
    }
    return dx;
  }
}
const ONE = Int32Array.of(0);
// The nonzero multipliers of LU factors, in the order luSolve applies them.
function pattern(A, n, o) {
  let f = 0, b = 0;
  for (let k = 0; k < n; k++) for (let r = k + 1; r < n; r++) {
    const v = A[r * n + k];
    if (v) { o.fk[f] = k; o.fr[f] = r; o.fv[f] = v; f++; }
  }
  for (let k = n - 1; k >= 0; k--) {
    o.bs[k] = b;
    for (let r = k + 1; r < n; r++) {
      const v = A[k * n + r];
      if (v) { o.br[b] = r; o.bv[b] = v; b++; }
    }
    o.be[k] = b;
    o.diag[k] = A[k * n + k];
  }
  o.nf = f;
}
// luSolve for the listed columns of B (row stride m), skipping the zero
// multipliers that luSolve itself skips.
function sparseSolve(o, piv, B, stride, cols, m) {
  const n = NF, { fk, fr, fv, br, bv, bs, be, diag } = o;
  for (let k = 0; k < n; k++) {
    const p = piv[k];
    if (p !== k) for (let j = 0; j < m; j++) { const q = cols[j], t = B[k * stride + q]; B[k * stride + q] = B[p * stride + q]; B[p * stride + q] = t; }
  }
  for (let t = 0, nf = o.nf; t < nf; t++) {
    const k = fk[t] * stride, r = fr[t] * stride, f = fv[t];
    for (let j = 0; j < m; j++) { const q = cols[j]; B[r + q] -= f * B[k + q]; }
  }
  for (let k = n - 1; k >= 0; k--) {
    const d = diag[k], row = k * stride;
    for (let t = bs[k]; t < be[k]; t++) {
      const r = br[t] * stride, f = bv[t];
      for (let j = 0; j < m; j++) { const q = cols[j]; B[row + q] -= f * B[r + q]; }
    }
    for (let j = 0; j < m; j++) { const q = cols[j]; B[row + q] = d ? B[row + q] / d : 0; }
  }
}
// LU factors of the n by n matrix A, in place, with partial pivoting; and solving with them for the m columns of B, in place
function lu(A, n, piv) {
  for (let k = 0; k < n; k++) {
    let p = k, m = Math.abs(A[k * n + k]); for (let r = k + 1; r < n; r++) { const v = Math.abs(A[r * n + k]); if (v > m) { m = v; p = r; } }
    piv[k] = p; if (p !== k) for (let q = 0; q < n; q++) { const t = A[k * n + q]; A[k * n + q] = A[p * n + q]; A[p * n + q] = t; }
    const d = A[k * n + k]; if (!d) continue;
    for (let r = k + 1; r < n; r++) { const f = (A[r * n + k] /= d); if (f) for (let q = k + 1; q < n; q++) A[r * n + q] -= f * A[k * n + q]; }
  }
}
function luSolve(A, piv, n, B, m) {
  if (m === 1) {
    // The right-hand side of a Newton correction is a single vector.
    for (let k = 0; k < n; k++) {
      const p = piv[k];
      if (p !== k) { const t = B[k]; B[k] = B[p]; B[p] = t; }
    }
    for (let k = 0; k < n; k++) for (let r = k + 1; r < n; r++) {
      const f = A[r * n + k];
      if (f) B[r] -= f * B[k];
    }
    for (let k = n - 1; k >= 0; k--) {
      const d = A[k * n + k];
      let v = B[k];
      for (let r = k + 1; r < n; r++) {
        const f = A[k * n + r];
        if (f) v -= f * B[r];
      }
      B[k] = d ? v / d : 0;
    }
    return;
  }
  for (let k = 0; k < n; k++) { const p = piv[k]; if (p !== k) for (let q = 0; q < m; q++) { const t = B[k * m + q]; B[k * m + q] = B[p * m + q]; B[p * m + q] = t; } }
  for (let k = 0; k < n; k++) for (let r = k + 1; r < n; r++) { const f = A[r * n + k]; if (f) for (let q = 0; q < m; q++) B[r * m + q] -= f * B[k * m + q]; }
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

// A pool of many patches side by side, each with its own concentrations, as the window's water is, square by square (world.js):
// F holds each compound's concentration in every square. Transfers to and from it run square by square.
export class Grid {
  constructor(id, F, o = {}) { this.id = id; this.F = F; this.depth = o.depth ?? 1; }
}
