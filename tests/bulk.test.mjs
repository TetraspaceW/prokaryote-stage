import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, HOLDS } from '../js/chem.js';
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

test('a coupled residual can be below one input ulp even on the first attempt', () => {
  const water = new Pool('water'), air = new Pool('air');
  const system = new System([], [water, air], []);
  air.c[IX.o2] = 1;
  system.step(0);
  const row = IX.aa, col = air.c.length + IX.o2;
  system.F[row] = 5e-14;
  assert.equal(system.atPrecision(), false);
  system.J[row * system.N + col] = 1e3;
  assert.equal(system.atPrecision(), true);
  system.F[row] = 5e-13;
  assert.equal(system.atPrecision(), false);
});

test('a recovered core can take a damped step larger than a past failure', () => {
  const pool = new Pool('sea'), steps = [];
  pool.c[0] = 1;
  const system = new System([], [pool], [{
    pool, reads: [pool],
    flow(add) {
      const x = pool.c[0];
      add(pool, 0, -10 * x * x / (0.01 + x * x));
    },
    record(into, h) { steps.push(h); },
  }]);
  // After a prolonged transient the solver can double its step again.
  // A clipped Newton correction still oscillates across this sharp sink.
  system.refine = () => false;
  system.known = 1 / 16;
  system.maxStep = 1 / 8;
  system.rejects = 32;
  system.substeps = 256;
  system.calm = 0;
  system.step(1 / 8, false, 3);
  assert.deepEqual(steps, [1 / 8]);
  const x = pool.c[0];
  assert.ok(x > 0 && Math.abs(x - 1 + 1.25 * x * x / (0.01 + x * x)) < 1e-8);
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

test('a failed second half rolls back the first half and the next step starts clean', () => {
  for (const throws of [false, true]) {
    const water = new Pool('water'), air = new Pool('air');
    air.c[IX.ch4] = 1;
    water.c[IX.o2] = 1;
    const mix = new Transfer('gas', water, air, 1, { of:[IX.ch4] });
    const burn = new Reaction('ch4+o2>co2+h2o', water, q => q[IX.ch4]*q[IX.o2]);
    const system = new System([water], [air], [mix, burn]);
    const before = [water.c.slice(), air.c.slice()];
    let saw = false;
    system.refine = h => {
      if (!system.substeps) return h > 0.5;
      saw = burn.ran > 0 && mix.moved[IX.ch4] > 0;
      if (throws) throw Error('failed check');
      return true;
    };
    if (throws) assert.throws(() => system.step(1), /failed check/);
    else { system.step(1); assert.ok(system.skipped); }
    assert.ok(saw);
    assert.deepEqual([water.c, air.c], before);
    assert.equal(burn.ran, 0);
    assert.ok(mix.moved.every(x => x === 0) && system.increment.every(x => x === 0));
    system.refine = null;
    system.step(1);
    assert.ok(!system.skipped && burn.ran > 0 && mix.moved[IX.ch4] > 0);
  }
});

test('invalid inputs never masquerade as zero flux or a completed step', () => {
  const a = new Pool('a'), b = new Pool('b');
  a.c.fill(1);
  const i = IX.ch4;
  assert.throws(() => new System([a], [a], []), /Duplicate reservoir/);
  for (const bad of [-1, NaN, Infinity]) {
    const pool = new Pool('bad');
    pool.c[i] = bad;
    assert.throws(() => new System([], [pool], []).step(1), /Invalid reservoir/);
    const shallow = new Pool('dry', undefined, { depth:bad });
    assert.throws(() => new System([], [shallow], []).step(1), /Invalid reservoir/);
  }
  const invalid = new System([a], [b], [new Transfer('mix', a, b, { [i]:NaN }, { of:[i] })]);
  for (const h of [-1, NaN, Infinity]) assert.throws(() => invalid.step(h), /duration/);
  assert.throws(() => invalid.step(1), /coefficient/);
  for (const bad of [NaN, Infinity]) {
    const r = new Reaction('ch4+o2>co2+h2o', a, () => bad);
    const t = new Transfer('flux', a, b, null, { of:[i], flux:() => bad });
    for (const p of [r,t]) {
      const system = new System([a], [b], [p]);
      system.step(1);
      assert.ok(system.skipped);
      assert.equal(r.ran, 0);
      assert.equal(t.moved[i], 0);
      assert.ok(a.c.every(x => x === 1) && b.c.every(x => x === 0));
    }
  }
});

test('a below-tolerance transfer still moves a paid fraction of the inventory', () => {
  const i = IX.o2;
  for (const stock of [1, 1e-12, 1e-24, 1e-36]) {
    const a = new Pool('water'), b = new Pool('air');
    a.c[i] = stock;
    const t = new Transfer('gas exchange', a, b, 2, { of:[i] });
    const system = new System([a], [b], [t]);
    system.step(0.5);
    assert.ok(!system.skipped);
    assert.ok(Math.abs(a.c[i] / stock - 2/3) < 1e-9);
    assert.ok(Math.abs(b.c[i] / stock - 1/3) < 1e-9);
    assert.ok(Math.abs(t.moved[i] / stock + 1/3) < 1e-9);
  }
  const water = new Pool('empty');
  const unpaid = new System([], [water], [{
    pool:water, reads:[water],
    flow(add) { add(water, i, -1e-21); },
    record() {},
  }]);
  unpaid.step(1);
  assert.ok(unpaid.skipped);
  assert.equal(water.c[i], 0);
});

test('a trace exchange also equilibrates beside a large, independent supply', () => {
  const i = IX.o2, stock = 1e-31, a = new Pool('water'), b = new Pool('air');
  a.c[i] = stock;
  const large = new Transfer('source', a, new Pool('rock',undefined,{endless:true}), 0,
    { of:[IX.ace], flux:() => 4 });
  const tiny = new Transfer('exchange', a, b, 2, { of:[i] });
  const system = new System([a], [b], [large,tiny]);
  system.step(0.5);
  assert.ok(!system.skipped);
  assert.equal(a.c[IX.ace], 2);
  assert.ok(Math.abs(a.c[i] / stock - 2/3) < 1e-9, String(a.c[i] / stock));
  assert.ok(Math.abs(b.c[i] / stock - 1/3) < 1e-9);
  assert.ok(Math.abs(tiny.moved[i] / stock + 1/3) < 1e-9);
});

test('an underflowing gradient cannot force another compound onto a tiny time grid', () => {
  // Exercise both elimination of passive links and ordinary partition
  // exchange. Preserve the tiny inventory, then reconnect on fresh input.
  for (const eq of [null, (i, value) => value]) {
    const a = new Pool('water'), b = new Pool('deep');
    const link = new Transfer('mix', a, b, 2, { eq, share: 0.125 });
    const system = new System([a], [b], [link]);
    const trace = a.c[IX.n2o] = 9e-319;
    a.c[IX.o2] = 1;
    system.step(0.5);
    assert.equal(system.skipped, 0);
    assert.equal(system.substeps, 1);
    assert.equal(link.moved[IX.n2o], 0);
    assert.equal(a.c[IX.n2o], trace);
    assert.equal(b.c[IX.n2o], 0);
    assert.ok(Math.abs(link.moved[IX.o2] + 1 / 2.125) < 1e-10);
    b.c[IX.n2o] = 1;
    system.step(0.5);
    assert.equal(system.skipped, 0);
    assert.ok(Math.abs(link.moved[IX.n2o] - 1 / 2.125) < 1e-10);
    assert.ok(Math.abs(a.c[IX.n2o] * link.share + b.c[IX.n2o] - 1) < 1e-10);
  }
});

test('one whole reaction is recalculated when a trace trial would overdraw its donor', () => {
  const a = new Pool('water'), b = new Pool('air'), t = 0.5;
  a.c[IX.ch4] = 1e-28;
  a.c[IX.o2] = 1;
  const r = new Reaction('ch4+o2>co2+h2o', a, c => 20 * c[IX.ch4] * HOLDS[IX.ch4],
    { massAction:true, route:{ [IX.co2]:b } });
  const system = new System([a], [b], [r]);
  // Force a trial with the right absolute accuracy and the wrong budget.
  const residual = system.residual.bind(system);
  let shifted = false;
  system.residual = h => {
    if (!shifted) {
      shifted = true;
      a.c[IX.ch4] = 1e-20;
    }
    return residual(h);
  };
  system.step(t);
  assert.ok(!system.skipped);
  const extent = 1e-28 * HOLDS[IX.ch4] * 10 / 11;
  assert.ok(Math.abs(r.ran / extent - 1) < 1e-8, String(r.ran / extent));
  assert.ok(Math.abs(a.c[IX.ch4] / 1e-28 - 1/11) < 1e-8);
  assert.ok(Math.abs(b.c[IX.co2] * HOLDS[IX.co2] / extent - 1) < 1e-8);
});

test('a small representable credit is posted even in a large reservoir', () => {
  const p = new Pool('water'), i = IX.glc;
  const t = new Transfer('deposition', p, new Pool('source',undefined,{endless:true}), 0,
    { of:[i], flux:()=>1e-12 });
  const system = new System([], [p], [t]);
  p.c[i] = 1;
  system.step(1);
  assert.equal(p.c[i], 1 + t.moved[i]);
});

test('passive mixing and a competing reaction agree with the three-pool balance', () => {
  const i = IX.ace, h = 0.5, share = 0.05, deep = 0.025;
  for (const stock of [1, 1e-31]) for (const [k, m, d] of [
    [0.05, 1e10, 1e5], [1e9, 0.2, 1e5], [1e9, 1e10, 1.5],
  ]) for (const source of [0,1,2]) for (const reverse of [false,true]) {
    const a = new Pool('vent'), b = new Pool('bottom'), c = new Pool('open');
    const mix = reverse
      ? new Transfer('vent', b,a,k*share, { of:[i], share:1/share })
      : new Transfer('vent', a,b,k, { of:[i], share });
    const up = new Transfer('mix', b,c,m, { of:[i], share:deep });
    const sink = new Reaction('ace>ch4+co2', a, q => d * HOLDS[i] * q[i], { massAction:true });
    const system = new System([a], [b,c], reverse ? [sink,up,mix] : [mix,up,sink]);
    [a,b,c][source].c[i] = stock;
    // Substitute the balances of the two outer pools into the middle one.
    const f = h*k / (1+h*(k+d)), g = h*m / (1+h*m*deep);
    const B = (b.c[i] + share*f*a.c[i] + g*c.c[i]) / (1 + share*(1+h*d)*f + g);
    const A = a.c[i] / (1+h*(k+d)) + f*B;
    const C = (c.c[i] + h*m*deep*B) / (1+h*m*deep);
    system.step(h);
    assert.ok(!system.skipped && system.substeps === 1);
    for (const [actual,expected] of [[a.c[i],A], [b.c[i],B], [c.c[i],C], [sink.ran,h*d*HOLDS[i]*A]])
      assert.ok(Math.abs(actual / expected - 1) < 1e-7, actual + ' vs ' + expected);
    const moved = reverse ? -mix.moved[i] / share : mix.moved[i];
    assert.ok(Math.abs(a.c[i] - a.c0[i] + sink.ran / HOLDS[i] - moved) < stock * 1e-9);
    assert.ok(Math.abs(b.c[i] - b.c0[i] + share*moved - up.moved[i]) < stock * 1e-9);
  }
});

test('closed loops and parallel routes conserve the individual signed transfers', () => {
  const i = IX.ch4, h = 0.5;
  for (const n of [2,3,4]) for (const k of [0.1, 1e9, 1e13]) for (const stock of [1,1e-31]) {
    const water = Array.from({ length:n }, (_,j) => new Pool('pool' + j));
    const loop = water.map((p,j) => new Transfer('link', p,water[(j+1)%n],k, { of:[i] }));
    const system = new System([],water,loop);
    water[0].c[i] = stock;
    system.step(h);
    assert.ok(!system.skipped && system.substeps === 1);
    // The mean stays fixed. The two- and three-site rings each have
    // one decay rate. On four sites the alternating mode decays faster.
    for (let j = 0; j < n; j++) {
      const alt = n === 4 ? (j%2 ? -0.25 : 0.25) : 0;
      const expected = 1/n + (+(j === 0) - 1/n - alt)/(1 + (6-n)*h*k) + alt/(1+4*h*k);
      const moved = loop[j].moved[i] - loop[(j+n-1)%n].moved[i];
      assert.ok(Math.abs(water[j].c[i]/stock - expected) < 1e-9);
      assert.ok(Math.abs(water[j].c0[i] + moved - water[j].c[i]) < stock * 1e-9);
    }
    assert.ok(Math.abs(loop.reduce((v,t) => v + t.moved[i],0)) < stock * 1e-9);
  }
});

test('a dry row supplies nothing to its remaining neighbour during a trial', () => {
  const a = new Pool('local'), b = new Pool('sea'), i = IX.ace;
  const t = new Transfer('mix', a,b,1e6, { of:[i] });
  const r = new Reaction('ace>ch4+co2', a, c => 2 * c[i] * HOLDS[i], { massAction:true });
  const system = new System([a],[b],[t,r]);
  system.step(0);
  a.c[i] = 1;
  system.residual(1);
  assert.equal(system.R[i], -2);
  assert.ok(system.R[b.c.length+i] === 0);
  a.c[i] = 0;
  system.step(1);
  assert.ok(!system.skipped && !r.ran && !t.moved[i]);
});

test('a fast passive link cannot mask competing transfers at steady concentrations', () => {
  const i = IX.ace, k = 2 ** 30, d = 2 ** -36, s = (1 + 3*k)*d;
  const a = new Pool('a'), b = new Pool('b'), bath = new Pool('bath', undefined, { endless:true });
  a.c[i] = b.c[i] = bath.c[i] = 1;
  const pump = new Transfer('pump', a, b, 0, { of:[i], flux:() => s });
  const mix = new Transfer('mix', a, b, k, { of:[i] });
  const intoA = new Transfer('bath A', a, bath, k, { of:[i] });
  const intoB = new Transfer('bath B', b, bath, k, { of:[i] });
  const system = new System([a], [b], [pump, mix, intoA, intoB]);
  // By symmetry A=1+d and B=1-d. The pump must fund d plus
  // losses of 2kd to B and kd to the bath. All are binary fractions.
  system.step(1);
  assert.ok(!system.skipped && system.substeps === 1);
  assert.equal(mix.moved[i], -2*k*d);
  assert.equal(intoA.moved[i], -k*d);
  assert.equal(intoB.moved[i], k*d);
  assert.equal(a.c[i], 1+d);
  assert.equal(b.c[i], 1-d);
});

test('a batched equilibrium can partition unequally between pools', () => {
  const i = IX.ace, a = new Pool('a'), b = new Pool('b');
  b.c[i] = 1;
  const t = new Transfer('partition', a, b, 1, {
    of:[i], batch:{ refresh() {}, coefficients:1, eq:(_,v) => 2*v },
  });
  const system = new System([a], [b], [t]);
  system.step(1);
  assert.ok(!system.skipped && system.substeps === 1);
  // A = 2B - A and A+B = 1.
  for (const x of [t.moved[i], a.c[i], b.c[i]]) assert.ok(Math.abs(x - 0.5) < 1e-10);
});

test('eliminating two neighbours gives the exact wet and dry trial Jacobians', () => {
  const i = IX.ace;
  for (const dry of [false, true]) {
    const a = new Pool('a'), b = new Pool('b'), c = new Pool('c');
    const loss = new Pool('loss', undefined, { endless:true });
    const link = (x,y,k) => new Transfer('link', x, y, k, { of:[i] });
    const system = new System([a], [b,c], [
      link(a,b,1), link(a,c,2), link(b,c,0.5), link(a,loss,1), link(b,loss,dry ? 2 : 0),
    ]);
    system.step(0);
    a.c[i] = b.c[i] = c.c[i] = 1;
    system.residual(1);
    system.jacobian(1);
    // Zero opening stocks. Eliminating A gives F_A = (5a-b-2c)/4.
    // The remaining link has rate 1. The other rates at B and C
    // are u = -(a+b)/4 - lossB and v = -(a+c)/2.
    // Wet B gives F_B = b-(u+c)/2, F_C = c-v+(c-u)/2.
    // Dry B gives F_B = b-u-c, F_C = 2c-v.
    const expected = [
      [5/4, -1/4, -1/2],
      dry ? [1/4, 13/4, -1] : [1/8, 9/8, -1/2],
      dry ? [1/2, 0, 5/2] : [5/8, 1/8, 2],
    ];
    const rows = [i, i+a.c.length, i+2*a.c.length];
    for (const [j,r] of rows.entries()) {
      assert.equal(system.F[r], expected[j].reduce((x,y) => x+y, 0));
      assert.deepEqual(rows.map(col => system.J[system.jacobianIndex(r,col)]), expected[j]);
    }
  }
});

test('a large round trip cannot hide a small unpaid change in either pool', () => {
  const i = IX.ace, opening = 1 / 512;
  for (const partial of [false, true]) {
    const a = new Pool('shelf'), b = new Pool('sea');
    a.c[i] = opening;
    b.c[i] = 1;
    let flux = 0.5;
    const t = new Transfer('current', a, b, 0, { of:[i], flux:() => flux });
    const system = new System([], [a,b], [t]);
    system.step(1);
    // Drain back to the initial stock, directly or in two parts.
    // The guess is accurate enough for the pulse, but using that
    // accuracy for the final balance would leave an unpaid debit.
    const drain = (target, error) => {
      flux = -(a.c[i] / target - 1) * a.c[i];
      system.increment[i] = target + error - a.c[i];
      system.increment[a.c.length + i] = -system.increment[i];
      system.step(1, true);
      assert.ok(!system.skipped);
    };
    if (partial) drain(a.c[i] / 4, 2 ** -40);
    drain(opening, partial ? 0 : 2 ** -48);
    assert.ok(Math.abs(a.c[i] - opening - t.moved[i]) <= Number.EPSILON);
    assert.ok(Math.abs(b.c[i] - 1 + t.moved[i]) <= Number.EPSILON);
  }
});
