import { geologyId, modName } from './geology.mjs';
// node tools/ensemble.mjs --out /tmp/goe --jobs 8 --chemistry-step 0.5
// Use --count 4 or --seeds hadean-02,hadean-15 for pilots. Add --analyse
// with the same options to recompute statistics from completed histories.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { LIFE } from '../js/planet.js';
import { TODAY } from '../js/processes.js';
import { analyse } from './goe.mjs';

// Centre the model's ±100 Myr window on the rapid transition [@Luo2016].
// The earlier onset [@Gumsley2017] and later persistence [@Poulton2021]
// are distinct observations. Use the latter for the separate late-time check.
const target = 2330, tolerance = 100; // Ma before present, so larger means earlier
// Scenario range in fractions of today's O₂, independent of event selection.
// A low Proterozoic estimate [@Liu2021] motivates the lower end. Absolute
// concentrations during the event remain uncertain [@Crockford2026].
const minPAL = 0.01, maxPAL = 0.10;
const inBand = x => x >= minPAL && x <= maxPAL;
const lateStart = 2 * (4200 - 2220); // half-Myr samples from 2.22 Gya through the last sample
const steps = [0.25, 0.5];
const text = { type: 'string' };

export function options(args) {
  const { values: v } = parseArgs({ args, options: {
    out: text, count: text, seeds: text, jobs: text, scale: text, 'chemistry-step': text, analyse: { type: 'boolean' },
  } });
  if (!v.out) throw Error('Supply --out DIRECTORY');
  if (v.count != null && v.seeds != null) throw Error('Use either --count or --seeds');
  const count = Number(v.count ?? 21), scale = Number(v.scale ?? LIFE.scale);
  const jobs = Number(v.jobs ?? Math.min(12, availableParallelism()));
  const chemistryStepMyr = Number(v['chemistry-step'] ?? 0.5);
  if (!Number.isSafeInteger(count) || count < 1) throw Error('Use a positive integer --count');
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 12) throw Error('Use 1 to 12 jobs');
  if (!Number.isFinite(scale) || scale <= 0) throw Error('Use a positive --scale');
  if (!steps.includes(chemistryStepMyr)) throw Error('Use --chemistry-step 0.25 or 0.5');
  const seeds = v.seeds?.split(',') ?? Array.from({ length: count }, (_, i) => 'hadean-' + String(i + 1).padStart(2, '0'));
  if (seeds.some(s => !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(s) || s === 'summary')) throw Error('Invalid seed name');
  if (new Set(seeds).size !== seeds.length) throw Error('Duplicate seed');
  return { dir: v.out, seeds, jobs, scale, chemistryStepMyr, analyseOnly: !!v.analyse };
}

export function measure(data, seed, { scale, chemistryStepMyr }) {
  if ((data.geologyId || null) !== (modName ? geologyId : null)) throw Error('Mismatched geology for ' + seed);
  if (data.era !== 'hadean' || data.seconds !== 2500 || data.genS !== 90 || !data.ptc ||
      data.scale !== scale || data.chemistryStepMyr !== chemistryStepMyr) throw Error('Mismatched settings for ' + seed);
  const run = data.runs[0];
  if (data.runs.length !== 1 || run.seed !== seed || run.home !== 'shallows') throw Error('Unexpected history for ' + seed);
  if (run.skipped !== 0) throw Error('Skipped or unverified chemistry for ' + seed);
  // analyse checks the full 0.5 Myr trace, even for half-step chemistry.
  const result = analyse(run);
  const peak = Math.max(...run.oxygen);
  const latePAL = run.oxygen.slice(lateStart).map(x => x / TODAY);
  // Diagnostic only. A tiny qualifying rise can coexist with a much
  // larger pulse that failed the second window.
  let largest = 0;
  for (let i = 180; i + 180 < run.oxygen.length; i++)
    largest = Math.max(largest, run.oxygen[i] - run.oxygen[i - 180]);
  return {
    ...result, midpointMa: result.midpointMa ?? null, scale, chemistryStepMyr,
    pal2330: run.oxygen[2 * (4200 - target)] / TODAY,
    pal2200: run.oxygen[2 * (4200 - 2200)] / TODAY,
    medianPAL2220to1700: distribution(latePAL).median,
    fractionInBand2220to1700: latePAL.filter(inBand).length / latePAL.length,
    minPAL2220to1700: Math.min(...latePAL),
    fractionAbove1e_6PAL2220to1700: latePAL.filter(x => x > 1e-6).length / latePAL.length,
    largestRisePAL: largest / TODAY,
    persistentShare: largest && result.risePAL != null ? result.risePAL * TODAY / largest : null,
    peakMa: 4200 - run.oxygen.indexOf(peak) / 2,
  };
}

