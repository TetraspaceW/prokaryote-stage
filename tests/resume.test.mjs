import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, CONJ_MP, MP_GEN } from '../js/game.js';
import { AA, GLC, NUC, BUILD, contents, live, newCell } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { SaveSlot } from '../js/saves.js';
import { stepViruses } from '../js/virus.js';
import { Rng } from '../js/util.js';
import { webSeed } from './fixtures/cells.mjs';

const play = () => new Game({ start: 'fermenter', seed: 'resume', name: 'test', webSeed });
const resume = m => Game.load(JSON.parse(JSON.stringify(m.save())));

test('new fermenters can digest sugar flakes and legacy saves retain their old starting web', () => {
  const fresh = play();
  assert.equal(fresh.sp.ph.sec[0].p.agent, 'glycosidase');
  assert.equal(resume(fresh).startTiles, 3);
  const old = new Game({ start: 'fermenter', startTiles: 2, seed: 'resume', name: 'test', webSeed });
  const data = JSON.parse(JSON.stringify(old.save()));
  delete data.startTiles;
  const restored = resume(Game.load(data));
  assert.equal(restored.startTiles, 2);
  assert.equal(restored.sp.ph.sec.length, 0);
  assert.deepEqual(restored.web.unlocked, old.web.unlocked);
});

test('resuming a depleted patch gives no starter food, healing or cooldown reset', () => {
  const m = play(), w = m.world, p = w.player;
  for (const stock of Object.values(w.remains)) {
    stock.flake.fill(0);
    stock.well.fill(0);
  }
  for (let i = 0; i < w.F.length; i++) w.F[i].set(w.B[i]);
  Object.assign(p, { hp: 0.75, cd: 0.63, dir: 0.2, shield: 0.9, slow: 2, atp: 0, gAA: 1 });
  p.st.fill(0);
  m.sensed = { [AA]: true };
  m.lastBirth = [p.x + 5, p.y - 7];
  const r = resume(m), q = r.world.player;
  for (const k of ['x', 'y', 'hp', 'cd', 'dir', 'shield', 'slow', 'atp', 'gAA']) assert.equal(q[k], p[k], k);
  assert.deepEqual(q.st, p.st);
  assert.deepEqual(r.lastBirth, m.lastBirth);
  assert.deepEqual(r.sensed, m.sensed);
  for (const i of [AA, GLC, NUC]) assert.deepEqual(r.world.F[i], r.world.B[i]);
  assert.equal(r.rebirth(), false);
});

test('an almost-complete body cannot divide, even if its total rounds up', () => {
  const m = play(), w = m.world, p = w.player, cost = p.sp.ph.cost;
  const empty = { ...m.sp.home, light: 0, conc: () => 0, avail: () => 0, give() {} };
  for (const b of BUILD) p[b.g] = cost[b.k];
  p.st.fill(0);
  for (const b of BUILD) {
    if (!cost[b.k]) continue;
    for (const short of [0.0004, Number.EPSILON]) {
      p[b.g] = cost[b.k] * (1 - short);
      live(p, empty, 1 / 40);
      assert.ok(p.grow < 1);
      assert.equal(m.canDivide, false);
      assert.equal(w.divide(p), null);
      assert.equal(m.divide(), false);
    }
    p[b.g] = cost[b.k];
  }
  assert.throws(() => { p.grow = 0; }, TypeError);
  const before = contents(p), atp = p.atp;
  p.hp = 0;
  assert.equal(w.divide(p), null);
  p.hp = p.sp.ph.hpMax;
  const sister = w.divide(p);
  assert.ok(sister);
  assert.equal(p.atp + sister.atp, atp);
  const left = contents(p), right = contents(sister);
  for (const [i, n] of before.entries()) assert.equal(left[i] + right[i], n);
  assert.equal(w.divide(p), null);
  assert.equal(w.divide(sister), null);
});

