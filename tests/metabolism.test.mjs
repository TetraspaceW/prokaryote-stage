import test from 'node:test';
import assert from 'node:assert/strict';
import { CellBudget, ReactionSum, biomass, exchange, settledExchange, express, newCell, live, payment, cruise, drawRate, MIN_COPY_SECONDS } from '../js/cell.js';
import { System } from '../js/bulk.js';
import { CHEM, IX, NF, RX, HOLDS, QUANTUM, REACTIONS, energyAt, ownEnergyAt } from '../js/chem.js';
import { BIOME } from '../js/biomes.js';
import { STARTS, facts } from '../js/parts.js';
import { equation, processes, reading, samePayments } from '../js/metabolism.js';
import { AIR, WATER_MOLES } from '../js/planet.js';
import { NA, MIX } from '../js/climate.js';
import { World } from '../js/world.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { enzymeGenome, fermenter, richWater } from './fixtures/cells.mjs';

function close(a, b, tol = 1e-11) {
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + ' vs ' + b);
}

const start = STARTS.find(s => s.id === 'acetogen');

// Reproduce the starter's stores at the vent, optionally with an enzyme that makes glucose from acetate, for an empty store.
function atVent(part, T, { fullATP = false, useAcetate = false } = {}) {
  const g = { items: start.put.map(([, s]) => ({ p: part, s })), wall: start.wall, extra: 0 };
  if (useAcetate) g.items.push({ p: { ...part, rx: 'ace>glc', source: 'atp' }, s: 0.37 });
  const ph = express(g), c = newCell({ g, ph }, 0, 0);
  const env = { ...BIOME.alkaline, T, pH: 8.8, conc: i => BIOME.alkaline.c[i], avail: () => Infinity, give() {} };
  c.st[IX.co2] = 14;
  c.st[IX.h2] = 11;
  if (useAcetate) c.st[IX.glc] = 0;
  c.atp = fullATP ? ph.atpCap : 12;
  live(c, env, 1 / 40, { trace: true });
  const [row] = processes(ph, T);
  assert.ok(samePayments(processes(ph, part.T), ph, T));
  assert.ok(Object.fromEntries(facts(part, false, T)).Releases);
  const [inputs] = equation(row.rx, row.source).split('→');
  assert.doesNotMatch(inputs, /ATP/);
  return reading(c, row, env).made;
}

test('vent heat slows the starting Wood–Ljungdahl complexes without charging ATP', () => {
  const part = start.parts[0];
  const ideal = atVent(part, part.T), warm = atVent(part, 66);
  assert.ok(ideal > warm && warm > 0);
  // A variant adapted to the hotter water used to show "+ ATP" and idle indefinitely.
  const hot = { ...part, T: 66 };
  assert.ok(atVent(hot, 66) > 0);
});

test('a full ATP store stops acetogenesis, unless something uses the acetate', () => {
  const part = start.parts[0];
  assert.equal(atVent(part, 66, { fullATP: true }), 0);
  assert.ok(atVent(part, 66) > 0);
  assert.ok(atVent(part, 66, { useAcetate: true, fullATP: true }) > 0);
});

// Read the first enzyme before its consumers have had a turn to draw down their stores.
function production(rx, consumers, full = [], atp = 1, empty = []) {
  const g = enzymeGenome(rx);
  for (const key of consumers) g.items.push(...enzymeGenome(key).items);
  const ph = express(g), c = newCell({ g, ph }, 0, 0);
  const env = { T: 25, pH: 8, light: 0, conc: () => 0, avail: () => 0, give() {} };
  c.atp = atp * ph.atpCap;
  // Stock what the reaction and its consumers take in, but not what it makes.
  for (const key of [rx, ...consumers]) for (const [i] of RX[key].reL) if (!RX[rx].prL.some(([j]) => j === i)) c.st[i] = ph.cap / 2;
  for (const i of full) c.st[i] = ph.caps[i];
  for (const i of empty) c.st[i] = 0;
  live(c, env, 1 / 40, { trace: true });
  return reading(c, processes(ph, env.T).find(row => row.enz.includes(0)), env);
}

test('nitrite supply follows what uses it, and the ATP store', () => {
  const rx = 'nh3+o2>h2o+no2', consumers = ['no2+o2>no3'];
  // An ATP store a tenth short runs energy metabolism at part of its rate, faster for what uses its product.
  const needed = production(rx, consumers, [], 0.9), unused = production(rx, [], [], 0.9);
  assert.ok(needed.made > unused.made && unused.made > 0);
  assert.equal(unused.text, 'Enough ATP for now');
  // A store that holds more than its user needs asks for nothing, so the maker runs only for ATP.
  const full = production(rx, consumers, [IX.no2], 0.9);
  assert.equal(full.text, 'Enough ATP for now');
  close(full.made, unused.made, 1e-3);
  // With a full ATP store and nothing to feed, it rests.
  assert.equal(production(rx, [], [], 1).made, 0);
});

