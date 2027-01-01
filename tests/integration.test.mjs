import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool, Reaction, System, Transfer } from '../js/bulk.js';
import { ReactionSum } from '../js/cell.js';
import { AVOGADRO } from '../js/molecules.js';
import { globalMol } from '../js/processes.js';
import { RX, IX, HOLDS, NF } from '../js/chem.js';
import { headlessPlanet } from './fixtures/planet.mjs';

test('the inherited oxygen pulse gets short updates only during the first interval', () => {
  const p = headlessPlanet('oxic');
  const oxygen = p.air.c[IX.o2];
  assert.ok(oxygen > 0);
  assert.equal(p.adaptiveStep(0.5), 0.125);
  p.t = 0.25;
  assert.equal(p.adaptiveStep(0.25), 0.125);
  p.air.c[IX.o2] = 0;
  assert.equal(p.adaptiveStep(0.25), 0.25);
  p.air.c[IX.o2] = oxygen;
  p.t = 0.5;
  assert.equal(p.adaptiveStep(0.5), 0.5);
});

test('an oxygen transition schedules short trials until its accepted slope settles', () => {
  const p = headlessPlanet('oxic'), sizes = [];
  p.t = 0.5;
  const initial = p.air.c[IX.o2];
  p.acceptTrial = h => {
    sizes.push(h);
    if (sizes.length === 1) return false;
    if (p.t < 1) p.air.c[IX.o2] *= 0.9;
    p.t += h;
    return true;
  };
  p.step(0.5);
  assert.deepEqual(sizes, [0.5, 0.125, 0.125, 0.125, 0.125]);
  assert.equal(p.adaptiveStep(0.5), 0.125);
  p.step(0.5);
  assert.equal(p.t, 1.5);
  assert.deepEqual(sizes.slice(5), [0.125, 0.125, 0.125, 0.125]);
  assert.equal(p.adaptiveStep(0.5), 0.5);
  assert.ok(Math.abs(p.air.c[IX.o2] / initial - 0.9 ** 4) < 1e-12);
});

test('only the first committed opening pulse reassesses the whole community', () => {
  const p = headlessPlanet('oxic'), accepted = [], assays = [];
  const cell = {};
  p.everyone = () => [cell];
  p.freshen = s => { assert.equal(s, cell); assays.push(p.t); };
  // The first attempt is rejected. Its replacement and the remaining
  // oxygen updates still share one ordinary planetary interval.
  let retry = true;
  p.acceptTrial = h => {
    if (retry) { retry = false; return false; }
    p.t += h;
    accepted.push(p.t);
    return true;
  };
  p.step(0.5);
  assert.equal(p.t, 0.5);
  assert.ok(accepted.length > 2);
  assert.deepEqual(assays, [accepted[0]]);
});

test('a requested split rolls back all pools and records only accepted time', () => {
  const a = new Pool('source'), b = new Pool('destination');
  a.c.fill(1);
  const mix = new Transfer('exchange', a, b, 1);
  const system = new System([a], [b], [mix]);
  system.refine = h => h > 0.125;
  system.step(0.5);
  assert.equal(system.substeps, 4);
  assert.equal(system.rejects, 0);
  assert.equal(a.c[0] + b.c[0], 1);
  // Backward Euler on the difference of two exchanging pools.
  const moved = (1 - (1 + 2 * 0.125) ** -4) / 2;
  assert.ok(Math.abs(mix.moved[0] + moved) < 1e-9);
  assert.ok(Math.abs(b.c[0] - moved) < 1e-9);
});

// At half the initial acetate, this cell can no longer cover upkeep.
// Until then, metabolic consumption and burial are both first-order
// losses. Their combined half-life predicts how long the cell lives.
function transient(tolerance) {
  const p = headlessPlanet(), life = p.lives.open, pool = life.pool;
  p.lifeScale = 350000;
  pool.c.fill(1);
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.fe2] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  const q = sum.exchange(1, 0, body, 1, 0, 10);
  const s = { pop: 1, mass: body, dying: 0, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const sediment = new Pool('sediment', undefined, { endless: true });
  const burial = new Transfer('burial', pool, sediment, 100, { of: [IX.ace] });
  const system = new System([], [pool], [burial, life]);
  if (tolerance) p.activityTolerance = tolerance;
  system.refine = p.bulk.refine;
  system.step(0.5);
  const l = { did: new Map() };
  life.commit(l);
  assert.ok(!system.skipped);
  assert.equal(s.pop, 0);
  assert.equal(l.did.get(s).dead, 1);
  const consumed = (1 + burial.moved[IX.ace] - pool.c[IX.ace]) * HOLDS[IX.ace];
  const methane = (pool.c[IX.ch4] - 1) * HOLDS[IX.ch4];
  assert.ok(methane > 0 && Math.abs(consumed - methane) < 1e-8);
  const halfLife = Math.log(2) / (100 + 1 / (p.squaresPerFlux * HOLDS[IX.ace]));
  return Math.abs((l.did.get(s).t * 60 / p.turnover) / halfLife - 1);
}

test('an initially fed population lives until substrate depletion within one geological step', () => {
  const coarseError = transient(), fineError = transient(0.01);
  assert.ok(coarseError < 0.1);
  assert.ok(fineError < 0.01);
  assert.ok(fineError < coarseError);
});

test('a sharp transition in net growth converges without cascades of subdivisions', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  const width = 1e-10;
  let spent;
  const turnover = {
    pool, reads: [pool], dependsOn: [0],
    // Mimic a growth response whose entire transition is narrower than
    // the first Newton perturbation. Its equilibrium is known exactly.
    flow(add) { add(pool, 0, 0.6 - Math.tanh((pool.c[0] - 1) / width)); },
    record(rate, h) { spent = rate[0] * h; },
  };
  const system = new System([], [pool], [turnover]);
  system.step(0.5);
  assert.ok(!system.skipped);
  assert.equal(system.substeps, 1);
  assert.ok(Math.abs(pool.c[0] - (1 + width * Math.atanh(0.6))) < 1e-15);
  assert.ok(Math.abs(pool.c[0] - 1 - spent) < 1e-15);
});

test('rapid plume exchange converges to the implicit solution within rounding precision', () => {
  const w = new Pool('plume'), sea = new Pool('deep', undefined, { endless: true });
  w.c[0] = 0.1; sea.c[0] = 0.07;
  const exchange = new Transfer('entrainment', w, sea, 720e6, { independent: true, of: [0] });
  const system = new System([], [w], [exchange]);
  system.step(0.5);
  const expected = (0.1 + 3.6e8 * 0.07) / (1 + 3.6e8);
  assert.ok(Math.abs(w.c[0] - expected) <= expected * Number.EPSILON);
  assert.ok(Math.abs(w.c[0] - 0.1 - exchange.moved[0]) < 1e-15);
  assert.equal(system.misses, 0);
  assert.equal(system.substeps, 1);
  // A stiff row cannot excuse a resolvable error in a different solute.
  system.F[1] = 1e-12;
  assert.equal(system.atPrecision(), false);
});

