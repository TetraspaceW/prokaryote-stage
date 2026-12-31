import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota, W, H, GS, GX, GY, swimmers } from '../js/world.js';
import { IX, HOLDS, NF, RX } from '../js/chem.js';
import { Game } from '../js/game.js';
import { WATERS } from '../js/hydrology.js';
import { ecology } from '../js/geology.js';
import { GEO } from '../js/climate.js';
import { CLUMPED, CLUMPS } from '../js/planet.js';
import { BARE_WALL, makePart } from '../js/parts.js';
import { neighbours } from '../js/web.js';
import { Rng } from '../js/util.js';
import { PATCHY } from '../js/virus.js';
import { newCell, live, express, BUILD, contents, ReactionSum, exchange } from '../js/cell.js';
import { enzymeGenome, fermenter, webSeed } from './fixtures/cells.mjs';

const dissolved = (w, i) => w.F[i].reduce((n, v) => n + v * HOLDS[i], 0);

test('sulfur mat outlets sample delivered sulfide and moving the window never refills them', () => {
  const w = new World('play3sulfur', 'mat', undefined, undefined, 'oxic'), p = w.planet;
  const i = IX.h2s, sources = w.rockSources.filter(s => s.i === i && s.f.a === p.water.mat);
  assert.equal(sources.length, 1);
  const { f } = sources[0];
  const visible = () => w.outlets.filter(o => o.site === 'mat' && w.inside(o.x, o.y));
  const positions = () => visible().map(({ x, y }) => [x, y]);
  const outlets = visible(), x = w.ox + W / 2, y = w.oy + H / 2;
  const original = positions();
  assert.ok(outlets.length);
  assert.ok(outlets.every(o => o.i === i && !w.solids.includes(o)));
  w.F[i].fill(0);
  f.moved[i] = 0;
  w.releaseRock();
  assert.equal(dissolved(w, i), 0);
  assert.ok(outlets.every(o => o.lastRelease === -Infinity));
  const delivery = f.a.depth / (p.squaresPerFlux * HOLDS[i] * GEO.myr * ecology.swimSecondsPerMyr);
  const stock = f.a.c[i];
  f.moved[i] = delivery;
  w.releaseRock();
  assert.ok(outlets.every(o => o.lastRelease === w.t));
  const expected = outlets.reduce((n, o) => n + o.area, 0) / (W * H);
  assert.ok(Math.abs(dissolved(w, i) - expected) < 1e-6 * expected);
  assert.equal(f.a.c[i], stock);
  assert.equal(f.moved[i], delivery);
  w.focus(x + 2 * W, y);
  w.focus(x, y);
  assert.deepEqual(positions(), original);
  assert.ok(visible().every(o => o.lastRelease === -Infinity));
  assert.deepEqual(w.F[i], w.B[i]);
});

test('the short survey selects the nearest site of each kind, including ties', () => {
  const { land, planet } = new World('hadean-01', 'shallows');
  assert.ok(land.sites.size < 33 * 33);
  const closest = {};
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
    const site = land.site(i, j), k = site.b.id, other = closest[k];
    if (!other || i * i + j * j < other.i ** 2 + other.j ** 2) closest[k] = site;
    if (i > -16) assert.notEqual(site.b, land.site(i - 1, j).b);
    if (j > -16) assert.notEqual(site.b, land.site(i, j - 1).b);
  }
  assert.deepEqual(planet.near, closest);
});

test('a spill in a corner diffuses across two edges and loses only the background mixing share', () => {
  const w = new World('diffusion', 'open');
  const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, x + ' vs ' + y);
  for (const [i, mobility, mixing] of [[IX.h2, 3, 0.035], [IX.fe2, 1, 0.02], [IX.glc, 1, 0.004]]) {
    w.B[i].fill(0);
    w.F[i].fill(0);
    w.add(i, w.ox, w.oy, HOLDS[i]);
    const h = 0.5, d = 0.16 * mobility * h, left = Math.exp(-mixing * h);
    w.mix(i, h);
    assert.ok(w.F[i].every(v => v >= 0));
    close(w.F[i][0], (1 - 2 * d) * left);
    close(w.F[i][1], d * left);
    close(w.F[i][GX], d * left);
    close(dissolved(w, i) / HOLDS[i], left);
  }
});