test('a reaction with two wanted products runs for whichever is short', () => {
  const rx = 'fe2+h2o+no3>fe3+no2', consumers = ['no2+o2>no3', 'fe3+h2>fe2+h2o'], both = [IX.fe3, IX.no2];
  const idle = production(rx, consumers, both, 0.9);
  assert.ok(idle.made > 0);
  assert.equal(idle.text, 'Enough ATP for now');
  for (const short of [[IX.fe3], [IX.no2]]) assert.ok(production(rx, consumers, both.filter(i => !short.includes(i)), 0.9, short).made > idle.made);
  assert.equal(production(rx, consumers, both, 1).made, 0);
});

test('temperature cannot reverse the ATP balance of a reaction', () => {
  for (const r of REACTIONS) {
    const step = QUANTUM * r.norm;
    const banks = r.E + r.toll <= -step;
    for (let T = 4; T <= 112; T++) {
      const energy = energyAt(r, T);
      assert.ok(banks ? energy <= -step : energy >= step, r.key + ' at ' + T + ' °C');
    }
  }
});

test('the minimum applies equally to making and breaking down acetate', () => {
  const forward = RX['co2+h2>ace+h2o'], reverse = RX['ace+h2o>co2+h2'];
  assert.equal(energyAt(forward, 60), ownEnergyAt(forward, 60));
  assert.equal(energyAt(forward, 66), -QUANTUM * forward.norm);
  assert.equal(energyAt(reverse, 66), -energyAt(forward, 66));
  assert.equal(payment({ type: 'enzyme', rx: reverse.key, source: 'light', T: 66 }), 'light');
});

test('near-neutral reactions still require ATP and uphill reactions still pay for shielding', () => {
  const r = RX['co2+h2>glc+h2o'];
  assert.equal(energyAt(r, 66), QUANTUM * r.norm);
  assert.equal(payment({ type: 'enzyme', rx: r.key, source: 'light', T: 66 }), 'ATP');
  const photo = RX['co2+h2o>glc+o2'];
  assert.ok(photo.toll > 0);
  assert.equal(energyAt(photo, 25), photo.E + photo.toll);
});

test('a reaction exchange preserves all elements including water and new biomass', () => {
  const body = Float64Array.from({ length: NF }, (_, i) => (i + 1) / 100);
  for (const rx of Object.values(RX)) {
    const sum = new ReactionSum();
    sum.run(rx, 2);
    const q = sum.exchange(5, 0.2, body, 0);
    const atoms = {};
    for (const [i, { a }] of CHEM.entries()) {
      const amount = i === IX.h2o ? q.water : q[i] + q.rate * q.body[i];
      for (const [element, n] of Object.entries(a)) atoms[element] = (atoms[element] || 0) + n * amount;
    }
    for (const v of Object.values(atoms)) close(v, 0);
  }
  const sum = new ReactionSum();
  assert.throws(() => sum.run({ key: 'h2o>h2+o2', re: [], pr: [[IX.o2, 1]] }, 1));
  assert.throws(() => sum.run(RX['h2o>h2+o2'], -1));
});

test('reusing an enzyme slot keeps different extents and ATP yields separate', () => {
  const rx = RX['glc>ch4+co2'], light = RX['h2o>h2+o2'];
  const sum = new ReactionSum(), expected = new ReactionSum(), body = new Float64Array(NF);
  sum.run(rx, 2, 4, 1);
  sum.run(rx, 3, 4, 1);
  sum.run(rx, 1, 2, 1);
  sum.run(light, 1, 0, 1);
  sum.run(rx, 4, 4, 1);
  expected.run(rx, 9, 4);
  expected.run(rx, 1, 2);
  expected.run(light, 1, 0);
  assert.deepEqual(sum.exchange(1, 0, body, 0), expected.exchange(1, 0, body, 0));
  assert.throws(() => sum.run(rx, NaN, 4, 1));
  assert.throws(() => sum.run(rx, 1, NaN, 1));
});

test('acetate availability limits methanogenesis independently of water splitting', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  sum.run(RX['ace>ch4+co2'], 1e-9);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  c[IX.ace] = 1e-9;
  const s = { pop: 1, mass: new Float64Array(NF), dying: 0, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  for (const ratio of [1, 303, 0.5, 0]) {
    c[IX.ace] = ratio * 1e-9;
    const flux = new Float64Array(NF);
    life.flow((_, i, v) => { flux[i] += v * HOLDS[i] * p.squaresPerFlux; });
    close(flux[IX.o2], 1);
    close(flux[IX.h2], 2);
    close(flux[IX.ch4] / 1e-9, Math.min(1, ratio));
    life.record(null, 1);
    close(life.water * p.squaresPerFlux, -2);
  }
});

for (const k of ['mud', 'twilight', 'sea']) test(k + ' respiration follows the resident enzyme and stops at extinction', () => {
  for (const [rx, sulfate] of [['glc+so4>co2+h2o+h2s', true], ['glc+o2>co2+h2o', false]]) {
    const p = planet(), life = p.lives[k], pool = life.pool, at = richWater();
    at.light = 0;
    at.c[IX.fe2] = at.c[IX.fe3] = at.c[IX.h2s] = at.c[IX.co2] = 0;
    pool.c.set(at.c);
    p.world.expect = () => at;
    const s = { home: { k }, pop: 100, capacity: 100, g: enzymeGenome(rx) };
    p.world.life.set(k, { list: [s] });
    p.freshen(s);
    // At capacity, births and deaths cancel. Measure exchange in molecules
    // to account for glucose held in clumps as well as in solution.
    const system = new System([pool], [], [life]), before = pool.c.slice();
    const change = i => (pool.amount(i) - pool.amount(i, before[i])) * HOLDS[i];
    system.step(1e-4);
    assert.ok(!system.skipped);
    life.commit();
    const used = -change(IX.glc);
    assert.ok(used > 0);
    close(change(IX.co2), 6 * used);
    close(change(IX.o2), sulfate ? 0 : -6 * used);
    close(change(IX.so4), sulfate ? -3 * used : 0);
    close(change(IX.h2s), sulfate ? 3 * used : 0);

    p.lose(s);
    const afterDeath = pool.c.slice();
    system.step(1e-4);
    assert.ok(!system.skipped);
    assert.deepEqual(pool.c, afterDeath);
  }
});

