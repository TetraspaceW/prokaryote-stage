import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world.js';
import { AIR, OCEAN, IRON, LIFE, TURNOVER, KX, RENEWAL, oxygenLoss, solubility } from '../js/planet.js';
import { ReactionSum } from '../js/cell.js';
import { IX, HOLDS, RX } from '../js/chem.js';
import { MIX, NA, GEO } from '../js/climate.js';
import { System } from '../js/bulk.js';

function close(actual, expected, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), actual + ' vs ' + expected);
}
function planet() {
  const p = new World('hadean-01', 'shallows').planet;
  p.begin('hadean');
  return p;
}

test('the area-weighted surface and deep sea hold one ocean', () => {
  const p = planet();
  const surface = Object.entries(p.cover).reduce((a, [k, area]) => a + area * p.water[k].depth, 0);
  const volume = OCEAN.area * OCEAN.mixedMetres;
  close(surface, 1);
  close((surface + p.sea.depth) * volume, 1.335e18);
  close(MIX(IX.o2) * 0.15 * NA, 3.717e19);
  const oceanO2 = solubility(IX.o2, 25) * 0.15 * (surface + p.sea.depth) / AIR * MIX(IX.o2) * NA;
  close(oceanO2, 0.21 * 1e5 / (8.314462618 * 298.15) * 0.0318 * OCEAN.m3);
  close(IRON.volc * 4 * MIX(IX.fe2) * NA / (GEO.myr * 1e6), 7e11);
});

test('iron changes only its starting concentration, and scale leaves pool sizes intact', () => {
  const p = planet(), start = IRON.start, scale = LIFE.scale;
  try {
    IRON.start /= 2;
    LIFE.scale *= 3;
    const q = planet();
    close(q.sea.depth, p.sea.depth);
    close(q.air.depth, p.air.depth);
    close(q.red, p.red / 2);
    close(q.squaresPerPopulation, p.squaresPerPopulation / 3);
  } finally { IRON.start = start; LIFE.scale = scale; }
});

test('fast transport conserves oxygen across all three reservoirs', () => {
  const p = planet(), i = IX.o2;
  close(RENEWAL * GEO.myr * 1e6, 12.5);
  close(GEO.myr * 1e6 * 365.25 / KX, 50 / 4.2);
  const inventory = () => p.air.depth * p.air.c[i] + p.sea.depth * p.sea.c[i] +
    Object.entries(p.cover).reduce((a, [k, area]) => a + area * p.water[k].depth * p.water[k].c[i], 0);
  const transports = p.flows.filter(t => t.b === p.sea || t.b === p.air && t.eq);
  assert.ok(transports.every(t => t.a !== p.sea));
  const system = new System(Object.values(p.water), [p.sea, p.air], transports);
  p.air.c[i] = 0.01;
  const before = inventory();
  system.step(0.5);
  assert.ok(p.sea.c[i] > 0);
  assert.equal(system.skipped || 0, 0);
  close(inventory(), before, 1e-8);
});

test('founding and extinction convert the same body mass at every scale', () => {
  for (const scale of [0.1, 1, 100]) {
    const p = planet(), pool = p.water.open, i = IX.fe2, before = pool.c[i];
    p.lifeScale = scale;
    const body = Float64Array.from(pool.c, () => 0);
    body[i] = 0.01 * TURNOVER;
    const s = { home: { k: 'open' }, ex: { q: { body } }, pop: 20 };
    p.found(s);
    close(before - pool.c[i], s.pop * body[i] / (p.squaresPerPopulation * HOLDS[i]));
    p.lose(s);
    close(pool.c[i], before);
  }
});

