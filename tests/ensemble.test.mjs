import test from 'node:test';
import { readFileSync } from 'node:fs';
import { LIFE } from '../js/planet.js';
import { TODAY } from '../js/processes.js';
import { stepBudgetMs, stepTiming } from '../tools/goe.mjs';
import assert from 'node:assert/strict';
import { assess, measure, minimumOfMedians, options, planWorlds, reservoirDistributions, summarise } from '../tools/ensemble.mjs';

test('the ensemble can stay elevated while individual histories dip at different times', () => {
  const traces = [[0, 3, 3], [4, 0, 4], [2, 2, 0]];
  assert.equal(minimumOfMedians(traces), 2);
  assert.ok(traces.every(t => Math.min(...t) === 0));
  traces[0][2] = 0;
  assert.equal(minimumOfMedians(traces), 0);
});

test('default calibration uses the historical 21 seeds and caps concurrent jobs', () => {
  const args = ['--out', '/tmp/test'];
  const config = options(args);
  assert.equal(config.scale, LIFE.scale);
  assert.equal(config.seeds.length, 21);
  assert.equal(config.seeds[0], 'hadean-01');
  assert.equal(config.seeds[20], 'hadean-21');
  assert.ok(config.jobs >= 1 && config.jobs <= 12);
  assert.throws(() => options([...args, '--jobs', '13']));
  assert.throws(() => options([...args, '--seeds', 'a,a']), /Duplicate/);
  assert.throws(() => options([...args, '--seeds', '../outside']), /Invalid/);
  assert.throws(() => options([...args, '--count', '0']));
  assert.throws(() => options([...args, '--scale', 'NaN']));
  assert.deepEqual(options([...args, '--seeds', 'b,a']).seeds, ['b', 'a']);
});

test('batch planning produces independent planet commands in the requested order', () => {
  const plans = planWorlds(options([
    '--plan', '--era', 'archean', '--home', 'mat', '--seeds', 'b,a',
    '--scale', '150', '--chemistry-step', '0.25',
  ]));
  assert.deepEqual(plans, ['b', 'a'].map(seed => ({
    era: 'archean', seed,
    args: ['--era', 'archean', '--home', 'mat', '--seconds', '1100', '--gen-s', '90',
      '--ptc', '--trace-o2', '--seeds', seed, '--scale', '150', '--chemistry-step', '0.25'],
  })));
  assert.throws(() => options(['--plan', '--analyse']), /either/);
  assert.throws(() => options(['--plan', '--seeds', 'b,b']), /Duplicate/);
  assert.throws(() => options([]), /--out/);
});

function fixture() {
  const run = {
    seed: 'hadean-01', home: 'shallows', skipped: 0,
    rows: [{ t: 2500, climate: { ago: 1700 }, air: { o2: 0 } }],
    checkpoints: { 2800: { deepSulfateUM: 100 }, 2500: { deepSulfateUM: 1 } },
    oxygen: Array(5001).fill(0),
  };
  return { era: 'hadean', seconds: 2500, genS: 90, scale: 350000, ptc: true, chemistryStepMyr: 0.25, runs: [run] };
}

test('the opening and later intervals have the same inclusive 7.5 second limit', () => {
  assert.equal(stepBudgetMs, 7500);
  const opening = stepTiming([stepBudgetMs], 0.5);
  assert.equal(opening.realtime, true);
  assert.equal(opening.openingMs, stepBudgetMs);
  assert.equal(opening.worstPlayMs, null);
  assert.equal(opening.worstPlayAt, null);
  const both = stepTiming([stepBudgetMs + 0.01, stepBudgetMs + 0.01], 1);
  assert.equal(both.slowSteps, 2);
  assert.equal(both.worstPlayAt, 0.5);
  assert.throws(() => stepTiming([NaN, 0], 1), /Invalid step timing/);
});