test('a nitrate shortage leaves photosynthesis and surplus sulfide production intact', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const sum = new ReactionSum();
  sum.run(RX['co2+h2o>glc+o2'], 1);
  sum.run(RX['so4>h2s+o2'], 7);
  sum.run(RX['h2s+no3>h2o+n2+so4'], 1);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  c.fill(1);
  p.living = () => [{ pop: 1, mass: q.body, dying: 0, ex: { live: true, q, c: new Float64Array(NF).fill(1) } }];
  // Five of seven sulfides feed the nitrate reaction inside the cell.
  c[IX.h2s] = 0;
  for (const nitrate of [1, 0.5, 0]) {
    c[IX.no3] = nitrate;
    const [, , net, water] = [...life.going()][0];
    close(net[IX.glc], 1);
    close(net[IX.co2], -6);
    close(net[IX.h2s], 2);
    close(net[IX.so4], -2);
    close(net[IX.no3], -8 * nitrate);
    close(net[IX.n2], 4 * nitrate);
    close(net[IX.o2], 10 + 10 * nitrate);
    close(water, -6 + 4 * nitrate);
  }
});

test('scarce ATP supply constrains only the ATP-paid fraction of water splitting', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c, sum = new ReactionSum();
  sum.run(RX['ace>ch4+co2'], 1, 2);
  sum.run(RX['h2o>h2+o2'], 1, -2);
  sum.run(RX['h2o>h2+o2'], 3);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  c[IX.ace] = 1;
  const s = { pop: 1, mass: q.body, dying: 0, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  c[IX.ace] = 0.25;
  const [, , net, water] = [...life.going()][0];
  close(net[IX.o2], 3.25);
  close(net[IX.ch4], 0.25);
  close(water, -6.5);
});

test('a missing body constituent stops births but allows excess product to escape', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c, sum = new ReactionSum();
  sum.run(RX['co2+h2o>glc+o2'], 2);
  const body = new Float64Array(NF);
  body[IX.glc] = body[IX.fe2] = 1;
  const q = sum.exchange(1, 1, body, 0);
  c.fill(1);
  const s = { pop: 1, mass: body.slice(), dying: 0, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  c[IX.fe2] = 0;
  const [, , net, water] = [...life.going()][0];
  // Both units of carbon fixation can run independently of copying.
  close(net[IX.glc], 2);
  close(net[IX.co2], -12);
  close(water, -12);
  life.record(null, 0.5);
  life.commit();
  close(s.pop, 1);
  close(s.mass[IX.glc], 1);
  close(s.mass[IX.fe2], 1);
});

test('accepted substeps move the same material into water and biomass', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.fe2] = 3;
  const q = new ReactionSum().exchange(1, 0.2, body, 0);
  c[IX.fe2] = 1;
  const s = { pop: 2, mass: body.map(v => v * 2), dying: 0.1, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  let dissolved = 0;
  const accept = (seconds, more) => {
    const h = seconds / p.turnover;
    life.flow((_, i, v) => { if (i === IX.fe2) dissolved += h * v * HOLDS[i] * p.squaresPerPopulation; }, false, undefined, h);
    life.record(null, h, more);
  };
  life.flow(() => {}); // unaccepted Newton trial
  accept(0.1, false);
  c[IX.fe2] = 0.25;
  accept(0.4, true);
  assert.equal(s.pop, 2);
  life.commit();
  close(s.mass[IX.fe2] + dissolved, 6);
  close(s.pop, 2 * Math.exp(0.1 * 0.1 - 0.05 * 0.4));
  close(s.mass[IX.fe2], 3 * s.pop);
});