test('probing food can change the feeding fraction but cannot book a trial population', () => {
  const p = headlessPlanet(), life = p.lives.seep, pool = life.pool;
  pool.c.fill(1);
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.fe2] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  const q = sum.exchange(1, 0.02, body, 1, 0, 10);
  const s = { pop: 1, capacity: 2, mass: body, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const h = 0.5;
  life.forecast(h);
  const ex = s.ex.scratch, fed = life.census(s, ex.rate, ex.starve, h);
  assert.equal(fed.pop, 2);
  function methane(acetate, trial) {
    pool.c[IX.ace] = acetate;
    let released = 0;
    life.flow((_, i, v) => { if (i === IX.ch4) released += v; }, trial, IX.ace, h);
    return released * h * p.squaresPerPopulation * HOLDS[IX.ch4] / pool.depth;
  }
  const full = fed.seconds * ex.chemistry[IX.ch4];
  assert.ok(Math.abs(methane(0.5, false) / full - 0.5) < 1e-12);
  assert.ok(Math.abs(methane(2, true) / full - 1) < 1e-12);
  assert.equal(methane(0, true), 0);
  assert.equal(life.opening().rows[0].accepted, undefined);
  assert.equal(s.pop, 1);
  life.record(null, h);
  const a = life.opening().rows[0].accepted;
  assert.equal(a.born, fed.born / 2);
  assert.equal(a.pop, 1.5);
  life.commit();
  assert.equal(s.pop, 1.5);
});

test('less than one molecule in a habitat cannot fund a bloom or erase the trace stock', () => {
  const p = headlessPlanet(), life = p.lives.open, w = life.pool;
  const i = IX.ace, body = new Float64Array(NF);
  body[i] = 1;
  const one = w.depth / (w.holds(i) * HOLDS[i] * p.volume('open') * globalMol * AVOGADRO);
  w.c[i] = 2 * one;
  const q = new ReactionSum().exchange(1, 0.1, body, 0);
  p.living = () => [{ pop: 1, mass: body, ex: { q, c: w.c.slice() } }];
  assert.equal([...life.going()][0][1], 0.1);
  w.c[i] = one / 2;
  assert.equal([...life.going()][0][1], 0);
  assert.equal(w.c[i], one / 2);
});

test('near capacity a tiny growth rate cannot create more cell time than the habitat allows', () => {
  const p = headlessPlanet(), life = p.lives.spring;
  const s = { pop: 246.4802187412357, capacity: 246.48021874123572 };
  for (const [h, expected] of [[0.5, s.capacity], [0.5 / 2 ** 40, s.pop]]) {
    const step = life.census(s, 3e-16 / p.turnover, 0, h);
    assert.ok(Math.abs(step.seconds / (s.pop * h * p.turnover) - 1) < 1e-14);
    assert.equal(step.pop, expected);
  }
});

test('regrowth from a single cell stays finite even when the growth factor overflows', () => {
  const p = headlessPlanet(), life = p.lives.open;
  const s = { pop: life.oneCell, capacity: Infinity };
  const step = life.census(s, 1, 0, 715 / p.turnover);
  assert.ok(Number.isFinite(step.pop));
  assert.ok(Math.abs(Math.log(step.pop) - Math.log(s.pop) - 715) < 1e-10);
  assert.equal(step.seconds, step.pop);
  assert.equal(step.born, step.pop);
  assert.equal(step.dead, 0);
});

test('a change in allocation at stable ATP supply does not cause repeated time splits', () => {
  const p = headlessPlanet(), life = p.lives.open;
  const pool = life.pool, sum = new ReactionSum(), body = new Float64Array(NF);
  // Acetate can either supply ATP or become a daughter. Both concentrations
  // support the entire reaction, but at the lower one it has to slow to
  // reserve material for growth. Neither state causes starvation.
  body[IX.ace] = 1000; body[IX.fe2] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  const c = new Float64Array(NF).fill(1);
  const draw = c.slice();
  draw[IX.fe2] = 0.00075; // iron limits the birth rate even in rich water
  const q = sum.exchange(1, 0.02, body, 1, 0, 10, { draw, c });
  const s = { pop: 1, capacity: 1, mass: body, dying: 0, ex: { q, c } };
  p.living = () => [s];
  pool.c.set(c);
  pool.c0 = c.slice();
  pool.c[IX.ace] = 2;
  life.flow(() => {}, false, undefined, 0.5);
  const ex = s.ex.scratch;
  assert.equal(ex.supplyATP, 2);
  assert.ok(Math.abs(ex.atp - (1 + ex.rate * q.copyATP)) < 1e-12);
  assert.equal(life.refine(0.5, 0.1), false);
  pool.c.set(c);
  life.flow(() => {}, false, undefined, 0.5);
  assert.equal(ex.supplyATP, 2);
  assert.ok(ex.atp < 1.1);
  assert.equal(ex.starve, 0);
  assert.ok(ex.rate > 0);
});

test('an accuracy check leaves the fluxes that Jacobian trials start from', () => {
  const p = headlessPlanet(), life = p.lives.open;
  const pool = life.pool, sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.ace] = 1000; body[IX.fe2] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  const c = new Float64Array(NF).fill(1);
  const draw = c.slice();
  draw[IX.fe2] = 0.00075; // iron limits the birth rate
  const q = sum.exchange(1, 0.02, body, 1, 0, 10, { draw, c });
  const s = { pop: 1, capacity: 1, mass: body, dying: 0, ex: { q, c } };
  p.living = () => [s];
  // The substep started with more acetate than its endpoint has.
  pool.c.set(c);
  pool.c[IX.ace] = 2;
  life.forecast(0.5);
  pool.c[IX.ace] = 1;
  const fluxes = (trial, compound) => {
    const out = new Float64Array(NF);
    life.flow((_, i, v) => { out[i] += v; }, trial, compound, 0.5);
    return out;
  };
  fluxes(false);
  assert.equal(life.unchanged(IX.ace), false);
  const expected = fluxes(true, IX.ace);
  assert.equal(life.refine(0.5, 0.1), false);
  assert.deepEqual(fluxes(true, IX.ace), expected);
});

test('a release into a depleted pool can cross a sharp substrate response', () => {
  const pool = new Pool('spring');
  const release = {
    pool, reads: [pool], dependsOn: [0],
    flow(add, trial, compound, h) {
      if (pool.c0[0]) return;
      // Like displacement at a change of generation, the amount returned
      // once is independent of how far the initial step is subdivided.
      const x = pool.c[0];
      add(pool, 0, 3e-10 / h);
      add(pool, 1, (x / (x + 1e-200)) * 1e-12 / h);
    },
    record() {},
  };
  const system = new System([], [pool], [release]);
  system.step(0.5);
  assert.ok(!system.skipped);
  assert.equal(pool.c[0], 3e-10);
  assert.equal(pool.c[1], 1e-12);
});

test('a trace concentration cannot amplify rounding noise into a skipped step', () => {
  const pool = new Pool('trace');
  pool.c[0] = 5e-200;
  let elapsed = 0, integrated = 0;
  const process = {
    pool, reads: [pool], dependsOn: [0, 1],
    flow(add) {
      const [trace, product] = pool.c;
      add(pool, 0, 1);
      // The yield is 1/3. Its last bit changes on a 1e-200 probe,
      // producing a spurious slope of order 1e183 at the first step.
      add(pool, 1, (trace / 3) / trace - product ** 2);
    },
    record(_, h) {
      elapsed += h;
      integrated += h * (1 / 3 - pool.c[1] ** 2);
    },
  };
  const system = new System([], [pool], [process]);
  system.step(0.5);
  assert.ok(!system.skipped);
  assert.equal(elapsed, 0.5);
  assert.equal(pool.c[0], 0.5);
  assert.ok(Math.abs(pool.c[1] - integrated) < 1e-8);
});

