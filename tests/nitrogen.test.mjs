import test from 'node:test';
import assert from 'node:assert/strict';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { System } from '../js/bulk.js';
import { IX, HOLDS } from '../js/chem.js';
import { globalMol, OCEAN, YEARS } from '../js/processes.js';

const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * 1e-8, actual + ' vs ' + expected);

test('new mud binds only the ammonium it can carry and keeps the accepted nitrogen in the crust', () => {
  const p = planet(), w = p.sea, i = IX.nh3;
  const mud = p.flows.find(f => f.a === w && f.b.endless && f.of.includes(i));
  const mol = w.holds(i) * HOLDS[i] * globalMol;
  const litres = (OCEAN.m3 - OCEAN.area * OCEAN.mixedMetres) * 1000;
  const h = YEARS(1e6);
  p.updateSources(h);
  for (const exposure of [0, 0.25, 1]) {
    p.k.exposedLand = exposure;
    for (const total of [0, 1e-6, 0.011, 0.4]) {
      w.c[i] = total * litres / mol;
      const activity = 0.57 * total / (1 + 10 ** (p.acidity() - 9.25));
      const capacity = 5e12 * exposure * 0.96;
      const flux = -mud.pace(i) * mol * YEARS(1);
      close(flux, capacity * activity / (1 / 5.1 + activity));
      assert.ok(flux <= capacity);
    }
  }
  const before = w.c[i];
  const system = new System([], [w], [mud]);
  system.step(h);
  assert.ok(!system.skipped && w.c[i] < before);
  p.inventory.settle();
  close(p.crustMol.ammonium, (before - w.c[i]) * mol);
  const saved = p.save(), restored = planet();
  restored.load(saved);
  assert.equal(restored.crustMol.ammonium, p.crustMol.ammonium);
  delete saved.crustMol.ammonium;
  const legacy = planet();
  legacy.load(saved);
  assert.equal(legacy.crustMol.ammonium, 0);
});
