import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool, Reaction, System, Transfer } from '../js/bulk.js';
import { CellBudget, ReactionSum } from '../js/cell.js';
import { HOLDS, IX, NF, RX } from '../js/chem.js';
import { MIX, NA, shares } from '../js/climate.js';
import { definitions } from '../js/geology.js';
import { globalMol, PlanetSystem } from '../js/processes.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';

test('a fixed CO₂ transfer is reversible regardless of substeps or starting pressure', () => {
  const i = IX.co2, unit = HOLDS[i] * globalMol, mol = 1e18;
  for (const era of ['hadean', 'archean', 'oxic']) {
    const { air } = planet(era), initial = air.c[i];
    // Derive moles independently of the solver's storage implementation.
    const carbon = () => NA * air.c[i] * MIX(i);
    const start = carbon();
    for (const parts of [0, 1, 100]) {
      air.c[i] = initial;
      const tank = new Pool('tank');
      tank.c[i] = 2 * mol / unit;
      for (const [a,b] of [[air,tank], [tank,air]]) {
        const t = new Transfer('pump', a, b, null, { of:[i], flux:() => mol / unit });
        if (parts === 0) t.run(1);
        else {
          const system = new System([], [tank,air], [t]);
          for (let j = 0; j < parts; j++) system.step(1 / parts);
          assert.ok(!system.skipped);
        }
        const expected = start + (a === air ? mol : 0);
        assert.ok(Math.abs(carbon() - expected) < 1e-12 * mol);
        assert.ok(Math.abs(carbon() + tank.c[i] * unit - start - 2 * mol) < 1e-12 * mol);
      }
    }
  }
});

test('only complete equations and their own routes can drive planetary reactions', () => {
  const p = planet(), pool = p.air, rx = RX['ch4+o2>co2+h2o'];
  assert.throws(() => { rx.re[0][1]++; }, TypeError);
  assert.throws(() => new Reaction({ ...rx, re:[] }, pool, () => 1), /balanced equation/);
  assert.throws(() => new Reaction(rx, pool, () => 1, { excluded:new Set([IX.o2]) }), /complete route/);
  const mineral = definitions.find(d => d.rx?.abiotic);
  assert.throws(() => new Reaction(mineral.rx, pool, () => 1), /complete route/);
  assert.throws(() => new Reaction(rx, pool, () => 1, { terms:mineral.terms }), /complete route/);
  assert.throws(() => new PlanetSystem(p, [{ reads:[], flow() {} }]), /Unknown material/);
  assert.throws(() => new PlanetSystem(p, [new Transfer('lost', pool, new Pool('other'), 1)]), /Unbound/);
  assert.throws(() => new PlanetSystem(p, [new Transfer('wrong area', pool, p.sea, 1, { share:0.5 })]), /Unbalanced/);
  assert.throws(() => new Transfer('discard', pool, p.sea, 1, { gone:new Set([IX.o2]) }), /endpoints/);
});

test('an explicit transfer caps both sides together at either limit', () => {
  const i = IX.aa, a = new Pool('receiver', undefined, { depth:2, most:1 });
  const b = new Pool('source', undefined, { depth:4 });
  const t = new Transfer('fill', a, b, null, { share:0.25, of:[i], flux:() => 10 });
  a.c[i] = 0.75;
  b.c[i] = 1;
  assert.equal(t.run(1)[i], 0.5);
  assert.equal(a.c[i], 1);
  assert.equal(b.amount(i), 4 - 0.5 * t.share);
  assert.equal(t.run(1)[i], 0);
  a.c[i] = 0;
  b.c[i] = 1 / 16;
  assert.equal(t.run(1)[i], 1);
  assert.equal(a.c[i], 0.5);
  assert.equal(b.c[i], 0);
});

test('a full product store limits the entire reaction, including water', () => {
  const pool = new Pool('water', undefined, { most:1 });
  pool.c[IX.o2] = 0.875;
  const r = new Reaction('h2o>h2+o2', pool, () => 100);
  r.run(1);
  const oxygen = 0.125 * HOLDS[IX.o2];
  assert.equal(pool.c[IX.o2], 1);
  assert.equal(pool.amount(IX.h2) * HOLDS[IX.h2], 2 * oxygen);
  assert.equal(r.ran * r.water, -2 * oxygen);
});