// At capacity this population consumes acetate at a first-order rate
// of 8/s. At half the starting concentration it can no longer maintain
// itself. The geological clock makes the loss of activity almost a step.
function isolatedPulse({ parts = 1, reject = false, recycle = false, tolerance = 0.05 } = {}) {
  const p = planet(), life = p.lives.spring, pool = life.pool;
  p.activityTolerance = tolerance;
  p.flows = []; // closed for this experiment
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace] * 8;
  const body = new Float64Array(NF), sum = new ReactionSum();
  body[IX.aa] = 3;
  sum.run(RX['ace>ch4+co2'], 1, 4);
  sum.run(RX['h2o>h2+o2'], 1);
  pool.c.fill(0);
  pool.c[IX.ace] = pool.c[IX.aa] = 1;
  const before = pool.c.slice();
  const s = { pop: 1, mass: body.slice(), capacity: 1, dying: 0,
    ex: { q: sum.exchange(1, 0.2, body, 2, 0, 10), c: before } };
  p.living = k => k === 'spring' ? [s] : [];
  // Return some of the methane and CO₂ to acetate. As with sulfide
  // oxidation in an acid spring, this regenerates a limiting substrate
  // while the population is feeding. Use the coupled endpoint rate.
  const reverse = {
    pool, reads: [pool],
    flow(add) {
      const r = 0.2 * pool.c[IX.ch4] * pool.holds(IX.ch4) * HOLDS[IX.ch4];
      add(pool, IX.ch4, -r / HOLDS[IX.ch4]);
      add(pool, IX.co2, -r / HOLDS[IX.co2]);
      add(pool, IX.ace, r / HOLDS[IX.ace]);
    },
    record() {},
  };
  const b = new System([pool], [], recycle ? [life, reverse] : [life]);
  let factors = 0;
  const factor = b.factor.bind(b);
  b.factor = () => { factors++; factor(); };
  b.refine = h => {
    if (reject) {
      reject = false;
      assert.equal(life.water, 0);
      assert.equal(life.opening().rows[0].accepted, undefined);
      assert.equal(p.bulk.refine(h), false);
      // Reject an otherwise acceptable trial after disturbing its water.
      pool.c[IX.aa] *= 0.5;
      return true;
    }
    return p.bulk.refine(h);
  };
  for (let i = 0; i < parts; i++) b.step(0.5 / parts, i > 0);
  assert.ok(!b.skipped);
  const { born } = life.opening().rows[0].accepted;
  life.commit();
  assert.equal(s.pop, 0);
  assert.equal(s.mass[IX.aa], 0);
  const delta = i => (pool.c[i] - before[i]) * pool.holds(i) * HOLDS[i];
  close(delta(IX.aa), body[IX.aa] / p.squaresPerPopulation);
  close(delta(IX.ch4), -delta(IX.ace));
  close(delta(IX.co2), -delta(IX.ace));
  close(delta(IX.h2), -life.water, 1e-8);
  close(delta(IX.o2), -life.water / 2, 1e-8);
  life.flow(() => assert.fail('previous pulse leaked into the next interval'));
  return { factors, acetate: pool.c[IX.ace], born, water: life.water };
}

test('a food pulse ends near maintenance and tracks a finer integration', () => {
  const pulse = isolatedPulse(), fine = isolatedPulse({ tolerance: 0.01 });
  assert.ok(pulse.factors < fine.factors);
  close(pulse.acetate, 0.5, 0.01);
  for (const key of ['acetate', 'born', 'water']) close(pulse[key], fine[key], 0.05);
});

test('a coupled reaction can resupply a pulse without double booking its fluxes', () => {
  const pulse = isolatedPulse(), recycled = isolatedPulse({ recycle: true });
  assert.ok(recycled.born > pulse.born);
  assert.ok(recycled.water < pulse.water);
  assert.ok(recycled.acetate > pulse.acetate);
});

test('rejecting a food pulse spends exactly the material of two accepted halves', () => {
  const rejected = isolatedPulse({ reject: true, tolerance: 0.9 });
  const reference = isolatedPulse({ parts: 2, tolerance: 0.9 });
  for (const key of ['acetate', 'born', 'water']) close(rejected[key], reference[key]);
});

test('water splitting debits solvent and recombination returns it', () => {
  const p = planet(), life = p.lives.open;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  const pop = p.squaresPerFlux * AIR * HOLDS[IX.o2] / p.cover.open;
  p.living = () => [{ pop, dying: 0, mass: new Float64Array(NF), ex: { live: true, q } }];
  life.record(null, 0.5, false);
  life.record(null, 0.5, true);
  p.accountWater();
  close(WATER_MOLES - p.waterMol, 2 * NA * MIX(IX.o2));
  const saved = p.save();
  const restored = planet();
  restored.load(saved);
  assert.equal(restored.waterMol, p.waterMol);
  const burn = restored.burns.find(r => r.pool === restored.air && r.key === 'h2+o2>h2o');
  burn.ran = HOLDS[IX.o2];
  restored.accountWater();
  close(restored.waterMol, WATER_MOLES);
});

test('a measured exchange cannot be changed independently of its body or water', () => {
  const body = new Float64Array(NF);
  body[IX.glc] = 1;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0.25, body, 0);
  body[IX.glc] = 0;
  assert.equal(q.body[IX.glc], 1);
  assert.equal(q[IX.glc], -0.25);
  assert.throws(() => { q[IX.o2] *= 303; }, TypeError);
  assert.throws(() => { q.body[IX.glc] = 0; }, TypeError);
  assert.throws(() => { q.water = 0; }, TypeError);
  assert.throws(() => { q.paths[0].flux[0][1] = 0; }, TypeError);
  assert.throws(() => { q.paths[0].water = 0; }, TypeError);
});