test('uncatalysed oxidation consumes four ferrous ions per oxygen molecule', () => {
  const p = planet();
  const molesPerUnit = NA * MIX(IX.o2) / (AIR * OCEAN.area * OCEAN.mixedMetres);
  const fe = 0.1 / molesPerUnit; // 100 µM
  const rate = oxygenLoss(fe, 7.5);
  close(1e6 * GEO.myr * 365.25 * 24 / rate, 6.116207951, 1e-8);
  close(oxygenLoss(10 * fe, 7.5), 10 * rate);
  close(oxygenLoss(fe, 7), rate / 10);
  assert.equal(oxygenLoss(0, 7), 0);
  for (const reaction of [p.seaRust, ...p.rusting.map(([r]) => r)]) {
    const pool = reaction.pool, c = pool.c;
    const flux = () => {
      const f = new Float64Array(c.length);
      reaction.flow((_, i, v) => { f[i] += v; });
      return f;
    };
    c[IX.fe2] = fe;
    c[IX.o2] = 1e-14;
    const f = flux();
    assert.ok(f[IX.o2] < 0);
    close(f[IX.fe2], 4 * f[IX.o2]);
    close(f[IX.fe3], -f[IX.fe2]);
    c[IX.o2] *= 2;
    close(flux()[IX.o2], 2 * f[IX.o2]);
    c[IX.fe2] = 0;
    assert.equal(flux()[IX.o2], 0);
  }
});

test('one 0.5 Myr step respects both limits of fast iron oxidation', () => {
  for (const [iron, oxygen] of [[0.4, 0.001], [0.001, 0.1]]) {
    const p = planet(), c = p.sea.c;
    c[IX.fe2] = iron;
    c[IX.o2] = oxygen;
    c[IX.fe3] = 0;
    const system = new System([], [p.sea], [p.seaRust]);
    system.step(0.5);
    assert.equal(system.skipped || 0, 0);
    assert.ok(c[IX.fe2] >= 0 && c[IX.o2] >= 0);
    close(c[IX.fe3], Math.min(iron, 4 * oxygen), 1e-5);
    close(c[IX.fe2] + c[IX.fe3], iron, 1e-8);
    close(c[IX.o2] + c[IX.fe3] / 4, oxygen, 1e-8);
  }
});

test('biology multiplies bulk exchanges and mortality once, leaving local clumps alone', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const mass = new Float64Array(c.length), sum = new ReactionSum();
  mass[IX.glc] = 2;
  sum.run(RX['co2+h2o>glc+o2'], 1 / 6);
  const q = sum.exchange(1, 0, mass, 0);
  c[IX.co2] = 0.1;
  p.living = () => [{ pop: 2, mass, dying: 0.1, ex: { live: true, q, c } }];
  const measure = scale => {
    p.lifeScale = scale;
    const f = new Float64Array(c.length);
    life.flow((_, i, v) => { f[i] += v; });
    life.record();
    return { f, glc: life.dead[IX.glc] };
  };
  const a = measure(1), b = measure(10);
  assert.ok(a.f[IX.o2] > 0 && a.f[IX.co2] < 0 && a.f[IX.glc] > 0 && a.glc > 0);
  for (const i of [IX.o2, IX.co2, IX.glc]) close(b.f[i], 10 * a.f[i]);
  close(b.glc, a.glc);
});

test('save and restore the population multiplier, including old saves', () => {
  const a = planet(), b = planet();
  a.lifeScale = 10;
  const save = a.save();
  b.load(save);
  assert.equal(b.lifeScale, 10);
  delete save.lifeScale;
  b.load(save);
  assert.equal(b.lifeScale, LIFE.scale);
});

test('shorter chemistry steps accumulate flux on the same planet clock', () => {
  const p = planet(), calls = [];
  const step = p.bulk.step.bind(p.bulk);
  p.bulk.step = (h, more = false, depth = 0) => {
    if (!depth) calls.push([h, more]);
    return step(h, more, depth);
  };
  p.step(0.5, 2);
  assert.deepEqual(calls, [[0.25, false], [0.25, true]]);
  assert.equal(p.t, 0.5);
  assert.ok(!p.bulk.skipped);
});

