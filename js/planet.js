// The planet's chemistry over a game. Each biome starts with the local water in data/geology.json, and life changes it
// for good (Land.chem): the cells in view as they feed (world.js), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
// Beside life, everything that changes the planet's compounds is a transfer between pools or a reaction (bulk.js), and nothing
// comes from nowhere or goes nowhere: what one pool loses, another gains, save what rock and volcanoes give, and what is buried in rock
// or escapes to space. The processes are declared in data/geology.json and bound in processes.js. The initial state is
// worked out from the same processes (ground).
//   Pools: each biome's water, including the deep ocean layers, the air every biome shares, and the crust,
//   the mantle and space. The crust has finite stocks of organic carbon, gypsum, pyrite and iron.
//   Geology, the only source of anything that life and sunlight do not make: volcanoes breathe out CO2 (climate.js) and hydrothermal
//   water brings ferrous iron to the sea. Marine and inland habitats share
//   supplies from vents, volcanoes, seeps and rivers. Vent and spring H₂ comes from water
//   oxidizing ferrous minerals. Oxygen weathers pyrite into sulfate and silicate
//   weathering removes CO2 (climate.js).
//   Exchange: exposed water trades gases with the air. The layers mix dissolved gases, inorganic carbon and nutrients
//   with their neighbours. Each layer owns its carbon. What the air holds that is no gas falls with rain.
//   Sinks: hydrogen escapes to space, methane, ammonia and nitrous oxide break up in sunlight, and oxygen weathers rock;
//   rust sinks to the bottom, as banded iron in the sea, carrying phosphate down with it; the dead's food that no one eats is
//   buried in mud; ferrous iron settles out wherever water holds more of it than it can with sulfide, as pyrite, with carbonate, as
//   siderite, and with phosphate, as vivianite, and sulfide turns rust to pyrite; gypsum settles out of the sea; and its floor
//   buries phosphate and ammonium, the phosphate less well where its water has no oxygen, which gives it back.
//   Reactions: oxygen rusts ferrous iron, fast in alkaline water and hardly at all in acid, so acid water keeps its iron beside oxygen,
//   as it does today; and burns sulfide in water, plus methane and hydrogen in air. Sunlight rusts a little ferrous iron too,
//   making hydrogen; vent rock makes a little acetate, amino acids, lipids, methane and ammonia (ABIOTIC); and lightning fixes
//   nitrogen as nitrate, with the air's oxygen, or without it, CO2's.
//   Atmospheric O₂ and O₃ share one inventory. Ozone screens the UV that breaks up ammonia and nitrous oxide, rusts iron and
//   helps oxidise methane, hydrogen and sulfide in air. Each biome's pH follows the carbon dissolved in it (climate.js), so life that draws
//   it down raises the pH, and with it how fast iron rusts and how much ammonia and sulfide water holds.
// The Archean sea starts rich in ferrous iron. Marine waters exchange iron with the deep sea. Both precipitation
// and oxidation draw it down, while hydrothermal sources and iron reducers replenish it. Oxygen can accumulate
// when production exceeds all sinks, including reduced gases and weathering. Escaping H₂ removes reducing power
// from the atmosphere. The shift in volcanic activity onto land (LAND) reduces submarine supplies.
// Food comes from cells, vent chemistry and heating buried organic matter.
// The dissolved fraction mixes with neighbouring water. Clumps can settle
// into mud or through the water column. Life in each layer competes with
// the onward flux. The swimming window samples releases and arrivals as
// patches and flakes (world.js), without debiting the planet a second time.
import { clamp, Rng } from './util.js';
import { CHEM, GASES, IX, NF, HOLDS } from './chem.js';
import { BIOMES, BIOME } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { brownian, CellBudget, feedingSquares, biomass, express, fit } from './cell.js';
import { feedingExchange } from './digestion.js';
import { branch } from './species.js';
import { Climate, MIX, GEO, P0, dissolvedCarbon, perSecond, shares, startingAir } from './climate.js';
import { Pool } from './bulk.js';
import { biology, MADE } from './biology.js';
import { decay, burst, poweredBurst, sweeps, sweptVolume, grip, LASTS, PATCHY, drift, coloniseViruses, disperseViruses } from './virus.js';

import { COVER, WATERS, LAYERS } from './hydrology.js';
import { Inventories } from './reservoirs.js';
import { geology, ecology, land as LAND, incidentUV, modName } from './geology.js';
import { install, AIR, TODAY, MODERN_CRUST, ROCK_MOL_YR, OCEAN_MOLES, WATER_MOLES, IRON, DEEP_DEPTH, RENEWAL,
  solubility, ions, MOLES_PER_UNIT, globalMol, photochemistry } from './processes.js';
export { AIR, MODERN_CRUST, ROCK_MOL_YR, OCEAN_MOLES, WATER_MOLES, IRON, solubility, ions };
export { OCEAN, RENEWAL, KX, oxygenLoss, AIR_BUF, BURN, shade, burnsMethane, ABIOTIC } from './processes.js';

const { ocean, reservoirs } = geology;
export const DEPTH = reservoirs.site.depth;
const SETTLE = 12;
export const STEP = 0.5; // ordinary planetary interval, Myr
export const SWIM_SECONDS_PER_TICK = ecology.swimSecondsPerMyr * GEO.myr;
// Resolve a change of metabolism within about one deep-ocean exchange.
// Binary subdivisions keep the end of the interval on the evolution clock.
const TRANSITION_STEP = STEP / 2 ** clamp(Math.ceil(Math.log2(STEP / (DEEP_DEPTH * RENEWAL))), 1, 12);
// A rapid oxygen change gets four updates per planetary interval.
// The chemistry solver can still divide each update for convergence.
const RAPID_STEP = STEP / 4;
const OXYGEN_TOLERANCE = 0.25, TRACE_OXYGEN = TODAY * 1e-6;
function rapidChange(start, end) {
  return Math.abs(end - start) > OXYGEN_TOLERANCE * Math.max(start, end, TRACE_OXYGEN);
}
export const LOW_IRON = 0.02;
// Only the news uses this threshold of 1% of today's atmospheric oxygen.
// The calibration dates the rise independently of absolute abundance (tools/goe.md).
const OXIC = 0.01 * TODAY;
const FE2 = IX.fe2, FE3 = IX.fe3, O2 = IX.o2, CO2 = IX.co2, SO4 = IX.so4, H2 = IX.h2, H2S = IX.h2s, N2 = IX.n2, PHO = IX.pho;
export const MEMORY = [...Array(NF).keys()];
// Submarine activity scales vent gases and hydrothermal iron with the same
// history of land emergence [@Gaillard2011, @Kump2005].
// The reference window samples one nL per grid square. One cell per
// square represents 10^6 cells/mL at unit coverage [@Orcutt2011]. A compound
// unit in one cell represents 10 amol. The reference phototroph's 3.48
// nucleotide units hold 1.08 fg P (compare MED4, [@Bertilsson2003]).
// These are census units, independent of biological activity.
const { bodyUnitMol:MOLES_PER_BODY_UNIT, squareM3:M3_PER_SQUARE } = ecology;
const REFERENCE_STOCK = MOLES_PER_BODY_UNIT / M3_PER_SQUARE * (ocean.area * ocean.mixedMetres) / globalMol;
const TURNOVER = GEO.myr * 1e6 * ecology.ticksPerYear;
// Keep --scale in the existing flux units. The mod sets the same
// conversion relative to a fully representative swimming patch.
const REFERENCE_SCALE = REFERENCE_STOCK * TURNOVER;
export const LIFE = { scale: ecology.biologyMultiplier * REFERENCE_SCALE };
// How many offspring per resident claim space over a step of h Myr, at net
// growth rate net, with turnover active seconds per geological second.
// Over a whole step the claim is the uncompounded expectation, net ×
// duration: compounding constant initial rates over that many generations
// would hand the surface to a transient winner. A shorter step claims the
// same share of that whole-step growth, compounded, so that N steps of h / N
// claim what one of h does: competition proceeds at the same pace however
// finely an interval is divided.
const claim = (net, h, turnover) => h === STEP ? net * (STEP * turnover)
  : Math.expm1(h / STEP * Math.log1p(net * (STEP * turnover)));