test('growth reaches an aggregation balance on the scarcest building block', () => {
  for (const limited of [IX.aa, IX.nuc]) {
    const p = headlessPlanet(), life = p.lives.open, w = life.pool;
    const body = new Float64Array(NF), size = p.world.F[0].length;
    body[IX.aa] = 3;
    body[IX.nuc] = 1;
    const stock = i => w.holds(i) * HOLDS[i] * p.squaresPerPopulation;
    for (const i of [IX.aa, IX.nuc])
      w.c[i] = size * body[i] * (i === limited ? 2 : 5) / stock(i);
    const initial = w.c.slice();
    const q = new ReactionSum().exchange(1, 0.01, body, 0);
    const s = { pop: size, mass: body.map(x => x * size), ex: { q, c: initial } };
    p.world.life.set('open', { list: [s], strains: [] });
    p.deaths(0.5);
    const system = new System([], [w], [life]);
    system.refine = p.bulk.refine;
    system.step(0.5);
    assert.ok(!system.skipped);
    life.commit();
    // At equilibrium the scarcer import funds just enough births
    // to replace aggregation. Neither limit can create biomass.
    const uptake = 0.01 * (w.c[limited] / initial[limited]) * w.holds(limited) / w.depth;
    assert.ok(s.pop > size && s.pop < 3 * size);
    assert.ok(Math.abs(1 - uptake / (s.aggregation * s.pop)) < 1e-6);
    for (const i of [IX.aa, IX.nuc]) {
      assert.ok(w.c[i] >= 0);
      const consumed = (initial[i] - w.c[i]) * stock(i);
      assert.ok(Math.abs((s.mass[i] - size * body[i]) / consumed - 1) < 1e-6);
    }
  }
});

test('trace growth still costs material when the increment is below population precision', () => {
  const p = headlessPlanet(), life = p.lives.open;
  const s = { pop: 1e9, capacity: Infinity };
  const step = life.census(s, 1e-18, 0, 1 / p.turnover);
  assert.equal(step.pop, s.pop);
  assert.ok(Math.abs(step.change - 1e-9) < 1e-22);
  assert.equal(step.dead, 0);
});

test('aggregation integrates cell-time for rare founders, stalled cells and saturated blooms', () => {
  const p = headlessPlanet(), life = p.lives.open;
  const duration = 0.5 * p.turnover;
  const k = 3e-8;
  for (const [pop, z] of [[1e-22, 41], [120, 0], [120, -10], [1e-22, 1e6]]) {
    const net = z / duration;
    const step = life.census({ pop, aggregation: k }, Math.max(0, net), Math.max(0, -net), 0.5);
    const f = z ? Math.expm1(z) / net : duration;
    const end = z > 700 ? net / k : pop * Math.exp(z) / (1 + k * pop * f);
    // Integrated per-cell growth gives log(N(t)/N(0)) = z − k ∫ N dt.
    const log = z > 700 ? z - Math.log(end / pop) : Math.log1p(k * pop * f);
    assert.ok(Math.abs(step.pop / end - 1) < 1e-12);
    assert.ok(Math.abs(step.seconds * k / log - 1) < 1e-12);
    assert.equal(step.intrinsic, step.dead);
    assert.ok(Math.abs((step.born - step.dead) - step.change) < 1e-12 * (pop + step.born));
  }
});

test('two consumers share a finite meal regardless of which lineage is listed first', () => {
  function compete(order) {
    const p = headlessPlanet(), life = p.lives.open, w = life.pool;
    w.c.fill(0);
    w.c[IX.ace] = 1;
    // At full activity, over half a Myr each cell could take all the acetate.
    p.lifeScale = 2 * p.world.F[0].length * HOLDS[IX.ace];
    const species = order.map(([rx, pop]) => {
      const sum = new ReactionSum(), body = new Float64Array(NF);
      sum.run(RX[rx], rx === 'ace>glc' ? 1 / 3 : 1);
      return { pop, mass: body, ex: { q: sum.exchange(1, 0, body, 0), c: w.c.slice() } };
    });
    p.living = () => species;
    const system = new System([], [w], [life]);
    system.step(0.5);
    assert.ok(!system.skipped);
    life.commit();
    const fraction = i => w.amount(i) * HOLDS[i] / (w.depth * HOLDS[IX.ace]);
    const food = fraction(IX.ace), methane = fraction(IX.ch4), glucose = fraction(IX.glc);
    assert.ok(Math.abs(food + methane + 3 * glucose - 1) < 1e-8);
    return [food, methane, glucose];
  }
  const ferment = ['ace>ch4+co2', 1], build = ['ace>glc', 2];
  const [, alone] = compete([ferment]);
  const shared = compete([ferment, build]);
  assert.deepEqual(shared, compete([build, ferment]));
  const [food, methane, glucose] = shared;
  assert.ok(food > 0 && methane > 0 && glucose > 0 && methane < alone);
  assert.ok(Math.abs(methane - food) < 1e-8);
  assert.ok(Math.abs(3 * glucose - 2 * methane) < 1e-8);
});

test('the last cell is counted across feeding and resting patches together', () => {
  for (const share of [0.05, 0.15]) {
    const p = headlessPlanet(), life = p.lives.open, w = life.pool;
    const one = life.oneCell, h = 1 / p.turnover;
    const body = new Float64Array(NF);
    body[IX.fe2] = 1;
    w.c.fill(1);
    const q = new ReactionSum().exchange(1, 2, body, 0);
    const s = { pop: 2 * one, capacity: 4 * one, dying: 1, mass: body.map(n => n * 2 * one), ex: { q, c: w.c.slice() } };
    p.living = () => [s];
    life.forecast(h);
    w.c[IX.fe2] = share;
    let iron = 0;
    life.flow((_, i, v) => { if (i === IX.fe2) iron += v; }, false, undefined, h);
    life.record(null, h);
    const { born, dead } = life.opening().rows[0].accepted;
    life.commit();
    // Fed patches fill up, while the resting population decays exponentially.
    const survivors = 4 * share + (1 - share) * 2 / Math.E;
    assert.ok(Math.abs(s.pop / one - (survivors < 1 ? 0 : survivors)) < 1e-12);
    assert.ok(Math.abs((s.pop + dead - born) / one - 2) < 1e-12);
    assert.ok(Math.abs((s.mass[IX.fe2] + iron * h * p.squaresPerPopulation * HOLDS[IX.fe2]) / one - 2) < 1e-12);
  }
});

test('oxygen from the shallows lets a distant community respire through a shared sky', () => {
  const p = headlessPlanet(), { shallows, spring } = p.lives;
  const sky = new Pool('sky'), a = shallows.pool, b = spring.pool;
  a.c.fill(0); b.c.fill(0);
  a.c[IX.co2] = b.c[IX.glc] = 1;
  const resident = rx => {
    const sum = new ReactionSum(), body = new Float64Array(NF);
    sum.run(RX[rx], 1);
    return { pop: 1, mass: body, ex: { q: sum.exchange(1, 0, body, 0), c: new Float64Array(NF).fill(1) } };
  };
  p.world.life.set('shallows', { list: [resident('co2+h2o>glc+o2')] });
  p.world.life.set('spring', { list: [resident('glc+o2>co2+h2o')] });
  const air = water => new Transfer('oxygen', water, sky, 10, { of: [IX.o2] });
  const system = new System([a, b], [sky], [shallows, spring, air(a), air(b)]);
  // Each patch gets the same area. Only O₂ can leave its water.
  const step = () => {
    system.step(0.5);
    assert.ok(!system.skipped);
    shallows.commit(); spring.commit();
    const oxygen = a.c[IX.o2] + sky.c[IX.o2] + b.c[IX.o2];
    assert.ok(Math.abs(oxygen - (1 - a.c[IX.co2] - b.c[IX.co2])) < 1e-8);
    return oxygen;
  };
  const first = step();
  assert.ok(b.c[IX.o2] > 0 && sky.c[IX.o2] > 0);
  assert.equal(b.c[IX.co2], 0); // no oxygen at the beginning of this interval
  p.world.life.delete('shallows');
  assert.ok(step() < first); // respiration outlasts the producer
  assert.ok(b.c[IX.glc] < 1 && b.c[IX.co2] > 0);
});

