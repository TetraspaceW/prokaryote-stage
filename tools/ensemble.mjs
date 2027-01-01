import { geologyId, modName } from './geology.mjs';
// node tools/ensemble.mjs --out /tmp/goe --jobs 8 --chemistry-step 0.5
// Use --count 4 or --seeds hadean-02,hadean-15 for pilots. Add --analyse
// with the same options to recompute statistics from completed histories.
// --plan prints the arguments for each independent planet without running it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { LIFE } from '../js/planet.js';
import { TODAY } from '../js/processes.js';
import { BIOME } from '../js/biomes.js';
import { GEO } from '../js/climate.js';
import { analyse, duration, eras, stepBudgetMs, stepTiming, sulfateAgeMa } from './goe.mjs';

// Centre the model's ±100 Myr window on the rapid transition [@Luo2016].
// The earlier onset [@Gumsley2017] and later persistence [@Poulton2021]
// are distinct observations. Use the latter for the separate late-time check.
const target = 2330, tolerance = 100; // Ma before present, so larger means earlier
// Scenario range in fractions of today's O₂, independent of event selection.
// Span the low estimate of [@Liu2021] and the higher reconstruction of
// [@Holland2006]. Concentrations during the event remain uncertain [@Crockford2026].
const minPAL = 0.01, maxPAL = 0.20, requiredFraction = 0.90;
const inBand = x => x >= minPAL && x <= maxPAL;
// Allow ten times the Archean seawater upper bound inferred by [@Crowe2014].
const sulfateLimitUM = 25;
const lateStart = era => 2 * Math.max(GEO[era] - 2220, 0);
const steps = [0.25, 0.5];
const text = { type: 'string' };

export function options(args) {
  const { values: v } = parseArgs({ args, options: {
    out: text, era: text, home: text, count: text, seeds: text, jobs: text, scale: text, 'chemistry-step': text,
    analyse: { type: 'boolean' }, plan: { type: 'boolean' },
  } });
  if (v.plan && v.analyse) throw Error('Use either --plan or --analyse');
  if (!v.plan && !v.out) throw Error('Supply --out DIRECTORY');
  if (v.count != null && v.seeds != null) throw Error('Use either --count or --seeds');
  const era = v.era ?? 'hadean', home = v.home ?? 'shallows';
  if (!eras.includes(era)) throw Error('Use --era ' + eras.join(', '));
  if (!Object.hasOwn(BIOME, home)) throw Error('Unknown --home biome');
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
  return { dir: v.out, era, home, seeds, jobs, scale, chemistryStepMyr, analyseOnly: !!v.analyse, plan: !!v.plan };
}

export function planWorlds({ era, home, seeds, scale, chemistryStepMyr }) {
  const seconds = String(duration(era));
  return seeds.map(seed => ({
    era, seed,
    args: ['--era', era, '--home', home, '--seconds', seconds, '--gen-s', '90', '--ptc', '--trace-o2',
      '--seeds', seed, '--scale', String(scale), '--chemistry-step', String(chemistryStepMyr)],
  }));
}

