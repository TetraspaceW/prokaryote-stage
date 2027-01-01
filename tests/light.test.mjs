import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF, RX, energyAt, ATP_PER_MJ } from '../js/chem.js';
import { express, exchange, enzymeAt, cyclicATP, CellBudget, share, newCell, live, drive } from '../js/cell.js';
import { energyOf, facts } from '../js/parts.js';
import { compileEcology } from '../js/environment.js';
import { geology } from '../js/geology.js';
import { appraise } from '../js/species.js';
import { CORE, SUN, caught, photoATP, photonCost } from '../js/biomes.js';
import { processes, samePayments } from '../js/metabolism.js';
import { antenna, enzymeGenome } from './fixtures/cells.mjs';

const genome = rx => enzymeGenome(rx, { source: 'light', wall: { type: 'peptidoglycan', nm: 4 } });

test('a geology mod can choose the cyclic yield and older files keep equal yields', () => {
  const { cyclicGain, ...older } = geology.ecology;
  assert.equal(compileEcology(older).cyclicGain, 1);
  assert.equal(compileEcology({ ...older, cyclicGain: 0 }).cyclicGain, 0);
  assert.throws(() => compileEcology({ ...older, cyclicGain: -1 }), /cyclicGain/);
});

test('carbon fixation and cyclic flow cannot both spend the same light', () => {
  for (const rx of ['co2+h2o>glc+o2', 'co2+h2o+h2s>glc+so4', 'co2+fe2+h2o>fe3+glc']) {
    const g = genome(rx), ph = express(g), [e] = ph.enz;
    assert.equal(cyclicATP(e, 2, 2), 0);
    assert.equal(cyclicATP(e, 2, 1), Math.min(2 * e.atp, e.price + e.atp));
    assert.ok(e.atp > 0);
    for (const light of [0, SUN / 2, SUN]) {
      const at = { T: 25, pH: 8, light, c: new Float64Array(NF) };
      const q = exchange(g, at), b = new CellBudget(q);
      b.evaluate(at.c, at.c);
      const capacity = share(ph, light, at) * e.rate / e.rx.norm;
      const power = capacity * (e.price + e.atp);
      assert.ok(power <= caught(light, CORE * e.rate) * ATP_PER_MJ + 1e-10);
      assert.ok(Math.abs(b.atp - cyclicATP(e, capacity, 0)) < 1e-10);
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
  assert.equal(RX['h2o>h2+o2'].pairs, 2);
  assert.equal(RX['co2+h2o>glc+o2'].pairs, 12);
  assert.equal(photoATP(RX['glc>ace']), 0);
});

test('opposite nitrogen reactions cannot bank ATP from different enzyme optima in one cell', () => {
  const forward = 'co2+h2o+n2>glc+no3', reverse = 'glc+no3>co2+h2o+n2';
  const g = enzymeGenome(forward, { source: 'atp' });
  g.items.push(...enzymeGenome(reverse, { source: 'atp' }).items);
  g.items[0].p.T = 4;
  g.items[1].p.T = 46;
  const ph = express(g), c = newCell({ g, ph }, 0, 0, () => 0.5);
  c.st.fill(ph.cap / 2);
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
  const power = cyclicATP(enzymeAt(e, at.T), light, 0);
  const cost = light * photonCost(e.rx, energyOf(p, at.T));
  assert.ok(Math.abs(cost - caught(SUN, CORE * e.rate * like)) < 1e-10);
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
    const label = Object.fromEntries(facts(p)).Pigment;
    const percent = Number(label.match(/([\d.]+)%/)[1]);
    assert.ok(Math.abs(percent / 100 - ratio) < 0.05 * ratio, label);
  }
});

test('a bare reaction centre catches light but usually needs an antenna to cover upkeep', () => {
  for (const rx of ['co2+h2o>glc+o2', 'co2+h2o+n2>ace+no3', 'h2o>h2+o2']) {
    const g = genome(rx), a = antenna();
    for (const items of [g.items, [a], [...g.items, a]]) {
      const cell = { ...g, items }, ph = express(cell);
      for (const light of [0, SUN / 2, SUN]) {
        const at = { T: 25, pH: 8, light, c: new Float64Array(NF) };
        const c = newCell({ g: cell, ph }, 0, 0, () => 0.5);
        c.st.fill(0);
        const t0 = c.atp, dt = 0.01;
        let active = 0;
        const reactions = { run(rx, extent) { active += extent / dt; }, cycle() {} };
        live(c, { ...at, conc: () => 0, avail: () => 0, give() {} }, dt, { growth: 0, reactions });
        const margin = (c.atp - t0) / dt;
        const b = new CellBudget(exchange(cell, at));
        b.evaluate(at.c, at.c);
        assert.equal(margin > 0, light > 0 && items.length === 2);
        if (light && items === g.items) assert.ok(margin > -ph.keepUp);
        // Only the water splitter has its substrates here. The live
        // cell can use different fractions of its light for chemistry.
        // The rest can power cyclic ATP once.
        const [e] = ph.enz, cap = e ? share(ph, light, at) * e.rate / e.rx.norm : 0;
        const expected = x => e ? x * e.atp + cyclicATP(e, cap, x) - ph.keepUp : -ph.keepUp;
        const splits = e && !e.rx.reL.length;
        assert.ok(Math.abs(margin - expected(active)) < 1e-10);
        // Without substrates, only cyclic flow or the water splitter can
        // make ATP. The splitter can spend its light either way.
        assert.ok(Math.abs(appraise(cell, at).atp - (b.supplyATP - ph.keepUp)) < 1e-10);
        if (splits) assert.ok(b.supplyATP - ph.keepUp >= expected(cap) - 1e-10);
        else assert.ok(Math.abs(b.supplyATP - ph.keepUp - expected(0)) < 1e-10);
      }
    }
  }
});

test('a working light-driven acetate producer earns ATP alongside its byproducts', () => {
  // A reaction centre runs only for what its products are wanted for, here acetate for a glucose-making complex.
  const g = genome('co2+h2o+n2>ace+no3');
  g.items.push(antenna(), ...enzymeGenome('ace>glc', { source: 'atp' }).items);
  const ph = express(g), [e] = ph.enz, c = newCell({ g, ph }, 0, 0, () => 0.5);
  c.st.fill(0);
  c.st[IX.n2] = c.st[IX.co2] = ph.cap / 2;
  const at = { T: 25, pH: 8, light: SUN };
  const t0 = c.atp, dt = 0.02;
  let fixed = 0, paid = 0, cycled = 0, other = 0;
  const reactions = {
    run(rx, extent, gain) { if (rx !== e.rx) { other += extent * gain; return; } fixed += extent; paid += extent * gain; },
    cycle(atp) { cycled += atp; },
  };
  live(c, { ...at, conc: () => 0, avail: () => 0, give() {} }, dt, { growth: 0, reactions });
  const caughtMJ = caught(SUN, CORE * e.rate + ph.ants[0].ant) * dt;
  assert.ok(fixed > 0 && paid > 0 && cycled > 0);
  assert.ok(Math.abs(c.atp - t0 + ph.keepUp * dt - paid - cycled - other) < 1e-10);
  assert.ok(fixed * e.E + (paid + cycled) / ATP_PER_MJ <= caughtMJ + 1e-10);
  assert.ok(paid + cycled <= cyclicATP(e, dt * e.rate / e.rx.norm, 0) + 1e-10);
});

test('centres share each antenna once and stop at their individual rates', () => {
  const g = genome('co2+h2o>glc+o2');
  g.items.push(...genome('co2+h2o+n2>ace+no3').items, antenna());
  const ph = express(g);
  const demand = ph.enz.reduce((s, e) => s + e.rate * photonCost(e.rx, e.E) / e.rx.norm, 0);
  const harvest = ph.ants[0].ant + CORE * ph.enz.reduce((s, e) => s + e.rate, 0);
  const fraction = share(ph, SUN / 2);
  assert.ok(fraction > 0 && fraction < 1);
  assert.ok(Math.abs(fraction * demand - caught(SUN / 2, harvest)) < 1e-10);
  for (let i = 0; i < 6; i++) g.items.push(antenna());
  assert.equal(share(express(g), SUN), 1);
});
