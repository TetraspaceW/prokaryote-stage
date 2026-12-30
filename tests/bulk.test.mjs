import test from 'node:test';
import assert from 'node:assert/strict';
import { IX } from '../js/chem.js';
import { Pool, Reaction, System, Transfer } from '../js/bulk.js';

test('a saturating sink converges without splitting or skipping the step', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  // A full Newton correction overshoots zero. Clipping alone cycles.
  const rate = x => 5 * x * x / (0.01 + x * x);
  const records = [];
  const sink = {
    pool, reads: [pool],
    flow(add) { add(pool, 0, -rate(pool.c[0])); },
    record(into, h) { records.push([h, into?.[0]]); },
  };
  const system = new System([], [pool], [sink]);
  system.step(1);
  assert.equal(records.length, 1);
  assert.equal(records[0][0], 1);
  const x = pool.c[0];
  assert.ok(x > 0 && Math.abs(x - 1 + rate(x)) < 1e-9);
  assert.ok(Math.abs(x - 1 - records[0][1]) < 1e-9);
});

test('a diet crossing saturation settles once and books the actual feeding rate', () => {
  // A stiff oxidation sink competes for iron. Iron availability limits
  // feeding, which in turn reduces oxygen and slows oxidation.
  const pool = new Pool('seep'), c = pool.c;
  const { fe2: iron, o2: oxygen } = IX, k = 1e4;
  c[iron] = c[oxygen] = 1;
  const chemistry = {
    pool, reads: [pool],
    flow(add) {
      add(pool, iron, k * (1 - c[iron] * c[oxygen]));
      add(pool, oxygen, k * (3.001 - c[oxygen]));
    },
    record() {},
  };
  const records = [];
  const cells = {
    pool, reads: [pool], forecast() {},
    flow(add) { add(pool, oxygen, -2 * k * Math.min(1, c[iron])); },
    record(into, h) { records.push(-into[oxygen] * h); },
  };
  const system = new System([], [pool], [chemistry, cells]);
  system.ptc = true;
  system.step(1);
  assert.ok(!system.skipped);
  assert.equal(system.substeps, 1);
  assert.ok(c[iron] > 0 && c[iron] < 1);
  assert.equal(records.length, 1);
  assert.ok(Math.abs(records[0] - 2 * k * c[iron]) < 1e-8);
  assert.ok(Math.abs(c[iron] - 1 - k * (1 - c[iron] * c[oxygen])) < 1e-8);
  assert.ok(Math.abs(c[oxygen] - 1 - k * (3.001 - c[oxygen]) + records[0]) < 1e-8);
});

test('continuation finds one implicit step without advancing the initial inventory', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  const sink = {
    pool, reads: [pool],
    flow(add) { add(pool, 0, -1e8 * pool.c[0] ** 2); },
    record() {},
  };
  const system = new System([], [pool], [sink]);
  system.step(0); // initialise the saved concentrations and capacities
  pool.c[0] = 0; // discard a failed iterate
  assert.ok(system.continueStep(0.5));
  assert.equal(pool.c0[0], 1);
  const x = pool.c[0];
  assert.ok(x > 0 && Math.abs(x - 1 + 5e7 * x * x) < 1e-8);
});

test('the next prediction uses only accepted transfers, even below the precision of the pool', () => {
  const water = new Pool('water'), supply = new Pool('inflow', undefined, { endless: true });
  water.c[IX.o2] = 1;
  const rain = new Transfer('rain', water, supply, 0, { of: [IX.o2], flux: () => 1e-20 });
  const system = new System([], [water], [rain]);
  system.refine = h => h > 0.25;
  for (const h of [1, 1, 0.5]) {
    system.step(h);
    assert.equal(system.substeps, h / 0.25);
    assert.equal(water.c[IX.o2], 1);
    assert.equal(rain.moved[IX.o2], 1e-20 * h);
    assert.equal(system.increment[IX.o2], rain.moved[IX.o2]);
  }
});

