import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME } from '../js/biomes.js';
import { BUILD, exchange } from '../js/cell.js';
import { IX, NF } from '../js/chem.js';
import { appraise } from '../js/species.js';
import { World, biota } from '../js/world.js';
import { fermenter, richWater } from './fixtures/cells.mjs';

function minerals(k, ...acceptors) {
  const { T, pH } = BIOME[k], c = new Float64Array(NF);
  for (const key of ['h2', 'co2', 'nh3', 'pho', ...acceptors]) c[IX[key]] = 0.5;
  return { T, pH, c, light: 0 };
}

for (const k of ['alkaline', 'smoker']) {
  test(k + ' founders can build a cell on hydrogen and minerals alone', () => {
    const w = new World('vents', k), p = w.planet;
    p.begin('hadean');
    const at = minerals(k);
    w.expect = () => ({ ...at, c: at.c.slice() });
    const before = p.water[k].c.slice();
    const [s] = w.settlers(k, p.near[k]).list;
    assert.deepEqual(p.water[k].c, before);
    const q = exchange(s.g, at);
    assert.ok(q.rate > 0 && q[IX.h2] < 0 && q[IX.co2] < 0 && q[IX.ch4] > 0);
    for (const { i } of BUILD) assert.ok(q.body[i] > 0 && q[i] >= -1e-12);
    for (const i of [IX.h2, IX.co2]) {
      const c = at.c.slice();
      c[i] = 0;
      assert.equal(exchange(s.g, { ...at, c }).rate, 0);
    }
  });
}

test('alternative hydrogen acceptors support distinct, self-feeding vent lineages', () => {
  const w = new World('vents', 'smoker'), p = w.planet;
  // Test competition in both waters. A sulfate reducer that feeds itself
  // in anoxia need not also tolerate a concentrated supply of oxygen.
  for (const oxic of [true, false]) {
    const at = minerals('smoker', 'so4', 'no3');
    if (oxic) at.c[IX.o2] = 0.5;
    w.expect = () => ({ ...at, c: at.c.slice() });
    const assays = w.settlers('smoker', p.near.smoker).list.map(s => exchange(s.g, at));
    for (const key of [oxic ? 'o2' : 'so4', 'no3']) {
      assert.ok(assays.some(q => q.rate > 0 && q[IX.h2] < 0 && q[IX.co2] < 0 && q[IX[key]] < 0), key);
    }
  }
});

test('a colonist that dies in the heat cannot displace a vent founder', () => {
  const w = new World('vent dispersal', 'open'), p = w.planet;
  const source = fermenter(w, 'open');
  w.life.set('open', biota({ list: [source] }));
  p.water.open.c.fill(1);
  w.expect = richWater;
  p.freshen(source);
  const before = source.mass.slice();
  const { T, pH, light } = BIOME.alkaline;
  const hot = { ...richWater(), T, pH, light };
  // Its settled plan and its forecast agree that the heat unfolds it.
  assert.ok(exchange(source.g, hot).died);
  assert.equal(appraise(source.g, hot).t, Infinity);
  w.expect = () => hot;
  assert.equal(w.colonise('alkaline', p.near.alkaline), null);
  assert.deepEqual(source.mass, before);
  w.expect = richWater;
  assert.ok(w.colonise('alkaline', p.near.alkaline)?.pop > 0);
});