// At capacity, every daughter replaces a parent. Acetate supplies
// 1 ATP per molecule, cyclic flow supplies 1.5 ATP even without acetate.
// One ATP goes to upkeep. Each daughter costs a further 1.5 ATP.
test('an energy-limited route can slow without shutting off cyclic flow', () => {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.cycle(1.5);
  sum.run(RX['ace>ch4+co2'], 1, 1);
  sum.transfer(IX.ch4, 1);
  sum.transfer(IX.co2, 1);
  const c = new Float64Array(NF).fill(1), draw = new Float64Array(NF);
  draw[IX.ace] = draw[IX.aa] = 1;
  const q = sum.exchange(1, 1, body, 1, 0, 1.5, { c, draw });
  // A weighted population can sit one representable value above its limit.
  const s = { pop: 1 + Number.EPSILON, capacity: 1, mass: body.map(v => v * (1 + Number.EPSILON)), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  pool.c.fill(0);
  for (const i of [IX.aa, IX.ace]) pool.c[i] = pool.depth / pool.scale(i);
  p.lifeScale = 6 * p.world.F[0].length * HOLDS[IX.ace];
  const system = new System([], [pool], [life]);
  system.refine = p.bulk.refine;
  const h = 0.5;
  system.step(h);
  assert.ok(!system.skipped);
  // Light supplies 1.5 per second throughout. Integrate the other
  // ATP source from actual acetate loss, regardless of subdivision.
  const { born, dead, minutes, pop } = life.opening().rows[0].accepted;
  const copies = born / (minutes * 60);
  assert.equal(pop, 1);
  assert.ok(Math.abs(born - dead) < 1e-10);
  assert.ok(Math.abs(pool.amount(IX.aa) / pool.depth - 1) < 1e-10);
  const left = pool.amount(IX.ace) / pool.depth;
  assert.ok(left > 0 && left < 1);
  const energy = 1.5 + (1 - left) / (6 * h);
  assert.ok(Math.abs(energy - 1 - 1.5 * copies) < 1e-9, 'rate ' + copies);
  for (const i of [IX.ch4, IX.co2]) {
    const made = pool.amount(i) * HOLDS[i] / pool.depth;
    assert.ok(Math.abs(made - (1 - left) * HOLDS[IX.ace]) < 1e-9);
  }
});

test('a trace input limits its reaction without throttling the other pathways', () => {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  const trace = 1e-8;
  body[IX.fa] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  sum.transfer(IX.ch4, 1);
  sum.transfer(IX.co2, 1);
  sum.run(RX['glc+nh3>aa+h2o'], trace, 0);
  sum.transfer(IX.aa, 2 * trace);
  c[IX.nh3] = 2 * trace;
  c[IX.ace] = 10 * (1 + HOLDS[IX.nh3] / HOLDS[IX.ace]);
  const q = sum.exchange(1, 1, body, 1, 0, 1, { c, draw });
  const s = { pop: 0.99, capacity: 1, mass: body.map(v => v * 0.99), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  for (let i = 0; i < NF; i++) pool.c[i] = c[i] * pool.depth / pool.scale(i);
  p.lifeScale = 8 * p.world.F[0].length * HOLDS[IX.nh3];
  const system = new System([], [pool], [life]);
  system.refine = p.bulk.refine;
  system.step(0.5);
  assert.ok(!system.skipped);
  const { born, minutes, pop } = life.opening().rows[0].accepted;
  const seconds = minutes * 60;
  assert.equal(pop, 1);
  assert.ok(Math.abs(born / seconds - 1) < 1e-9);
  const change = i => (pool.amount(i) / pool.depth - c[i]) * HOLDS[i];
  const extent = seconds / p.squaresPerPopulation;
  for (const i of [IX.ch4, IX.co2]) assert.ok(Math.abs(change(i) / extent - 1) < 1e-9);
  assert.ok(Math.abs(change(IX.ace) / extent + 1) < 1e-9);
  assert.ok(change(IX.nh3) < 0 && -change(IX.nh3) < trace * extent);
  assert.ok(Math.abs(change(IX.nh3) + change(IX.aa)) < 1e-12 * extent);
});

test('a water probe cannot replace the accepted diet or hide the onset of starvation', () => {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  body[IX.fa] = 1;
  sum.run(RX['glc>ace'], 1, 2);
  sum.transfer(IX.ace, 3);
  // A fast maximum copy rate, but just two ATP available at full supply.
  const q = sum.exchange(1, 100, body, 1, 0, 1, { c, draw });
  const s = { pop: 1, capacity: 1, mass: body.slice(), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  const h = 0.5;
  for (let i = 0; i < NF; i++) pool.c[i] = c[i] * pool.depth / pool.scale(i);
  life.forecast(h);
  const feed = (amount, trial = false) => {
    pool.c[IX.glc] = amount * pool.depth / pool.scale(IX.glc);
    life.flow(() => {}, trial, IX.glc, h);
  };
  feed(0.25); // 0.5 ATP falls short of upkeep
  assert.ok(life.refine(h, p.activityTolerance));
  feed(0.975); // a five percent change in division rate
  assert.ok(!life.refine(h, p.activityTolerance));
  feed(0.75); // 1.5 ATP pays upkeep, but the birth rate halves.
  assert.ok(life.refine(h, p.activityTolerance));
  feed(0.875, true);
  life.record(null, h);
  const { born, minutes, exports } = life.opening().rows[0].accepted;
  assert.ok(Math.abs(born / (60 * minutes) - 0.5) < 1e-10);
  assert.ok(Math.abs(exports[IX.ace] / (60 * minutes) - 2.25) < 1e-10);
});

function partiallyFedPatch() {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 2;
  sum.run(RX['glc+nh3>aa+h2o'], 1, 4);
  sum.transfer(IX.aa, 0);
  const c = new Float64Array(NF).fill(1), draw = new Float64Array(NF);
  draw[IX.glc] = 1; draw[IX.nh3] = 2;
  const q = sum.exchange(1, 1, body, 2, 0, 1, { c, draw });
  const s = { pop: 1, capacity: 1, mass: body.slice(), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  // 0.6 glucose supplies material for 0.6 copies and earns 2.4 ATP.
  // Maintenance costs 2, leaving enough for 0.4 net copies.
  pool.c.fill(1);
  pool.c[IX.glc] = 0.6 * pool.depth / pool.scale(IX.glc);
  return { p, life, pool };
}

test('a growing patch keeps feeding when some cells cannot pay for a full copy', () => {
  const { p, life, pool } = partiallyFedPatch();
  const [[, rate, , , starve]] = life.going();
  assert.ok(Math.abs(rate - 0.6) < 1e-12);
  assert.ok(Math.abs(starve - 0.2) < 1e-12);
  const h = 0.5;
  life.forecast(h);
  let spent = 0;
  life.flow((_, i, v) => { if (i === IX.glc) spent -= v; }, false, undefined, h);
  life.record(null, h);
  const { born, pop } = life.opening().rows[0].accepted;
  assert.equal(pop, 1);
  assert.ok(Math.abs(born / (h * p.turnover) - rate) < 1e-12);
  assert.ok(Math.abs(spent * h * p.squaresPerPopulation * HOLDS[IX.glc] / pool.depth / born - 1) < 1e-12);
});

test('a growing patch with partial ATP support stops as its finite meal falls below upkeep', () => {
  for (const parts of [1, 2, 512]) {
    const { p, life, pool } = partiallyFedPatch();
    p.lifeScale = 8 * p.world.F[0].length * HOLDS[IX.glc];
    p.activityTolerance = 0.05;
    pool.c[IX.nh3] = 10;
    const system = new System([], [pool], [life]);
    system.refine = p.bulk.refine;
    for (let i = 0; i < parts; i++) system.step(0.5 / parts, i > 0);
    assert.ok(!system.skipped);
    const { born, pop } = life.opening().rows[0].accepted;
    const left = pool.amount(IX.glc) / pool.depth;
    // At 0.5 glucose the two ATP earned just pay for maintenance.
    assert.equal(pop, 0);
    assert.ok(Math.abs(left - 0.5) < 0.01);
    assert.ok(Math.abs(0.6 - left - born / (p.squaresPerPopulation * HOLDS[IX.glc])) < 1e-8);
  }
});

test('returning food must cover maintenance before a starving population can recover', () => {
  for (const [inflow, fraction] of [[0, 0], [0.125, 0], [1, 0.5], [2, 1]]) {
    const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
    const sum = new ReactionSum(), body = new Float64Array(NF);
    body[IX.aa] = 1;
    sum.run(RX['ace>ch4+co2'], 1, 4);
    pool.c.fill(0);
    pool.c[IX.aa] = pool.c[IX.ace] = 1;
    const s = { pop: 1, capacity: 1, mass: body.slice(),
      ex: { q: sum.exchange(1, 0.2, body, 2, 0, 10), c: pool.c.slice() } };
    p.world.life.set('spring', { list: [s] });
    // One full patch consumes one unit per interval. It earns four
    // ATP at the reference concentration of one and needs two to live.
    p.lifeScale = 2 * p.world.F[0].length * HOLDS[IX.ace];
    pool.c[IX.ace] = 0.25;
    const supply = new Transfer('inflow', pool, new Pool('upstream', undefined, { endless: true }),
      0, { of: [IX.ace], flux: () => 2 * inflow });
    const system = new System([], [pool], [life, supply]);
    system.refine = p.bulk.refine;
    system.step(0.5);
    assert.ok(!system.skipped);
    life.commit();
    assert.ok(Math.abs(s.pop - fraction) < 1e-8);
    assert.ok(Math.abs(s.mass[IX.aa] - fraction) < 1e-8);
    const spent = 0.25 + inflow - pool.c[IX.ace];
    assert.ok(Math.abs(spent - fraction) < 1e-8);
    assert.ok(Math.abs(spent * HOLDS[IX.ace] - pool.c[IX.ch4] * HOLDS[IX.ch4]) < 1e-8);
  }
});

test('falling energy supply matters only when it threatens the planned births', () => {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 10);
  pool.c.fill(1);
  const s = { pop: 1, capacity: 1, mass: body.slice(),
    ex: { q: sum.exchange(1, 0.02, body, 1, 0, 10), c: pool.c.slice() } };
  p.world.life.set('spring', { list: [s] });
  life.forecast(0.5);
  // Upkeep and maximum growth cost 1.2 ATP. Even a 75% drop
  // leaves 2.5 available. A further drop can force starvation.
  for (const [food, split] of [[0.25, false], [0.05, true]]) {
    pool.c[IX.ace] = food;
    life.flow(() => {}, false, undefined, 0.5);
    assert.equal(life.refine(0.5, 0.1), split);
  }
});

test('two returning substrates can restart feeding in a single coupled solve', () => {
  const p = headlessPlanet(), life = p.lives.spring, pool = life.pool;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.run(RX['glc+o2>co2+h2o'], 1, 4);
  const q = sum.exchange(1, 0.2, body, 2, 0, 10);
  const both = [IX.glc, IX.o2];
  pool.c.fill(0);
  pool.c[IX.aa] = 1;
  for (const i of both) pool.c[i] = q.imports[i] / HOLDS[i];
  const c = pool.c.slice();
  const s = { pop: 1, capacity: 1, mass: body.slice(), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  p.lifeScale = 2 * p.world.F[0].length;
  // The opening supplies one quarter of either substrate. A full
  // interval brings another ration of glucose and a little more oxygen.
  for (const i of both) pool.c[i] *= 0.25 / pool.scale(i);
  const supply = new Transfer('inflow', pool, new Pool('upstream', undefined, { endless: true }),
    0, { of: both, flux: i => 2 * c[i] * (i === IX.glc ? 1 : 1.1) });
  const system = new System([], [pool], [life, supply]);
  system.refine = p.bulk.refine;
  system.retry = () => assert.fail('missed the partial feeding range');
  system.step(0.5);
  assert.equal(system.substeps, 1);
  life.commit();
  assert.ok(Math.abs(s.pop - 0.5) < 1e-8);
  assert.ok(Math.abs(pool.amount(IX.glc) / c[IX.glc] - 0.75) < 1e-8);
  assert.ok(Math.abs(pool.amount(IX.o2) / c[IX.o2] - 0.85) < 1e-8);
});
test('a continuing food supply sustains a fraction of a patch until the supply stops', () => {
  for (const parts of [1, 512]) {
    const { p, life, pool } = partiallyFedPatch();
    p.lifeScale = 8 * p.world.F[0].length * HOLDS[IX.glc];
    p.activityTolerance = 0.05;
    pool.c[IX.nh3] = 100;
    const upstream = new Pool('upstream', undefined, { endless: true });
    // At maintenance (0.5 glucose) a full population would consume four
    // units per Myr. The supply can sustain half that many cells.
    let rate = 2;
    const food = new Transfer('inflow', pool, upstream, 0, { of: [IX.glc], flux: () => rate });
    const system = new System([], [pool], [life, food]);
    system.refine = p.bulk.refine;
    for (let i = 0; i < parts; i++) system.step(0.5 / parts, i > 0);
    const check = () => {
      assert.ok(!system.skipped);
      const { born, dead, pop } = life.opening().rows[0].accepted;
      const left = pool.amount(IX.glc) / pool.depth;
      assert.ok(Math.abs(left - 0.5) < 0.01);
      // The starting meal plus one unit delivered, less one glucose per daughter.
      assert.ok(Math.abs(1.6 - left - born / (p.squaresPerPopulation * HOLDS[IX.glc])) < 1e-8);
      assert.ok(Math.abs(1 + born - dead - pop) < 1e-12 * born);
      return pop;
    };
    assert.ok(Math.abs(check() - 0.5) < 0.01);
    rate = 0;
    system.step(0.5, true);
    assert.equal(check(), 0);
  }
});

test('a steady trickle supports a smaller colony at maintenance until delivery stops', () => {
  for (const [initial, pop, rate] of [[0.51, 1, 0.1], [0.50000001, 1, 0.1], [0.49999999, 1, 0.1], [0.51, 0.04, 1e-5]]) {
    const p = headlessPlanet(), life = p.lives.seep, pool = life.pool;
    const sum = new ReactionSum(), body = new Float64Array(NF);
    const c = new Float64Array(NF).fill(1), draw = c.slice();
    body[IX.aa] = 1;
    // One methane plus one nitrate earns two ATP. Each cell needs
    // one ATP to live and can import at most [nitrate] per second.
    sum.run(RX['ch4+no3>co2+h2o+nh3'], 1, 2);
    sum.transfer(IX.co2, 1);
    sum.transfer(IX.nh3, 1);
    const q = sum.exchange(1, rate, body, 1, 0, 1, { c, draw });
    const s = { pop, capacity: 1, mass: body.map(v => v * pop), ex: { q, c } };
    p.world.life.set('seep', { list: [s] });
    pool.c.fill(0);
    const stock = i => pool.amount(i) / pool.depth;
    const put = (i, x) => { pool.c[i] = x * pool.depth / pool.scale(i); };
    put(IX.no3, initial);
    put(IX.ch4, 10 * HOLDS[IX.no3] / HOLDS[IX.ch4]);
    put(IX.aa, 1);
    // At maintenance a full patch would use four units per Myr.
    // The inflow pays for half a patch once the opening meal is gone.
    p.lifeScale = 8 * p.world.F[0].length * HOLDS[IX.no3];
    let inflow = 2;
    const supply = new Transfer('in', pool, new Pool('upstream', undefined, { endless: true }),
      0, { of: [IX.no3], flux: () => inflow * pool.depth });
    const system = new System([], [pool], [life, supply]);
    system.refine = p.bulk.refine;
    for (let step = 1; step <= 3; step++) {
      if (step === 3) inflow = 0;
      system.step(0.5, step > 1);
      assert.ok(!system.skipped);
      const a = life.opening().rows[0].accepted;
      if (inflow) assert.ok(Math.abs(a.pop - 0.5) < 0.01, 'survivors ' + a.pop);
      else assert.equal(a.pop, 0);
      assert.ok(Math.abs(stock(IX.no3) - 0.5) < 0.01);
      const spent = initial + Math.min(2, step) - stock(IX.no3);
      for (const i of [IX.nh3, IX.co2])
        assert.ok(Math.abs(stock(i) * HOLDS[i] / HOLDS[IX.no3] - spent) < 1e-8);
      assert.ok(Math.abs(10 - stock(IX.ch4) * HOLDS[IX.ch4] / HOLDS[IX.no3] - spent) < 1e-8);
    }
  }
});

test('two finite pools and their transfer agree with the implicit mixing equation', () => {
  // m is the amount into a. Substitute a1 = a0 + m/A and
  // b1 = b0 - share*m/B in m = k*h*A*(lambda*b1 - a1).
  const i = IX.aa, h = 0.5;
  for (const [A, B, share, lambda] of [[1,1,1,1], [4,2,0.125,2], [0.2,12,0.001,0.3], [8,0.125,0.25,4]]) {
    for (const k of [1e-8, 1, 1e3, 720e6]) {
      const a = new Pool('a', undefined, { depth:A }), b = new Pool('b', undefined, { depth:B });
      const exchange = new Transfer('mix', a, b, k, { share, of:[i], independent:true, eq:(_, x) => lambda * x });
      const system = new System([a], [b], [exchange]);
      for (const [x, y] of [[1,0], [0,1], [0.1,0.07], [0,0]]) {
        a.c[i] = x; b.c[i] = y;
        const m = k * h * A * (lambda*y - x) / (1 + k*h * (1 + lambda*share*A/B));
        system.step(h);
        assert.ok(!system.skipped);
        assert.equal(system.substeps, 1);
        assert.ok(Math.abs((a.c[i] - x)*A - m) < 1e-9 * A);
        assert.ok(Math.abs((b.c[i] - y)*B + m*share) < 1e-9 * B);
        assert.ok(Math.abs(exchange.moved[i] - m) < 1e-9 * A);
      }
    }
  }
});

test('methane oxidation has one extent even when different pools run short', () => {
  // Solve e = k*h*(m-e)*(o-2e) independently, counting molecules
  // throughout. Use the smaller root without subtractive cancellation.
  const h = 0.5;
  for (const [m,o] of [[0,2],[5,0],[1,1],[1,2],[1,5],[0.001,3]]) for (const k of [0.1, 1e2, 1e6]) {
    const a = new Pool('gas'), b = new Pool('water'), c = new Pool('sediment');
    a.c[IX.ch4] = m / HOLDS[IX.ch4];
    b.c[IX.o2] = o / HOLDS[IX.o2];
    const rx = new Reaction('ch4+o2>co2+h2o', a,
      q => k * (q[IX.ch4] * HOLDS[IX.ch4]) * (b.c[IX.o2] * HOLDS[IX.o2]), {
        massAction:true, route:{ [IX.o2]:b, [IX.co2]:c },
      });
    const system = new System([], [a,b,c], [rx]);
    system.step(h);
    const d = 2*m + o + 1/(k*h), e = 2*m*o / (d + Math.sqrt(d*d - 8*m*o));
    assert.ok(!system.skipped);
    assert.equal(system.substeps, 1);
    for (const amount of [rx.ran, m-a.c[IX.ch4]*HOLDS[IX.ch4], (o-b.c[IX.o2]*HOLDS[IX.o2])/2,
      c.c[IX.co2]*HOLDS[IX.co2], rx.ran*rx.water/2]) assert.ok(Math.abs(amount - e) < 1e-8);
  }
});

// At acetate concentration S a cell earns 2S ATP, spends 1 on
// upkeep and needs 1 per birth. At density N it loses d + kN per cell.
function acetateColony(n, d = 0, k = 0, assay = 1) {
  const p = headlessPlanet(), life = p.lives.spring, w = life.pool;
  const c = new Float64Array(NF).fill(1), draw = c.slice();
  c[IX.ace] = assay;
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 2);
  sum.transfer(IX.ch4, 1);
  sum.transfer(IX.co2, 1);
  const q = sum.exchange(1, 0.1, body, 1, 0, 1, { c, draw });
  const s = { pop:n, capacity:1, dying:d, aggregation:k, mass:body.map(v => n*v), ex:{ q,c } };
  p.world.life.set('spring', { list:[s] });
  return { p, life, w };
}

test('a filling colony resolves changing turnover even if either diet fills the patch', () => {
  const { p, life, w } = acetateColony(0.1);
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace] * p.turnover / 100;
  w.c.fill(0);
  w.c[IX.aa] = 1;
  // Both rates (0.08 and 0.04) fill ten times the starting area
  // in 1,000 biological seconds, with very different birth counts.
  const h = 1000 / p.turnover;
  w.c[IX.ace] = 0.54 * w.depth / w.scale(IX.ace);
  life.forecast(h, true, h * 1000);
  w.c[IX.ace] = 0.52 * w.depth / w.scale(IX.ace);
  life.flow(() => {}, false, undefined, h);
  assert.ok(life.refine(h, p.activityTolerance));
});

test('a short step from a previous community cannot pin a steady colony to that timescale', () => {
  const { p, life, w } = acetateColony(1);
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace];
  w.c.fill(0);
  w.c[IX.aa] = 1;
  w.c[IX.ace] = 0.5 * w.depth / w.scale(IX.ace);
  const feed = new Transfer('feed', w, new Pool('in', undefined, { endless:true }), 0, {
    of:[IX.ace], flux: () => 0.5 * w.depth,
  });
  const system = new System([], [w], [life, feed]);
  system.refine = p.bulk.refine;
  system.carry = 0.5 / 2 ** 20;
  system.step(0.5);
  assert.equal(system.skipped, 0);
  assert.equal(system.substeps, 1);
  const { pop, born, dead } = life.opening().rows[0].accepted;
  assert.equal(pop, 1);
  assert.equal(born, 0);
  assert.equal(dead, 0);
  assert.ok(Math.abs(w.amount(IX.ace) / w.depth - 0.5) < 1e-10);
});

for (const reason of ['diet refinement', 'a stalled correction'])
test(`a rapid atmosphere rolls back before ${reason} and charges the retry once`, t => {
  const { p, life, w } = acetateColony(1);
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace];
  w.c.fill(0);
  w.c[IX.ace] = 0.5 * w.depth / w.scale(IX.ace);
  const source = new Pool('source', undefined, { endless:true });
  const feed = new Transfer('feed', w, source, 0, { of: [IX.ace], flux: () => 0.5 * w.depth });
  const oxygen = new Transfer('oxygen', p.air, source, 0, { of: [IX.o2], flux: () => p.air.scale(IX.o2) });
  p.air.c[IX.o2] = 0.5;
  const system = new System([], [w, p.air], [life, feed, oxygen]);
  system.retryInterval = p.bulk.retryInterval;
  if (reason === 'a stalled correction') {
    // The oxygen change is already visible, but the trial is not a
    // solution. It may request a smaller step, never commit a flux.
    const correct = system.correct.bind(system);
    t.mock.method(system, 'correct', (...args) => {
      correct(...args);
      return false;
    }, { times: 1 });
  } else system.refine = h => h === 0.5;
  p.sourceInterval = 0.5;
  system.step(0.5);
  assert.equal(system.skipped, 1);
  assert.equal(system.substeps, 0);
  assert.equal(p.air.c[IX.o2], 0.5);
  assert.equal(oxygen.moved[IX.o2], 0);
  assert.equal(feed.moved[IX.ace], 0);
  assert.equal(life.opening().rows[0].accepted, undefined);
  p.sourceInterval = 0.125;
  system.step(0.125);
  assert.equal(system.skipped, 0);
  assert.equal(p.air.c[IX.o2], 0.625);
  assert.equal(oxygen.moved[IX.o2], 0.125 * p.air.scale(IX.o2));
  assert.equal(feed.moved[IX.ace], 0.0625 * w.depth);
  assert.equal(life.opening().rows[0].accepted.pop, 1);
});