export function measure(data, seed, { scale, chemistryStepMyr, era = 'hadean', home = 'shallows' }) {
  if ((data.geologyId || null) !== (modName ? geologyId : null)) throw Error('Mismatched geology for ' + seed);
  if (data.era !== era || data.seconds !== duration(era) || data.genS !== 90 || !data.ptc ||
      data.scale !== scale || data.chemistryStepMyr !== chemistryStepMyr) throw Error('Mismatched settings for ' + seed);
  const run = data.runs[0];
  if (data.runs.length !== 1 || run.seed !== seed || run.home !== home) throw Error('Unexpected history for ' + seed);
  if (run.skipped !== 0) throw Error('Skipped or unverified chemistry for ' + seed);
  // Re-score raw measurements against today's limit, including runs
  // recorded when the benchmark used the shorter swimming interval.
  if (run.stepMs !== undefined && !(Number.isFinite(run.stepBudgetMs) && run.stepBudgetMs > 0))
    throw Error('Invalid recorded step budget for ' + seed);
  // analyse checks the full 0.5 Myr trace, even for half-step chemistry.
  const result = analyse(run, era), startMa = GEO[era];
  const peak = Math.max(...run.oxygen);
  const latePAL = run.oxygen.slice(lateStart(era)).map(x => x / TODAY);
  const { fractionInBand, ...excursions } = persistence(latePAL);
  const common = {
    setupMs: run.setupMs ?? null, ...stepTiming(run.stepMs, data.seconds),
    ...result, ...excursions, era, midpointMa: result.midpointMa ?? null, scale, chemistryStepMyr,
    everInBand: run.oxygen.some(x => inBand(x / TODAY)),
    peakMa: startMa - run.oxygen.indexOf(peak) / 2,
    pal2200: run.oxygen[2 * (startMa - 2200)] / TODAY,
  };
  if (era === 'oxic') return {
    ...common, minPAL2200to1700: Math.min(...latePAL),
    fractionInBand2200to1700: fractionInBand,
  };
  // Diagnostic only. A tiny qualifying rise can coexist with a much
  // larger pulse that failed the second window.
  let largest = 0;
  for (let i = 180; i + 180 < run.oxygen.length; i++)
    largest = Math.max(largest, run.oxygen[i] - run.oxygen[i - 180]);
  return {
    ...common,
    archeanSulfateUM: startMa > sulfateAgeMa ? run.checkpoints?.[sulfateAgeMa]?.deepSulfateUM ?? null : null,
    pal2330: run.oxygen[2 * (startMa - target)] / TODAY,
    medianPAL2220to1700: distribution(latePAL).median,
    fractionInBand2220to1700: fractionInBand,
    minPAL2220to1700: Math.min(...latePAL),
    fractionAbove1e_6PAL2220to1700: latePAL.filter(x => x > 1e-6).length / latePAL.length,
    largestRisePAL: largest / TODAY,
    persistentShare: largest && result.supportedRisePAL != null ? result.supportedRisePAL * TODAY / largest : null,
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

function oxygenSummary(rows, era) {
  if (era === 'oxic') {
    const fields = ['pal2200', 'minPAL2200to1700', 'medianPAL2200to1700', 'fractionInBand2200to1700', 'finalPAL'];
    const levels = Object.fromEntries(fields.map(key => [key, distribution(rows.map(r => r[key]))]));
    const passes = r => inBand(r.pal2200) && inBand(r.medianPAL2200to1700) && inBand(r.finalPAL);
    return {
      worlds: rows.length, timingApplicable: false, medianMa: null, ...levels,
      abundance: {
        minPAL, maxPAL,
        oxygenTargetsMet: passes(Object.fromEntries(fields.map(k => [k, levels[k].median]))),
        worldsInBand: rows.filter(passes).length,
        worldsAlwaysInBand: rows.filter(r => r.fractionInBand2200to1700 === 1).length,
      },
    };
  }
  const early = era === 'archean' ? 'medianPAL2800to2700' : 'medianPAL3500to2700';
  const fields = ['risePAL', 'supportedRisePAL', 'persistentShare', 'medianPAL90BeforeStart', early, 'pal2330',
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
    ...dates, timingApplicable: true,
    abundance: {
      minPAL, maxPAL,
      oxygenTargetsMet: dates.medianInWindow && inBand(levels.medianPALFromEndpoint.median) &&
        inBand(levels.finalPAL.median),
      worldsMeetingBoth: rows.filter(matches).length,
      medianDateWorlds: rows.filter(r => centralDates.includes(r.midpointMa)).map(r => ({
        seed: r.seed, midpointMa: r.midpointMa, medianPALFromEndpoint: r.medianPALFromEndpoint,
        finalPAL: r.finalPAL, meetsBoth: matches(r),
      })),
    },
    laterReversals: rows.filter(r => r.firstDropMa != null).length,
    stayedAboveStart: rows.filter(r => r.retainedGainPAL > 0).length,
    aboveEarly2220to1700: rows.filter(r => r.minPAL2220to1700 > r[early]).length,
    gainsAbove1e_6PAL: rows.filter(r => r.risePAL > 1e-6).length,
    supportedGainsAbove1e_6PAL: rows.filter(r => r.supportedRisePAL > 1e-6).length,
    finalAbove1e_6PAL: rows.filter(r => r.finalPAL > 1e-6).length,
    sustainedAbove1e_6PAL2220to1700: rows.filter(r => r.minPAL2220to1700 > 1e-6).length,
    sustainedAbove1e_6PALFromEndpoint: rows.filter(r => r.minPALFromEndpoint > 1e-6).length,
    finalOverEndpoint: distribution(rows.filter(r => r.endpointPAL > 0).map(r => r.finalPAL / r.endpointPAL)),
    ...levels,
    strict: timing(rows, 'strictMidpointMa'),
    toEnd: {
      ...timing(rows, 'toEndMidpointMa'),
      risePAL: distribution(rows.map(r => r.toEndRisePAL)),
      endpointPAL: distribution(rows.map(r => r.toEndEndpointPAL)),
      gainsAbove1e_6PAL: rows.filter(r => r.toEndRisePAL > 1e-6).length,
    },
  };
}

// Count time on the 0.5 Myr grid. The two boundary samples represent
// a quarter Myr each, so the weights span exactly the observed interval.
function persistence(pal) {
  let inside = 0, low = 0, high = 0, longestBelowBandMyr = 0, longestAboveBandMyr = 0;
  for (let i = 0; i < pal.length; i++) {
    const dt = i === 0 || i === pal.length - 1 ? 0.25 : 0.5;
    if (inBand(pal[i])) inside += dt;
    low = pal[i] < minPAL ? low + dt : 0;
    high = pal[i] > maxPAL ? high + dt : 0;
    longestBelowBandMyr = Math.max(longestBelowBandMyr, low);
    longestAboveBandMyr = Math.max(longestAboveBandMyr, high);
  }
  return { timeInBandMyr: inside, fractionInBand: inside / ((pal.length - 1) / 2), longestBelowBandMyr, longestAboveBandMyr };
}

// The world at the median can change from one sample to the next.
// This answers a different question from the median of individual minima.
export function medianRange(traces) {
  if (!traces[0] || traces[0].length < 2 || traces.some(t =>
    t.length !== traces[0].length || !t.every(x => Number.isFinite(x) && x >= 0))) throw Error('Invalid oxygen traces');
  const medians = traces[0].map((_, i) => distribution(traces.map(t => t[i])).median);
  return { min: Math.min(...medians), max: Math.max(...medians), ...persistence(medians.map(x => x / TODAY)) };
}

export const minimumOfMedians = traces => medianRange(traces).min;

export function reservoirDistributions(samples) {
  const result = {};
  for (const age of new Set(samples.flatMap(s => Object.keys(s)))) {
    const records = samples.map(s => s[age]);
    if (records.some(r => !r)) throw Error('Mixed reservoir coverage at ' + age + ' Ma');
    result[age] = Object.fromEntries(Object.keys(records[0]).map(key => {
      const values = records.map(r => r[key]);
      if (values.some(v => !Number.isFinite(v) || v < 0)) throw Error('Invalid reservoir ' + key);
      return [key, distribution(values)];
    }));
  }
  return result;
}

function sulfateSummary(rows, era) {
  const applicable = GEO[era] > sulfateAgeMa;
  const target = { applicable, ageMa: sulfateAgeMa, limitUM: sulfateLimitUM };
  if (!applicable) return target;
  // Archived histories may lack deep-water measurements. Never take a
  // median of just the worlds that happened to record the checkpoint.
  const values = rows.map(r => r.archeanSulfateUM).filter(v => v != null);
  if (values.some(v => !Number.isFinite(v) || v < 0)) throw Error('Invalid Archean sulfate');
  const medianUM = values.length === rows.length ? distribution(values).median : null;
  return {
    ...target, measured: values.length, medianUM,
    worldsBelowLimit: values.filter(v => v < sulfateLimitUM).length,
    medianBelowLimit: medianUM === null ? null : medianUM < sulfateLimitUM,
  };
}

export function summarise(rows, range) {
  if (!rows.length || new Set(rows.map(r => r.seed)).size !== rows.length) throw Error('Expected distinct histories');
  const era = rows[0].era ?? 'hadean'; // original Hadean archives predate the era field
  if (rows.some(r => (r.era ?? 'hadean') !== era)) throw Error('Mixed eras');
  const stats = oxygenSummary(rows, era), { abundance } = stats;
  const span = era === 'oxic' ? '2200to1700' : '2220to1700';
  // Qualify on the full history, then rank by time in the common late
  // window. A world that oxygenated early and collapsed can score zero.
  const fraction = 'fractionInBand' + span;
  const ranked = rows.filter(r => r.everInBand)
    .sort((a, b) => a[fraction] - b[fraction] || a.seed.localeCompare(b.seed));
  const complete = rows.every(r => typeof r.everInBand === 'boolean' &&
    Number.isFinite(r[fraction]) && Number.isFinite(r.timeInBandMyr));
  abundance.oxygenatedWorlds = complete ? ranked.length : null;
  abundance.neverInBand = rows.filter(r => r.everInBand === false).map(r => r.seed);
  abundance.persistenceRanking = ranked.map(r => ({ seed: r.seed, fractionInBand: r[fraction] }));
  abundance.requiredFractionInBand = requiredFraction;
  // With even ranks, average exact quarter-Myr durations first. Averaging
  // two rounded fractions can put an exact 90% just below the threshold.
  const middle = complete ? distribution(ranked.map(r => r.timeInBandMyr)).median : null;
  abundance.medianTimeInBandMyr = middle;
  abundance.medianFractionInBand = middle === null ? null : middle / (duration(era) - lateStart(era) / 2);
  abundance.oxygenTargetsMet &&= abundance.medianFractionInBand >= requiredFraction;
  abundance.worldsPersistentAtEnd = rows.filter(r => r[fraction] >= requiredFraction && inBand(r.finalPAL)).length;
  if (range) {
    stats['minMedianPAL' + span] = range.min / TODAY;
    stats['maxMedianPAL' + span] = range.max / TODAY;
    abundance.medianAlwaysInBand = inBand(range.min / TODAY) && inBand(range.max / TODAY);
    abundance.medianCurveFractionInBand = range.fractionInBand;
    abundance.longestMedianDipMyr = range.longestBelowBandMyr;
    abundance.longestMedianOvershootMyr = range.longestAboveBandMyr;
  }
  const sulfate = stats.archeanSulfate = sulfateSummary(rows, era);
  abundance.medianTargetsMet = abundance.oxygenTargetsMet && (!sulfate.applicable || sulfate.medianBelowLimit === true);
  stats.runtime = {
    stepBudgetMs, slowWorlds: rows.filter(r => r.realtime === false).map(r => r.seed),
    unmeasured: rows.filter(r => r.realtime == null).map(r => r.seed),
    worstSetupMs: distribution(rows.map(r => r.setupMs)).max,
    worstOpeningMs: distribution(rows.map(r => r.openingMs)).max,
    worstPlayMs: distribution(rows.map(r => r.worstPlayMs)).max,
    worstMs: distribution(rows.map(r => r.worstMs)).max,
  };
  stats.passes = abundance.medianTargetsMet && rows.every(r => r.realtime === true);
  return stats;
}

export function assess(rows, late) {
  if (!rows.length || late.length !== rows.length) throw Error('Missing oxygen traces');
  const era = rows[0].era ?? 'hadean';
  if (late.some(t => t.length !== 2 * duration(era) + 1 - lateStart(era))) throw Error('Invalid oxygen traces');
  return summarise(rows, medianRange(late));
}

async function ensemble(config) {
  const { dir, era, home, seeds, scale, chemistryStepMyr, jobs, analyseOnly } = config;
  const worlds = planWorlds(config);
  if (config.plan) {
    console.log(JSON.stringify(worlds));
    return;
  }
  const file = seed => join(dir, seed + '.json');
  const rows = [], late = [], checkpoints = [];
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
      const i = next++, { seed, args } = worlds[i];
      if (!analyseOnly) {
        const child = spawn(process.execPath, [join(import.meta.dirname, 'planet.mjs'), file(seed), ...args],
          { signal: controller.signal, stdio: 'inherit' });
        const [code, signal] = await once(child, 'close');
        if (code !== 0) throw Error(seed + ' failed with ' + (signal ?? code));
      }
      const data = JSON.parse(readFileSync(file(seed), 'utf8'));
      const row = rows[i] = measure(data, seed, config);
      // Report persistence from 2.22 Gya separately from event selection.
      checkpoints[i] = data.runs[0].checkpoints ?? {};
      late[i] = data.runs[0].oxygen.slice(lateStart(era));
      const width = Math.floor(20 * ++done / seeds.length);
      console.log('[' + '#'.repeat(width) + '-'.repeat(20 - width) + ']', done + '/' + seeds.length, seed,
        era === 'oxic' ? 'final ' + row.finalPAL.toExponential(3) + ' PAL' :
        row.midpointMa == null ? 'no qualifying rise' :
          row.midpointMa + ' Ma, sustained gain ' + row.supportedRisePAL.toExponential(3) + ' PAL');
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(seeds.length, jobs) }, worker));
  } finally {
    stop();
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
  const stats = assess(rows, late);
  stats.checkpoints = reservoirDistributions(checkpoints);
  const keys = Object.keys(rows[0]);
  writeFileSync(join(dir, 'summary.csv'), [keys.join(','), ...rows.map(r => keys.map(k => r[k]).join(','))].join('\n') + '\n');
  writeFileSync(file('summary'), JSON.stringify({ ...(modName ? { modName, geologyId } : {}), era, home, scale, chemistryStepMyr, ...stats, rows }, null, 2) + '\n');
  console.log(JSON.stringify(stats, null, 2));
}

if (import.meta.main) {
  try { await ensemble(options(process.argv.slice(2))); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
