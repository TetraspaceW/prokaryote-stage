import test from 'node:test';
import assert from 'node:assert/strict';
import { decay, LASTS, poweredBurst, coloniseViruses, infects, sweptVolume } from '../js/virus.js';
import { BIOME, SUN } from '../js/biomes.js';
import { WATERS } from '../js/hydrology.js';
import { Transfer } from '../js/bulk.js';
import { World, biota } from '../js/world.js';
import { CellBudget, ReactionSum, COPY_ATP, brownian, MIN_COPY_SECONDS } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { Selection, TRAITS } from '../js/selection.js';
import { HOLDS, IX, NF, RX } from '../js/chem.js';
import { antenna, enzymeGenome, fermenter, richWater } from './fixtures/cells.mjs';

// The water enters a settled plan on every trial, so food that comes back restarts a pathway without a new plan.
test('a returning trace substrate can restart an inactive metabolic pathway', () => {
  const w = new World('trace', 'open'), p = w.planet, s = fermenter(w, 'open');
  const at = richWater();
  at.c[IX.o2] = 0; // Isolate glucose recovery from oxygen damage to the fermenter.
  // The patch may show different food from the water being debited.
  w.expect = () => ({ ...at, c: new Float64Array(NF) });
  function measure() {
    const water = p.water.open;
    for (let i = 0; i < NF; i++) water.c[i] = at.c[i] * water.depth / water.holds(i);
    return p.freshen(s);
  }
  function fed(glucose) {
    at.c[IX.glc] = glucose;
    assert.equal(measure(), false);
    const budget = new CellBudget(s.ex.q);
    budget.evaluate(at.c, at.c);
    return budget;
  }
  at.c[IX.glc] = 0;
  measure();
  assert.equal(s.ex.q.rate, 0);
  assert.equal(fed(0).rate, 0);
  const restarted = fed(0.007);
  assert.ok(restarted.rate > 0 && restarted.net[IX.glc] < 0);
  assert.equal(fed(0).rate, 0);
});

test('light, heat and acidity change a resident even when all solutes stay fixed', () => {
  const w = new World('habitat', 'open'), p = w.planet;
  const g = enzymeGenome('co2+h2o>glc+o2', { source: 'light', wall: { type: 'peptidoglycan', nm: 4 } });
  g.items.push(antenna()); // A bare centre spends its limited light on maintenance.
  const s = { home: { k: 'open' }, g, pop: 1, mass: new Float64Array(NF) };
  const at = richWater();
  p.water.open.c.fill(0.1);
  p.water.open.c[IX.o2] = 0;
  p.water.open.c[IX.glc] = 0;
  w.expect = () => ({ ...at, c: at.c.slice() });
  at.light = SUN;
  p.freshen(s);
  const bright = s.ex.q[IX.o2];
  assert.ok(bright > 0);
  assert.equal(p.freshen(s), false);
  for (const [what, value] of [['light', 0], ['T', 95], ['pH', 2]]) {
    const saved = at[what];
    at[what] = value;
    assert.equal(p.freshen(s), true, what);
    assert.equal(s.ex.q[IX.o2], 0, what);
    at[what] = saved;
    p.freshen(s);
    assert.equal(s.ex.q[IX.o2], bright, what);
  }
});

function changingPopulation() {
  const w = new World('replacement', 'open'), p = w.planet;
  p.t = 90;
  // Supply more than a patchful of biomass to isolate replacement timing.
  for (const i of [IX.glc, IX.aa, IX.nuc, IX.fa]) p.water.mat.c[i] = 0.01;
  const s = fermenter(w, 'mat'), parent = s.g;
  w.life.set('mat', biota({ list: [s] }));
  p.freshen(s);
  s.g = enzymeGenome('glc+o2>co2+h2o');
  p.transition(s, parent);
  p.freshen(s);
  // Use finite attachment space so the first interval retires the parental
  // cohort, irrespective of which resources limit the new metabolism.
  s.ex.q = new ReactionSum().exchange(1, 0.1, s.ex.q.body, 0);
  return { p, s, parent };
}

test('only the observed oxygen change carries across a change in metabolism', () => {
  for (const fraction of [0.99, 0.5]) {
    const { p } = changingPopulation();
    p.air.c[IX.o2] = 0.01;
    p.acceptTrial = h => {
      p.air.c[IX.o2] *= fraction;
      p.t += h;
      return true;
    };
    p.due = 0.5;
    assert.ok(p.advance(0));
    assert.ok(p.stepLeft > 0.49);
    // Extrapolating even the 1% loss across the remaining time
    // would predict exhaustion under a diet that no longer applies.
    assert.equal(p.adaptiveStep(p.stepLeft), fraction === 0.99 ? p.stepLeft : 0.125);
  }
});