test('a limited founder can only metabolise with the cells it can build', () => {
  const p = planet(), life = p.lives.open, pool = life.pool;
  p.lifeScale = 350000;
  close(p.squaresPerPopulation / p.squaresPerFlux, GEO.myr * 1e6 * 365.25 * 2 * 45);
  const body = new Float64Array(pool.c.length), sum = new ReactionSum();
  body[IX.fe2] = 4;
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0, body, 0);
  const s = { home: { k: 'open' }, pop: 100, ex: { q, c: pool.c.slice() } };
  pool.c[IX.fe2] = 3 * body[IX.fe2] / (pool.holds(IX.fe2) * HOLDS[IX.fe2] * p.squaresPerPopulation);
  p.found(s);
  p.living = () => [s];
  close(s.pop, 3);
  close(s.mass[IX.fe2], 12);
  let oxygen = 0;
  life.flow((_, i, v) => { if (i === IX.o2) oxygen += v; });
  close(oxygen * HOLDS[IX.o2] * p.squaresPerFlux, 3);
  pool.c[IX.fe2] = 0;
  p.recruit(s, 1);
  close(s.pop, 3);
  const empty = { home: s.home, pop: 100, ex: s.ex };
  p.found(empty);
  assert.equal(empty.pop, 0);
  assert.ok(empty.mass.every(x => x === 0));
});