test('one late gameplay interval fails an otherwise qualifying ensemble', () => {
  const data = fixture(), run = data.runs[0];
  run.oxygen.fill(0.04 * TODAY, 2 * (4200 - 2285));
  const report = () => assess([measure(data, run.seed, data)], [run.oxygen.slice(2 * (4200 - 2220))]);
  const old = report();
  assert.equal(old.abundance.medianTargetsMet, true);
  assert.deepEqual(old.runtime.unmeasured, [run.seed]);
  assert.equal(old.passes, false);
  run.stepMs = Array(5000).fill(10);
  assert.throws(report, /recorded step budget/);
  run.stepBudgetMs = 750; // An older run can be re-scored without a new simulation.
  run.realtime = false;
  run.setupMs = 8000;
  run.stepMs[0] = stepBudgetMs;
  run.stepMs[481] = stepBudgetMs;
  assert.equal(report().passes, true);
  run.stepMs[0] += 0.0001;
  assert.equal(report().passes, false);
  run.stepMs[0] = stepBudgetMs;
  run.stepBudgetMs = 10000; // A file cannot grant itself extra time.
  run.stepMs[481] += 0.0001;
  run.realtime = true; // analysis must verify the recorded times
  const slow = report();
  assert.equal(slow.passes, false);
  assert.deepEqual(slow.runtime.slowWorlds, [run.seed]);
  assert.equal(slow.runtime.worstSetupMs, run.setupMs);
  assert.equal(slow.runtime.stepBudgetMs, stepBudgetMs);
  assert.equal(slow.runtime.worstOpeningMs, stepBudgetMs);
  assert.equal(slow.runtime.worstPlayMs, run.stepMs[481]);
  const row = measure(data, run.seed, data);
  assert.equal(row.slowSteps, 1);
  assert.equal(row.worstAt, 240.5);
  assert.equal(row.worstMs, run.stepMs[481]);
  assert.equal(row.worstPlayAt, 240.5);
  assert.equal(row.worstPlayMs, run.stepMs[481]);
  for (const v of [null, NaN, Infinity, -1]) {
    run.stepMs[481] = v;
    assert.throws(report, /Invalid step timing/);
  }
  run.stepMs.pop();
  assert.throws(report, /Incomplete step timings/);
});

test('the 2.5 Ga sulfate limit uses the strict ensemble median independently of oxygen timing and persistence', () => {
  const report = (values, dip = false) => {
    const late = [];
    const rows = values.map((deepSulfateUM, i) => {
      const data = fixture(), run = data.runs[0];
      run.seed = 'sulfate-' + i;
      run.oxygen.fill(0.04 * TODAY, 2 * (4200 - 2285));
      if (dip) run.oxygen[4000] = 0;
      late.push(run.oxygen.slice(2 * (4200 - 2220)));
      if (deepSulfateUM === undefined) delete run.checkpoints[2500];
      else run.checkpoints[2500].deepSulfateUM = deepSulfateUM;
      return measure(data, run.seed, data);
    });
    return assess(rows, late);
  };
  const pass = report([5000, 0, 24.999]);
  assert.equal(pass.abundance.medianTargetsMet, true);
  assert.deepEqual(pass.archeanSulfate, {
    applicable: true, ageMa: 2500, limitUM: 25, measured: 3, medianUM: 24.999,
    worldsBelowLimit: 2, medianBelowLimit: true,
  });
  for (const values of [[24, 26], [1, 25, 26], [5213]]) {
    const fail = report(values);
    assert.equal(fail.medianMa, 2330);
    assert.equal(fail.abundance.oxygenTargetsMet, true);
    assert.equal(fail.archeanSulfate.medianBelowLimit, false);
    assert.equal(fail.abundance.medianTargetsMet, false);
  }
  const incomplete = report([1, undefined, 2]);
  assert.equal(incomplete.archeanSulfate.measured, 2);
  assert.equal(incomplete.archeanSulfate.medianUM, null);
  assert.equal(incomplete.archeanSulfate.medianBelowLimit, null);
  assert.equal(incomplete.abundance.medianTargetsMet, false);
  for (const value of [-1, NaN, Infinity]) assert.throws(() => report([value]), /Invalid Archean sulfate/);
  const dip = report([0], true);
  assert.equal(dip.archeanSulfate.medianBelowLimit, true);
  assert.equal(dip.abundance.medianAlwaysInBand, false);
  assert.equal(dip.abundance.medianFractionInBand, 519.5 / 520);
  assert.equal(dip.abundance.medianTargetsMet, true);
});

