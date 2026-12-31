import { geologyId, modName } from './geology.mjs';
// The planet's chemistry over a whole game, quickly: no cells in sight, only every biome's species by their numbers, the air
// and what they do to each other (js/planet.js), evolving between generations as in a game.
//   node tools/planet.mjs [out.json] [--gens 40 | --seconds 2500] [--trace-o2] [--ptc | --no-ptc] [--chemistry-step 0.5] [--activity-tolerance 0.1] [--gen-s 90] [--seeds a,b,c] [--home shallows] [--era archean] [--quiet] [--scale multiplier] [--iron 0.4] [--volc rate] [--air-o2 4.083] [--ch4 0.027] [--kox 1]
// Prints, every few generations, oxygen in the air and in each biome; writes every 30 s of it to out.json if given.
import { writeFileSync } from 'node:fs';
import { World, swimmers } from '../js/world.js';
import { BIOMES } from '../js/biomes.js';
import { CHEM, IX, HOLDS } from '../js/chem.js';
import { MEMORY, IRON, AIR_BUF, BURN, LIFE, STEP } from '../js/planet.js';
import { GEO } from '../js/climate.js';
import { globalMol, OCEAN } from '../js/processes.js';
import { LAYERS } from '../js/hydrology.js';
import { Rng } from '../js/util.js';
import { intervalBudgetMs, openingBudgetMs, sulfateAgeMa, stepBudgetMs, stepTiming } from './goe.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const out = args[0] && !args[0].startsWith('--') ? args[0] : null;
if (args.includes('--crust')) throw Error('The --crust capacity was removed. Set the ferrous inventory in a geology mod.');
const GEN_S = +opt('gen-s', 90), seconds = +opt('seconds', +opt('gens', 40) * GEN_S);
const ptc = !args.includes('--no-ptc');
const chemistryStepMyr = +opt('chemistry-step', 0.5);
if (![0.25, 0.5].includes(chemistryStepMyr)) throw Error('Use --chemistry-step 0.5 or 0.25');
if (![seconds, GEN_S].every(v => v > 0 && Number.isSafeInteger(v * 2))) throw Error('Use positive multiples of 0.5 seconds');
const GENS = Math.ceil(seconds / GEN_S), SEEDS = opt('seeds', 'pool').split(','), HOME = opt('home', 'shallows'), ERA = opt('era', 'archean'), QUIET = args.includes('--quiet');
LIFE.scale = +opt('scale', LIFE.scale);
AIR_BUF.o2 = +opt('air-o2', AIR_BUF.o2);
if (!(AIR_BUF.o2 > 0 && Number.isFinite(AIR_BUF.o2))) throw Error('Use a positive finite --air-o2');
if (!(Number.isFinite(LIFE.scale) && LIFE.scale > 0)) throw Error('Use a positive finite --scale');
IRON.start = +opt('iron', IRON.start); IRON.volc = +opt('volc', IRON.volc); AIR_BUF.ch4 = +opt('ch4', AIR_BUF.ch4); BURN.air = +opt('kox', BURN.air); // to try other amounts
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // as game.js
const r3 = v => +v.toPrecision(3);

let start, biologyMultiplier, turnover;
// Record the actual deep ocean at the later starts and the sulfate
// checkpoint. The regular 30 Myr snapshots can miss these ages.
// globalMol converts one unit in one mixed layer to moles. Dividing by
// that layer's volume gives mol/m³ at any depth.
const perM3 = globalMol / (OCEAN.area * OCEAN.mixedMetres);
const ages = new Set([GEO.archean, sulfateAgeMa, GEO.oxic, 1700]);
function checkpoint(p, samples) {
  const age = p.climate.ago(p.t);
  if (!ages.has(age)) return;
  const uM = i => p.columnMean(i) * HOLDS[i] * perM3 * 1000;
  samples[age] = {
    oxygenPAL: p.oxygen(), deepFerrousUM: uM(IX.fe2), deepSulfateUM: uM(IX.so4),
    deepPhosphateUM: uM(IX.pho), deepNitrateUM: uM(IX.no3),
    organicMol: p.crustMol.organic, pyriteMol: p.crustMol.pyrite, gypsumMol: p.crustMol.gypsum,
    ferrousMol: p.crustMol.ferrous, ferricMol: p.crustMol.ferric,
  };
}

