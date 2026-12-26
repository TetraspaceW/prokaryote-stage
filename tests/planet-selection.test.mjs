import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world.js';
import { ReactionSum } from '../js/cell.js';
import { IX, NF } from '../js/chem.js';

function setup() {
  const w = new World('selection', 'shallows'), p = w.planet;
  const l = w.settlers('open', p.near.open);
  w.life.set('open', l);
  l.list.length = 2;
  const life = p.lives.open;
  for (const s of l.list) {
    const body = new Float64Array(NF);
    body[IX.fe2] = 1;
    s.pop = 120;
    s.mass = body.map(n => n * s.pop);
    s.ex = { q: new ReactionSum().exchange(1, 0.1, body, 0), c: new Float64Array(NF).fill(1) };
    s.dying = 0.05;
  }
  life.pool.c[IX.fe2] = 1;
  return { w, p, l, life, s: l.list[0] };
}

test('offscreen selection receives committed copies, deaths and cell-minutes once', () => {
  const { p, l, life, s } = setup();
  p.lifeScale = 350000;
  life.record(); // initial clumps
  life.flow(() => {}); // solver trial
  life.record(null, 0.25);
  life.pool.c[IX.fe2] = 0.5;
  life.record(null, 0.25, true);
  assert.equal(l.did.size, 0);
  p.births();
  p.births(); // no new accepted chemistry
  assert.deepEqual(l.did.get(s), { t: 1, tg: 1, up: 4.5, dead: 3 });
  assert.equal(s.pop, 121.5);
  assert.equal(l.births, 9);
  assert.equal(l.waited, 0);
});

test('headless biomes learn from extinct and surviving species before mutation', () => {
  const { w, p, l, life, s } = setup();
  // One species loses its whole population in the accepted step.
  s.ex.q = new ReactionSum().exchange(1, 0, new Float64Array(NF), 0, 0.5);
  s.dying = 0;
  life.record(null, 0.5);
  p.births();
  assert.equal(s.pop, 0);
  assert.equal(l.did.get(s).dead, 120);
  const catchUp = w.catchUp.bind(w);
  let checked = false;
  w.catchUp = biome => {
    assert.equal(biome.list.includes(s), false);
    assert.equal(biome.did.size, 0);
    assert.equal(biome.births, 0);
    assert.equal(biome.sel.births, 6);
    // Intercept weights for two observations of one cell-minute each.
    assert.equal(biome.sel.grow.D[0], 10);
    assert.equal(biome.sel.die.D[0], 20);
    checked = true;
    return catchUp(biome);
  };
  w.ring = 1;
  p.evolve();
  assert.ok(checked);
});

test('visible biomes retain only their local cell observations', () => {
  const { w, p, l, life, s } = setup();
  w.share = { open: 0.2 };
  const local = { t: 2, tg: 1, up: 1, dead: 1 };
  l.did.set(s, { ...local });
  l.births = 1;
  life.record(null, 0.5);
  p.births();
  assert.equal(s.pop, 123);
  assert.equal(l.did.size, 1);
  assert.deepEqual(l.did.get(s), local);
  assert.equal(l.births, 1);
  w.learn(l);
  const learned = l.sel.save();
  p.evolve();
  assert.deepEqual(l.sel.save(), learned);
});