test('evaluate the post-GOE and final oxygen band without filtering or redating rises', () => {
  const rows = [1e-10, 0.01, 0.03, 0.20, 0.201].map((level, i) => {
    const data = fixture(), run = data.runs[0];
    run.seed = 'band-' + i;
    run.oxygen.fill(level * TODAY, (4200 - 2285) * 2);
    return measure(data, run.seed, data);
  });
  assert.ok(rows.every(r => r.midpointMa === 2330));
  const report = summarise(rows);
  assert.equal(report.abundance.worldsMeetingBoth, 3);
  assert.equal(report.abundance.medianTargetsMet, true);
  assert.equal(report.abundance.medianDateWorlds.length, 5); // tied dates
  assert.equal(report.fractionInBand2220to1700.median, 1);
  assert.equal(report.medianPALFromEndpoint.median, 0.03);
  assert.equal(report.pal2200.median, 0.03);
  assert.equal(summarise(rows.slice(0, 1)).abundance.medianTargetsMet, false);
  const missing = fixture(), absent = measure(missing, missing.runs[0].seed, missing);
  assert.equal(absent.medianPALFromEndpoint, null);
  assert.equal(summarise([absent]).abundance.worldsMeetingBoth, 0);
});

test('the median-date world can collapse even when both ensemble medians pass', () => {
  const rows = [2400, 2330, 2250].map((age, i) => {
    const data = fixture(), run = data.runs[0];
    run.seed = 'world-' + i;
    run.oxygen.fill(0.05 * TODAY, (4200 - age + 45) * 2);
    if (i === 1) run.oxygen[5000] = 0;
    return measure(data, run.seed, data);
  });
  const { abundance } = summarise(rows);
  assert.equal(abundance.medianTargetsMet, true);
  assert.equal(abundance.worldsMeetingBoth, 2);
  assert.equal(abundance.medianDateWorlds[0].seed, 'world-1');
  assert.equal(abundance.medianDateWorlds[0].meetsBoth, false);
});

test('ensemble uses a 0.5 Myr trace for both chemistry steps and preserves pre-rise oxygen independently', () => {
  const data = fixture(), run = data.runs[0];
  run.oxygen.fill(0.15e-8);
  const start = (4200 - 2375) * 2;
  for (let i = 1; i <= 180; i++) run.oxygen[start + i] = 0.15 * i / 1800;
  run.oxygen.fill(run.oxygen[start + 180], start + 181, start + 361);
  for (const chemistryStepMyr of [0.25, 0.5]) {
    data.chemistryStepMyr = chemistryStepMyr;
    const row = measure(data, run.seed, data);
    assert.equal(row.midpointMa, 2330);
    assert.equal(row.peakMa, 2285);
    assert.equal(row.firstDropMa, 2194.5);
    assert.equal(row.pal2330, 0.05);
    assert.ok(Math.abs(row.persistentShare - 1) < 1e-12);
    assert.equal(row.medianPAL90BeforeStart, 1e-8);
    assert.equal(row.medianPAL3500to2700, 1e-8);
    assert.ok(Math.abs(row.risePAL - (0.1 - 1e-8)) < 1e-15);
  }
});

test('persistence from the event includes the endpoint and is distinct from the fixed interval', () => {
  const data = fixture(), run = data.runs[0];
  const measureRun = () => measure(data, run.seed, data);
  assert.equal(measureRun().minPALFromEndpoint, null);
  run.oxygen.fill(0.015, 4820); // last possible endpoint
  run.oxygen.fill(0.03, 4821);
  const row = measureRun(), stats = summarise([row]);
  assert.equal(row.midpointMa, 1835);
  assert.equal(row.minPALFromEndpoint, row.endpointPAL);
  assert.equal(row.minPALAfterRetention, null);
  assert.equal(stats.sustainedAbove1e_6PALFromEndpoint, 1);
  assert.equal(stats.sustainedAbove1e_6PAL2220to1700, 0);
  run.oxygen.fill(0.015, 4500);
  run.oxygen[5000] = 0;
  assert.equal(measureRun().minPALFromEndpoint, 0);
});

