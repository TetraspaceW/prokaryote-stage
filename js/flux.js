// Turn one cell's measured reactions into a repeatable, balanced exchange.
// Variables are maintenance ATP, daughters and one extent per reaction. A
// reaction can slow down, but its inputs, outputs, water and ATP must all
// move together. The zero allocation is always feasible.
import { IX, NF, RX, isEquation } from './chem.js';

// Keep only complete reaction extents. A subnormal rate could round
// each stoichiometric coefficient differently and lose an element.
const MIN_NORMAL = Number.MIN_VALUE / Number.EPSILON;
function path(key, extent, atp, sun) {
  const rx = key === null ? null : RX[key], flux = [];
  // Only cyclic photophosphorylation has no material equation.
  if (!(extent >= MIN_NORMAL && Number.isFinite(extent) && Number.isFinite(atp) &&
        sun >= 0 && Number.isFinite(sun)) ||
      !(key === null ? atp === extent && sun === 0 : isEquation(rx) && rx.key === key))
    throw TypeError('Invalid cell pathway');
  let water = 0;
  if (rx) {
    for (const [side, sign] of [[rx.re, -1], [rx.pr, 1]]) for (const [i, n] of side) {
      const amount = sign * n * extent;
      if (!Number.isFinite(amount)) throw RangeError('Invalid cell pathway');
      if (i === IX.h2o) water += amount;
      else flux.push(Object.freeze([i, amount]));
    }
  }
  return Object.freeze({ key, extent, water, flux: Object.freeze(flux), atp, sun });
}

// All assay inputs are owned by the budget. The only fields still to be
// filled by the first evaluation are results, never chemical coefficients.
const checked = new WeakSet();
const nonnegative = x => Number.isFinite(x) && x >= 0;
function inputs(q) {
  if (![q.limit, q.upkeep, q.copyATP, q.died].every(nonnegative) ||
      (q.draw == null) === (q.imports == null) || !q.body)
    throw TypeError('Invalid cell exchange');
  for (const key of ['body', 'draw', 'imports', 'release']) if (q[key] != null) {
    const amounts = Array.from(q[key]);
    if (amounts.length !== NF || !amounts.every(nonnegative)) throw TypeError('Invalid cell exchange');
    q[key] = Object.freeze(amounts);
  }
  if (q.limit && !q.body.some(v => v > 0)) throw TypeError('Invalid cell exchange');
  checked.add(q);
  return q;
}

// Only balanced reactions can add to the net chemical change. Include solvent
// water even though it isn't a limited cell store. Each daughter withdraws
// exactly the structural material that the population gains.
export class ReactionSum {
  #rows = [];
  #boundary;
  // Net transfer across the membrane. Only efflux, including overflow,
  // can make a recurring release. A filled store or a sister's share
  // never crossed the membrane.
  transfer(i, out) {
    if (!Number.isInteger(i) || i < 0 || i >= NF || !Number.isFinite(out)) throw RangeError('Invalid membrane transfer');
    (this.#boundary ??= new Float64Array(NF))[i] += out;
  }
  #light;
  // Energy from cyclic electron flow moves no atoms. Record it separately
  // so an ATP demand cannot force a fictitious carbon or O2 flux.
  cycle(atp) {
    if (!(Number.isFinite(atp) && atp >= 0)) throw Error('Invalid cyclic ATP');
    if (!atp) return;
    if (!this.#light) {
      this.#light = { extent: 0, earned: 0, sun: 0 };
      this.#rows.push(this.#light);
    }
    this.#light.earned += atp;
    this.#light.extent += atp;
  }
  #enzymes = [];
  run(rx, extent, atp = 0, index = 0, shield = 0, sunlight = 0) {
    if (!(extent >= 0 && sunlight >= 0 && shield >= 0 && Number.isFinite(extent + sunlight + shield))) throw Error('Invalid reaction extent');
    // An assay reuses each enzyme for many ticks. Add up its work
    // first, then apply the chemical equation once at the end.
    let row = this.#enzymes[index];
    if (!row || row.rx !== rx || row.atp !== atp) {
      if (RX[rx.key] !== rx || !Number.isFinite(atp)) throw Error('Invalid reaction extent');
      row = this.#rows.find(p => p.rx === rx && p.atp === atp);
      if (!row) {
        row = { rx, atp, extent: 0, earned: 0, sun: 0 };
        this.#rows.push(row);
      }
      this.#enzymes[index] = row;
    }
    row.earned += (atp - shield) * extent;
    row.sun += sunlight * extent;
    row.extent += extent;
  }
  exchange(span, rate, body, upkeep, died = 0, copyATP = 0, transport) {
    if (!(span > 0 && Number.isFinite(span) && nonnegative(rate) && body?.length === NF))
      throw TypeError('Invalid cell exchange');
    const paths = Object.freeze(this.#rows.filter(r => r.extent / span >= MIN_NORMAL)
      .map(r => path(r.rx?.key ?? null, r.extent / span, r.earned / span, r.sun / span)));
    const release = this.#boundary?.map(v => Math.max(0, v / span));
    let imports;
    if (!transport) {
      imports = Array(NF).fill(0);
      for (const path of paths) for (const [i, n] of path.flux) imports[i] -= n;
      for (let i = 0; i < NF; i++) imports[i] = Math.max(0, imports[i] + rate * body[i]);
    }
    const q = inputs(Object.assign(Array(NF).fill(0), {
      release, limit: died ? 0 : rate, body, upkeep, copyATP, died, paths,
      draw: transport?.draw, imports,
    }));
    // The nominal assay and every planetary trial use exactly the same
    // allocation. A supplied exchange without transport specifies its own
    // import rates at the reference concentration.
    const budget = new CellBudget(q);
    budget.evaluate(transport?.c, transport?.c);
    for (let i = 0; i < NF; i++) q[i] = budget.net[i];
    return Object.freeze(Object.assign(q, { rate: budget.rate, water: budget.water, starve: budget.starve }));
  }
}

// Cancel opposing roundoff only. A trace input on its own remains
// limiting, however small its concentration.
function subtract(u, v) {
  const diff = u - v;
  return Math.abs(diff) <= 2e-13 * (Math.abs(u) + Math.abs(v)) ? 0 : diff;
}

// Scratch for one immutable assay, in amounts per cell per gameplay
// second. Each evaluation can change supply without touching any stock.
export class CellBudget {
  // Structured cloning loses the assay's identity and immutability.
  // Rebuild from a registered equation and one extent. A repeated input
  // can balance atoms but would set a bound twice and be charged twice.
  static read(q) {
    if (checked.has(q)) return q;
    if (!Array.isArray(q?.paths)) throw TypeError('Invalid cell pathways');
    const paths = Array.from(q.paths, p => {
      const clean = path(p.key, p.extent, p.atp, p.sun);
      if (clean.water !== p.water || clean.flux.length !== p.flux?.length ||
          !clean.flux.every(([i,v], j) => p.flux[j]?.[0] === i && p.flux[j][1] === v))
        throw TypeError('Unbalanced cell pathway');
      return clean;
    });
    const copy = Object.assign(Array.from(q), q, { paths: Object.freeze(paths) });
    return Object.freeze(inputs(copy));
  }

