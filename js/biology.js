// The planet passes these factories to the geology engine. Data may select
// a named call, but cannot import code or write directly to a reservoir.
import { CHEM, IX, NF, HOLDS } from './chem.js';
import { CellBudget } from './cell.js';
import { Pool, Transfer } from './bulk.js';
import { WATERS } from './hydrology.js';
import { geology, ecology } from './geology.js';

const { ocean } = geology;
const { squareM3:M3_PER_SQUARE } = ecology;
// Food released by dead cells, sampled by the local window.
export const MADE = [IX.glc, IX.aa, IX.fa, IX.ace, IX.nuc];

export const biology = Object.freeze({
  population: (planet,id) => new Life(planet,id),
});

// What a biome's species do to its water, all of it out of sight: each what its exchange has it do (freshen), for as many cells as it
// has and as fast as the water lets them, and its dead, as many as are dying (deaths), coming apart into what they were built of and
// their stores (a species' mass), as cells in sight do (World.lyse).
export class Life {
  #accepted = new Map();
  #pulse;
  #flux = new Float64Array(NF);
  #available = new Float64Array(NF);
  #before = new Float64Array(NF); // the substep's start, for refine()
  #per = new Float64Array(NF); // flux scale for each compound, this evaluation
  // One bit per compound (NF = 18). For larger sets a bit collision
  // only triggers an extra evaluation, never skipping a needed one.
  #limited = 0;
  #active = [];
  // Whether the last flow() was a residual that record() can book.
  #fresh = false;
  // Newton solves of the coupled bulk system (couple) carry each attached
  // population's log change as an unknown. #round marks one solve attempt.
  #round = 0;
  coupling = false;
  constructor(planet, k) { this.P = planet; this.k = k; this.pool = planet.water[k]; this.reads = [this.pool]; this.dead = planet.dead[k]; this.water = 0; }
  // Species IDs are local to the thread. Founder order within a biome
  // is seeded and shared by the two copies.
  opening() {
    return { water: this.water, rows: this.P.living(this.k).map(s => ({
      pop: s.pop, capacity: s.capacity, dying: s.dying, aggregation: s.aggregation, accepted: this.#accepted.get(s),
    })) };
  }
  matches({ rows }) {
    const living = this.P.living(this.k);
    return rows.length === living.length && living.every((s, i) =>
      s.pop === rows[i].pop && s.capacity === rows[i].capacity && s.dying === rows[i].dying &&
      s.aggregation === rows[i].aggregation);
  }
  acceptOpening({ water, rows }) {
    this.record(null, 0, false);
    this.water = water;
    this.P.living(this.k).forEach((s, i) => {
      if (rows[i].accepted) this.#accepted.set(s, rows[i].accepted);
    });
  }
  #prepare(assay) {
    if (assay.scratch?.q !== assay.q) {
      assay.scratch = new CellBudget(assay.q);
      assay.scratch.base = new Float64Array(NF);
    }
    return assay.scratch;
  }
  #concentrations() {
    const p = this.pool, available = this.#available;
    for (let i = 0; i < NF; i++) available[i] = p.amount(i) / p.depth;
    return available;
  }
  *#booked() {
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      yield [s, ex.bookedRate, ex.booked, ex.bookedWater, ex.bookedStarve];
    }
  }
  *going() {
    const available = this.#concentrations();
    for (const s of this.P.living(this.k, false)) {
      if (!(s.ex && s.mass && s.pop > 0)) continue;
      const ex = this.#prepare(s.ex);
      ex.evaluate(s.ex.c, available);
      yield [s, ex.rate, ex.net, ex.water, ex.starve];
    }
  }
  // Density in one patch for a single cell anywhere in this habitat.
  // Use the whole physical volume, including patches outside the map.
  get oneCell() {
    return this.P.world.F[0].length * M3_PER_SQUARE / (this.P.biologyMultiplier * this.P.volume(this.k) * ocean.area * ocean.mixedMetres);
  }
  // Integrate constant per-cell rates over the biological time represented
  // by this chemistry substep. At capacity, further births displace cells.
  // Keep the endpoint separate from gross counts (billions of turnovers).
  census(s, rate, starve, h, a = this.#accepted.get(s), trial = false) {
    const start = a?.pop ?? s.pop;
    const duration = h * this.P.turnover, net = rate - starve - (s.dying ?? 0);
    const limit = s.capacity ?? Infinity;
    const one = this.oneCell;
    const initial = start < one ? 0 : Math.min(start, limit);
    let pop = initial, seconds = initial * duration, change = initial - start;
    let excess = 0;
    if (initial && s.aggregation) {
      // dN/dt = net N − k N². Its integral gives the same cell-time
      // to food consumption, respiration, births and deaths. Only phages
      // can impose an additional finite limit on a suspended population.
      const k = s.aggregation, b = k * initial;
      const fill = net > k * limit
        ? Math.log1p((limit - initial) * net / (initial * (net - k * limit))) / net
        : Infinity;
      const t = Math.min(duration, fill), z = net * t;
      if (z > 40) {
        // A rare founder may still be far below equilibrium after 40
        // e-foldings. Evaluate log(1 + b expm1(z)/net) without overflow.
        const r = Math.log(b / net) + z + Math.log1p(-Math.exp(-z));
        const log = Math.max(0, r) + Math.log1p(Math.exp(-Math.abs(r)));
        seconds = log / k;
        pop = (net / k) * (-Math.expm1(-log)) / (-Math.expm1(-z));
        change += pop - initial;
      } else {
        const f = z ? Math.expm1(z) / net : t;
        seconds = Math.log1p(b * f) / k;
        pop = initial * Math.exp(z) / (1 + b * f);
        // Preserve trace uptake when the inventories are nearly equal.
        change += initial * ((net - b) * f / (1 + b * f));
      }
      if (t === fill) {
        pop = limit;
        change = limit - start;
        const held = (duration - t) * limit;
        seconds += held;
        excess = held * (net - k * limit);
      }
      excess += start - initial;
    } else if (initial && net) {
      // Adjacent populations can have the same rounded logarithm.
      // Subtracting rounded logs then gives zero time to reach capacity,
      // and dividing the apparent gain by a tiny net rate invents cell-time.
      // For large ratios use separate logs so the ratio cannot overflow.
      const fill = net <= 0 || limit === Infinity ? Infinity : (limit < 2 * initial
        ? Math.log1p((limit - initial) / initial)
        : Math.log(limit) - Math.log(initial)) / net;
      const t = Math.min(duration, fill);
      const z = net * t;
      let gain;
      if (trial && limit === Infinity && z > 1) {
        // Extrapolate along the tangent at one e-fold for Newton trials.
        // refine() subdivides before accepting a step in this regime.
        pop = initial * Math.E * z;
        gain = pop - initial;
      } else if (t === fill || z > 700) {
        // A tiny remnant can regrow even when exp(z) would overflow.
        pop = t === fill ? limit : Math.exp(Math.log(initial) + z);
        gain = pop - initial;
      } else {
        pop = initial * Math.exp(z);
        // Subtracting two large populations loses trace nutrient uptake
        // and gives the chemistry solver a discontinuous growth rate.
        gain = initial * Math.expm1(z);
      }
      change += gain;
      seconds = gain / net + (duration - t) * pop;
    }
    // A dwindling cohort can no longer reproduce once fewer than one
    // cell remains across the whole biome. Release its last biomass in
    // the same stock change used for the chemistry and death ledgers.
    if (pop < one) { pop = 0; change = -start; }
    const born = rate * seconds, dead = Math.max(0, born - change);
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    const intrinsic = s.aggregation ? Math.max(0, dead - excess) : (starve + (s.dying ?? 0)) * seconds;
    return { pop, seconds, born, dead, intrinsic, change, retired: old - left, left };
  }
  // Attached populations of at least a cell, which grow exponentially up
  // to their space (capacity) and decay below maintenance, solve for
  // their log change u with the chemistry. Suspended cells limit
  // themselves by aggregation and keep the census of the trial water.
  #couples(s, a) {
    const limit = s.capacity;
    return !s.aggregation && limit < Infinity && Math.min(a?.pop ?? s.pop, limit) >= this.oneCell;
  }
  // log(limit / initial), the largest log change, as census() finds it.
  #ceiling(limit, initial) {
    return limit < 2 * initial ? Math.log1p((limit - initial) / initial) : Math.log(limit) - Math.log(initial);
  }
  // The census law for the log change at the current rates.
  #target(s, rate, starve, h, a) {
    const initial = Math.min(a?.pop ?? s.pop, s.capacity);
    const z = (rate - starve - (s.dying ?? 0)) * (h * this.P.turnover);
    return Math.min(this.#ceiling(s.capacity, initial), z);
  }
  // The solver varies log growth u and food independently. Below the
  // attachment limit, cell-time depends only on u (the logarithmic mean
  // of the two populations). Letting a food probe start a plateau at an
  // arbitrary trial population creates a kink in the Jacobian. Only at
  // capacity can growth finish early and leave the population constant.
  #coupledCensus(s, rate, starve, h, a, u, floor = true) {
    const start = a?.pop ?? s.pop, limit = s.capacity, initial = Math.min(start, limit);
    const duration = h * this.P.turnover, net = rate - starve - (s.dying ?? 0);
    const top = this.#ceiling(limit, initial);
    let pop, gain;
    if (u >= top) { u = top; pop = limit; gain = limit - initial; }
    else { gain = initial * Math.expm1(u); pop = initial + gain; }
    const seconds = u === top && net > 0 && u > 0 && net * duration > u
      ? gain / net + (duration - u / net) * pop
      : (u ? duration * gain / u : duration * initial);
    let change = pop - start;
    if (floor && pop < this.oneCell) { pop = 0; change = -start; }
    const born = rate * seconds, dead = Math.max(0, born - change);
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    const intrinsic = (starve + (s.dying ?? 0)) * seconds;
    return { pop, seconds, born, dead, intrinsic, change, retired: old - left, left };
  }
  // How this population's fluxes (as flow() hands them over) change with
  // its log change at fixed rates, by a difference of the flux in flow().
  #slope(s, ex, h, a, previous, per) {
    const dR = ex.dR, initial = Math.min(a?.pop ?? s.pop, s.capacity), top = this.#ceiling(s.capacity, initial);
    if (ex.u < top && initial * Math.exp(ex.u) < this.oneCell) { dR.fill(0); return; }
    let d = 1e-7 * Math.max(1, Math.abs(ex.u));
    if (ex.u + d > top) d = -d;
    const { seconds, retired, change } = this.#coupledCensus(s, ex.rate, ex.starve, h, a, ex.u + d, false);
    for (let i = 0; i < NF; i++) {
      const body = ex.bodyAt(i), stock = retired * (previous[i] - body) - body * change;
      const v = seconds * ex.chemistry[i] + stock;
      dR[i] = ((v ? v / per[i] : 0) - ex.base[i]) / d;
    }
  }
  // The bulk solver's side of the coupled populations. Each population
  // adds one equation, G = u - U(water) = 0, to the rows of its own pool.
  // The solver eliminates it from each Newton step: its pool's block of
  // the Jacobian gains J_cu dU (schur), the right-hand side J_cu G
  // (adjust), and u then follows the linearized law (advance).
  couple(on) {
    this.coupling = on;
    if (on) this.#round++;
  }
  // Largest |G| relative to its tolerance: the law's own change across
  // the concentrations' tolerance (1e-8 of each limiting level), at least
  // 1e-8 of an e-fold. A population below one cell at both ends is gone.
  mismatch() {
    if (!this.coupling || this.#pulse) return 0;
    let worst = 0;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const G = ex.u - ex.U;
      if (!G) continue;
      const gone = Math.log(this.oneCell / Math.min(ex.prev?.pop ?? s.pop, s.capacity));
      if (ex.u < gone && ex.U < gone) continue;
      worst = Math.max(worst, Math.abs(G) / (1e-8 * (1 + (ex.sens ?? 0))));
    }
    return worst;
  }
  schur(J, N, H, h, delta, off) {
    if (!this.coupling || this.#pulse) return;
    const w = this.pool;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const dU = ex.dU ??= new Float64Array(NF), trials = ex.trials, dR = ex.dR;
      let sens = 0;
      for (let j = 0; j < NF; j++) {
        const d = delta[off + j];
        dU[j] = (ex.limited & (1 << j)) && d ? (trials[j] - ex.U) / d : 0;
        sens += Math.abs(dU[j] * w.level(j));
      }
      ex.sens = sens;
      for (let r = 0; r < NF; r++) {
        if (!dR[r]) continue;
        const f = h * dR[r] / H[off + r], row = (off + r) * N + off;
        for (let j = 0; j < NF; j++) if (dU[j]) J[row + j] -= f * dU[j];
      }
    }
  }
  adjust(F, h, H, off) {
    if (!this.coupling || this.#pulse) return;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const G = ex.u - ex.U, dR = ex.dR;
      if (G) for (let r = 0; r < NF; r++) if (dR[r]) F[off + r] += h * dR[r] / H[off + r] * G;
    }
  }
  advance(moved, off) {
    if (!this.coupling || this.#pulse) return;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      let u = ex.U;
      const dU = ex.dU;
      if (dU) for (let j = 0; j < NF; j++) if (dU[j]) u += dU[j] * moved[off + j];
      const initial = Math.min(ex.prev?.pop ?? s.pop, s.capacity);
      const top = this.#ceiling(s.capacity, initial), gone = Math.log(this.oneCell / initial);
      ex.u = Math.max(gone - 64, Math.min(top, u));
    }
  }
  // A newly settled lake can exhaust its standing food in a tiny part
  // of a step. Resolve that pulse locally, using the same census and
  // elemental fluxes on every substep. Only biology is integrated here.
  // Rain and gas exchange at the trial atmosphere predict what the cells
  // have access to. The coupled solve alone books these transfers.
  subcycle(h, rates) {
    const pool = this.pool, tol = this.P.activityTolerance;
    if (WATERS[this.k].exchangesPerYear || this.#accepted.size || !(tol > 0)) return;
    const local = new this.constructor(this.P, this.k);
    const c = pool.c0.slice(), w = local.pool = new Pool(pool.id, c, pool);
    const flux = new Float64Array(NF), amount = new Float64Array(NF), end = new Float64Array(NF);
    const collect = (_, i, v) => { flux[i] = v; };
    local.flow(collect, false, undefined, h);
    if (!flux.some((v, i) => !CHEM[i].gas && c[i] > 0 && -v * h > tol * c[i] * w.holds(i))) return;
    const inputs = new Set();
    for (const s of local.#active) {
      const q = s.ex.q;
      for (const path of q.paths) for (const [i] of path.inputs) inputs.add(i);
      for (let i = 0; i < NF; i++) if (q.body[i]) inputs.add(i);
    }
    const source = new Float64Array(NF), k = new Float64Array(NF);
    for (const f of this.P.flows) if (f.a === pool && f.b === this.P.air) {
      if (!(f instanceof Transfer) || !f.independent) return;
      for (const i of f.compounds) {
        const pace = f.pace(i, pool.c0);
        if (f.flux && pace < 0) return; // a prescribed export depends on the initial stock
        source[i] += pace;
        k[i] += f.relaxation(i);
      }
    }
    // A coupled reaction may recycle an input, e.g. oxidation of H₂S
    // returns sulfate to sulfate reducers. Hold the other processes at
    // their solved rates while replaying from the original stocks.
    // Subtract the previous provisional biology and undo the gas
    // relaxation already included in rates at the trial endpoint.
    if (rates) for (const i of inputs) {
      source[i] = (rates[i] - this.#pulse.amount[i] / h) / w.holds(i) + k[i] * (pool.c[i] - pool.c0[i]);
    }
    // Evaluate biology at the start of each interval and linear gas
    // exchange implicitly. Halve on overdraw or rapid metabolic change.
    // Reserve half the tolerance for differences with the coupled solve.
    let dt = h, left = h;
    for (let tries = 0; left > 0; tries++) {
      if (tries === 1024 || !(dt > 0)) return;
      dt = Math.min(left, dt);
      flux.fill(0);
      local.flow(collect, false, undefined, dt);
      let valid = true;
      for (let i = 0; i < NF; i++) {
        const change = source[i] + k[i] * (pool.c0[i] - c[i]) + flux[i] / w.holds(i);
        end[i] = c[i] + change * dt / (1 + k[i] * dt);
        if (!(end[i] >= 0 && Number.isFinite(end[i]))) valid = false;
      }
      if (!valid || local.refine(dt, tol / 2, end)) { dt /= 2; continue; }
      local.record(null, dt, true);
      for (let i = 0; i < NF; i++) amount[i] += flux[i] * dt;
      c.set(end);
      left -= dt;
      dt *= 1.25;
    }
    // Compare like with like at the outer step. The last local
    // concentration can differ from backward Euler's response to the
    // mean uptake even when the atmosphere was constant throughout.
    const expected = pool.c0.slice();
    for (const i of inputs) expected[i] += (source[i] * h + amount[i] / w.holds(i)) / (1 + k[i] * h);
    this.#pulse = { expected, inputs, local, amount };
    return () => { this.#pulse = null; };
  }
  // Backward Euler would otherwise evaluate hundreds of thousands of
  // years of starvation in water that was initially full of food.
  // Compare available ATP and actual births. ATP use alone may jump
  // when different inputs limit copying, even at steady energy supply.
  refine(h, tol, compare = this.pool.c0) {
    if (this.#pulse) {
      // If other processes materially change any substrate, discard the
      // entire provisional history and take ordinary coupled steps.
      for (const i of this.#pulse.inputs) {
        const a = this.#pulse.expected[i], b = this.pool.c[i];
        if (Math.abs(a - b) > 1e-14 + tol / 2 * Math.max(a, b)) return true;
      }
      return false;
    }
    if (!this.#active.length) return false;
    const before = this.#before, w = this.pool, one = 1 / (h * this.P.turnover);
    for (let i = 0; i < NF; i++) before[i] = compare[i] * w.holds(i) / w.depth;
    for (const s of this.#active) {
      // A remnant from an older save returns its mass without feeding.
      if ((this.#accepted.get(s)?.pop ?? s.pop) < this.oneCell) continue;
      // Evaluate the start in a budget of its own: the residual's rates
      // and flags stay as the Jacobian trials that may follow need them.
      const { supplyATP, rate, starve } = s.ex.scratch, ex = this.#starting(s.ex);
      if (!s.aggregation && (s.capacity ?? Infinity) === Infinity && (rate - starve - (s.dying ?? 0)) * (h * this.P.turnover) > 1) return true;
      ex.evaluate(s.ex.c, before);
      // At short times, use a per-cell absolute tolerance in units
      // of a single copy. This handles very fast startup transients
      // without requiring the biology to resolve instantaneous chemistry.
      if (Math.abs(supplyATP - ex.supplyATP) > tol * Math.max(ex.q.upkeep, supplyATP, ex.supplyATP, one * ex.q.copyATP)
          || Math.abs(rate - ex.rate) > tol * Math.max(ex.q.limit, one)) return true;
    }
    return false;
  }
  #starting(assay) {
    if (assay.start?.q !== assay.q) assay.start = new CellBudget(assay.q);
    return assay.start;
  }
  // Jacobian trials only increase a single concentration. If no pathway
  // was limited by that input, all fluxes stay exactly as in the residual.
  // Keep the residual's flags intact throughout all the trials.
  unchanged(i) { return !!this.#pulse || !(this.#limited & (1 << i)); }
  flow(add, trial, compound, h = 1, smooth = 0) {
    if (this.#pulse) {
      const { amount } = this.#pulse;
      for (let i = 0; i < NF; i++) if (amount[i]) add(this.pool, i, amount[i] / h);
      return;
    }
    const w = this.pool, scale = h * this.P.squaresPerPopulation / w.depth, per = this.#per;
    for (let i = 0; i < NF; i++) per[i] = scale * HOLDS[i];
    const available = trial ? this.#available : this.#concentrations();
    const original = trial ? available[compound] : 0;
    if (trial) available[compound] = w.amount(compound) / w.depth;
    // Sum in species order before handing each compound to the solver once.
    const total = this.#flux.fill(0);
    // Species and assays are fixed across all trials for a residual.
    const active = this.#active, trialBit = trial ? 1 << compound : 0;
    if (!trial) {
      this.#limited = 0;
      this.#fresh = true;
      active.length = 0;
      for (const s of this.P.living(this.k, false)) {
        if (!(s.ex && s.mass && (this.#accepted.get(s)?.pop ?? s.pop) > 0)) continue;
        this.#prepare(s.ex);
        active.push(s);
      }
    }
    for (const s of active) {
      const ex = s.ex.scratch;
      // Unaffected species contribute their residual flux unchanged. Add
      // these in place so that rounding is identical to a full evaluation.
      if (trial && !(ex.limited & trialBit)) {
        for (let i = 0; i < NF; i++) total[i] += ex.base[i];
        continue;
      }
      const mask = ex.evaluate(s.ex.c, available, trialBit, smooth);
      // The booked population and per-cell composition are fixed across
      // the trials that follow a residual. Read them once, in the residual.
      if (!trial) {
        ex.limited = mask; this.#limited |= mask;
        // What record() books if the solver accepts this point: the
        // pools' balance holds these rates, wherever the pools end up.
        (ex.booked ??= new Float64Array(NF)).set(ex.net);
        ex.bookedRate = ex.rate; ex.bookedStarve = ex.starve; ex.bookedWater = ex.water;
        ex.prev = this.#accepted.get(s);
        const old = s.replacing?.old, previous = ex.previous ??= new Float64Array(NF);
        for (let i = 0; i < NF; i++) previous[i] = old ? old[i] : s.mass[i] / s.pop;
      }
      const prev = ex.prev, previous = ex.previous;
      if (!trial) ex.coupled = this.coupling && this.#couples(s, prev);
      let step;
      if (ex.coupled) {
        // Over a geological substep, a food-limited population changes by
        // exp(net D): a tiny change in food moves it by many e-folds, and
        // at its attachment limit it stops responding at all. Solve for
        // the log change u with the chemistry instead, from the census
        // law u = min(log(limit / start), net D), which is linear in net.
        const U = this.#target(s, ex.rate, ex.starve, h, prev);
        if (trial) ex.trials[compound] = U;
        else {
          if (ex.round !== this.#round) {
            ex.round = this.#round; ex.u = U;
            ex.trials ??= new Float64Array(NF); ex.dR ??= new Float64Array(NF);
          }
          ex.U = U;
        }
        step = this.#coupledCensus(s, ex.rate, ex.starve, h, prev, ex.u);
      } else step = this.census(s, ex.rate, ex.starve, h, prev, true);
      const { seconds, retired, change } = step;
      for (let i = 0; i < NF; i++) {
        const body = ex.bodyAt(i);
        // All dead biomass returns to water. Use the net population change
        // and any change of composition to avoid subtracting gross turnover.
        const stock = retired * (previous[i] - body) - body * change;
        const v = seconds * ex.chemistry[i] + stock;
        const amount = v ? v / per[i] : 0;
        if (!trial) ex.base[i] = amount;
        total[i] += amount;
      }
      if (!trial && ex.coupled) this.#slope(s, ex, h, prev, previous, per);
    }
    if (trial) available[compound] = original;
    for (let i = 0; i < NF; i++) if (total[i]) add(w, i, total[i]);
  }
  // Only accepted substeps reach record(). Newton trials must never
  // change the population or the inventory of solvent.
  record(into, h = 0, more = false) {
    if (!more) {
      this.#accepted.clear(); this.water = 0;
      // Several substeps can reach the swimming window in one batch.
      if (!this.P.carryReleases) { this.dead.fill(0); this.P.excreted[this.k].fill(0); }
    }
    const fresh = this.#fresh;
    this.#fresh = false;
    if (!h) return;
    if (this.#pulse) {
      const { local } = this.#pulse;
      this.#accepted = local.#accepted;
      this.water = local.water;
      this.#pulse = null;
      return;
    }
    // Book the rates of the residual the solver accepted. An endpoint
    // accepted beyond tolerance has its pools moved to exactly what these
    // fluxes did (System.conserve), and must not be evaluated anew there.
    for (const [s, rate, net, water, starve] of fresh ? this.#booked() : this.going()) {
      let a = this.#accepted.get(s);
      // Book the population the solved chemistry was balanced against.
      const ex = s.ex.scratch;
      const step = this.coupling && ex.coupled && ex.round === this.#round
        ? this.#coupledCensus(s, rate, starve, h, a, ex.u) : this.census(s, rate, starve, h, a);
      if (!a) this.#accepted.set(s, a = { born: 0, dead: 0, minutes: 0, retired: 0 });
      a.pop = step.pop; a.left = step.left;
      // Keep only net exports after the cell has supplied its own copy.
      for (const i of MADE) if (net[i] > 0) {
        a.exports ??= new Float64Array(NF);
        a.exports[i] += step.seconds * net[i];
      }
      a.minutes += step.seconds / 60;
      a.retired += step.retired;
      a.born += step.born;
      a.dead += step.dead;
      // Count direct mortality here. At commit, separate surplus deaths
      // at a phage equilibrium from resource or space displacement.
      a.intrinsic = (a.intrinsic || 0) + step.intrinsic;
      this.water += step.seconds * water * this.pool.depth / this.P.squaresPerPopulation;
    }
  }
  // Use the same surviving and newly built bodies for the inventory
  // check and the population commit, including replacement cohorts.
  #mass(s, pop, left, i) {
    const survivor = s.replacing ? left * s.replacing.old[i] : (left / s.pop) * s.mass[i];
    return survivor + Math.max(0, pop - left) * s.ex.q.body[i];
  }
  balance(b) {
    const scale = this.P.volume(this.k) / this.P.squaresPerPopulation;
    for (const [s, { born, dead, pop, left }] of this.#accepted) {
      if (!born && !dead) continue;
      for (let i = 0; i < NF; i++) b.add(i, (this.#mass(s,pop,left,i) - s.mass[i]) * scale);
    }
  }
  commit(observed) {
    for (const [s, { born, dead: deaths, minutes, retired, pop, left, intrinsic, exports }] of this.#accepted) {
      if (exports) for (const i of MADE)
        this.P.excreted[this.k][i] += exports[i] / (this.P.squaresPerPopulation * HOLDS[i]);
      const body = s.ex.q.body;
      // An unanticipated recovery supplies new phages only if it
      // actually reached equilibrium. Infer their density from the
      // accepted specific lysis rate, not a trial's growth forecast.
      if (s.invasion && born > 0 && pop === s.capacity && deaths > intrinsic && minutes > 0) {
        const { virus, beta } = s.invasion;
        virus.pop = Math.max(virus.pop, (deaths - intrinsic) / (60 * minutes * beta));
        s.phageLimit = true;
      }
      if (observed) {
        // Population is per representative window.
        // Do not train the proposed genome on its parent’s metabolism.
        const key = s.replacing ? (s.parentRecord ??= { source: s, g: s.replacing.from }) : s;
        const did = this.P.world.record(observed, key);
        did.t += minutes;
        did.up += born;
        did.dead += deaths;
        if (deaths > intrinsic) {
          const cause = s.phageLimit ? 'lysed' : 'displaced';
          did[cause] = (did[cause] || 0) + (deaths - intrinsic);
        }
      }
      if (!born && !deaths) continue;
      const r = s.replacing;
      if (deaths > retired) this.P.recordDebris(this.k, body, deaths - retired);
      if (retired) this.P.recordDebris(this.k, r ? r.old : s.mass, r ? retired : retired / s.pop);
      for (let i = 0; i < NF; i++) s.mass[i] = this.#mass(s,pop,left,i);
      s.pop = pop;
      if (r) {
        r.left = pop > 0 ? left / pop : 0;
        if (!r.left) {
          s.replacing = s.parentRecord = null;
          s.ex = null;
          this.P.freshen(s);
        }
      }
    }
    this.#accepted.clear();
  }
}