test('a new metabolism takes effect inside the planetary step, then the normal cadence resumes', t => {
  const { p, s, parent } = changingPopulation();
  const climate = t.mock.method(p, 'carbon');
  const births = t.mock.method(p, 'births');
  const deaths = p.deaths.bind(p), calls = [];
  p.deaths = (h, deferred) => {
    calls.push([h, s.ex.active]);
    return deaths(h, deferred);
  };
  p.step(0.5);
  assert.equal(p.t, 90.5);
  assert.equal(p.due, 0);
  assert.ok(!p.bulk.skipped);
  assert.equal(calls[0][1], parent);
  assert.ok(calls[0][0] > 0 && calls[0][0] < 0.5);
  assert.deepEqual(calls.slice(1).map(([h]) => h), [0.5 - calls[0][0]]);
  assert.ok(calls.slice(1).every(([, active]) => active === s.g));
  assert.deepEqual(climate.mock.calls.map(c => c.arguments[0]), calls.map(([h]) => h));
  assert.equal(births.mock.callCount(), calls.length);
  calls.length = 0;
  p.step(0.5);
  assert.deepEqual(calls.map(([h]) => h), [0.5]);
});

for (const [cause, h, interrupt] of [
  ['an oxygen crash', 0.5, p => { p.air.c[IX.o2] = 0; }],
  ['an incomplete short solve', 0.5 / 512, p => { p.bulk.skipped = 1; }],
]) test(cause + ' spends no stocks, cells, phages or time on either solver', async t => {
  function planet() {
    const w = new World('oxygen-retry', 'open'), p = w.planet;
    p.begin('oxic');
    p.t = 90;
    const s = fermenter(w, 'open'), receptor = s.g.items[0].p;
    const virus = makePart('virus', { ...s.home, on: receptor.rx, fit: receptor.seed }, w.rng);
    w.life.set('open', biota({ list: [s], strains: [{ p: virus, k: 'open', pop: 1 }] }));
    p.freshen(s);
    return p;
  }
  const reference = planet(), local = planet(), live = planet();
  const worker = new World('worker', 'open').planet;
  live.solver = { async solve(input) {
    const [, hosts] = input.life.find(([k]) => k === 'open');
    assert.ok(hosts[0].aggregation > 0);
    return structuredClone(worker.solveStep(structuredClone(input)));
  } };
  // Interrupt the first trial after real chemistry has changed the pools
  // and recorded provisional population changes.
  local.stepLimit = live.stepLimit = h;
  for (const p of [local, worker]) {
    const solve = p.bulk.step.bind(p.bulk);
    p.bulk.step = (...args) => {
      const result = solve(...args);
      if (!args[2]) {
        p.bulk.step = solve;
        interrupt(p);
      }
      return result;
    };
  }
  reference.stepLimit = h / 4;
  reference.step(0.5);
  const trials = t.mock.method(local, 'acceptTrial');
  local.step(0.5);
  if (h === 0.5) assert.deepEqual(trials.mock.calls.map(call => call.arguments[0]),
    [0.5, 0.125, 0.125, 0.125, 0.125]);
  live.step(0.5);
  await Promise.resolve();
  live.step(0);
  assert.equal(live.t, 90);
  assert.equal(live.due, 0.5);
  assert.equal(live.pendingStep.h, h / 4);
  assert.equal(live.world.life.get('open').strains[0].pop, 1);
  for (let i = 0; live.pendingStep && i < 256; i++) {
    await Promise.resolve();
    live.step(0);
  }
  assert.ok(!live.pendingStep);
  assert.ok(!local.bulk.skipped && !worker.bulk.skipped);
  const state = p => [p.t, p.due, p.bulk.order.map(pool => pool.c), p.inventory.mol, p.dead, p.excreted,
    p.everyone().map(s => [s.pop, s.mass]), p.world.life.get('open').strains.map(v => v.pop)];
  assert.ok(reference.oxygen() > 0);
  assert.deepEqual(state(local), state(reference));
  assert.deepEqual(state(live), state(reference));
});

test('worker and synchronous transitions commit identical budgets and preserve unfinished time', async () => {
  const a = changingPopulation().p, b = changingPopulation().p;
  const worker = new World('worker', 'open').planet;
  b.solver = { async solve(input) { return structuredClone(worker.solveStep(structuredClone(input))); } };
  a.step(0.5);
  b.step(0.5);
  await Promise.resolve();
  b.step(0);
  assert.ok(b.t > 90 && b.t < 90.5 && b.pendingStep);
  const saved = b.save(), restored = new World('loaded', 'open').planet;
  restored.load(saved);
  assert.equal(restored.stepLeft, 90.5 - b.t);
  assert.equal(restored.stepLimit, b.stepLimit);
  assert.equal(restored.t + restored.due, 90.5);
  for (let i = 0; b.pendingStep && i < 20; i++) {
    await Promise.resolve();
    b.step(0);
  }
  assert.equal(b.pendingStep, null);
  assert.deepEqual(b.save(), a.save());
  assert.deepEqual(b.dead, a.dead);
  assert.deepEqual(b.excreted, a.excreted);
  assert.deepEqual(b.everyone().map(s => [s.pop, s.mass]), a.everyone().map(s => [s.pop, s.mass]));
});