test('an unresolved trace reaction cannot leave a partial carbon flux or ATP credit', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  // Dividing the iron photosystem's 53 smallest quanta by 40 would
  // round glucose to one and its six CO₂ to eight.
  sum.run(RX['co2+fe2+h2o>fe3+glc'], 53 * Number.MIN_VALUE, 10);
  const q = sum.exchange(40, 0, body, 0);
  assert.equal(q.paths.length, 0);
  assert.ok(q.every(v => v === 0) && q.water === 0);
  // Normal trace rates still participate in and pass the atom check.
  sum.run(RX['ace>ch4+co2'], 1e-290, 1);
  const trace = sum.exchange(40, 0, body, 0);
  assert.equal(trace.paths.length, 1);
  assert.equal(trace[IX.co2], 1e-290 / 40);
});

test('a worker clone must retain balanced metabolic paths, including solvent', () => {
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = structuredClone(sum.exchange(1, 0, new Float64Array(NF), 0));
  assert.doesNotThrow(() => new CellBudget(q));
  q.paths[0].water = 0;
  assert.throws(() => new CellBudget(q), /Unbalanced cell pathway/);
});

test('a binding store reads its exchange net of what the cell catches and spends catching', () => {
  // A grazer that makes protein from nitrate and catches nucleotide flakes. Growth uses up the protein its path
  // leaves after paying for digestion, so the sealed protein store binds; the flakes it eats still leave the water.
  const sum = new ReactionSum();
  sum.run(RX['glc+no3>aa+co2+h2o'], 0.0827, 46.5, 0);
  sum.run(RX['co2+h2o+nh3>glc+no2'], 0.178, -18.8, 1);
  const body = new Float64Array(NF), c = new Float64Array(NF).fill(1e-5), draw = new Float64Array(NF).fill(3.5);
  body[IX.glc] = 1.79; body[IX.aa] = 13.3; body[IX.fa] = 0.361; body[IX.nuc] = 2.5;
  c[IX.co2] = 22.1; c[IX.nh3] = 1.1; c[IX.glc] = 5.07e-5; c[IX.aa] = 5.26e-4; c[IX.no3] = 3.15e-3; c[IX.fa] = 1.24e-5; c[IX.nuc] = 8.38e-5;
  draw[IX.glc] = draw[IX.aa] = draw[IX.fa] = draw[IX.nuc] = 0.939; draw[IX.no3] = 1.34;
  const held = [IX.glc, IX.aa, IX.no3, IX.fa, IX.nuc];
  const loose = Array.from({ length: NF }, (_, i) => +!held.includes(i));
  const q = sum.exchange(1, 0.0222, body, 0.0393, 0, 59.9, {
    draw, c, free: true, loose, half: loose.map(l => 0.07 * l), sealed: loose.map(l => 1 - l),
    forced: [], idle: [], share: 0.04, room: 4,
    graze: [{ i: IX.nuc, rate: 0.399, stock: c[IX.nuc], meal: 0.622, atp: 1.6, aa: 0.8 }],
  });
  const budget = new CellBudget(q);
  budget.evaluate(c, c);
  assert.ok(budget.rate > 0 && budget.catching > 0);
  const chemistry = new Float64Array(NF);
  q.paths.forEach((p, k) => { for (const [i, v] of p.flux) chemistry[i] += budget.values[k + 2] / p.extent * v; });
  for (let i = 0; i < NF; i++) {
    const made = budget.net[i] + budget.rate * body[i];
    assert.ok(Math.abs(made - chemistry[i]) <= 1e-9 * (Math.abs(chemistry[i]) + budget.rate * body[i]) + 1e-30, 'compound ' + i);
  }
  assert.ok(budget.net[IX.nuc] < 0);
});

