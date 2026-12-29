import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../js/util.js';
import { IX, NF } from '../js/chem.js';
import { BUILD, exchange } from '../js/cell.js';
import { appraise, founderScore, newSpecies, mutate, branch, ventPower } from '../js/species.js';
import { World, biota } from '../js/world.js';
import { fermenter, proposeEnzyme, richWater } from './fixtures/cells.mjs';

for (const [donor, T, pH, light] of [['h2', 45, 8.8, 0], ['h2s', 28, 7.6, 0.85], ['fe2', 28, 7.6, 0.85]]) {
  test('a primary producer can grow on minerals and fatty acids using ' + donor, () => {
    const c = new Float64Array(NF);
    for (const key of ['co2', donor, 'nh3', 'pho', 'fe3', 'fa']) c[IX[key]] = 0.5;
    const at = { c, T, pH, light };
    const power = donor === 'h2' ? ventPower(at, []) : [];
    const { g } = newSpecies(Rng('founder' + donor), at, 0, {}, candidate => exchange(candidate, at).rate, true, false, power);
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
  const food = [...BUILD.map(b => b.i), IX.ace];
  for (const i of food) w.land.chem.open[i] = 0.5;
  const before = w.land.chem.open.slice();
  // Capture the actual input to each assay, independently of whether
  // growth is evaluated directly or by the evolutionary forecast.
  const samples = [];
  w.expect = () => {
    const c = w.land.chem.open.slice();
    samples.push(c);
    return { ...richWater(), c };
  };
  const l = w.settlers('open', w.planet.near.open);
  const assays = samples.map(c => food.map(i => c[i]));
  assert.deepEqual(w.land.chem.open, before);
  assert.deepEqual(assays[0], food.map(() => 0));
  assert.ok(assays.length > 1);
  for (const c of assays.slice(1)) assert.deepEqual(c, food.map(() => 0.5));
  for (const { i } of BUILD) assert.ok(l.list[0].ph.makes.includes(i));
});

test('dispersal conserves area-weighted bodies and does not charge the destination twice', () => {
  const w = new World('disperse', 'open'), p = w.planet;
  const a = fermenter(w, 'open');
  const source = biota({ list: [a] });
  w.life.set('open', source);
  w.expect = richWater;
  p.water.open.c.fill(1);
  p.freshen(a);
  const before = a.mass.slice(), n = a.pop;
  const k = 'shallows', site = p.near[k];
  const water = p.water[k].c.slice();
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
  const at = { c, T: 28, pH: 7.6, light: 0.85 };
  const rng = Rng('founderh2s'), worth = g => -appraise(g, at).t;
  const sp = newSpecies(rng, at, 0, {}, worth, true), before = sp.g;
  c[IX.h2s] = 0;
  assert.equal(exchange(before, at).rate, 0);
  assert.ok(mutate(sp, proposeEnzyme('co2+h2o>glc+o2'), at, 0, worth, 1));
  assert.equal(sp.g.items.length, before.items.length);
  assert.equal(before.items[0].p.rx, 'co2+h2o+h2s>glc+so4');
  assert.equal(sp.g.items[0].p.rx, 'co2+h2o>glc+o2');
  assert.equal(sp.g.items[0].p.rate, before.items[0].p.rate);
  const q = exchange(sp.g, at);
  assert.ok(q.rate > 0 && q[IX.o2] > 0 && q[IX.co2] < 0);
});

test('a failed mutation cannot split off an identical planetary competitor', () => {
  const w = new World('no-change', 'open');
  const sp = fermenter(w, 'open'), at = richWater();
  const trySplit = required => branch(sp, Rng('no-change'), at, 1, sp.home, [sp.name], () => 0, required);
  assert.equal(trySplit(true), null);
  assert.deepEqual(trySplit(false).g, sp.g);
});

test('a producer competes on its own carbon supply without changing the water', () => {
  const w = new World('competition', 'open');
  const l = biota();
  const at = { c: new Float64Array(NF).fill(0.5), T: 28, pH: 7.6, light: 0.85 };
  const bare = { ...at, c: new Float64Array(NF) };
  for (const key of ['co2', 'h2s', 'nh3', 'pho', 'fe3', 'fa']) bare.c[IX[key]] = 0.5;
  const s = newSpecies(Rng('founderh2s'), bare, 0, { k: 'open' }, g => -appraise(g, bare).t, true);
  l.list.push(s);
  const judge = w.worth(l, { ...at, c: at.c }, s);
  assert.ok(judge(s.g) > 0);
  const items = s.g.items.filter(({ p }) => p.rx !== 'co2+h2o+h2s>glc+so4');
  assert.ok(judge({ ...s.g, items }) <= 0);
  assert.ok(at.c.every(x => x === 0.5));
});

test('established communities can start with water-splitting founders and fund their biomass', () => {
  for (const era of ['hadean', 'archean', 'oxic']) {
    const w = new World('founding', 'open', 0, 0, era), p = w.planet;
    // Give every era a lit site with water as the only available donor.
    // The opening era decides whether the water-splitting route is offered.
    w.expect = () => {
      const at = richWater();
      at.c[IX.h2] = at.c[IX.h2s] = at.c[IX.fe2] = 0;
      return at;
    };
    for (const { i } of BUILD) p.water.open.c[i] = 1;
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

test('transport bounds preserve the founder, including ties, and the subsequent seed stream', () => {
  for (const diet of ['starved', 'trace', 'rich', 'producer']) {
    const at = richWater();
    at.light = 0;
    if (diet === 'starved') at.c.fill(0);
    if (diet === 'trace') at.c[IX.fa] = 1e-16;
    const producer = diet === 'producer';
    if (producer) for (const { i } of BUILD) at.c[i] = 0;
    const sample = score => {
      const rng = Rng('founder-' + diet);
      const s = newSpecies(rng, at, 0, {}, score, producer, false, producer ? ventPower(at, []) : []);
      return { g: s.g, name: s.name, hue: s.hue, next: rng() };
    };
    const full = sample(g => exchange(g, at).rate);
    const bounded = sample((g, best) => {
      const score = founderScore(g, at, best), actual = exchange(g, at).rate;
      // It may return a losing score only if the same candidate loses.
      assert.equal(score > best, actual > best);
      if (actual > best) assert.equal(score, actual);
      return score;
    });
    assert.deepEqual(bounded, full);
  }
});