test('sliding the window preserves overlapping patches and fills only incoming strips', () => {
  const w = new World('slide', 'open'), i = IX.glc;
  const c = new Float64Array(NF).fill(0.5);
  w.land.water = (x, y) => ({ c, T: x, pH: y, light: 0, silt: 0 });
  for (const [dx, dy] of [[8, -8], [-8, 0], [0, 8], [-8, 8], [GX, GY]]) {
    for (let k = 0; k < GX * GY; k++) {
      w.F[i][k] = k + 1;
      w.B[i][k] = k + 2;
    }
    w.ox += GS * dx;
    w.oy += GS * dy;
    w.slide(dx, dy);
    for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
      const k = y * GX + x, old = (y + dy) * GX + x + dx;
      const kept = x + dx >= 0 && x + dx < GX && y + dy >= 0 && y + dy < GY;
      assert.equal(w.F[i][k], kept ? old + 1 : 0.5);
      assert.equal(w.B[i][k], kept ? old + 2 : 0.5);
    }
  }
  w.F[i][0] = 0.25;
  w.F[i][1] = 0.75;
  c[i] = 1;
  w.rewater();
  assert.equal(w.F[i][0], 0.75);
  assert.equal(w.F[i][1], 1.25);
});

test('equal concentrations give the same inventory and uptake across biomes', () => {
  const w = new World('volume', 'open'), g = enzymeGenome('glc>ch4+co2');
  const reference = { T: 26, pH: 7.6, light: 0.8, c: new Float64Array(NF).fill(0.125) };
  const draw = exchange(g, reference).draw;
  for (const [k, { x, y }] of Object.entries(w.planet.near)) {
    w.focus(x, y);
    const env = w.envAt(x, y);
    for (const i of [IX.aa, IX.o2, IX.h2]) {
      w.F[i].fill(0.125);
      const amount = HOLDS[i] * 0.125;
      assert.equal(env.avail(i), amount, k);
      env.give(i, -amount);
      assert.equal(env.avail(i), 0, k);
      w.add(i, x, y, amount);
      assert.equal(env.avail(i), amount, k);
    }
    const at = { ...w.expect(x, y), ...reference };
    assert.deepEqual(exchange(g, at).draw, draw, k);
  }
});

test('concentrated water keeps every compound through deposits and empty transfers', () => {
  const w = new World('concentrated', 'open'), x = w.ox + W / 2, y = w.oy + H / 2;
  const env = w.envAt(x, y);
  for (let i = 0; i < NF; i++) {
    const spot = { i, x, y, r: 2 }, unit = HOLDS[i];
    w.F[i].fill(0);
    w.add(i, x, y, 4 * unit);
    env.give(i, 0);
    w.pour(spot, 0);
    assert.equal(dissolved(w, i), 4 * unit);
    w.pour(spot, unit);
    env.give(i, unit);
    assert.ok(Math.abs(dissolved(w, i) / unit - 6) < 1e-6);
  }
});

test('a diagonal rod near an edge draws from the same squares whichever end leads', () => {
  const w = new World('diagonal', 'open'), i = IX.aa;
  const x = w.ox + 0.67 * GS, y = w.oy + 5.32 * GS;
  const c = { dir: 0.88, grow: 0.4, sp: { ph: { sh: { l: 9, r: 0.5 } } } };
  const field = w.F[i], forward = w.envAt(x, y, c);
  field.fill(0);
  forward.give(i, 12 * HOLDS[i]);
  const deposits = field.filter(v => v > 0), peak = Math.max(...deposits);
  assert.ok(deposits.length >= 4);
  assert.ok(Math.abs(dissolved(w, i) / HOLDS[i] - 12) < 1e-6);
  const expected = deposits.reduce((sum, v) => sum + v * v / peak, 0);
  c.dir += Math.PI;
  const reversed = w.envAt(x, y, c);
  assert.ok(Math.abs(forward.conc(i) - reversed.conc(i)) < 1e-12);
  assert.ok(Math.abs(reversed.avail(i) / HOLDS[i] - expected) < 1e-6);
  reversed.give(i, -reversed.avail(i));
  assert.ok(field.every(v => v >= 0));
  assert.ok(field.filter(v => v > 0).length < deposits.length);
  assert.ok(Math.abs(dissolved(w, i) / HOLDS[i] - (12 - expected)) < 1e-6);
});

