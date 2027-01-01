import test from 'node:test';
import assert from 'node:assert/strict';
import { AtomBalance, IX, NF, RX } from '../js/chem.js';
import { CellBudget, ReactionSum, exchange, express, newCell, live, pond, cruise, cruiseCost } from '../js/cell.js';
import { World } from '../js/world.js';
import { Rng } from '../js/util.js';
import { newSpecies } from '../js/species.js';
import { enzymeGenome } from './fixtures/cells.mjs';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-11, a + ' vs ' + b);
const water = () => new Float64Array(NF).fill(1);

test('the cell reports signed membrane transfer, including overflow, separately from chemistry', () => {
  const g = enzymeGenome('glc>ch4+co2'), ph = express(g);
  const c = newCell({ g, ph }, 0, 0, () => 0.5);
  c.st.fill(0);
  c.st[IX.aa] = ph.caps[IX.aa] + 3;
  c.st[IX.glc] = ph.enz[0].kept[0] + 1; // one unit above what the cell keeps for copying
  const env = { T: 25, pH: 8, light: 0, conc: () => 0, avail: () => 0 };
  const crossing = new Float64Array(NF), reactions = new ReactionSum();
  env.give = (i, amount) => { crossing[i] += amount; };
  for (let i = 0; i < 40; i++) live(c, env, 0.025, { reactions, growth: 0 });
  assert.ok(crossing[IX.ch4] > 0);
  close(crossing[IX.aa], 3);
  const q = reactions.exchange(1, 0, new Float64Array(NF), 0, 0, 0, { c: water(), draw: water() });
  for (let i = 0; i < NF; i++) close(q.release[i], Math.max(0, crossing[i]));
  // Inherited material can actually leave once, but cannot recur.
  assert.equal(q[IX.aa], 0);
  assert.ok(q[IX.ch4] > 0);
});

test('reuptake limits the whole reaction, including coproducts, ATP and solvent', () => {
  const r = new ReactionSum();
  r.run(RX['ace>ch4+co2'], 1, 4);
  r.transfer(IX.ch4, 0.75);
  r.transfer(IX.ch4, -0.5);
  r.transfer(IX.co2, 1);
  const q = r.exchange(1, 0, new Float64Array(NF), 2, 0, 10, { c: water(), draw: water() });
  assert.throws(() => { q.release[IX.ch4] = 1; }, TypeError);
  const b = new CellBudget(structuredClone(q));
  for (const amount of [1, 0.1, 0, 1]) {
    const c = water();
    c[IX.ace] = amount;
    b.evaluate(water(), c);
    const x = Math.min(amount, 0.25);
    close(b.net[IX.ch4], x);
    close(b.net[IX.co2], x);
    close(b.net[IX.ace], -x);
    close(b.atp, 4 * x);
    close(b.starve, (2 - b.atp) / 10);
  }
});

test('a larger waste stream cannot win at the expense of maintenance', () => {
  const r = new ReactionSum();
  r.run(RX['glc>ch4+co2'], 1, 1);
  r.run(RX['glc>ace'], 1, 2);
  for (const i of [IX.ch4, IX.co2, IX.ace]) r.transfer(i, 3);
  const c = water();
  c[IX.glc] = 2;
  const q = r.exchange(1, 0, new Float64Array(NF), 2, 0, 1, { c, draw: water() });
  const b = new CellBudget(q);
  // One glucose can pay upkeep via three acetates. Maximising the
  // number of molecules exported favours six gas molecules instead.
  b.evaluate(c, water());
  close(b.atp, 2);
  close(b.starve, 0);
  close(b.net[IX.ace], 3);
  close(b.net[IX.ch4], 0);
  close(b.net[IX.co2], 0);
});

