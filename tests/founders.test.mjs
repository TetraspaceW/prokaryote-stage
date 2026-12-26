import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../js/util.js';
import { IX, NF } from '../js/chem.js';
import { BUILD, exchange } from '../js/cell.js';
import { appraise, newSpecies } from '../js/species.js';
import { World } from '../js/world.js';

for (const [donor, T, pH, light] of [['h2', 45, 8.8, 0], ['h2s', 28, 7.6, 0.85], ['fe2', 28, 7.6, 0.85]]) {
  test('a primary producer can make a whole cell from minerals using ' + donor, () => {
    const c = new Float64Array(NF);
    for (const key of ['co2', donor, 'nh3', 'pho', 'fe3']) c[IX[key]] = 0.5;
    const at = { c, T, pH, light, food: 1 };
    const { g } = newSpecies(Rng('founder' + donor), at, 0, {}, candidate => -appraise(candidate, at).t, true);
    assert.ok(Number.isFinite(appraise(g, at).t));
    const q = exchange(g, at);
    assert.ok(q.rate > 0);
    for (const { i } of BUILD) {
      assert.equal(c[i], 0);
      assert.ok(q.body[i] > 0);
      assert.ok(q[i] >= -1e-12);
    }
    for (const key of ['co2', donor, 'nh3', 'pho']) assert.ok(q[IX[key]] < 0);
    assert.equal(q[IX.o2], 0);
    c[IX[donor]] = 0;
    assert.equal(exchange(g, at).rate, 0);
  });
}

test('a biome selects its first wild founder without drawing from the initial organic pool', () => {
  const w = new World('founders', 'open');
  w.planet.begin('hadean');
  const before = w.land.chem.open.slice();
  const l = w.settlers('open', w.planet.near.open);
  assert.deepEqual(w.land.chem.open, before);
  const first = l.list[0].g.items.map(({ p }) => p.rx);
  assert.ok(first.includes('glc+nh3>aa+h2o'));
  assert.ok(first.includes('co2+glc+nh3+pho>h2o+nuc'));
  assert.ok(l.list.slice(1).every(s => s.g.items.length === 2));
});