// Equal spheres of radius a and diffusivity D meet at a rate 4π(2a)(2D).
// Stokes–Einstein makes aD independent of radius. Convert µm³/s to m³
// per assay second (one full copy in 12 h). Each encounter removes both
// cells into detritus with this effective probability, cancelling the 1/2
// for unordered pairs. A scenario assumption for like cells in suspension,
// informed by aggregation studies [@Cruz2019, @Hansen1997].
const aggregation = T => 16 * Math.PI * brownian(T, 1) * 1e-18 * ecology.secondsPerTick * ecology.sticking;
const plankton = k => ecology.plankton.includes(k);
// Most of a biome's sugar, amino acids, fatty acids and nucleotides are in clumps of the dead, coming apart: the patches and flakes the window shows
// (world.js). Its water holds CLUMPS times what is dissolved in it, which is what the window's water settles back to.
export const CLUMPS = reservoirs.site.capacity, CLUMPED = reservoirs.site.clumps.map(k => IX[k]);
// The player's lineage can recruit up to one representative per window
// while visible, provided its home water can supply the missing biomass.
export const KIN_FEW = 1;
// Search the same 33 × 33 region in order of distance. Stable sorting
// keeps the original i, j tie break. Hydrology sets planetary areas.
const SURVEY = [];
for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) SURVEY.push({ i, j, d: i * i + j * j });
SURVEY.sort((a, b) => a.d - b.d);
function survey(land) {
  const near = {};
  let missing = BIOMES.length;
  for (const { i, j } of SURVEY) {
    const s = land.site(i, j);
    if (near[s.b.id]) continue;
    near[s.b.id] = s;
    if (--missing === 0) break;
  }
  return near;
}

// Outside the implicit solve, only founding and disbanding a cohort
// exchange bodies with its local water. Debit exactly the body credited,
// less any synthesis by the same cell-seconds that consumed the solvent.
// Stage the entire transaction before spending even the first substrate.
function moveBiomass(planet, s, squares, count = null, budget = null, seconds = 0) {
  const k = s.home.k, pool = planet.water[k], mass = s.mass;
  const next = pool.c.slice(), body = count === null ? null : s.ex.q.body;
  const delta = new Float64Array(NF);
  for (let i = 0; i < NF; i++) {
    const built = delta[i] = body ? count * body[i] : -mass[i];
    // The measured net exchange already includes daughter uptake.
    // Keep an exact zero when all of a block was made internally.
    const transfer = budget ? seconds * budget.net[i] : -built;
    const scale = squares * HOLDS[i] * pool.scale(i) / pool.depth;
    const after = next[i] + transfer / scale;
    if (!Number.isFinite(after) || after < -1e-12 * (next[i] + Math.abs(transfer / scale)))
      throw RangeError('Unfunded biomass in ' + k);
    next[i] = Math.max(0, after);
  }
  if (budget) planet.inventory.exchangeWater(
    seconds * budget.water * planet.volume(k) * globalMol / squares);
  pool.c.set(next);
  for (let i = 0; i < NF; i++) mass[i] += delta[i];
}

// TypedArray.set leaves the previous contents of a short row in place.
// Check both directions of the worker boundary, including sparse arrays.
function finiteRow(row, length, minimum = -Infinity) {
  if (row?.length !== length) return false;
  for (let i = 0; i < length; i++) if (!Number.isFinite(row[i]) || row[i] < minimum) return false;
  return true;
}

function workerPopulation(s) {
  const q = s?.ex?.q, left = s?.replacing?.left ?? 1;
  return Number.isFinite(s?.pop) && s.pop >= 0 &&
    (s.capacity == null || (typeof s.capacity === 'number' && s.capacity >= 0)) &&
    [s.dying ?? 0, s.aggregation ?? 0].every(n => Number.isFinite(n) && n >= 0) &&
    (s.mass == null || finiteRow(s.mass, NF, 0)) &&
    (!s.replacing || (Number.isFinite(left) && left >= 0 && left <= 1 && finiteRow(s.replacing.old, NF, 0))) &&
    (!s.ex || (finiteRow(s.ex.c, NF, 0) && finiteRow(q, NF) && Number.isFinite(q.water) &&
      [q.rate, q.starve].every(n => Number.isFinite(n) && n >= 0)));
}