test('one completed copy earns its plasmid bonuses once across a save', () => {
  const m = play(), p = m.world.player;
  m.world.conj = { 12: 1, 13: 1 };
  for (const b of BUILD) p[b.g] = p.sp.ph.cost[b.k];
  const r = resume(m);
  assert.ok(r.canDivide && r.divide());
  assert.equal(r.gained, MP_GEN + p.sp.ph.mpBonus + 2 * CONJ_MP);
  assert.deepEqual(r.world.conj, {});
  assert.equal(r.divide(), false);
  assert.equal(r.mp, m.mp + r.gained);
});

test('the death screen keeps its chosen successor even if the local sample changes', () => {
  const m = play(), w = m.world, p = w.player;
  p.hp = 0; p.dead = true; p.why = 'starved of energy';
  const sister = newCell(m.sp, p.x + 2, p.y);
  sister.st[GLC] = 0.123;
  w.cells = [sister];
  const saved = resume(m);
  assert.equal(saved.phase, 'dead');
  assert.equal(saved.world.player.why, p.why);
  assert.equal(saved.rebirth(), 'sister');
  assert.equal(saved.world.player.st[GLC], sister.st[GLC]);
  assert.equal(saved.rebirth(), false);
  assert.equal(saved.deaths, 1);
  w.cells = [];
  const alone = resume(m);
  assert.equal(alone.phase, 'dead');
  assert.equal(alone.rebirth(), 'spore');
});

test('a virus keeps the same regional identity from docking through infection and reload', () => {
  const m = play(), w = m.world, c = w.player;
  const receptor = m.g.items.find(it => it.p.type === 'movement').p;
  const p = makePart('virus', { T: 32, pH: 7, on: receptor.kind, fit: receptor.seed, size: 0.5 }, Rng(8));
  const k = m.sp.home.k, s = { p, k, pop: 0 };
  const id = w.life.get(k).strains.push(s) - 1;
  w.virions.push({ s, x: c.x, y: c.y, c, at: [0, 0.5, 0], n: 5, t: 1.49 });
  const a = resume(m), v = a.world.virions.find(x => x.c === a.world.player);
  assert.equal(v.s, a.world.life.get(k).strains[id]);
  // A free virion can query the window before the first simulation step.
  assert.ok(a.world.near(v.x, v.y, 3).includes(a.world.player));
  stepViruses(a.world, 0.02);
  const b = resume(a), load = b.world.player.load;
  assert.equal(load.s, b.world.life.get(k).strains[id]);
  assert.equal(load.n, a.world.player.load.n);
  assert.ok(!b.world.virions.some(x => x.c === b.world.player));
});

test('a failed write keeps the newest checkpoint until storage recovers', () => {
  const snapshot = gen => ({ name: 'test', gen, planet: {} });
  const state = new Map(), storage = {
    getItem: key => state.get(key) ?? null,
    setItem(key, value) {
      if (state.has(key)) throw Error('full');
      state.set(key, value);
    },
  };
  const slot = new SaveSlot('mod', () => storage);
  assert.deepEqual(slot.read(), {});
  slot.write(snapshot(1));
  assert.equal(slot.temporary, false);
  slot.write(snapshot(2));
  slot.write(snapshot(3));
  assert.deepEqual(slot.read(), { data: snapshot(3), temporary: true });
  assert.equal(JSON.parse(state.get('mod')).gen, 1);
  state.clear();
  slot.write(snapshot(4));
  assert.deepEqual(slot.read(), { data: snapshot(4) });
  assert.equal(slot.temporary, false);
  assert.deepEqual(new SaveSlot('other', () => storage).read(), {});
  const blocked = new SaveSlot('private', () => { throw Error('blocked'); });
  assert.deepEqual(blocked.read(), { temporary: true });
  blocked.write(snapshot(5));
  assert.deepEqual(blocked.read(), { data: snapshot(5), temporary: true });
});

test('a broken summary cannot stop the title loading or destroy the old save', () => {
  for (const raw of ['{', 'null', '{}', '{"name":5,"gen":2,"planet":{}}']) {
    const slot = new SaveSlot('test', () => ({ getItem: () => raw, setItem: () => assert.fail() }));
    assert.deepEqual(slot.read(), { invalid: true });
  }
});
