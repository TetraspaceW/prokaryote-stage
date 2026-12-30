import { tolerance as waterTolerance } from './bulk.js';
import { IX, NF, HOLDS } from './chem.js';
import { AVOGADRO } from './molecules.js';
import { globalMol } from './processes.js';
import { CellBudget } from './cell.js';
import { geology, ecology } from './geology.js';

// Resolve a fraction between two nearby supplies. A difference of
// sqrt(tolerance) balances rounding in that subtraction against the
// size of the probe. This changes neither the water nor the ATP bill.
const SUPPLY_ERROR = waterTolerance(1, 1);
const PROBE = Math.sqrt(SUPPLY_ERROR);
const { ocean } = geology;
const { squareM3:M3_PER_SQUARE } = ecology;
// Food released by dead cells, sampled by the local window.
export const MADE = [IX.glc, IX.aa, IX.fa, IX.ace, IX.nuc];

// Geology can select a named factory. It cannot supply executable code.
export const biology = Object.freeze({
  population: (planet,id) => new Life(planet,id),
});

// A death recycles a body. Replacing a parent can return a different
// mixture of compounds than building a daughter costs. Count the net
// stock change directly, even after billions of births and deaths.
function released(s, budget, i, seconds, change, retired) {
  const parent = s.replacing ? s.replacing.old[i] : s.mass[i] / s.pop;
  const { q } = budget;
  return seconds * budget.chemistry[i] + retired * (parent - q.body[i]) - q.body[i] * change;
}

