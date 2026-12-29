import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEM, RESOURCES, IX, HOLDS, REACTIONS, RX, formula, symbol } from '../js/chem.js';
import { equation } from '../js/metabolism.js';
import { express, newCell } from '../js/cell.js';
import { World } from '../js/world.js';
import { enzymeGenome } from './fixtures/cells.mjs';

test('reaction labels use class names for representative molecules and formulas for individual compounds', () => {
  for (const id of ['aa', 'fa', 'nuc', 'fe3']) {
    const i = IX[id], c = CHEM[i];
    assert.equal(symbol(i), c.name);
    assert.ok(symbol(i, true).includes('>' + c.name + '</abbr>'));
    assert.ok(symbol(i, true).includes(c.as));
    assert.ok(!symbol(i, true).includes(c.short));
  }
  const rx = RX['glc+nh3>aa+h2o'];
  assert.equal(formula(rx), 'C₆H₁₂O₆ + 2 NH₃ → 2 Amino acids + 2 H₂O');
  for (const brief of [false, true]) {
    const html = equation(rx, 'ATP', brief);
    assert.match(html, />Amino acids<\/abbr>/);
    assert.match(html, />C₆H₁₂O₆<\/abbr>/);
  }
});

test('stored compounds use the same indices in chemistry, cells and water fields', () => {
  assert.deepEqual(RESOURCES, CHEM.filter(c => !c.unlimited));
  for (const [i, c] of RESOURCES.entries()) assert.equal(IX[c.id], i);
  const world = new World('resources', 'open');
  const g = enzymeGenome('h2o>h2+o2', { source: 'light' });
  const cell = newCell({ g, ph: express(g) }, 0, 0, world.rng);
  for (const values of [HOLDS, world.F, world.B, cell.st, cell.sp.ph.caps]) {
    assert.equal(values.length, RESOURCES.length);
  }
  assert.equal(cell.st[IX.h2o], undefined);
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