test('energy turnover can slow while the birth rate is already at its limit', () => {
  // At capacity, acetate uptake is proportional to concentration.
  // Its lifetime is 10 seconds. The remaining 2 exp(-0.55) ATP/s
  // still covers upkeep plus the entire 0.1/s division allowance.
  const { p, life, w } = acetateColony(1);
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace] * p.turnover / 10;
  w.c.fill(0);
  w.c[IX.aa] = 1;
  w.c[IX.ace] = w.depth / w.scale(IX.ace);
  const system = new System([], [w], [life]);
  system.refine = p.bulk.refine;
  system.step(5.5 / p.turnover);
  assert.equal(system.skipped, 0);
  const { born, dead, pop } = life.opening().rows[0].accepted;
  assert.ok(Math.abs(born - 0.55) < 1e-8 && Math.abs(born - dead) < 1e-8 && pop === 1);
  const end = w.amount(IX.ace) / w.depth;
  assert.ok(Math.abs(end / Math.exp(-0.55) - 1) < p.activityTolerance, 'remaining acetate ' + end);
  for (const i of [IX.ch4, IX.co2])
    assert.ok(Math.abs(w.amount(i) / w.depth * HOLDS[i] - (1 - end) * HOLDS[IX.ace]) < 1e-8);
});