// Each habitat has one plan for the water solver and one ledger of
// accepted substeps. Only the latter can change the live population.
export class Life {
  #accepted = new Map();
  #available = new Float64Array(NF);
  #flux = new Float64Array(NF);
  #plan;
  #limited = 0;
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
  #evaluate(assay, available, slot = 'scratch') {
    if (assay[slot]?.q !== assay.q) assay[slot] = new CellBudget(assay.q);
    assay[slot].evaluate(assay.c, available);
    return assay[slot];
  }
  #concentrations(ceiling) {
    const p = this.pool, available = this.#available;
    // A numerical trace smaller than one molecule in this entire
    // habitat cannot sustain an import. Leave the actual pools intact.
    const molecules = this.P.volume(this.k) * p.liquid * globalMol * AVOGADRO;
    for (let i = 0; i < NF; i++) {
      const c = p.amount(i) / p.wetDepth;
      const amount = c * HOLDS[i] * molecules >= 1 ? c : 0;
      available[i] = ceiling ? Math.min(amount, ceiling[i]) : amount;
    }
    return available;
  }
  *going() {
    const available = this.#concentrations();
    for (const s of this.P.living(this.k, false)) {
      if (!(s.ex && s.mass && s.pop > 0)) continue;
      const ex = this.#evaluate(s.ex, available);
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
    // During a trial the two patch types still have to be combined.
    // Apply the one-cell cutoff to the whole population only.
    if (!trial && pop < one) { pop = 0; change = -start; }
    const born = rate * seconds, dead = Math.max(0, born - change);
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    const intrinsic = s.aggregation ? Math.max(0, dead - excess) : (starve + (s.dying ?? 0)) * seconds;
    return { pop, seconds, born, dead, intrinsic, change, retired: old - left, left };
  }
  // Make one plan per lineage before the water solver tries endpoints.
  // Food can support some patches while the others rest or starve.
  forecast(h, fixed = true) {
    const rows = [];
    this.#plan = { h, fixed, rows };
    if (!h) return;
    const opening = this.#concentrations();
    for (const s of this.P.living(this.k, false)) {
      const a = this.#accepted.get(s);
      const start = a?.pop ?? s.pop;
      if (!(s.ex && s.mass && start > 0)) continue;
      const { q, c } = s.ex, ex = this.#evaluate(s.ex, opening);
      // A patch can afford maintenance but lose some births to an ATP
      // shortfall. Only switch to the reference diet for a net loss.
      const starve = ex.starve, loss = starve - ex.rate;
      const recovery = loss > 0 && q.rate > q.starve;
      let reference = recovery ? c : opening;
      let threshold = 0;
      if (recovery) ex.evaluate(c, c);
      else if (starve && loss <= 0 && q.draw && q.release && q.upkeep) {
        // A partly powered population still grows above maintenance.
        // If a fraction f of the diet runs, ATP = light + f (ATP - light).
        // Find f at break-even. Probe just above it when already there.
        const light = q.paths.reduce((sum, p) => sum + p.sun, 0);
        if (light < q.upkeep) {
          const scale = (1 + PROBE) * (q.upkeep - light) / (Math.max(q.upkeep, ex.atp) - light);
          if (scale > 1) {
            reference = opening.map(value => value * scale);
            ex.evaluate(c, reference);
          }
          if (ex.atp > q.upkeep) threshold = (q.upkeep - light) / (ex.atp - light);
        }
      }
      const fed = this.census(s, ex.rate, ex.starve, h, a, true);
      const idle = ex.rate ? this.census(s, 0, starve, h, a, true) : fed;
      const inputs = [];
      let minimum = recovery ? 1 : threshold, reserve = Infinity, initial = 1;
      for (let i = 0; i < NF; i++) {
        if (ex.net[i] >= 0 || !reference[i]) continue;
        // Recycled bodies can cover the entire demand inside the patch.
        const cost = -released(s, ex, i, fed.seconds, fed.change, fed.retired);
        if (cost <= 0) continue;
        // Import at the measured membrane rate, or at the reference
        // rate for a standalone assay without a membrane.
        const draw = q.draw ? q.draw[i] : q.imports[i] / c[i];
        const need = draw > 0 ? Math.min(reference[i], -ex.net[i] / draw) : reference[i];
        if (need > 0) {
          inputs.push({ i, need });
          if (recovery) minimum = Math.min(minimum, opening[i] / need);
          if (threshold) {
            // How much of the interval can the opening stock above
            // maintenance fund, even with no further delivery?
            const surplus = opening[i] - minimum * need;
            const stock = surplus * this.pool.liquid * this.P.squaresPerPopulation * HOLDS[i];
            reserve = Math.min(reserve, stock / cost);
            initial = Math.min(initial, opening[i] / need);
          }
        }
      }
      // Convert depletion into time spent feeding. The slope limit
      // ensures total feeding never exceeds the membrane's supply.
      const stockSlope = inputs.length && threshold && initial > minimum && reserve > 0
        ? Math.min(reserve / (initial - minimum), minimum / (1 - minimum)) : 0;
      // Interpolate to zero net growth between these two supplies.
      if (recovery) minimum += (1 - minimum) * loss / (loss + q.rate - q.starve);
      const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
      // A measured membrane permits reallocating activity. A prescribed
      // exchange has to keep its original ratios.
      const flexible = q.draw && q.release && !starve;
      if (flexible) this.#plan.opening ??= opening.slice();
      rows.push({ s, start, full: fed, idle, old, inputs, minimum, stockSlope, initial, flexible, budget: ex });
    }
  }
  refine(h, tolerance) {
    if (!this.#plan || !h) return false;
    const current = this.#concentrations(), one = 1 / (h * this.P.turnover);
    for (const { s, share, minimum, stockSlope, budget } of this.#plan.rows) {
      if ((this.#accepted.get(s)?.pop ?? s.pop) < this.oneCell) continue;
      const { q, scratch: opening } = s.ex;
      const growth = budget.rate - budget.starve;
      if (share && !s.aggregation && (s.capacity ?? Infinity) === Infinity && growth - (s.dying ?? 0) > one) return true;
      if (!q.upkeep || growth < 0) continue;
      if (!stockSlope && (minimum || share >= 1 - tolerance)) continue;
      // A severe loss of energy can end a feeding pulse in mid-step.
      // Recheck the solved water in a separate budget. Scale the error
      // by the ATP for growth, with one copy as the short-step floor.
      const end = this.#evaluate(s.ex, current, 'end');
      // Losing surplus ATP cannot interrupt the planned births.
      // For a non-growing population still resolve the time to starvation.
      if (!stockSlope && opening.rate && end.supplyATP >= q.upkeep + opening.rate * q.copyATP) continue;
      // A theoretical copy limit can dwarf the actual energy supply.
      // Compare with the rate the population could pay for at the start.
      const scale = Math.max(q.upkeep, opening.supplyATP, Math.max(one, opening.rate) * q.copyATP);
      // Resolve the transient before using the near-maintenance diet
      // for an entire interval. A new supply can also restore births.
      if (stockSlope && share < 1 - tolerance && opening.supplyATP > (1 + tolerance) * q.upkeep) return true;
      const drop = opening.supplyATP - end.supplyATP;
      if ((stockSlope ? Math.abs(drop) : drop) > tolerance * scale) return true;
    }
    return false;
  }
  // Feeding is flat below maintenance and above full supply. If a
  // correction jumps from one to the other, put just the limiting
  // substrate halfway between them. The next trial sees the cost of
  // feeding without forcing a tie with other returning substrates.
  predict(dx, offset) {
    const w = this.pool;
    for (const { minimum, limiting, share } of this.#plan.rows) {
      if (share || !limiting || minimum === 1) continue;
      const { i, need } = limiting;
      const full = need * w.wetDepth / w.scale(i), start = w.level(i);
      if (start + dx[offset + i] >= full) dx[offset + i] = (1 + minimum) * full / 2 - start;
    }
  }
  // A trace input for a side reaction must not throttle independent
  // pathways. Solve the same cellular allocation with the reduced supply.
  // Keep the fed/idle mixture if even the new diet cannot pay upkeep.
  #limitedDiet(row, available, trial, compound) {
    const { s, budget } = row;
    // Jacobian probes raise one input. More of a nonbinding input cannot
    // change the optimum. Never overwrite the budget used by record().
    if (trial && budget !== s.ex.scratch && !(row.bound & (1 << compound))
        && available[compound] * s.ex.q.draw[compound] >= budget.supply[compound]) return budget;
    const diet = this.#evaluate(s.ex, available, trial ? 'probe' : 'end');
    if (!trial) {
      row.bound = 0;
      for (const { i } of diet.intake) {
        if (available[i] < this.#plan.opening[i] && diet.net[i] === -diet.supply[i]) row.bound |= 1 << i;
      }
      this.#limited |= row.bound;
    }
    return diet.starve ? null : diet;
  }
  // Probes can raise a limiting fraction or relax a binding import.
  unchanged(i) { return !(this.#limited & (1 << i)); }
  flow(add, trial, compound, h = 1) {
    // A direct assay samples fresh water. System fixes a plan before
    // trying endpoints, even when continuation varies the trial time.
    if (!this.#plan || (!trial && !this.#plan.fixed)) this.forecast(h, false);
    const total = this.#flux.fill(0), w = this.pool, one = this.oneCell;
    let available;
    if (!trial) this.#limited = 0;
    for (const row of this.#plan.rows) {
      const { s, start, idle, old, inputs, minimum } = row;
      let budget = s.ex.scratch, fed = row.full;
      let share = 1, limiting;
      for (const input of inputs) {
        const { i, need } = input;
        const f = w.amount(i) / w.wetDepth / need;
        if (f < share) { share = f; limiting = input; }
      }
      // Only a shortage needs a fresh allocation. New supplies can expand
      // the diet at the next forecast.
      if (limiting && row.flexible) {
        available ??= this.#concentrations(this.#plan.opening);
        const diet = this.#limitedDiet(row, available, trial, compound);
        if (diet) {
          budget = diet;
          fed = trial && diet === row.budget ? row.fed :
            this.census(s, diet.rate, 0, this.#plan.h, this.#accepted.get(s), true);
          share = 1;
          limiting = undefined;
        }
      }
      // A finite meal pays for births and chemistry during the step.
      // Only a continuing supply can keep those cells at its end.
      let supported = share;
      if (minimum) {
        supported = share <= minimum ? 0 : (share - minimum) / (1 - minimum);
        const depletion = Math.max(0, row.initial - Math.max(minimum, share));
        share = supported + row.stockSlope * depletion * Math.min(1, share / minimum);
        // Keep the accepted uptake even when the remaining supply
        // is indistinguishable from a water balance rounding error.
        if (supported <= SUPPLY_ERROR * row.stockSlope) supported = 0;
      }
      const rest = 1 - share, seconds = share * fed.seconds;
      const live = supported * fed.pop + (1 - supported) * idle.pop;
      const expired = (share - supported) * (fed.pop - idle.pop);
      const pop = live < one ? 0 : live;
      // Keep small changes even if the endpoint rounds to the initial count.
      const change = pop ? supported * fed.change + (1 - supported) * idle.change : -start;
      const dead = pop ? share * fed.dead + rest * idle.dead + expired : start + share * fed.born;
      const left = Math.min(pop, Math.max(0, old - dead));
      if (!trial) {
        row.expired = expired; row.share = share; row.pop = pop; row.left = left; row.dead = dead;
        row.limiting = limiting;
        row.fed = fed; row.budget = budget;
        if (limiting) this.#limited |= 1 << limiting.i;
      }
      for (let i = 0; i < NF; i++) total[i] += released(s, budget, i, seconds, change, old - left);
    }
    if (!trial) this.#plan.evaluated = true;
    const per = this.#plan.h * this.P.squaresPerPopulation / w.depth;
    for (let i = 0; i < NF; i++) if (total[i]) add(w, i, total[i] / (per * HOLDS[i]));
  }
  record(into, h = 0, more = false) {
    if (!more) {
      this.#accepted.clear(); this.water = 0;
      if (!this.P.carryReleases) { this.dead.fill(0); this.P.excreted[this.k].fill(0); }
    }
    if (h && this.#plan?.h !== h) this.forecast(h);
    if (h && !this.#plan.evaluated) this.flow(() => {}, false, undefined, h);
    if (h) for (const { s, fed, budget: ex, idle, share, pop, left, old, dead, expired } of this.#plan.rows) {
      let a = this.#accepted.get(s);
      if (!a) this.#accepted.set(s, a = { born: 0, dead: 0, minutes: 0, retired: 0, intrinsic: 0 });
      const seconds = share * fed.seconds;
      a.pop = pop; a.left = left; a.retired += old - left;
      a.minutes += (seconds + (1 - share) * idle.seconds) / 60;
      a.born += share * fed.born;
      a.dead += dead;
      a.intrinsic += share * fed.intrinsic + (1 - share) * idle.intrinsic + expired;
      for (const i of MADE) if (ex.net[i] > 0)
        (a.exports ??= new Float64Array(NF))[i] += seconds * ex.net[i];
      this.water += seconds * ex.water * this.pool.depth / this.P.squaresPerPopulation;
    }
    this.#plan = null;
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