test('one metabolic plan per lineage suffices for every water probe', t => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.ace] = body[IX.glc] = 1;
  const sum = new ReactionSum();
  // Keep a full unit of glucose available even at one-third CO₂ activity.
  sum.run(RX['co2+h2o>glc+o2'], 3);
  const q = sum.exchange(1, 1, body, 0);
  c.fill(1);
  const species = [1, 2].map(pop => ({
    pop, capacity: 4, mass: body.map(n => n * pop), ex: { q, c: c.slice() },
  }));
  p.living = () => species;
  species[1].ex.c[IX.ace] = 2;
  species[1].ex.c[IX.co2] = 3;
  const system = new System([], [life.pool], [life]);
  for (let i = 0; i < NF; i++) system.H[i] = life.pool.holds(i);
  const evaluations = t.mock.method(CellBudget.prototype, 'evaluate');
  c[IX.ace] = 2;
  life.forecast(1);
  for (const [acetate, carbon] of [[0, 1], [1, 1], [2 - 1e-8, 1], [2, 1], [2, 0.5]]) {
    c[IX.ace] = acetate;
    c[IX.co2] = carbon;
    system.residual(1);
    const rates = system.R.slice();
    // Continuation changes the trial duration while finding an endpoint.
    // Even at a shorter trial, the plan still comes from the opening water.
    system.residual(0.25);
    assert.deepEqual(system.R, rates);
    system.residual(1);
    assert.equal(life.unchanged(IX.ace), acetate === 2);
    assert.equal(life.unchanged(IX.glc), true); // produced internally
    assert.equal(life.unchanged(IX.co2), carbon === 1);
    assert.equal(life.unchanged(IX.ch4), true); // unused
    system.jacobian(1);
    const fast = system.J.slice();
    // Compare with perturbing every concentration, including saturated ones.
    life.unchanged = () => false;
    system.jacobian(1);
    delete life.unchanged;
    assert.deepEqual(fast, system.J);
  }
  assert.equal(evaluations.mock.callCount(), species.length);
});

test('one plentiful input cannot compensate for another shortage', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.ace] = body[IX.co2] = 1;
  const q = new ReactionSum().exchange(1, 1, body, 0);
  c[IX.ace] = c[IX.co2] = 0.1;
  const s = { pop: 1, mass: body, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  c[IX.co2] /= 2;
  const x = [...life.going()][0][1];
  close(x, 0.5); // half the required carbon dioxide buys half a copy
  c[IX.ace] *= 303;
  close([...life.going()][0][1], x);
});

test('intracellular glucose feeds fermentation even in glucose-free water', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const sum = new ReactionSum();
  sum.run(RX['glc>ch4+co2'], 1);
  sum.run(RX['co2+h2o>glc+o2'], 2);
  sum.run(RX['h2o>h2+o2'], 3);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  c.fill(1);
  const s = { pop: 1, mass: q.body, dying: 0, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  c[IX.glc] = 0;
  const [, , net, water] = [...life.going()][0];
  close(net[IX.co2], -9);
  close(net[IX.glc], 1);
  close(net[IX.ch4], 3);
  close(net[IX.o2], 15);
  close(net[IX.h2], 6);
  close(water, -18);
  c[IX.co2] = 0;
  const [, , starved, solvent] = [...life.going()][0];
  close(starved[IX.glc], 0);
  close(starved[IX.ch4], 0);
  close(starved[IX.o2], 3);
  close(starved[IX.h2], 6);
  close(solvent, -6);
});

// Isolate the ATP budget. Life still accounts for births, starvation
// and dissolved flux. Planet.deaths would also introduce collisions
// between cells, which the analytical single-cell answers exclude.
function population(q, c = new Float64Array(NF).fill(1)) {
  const p = planet(), life = p.lives.open;
  life.pool.c.set(c);
  const s = { pop: 1, mass: Float64Array.from(q.body), ex: { q, c, at: {} } };
  p.world.life = new Map([['open', { list: [s], strains: [] }]]);
  return { p, life, s };
}

test('a light-powered water splitter survives measurement but starves in bulk', () => {
  const g = enzymeGenome('h2o>h2+o2', { source: 'light', wall: { type: 'peptidoglycan', nm: 4 } });
  const c = new Float64Array(NF).fill(0.1);
  const q = exchange(g, { c, T: 25, pH: 8, light: 1 });
  assert.equal(q.died, 0);
  assert.equal(q.rate, 0);
  // The short assay can afford to split water from its starting ATP.
  // Even diverting all those photons to cyclic flow cannot cover upkeep.
  assert.ok(q.release[IX.h2] > 0 && q.upkeep > 0);
  assert.equal(q[IX.h2], 0);
  assert.equal(q[IX.o2], 0);
  assert.equal(q.water, 0);
  assert.ok(q.starve > 0);
  const { p, life, s } = population(q, c);
  // Repeated population steps must not restore the assay's initial reserve.
  const steps = 2; // extinction within the first step, no activity in the next
  for (let n = 0; n < steps; n++) {
    p.deaths(0.5);
    life.record(null, 0.5);
    life.commit();
  }
  assert.equal(s.pop, 0);
  assert.equal(life.water, 0);
});

