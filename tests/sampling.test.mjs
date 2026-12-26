import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota, W, H, GX, GY } from '../js/world.js';
import { IX } from '../js/chem.js';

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
    assert.equal(sum(sample[kind]), sum(full[kind]) * 128 / s.pop);
  }
  assert.equal(d[IX.glc], 1 / (GX * GY));
  assert.equal(s.pop, GX * GY);
});