// Inclusive quartiles of observed values. Report n separately, e.g. an
// early rise may have less than 90 Myr of pre-event data.
function distribution(values) {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b), n = xs.length;
  function quantile(p) {
    if (!n) return null;
    const i = p * (n - 1), lo = Math.floor(i);
    return xs[lo] + (xs[Math.ceil(i)] - xs[lo]) * (i - lo);
  }
  return { n, min: quantile(0), q1: quantile(0.25), median: quantile(0.5), q3: quantile(0.75), max: quantile(1) };
}

function timing(rows, key) {
  const dates = rows.map(r => r[key]).filter(Number.isFinite).sort((a, b) => b - a);
  // Missing events are unobserved through the end of follow-up. Rank them
  // after all observed events without assigning a fictitious endpoint date.
  const rank = (rows.length - 1) / 2;
  const medianMa = dates.length > Math.ceil(rank) ? (dates[Math.floor(rank)] + dates[Math.ceil(rank)]) / 2 : null;
  const early = dates.filter(t => t > target + tolerance).length;
  const late = dates.filter(t => t < target - tolerance).length;
  return {
    worlds: rows.length, events: dates.length, missing: rows.filter(r => !Number.isFinite(r[key])).map(r => r.seed),
    early, within: dates.length - early - late, late, medianMa, targetMa: target, toleranceMa: tolerance,
    medianInWindow: medianMa !== null && Math.abs(medianMa - target) <= tolerance,
    observedMa: distribution(dates), datesMa: dates,
  };
}

export function summarise(rows) {
  if (!rows.length || new Set(rows.map(r => r.seed)).size !== rows.length) throw Error('Expected distinct histories');
  const fields = ['risePAL', 'persistentShare', 'medianPAL90BeforeStart', 'medianPAL3500to2700', 'pal2330',
    'endpointPAL', 'peakPAL', 'finalPAL', 'retainedGainPAL', 'minPALFromEndpoint', 'minPALAfterRetention', 'minPAL2220to1700', 'minPALFinal300', 'medianPALFinal300',
    'fractionAbove1e_6PAL2220to1700', 'lateMinusEarlyPAL', 'lateOverEarly',
    'pal2200', 'medianPALFromEndpoint', 'medianPAL2220to1700', 'fractionInBand2220to1700'];
  const dates = timing(rows, 'midpointMa');
  const levels = Object.fromEntries(fields.map(key => [key, distribution(rows.map(r => r[key]))]));
  // A shared median date and median abundance need not describe the same
  // planet. Report the joint count and the actual middle world(s) as well.
  const centralDates = dates.datesMa.slice(Math.floor((rows.length - 1) / 2), Math.floor(rows.length / 2) + 1);
  const matches = r => Math.abs(r.midpointMa - target) <= tolerance &&
    inBand(r.medianPALFromEndpoint) && inBand(r.finalPAL);
  // Dates alone can describe vanishingly small changes. Show the existing
  // 10^-6 PAL Archean reference [@Catling2020] separately from the timing criterion.
  return {
    ...dates,
    abundance: {
      minPAL, maxPAL,
      medianTargetsMet: dates.medianInWindow && inBand(levels.medianPALFromEndpoint.median) &&
        inBand(levels.finalPAL.median),
      worldsMeetingBoth: rows.filter(matches).length,
      medianDateWorlds: rows.filter(r => centralDates.includes(r.midpointMa)).map(r => ({
        seed: r.seed, midpointMa: r.midpointMa, medianPALFromEndpoint: r.medianPALFromEndpoint,
        finalPAL: r.finalPAL, meetsBoth: matches(r),
      })),
    },
    laterReversals: rows.filter(r => r.firstDropMa != null).length,
    stayedAboveStart: rows.filter(r => r.retainedGainPAL > 0).length,
    aboveEarly2220to1700: rows.filter(r => r.minPAL2220to1700 > r.medianPAL3500to2700).length,
    gainsAbove1e_6PAL: rows.filter(r => r.risePAL > 1e-6).length,
    finalAbove1e_6PAL: rows.filter(r => r.finalPAL > 1e-6).length,
    sustainedAbove1e_6PAL2220to1700: rows.filter(r => r.minPAL2220to1700 > 1e-6).length,
    sustainedAbove1e_6PALFromEndpoint: rows.filter(r => r.minPALFromEndpoint > 1e-6).length,
    finalOverEndpoint: distribution(rows.filter(r => r.endpointPAL > 0).map(r => r.finalPAL / r.endpointPAL)),
    ...levels,
    toEnd: {
      ...timing(rows, 'toEndMidpointMa'),
      risePAL: distribution(rows.map(r => r.toEndRisePAL)),
      endpointPAL: distribution(rows.map(r => r.toEndEndpointPAL)),
      gainsAbove1e_6PAL: rows.filter(r => r.toEndRisePAL > 1e-6).length,
    },
  };
}