test('short-lived copies return material and bury carbon once per accepted interval', () => {
  const p = planet(), life = p.lives.open, pool = life.pool;
  p.lifeScale = 350000;
  const body = new Float64Array(pool.c.length), sum = new ReactionSum();
  body[IX.glc] = body[IX.fe2] = 1;
  sum.run(RX['co2+h2o>glc+o2'], 1);
  const q = sum.exchange(1, 1, body, 0);
  pool.c.fill(1);
  const s = { pop: 2, mass: body.map(v => v * 2), dying: 0, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const f = new Float64Array(pool.c.length);
  life.flow(() => {}); // unaccepted trial
  for (const more of [false, true]) {
    life.flow((_, i, v) => { f[i] += 0.25 * v * HOLDS[i] * p.squaresPerFlux; });
    life.record(null, 0.25, more);
  }
  assert.equal(p.crustMol.organic, 0);
  life.commit();
  close(s.pop, 3);
  close(s.mass[IX.glc], 3);
  close(s.mass[IX.fe2], 3);
  close(f[IX.o2], 6);
  close(f[IX.co2], -6);
  close(life.water * p.squaresPerFlux, -6);
  close(f[IX.fe2], -1 / TURNOVER);
  const buried = p.crustMol.organic * p.squaresPerFlux * AIR * HOLDS[IX.o2] / (p.cover.open * NA * MIX(IX.o2));
  close(buried, 6 * LIFE.buried * (1 - 1 / TURNOVER));
  close(6 * (f[IX.glc] + 1 / TURNOVER) + buried, -f[IX.co2]);
});

test('legacy body inventories return to water before refounding, current saves keep them', () => {
  const p = planet(), pool = p.water.open, mass = new Float64Array(pool.c.length);
  const s = { mass, home: { k: 'open' }, pop: 2 };
  p.everyone = () => [s];
  mass[IX.fe2] = 2;
  pool.c[IX.fe2] = 0;
  p.restoreBiomass(p.save().turnover);
  assert.equal(s.mass, mass);
  assert.equal(pool.c[IX.fe2], 0);
  p.restoreBiomass(1);
  assert.equal(s.mass, null);
  close(pool.c[IX.fe2] * pool.holds(IX.fe2) * HOLDS[IX.fe2] * p.squaresPerFlux, 2);
});

test('remodelling spends stores first, returns dismantled blocks and conserves both forms of iron', () => {
  const p = planet(), pool = p.water.open;
  p.lifeScale = 350000;
  const s = { home: { k: 'open' }, pop: 2, mass: new Float64Array(pool.c.length) };
  const unit = i => pool.holds(i) * HOLDS[i] * p.squaresPerPopulation;
  const before = { cost: { aa: 2, glc: 3, nuc: 0, fa: 0, fe: 0 } };
  const after = { cost: { ...before.cost, aa: 4, glc: 1, fe: 2 }, cap: 500 };
  s.mass[IX.aa] = 6;
  s.mass[IX.glc] = 7;
  pool.c.fill(0);
  pool.c[IX.aa] = 3 / unit(IX.aa);
  pool.c[IX.fe2] = 1 / unit(IX.fe2);
  const water = pool.c.slice(), body = s.mass.slice();
  assert.equal(p.remodel(s, before, after), false);
  assert.deepEqual(pool.c, water);
  assert.deepEqual(s.mass, body);
  assert.equal(s.pop, 2);
  pool.c[IX.fe3] = 4 / unit(IX.fe3);
  const totals = s.mass.map((v, i) => v + pool.c[i] * unit(i));
  assert.ok(p.remodel(s, before, after));
  close(s.mass[IX.aa], 8);
  close(s.mass[IX.glc], 3);
  close(s.mass[IX.fe2], 1);
  close(s.mass[IX.fe3], 3);
  for (const i of [IX.aa, IX.glc, IX.fe2, IX.fe3]) close(s.mass[i] + pool.c[i] * unit(i), totals[i]);
  assert.ok(p.remodel(s, after, before));
  for (const i of [IX.aa, IX.glc, IX.fe2, IX.fe3]) close(s.mass[i] + pool.c[i] * unit(i), totals[i]);
});

test('a branch cannot express an unfunded genome and a rejected mutation preserves the assay', () => {
  const p = planet(), w = p.world, s = w.settlers('open', p.near.open).list[0];
  p.freshen(s);
  const { g, ph, ex } = s, at = w.expect(s.home.x, s.home.y);
  p.water.open.c.fill(0);
  s.mass.fill(0);
  assert.ok(s.pop > 0);
  assert.equal(w.mutate(s, at, 1, candidate => candidate.items.length), null);
  assert.equal(s.g, g);
  assert.equal(s.ph, ph);
  assert.equal(s.ex, ex);
  const d = { home: s.home, name: 'Daughter', ph: { cost: { ...ph.cost, aa: 100 } } };
  p.part(s, d, 0.5);
  assert.deepEqual(d.g, g);
  assert.deepEqual(d.ph.cost, ph.cost);
});

test('restoring an underfunded population limits its count to available structure', () => {
  const p = planet(), pool = p.water.open;
  const s = { home: { k: 'open' }, pop: 10, mass: new Float64Array(pool.c.length) };
  const ph = { cost: { aa: 2, glc: 0, fa: 0, nuc: 0, fe: 0 } };
  s.mass[IX.aa] = 4;
  s.mass[IX.glc] = 10;
  pool.c.fill(0);
  assert.ok(p.remodel(s, ph, ph, true));
  close(s.pop, 2);
  close(s.mass[IX.aa], 4);
  close(s.mass[IX.glc], 2);
  close(pool.c[IX.glc] * pool.holds(IX.glc) * HOLDS[IX.glc] * p.squaresPerPopulation, 8);
});

test('a paid mutation and subsequent assay refresh charge for a larger genome only once', () => {
  const p = planet(), w = p.world, pool = p.water.open;
  const s = w.settlers('open', p.near.open).list[0];
  p.freshen(s);
  const at = w.expect(s.home.x, s.home.y), count = s.g.items.length;
  const unit = pool.holds(IX.nuc) * HOLDS[IX.nuc] * p.squaresPerPopulation;
  pool.c.fill(1);
  pool.c[IX.nuc] = 10000 / unit;
  const total = s.mass[IX.nuc] + 10000;
  assert.ok(w.mutate(s, at, 1, candidate => candidate.items.length));
  assert.ok(s.g.items.length > count);
  assert.equal(s.ex, null);
  assert.ok(pool.c[IX.nuc] * unit < 10000);
  close(s.mass[IX.nuc] + pool.c[IX.nuc] * unit, total);
  const paid = s.mass.slice();
  p.freshen(s);
  assert.equal(s.ex.g, s.g);
  assert.deepEqual(s.mass, paid);
});
