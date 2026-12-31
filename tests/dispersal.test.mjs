import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota } from '../js/world.js';
import { Rng } from '../js/util.js';
import { infects } from '../js/virus.js';
import { fermenter, richWater } from './fixtures/cells.mjs';

function setup(source = 'open', target = 'shallows') {
  const w = new World('disperse', 'open'), p = w.planet;
  const a = fermenter(w, source);
  w.life.set(source, biota({ list: [a] }));
  w.expect = richWater;
  p.water[source].c.fill(1);
  p.freshen(a);
  const habitat = biota();
  const resident = { pop: 1, name: 'resident', home: { k: target } };
  habitat.list.push(resident);
  w.life.set(target, habitat);
  w.newKind = () => assert.fail('immigration into occupied water needs a donor');
  w.rng = Object.assign(() => 0, Rng('immigrant'));
  return { w, p, a, habitat, resident, source, target };
}

for (const [from, to] of [['open','shallows'], ['open','sea'], ['sea','twilight']])
test('dispersal from ' + from + ' to ' + to + ' preserves cells and biomass across volumes', () => {
  const { w, p, a, habitat, resident, source, target } = setup(from, to);
  const n = a.pop, before = a.mass.slice();
  const b = w.disperse(target, habitat, w.F[0].length - 1);
  assert.ok(b && b.ex && b.pop > 0);
  assert.deepEqual(habitat.list, [resident, b]);
  assert.equal(resident.pop, 1);
  assert.ok(Math.abs((n - a.pop) * p.volume(source) - b.pop * p.volume(target)) < 1e-10);
  for (const [i, amount] of before.entries())
    assert.ok(Math.abs((amount - a.mass[i]) * p.volume(source) - b.mass[i] * p.volume(target)) < 1e-10);
  assert.ok(!w.disperse(target, habitat, w.F[0].length - 1));
  assert.equal(habitat.list.length, 2);
});

test('vacancies cannot recruit from isolated water or create a new producer', () => {
  const { w, a, habitat, target } = setup('spring');
  const n = a.pop;
  assert.ok(!w.disperse(target, habitat, w.F[0].length - 1));
  assert.equal(habitat.list.length, 1);
  assert.equal(a.pop, n);
});

test('a funded arrival shortens a long forecast without lengthening a pending retry', () => {
  for (const limit of [undefined, 0.5 / 64]) {
    const { w, p, habitat, target } = setup();
    p.t = 12;
    p.stepLimit = limit;
    assert.ok(w.disperse(target, habitat, w.F[0].length - 1));
    assert.equal(p.adaptiveStep(0.5), limit ?? 0.125);
  }
});

test('settlement skips occupied surfaces and isolated water', () => {
  const { w, p, a, habitat, resident, source, target } = setup('mat', 'mud');
  const spring = biota();
  spring.list.push({ pop: 1 });
  w.life.set('spring', spring);
  // Only visit the existing habitats during this check.
  p.near = Object.fromEntries([...w.life.keys()].map(k => [k, p.near[k]]));
  a.pop = resident.pop = w.F[0].length;
  w.share = { [target]: 1 };
  w.rng = () => assert.fail('no dispersal attempts expected');
  assert.ok(p.settle().next().done);
  assert.deepEqual(habitat.list, [resident]);
  assert.equal(w.life.get(source).list.length, 1);
});

test('currents reach the same residents on or off screen, sampling only local arrivals', () => {
  function arrivals(visible) {
    const { w, p, a, habitat, target } = setup();
    const site = p.near[target];
    p.near = w.sites = { [target]: site };
    w.share = visible ? { [target]: 1 } : {};
    const cells = [];
    w.addCell = s => cells.push(s);
    assert.equal(p.settle().next().done, false);
    const migrant = habitat.list[1];
    assert.ok(migrant.pop > 0);
    assert.equal(habitat.strains.length, 1);
    assert.ok(infects(habitat.strains[0].p, migrant.ex.active));
    assert.equal(cells.length, visible ? Math.round(w.localCount(migrant)) : 0);
    assert.ok(cells.every(s => s === migrant));
    return [a.pop, migrant.pop, migrant.mass, habitat.strains];
  }
  assert.deepEqual(arrivals(true), arrivals(false));
});

test('currents can carry migrants into dense plankton with depleted deep water', () => {
  const { w, p, habitat, resident, source, target } = setup();
  p.near = { [target]: p.near[target] };
  w.share = { [source]: 1 };
  resident.pop = 2 * w.F[0].length;
  p.sea.c.fill(0);
  assert.equal(p.settle().next().done, false);
  assert.equal(habitat.list.length, 2);
  assert.equal(resident.pop, 2 * w.F[0].length);
});