test('one low late sample breaks continuity without erasing the time spent oxygenated', () => {
  const data = fixture(), run = data.runs[0];
  run.oxygen.fill(0.015, 3960);
  run.oxygen[3960] = 0;
  const stats = summarise([measure(data, run.seed, data)]);
  assert.equal(stats.fractionAbove1e_6PAL2220to1700.median, 1040 / 1041);
  assert.equal(stats.sustainedAbove1e_6PAL2220to1700, 0);
  assert.equal(stats.finalAbove1e_6PAL, 1);
});

test('a world can lose most of its oxygen and still stay above its early baseline', () => {
  const data = fixture(), run = data.runs[0];
  const start = 2 * (4200 - 2220);
  run.oxygen.fill(1e-12);
  run.oxygen.fill(0.015, 3500);
  run.oxygen.fill(0.015 / 8, start + 1);
  run.oxygen[start] = 0.015 / 16;
  const report = () => summarise([measure(data, run.seed, data)]);
  assert.equal(report().minPAL2220to1700.median, 0.1 / 16);
  assert.equal(report().aboveEarly2220to1700, 1);
  assert.equal(report().finalOverEndpoint.median, 1 / 8);
  run.oxygen[start] = 1e-12;
  assert.equal(report().aboveEarly2220to1700, 0);
  run.oxygen.fill(0);
  assert.equal(report().finalOverEndpoint.n, 0);
});

test('unverified, failed, incomplete or mismatched runs cannot enter a calibration', () => {
  const data = fixture(), run = data.runs[0];
  assert.equal(measure(data, run.seed, data).midpointMa, null);
  assert.throws(() => measure(data, 'other', data), /Unexpected/);
  assert.throws(() => measure(data, run.seed, { ...data, scale: 1 }), /Mismatched/);
  assert.throws(() => measure(data, run.seed, { ...data, chemistryStepMyr: 0.5 }), /Mismatched/);
  run.skipped = 1;
  assert.throws(() => measure(data, run.seed, data), /Skipped/);
  delete run.skipped;
  assert.throws(() => measure(data, run.seed, data), /unverified/);
  run.skipped = 0;
  run.oxygen.pop();
  assert.throws(() => measure(data, run.seed, data), /Incomplete/);
});

test('missing events rank after observed events and never receive a made-up date', () => {
  const rows = [3000, 2430, 2230, 2000, null].map((midpointMa, i) => ({ seed: String(i), midpointMa }));
  const summary = summarise(rows);
  assert.equal(summary.medianMa, 2230);
  assert.equal(summary.medianInWindow, true);
  assert.deepEqual(summary.observedMa, { n: 4, min: 2000, q1: 2172.5, median: 2330, q3: 2572.5, max: 3000 });
  assert.deepEqual([summary.early, summary.within, summary.late], [1, 2, 1]);
  assert.deepEqual(summary.missing, ['4']);
  assert.equal(summarise(rows.slice(-3)).medianMa, 2000);
  assert.equal(summarise(rows.slice(-2)).medianMa, null);
  assert.equal(summarise(rows.slice(-1)).observedMa.median, null);
  assert.equal(summarise(rows.slice(-1)).medianInWindow, false);
  assert.throws(() => summarise([rows[0], rows[0]]), /distinct/);
});

test('a larger temporary pulse is reported independently of the qualifying event', () => {
  const data = fixture(), run = data.runs[0];
  run.oxygen[200] = 0.15;
  run.oxygen.fill(0.015, 1000);
  const row = measure(data, run.seed, data);
  assert.equal(row.largestRisePAL, 1);
  assert.ok(Math.abs(row.persistentShare - 0.1) < 1e-12);
  assert.ok(row.midpointMa < 4000);
});