// The world at the median can change from one sample to the next.
// This answers a different question from the median of individual minima.
export function minimumOfMedians(traces) {
  let low = Infinity;
  for (let i = 0; i < traces[0].length; i++)
    low = Math.min(low, distribution(traces.map(t => t[i])).median);
  return low;
}

async function ensemble(config) {
  const { dir, seeds, scale, chemistryStepMyr, jobs, analyseOnly } = config;
  const file = seed => join(dir, seed + '.json');
  const rows = new Array(seeds.length), late = new Array(seeds.length);
  if (!analyseOnly) {
    mkdirSync(dir, { recursive: true });
    if ([...seeds, 'summary'].some(s => existsSync(file(s)))) throw Error('Use a fresh directory or --analyse');
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  let next = 0, done = 0;
  async function worker() {
    while (next < seeds.length) {
      controller.signal.throwIfAborted();
      const i = next++, seed = seeds[i];
      if (!analyseOnly) {
        const child = spawn(process.execPath, [join(import.meta.dirname, 'planet.mjs'), file(seed),
          '--era', 'hadean', '--seconds', '2500', '--gen-s', '90', '--ptc', '--trace-o2',
          '--seeds', seed, '--scale', String(scale), '--chemistry-step', String(chemistryStepMyr)],
        { signal: controller.signal, stdio: 'inherit' });
        const [code, signal] = await once(child, 'close');
        if (code !== 0) throw Error(seed + ' failed with ' + (signal ?? code));
      }
      const data = JSON.parse(readFileSync(file(seed), 'utf8'));
      const row = rows[i] = measure(data, seed, config);
      // Report persistence from 2.22 Gya separately from event selection.
      late[i] = data.runs[0].oxygen.slice(lateStart);
      const width = Math.floor(20 * ++done / seeds.length);
      console.log('[' + '#'.repeat(width) + '-'.repeat(20 - width) + ']', done + '/' + seeds.length, seed,
        row.midpointMa == null ? 'no qualifying rise' : row.midpointMa + ' Ma, gain ' + row.risePAL.toExponential(3) + ' PAL');
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(seeds.length, jobs) }, worker));
  } finally {
    stop();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  const stats = summarise(rows);
  stats.minMedianPAL2220to1700 = minimumOfMedians(late) / TODAY;
  const keys = Object.keys(rows[0]);
  writeFileSync(join(dir, 'summary.csv'), [keys.join(','), ...rows.map(r => keys.map(k => r[k]).join(','))].join('\n') + '\n');
  writeFileSync(file('summary'), JSON.stringify({ ...(modName ? { modName, geologyId } : {}), scale, chemistryStepMyr, ...stats, rows }, null, 2) + '\n');
  console.log(JSON.stringify(stats, null, 2));
}

if (import.meta.main) {
  try { await ensemble(options(process.argv.slice(2))); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
