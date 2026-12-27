import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF } from '../js/chem.js';
import { BIOME } from '../js/biomes.js';
import { STARTS } from '../js/parts.js';
import { express, forecast, live, newCell, timeFor } from '../js/cell.js';
import { appraise, newSpecies, mutate } from '../js/species.js';
import { traits, TRAITS } from '../js/selection.js';
import { Rng } from '../js/util.js';

function setup(id) {
  const start = STARTS.find(s => s.id === id);
  const items = start.put.map(([i, s]) => ({ p: start.parts[i], s, x: 0, y: 0 }));
  const { T, pH } = start.parts[0];
  return { g: { items, wall: start.wall, extra: 0 }, at: { T, pH, light: 1, c: Array(NF).fill(1) } };
}

// Isolate uptake limits by removing the starter's biosynthetic pathways.
function dependentAcetogen() {
  const { g, at } = setup('acetogen');
  g.items = g.items.filter(({ p }) => p.rx === 'co2+h2>ace+h2o');
  return { g, at };
}

test('the starting acetogen can copy itself without external organics', () => {
  const { g } = setup('acetogen');
  const vent = BIOME[STARTS.find(s => s.id === 'acetogen').biome];
  const at = { ...vent, c: vent.start.slice() };
  for (const key of ['ace', 'glc', 'aa', 'nuc', 'fa']) at.c[IX[key]] = 0;
  assert.ok(Number.isFinite(appraise(g, at).t));
  assert.ok(Number.isFinite(forecast(g, at).t));
  const cell = newCell({ g, ph: express(g) }, 0, 0, () => 0.5);
  cell.st[IX.aa] = cell.st[IX.glc] = 0;
  const env = { ...at, conc: i => at.c[i], avail: i => at.c[i], give() {} };
  for (let i = 0; i < 5000 && cell.grow < 1; i++) live(cell, env, 0.2);
  assert.equal(cell.grow, 1);
});

test('zero demand needs no supply and negative ATP cannot pay for a copy', () => {
  assert.equal(timeFor(0, 0), 0);
  assert.equal(timeFor(1, -1), Infinity);
  assert.equal(timeFor(1, 0.0001), 10000);
  const { g, at } = dependentAcetogen();
  at.c[IX.h2] = 0;
  const a = appraise(g, at);
  assert.ok(a.atp < 0);
  assert.equal(a.t, Infinity);
  assert.equal(traits(g, at, 0, 0)[TRAITS.indexOf('formula')], 0);
});

test('copy time follows trace building blocks and iron down to zero', () => {
  for (const key of ['aa', 'glc', 'nuc', 'fe2']) {
    const { g, at } = dependentAcetogen();
    at.c[IX.fe3] = 0;
    at.c[IX[key]] = 1e-8;
    const t = appraise(g, at).t;
    assert.ok(Number.isFinite(t) && t > 0);
    at.c[IX[key]] /= 2;
    assert.equal(appraise(g, at).t, 2 * t);
    at.c[IX[key]] = 0;
    assert.equal(appraise(g, at).t, Infinity);
  }
  const { g, at } = setup('phototroph');
  g.items = g.items.filter(({ p }) => p.rx !== 'glc>co2+fa+h2o');
  at.c[IX.fa] = at.c[IX.ace] = 0;
  assert.equal(appraise(g, at).t, Infinity);
});

test('an iron-free genome can grow without iron', () => {
  const { g, at } = setup('fermenter');
  at.c[IX.fe2] = at.c[IX.fe3] = 0;
  assert.ok(Number.isFinite(appraise(g, at).t));
});

test('forecast requires every unfinished component and respects zero food', () => {
  const { g, at } = dependentAcetogen();
  assert.ok(Number.isFinite(forecast(g, at).t));
  assert.equal(forecast(g, { ...at, food: 0 }).t, Infinity);
  at.c[IX.nuc] = 0;
  const stalled = forecast(g, at);
  assert.equal(stalled.t, Infinity);
  assert.equal(stalled.died, false);
});

test('founders can still be chosen when all copy times are infinite', () => {
  const { at } = setup('acetogen');
  at.c.fill(0);
  const sp = newSpecies(Rng('empty'), at, 1, {}, g => -appraise(g, at).t);
  assert.equal(appraise(sp.g, at).t, Infinity);
});

test('an explicit zero growth multiplier pauses copying', () => {
  const { g, at } = setup('acetogen');
  const cell = newCell({ g, ph: express(g) }, 0, 0, () => 0.5);
  const env = { ...at, conc: () => 1, avail: () => 1, give() {} };
  live(cell, env, 0.2, { growth: 0 });
  assert.equal(cell.grow, 0);
  live(cell, env, 0.2);
  assert.ok(cell.grow > 0);
});

test('respiration can evolve from photosynthetic products in anoxic water', () => {
  const { g, at } = setup('phototroph');
  g.items = g.items.filter(({ p }) => p.rx === 'co2+h2o>glc+o2').slice(0, 1);
  at.c.fill(0);
  at.c[IX.co2] = 1;
  const respiration = 'glc+o2>co2+h2o';
  const offered = () => {
    const rng = Object.assign(() => 0.8, Rng('respiration'));
    let score;
    rng.weighted = (choices, weight) => {
      if (choices.includes('enzyme')) return 'enzyme';
      const r = choices.find(q => q.key === respiration);
      score = weight(r);
      return r;
    };
    mutate({ g }, rng, at, 1, () => 0, 1);
    return score;
  };
  assert.ok(offered() > 0);
  assert.equal(at.c[IX.o2], 0);
  assert.equal(at.c[IX.glc], 0);
  at.light = 0;
  assert.equal(offered(), 0);
  at.light = 1;
  at.c[IX.co2] = 0;
  assert.equal(offered(), 0);
  at.c[IX.glc] = at.c[IX.o2] = 1;
  assert.ok(offered() > 0);
});
