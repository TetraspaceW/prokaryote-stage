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
const nonnegative = v => v >= 0 && Number.isFinite(v);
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

// Food clouds sample positive live efflux. Even if all cell-time was
// spent feeding, secretion cannot exceed either total production or
// the measured outward transfer across the membrane.
function potentialRelease(q, i) {
  let made = 0;
  for (const p of q.paths) for (const [j,v] of p.flux) if (i === j && v > 0) made += v;
  return Math.min(made, q.release?.[i] ?? Infinity);
}

// An assay taken in hungry water is not an upper bound on what the
// machinery can do. Offer enough of each input for all measured paths
// and the maximum copy rate. The result is only a reference for finding
// break-even. The solver still charges every import to the actual water.
function replenished(assay) {
  const { q } = assay;
  if (assay.rich?.q !== q) {
    const need = q.body.map(v => v * q.limit);
    for (const path of q.paths) for (const [i, v] of path.flux) if (v < 0) need[i] -= v;
    const c = need.map((v, i) => q.draw[i] > 0 ? v / q.draw[i] : 0);
    const full = new CellBudget(q);
    full.evaluate(assay.c, c);
    assay.rich = { q, c, net: full.rate - full.starve, atp: full.atp };
  }
  return assay.rich;
}

// Each habitat has one plan for the water solver and one ledger of
// accepted substeps. Only the latter can change the live population.
export class Life {
  #accepted = new Map();
  // Integrated net exchange per patch of water, in the same units as
  // the transfers on the other side of the worker boundary.
  moved = new Float64Array(NF);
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
  matches(result) {
    const rows = result?.rows, living = this.P.living(this.k);
    return rows?.length === living.length && living.every((s, i) =>
      !!rows[i]?.accepted === !!(s.ex && s.mass && s.pop > 0) &&
      s.pop === rows[i]?.pop && s.capacity === rows[i].capacity && s.dying === rows[i].dying &&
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
  #concentrations() {
    const p = this.pool, available = this.#available;
    // A numerical trace smaller than one molecule in this entire
    // habitat cannot sustain an import. Leave the actual pools intact.
    const molecules = this.P.volume(this.k) * p.liquid * globalMol * AVOGADRO;
    for (let i = 0; i < NF; i++) {
      const c = p.amount(i) / p.wetDepth;
      available[i] = c * HOLDS[i] * molecules >= 1 ? c : 0;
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
      // No feedback from a shortage can stabilize a population if
      // even unlimited input leaves it unable to replace its losses.
      if (trial && t && net < 0 && rate && s.dying && s.ex.q.draw && s.ex.q.release &&
          replenished(s.ex).net >= s.dying) {
        // A continuing, limited supply funds births throughout the
        // interval. Using an exponential decline instead alternates
        // between overshooting and undershooting the supported density.
        // With losses d, an incumbent survives with exp(-dt).
        // Births distributed over the interval survive on average with
        // f=(1-exp(-dt))/(dt). Solve both equations for E, cell-time:
        // N1 = N0 exp(-dt) + rate E f = N0 + (rate-d) E.
        const loss = starve + (s.dying ?? 0), lost = -Math.expm1(-loss * t);
        const kept = rate * (lost / (loss * t));
        const per = initial / (kept - net);
        gain = net * lost * per;
        pop = (kept - net * Math.exp(-loss * t)) * per;
      } else if (trial && limit === Infinity && z > 1) {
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
  // Beyond 1/ε² possible divisions, a feeding transient may be much
  // shorter than the interval. Only measured diets can switch pathways.
  fastTurnover(h) {
    const scale = h * this.P.turnover * this.P.activityTolerance ** 2;
    return this.P.living(this.k, false).some(s => {
      const q = s.ex?.q;
      return s.pop > 0 && s.mass && q?.draw && q.release && !q.died && q.limit * scale > 1;
    });
  }
  // Make one plan per lineage before the water solver tries endpoints.
  // Food can support some patches while the others rest or starve.
  forecast(h, fixed = true, interval = h) {
    const rows = [];
    this.#plan = { h, interval, fixed, rows };
    if (!h) return;
    const opening = this.#concentrations();
    for (const s of this.P.living(this.k, false)) {
      const a = this.#accepted.get(s);
      const start = a?.pop ?? s.pop;
      if (!(s.ex && s.mass && start > 0)) continue;
      const { q, c } = s.ex, ex = this.#evaluate(s.ex, opening);
      // A patch can afford maintenance but lose some births to an ATP
      // shortfall. Only switch to the reference diet for a net loss.
      // Save the actual meal before probing the break-even diet.
      const initialRate = ex.rate, initialSupply = ex.supplyATP;
      const starve = ex.starve, loss = starve - initialRate;
      // The same measured membrane can adjust to both falling and
      // rising supply. Only a prescribed exchange keeps fixed ratios.
      const flexible = !!(q.draw && q.release && !q.died);
      const recovery = loss > 0 && (flexible ? replenished(s.ex).atp > q.upkeep : q.rate > q.starve);
      const fixedRecovery = recovery && !flexible;
      let reference = opening;
      if (recovery) {
        reference = flexible ? replenished(s.ex).c : c;
        ex.evaluate(c, reference);
      }
      let threshold = 0, idleLoss = starve, margin = 0, light = 0;
      if ((loss <= 0 || recovery) && flexible && q.upkeep && q.copyATP) {
        // A partly powered population still grows above maintenance.
        // If a fraction f of the diet runs, ATP = light + f (ATP - light).
        // Find f at break-even. Probe just above it when already there.
        light = q.paths.reduce((sum, p) => sum + (p.flux.length ? p.sun : p.atp), 0);
        if (light < q.upkeep) {
          const scale = (1 + PROBE) * (q.upkeep - light) / (Math.max(q.upkeep, ex.atp) - light);
          if (scale > 1 && !recovery) {
            reference = opening.map(value => value * scale);
            ex.evaluate(c, reference);
          }
          if (ex.atp > q.upkeep) {
            // Resolve occupancy on the deficit side. Surplus
            // power remains available for building daughters.
            threshold = (q.upkeep - light) / (ex.atp - light) * (1 - PROBE);
            margin = (q.upkeep - light) * PROBE;
            idleLoss = (q.upkeep - light) / q.copyATP;
          }
        }
      }
      const fed = this.census(s, ex.rate, ex.starve, h, a, true);
      const idle = ex.rate || idleLoss !== ex.starve ? this.census(s, 0, idleLoss, h, a, true) : fed;
      const inputs = [];
      let minimum = fixedRecovery ? 1 : threshold, reserve = Infinity, initial = 1;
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
          if (fixedRecovery) minimum = Math.min(minimum, opening[i] / need);
          if (threshold) {
            // How much of the interval can the opening stock above
            // maintenance fund, even with no further delivery?
            const surplus = opening[i] - minimum * need;
            const stock = surplus * this.pool.liquid * this.P.squaresPerPopulation * HOLDS[i];
            reserve = Math.min(reserve, stock / (minimum * cost));
            initial = Math.min(initial, opening[i] / need);
          }
        }
      }
      // Convert depletion into time spent feeding. The slope limit
      // ensures total feeding never exceeds the membrane's supply.
      const stockSlope = inputs.length && threshold && initial > minimum && reserve > 0
        ? Math.min(1, reserve) / (initial - minimum) : 0;
      // Interpolate to zero net growth between these two supplies.
      if (fixedRecovery) minimum += (1 - minimum) * loss / (loss + q.rate - q.starve);
      const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
      rows.push({
        s, start, old, full: fed, idle, initialRate, initialSupply, loss, budget: ex,
        inputs, minimum, stockSlope, initial, flexible, margin, light, recovery,
      });
    }
  }
  refine(h, tolerance) {
    if (!this.#plan || !h) return false;
    const current = this.#concentrations(), one = 1 / (h * this.P.turnover);
    for (const row of this.#plan.rows) {
      const { s, start, share, minimum, budget } = row;
      if (start < this.oneCell) continue;
      const { q, scratch: opening } = s.ex;
      const growth = budget.rate - budget.starve;
      if (share && !s.aggregation && (s.capacity ?? Infinity) === Infinity && growth - (s.dying ?? 0) > one) return true;
      if (!q.upkeep && !row.flexible) continue;
      // Bound the contribution of the changing rate to the entire
      // interval. Preserve local relative accuracy for short exposures:
      // below 1/epsilon² potential copies even one missed copy matters.
      const { interval } = this.#plan;
      const copies = interval * this.P.turnover * q.limit;
      const weight = Math.max(h / interval, 1 / Math.max(1, copies * tolerance ** 2));
      if (row.recovery) {
        const { loss, margin } = row;
        // A meal arriving later cannot bring a dead population back.
        // Resolve recovery if the opening deficit lies outside the
        // maintenance interval and can deplete the opening population.
        if (margin && share && loss > margin / q.copyATP && loss > tolerance * one) return true;
        // A receding supply can still pay for part of the interval.
        // Bound the missing cell-time relative to prior feeding.
        const prior = this.#accepted.get(s)?.minutes;
        if (minimum && prior && share < 1 - tolerance &&
            (1 - share) * start * weight > tolerance * prior * 60 * one) return true;
        continue;
      }
      if (row.flexible) {
        // The supply that maintains the last cells can also have
        // paid for growth earlier in this step. The opening stock
        // alone bounds neither the duration nor the size of a pulse.
        const { initialRate, initialSupply, full } = row;
        if (!full.seconds) continue;
        const changed = Math.abs(initialRate - budget.rate);
        const born = this.#accepted.get(s)?.born ?? 0;
        const prior = born / full.seconds;
        // A colony filling vacant space can reach the same endpoint
        // with very different turnover. Resolve a changing rate if
        // its effect exceeds both a full patch and all births so far.
        if (s.pop < (1 - tolerance) * s.capacity && share &&
            (row.fed.pop === s.capacity || start === s.capacity) &&
            changed > tolerance * Math.max(initialRate, budget.rate) &&
            changed * full.seconds > Math.max(s.capacity, born)) return true;
        // Integrating a changing rate at its endpoint incurs a local
        // error of order dt². To resolve a feeding pulse to relative
        // accuracy ε over many steps, bound that local error by ε²
        // copies before the rate itself is resolved to ε.
        const significant = tolerance * tolerance * Math.max(one, prior);
        if (changed > significant && weight * changed > tolerance * Math.max(initialRate, budget.rate)) return true;
        if (row.loss > 0 && weight * Math.abs(growth + row.loss) > tolerance * Math.max(one, row.loss, Math.abs(growth))) return true;
        // While another nutrient caps births, the surplus above upkeep
        // controls how long that rate can last. If the whole step could
        // barely produce any births, resolve only the respiration itself.
        const power = q.copyATP && initialRate > significant
          ? initialSupply - q.upkeep : Math.max(initialSupply, q.upkeep);
        const scale = Math.max(power, q.copyATP * Math.max(one, initialRate));
        // If copying is flat or slowing and more surplus goes unused
        // than into daughters, a different limiting nutrient can mask
        // the end of a short energy pulse. Count copies paid for per
        // founder and those the remaining power could support. Resolve
        // the cutoff as the surplus approaches the current copying cost.
        const cost = q.copyATP * initialRate;
        let energyWeight = weight;
        if (cost > 0 && initialRate > significant && budget.rate <= initialRate && power - cost > cost) {
          const delivered = (born + share * row.fed.born) / s.pop;
          const affordable = (budget.supplyATP - q.upkeep) / (q.copyATP * one);
          const coverage = (budget.supplyATP - q.upkeep) / cost;
          // Already funded births, measured in trials at the opening rate.
          const paid = born / (initialRate * full.seconds);
          const support = Math.max(coverage, paid, Math.max(delivered, affordable) * tolerance);
          energyWeight = Math.max(weight, 1 / Math.max(1, support * tolerance));
        }
        if (energyWeight * (initialSupply - budget.supplyATP) > tolerance * Math.max(scale, q.upkeep - budget.supplyATP)) return true;
        continue;
      }
      if (growth < 0 || minimum || share >= 1 - tolerance) continue;
      // A severe loss of energy can end a feeding pulse in mid-step.
      // Recheck the solved water in a separate budget. Scale the error
      // by the ATP for growth, with one copy as the short-step floor.
      const end = this.#evaluate(s.ex, current, 'end');
      // Losing surplus ATP cannot interrupt the planned births.
      // For a non-growing population still resolve the time to starvation.
      if (opening.rate && end.supplyATP >= q.upkeep + opening.rate * q.copyATP) continue;
      const scale = Math.max(q.upkeep, opening.supplyATP, Math.max(one, opening.rate) * q.copyATP);
      if (opening.supplyATP - end.supplyATP > tolerance * scale) return true;
    }
    return false;
  }
  // Do not damp the entire planet when one colony crosses maintenance.
  // Bracket the crossing on cell-time, which includes both births and
  // starvation. Move only the imports that bind at the middle diet.
  #next = new Float64Array(NF);
  #sample = new Float64Array(NF);
  predict(dx, offset) {
    const w = this.pool, { h, rows } = this.#plan;
    if (!rows.length) return false;
    const now = this.#concentrations(), next = this.#next, sample = this.#sample;
    for (let i = 0; i < NF; i++)
      next[i] = Math.max(now[i] * 1e-3, now[i] + dx[offset+i] * w.scale(i) / w.wetDepth);
    let changed = false;
    for (const row of rows) {
      const { s, start, share, fed, minimum, limiting, budget } = row;
      if (!row.flexible) {
        if (!limiting || minimum === 1 || (share && !minimum)) continue;
        const { i, need } = limiting;
        const full = need * w.wetDepth / w.scale(i), before = w.level(i);
        if (before <= full * minimum && before + dx[offset+i] >= full) {
          dx[offset+i] = (1 + minimum) * full / 2 - before;
          changed = true;
        }
        continue;
      }
      if (!budget.intake?.length || !(s.capacity > 0)) continue;
      const active = food => {
        const m = this.#meal(row, this.#evaluate(s.ex, food, 'probe'), 1);
        return m.share * m.fed.seconds;
      };
      const a = share * fed.seconds, b = active(next);
      const resting = start * h * this.P.turnover;
      const high = Math.max(a,b), low = Math.min(a,b);
      if (high <= resting * 7/8 || low >= resting / 8) continue;
      const target = Math.min(0.75 * high, Math.max(0.25 * high, resting));
      let left = 0, right = 1;
      for (let k = 0; k < 45; k++) {
        const t = (left + right) / 2;
        for (const { i } of budget.intake) sample[i] = now[i] + t * (next[i] - now[i]);
        const mid = active(sample);
        if (Math.abs(mid - target) < target / 4) break;
        if ((mid < target) === (a < b)) left = t;
        else right = t;
      }
      const probe = s.ex.probe;
      for (const { i } of budget.intake) {
        if (probe.net[i] !== -probe.supply[i] || !(probe.net[i] < 0)) continue;
        if ((a < b) !== (next[i] > now[i])) continue;
        next[i] = sample[i];
        dx[offset+i] = (next[i] - now[i]) * w.wetDepth / w.scale(i);
        changed = true;
      }
    }
    return changed;
  }
  // A trace input for a side reaction must not throttle independent
  // pathways. Solve the same cellular allocation with the reduced supply.
  // Share the available food between occupied and starving patches.
  #limitedDiet(row, available, trial) {
    const { s } = row;
    const diet = this.#evaluate(s.ex, available, trial ? 'probe' : 'end');
    if (!trial) {
      row.bound = 0;
      for (const { i } of diet.intake) {
        if (diet.net[i] === -diet.supply[i]) row.bound |= 1 << i;
      }
      this.#limited |= row.bound;
    }
    return diet;
  }
  // Use identical feeding and starvation rules for Newton probes,
  // guesses at a maintenance crossing, and the eventual receipt.
  #meal(row, budget, share) {
    const { s, minimum } = row;
    let fed = row.full;
    if (row.flexible) {
      // A falling stock can pay for a brief meal. It cannot keep
      // any patch at maintenance if even the better of the two
      // endpoint diets leaves a deficit throughout this step.
      // Inside the maintenance band, the occupied fraction below
      // already pays for the shortage. Charging the same deficit to
      // every fed cell would turn a steady inflow into a dying cohort.
      const deficit = row.margin && row.loss * s.ex.q.copyATP <= row.margin
        ? 0 : Math.max(0, Math.min(row.loss, budget.starve - budget.rate));
      const loss = minimum ? Math.min(budget.starve, budget.rate) + deficit : budget.starve;
      fed = this.census(s, budget.rate, loss, this.#plan.h, this.#accepted.get(s), true);
      const power = budget.atp - s.ex.q.upkeep;
      if (row.margin && power < 0) {
        share = power >= -row.margin ? 1 + (1 - minimum) * power / row.margin :
          Math.max(0, (budget.atp - row.light) / (s.ex.scratch.atp - row.light));
      }
    }
    // A finite meal pays for births and chemistry during the step.
    // Only a continuing supply can keep those cells at its end.
    let supported = share;
    if (minimum) {
      supported = share <= minimum ? 0 : (share - minimum) / (1 - minimum);
      const depletion = Math.max(0, row.initial - Math.max(minimum, share));
      let slope = row.stockSlope;
      // The same finite stock feeds a smaller population longer.
      if (slope && fed.seconds < row.full.seconds)
        slope = Math.min(slope * (row.full.seconds / fed.seconds), 1 / (row.initial - minimum));
      share = supported + slope * depletion * Math.min(1, share / minimum);
      // Keep the accepted uptake even when the remaining supply
      // is indistinguishable from a water balance rounding error.
      if (supported <= SUPPLY_ERROR * slope) supported = 0;
    }
    return { fed, supported, share };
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
      const { s, start, idle, old, inputs } = row;
      let budget = s.ex.scratch;
      let share = 1, limiting;
      if (!row.flexible) {
        for (const input of inputs) {
          const { i, need } = input;
          const f = w.amount(i) / w.wetDepth / need;
          if (f < share) { share = f; limiting = input; }
        }
      } else {
        // Use the proposed water on both sides of the balance.
        available ??= this.#concentrations();
        // Raising a slack import cannot change the optimal diet or its
        // uptake. Reuse the entire contribution in the original order.
        if (trial && row.post && !(row.bound & (1 << compound)) &&
            available[compound] * s.ex.q.draw[compound] >= row.budget.supply[compound]) {
          for (let i = 0; i < NF; i++) total[i] += row.post[i];
          continue;
        }
        budget = this.#limitedDiet(row, available, trial);
      }
      const meal = this.#meal(row, budget, share);
      const { supported, fed } = meal;
      share = meal.share;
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
      const post = !trial && row.flexible ? (row.post ??= new Float64Array(NF)) : null;
      for (let i = 0; i < NF; i++) {
        const amount = released(s, budget, i, seconds, change, old - left);
        if (post) post[i] = amount;
        total[i] += amount;
      }
    }
    if (!trial) this.#plan.evaluated = true;
    const per = this.#plan.h * this.P.squaresPerPopulation / w.depth;
    for (let i = 0; i < NF; i++) if (total[i] !== 0) add(w, i, total[i] / (per * HOLDS[i]));
  }
  record(into, h = 0, more = false) {
    if (!more) {
      this.#accepted.clear(); this.water = 0;
      this.moved.fill(0);
    }
    if (h && into) for (let i = 0; i < NF; i++) this.moved[i] += h * into[i];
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
  balance(b, h) {
    const span = h * this.P.turnover / 60;
    const scale = this.P.volume(this.k) / this.P.squaresPerPopulation;
    for (const [s, row] of this.#accepted) {
      const { born, dead, pop, left, retired, intrinsic, minutes, exports } = row;
      const old = (s.replacing?.left ?? 1) * s.pop;
      // The large, nearly equal gross counts can each have rounded.
      // Compare to their scale, including for a tiny founding colony.
      const error = SUPPLY_ERROR * Math.max(s.pop, born, dead, pop);
      // Cell-minutes divided by elapsed minutes is the mean census.
      // Survivors lived through the interval. At most the founders and
      // every birth could have been present, subject to available space.
      const mean = minutes / span;
      const most = Math.min(s.capacity ?? Infinity, s.pop + born);
      const possible = minutes * 60 * s.ex.q.limit;
      if (exports != null) {
        if (exports.length !== NF) throw RangeError('Invalid population ledger in ' + this.k);
        for (let i = 0; i < NF; i++) if (exports[i] !== 0) {
          const max = potentialRelease(s.ex.q, i) * (60 * minutes);
          if (!MADE.includes(i) || !nonnegative(exports[i]) || !nonnegative(max) ||
              exports[i] > max * (1 + SUPPLY_ERROR))
            throw RangeError('Invalid population ledger in ' + this.k);
        }
      }
      if (![born, dead, pop, left, retired, intrinsic, minutes].every(nonnegative) ||
          !nonnegative(mean) || !nonnegative(most) || mean > most * (1 + SUPPLY_ERROR) ||
          left > mean * (1 + SUPPLY_ERROR) || s.pop - dead > mean + error ||
          !nonnegative(possible) || born > possible * (1 + SUPPLY_ERROR) || pop > (s.capacity ?? Infinity) * (1 + SUPPLY_ERROR) ||
          left > pop || left > old || retired > dead + error || intrinsic > dead + error ||
          Math.abs(s.pop - pop + (born - dead)) > error || Math.abs(old - left - retired) > error)
        throw RangeError('Invalid population ledger in ' + this.k);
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
