import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { World } from '../js/world.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { AIR, OCEAN, IRON, LIFE, KX, RENEWAL, oxygenLoss, solubility, ions } from '../js/planet.js';
import { INLAND_M3, LAYERS, VENT_FLOW, WATERS } from '../js/hydrology.js';
import { PlanetSystem } from '../js/processes.js';
import { BIOMES } from '../js/biomes.js';
import { MIN_COPY_SECONDS, ReactionSum } from '../js/cell.js';
import { fermenter, proposeEnzyme, richWater, webSeed } from './fixtures/cells.mjs';
import { CHEM, IX, HOLDS, RX } from '../js/chem.js';
import { MIX, NA, GEO } from '../js/climate.js';
import { geology } from '../js/geology.js';
import { System } from '../js/bulk.js';

function close(actual, expected, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), actual + ' vs ' + expected);
}

test('the marine surface and deep sea hold one ocean, with inland water counted separately', () => {
  const p = planet();
  const surface = Object.entries(p.cover).reduce((a, [k, area]) =>
    a + (WATERS[k].marine && !LAYERS.includes(k) ? area * p.water[k].depth : 0), 0);
  const deep = LAYERS.reduce((sum,k) => sum + p.volume(k), 0);
  const volume = OCEAN.area * OCEAN.mixedMetres;
  close(surface, 1);
  close(INLAND_M3, (3600 + 50 + 50) * 1e6 * OCEAN.mixedMetres);
  close(p.waterMol * 0.01801528 / 1000, OCEAN.m3 + INLAND_M3);
  close((surface + deep) * volume, 1.335e18);
  close(MIX(IX.o2) * 0.15 * NA, 3.717e19);
  const oceanO2 = solubility(IX.o2, 25) * 0.15 * (surface + deep) / AIR * MIX(IX.o2) * NA;
  close(oceanO2, 0.21 * 1e5 / (8.314462618 * 298.15) * 0.0318 * OCEAN.m3);
  close(IRON.volc * 4 * MIX(IX.fe2) * NA / (GEO.myr * 1e6), 3e13 * 0.080);
});

test('map seeds and home regions determine where to swim, independently of planetary area', () => {
  const a = new World('first', 'soda'), b = new World('second', 'open');
  assert.equal(a.land.site(0, 0).b.id, 'soda');
  assert.equal(b.land.site(0, 0).b.id, 'open');
  assert.deepEqual(a.planet.cover, b.planet.cover);
  assert.deepEqual(Object.keys(WATERS).sort(), BIOMES.map(b => b.id).sort());
  assert.ok(a.planet.cover.open > 0.8);
  for (const biome of BIOMES) assert.ok(a.planet.cover[biome.id] > 0);
  // Only the map's footprint matters here. No need to simulate a generation.
  a.populate(0, null, true);
  assert.ok(a.share.soda > 0.5);
  assert.ok(a.planet.cover.soda < 0.0001);
});

test('inland waters exchange gases with air without importing dissolved ocean iron', () => {
  const p = planet(), i = IX.fe2;
  const transport = p.flows.filter(t => t.batch);
  const system = new PlanetSystem(p, transport);
  for (const w of Object.values(p.water)) w.c[i] = 0;
  p.sea.c[i] = 1;
  p.air.c[IX.o2] = 0.15;
  system.step(0.5);
  assert.ok(!system.skipped && p.water.open.c[i] > 0);
  for (const k of ['soda', 'spring', 'acid']) {
    assert.equal(p.water[k].c[i], 0);
    assert.ok(p.water[k].c[IX.o2] > 0);
    assert.ok(!transport.some(t => t.a === p.water[k] && t.b === p.sea));
  }
  for (const k of ['alkaline', 'smoker', 'seep']) {
    assert.ok(p.water[k].c[i] > 0);
    const air = transport.find(t => t.a === p.water[k] && t.b === p.air);
    assert.equal(air, undefined);
  }
});

test('both vent types share a single plume entrainment budget', () => {
  const p = planet(), i = IX.fe2;
  p.sea.c[i] = 1;
  let flux = 0;
  for (const k of ['alkaline', 'smoker']) {
    const w = p.water[k], flow = p.flows.find(t => t.a === w && t.b === p.sea);
    w.c[i] = 0;
    flux += flow.pace(i) * flow.share * OCEAN.area * OCEAN.mixedMetres / (GEO.myr * 1e6);
  }
  close(flux, 100 * VENT_FLOW / 1000);
});