test('one withdrawal debits the whole footprint or leaves it untouched', () => {
  const w = new World('footprint', 'open'), x = w.ox + W / 2, y = w.oy + H / 2;
  // A rod straddling a square boundary, with unequal coverage.
  const c = { dir: 0, grow: 0, sp: { ph: { sh: { l: 2, r: 0.5 } } } };
  const env = w.envAt(x, y, c), i = IX.o2;
  w.F[i].fill(0);
  env.give(i, 12);
  assert.ok(w.F[i].filter(v => v > 0).length > 1);
  const before = w.F[i].slice(), available = env.avail(i);
  for (const amount of [-available * 2, NaN, Infinity]) {
    assert.throws(() => env.give(i, amount), RangeError);
    assert.deepEqual(w.F[i], before);
  }
  env.give(i, -available);
  assert.ok(w.F[i].every(v => v >= 0));
  assert.ok(Math.abs(dissolved(w, i) + available - 12) < 1e-6);
});

test('initial debris accounts for the particulate share of each planetary water inventory', () => {
  const w = new World('inventory', 'spring');
  w.populate(0);
  for (const [k, pool] of Object.entries(w.planet.water)) {
    const stock = w.remains[k];
    const actual = [...stock.well, ...stock.flake].reduce((a, b) => a + b, 0);
    const squares = WATERS[k].marine ? w.planet.squaresPerPopulation : GX * GY;
    const expected = CLUMPED.reduce((a, i) =>
      a + (pool.amount(i) - pool.c[i] * pool.wetDepth) / pool.depth * HOLDS[i] * squares, 0);
    assert.ok(Math.abs(actual - expected) < 1e-8, k);
  }
});

test('a mixed patch samples the total census once and preserves local proportions', () => {
  const w = new World('sampling', 'open');
  const species = (k, pop) => ({ home: { k }, pop });
  const a = species('open', 1024), b = species('open', 3072), c = species('ice', 12);
  w.life.set('open', biota({ list: [a, b] }));
  w.life.set('ice', biota({ list: [c] }));
  w.share = { open: 0.75, ice: 0.25 };
  const total = 4096 * 0.75 + 12 * 0.25;
  const fraction = swimmers(total) / total;
  assert.equal(w.localCount(a), a.pop * 0.75 * fraction);
  assert.equal(w.localCount(b), 3 * w.localCount(a));
  assert.equal(w.localCount(c), 3 * fraction);
  assert.equal(w.sampleFraction('ice'), swimmers(12) / 12);
  assert.equal(w.sampleFraction('mud'), 1);
  a.pop = b.pop = c.pop = 0;
  assert.equal(w.sampleFraction(), 1);
  assert.equal(w.localCount(c), 0);
});

test('all biomes use the same smooth swimming density without changing their census', () => {
  const w = new World('sampling', 'alkaline');
  for (const x of [0, 1e-8, 1, 128, 300, 320, 30000, 1e12])
    assert.equal(swimmers(x), 300 * Math.asinh(x / 300));
  for (const k of Object.keys(WATERS)) {
    const a = fermenter(w, k, -1), b = fermenter(w, k, -2);
    w.life.set(k, biota({ list: [a, b] }));
    w.share = { [k]: 1 };
    w.gather();
    w.spotFor = () => [w.ox + 3, w.oy + 3];
    a.pop = 75; b.pop = 225;
    w.cells = [];
    w.settle();
    assert.equal(w.cells.length, Math.round(swimmers(300)));
    assert.equal(w.census()[a.id], Math.round(swimmers(300) / 4));
    a.pop *= 100; b.pop *= 100;
    const sample = w.localCount(a) + w.localCount(b);
    assert.ok(Math.abs(sample - swimmers(30000)) < 1e-10);
    assert.equal(a.pop + b.pop, 30000);
    assert.equal(w.sampleFraction(k), w.sampleFraction());
  }
});

test('rare species share rounding and both sides of a boundary share the opening refill', () => {
  const w = new World('sampling', 'open');
  w.share = { open: 0.5, ice: 0.5 };
  for (const [k, first] of [['open', 1], ['ice', 5]]) {
    const list = Array.from({ length: 4 }, (_, j) => ({ id: first + j, home: { k }, pop: 0.75 }));
    w.life.set(k, biota({ list }));
  }
  w.gather();
  w.addCell = sp => w.cells.push({ sp });
  w.settle();
  assert.equal(w.cells.length, 3);
  for (const s of w.species) s.pop = s.home.k === 'open' ? 300 : 100;
  w.completeOpening();
  assert.equal(w.cells.length, Math.round(swimmers(800)));
  const open = w.cells.filter(c => c.sp.home.k === 'open');
  assert.ok(Math.abs(open.length - 0.75 * swimmers(800)) < 1);
});