export class Planet {
  constructor(world, calls = biology) {
    this.lifeScale = LIFE.scale;
    this.world = world; this.land = world.land; this.t = 0; this.due = 0; this.turn = 0; this.next = SETTLE;
    this.told = {}; this.oxicStart = false; // told: the planet's news already told
    this.cover = COVER; this.near = survey(this.land);
    // Gross returns from dead cells over the last planet step, before
    // uptake by other cells. The window samples these without changing the pools.
    // Organic products released by living cells form patches without solid debris.
    this.excreted = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)]));
    this.dead = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)]));
    this.climate = new Climate('archean', 0); this.land.clim = this.climate.at; // what the climate does to each biome's warmth, pH and light
    this.pools(); this.processes(calls); this.ground();
  }

  pools() {
    this.inventory = new Inventories(reservoirs);
    this.reservoirs = {};
    this.core = [];
    const capacity = new Float64Array(NF).fill(1);
    for (const i of CLUMPED) capacity[i] = CLUMPS;
    this.water = Object.fromEntries(BIOMES.map(b => [b.id, new Pool(b.id, this.land.chem[b.id], { depth: DEPTH, capacity })]));
    for (const [id,r] of Object.entries(reservoirs)) {
      if (r.type === 'biomes') continue;
      const layer = r.depth === 'column';
      const pool = this.reservoirs[id] = layer ? this.water[id] : new Pool(id);
      if (r.type === 'pool') {
        this.core.push(pool);
        pool.depth = layer ? WATERS[id].depth : r.depth === 'airDepth' ? AIR : r.depth;
        pool.pH = r.pH === 'deepPH' ? ocean.deepPH : r.pH ?? BIOME[id]?.pH ?? 7;
        if (r.capacity) pool.capacity = CHEM.map(c => r.capacity[c.id] ?? 1);
      } else {
        pool.endless = true; // named finite stocks are handled by inventory
        pool.escape = r.escape;
      }
    }
    for (const id of ['air','sea','crust','mantle','space']) this[id] = this.reservoirs[id];
    const referenceDIC = this.carbonate(P0 / MIX(CO2));
    this.climate.carbon = k => this.water[k].c[CO2] / referenceDIC;
  }
  get crustMol() { return this.inventory.mol.crust ?? {}; }
  get waterMol() { return this.inventory.mol.water.h2o; }
  set waterMol(value) { this.inventory.mol.water.h2o = value; }
  processes(calls = biology) {
    this.bulk = install(this, calls);
    const { predictions } = this;
    this.bulk.ptc = true; // same fallback as the calibration ensemble
    if (predictions.length) this.bulk.predict = dx => {
      for (const { pool, predict } of predictions) predict(pool.c, dx, this.bulk.at.get(pool) * NF);
    };
    this.activityTolerance = 0.1; // ATP and growth refinement within an update
    this.bulk.refine = h => this.bulk.populations.some(life => life.refine(h, this.activityTolerance));
    // A rapidly changing atmosphere needs fresh source rates and climate,
    // even if the chemistry alone could refine the original trial.
    this.bulk.retryInterval = h => h > RAPID_STEP && h === this.sourceInterval &&
      rapidChange(this.air.c0[O2], this.air.c[O2]);
  }
  // Equilibrium DIC at a given atmospheric pressure. The water layers
  // themselves carry all dissolved carbon, so air holds gas only.
  carbonate(v) { return dissolvedCarbon(v) * this.air.scale(CO2) / DEEP_DEPTH; }
  // Distribute each annual flux to the marine habitats receiving it, by area.
  // The initial concentrations describe a transient, not a maintained state.
  // A new start (open) also finds its climate again once the water has
  // supplied its gases. A loaded save keeps the climate it was saved with.
  ground(open = true) {
    const ox = this.oxicStart, c = this.climate, from = this.land.from, x0 = new Float64Array(NF), s = this.sea.c;
    for (const [k,pool] of Object.entries(this.water)) {
      pool.liquid = 1;
      pool.c.set(from[k]);
    }
    this.inventory.reset(c.era, OCEAN_MOLES, WATER_MOLES);
    this.k = {};
    this.forcing();
    // A starting composition is a template, never a recurring source.
    for (const pool of this.core) if (pool !== this.air) {
      const { initialFrom } = reservoirs[pool.id];
      if (initialFrom) pool.c.set(from[initialFrom]);
      else pool.c.fill(0);
    }
    s[FE2] = ox ? 0 : IRON.start; s[SO4] = ox ? ocean.sulfateStart : 0;
    // The start fixes some gases. If not CO₂, the climate found it.
    const fixed = startingAir(c.era), searched = !Object.hasOwn(fixed, 'co2');
    for (const i of GASES) x0[i] = fixed[CHEM[i].id] ?? 0;
    const seaCarbon = () => {
      if (searched) x0[CO2] = c.gases.co2 / MIX(CO2);
      s[CO2] = this.carbonate(x0[CO2]);
      c.feel();
    };
    const dissolve = i => { s[i] = this.even(i) * (i === O2 ? this.sky(x0[i]).o2 : x0[i]); };
    seaCarbon();
    for (const i of GASES) if (i !== CO2) {
      // Limit initial trace gases by geological supply and atmospheric
      // lifetime, rather than outgassing a biome's abundance planet-wide.
      // Oxygen starts at none unless the start gives it.
      if (!Object.hasOwn(fixed, CHEM[i].id) && i !== O2) {
        x0[i] = s[i] / this.even(i);
        const source = ROCK_MOL_YR[CHEM[i].id];
        if (source && x0[i] > 0) {
          const loss = -this.sinks.reduce((sum, t) => sum + t.pace(i, x0), 0);
          if (loss > 0) x0[i] *= Math.min(1, perSecond(i, source) / loss);
        }
      }
      dissolve(i);
    }
    // If those gases warm the planet, find the starting climate with them.
    // Water then equilibrates again with the same air in the new climate.
    const air = Object.fromEntries(GASES.map(i => [CHEM[i].id, x0[i]]));
    if (searched) delete air.co2;
    if (open && c.reset(c.era, c.t0, air)) {
      seaCarbon();
      for (const i of GASES) if (i !== CO2) dissolve(i);
    }
    c.gases = shares(x0);
    // Older scenarios may specify ammonia-poor deep water separately.
    const ammonia = s[IX.nh3];
    this.air.c.set(x0);
    const override = pool => {
      const r = reservoirs[pool.id];
      for (const [id,v] of Object.entries({ ...r.initial, ...r[c.era] })) pool.c[IX[id]] = v;
    };
    // Start the column from one profile. Overrides can then differentiate
    // layers without replicating the original deep inventory.
    override(this.sea);
    for (const pool of this.core) if (pool !== this.sea) {
      if (LAYERS.includes(pool.id) && !reservoirs[pool.id].initialFrom) pool.c.set(s);
      override(pool);
    }
    // Initialise marine inorganic nutrients from the same scenario as
    // the deep water. The starting food in data/geology.json describes only the
    // finite contents of a swimming patch, in the units a cell can eat.
    // Convert it once to the same 10 amol units used for founder biomass.
    for (const [k, pool] of Object.entries(this.water)) if (WATERS[k].marine && !LAYERS.includes(k)) {
      for (const i of [IX.pho, IX.no2, IX.no3]) pool.c[i] = s[i];
      // For the oxic surface, partition this finite nitrogen supply
      // among reduced and oxidised forms in each habitat's proportions.
      const n = from[k], total = n[IX.nh3] + n[IX.no2] + n[IX.no3];
      pool.c[IX.nh3] = ammonia;
      if (ox && total > 0) for (const i of [IX.nh3, IX.no2, IX.no3]) pool.c[i] = ammonia * n[i] / total;
      for (const i of MADE) pool.c[i] = from[k][i] * this.stock;
    }
    this.partition();
    // Establish carbonate before pH, since pH affects other gas solubilities.
    for (const [k,pool] of Object.entries(this.water)) if (WATERS[k].marine && !WATERS[k].sky && !LAYERS.includes(k))
      pool.c[CO2] = s[CO2];
    for (const t of this.carbonTrades) if (t.k(CO2) > 0) t.a.c[CO2] = t.eq(CO2, this.air.c[CO2]);
    c.feel();
    // Start exposed marine gases at local equilibrium. NH₃ shares the
    // finite fixed nitrogen supply partitioned above.
    for (const [k, t] of this.trades) if (WATERS[k].marine && WATERS[k].sky && t.eq) {
      for (const i of GASES) if (i !== CO2 && i !== IX.nh3 && t.compounds.includes(i)) {
        t.a.c[i] = t.eq(i, this.air.c[i]);
      }
    }
    this.updateSources(0);
  }
  // Store the fractional expansion between accepted solves. The next
  // interval can have a different length, especially after a retry.
  partition(flush = false) {
    let changed = false;
    for (const [k,pool] of Object.entries(this.water)) {
      const at = this.climate.at[k];
      at.thaw = flush ? Math.max(0, at.liquid / pool.liquid - 1) : 0;
      if (pool.liquid === at.liquid) continue;
      pool.partition(at.liquid);
      changed = true;
    }
    if (changed) this.climate.feel(); // pH follows the new dissolved carbon
  }
  // The sea's surface, in °C, as warm as the planet on average, but never below where sea water freezes; its pH, as the air's CO2 has
  // it (climate.js); and how much of gas i it holds for each unit of it in the air
  warmth() { return Math.max(-1.8, this.climate.Tm - 273.15); }
  acidity() { return this.sea.pH + this.climate.at.sea.dpH; }
  even(i) { return solubility(i, this.warmth()) * ions(i, this.acidity()); }
  // Volume-weighted inventory per unit water below the mixed layer.
  columnMean(i) { return LAYERS.reduce((n,k) => n + this.water[k].amount(i), 0) / DEEP_DEPTH; }
  // The sea's iron, as oxygen it could burn, of the air's concentration
  get red() { return this.columnMean(FE2) * DEEP_DEPTH / (4 * AIR); }
  // Oxygen inventory in PAL, including ozone. The atmosphere equilibrates
  // during every trial, including retries and finite differences. All water
  // and air reactions at that trial share one transmitted UV calculation.
  oxygen() { return this.air.c[O2] / TODAY; }
  #sky;
  sky(total = this.air.c[O2]) {
    const incident = this.k.incidentUV;
    if (this.#sky?.total !== total || this.#sky.incident !== incident)
      this.#sky = photochemistry(total, incident);
    return this.#sky;
  }
  // The player's kind, once it has a home biome to live in out of sight
  kin() { const s = this.world.species.find(q => q.kin); return s && s.home && s.home.k in BIOME ? s : null; }
  // Who lives in a biome, all of it, out of sight: what the window shows is only a sample of it
  living(k, snapshot = true) {
    const list = this.world.life.get(k)?.list ?? [], kin = this.kin();
    if (kin && kin.home.k === k) return list.concat(kin);
    // Evolution may append a branch during iteration. Solver trials only
    // read the roster and can reuse the existing array.
    return snapshot ? list.slice() : list;
  }
  // Every species whose exchange counts
  everyone() { return [...this.world.life.keys()].flatMap(k => this.living(k)); }
  // The genome can change before the machinery it encodes is built.
  // Track the old cohort per cell so a split preserves its composition.
  transition(s, parent) {
    if (!s.mass || !s.pop) return;
    s.parentRecord = null;
    s.replacing = { from: parent, left: 1, old: Array.from(s.mass, v => v / s.pop) };
    this.stepLimit = TRANSITION_STEP;
    s.ex = null;
  }
  // Work out again what a species does to its water, once each step (or when its genome changes). Returns whether it did.
  // The plan depends on its genome and the conditions at its home: heat, acidity, light and the oxygen it must guard
  // against. Food enters only through uptake, which every chemistry trial recomputes.
  freshen(s) {
    const e = s.ex, at = this.world.expect(s.home.x, s.home.y);
    // Measure the same water the solver will debit, including aggregated food.
    const home = this.water[s.home.k];
    for (let i = 0; i < NF; i++) at.c[i] = home.amount(i) / home.wetDepth;
    // The water enters a settled plan on every trial. The plan itself depends on the machinery and on the light, heat,
    // acidity and, for cells that oxygen harms, the oxygen that set its complexes' top rates. Refit it when one of
    // those has changed enough to matter to an enzyme.
    if (e?.at && e.g === s.g && e.recipe === s.replacing?.recipe && Math.abs(e.at.T - at.T) < 0.5 &&
        Math.abs(e.at.pH - at.pH) < 0.05 && Math.abs(e.at.light - at.light) <= 0.02 * e.at.light + 1e-12 &&
        (!e.ph.sensesOxygen || Math.abs(at.c[IX.o2] - e.c[IX.o2]) < 1e-12 + 0.2 * e.c[IX.o2])) return false;
    if (e && e.g !== s.g) this.transition(s, e.active || e.g);
    const r = s.replacing, active = r?.from || s.g;
    // Changing the water reprices reactions, but the machinery being
    // measured still belongs to the same genome.
    const ph = e?.active === active ? e.ph : s.ph?.g === active ? s.ph : express(active);
    // A mixed cohort must still support the parent until the switch.
    if (r && !r.recipe) {
      // Older saves stored the incoming composition directly. Finish that
      // cohort at its booked composition rather than rewriting paid mass.
      r.recipe = r.body ? { body: r.body, copyATP: r.copyATP } : biomass(ph, express(s.g));
    }
    const q = feedingExchange(ph, at, r?.recipe);
    s.ex = { g: s.g, active, recipe: r?.recipe, c: Float64Array.from(at.c), at: { T: at.T, pH: at.pH, light: at.light }, ph, q, meets: new WeakMap() };
    if (!s.mass) this.found(s);
    return true;
  }
  // Translate a local population into the number of cells it represents.
  // Once the water has paid for them, repricing those cells would change
  // the amount returned at death. Set the conversion before founding.
  #scale;
  #funded = false;
  get lifeScale() { return this.#scale; }
  set lifeScale(value) {
    if (!(Number.isFinite(value) && value / TURNOVER > 0)) throw RangeError('Invalid biological scale');
    if (this.#funded && value !== this.#scale) throw Error('Set biological scale before funding cells');
    this.#scale = value;
  }
  get biologyMultiplier() { return this.lifeScale / REFERENCE_SCALE; }
  get stock() { return REFERENCE_STOCK * this.biologyMultiplier; }
  get squaresPerFlux() { return this.world.F[0].length / this.lifeScale; }
  get squaresPerPopulation() { return this.world.F[0].length / this.stock; }
  // A census is a density per swimming window. Multiply it by the
  // represented volume in mixed-layer units for an absolute inventory.
  volume(k) { return this.cover[k] * this.water[k].depth; }
  // Vents have hard substrate only on the outlines of rocks and chimneys.
  // Keep the full water volume for concentration and mass conversions.
  #sites = {};
  sites(k) {
    const squares = this.world.F[0].length;
    if (!BIOME[k].vent) return squares;
    const [, , width, height] = this.world.window(), area = width * height;
    return this.#sites[k] ??= this.land.ventSites(BIOME[k], area, Math.sqrt(area / squares));
  }
  // Mean active cell-seconds represented by one geological second.
  // Integrate reproduction, maintenance, lysis and metabolism over the
  // same time. One second of activity always moves the same mass.
  get turnover() { return TURNOVER; }
  // A species' mass: all its cells in a window full of its biome, as what they would come apart into, in the units of an exchange
  // (cell.js). It is only ever what they took from their water to build themselves (found, births), less what their dead gave back
  // (Life), so nothing comes or goes but by chemistry.
  // Only funded cells can metabolise, compete or die.
  found(s) {
    const requested = s.pop;
    s.mass = new Float64Array(NF);
    s.pop = 0;
    this.recruit(s, requested);
  }
  // Pay for a new colony before testing it against competitors and
  // phages. A producer can assemble the missing material even when no
  // intact food is present. A colony carried by a current is paid for.
  fundFounder(s, elapsed) {
    const requested = s.mass ? 0 : s.pop;
    this.freshen(s);
    if (s.pop < requested) this.establish(s, requested, elapsed);
    // A new colony can change the diet and atmosphere together. Give
    // it the first quarter to establish before reassessing competition.
    // Preserve a shorter pending transition or retry.
    if (this.t && s.pop > 0) this.stepLimit ??= RAPID_STEP;
  }
  recruit(s, requested) {
    const p = this.water[s.home.k], n = this.squaresPerPopulation, b = s.ex.q.body;
    let count = requested;
    for (let i = 0; i < NF; i++) if (b[i] > 0) count = Math.min(count, p.amount(i) / p.depth * n * HOLDS[i] / b[i]);
    if (!(count > 0)) return;
    moveBiomass(this, s, n, count);
    this.#funded = true;
    // Recruits are already funded at the incoming composition.
    if (s.replacing && count) s.replacing.left *= s.pop / (s.pop + count);
    s.pop += count;
  }
  // New residents may be producers. Build their missing bodies by the
  // same measured metabolism as ordinary offspring. Re-evaluate after
  // taking intact material first. The budget already deducts the body,
  // so add the net exchange to water and the one body to standing stock.
  establish(s, requested, elapsed = Math.min(this.t, SETTLE)) {
    const want = requested - s.pop;
    if (!(want > 0)) return;
    const k = s.home.k, pool = this.water[k], n = this.squaresPerPopulation;
    const budget = new CellBudget(s.ex.q);
    const available = pool.c.map((v,i) => pool.amount(i) / pool.wetDepth);
    const wet = n * pool.liquid;
    budget.evaluate(s.ex.c, available);
    if (!(budget.rate > 0 && Number.isFinite(budget.rate))) return;
    const mol = this.volume(k) * globalMol / n;
    // Limit the cell-time available for assembly even for an arbitrarily
    // slow producer. A newcomer gets at most the gap between arrivals.
    let seconds = want * Math.min(1 / budget.rate, elapsed * this.turnover);
    for (let i = 0; i < NF; i++) if (budget.net[i] < 0)
      seconds = Math.min(seconds, available[i] * HOLDS[i] * wet / -budget.net[i]);
    if (budget.water < 0) seconds = Math.min(seconds, this.waterMol / (-budget.water * mol));
    if (!(seconds > 0 && Number.isFinite(seconds))) return;
    // Do not spend the last maintenance substrate on adding cells that
    // will starve immediately. Stop when the population can just subsist.
    const end = new CellBudget(s.ex.q);
    function supported(t) {
      const after = available.map((v, i) => Math.max(0, v + t * budget.net[i] / (wet * HOLDS[i])));
      end.evaluate(s.ex.c, after);
      return !end.starve;
    }
    if (!supported(seconds)) {
      let low = 0, high = seconds;
      for (let j = 0; j < 24; j++) {
        const t = (low + high) / 2;
        if (supported(t)) low = t; else high = t;
      }
      seconds = low;
      if (!seconds) return;
    }
    const count = seconds * budget.rate;
    moveBiomass(this, s, n, count, budget, seconds);
    this.#funded = true;
    s.pop += count;
  }
  // Saves using an earlier stock-to-throughput ratio must return
  // their actual inventory before founding the saved populations anew.
  restoreBiomass(savedTurnover) {
    const old = this.savedStock ?? (this.savedScale ?? this.lifeScale) / savedTurnover;
    if (Math.abs(old - this.stock) <= 2 * Number.EPSILON * this.stock) {
      this.#funded = this.everyone().some(s => s.mass);
      return;
    }
    const n = this.world.F[0].length / old;
    for (const s of this.everyone()) if (s.mass) {
      moveBiomass(this, s, n);
      s.mass = null;
    }
  }
  // Counts and biomass are densities per representative patch. Moving
  // a fraction of a population preserves the totals across both volumes.
  movePopulation(a, b, f) {
    const ratio = this.volume(a.home.k) / this.volume(b.home.k);
    if (!(ratio > 0 && Number.isFinite(ratio) && f >= 0 && f <= 1) || a === b)
      throw RangeError('Invalid population transfer');
    b.pop = (b.pop || 0) + a.pop * f * ratio;
    a.pop *= 1 - f;
    if (a.mass) {
      b.mass ||= new Float64Array(NF);
      for (let i = 0; i < NF; i++) {
        b.mass[i] += a.mass[i] * f * ratio;
        a.mass[i] *= 1 - f;
      }
    }
  }
  part(a, b, f) {
    this.movePopulation(a, b, f);
    if (a.mass) this.transition(b, a.replacing?.from || a.g);
  }
  // A species gone from its biome: its last cells die, and come apart into its water as all the dead do (Life)
  lose(s) {
    const p = this.water[s.home.k], n = this.squaresPerPopulation;
    if (s.mass && p) {
      this.recordDebris(s.home.k, s.mass, 1);
      moveBiomass(this, s, n);
    }
    s.mass = null; s.pop = 0;
  }
  // Estimate the resident community in its starting water without
  // advancing the planet. The first forecast lets phages find likely
  // hosts, rather than drawing only against the small founder inocula.
  // The second includes that feedback. Pay for the standing bodies
  // once, without booking hypothetical generations of turnover.
  foundCommunity(k, l) {
    this.world.life.set(k, l);
    if (this.world.preview) return;
    for (const s of l.list) this.fundFounder(s, STEP);
    // Introducing phages changes competition, but the water and cell
    // budgets are the same for both forecasts.
    const life = this.lives[k], active = hostsIn(life);
    const forecast = deferred => {
      this.#compete(k, l, active, STEP, deferred);
      const hosts = [];
      for (const { s, rate, starve } of active) if (!s.kin) {
        const { pop } = life.census(s, rate, starve, STEP);
        hosts.push({ s, pop, ex: s.ex });
      }
      return hosts;
    };
    const r = Rng(this.world.seed + '/phages/' + k + '/founders'), hosts = forecast([]);
    // Each arrival covers a previously uncovered host. Give each such
    // niche a chance to establish, including rare competitors.
    for (let i = 0; i < hosts.length; i++) if (!coloniseViruses(r, l, k, hosts)) break;
    const residents = forecast();
    // Return excess material before any lineage draws on it. Founders
    // have a single, known composition and no outstanding replacement.
    for (const { s, pop } of residents) if (pop < s.pop) {
      moveBiomass(this, s, this.squaresPerPopulation, pop ? pop - s.pop : null);
      s.pop = pop;
    }
    for (const { s, pop } of residents) if (pop > s.pop) this.establish(s, pop, STEP);
  }
  // A new biome tests hundreds of genomes. Yield between species, and
  // publish the community only if the player has not arrived there first.
  *settle(first) {
    const w = this.world, k = first ?? BIOMES.map(b => b.id).find(id => !w.life.has(id) && this.near[id]);
    if (k) {
      const l = yield* w.founders(k, this.near[k]);
      if (!w.life.has(k)) {
        yield* w.adapt(l);
        if (!w.life.has(k)) this.foundCommunity(k, l);
      }
    }
    // A new game's background founders must match the opening worker.
    // Dispersal draws from the live swimming RNG and starts on the usual
    // settlement schedule, after the opening has been committed.
    if (first) return;
    for (const [id, biome] of w.life) {
      const visible = this.inView(id);
      if (biome.list.some(s => s.pop >= this.lives[id].oneCell)) {
        if (this.near[id] && WATERS[id].exchangesPerYear) {
          // Plankton arrive with currents even in densely populated water.
          // The destination must support their metabolism to keep them.
          const used = plankton(id) ? 0 : biome.list.reduce((n, s) => n + s.pop * feedingSquares(s.ex?.ph), 0);
          const sites = this.sites(id);
          if (w.disperse(id, biome, sites - used, sites)) yield;
        }
        continue;
      }
      // A lineage may still have individual survivors in the local patch.
      if (visible && w.cells.some(c => biome.list.includes(c.sp))) continue;
      if (biome.did.size) w.learn(biome);
      for (const s of biome.list) this.lose(s);
      biome.list.length = 0;
      w.newcomer(id, biome, visible);
      yield;
    }
  }
  work(ms) {
    if (this.pendingStep) return; // keep assays fixed until the solve commits
    const end = performance.now() + ms;
    if (!this.settling && this.t >= this.next) {
      this.next = this.t + SETTLE;
      this.settling = this.settle();
    }
    while (this.settling) {
      if (this.settling.next().done) this.settling = null;
      if (performance.now() >= end) return;
    }
    const l = this.everyone();
    for (let n = 0; n < l.length && performance.now() < end; n++) {
      this.turn = (this.turn + 1) % l.length;
      this.freshen(l[this.turn]);
    }
  }

  // The water budget already includes these returns. Record the gross
  // release before uptake so the swimming window can sample fresh debris.
  recordDebris(k, mass, count) {
    const per = count / this.squaresPerPopulation;
    for (const i of MADE) this.dead[k][i] += mass[i] * per / HOLDS[i];
  }
  // Hold inventories fixed for the solve. Even at full oxygen, weathering
  // and river export together can consume at most the starting inventory.
  updateSources(h) {
    // Freeze these forcings for the planetary step, outside the nonlinear solve.
    this.sourceInterval = h;
    const c = this.climate;
    const values = { ...this.k, ageMa: c.ago(this.t), temperature: c.Tm, ice: c.ice,
      o2: this.air.c[O2], co2: this.air.c[CO2], sulfate: this.columnMean(SO4) };
    for (const r of this.sourceRates) {
      values.ventActivity = r.vent ? this.k.sea : 1;
      for (const [k,account] of r.inputs) values[k] = account.mol;
      r.value = r.definition.factor(values);
      const from = r.definition.source;
      if (from?.reference) r.value *= this.inventory.accounts[from.stock].mol / from.reference;
      if (r.value < 0) throw Error('Negative source factor: ' + r.definition.id);
    }
    this.inventory.prepare(h);
  }
  // Fluxes in the geology table share a single reference submarine
  // fraction, so the same geological date has the same vent activity.
  forcing() {
    const age = this.climate.ago(this.t), land = LAND(age);
    this.k.incidentUV = incidentUV(age);
    this.k.sea = (1 - land) / (1 - LAND(GEO.hadean));
    // Subaerial volcanism is our proxy for emergence [@Liebmann2022].
    // Only ice-free land weathers silicate and supplies dissolved phosphorus and detrital clay.
    this.k.exposedLand = land / (LAND(0) || 1) * (1 - this.climate.ice);
  }
  advanceSources(h) {
    this.t += h;
    this.forcing();
    this.updateSources(h);
  }
  prepareStep(h) {
    this.advanceSources(h);
    this.deaths(h);
  }
  get firstInterval() { return this.t < STEP; }
  // Reassess plankton competition and inherited oxygen after the
  // opening nutrient pulse has mixed with one deep-ocean volume.
  // Holding the same assays for 500 kyr can miss the food transition.
  openingStep() {
    const h = this.t === 0 && this.world.life.size && (this.air.c[O2] >= TRACE_OXYGEN || [...this.world.life.keys()].some(plankton))
      ? Math.min(STEP, DEEP_DEPTH * RENEWAL) : STEP;
    return this.adaptiveStep(h);
  }
  // Shorten the *whole* update after a genome change. Subdividing only
  // the chemistry would keep using inherited machinery until births().
  adaptiveStep(remaining) {
    // Inherited oxygen can turn over during the opening pulse. Start
    // on the rapid clock instead of discarding a long first trial.
    const initial = this.firstInterval && this.air.c[O2] >= TRACE_OXYGEN;
    return Math.min(remaining, this.stepLimit ?? (initial ? RAPID_STEP : STEP));
  }
  // Run on the worker's disposable copy of a new world. Only the stiff
  // first solve is speculative. The live game commits its fluxes, climate
  // and births at the usual time, against the live species objects.
  solveOpening() {
    if (this.settling) this.work(Infinity);
    const h = this.openingStep();
    this.prepareStep(h);
    const initial = this.bulk.order.map(p => p.c.slice());
    this.bulk.step(h);
    if (this.bulk.skipped) throw Error('Incomplete opening chemistry');
    return { ...this.solution(), seed: this.world.seed, modName, lifeScale: this.lifeScale, initial, inventory: structuredClone(this.inventory.mol) };
  }
  solution() {
    return {
      // The worker solves one whole request, possibly in many substeps.
      // A shorter solve can balance perfectly and still be the wrong one.
      h: this.bulk.lastH, end: this.t,
      pools: this.bulk.order.map(p => p.c),
      moved: this.flows.map(f => f.moved), ran: this.burns.map(r => r.ran),
      life: Object.values(this.lives).map(l => l.opening()),
    };
  }
  matchesOpening(result) {
    const lives = Object.values(this.lives);
    // Changed water or populations must be solved afresh. Check everything
    // before writing to any pool or accepting any population change.
    if (this.t !== 0 || result.end !== result.h || result.lifeScale !== this.lifeScale ||
        result.h !== this.openingStep() || this.world.seed !== result.seed || result.modName !== modName) return false;
    if (!result.inventory || Object.values(this.inventory.accounts).some(a =>
      result.inventory[a.id]?.[a.key] !== a.mol)) return false;
    if (!this.bulk.order.every((p, i) => p.c.every((v, j) => v === result.initial?.[i]?.[j]))) return false;
    return lives.every((l, i) => l.matches(result.life?.[i]));
  }
  #acceptSolution(result) {
    const lives = Object.values(this.lives);
    // Validate the entire proposal before installing even the first pool.
    if (result.end !== this.t || result.h !== this.sourceInterval ||
        result.pools?.length !== this.bulk.order.length ||
        !this.bulk.order.every((_, i) => finiteRow(result.pools[i], NF, 0)) ||
        result.moved?.length !== this.flows.length ||
        !this.flows.every((f, i) => f.moved ? finiteRow(result.moved[i], f.moved.length) : result.moved[i] == null) ||
        !finiteRow(result.ran, this.burns.length, 0) || result.life?.length !== lives.length ||
        !lives.every((life, i) => Number.isFinite(result.life[i]?.water) && life.matches(result.life[i])))
      throw RangeError('Invalid worker proposal');
    this.bulk.order.forEach((p, i) => p.c.set(result.pools[i]));
    lives.forEach((l, i) => l.acceptOpening(result.life[i]));
    this.flows.forEach((f, i) => f.moved?.set(result.moved[i]));
    this.burns.forEach((r, i) => { r.ran = result.ran[i]; });
  }
  // A browser can spend several frames in a single implicit solve. Send
  // only the fixed inputs to that solve, never the local cells or genomes.
  // Keep the elapsed time, phage densities and inventories uncommitted so
  // saving or leaving the game mid-step cannot spend them twice.
  requestStep(phages, h) {
    const species = this.everyone().map(s => ({ s, ex: s.ex, g: s.g, pop: s.pop, mass: s.mass }));
    const { era, t0, T, gases, at, sun } = this.climate;
    const request = this.solver.solve({
      h, t: this.t, lifeScale: this.lifeScale,
      climate: { era, t0, T, gases, at, sun }, inventory: this.inventory.mol,
      pools: this.bulk.order.map(pool => pool.c),
      life: Object.keys(this.lives).map(k => [k, this.living(k).map(s => ({
        pop: s.pop, mass: s.mass, capacity: s.capacity, dying: s.dying, aggregation: s.aggregation,
        replacing: s.replacing && { old: s.replacing.old, left: s.replacing.left },
        ex: s.ex && { q: s.ex.q, c: s.ex.c },
      }))]),
    });
    const pending = this.pendingStep = { species, phages, h };
    const finish = result => {
      if (this.pendingStep !== pending) return;
      if (result) pending.result = result;
      else {
        this.solver = this.pendingStep = null;
        this.catchup = 0; // worker unavailable, repay the backlog in ordinary steps
      }
    };
    request.then(finish, () => finish(null));
  }
  #checkRequest(input) {
    const { h, t, climate: c, pools, life } = input, keys = Object.keys(this.lives);
    if (!(h > 0 && Number.isFinite(t) && Number.isFinite(t + h) && t + h > t) ||
        !(input.lifeScale > 0 && Number.isFinite(input.lifeScale)) ||
        !finiteRow(c?.T, this.climate.T.length) || !Number.isFinite(GEO[c.era]) ||
        !Number.isFinite(c.t0) || !GASES.every(i => c.gases?.[CHEM[i].id] >= 0 && Number.isFinite(c.gases[CHEM[i].id])) ||
        !(c.sun > 0 && Number.isFinite(c.sun)) ||
        pools?.length !== this.bulk.order.length || !this.bulk.order.every((_, i) => finiteRow(pools[i], NF, 0)) ||
        life?.length !== keys.length)
      throw RangeError('Invalid worker request');
    for (const k in this.water) {
      const at = c.at?.[k];
      if (!(at?.liquid > 0 && at.liquid <= 1) ||
          ![at.liquid, at.dT, at.dpH, at.air, at.light, at.sun, at.ice, at.thaw].every(Number.isFinite))
        throw RangeError('Invalid worker climate in ' + k);
    }
    for (const [i, k] of keys.entries()) {
      const row = life[i];
      if (row?.[0] !== k || !Array.isArray(row[1])) throw RangeError('Invalid worker roster in ' + k);
      for (const s of row[1]) {
        if (!workerPopulation(s)) throw RangeError('Invalid worker population in ' + k);
        if (s.ex) s.ex.q = CellBudget.read(s.ex.q);
      }
    }
  }
  // Worker only. Keep the solver and its matrix storage across requests.
  solveStep(input) {
    this.#checkRequest(input);
    this.inventory.restoreSnapshot(input.inventory);
    const { h, climate: c } = input;
    // A rejected solve can be followed by a retry from the same start.
    if (this.t !== input.t) this.bulk.forgetPrediction();
    this.t = input.t; this.lifeScale = input.lifeScale;
    // The snapshot already supplies the era, reservoirs and funded populations.
    this.climate.era = c.era; this.climate.t0 = c.t0; this.climate.T.set(c.T); this.climate.gases = { ...c.gases }; this.climate.sun = c.sun;
    for (const k in this.water) {
      Object.assign(this.climate.at[k], c.at[k]);
      this.water[k].liquid = c.at[k].liquid; // worker receives concentrations already partitioned
    }
    this.bulk.order.forEach((pool, i) => pool.c.set(input.pools[i]));
    for (const [k, list] of input.life) {
      this.world.life.set(k, { list });
      this.lives[k].record(null, 0, false);
    }
    this.advanceSources(h);
    this.bulk.step(h);
    if (this.bulk.skipped) {
      this.bulk.skipped = 0;
      this.bulk.h = undefined;
      return { incomplete: true };
    }
    return this.solution();
  }
  async waitForOpening(chemistry) {
    this.waiting = true;
    try { this.opening = await chemistry; }
    catch { this.opening = null; }
    this.catchup = 0;
    this.waiting = false;
  }
  // Check the candidate atmosphere before committing any external fluxes,
  // populations or elapsed time. Rejected trials leave the same inputs for
  // the next solve. advanceSources prepares fresh rates and stock limits.
  acceptTrial(h, chemistrySteps, result) {
    if (!(h > 0 && Number.isFinite(h) && Number.isSafeInteger(chemistrySteps) && chemistrySteps > 0))
      throw RangeError('Invalid chemistry interval');
    // A rapid oxygen change also alters carbon turnover and the climate.
    // Give it the same time resolution even on the very first interval.
    const start = this.t, canRetry = h > RAPID_STEP;
    const oxygenBefore = this.air.c[O2];
    if (result?.incomplete) return false;
    // Both local and worker proposals must close against the live inputs.
    const before = this.bulk.checkpoint();
    try {
      this.advanceSources(h);
      if (result) this.#acceptSolution(result);
      else {
        // Optional chemistry-only convergence checks inside this shared step.
        this.bulk.step(h / chemistrySteps);
        for (let i = 1; i < chemistrySteps && !this.bulk.skipped; i++) this.bulk.step(h / chemistrySteps, true);
      }
      const oxygenAfter = this.air.c[O2];
      if (this.bulk.skipped || (canRetry && rapidChange(oxygenBefore, oxygenAfter))) {
        this.undoTrial(start);
        return false;
      }
      this.inventory.settle(this.waterChange(), () => this.bulk.verify(this, before));
    } catch (error) {
      this.undoTrial(start);
      throw error;
    }
    return true;
  }
  undoTrial(start) {
    this.bulk.skipped = 0;
    this.t = start;
    this.bulk.discard();
    this.forcing();
  }
  step(dt, chemistrySteps = 1, accepted) {
    this.due += dt;
    while (this.advance(dt, chemistrySteps, accepted)) dt = 0;
  }
  // Return true if the same interval needs another trial or substep.
  advance(dt, chemistrySteps, accepted) {
    // The worker can pause between substeps while the window keeps swimming.
    const remaining = this.stepLeft || STEP;
    if (this.waiting || this.due < remaining) return;
    const opening = this.t === 0;
    if (opening && this.settling) {
      this.work(3);
      if (this.settling) return;
    }
    let pending = this.pendingStep;
    if (!pending && this.stepLimit === TRANSITION_STEP) {
      // A division may land just before the next frame's assay budget.
      for (const s of this.everyone()) if (s.replacing && !s.ex) this.freshen(s);
    }
    let h = pending?.h ?? (opening ? this.openingStep() : this.adaptiveStep(remaining));
    const phages = pending?.phages ?? [];
    if (pending) {
      if (!pending.result) return;
      this.pendingStep = null;
      // Swimming into a new habitat or dividing can change the roster
      // during a solve. Discard that result and retry the same interval.
      const now = this.everyone();
      if (pending.invalid || now.length !== pending.species.length || pending.species.some(
        ({ s, ex, g, pop, mass }, i) => now[i] !== s || ex !== s.ex || g !== s.g || pop !== s.pop || mass !== s.mass)) return;
    } else {
      // Repay a synchronous backlog in ordinary intervals spaced across frames.
      if (!this.solver && !this.opening && !this.stepLeft && this.catchup > 0 && (this.catchup -= dt) > 0) return;
      // Competition runs at the same pace on any step (claim), so it sets
      // no step length of its own.
      this.deaths(h, phages);
      // Validate the speculative first step before advancing time. If the
      // player changed its inputs, re-solve on the regular worker too.
      const result = this.opening;
      this.opening = null;
      if (result && this.matchesOpening(result)) pending = { result };
      else if (this.solver) return this.requestStep(phages, h);
    }
    const oxygenBefore = this.air.c[O2];
    const transition = h === TRANSITION_STEP && remaining === STEP && this.everyone().some(s => s.replacing);
    if (!this.acceptTrial(h, chemistrySteps, pending?.result)) {
      // Only a failed chemistry solve can need less than a quarter.
      this.stepLimit = h > RAPID_STEP ? RAPID_STEP : h / 4;
      if (this.t + this.stepLimit === this.t || remaining - this.stepLimit === remaining)
        throw Error('Incomplete chemistry at the smallest representable interval');
      return true;
    }
    // A speculative solve must never clear the previous patch samples.
    if (!this.carryReleases) this.clearReleases();
    for (const [v, pop] of phages) v.pop = pop;
    this.due -= h;
    this.stepLeft = remaining - h;
    this.catchup = !this.stepLeft && this.due >= STEP ? 0.1 : null;
    const into = this.into = new Float64Array(NF), c = this.climate; let rust = 0;
    for (const [, t] of this.trades) for (const i of GASES) into[i] -= t.moved[i] * t.share / h; // what the biomes gave the air, each second
    for (const [r, a] of this.rusting) rust += a * r.depth * r.ran;
    if (this.seaRust) rust += this.seaRust.depth * this.seaRust.ran;
    this.rusted = rust / HOLDS[O2] / h; // what rusting burnt, as oxygen each second
    this.births();
    this.carbon(h);
    if (transition) {
      // The first census still uses the parent. Its slope does not
      // predict the new metabolism, so use only the observed change.
      this.stepLimit = rapidChange(oxygenBefore, this.air.c[O2]) ? RAPID_STEP : undefined;
    } else if (!this.stepLeft) {
      // Use the last accepted oxygen slope to choose the next step size.
      // Only the time grid changes. Never extrapolate the actual stock.
      const oxygen = this.air.c[O2];
      const projected = oxygen + (oxygen - oxygenBefore) * (STEP / h);
      this.stepLimit = h <= RAPID_STEP && rapidChange(oxygen, projected) ? RAPID_STEP : undefined;
    } else if (this.stepLimit) {
      this.stepLimit = Math.min(2 * h, RAPID_STEP);
    }
    const k = this.chill || (this.chill = { edge: 90, ice: 0 });
    k.edge = Math.min(k.edge, c.edge); k.ice = Math.max(k.ice, c.ice); // the coldest it got since the last news, so that a brief ice age is told of
    // Releases accumulate until the window samples them or the batch ends.
    this.carryReleases = !!this.stepLeft;
    // The next substep overwrites the transfer ledger. Let a live
    // observer sample each accepted transfer exactly once.
    accepted?.(h);
    // The initial nutrient pulse resolves deep mixing before the first
    // regular interval. Later substeps and retries do not cause refits.
    if (this.stepLeft && opening) for (const s of this.everyone()) this.freshen(s);
    if (this.stepLeft) return true;
    // One opportunity per completed planetary interval. A smaller
    // chemistry step, rejected trial or worker retry cannot create strains.
    for (const [k, l] of this.world.life) disperseViruses(this.world, this.t, k, l);
  }
  // The accepted solve already includes volcanic input and weathering.
  // Settle climate once with the resulting atmospheric composition.
  carbon() {
    this.climate.settle(this.t, shares(this.air.c));
    this.partition(true);
    this.forcing(); // report exposed land with the new ice cover, including just before a save
  }
  // Who dies out of sight, in the step to come, in every biome, by the window's own rules: cells as their viruses burst them, as they
  // starve, and as they die where they cannot live at all (exchange's died); and loose viruses as they break up in the biome's water,
  // as they do in sight (virus.js decay). A virus gets into a cell as often as the cell sweeps into one that fits it (sweeps, grip),
  // patchy as they are (PATCHY), and the cell bursts into as many as it would make (burst). So a virus holds the species it fits where
  // it only just keeps up with it, at m / (beta (b - 1)) cells to a window full, whatever the species eats: of several that fit it, the
  // one that holds it lowest, the rest dying out; and a species that none hold, or that has not yet grown so many, grows until its food
  // runs short: the kill-the-winner balance of the sea [@Thingstad2000]. A biome is countless patches, each booming and crashing out of
  // step with the rest, which average out over it to that balance, as Lotka-Volterra cycles do: so once a species has grown so many, it
  // and its virus come to it as fast as they can, the virus as numerous as kills it as fast as it is born.
  // Virus exposure uses the conditions at the start of this step.
  // A single strain can encounter several host lineages. Equilibrium
  // densities are still estimated per host, while an outbreak without
  // a replenishing host uses all its susceptible lineages together.
  // This approximation ignores competition between simultaneous
  // outbreaks for the same host and changes in food during infection.
  // Starvation follows the ATP balance of each chemistry substep. Store only the
  // virus contribution in s.dying to avoid counting starvation twice.
  deaths(h, deferred) {
    for (const [k, l] of this.world.life) this.#compete(k, l, hostsIn(this.lives[k]), h, deferred);
  }
  #compete(k, l, active, h, deferred) {
    const w = this.world, [, , W, H] = w.window(), area = W * H;
    const duration = h * this.turnover, site = this.near[k];
    const at = site ? w.climate(site.x, site.y, null) : active[0]?.s.ex.at;
    if (!at) return;
    // In shared water the initial collision loss scales as (Σ N)² / V.
    // Use the mean volume occupied by a randomly chosen cell's lineage.
    // Then Σ N² / patch equals that loss, while the individual censuses
    // remain independent and a rare lineage can still establish.
    const volume = plankton(k) ? w.F[0].length * M3_PER_SQUARE : 0;
    const total = volume ? active.reduce((n, { s }) => n + s.pop, 0) : 0;
    const patch = total ? volume * active.reduce((sum, { s }) => sum + (s.pop / total) ** 2, 0) : 0;
    // Keep each strain's susceptible hosts and equilibrium together.
    const washout = WATERS[k].exchangesPerYear * 1e6 * GEO.myr / this.turnover;
    const strains = l.strains.map(virus => ({
      virus, hosts: [], target: 0,
      fade: decay(virus.p, at.T, at.pH, at.light, BIOME[k].silt, this.climate.reach(at.light), this.sky().uv) / LASTS + washout,
    }));
    const claims = [];
    for (const { s, rate, starve } of active) {
      const e = s.ex, fits = [];
      let limiting, n = Infinity;
      for (const strain of strains) {
        const { virus, fade } = strain;
        if (!virus.pop) continue;
        let m = e.meets.get(virus);
        if (!m) e.meets.set(virus, (m = meeting(virus.p, s, e, area, volume)));
        if (!m.beta) continue;
        // Cache only the well-fed maximum. The ATP budget changes with the water.
        const b = poweredBurst(virus.p, e.scratch, m.b, e.ph);
        const copying = rate > 0 ? b : poweredBurst(virus.p, e.scratch, m.b, e.ph, true);
        const match = { strain, beta: m.beta, b, copying };
        fits.push(match);
        const threshold = b > 1 ? fade / (m.beta * (b - 1)) : Infinity;
        if (threshold < n) { limiting = match; n = threshold; }
      }
      // Only surviving offspring claim space. A phage can hold n hosts
      // only if the hosts also replace their aggregation losses.
      const net = rate - starve;
      const potential = s.pop * (1 + claim(Math.max(0, net), h, this.turnover));
      s.aggregation = patch ? aggregation(e.at?.T ?? at.T) / patch : 0;
      const growth = limiting ? net - n * s.aggregation : 0;
      const fraction = growth > 0 ? n / potential : Infinity;
      claims.push({ s, growth, fits, limiting, n, potential, fraction });
    }
    // Reserve attachment space for phage-limited hosts first. Each
    // remaining host gets a share proportional to its potential.
    let remaining = this.sites(k), share;
    if (!volume) {
      let demand = 0;
      claims.sort((a, b) => a.fraction - b.fraction);
      for (let i = claims.length - 1; i >= 0; i--) {
        const c = claims[i];
        c.unit = feedingSquares(c.s.ex.ph);
        demand += c.unit * c.potential;
        c.demand = demand;
      }
    }
    for (const { s, growth, fits, limiting, n, potential, fraction, demand, unit } of claims) {
      share ??= volume ? 1 : remaining / demand;
      s.dying = 0;
      s.invasion = null;
      s.phageLimit = fraction <= Math.min(1, share);
      if (s.phageLimit) {
        // Once in equilibrium, new hosts replace lysed ones.
        s.capacity = n;
        if (!volume) remaining = Math.max(0, remaining - n * unit);
        share = undefined;
        const { strain, beta } = limiting;
        strain.target = Math.max(strain.target, growth / beta);
        continue;
      }
      s.capacity = volume ? Infinity : share * potential;
      for (const { strain, beta, b, copying } of fits) {
        // Reserve a threshold if food returns. Only observed lysis
        // in the accepted census can subsequently pay for new phages.
        if (copying > 1 && (!volume || growth > 0)) {
          const cap = Math.max(s.pop, strain.fade / (beta * (copying - 1)));
          if (cap < s.capacity) {
            s.capacity = cap;
            s.invasion = { virus: strain.virus, beta };
          }
        }
        // Several hosts together may support a brief outbreak.
        if (b > 1) strain.hosts.push([beta, s.pop * (b - 1)]);
      }
    }
    for (const strain of strains) {
      const { virus, target, fade, hosts } = strain;
      // A brief burst precedes decay. Average the exponential approach
      // to equilibrium over this whole interval for the exposed hosts.
      const x = fade * duration, lost = -Math.expm1(-x);
      const initial = !target && hosts.length ? outbreak(virus.pop, hosts, lost / fade) : virus.pop;
      const excess = initial - target, pop = target + excess * Math.exp(-x);
      strain.mean = target + excess * (x ? lost / x : 1);
      if (deferred) deferred.push([virus, pop]); else virus.pop = pop;
    }
    for (const { s, fits } of claims) if (!s.phageLimit)
      for (const { strain, beta } of fits) s.dying += strain.mean * beta;
  }
  // Water is a shared solvent, outside the per-cell solute arrays. Use
  // accepted reaction extents and convert the same way as atmospheric O2.
  waterChange() {
    let net = 0;
    for (const r of this.burns) net += r.area * r.depth * r.ran * r.water;
    for (const [k, life] of Object.entries(this.lives)) net += (this.cover[k] || 0) * life.water;
    return net * MOLES_PER_UNIT / AIR;
  }
  accountWater() { this.inventory.settleWater(this.waterChange()); }
  inView(k) { return this.world.share && k in this.world.share; }
  // Commit the same growth and mortality that the solver integrated in water.
  clearReleases() {
    for (const k in this.dead) {
      this.dead[k].fill(0);
      this.excreted[k].fill(0);
    }
  }
  births() {
    const kin = this.kin();
    for (const [k, l] of this.world.life) {
      // Visible biomes already record the individual cells in World.step.
      this.lives[k].commit(this.inView(k) ? null : l);
      if (kin?.mass && kin.home.k === k && this.inView(k) && kin.pop < KIN_FEW) this.recruit(kin, KIN_FEW - kin.pop);
    }
  }
  // Between generations the species of biomes out of sight evolve, as those in sight do (World.evolve), having grown and shrunk as
  // they lived (turnover). Extinction requires less than one cell in the entire habitat, and a common one may split on the same odds as
  // in sight (split: World's SPLIT_MIN and SPLIT_ODDS). Kinds of virus come and go (virus.js drift).
  // Returns news of the planet, if any, for the list of what happened while the player divided.
  evolve(split) {
    const w = this.world, news = [];
    if (this.pendingStep) this.pendingStep.invalid = true;
    const tell = k => { if (!this.told[k]) { this.told[k] = 1; news.push({ text: PLANET_NEWS[k] }); } };
    if (this.columnMean(FE2) < LOW_IRON) tell('rusted');
    if (this.air.c[O2] > OXIC) tell('oxic');
    const c = this.climate, k = this.chill || { edge: c.edge, ice: c.ice }; this.chill = null; // ice can come and go, and so be told of again
    if (k.ice > 0.97) tell('snowball'); else if (k.edge < 60 && !this.told.snowball) tell('ice'); // not as a snowball thaws
    if (this.told.snowball && c.ice < 0.3) { tell('thaw'); delete this.told.snowball; }
    if (this.told.ice && c.edge > 72) delete this.told.ice;
    for (const [k, l] of w.life) {
      // Include species about to go extinct, while their genomes are still
      // the ones that produced these observations.
      const visible = this.inView(k);
      if (!visible && l.did.size) w.learn(l);
      if (visible) continue; // World.evolve already handled local survivors
      l.list = l.list.filter(s => s.pop >= this.lives[k].oneCell || this.lose(s));
      w.catchUp(l);
      if (!l.list.length) w.newcomer(k, l, false);
      drift(w.rng, l, k);
      const here = this.living(k), all = here.reduce((a, s) => a + s.pop, 0);
      if (split) for (const s of here) if (!s.replacing && s.pop >= Math.max(2, split[0] * all) && w.rng() < s.pop / all / split[1]) { // the player's kind too, which stays the player's
        const at = w.expect(s.home.x, s.home.y), d = branch(s, w.rng, at, w.ring, s.home, w.species.map(q => q.name).concat(l.list.map(q => q.name)), w.worth(l, at, s), true);
        if (!d) continue;
        this.part(s, d, 0.5); l.list.push(d);
      }
    }
    return news;
  }
  // Begin in the selected climate, with life built from the water of that era.
  begin(era = 'archean') {
    if (era === this.climate.era) return;
    this.oxicStart = era === 'oxic';
    for (const b of BIOMES) this.land.from[b.id] = this.oxicStart ? b.c : b.start;
    this.told = this.oxicStart ? { rusted: 1, oxic: 1 } : {};
    this.climate.reset(era, this.t); this.ground();
    for (const s of this.everyone()) { s.mass = null; if (s.ex) this.found(s); }
  }

  save() {
    // Keep full precision even for rare solutes. Save each layer once.
    const o = a => Object.fromEntries(MEMORY.filter(i => a[i]).map(i => [CHEM[i].id, a[i]]));
    const extra = Object.fromEntries(this.core.filter(p => p !== this.air && p !== this.sea).map(p => [p.id,Array.from(p.c)]));
    const { crust, water, ...stocks } = this.inventory.mol;
    if (Object.keys(water).length > 1) stocks.water = water;
    const custom = Object.keys(extra).length || Object.keys(stocks).length ? { pools:extra, stocks:structuredClone(stocks) } : {};
    if (this.stepLeft) custom.stepLeft = this.stepLeft;
    if (this.stepLimit) custom.stepLimit = this.stepLimit;
    custom.liquid = {};
    for (const [k,at] of Object.entries(this.climate.at)) {
      if (at.liquid !== 1) custom.liquid[k] = at.liquid;
      if (at.thaw) (custom.thaw ??= {})[k] = at.thaw;
    }
    return { ...custom, column:true, ...(modName ? { modName } : {}), t: this.t, due: this.due, lifeScale: this.lifeScale, stock: this.stock, turnover: this.turnover, waterMol: this.waterMol, crustMol: { ...this.crustMol }, told: this.told, air: o(this.air.c), sea: o(this.sea.c), oxic: this.oxicStart || undefined, climate: this.climate.save() };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    if ((d.modName ?? '') !== modName) throw Error('Save uses different geology');
    this.due = d.due ?? 0;
    this.stepLeft = d.stepLeft ?? (d.t > 0 && d.t < STEP ? STEP - d.t : 0);
    this.stepLimit = d.stepLimit;
    this.catchup = this.due >= STEP ? 0 : null;
    // Earlier --scale overrides altered time. Keep the mass originally
    // paid for, even when the saved clock differs from today's clock.
    this.savedScale = d.lifeScale;
    this.savedStock = d.stock;
    this.#funded = false;
    this.lifeScale = d.stock == null || d.lifeScale == null ? LIFE.scale :
      d.turnover === TURNOVER ? d.lifeScale : d.stock * TURNOVER;
    this.oxicStart = !!d.oxic;
    for (const b of BIOMES) this.land.from[b.id] = this.oxicStart ? b.c : b.start;
    this.t = d.t; this.next = this.t + SETTLE; this.told = d.told;
    this.climate.load(d.climate, d.t); this.ground(false);
    this.savedLiquid = d.liquid ?? {};
    for (const [k,at] of Object.entries(this.climate.at)) at.thaw = d.thaw?.[k] ?? 0;
    for (const pool of this.core) if (d.pools?.[pool.id]) pool.c.set(d.pools[pool.id]);
    for (const [id,values] of Object.entries(this.inventory.mol)) if (d.stocks?.[id]) Object.assign(values,d.stocks[id]);
    if (d.crustMol) Object.assign(this.crustMol, d.crustMol);
    this.waterMol = d.waterMol ?? this.waterMol;
    const fill = (pool, o) => { for (const k in o) pool.c[IX[k]] = o[k]; };
    this.forcing();
    // Saves omit zero concentrations, which can differ from era defaults.
    this.air.c.fill(0); this.sea.c.fill(0);
    fill(this.air, d.air); fill(this.sea, d.sea);
    if (!d.column) {
      // Older saves held DIC in the atmosphere's nonlinear inventory
      // and one uniform concentration of every other deep solute.
      this.sea.c[CO2] = this.carbonate(this.air.c[CO2]);
      const deep = this.sea.c.slice();
      for (const id of LAYERS) {
        const w = this.water[id];
        for (let i = 0; i < NF; i++) w.c[i] = deep[i] / (w.capacity?.[i] ?? 1);
      }
    }
    this.climate.gases = shares(this.air.c);
    this.updateSources(0);
  }
}