test('a local stall after the first subdivision resolves with shorter conservative steps', () => {
  const pool = new Pool('lake'), steps = [];
  pool.c[0] = 1;
  let consumed = 0;
  const system = new System([pool], [], [{
    pool, reads: [pool],
    // A saturating sink turns on halfway through the interval. Plain
    // Newton overshoots zero on the second half and alternates.
    flow(add) {
      const x = pool.c[0];
      add(pool, 0, steps.length ? -2.5 * x * x / (0.01 + x * x) : 0);
    },
    record(into, h) { consumed -= into[0] * h; steps.push(h); },
  }]);
  system.refine = h => h > 0.5;
  system.retry = () => assert.fail('retried the whole stalled interval');
  system.step(1);
  assert.ok(!system.skipped);
  assert.equal(steps[0], 0.5);
  assert.ok(steps.length > 2);
  assert.equal(steps.reduce((sum, h) => sum + h, 0), 1);
  assert.ok(consumed > 0 && Math.abs(1 - pool.c[0] - consumed) < 1e-8);
});

test('a stiff core still gets continuation at depth eight after a successful substep', () => {
  const pool = new Pool('sea'), steps = [];
  pool.c[0] = 1;
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) { add(pool, 0, steps.length ? -1e11 * pool.c[0] ** 2 : 0); },
    record(into, h) { steps.push(h); },
  }]);
  system.refine = h => !steps.length && h > 1 / 256;
  const retry = system.retry.bind(system), continuation = system.continueStep.bind(system);
  system.retry = h => steps.length > 1 && retry(h);
  const continued = [];
  system.continueStep = h => { continued.push(h); return continuation(h); };
  system.step(1);
  assert.ok(!system.skipped);
  assert.deepEqual(continued, [1 / 256]);
  assert.equal(steps[1], 1 / 256);
  assert.equal(steps.reduce((sum, h) => sum + h, 0), 1);
});

test('an impossible sink stops after the first failed branch', () => {
  const pool = new Pool('water');
  const sink = {
    pool, reads: [pool],
    flow(add) { add(pool, 0, -1e12); },
    record() {},
  };
  const system = new System([], [pool], [sink]);
  system.step(0.5);
  assert.equal(system.skipped, 1);
  assert.equal(pool.c[0], 0);
  assert.ok(system.misses <= 41);
});

test('a non-finite trial cannot count as Newton convergence', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  const sink = {
    pool, reads: [pool],
    flow(add) { add(pool, 0, pool.c[0] < 0.01 ? NaN : -5 * pool.c[0] ** 0.5); },
    record() {},
  };
  const system = new System([], [pool], [sink]);
  system.step(1);
  assert.equal(system.skipped || 0, 0);
  assert.ok(Math.abs(pool.c[0] - 1 + 5 * Math.sqrt(pool.c[0])) < 1e-8);
});

test('overflowing corrections retry before mineral rates see an invalid concentration', () => {
  for (const correction of [NaN, 1e200]) {
    const pool = new Pool('vent');
    pool.c[IX.fe2] = 1;
    const records = [];
    const system = new System([], [pool], [{
      pool, reads:[pool],
      flow(add) {
        const iron = pool.c[IX.fe2];
        assert.ok(Number.isFinite(iron ** 3));
        add(pool,IX.fe2,-iron);
      },
      record(into,h) { records.push(h); },
    }]);
    const solve = system.solve.bind(system);
    // Force a divergent first correction, leaving the real retry intact.
    system.solve = () => {
      system.solve = solve;
      const dx = solve();
      dx[IX.fe2] = correction;
      return dx;
    };
    system.step(1);
    assert.ok(!system.skipped);
    assert.deepEqual(records,[1]);
    assert.ok(Math.abs(pool.c[IX.fe2] - 0.5) < 1e-8);
  }
});

