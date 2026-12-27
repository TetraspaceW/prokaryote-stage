// node tools/goe.mjs /tmp/goe-base/*.json > /tmp/goe-base/summary.csv
import { readFileSync } from 'node:fs';
import { LOW_IRON } from '../js/planet.js';
import { GEO } from '../js/climate.js';
import { TODAY } from '../js/processes.js';

// Absolute GOE oxygen levels are uncertain [@Crockford2026]. The two 90 Myr
// windows are a simulation diagnostic chosen to avoid an abundance threshold.
// Input in chronological order. Require a complete second window, including
// its last sample. A tie goes to the earliest equally large positive rise.
export function event(o2, stepMyr) {
  const n = 90 / stepMyr;
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Sample interval must divide 90 Myr');
  let best = null;
  for (let i = 0; i + 2 * n < o2.length; i++) {
    const end = o2[i + n], rise = end - o2[i];
    if (rise <= (best?.rise ?? 0)) continue;
    if (o2.slice(i + n + 1, i + 2 * n + 1).some(v => v < end)) continue;
    best = { start: i, rise, midpointMa: GEO.hadean - i * stepMyr - 45 };
  }
  return best;
}

// Diagnostic only. Keep the same eligible starts and require the endpoint
// to hold through the final sample. A suffix minimum makes this linear.
// Visit earlier candidates last, replacing ties as in event().
export function eventToEnd(o2, stepMyr) {
  const n = 90 / stepMyr;
  if (!Number.isSafeInteger(n) || n < 1) throw Error('Sample interval must divide 90 Myr');
  let best = null, minimum = Infinity;
  for (let end = o2.length - 1; end >= n; end--) {
    minimum = Math.min(minimum, o2[end]);
    if (end + n >= o2.length || o2[end] > minimum) continue;
    const start = end - n, rise = o2[end] - o2[start];
    if (rise > 0 && (!best || rise >= best.rise))
      best = { start, rise, midpointMa: GEO.hadean - start * stepMyr - 45 };
  }
  return best;
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b), m = Math.floor(sorted.length / 2);
  return (sorted[m] + sorted[sorted.length - m - 1]) / 2;
}

export function analyse({ seed, rows, oxygen, skipped }) {
  if (skipped) throw Error('Skipped chemistry for ' + seed);
  if (rows.some(r => r.air && !Object.values(r.air).every(Number.isFinite))) throw Error('Invalid atmosphere for ' + seed);
  const last = rows.at(-1);
  if (GEO.myr !== 1 || GEO.hadean !== 4200 || last?.t !== 2500 || last.climate.ago !== 1700 ||
      oxygen?.length !== 5001 || !oxygen.every(v => Number.isFinite(v) && v >= 0)) throw Error('Incomplete history for ' + seed);
  const fine = event(oxygen, 0.5), toEnd = eventToEnd(oxygen, 0.5);
  // Keep the 90 Myr selection rule independent of subsequent reversals.
  const end = fine && fine.start + 180;
  // Include the endpoint itself, even if the 90 Myr hold runs to the
  // last sample. Late transitions can miss the fixed 2.22 Gya check.
  const minimum = fine && Math.min(...oxygen.slice(end));
  const drop = fine && oxygen.findIndex((v, i) => i > end && v < oxygen[end]);
  // Match the original, rounded snapshots. The final 10 Myr is not a full sample.
  const coarse = event(rows.filter(r => r.t % 30 === 0).map(r => r.air.o2), 30);
  const pal = oxygen.map(v => v / TODAY);
  const archean = pal.slice(2 * (4200 - 3500), 2 * (4200 - 2700));
  const late = pal.slice(2 * (4200 - 2000)); // 2.0 through 1.7 Gya, both inclusive
  const earlyMedian = median(archean), lateMedian = median(late);
  const later = fine ? pal.slice(end + 180 + 1) : []; // strictly after the retention window
  return {
    seed, midpointMa: fine?.midpointMa, snapshotMa: coarse?.midpointMa,
    risePAL: fine && fine.rise / TODAY,
    firstLowIronMa: rows.find(r => r.fe2 < LOW_IRON)?.climate.ago,
    minPAL3500to2700: Math.min(...archean),
    medianPAL3500to2700: earlyMedian,
    // Compare with the near-surface Archean limit inferred from sulfur isotopes [@Catling2020].
    fractionAbove1e_6: archean.filter(v => v > 1e-6).length / archean.length,
    medianPAL90BeforeStart: fine?.start >= 180 ? median(pal.slice(fine.start - 180, fine.start)) : null,
    skippedSubsteps: skipped,
    flatSteps: oxygen.filter((v, i) => i > 0 && v === oxygen[i - 1]).length,
    peakPAL: Math.max(...pal), finalPAL: pal.at(-1), finalFe2: last.fe2,
    endpointPAL: fine && pal[end],
    medianPALFromEndpoint: fine && median(pal.slice(end)),
    minPALFromEndpoint: fine && minimum / TODAY,
    // How much of the original rise survives even at the lowest point
    // from its endpoint to 1.7 Ga? Negative means below the starting level.
    retainedGainPAL: fine && (minimum - oxygen[fine.start]) / TODAY,
    firstDropMa: drop > 0 ? GEO.hadean - drop * 0.5 : null,
    minPALAfterRetention: later.length ? Math.min(...later) : null,
    toEndMidpointMa: toEnd?.midpointMa ?? null,
    toEndRisePAL: toEnd && toEnd.rise / TODAY,
    toEndEndpointPAL: toEnd && pal[toEnd.start + 180],
    minPALFinal300: Math.min(...late), medianPALFinal300: lateMedian,
    lateMinusEarlyPAL: lateMedian - earlyMedian,
    lateOverEarly: Number.isFinite(lateMedian / earlyMedian) ? lateMedian / earlyMedian : null,
  };
}

if (import.meta.main) {
  const results = new Map();
  let scale;
  for (const file of process.argv.slice(2)) {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data.era !== 'hadean' || data.genS !== 90) throw Error('Wrong era or generation length');
    if (scale !== undefined && scale !== data.scale) throw Error('Mixed biological multipliers');
    scale = data.scale;
    for (const run of data.runs) {
      if (results.has(run.seed)) throw Error('Duplicate seed ' + run.seed);
      results.set(run.seed, { ...analyse(run), scale, chemistryStepMyr: data.chemistryStepMyr ?? 0.5 });
    }
  }
  const rows = [...results.values()];
  if (!rows.length) throw Error('Supply tools/planet.mjs --trace-o2 JSON files');
  console.log(Object.keys(rows[0]).join(','));
  for (const row of rows) console.log(Object.values(row).join(','));
  for (const key of ['midpointMa', 'snapshotMa', 'toEndMidpointMa']) {
    const dates = rows.map(r => r[key]).filter(Number.isFinite).sort((a, b) => a - b);
    console.error(key, dates.length, 'of', rows.length, 'median', dates.length ? median(dates) : 'none', dates);
  }
}