function setup(k = 'open') {
  const w = new World('selection', 'shallows'), p = w.planet;
  w.expect = richWater;
  const l = biota({ list: [fermenter(w, k, -1), fermenter(w, k, -2)] });
  w.life.set(k, l);
  const life = p.lives[k];
  for (const s of l.list) {
    const receptor = s.g.items[0].p;
    const virus = makePart('virus', { ...s.home, on: receptor.rx, fit: receptor.seed }, w.rng);
    l.strains.push({ p: virus, k, pop: 1 });
    const body = new Float64Array(NF);
    body[IX.fe2] = 1;
    s.pop = 120;
    s.mass = body.map(n => n * s.pop);
    s.ex = { q: new ReactionSum().exchange(1, 0.1, body, 0), c: new Float64Array(NF).fill(1) };
    s.dying = 0.05;
  }
  life.pool.c.fill(1);
  return { w, p, l, life, s: l.list[0] };
}

test('offscreen selection receives committed copies, deaths and cell-minutes once', () => {
  const { p, l, life, s } = setup();
  p.lifeScale = 350000;
  life.record(); // initial clumps
  life.flow(() => {}); // solver trial
  life.record(null, 0.25 / p.turnover);
  life.pool.c[IX.fe2] = 0.5;
  life.record(null, 0.25 / p.turnover, true);
  assert.equal(l.did.size, 0);
  p.births();
  p.births(); // no new accepted chemistry
  const growth = 120 * Math.expm1(0.05 * 0.25);
  const steady = (120 + growth) * 0.25;
  const did = l.did.get(s);
  assert.ok(Math.abs(did.t - (growth / 0.05 + steady) / 60) < 1e-12);
  assert.ok(Math.abs(did.up - (2 * growth + 0.05 * steady)) < 1e-12);
  assert.ok(Math.abs(did.dead - (growth + 0.05 * steady)) < 1e-12);
  assert.ok(Math.abs(s.pop - 120 - growth) < 1e-12);
  assert.equal([...l.did.values()].reduce((sum, d) => sum + d.up, 0), 2 * did.up);
});

