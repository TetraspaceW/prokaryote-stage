import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF } from '../js/chem.js';
import { STARTS } from '../js/parts.js';
import { biomass, contents, express, forecast, live, newCell, timeFor } from '../js/cell.js';
import { appraise, newSpecies, mutate } from '../js/species.js';
import { traits, TRAITS } from '../js/selection.js';
import { Rng } from '../js/util.js';

function setup(id) {
  const start = STARTS.find(s => s.id === id);
  const items = start.put.map(([i, s]) => ({ p: start.parts[i], s, x: 0, y: 0 }));
  const { T, pH } = start.parts[0];
  return { g: { items, wall: start.wall, extra: 0 }, at: { T, pH, light: 1, c: Array(NF).fill(1) } };
}

test('zero demand needs no supply and negative ATP cannot pay for a copy', () => {
  assert.equal(timeFor(0, 0), 0);
  assert.equal(timeFor(1, -1), Infinity);
  assert.equal(timeFor(1, 0.0001), 10000);
  const { g, at } = setup('acetogen');
  at.c[IX.h2] = 0;
  const a = appraise(g, at);
  assert.ok(a.atp < 0);
  assert.equal(a.t, Infinity);
  assert.equal(traits(g, at, 0, 0)[TRAITS.indexOf('formula')], 0);
});

test('only the wall needs glucose to copy an acetogen', () => {
  const { g, at } = setup('acetogen');
  at.c[IX.glc] = at.c[IX.fe2] = at.c[IX.fe3] = 0;
  const ph = express(g);
  assert.equal(ph.cost.glc, 0);
  assert.equal(ph.cost.parts.complexes, g.items.reduce((n, it) => n + 2.2 * it.p.size, 0));
  const cell = newCell({ g, ph }, 0, 0, () => 0.5);
  cell.st[IX.glc] = 0;
  const env = { ...at, conc: i => at.c[i], avail: i => at.c[i], give() {} };
  for (let i = 0; i < 300 && cell.grow < 1; i++) live(cell, env, 0.2);
  assert.equal(cell.grow, 1);
  assert.equal(cell.gGlc, 0);

  g.wall = { type: 'peptidoglycan', nm: 20 };
  const walled = express(g);
  assert.equal(walled.cost.glc, walled.sh.P * 20 * 0.034 * 0.5);
  assert.equal(appraise(g, at).t, Infinity);
});

test('copy time follows trace building blocks down to zero', () => {
  for (const key of ['aa', 'glc', 'nuc']) {
    const { g, at } = setup('acetogen');
    if (key === 'glc') g.wall = setup('fermenter').g.wall;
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
  at.c[IX.fa] = 0;
  assert.equal(appraise(g, at).t, Infinity);
});

test('acetate feeds membrane growth only through a fatty acid complex', () => {
  const { g, at } = setup('acetogen');
  at.c[IX.fa] = 0;
  const env = { ...at, conc: i => at.c[i], avail: i => at.c[i], give() {} };
  const run = () => {
    const cell = newCell({ g, ph: express(g) }, 0, 0);
    for (let i = 0; i < 20; i++) live(cell, env, 0.2);
    return cell;
  };
  assert.equal(run().gFa, 0);
  assert.equal(appraise(g, at).t, Infinity);
  g.items.push({ ...g.items[0], p: { ...g.items[0].p, rx: 'ace>co2+fa+h2o' } });
  assert.ok(run().gFa > 0);
  assert.ok(Number.isFinite(appraise(g, at).t));
  const ph = express(setup('heterotroph').g);
  assert.ok(!ph.use.includes(IX.ace) && !ph.makes.includes(IX.ace));
});

test('starter cells need no iron for growth and release only stored iron', () => {
  for (const { id } of STARTS) {
    const { g, at } = setup(id);
    const { ph, t } = appraise(g, at);
    at.c[IX.fe2] = at.c[IX.fe3] = 0;
    assert.equal(appraise(g, at).t, t);
    const cell = newCell({ g, ph }, 0, 0);
    const { body } = biomass(ph);
    for (const i of [IX.fe2, IX.fe3]) {
      assert.ok(!ph.use.includes(i));
      assert.equal(cell.st[i], 0);
      assert.equal(body[i], 0);
      cell.st[i] = 0.5;
      assert.equal(contents(cell)[i], 0.5);
    }
  }
});

test('iron oxidation still requires ferrous iron and produces rust', () => {
  const { g, at } = setup('acetogen');
  g.items = g.items.map(it => ({ ...it, p: { ...it.p, rx: 'fe2+h2o+o2>fe3' } }));
  const { ph, t } = appraise(g, at);
  assert.ok(ph.use.includes(IX.fe2));
  assert.ok(ph.makes.includes(IX.fe3));
  assert.ok(Number.isFinite(t));
  at.c[IX.fe2] = 0;
  assert.equal(appraise(g, at).t, Infinity);
});

test('forecast requires every unfinished component and cannot grow in solute-free water', () => {
  const { g, at } = setup('acetogen');
  assert.ok(Number.isFinite(forecast(g, at).t));
  assert.equal(forecast(g, { ...at, c: new Float64Array(NF) }).t, Infinity);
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
