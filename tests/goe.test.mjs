import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, event } from '../tools/goe.mjs';

test('a single dip disqualifies a larger rise even if oxygen recovers', () => {
  assert.deepEqual(event([0, 10, 9, 10, 11], 90), { start: 2, rise: 1, midpointMa: 3975 });
});

test('accept equality and the last fully observable window', () => {
  assert.equal(event([0, 1, 2, 4, 4, 4, 4], 30).midpointMa, 4155);
  assert.equal(event([0, 1, 2, 4, 4, 4, 3], 30), null);
  assert.equal(event([0, 1, 2, 4, 4, 4], 30), null);
});

test('use absolute gains, never losses or a fixed oxygen threshold', () => {
  assert.equal(event([6, 2, 1, 1], 90), null);
  assert.equal(event([0, 1e-12, 1e-12], 90).midpointMa, 4155);
  assert.equal(event([1, 3, 6, 6], 90).midpointMa, 4065);
});

test('reject histories with skipped chemistry or missing samples', () => {
  const run = { seed: 'test', rows: [{ t: 2500, climate: { ago: 1700 } }], oxygen: Array(5001).fill(0) };
  assert.throws(() => analyse({ ...run, skipped: 1 }), /Skipped chemistry/);
  assert.equal(analyse(run).midpointMa, undefined);
  run.oxygen.pop();
  assert.throws(() => analyse(run), /Incomplete/);
});

test('a later reversal is reported separately from the qualifying rise', () => {
  const oxygen = Array(5001).fill(0).fill(0.15, 180);
  const run = { seed: 'test', rows: [{ t: 2500, climate: { ago: 1700 } }], oxygen, skipped: 0 };
  assert.equal(analyse(run).firstDropMa, null);
  oxygen.fill(0, 361);
  const result = analyse(run);
  assert.equal(result.endpointPAL, 1);
  assert.equal(result.midpointMa, 4155);
  assert.equal(result.firstDropMa, 4019.5);
  oxygen[360] = 0;
  assert.equal(analyse(run).endpointPAL, null);
});