// A pending right sibling must not undo a step increase after a left child.
for (const offset of [0, 1]) test('short steps grow and cover the full interval with offset ' + offset, () => {
  const pool = new Pool('water'), steps = [];
  const supply = {
    pool, reads: [pool],
    flow(add) { add(pool, 0, 2); },
    record(into, h, more) { steps.push({ h, more }); },
  };
  const system = new System([], [pool], [supply]);
  system.maxStep = 1 / 128;
  system.rejects = 128;
  system.substeps = offset;
  system.step(0.5, false, 1);
  assert.equal(steps[0].h, 1 / 128);
  assert.ok(steps.some(s => s.h > 1 / 128));
  assert.equal(steps.reduce((sum, s) => sum + s.h, 0), 0.5);
  assert.ok(steps.every((s, i) => s.more === (i > 0)));
  assert.equal(pool.c[0], 1);
  assert.equal(system.skipped || 0, 0);
});

test('pseudo-transient continuation only records the original implicit balance', () => {
  const pool = new Pool('water'), records = [];
  pool.c[0] = 1;
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) { add(pool, 0, -1e12 * pool.c[0] ** 2); },
    record(into, h) { records.push(into[0] * h); },
  }]);
  system.ptc = true;
  // Exercise the fallback after a failed ordinary Newton solve.
  system.retry = () => false;
  system.step(0.5);
  assert.equal(system.misses, 1);
  assert.equal(system.rejects, 0);
  assert.equal(records.length, 1);
  const x = pool.c[0];
  assert.ok(x > 0 && Math.abs(x - 1 + 5e11 * x * x) < 1e-8);
  assert.ok(Math.abs(x - 1 - records[0]) < 1e-8);
});

test('leaf elimination follows exchanges that stop and restart across factorizations', () => {
  const water = new Pool('water'), coast = new Pool('coast'), air = new Pool('air');
  const system = new System([water, coast], [air], []), { N, F } = system;
  const J = new Float64Array(N * N);
  const n = water.c.length, last = N - 1;
  assert.equal(system.J.length, J.length - 2 * n * n);
  assert.throws(() => system.jacobianIndex(0, n), /leaf pools/);
  for (const columns of [[0, 4, n - 1], [], [n - 1], [2, 7]]) {
    J.fill(0);
    for (let r = 0; r < N; r++) J[r * N + r] = 4;
    // Pivot within the first leaf. The second leaf only supplies the core.
    J[0] = 0; J[1] = 4; J[N] = 2;
    J[last * N + n] = -0.5;
    for (const i of columns) {
      J[i * N + 2 * n + i] = -1;
      J[last * N + i] = 0.25;
    }
    system.J.fill(0);
    for (let r = 0; r < N; r++) for (let i = 0; i < N; i++) {
      if (J[r * N + i]) system.J[system.jacobianIndex(r, i)] = J[r * N + i];
    }
    system.factor();
    // Two right-hand sides exercise reuse, with known solutions to J dx = -F.
    for (const scale of [1, -0.5]) {
      const expected = F.map((_, i) => (i + 1) * scale);
      F.fill(0);
      for (let r = 0; r < N; r++) for (let i = 0; i < N; i++) F[r] -= J[r * N + i] * expected[i];
      const residual = F.slice();
      const dx = system.solve();
      assert.deepEqual(F, residual);
      for (let i = 0; i < N; i++) assert.ok(Math.abs(dx[i] - expected[i]) < 1e-12);
    }
  }
});

