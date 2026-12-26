import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF, CHEM } from '../js/chem.js';
import { exchange, express, BUILD } from '../js/cell.js';
import { Rng } from '../js/util.js';
import { newSpecies, appraise, mutate } from '../js/species.js';
import { World } from '../js/world.js';

const lipids = 'ace>co2+fa+h2o';

test('wild founders have an ordinary membrane synthesis enzyme, and start without oxygenic carbon fixation', () => {
  const w = new World('mineral-founder', 'open'), p = w.planet;
  p.begin('hadean');
  // Abundant food at the site must not subsidise the founding assay.
  const water = p.water.open.c;
  for (const { i } of BUILD) water[i] = 0.5;
  const initial = water.slice();
  const [first] = w.settlers('open', p.near.open).list;
  assert.deepEqual(water, initial);
  assert.equal(first.ph.enz.filter(e => e.rx.key === lipids).length, 1);
  assert.ok(!first.ph.makes.includes(IX.o2));
});

for (const [donor, T, pH, light] of [['h2', 45, 8.8, 0], ['h2s', 28, 7.6, 0.85], ['fe2', 28, 7.6, 0.85]]) {
  test('mineral growth with ' + donor + ' pays for membrane synthesis and conserves material', () => {
    const c = new Float64Array(NF);
    for (const key of ['co2', donor, 'nh3', 'pho', 'fe3']) c[IX[key]] = 0.5;
    const at = { c, T, pH, light, food: 1 };
    const s = newSpecies(Rng('founder' + donor), at, 0, { k: 'open' }, g => exchange(g, at).rate, true);
    const q = exchange(s.g, at);
    assert.ok(q.rate > 0 && q[IX.fa] >= -1e-12 && q.body[IX.fa] > 0);
    assert.ok(q[IX.co2] < 0 && q[IX[donor]] < 0);
    const deleted = { ...s.g, items: s.g.items.filter(it => it.p.rx !== lipids) };
    assert.ok(s.ph.cost.aa > express(deleted).cost.aa);
    const balance = {};
    for (const [i, compound] of CHEM.entries()) {
      const change = i === IX.h2o ? q.water : q[i] + q.rate * q.body[i];
      for (const [element, count] of Object.entries(compound.a))
        balance[element] = (balance[element] || 0) + change * count;
    }
    for (const total of Object.values(balance)) assert.ok(Math.abs(total) < 1e-10);
  });
}

test('a compatible donor substitution competes once, and must improve fitness', () => {
  const c = new Float64Array(NF);
  for (const key of ['co2', 'h2s', 'nh3', 'pho', 'fe3']) c[IX[key]] = 0.5;
  const at = { c, T: 28, pH: 7.6, light: 0.85, food: 1 };
  const s = newSpecies(Rng('founderh2s'), at, 0, {}, g => -appraise(g, at).t, true);
  const original = s.g, centre = original.items[0].p;
  assert.equal(centre.rx, 'co2+h2o+h2s>glc+so4');
  // Force a new enzyme proposal. The target is a compatible centre,
  // even though a random item could be a biosynthesis enzyme.
  const proposal = () => {
    const rng = Rng('donor');
    let n = 0;
    return Object.assign(() => n++ === 0 ? 0 : 0.9, rng, {
      weighted: items => items.includes('enzyme') ? 'enzyme' : items.find(r => r.key === 'co2+h2o>glc+o2'),
      pick: items => items.at(-1),
    });
  };
  assert.equal(mutate(s, proposal(), at, 0, () => 1, 1), null);
  assert.equal(s.g, original);
  c[IX.h2s] = 0;
  assert.ok(mutate(s, proposal(), at, 0, g => exchange(g, at).rate, 1));
  assert.equal(s.g.items.length, original.items.length);
  assert.equal(centre.rx, 'co2+h2o+h2s>glc+so4');
  assert.equal(s.g.items[0].p.rx, 'co2+h2o>glc+o2');
  assert.equal(s.g.items[0].p.rate, centre.rate);
  assert.ok(exchange(s.g, at)[IX.o2] > 0);
});