// Host competition needs only birth and energy loss rates from the
// habitat's full exchange. Keep each measurement with its host.
function hostsIn(life) {
  return Array.from(life.going(), ([s, rate, , , starve]) => ({ s, rate, starve }));
}

// Use the same dispersed fraction as the swimming sample. Plankton
// encounter it in a volume, surface-bound populations across an area.
function meeting(p, s, e, area, volume) {
  const encounter = volume ? sweptVolume(p, e.ph, e.at) / volume : sweeps(p, e.ph, e.at) / area;
  return { beta: PATCHY * encounter * grip(p, e.active || s.g) * fit(p, e.at.T, e.at.pH), b: burst(p, e.ph, e.at.T, e.at.pH) };
}
// If no host can support persistent infection, do not let the starting
// density produce phages forever. Over a brief outbreak, neglect host
// replacement. Integrated virion exposure is lifetime times the number
// released, including surviving progeny of each host infected once.
// For n total particles the infected fraction is 1 - exp(-beta * lifetime * n).
// Solve n = initial + sum((burst - 1) * population * infected fraction)
// by Newton iteration from its upper bound. The tangent intercept avoids
// subtracting two nearly equal population sizes for small outbreaks.
function outbreak(initial, hosts, lifetime) {
  let n = initial;
  for (const [, yieldPerPopulation] of hosts) n += yieldPerPopulation;
  for (let k = 0; k < 64; k++) {
    let intercept = initial, slope = 0;
    for (const [beta, yieldPerPopulation] of hosts) {
      const hazard = beta * lifetime, z = hazard * n, survive = Math.exp(-z);
      intercept += yieldPerPopulation * Math.max(0, -Math.expm1(-z) - z * survive);
      slope += yieldPerPopulation * hazard * survive;
    }
    const next = intercept / (1 - slope);
    if (!(next > 0 && next < n)) break;
    n = next;
  }
  return n;
}
