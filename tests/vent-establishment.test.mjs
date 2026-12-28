import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME } from '../js/biomes.js';
import { World, biota } from '../js/world.js';
import { IX, CHEM, HOLDS } from '../js/chem.js';
import { CellBudget } from '../js/cell.js';
import { globalMol } from '../js/processes.js';

function emptyVent(k) {
  const w = new World('vents', k), p = w.planet;
  p.begin('hadean');
  p.t = 12; // first opportunity to recolonise an empty habitat
  const habitat = biota(), pool = p.water[k];
  w.life.set(k, habitat);
  pool.c.fill(0);
  for (const name of ['h2', 'co2', 'nh3', 'pho']) pool.c[IX[name]] = 0.5;
  const { T, pH } = BIOME[k];
  w.expect = () => ({ T, pH, c: pool.c.slice(), light: 0 });
  // Resolve a single recruitment pulse even at double precision.
  p.waterMol = 1e8;
  return { w, p, habitat, pool };
}

for (const k of ['alkaline', 'smoker']) {
  test(k + ' founders use minerals when intact bodies are absent, conserving every element', () => {
    const { w, p, habitat, pool } = emptyVent(k);
    const before = pool.c.slice(), solvent = p.waterMol;
    const s = w.immigrate(k, habitat, false);
    assert.ok(s.pop > 0 && pool.c[IX.h2] < before[IX.h2] && pool.c[IX.co2] < before[IX.co2]);
    assert.ok(pool.c[IX.ch4] > 0 && p.waterMol !== solvent);
    const delta = {};
    function count(i, n) {
      for (const [a, coefficient] of Object.entries(CHEM[i].a))
        delta[a] = (delta[a] ?? 0) + coefficient * n;
    }
    const mol = p.cover[k] * globalMol;
    for (const [i, c] of pool.c.entries()) {
      assert.ok(c >= 0 && Number.isFinite(c));
      assert.ok(Math.abs(s.mass[i] - s.pop * s.ex.q.body[i]) < 1e-10);
      count(i, mol * ((c - before[i]) * pool.holds(i) * HOLDS[i] + s.mass[i] / p.squaresPerPopulation));
    }
    count(IX.h2o, p.waterMol - solvent);
    for (const [element, error] of Object.entries(delta)) assert.ok(Math.abs(error) < 1e-5, element + ' error ' + error);
    const after = pool.c.slice(), water = p.waterMol;
    p.freshen(s);
    assert.deepEqual(pool.c, after);
    assert.equal(p.waterMol, water);
  });
}

test('a producer cannot establish without the phosphorus to build a cell', () => {
  const { w, p, habitat, pool } = emptyVent('smoker');
  pool.c[IX.pho] = 0;
  const before = pool.c.slice(), water = p.waterMol;
  const s = w.immigrate('smoker', habitat, false);
  assert.equal(s.pop, 0);
  assert.ok(s.mass.every(n => n === 0));
  assert.deepEqual(pool.c, before);
  assert.equal(p.waterMol, water);
});

test('a shared substrate limits the entire founding exchange, including direct imports', () => {
  const { w, p, habitat, pool } = emptyVent('smoker');
  const s = w.newKind(w.rng, 'smoker', habitat, p.near.smoker);
  p.freshen(s);
  assert.equal(s.pop, 0);
  pool.c[IX.pho] = 1e-9;
  const available = pool.c[IX.pho] * pool.holds(IX.pho) * HOLDS[IX.pho] * p.squaresPerPopulation;
  p.establish(s, 1000);
  assert.ok(s.pop > 0 && s.pop < 1000);
  assert.ok(pool.c.every(v => v >= 0 && Number.isFinite(v)));
  const remaining = [IX.pho, IX.nuc].reduce((sum, i) =>
    sum + pool.c[i] * pool.holds(i) * HOLDS[i] * p.squaresPerPopulation + s.mass[i], 0);
  assert.ok(Math.abs(remaining - available) < 1e-10);
});

test('recolonisation cannot extrapolate even a slow producer beyond elapsed time', () => {
  const { w, p, habitat } = emptyVent('smoker');
  const s = w.newKind(w.rng, 'smoker', habitat, p.near.smoker);
  p.freshen(s);
  p.t = 0;
  p.establish(s, 1);
  assert.equal(s.pop, 0);
  p.t = 0.01 / p.turnover;
  p.establish(s, 1);
  assert.ok(s.pop > 0 && s.pop < 0.01);
});

test('founder synthesis leaves the population enough energy to pay maintenance', () => {
  const { w, p, habitat, pool } = emptyVent('smoker');
  const s = w.newKind(w.rng, 'smoker', habitat, p.near.smoker);
  p.freshen(s);
  assert.equal(s.pop, 0);
  // Ask for more cells than can be powered even after using all fuel.
  p.establish(s, 1e10);
  const end = new CellBudget(s.ex.q);
  end.evaluate(s.ex.c, pool.c.map((v, i) => v * pool.holds(i) / pool.depth));
  assert.ok(s.pop > 0);
  assert.ok(end.supplyATP >= s.ex.q.upkeep);
});
