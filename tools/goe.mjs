// node tools/goe.mjs /tmp/goe-base/*.json > /tmp/goe-base/summary.csv
import { readFileSync } from 'node:fs';
import { LOW_IRON, STEP, SWIM_SECONDS_PER_TICK } from '../js/planet.js';
import { GEO } from '../js/climate.js';
import { TODAY } from '../js/processes.js';

// Only the first interval of a new world gets a loading allowance.
// Splitting, retrying or starting a generation never resets the clock.
export const openingBudgetMs = 7500;
export const stepBudgetMs = 1000 * STEP * SWIM_SECONDS_PER_TICK;
export const intervalBudgetMs = index => index === 0 ? openingBudgetMs : stepBudgetMs;
export function stepTiming(ms, duration) {
  if (ms === undefined) return { realtime: null, slowSteps: null, worstMs: null, worstAt: null,
    openingMs: null, worstPlayMs: null, worstPlayAt: null };
  if (!Array.isArray(ms) || !ms.length || ms.length * STEP !== duration) throw Error('Incomplete step timings');
  let slowSteps = 0, worst = 0, play = null;
  for (let i = 0; i < ms.length; i++) {
    if (!(Number.isFinite(ms[i]) && ms[i] >= 0)) throw Error('Invalid step timing');
    if (ms[i] > ms[worst]) worst = i;
    if (i && (play === null || ms[i] > ms[play])) play = i;
    if (ms[i] > intervalBudgetMs(i)) slowSteps++;
  }
  return { realtime: slowSteps === 0, slowSteps, worstMs: ms[worst], worstAt: worst * STEP,
    openingMs: ms[0], worstPlayMs: play === null ? null : ms[play], worstPlayAt: play === null ? null : play * STEP };
}

// Keep the last n observations in order. At least 90% of them are >= low
// and at least 90% are <= high. At the start use only the available past.
function windowBounds(o2, n) {
  const low = [], high = [], window = [];
  for (let i = 0; i < o2.length; i++) {
    if (i >= n) window.splice(window.indexOf(o2[i - n]), 1);
    const at = window.findIndex(v => v >= o2[i]);
    if (at < 0) window.push(o2[i]);
    else window.splice(at, 0, o2[i]);
    const trim = Math.floor(window.length / 10);
    low.push(window[trim]);
    high.push(window.at(-1 - trim));
  }
  return { low, high };
}

// Absolute GOE oxygen levels are uncertain [@Crockford2026]. Compare gains
// within one history, independently of PAL, the target date and other seeds.
function detect(o2, stepMyr, startMa, rule = 'sustained') {
  const n = 90 / stepMyr;
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Sample interval must divide 90 Myr');
  const bounds = rule === 'sustained' && windowBounds(o2, n);
  // Every rule requires a complete 90 Myr follow-up.
  const held = [];
  let largest = null, minimum = Infinity;
  for (let end = o2.length - 1; end >= n; end--) {
    if (rule === 'toEnd') minimum = Math.min(minimum, o2[end]);
    if (end + n >= o2.length) continue;
    const start = end - n;
    let rise = o2[end] - o2[start];
    if (!(rise > 0)) continue;
    if (bounds) {
      // Credit only the part of the observed gain supported on both sides.
      // A low outlier at the start cannot manufacture a rebound. A high
      // outlier at the end cannot set the level the whole future must hold.
      const before = Math.max(o2[start], bounds.high[start]);
      const after = Math.min(o2[end], bounds.low[end + n]);
      rise = after - before;
      if (!(rise > 0)) continue;
    } else if (rule === 'toEnd') {
      if (o2[end] > minimum) continue;
    } else if (o2.slice(end + 1, end + n + 1).some(v => v < o2[end])) continue;
    const candidate = { start, rise, midpointMa: startMa - start * stepMyr - 45 };
    held.push(candidate);
    if (!largest || rise >= largest.rise) largest = candidate;
  }
  if (!largest) return { first: null, largest: null };

  // Anchor the first substantial rise within one order of magnitude of
  // the largest held gain. Adjacent samples often describe the same rise.
  // Take its strongest window starting by the anchor's endpoint, with
  // earlier windows winning ties. Later oxygenation steps stay separate.
  held.reverse();
  const anchor = held.find(c => c.rise >= largest.rise / 10);
  let first = anchor;
  for (const candidate of held) {
    if (candidate.start > anchor.start + n) break;
    if (candidate.rise > first.rise) first = candidate;
  }
  return { first, largest };
}

// rise is the supported increase. analyse also reports the raw change
// between these two samples so an overshoot remains visible.
export function event(o2, stepMyr, startMa = GEO.hadean) {
  return detect(o2, stepMyr, startMa).first;
}

// Diagnostic only. Require the endpoint to hold through the final sample.
export function eventToEnd(o2, stepMyr, startMa = GEO.hadean) {
  return detect(o2, stepMyr, startMa, 'toEnd').first;
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b), m = Math.floor(sorted.length / 2);
  return (sorted[m] + sorted[sorted.length - m - 1]) / 2;
}

export const eras = ['hadean', 'archean', 'oxic'];
// Both early starts simulate this checkpoint before the GOE target window.
export const sulfateAgeMa = 2500;

export function duration(era) {
  if (!eras.includes(era) || GEO.myr !== 1) throw Error('Expected a known era and a 1 Myr clock');
  return GEO[era] - 1700;
}

