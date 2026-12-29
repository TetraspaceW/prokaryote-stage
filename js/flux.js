// Turn one cell's measured reactions into a repeatable, balanced exchange.
// Variables are maintenance ATP, daughters and one extent per reaction. A
// reaction can slow down, but its inputs, outputs, water and ATP must all
// move together. The zero allocation is always feasible.
import { NF } from './chem.js';

// Cancel opposing roundoff only. A trace input on its own remains
// limiting, however small its concentration.
function subtract(u, v) {
  const diff = u - v;
  return Math.abs(diff) <= 2e-13 * (Math.abs(u) + Math.abs(v)) ? 0 : diff;
}

export class FluxBudget {
  constructor(q) {
    const n = this.n = 2 + q.paths.length, row = () => new Float64Array(n + 1);
    const bounds = [q.upkeep, q.limit, ...q.paths.map(p => p.extent)].map((max, j) => {
      const a = row();
      a[j] = 1; a[n] = max;
      return a;
    });
    const energy = row(), release = row(), maintain = row(), grow = row();
    energy[0] = 1; energy[1] = q.copyATP;
    maintain[0] = -1; grow[1] = -1;

    // For each solute i, -transport <= sum(Sij xj) - body_i * births
    // <= net outward transfer measured in the pond. Water is separate.
    const terms = Array.from({ length: NF }, row);
    for (let k = 0; k < q.paths.length; k++) {
      const p = q.paths[k], j = k + 2;
      // Photons freed by slowing a light reaction can run cyclic flow.
      energy[n] += p.sun;
      energy[j] = (p.sun - p.atp) / p.extent;
      for (const [i, v] of p.flux) terms[i][j] = v / p.extent;
      // A standalone reaction ledger may specify an external source
      // (e.g. water splitting) without measuring a membrane.
      if (!p.flux.length || (!q.release && !p.inputs.length && !p.flux.some(([i]) => q.body[i]))) release[j] = -1;
    }
    bounds.push(energy);
    if (q.upkeep && q.limit) {
      // Only the fraction that can pay maintenance can copy. A route that
      // earns ATP while building a daughter may support this fraction even
      // when it cannot support the entire population.
      const active = row();
      active[0] = -q.limit; active[1] = q.upkeep;
      bounds.push(active);
    }
    this.intake = [];
    this.outlets = [];
    this.food = [];
    for (let i = 0; i < NF; i++) {
      const t = terms[i];
      if (q.body[i] && !t.some(Boolean)) this.food.push(i);
      t[1] = -q.body[i];
      if (t.some(v => v < 0)) {
        this.intake.push({ index: bounds.length, i });
        bounds.push(t.map(v => -v));
      }
      if (q.release && t.some(v => v > 0)) {
        if (q.release[i] > 0) for (let j = 1; j < n; j++) release[j] -= t[j];
        this.outlets.push({ index: bounds.length, i });
        t[n] = q.release[i];
        bounds.push(t);
      }
    }
    this.m = bounds.length;
    // Match observed efflux as closely as the budgets allow. Among
    // equally good matches pay upkeep first, then maximise births.
    this.initial = bounds.concat(release, maintain, grow);
    this.rows = this.initial.map(row);
    this.order = Int32Array.from({ length: n + this.m }, (_, j) => j);
    this.ids = this.order.slice();
    this.values = new Float64Array(this.ids.length);
    this.bounds = new Float64Array(this.m);
    for (let i = 0; i < this.m; i++) this.bounds[i] = bounds[i][n];
    this.repeated = false;
    this.plan = null;
  }