test('scale changes how many cells a patch represents without resizing the ocean or changing time', () => {
  const p = planet(), start = IRON.start, scale = LIFE.scale;
  try {
    IRON.start /= 2;
    LIFE.scale *= 3;
    const q = planet();
    close(q.sea.depth, p.sea.depth);
    close(q.air.depth, p.air.depth);
    close(q.red, p.red / 2);
    close(q.squaresPerPopulation, p.squaresPerPopulation / 3);
    close(q.squaresPerFlux, p.squaresPerFlux / 3);
    close(q.lives.open.oneCell, p.lives.open.oneCell / 3);
    close(q.biologyMultiplier, 3 * p.biologyMultiplier);
    close(q.turnover, p.turnover);
  } finally { IRON.start = start; LIFE.scale = scale; }
});

test('fast transport conserves oxygen across the atmosphere and all ocean layers', () => {
  const p = planet(), i = IX.o2;
  close(RENEWAL * GEO.myr * 1e6, 12.5);
  close(GEO.myr * 1e6 * 365.25 / KX, 50 / 4.2);
  const inventory = () => p.air.depth * p.air.c[i] +
    Object.entries(p.cover).reduce((a, [k, area]) => a + area * p.water[k].amount(i), 0);
  const transports = p.flows.filter(t => t.batch);
  assert.ok(transports.every(t => t.a !== p.sea));
  const system = new PlanetSystem(p, transports);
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
    body[i] = 0.01 * p.squaresPerPopulation;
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

test('metabolism and the stock returned on extinction use the same multiplier', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const mass = new Float64Array(c.length), sum = new ReactionSum();
  mass[IX.glc] = 2;
  sum.run(RX['co2+h2o>glc+o2'], 1 / 6);
  const q = sum.exchange(1, 0, mass, 0);
  c[IX.co2] = 0.1;
  const s = { pop: 2, capacity: 2, dying: 0.1, ex: { live: true, q, c } };
  p.living = () => [s];
  const measure = scale => {
    p.clearReleases();
    p.lifeScale = scale;
    s.pop = 2;
    s.mass = mass.map(n => n * s.pop);
    const f = new Float64Array(c.length);
    life.flow((_, i, v) => { f[i] += v; });
    life.record(null, 0.25);
    life.record(null, 0.25, true);
    assert.equal(life.dead[IX.glc], 0);
    life.commit();
    return { f, glc: life.dead[IX.glc] };
  };
  const a = measure(1), b = measure(10);
  assert.ok(a.f[IX.o2] > 0 && a.f[IX.co2] < 0 && a.f[IX.glc] > 0 && a.glc > 0);
  for (const i of [IX.o2, IX.co2, IX.glc]) close(b.f[i], 10 * a.f[i]);
  close(b.glc, 10 * a.glc);
});

test('the default clock allows two full-speed copies per day at the physical body quota', () => {
  const p = planet();
  const days = GEO.myr * 1e6 * 365.25;
  close(p.turnover / MIN_COPY_SECONDS, 2 * days);
  close(p.squaresPerPopulation / p.squaresPerFlux, p.turnover);
});

test('loading a slow-clock save restores physical time without paying for the same cells twice', () => {
  const a = planet(), b = planet();
  const save = a.save();
  // Old builds changed the clock with --scale, leaving the inventory fixed.
  save.lifeScale = 178;
  save.turnover = save.lifeScale / save.stock;
  delete save.stock;
  b.load(save);
  const mass = new Float64Array(b.water.open.c.length);
  mass[IX.nuc] = 17;
  const s = { mass, home: { k: 'open' }, pop: 4 };
  b.everyone = () => [s];
  const before = b.water.open.c.slice();
  b.restoreBiomass(save.turnover);
  close(b.lifeScale, LIFE.scale);
  assert.equal(s.mass, mass);
  assert.deepEqual(b.water.open.c, before);
});

test('old explicit stock wins over an obsolete clock override', () => {
  const a = planet(), b = planet(), save = a.save();
  save.lifeScale /= 100;
  save.turnover /= 100;
  b.load(save);
  close(b.stock, a.stock);
  close(b.turnover, a.turnover);
  close(b.lifeScale, a.lifeScale);
});

test('save and restore the population multiplier, including old saves', () => {
  const a = planet(), b = planet();
  a.lifeScale = 10;
  const save = a.save();
  b.load(save);
  assert.equal(b.lifeScale, 10);
  close(b.turnover, a.turnover);
  close(b.stock, a.stock);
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
  close(p.squaresPerPopulation / p.squaresPerFlux, p.turnover);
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

test('short-lived copies return all fixed carbon to the water', () => {
  const p = planet(), life = p.lives.open, pool = life.pool;
  p.lifeScale = 350000;
  const body = new Float64Array(pool.c.length), sum = new ReactionSum();
  body[IX.glc] = body[IX.fe2] = 1;
  sum.run(RX['co2+h2o>glc+o2'], 1);
  const q = sum.exchange(1, 1, body, 0);
  pool.c.fill(1);
  const s = { pop: 2, capacity: 2, mass: body.map(v => v * 2), dying: 0, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const f = new Float64Array(pool.c.length);
  life.flow(() => {}); // unaccepted trial
  for (const more of [false, true]) {
    life.flow((_, i, v) => { f[i] += 0.25 * v * HOLDS[i] * p.squaresPerFlux; });
    life.record(null, 0.25, more);
  }
  assert.equal(p.crustMol.organic, 0);
  life.commit();
  close(s.pop, 2);
  close(s.mass[IX.glc], 2);
  close(s.mass[IX.fe2], 2);
  close(f[IX.o2], 6);
  close(f[IX.co2], -6);
  close(life.water * p.squaresPerFlux, -6);
  close(f[IX.fe2], 0);
  assert.equal(p.crustMol.organic, 0);
  close(6 * f[IX.glc], -f[IX.co2]);
  const recycled = life.dead[IX.glc] * HOLDS[IX.glc] * p.squaresPerFlux;
  close(recycled, 1);
  life.commit(); // No new accepted steps, hence no more debris.
  close(life.dead[IX.glc] * HOLDS[IX.glc] * p.squaresPerFlux, recycled);
  p.clearReleases();
  assert.equal(life.dead[IX.glc], 0);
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

test('gross production replaces standing biomass once across accepted substeps', () => {
  const p = planet(), life = p.lives.open, pool = life.pool;
  const body = new Float64Array(pool.c.length), mass = body.slice();
  body[IX.fe2] = 3;
  mass[IX.fe2] = 2;
  mass[IX.glc] = 4;
  pool.c.fill(1);
  const q = new ReactionSum().exchange(1, 3 / p.turnover, body, 0);
  const s = { pop: 2, mass, dying: 3 / p.turnover, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const flux = body.map(() => 0);
  const h = 0.25;
  for (const more of [false, true]) {
    life.flow(() => {}, false, undefined, h); // rejected trial
    life.flow((_, i, v) => { flux[i] += h * v * HOLDS[i] * p.squaresPerPopulation; }, false, undefined, h);
    life.record(null, h, more);
  }
  assert.equal(s.mass[IX.glc], 4);
  life.commit();
  close(s.pop, 2);
  close(s.mass[IX.fe2], s.pop * 3);
  close(s.mass[IX.fe2] + flux[IX.fe2], 2);
  assert.equal(s.mass[IX.glc], 0);
  close(flux[IX.glc], 4);
  assert.equal(p.crustMol.organic, 0);
});

test('a mutation uses parental metabolism until production replaces the last old cell', () => {
  const w = new World('turnover', 'open'), p = w.planet, life = p.lives.open;
  const s = fermenter(w, 'open');
  w.expect = richWater;
  life.pool.c.fill(1);
  p.freshen(s);
  const { g, pop } = s, at = w.expect(s.home.x, s.home.y);
  const water = life.pool.c.slice(), mass = s.mass.slice();
  w.rng = proposeEnzyme('glc+o2>co2+h2o');
  assert.ok(w.mutate(s, at, 1, candidate => candidate.items.length, 1));
  p.freshen(s);
  assert.deepEqual(s.mass, mass);
  assert.deepEqual(life.pool.c, water);
  assert.equal(s.ex.active, g);
  assert.notEqual(s.g, g);
  p.living = () => [s];
  life.pool.c.fill(1);
  s.capacity = pop;
  const body = s.ex.q.body;
  const advance = rate => {
    s.ex.q = new ReactionSum().exchange(1, rate, body, 0);
    s.ex.c = life.pool.c.slice();
    life.record(null, 1);
    life.commit();
  };
  advance(0);
  assert.deepEqual(s.mass, mass);
  assert.equal(s.ex.active, g);
  advance(0.25 / p.turnover);
  close(s.replacing.left * s.pop, 0.75 * pop);
  assert.equal(s.ex.active, g);
  close(s.mass[IX.aa], mass[IX.aa] * 0.75 + (s.pop - 0.75 * pop) * body[IX.aa]);
  advance(1 / p.turnover);
  assert.equal(s.replacing, null);
  assert.equal(s.ex.active, s.g);
  close(s.mass[IX.aa], s.pop * body[IX.aa]);
});

test('a pending phenotype survives save and load without enabling its machinery', () => {
  const saved = new Game({ seed: 'test', name: 'test', webSeed }).save();
  const game = Game.load({ ...saved, phase: 'editor', mp: 4 });
  const before = game.sp.g.extra;
  assert.ok(game.setExtra(before + 1));
  game.closeEditor();
  game.world.planet.freshen(game.sp);
  const loaded = Game.load(JSON.parse(JSON.stringify(game.save())));
  assert.equal(loaded.sp.g.extra, before + 1);
  assert.equal(loaded.sp.ex.active.extra, before);
  assert.deepEqual(loaded.sp.mass, game.sp.mass);
  assert.deepEqual(loaded.sp.replacing.recipe, game.sp.replacing.recipe);
  assert.deepEqual(loaded.sp.ex.q.body, game.sp.ex.q.body);
  assert.equal(loaded.sp.replacing.left, 1);
});

test('production, turnover and death conserve each element across biomass and water', () => {
  const p = planet(), life = p.lives.open;
  p.lifeScale = 350000;
  life.pool.c.fill(1);
  const body = new Float64Array(life.pool.c.length), sum = new ReactionSum();
  body[IX.glc] = 1;
  body[IX.aa] = 3;
  body[IX.nuc] = 2;
  body[IX.fa] = 1;
  body[IX.fe2] = 0.25;
  sum.run(RX['co2+h2o>glc+o2'], 1 / p.turnover);
  sum.run(RX['ace>ch4+co2'], 1 / p.turnover, 4);
  const q = sum.exchange(1, 1 / p.turnover, body, 1 / p.turnover, 0, 3);
  const initial = body.map(n => 2 * n);
  initial[IX.aa] += 1;
  initial[IX.fe3] = 1;
  const s = { pop: 2, mass: initial.slice(), dying: 0.2 / p.turnover, ex: { q, c: life.pool.c.slice() } };
  p.living = () => [s];
  const change = new Float64Array(CHEM.length);
  for (const more of [false, true]) {
    const h = 0.25;
    life.flow((_, i, v) => { change[i] += h * v * HOLDS[i] * p.squaresPerPopulation; }, false, undefined, h);
    life.record(null, h, more);
  }
  life.commit();
  change[IX.h2o] += life.water * p.squaresPerPopulation;
  for (let i = 0; i < body.length; i++) change[i] += s.mass[i] - initial[i];
  for (const element of ['C', 'H', 'O', 'N', 'P', 'Fe', 'S']) {
    const residual = change.reduce((r, v, i) => r + v * (CHEM[i].a[element] || 0), 0);
    assert.ok(Math.abs(residual) < 1e-11, element + ' residual ' + residual);
  }
  assert.equal(p.crustMol.organic, 0);
});

test('ordinary saves preserve fractional populations, body inventory and trace solutes', () => {
  const game = new Game({ seed: 'inventory', name: 'inventory', webSeed });
  game.sp.pop /= 7;
  game.sp.mass = game.sp.mass.map(n => n / 7);
  const k = game.sp.home.k;
  game.world.land.chem[k][IX.nuc] = 1.23e-23;
  const loaded = Game.load(JSON.parse(JSON.stringify(game.save())));
  assert.equal(loaded.sp.pop, game.sp.pop);
  assert.deepEqual(loaded.sp.mass, game.sp.mass);
  assert.equal(loaded.world.land.chem[k][IX.nuc], 1.23e-23);
});

test('a reload uses the saved local carbon, atmosphere and ice for pH and weathering', () => {
  const game = new Game({ seed: 'carbonate', name: 'carbonate', webSeed });
  const p = game.world.planet, c = p.climate;
  const before = c.at.open.dpH;
  p.water.open.c[IX.co2] /= 2;
  p.air.c[IX.co2] *= 0.75;
  p.carbon();
  close(c.at.open.dpH - before, Math.log10(2));
  const other = Game.load(JSON.parse(JSON.stringify(game.save()))).world.planet;
  assert.equal(other.acidity(), p.acidity());
  assert.deepEqual(other.climate.at, c.at);
  const rates = q => q.bulk.procs.filter(t => t.annual).map(t => t.annual());
  assert.deepEqual(rates(other), rates(p));
});

test('one cell per nL at the reference nucleotide quota sequesters 34.8 nM P', () => {
  const p = planet(), pool = p.water.open, i = IX.nuc;
  const body = new Float64Array(pool.c.length);
  p.lifeScale /= p.biologyMultiplier; // full coverage at the reference quota
  body[i] = 3.48;
  pool.c[i] = 0.001; // Enough nucleotide P to fund all test cells.
  const before = pool.c[i], n = p.world.F[0].length;
  const s = { pop: n, home: { k: 'open' }, ex: { q: { body } } };
  p.found(s);
  assert.equal(s.pop, n);
  const mol = (before - pool.c[i]) * pool.holds(i) * HOLDS[i] * NA * MIX(IX.o2) / (AIR * HOLDS[IX.o2]);
  close(mol * 1e6 / (OCEAN.area * OCEAN.mixedMetres), 34.8, 1e-8);
  assert.throws(() => { p.lifeScale *= 2; }, /before funding/);
  p.lose(s);
  close(pool.c[i], before);
});

test('only exposed waters trade gases with air and every layer starts with its own dissolved carbon', () => {
  for (const era of ['hadean', 'archean', 'oxic']) {
    const p = planet(era);
    const i = IX.co2, deep = p.carbonate(p.air.c[i]);
    for (const b of BIOMES) {
      const k = b.id, { marine, sky } = WATERS[k], at = p.climate.at[k];
      const T = Math.max(-1.8, b.T + at.dT);
      for (const i of [IX.o2, IX.h2, IX.h2s, IX.ch4, IX.n2, IX.n2o]) {
        const gas = i === IX.o2 ? p.sky().o2 : p.air.c[i];
        const equilibrium = solubility(i, T) * ions(i, b.pH + at.dpH) * gas;
        close(p.water[k].c[i], marine && sky ? equilibrium : LAYERS.includes(k) ? p.sea.c[i] : p.land.from[k][i] / at.liquid);
      }
      close(p.water[k].c[i], deep);
      close(at.dpH, p.climate.dpH * geology.climate.habitats[k].pH);
    }
    assert.equal(p.sea.c[IX.o2], 0);
  }
});

test('all marine layers inherit the phosphate scenario without loading deep water with surface food', () => {
  for (const era of ['hadean', 'archean', 'oxic']) {
    const p = planet(era), sea = p.sea.c;
    for (const i of [IX.glc, IX.aa, IX.nuc, IX.ace, IX.fa, IX.no2, IX.no3]) assert.equal(sea[i], 0);
    for (const [k, pool] of Object.entries(p.water)) if (WATERS[k].marine) {
      close(pool.c[IX.pho] * pool.liquid, sea[IX.pho]);
      if (LAYERS.includes(k)) {
        assert.deepEqual(pool.c, sea);
        continue;
      }
      const n = pool.c[IX.nh3] + pool.c[IX.no2] + pool.c[IX.no3];
      close(n * pool.liquid, p.air.c[IX.nh3] * p.even(IX.nh3));
      if (era !== 'oxic') assert.equal(pool.c[IX.no2] + pool.c[IX.no3], 0);
    }
    if (era === 'oxic') assert.ok(p.water.mat.c[IX.no3] > 0);
  }
});

test('a marine patch pays for wild founders from a finite initial inventory in cellular units', () => {
  const w = new World('marine-start', 'alkaline'), p = w.planet;
  p.begin('hadean');
  const k = 'alkaline', pool = p.water[k], opening = pool.c.slice();
  const roster = w.settlers(k, p.near[k]).list;
  for (const s of roster) {
    const requested = s.pop;
    p.freshen(s);
    assert.equal(s.pop, requested);
  }
  for (const i of [IX.glc, IX.aa, IX.nuc, IX.fa]) {
    const cells = roster.reduce((sum, s) => sum + s.mass[i], 0);
    const m = pool.holds(i) * HOLDS[i] * p.squaresPerPopulation;
    close(opening[i] * m, p.land.from[k][i] * pool.holds(i) * HOLDS[i] * w.F[0].length);
    close(pool.c[i] * m + cells, opening[i] * m);
    assert.ok(cells > 0 && pool.c[i] > 0);
  }
});
