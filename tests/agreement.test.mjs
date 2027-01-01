import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF } from '../js/chem.js';
import { BIOMES, SUN } from '../js/biomes.js';
import { BUILD, CellBudget, cruise, cruiseCost, exchange, express, live, newCell, newbornStores, pond, settledExchange, unlaid } from '../js/cell.js';
import { newSpecies, mutate } from '../js/species.js';
import { World } from '../js/world.js';
import { Rng } from '../js/util.js';

// A settled population's plan (settledExchange, CellBudget) is what one of its swimming cells averages in the long run
// in the same fixed water. The two share their per-enzyme rules (cell.js), so this checks the budget's treatment of
// stores and demand, not a fit.

// The swimming cell's long-run average in a fixed water: what crossed its membrane per second, and how fast it copies
// itself. A division waits for the slowest building block still being laid down. Stores take hours to fill the first
// time, so measure after they have. The half of its stores each daughter takes counts as the population's books do
// (newbornStores): what it holds beyond them stays in the water.
export const SPAN = 4000;
export function swimming(ph, at, settle = 20000, span = SPAN, dt = 0.25) {
  const env = pond(ph, at, cruise(ph, at), dt, true), work = cruiseCost(ph, at);
  const c = newCell({ ph }, 0, 0, () => 0);
  c.st.fill(0);
  const net = new Float64Array(NF), laid = BUILD.map(() => 0), progress = () => BUILD.map(b => c[b.g]), carried = newbornStores(ph);
  const measure = { transfer(i, out) { net[i] += out; }, run() {}, cycle() {} };
  let reactions = null, from;
  for (let t = 0; t < settle + span; t += dt) {
    if (c.grow >= 1) {
      if (reactions) BUILD.forEach((b, k) => { laid[k] += ph.cost[b.k] - from[k]; from[k] = 0; });
      if (reactions) for (let i = 0; i < NF; i++) net[i] += 0.5 * c.st[i] - carried[i];
      for (let i = 0; i < NF; i++) c.st[i] *= 0.5;
      c.atp *= 0.5;
      unlaid(c);
    }
    if (t === settle) { reactions = measure; from = progress(); }
    live(c, env, dt, { work, reactions });
    if (c.hp <= 0) return { died: true };
  }
  const end = progress(), rates = [], done = [];
  BUILD.forEach((b, k) => {
    if (!ph.cost[b.k]) return;
    laid[k] += end[k] - from[k];
    (end[k] < ph.cost[b.k] ? rates : done).push(laid[k] / ph.cost[b.k] / span);
  });
  return { net: net.map(v => v / span), rate: rates.length ? Math.min(...rates) : Math.max(0, ...done) };
}

// Founders of a new world in their home waters, and randomly built and mutated cells in random waters.
export function founders() {
  const w = new World('agreement', 'shallows'), P = w.planet;
  P.begin('hadean');
  w.rewater();
  for (const { id } of BIOMES) if (P.near[id]) { P.settling = P.settle(id); P.work(Infinity); }
  return P.everyone().filter(s => s.ex).map(s => {
    const at = w.expect(s.home.x, s.home.y), home = P.water[s.home.k];
    at.c = Float64Array.from({ length: NF }, (_, i) => home.amount(i) / home.wetDepth);
    return { ph: s.ex.ph, at };
  });
}
export function strangers(n) {
  const r = Rng('agreement strangers'), out = [];
  for (let k = 0; k < n; k++) {
    const c = Float64Array.from({ length: NF }, () => r() < 0.3 ? 0 : r() ** 3 * 2);
    const at = { c, T: 5 + r() * 70, pH: 5 + r() * 5, light: k % 3 ? SUN * r() : 0 };
    const sp = newSpecies(r, at, 2, { k: 'open', x: 0, y: 0 }, g => exchange(g, at).rate, k % 2 === 0, k % 4 === 0);
    // Mutants carry motors, secretors and walls that change work and drag.
    for (let m = 0; m < 3; m++) mutate(sp, r, at, 3, () => r());
    out.push({ ph: express(sp.g), at });
  }
  return out;
}

export function compare({ ph, at }) {
  const swim = swimming(ph, at), q = settledExchange(ph, at), plan = new CellBudget(q);
  if (q.died) return { swim, died: true };
  plan.evaluate(at.c, at.c);
  if (swim.died) return { swim, plan };
  // Each compound's miss as a share of everything the swimming cell exchanges.
  let miss = 0, scale = 0;
  for (let i = 0; i < NF; i++) if (i !== IX.h2o) { miss += Math.abs(plan.net[i] - swim.net[i]); scale += Math.abs(swim.net[i]); }
  return { swim, plan, miss: scale ? miss / scale : 0 };
}
const quantile = (a, f) => a[Math.floor(f * (a.length - 1))];

test('a settled population exchanges and grows as its swimming cells do in the long run', () => {
  const sample = founders().filter((_, k) => k % 3 === 0).concat(strangers(16));
  const rows = sample.map(compare);
  const alive = rows.filter(r => !r.died && !r.swim.died);
  // A cell that copies itself more slowly than once in the span spends all of it in one phase of its cycle (making
  // only nucleotides, say), so what it exchanges there is not its average. Compare exchange for cells that copy
  // within the span, and for cells the plan says barely grow.
  const cycling = alive.filter(r => r.swim.rate * SPAN >= 1 || r.plan.rate * SPAN < 0.01);
  const misses = cycling.map(r => r.miss).sort((a, b) => a - b);
  // Close to break-even, a few per cent more uptake can multiply growth, so compare only clear growers.
  const both = alive.filter(r => r.swim.rate > 1e-4 && r.plan.rate > 1e-4).map(r => r.plan.rate / r.swim.rate).sort((a, b) => a - b);
  const stats = { cases: rows.length, alive: alive.length, cycling: cycling.length, miss: [0.5, 0.9].map(f => quantile(misses, f)),
    ratio: [0.1, 0.5, 0.9].map(f => quantile(both, f)), both: both.length };
  assert.ok(cycling.length >= 10 && both.length >= 6, JSON.stringify(stats));
  // Growing cells miss by about a fifth: the plan's ATP per copy is close to, not exactly, a swimmer's.
  assert.ok(stats.miss[0] <= 0.25 && stats.miss[1] <= 0.7, JSON.stringify(stats));
  assert.ok(stats.ratio[1] >= 0.75 && stats.ratio[1] <= 1.6, JSON.stringify(stats));
  assert.ok(stats.ratio[0] >= 0.5 && stats.ratio[2] <= 2.5, JSON.stringify(stats));
});

test('heat that unfolds a cell kills it in the plan and in the water', () => {
  for (const { ph, at } of strangers(8)) {
    const hostile = { ...at, T: at.T + 45, pH: at.pH > 7 ? 2.5 : 11.5 };
    const q = settledExchange(ph, hostile);
    assert.ok(q.died > 0);
    assert.ok(swimming(ph, hostile, 0, 4 * q.died).died);
  }
});