test('a respiratory cell can keep some of its fuel to build a daughter', () => {
  const r = new ReactionSum(), body = new Float64Array(NF);
  r.run(RX['aa+o2>co2+h2o+nh3'], 1, 4);
  r.transfer(IX.co2, 3);
  r.transfer(IX.nh3, 1);
  body[IX.aa] = 1;
  const c = water(), draw = water();
  c[IX.aa] = 2;
  draw[IX.o2] = 3;
  const q = r.exchange(1, 1, body, 1, 0, 2, { c, draw });
  const b = new CellBudget(q), here = c.slice();
  // Respiring x amino acids pays for upkeep and y copies if 4x ≥ 1 + 2y.
  // At half supply, x + y ≤ 1. Matching the rich pond's waste would
  // spend the whole amino acid on respiration and leave none for growth.
  for (const [supply, x, y] of [[2, 1, 1], [1, 0.5, 0.5], [0.25, 0.25, 0], [0.125, 0.125, 0], [1, 0.5, 0.5]]) {
    here[IX.aa] = supply;
    b.evaluate(c, here);
    close(b.rate, y);
    close(b.net[IX.aa], -x - y);
    close(b.net[IX.o2], -3 * x);
    close(b.net[IX.co2], 3 * x);
    close(b.net[IX.nh3], x);
    close(b.water, 2 * x);
    close(b.atp, 4 * x);
    close(b.starve, Math.max(0, 1 - 4 * x) / 2);
  }
});

test('ATP from filling a retained store cannot continue when copying stalls', () => {
  const r = new ReactionSum(), body = new Float64Array(NF);
  r.run(RX['glc+nh3>aa+h2o'], 1, 4);
  r.transfer(IX.glc, -1);
  body[IX.aa] = 2; body[IX.nuc] = 1;
  const c = water(), draw = water();
  draw[IX.nh3] = 2;
  c[IX.aa] = 0;
  const q = r.exchange(1, 1, body, 1, 0, 2, { c, draw }), b = new CellBudget(q);
  assert.ok(q.rate > 0);
  for (const nuc of [1, 0.6, 0, 1]) {
    const trial = c.slice();
    trial[IX.nuc] = nuc;
    b.evaluate(c, trial);
    assert.equal(b.net[IX.aa], 0);
    assert.ok(b.rate <= nuc);
    close(b.chemistry[IX.aa], 2 * b.rate);
    close(b.net[IX.glc], -b.rate);
    close(b.net[IX.nh3], -2 * b.rate);
    close(b.water, 2 * b.rate);
    close(b.atp, 4 * b.rate);
    if (!nuc) { assert.equal(b.rate, 0); assert.equal(b.starve, 0.5); }
  }
});

// Food leaves a cell only as the waste of a complex that earns ATP by making it, run for the ATP when its store is full.
test('a glucose-making vent colony gives off no food it spends ATP to make', () => {
  const k = 'alkaline', w = new World('g3yfbb', k), p = w.planet;
  p.begin('hadean');
  const pool = p.water[k], before = pool.c.slice(), l = w.settlers(k, p.near[k]);
  p.foundCommunity(k, l);
  const species = l.list.filter(s => s.ph.makes.includes(IX.glc));
  assert.ok(species.length > 0);
  assert.ok(species.some(s => s.pop > 0 && s.ex.q.rate > 0 && s.ex.q[IX.ch4] > 0));
  const waste = (s, i) => s.ex.q.paths.some(t => t.atp > 0 && t.flux.some(([j, v]) => j === i && v > 0));
  assert.ok(species.every(s => !waste(s, IX.glc)));
  for (const i of [IX.glc, IX.aa, IX.fa]) {
    for (const s of species) if (!waste(s, i)) assert.ok(s.ex.q[i] <= 0);
    if (!l.list.some(s => waste(s, i))) assert.ok(pool.c[i] <= before[i]);
  }
  for (const s of l.list) {
    const { c, q } = s.ex, b = new CellBudget(structuredClone(q));
    for (const factor of [1, 0, 0.15, 4]) {
      const trial = c.map((x, i) => i % 2 ? x : x * factor);
      b.evaluate(c, trial);
      const balance = new AtomBalance();
      balance.clear(q.paths.reduce((n, t) => n + t.extent, 0));
      for (let i = 0; i < NF; i++) {
        assert.ok(b.net[i] <= (q.release?.[i] || 0) + 1e-12);
        assert.ok(-b.net[i] <= (q.draw?.[i] || 0) * trial[i] + 1e-12);
        close(b.net[i] + b.rate * q.body[i], b.chemistry[i]);
        balance.add(i, b.chemistry[i]);
      }
      balance.add(IX.h2o, b.water);
      balance.check('vent exchange');
    }
  }
});

