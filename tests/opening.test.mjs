import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { World } from '../js/world.js';
import { BUILD } from '../js/cell.js';
import { GEO } from '../js/climate.js';
import { ecology, geology } from '../js/geology.js';
import { compileEcology } from '../js/environment.js';
import { prepareOpening, discardOpening } from '../js/opening.js';
import { webSeed } from './fixtures/cells.mjs';

const options = { start: 'fermenter', seed: 'play617', name: 'Test' };

test('swimming pace is independent of the biological and planetary clocks', () => {
  const { swimSecondsPerMyr, ...old } = geology.ecology;
  assert.equal(compileEcology(old).swimSecondsPerMyr, 1);
  assert.equal(compileEcology(old).ticksPerYear, ecology.ticksPerYear);
  for (const bad of [0, -1, Infinity, '2'])
    assert.throws(() => compileEcology({ ...old, swimSecondsPerMyr: bad }), /swimSecondsPerMyr/);

  const w = new Game({ ...options, webSeed }).world, p = w.planet;
  let elapsed = 0, sampled = 0;
  p.work = () => {};
  p.step = dt => { elapsed += dt; p.t += dt; };
  w.recycle = dt => { sampled += dt; };
  for (const fraction of [0, 0.5, 1]) {
    const c = w.player;
    for (const b of BUILD) c[b.g] = fraction * c.sp.ph.cost[b.k];
    c.atp = 0;
    w.step(0.02);
  }
  assert.ok(Math.abs(elapsed * GEO.myr - 0.06 / swimSecondsPerMyr) < 1e-12);
  assert.ok(Math.abs(sampled - 0.06) < 1e-12);
});

test('the title animates the local water without running planetary chemistry or assays', () => {
  const world = new World('mat', 'shallows');
  world.planet.work = world.planet.step = () => assert.fail('ran the background planet on the title');
  world.populate(5, null, true);
  for (let i = 0; i < 40; i++) world.step(1 / 60);
  assert.ok(world.t > 0.5 && world.cells.length);
  assert.equal(world.planet.t, 0);
});

test('cyanobacterium startup resolves the first activity transient without solving every oversized trial', () => {
  const p = new Game({ ...options, start: 'phototroph', seed: 'play8', webSeed }).world.planet;
  const factor = p.bulk.factor.bind(p.bulk);
  let count = 0;
  p.bulk.factor = () => { count++; factor(); };
  const expected = p.openingStep();
  const result = p.solveOpening();
  assert.equal(result.h, expected);
  assert.ok(!p.bulk.skipped && p.bulk.substeps > 0);
  assert.ok(count < 350, `opening took ${count} factorizations`);
});

test('opening chemistry matches an ordinary step and the planet catches up without dropping time', async t => {
  const original = new Game(options), p = original.world.planet;
  const prepared = { ...options, webSeed: original.web.seed }, founders = new Map();
  const copy = new Game({ ...prepared, founders }), worker = copy.world.planet;
  for (const id of ['0,0', '0,2', '1,-3', '-5,8']) assert.deepEqual(copy.web.tile(id), original.web.tile(id));

  // Count work instead of asserting a wall time. The iron / phosphate
  // oscillation used to require over 4,000 factorizations on this seed.
  const factor = worker.bulk.factor.bind(worker.bulk);
  let count = 0;
  worker.bulk.factor = () => { count++; factor(); };
  const result = structuredClone(worker.solveOpening());
  assert.ok(count < 2000, `opening took ${count} factorizations`);
  assert.ok(!worker.bulk.skipped);
  p.step(0.5);

  const snapshot = structuredClone(founders);
  const search = t.mock.method(World.prototype, 'newKind', () => assert.fail('repeated founder search'));
  const live = new Game({ ...prepared, founders: snapshot }).world.planet;
  search.mock.restore();
  assert.deepEqual(snapshot, founders);
  assert.deepEqual(live.bulk.order.map(x => x.c), result.initial);
  assert.deepEqual(live.everyone().map(s => s.g), worker.everyone().map(s => s.g));
  assert.ok(live.everyone().every(s => !s.id || !worker.everyone().some(w => w.id === s.id)));
  const { promise, resolve } = Promise.withResolvers();
  const waiting = live.waitForOpening(promise);
  live.step(1.25);
  assert.equal(live.t, 0);
  const saved = live.save();
  const loaded = new World('restore', 'mud').planet;
  loaded.load(saved);
  assert.equal(loaded.due, 1.25);
  resolve(result);
  await waiting;
  const ordinary = live.bulk.step;
  live.bulk.step = () => assert.fail('repeated the opening solve');
  live.step(0);
  assert.equal(live.t, 0.5);
  assert.equal(live.due, 0.75);
  assert.deepEqual(live.save(), { ...p.save(), due: 0.75 });
  assert.deepEqual(live.dead, p.dead);
  assert.deepEqual(live.bulk.order.map(x => x.c), p.bulk.order.map(x => x.c));
  assert.deepEqual(live.flows.map(x => x.moved), p.flows.map(x => x.moved));
  assert.deepEqual(live.burns.map(x => x.ran), p.burns.map(x => x.ran));
  for (const k in live.lives) assert.deepEqual(live.lives[k].opening(), p.lives[k].opening());
  assert.deepEqual(live.everyone().map(s => s.mass), p.everyone().map(s => s.mass));
  live.step(0.05);
  assert.equal(live.t, 0.5);
  live.bulk.step = ordinary;
  live.step(0.05);
  assert.equal(live.t, 1);
  assert.ok(Math.abs(live.t + live.due - 1.35) < 1e-12);

  const changed = new Game(prepared).world.planet;
  await changed.waitForOpening(Promise.resolve(result));
  changed.everyone()[0].pop++;
  const before = changed.sea.c.slice();
  let request;
  changed.solver = { solve(input) { request = input; return new Promise(() => {}); } };
  changed.bulk.step = () => assert.fail('retried a stale opening on the swimming thread');
  changed.step(0.5);
  assert.equal(request.t, 0);
  assert.equal(changed.t, 0);
  assert.equal(changed.due, 0.5);
  assert.equal(changed.opening, null);
  assert.deepEqual(changed.sea.c, before);
});