test('the scorer ranks supported gains and retains raw gains and strict dates for comparison', () => {
  const data = fixture(), run = data.runs[0];
  // A quiet trace increase, then a noisy atmosphere. No sample after the
  // transition holds its exact level for a full 90 Myr.
  run.oxygen.fill(1e-10 * TODAY, 720);
  run.oxygen[3600] = 0.1 * TODAY;
  for (let i = 3601; i < run.oxygen.length; i++) {
    run.oxygen[i] = i % 23 === 0 ? 0 : (i % 2 ? 0.02 : 0.03) * TODAY;
  }
  const row = measure(data, run.seed, data);
  assert.equal(row.strictMidpointMa, 3885);
  assert.equal(row.largestHeldMidpointMa, row.strictMidpointMa);
  assert.equal(row.midpointMa, 2445);
  assert.ok(Math.abs(row.risePAL - (0.1 - 1e-10)) < 1e-14);
  assert.ok(Math.abs(row.supportedRisePAL - (0.02 - 1e-10)) < 1e-14);
  assert.equal(row.endpointPAL, 0.1);
  assert.equal(row.firstDropMa, 2399.5);
  const report = summarise([row]);
  assert.equal(report.strict.medianMa, 3885);
  assert.equal(report.medianMa, 2445);
  assert.equal(report.medianInWindow, false);
  assert.equal(report.supportedRisePAL.median, row.supportedRisePAL);
  assert.equal(report.supportedGainsAbove1e_6PAL, 1);
  assert.ok(Math.abs(report.persistentShare.median - row.supportedRisePAL / row.largestRisePAL) < 1e-14);
});

test('a seed 01 style second oxygenation leaves the first transition in the calibration', () => {
  const data = fixture(), run = data.runs[0];
  run.oxygen.fill(0.03 * TODAY, (4200 - 2227) * 2);
  run.oxygen.fill(0.11 * TODAY, (4200 - 1931) * 2);
  const row = measure(data, run.seed, data);
  assert.equal(row.midpointMa, 2272);
  assert.equal(row.toEndMidpointMa, 2272);
  assert.equal(row.largestHeldMidpointMa, 1976);
  assert.equal(row.largestHeldRisePAL, row.largestRisePAL);
  assert.equal(row.medianPALFromEndpoint, 0.03);
  assert.equal(row.endpointPAL, 0.03);
  assert.equal(summarise([row]).medianMa, 2272);
});

test('the archived map-based calibration retains its original scale and timing statistics', () => {
  const config = options(['--out', '/tmp/test', '--scale', '650']);
  // Only the fields asserted below, from tools/goe-continental.csv at 275b76f.
  const csv = readFileSync(new URL('fixtures/calibration.csv', import.meta.url), 'utf8');
  const [header, ...lines] = csv.trim().split(/\r?\n/).map(s => s.split(','));
  const rows = lines.map(fields => Object.fromEntries(header.map((k, i) =>
    [k, k === 'seed' ? fields[i] : fields[i] === '' ? null : Number(fields[i])])))
    .filter(r => r.scale === config.scale);
  assert.deepEqual(rows.map(r => r.seed), [...config.seeds,
    ...Array.from({ length: 21 }, (_, i) => 'hadean-' + (43 + i))]);
  for (const group of [rows.slice(0, 21), rows.slice(21)]) {
    const { medianInWindow, lateMinusEarlyPAL } = summarise(group);
    assert.ok(medianInWindow);
    assert.ok(lateMinusEarlyPAL.median > 0);
  }
  assert.ok(rows.every(r => r.chemistryStepMyr === config.chemistryStepMyr && r.skippedSubsteps === 0));
  const summary = summarise(rows);
  assert.equal(summary.events, rows.length);
  assert.ok(summary.medianInWindow);
  assert.ok(summary.lateMinusEarlyPAL.median > 0);
  assert.ok(summary.minPALFinal300.median > summary.medianPAL3500to2700.median);
  assert.ok(rows.every(r => r.retainedGainPAL <= r.risePAL));
});

test('count continuous oxygenation for each world including both endpoints of the late interval', () => {
  const rows = [0, 1, 2].map(i => {
    const data = fixture(), run = data.runs[0];
    run.seed = 'staggered-' + i;
    run.oxygen.fill(0.015, 3740);
    if (i < 2) run.oxygen[3960 + 1040 * i] = 0;
    return measure(data, run.seed, data);
  });
  const stats = summarise(rows);
  assert.equal(stats.gainsAbove1e_6PAL, 3);
  assert.equal(stats.sustainedAbove1e_6PAL2220to1700, 1);
  assert.equal(stats.minPAL2220to1700.median, 0);
  assert.ok(stats.medianInWindow);
});

