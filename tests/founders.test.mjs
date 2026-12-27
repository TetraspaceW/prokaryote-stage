import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../js/util.js';
import { IX, NF } from '../js/chem.js';
import { BUILD, exchange } from '../js/cell.js';
import { appraise, newSpecies, mutate, branch } from '../js/species.js';
import { World, biota } from '../js/world.js';

for (const [donor, T, pH, light] of [['h2', 45, 8.8, 0], ['h2s', 28, 7.6, 0.85], ['fe2', 28, 7.6, 0.85]]) {
  test('a primary producer can grow on minerals and fatty acids using ' + donor, () => {
    const c = new Float64Array(NF);
    for (const key of ['co2', donor, 'nh3', 'pho', 'fe3', 'fa']) c[IX[key]] = 0.5;
    const at = { c, T, pH, light, food: 1 };
    const { g } = newSpecies(Rng('founder' + donor), at, 0, {}, candidate => exchange(candidate, at).rate, true);
    assert.ok(Number.isFinite(appraise(g, at).t));
    const q = exchange(g, at);
    assert.ok(q.rate > 0);
    for (const { i } of BUILD) {
      assert.ok(q.body[i] > 0);
      if (i === IX.fa) { assert.ok(q[i] < 0); continue; }
      assert.equal(c[i], 0);
      assert.ok(q[i] >= -1e-12);
    }
    for (const key of ['co2', donor, 'nh3', 'pho']) assert.ok(q[IX[key]] < 0);
    assert.equal(q[IX.o2], 0);
    c[IX.fa] = 0;
    assert.equal(appraise(g, at).t, Infinity);
    assert.equal(exchange(g, at).rate, 0);
    c[IX.fa] = 0.5;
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

test('dispersal conserves area-weighted bodies and does not charge the destination twice', () => {
  const w = new World('disperse', 'open'), p = w.planet;
  const source = w.settlers('open', p.near.open);
  w.life.set('open', source);
  const [a] = source.list;
  source.list.length = 1;
  p.freshen(a);
  const before = a.mass.slice(), n = a.pop;
  const k = 'shallows', site = p.near[k];
  const water = p.water[k].c.slice();
  const at = w.expect(site.x, site.y);
  at.c.fill(1);
  w.expect = () => at;
  const target = biota();
  w.life.set(k, target);
  const receptor = a.g.items.find(i => i.p.rx).p;
  const phage = { p: { on: receptor.rx, fit: receptor.seed }, pop: 0.2 };
  const other = { p: { on: receptor.rx, fit: -1 }, pop: 4 };
  source.strains = [phage, other];
  const b = w.colonise(k, site);
  assert.equal(target.strains.length, 1);
  assert.equal(other.pop, 4);
  const [v] = target.strains;
  assert.equal(v.k, k);
  assert.equal(v.p, phage.p);
  assert.ok(v.pop > 0);
  assert.ok(Math.abs((0.2 - phage.pop) * p.cover.open - v.pop * p.cover[k]) < 1e-12);
  assert.ok(b && b.pop > 0 && a.pop < n);
  assert.notEqual(b.id, a.id);
  assert.deepEqual(a.g, b.g);
  p.freshen(b);
  assert.deepEqual(water, p.water[k].c);
  for (let i = 0; i < NF; i++)
    assert.ok(Math.abs((before[i] - a.mass[i]) * p.cover.open - b.mass[i] * p.cover[k]) < 1e-10);
});
test('a phototroph can switch donors without duplicating its reaction centre', () => {
  const c = new Float64Array(NF);
  for (const key of ['co2', 'h2s', 'nh3', 'pho', 'fe3', 'fa']) c[IX[key]] = 0.5;
  const at = { c, T: 28, pH: 7.6, light: 0.85, food: 1 };
  const rng = Rng('founderh2s'), worth = g => -appraise(g, at).t;
  const sp = newSpecies(rng, at, 0, {}, worth, true), before = sp.g;
  c[IX.h2s] = 0;
  assert.equal(exchange(before, at).rate, 0);
  assert.ok(mutate(sp, rng, at, 0, worth, 256));
  assert.equal(sp.g.items.length, before.items.length);
  assert.equal(before.items[0].p.rx, 'co2+h2o+h2s>glc+so4');
  assert.equal(sp.g.items[0].p.rx, 'co2+h2o>glc+o2');
  assert.equal(sp.g.items[0].p.rate, before.items[0].p.rate);
  const q = exchange(sp.g, at);
  assert.ok(q.rate > 0 && q[IX.o2] > 0 && q[IX.co2] < 0);
});

test('a failed mutation cannot split off an identical planetary competitor', () => {
  const w = new World('no-change', 'open');
  const [sp] = w.settlers('open', w.planet.near.open).list;
  const at = w.expect(sp.home.x, sp.home.y);
  const trySplit = required => branch(sp, Rng('no-change'), at, 1, sp.home, [sp.name], () => 0, required);
  assert.equal(trySplit(true), null);
  assert.deepEqual(trySplit(false).g, sp.g);
});

test('a producer competes on its own carbon supply without changing the water', () => {
  const w = new World('competition', 'open');
  const l = w.settlers('open', w.planet.near.open);
  const at = { c: new Float64Array(NF).fill(0.5), T: 28, pH: 7.6, light: 0.85, food: 1 };
  const bare = { ...at, c: new Float64Array(NF) };
  for (const key of ['co2', 'h2s', 'nh3', 'pho', 'fe3', 'fa']) bare.c[IX[key]] = 0.5;
  const s = newSpecies(Rng('founderh2s'), bare, 0, { k: 'open' }, g => -appraise(g, bare).t, true);
  const judge = w.worth(l, { ...at, c: at.c }, s);
  assert.ok(judge(s.g) > 0);
  assert.ok(judge({ ...s.g, items: s.g.items.slice(1) }) <= 0);
  assert.ok(at.c.every(x => x === 0.5));
});

test('established communities can start with water-splitting founders and fund their biomass', () => {
  for (const era of ['hadean', 'archean', 'oxic']) {
    const w = new World('hadean-02', 'shallows', 0, 0, era), p = w.planet;
    const l = w.settlers('open', p.near.open);
    const producers = l.list.filter(s => s.g.items.some(i => i.p.rx === 'co2+h2o>glc+o2'));
    if (era === 'hadean') assert.equal(producers.length, 0);
    else assert.ok(producers.length > 0);
    for (const s of producers) {
      assert.ok(s.g.items.some(i => i.p.type === 'antenna'));
      p.freshen(s);
      assert.ok(s.mass.some(x => x > 0) && s.pop > 0);
    }
  }
});