test('independent transfers give the full Jacobian even as fluxes start and stop', () => {
  const a = new Pool('water'), b = new Pool('air', new Float32Array(a.c.length));
  const transfer = new Transfer('exchange', a, b, i => i + 1, {
    share: 0.25, eq: (i, v) => v * v, independent: true,
  });
  const system = new System([a], [b], [transfer]);
  let calls = 0;
  const flow = transfer.flow.bind(transfer);
  transfer.flow = add => { calls++; flow(add); };
  for (const v of [2, 1, 0, 3]) {
    a.c.fill(1); b.c.fill(v);
    system.step(0);
    system.residual(0.5);
    transfer.independent = true;
    calls = 0;
    system.jacobian(0.5);
    assert.equal(calls, 2); // one batched trial per pool
    const fast = system.J.slice();
    transfer.independent = false;
    system.jacobian(0.5);
    assert.deepEqual(fast, system.J);
  }
});

test('local exchange uses the same relaxation as the transfer for every rate format', () => {
  const a = new Pool('water'), b = new Pool('air');
  b.c[IX.nh3] = 3;
  const rates = [];
  rates[IX.nh3] = 2;
  for (const k of [2, rates, i => rates[i]]) {
    const f = new Transfer('exchange', a, b, k, { independent: true });
    a.c[IX.nh3] = 1;
    const start = f.pace(IX.nh3);
    a.c[IX.nh3] += 0.5;
    assert.equal(f.pace(IX.nh3), start - 0.5 * f.relaxation(IX.nh3));
  }
  const rain = new Transfer('rain', a, b, null, { flux: () => 2 });
  assert.equal(rain.relaxation(IX.nh3), 0);
});

test('sparse reaction outputs match dense evaluation across three pools', () => {
  const a = new Pool('water'), b = new Pool('rock'), c = new Pool('air');
  const mineral = new Reaction('ch4+o2>co2+h2o', a, q => q[IX.ch4] * c.c[IX.o2], {
    route: { [IX.o2]: c, [IX.co2]: b },
  });
  const sparse = new System([], [a, b, c], [mineral]);
  const dense = new System([], [a, b, c], [{ reads: mineral.reads, flow: add => mineral.flow(add) }]);
  for (const v of [0, 1, 0, 2]) {
    a.c[IX.ch4] = v;
    c.c[IX.o2] = 3;
    for (const system of [sparse, dense]) {
      system.H.fill(1);
      system.residual(1);
      system.jacobian(1);
    }
    assert.deepEqual(sparse.R, dense.R);
    assert.deepEqual(sparse.J, dense.J);
  }
});

test('discarding a failed reaction trial never books NaN solvent', () => {
  const r = new Reaction('h2s+o2>so4', new Pool('air'), () => NaN);
  r.now = 4;
  r.record(null, 0.5, false);
  for (const invalid of [NaN, Infinity]) {
    r.now = invalid;
    r.record(null, 0, true);
    assert.equal(r.ran, 2);
  }
  r.record(null, 0, false);
  assert.equal(r.ran, 0);
});

test('an empty pool can balance a stiff sink against supply without exhausting the split budget', () => {
  const pool = new Pool('trace'), steps = [];
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) { add(pool, 0, 1 - 1e60 * pool.c[0]); },
    record(_, h) { steps.push(h); },
  }]);
  system.step(1);
  assert.deepEqual(steps, [1]);
  assert.ok(Math.abs(pool.c[0] * 1e60 - 1) < 1e-10);
});

test('a coupled residual can be smaller than one input ulp while exceeding its own', () => {
  const water = new Pool('water'), air = new Pool('air');
  const system = new System([], [water, air], []);
  air.c[IX.o2] = 1;
  system.step(0);
  system.rejects = 32;
  system.continuing = true;
  const row = IX.aa, col = air.c.length + IX.o2;
  system.F[row] = 5e-14;
  assert.equal(system.atPrecision(), false);
  system.J[row * system.N + col] = 1e3;
  assert.equal(system.atPrecision(), true);
  system.F[row] = 5e-13;
  assert.equal(system.atPrecision(), false);
});