test('a worker cannot split one input into two terms that balance but overwrite the same bound', () => {
  const sum = new ReactionSum();
  sum.run(RX['glc+o2>co2+h2o'], 1, 4);
  sum.cycle(1);
  const q = structuredClone(sum.exchange(1, 0, new Float64Array(NF), 0));
  const c = new Float64Array(NF).fill(1), available = c.slice();
  available[IX.glc] = 0.75;
  const b = new CellBudget(q);
  const terms = q.paths[0].flux, glucose = terms.find(([i]) => i === IX.glc);
  glucose[1] /= 2;
  terms.push([...glucose]);
  assert.throws(() => new CellBudget(q), /cell pathway/);
  // The already checked budget owns its inputs, even after a clone changes.
  b.evaluate(c, available);
  assert.equal(b.net[IX.glc], -0.75);
  assert.equal(b.net[IX.co2], 4.5);
  assert.equal(b.atp, 4);
  assert.equal(CellBudget.read(b.q), b.q);
  assert.throws(() => { b.q = q; }, TypeError);
  assert.throws(() => { b.q.imports[IX.glc] = 5; }, TypeError);
  for (const patch of [{key:'glc>ch4+co2'}, {extent:2}, {atp:NaN}, {sun:-1}]) {
    const bad = structuredClone(b.q);
    Object.assign(bad.paths[0],patch);
    assert.throws(() => new CellBudget(bad), /cell pathway/);
  }
  const fake = structuredClone(b.q);
  fake.paths[1].atp++;
  assert.throws(() => new CellBudget(fake), /cell pathway/);
});

test('cell exchange rates and all inventory slots must be finite and funded', () => {
  const sum = new ReactionSum(), body = new Float64Array(NF);
  const draw = new Float64Array(NF), c = draw.slice();
  draw[IX.h2] = -1;
  assert.throws(() => sum.exchange(1, 0, body, 0, 0, 0, { c, draw }), /Invalid cell exchange/);
  const sparse = Array.from(body);
  delete sparse[IX.aa];
  assert.throws(() => sum.exchange(1, 0, sparse, 0), /Invalid cell exchange/);
  sum.run(RX['glc+o2>co2+h2o'], Number.MAX_VALUE);
  assert.throws(() => sum.exchange(1, 0, body, 0), /Invalid cell pathway/);
});

const snapshot = p => structuredClone([p.t, p.bulk.order.map(pool => pool.c), p.inventory.mol,
  p.everyone().map(s => [s.pop, s.mass])]);

test('unpaid pool changes and missing stock credits abort the whole step', () => {
  for (const corrupt of [
    p => { p.air.c[IX.o2] = 0; },
    p => { p.inventory.accounts['crust.ferric'].changes.push(() => 1e19); },
    p => { p.inventory.accounts['mantle.pyrite'].changes.push(() => -1e30); },
  ]) {
    const p = planet('oxic'), before = snapshot(p), solve = p.bulk.step.bind(p.bulk);
    p.bulk.step = (...args) => {
      solve(...args);
      if (!args[2]) corrupt(p);
    };
    // A large change in oxygen may trigger a shorter trial before verification.
    assert.throws(() => p.step(0.5), /Unbalanced planet step|Invalid inventory/);
    assert.deepEqual(snapshot(p), before);
  }
});

test('a corrupt worker proposal cannot spend stocks or change the live atmosphere', () => {
  const p = planet(), worker = planet(), h = 0.5, before = snapshot(p);
  worker.prepareStep(h);
  worker.bulk.step(h);
  const result = structuredClone(worker.solution());
  result.pools[p.bulk.at.get(p.air)][IX.co2] += 0.1;
  assert.throws(() => p.acceptTrial(h, 1, result), /Unbalanced planet step/);
  assert.deepEqual(snapshot(p), before);
  assert.equal(p.acceptTrial(h, 1, worker.solution()), true);
  assert.equal(p.t, h);
});

