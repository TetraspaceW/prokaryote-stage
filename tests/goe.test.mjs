import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, event, eventToEnd } from '../tools/goe.mjs';

test('a dip reduces the credited gain without moving the date to the rebound', () => {
  const oxygen = [0, 10, 9, 10, 11];
  assert.deepEqual(event(oxygen, 90), { start: 0, rise: 9, midpointMa: 4155 });
  assert.deepEqual(eventToEnd(oxygen, 90), { start: 2, rise: 1, midpointMa: 3975 });
});

test('accept equality and the last fully observable window', () => {
  assert.equal(event([0, 1, 2, 4, 4, 4, 4], 30).midpointMa, 4155);
  assert.equal(event([0, 1, 2, 4, 4, 4, 3], 30).rise, 3);
  assert.equal(event([0, 1, 2, 4, 4, 4, 0], 30), null);
  assert.equal(event([0, 1, 2, 4, 4, 4], 30), null);
});

test('a noisy transition beats a trace precursor and a later, cleaner jump', () => {
  // The trace step holds exactly. The main rise overshoots, then fluctuates
  // and briefly returns to baseline. A larger rise follows much later.
  const raw = Array(1301).fill(0).fill(1e-9, 180).fill(1, 600).fill(5, 1050);
  raw[600] = 100;
  for (let i = 601; i < 1050; i++) raw[i] = i % 23 === 0 ? 0 : (i % 2 ? 0.8 : 1.2);
  for (const scale of [1e-20, 1, 1e5]) {
    const oxygen = raw.map(x => x * scale);
    for (const age of [1800, 4200]) {
      assert.deepEqual(event(oxygen, 0.5, age), {
        start: 420, rise: 0.8 * scale - 1e-9 * scale, midpointMa: age - 255,
      });
    }
  }
});

test('a pulse and a short-lived trough in an established atmosphere are not oxygenations', () => {
  const spike = Array(800).fill(0).fill(100, 240, 280);
  assert.equal(event(spike, 0.5), null);
  const trough = Array(800).fill(1).fill(0, 240, 280);
  assert.equal(event(trough, 0.5), null);
  assert.equal(event(Array(800).fill(3), 0.5), null);
});

test('90% support includes equality, counts the last sample, and needs all 90 Myr', () => {
  const oxygen = Array(361).fill(0).fill(3, 180);
  oxygen.fill(0, 181, 199); // 18 of 180 follow-up samples
  assert.equal(event(oxygen, 0.5).rise, 3);
  oxygen[360] = 0;
  assert.equal(event(oxygen, 0.5), null);
  oxygen.pop();
  assert.equal(event(oxygen, 0.5), null);
});

test('use absolute gains, never losses or a fixed oxygen threshold', () => {
  assert.equal(event([6, 2, 1, 1], 90), null);
  assert.equal(event([0, 1e-12, 1e-12], 90).midpointMa, 4155);
  assert.equal(event([1, 3, 6, 6], 90).midpointMa, 4065);
});

test('choose the first substantial held rise even with a much larger later step', () => {
  // A small precursor, a two-stage transition, then a larger rise in oxic air.
  const history = [0, 0.01, 0.01, 1, 4, 4, 4, 12, 12];
  for (const scale of [1, 1e-18, 1e6]) {
    const o2 = history.map(v => v * scale);
    assert.deepEqual(event(o2, 90, 2800), { start: 3, rise: 3 * scale, midpointMa: 2485 });
    assert.deepEqual(eventToEnd(o2, 90, 2800), event(o2, 90, 2800));
  }
});