test('a predicted substep is a guess only, and never carries into a new interval', () => {
  const pool = new Pool('water'), guesses = [], recorded = [];
  pool.c[0] = 1;
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) {
      guesses[recorded.length] ??= pool.c[0];
      add(pool, 0, recorded.length === 1 ? 0.5 : 1);
    },
    record(into, h) { recorded.push(into[0] * h); },
  }]);
  system.maxStep = 0.125;
  system.rejects = 32;
  system.continuing = true;
  system.substeps = 0;
  system.step(0.25, false, 1);
  system.step(0.125);
  assert.deepEqual(guesses, [1, 1.25, 1.1875]);
  assert.deepEqual(recorded, [0.125, 0.0625, 0.125]);
  assert.equal(pool.c[0], 1.3125);
});

test('backtracking can resolve a response narrower than a thousandth of a correction', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  const flux = x => 1 - 1e12 * (x - 1) ** 2;
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) { add(pool, 0, flux(pool.c[0])); },
    record() {},
  }]);
  system.step(0);
  assert.ok(system.retry(1, 1e-25, true));
  assert.ok(pool.c[0] > 1);
  assert.ok(Math.abs(pool.c[0] - 1 - flux(pool.c[0])) < 1e-8);
});

test('one pool can reject a shorter correction, but only a full balance can accept it', () => {
  function replay(screen) {
    const lake = new Pool('lake'), sea = new Pool('sea');
    lake.c[0] = sea.c[0] = 1;
    let visits = 0;
    const system = new System([lake], [sea], [{
      pool: lake, reads: [lake],
      flow(add) { add(lake, 0, 1 - 1e12 * (lake.c[0] - 1) ** 2); },
      record() {},
    }, {
      pool: sea, reads: [sea],
      flow(add) { visits++; add(sea, 0, -0.1 * sea.c[0]); },
      record() {},
    }]);
    if (screen) system.screens = system.readers;
    system.step(0);
    assert.ok(system.retry(1, 1e-25, true));
    return { visits, result: [lake.c, sea.c, system.F, system.R] };
  }
  const fast = replay(true), full = replay(false);
  assert.ok(fast.visits < full.visits);
  assert.deepEqual(fast.result, full.result);
});

test('a recurring local stall remembers the shorter successful step', () => {
  const pool = new Pool('water'), accepted = [];
  pool.c[0] = 1;
  const system = new System([pool], [], [{
    pool, reads: [pool],
    flow(add) {
      const x = pool.c[0];
      add(pool, 0, -2.5 * x * x / (0.01 + x * x));
    },
    record(into, h) { accepted.push([h, into[0] * h]); },
  }]);
  system.refine = () => false;
  system.maxStep = Infinity;
  system.substeps = 1;
  system.rejects = 32;
  system.continuing = true;
  system.retry = () => assert.fail('ran the full rescue sequence again');
  system.step(0.5, true, 1);
  assert.ok(system.maxStep < 0.5);
  assert.equal(accepted.reduce((t, [h]) => t + h, 0), 0.5);
  assert.ok(Math.abs(accepted.reduce((x, [, m]) => x + m, 1) - pool.c[0]) < 1e-8);
});

test('a stalled planetary leaf can backtrack across a steep response before splitting time again', () => {
  const pool = new Pool('water');
  pool.c[0] = 1;
  const sink = x => 2.5 * x * x / (0.01 + x * x);
  let spent = 0;
  const system = new System([pool], [], [{
    pool, reads: [pool],
    flow(add) { add(pool, 0, -sink(pool.c[0])); },
    record(into, h) { spent -= into[0] * h; },
  }]);
  system.ptc = system.continuing = true;
  system.refine = () => false;
  system.maxStep = Infinity;
  system.substeps = 1;
  system.rejects = 32;
  system.step(0.5, true, 1);
  assert.ok(!system.skipped && spent > 0);
  assert.ok(Math.abs(pool.c[0] + spent - 1) < 1e-8);
  assert.ok(Math.abs(spent - 0.5 * sink(pool.c[0])) < 1e-8);
});