test('splitting into a different biome preserves global cell counts and every body material', () => {
  const p = planet(), a = { home:{ k:'alkaline' }, pop:200, mass:new Float64Array(NF).fill(50) };
  const b = { home:{ k:'open' } }, from = p.cover.alkaline, to = p.cover.open;
  assert.ok(to > from);
  p.part(a, b, 0.25);
  assert.equal(a.pop, 150);
  assert.ok(Math.abs((a.pop * from + b.pop * to) / (200 * from) - 1) < 1e-14);
  for (let i = 0; i < NF; i++)
    assert.ok(Math.abs((a.mass[i] * from + b.mass[i] * to) / (50 * from) - 1) < 1e-14);
  assert.throws(() => p.part(a,b,1.1), /Invalid population/);
});

test('saving and loading preserves full air and deep inventories, including trace concentrations', () => {
  const p = planet('oxic'), other = planet('oxic');
  p.step(0.5);
  p.sea.c[IX.fe2] = 1.234567890123456e-20;
  other.load(JSON.parse(JSON.stringify(p.save())));
  assert.deepEqual(other.air.c, p.air.c);
  assert.deepEqual(other.sea.c, p.sea.c);
  assert.deepEqual(other.climate.gases, shares(p.air.c));
  assert.equal(other.climate.gases.co2, p.air.c[IX.co2] * MIX(IX.co2));
  assert.equal(other.waterMol, p.waterMol);
  assert.deepEqual(other.inventory.mol, p.inventory.mol);
});

test('partial worker arrays cannot reuse a previous transfer or erase the swimming supply', () => {
  const p = planet(), worker = planet(), h = 0.5;
  assert.throws(() => p.acceptTrial(h, 1.5), /chemistry interval/);
  worker.prepareStep(h);
  assert.throws(() => p.acceptTrial(h, 1, worker.solution()), /worker proposal/);
  worker.bulk.step(h);
  p.dead.open[IX.glc] = 3;
  p.excreted.open[IX.aa] = 4;
  const before = snapshot(p);
  for (const corrupt of [
    q => { q.h /= 2; },
    q => { q.end += h; },
    q => { q.pools[0] = q.pools[0].subarray(1); },
    q => { q.pools[0][0] = -1; },
    q => { q.ran.pop(); },
    q => { q.moved.find(row => row?.length === NF)[0] = NaN; },
    q => { q.life[0].water = NaN; },
  ]) {
    const q = structuredClone(worker.solution());
    corrupt(q);
    assert.throws(() => p.acceptTrial(h, 1, q), /worker proposal/);
    assert.deepEqual(snapshot(p), before);
    assert.ok(p.burns.every(r => !r.ran) && p.flows.every(t => !t.moved || t.moved.every(x => x === 0)));
    assert.equal(p.dead.open[IX.glc], 3);
    assert.equal(p.excreted.open[IX.aa], 4);
  }
  assert.ok(p.acceptTrial(h, 1, worker.solution()));
});

test('a worker must replace every part of the preceding request', () => {
  const p = planet(), worker = planet('oxic'), body = new Float64Array(NF);
  const q = new ReactionSum().exchange(1, 0, body, 0);
  p.world.life.set('open', { list:[{ pop:1, mass:body, ex:{ q, c:p.water.open.c } }] });
  let request;
  p.solver = { async solve(input) { request = structuredClone(input); return null; } };
  p.requestStep([], 0.125);
  const before = snapshot(worker);
  worker.bulk.step = () => assert.fail('started an incomplete request');
  for (const corrupt of [
    x => { x.pools[0] = x.pools[0].subarray(1); },
    x => { x.climate.T = x.climate.T.subarray(1); },
    x => { delete x.climate.at.open.thaw; },
    x => { delete x.climate.sun; },
    x => { delete x.climate.at.open.sun; },
    x => { delete x.inventory.crust['organic.aa']; },
    x => { x.inventory.crust.pyrite = -1; },
    x => { x.life[0] = x.life[1]; },
    x => { x.life.find(([k]) => k === 'open')[1][0].mass = []; },
    x => { x.life.find(([k]) => k === 'open')[1][0].ex.q.limit = NaN; },
    x => { x.life.find(([k]) => k === 'open')[1][0].ex.q.paths = null; },
  ]) {
    const input = structuredClone(request);
    corrupt(input);
    assert.throws(() => worker.solveStep(input), /Invalid worker|Invalid cell/);
    assert.deepEqual(snapshot(worker), before);
  }
  const { crust } = request.inventory;
  crust['organic.aa'] = 42;
  // A derived total copied last must not erase the stored components.
  delete crust.organic;
  crust.organic = 42;
  worker.inventory.restoreSnapshot(request.inventory);
  assert.equal(worker.crustMol['organic.aa'], 42);
  assert.equal(worker.crustMol['organic.organic'], 0);
});