for (const seconds of [600, 6000, 60000, 6e6])
test(`a shrinking energy surplus controls a birth pulse across ${seconds} seconds`, () => {
  // Replenishment supports upkeep indefinitely. Extra acetate decays
  // with a 100 s lifetime, giving a surplus of 0.2 exp(−t/100) ATP/s.
  // Amino acid import caps births at 0.01/s until t = 100 ln(20).
  const { p, life, w } = acetateColony(1);
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace] * p.turnover / 100;
  w.c.fill(0);
  w.c[IX.aa] = 0.01 * w.depth / w.scale(IX.aa);
  w.c[IX.ace] = 0.6 * w.depth / w.scale(IX.ace);
  const feed = new Transfer('feed', w, new Pool('in', undefined, { endless:true }), 0, {
    of:[IX.ace], flux: () => 0.5 * w.depth * p.turnover / 100,
  });
  const system = new System([], [w], [life, feed]);
  system.refine = p.bulk.refine;
  system.step(seconds / p.turnover);
  assert.equal(system.skipped, 0);
  const { born, dead, pop } = life.opening().rows[0].accepted;
  const exact = Math.log(20) + 1 - 20 * Math.exp(-seconds / 100);
  assert.ok(Math.abs(born / exact - 1) < p.activityTolerance, 'births ' + born + ' vs ' + exact);
  assert.ok(Math.abs(born - dead) < 1e-8 && pop === 1);
});