test('report a trace gain separately from absent gains, larger rises and later reversals', () => {
  const rows = [0, 1e-19, 0.015, 0, 0].map((gain, i) => {
    const data = fixture(), run = data.runs[0];
    run.seed = 'test-' + i;
    run.oxygen.fill(0.15, 180, 361); // larger temporary rise
    run.oxygen.fill(gain, 4000);
    return measure(data, run.seed, data);
  });
  const report = summarise(rows);
  assert.equal(report.events, 5);
  assert.equal(report.laterReversals, 5);
  assert.equal(report.toEnd.events, 2);
  assert.equal(report.toEnd.medianMa, null);
  assert.deepEqual(report.toEnd.missing, ['test-0', 'test-3', 'test-4']);
  assert.equal(report.toEnd.gainsAbove1e_6PAL, 1);
  assert.equal(report.toEnd.risePAL.n, 2);
  assert.equal(report.toEnd.risePAL.min, 1e-19 / 0.15);
  assert.equal(report.toEnd.endpointPAL.n, 2);
  assert.equal(report.minPALAfterRetention.median, 0);
  assert.equal(report.minPALFinal300.n, 5);
  assert.equal(report.medianPALFinal300.median, 0);
  assert.equal(report.lateMinusEarlyPAL.n, 5);
  assert.equal(report.lateOverEarly.n, 0);
});

function later(era, seconds, home) {
  const data = fixture(), run = data.runs[0];
  Object.assign(data, { era, seconds, home });
  run.rows[0].t = seconds;
  run.home = home;
  run.oxygen = Array(seconds * 2 + 1).fill(0);
  return data;
}

test('a Neoarchean record uses absolute ages and only the available pre-event interval', () => {
  const data = later('archean', 1100, 'mud'), run = data.runs[0];
  run.oxygen.fill(1e-9 * TODAY, 0, 200);
  run.oxygen.fill(0.04 * TODAY, 2 * (2800 - 2285));
  const row = measure(data, run.seed, data);
  assert.equal(row.midpointMa, 2330);
  assert.equal(row.toEndMidpointMa, 2330);
  assert.equal(row.peakMa, 2285);
  assert.equal(row.pal2330, 0);
  assert.equal(row.pal2200, 0.04);
  assert.equal(row.medianPAL3500to2700, undefined);
  assert.equal(row.medianPAL2800to2700, 1e-9);
  assert.throws(() => measure(data, run.seed, { ...data, home: 'open' }), /Unexpected/);
  assert.throws(() => measure(data, run.seed, { ...data, era: 'hadean' }), /Mismatched/);
});

test('a Neoarchean start must predict low sulfate 300 Myr after initialization', () => {
  const data = later('archean', 1100, 'shallows'), run = data.runs[0];
  run.oxygen.fill(0.04 * TODAY, 2 * (2800 - 2285));
  const report = () => assess([measure(data, run.seed, data)], [run.oxygen.slice(2 * (2800 - 2220))]);
  const pass = report();
  assert.equal(pass.archeanSulfate.applicable, true);
  assert.equal(pass.archeanSulfate.medianUM, 1);
  assert.equal(pass.abundance.medianTargetsMet, true);
  run.checkpoints[2800].deepSulfateUM = 1;
  run.checkpoints[2500].deepSulfateUM = 25;
  const fail = report();
  assert.equal(fail.abundance.oxygenTargetsMet, true);
  assert.equal(fail.abundance.medianTargetsMet, false);
  delete run.checkpoints[2500];
  assert.equal(report().archeanSulfate.medianUM, null);
  assert.equal(report().abundance.medianTargetsMet, false);
});

