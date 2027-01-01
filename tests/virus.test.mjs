import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { AA, NUC, COPY_ATP, express, live, newCell } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { Rng } from '../js/util.js';
import { IX, NUC_UNITS } from '../js/chem.js';
import { TODAY } from '../js/processes.js';
import { bodyLeft, clearInfection, costOf, release, replicate, stepViruses } from '../js/virus.js';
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
  // Dark water, so that loose particles last: under the ozone-free sky sunlight would break them up within moments
  Object.assign(w, { solids: [], solidsNear: () => [], T: () => at.T, pH: () => at.pH,
    light: () => 0, silt: () => 0, flow: () => [0, -1] });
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

test('sunlight breaks a loose particle up at once under an ozone-free sky, and ozone lets it last', t => {
  t.mock.method(Math, 'random', () => 0.5);
  for (const [o2, left] of [[0, 0], [TODAY, 1]]) {
    const { w, v } = spring();
    w.light = () => 0.76; // as bright as a hot spring
    w.planet.air.c[IX.o2] = o2; // no oxygen, or today's, with its ozone
    v.y += 5; // well away from the host
    w.virions.push(v);
    stepViruses(w, 0.02);
    assert.equal(w.virions.length, left);
  }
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

test('maintenance debt cannot run a viral infection backwards', () => {
  const { host: c, v } = spring();
  c.st.fill(0);
  c.atp = 0;
  c.load = { s: v.s, n: 0.2, nuc: 0, t: 0 };
  const empty = { T: 57, pH: 7.6, light: 0, conc: () => 0, avail: () => 0, give() {} };
  for (let i = 0; i < 400; i++) live(c, empty, 1 / 40, { work: 0.05 });
  assert.equal(c.load.n, 0.2);
  assert.equal(c.st[AA], 0);
  assert.equal(c.st[NUC], 0);
  assert.equal(c.atp, 0);
  assert.ok(c.hp < c.sp.ph.hpMax);
});

function close(a, b) {
  assert.ok(Math.abs(a - b) < 1e-12 * Math.max(1, a, b), `${a} != ${b}`);
}

test('viral work spends the same amount of each ingredient it puts into copies', () => {
  const { cell, v } = spring(), one = costOf(v.s.p), { T, pH } = v.s.p;
  for (const fuel of [0, 0.01, 20]) for (const store of [0, 0.03, 1])
    for (const partial of [0, 0.1, 0.6]) for (const genome of [0, 0.75, 1]) {
      const c = cell();
      c.atp = fuel;
      c.st[AA] = c.st[NUC] = store;
      c.gAA = c.gNuc = partial;
      const q = c.load = { s: v.s, t: 0, nuc: c.sp.ph.cost.nuc * genome, n: 1 };
      const aa = () => c.st[AA] + c.gAA + q.n * one.aa;
      const nuc = () => c.st[NUC] * NUC_UNITS + c.gNuc + bodyLeft(c).nuc + q.n * one.nuc;
      const a = aa(), n = nuc();
      replicate(c, { T, pH }, 1);
      assert.ok([c.atp, c.st[AA], c.st[NUC], c.gAA, c.gNuc, q.n - 1, bodyLeft(c).nuc].every(x => x >= 0));
      close(aa(), a);
      close(nuc(), n);
      close(fuel - c.atp, (q.n - 1) * (one.aa + one.nuc) * COPY_ATP);
    }
});

test('an infection respects the remaining genome when the host gets smaller', () => {
  const { w, host: c, v } = spring();
  const nuc = c.sp.ph.cost.nuc, n = nuc / costOf(v.s.p).nuc;
  c.load = { s: v.s, n, nuc, t: 1 };
  c.sp.g.items.pop();
  c.sp.ph = express(c.sp.g);
  assert.ok(c.sp.ph.cost.nuc < nuc);
  w.refit(c);
  assert.equal(bodyLeft(c).nuc, 0);
  assert.equal(c.load.n, n);
  w.lyse(c);
  assert.equal(w.virions.length, Math.floor(n));
});

test('clearing an infection restores the host DNA and recovers only the remaining material', () => {
  const { host: c, v } = spring(), one = costOf(v.s.p);
  c.load = { s: v.s, n: 2, nuc: one.nuc, t: 1 };
  c.st.fill(0);
  clearInfection(c);
  clearInfection(c);
  close(c.st[AA], 2 * one.aa);
  close(c.st[NUC] * NUC_UNITS, one.nuc);
  assert.equal(c.load, null);
});

test('burst size and leftover food share the same paid viral material after mutation', () => {
  const { w, cell, v } = spring();
  w.life.set(v.s.k, { strains: [], list: [] });
  // Force a burst mutation including an exact fit at the rounding boundary.
  for (const [from, to, n] of [[60, 62, 50], [25, 26, 78], [66, 42, 4.5], [25, 90, 1]]) {
    w.rng = Object.assign(() => 0, Rng(8), { norm: () => (to - from) / 6 });
    w.virions = [];
    const c = cell();
    v.s.p.size = from / 100;
    c.load = { s: v.s, n, nuc: c.sp.ph.cost.nuc, t: 100 };
    c.why = 'burst by a virus';
    const before = bodyLeft(c), one = costOf(v.s.p);
    const left = release(w, c);
    const funded = Math.min(Math.floor(n), Math.floor(n * from / to));
    assert.equal(w.virions.length, funded || Math.floor(n));
    assert.equal(w.virions[0].s.p.size, (funded ? to : from) / 100);
    for (const k of ['aa', 'nuc']) {
      assert.ok(left[k] >= 0);
      close(left[k] + w.virions.reduce((a, x) => a + costOf(x.s.p)[k], 0), before[k] + n * one[k]);
    }
  }
});