test('headless biomes learn from extinct and surviving species before mutation', t => {
  const { w, p, l, life, s } = setup();
  l.list[1].capacity = 120;
  // One species loses its whole population in the accepted step.
  s.ex.q = new ReactionSum().exchange(1, 0, new Float64Array(NF), 0, 0.5);
  s.dying = 0;
  life.record(null, 0.5);
  p.births();
  assert.equal(s.pop, 0);
  assert.equal(l.did.get(s).dead, 120);
  // One cell-minute before extinction, plus the entire surviving cohort.
  assert.equal(l.did.get(s).t, 1);
  assert.equal(l.did.get(l.list[1]).t, 120 * 0.5 * p.turnover / 60);
  const committed = structuredClone([...l.did.values()]);
  const learn = t.mock.method(l.sel, 'learn');
  const catchUp = w.catchUp.bind(w);
  let checked = false;
  w.catchUp = biome => {
    assert.equal(biome.list.includes(s), false);
    assert.equal(biome.did.size, 0);
    assert.equal(learn.mock.callCount(), 1);
    const [observations] = learn.mock.calls[0].arguments;
    assert.deepEqual(observations.map(o => o.did), committed);
    const expected = new Selection();
    expected.learn(observations);
    assert.deepEqual(biome.sel.save(), expected.save());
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
  const local = { t: 2, up: 1, dead: 1 };
  l.did.set(s, { ...local });
  life.record(null, 0.5 / p.turnover);
  p.births();
  assert.equal(s.pop, 120 * Math.exp(0.025));
  assert.equal(l.did.size, 1);
  assert.deepEqual(l.did.get(s), local);
  w.learn(l);
  const learned = l.sel.save();
  p.evolve();
  assert.deepEqual(l.sel.save(), learned);
});

test('repeated mutation contests use the same learned growth and mortality weights', () => {
  const { w, l, s } = setup();
  const at = w.expect(s.home.x, s.home.y);
  const before = w.worth(l, at, s)(s.g);
  l.did.set(s, { t: 10, up: 6, dead: 1 });
  w.learn(l);
  const score = w.worth(l, at, s)(s.g);
  assert.ok(Number.isFinite(score));
  assert.notEqual(score, before);
  assert.equal(w.worth(l, at, s)(s.g), score);
});

test('an extinct biome admits a funded colonist instead of evolving dead genomes', () => {
  const { w, l, p } = setup();
  const former = [...l.list];
  for (const s of former) p.lose(s);
  w.ring = 1;
  p.evolve();
  assert.equal(l.list.length, 1);
  const [s] = l.list;
  assert.ok(!former.includes(s));
  assert.ok(s.pop > 0 && s.mass.some(x => x > 0));
  assert.equal(s.home.k, 'open');
});

test('a vacated local patch receives new cells during swimming', () => {
  const w = new World('arrivals', 'shallows'), p = w.planet;
  p.begin('hadean');
  w.rewater();
  w.populate(0);
  const k = Object.keys(w.share).sort((a, b) => w.share[b] - w.share[a])[0];
  const l = w.life.get(k), former = [...l.list];
  w.cells = [];
  for (const s of former) p.lose(s);
  p.t = p.next;
  p.work(Infinity);
  assert.ok(w.cells.some(c => c.sp.home.k === k && c.sp.pop > 0 && !former.includes(c.sp)));
  assert.ok(w.species.every(s => !former.includes(s)));
});

test('biological reproduction fills finite habitat and continues replacing cells', () => {
  const { p, life, s, l } = setup();
  s.capacity = 240;
  s.dying = 0;
  life.record(null, 0.5);
  life.commit(l);
  const d = l.did.get(s);
  assert.equal(s.pop, 240);
  assert.equal(s.mass[IX.fe2], 240);
  // After one doubling, every additional birth displaces a resident.
  const replacements = 240 * 0.1 * (0.5 * p.turnover - Math.log(2) / 0.1);
  assert.ok(Math.abs(d.dead / replacements - 1) < 1e-12);
  assert.equal(d.up - d.dead, 120);
  assert.ok(Math.abs(d.up / d.t - 6) < 1e-12);
});

test('free phages without hosts decay on biological time', () => {
  const { p, l } = setup();
  l.list.length = 0;
  assert.ok(l.strains.some(v => v.pop > 0));
  p.deaths(0.5);
  assert.ok(l.strains.every(v => v.pop === 0));
});

test('an extinct cohort cannot resume feeding in a later chemistry substep', () => {
  const { l, life, s } = setup();
  s.ex.q = new ReactionSum().exchange(1, 0, s.ex.q.body, 0, 1);
  s.dying = 0;
  life.record(null, 0.25);
  s.ex.q = new ReactionSum().exchange(1, 0.1, s.ex.q.body, 0);
  life.record(null, 0.25, true);
  life.commit(l);
  assert.equal(s.pop, 0);
  assert.deepEqual(l.did.get(s), { t: 2, up: 0, dead: 120 });
});

test('only a whole-biome extinction retires a sparse population between steps', () => {
  const { p, life, s, l } = setup();
  l.list = [s];
  assert.ok(life.oneCell < 1e-20 && life.oneCell > 0);
  assert.ok(p.lives.smoker.oneCell > life.oneCell);
  const count = 2 * life.oneCell;
  s.pop = count;
  s.mass = Float64Array.from(s.ex.q.body, n => count * n);
  s.dying = 0;
  s.ex.q = new ReactionSum().exchange(1, 0, s.ex.q.body, 0, 1);
  const dt = 0.5 / p.turnover;
  life.record(null, dt);
  life.commit(l);
  assert.equal(s.pop, count * Math.exp(-0.5));
  let iron = 0;
  life.flow((_, i, v) => { if (i === IX.fe2) iron += v; }, false, undefined, dt);
  assert.ok(Math.abs(iron * dt * p.squaresPerPopulation * HOLDS[IX.fe2] / s.mass[IX.fe2] - 1) < 1e-12);
  life.record(null, dt);
  life.commit(l);
  assert.equal(s.pop, 0);
  assert.ok(Math.abs(l.did.get(s).dead / count - 1) <= Number.EPSILON);
  assert.ok(s.mass.every(n => n === 0));
});

test('a subnormal saved population cannot seed growth or split a chemistry step', () => {
  const { p, life, s, l } = setup();
  l.list = [s];
  s.pop = 1e-310;
  s.mass = Float64Array.from(s.ex.q.body, n => s.pop * n);
  s.dying = 0;
  life.flow(() => {}, false, undefined, 0.5);
  assert.equal(life.refine(0.5, p.activityTolerance, life.pool.c), false);
  life.record(null, 0.5);
  life.commit(l);
  assert.equal(s.pop, 0);
  assert.equal(l.did.get(s).up, 0);
});

test('density replacement counts as deaths without teaching selection that birth is lethal', () => {
  const { life, s, l } = setup();
  s.capacity = s.pop;
  s.dying = 0;
  life.record(null, 0.5);
  life.commit(l);
  const did = l.did.get(s);
  assert.equal(did.dead, did.up);
  assert.equal(did.displaced, did.dead);
  const x = TRAITS.map(k => Number(k === 'base'));
  l.sel.learn([{ x, did }]);
  const noDeaths = new Selection();
  noDeaths.learn([{ x, did: { ...did, displaced: 0, dead: 0 } }]);
  assert.deepEqual(l.sel.save(), noDeaths.save());
  assert.ok(l.sel.judge()(x) > 0);
});

test('a persistent phage density below one per window survives the generation boundary', () => {
  const { w, p, l } = setup();
  const [rare, gone] = l.strains;
  rare.pop = 1e-7;
  gone.pop = 0;
  w.ring = l.ring;
  p.evolve();
  assert.ok(l.strains.includes(rare));
  assert.ok(!l.strains.includes(gone));
  assert.equal(rare.pop, 1e-7);
});

test('phages in a non-replacing host cohort run out of hosts after a finite outbreak', () => {
  const { w, p, l, life } = setup();
  const v = l.strains[0];
  v.pop = 1;
  l.strains = [v];
  const site = p.near.open, at = w.climate(site.x, site.y);
  const fade = decay(v.p, at.T, at.pH, at.light, BIOME.open.silt, p.climate.reach(at.light), p.sky().uv) / LASTS + WATERS.open.exchangesPerYear * 1e6 / p.turnover;
  const beta = fade / 200;
  for (const s of l.list) {
    const rx = new ReactionSum();
    rx.run(RX['ace>ch4+co2'], 1, 2);
    life.pool.c[IX.ace] = 1;
    s.ex.q = rx.exchange(1, 0, s.ex.q.body, 0);
    s.ex.meets = new Map([[v, { beta, b: 2 }]]);
  }
  // 240 hosts together exceed the invasion threshold of 200, but
  // even infecting all of them can provide at most 241 virions.
  p.deaths(0.5);
  // Test the outbreak in isolation. Unrelated aggregation can keep
  // reducing density long after all free virions have disappeared.
  const survivors = l.list.reduce((sum, s) => sum + s.pop * Math.exp(-s.dying * 0.5 * p.turnover), 0);
  assert.equal(v.pop, 0);
  assert.ok(survivors > 240 * Math.exp(-241 / 200) && survivors < 240);
  assert.ok(Math.abs(survivors - 240 * Math.exp(-(241 - survivors) / 200)) < 1e-9);
});

test('phage burst is capped by ATP available after host upkeep', () => {
  const p = { hold: 40, size: 0.5 };
  const q = { upkeep: 1 };
  const perParticle = COPY_ATP * (2.2 + 0.35) * p.size;
  const burst = n => poweredBurst(p, { q, atp: q.upkeep + n * perParticle / p.hold }, 8);
  assert.equal(burst(0), 1);
  assert.equal(burst(3.5), 3);
  assert.equal(burst(10), 8);
});

test('an ATP-rich host still needs capsid material and nucleotides for each phage', () => {
  const p = { hold: 40, size: 0.5 }, ph = { cost: { nuc: 0.35 } };
  const b = { q: { upkeep: 1, draw: [] }, atp: 5, chemistry: new Float64Array(NF), supply: new Float64Array(NF) };
  assert.equal(poweredBurst(p, b, 8, ph), 1);
  b.supply[IX.aa] = 1;
  assert.equal(poweredBurst(p, b, 8, ph), 2);
  b.chemistry[IX.nuc] = 1;
  assert.equal(poweredBurst(p, b, 8, ph), 8);
  b.chemistry[IX.aa] = -1;
  assert.equal(poweredBurst(p, b, 8, ph), 1);
});

test('attached populations can grow into vacant sites as water replenishes a limiting substrate', () => {
  for (const k of ['mat', 'alkaline', 'smoker']) {
    const { p, l, life, s } = setup(k), other = l.list[1];
    l.strains = [];
    const h = 1 / p.turnover;
    life.pool.c[IX.fe2] = 0;
    p.deaths(h);
    // No growth at the start. A site reservation is not a new birth.
    assert.ok(Math.abs(s.capacity + other.capacity - p.sites(k)) < 1e-9);
    assert.ok(s.capacity > s.pop);
    const start = s.pop;
    life.record(null, h);
    life.commit(l);
    assert.equal(s.pop, start);
    // The replenished water supports growth within the same reservation.
    life.pool.c[IX.fe2] = 1;
    life.record(null, h);
    life.commit(l);
    assert.equal(s.pop, start * Math.exp(0.1));
  }
});

test('on a full surface successful reproduction can displace a stagnant resident', () => {
  const { w, p, l, s } = setup('mat'), other = l.list[1];
  l.strains = [];
  const squares = w.F[0].length;
  s.pop = other.pop = squares / 2;
  other.ex.q = new ReactionSum().exchange(1, 0, other.ex.q.body, 0);
  p.deaths(1 / p.turnover);
  assert.ok(s.capacity > s.pop);
  assert.ok(other.capacity < other.pop);
  assert.ok(Math.abs(s.capacity + other.capacity - squares) < 1e-9);
});

test('competition proceeds at the same pace however finely a step is divided', () => {
  // Two growing lineages in a full patch, each filling its capacity after
  // every step. The faster grower must gain the same ground over one
  // planetary interval whether it is taken whole or in many short steps.
  const share = steps => {
    const { w, p, l, s } = setup('mat'), other = l.list[1];
    l.strains = [];
    s.pop = other.pop = w.F[0].length / 2;
    other.ex.q = new ReactionSum().exchange(1, 0.05, other.ex.q.body, 0);
    for (let n = 0; n < steps; n++) {
      p.deaths(0.5 / steps);
      for (const x of l.list) x.pop = x.capacity;
    }
    return s.pop / (s.pop + other.pop);
  };
  const whole = share(1);
  assert.ok(whole > 0.5 && whole < 1);
  for (const steps of [8, 512]) assert.ok(Math.abs(share(steps) - whole) < 1e-9, `${steps} steps`);
});

test('subdividing a chemistry interval does not force a community-wide reassessment', async t => {
  const { w, p, l, s } = setup('mat'), other = l.list[1];
  l.strains = [];
  s.pop = other.pop = w.F[0].length / 2;
  other.ex.q = new ReactionSum().exchange(1, 0, other.ex.q.body, 0);
  p.t = 90;
  p.air.c[IX.o2] = 0.001;
  const worker = new World('worker', 'open').planet;
  p.solver = { async solve(input) { return structuredClone(worker.solveStep(structuredClone(input))); } };
  for (const resident of l.list) {
    resident.ex.g = resident.g;
    resident.ex.ph = resident.ph;
  }
  const checks = t.mock.method(p, 'freshen');
  // A rejected trial or a change of genome can subdivide an interval into
  // many short solves. Refitting the pathways on each of them would let
  // changing uptake flip the winner from one subdivision to the next.
  p.stepLimit = 0.5 / 64;
  p.step(0.5);
  assert.equal(p.pendingStep.h, 0.5 / 64);
  for (let i = 0; p.pendingStep && i < 64; i++) {
    await Promise.resolve();
    p.step(0);
    if (p.t < 90.5) assert.equal(checks.mock.callCount(), 0);
  }
  assert.equal(p.t, 90.5);
  assert.equal(checks.mock.callCount(), 0);
  // Regular work then refits everyone, just as after an undivided step.
  p.next = Infinity;
  p.work(Infinity);
  assert.equal(checks.mock.callCount(), p.everyone().length);
});

test('plankton growth and survival have no extra phosphorus or space ceiling', () => {
  for (const k of ['open', 'ice', 'shallows']) {
    const { w, p, l, life, s } = setup(k);
    l.strains = [];
    p.sea.c[IX.nuc] = p.sea.c[IX.pho] = 0;
    const body = new Float64Array(NF);
    body[IX.nuc] = body[IX.aa] = 1;
    for (const [i, host] of l.list.entries()) {
      host.pop = 2 * w.F[0].length;
      host.mass = body.map(v => v * host.pop);
      host.ex.q = new ReactionSum().exchange(1, i ? 0 : 0.1, body, 0);
    }
    const initial = s.pop;
    p.deaths(1 / p.turnover);
    life.record(null, 1 / p.turnover);
    life.commit(l);
    assert.equal(s.capacity, Infinity);
    assert.ok(s.pop > initial);
    assert.ok(Math.abs(l.list[1].pop - initial / (1 + l.list[1].aggregation * initial)) < 1e-9);
    const fed = s.pop;
    life.pool.c[IX.aa] = 0;
    p.deaths(1 / p.turnover);
    life.record(null, 1 / p.turnover);
    life.commit(l);
    assert.ok(Math.abs(s.pop - fed / (1 + s.aggregation * fed)) < 1e-9);
  }
});

test('splitting plankton into lineages cannot reduce the water’s initial collision losses', () => {
  function collisions(counts) {
    const { p, life, l } = setup();
    l.strains = [];
    l.list.length = counts.length;
    for (const [i, s] of l.list.entries()) {
      s.pop = counts[i];
      s.mass = s.ex.q.body.map(x => x * s.pop);
      s.ex.at = { T: 25 };
    }
    p.deaths(0.5);
    const loss = l.list.reduce((sum, s) => sum + s.aggregation * s.pop ** 2, 0);
    life.record(null, 0.5);
    life.commit();
    const survivors = l.list.reduce((n, s) => n + s.pop, 0);
    return { loss, survivors };
  }
  const whole = collisions([240]), halves = collisions([120, 120]), uneven = collisions([239, 1]);
  assert.ok(whole.loss > 0);
  for (const { loss } of [halves, uneven]) assert.ok(Math.abs(loss / whole.loss - 1) < 1e-12);
  assert.ok(Math.abs(halves.survivors / whole.survivors - 1) < 1e-12);
});

test('only suspended lineages lose cells to Brownian aggregation', () => {
  for (const k of ['open', 'ice', 'shallows', 'mat', 'alkaline', 'smoker']) {
    const { w, p, l, s } = setup(k);
    l.strains = [];
    s.ex.at = { T: 25 };
    p.deaths(0.5);
    if (['open', 'ice', 'shallows'].includes(k)) {
      const radius = 2;
      const volume = 4 * Math.PI * (2 * radius) * (2 * brownian(25, radius));
      const patch = w.F[0].length / 2; // two equally abundant lineages
      const perContact = s.aggregation * patch * 1e6 * MIN_COPY_SECONDS / (volume * 43200);
      assert.ok(perContact > 0 && perContact <= 1);
    } else assert.equal(s.aggregation, 0);
  }
});

test('aggregation can preclude a phage equilibrium even if the host grows when rare', () => {
  const { p, l, s } = setup();
  const v = l.strains[0];
  l.list = [s];
  l.strains = [v];
  const sum = new ReactionSum();
  sum.run(RX['ace>ch4+co2'], 1, 10);
  s.ex.q = sum.exchange(1, 1e-7, s.ex.q.body, 0);
  s.ex.meets = new Map([[v, { beta: 1e-5, b: 2 }]]);
  p.deaths(0.5);
  assert.ok(!s.phageLimit);
  assert.equal(s.capacity, Infinity);
  assert.ok(s.dying > 0);
});

test('a host can reach phage equilibrium when growth resumes inside the chemistry step', () => {
  for (const recovery of [false, true]) {
    const { w, p, l, life, s } = setup('mud');
    const v = l.strains[0], at = w.climate(p.near.mud.x, p.near.mud.y);
    l.list = [s];
    l.strains = [v];
    const fade = decay(v.p, at.T, at.pH, at.light, BIOME.mud.silt, p.climate.reach(at.light), p.sky().uv) / LASTS
      + WATERS.mud.exchangesPerYear * 1e6 / p.turnover;
    const threshold = 200, h = 0.5;
    const sum = new ReactionSum();
    sum.run(RX['ace>ch4+co2'], 1, 10);
    s.ex.q = sum.exchange(1, 0.1, s.ex.q.body, 0);
    s.ex.meets = new Map([[v, { beta: fade / threshold, b: 2 }]]);
    life.pool.c[IX.fe2] = 0; // A missing body ingredient blocks copying.
    p.deaths(h);
    assert.ok(!s.phageLimit);
    assert.equal(v.pop, 0);
    if (recovery) life.pool.c[IX.fe2] = 1;
    life.record(null, h);
    assert.equal(v.pop, 0); // Only committed lysis can sustain this strain.
    life.commit(l);
    assert.equal(v.pop > 0, recovery);
    assert.equal(s.phageLimit, recovery);
    if (recovery) {
      assert.ok(Math.abs(s.pop - threshold) < 1e-6);
      assert.ok(l.did.get(s).lysed > 0);
    } else assert.ok(s.pop <= 120);
  }
});

test('the strain that persists at lower host density wins in either order', () => {
  for (const reverse of [false, true]) {
    const { w, p, l, s, life } = setup();
    l.list = [s];
    const [winner, other] = l.strains;
    if (reverse) l.strains.reverse();
    const site = p.near.open, at = w.climate(site.x, site.y, null);
    const sum = new ReactionSum();
    sum.run(RX['ace>ch4+co2'], 1, 10);
    s.ex.q = sum.exchange(1, 0.1, s.ex.q.body, 0);
    s.ex.meets = new Map();
    for (const [virus, threshold] of [[winner, 40], [other, 80]]) {
      const fade = decay(virus.p, at.T, at.pH, at.light, BIOME.open.silt, p.climate.reach(at.light), p.sky().uv) / LASTS +
        WATERS.open.exchangesPerYear * 1e6 / p.turnover;
      s.ex.meets.set(virus, { beta: fade / threshold, b: 2 });
    }
    const pending = [];
    p.deaths(0.5, pending);
    assert.equal(winner.pop, 1);
    assert.equal(other.pop, 1);
    const after = new Map(pending);
    assert.ok(after.get(winner) > 0);
    assert.equal(after.get(other), 0);
    life.record(null, 0.5);
    life.commit(l);
    assert.ok(Math.abs(s.pop - 40) < 1e-8);
    assert.ok(l.did.get(s).lysed > 0);
  }
});

test('phage-limited hosts keep turning over while an uninfected lineage grows', () => {
  const { w, p, l, life, s } = setup();
  const other = l.list[1], v = l.strains[0];
  l.strains = [v];
  const site = p.near.open, at = w.climate(site.x, site.y);
  const fade = decay(v.p, at.T, at.pH, at.light, BIOME.open.silt, p.climate.reach(at.light), p.sky().uv) / LASTS + WATERS.open.exchangesPerYear * 1e6 / p.turnover;
  const sum = new ReactionSum();
  sum.run(RX['ace>ch4+co2'], 1, 10);
  const equilibrium = 60;
  s.ex.meets = new Map([[v, { beta: fade / equilibrium, b: 2 }]]);
  other.ex.meets = new Map([[v, { beta: 0, b: 2 }]]);
  for (const host of l.list) host.ex.q = sum.exchange(1, 0.1, host.ex.q.body, 0);
  other.pop = w.F[0].length;
  other.mass = Float64Array.from(other.ex.q.body, x => x * other.pop);
  for (let n = 0; n < 4; n++) {
    const previous = other.pop;
    const before = l.did.get(s)?.lysed ?? 0;
    p.deaths(1 / p.turnover);
    life.record(null, 1 / p.turnover);
    life.commit(l);
    assert.ok(v.pop > 0);
    assert.ok(Math.abs(s.pop - equilibrium) < 1e-6);
    assert.ok(other.pop > previous);
    // One second at equilibrium. The first step also loses the hosts
    // that started above it. Aggregation removes part of each cohort.
    const lysed = (n ? 0 : 120 - equilibrium) + equilibrium * (0.1 - s.aggregation * equilibrium);
    assert.ok(Math.abs(l.did.get(s).lysed - before - lysed) < 1e-9);
    assert.equal(l.did.get(s).displaced, undefined);
  }
  assert.equal(l.did.get(other).displaced, undefined);
});

test('a growing cohort can divert copying protein but cannot spend it twice or bypass ATP', () => {
  const virus = { hold: 40, size: 0.5 }, ph = { cost: { aa: 12, nuc: 1 } };
  const b = { q: { upkeep: 1, draw: [] }, rate: 0, atp: 4,
    chemistry: new Float64Array(NF), supply: new Float64Array(NF) };
  assert.equal(poweredBurst(virus, b, 10, ph), 1);
  b.rate = 0.01;
  assert.equal(poweredBurst(virus, b, 10, ph), 3);
  assert.equal(ph.cost.aa, 12);
  assert.equal(b.chemistry[IX.aa], 0);
  b.atp = b.q.upkeep;
  assert.equal(poweredBurst(virus, b, 10, ph), 1);
});

test('a replacement receptor can acquire its own strain without retargeting or multiplying the parent', () => {
  const { w, l, s } = setup();
  const v = l.strains[0], other = l.list[1];
  s.ex.active = s.g;
  other.ex.active = structuredClone(s.g);
  other.ex.active.items[0].p.seed++;
  l.strains = [v];
  const total = v.pop;
  assert.ok(infects(v.p, s.g));
  coloniseViruses(w.rng, l, 'open');
  assert.equal(l.strains.length, 2);
  const child = l.strains[1];
  assert.ok(!infects(v.p, other.ex.active));
  assert.ok(infects(child.p, other.ex.active));
  assert.ok(!infects(child.p, s.g));
  assert.ok(child.pop > 0);
  assert.equal(v.pop + child.pop, total);
  coloniseViruses(w.rng, l, 'open');
  assert.equal(l.strains.length, 2);
});

test('bulk encounters use a three-dimensional swept volume for a planktonic host', () => {
  const { l, s } = setup();
  const at = richWater();
  const volume = sweptVolume(l.strains[0].p, s.ph, at);
  assert.ok(volume > 0 && Number.isFinite(volume));
  const wider = { ...s.ph, radius: s.ph.radius * 2 };
  assert.ok(sweptVolume(l.strains[0].p, wider, at) > volume);
});

test('plume exchange washes out free viruses on the water renewal timescale', () => {
  const { w, p, l } = setup('alkaline');
  const v = l.strains[0], site = p.near.alkaline;
  const at = w.climate(site.x, site.y, null);
  const decayRate = decay(v.p, at.T, at.pH, at.light, BIOME.alkaline.silt, p.climate.reach(at.light), p.sky().uv) / LASTS;
  const h = 1e-6 / WATERS.alkaline.exchangesPerYear;
  l.list.length = 0;
  const start = v.pop;
  p.deaths(h);
  assert.ok(Math.abs(v.pop / start - Math.exp(-1 - decayRate * h * p.turnover)) < 1e-12);
});

