import assert from 'node:assert/strict';
import test from 'node:test';
import { Pool, Reaction, System, Transfer } from '../js/bulk.js';
import { CellBudget, ReactionSum } from '../js/cell.js';
import { HOLDS, IX, NF, RX } from '../js/chem.js';
import { MIX, NA, P0 } from '../js/climate.js';
import { definitions, geology } from '../js/geology.js';
import { globalMol, PlanetSystem } from '../js/processes.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';

test('a fixed CO₂ transfer is reversible regardless of substeps or starting pressure', () => {
  const i = IX.co2, unit = HOLDS[i] * globalMol, mol = 1e18;
  for (const era of ['hadean', 'archean', 'oxic']) {
    const { air } = planet(era), initial = air.c[i];
    // Derive moles independently of the solver's storage implementation.
    const carbon = () => {
      const p = air.c[i] * MIX(i);
      return NA * p + geology.climate.carbonateMol * Math.sqrt(p / P0);
    };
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
  assert.equal(other.climate.p, p.air.c[IX.co2] * MIX(IX.co2));
  assert.equal(other.waterMol, p.waterMol);
  assert.deepEqual(other.inventory.mol, p.inventory.mol);
});