test('balanced subduction still has to match the reserved stock transfer', () => {
  const p = planet('archean'), worker = planet('archean'), h = 0.125, before = snapshot(p);
  worker.prepareStep(h);
  worker.bulk.step(h);
  const output = structuredClone(worker.solution());
  const i = p.flows.findIndex(f => f.id === 'organic carbon subduction');
  assert.ok(output.moved[i][0] > 0);
  output.moved[i][0] *= 2;
  assert.throws(() => p.acceptTrial(h, 1, output), /Invalid stock transfer/);
  assert.deepEqual(snapshot(p), before);
  assert.ok(p.acceptTrial(h, 1, worker.solution()));
});

test('a corrupt birth ledger cannot pass the material check by leaving bodies unchanged', () => {
  const p = planet(), life = p.lives.open;
  const sum = new ReactionSum(), body = new Float64Array(NF), c = life.pool.c.slice();
  const q = sum.exchange(1, 0, body, 0);
  const s = { pop:1, mass:body, ex:{ q, c } };
  p.world.life.set('open', { list:[s] });
  life.record(null, 0.5);
  const solution = life.opening();
  const { minutes } = solution.rows[0].accepted;
  assert.equal(minutes, 0.5 * p.turnover / 60);
  assert.doesNotThrow(() => life.balance(p.bulk.balance, 0.5));
  for (const change of [
    { minutes:minutes / 2 }, { minutes:minutes * 2 },
    { minutes:Infinity }, { born:1 }, { intrinsic:NaN }, { left:1.5 }, { exports:[1] },
    { born:1, dead:1, minutes:0, retired:1, left:0, pop:1, intrinsic:0 },
    { exports:Array.from({length:NF}, (_, i) => i === IX.o2 ? 1 : 0) },
    { exports:Array.from({length:NF}, (_, i) => i === IX.glc ? 1 : 0) },
  ]) {
    const dirty = structuredClone(solution);
    Object.assign(dirty.rows[0].accepted, change);
    life.acceptOpening(dirty);
    assert.throws(() => life.balance(p.bulk.balance, 0.5), /population ledger/);
    assert.equal(s.pop, 1);
  }
});

test('an invented internal exchange fails even if the planet keeps all its atoms', () => {
  const p = planet(), worker = planet(), h = 0.5, before = snapshot(p);
  worker.prepareStep(h);
  worker.bulk.step(h);
  const output = structuredClone(worker.solution());
  const j = p.flows.findIndex(t => t instanceof Transfer && !t.b.endless);
  const [solute] = p.flows[j].compounds;
  output.moved[j][solute] += 1;
  assert.throws(() => p.acceptTrial(h, 1, output), /Unbalanced planet step in/);
  assert.deepEqual(snapshot(p), before);
  assert.ok(p.acceptTrial(h, 1, worker.solution()));
});

test('a proposal must account for every active population exactly once', () => {
  const p = planet(), life = p.lives.open, body = new Float64Array(NF);
  const q = new ReactionSum().exchange(1, 0, body, 0);
  p.world.life.set('open', { list:[{ pop:1, mass:body, ex:{ q, c:life.pool.c.slice() } }] });
  life.record(null, 0.5);
  const solution = life.opening();
  assert.ok(life.matches(solution));
  delete solution.rows[0].accepted;
  assert.ok(!life.matches(solution));
  assert.ok(!life.matches({ rows:[] }));
});
