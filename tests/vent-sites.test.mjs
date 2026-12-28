import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME, Land, CHUNK } from '../js/biomes.js';
import { biota, World, W, H, GS } from '../js/world.js';
import { fermenter } from './fixtures/cells.mjs';
import { ReactionSum, feedingSquares } from '../js/cell.js';

test('only exposed rock counts toward attachment, including overlapping chimney disks', () => {
  const land = new Land('shore');
  const disk = { r: 4, x: 12, y: 15 };
  land.rocks = () => ({ solids: [disk, { ...disk, r: 1 }] });
  const count = land.ventSites(BIOME.alkaline, CHUNK ** 2, GS);
  assert.ok(Math.abs(count * GS - 2 * Math.PI * disk.r) < 1e-9);
});

test('vent sites are reproducible across starting locations and scale with sampled area', () => {
  const a = new Land('shore', 'alkaline'), b = new Land('shore', 'smoker');
  const sites = a.ventSites(BIOME.smoker, W * H, GS);
  assert.equal(b.ventSites(BIOME.smoker, W * H * 2, GS), 2 * sites);
  const bare = { ...BIOME.smoker, vent: null };
  assert.ok(a.ventSites(bare, W * H, GS) < sites);
});

test('vent residents compete for wetted rock without changing the volume of the patch', () => {
  const w = new World('shore', 'alkaline'), p = w.planet, k = 'alkaline';
  const before = p.squaresPerPopulation;
  const s = fermenter(w, k);
  w.life.set(k, biota({ list: [s] }));
  p.freshen(s);
  s.ex.q = new ReactionSum().exchange(1, 0.1, s.ex.q.body, 0);
  p.deaths(0.5);
  const sites = p.sites(k);
  assert.ok(sites > 0 && sites < p.sites('mat'));
  assert.ok(Math.abs(s.capacity * feedingSquares(s.ex.ph) - sites) < 1e-9);
  assert.equal(p.squaresPerPopulation, before);
  w.rng = () => 0.8;
  w.immigrate = () => true;
  assert.ok(w.disperse(k, w.life.get(k), sites * 0.9, sites));
  assert.ok(!w.disperse(k, w.life.get(k), sites * 0.7, sites));
});

test('local plumes follow the camera without changing a remote assay', () => {
  const w = new World('vents', 'alkaline'), v = w.vents[0];
  const local = w.climate(v.x, v.y), before = w.expect(v.x, v.y);
  assert.ok(local.T > before.T);
  w.focus(v.x + 2000, v.y);
  assert.deepEqual(w.expect(v.x, v.y), before);
});
