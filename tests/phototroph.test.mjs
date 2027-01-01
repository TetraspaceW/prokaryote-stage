import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { IX, NF } from '../js/chem.js';
import { appraise } from '../js/species.js';
import { express, live, newCell } from '../js/cell.js';
import { Rng } from '../js/util.js';
import { webSeed } from './fixtures/cells.mjs';

const options = { start: 'phototroph', seed: 'membrane', name: 'Test', webSeed };
const lipids = 'glc>co2+fa+h2o';

test('the starting photosynthesizer pays for membrane growth from its own sugar', () => {
  const { g, sp } = new Game({ ...options, bare: true });
  const c = new Float64Array(NF).fill(1);
  c[IX.fa] = c[IX.ace] = c[IX.glc] = c[IX.aa] = 0;
  const { T, pH } = sp.home;
  const at = { c, T, pH, light: 1 };
  assert.ok(Number.isFinite(appraise(g, at).t));
  const without = { ...g, items: g.items.filter(i => i.p.rx !== lipids) };
  assert.equal(appraise(without, at).t, Infinity);
  assert.ok(sp.ph.cost.aa > express(without).cost.aa);
  const cell = newCell(sp, 0, 0, Rng('membrane'));
  cell.st.fill(0);
  const env = { ...at, conc: i => c[i], avail: i => c[i], give() {} };
  // Its sugar has to rise past the reserve copying keeps before the lipid enzyme can use it.
  for (let i = 0; i < 1800; i++) live(cell, env, 1 / 30);
  assert.ok(cell.gFa > 0);
});

test('older photosynthesizers keep the original web and stay unchanged across a second save', () => {
  const current = new Game(options), legacy = new Game({ ...options, startTiles: 4 });
  const extra = Object.keys(current.web.unlocked)[4];
  // This location was an ordinary evolvable tile in the old web.
  const saved = JSON.parse(JSON.stringify(legacy.save()));
  delete saved.startTiles;
  const once = Game.load(saved);
  for (const copy of [once, Game.load(JSON.parse(JSON.stringify(once.save())))]) {
    assert.equal(copy.startTiles, 4);
    assert.equal(copy.unlockedCount, 0);
    assert.deepEqual(copy.web.tile(extra), legacy.web.tile(extra));
    assert.equal(copy.g.items.length, legacy.g.items.length);
  }
  const updated = Game.load(JSON.parse(JSON.stringify(current.save())));
  assert.equal(updated.unlockedCount, 0);
  assert.equal(updated.web.tile(extra).part.rx, lipids);
  assert.ok(updated.g.items.some(i => i.p.rx === lipids));
});