  #q;
  get q() { return this.#q; }
  constructor(assay) {
    const q = this.#q = CellBudget.read(assay);
    this.net = new Float64Array(NF);
    this.chemistry = new Float64Array(NF);
    this.supply = new Float64Array(NF);
    this.rate = this.water = this.starve = this.atp = this.supplyATP = 0;
    if (q.died) { this.starve = 1 / q.died; return; }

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
    const terms = Array(NF);
    for (let k = 0; k < q.paths.length; k++) {
      const p = q.paths[k], j = k + 2;
      // Photons freed by slowing a light reaction can run cyclic flow.
      energy[n] += p.sun;
      energy[j] = (p.sun - p.atp) / p.extent;
      for (const [i, v] of p.flux) (terms[i] ??= row())[j] = v / p.extent;
      // Without transport data the ledger prescribes reaction rates.
      // With transport, only cyclic flow and an external source can run
      // independently of observed efflux or demand for products.
      const external = !q.release && !p.flux.some(([i,v]) => v < 0 || q.body[i]);
      if (!q.draw || !p.flux.length || external) release[j] = -1;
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
    for (let i = 0; i < NF; i++) {
      if (!terms[i] && !q.body[i]) continue;
      const t = terms[i] ?? row();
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
    // Measured efflux bounds each outlet. A cell in poorer water
    // can spend scarce inputs on survival and copies before matching
    // the waste stream observed in the assay.
    // A prescribed ledger has no observed efflux. Reproduce its given
    // reaction extents first, including any ATP they cost.
    const objectives = q.release ? [maintain, grow, release] : [release, maintain, grow];
    this.initial = bounds.concat(objectives);
    this.rows = this.initial.map(row);
    this.ids = new Int32Array(n + this.m);
    this.values = new Float64Array(n + this.m);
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

  // One assay, many trial waters. Only the right hand side changes,
  // so the same sequence of leaving rows implies the same objectives,
  // entering variables and final basis. Check every ratio and Bland tie
  // before reusing a pivot. Keep the original order of floating-point
  // operations, including the division for the test and reciprocal for
  // the update. If a different nutrient binds, rebuild from scratch.
  #pivots;
  #replay() {
    const { rows, initial, n } = this;
    for (let i = 0; i < rows.length; i++) rows[i][n] = initial[i][n];
    for (const { r, divisor, column } of this.#pivots) {
      const value = rows[r][n], limit = value / divisor;
      if (!Number.isFinite(limit)) return false;
      const amount = value * (1 / divisor);
      rows[r][n] = amount;
      for (const { i, x, prior } of column) {
        const bound = rows[i][n];
        if (x > 0 && i < this.m) {
          const t = bound / x;
          if (t < limit || (t === limit && prior)) return false;
        }
        rows[i][n] = subtract(bound, x * amount);
      }
    }
    return true;
  }

  // Small primal simplex dictionary. Each row stores a bound minus
  // multiples of the free variables. Swap the entering variable with
  // the first bound it reaches. Break ties by variable ID (Bland).
  #solve() {
    const { n, m, rows, ids } = this;
    // Many assays only run once. Remember columns from the second solve.
    const plan = this.#pivots === undefined ? null : [];
    this.#pivots = null;
    for (let i = 0; i < rows.length; i++) rows[i].set(this.initial[i]);
    for (let i = 0; i < ids.length; i++) ids[i] = i;
    const first = rows[m], second = rows[m + 1], third = rows[m + 2];
    for (let pivots = 0; ; pivots++) {
      if (pivots > 128) throw Error('Cell allocation failed to converge');
      let j = -1;
      for (let k = 0; k < n; k++) {
        const cost = first[k] || second[k] || third[k] || this.#tieCost(k);
        if (cost < 0 && (j < 0 || ids[k] < ids[j])) j = k;
      }
      if (j < 0) break;
      let r = -1, limit = Infinity;
      for (let i = 0; i < m; i++) if (rows[i][j] > 0) {
        const t = rows[i][n] / rows[i][j];
        if (t < limit || (t === limit && ids[n + i] < ids[n + r])) { limit = t; r = i; }
      }
      if (r < 0) throw Error('Unbounded cellular flux');
      const pivot = rows[r], factor = 1 / pivot[j];
      const column = plan && [];
      if (plan) plan.push({ r, divisor: pivot[j], column });
      pivot[j] = 1;
      for (let k = 0; k <= n; k++) pivot[k] *= factor;
      for (let i = 0; i < rows.length; i++) if (i !== r && rows[i][j]) {
        const a = rows[i], x = a[j];
        if (column) column.push({ i, x, prior: ids[n + i] < ids[n + r] });
        a[j] = 0;
        for (let k = 0; k <= n; k++) a[k] = subtract(a[k], x * pivot[k]);
      }
      const id = ids[j]; ids[j] = ids[n + r]; ids[n + r] = id;
    }
    this.#pivots = plan;
  }

  evaluate(was, available) {
    const { q, chemistry, net, supply, n, values } = this;
    if (q.died) return;
    if (q.draw) {
      for (let i = 0; i < NF; i++) supply[i] = available[i] * q.draw[i];
    } else {
      // A ledger without a membrane can draw the specified amount
      // at the reference concentration and proportionally less below it.
      supply.set(q.imports);
      if (available) for (const { i } of this.intake) {
        if (!supply[i]) continue;
        if (available[i] <= 0) supply[i] = 0;
        else if (available[i] < was[i]) supply[i] *= available[i] / was[i];
      }
    }
    // These bounds already include the cost of each daughter. A block
    // that enters only by uptake limits growth just like any other input.
    for (const { index, i } of this.intake) this.initial[index][n] = supply[i];
    if (!this.#pivots || !this.#replay()) this.#solve();
    values.fill(0);
    for (let i = 0; i < this.m; i++) values[this.ids[n + i]] = this.rows[i][n];
    const rate = this.rate = values[1];
    let water = 0, atp = 0;
    chemistry.fill(0);
    for (let k = 0; k < q.paths.length; k++) {
      const p = q.paths[k], x = values[k + 2] / p.extent;
      water += p.water * x;
      atp += p.atp * x + p.sun * (1 - x);
      for (const [i, v] of p.flux) chemistry[i] += x * v;
    }
    this.water = water;
    const pay = q.upkeep + q.copyATP * rate;
    this.atp = this.supplyATP = Math.abs(atp - pay) <= 1e-12 * pay ? pay : atp;
    // A prescribed capacity without measured secretion also has an
    // unthrottled ATP supply. Refinement tracks the supply even when
    // the cell spends less because growth is limited elsewhere.
    if (q.draw && !q.release) {
      let capacity = 0;
      for (const p of q.paths) {
        let x = 1;
        for (const [i, v] of p.flux) if (v < 0) x = Math.min(x, supply[i] / -v);
        capacity += x * p.atp + (1 - x) * p.sun;
      }
      this.supplyATP = Math.max(this.atp, capacity);
    }
    this.starve = q.copyATP ? Math.max(0, (pay - this.atp) / q.copyATP) : 0;
    for (let i = 0; i < NF; i++) net[i] = chemistry[i] - rate * q.body[i];
    // Read binding constraints exactly. A cancelled intermediate must
    // neither require a last molecule from an empty pool nor seed it.
    for (const { index, i } of this.intake) if (!values[n + index]) {
      net[i] = -supply[i] || 0;
      chemistry[i] = net[i] + rate * q.body[i];
    }
    for (const { index, i } of this.outlets) if (!values[n + index]) {
      net[i] = q.release[i];
      chemistry[i] = net[i] + rate * q.body[i];
    }
  }
}
