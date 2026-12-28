import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { express, newCell } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { Rng } from '../js/util.js';
import { release, stepViruses } from '../js/virus.js';
import { webSeed } from './fixtures/cells.mjs';

function spring() {
  const game = new Game({ seed: 'spring', start: 'phototroph', bare: true, webSeed });
  const w = game.world, r = Rng(12), at = { T: 57, pH: 7.6 };
  const receptor = makePart('movement', { ...at, kind: 'archaellum', size: 1.7 }, r);
  game.g.items.push({ p: receptor, s: 0.6 });
  game.sp.ph = express(game.g);
  game.sp.home.k = 'spring';
  const p = makePart('virus', { ...at, size: 0.5, on: receptor.kind, fit: receptor.seed }, r);
  const strain = { p, k: 'spring', pop: 0 };
  const { x, y } = w.planet.near.spring;
  w.focus(x, y);
  Object.assign(w, { solids: [], solidsNear: () => [], T: () => at.T, pH: () => at.pH,
    light: () => 0.76, silt: () => 0, flow: () => [0, -1] });
  game.lastBirth = [x, y];
  const cell = (dx = 0) => newCell(game.sp, x + dx, y, r);
  const host = w.player = cell();
  host.dir = 0;
  w.buildHash();
  const v = { s: strain, x, y: y + game.sp.ph.radius, a: 0, n: 5 };
  return { game, w, host, v, cell };
}

test('plume water carries free virions out intact and leaves docked virions alone', t => {
  const { w, v, host } = spring();
  v.s.k = 'alkaline';
  const docked = { ...v, c: host, at: [0, 1, 0], t: 0 };
  w.virions.push(v, docked);
  t.mock.method(Math, 'random', () => 0);
  const debris = t.mock.method(w, 'add');
  stepViruses(w, 0.02);
  assert.deepEqual(w.virions, [docked]);
  assert.equal(debris.mock.callCount(), 0);
});

test('a particle pressed against a cell gets one chance until they separate', t => {
  const { w, host, v } = spring();
  // No random motion. This roll fails against slime and succeeds without it.
  t.mock.method(Math, 'random', () => 0.5);
  w.virions.push(v);
  host.shield = 1;
  stepViruses(w, 0.02);
  host.shield = 0;
  for (let i = 0; i < 10; i++) stepViruses(w, 0.02);
  assert.ok(!v.c);
  v.y += 1;
  stepViruses(w, 0.02);
  v.y = host.y + host.sp.ph.radius;
  stepViruses(w, 0.02);
  assert.equal(v.c, host);
  for (let i = 0; i < 76; i++) stepViruses(w, 0.02);
  assert.equal(host.load.s, v.s);
  assert.equal(w.virions.length, 0);
});

test('changing the receptor during docking prevents entry', () => {
  const { w, game, host, v } = spring();
  w.virions.push({ ...v, c: host, at: [0, 0.5, 0], t: 1.49 });
  game.g.items.pop();
  stepViruses(w, 0.02);
  assert.ok(!host.load);
  assert.ok(!w.virions[0].c);
});

test('rebirth skips infected and docking sisters and uses the nearest healthy one', () => {
  const { w, game, host, cell, v } = spring();
  host.dead = true;
  const infected = cell(2), docking = cell(4), healthy = cell(6);
  infected.load = { s: v.s, t: v.s.p.hold - 0.001, n: 1, nuc: 0 };
  w.virions.push({ ...v, c: docking });
  w.cells = [cell(10), infected, docking, healthy];
  assert.equal(game.rebirth(), 'sister');
  assert.equal(w.player, healthy);
  assert.ok(w.cells.includes(infected) && w.cells.includes(docking));
});

test('a spore can wake clear of a local burst when every sister is infected', () => {
  const { w, game, host, cell, v } = spring();
  host.dead = true;
  host.why = 'burst by a virus';
  host.load = { s: v.s, n: 10, nuc: 0 };
  release(w, host);
  const sister = cell(2);
  sister.load = { s: v.s, t: v.s.p.hold - 0.001, n: 1, nuc: 0 };
  w.cells = [sister];
  assert.equal(game.rebirth(), 'spore');
  assert.ok(!w.player.load && sister.load);
  assert.equal(w.virions.length, 10);
  for (const q of w.virions)
    assert.ok(Math.hypot(q.x - w.player.x, q.y - w.player.y) >= game.sp.ph.L);
});