test('use one decade of held gains, excluding failed spikes and incomplete follow-up', () => {
  const history = [0, 1000, 0, 1, 1, 11, 11, 2000];
  assert.equal(event(history, 90).start, 2); // exactly a tenth of the largest held gain
  history[3] = 0.99;
  assert.equal(event(history, 90).start, 4);
  assert.equal(event([0, 1, 2, 2, 4, 4], 90).start, 0); // earliest tie, no chaining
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
  const dip = analyse(run);
  assert.equal(dip.midpointMa, result.midpointMa);
  assert.equal(dip.firstDropMa, 4020);
  assert.equal(dip.strictMidpointMa, null);
  assert.equal(dip.largestHeldMidpointMa, null);
  assert.equal(dip.toEndMidpointMa, null);
});

test('a smaller sustained rise can outlast a larger qualifying event', () => {
  const o2 = [0, 10, 10, 1, 5, 5, 6];
  assert.equal(event(o2, 90).start, 0);
  assert.deepEqual(eventToEnd(o2, 90), { start: 3, rise: 4, midpointMa: 3885 });
  o2[6] = 4;
  assert.equal(eventToEnd(o2, 90), null);
  assert.equal(event(o2, 90).start, 0);
});

test('the original event can lose some or all of its gain after the 90 Myr hold', () => {
  const oxygen = Array(5001).fill(0.15).fill(0.45, 180).fill(0.3, 361);
  const run = { seed: 'test', rows: [{ t: 2500, climate: { ago: 1700 } }], oxygen };
  const partial = analyse(run);
  assert.equal(partial.retainedGainPAL, 1);
  assert.ok(partial.firstDropMa);
  oxygen[5000] = 0.15;
  assert.equal(analyse(run).retainedGainPAL, 0);
  oxygen[5000] = 0;
  assert.equal(analyse(run).retainedGainPAL, -1);
  assert.equal(analyse(run).midpointMa, partial.midpointMa);
});

test('persistence to the end requires the full retention window and keeps the earlier tied rise', () => {
  assert.equal(eventToEnd([0, 0, 0, 1], 90), null);
  assert.equal(eventToEnd([0, 0, 1, 1], 90).start, 1);
  assert.equal(eventToEnd([0, 1, 2, 2], 90).start, 0);
  assert.equal(eventToEnd([1, 1, 1, 1], 90), null);
  assert.throws(() => eventToEnd([0, 1, 2], 20), /divide 90/);
});

test('post-retention minimum excludes the retention window and needs further observations', () => {
  const oxygen = Array(5001).fill(0).fill(0.15, 180).fill(0.225, 361);
  const run = { seed: 'test', rows: [{ t: 2500, climate: { ago: 1700 } }], oxygen };
  const r = analyse(run);
  assert.equal(r.minPALAfterRetention, 1.5);
  assert.equal(r.toEndEndpointPAL, 1);
  assert.equal(r.toEndRisePAL, 1);
  assert.equal(r.toEndMidpointMa, r.midpointMa);
  oxygen.fill(0).fill(0.15, 4820);
  assert.equal(analyse(run).toEndMidpointMa, 1835);
  assert.equal(analyse(run).minPALAfterRetention, null);
  oxygen.fill(0);
  assert.equal(analyse(run).minPALAfterRetention, null);
  assert.equal(analyse(run).toEndRisePAL, null);
});

test('late oxygen covers 2.0 through 1.7 Gya and compares paired medians without dividing by zero', () => {
  const oxygen = Array(5001).fill(0.075).fill(0.3, 4400);
  const run = { seed: 'test', rows: [{ t: 2500, climate: { ago: 1700 } }], oxygen };
  oxygen[4400] = 0.15;
  const r = analyse(run);
  assert.equal(r.minPALFinal300, 1);
  assert.equal(r.medianPALFinal300, 2);
  assert.equal(r.lateMinusEarlyPAL, 1.5);
  assert.equal(r.lateOverEarly, 4);
  oxygen[5000] = 0;
  oxygen.fill(0, 0, 4400);
  const fromZero = analyse(run);
  assert.equal(fromZero.minPALFinal300, 0);
  assert.equal(fromZero.lateMinusEarlyPAL, 2);
  assert.equal(fromZero.lateOverEarly, null);
});
