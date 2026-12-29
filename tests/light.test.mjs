import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF, RX, energyAt, ATP_PER_MJ } from '../js/chem.js';
import { express, exchange, cyclicATP, CellBudget, share, newCell, live, drive } from '../js/cell.js';
import { energyOf, facts } from '../js/parts.js';
import { appraise } from '../js/species.js';
import { SUN } from '../js/biomes.js';
import { processes, samePayments } from '../js/metabolism.js';
import { enzymeGenome } from './fixtures/cells.mjs';

const genome = rx => enzymeGenome(rx, { source: 'light', wall: { type: 'peptidoglycan', nm: 4 } });

test('carbon fixation and cyclic flow cannot both spend the same light', () => {
  for (const rx of ['co2+h2o>glc+o2', 'co2+h2o+h2s>glc+so4', 'co2+fe2+h2o>fe3+glc']) {
    const g = genome(rx), ph = express(g), [e] = ph.enz;
    assert.equal(cyclicATP(e, 2, 2), 0);
    assert.equal(cyclicATP(e, 2, 1), e.price);
    for (const light of [0, SUN / 2, SUN]) {
      const at = { T: 25, pH: 8, light, c: new Float64Array(NF) };
      const q = exchange(g, at), b = new CellBudget(q);
      b.evaluate(at.c, at.c);
      const power = share(ph, light, at) * e.rate * e.price / e.rx.norm;
      assert.ok(Math.abs(b.atp - power) < 1e-10);
      assert.equal(b.rate, 0);
      assert.equal(b.water, 0);
      assert.ok(b.net.every(v => !v));
      at.c.fill(1);
      const fed = new CellBudget(exchange(g, at));
      fed.evaluate(at.c, at.c);
      const fixed = -fed.chemistry[IX.co2] / e.rx.reL.find(([i]) => i === IX.co2)[1];
      assert.ok(fed.atp + fixed * e.price <= power + 1e-10);
    }
  }
  assert.equal(cyclicATP(express(genome('h2o>h2+o2')).enz[0], 1, 0), 0);
});

test('opposite nitrogen reactions cannot bank ATP from different enzyme optima in one cell', () => {
  const forward = 'co2+h2o+n2>glc+no3', reverse = 'glc+no3>co2+h2o+n2';
  const g = enzymeGenome(forward, { source: 'atp' });
  g.items.push(...enzymeGenome(reverse, { source: 'atp' }).items);
  g.items[0].p.T = 4;
  g.items[1].p.T = 46;
  const ph = express(g), c = newCell({ g, ph }, 0, 0, () => 0.5);
  c.st.fill(ph.cap / 3);
  const prices = [];
  live(c, { T: 25, pH: 8, light: 0, conc: () => 0, avail: () => 0, give() {} }, 0.01,
    { reactions: { run(r, extent, gain) { assert.ok(extent > 0); prices.push(gain); } } });
  assert.equal(prices.length, 2);
  assert.ok(prices[0] < 0 && prices[1] > 0);
  assert.ok(prices[0] + prices[1] <= 1e-10);
});

test('every reversible enzyme pair respects the ambient thermodynamic bound', () => {
  for (const r of Object.values(RX)) {
    const back = RX[r.key.split('>').reverse().join('>')];
    if (!back) continue;
    const p = { rx: r.key, T: 4 }, q = { rx: back.key, T: 46 };
    for (const T of [4, 25, 46, 78]) {
      assert.ok(energyOf(p, T) >= energyAt(r, T));
      assert.ok(energyOf(p, T) + energyOf(q, T) >= -1e-10, r.key);
    }
  }
});

test('forecast and pond assay charge the same light budget at the water temperature', () => {
  const g = genome('co2+h2o+n2>glc+no3'), p = g.items[0].p;
  p.T = 4;
  const at = { T: 25, pH: 8, light: SUN, c: new Float64Array(NF) };
  const ph = express(g), [e] = ph.enz;
  const like = Math.exp(-0.5 * ((at.T - p.T) / p.Tw) ** 2);
  const light = share(ph, at.light, at) * like * e.rate / e.rx.norm;
  const power = light * energyAt(e.rx, at.T) * ATP_PER_MJ;
  const b = new CellBudget(exchange(g, at));
  b.evaluate(at.c, at.c);
  assert.ok(power > 0);
  assert.ok(Math.abs(b.atp - power) < 1e-10);
  assert.ok(Math.abs(appraise(g, at).atp + ph.keepUp - power) < 1e-10);
});

test('the HUD and editor keep light and ATP separate when hot water reduces the energy below the minimum', () => {
  const rx = 'aa+h2o>co2+h2+nh3', g = genome(rx), p = g.items[0].p;
  g.items.push(...enzymeGenome(rx, { source: 'atp' }).items);
  const ph = express(g), cold = processes(ph, 25), hot = processes(ph, 65);
  assert.deepEqual(cold.map(g => g.source), ['light', 'ATP']);
  assert.ok(samePayments(cold, ph, 25));
  assert.ok(samePayments(cold, ph, 65));
  assert.deepEqual(hot.map(g => g.source), ['light', 'ATP']);
  assert.ok(samePayments(hot, ph, 25));
  const card = Object.fromEntries(facts(p, false, 65));
  assert.ok(card.Needs && card.Pigment && !card.Costs);
  assert.ok(Object.fromEntries(facts(g.items[1].p, false, 65)).Costs);
});

test('the editor shows how much of each reaction its bare core can power in full sun', () => {
  for (const rx of ['aa+h2o>co2+h2+nh3', 'co2+h2o>glc+o2']) {
    const g = genome(rx), p = g.items[0].p, ph = express(g);
    const ratio = share(ph, SUN, { T: p.T, pH: p.pH });
    assert.ok(Math.abs(drive(p, SUN) - ratio) < 1e-12);
    assert.ok(Object.fromEntries(facts(p)).Pigment.includes(Math.round(ratio * 100) + '%'));
  }
});