test('a save during startup can prepare its own opening and older saves can regenerate the web', async () => {
  const game = new Game({ ...options, start: 'heterotroph' });
  game.world.planet.step(0.25);
  const save = JSON.stringify(game.save());
  const old = JSON.parse(save);
  delete old.webSeed;
  delete old.planet.due;
  const reloaded = Game.load(old);
  assert.equal(reloaded.web.seed, game.web.seed);
  assert.equal(reloaded.world.planet.due, 0);

  const result = structuredClone(Game.load(JSON.parse(save)).world.planet.solveOpening());
  const restored = Game.load(JSON.parse(save)).world.planet;
  restored.bulk.step = () => assert.fail('repeated chemistry when resuming');
  const worker = new World('restored', 'open').planet;
  const solves = [];
  restored.solver = { async solve(input) {
    solves.push([input.t, input.h]);
    return structuredClone(worker.solveStep(structuredClone(input)));
  } };
  await restored.waitForOpening(Promise.resolve(result));
  restored.step(0.2);
  assert.equal(restored.t, 0);
  restored.step(0.05);
  assert.ok(result.h > 0 && result.h < 0.5);
  assert.equal(restored.t, result.h);
  // Resume at the end of the paid opening on the rapid oxygen clock.
  assert.deepEqual(solves, [[result.h, 0.125]]);
  for (let trial = 0; restored.pendingStep && trial < 1024; trial++) {
    await Promise.resolve();
    restored.step(0);
    assert.ok(restored.t >= result.h);
  }
  assert.ok(!restored.pendingStep);
  let covered = result.h;
  for (const [start, h] of solves) {
    assert.equal(start, covered);
    assert.ok(h > 0 && h <= 0.125);
    covered += h;
  }
  assert.equal(covered, 0.5);
  assert.equal(restored.t, 0.5);
  assert.equal(restored.due, 0);
});

test('changing seeds cancels old work and a worker failure releases both waiters', async t => {
  const workers = [];
  const previous = globalThis.Worker;
  t.after(() => {
    discardOpening();
    if (previous === undefined) delete globalThis.Worker;
    else globalThis.Worker = previous;
  });
  globalThis.Worker = class {
    constructor() { workers.push(this); }
    postMessage() {}
    terminate() { this.stopped = true; }
  };
  const a = prepareOpening(options);
  assert.equal(prepareOpening({ ...options, name: 'Renamed' }), a);
  const b = prepareOpening({ ...options, seed: 'new' });
  assert.equal(workers[0].stopped, true);
  assert.equal(await a.initial, null);
  assert.equal(await a.chemistry, null);
  const initial = { webSeed: 0, founders: new Map() };
  workers[1].onmessage({ data: initial });
  assert.deepEqual(await b.initial, initial);
  assert.ok(!workers[1].stopped);
  workers[1].onmessage({ data: { opening: { seed: 'new' } } });
  assert.deepEqual(await b.chemistry, { seed: 'new' });
  assert.equal(workers[1].stopped, true);
  const c = prepareOpening(options);
  workers[2].onerror();
  assert.equal(await c.initial, null);
  assert.equal(await c.chemistry, null);
});

