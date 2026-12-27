import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota, W, H, GX, GY } from '../js/world.js';
import { IX, HOLDS } from '../js/chem.js';
import { Game } from '../js/game.js';
import { CLUMPED, CLUMPS } from '../js/planet.js';
import { newCell, live } from '../js/cell.js';

test('sampling a dense biome preserves species ratios, area shares and sparse neighbours', () => {
  const w = new World('sampling', 'open');
  const species = (k, pop) => ({ home: { k }, pop });
  const a = species('open', 2688), b = species('open', 8064), c = species('ice', 12);
  w.life.set('open', biota({ list: [a, b] }));
  w.life.set('ice', biota({ list: [c] }));
  w.share = { open: 0.75, ice: 0.25 };
  assert.deepEqual([a, b, c].map(s => w.localCount(s)), [24, 72, 3]);
  assert.equal(w.presence(a), 0.75);
  assert.equal(w.sampleFraction('ice'), 1);
  assert.equal(w.sampleFraction('mud'), 1);
  b.pop = 12; a.pop = 8;
  assert.equal(w.localCount(a), 6);
});

test('settlement, newly visible water and edge traffic draw the same local sample', () => {
  const w = new World('sampling', 'open');
  const l = w.settlers('open', w.planet.near.open), [a, b] = l.list;
  l.list = [a, b];
  a.pop = 2688; b.pop = 8064;
  l.strains = [{ k: 'open', pop: 2688 }];
  w.share = { open: 1 };
  w.life.set('open', l);
  w.gather();
  w.peopled = true;
  // Make the entire window unobstructed open water.
  w.people = () => {};
  w.land.regionAt = () => ({ b: { id: 'open' } });
  w.spotFor = () => [w.ox + 3, w.oy + 3];
  w.opens = () => true;
  const observations = { t: 3, dead: 1, up: 2 };
  l.did.set(a, { ...observations });
  w.settle();
  assert.deepEqual(w.census(), { [a.id]: 32, [b.id]: 96 });
  assert.equal(w.virions.length, 32);
  w.cells = []; w.virions = [];
  w.furnish([w.ox, w.oy, W / 4, H]);
  assert.deepEqual(w.census(), { [a.id]: 8, [b.id]: 24 });
  assert.equal(w.virions.length, 8);
  for (const c of w.cells) c.x = w.ox - 4;
  w.trade(); w.cull();
  assert.deepEqual(w.census(), { [a.id]: 32, [b.id]: 96 });
  assert.deepEqual(l.did.get(a), observations);
  assert.deepEqual([a.pop, b.pop, l.strains[0].pop], [2688, 8064, 2688]);
});

test('immigration, wells and flakes share the cell sampling fraction without scaling planetary debris', () => {
  const w = new World('sampling', 'open'), l = biota();
  w.share = { open: 1 };
  w.sites = { open: w.planet.near.open };
  w.life.set('open', l);
  w.land.regionAt = () => ({ b: { id: 'open' } });
  const d = w.planet.dead.open;
  d[IX.glc] = 1 / (GX * GY);
  const full = w.clumps(0, 0);
  const s = { home: { k: 'open' }, pop: GX * GY };
  w.newKind = () => s;
  w.planet.freshen = () => {};
  let arrivals = 0;
  w.addCell = () => arrivals++;
  w.immigrate('open', l, true);
  assert.equal(arrivals, 128);
  const sample = w.clumps(0, 0);
  for (const kind of ['well', 'flake']) {
    const sum = a => a.reduce((x, y) => x + y, 0);
    assert.ok(sum(sample[kind]) > 0);
    assert.ok(Math.abs(sum(sample[kind]) / sum(full[kind]) - 128 / s.pop) < 1e-15);
  }
  assert.equal(d[IX.glc], 1 / (GX * GY));
  assert.equal(s.pop, GX * GY);
});