test('starvation follows limited ATP production on accepted substeps, independently of other activity', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.fe2] = 3;
  sum.run(RX['h2o>h2+o2'], 100);
  sum.run(RX['ace>ch4+co2'], 1, 4);
  const q = sum.exchange(1, 0, body, 2, 0, 10);
  const { p, s, life } = population(q);
  let released = 0;
  life.pool.c[IX.ace] = 0;
  life.flow(() => {}); // rejected trial
  for (const [acetate, more] of [[0.5, false], [0.25, true]]) {
    life.pool.c[IX.ace] = acetate;
    life.flow((_, i, v) => { if (i === IX.fe2) released += v * 0.25 * HOLDS[i] * p.squaresPerPopulation; }, false, undefined, 0.25);
    life.record(null, 0.25, more);
  }
  close(s.pop, 1);
  life.commit();
  // The first substep just covers upkeep. The second lacks 1 ATP/s.
  close(s.pop, 0);
  close(s.mass[IX.fe2], 3 * s.pop);
  close(s.mass[IX.fe2] + released, 3);
});

test('enzyme and copying costs are charged once before calculating the ATP deficit', () => {
  const body = new Float64Array(NF);
  body[IX.fe2] = 1;
  for (const [income, expected] of [[6, 0.2], [5, 0.1], [4, 0], [3, -0.1]]) {
    const sum = new ReactionSum();
    sum.run(RX['ace>ch4+co2'], 1, income);
    sum.run(RX['h2o>h2+o2'], 1, -2);
    // 2 ATP/s to run the enzyme, 2 for maintenance and 2 for growth.
    const q = sum.exchange(1, 0.2, body, 2, 0, 10);
    const { p, life, s } = population(q);
    life.record(null, 0.5 / p.turnover);
    life.commit();
    close(s.pop, Math.exp(0.5 * expected));
    close(s.mass[IX.fe2], s.pop);
  }
});

test('observed death and ATP starvation both respect the population step limit', () => {
  for (const died of [0, 0.1]) {
    const q = new ReactionSum().exchange(1, 0, new Float64Array(NF), died ? 0 : 30, died, 10);
    const { life, s } = population(q);
    life.record(null, 0.25);
    life.record(null, 0.25, true);
    life.commit();
    close(s.pop, 0);
  }
});

test('biome flux totals include every species and reset between trials', () => {
  const p = planet(), life = p.lives.open, sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  const species = [2, 3].map(pop => ({ pop, mass: q.body, dying: 0, ex: { q, c: life.pool.c } }));
  p.living = () => species;
  for (const expected of [5, 2, 0]) {
    const amounts = [];
    life.flow((_, i, v) => { if (i === IX.o2) amounts.push(v); });
    assert.equal(amounts.length, expected ? 1 : 0);
    close((amounts[0] ?? 0) * HOLDS[IX.o2] * p.squaresPerFlux, expected);
    species.pop();
  }
});

test('trace input limitation uses the measured concentration and still requires material', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.ace] = 1;
  const q = new ReactionSum().exchange(1, 1, body, 0);
  const was = c.slice();
  p.living = () => [{ pop: 1, mass: body, ex: { q, c: was } }];
  const activity = concentration => {
    c[IX.ace] = concentration;
    return [...life.going()][0][1];
  };
  was[IX.ace] = 2e-24;
  close(activity(1e-24), 0.5);
  close(activity(2e-24), 1);
  close(activity(3e-24), 1);
  close(activity(0), 0);
  was[IX.ace] = 0;
  close(activity(0), 0);
});

test('a real assay cannot repeatedly withdraw more glucose than transport supplies', () => {
  const w = new World('assay', 'open'), p = w.planet, life = p.lives.open;
  const s = fermenter(w, 'open');
  w.expect = richWater;
  life.pool.c.fill(1);
  p.freshen(s);
  assert.ok(s.pop > 0 && s.mass[IX.aa] > 0);
  p.living = () => [s];
  const { ph, q } = s.ex, at = w.expect(s.home.x, s.home.y);
  const i = IX.glc, draw = drawRate(ph, i, cruise(ph, at));
  assert.ok(q[i] < 0 && draw > 0);
  // Keep all other inputs ample. Even when water matches the assay,
  // demand cannot be met by drawing indefinitely on initial stores.
  life.pool.c.fill(100);
  for (const concentration of [1e-24, 2e-24, 0]) {
    s.ex.c[i] = concentration;
    life.pool.c[i] = concentration * life.pool.depth / life.pool.holds(i);
    const [, , net] = [...life.going()][0];
    if (concentration) close(-net[i] / (draw * concentration), 1);
    else assert.equal(net[i], 0);
  }
});

test('a fermenter can earn ATP without constructing a genome or reporting a birth', () => {
  const g = enzymeGenome('glc>ch4+co2', { wall: { type: 'peptidoglycan', nm: 4 } });
  const at = richWater(), { c } = at;
  const ph = express(g), all = { ...ph, use: Array.from({ length: NF }, (_, i) => i) };
  const fed = exchange(g, at);
  // Following every solute in the pond gives the same plan as following
  // only those used for growth or involved in a reaction.
  assert.deepEqual(settledExchange(all, at), fed);
  close(fed.rate, 1 / MIN_COPY_SECONDS);
  c[IX.nuc] = 0;
  const blocked = exchange(g, at);
  assert.deepEqual(settledExchange(all, at), blocked);
  assert.ok(blocked[IX.ch4] > 0);
  assert.equal(blocked.rate, 0);
  // Each newborn is the same structure, with whatever its stores hold in this water.
  const { body } = biomass(ph);
  for (let i = 0; i < NF; i++) assert.ok(fed.body[i] >= body[i] && blocked.body[i] >= body[i]);
  for (const i of [IX.o2, IX.co2, IX.ch4, IX.n2o]) assert.equal(fed.body[i], 0);
  c[IX.nuc] = 1;
  c[IX.glc] = 0;
  const empty = exchange(g, at);
  assert.equal(empty.rate, 0);
  assert.equal(empty[IX.ch4], 0);
});