test('settlement, newly visible water and edge traffic draw the same local sample', () => {
  const w = new World('sampling', 'open');
  const a = fermenter(w, 'open', -1), b = fermenter(w, 'open', -2);
  const l = biota({ list: [a, b] });
  // Give each entry path the same half-sized sample, independent of the density curve.
  w.sampleFraction = () => 0.5;
  a.pop = 64; b.pop = 192;
  l.strains = [{ k: 'open', pop: 640 }];
  const dispersed = l.strains[0].pop * PATCHY * 0.5;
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
  assert.ok(Math.abs(w.virions.length - dispersed) < 1); // stochastic rounding
  w.cells = []; w.virions = [];
  w.furnish([w.ox, w.oy, W / 4, H]);
  assert.deepEqual(w.census(), { [a.id]: 8, [b.id]: 24 });
  assert.ok(Math.abs(w.virions.length - dispersed / 4) < 1);
  for (const c of w.cells) c.x = w.ox - 4;
  w.trade(); w.cull();
  assert.deepEqual(w.census(), { [a.id]: 32, [b.id]: 96 });
  assert.deepEqual(l.did.get(a), observations);
  assert.deepEqual([a.pop, b.pop, l.strains[0].pop], [64, 192, 640]);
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
  assert.ok(arrivals > 0 && arrivals < s.pop);
  assert.equal(arrivals, Math.round(w.localCount(s)));
  const sample = w.clumps(0, 0);
  for (const kind of ['well', 'flake']) {
    const sum = a => a.reduce((x, y) => x + y, 0);
    assert.ok(sum(sample[kind]) > 0);
    assert.ok(Math.abs(sum(sample[kind]) / sum(full[kind]) - w.sampleFraction()) < 1e-15);
  }
  assert.equal(d[IX.glc], 1 / (GX * GY));
  assert.equal(s.pop, GX * GY);
});

test('local patches sample cell activity once, regardless of the planetary multiplier', () => {
  const w = new World('units', 'alkaline'), p = w.planet;
  const body = new Float64Array(NF);
  body[IX.aa] = 10;
  body[IX.fa] = 2;
  for (const scale of [1, 150, 350000]) {
    p.lifeScale = scale;
    p.dead.alkaline.fill(0);
    p.recordDebris('alkaline', body, 2 * p.turnover);
    for (const i of [IX.glc, IX.fa, IX.ace]) p.excreted.alkaline[i] = 5 / (p.squaresPerFlux * HOLDS[i]);
    const releases = p.excreted.alkaline.slice(), stock = w.arrivals('alkaline');
    // The test supplies one planetary second of releases. Sample that
    // activity at the cell's rate for all the swim time it represents.
    const patch = (1 - 1 / CLUMPS) * GEO.myr * ecology.swimSecondsPerMyr;
    const expected = { well: [5, 10, 0, 7, 5], flake: [10, 0, 2, 0] };
    for (const [kind, amounts] of Object.entries(expected)) amounts.forEach((amount, i) =>
      assert.ok(Math.abs(stock[kind][i] - amount * patch) < 1e-10));
    assert.deepEqual(p.excreted.alkaline, releases);
  }
});