test('a dwindling feed pays for births before the colony reaches maintenance', () => {
  // The tracer fraction t runs from 0 to 1 in 1000 biological seconds.
  // Uptake removes S/10 per second. Delivering S(t)/10 − 0.005/1000
  // gives the exact solution S(t) = 0.5 + 0.005(1 − t).
  // At capacity, births replace residents. Integrating the rate
  // 0.01(1 − t) gives five births, even though the final rate is zero.
  const { p, life, w } = acetateColony(1);
  const h = 1000 / p.turnover;
  p.lifeScale = p.world.F[0].length * HOLDS[IX.ace] * p.turnover / 10;
  w.c.fill(0);
  w.c[IX.aa] = 1;
  w.c[IX.ace] = 0.505 * w.depth / w.scale(IX.ace);
  const feed = new Transfer('feed', w, new Pool('in', undefined, { endless:true }), 0, {
    of:[IX.so4, IX.ace],
    flux: i => {
      if (i === IX.so4) return w.depth / h;
      const t = w.amount(IX.so4) / w.depth;
      return (100 * (0.5 + 0.005 * (1 - t)) - 0.005) * w.depth / h;
    },
  });
  const system = new System([], [w], [life,feed]);
  system.refine = p.bulk.refine;
  system.step(h);
  assert.equal(system.skipped, 0);
  const { born, dead, pop } = life.opening().rows[0].accepted;
  assert.ok(Math.abs(w.amount(IX.ace) / w.depth - 0.5) < 1e-6);
  assert.ok(Math.abs(born / 5 - 1) < p.activityTolerance, 'births ' + born);
  assert.ok(Math.abs(dead - born) < 1e-6 && Math.abs(pop - 1) < 1e-6);
});

// The feed pays for N = 1/2 at S = (1 + d + k/2)/2, below both growth caps.
function chemostat({ n, d, k, stock = 0, assay = 1 }) {
  const { p, life, w } = acetateColony(n, d, k, assay);
  const rate = d + k/2, food = (1 + rate)/2;
  w.c.fill(0);
  w.c[IX.aa] = 1;
  w.c[IX.ace] = (food + stock) * w.depth / w.scale(IX.ace);
  // One unit of activity consumes eight water units per Myr.
  p.lifeScale = 8 * p.world.F[0].length * HOLDS[IX.ace];
  const feed = new Transfer('feed', w, new Pool('in', undefined, { endless:true }), 0,
    { of:[IX.ace], flux:() => 4 * food * w.depth });
  const system = new System([], [w], [life,feed]);
  system.refine = p.bulk.refine;
  const rows = [];
  for (let j = 0; j < 4; j++) {
    system.step(0.5, j > 0);
    assert.equal(system.skipped, 0);
    const a = life.opening().rows[0].accepted;
    const left = w.amount(IX.ace) / w.depth;
    const used = (food + stock + (j+1)*2*food - left) * HOLDS[IX.ace];
    for (const i of [IX.ch4,IX.co2])
      assert.ok(Math.abs(used - w.amount(i) * HOLDS[i] / w.depth) < 1e-8);
    assert.ok(Math.abs(a.born - a.dead + n - a.pop) < 1e-10 * Math.max(1,a.born,a.dead));
    rows.push({ pop:a.pop, foodError:left-food, birthError:a.minutes ? a.born / (60*a.minutes) - rate : 0 });
  }
  return rows;
}