test('oxygen persistence tolerates 10% out of band but still requires an in-band endpoint', () => {
  const data = later('oxic', 500, 'open'), run = data.runs[0];
  const score = () => assess([measure(data, run.seed, data)], [run.oxygen]).abundance;
  run.oxygen.fill(0.05 * TODAY);
  run.oxygen.fill(0, 1, 61); // 30 Myr below, 20 Myr above
  run.oxygen.fill(0.21 * TODAY, 200, 240);
  const edge = score();
  assert.equal(edge.longestMedianDipMyr, 30);
  assert.equal(edge.longestMedianOvershootMyr, 20);
  assert.equal(edge.medianFractionInBand, 0.9);
  assert.equal(edge.worldsPersistentAtEnd, 1);
  assert.equal(edge.medianTargetsMet, true);
  run.oxygen[300] = 0;
  assert.equal(score().medianTargetsMet, false);
  assert.equal(score().worldsPersistentAtEnd, 0);
  run.oxygen.fill(0.05 * TODAY);
  for (const end of [0, 0.21]) {
    run.oxygen[1000] = end * TODAY;
    const fail = score();
    assert.equal(fail.medianFractionInBand, 499.75 / 500);
    assert.equal(fail.worldsPersistentAtEnd, 0);
    assert.equal(fail.medianTargetsMet, false);
  }
});

test('even ranks combine exact durations before checking the inclusive 90% limit', () => {
  const late = [], rows = [187, 13].map(missing => {
    const data = later('oxic', 500, 'open'), run = data.runs[0];
    run.seed = 'missing-' + missing;
    run.oxygen.fill(0.05 * TODAY);
    run.oxygen.fill(0, 1, missing + 1);
    late.push(run.oxygen);
    return measure(data, run.seed, data);
  });
  // Averaging 0.813 and 0.987 directly gives 0.8999999999999999.
  const { abundance } = assess(rows, late);
  assert.equal(abundance.medianFractionInBand, 0.9);
  assert.equal(abundance.medianTimeInBandMyr, 450);
  assert.equal(abundance.medianTargetsMet, true);
});

test('staggered dips cannot hide poor persistence behind a steady median curve', () => {
  const late = [], rows = [1, 2, 3].map(i => {
    const data = later('oxic', 500, 'open'), run = data.runs[0];
    run.seed = 's' + i;
    run.oxygen.fill(0.05 * TODAY);
    run.oxygen.fill(0, 200 * i, 200 * i + 150);
    late.push(run.oxygen);
    return measure(data, run.seed, data);
  });
  const { abundance } = assess(rows, late);
  assert.equal(abundance.worldsPersistentAtEnd, 0);
  assert.equal(abundance.medianCurveFractionInBand, 1);
  assert.equal(abundance.medianFractionInBand, 0.85);
  assert.equal(abundance.medianTargetsMet, false);
  assert.throws(() => assess(rows, late.slice(1)), /Missing oxygen/);
  late[0].pop();
  assert.throws(() => assess(rows, late), /Invalid oxygen/);
});

test('the median world can pass even when the median curve spends too long out of range', () => {
  const late = [], rows = [0, 1, 2].map(i => {
    const data = later('oxic', 500, 'open'), run = data.runs[0];
    run.seed = 's' + i;
    run.oxygen.fill(0.05 * TODAY);
    if (i === 0) run.oxygen.fill(0, 100, 300);
    else run.oxygen.fill(0, 100 * i, 100 * (i + 1));
    late.push(run.oxygen);
    return measure(data, run.seed, data);
  });
  const { abundance } = assess(rows, late);
  assert.equal(abundance.medianCurveFractionInBand, 0.8);
  assert.equal(abundance.medianFractionInBand, 0.9);
  assert.equal(abundance.medianTargetsMet, true);
});