  // Only the right-hand sides change as the solver tries new water.
  // Replay the last pivots on those bounds alone, in the original order
  // and arithmetic. If a competing bound would win, including a tie
  // broken by variable ID, solve afresh.
  #replay() {
    const { n, m, ids, values, trial } = this;
    trial.set(this.bounds);
    for (const { r, column, changed, earlier } of this.plan) {
      const limit = trial[r] / column[r];
      for (const i of changed) if (column[i] > 0) {
        const t = trial[i] / column[i];
        if (t < limit || (t === limit && earlier[i])) return false;
      }
      trial[r] *= 1 / column[r];
      for (const i of changed) trial[i] = subtract(trial[i], column[i] * trial[r]);
    }
    // The same variables are basic, all other entries are still zero.
    for (let i = 0; i < m; i++) values[ids[n + i]] = trial[i];
    return true;
  }

  // Equal export, upkeep and growth can still have very different
  // imports. Stopping at the first such solution lets a tiny change in
  // water switch an entire pathway on or off. Break only exact ties by
  // minimising reaction extents in reverse assay order, one at a time.
  // The last reaction affected decides the sign. An entering reaction
  // increases by one, a basic reaction changes by -row[k].
  #tieCost(k) {
    const { n, m, ids, rows } = this;
    let last = ids[k] < n ? ids[k] : 1, cost = 1;
    for (let i = 0; i < m; i++) {
      const id = ids[n + i];
      if (id > last && id < n && rows[i][k]) {
        last = id;
        cost = -rows[i][k];
      }
    }
    return cost;
  }

  // Small primal simplex dictionary. Each row stores a bound minus
  // multiples of the free variables. Swap the entering variable with
  // the first bound it reaches. Break ties by variable ID (Bland).
  solve() {
    const { n, m, rows, ids, values } = this;
    if (this.plan && this.#replay()) return;
    // One-shot founder assays need no cache. Publish only a complete
    // plan, so an interrupted solve cannot leave a partial one in use.
    const plan = this.repeated ? this.plan ?? [] : null;
    this.plan = null;
    this.repeated = true;
    if (plan) this.trial ??= new Float64Array(m);
    for (let i = 0; i < rows.length; i++) rows[i].set(this.initial[i]);
    for (let i = 0; i < m; i++) rows[i][n] = this.bounds[i];
    ids.set(this.order);
    const efflux = rows[m], maintenance = rows[m + 1], growth = rows[m + 2];
    for (let pivots = 0; ; pivots++) {
      if (pivots > 128) throw Error('Cell allocation failed to converge');
      let j = -1;
      for (let k = 0; k < n; k++) {
        const cost = efflux[k] || maintenance[k] || growth[k] || this.#tieCost(k);
        if (cost < 0 && (j < 0 || ids[k] < ids[j])) j = k;
      }
      if (j < 0) {
        if (plan) plan.length = pivots;
        break;
      }
      let r = -1, limit = Infinity;
      for (let i = 0; i < m; i++) if (rows[i][j] > 0) {
        const t = rows[i][n] / rows[i][j];
        if (t < limit || (t === limit && ids[n + i] < ids[n + r])) { limit = t; r = i; }
      }
      if (r < 0) throw Error('Unbounded cellular flux');
      if (plan) {
        const step = plan[pivots] ??= { column: new Float64Array(m), changed: [], earlier: new Uint8Array(m) };
        step.r = r;
        step.changed.length = 0;
        for (let i = 0; i < m; i++) {
          step.column[i] = rows[i][j];
          if (i === r || !step.column[i]) continue;
          step.changed.push(i);
          step.earlier[i] = ids[n + i] < ids[n + r];
        }
      }
      const pivot = rows[r], factor = 1 / pivot[j];
      pivot[j] = 1;
      for (let k = 0; k <= n; k++) pivot[k] *= factor;
      for (let i = 0; i < rows.length; i++) if (i !== r && rows[i][j]) {
        const a = rows[i], x = a[j];
        a[j] = 0;
        for (let k = 0; k <= n; k++) a[k] = subtract(a[k], x * pivot[k]);
      }
      const id = ids[j]; ids[j] = ids[n + r]; ids[n + r] = id;
    }
    this.plan = plan;
    values.fill(0);
    for (let i = 0; i < m; i++) values[ids[n + i]] = rows[i][n];
  }

  evaluate(b, available, smooth) {
    const { bounds, n, values } = this;
    const { q, chemistry, net, supply } = b;
    bounds[1] = q.limit;
    for (let i = 0; i < NF; i++) supply[i] = available[i] * q.draw[i];
    for (const { index, i } of this.intake) bounds[index] = supply[i];
    let mask = 0;
    // The continuation solver can approach a tie between essential
    // imports along a rounded minimum. Its accepted solution is sharp.
    let food = Infinity, nutrient = 0;
    for (const i of this.food) {
      const rate = bounds[1], t = supply[i] / q.body[i], delta = smooth * Math.max(t, rate);
      bounds[1] = Math.min(t, rate) - (delta && Math.abs(t - rate) < delta ?
        (delta - Math.abs(t - rate)) ** 2 / (4 * delta) : 0);
      if (t < food) { food = t; nutrient = 1 << i; }
      if (smooth) mask |= 1 << i;
    }
    mask |= nutrient;
    this.solve();
    const rate = b.rate = values[1];
    let water = 0, atp = 0;
    chemistry.fill(0);
    for (let k = 0; k < q.paths.length; k++) {
      const p = q.paths[k], x = values[k + 2] / p.extent;
      water += p.water * x;
      atp += p.atp * x + p.sun * (1 - x);
      for (const [i, v] of p.flux) chemistry[i] += x * v;
    }
    b.water = water;
    const pay = q.upkeep + q.copyATP * rate;
    b.atp = b.supplyATP = Math.abs(atp - pay) <= 1e-12 * pay ? pay : atp;
    // A prescribed capacity without measured secretion also has an
    // unthrottled ATP supply. Refinement tracks the supply even when
    // the cell spends less because growth is limited elsewhere.
    if (!q.release) {
      let capacity = 0;
      for (const p of q.paths) {
        let x = 1, limiting = 0;
        for (const [i, v] of p.inputs) if (supply[i] < -v * x) {
          x = supply[i] / -v;
          limiting = 1 << i;
        }
        mask |= limiting;
        capacity += x * p.atp + (1 - x) * p.sun;
      }
      b.supplyATP = Math.max(b.atp, capacity);
    }
    b.starve = q.copyATP ? Math.max(0, (pay - b.atp) / q.copyATP) : 0;
    for (let i = 0; i < NF; i++) net[i] = chemistry[i] - rate * q.body[i];
    // Read binding constraints exactly. A cancelled intermediate must
    // neither require a last molecule from an empty pool nor seed it.
    for (const { index, i } of this.intake) if (!values[n + index]) {
      net[i] = -supply[i] || 0;
      chemistry[i] = net[i] + rate * q.body[i];
      mask |= 1 << i;
    }
    for (const { index, i } of this.outlets) if (!values[n + index]) {
      net[i] = q.release[i];
      chemistry[i] = net[i] + rate * q.body[i];
    }
    return mask;
  }
}