test('new water remembers recent debris even when the dissolved pool is empty', () => {
  const w = new World('turnover', 'open'), p = w.planet, i = IX.aa;
  w.land.regionAt = () => ({ b: { id: 'open' } });
  for (const c of Object.values(w.land.chem)) for (const j of CLUMPED) c[j] = 0;
  w.populate(0);
  w.F[i].fill(0);
  assert.equal(w.wells.length + w.flakes.length, 0);
  // An accepted release, with all its dissolved material already scavenged.
  p.dead.open[i] = 1200 / (GX * GY * HOLDS[i]);
  const fresh = w.clumps(0, 0);
  const protein = fresh.flake[0];
  assert.ok(Math.abs(2 * protein - 1200 * (1 - 1 / CLUMPS) * w.sampleFraction('open')) < 1e-10);
  w.recycle(0.5);
  assert.deepEqual(w.clumps(0, 0, true), fresh);
  p.dead.open.fill(0);
  w.wells.length = w.flakes.length = 0;
  w.recycle(0.5);
  assert.equal(w.wells.length + w.flakes.length, 0);
  assert.ok(w.clumps(0, 0, true).flake[0] < protein);
  w.furnish(w.window(), false);
  assert.ok(w.flakes.some(f => f.k === 'protein'));
  assert.ok(w.F[i].some(v => v > 0.06)); // above the water shader's background
  assert.equal(p.water.open.c[i], 0);
});

test('player and other cells can compete for the same finite amino acid patch', () => {
  const game = new Game({ seed: 'race', start: 'heterotroph', name: 'test' });
  const w = game.world, p = w.player, i = IX.aa;
  w.land.regionAt = () => ({ b: { id: 'open' } });
  w.F[i].fill(0);
  w.wells.length = w.flakes.length = 0;
  w.planet.dead.open[i] = 1000 / (GX * GY * HOLDS[i]);
  w.recycle(0.5);
  const well = w.wells.find(a => a.i === i);
  assert.ok(well);
  w.upwell(0.2);
  p.x = well.x; p.y = well.y;
  // Overlapping releases can exceed the display range. They still
  // belong to the patch, even when a cell starts feeding.
  w.add(i, p.x, p.y, 12);
  w.pour({ i, x: p.x, y: p.y, r: 3 }, 24);
  const competitor = newCell(p.sp, p.x, p.y, w.rng);
  competitor.dir = p.dir;
  const amount = () => w.F[i].reduce((n, v, j) => n + v * HOLDS[i] * w.Hg[j], 0);
  const before = amount();
  assert.ok(Math.abs(before - 36 - 4.4 * w.wells.length) < 1e-5);
  for (const cell of [competitor, p]) {
    cell.st[i] = 0;
    live(cell, w.envAt(cell.x, cell.y, cell), 0.1, { growth: 0 });
  }
  assert.ok(competitor.st[i] > p.st[i] && p.st[i] > 0);
  assert.ok(Math.abs(before - amount() - p.st[i] - competitor.st[i]) < 1e-5);
});

test('saves retain the recent debris stock independently of later play', () => {
  const game = new Game({ seed: 'stock', start: 'fermenter', name: 'test' });
  game.world.recycle(20);
  const saved = game.save();
  const loaded = Game.load(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(loaded.world.remains, game.world.remains);
  game.world.recycle(20);
  assert.deepEqual(loaded.world.remains, saved.remains);
  delete saved.remains;
  assert.ok(Game.load(saved).world.remains.mud.flake[0] > 0);
});

test('legacy debris stocks split DNA patches and retain total lipid concentration', () => {
  const saved = new Game({ seed: 'legacy', start: 'fermenter', name: 'test' }).save();
  for (const stock of Object.values(saved.remains)) {
    stock.flake.length = 2;
    stock.well.length = 3;
    stock.well[CLUMPED.indexOf(IX.nuc)] = 42;
  }
  saved.chem.mud[IX.fa] = 0.125;
  const w = Game.load(saved).world;
  const stock = w.remains.mud;
  assert.equal(stock.well[CLUMPED.indexOf(IX.nuc)], 21);
  assert.equal(stock.flake[3], 21);
  assert.equal(stock.well[CLUMPED.indexOf(IX.fa)], stock.flake[2]);
  assert.ok(stock.flake[2] > 0);
  assert.ok(Math.abs(w.land.chem.mud[IX.fa] * CLUMPS - 0.125) < 1e-6);
});