test('two equally scarce imports pay once for the same new bodies', () => {
  const p = planet(), life = p.lives.open, pool = life.pool, c = pool.c;
  c.fill(1);
  const body = new Float64Array(NF), draw = new Float64Array(NF);
  for (const i of [IX.aa, IX.nuc]) {
    body[i] = 1;
    draw[i] = 0.25 * pool.depth / pool.holds(i);
  }
  const q = new ReactionSum().exchange(1, 1, body, 0, 0, 0, { c, draw });
  const s = { pop: 1, mass: body.slice(), ex: { q, c: c.slice() } };
  p.living = () => [s];
  const system = new System([], [pool], [life]), h = 1 / p.turnover;
  p.lifeScale *= p.squaresPerPopulation; // make the finite withdrawal measurable
  system.step(h);
  assert.ok(!system.skipped);
  assert.equal(s.pop, 1);
  const share = Math.min(c[IX.aa], c[IX.nuc]);
  assert.ok(share > 0 && share < 1);
  life.commit();
  close(s.pop, 1 + share * Math.expm1(0.25), 1e-9);
  for (const i of [IX.aa, IX.nuc]) {
    const spent = (1 - c[i]) * pool.holds(i) * HOLDS[i] * p.squaresPerPopulation;
    close(s.mass[i] - 1, spent, 1e-9);
  }
});

test('consumption and growth share one transport budget, with internally made product credited once', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.glc] = 2;
  body[IX.nuc] = 1;
  sum.run(RX['glc>ch4+co2'], 1, 10);
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  draw[IX.glc] = 1.5;
  const q = sum.exchange(1, 1, body, 1, 0, 2, { c, draw });
  // Allocate x glucose to ATP and 2r to daughter material.
  // 10x = 1 + 2r and x + 2r = 1.5 at maximum growth.
  close(q.rate, 14 / 22);
  close(q[IX.glc], -1.5);
  close(q[IX.nuc], -14 / 22);
  const budget = new CellBudget(q);
  for (const n of [0, 1e-24, 0.1, 1, 10]) {
    const available = c.slice();
    available[IX.nuc] = n;
    budget.evaluate(c, available);
    close(budget.rate, Math.min(n, 14 / 22));
    assert.ok(budget.atp >= q.upkeep + budget.rate * q.copyATP);
    for (let i = 0; i < NF; i++) {
      close(budget.net[i] + budget.rate * body[i], budget.chemistry[i]);
      assert.ok(-budget.net[i] <= draw[i] * available[i]);
    }
  }
  sum.run(RX['co2+h2o>glc+o2'], 2);
  c[IX.glc] = 0;
  draw[IX.co2] = 9;
  const autotroph = sum.exchange(1, 1, body, 1, 0, 2, { c, draw });
  // Fermentation returns three CO₂ per glucose. The two pathways can
  // trade internally while sharing the nine external CO₂. At the optimum
  // 10x = 1 + 2r, and 6(x + 2r) - 3x = 9.
  close(autotroph.rate, 29 / 42);
  close(autotroph[IX.co2], -9);
  close(autotroph[IX.ch4], 3 * (1 + 2 * autotroph.rate) / 10);
  close(autotroph[IX.glc], 0);
});

test('starvation releases the original body once without creating copies', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['ace>ch4+co2'], 1, 1);
  body[IX.aa] = 1;
  const q = sum.exchange(1, 1, body, 2, 0, 10);
  assert.equal(q.rate, 0);
  const { p, life, s } = population(q);
  const l = { did: new Map() };
  let released = 0;
  life.flow((_, i, v) => {
    if (i === IX.aa) released += 0.5 * v * HOLDS[i] * p.squaresPerPopulation;
  }, false, undefined, 0.5);
  life.record(null, 0.5);
  life.commit(l);
  assert.equal(l.did.get(s).up, 0);
  close(l.did.get(s).dead, 1);
  close(l.did.get(s).t, 10 / 60);
  close(released, 1);
  close(s.mass[IX.aa], 0);
});

test('ATP left in a startup store cannot sustain an unpowered reaction', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['h2o>h2+o2'], 1, -1);
  const q = sum.exchange(1, 0, body, 0);
  assert.equal(q.water, 0);
  assert.equal(q[IX.o2], 0);
  assert.throws(() => sum.exchange(1, 1, body, 0));
  body[IX.glc] = -1;
  assert.throws(() => sum.exchange(1, 1, body, 0));
});

test('reserving glucose for growth leaves unrelated water splitting unchanged', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.glc] = 2;
  sum.run(RX['glc>ch4+co2'], 1, 10);
  sum.run(RX['h2o>h2+o2'], 1);
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  draw[IX.glc] = 1.5;
  const q = sum.exchange(1, 1, body, 1, 0, 2, { c, draw });
  close(q.rate, 14 / 22);
  close(q[IX.glc], -1.5);
  close(q[IX.o2], 1);
  close(q[IX.h2], 2);
  close(q.water, -2);
});