test('new water remembers recent debris even when the dissolved pool is empty', () => {
  const w = new World('turnover', 'open'), p = w.planet, i = IX.aa;
  w.land.regionAt = () => ({ b: { id: 'open' } });
  for (const c of Object.values(w.land.chem)) for (const j of CLUMPED) c[j] = 0;
  w.populate(0);
  w.F[i].fill(0);
  assert.equal(w.wells.length + w.flakes.length, 0);
  // An accepted release, with all its dissolved material already scavenged.
  p.dead.open[i] = 1200 / (p.squaresPerFlux * HOLDS[i]);
  // The biome blend can give this window less than a full patch.
  // Fresh debris uses that window's sample. Re-entry uses a full patch.
  const particulate = 1200 * (1 - 1 / CLUMPS) * GEO.myr * ecology.swimSecondsPerMyr;
  const aminoAcids = debris => debris.flake[0] + debris.well[CLUMPED.indexOf(i)];
  const fresh = w.clumps(0, 0);
  assert.ok(Math.abs(aminoAcids(fresh) - particulate * w.sampleFraction()) < 1e-10);
  assert.equal(aminoAcids(w.clumps(0, 0, true)), 0);
  w.recycle(0.5);
  const stored = w.clumps(0, 0, true);
  assert.ok(Math.abs(aminoAcids(stored) - particulate * w.sampleFraction('open')) < 1e-10);
  const protein = stored.flake[0];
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
  const w = new World('race', 'open'), i = IX.aa;
  const p = w.player = newCell(fermenter(w, 'open'), 0, 0, w.rng);
  w.land.regionAt = () => ({ b: { id: 'open' } });
  w.F[i].fill(0);
  w.wells.length = w.flakes.length = 0;
  w.planet.dead.open[i] = 1000 / (w.planet.squaresPerFlux * HOLDS[i]);
  w.scatterFood(w.window(), false);
  const well = w.wells.find(a => a.i === i);
  assert.ok(well);
  const stored = () => w.wells.reduce((total, a) => total + a.left, 0);
  const initial = stored();
  w.upwell(0.2);
  const released = initial - stored();
  assert.ok(released > 0);
  p.x = well.x; p.y = well.y;
  // Overlapping releases can exceed the display range. They still
  // belong to the patch, even when a cell starts feeding.
  w.add(i, p.x, p.y, 12);
  w.pour({ i, x: p.x, y: p.y, r: 3 }, 24);
  const competitor = newCell(p.sp, p.x, p.y, w.rng);
  competitor.dir = p.dir;
  const before = dissolved(w, i);
  assert.ok(Math.abs(before - 36 - released) < 1e-5);
  for (const cell of [competitor, p]) {
    cell.st[i] = 0;
    live(cell, w.envAt(cell.x, cell.y, cell), 0.1, { growth: 0 });
  }
  assert.ok(competitor.st[i] > p.st[i] && p.st[i] > 0);
  assert.ok(Math.abs(before - dissolved(w, i) - p.st[i] - competitor.st[i]) < 1e-5);
});

test('the first grid reflects funded founders and map comparisons survive an editor save', () => {
  const game = new Game({ seed: 'water', start: 'heterotroph', name: 'test', webSeed });
  const w = game.world, firstRow = () => w.B.map(grid => grid.slice(0, GX));
  const before = firstRow();
  w.rest(0);
  assert.deepEqual(firstRow(), before);

  const save = { ...game.save(), phase: 'editor' }, oxygen = game.initialWater.open[IX.o2];
  delete save.parts; // Older saves kept only the parts placed on the cell.
  save.chem.open[IX.o2] += 0.1;
  const restored = Game.load(save);
  assert.equal(restored.initialWater.open[IX.o2], oxygen);
  assert.equal(restored.world.land.chem.open[IX.o2], save.chem.open[IX.o2]);
});