export function analyse({ seed, rows, oxygen, skipped }, era = 'hadean') {
  const seconds = duration(era), startMa = GEO[era];
  if (skipped) throw Error('Skipped chemistry for ' + seed);
  if (rows.some(r => r.air && !Object.values(r.air).every(Number.isFinite))) throw Error('Invalid atmosphere for ' + seed);
  const last = rows.at(-1);
  if (last?.t !== seconds || last.climate.ago !== 1700 ||
      oxygen?.length !== seconds * 2 + 1 || !oxygen.every(v => Number.isFinite(v) && v >= 0)) throw Error('Incomplete history for ' + seed);
  const pal = oxygen.map(v => v / TODAY);
  const late = pal.slice(2 * (startMa - 2000)); // 2.0 through 1.7 Gya, both inclusive
  const common = {
    seed, skippedSubsteps: skipped,
    flatSteps: oxygen.filter((v, i) => i > 0 && v === oxygen[i - 1]).length,
    peakPAL: Math.max(...pal), finalPAL: pal.at(-1), finalFe2: last.fe2,
    minPALFinal300: Math.min(...late), medianPALFinal300: median(late),
  };
  // The Paleoproterozoic scenario opens after the event. A rebound
  // in this record cannot date the transition that preceded the start.
  if (era === 'oxic') return { ...common, midpointMa: null, medianPAL2200to1700: median(pal) };
  const fine = event(oxygen, 0.5, startMa);
  const { first: strict, largest } = detect(oxygen, 0.5, startMa, 'strict');
  const toEnd = eventToEnd(oxygen, 0.5, startMa);
  // Keep the 90 Myr selection rule independent of subsequent reversals.
  const end = fine && fine.start + 180;
  // Include the endpoint itself, even if the 90 Myr hold runs to the
  // last sample. Late transitions can miss the fixed 2.22 Gya check.
  const minimum = fine && Math.min(...oxygen.slice(end));
  const drop = fine && oxygen.findIndex((v, i) => i > end && v < oxygen[end]);
  // Match the original, rounded snapshots. The final 10 Myr is not a full sample.
  const coarse = event(rows.filter(r => r.t % 30 === 0).map(r => r.air.o2), 30, startMa);
  const earlyStart = Math.min(3500, startMa);
  const archean = pal.slice(2 * (startMa - earlyStart), 2 * (startMa - 2700));
  const earlyMedian = median(archean), lateMedian = common.medianPALFinal300;
  const later = fine ? pal.slice(end + 180 + 1) : []; // strictly after the retention window
  return {
    ...common, midpointMa: fine?.midpointMa, snapshotMa: coarse?.midpointMa,
    risePAL: fine && (oxygen[end] - oxygen[fine.start]) / TODAY,
    supportedRisePAL: fine && fine.rise / TODAY,
    strictMidpointMa: strict?.midpointMa ?? null,
    strictRisePAL: strict && strict.rise / TODAY,
    largestHeldMidpointMa: largest?.midpointMa ?? null,
    largestHeldRisePAL: largest && largest.rise / TODAY,
    firstLowIronMa: rows.find(r => r.fe2 < LOW_IRON)?.climate.ago,
    [`minPAL${earlyStart}to2700`]: Math.min(...archean),
    [`medianPAL${earlyStart}to2700`]: earlyMedian,
    // Compare with the near-surface Archean limit inferred from sulfur isotopes [@Catling2020].
    fractionAbove1e_6: archean.filter(v => v > 1e-6).length / archean.length,
    medianPAL90BeforeStart: fine?.start >= 180 ? median(pal.slice(fine.start - 180, fine.start)) : null,
    endpointPAL: fine && pal[end],
    medianPALFromEndpoint: fine && median(pal.slice(end)),
    minPALFromEndpoint: fine && minimum / TODAY,
    // How much of the original rise survives even at the lowest point
    // from its endpoint to 1.7 Ga? Negative means below the starting level.
    retainedGainPAL: fine && (minimum - oxygen[fine.start]) / TODAY,
    firstDropMa: drop > 0 ? startMa - drop * 0.5 : null,
    minPALAfterRetention: later.length ? Math.min(...later) : null,
    toEndMidpointMa: toEnd?.midpointMa ?? null,
    toEndRisePAL: toEnd && toEnd.rise / TODAY,
    toEndEndpointPAL: toEnd && pal[toEnd.start + 180],
    lateMinusEarlyPAL: lateMedian - earlyMedian,
    lateOverEarly: Number.isFinite(lateMedian / earlyMedian) ? lateMedian / earlyMedian : null,
  };
}

if (import.meta.main) {
  const results = new Map();
  let scale, era;
  for (const file of process.argv.slice(2)) {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if ((era && data.era !== era) || !eras.includes(data.era) || data.genS !== 90) throw Error('Wrong era or generation length');
    if (scale !== undefined && scale !== data.scale) throw Error('Mixed biological multipliers');
    scale = data.scale; era = data.era;
    for (const run of data.runs) {
      if (results.has(run.seed)) throw Error('Duplicate seed ' + run.seed);
      results.set(run.seed, { ...analyse(run, era), scale, chemistryStepMyr: data.chemistryStepMyr ?? 0.5 });
    }
  }
  const rows = [...results.values()];
  if (!rows.length) throw Error('Supply tools/planet.mjs --trace-o2 JSON files');
  console.log(Object.keys(rows[0]).join(','));
  for (const row of rows) console.log(Object.values(row).join(','));
  if (era !== 'oxic') for (const key of ['midpointMa', 'strictMidpointMa', 'largestHeldMidpointMa', 'snapshotMa', 'toEndMidpointMa']) {
    const dates = rows.map(r => r[key]).filter(Number.isFinite).sort((a, b) => a - b);
    console.error(key, dates.length, 'of', rows.length, 'median', dates.length ? median(dates) : 'none', dates);
  }
}