test('respiration can fund upkeep when downstream amino acid synthesis stalls', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['h2+no3>h2o+nh3'], 1, 2);
  sum.run(RX['glc+nh3>aa+h2o'], 0.5, 1);
  body[IX.aa] = 1;
  const c = new Float64Array(NF).fill(1), draw = new Float64Array(NF).fill(10);
  const q = sum.exchange(1, 1, body, 1, 0, 2, { c, draw });
  const b = new CellBudget(q), here = c.slice();
  for (const glucose of [1, 0.01, 0]) {
    here[IX.glc] = glucose;
    b.evaluate(c, here);
    const used = -b.net[IX.no3], made = -b.net[IX.glc];
    close(b.atp, 2 * used + made);
    close(b.net[IX.h2], -4 * used);
    close(b.net[IX.nh3], used - 2 * made);
    close(b.net[IX.aa] + b.rate, 2 * made);
    close(b.water, 3 * used + 2 * made);
    close(b.starve, 0);
    close(used, 1);
    close(made, Math.min(10 * glucose, 0.5));
    close(b.rate, (1 + made) / 2);
    if (glucose < 1) assert.ok(b.net[IX.nh3] > 0);
  }
  // Without either glucose or imported amino acids, the same upstream
  // reaction need only run fast enough to cover maintenance.
  here[IX.aa] = 0;
  b.evaluate(c, here);
  close(b.rate, 0);
  close(b.atp, 1);
  close(b.net[IX.no3], -0.5);
  // A trial that restores only nitrate must see the respiratory branch
  // even when the complete chain stopped at its first missing input.
  here[IX.no3] = 0;
  b.evaluate(c, here);
  close(b.starve, 0.5);
  close(b.atp, 0);
  close(b.net[IX.h2], 0);
  here[IX.no3] = 1;
  b.evaluate(c, here);
  close(b.net[IX.no3], -0.5);
  close(b.net[IX.glc], 0);
  close(b.starve, 0);
});

test('split respiratory branches share measured extents and fuel transport', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['h2+no3>h2o+nh3'], 1, 2);
  // Half the ammonia is consumed by a second reaction when fully fed.
  sum.run(RX['glc+nh3>aa+h2o'], 0.25, 1);
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  const here = c.slice();
  here[IX.glc] = 0;
  for (const fuel of [0, 1, 2, 4, 8]) {
    draw[IX.h2] = fuel;
    const b = new CellBudget(sum.exchange(1, 0, body, 3, 0, 1, { c, draw }));
    b.evaluate(c, here);
    const used = Math.min(1, fuel / 4);
    close(b.net[IX.no3], -used);
    close(b.net[IX.h2], -4 * used);
    close(b.net[IX.nh3], used);
    close(b.starve, 3 - 2 * used);
  }
});

test('a full store releases its unused photons without perpetually exporting new glucose', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['co2+h2o>glc+o2'], 1, 1, 0, 0, 2);
  body[IX.glc] = 1;
  const c = new Float64Array(NF), draw = new Float64Array(NF).fill(10);
  c[IX.co2] = 1;
  const b = new CellBudget(sum.exchange(1, 0.25, body, 0.2, 0, 1, { c, draw }));
  for (const glucose of [0, 0.01, 1]) {
    c[IX.glc] = glucose;
    b.evaluate(c, c);
    const made = Math.max(0, 0.25 - 10 * glucose);
    close(b.rate, 0.25);
    close(b.chemistry[IX.glc], made);
    close(b.net[IX.glc], made - b.rate);
    close(b.net[IX.co2], -6 * made);
    close(b.net[IX.o2], 6 * made);
    close(b.water, -6 * made);
    close(b.atp, 2 - made);
  }
});

test('adding one resource helps only the process limited by that resource', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  sum.run(RX['glc+o2>co2+h2o'], 1, 2);
  body[IX.aa] = body[IX.nuc] = 1;
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  const b = new CellBudget(sum.exchange(1, 1, body, 0, 0, 1, { c, draw }));
  for (const [glc, o2, aa, nuc] of [[0.7, 3, 0.65, 0.4], [0.4, 5, 0.3, 0.6], [0.1, 0.6, 1, 1], [0, 0, 0, 0]]) {
    const here = c.slice();
    here[IX.glc] = glc;
    here[IX.o2] = o2;
    here[IX.aa] = aa;
    here[IX.nuc] = nuc;
    for (let i = -1; i < NF; i++) {
      const trial = here.slice();
      if (i >= 0) trial[i] += 1;
      b.evaluate(c, trial);
      // Both fuels are required for respiration. Having ATP to spare
      // cannot replace either of the two building blocks.
      const power = 2 * Math.min(1, trial[IX.glc], trial[IX.o2] / 6);
      const births = Math.min(1, power, trial[IX.aa], trial[IX.nuc]);
      close(b.supplyATP, power);
      close(b.rate, births);
      close(-b.net[IX.aa], births);
      close(-b.net[IX.nuc], births);
      close(-b.net[IX.glc], births / 2);
      close(-b.net[IX.o2], births * 3);
      close(b.net[IX.co2], births * 3);
      close(b.water, births * 3);
    }
  }
});
