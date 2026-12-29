import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLDS } from '../js/chem.js';
import { BUILD, newCell } from '../js/cell.js';
import { Game, REMOVE_COST } from '../js/game.js';
import { placeCost, TYPES } from '../js/parts.js';
import { neighbours } from '../js/web.js';
import { webSeed } from './fixtures/cells.mjs';

function draft(bare = true) {
  const m = new Game({ start: 'fermenter', name: 'test', seed: 'editor', webSeed, bare });
  const w = m.world;
  if (bare) {
    w.player = newCell(m.sp, 0, 0);
    w.evolve = () => [];
  }
  divide(m);
  return m;
}

function divide(m) {
  const p = m.world.player;
  for (const b of BUILD) p[b.g] = m.sp.ph.cost[b.k];
  assert.ok(m.divide());
}

const spot = p => TYPES[p.type].cat === 'internal' ? { x: 0, y: 0 } : { s: 0.25 };
const next = m => neighbours(m.web, '0,0').find(t => !m.web.unlocked[t.part.id]).part;
const state = m => JSON.stringify([m.mp, m.spent, m.g.items, m.g.wall, m.g.extra, m.web.unlocked, m.won]);

test('a refund belongs to the placed copy through moves, removals and a saved draft', () => {
  const m = draft(false), p = m.g.items[0].p, start = m.mp;
  assert.ok(m.place(p, spot(p)));
  assert.equal(m.mp, start - placeCost(p));
  assert.ok(m.remove(0));
  const i = m.g.items.length - 1;
  assert.ok(m.move(i, { s: 0.5 }));
  const r = Game.load(JSON.parse(JSON.stringify(m.save())));
  assert.ok(r.remove(i));
  assert.equal(r.mp, start - REMOVE_COST);
  assert.equal(r.spent, REMOVE_COST);
  assert.ok(r.undo());
  assert.ok(r.closeEditor());
  assert.ok(!r.undo() && !r.redo() && !r.closeEditor() && !r.remove(i));
  assert.equal(r.gen, 2);
  divide(r);
  assert.ok(r.remove(i));
  assert.equal(r.mp, start + r.gained - placeCost(p) - 2 * REMOVE_COST);
});

test('editing a smaller cell recovers excess stores and unfinished building blocks once', () => {
  const m = draft(), w = m.world, p = w.player, [sister] = m.kin;
  for (const field of w.F) field.fill(0);
  for (const c of [p, sister]) c.st.set(m.sp.ph.caps);
  for (const b of BUILD) sister[b.g] = m.sp.ph.cost[b.k] * 0.98;
  const stock = () => w.F.map((field, i) => {
    const b = BUILD.find(b => b.i === i);
    const copying = b ? sister[b.g] / b.per : 0;
    return field.reduce((n, v) => n + v * HOLDS[i], copying + p.st[i] + sister.st[i]);
  });
  const before = stock();
  assert.ok(m.remove(0) && m.remove(0) && m.closeEditor());
  const after = stock();
  assert.ok(sister.grow >= 0.98);
  assert.ok(w.F.some(field => field.some(v => v > 0)));
  for (const [i, n] of after.entries()) {
    assert.ok(Math.abs(n - before[i]) < 1e-6 * before[i] + 1e-12);
    for (const c of [p, sister]) assert.ok(c.st[i] <= m.sp.ph.caps[i]);
  }
  w.refit(sister);
  assert.deepEqual(stock(), after);
});

test('a rejected edit leaves points, genome and redo untouched', () => {
  const m = draft(), p = next(m);
  assert.ok(m.unlock(p.id) && m.undo());
  const before = state(m);
  const own = m.g.items[0].p;
  for (const bad of [-1, m.g.items.length, NaN, 0.25, '0']) {
    assert.equal(m.remove(bad), false);
    assert.equal(m.move(bad, { s: 0 }), false);
  }
  for (const id of [null, '1', '00,1', '0,0', '90000000,0']) assert.equal(m.unlock(id), false);
  assert.equal(m.place(p, spot(p)), false); // selection retained by a stale UI after Undo
  assert.equal(m.place({ ...own }, spot(own)), false);
  assert.equal(m.place(own, { s: NaN }), false);
  assert.equal(m.move(0, { s: Infinity }), false);
  assert.equal(m.setExtra(0.5), false);
  assert.equal(m.setWall(NaN), false);
  assert.equal(m.divide(), false);
  assert.equal(state(m), before);
  assert.ok(m.redo() && m.place(p, spot(p)));
});

test('repeated clicks coalesce only while uninterrupted', () => {
  const m = draft(), click = {}, { nm } = m.g.wall;
  assert.ok(m.setWall(nm + 2, click) && m.setWall(nm + 4, click));
  assert.ok(m.undo());
  assert.equal(m.g.wall.nm, nm);
  assert.ok(m.setWall(nm + 2, click));
  assert.equal(m.redo(), false);
  assert.ok(m.setExtra(1));
  assert.ok(m.setWall(nm + 4, click));
  assert.ok(m.undo());
  assert.equal(m.g.wall.nm, nm + 2);
  assert.equal(m.g.extra, 1);
});

test('every short edit sequence conserves points and has an exact inverse', () => {
  const m = draft(), p = m.g.items[0].p, tile = next(m);
  const total = m.mp + m.spent, base = JSON.stringify(m.sp.g);
  const edits = [
    () => m.place(p, spot(p)), () => m.remove(m.g.items.length - 1),
    () => m.move(0, { s: 0.4 }), () => m.setExtra(1 - m.g.extra),
    () => m.setWall(m.g.wall.nm + 2), () => m.setWallType('bare'),
    () => m.unlock(tile.id), () => m.place(tile, spot(tile)),
  ];
  function check(depth) {
    const before = state(m);
    for (const edit of edits) {
      if (edit()) {
        assert.ok(m.mp >= 0 && m.spent >= 0 && m.mp + m.spent === total);
        assert.equal(JSON.stringify(m.sp.g), base);
        const after = state(m);
        assert.ok(m.undo());
        assert.equal(state(m), before);
        assert.ok(m.redo());
        assert.equal(state(m), after);
        if (depth > 1) check(depth - 1);
        assert.ok(m.undo());
      }
      assert.equal(state(m), before);
    }
  }
  check(3);
});

test('a saved draft retains undo and redo without sharing mutable state', () => {
  const m = draft(false), original = state(m), p = next(m);
  assert.ok(m.setExtra(1));
  const midway = state(m);
  assert.ok(m.unlock(p.id) && m.place(p, spot(p)));
  const after = state(m);
  assert.ok(m.undo() && m.undo());
  const saved = m.save(), encoded = JSON.stringify(saved);
  const a = Game.load(saved), b = Game.load(JSON.parse(encoded));
  assert.ok(a.redo() && a.redo());
  assert.equal(state(a), after);
  assert.ok(b.undo());
  assert.equal(state(b), original);
  assert.equal(state(m), midway);
  m.told.new = true;
  a.history[0].gen++;
  assert.equal(JSON.stringify(saved), encoded);
  assert.throws(() => { a.mp = 1; }, TypeError);
  assert.throws(() => { a.g.items.pop(); }, TypeError);
  assert.throws(() => { a.g.items[0].paid = 1; }, TypeError);
});

test('a loaded budget cannot become negative or fund an unearned refund', () => {
  const saved = draft(false).save();
  assert.throws(() => Game.load({ ...saved, mp: -1 }), /mutation points/);
  saved.g.i[0].paid = saved.spent + 1;
  assert.throws(() => Game.load(saved), /spending/);
});