test('an acetogen that builds from its own acetate gives off the rest and grows as its swimming cells do', () => {
  // Acetogenesis runs for ATP, not only for the acetate the cell builds with, so the rest overflows its store.
  const c = new Float64Array(NF);
  for (const name of ['co2', 'h2', 'nh3', 'pho', 'fe3', 'fa']) c[IX[name]] = 0.5;
  const at = { c, T: 45, pH: 8.8, light: 0 };
  const { g, ph } = newSpecies(Rng('founderh2'), at, 0, {}, candidate => exchange(candidate, at).rate, true);
  assert.ok(ph.enz.some(e => e.rx.key === 'co2+h2>ace+h2o') && ph.users[IX.ace].length);
  const q = exchange(g, at);
  assert.ok(q.rate > 0 && q[IX.ace] > 0);
  const cell = newCell({ g, ph }, 0, 0, () => 0.5);
  cell.st.fill(0);
  const env = pond(ph, at, cruise(ph, at), 0.25), work = cruiseCost(ph, at);
  let t = 0;
  for (; t < 1000 && cell.hp > 0 && cell.grow < 1; t += 0.25) live(cell, env, 0.25, { work });
  assert.ok(cell.grow >= 1 && Math.abs(t * q.rate - 1) < 0.25, t + ' s against ' + 1 / q.rate);
});

test('successive trial waters agree exactly with fresh allocations across limiting nutrients and ties', () => {
  const r = new ReactionSum(), body = new Float64Array(NF);
  r.run(RX['glc+o2>co2+h2o'], 1, 10);
  r.run(RX['glc>ch4+co2'], 0.5, 3);
  r.run(RX['glc+nh3>aa+h2o'], 0.5, -1);
  r.transfer(IX.co2, 5);
  r.transfer(IX.ch4, 0.75);
  body[IX.glc] = 2; body[IX.nuc] = body[IX.aa] = 1;
  const c = water(), draw = water();
  draw[IX.o2] = 6;
  const q = r.exchange(1, 1, body, 1, 0, 2, { c, draw });
  const b = new CellBudget(structuredClone(q));
  for (const ammonia of [1, 0.3, 0.01, 0]) {
    for (const [glc, o2, nuc] of [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 0, 1], [1, 1e-24, 1],
      [1e-24, 1e-24, 1], [0, 0, 0], [1, 1, 0], [0.75, 0.5, 1], [0.75, 0.5, 1 + Number.EPSILON],
      [0.75, 0.5, 1 - Number.EPSILON], [0.75, 0.5, 1 + 1e-7], [6, 1, 1]]) {
      const here = c.slice();
      here[IX.glc] = glc; here[IX.o2] = o2; here[IX.nuc] = nuc; here[IX.nh3] = ammonia;
      const state = a => {
        a.evaluate(c, here);
        // Two allocations can agree on growth while choosing different
        // pathways or leaving different room for the next import.
        return [a.rate, a.atp, a.water, a.starve, a.supplyATP, a.chemistry, a.net, a.ids, a.values];
      };
      assert.deepEqual(state(b), state(new CellBudget(q)));
    }
  }
});

test('equally productive pathways do not swap a whole import for a trace change in water', () => {
  // One glucose from light. The cell can make the rest of its amino
  // acids from imported glucose and ammonia, or import them directly.
  const r = new ReactionSum(), body = new Float64Array(NF);
  r.run(RX['co2+h2o>glc+o2'], 1);
  r.run(RX['glc+nh3>aa+h2o'], 1);
  r.transfer(IX.o2, 6);
  body[IX.glc] = 1; body[IX.nuc] = 2; body[IX.aa] = 4;
  const c = water().fill(6);
  c[IX.glc] = 0.5;
  const b = new CellBudget(r.exchange(1, 1, body, 0, 0, 0, { c, draw: water() }));
  const uptake = (nuc, aa) => {
    const here = c.slice();
    here[IX.nuc] = nuc; here[IX.aa] = aa;
    b.evaluate(c, here);
    close(b.rate, nuc / 2);
    close(b.net[IX.o2], 6);
    close(-b.net[IX.aa] - b.net[IX.nh3], 4 * b.rate);
    return -b.net[IX.nh3];
  };
  const left = uptake(1 - 1e-8, 6), right = uptake(1 + 1e-8, 6);
  assert.ok(Math.abs(left - right) < 1e-7, left + ' vs ' + right);
  // A real shortage can still force the other route.
  close(uptake(1, 0), 2);
  close(uptake(1 - 1e-8, 6), left);
});
