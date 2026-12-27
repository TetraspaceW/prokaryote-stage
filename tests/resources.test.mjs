import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEM, RESOURCES, IX, HOLDS, REACTIONS, RX } from '../js/chem.js';
import { Game } from '../js/game.js';

test('stored compounds use the same indices in chemistry, cells and water fields', () => {
  assert.deepEqual(RESOURCES, CHEM.filter(c => !c.unlimited));
  for (const [i, c] of RESOURCES.entries()) assert.equal(IX[c.id], i);
  const { world } = new Game({ start: 'phototroph', seed: 'resources', name: 'Test' });
  for (const values of [HOLDS, world.F, world.B, world.player.st, world.player.sp.ph.caps]) {
    assert.equal(values.length, RESOURCES.length);
  }
  assert.equal(world.player.st[IX.h2o], undefined);
  assert.equal(world.F[IX.h2o], undefined);
});

test('unlimited compounds balance reactions without drawing on stores', () => {
  assert.equal(CHEM[IX.h2o].unlimited, true);
  const split = RX['h2o>h2+o2'];
  assert.deepEqual(split.re, [[IX.h2o, 2]]);
  assert.deepEqual(split.reL, []);
  for (const r of REACTIONS) {
    for (const side of ['re', 'pr']) {
      assert.deepEqual(r[side + 'L'], r[side].filter(([i]) => !CHEM[i].unlimited), r.key);
    }
  }
});
