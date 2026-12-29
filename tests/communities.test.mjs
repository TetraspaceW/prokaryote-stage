import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota } from '../js/world.js';
import { Game } from '../js/game.js';
import { CHEM, HOLDS, IX } from '../js/chem.js';
import { globalMol } from '../js/processes.js';
import { countViruses, infects } from '../js/virus.js';
import { webSeed } from './fixtures/cells.mjs';

test('a new community finds its hosts and pays for standing biomass before the clock starts', () => {
  const w = new World('hall0fermenter', 'mud'), p = w.planet;
  const l = w.settlers('mud', p.near.mud), host = l.list[0], inoculum = host.pop;
  l.strains = []; // All hosts are initially uncovered.
  const pool = p.water.mud, before = pool.c.slice();
  // Keep solvent changes large enough to resolve in double precision.
  const solvent = p.waterMol = 1e14;
  p.foundCommunity('mud', l);
  assert.equal(p.t, 0);
  assert.equal(p.due, 0);
  assert.equal(l.did.size, 0);
  assert.ok(host.pop > inoculum && host.phageLimit);
  assert.ok(l.strains.some(v => v.pop > 0 && infects(v.p, host.g)));
  assert.ok(host.pop <= host.capacity * (1 + 1e-12));
  assert.ok(pool.c[IX.fe2] < before[IX.fe2]);
  checkStandingStock(p, 'mud', l, before, solvent);
});

function checkStandingStock(p, k, l, before, solvent) {
  const pool = p.water[k];
  const atoms = {};
  function count(i, n) {
    for (const [element, a] of Object.entries(CHEM[i].a))
      atoms[element] = (atoms[element] || 0) + n * a;
  }
  let moved = 0;
  for (const [i, c] of pool.c.entries()) {
    assert.ok(c >= 0 && Number.isFinite(c));
    const water = (c - before[i]) * pool.scale(i) / pool.depth * HOLDS[i] * p.squaresPerPopulation;
    let cells = 0;
    for (const s of l.list) {
      assert.ok(Math.abs(s.mass[i] - s.pop * s.ex.q.body[i]) < 1e-8);
      cells += s.mass[i];
    }
    count(i, water + cells);
    moved += Math.abs(water) + cells;
  }
  count(IX.h2o, (p.waterMol - solvent) * p.squaresPerPopulation / (p.volume(k) * globalMol));
  for (const [element, error] of Object.entries(atoms))
    assert.ok(Math.abs(error) < moved * 1e-9, element + ' residual ' + error);
}

test('mineral-fed founders and later arrivals pay for their first cells in a food-free layer', () => {
  for (const entry of ['opening', 'arrival', 'missing phosphorus']) {
    const w = new World('plankton', 'shallows'), p = w.planet, k = 'lower';
    p.begin('oxic');
    const pool = p.water[k], l = biota();
    w.life.set(k, l);
    pool.c.fill(0);
    for (const key of ['co2', 'nh3', 'n2', 'fe2', 'pho']) pool.c[IX[key]] = 0.1;
    w.expect = () => ({ T: 25, pH: 8, light: 0.8, c: pool.c.slice() });
    const s = w.newKind(w.rng, k, l, p.near[k], 'oxic');
    if (entry === 'missing phosphorus') pool.c[IX.pho] = 0;
    const before = pool.c.slice(), solvent = p.waterMol = 1e15;
    if (entry === 'arrival') {
      p.t = 12;
      w.newKind = () => s; // Test the same phenotype by both entry routes.
      w.immigrate(k, l, false);
    } else {
      l.list.push(s);
      p.foundCommunity(k, l);
      assert.equal(p.t, 0);
    }
    if (entry === 'missing phosphorus') {
      assert.equal(s.pop, 0);
      assert.ok(s.mass.every(x => x === 0));
      assert.deepEqual(pool.c, before);
      assert.equal(p.waterMol, solvent);
    } else {
      assert.ok(s.pop > 0 && pool.c[IX.pho] < before[IX.pho]);
      checkStandingStock(p, k, l, before, solvent);
    }
  }
});

test('the same uncovered wild host attracts the same phage in and out of view', () => {
  const run = visible => {
    const w = new World('hall0fermenter', 'mud'), p = w.planet;
    const l = w.settlers('mud', p.near.mud);
    p.foundCommunity('mud', l);
    w.share = visible ? { mud: 1 } : {};
    l.strains = [];
    p.step(0.25);
    assert.equal(l.strains.length, 0);
    p.step(0.25);
    assert.equal(l.strains.length, 1);
    assert.ok(infects(l.strains[0].p, l.list[0].g));
    p.step(0.5);
    return { strains: l.strains, residents: l.list.map(s => s.pop), water: p.water.mud.c };
  };
  assert.deepEqual(run(true), run(false));
});

test('a local infection survives regional turnover without double counting its strain', () => {
  const w = new World('survival', 'mud');
  const l = w.settlers('mud', w.planet.near.mud);
  w.life.set('mud', l);
  w.share = { mud: 1 };
  const v = l.strains.pop();
  v.pop = 0;
  w.virions = [{ s: v }];
  w.cells = [{ load: { s: v }, sp: {} }];
  countViruses(w);
  assert.equal(l.strains.filter(s => s === v).length, 1);
  assert.equal(v.pop, 2);
});

test('resuming before the first census preserves the settled population and chemistry', () => {
  const game = new Game({ seed: 'hall0', start: 'fermenter', name: 'Test', webSeed });
  const saved = JSON.parse(JSON.stringify(game.save()));
  const restored = Game.load(structuredClone(saved));
  const again = JSON.parse(JSON.stringify(restored.save()));
  const stocks = d => d.life.map(l => [l.k, l.strains, l.list.map(s => [s.pop, s.mass])]);
  assert.deepEqual(stocks(again), stocks(saved));
  assert.deepEqual(again.chem, saved.chem);
  assert.equal(again.planet.t, 0);
});

test('regular assay work rotates through stable residents and measures new machinery immediately', () => {
  const p = new World('assay-rotation', 'shallows').planet;
  p.next = Infinity; // Keep immigration out of the fixed roster.
  const residents = Array.from({ length: 100 }, (_, id) => ({ id, g: {} }));
  p.everyone = () => residents;
  const seen = new Set();
  const sweep = () => {
    seen.clear();
    p.work(Infinity);
    return new Set(seen);
  };
  p.freshen = s => {
    seen.add(s);
    s.ex = { g: s.g };
  };
  assert.equal(sweep().size, residents.length);
  p.t = 0.5;
  const first = sweep();
  assert.ok(first.size && first.size < residents.length);
  assert.deepEqual(sweep(), first); // More frames cannot move on to another group.
  const previous = new Set(first);
  for (let i = 0; i < residents.length && previous.size < residents.length; i++) {
    p.t += 0.5;
    for (const s of sweep()) {
      assert.ok(!previous.has(s));
      previous.add(s);
    }
  }
  assert.equal(previous.size, residents.length);
  const group = sweep();
  const [a, b] = residents.filter(s => !group.has(s));
  a.g = {};
  b.ex = null;
  const now = sweep();
  assert.ok(now.has(a) && now.has(b));
});