test('rank only worlds that entered the inclusive O₂ band, including early collapses', () => {
  const late = [], rows = [0.04, 1e-9, 0.20, 0.21, 0.01, 0.12].map((level, i) => {
    const data = fixture(), run = data.runs[0];
    run.seed = 's' + i;
    run.oxygen.fill(level * TODAY, 2 * (4200 - 2285));
    if (i === 2) run.oxygen.fill(0, 2 * (4200 - 2220)); // reached 20% only before the scoring window
    if (i === 0 || i === 5) run.oxygen.fill(0, 4000, i === 0 ? 4260 : 4104);
    late.push(run.oxygen.slice(2 * (4200 - 2220)));
    return measure(data, run.seed, data);
  });
  const { abundance, finalPAL, worlds } = assess(rows, late);
  assert.equal(worlds, 6);
  assert.equal(finalPAL.n, 6); // only the persistence ranking is conditional
  assert.equal(abundance.oxygenatedWorlds, 4);
  assert.deepEqual(abundance.neverInBand, ['s1', 's3']);
  assert.deepEqual(abundance.persistenceRanking, [
    { seed: 's2', fractionInBand: 0 },
    { seed: 's0', fractionInBand: 0.75 },
    { seed: 's5', fractionInBand: 0.9 },
    { seed: 's4', fractionInBand: 1 },
  ]);
  assert.equal(abundance.medianFractionInBand, 0.825);
  assert.equal(abundance.medianTargetsMet, false);
  const empty = summarise([rows[1], rows[3]]).abundance;
  assert.equal(empty.oxygenatedWorlds, 0);
  assert.equal(empty.medianFractionInBand, null);
  assert.equal(empty.oxygenTargetsMet, false);
  const missing = summarise([rows[4], { ...rows[1], everInBand: undefined }]).abundance;
  assert.equal(missing.medianFractionInBand, null);
  assert.equal(missing.medianTargetsMet, false);
});

test('an in-band starting sample counts even if a world falls below the band immediately', () => {
  const data = later('oxic', 500, 'open'), run = data.runs[0];
  run.oxygen.fill(0);
  run.oxygen[0] = 0.01 * TODAY;
  const row = measure(data, run.seed, data);
  assert.equal(row.everInBand, true);
  assert.equal(row.midpointMa, null);
  assert.equal(summarise([row]).abundance.medianFractionInBand, 0.25 / 500);
});

test('a Paleoproterozoic rebound is never counted as the GOE', () => {
  const data = later('oxic', 500, 'open'), run = data.runs[0];
  delete run.checkpoints;
  run.oxygen.fill(0.016 * TODAY);
  run.oxygen.fill(0.03 * TODAY, 300);
  const row = measure(data, run.seed, data), summary = summarise([row]);
  assert.equal(summary.timingApplicable, false);
  assert.equal(summary.archeanSulfate.applicable, false);
  assert.equal(row.midpointMa, null);
  assert.equal(row.pal2200, 0.016);
  assert.equal(row.pal2330, undefined);
  assert.equal(row.medianPAL2200to1700, 0.03);
  assert.equal(summary.abundance.worldsAlwaysInBand, 1);
  run.oxygen[1] = 0;
  const dip = measure(data, run.seed, data);
  assert.equal(dip.fractionInBand2200to1700, 499.5 / 500);
  assert.equal(summarise([dip]).abundance.worldsAlwaysInBand, 0);
  assert.equal(assess([dip], [run.oxygen]).abundance.medianTargetsMet, true);
  run.oxygen[1] = 0.02 * TODAY;
  assert.equal(assess([row], [run.oxygen]).abundance.medianTargetsMet, true);
  run.oxygen[1] = 0.20 * TODAY;
  assert.equal(assess([row], [run.oxygen]).abundance.medianTargetsMet, true);
  run.oxygen[1] = 0.201 * TODAY;
  assert.equal(assess([measure(data, run.seed, data)], [run.oxygen]).abundance.medianTargetsMet, true);
  assert.throws(() => summarise([row, { ...row, seed: 'other', era: 'archean' }]), /Mixed/);
  run.oxygen.pop();
  assert.throws(() => measure(data, run.seed, data), /Incomplete/);
});

test('era and location select a real planetary start', () => {
  const args = ['--out', '/tmp/test', '--era', 'oxic', '--home'];
  assert.equal(options([...args, 'mat']).home, 'mat');
  assert.throws(() => options([...args, 'unknown']), /biome/);
  assert.throws(() => options(['--out', '/tmp/test', '--era', 'myr']), /era/);
});

test('reservoir comparisons require matching coverage across histories', () => {
  const sample = value => ({ 2800: { deepFerrousUM: value } });
  const stats = reservoirDistributions([sample(60), sample(100), sample(80)]);
  assert.equal(stats[2800].deepFerrousUM.median, 80);
  assert.throws(() => reservoirDistributions([sample(60), {}]), /coverage/);
  assert.throws(() => reservoirDistributions([sample(60), sample(null)]), /Invalid/);
});