test('saves retain the recent debris stock independently of later play', () => {
  const game = new Game({ seed: 'stock', start: 'fermenter', name: 'test', webSeed });
  game.world.recycle(20);
  const saved = game.save();
  const loaded = Game.load(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(loaded.world.remains, game.world.remains);
  game.world.recycle(20);
  assert.deepEqual(loaded.world.remains, saved.remains);
  delete saved.remains;
  saved.chem.mud[IX.aa] = 0.01;
  assert.ok(Game.load(saved).world.remains.mud.flake[0] > 0);
});

test('an older vent save converts only the releases added after its initial stock', () => {
  const g = new Game({ seed: 'stock', start: 'acetogen', name: 'test', webSeed, bare: true }), w = g.world;
  // Keep the original stock intact before any withdrawals to fund the founders.
  w.populate(0, undefined, true);
  w.planet.t = 45;
  w.recycle(45);
  const saved = g.save(), local = w.remains.alkaline, stock = saved.remains.alkaline;
  saved.planet.lifeScale = 17; // throughput used by this old debris format
  saved.planet.turnover = saved.planet.lifeScale / saved.planet.stock;
  delete saved.localReleases;
  for (const kind of ['well', 'flake']) {
    for (let j = 0; j < stock[kind].length; j++) {
      // In this format an alkaline vent held half the current starting stock.
      stock[kind][j] = local[kind][j] / 2 + saved.planet.lifeScale * (j + 3);
    }
  }
  const result = Game.load(saved).world.remains.alkaline;
  for (const kind of ['well', 'flake']) local[kind].forEach((v, j) =>
    assert.ok(Math.abs(result[kind][j] - v / 2 - (j + 3)) < 1e-10));
});

test('missing copy progress on load cannot poison the next resource update', () => {
  const game = new Game({ seed: 'progress', start: 'acetogen', name: 'test', webSeed });
  const saved = game.save();
  delete saved.p.gFa;
  delete saved.p.gNuc;
  saved.p.gAA = 1;
  const w = Game.load(saved).world, p = w.player;
  assert.equal(p.gAA, 1);
  assert.equal(p.gFa, 0);
  assert.equal(p.gNuc, 0);
  w.step(1 / 60);
  assert.ok(Number.isFinite(p.grow));
  assert.ok(p.st.every(Number.isFinite));
});

test('resuming an edited protocell with a zero-duration frame keeps stores and rates finite', () => {
  const game = new Game({ seed: 'edited', webSeed, start: 'acetogen', name: 'test' });
  const ready = game.world.player;
  for (const b of BUILD) ready[b.g] = ready.sp.ph.cost[b.k];
  game.world.conj = { 1: 1, 2: 1 }; // extra points to buy both regression enzymes
  assert.ok(game.divide());
  // Supply the two enzymes from the original regression case, independent of web generation.
  const reactions = ['glc+no3>aa+co2+h2o', 'ace+so4>co2+h2o+h2s'];
  const tiles = neighbours(game.web, '0,0').filter(t => !game.web.unlocked[t.part.id]);
  for (const [i, rx] of reactions.entries()) {
    const tile = tiles[i], { id } = tile.part;
    tile.part = { ...makePart('enzyme', { ...game.sp.home, rx, ring: tile.ring }, Rng(rx)), id };
    assert.ok(game.unlock(id));
    assert.ok(game.place(tile.part, { s: i ? 0.8 : 0.3 }));
  }
  game.closeEditor();
  const saved = JSON.parse(JSON.stringify(game.save()));
  const w = Game.load(saved).world, p = w.player;
  assert.deepEqual(p.sp.g.items.slice(-2).map(it => it.p.rx), reactions);
  w.step(0);
  assert.deepEqual(Array.from(p.st), saved.p.st);
  for (let i = 0; i < 12; i++) w.step(1 / 60);
  for (const a of [p.st, p.net, p.came, p.went]) assert.ok(a.every(Number.isFinite));
  assert.ok(Number.isFinite(p.grow));
  for (const entry of p.run.enz) assert.ok(Number.isFinite(entry.made));
});

test('lysis splits structure but leaves stores dissolved, including partial copies', () => {
  const w = new World('fragments', 'open');
  const g = enzymeGenome('glc+o2>co2+h2o', { wall: { type: 'peptidoglycan', nm: 10 } });
  const cell = w.player = newCell({ g, ph: express(g) }, w.ox + W / 2, w.oy + H / 2, w.rng);
  for (const b of BUILD) {
    w.F[b.i].fill(0);
    cell.st[b.i] = 0.75;
    cell[b.g] = cell.sp.ph.cost[b.k] / 3;
  }
  const total = contents(cell);
  w.lyse(cell);
  w.lyse(cell); // A second death signal cannot pay out a second body.
  assert.equal(w.flakes.length, 4);
  const kinds = { aa: 'protein', glc: 'sugar', fa: 'membrane', nuc: 'dna' };
  for (const b of BUILD) {
    const f = w.flakes.find(f => f.k === kinds[b.k]);
    assert.ok(Math.abs(f.m - (total[b.i] - 0.75) / 2) < 1e-10);
    assert.ok(Math.abs(dissolved(w, b.i) + f.m - total[b.i]) < 1e-5);
  }
});

test('an interrupted engulf releases its prey, a finished one spends the body once', () => {
  for (const end of ['predator', 'prey', 'meal']) {
    const w = new World('engulf', 'open', 0, 0), large = fermenter(w, 'open'), small = fermenter(w, 'open', -2);
    large.g.items = Array.from({ length: 12 }, (_, i) => ({ ...large.g.items[0], s: i / 12 }));
    large.ph = express(large.g);
    const p = w.player = newCell(large, 0, 0, w.rng);
    w.buildHash();
    const q = newCell(small, 0.6, 0, w.rng);
    w.cells.push(q); // arrives between the previous frame and the button press
    for (const field of w.F) field.fill(0);
    const food = contents(q), before = p.st.slice();
    assert.equal(w.engulf(), 'ok');
    w.digest(p, 0.9);
    assert.equal(w.prey, q);
    if (end === 'predator') w.lyse(p);
    if (end === 'prey') w.lyse(q);
    w.digest(p, 1);
    assert.ok(!w.prey);
    if (end === 'predator') {
      assert.ok(!q.dead);
      q.x = w.ox - 20;
      w.cull();
      assert.ok(!w.cells.includes(q));
    } else {
      w.lyse(q);
      assert.equal(small.deaths, 1);
      assert.equal(w.eaten, end === 'meal' ? 1 : 0);
      if (end === 'prey') assert.deepEqual(p.st, before);
      else for (let i = 0; i < NF; i++)
        assert.ok(Math.abs(p.st[i] - before[i] + dissolved(w, i) - food[i]) < 1e-6);
    }
  }
});

test('each digestive puff dissolves all matching flakes it encounters into shared water', () => {
  const w = new World('enzymes', 'open'), x = w.ox + W / 2, y = w.oy + H / 2;
  w.flow = () => [0, 0];
  w.buildHash();
  for (const [agent, k, i] of [['lipase', 'membrane', IX.fa], ['nuclease', 'dna', IX.nuc],
    ['protease', 'protein', IX.aa], ['glycosidase', 'sugar', IX.glc]]) {
    const p = makePart('secretion', { agent, T: 25, pH: 7 }, w.rng);
    const g = { items: [{ p, s: 0 }], wall: BARE_WALL, extra: 0 };
    const owner = newCell({ g, ph: express(g) }, x, y, w.rng);
    w.F[i].fill(0);
    w.flakes.length = 0;
    w.puffs.length = 0;
    w.spawnFlake(x, y, k === 'protein' ? 'dna' : 'protein', 2);
    w.spawnFlake(x, y, k, 2);
    w.spawnFlake(x, y, k, 3);
    assert.ok(w.secrete(owner, 0));
    const before = owner.st[i];
    w.stepPuffs(0.01);
    assert.equal(owner.st[i], before);
    assert.equal(w.flakes[0].m, 2);
    assert.equal(w.flakes[1].m, 0);
    assert.equal(w.flakes[2].m, 0);
    w.spawnFlake(x, y, k, 1);
    w.spawnFlake(x + 20, y, k, 4);
    w.stepPuffs(0.01);
    assert.equal(w.flakes[3].m, 0);
    assert.equal(w.flakes[4].m, 4);
    assert.ok(Math.abs(dissolved(w, i) - 6) < 1e-6);
    const other = newCell(owner.sp, x, y, w.rng);
    other.st[i] = 0;
    live(other, w.envAt(x, y, other), 0.1, { growth: 0 });
    assert.ok(other.st[i] > 0);
    assert.ok(Math.abs(dissolved(w, i) + other.st[i] - 6) < 1e-6);
    if (agent === 'lipase' || agent === 'nuclease') assert.equal(w.bite(agent, {}), 0);
  }
});

test('overflow and drifting flakes retain their nutrients without an enzyme', () => {
  const w = new World('overflow', 'open'), x = w.ox + W / 2, y = w.oy + H / 2;
  w.preview = true;
  w.F[IX.fa].fill(0); w.B[IX.fa].fill(0);
  for (let n = 0; n < 300; n++) w.spawnFlake(x, y, 'membrane', 0.2);
  const full = w.flakes.length;
  assert.ok(full > 0 && full < 300);
  w.spawnFlake(x, y, 'dna', 1);
  assert.equal(w.flakes.length, full);
  assert.equal(w.flakes.filter(f => f.k === 'dna').reduce((sum, f) => sum + f.m, 0), 1);
  w.step(0.05);
  assert.equal(dissolved(w, IX.fa), 0);
  assert.ok(Math.abs(w.flakes.reduce((s, f) => s + f.m, 0) - 61) < 1e-8);
});

test('biological acetate exports make patch material only after commit, even without births', () => {
  const w = new World('exports', 'open'), p = w.planet, life = p.lives.open;
  const body = new Float64Array(NF), sum = new ReactionSum();
  sum.run(RX['glc>ace'], 1);
  life.pool.c.fill(1);
  const s = { pop: 1, mass: body, ex: { q: sum.exchange(1, 0, body, 0), c: life.pool.c.slice() } };
  p.living = () => [s];
  const [, , net] = [...life.going()][0];
  const expected = net[IX.ace] / (p.squaresPerFlux * HOLDS[IX.ace]);
  life.record(null, 0.5);
  life.record(null, 0.5, true);
  assert.equal(p.excreted.open[IX.ace], 0);
  life.commit();
  assert.ok(expected > 0);
  assert.ok(Math.abs(p.excreted.open[IX.ace] / expected - 1) < 1e-10);
  const fresh = w.arrivals('open');
  assert.ok(fresh.well.some(v => v > 0));
  assert.ok(fresh.flake.every(v => v === 0));
  p.clearReleases();
  assert.equal(p.excreted.open[IX.ace], 0);
});

test('old saves divide nucleotide patches and retain the total fatty acid inventory', () => {
  const saved = new Game({ seed: 'earlier', start: 'fermenter', name: 'test', webSeed }).save();
  delete saved.localReleases;
  // These saves predate the water column and its separate debris ledgers.
  delete saved.planet.column;
  delete saved.planet.pools;
  saved.remains = {};
  for (const k of Object.keys(saved.chem)) {
    saved.remains[k] = { well: [1, 2, 6], flake: [3, 4] };
    saved.chem[k][IX.fa] = 0.01;
  }
  const w = Game.load(saved).world, stock = w.remains.mud;
  for (const k of Object.keys(w.planet.water)) assert.ok(w.remains[k]);
  assert.deepEqual(stock.flake.slice(0, 2), [3, 4]);
  assert.equal(stock.well[2], 3);
  assert.equal(stock.flake[3], 3);
  assert.ok(stock.flake[2] > 0);
  assert.equal(stock.well[3], stock.flake[2]);
  assert.equal(stock.well[4], 0);
  assert.ok(Math.abs(w.land.chem.mud[IX.fa] * CLUMPS - 0.01) < 1e-8);
  const fromWater = (0.01 - w.land.chem.mud[IX.fa]) * HOLDS[IX.fa] * GX * GY;
  assert.ok(Math.abs(stock.well[3] + stock.flake[2] - fromWater) < 1e-6);
});

test('flakes drift and rotate in still water, with stronger kicks for smaller pieces', t => {
  const w = new World('brownian', 'open'), x = w.ox + W / 2, y = w.oy + H / 2;
  w.preview = true;
  w.flow = () => [0, 0];
  w.solidsNear = () => [];
  w.T = () => 25;
  for (const k of ['protein', 'sugar', 'membrane', 'dna']) w.spawnFlake(x, y, k, 4);
  w.spawnFlake(x, y, 'dna', 0.25);
  const angles = w.flakes.map(f => f.a);
  t.mock.method(Math, 'random', () => 0.75);
  w.step(0.02);
  for (const [i, f] of w.flakes.entries()) {
    assert.ok(f.x > x && f.y > y + 0.32 * 0.02);
    assert.ok(f.a > angles[i]);
  }
  const [large, small] = w.flakes.slice(-2);
  assert.ok(small.bx > large.bx && small.br > large.br);
  const speed = small.bx;
  Math.random.mock.mockImplementation(() => 0.5);
  w.step(0.02);
  assert.ok(small.bx > 0 && small.bx < speed);
});

test('vent settlement fills the aggregate wild deficit once, even on an opening reload', () => {
  const game = new Game({ start: 'acetogen', seed: 'play0', name: 'Test', webSeed });
  const w = Game.load(JSON.parse(JSON.stringify(game.save()))).world;
  const before = w.cells.slice(), wild = w.wild();
  assert.ok(w.planet.firstInterval && wild.length > 1);
  // A completed census may have a new dominant species. Existing
  // individuals of other species still occupy the shared sample.
  const kin = w.cells.filter(c => c.sp.kin);
  const count = before.length - kin.length;
  // The window already samples an established community. Increase the
  // physical population, since adding 50 to a compressed count may shrink it.
  const population = wild.reduce((n, s) => n + s.pop, 0);
  for (const s of wild) s.pop = 0;
  wild[0].pop = 2 * population;
  w.planet.work = () => {};
  w.planet.step = () => { w.planet.t += 0.25; };
  w.step(0.001);
  assert.equal(w.cells.length, before.length);
  w.step(0.001);
  const fresh = w.cells.filter(c => !before.includes(c));
  assert.equal(fresh.length, Math.round(w.localCount(wild[0])) - count);
  assert.ok(fresh.length > 0 && fresh.every(c => c.sp === wild[0]));
  assert.ok(fresh.every(c => Math.hypot(c.x - w.player.x, c.y - w.player.y) > 47));
  assert.ok(before.every(c => w.cells.includes(c)));
  wild[0].pop *= 2;
  w.step(0.001);
  assert.equal(w.cells.length, before.length + fresh.length);
});