function progress(time) {
  const filled = Math.floor(20 * time / seconds);
  return '[' + '#'.repeat(filled) + '-'.repeat(20 - filled) + ']';
}

const runs = [];
for (const seed of SEEDS) {
  const t0 = performance.now(), rows = [];
  Math.random = Rng(seed + '/random');
  const w = new World(seed, HOME), P = w.planet;
  ({ biologyMultiplier, turnover } = P);
  P.bulk.ptc = ptc;
  P.begin(ERA);
  if (args.includes('--iron')) for (const k of LAYERS) P.water[k].c[IX.fe2] = IRON.start;
  start ??= Object.fromEntries(BIOMES.map(b => [b.id, Object.fromEntries(MEMORY.map(i => [CHEM[i].id, w.land.chem[b.id][i]]))]));
  w.rewater();
  // A single chemistry interval can take longer than a generation.
  // Show the last committed sample while its successor is still solving.
  let completed = 0, lastReport = t0;
  if (!QUIET) P.bulk.onSubstep = h => {
    const now = performance.now();
    if (now - lastReport < 30000) return;
    lastReport = now;
    console.log(`${progress(completed)} ${seed} ${completed}/${seconds} Myr in ${Math.round((now - t0) / 1000)} s, trying ${h} Myr, ${P.bulk.substeps} substeps, ${P.bulk.rejects} rejected`);
  };
  P.activityTolerance = +opt('activity-tolerance', P.activityTolerance);
  if (!(P.activityTolerance > 0 && P.activityTolerance <= 1)) throw Error('Use --activity-tolerance in (0, 1]');
  const kinds = (k, f, pop) => { const l = w.life.get(k); return l ? l.list.filter(s => s.pop > 0 && f(s)).reduce((a, s) => a + (pop ? s.pop : 1), 0) : 0; }; // species, or with pop their cells
  const snap = gen => ({
    sky: { o2: P.sky().o2, ozoneDU: P.sky().ozoneDU, uv: P.sky().uv, incidentUV: P.sky().incident },
    t: P.t, gen, waterMol: P.waterMol, crustMol: { ...P.crustMol }, air: Object.fromEntries(MEMORY.filter(i => CHEM[i].gas).map(i => [CHEM[i].id, r3(P.air.c[i])])), fe2: P.columnMean(IX.fe2), red: r3(P.red), into: r3(P.into ? P.into[IX.o2] : 0), rust: r3(P.rusted || 0), sea: r3(P.k.sea),
    climate: { ago: Math.round(P.climate.ago(P.t)), T: +(P.climate.Tm - 273.15).toFixed(2), co2: +P.climate.p.toPrecision(4), ch4: +P.climate.m.toPrecision(3), ice: +P.climate.ice.toFixed(3), edge: Math.round(P.climate.edge), dT: Object.fromEntries(Object.entries(P.climate.at).map(([k, v]) => [k, +v.dT.toFixed(2)])) },
    b: Object.fromEntries(BIOMES.map(b => [b.id, Object.fromEntries(MEMORY.map(i => [CHEM[i].id, r3(w.land.chem[b.id][i])]))])),
    oxy: Object.fromEntries(BIOMES.map(b => [b.id, kinds(b.id, s => (s.replacing?.from || s.g).items.some(it => it.p.rx === 'co2+h2o>glc+o2'))])),
    aer: Object.fromEntries(BIOMES.map(b => [b.id, kinds(b.id, s => (s.replacing?.from || s.g).items.some(it => it.p.rx && /\+o2>/.test(it.p.rx)))])),
    // Full-patch census and expected local sample, before placement or births.
    cells: Object.fromEntries(BIOMES.map(b => [b.id, r3(kinds(b.id, () => true, true))])),
    swimmers: Object.fromEntries(BIOMES.map(b => [b.id, r3(swimmers(kinds(b.id, () => true, true)))])),
  });
  // Use the same opening as a newly visited biome. Fast-forwarding the
  // dispersal clock here would give early founders extra migration turns.
  for (const { id } of BIOMES) if (P.near[id]) {
    P.settling = P.settle(id);
    P.work(Infinity);
  }
  const setupMs = performance.now() - t0;
  rows.push(snap(1));
  const checkpoints = {}, stepMs = [];
  checkpoint(P, checkpoints);
  const oxygen = args.includes('--trace-o2') ? [P.air.c[IX.o2]] : undefined;
  for (let gen = 1; gen <= GENS; gen++) {
    const duration = Math.min(GEN_S, seconds - P.t);
    for (let t = 0; t < duration; t += STEP) {
      completed = P.t;
      const before = performance.now();
      P.step(STEP, STEP / chemistryStepMyr);
      if (!P.bulk.order.every(pool => pool.c.every(Number.isFinite))) throw Error(seed + ' non-finite chemistry at t=' + P.t);
      if (P.bulk.skipped || P.t !== completed + STEP) throw Error(seed + ' failed to integrate chemistry at t=' + P.t);
      P.work(Infinity);
      stepMs.push(performance.now() - before);
      checkpoint(P, checkpoints);
      oxygen?.push(P.air.c[IX.o2]);
      if ((t + STEP) % 30 === 0 || P.t === seconds) rows.push(snap(gen + (t + STEP) / GEN_S));
      // Charge evolution to its closing interval, after the pre-mutation
      // snapshot. Keep CLI sampling and serialization out of the clock.
      if (t + STEP === GEN_S) {
        const at = performance.now();
        w.ring = ringAt(gen); P.evolve([0.08, 0.53]); P.work(Infinity);
        stepMs[stepMs.length - 1] += performance.now() - at;
      }
      const budget = intervalBudgetMs(stepMs.length - 1);
      if (!QUIET && stepMs.at(-1) > budget)
        console.log(`${progress(P.t)} ${seed} slow step at ${completed} Myr, ${stepMs.at(-1)} ms exceeds ${budget} ms`);
    }
    if (!QUIET && (gen % 4 === 0 || gen === 1 || gen === GENS)) {
      const bar = progress(P.t);
      lastReport = performance.now();
      const s = rows[rows.length - 1], top = ['shallows', 'open', 'ice', 'spring', 'soda', 'mud', 'smoker'];
      console.log(`${bar} ${seed} scale ${LIFE.scale} gen ${String(gen).padStart(2)}/${GENS}  air O2 ${s.air.o2.toPrecision(4)} CO2 ${s.air.co2.toFixed(3)} CH4 ${s.air.ch4.toFixed(3)}  Fe2 ${s.fe2.toPrecision(4)} rust ${(s.rust * 1e4).toFixed(2)}e-4 | O2 ` + top.map(k => k.slice(0, 5) + ' ' + s.b[k].o2.toFixed(3)).join(' ') + ` | oxy ${Object.values(s.oxy).reduce((a, b) => a + b)} aer ${Object.values(s.aer).reduce((a, b) => a + b)}`);
    }
  }
  const timing = stepTiming(stepMs, seconds);
  const play = timing.worstPlayMs === null ? '' :
    `, slowest later step ${timing.worstPlayMs.toFixed(2)}/${stepBudgetMs} ms at ${timing.worstPlayAt} Myr`;
  console.log(`${seed} ${((performance.now() - t0) / 1000).toFixed(1)} s, setup ${setupMs.toFixed(2)} ms, opening ${timing.openingMs.toFixed(2)}/${openingBudgetMs} ms${play}, ${timing.slowSteps}/${stepMs.length} late`);
  const skipped = P.bulk.skipped || 0;
  runs.push({ seed, activityTolerance: P.activityTolerance, home: HOME, cover: P.cover, rows, oxygen, checkpoints, skipped,
    setupMs, stepMs, openingBudgetMs, stepBudgetMs, ...timing });
}
if (out) writeFileSync(out, JSON.stringify({ ...(modName ? { modName, geologyId } : {}), scale: LIFE.scale, biologyMultiplier, turnover, era: ERA, seconds, gens: GENS, genS: GEN_S, chemistryStepMyr, ptc, start, runs }));