for (const start of ['acetogen', 'phototroph', 'heterotroph', 'sulfur']) {
  test(`background chemistry matches synchronous budgets, deaths and births for ${start}`, async () => {
    const a = new Game({ ...options, start, webSeed }).world.planet;
    const b = new Game({ ...options, start, webSeed }).world.planet;
    const worker = new World('other', 'shallows').planet;
    worker.ground = () => assert.fail('rebuilt starting reservoirs for an existing world');
    b.solver = { async solve(input) { return structuredClone(worker.solveStep(structuredClone(input))); } };
    b.bulk.step = () => assert.fail('blocked the swimming thread');
    for (let i = 0; i < 4; i++) {
      a.work(Infinity);
      b.work(Infinity);
      const before = b.save(), viruses = () => [...b.world.life.values()].map(l => l.strains.map(v => v.pop));
      const populations = viruses();
      b.step(0.5);
      b.step(0.1);
      assert.deepEqual(viruses(), populations);
      assert.deepEqual(b.save(), { ...before, due: before.due + 0.5 + 0.1 });
      await Promise.resolve();
      b.step(0);
      if (i === 0 && a.oxicStart) {
        assert.ok(b.world.life.has('open'));
        assert.equal(b.t, a.openingStep());
        assert.equal(b.t + b.due, 0.6);
      }
      // A competition transient can require several worker round trips
      // even after the opening. Compare at the same planetary time.
      for (let trial = 0; b.pendingStep && trial < 1024; trial++) {
        await Promise.resolve();
        b.step(0);
      }
      assert.ok(!b.pendingStep);
      a.step(0.5);
      const state = p => [p.t, p.inventory.mol, p.bulk.order.map(pool => pool.c), p.dead,
        p.everyone().map(s => [s.pop, s.mass]), [...p.world.life.values()].map(l => l.strains.map(v => v.pop))];
      assert.deepEqual(state(b), state(a));
      assert.ok(Math.abs(b.t + b.due - 0.6 * (i + 1)) < 1e-12);
    }
  });
}

test('a stale solve cannot overwrite a changed population and a failed worker loses no time', async () => {
  const p = new Game({ ...options, webSeed }).world.planet;
  const solver = new World('worker', 'shallows').planet;
  p.solver = { async solve(input) { return solver.solveStep(structuredClone(input)); } };
  p.step(0.5);
  p.everyone()[0].pop++;
  await Promise.resolve();
  p.step(0);
  assert.equal(p.t, 0);
  assert.equal(p.due, 0.5);
  p.solver = { async solve() { return null; } };
  p.step(0);
  await Promise.resolve();
  assert.equal(p.solver, null);
  p.step(1);
  assert.equal(p.t, 0.5);
  assert.equal(p.due, 1);
});

test('a rejected opening or background solve releases the waiter without spending time', async () => {
  const p = new World('rejected', 'open').planet;
  const stopped = () => Promise.reject(Error('worker stopped'));
  await p.waitForOpening(stopped());
  assert.equal(p.waiting, false);
  assert.equal(p.opening, null);
  p.solver = { solve: stopped };
  p.step(0.5);
  assert.ok(p.pendingStep);
  await Promise.resolve();
  assert.equal(p.pendingStep, null);
  assert.equal(p.solver, null);
  assert.equal(p.t, 0);
  assert.equal(p.due, 0.5);
});

test('a cyanobacterium keeps swimming while a slow step stays in flight', () => {
  const w = new Game({ ...options, start: 'phototroph', seed: 'play8', webSeed }).world;
  const p = w.planet, start = w.t;
  let requests = 0;
  p.solver = { solve() { requests++; return new Promise(() => {}); } };
  p.bulk.step = () => assert.fail('chemistry ran on the swimming thread');
  for (let frame = 0; frame < 150; frame++) w.step(1 / 60);
  assert.equal(requests, 1);
  assert.equal(p.t, 0);
  assert.ok(Math.abs(w.t - start - 2.5) < 1e-10);
  const due = p.save().due;
  assert.ok(Math.abs(due * GEO.myr * ecology.swimSecondsPerMyr - 2.5) < 1e-10);
});

test('background settlement yields between founders without exposing half a habitat', () => {
  const w = new World('settlement', 'shallows'), p = w.planet;
  p.t = p.next;
  const make = w.newKind.bind(w);
  let count = 0, site;
  w.newKind = (...args) => { count++; site = args[1]; return make(...args); };
  p.work(0);
  assert.equal(count, 1);
  assert.equal(w.life.size, 0);
  p.work(Infinity);
  assert.equal(w.life.get(site).list.length, count);
  assert.ok(count > 1);
  assert.equal(p.settling, null);

  p.t = p.next;
  p.work(0);
  const visible = w.settlers(site, p.near[site]);
  w.life.set(site, visible);
  p.work(Infinity);
  assert.equal(w.life.get(site), visible);
});
