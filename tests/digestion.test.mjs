import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota, FLAKE, flakeEnzyme } from '../js/world.js';
import { CLUMPS } from '../js/planet.js';
import { express, newCell, AA, GROWS } from '../js/cell.js';
import { makePart, AGENTS } from '../js/parts.js';
import { appraise } from '../js/species.js';
import { SEARCH, MIN_FLAKE, grazes, LINGER } from '../js/digestion.js';
import { enzymeGenome } from './fixtures/cells.mjs';

function pond(k) {
  const w = new World('digestion', 'open', 0, 0), i = FLAKE[k];
  w.Tg.fill(25); w.Pg.fill(8);
  for (const f of w.F) f.fill(1);
  w.F[i].fill(0);
  const g = enzymeGenome('glc>ch4+co2');
  const cell = newCell({ g, ph: express(g) }, 0, 0, w.rng);
  cell.st[i] = i === AA ? 1 : 0;
  w.spawnFlake(4, 0, k, 22);
  const mutant = agent => {
    const p = makePart('secretion', { agent, T: 25, pH: 8 }, w.rng);
    return { ...g, items: [...g.items, { p, s: 0 }] };
  };
  return { w, i, cell, g, add: mutant(flakeEnzyme[k]), wrong: mutant(k === 'sugar' ? 'lipase' : 'glycosidase') };
}

test('selection values each enzyme when its flake supplies the missing ingredient', () => {
  for (const k of Object.keys(FLAKE)) {
    const { w, i, cell, g, add, wrong } = pond(k);
    const before = structuredClone([w.flakes, cell.st, cell.atp]);
    const at = w.felt([cell]), score = w.worth(biota(), at, null);
    assert.equal(appraise(g, at).t, Infinity);
    assert.equal(appraise(wrong, at).t, Infinity);
    assert.equal(appraise(add, { ...at, flakes: [] }).t, Infinity);
    assert.ok(Number.isFinite(appraise(add, at).t), k);
    assert.ok(score(add) > score(g), k);
    assert.deepEqual([w.flakes, cell.st, cell.atp], before);
    assert.ok(w.F[i].every(x => x === 0));
  }
});

test('a prospective mutant has to find a meal and pay for the first shot', () => {
  const { w, i, cell, add } = pond('membrane');
  const f = w.flakes[0], { atp, aa } = AGENTS.lipase.cost;
  const blocked = () => assert.equal(appraise(add, w.felt([cell])).t, Infinity);
  f.x = SEARCH + 1; blocked(); f.x = SEARCH;
  f.m = MIN_FLAKE / 2; blocked(); f.m = 22;
  cell.st[i] = cell.sp.ph.caps[i]; blocked(); cell.st[i] = 0;
  cell.st[AA] = aa / 2; blocked(); cell.st[AA] = aa;
  cell.atp = atp; blocked(); cell.atp += GROWS * cell.sp.ph.atpCap;
  assert.ok(Number.isFinite(appraise(add, w.felt([cell])).t));
  // One shared meal cannot keep paying for secretions without AA income.
  w.F[AA].fill(0); blocked();
});

test('a shared scrap is counted once, charges both costs, and has finite handling time', () => {
  const { w, i, cell, add } = pond('dna');
  const alone = w.felt([cell]), shared = w.felt([cell, { ...cell }]);
  assert.equal(shared.flakes[0].density, alone.flakes[0].density / 2);
  const { cost } = AGENTS.nuclease, ph = express(add);
  const [meal] = grazes(ph, alone, 10);
  assert.ok(meal.i === i && meal.rate > 0 && meal.rate < 1 / LINGER);
  assert.ok(meal.atp === cost.atp && meal.aa === cost.aa);
  assert.ok(meal.meal > 0 && meal.meal < w.flakes[0].m);
  assert.deepEqual(grazes(ph, alone, 0), []);
  w.F[i].fill(1);
  const plenty = w.felt([cell]);
  assert.equal(appraise(add, plenty).t, appraise(add, { ...plenty, flakes: [] }).t);
});

test('the background forecast partitions a single bulk inventory before comparing diets', () => {
  const { w, g } = pond('membrane');
  const at = w.expect(0, 0);
  at.c.fill(1);
  at.c[FLAKE.membrane] = 0.0001;
  const before = structuredClone(at);
  const free = { ...at, bulk: false, c: at.c.slice() };
  for (const i of Object.values(FLAKE)) free.c[i] *= 1 - (1 - 1 / CLUMPS) / 2;
  const l = biota(), score = w.worth(l, at, null)(g);
  // The same products in a different order: equal to rounding.
  const split = w.worth(l, free, null)(g);
  assert.ok(Math.abs(score - split) <= 1e-12 * Math.abs(split));
  assert.ok(score < w.worth(l, { ...at, bulk: false }, null)(g));
  assert.deepEqual(at, before);
});

test('a tether captures a private share of the dose, leaving the rest to transport', () => {
  const { w, cell, add, i } = pond('protein');
  const p = makePart('attachment', { kind: 'pilus', T: 25, pH: 8 }, w.rng);
  const ph = express({ ...add, items: [...add.items, { p, s: 0.3 }] });
  assert.ok(ph.reach > 0);
  const at = w.felt([cell]);
  // At this dilution, recapture from the shared water is negligible.
  at.flakes[0].volume = 1e30;
  const [free] = grazes(express(add), at, 10), [held] = grazes(ph, at, 10);
  assert.ok(free.rate * free.meal < 1e-20);
  assert.ok(held.meal > 0 && held.i === i);
  assert.equal(free.rate, held.rate);
  assert.equal(free.atp, held.atp);
  assert.equal(free.aa, held.aa);
});