test('reservoir supply fixes occupancy from both sides, even after an underfed assay', () => {
  for (const [d,k] of [[0,0],[0.01,0],[0,0.02],[0.01,0.02]]) {
    const steady = chemostat({ n:0.5,d,k,assay:0.499999 });
    for (const { pop,foodError,birthError } of steady) {
      assert.ok(Math.abs(pop-0.5) < 1e-5 && Math.abs(foodError) < 1e-5);
      assert.ok(Math.abs(birthError) < 1e-8);
    }
    for (const [n,stock,assay] of [[1,0,1],[0.1,0,0.499999],[0.5,1e-7,1],[0.5,-1e-7,1]]) {
      const last = chemostat({ n,d,k,stock,assay }).at(-1);
      assert.ok(Math.abs(last.pop - 0.5) < 0.005 && Math.abs(last.foodError) < 0.005);
    }
  }
});

test('a slowly filling reservoir cannot revive a colony after it starves', () => {
  // Even with no uptake, delivery takes 0.05 Myr to bring 0.4 to
  // maintenance at 0.5. The integrated ATP deficit during that wait
  // exceeds 100 million e-folds. Returning food must remain unspent.
  for (const n of [1,0.02]) {
    const rows = chemostat({ n, d:0, k:0, stock:-0.1 });
    for (const { pop } of rows) assert.equal(pop, 0);
  }
});

test('births that pay for upkeep can exactly replace starvation losses', () => {
  const { p, life, pool } = partiallyFedPatch();
  pool.c[IX.glc] = 0.5 * pool.wetDepth / pool.scale(IX.glc);
  pool.c[IX.nh3] = pool.wetDepth / pool.scale(IX.nh3);
  // Hold the bath fixed. Each glucose makes one daughter and earns
  // four ATP. Half a glucose per second exactly pays the two ATP upkeep.
  const h = 20 / p.turnover;
  life.forecast(h);
  let used = 0;
  life.flow((_, i, v) => { if (i === IX.glc) used -= v; }, false, undefined, h);
  life.record(null, h);
  const { pop, born, dead, minutes } = life.opening().rows[0].accepted;
  assert.ok(Math.abs(pop - 1) < 1e-10);
  assert.ok(Math.abs(born - 10) < 1e-9 && Math.abs(dead - 10) < 1e-9);
  assert.ok(Math.abs(minutes * 60 - 20) < 1e-9);
  assert.ok(Math.abs(used * h * p.squaresPerPopulation * HOLDS[IX.glc] / pool.depth - born) < 1e-9);
});

// Supply one nutrient at a constant rate. In this dilute bath a net
// withdrawal of one unit per patch changes its concentration by 1/turnover.
function measuredBath(q, c, i, initial, added, seconds, { dying = 0, capacity = 1, parts = 1, tolerance = 0.005 } = {}) {
  const p = headlessPlanet(), life = p.lives.spring, w = life.pool;
  p.lifeScale = p.world.F[0].length * HOLDS[i];
  p.activityTolerance = tolerance;
  const s = { pop: 1, capacity, dying, mass: Float64Array.from(q.body), ex: { q, c } };
  p.world.life.set('spring', { list: [s] });
  for (let j = 0; j < NF; j++) w.c[j] = (j === i ? initial : c[j]) * w.wetDepth / w.scale(j);
  const h = seconds / p.turnover;
  const feed = new Transfer('feed', w, new Pool('source', undefined, { endless: true }), 0,
    { of: [i], flux: () => added * w.wetDepth / h });
  const system = new System([], [w], [life, feed]);
  system.refine = p.bulk.refine;
  for (let j = 0; j < parts; j++) system.step(h / parts, j > 0);
  assert.ok(!system.skipped);
  return life.opening().rows[0].accepted;
}

test('the nominal assay cannot revive a colony before glucose returns', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF), draw = body.slice();
  body[IX.aa] = 2;
  draw[IX.glc] = 1; draw[IX.nh3] = 2;
  sum.run(RX['glc+nh3>aa+h2o'], 1, 4);
  sum.transfer(IX.aa, 0);
  for (const nominal of [0.4, 0.6]) {
    const c = new Float64Array(NF).fill(1);
    c[IX.glc] = nominal;
    const q = sum.exchange(1, 1, body, 2, 0, 1, { c, draw });
    // Net growth is 4S - 2. Even without consumption the wait for S=0.5
    // costs 1,000 e-folds, exhausting the entire habitat before recovery.
    const { pop } = measuredBath(q, c, IX.glc, 0.4, 0.2, 10000);
    assert.equal(pop, 0, 'assay glucose ' + nominal);
  }
});

test('a rising supply cannot finance the final birth rate for the entire interval', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.cycle(2);
  sum.transfer(IX.aa, 0);
  const c = new Float64Array(NF).fill(1);
  // ATP is plentiful. The growth rate rises linearly from 0 to 0.02
  // over 100 seconds, giving one integrated e-fold before crowding.
  for (const upkeep of [0, 1]) {
    const q = sum.exchange(1, 0.02, body, upkeep, 0, 1, { c, draw:c });
    let error = Infinity;
    for (const tolerance of [0.1, 0.01, 0.005]) {
      const { pop, born, dead } = measuredBath(q, c, IX.aa, 0, 0.02, 100, { capacity:10, tolerance });
      const relative = Math.abs(pop / Math.E - 1);
      assert.ok(relative < error && relative < tolerance, 'population ' + pop);
      assert.ok(Math.abs(born + 1 - pop) < 1e-9 && dead < 1e-9);
      error = relative;
    }
  }
});

test('a saturated pathway gives exponential decline at constant per-cell rates', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  body[IX.aa] = 1;
  sum.run(RX['ace>ch4+co2'], 1, 1.5);
  sum.transfer(IX.ch4, 1);
  sum.transfer(IX.co2, 1);
  const c = new Float64Array(NF).fill(2);
  const q = sum.exchange(1, 0.02, body, 1, 0, 100, { c, draw: c.map(() => 1) });
  // Even in excess acetate, (1.5 - 1) / 100 = 0.005 births per cell
  // per second. Losses are twice as fast. Thinning cannot raise the rate.
  const end = Math.exp(-5), time = (1 - end) / 0.005;
  for (const parts of [1, 2]) {
    const a = measuredBath(q, c, IX.ace, 2, 0, 1000, { dying: 0.01, parts });
    assert.ok(Math.abs(a.pop - end) < 1e-10, 'population ' + a.pop);
    assert.ok(Math.abs(a.minutes * 60 / time - 1) < 1e-10);
    assert.ok(Math.abs(a.born - 0.005 * time) < 1e-10);
    assert.ok(Math.abs(a.dead - 0.01 * time) < 1e-10);
  }
});
