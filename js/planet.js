// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it
// for good (Land.chem): the cells in view as they feed (world.js), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
// Beside life, everything that changes the planet's compounds is a transfer between pools or a reaction (bulk.js), and nothing
// comes from nowhere or goes nowhere: what one pool loses, another gains, save what rock and volcanoes give, and what is buried in rock
// or escapes to space. The processes are declared in data/geology.json and bound in processes.js. The initial state is
// worked out from the same processes (ground).
//   Pools: each biome's water; the deep ocean, which only marine waters mix through; the air every biome shares; and the crust,
//   the mantle and space. The crust has finite stocks of organic carbon, gypsum, pyrite and iron.
//   Geology, the only source of anything that life and sunlight do not make: volcanoes breathe out CO2 (climate.js) and hydrothermal
//   water brings ferrous iron to the sea; marine habitats receive geological inputs (data/geology.json) from vent fluid,
//   volcanic gas, seeps and rivers, sharing a global flux. Vent H₂ comes from water
//   oxidizing ferrous minerals. Oxygen weathers pyrite into sulfate and silicate
//   weathering removes CO2 (climate.js).
//   Exchange: marine waters mix through the deep ocean. Exposed water trades gases with the air as fast as its surface lets
//   it, quickly in open sunlit water and hardly at all in deep or buried water (biome air), towards as much as the gas's solubility
//   says water holds against the air (sol in data/molecules.json). The deep sea exchanges gases through biome waters. CO2 dissolves as carbonate,
//   which is part of the air's own buffered store (climate.js). What the air holds that is no gas falls with rain.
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
// Food (sugar, amino acids, lipids, nucleotides and acetate) comes only from life and the rock at vents: every cell that
// dies, in view or not, comes apart into what it was built of and what it had stored (flux, World.lyse); vent rock catalyses a little
// acetate, amino acids and lipids out of hydrogen (ABIOTIC); and life can eat it again. Uneaten organics mix into the sea
// and settle there (organicBurial in data/geology.json). Uptake by life out of sight depends on the concentrations in its water (Life).
// Most of a biome's sugar, amino acids, fatty acids and nucleotides are in clumps of the dead (CLUMPS). The window sees these as welling patches
// and flakes as often as its biome's life makes them (world.js). The window is a sample of its biomes, far too small to change them.
import { clamp, Rng } from './util.js';
import { CHEM, IX, NF, HOLDS } from './chem.js';
import { BIOMES, BIOME } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { brownian, CellBudget, feedingSquares, biomass, exchangePhenotype, express, fit } from './cell.js';
import { branch } from './species.js';
import { Climate, MIX, GEO, P0, carbonate, perSecond } from './climate.js';
import { Pool, Transfer } from './bulk.js';
import { decay, burst, poweredBurst, sweeps, sweptVolume, grip, LASTS, PATCHY, drift, coloniseViruses } from './virus.js';

import { COVER, WATERS } from './hydrology.js';
import { Inventories } from './reservoirs.js';
import { geology, ecology, land as LAND, incidentUV, modName } from './geology.js';
import { install, AIR, TODAY, MODERN_CRUST, ROCK_MOL_YR, OCEAN_MOLES, WATER_MOLES, IRON, DEEP_DEPTH, RENEWAL,
  solubility, ions, MOLES_PER_UNIT, globalMol, photochemistry } from './processes.js';
export { AIR, MODERN_CRUST, ROCK_MOL_YR, OCEAN_MOLES, WATER_MOLES, IRON, solubility, ions };
export { OCEAN, RENEWAL, KX, oxygenLoss, AIR_BUF, BURN, shade, burnsMethane, ABIOTIC } from './processes.js';

const { ocean, reservoirs } = geology;
export const DEPTH = reservoirs.site.depth;
const SETTLE = 12;
const STEP = 0.5; // ordinary planetary interval, Myr
// Resolve a change of metabolism within about one deep-ocean exchange.
// Binary subdivisions keep the end of the interval on the evolution clock.
const TRANSITION_STEP = STEP / 2 ** clamp(Math.ceil(Math.log2(STEP / (DEEP_DEPTH * RENEWAL))), 1, 12);
// The oxygen accuracy check retries a trial with a quarter of its length,
// down to this interval.
const MIN_RETRY_STEP = STEP / 128;
const OXYGEN_TOLERANCE = 0.25, TRACE_OXYGEN = TODAY * 1e-6;
export const LOW_IRON = 0.02;
// Oxygen in the air at which the news tells of the Great Oxygenation: 1% of today's, the bottom of the 1–10% that tools/goe.md
// checks oxygen against after the event. Only the news reads it.
const OXIC = 0.01 * TODAY;
const FE2 = IX.fe2, FE3 = IX.fe3, O2 = IX.o2, CH4 = IX.ch4, CO2 = IX.co2, SO4 = IX.so4, H2 = IX.h2, H2S = IX.h2s, N2 = IX.n2, N2O = IX.n2o, PHO = IX.pho;
const GLC = IX.glc, AA = IX.aa, FA = IX.fa, ACE = IX.ace, NUC = IX.nuc;
export const MEMORY = [...Array(NF).keys()];
const GAS = MEMORY.filter(i => CHEM[i].gas);
// Submarine activity scales vent gases and hydrothermal iron with the same
// history of land emergence [@Gaillard2011, @Kump2005].
// Count a window as one nL of representative water per grid square.
// This gives 10^6 cells/mL at one cell/square [@Orcutt2011]. A compound
// unit in one cell represents 10 amol. The reference phototroph's 3.48
// nucleotide units hold 1.08 fg P (compare MED4, [@Bertilsson2003]).
// These are census units, independent of biological activity.
const { bodyUnitMol:MOLES_PER_BODY_UNIT, squareM3:M3_PER_SQUARE } = ecology;
const STOCK = MOLES_PER_BODY_UNIT / M3_PER_SQUARE * (ocean.area * ocean.mixedMetres) / globalMol;
// One copy per 12 hours at full speed. Derive the equivalent flux
// multiplier from this clock and the census, not an atmospheric fit.
// --scale can still override the clock for controlled experiments.
const TURNOVER = GEO.myr * 1e6 * ecology.ticksPerYear;
export const LIFE = { scale: STOCK * TURNOVER };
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
// Food released by dead cells, sampled by the local window.
const MADE = [GLC, AA, FA, ACE, NUC];
// Most of a biome's sugar, amino acids, fatty acids and nucleotides are in clumps of the dead, coming apart: the patches and flakes the window shows
// (world.js). Its water holds CLUMPS times what is dissolved in it, which is what the window's water settles back to.
export const CLUMPS = reservoirs.site.capacity, CLUMPED = reservoirs.site.clumps.map(k => IX[k]);
// The player's lineage can recruit up to one representative per window
// while visible, provided its home water can supply the missing biomass.
export const KIN_FEW = 1;
// The map locates representative habitat for the ecology. Hydrology sets planetary areas.
function survey(land) {
  const near = {};
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
    const s = land.site(i, j), b = s.b.id, d = i * i + j * j;
    if (!near[b] || d < near[b].d) near[b] = { s, d };
  }
  return Object.fromEntries(Object.entries(near).map(([k, v]) => [k, v.s]));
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
    const metabolism = budget ? seconds * budget.chemistry[i] : 0;
    const scale = squares * HOLDS[i] * pool.scale(i);
    const after = next[i] + (metabolism - built) / scale;
    if (!Number.isFinite(after) || after < -1e-12 * (next[i] + Math.abs(metabolism / scale)))
      throw RangeError('Unfunded biomass in ' + k);
    next[i] = Math.max(0, after);
  }
  if (budget) planet.inventory.exchangeWater(
    seconds * budget.water * planet.cover[k] * globalMol / squares);
  pool.c.set(next);
  for (let i = 0; i < NF; i++) mass[i] += delta[i];
}

export class Planet {
  constructor(world) {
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
    this.pools(); this.processes(); this.ground();
  }

  pools() {
    this.inventory = new Inventories(reservoirs);
    this.reservoirs = {};
    this.core = [];
    const capacity = new Float64Array(NF).fill(1);
    for (const i of CLUMPED) capacity[i] = CLUMPS;
    this.water = Object.fromEntries(BIOMES.map(b => [b.id, new Pool(b.id, this.land.chem[b.id], { depth: DEPTH, capacity })]));
    const depths = { airDepth:AIR, deepDepth:DEEP_DEPTH };
    for (const [id,r] of Object.entries(reservoirs)) {
      if (r.type === 'biomes') continue;
      const pool = this.reservoirs[id] = new Pool(id);
      if (r.type === 'pool') {
        this.core.push(pool);
        pool.depth = depths[r.depth] ?? r.depth;
        pool.pH = r.pH === 'deepPH' ? ocean.deepPH : r.pH ?? 7;
        if (r.capacity) pool.capacity = CHEM.map(c => r.capacity[c.id] ?? 1);
        if (id === 'air') pool.storage = { [CO2]: carbonate };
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
  processes() {
    this.bulk = install(this, Life);
    const { lives, predictions } = this;
    this.bulk.ptc = true; // same fallback as the calibration ensemble
    if (predictions.length) this.bulk.predict = dx => {
      for (const { pool, predict } of predictions) predict(pool.c, dx, this.bulk.at.get(pool) * NF);
    };
    this.activityTolerance = 0.1; // ATP/copy refinement and oxygen/ice response threshold
    const populations = Object.values(lives);
    this.bulk.refine = h => populations.some(life => life.refine(h, this.activityTolerance));
    this.bulk.subcycle = (pool, h) => lives[pool.id]?.subcycle(h);
    this.bulk.revisePulse = (pool, h, rates) => {
      const life = lives[pool.id];
      return life.refine(h, this.activityTolerance) && life.subcycle(h, rates);
    };
  }
  // The buffered inventory already includes deep dissolved inorganic carbon.
  // Divide that part by deep volume for speciation and exchange. The mixed
  // layer has its own inventory, debited or credited by each transfer.
  carbonate(v) { return carbonate.dissolved(Math.max(0, v)) * this.air.scale(CO2) / this.sea.depth; }
  // Distribute each annual flux to the marine habitats receiving it, by area.
  // The initial concentrations describe a transient, not a maintained state.
  ground() {
    const ox = this.oxicStart, c = this.climate, from = this.land.from, x0 = new Float64Array(NF), s = this.sea.c;
    this.inventory.reset(c.era, OCEAN_MOLES, WATER_MOLES);
    this.k = {};
    this.forcing();
    s.set(from.open); s[CO2] = 0; s[FE2] = ox ? 0 : IRON.start; s[SO4] = ox ? ocean.sulfateStart : 0;
    const air = { ...reservoirs.air.initial, ...reservoirs.air[c.era] };
    x0[CO2] = air.co2 ?? c.p / MIX(CO2);
    x0[CH4] = air.ch4 ?? c.m / MIX(CH4);
    x0[O2] = air.o2 ?? 0;
    c.p = x0[CO2] * MIX(CO2);
    for (const i of GAS) if (i !== CO2) {
      // Limit initial trace gases by geological supply and atmospheric
      // lifetime, rather than outgassing a biome's abundance planet-wide.
      if (i !== CH4 && i !== O2) {
        x0[i] = s[i] / this.even(i);
        const source = ROCK_MOL_YR[CHEM[i].id];
        if (source && x0[i] > 0) {
          const loss = -this.sinks.reduce((sum, t) => sum + t.pace(i, x0), 0);
          if (loss > 0) x0[i] *= Math.min(1, perSecond(i, source) / loss);
        }
      }
      s[i] = this.even(i) * (i === O2 ? this.sky(x0[i]).o2 : x0[i]);
    }
    // Older scenarios may specify ammonia-poor deep water separately.
    const ammonia = s[IX.nh3];
    this.air.c.set(x0);
    for (const pool of this.core) {
      if (pool !== this.sea && pool !== this.air) pool.c.fill(0);
      const r = reservoirs[pool.id];
      for (const [id,v] of Object.entries({ ...r.initial, ...r[c.era] })) pool.c[IX[id]] = v;
    }
    // Establish carbonate before pH, since pH affects other gas solubilities.
    // A covered vent can still exchange carbon via deep water.
    for (const t of this.carbonTrades) if (t.k(CO2) > 0) t.a.c[CO2] = t.eq(CO2, this.air.c[CO2]);
    c.feel();
    // Start exposed marine gases at local equilibrium. NH₃ shares a
    // finite fixed nitrogen supply below.
    for (const [k, t] of this.trades) if (WATERS[k].marine && WATERS[k].sky && t.eq) {
      for (const i of GAS) if (i !== CO2 && i !== IX.nh3 && t.compounds.includes(i)) {
        t.a.c[i] = t.eq(i, this.air.c[i]);
      }
    }
    // Initialise marine inorganic nutrients from the same scenario as
    // the deep water. The starting food in biomes.js describes only the
    // finite contents of a swimming patch, in the units a cell can eat.
    // Convert it once to the same 10 amol units used for founder biomass.
    for (const [k, pool] of Object.entries(this.water)) if (WATERS[k].marine) {
      for (const i of [IX.pho, IX.no2, IX.no3]) pool.c[i] = s[i];
      // For the oxic surface, partition this finite nitrogen supply
      // among reduced and oxidised forms in each habitat's proportions.
      const n = from[k], total = n[IX.nh3] + n[IX.no2] + n[IX.no3];
      pool.c[IX.nh3] = ammonia;
      if (ox && total > 0) for (const i of [IX.nh3, IX.no2, IX.no3]) pool.c[i] = ammonia * n[i] / total;
      for (const i of MADE) pool.c[i] = from[k][i] * STOCK;
    }
    this.updateSources(0);
  }
  // The sea's surface, in °C, as warm as the planet on average, but never below where sea water freezes; its pH, as the air's CO2 has
  // it (climate.js); and how much of gas i it holds for each unit of it in the air
  warmth() { return Math.max(-1.8, this.climate.Tm - 273.15); }
  acidity() { return this.sea.pH + this.climate.dpH; }
  even(i) { return solubility(i, this.warmth()) * ions(i, this.acidity()); }
  // The sea's iron, as oxygen it could burn, of the air's concentration
  get red() { return this.sea.c[FE2] * this.sea.depth / (4 * AIR); }
  // Methane and nitrous oxide in the air, as shares of it
  methane() { return this.air.c[CH4] * MIX(CH4); }
  nitrous() { return this.air.c[N2O] * MIX(N2O); }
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
  // Work out again what a species does to its water, if it has changed or its water has. Returns whether it did.
  freshen(s) {
    const at = this.world.expect(s.home.x, s.home.y), e = s.ex;
    // An assay made without a substrate cannot run that pathway when
    // the substrate returns. Even the initial phosphate concentration is
    // below the old absolute cutoff. Ignore only numerical noise and
    // solutes the cell never draws on (use includes all body materials).
    if (e && e.g === s.g && e.ph.use.every(i => Math.abs(at.c[i] - e.c[i]) < 1e-12 + 0.2 * e.c[i])) return false;
    if (e && e.g !== s.g) this.transition(s, e.active || e.g);
    const r = s.replacing, active = r?.from || s.g;
    const ph = express(active);
    // A mixed cohort must still support the parent until the switch.
    if (r && !r.recipe) {
      // Older saves stored the incoming composition directly. Finish that
      // cohort at its booked composition rather than rewriting paid mass.
      r.recipe = r.body ? { body: r.body, copyATP: r.copyATP } : biomass(ph, express(s.g));
    }
    const q = exchangePhenotype(ph, at, r?.recipe);
    s.ex = { g: s.g, active, c: Float64Array.from(at.c), at: { T: at.T, pH: at.pH, light: at.light }, ph, q, meets: new WeakMap() };
    if (!s.mass) this.found(s);
    return true;
  }
  // Cells and their body masses are stored in gameplay units. Convert to
  // bulk water units once wherever a living or dead cell crosses that boundary.
  get squaresPerFlux() { return this.world.F[0].length / this.lifeScale; }
  get squaresPerPopulation() { return this.world.F[0].length / STOCK; }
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
  get turnover() { return this.lifeScale / STOCK; }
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
  recruit(s, requested) {
    const p = this.water[s.home.k], n = this.squaresPerPopulation, b = s.ex.q.body;
    let count = requested;
    for (let i = 0; i < NF; i++) if (b[i] > 0) count = Math.min(count, p.amount(i) * n * HOLDS[i] / b[i]);
    if (!(count > 0)) return;
    moveBiomass(this, s, n, count);
    // Recruits are already funded at the incoming composition.
    if (s.replacing && count) s.replacing.left *= s.pop / (s.pop + count);
    s.pop += count;
  }
  // New residents may be producers. Build their missing bodies by the
  // same measured metabolism as ordinary offspring. Re-evaluate after
  // taking intact material first. The budget already deducts the body,
  // so add the net exchange to water and the one body to standing stock.
  establish(s, requested) {
    const want = requested - s.pop;
    if (!(want > 0)) return;
    const k = s.home.k, pool = this.water[k], n = this.squaresPerPopulation;
    const budget = new CellBudget(s.ex.q);
    const available = pool.c.map((v,i) => pool.amount(i) / pool.depth);
    budget.evaluate(s.ex.c, available);
    if (!(budget.rate > 0 && Number.isFinite(budget.rate))) return;
    const mol = this.cover[k] * globalMol / n;
    // One founding attempt cannot draw on more time than has passed
    // between arrivals, even when the measured copy rate is near zero.
    let seconds = want * Math.min(1 / budget.rate, Math.min(this.t, SETTLE) * this.turnover);
    for (let i = 0; i < NF; i++) if (budget.net[i] < 0)
      seconds = Math.min(seconds, available[i] * pool.depth * HOLDS[i] * n / -budget.net[i]);
    if (budget.water < 0) seconds = Math.min(seconds, this.waterMol / (-budget.water * mol));
    if (!(seconds > 0 && Number.isFinite(seconds))) return;
    // Do not spend the last maintenance substrate on adding cells that
    // will starve immediately. Stop when the population can just subsist.
    const end = new CellBudget(s.ex.q);
    function supported(t) {
      const after = available.map((v, i) => Math.max(0, v + t * budget.net[i] / (n * HOLDS[i] * pool.depth)));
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
    s.pop += count;
  }
  // Saves using an earlier stock-to-throughput ratio must return
  // their actual inventory before founding the saved populations anew.
  restoreBiomass(savedTurnover) {
    const scale = this.savedScale ?? this.lifeScale;
    if (savedTurnover === scale / STOCK) return;
    const n = this.world.F[0].length / scale * savedTurnover;
    for (const s of this.everyone()) if (s.mass) {
      moveBiomass(this, s, n);
      s.mass = null;
    }
  }
  // Counts and biomass are densities per representative patch. Moving
  // a fraction of a population preserves the totals across both areas.
  movePopulation(a, b, f) {
    const ratio = this.cover[a.home.k] / this.cover[b.home.k];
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
  // A new biome tests hundreds of genomes. Yield between species, and
  // publish the community only if the player has not arrived there first.
  *settle(first) {
    const w = this.world, k = first ?? BIOMES.map(b => b.id).find(id => !w.life.has(id) && this.near[id]);
    if (k) {
      const l = yield* w.founders(k, this.near[k]);
      if (!w.life.has(k)) {
        yield* w.adapt(l);
        if (!w.life.has(k)) {
          w.life.set(k, l);
          // Even when this frame's work budget runs out, the opening
          // roster must be funded before the first solve.
          if (first) for (const s of l.list) this.freshen(s);
        }
      }
    }
    // A new game's background founders must match the opening worker.
    // Dispersal draws from the live swimming RNG and starts on the usual
    // settlement schedule, after the opening has been committed.
    if (first) return;
    for (const [id, biome] of w.life) {
      const visible = this.inView(id);
      if (biome.list.some(s => s.pop >= 0.5)) {
        if (!visible && this.near[id] && WATERS[id].exchangesPerYear) {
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
      w.immigrate(id, biome, visible);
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
    for (let n = 0; n < l.length && performance.now() < end; n++) this.freshen(l[this.turn = (this.turn + 1) % l.length]);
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
    const c = this.climate;
    const values = { ...this.k, ageMa: c.ago(this.t), temperature: c.Tm, ice: c.ice,
      o2: this.air.c[O2], co2: this.air.c[CO2], sulfate: this.sea.c[SO4] };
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
    return Math.min(remaining, this.stepLimit ?? STEP);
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
    return { ...this.solution(), h, seed: this.world.seed, modName, initial, inventory: structuredClone(this.inventory.mol) };
  }
  solution() {
    return {
      pools: this.bulk.order.map(p => p.c),
      moved: this.flows.map(f => f.moved), ran: this.burns.map(r => r.ran),
      life: Object.values(this.lives).map(l => l.opening()),
    };
  }
  matchesOpening(result) {
    const lives = Object.values(this.lives);
    // Changed water or populations must be solved afresh. Check everything
    // before writing to any pool or accepting any population change.
    if (this.t !== 0 || result.h !== this.openingStep() || this.world.seed !== result.seed || result.modName !== modName) return false;
    if (!result.inventory || Object.values(this.inventory.accounts).some(a =>
      result.inventory[a.id]?.[a.key] !== a.mol)) return false;
    if (!this.bulk.order.every((p, i) => p.c.every((v, j) => v === result.initial[i][j]))) return false;
    return lives.every((l, i) => l.matches(result.life[i]));
  }
  #acceptSolution(result) {
    this.bulk.order.forEach((p, i) => p.c.set(result.pools[i]));
    this.flows.forEach((f, i) => f.moved?.set(result.moved[i]));
    this.burns.forEach((r, i) => { r.ran = result.ran[i]; });
    Object.values(this.lives).forEach((l, i) => l.acceptOpening(result.life[i]));
  }
  // A browser can spend several frames in a single implicit solve. Send
  // only the fixed inputs to that solve, never the local cells or genomes.
  // Keep the elapsed time, phage densities and inventories uncommitted so
  // saving or leaving the game mid-step cannot spend them twice.
  requestStep(phages, h) {
    const species = this.everyone().map(s => ({ s, ex: s.ex, g: s.g, pop: s.pop, mass: s.mass }));
    const pending = this.pendingStep = { species, phages, h };
    const { era, t0, T, p, at } = this.climate;
    this.solver.solve({
      h, t: this.t, lifeScale: this.lifeScale,
      climate: { era, t0, T, p, at }, inventory: this.inventory.mol,
      pools: this.bulk.order.map(pool => pool.c),
      life: Object.keys(this.lives).map(k => [k, this.living(k).map(s => ({
        pop: s.pop, mass: s.mass, capacity: s.capacity, dying: s.dying, aggregation: s.aggregation,
        replacing: s.replacing && { old: s.replacing.old, left: s.replacing.left },
        ex: s.ex && { q: s.ex.q, c: s.ex.c },
      }))]),
    }).then(result => {
      if (result) pending.result = result;
      else {
        this.solver = this.pendingStep = null;
        this.catchup = 0; // worker unavailable, repay the backlog in ordinary steps
      }
    });
  }
  // Worker only. Keep the solver and its matrix storage across requests.
  solveStep(input) {
    const { h, climate: c } = input;
    if (this.climate.era !== c.era) this.begin(c.era);
    // A rejected solve can be followed by a retry from the same start.
    if (this.t !== input.t) this.bulk.h = undefined;
    this.t = input.t; this.lifeScale = input.lifeScale;
    this.climate.t0 = c.t0; this.climate.T.set(c.T); this.climate.p = c.p;
    for (const k in c.at) Object.assign(this.climate.at[k], c.at[k]);
    for (const k in input.inventory) Object.assign(this.inventory.mol[k], input.inventory[k]);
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
    this.opening = await chemistry;
    this.catchup = 0;
    this.waiting = false;
  }
  // Check the candidate atmosphere before committing any external fluxes,
  // populations or elapsed time. Rejected trials leave the same inputs for
  // the next solve. advanceSources prepares fresh rates and stock limits.
  acceptTrial(h, chemistrySteps, result) {
    // A rapid oxygen change also alters carbon turnover and the climate.
    // Give it the same time resolution even on the very first interval.
    const start = this.t, canRetry = h > MIN_RETRY_STEP;
    const oxygenBefore = this.air.c[O2];
    if (result?.incomplete) return false;
    // Both local and worker proposals must close against the live inputs.
    this.backup ??= this.bulk.order.map(() => new Float64Array(NF));
    this.bulk.order.forEach((p, i) => this.backup[i].set(p.c));
    try {
      this.advanceSources(h);
      if (result) this.#acceptSolution(result);
      else {
        // Optional chemistry-only convergence checks inside this shared step.
        this.bulk.step(h / chemistrySteps);
        for (let i = 1; i < chemistrySteps && !this.bulk.skipped; i++) this.bulk.step(h / chemistrySteps, true);
      }
      const oxygenAfter = this.air.c[O2];
      const scale = Math.max(oxygenBefore, oxygenAfter, TRACE_OXYGEN);
      if (this.bulk.skipped || (canRetry && Math.abs(oxygenAfter - oxygenBefore) > OXYGEN_TOLERANCE * scale)) {
        this.undoTrial(start);
        return false;
      }
      this.inventory.settle(this.waterChange(), () => this.bulk.verify(this, this.backup));
    } catch (error) {
      this.undoTrial(start);
      throw error;
    }
    return true;
  }
  undoTrial(start) {
    this.bulk.skipped = 0;
    this.t = start;
    this.bulk.order.forEach((p, i) => p.c.set(this.backup[i]));
    for (const life of Object.values(this.lives)) life.record(null, 0, false);
    this.bulk.h = undefined;
  }
  step(dt, chemistrySteps = 1) {
    this.due += dt;
    while (this.advance(dt, chemistrySteps)) dt = 0;
  }
  // Return true if the same interval needs another trial or substep.
  advance(dt, chemistrySteps) {
    // The worker can pause between substeps while the window keeps swimming.
    const remaining = this.stepLeft || STEP;
    if (this.waiting || this.due < remaining) return;
    if (this.t === 0 && this.settling) {
      this.work(3);
      if (this.settling) return;
    }
    let pending = this.pendingStep;
    if (!pending && this.stepLimit === TRANSITION_STEP) {
      // A division may land just before the next frame's assay budget.
      for (const s of this.everyone()) if (s.replacing && !s.ex) this.freshen(s);
    }
    let h = pending?.h ?? (this.t === 0 ? this.openingStep() : this.adaptiveStep(remaining));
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
    const oxygenBefore = this.air.c[O2], iceBefore = this.stepLimit && this.climate.ice;
    if (!this.acceptTrial(h, chemistrySteps, pending?.result)) {
      // The oxygen accuracy check stops at MIN_RETRY_STEP. A failed
      // integration must still finish all the time it was asked to cover.
      this.stepLimit = h > MIN_RETRY_STEP ? Math.max(h / 4, MIN_RETRY_STEP) : h / 4;
      if (this.t + this.stepLimit === this.t || remaining - this.stepLimit === remaining)
        throw Error('Incomplete chemistry at the smallest representable interval');
      return true;
    }
    for (const [v, pop] of phages) v.pop = pop;
    this.due -= h;
    this.stepLeft = remaining - h;
    this.catchup = !this.stepLeft && this.due >= STEP ? 0.1 : null;
    const into = this.into = new Float64Array(NF), c = this.climate; let rust = 0;
    for (const [, t] of this.trades) for (const i of GAS) into[i] -= t.moved[i] * t.share / h; // what the biomes gave the air, each second
    for (const [r, a] of this.rusting) rust += a * r.ran;
    this.rusted = rust / HOLDS[O2] / h; // what rusting burnt, as oxygen each second
    this.births();
    this.carbon(h);
    if (this.stepLimit) {
      // Changes in oxygen availability and ice cover affect respiration,
      // gas exchange and light. Grow cautiously while they are changing
      // rapidly. Even a persistent transient has a bounded number of solves.
      const oxygen = this.air.c[O2];
      const rapid = Math.abs(oxygen - oxygenBefore) > this.activityTolerance * Math.max(oxygen, oxygenBefore, TRACE_OXYGEN)
        || Math.abs(c.ice - iceBefore) > this.activityTolerance;
      const hold = rapid && h >= MIN_RETRY_STEP;
      this.stepLimit = this.stepLeft ? (hold ? h : 2 * h) : undefined;
    }
    const k = this.chill || (this.chill = { edge: 90, ice: 0 });
    k.edge = Math.min(k.edge, c.edge); k.ice = Math.max(k.ice, c.ice); // the coldest it got since the last news, so that a brief ice age is told of
    // Releases accumulate until the window samples them or the batch ends.
    this.carryReleases = !!this.stepLeft;
    // Reassay after a subdivided interval, once the water has settled.
    // Refitting the measured pathways on each short retry lets changing
    // uptake flip the winner on every subdivision. CellBudget
    // still evaluates substrate availability, ATP and growth throughout.
    // Keep the opening pulse's separate deep-ocean mixing checkpoint.
    if (this.stepLeft ? this.firstInterval : remaining !== STEP) {
      for (const s of this.everyone()) this.freshen(s);
    }
    if (this.stepLeft) return true;
    // One opportunity per completed planetary interval. A smaller
    // chemistry step, rejected trial or worker retry cannot create strains.
    for (const [id, biome] of this.world.life) if (!this.inView(id))
      coloniseViruses(Rng(this.world.seed + '/phages/' + id + '/' + this.t), biome, id);
  }
  // The accepted solve already includes volcanic input and weathering.
  // Settle climate once with the resulting atmospheric composition.
  carbon() {
    this.climate.settle(this.t, this.air.c[CO2] * MIX(CO2), this.methane(), this.nitrous());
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
    const w = this.world, [, , W, H] = w.window(), area = W * H;
    for (const [k, l] of w.life) {
      const life = this.lives[k], here = this.living(k).filter(s => s.ex && s.pop > 0);
      const duration = h * this.turnover;
      const volume = plankton(k) ? this.world.F[0].length * M3_PER_SQUARE : 0;
      const site = this.near[k], at = site ? w.climate(site.x, site.y, null) : here.length ? here[0].ex.at : null; if (!at) continue;
      // Exchanging water carries free particles out of the habitat.
      // Transport removes a whole group at once, unlike individual decay.
      const washout = WATERS[k].exchangesPerYear * 1e6 * GEO.myr / this.turnover;
      const fade = l.strains.map(v => decay(v.p, at.T, at.pH, at.light, BIOME[k].silt) / LASTS + washout);
      const susceptible = l.strains.map(() => []), held = new Map(), exposed = [];
      const claims = [];
      for (const [s, born, , , starve] of life.going()) {
        const e = s.ex, fits = [];
        l.strains.forEach((v, j) => {
          if (!v.pop) return;
          let m = e.meets.get(v);
          if (!m) e.meets.set(v, (m = meeting(v.p, s, e, area, volume)));
          // Cache only the well-fed maximum. ATP supply varies with the water.
          if (m.beta) fits.push([j, { beta: m.beta, b: poweredBurst(v.p, e.scratch, m.b, e.ph) }]);
        });
        const [j, m, n] = fits.filter(([, m]) => m.b > 1).map(([j, m]) => [j, m, fade[j] / (m.beta * (m.b - 1))]).sort((a, b) => a[2] - b[2])[0] || [];
        // Residents and their potential surviving offspring compete for
        // attachment space. Use the initial rates just to allocate space,
        // claiming at the same pace on any step (claim). Life.census still
        // requires paid births and recycles displaced cells.
        const potential = s.pop * (1 + claim(Math.max(0, born - starve), h, this.turnover));
        // Solve the same loss law in the worker and on the main thread.
        // A phage can hold n hosts only if they replace aggregation losses.
        s.aggregation = volume ? aggregation(e.at?.T ?? at.T) / volume : 0;
        const growth = m ? born - starve - n * s.aggregation : 0;
        const fraction = growth > 0 ? n / potential : Infinity;
        claims.push({ s, growth, fits, j, m, n, potential, fraction });
      }
      // Only surface residents compete for attachment space. Reserve
      // space for phage-limited hosts before sharing out the rest.
      const budget = this.sites(k);
      let remaining = budget, demand = 0;
      if (!volume) {
        claims.sort((a, b) => a.fraction - b.fraction);
        for (let i = claims.length - 1; i >= 0; i--) {
          const c = claims[i];
          c.unit = feedingSquares(c.s.ex.ph);
          c.demand = demand += c.unit * c.potential;
        }
      }
      let share;
      for (const { s, growth, fits, j, m, n, potential, fraction, demand, unit } of claims) {
        // Reserve the physical attachment area rather than the number
        // of births predicted before the chemistry step. Solutes can
        // recover and yield faster growth during the accepted solve.
        share ??= volume ? 1 : remaining / demand;
        s.capacity = volume ? Infinity : share * potential;
        s.dying = 0;
        s.phageLimit = false;
        if (fraction <= Math.min(1, share)) {
          // A growing host can reach phage equilibrium within this step.
          // Thereafter new hosts replace lysed ones at the same rate.
          s.capacity = n;
          s.phageLimit = true;
          if (!volume) remaining = Math.max(0, remaining - n * unit);
          share = undefined;
          held.set(j, Math.max(held.get(j) || 0, growth / m.beta));
        } else {
          // A strain may invade the combined cohort even if each host
          // separately is below threshold. Each lysis uses one virion.
          for (const [i, f] of fits) if (f.b > 1) susceptible[i].push([f.beta, s.pop * (f.b - 1)]);
          if (fits.length) exposed.push([s, fits]);
        }
      }
      // A fading strain cannot infect at its initial density for half a
      // million years. Average its exponential approach to equilibrium.
      const mean = l.strains.map((v, j) => {
        const target = held.get(j) ?? 0, excess = v.pop - target;
        const x = fade[j] * duration;
        // Treat the burst cascade as brief relative to a geological
        // step. All progeny then decay for the same interval.
        if (!held.has(j) && susceptible[j].length) {
          const particles = outbreak(v.pop, susceptible[j], -Math.expm1(-x) / fade[j]);
          const pop = particles * Math.exp(-x);
          if (deferred) deferred.push([v, pop]); else v.pop = pop;
          return particles * (x ? -Math.expm1(-x) / x : 1);
        }
        const pop = target + excess * Math.exp(-x);
        if (deferred) deferred.push([v, pop]); else v.pop = pop;
        return target + excess * (x ? -Math.expm1(-x) / x : 1);
      });
      for (const [s, fits] of exposed) for (const [j, m] of fits) s.dying += mean[j] * m.beta;
    }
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
  births() {
    const kin = this.kin();
    for (const [k, l] of this.world.life) {
      // Visible biomes already record the individual cells in World.step.
      this.lives[k].commit(this.inView(k) ? null : l);
      if (kin?.mass && kin.home.k === k && this.inView(k) && kin.pop < KIN_FEW) this.recruit(kin, KIN_FEW - kin.pop);
    }
  }
  // Between generations the species of biomes out of sight evolve, as those in sight do (World.evolve), having grown and shrunk as
  // they lived (turnover): one with less than half a cell to a window full dies out, and a common one may split, on the same odds as
  // in sight (split: World's SPLIT_MIN and SPLIT_ODDS). Kinds of virus come and go (virus.js drift).
  // Returns news of the planet, if any, for the list of what happened while the player divided.
  evolve(split) {
    const w = this.world, news = [];
    if (this.pendingStep) this.pendingStep.invalid = true;
    const tell = k => { if (!this.told[k]) { this.told[k] = 1; news.push({ text: PLANET_NEWS[k] }); } };
    if (this.sea.c[FE2] < LOW_IRON) tell('rusted');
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
      l.list = l.list.filter(s => s.pop >= 0.5 || this.lose(s));
      w.catchUp(l);
      if (!l.list.length) w.immigrate(k, l, false);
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
    if (this.oxicStart || this.climate.era === 'oxic') for (const b of BIOMES) {
      this.land.from[b.id] = this.oxicStart ? b.c : b.start;
      this.land.chem[b.id].set(this.land.from[b.id]);
    }
    this.told = this.oxicStart ? { rusted: 1, oxic: 1 } : {};
    this.climate.reset(era, this.t); this.ground();
    for (const s of this.everyone()) { s.mass = null; if (s.ex) this.found(s); }
  }

  save() {
    // A save is an inventory checkpoint. Keep concentrations at full
    // precision, especially where pressure also determines stored carbon.
    const o = a => Object.fromEntries(MEMORY.filter(i => a[i]).map(i => [CHEM[i].id, a[i]]));
    const extra = Object.fromEntries(this.core.filter(p => p !== this.air && p !== this.sea).map(p => [p.id,Array.from(p.c)]));
    const { crust, water, ...stocks } = this.inventory.mol;
    if (Object.keys(water).length > 1) stocks.water = water;
    const custom = Object.keys(extra).length || Object.keys(stocks).length ? { pools:extra, stocks:structuredClone(stocks) } : {};
    if (this.stepLeft) custom.stepLeft = this.stepLeft;
    if (this.stepLimit) custom.stepLimit = this.stepLimit;
    return { ...custom, ...(modName ? { modName } : {}), t: this.t, due: this.due, lifeScale: this.lifeScale, stock: STOCK, turnover: this.turnover, waterMol: this.waterMol, crustMol: { ...this.crustMol }, told: this.told, air: o(this.air.c), sea: o(this.sea.c), oxic: this.oxicStart || undefined, climate: this.climate.save() };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    if ((d.modName ?? '') !== modName) throw Error('Save uses different geology');
    this.due = d.due ?? 0;
    this.stepLeft = d.stepLeft ?? (d.t > 0 && d.t < STEP ? STEP - d.t : 0);
    this.stepLimit = d.stepLimit;
    this.catchup = this.due >= STEP ? 0 : null;
    // Before the physical clock, saves stored the fitted activity.
    // Use it only to recover the mass paid for under the old conversion.
    this.savedScale = d.lifeScale;
    this.lifeScale = d.stock === STOCK && d.lifeScale != null ? d.lifeScale : LIFE.scale;
    this.oxicStart = !!d.oxic;
    for (const b of BIOMES) this.land.from[b.id] = this.oxicStart ? b.c : b.start;
    this.t = d.t; this.next = this.t + SETTLE; this.told = d.told;
    this.climate.load(d.climate); this.ground();
    for (const pool of this.core) if (d.pools?.[pool.id]) pool.c.set(d.pools[pool.id]);
    for (const [id,values] of Object.entries(this.inventory.mol)) if (d.stocks?.[id]) Object.assign(values,d.stocks[id]);
    if (d.crustMol) Object.assign(this.crustMol, d.crustMol);
    this.waterMol = d.waterMol ?? this.waterMol;
    const fill = (pool, o) => { for (const k in o) pool.c[IX[k]] = o[k]; };
    this.forcing();
    // Saves omit zero concentrations, which can differ from era defaults.
    this.air.c.fill(0); this.sea.c.fill(0);
    fill(this.air, d.air); fill(this.sea, d.sea);
    this.climate.p = this.air.c[CO2] * MIX(CO2);
    this.climate.m = this.methane();
    this.climate.n = this.nitrous();
    this.updateSources(0);
  }
}

// What a biome's species do to its water, all of it out of sight: each what its exchange has it do (freshen), for as many cells as it
// has and as fast as the water lets them, and its dead, as many as are dying (deaths), coming apart into what they were built of and
// their stores (a species' mass), as cells in sight do (World.lyse).
class Life {
  #accepted = new Map();
  #pulse;
  #flux = new Float64Array(NF);
  #available = new Float64Array(NF);
  #before = new Float64Array(NF); // the substep's start, for refine()
  #per = new Float64Array(NF); // flux scale for each compound, this evaluation
  // One bit per compound (NF = 18). For larger sets a bit collision
  // only triggers an extra evaluation, never skipping a needed one.
  #limited = 0;
  #active = [];
  // Newton solves of the coupled bulk system (couple) carry each attached
  // population's log change as an unknown. #round marks one solve attempt.
  #round = 0;
  coupling = false;
  constructor(planet, k) { this.P = planet; this.k = k; this.pool = planet.water[k]; this.reads = [this.pool]; this.dead = planet.dead[k]; this.water = 0; }
  // Species IDs are local to the thread. Founder order within a biome
  // is seeded and shared by the two copies.
  opening() {
    return { water: this.water, rows: this.P.living(this.k).map(s => ({
      pop: s.pop, capacity: s.capacity, dying: s.dying, aggregation: s.aggregation, accepted: this.#accepted.get(s),
    })) };
  }
  matches({ rows }) {
    const living = this.P.living(this.k);
    return rows.length === living.length && living.every((s, i) =>
      s.pop === rows[i].pop && s.capacity === rows[i].capacity && s.dying === rows[i].dying &&
      s.aggregation === rows[i].aggregation);
  }
  acceptOpening({ water, rows }) {
    this.record(null, 0, false);
    this.water = water;
    this.P.living(this.k).forEach((s, i) => {
      if (rows[i].accepted) this.#accepted.set(s, rows[i].accepted);
    });
  }
  #prepare(assay) {
    if (assay.scratch?.q !== assay.q) {
      assay.scratch = new CellBudget(assay.q);
      assay.scratch.base = new Float64Array(NF);
    }
    return assay.scratch;
  }
  #concentrations() {
    const p = this.pool, available = this.#available;
    for (let i = 0; i < NF; i++) available[i] = p.amount(i) / p.depth;
    return available;
  }
  *going() {
    const available = this.#concentrations();
    for (const s of this.P.living(this.k, false)) {
      if (!(s.ex && s.mass && s.pop > 0)) continue;
      const ex = this.#prepare(s.ex);
      ex.evaluate(s.ex.c, available);
      yield [s, ex.rate, ex.net, ex.water, ex.starve];
    }
  }
  // Density in one patch for a single cell anywhere in this habitat.
  // Use the whole physical mixed layer, including patches outside the map.
  get oneCell() {
    return this.P.world.F[0].length * M3_PER_SQUARE / (this.P.cover[this.k] * ocean.area * ocean.mixedMetres);
  }
  // Integrate constant per-cell rates over the biological time represented
  // by this chemistry substep. At capacity, further births displace cells.
  // Keep the endpoint separate from gross counts (billions of turnovers).
  census(s, rate, starve, h, a = this.#accepted.get(s), trial = false) {
    const start = a?.pop ?? s.pop;
    const duration = h * this.P.turnover, net = rate - starve - (s.dying ?? 0);
    const limit = s.capacity ?? Infinity;
    const one = this.oneCell;
    const initial = start < one ? 0 : Math.min(start, limit);
    let pop = initial, seconds = initial * duration, change = initial - start;
    let excess = 0;
    if (initial && s.aggregation) {
      // dN/dt = net N − k N². Its integral gives the same cell-time
      // to food consumption, respiration, births and deaths. Only phages
      // can impose an additional finite limit on a suspended population.
      const k = s.aggregation, b = k * initial;
      const fill = net > k * limit
        ? Math.log1p((limit - initial) * net / (initial * (net - k * limit))) / net
        : Infinity;
      const t = Math.min(duration, fill), z = net * t;
      if (z > 40) {
        // A rare founder may still be far below equilibrium after 40
        // e-foldings. Evaluate log(1 + b expm1(z)/net) without overflow.
        const r = Math.log(b / net) + z + Math.log1p(-Math.exp(-z));
        const log = Math.max(0, r) + Math.log1p(Math.exp(-Math.abs(r)));
        seconds = log / k;
        pop = (net / k) * (-Math.expm1(-log)) / (-Math.expm1(-z));
        change += pop - initial;
      } else {
        const f = z ? Math.expm1(z) / net : t;
        seconds = Math.log1p(b * f) / k;
        pop = initial * Math.exp(z) / (1 + b * f);
        // Preserve trace uptake when the inventories are nearly equal.
        change += initial * ((net - b) * f / (1 + b * f));
      }
      if (t === fill) {
        pop = limit;
        change = limit - start;
        const held = (duration - t) * limit;
        seconds += held;
        excess = held * (net - k * limit);
      }
      excess += start - initial;
    } else if (initial && net) {
      // Adjacent populations can have the same rounded logarithm.
      // Subtracting rounded logs then gives zero time to reach capacity,
      // and dividing the apparent gain by a tiny net rate invents cell-time.
      // For large ratios use separate logs so the ratio cannot overflow.
      const fill = net <= 0 || limit === Infinity ? Infinity : (limit < 2 * initial
        ? Math.log1p((limit - initial) / initial)
        : Math.log(limit) - Math.log(initial)) / net;
      const t = Math.min(duration, fill);
      const z = net * t;
      let gain;
      if (trial && limit === Infinity && z > 1) {
        // Extrapolate along the tangent at one e-fold for Newton trials.
        // refine() subdivides before accepting a step in this regime.
        pop = initial * Math.E * z;
        gain = pop - initial;
      } else if (t === fill || z > 700) {
        // A tiny remnant can regrow even when exp(z) would overflow.
        pop = t === fill ? limit : Math.exp(Math.log(initial) + z);
        gain = pop - initial;
      } else {
        pop = initial * Math.exp(z);
        // Subtracting two large populations loses trace nutrient uptake
        // and gives the chemistry solver a discontinuous growth rate.
        gain = initial * Math.expm1(z);
      }
      change += gain;
      seconds = gain / net + (duration - t) * pop;
    }
    // A dwindling cohort can no longer reproduce once fewer than one
    // cell remains across the whole biome. Release its last biomass in
    // the same stock change used for the chemistry and death ledgers.
    if (pop < one) { pop = 0; change = -start; }
    const born = rate * seconds, dead = Math.max(0, born - change);
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    const intrinsic = s.aggregation ? Math.max(0, dead - excess) : (starve + (s.dying ?? 0)) * seconds;
    return { pop, seconds, born, dead, intrinsic, change, retired: old - left, left };
  }
  // Attached populations of at least a cell, which grow exponentially up
  // to their space (capacity) and decay below maintenance, solve for
  // their log change u with the chemistry. Suspended cells limit
  // themselves by aggregation and keep the census of the trial water.
  #couples(s, a) {
    const limit = s.capacity;
    return !s.aggregation && limit < Infinity && Math.min(a?.pop ?? s.pop, limit) >= this.oneCell;
  }
  // log(limit / initial), the largest log change, as census() finds it.
  #ceiling(limit, initial) {
    return limit < 2 * initial ? Math.log1p((limit - initial) / initial) : Math.log(limit) - Math.log(initial);
  }
  // The census law for the log change at the current rates.
  #target(s, rate, starve, h, a) {
    const initial = Math.min(a?.pop ?? s.pop, s.capacity);
    const z = (rate - starve - (s.dying ?? 0)) * (h * this.P.turnover);
    return Math.min(this.#ceiling(s.capacity, initial), z);
  }
  // census() for a population that changes by a factor exp(u) during the
  // substep at the current rates: if its growth reaches that population
  // early, further births displace cells (as at capacity); otherwise it
  // follows one exponential, whose cell-time is the logarithmic mean.
  // Both agree with census() when u satisfies the census law.
  #coupledCensus(s, rate, starve, h, a, u, floor = true) {
    const start = a?.pop ?? s.pop, limit = s.capacity, initial = Math.min(start, limit);
    const duration = h * this.P.turnover, net = rate - starve - (s.dying ?? 0);
    const top = this.#ceiling(limit, initial);
    let pop, gain;
    if (u >= top) { u = top; pop = limit; gain = limit - initial; }
    else { gain = initial * Math.expm1(u); pop = initial + gain; }
    const seconds = net > 0 && u > 0 && net * duration > u
      ? gain / net + (duration - u / net) * pop
      : (u ? duration * gain / u : duration * initial);
    let change = pop - start;
    if (floor && pop < this.oneCell) { pop = 0; change = -start; }
    const born = rate * seconds, dead = Math.max(0, born - change);
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    const intrinsic = (starve + (s.dying ?? 0)) * seconds;
    return { pop, seconds, born, dead, intrinsic, change, retired: old - left, left };
  }
  // How this population's fluxes (as flow() hands them over) change with
  // its log change at fixed rates, by a difference of the flux in flow().
  #slope(s, ex, h, a, previous, per) {
    const dR = ex.dR, initial = Math.min(a?.pop ?? s.pop, s.capacity), top = this.#ceiling(s.capacity, initial);
    if (ex.u < top && initial * Math.exp(ex.u) < this.oneCell) { dR.fill(0); return; }
    let d = 1e-7 * Math.max(1, Math.abs(ex.u));
    if (ex.u + d > top) d = -d;
    const { seconds, retired, change } = this.#coupledCensus(s, ex.rate, ex.starve, h, a, ex.u + d, false);
    for (let i = 0; i < NF; i++) {
      const body = ex.bodyAt(i), stock = retired * (previous[i] - body) - body * change;
      const v = seconds * ex.chemistry[i] + stock;
      dR[i] = ((v ? v / per[i] : 0) - ex.base[i]) / d;
    }
  }
  // The bulk solver's side of the coupled populations. Each population
  // adds one equation, G = u - U(water) = 0, to the rows of its own pool.
  // The solver eliminates it from each Newton step: its pool's block of
  // the Jacobian gains J_cu dU (schur), the right-hand side J_cu G
  // (adjust), and u then follows the linearized law (advance).
  couple(on) {
    this.coupling = on;
    if (on) this.#round++;
  }
  // Largest |G| relative to its tolerance: the law's own change across
  // the concentrations' tolerance (1e-8 of each limiting level), at least
  // 1e-8 of an e-fold. A population below one cell at both ends is gone.
  mismatch() {
    if (!this.coupling || this.#pulse) return 0;
    let worst = 0;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const G = ex.u - ex.U;
      if (!G) continue;
      const gone = Math.log(this.oneCell / Math.min(ex.prev?.pop ?? s.pop, s.capacity));
      if (ex.u < gone && ex.U < gone) continue;
      worst = Math.max(worst, Math.abs(G) / (1e-8 * (1 + (ex.sens ?? 0))));
    }
    return worst;
  }
  schur(J, N, H, h, delta, off) {
    if (!this.coupling || this.#pulse) return;
    const w = this.pool;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const dU = ex.dU ??= new Float64Array(NF), trials = ex.trials, dR = ex.dR;
      let sens = 0;
      for (let j = 0; j < NF; j++) {
        const d = delta[off + j];
        dU[j] = (ex.limited & (1 << j)) && d ? (trials[j] - ex.U) / d : 0;
        sens += Math.abs(dU[j] * w.level(j));
      }
      ex.sens = sens;
      for (let r = 0; r < NF; r++) {
        if (!dR[r]) continue;
        const f = h * dR[r] / H[off + r], row = (off + r) * N + off;
        for (let j = 0; j < NF; j++) if (dU[j]) J[row + j] -= f * dU[j];
      }
    }
  }
  adjust(F, h, H, off) {
    if (!this.coupling || this.#pulse) return;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      const G = ex.u - ex.U, dR = ex.dR;
      if (G) for (let r = 0; r < NF; r++) if (dR[r]) F[off + r] += h * dR[r] / H[off + r] * G;
    }
  }
  advance(moved, off) {
    if (!this.coupling || this.#pulse) return;
    for (const s of this.#active) {
      const ex = s.ex.scratch;
      if (!ex.coupled) continue;
      let u = ex.U;
      const dU = ex.dU;
      if (dU) for (let j = 0; j < NF; j++) if (dU[j]) u += dU[j] * moved[off + j];
      const initial = Math.min(ex.prev?.pop ?? s.pop, s.capacity);
      const top = this.#ceiling(s.capacity, initial), gone = Math.log(this.oneCell / initial);
      ex.u = Math.max(gone - 64, Math.min(top, u));
    }
  }
  // A newly settled lake can exhaust its standing food in a tiny part
  // of a step. Resolve that pulse locally, using the same census and
  // elemental fluxes on every substep. Only biology is integrated here.
  // Rain and gas exchange at the trial atmosphere predict what the cells
  // have access to. The coupled solve alone books these transfers.
  subcycle(h, rates) {
    const pool = this.pool, tol = this.P.activityTolerance;
    if (WATERS[this.k].exchangesPerYear || this.#accepted.size || !(tol > 0)) return;
    const local = new Life(this.P, this.k);
    const c = pool.c0.slice(), w = local.pool = new Pool(pool.id, c, pool);
    const flux = new Float64Array(NF), amount = new Float64Array(NF), end = new Float64Array(NF);
    const collect = (_, i, v) => { flux[i] = v; };
    local.flow(collect, false, undefined, h);
    if (!flux.some((v, i) => !CHEM[i].gas && c[i] > 0 && -v * h > tol * c[i] * w.holds(i))) return;
    const inputs = new Set();
    for (const s of local.#active) {
      const q = s.ex.q;
      for (const path of q.paths) for (const [i] of path.inputs) inputs.add(i);
      for (let i = 0; i < NF; i++) if (q.body[i]) inputs.add(i);
    }
    const source = new Float64Array(NF), k = new Float64Array(NF);
    for (const f of this.P.flows) if (f.a === pool && f.b === this.P.air) {
      if (!(f instanceof Transfer) || !f.independent) return;
      for (const i of f.compounds) {
        const pace = f.pace(i, pool.c0);
        if (f.flux && pace < 0) return; // a prescribed export depends on the initial stock
        source[i] += pace;
        k[i] += f.relaxation(i);
      }
    }
    // A coupled reaction may recycle an input, e.g. oxidation of H₂S
    // returns sulfate to sulfate reducers. Hold the other processes at
    // their solved rates while replaying from the original stocks.
    // Subtract the previous provisional biology and undo the gas
    // relaxation already included in rates at the trial endpoint.
    if (rates) for (const i of inputs) {
      source[i] = (rates[i] - this.#pulse.amount[i] / h) / w.holds(i) + k[i] * (pool.c[i] - pool.c0[i]);
    }
    // Evaluate biology at the start of each interval and linear gas
    // exchange implicitly. Halve on overdraw or rapid metabolic change.
    // Reserve half the tolerance for differences with the coupled solve.
    let dt = h, left = h;
    for (let tries = 0; left > 0; tries++) {
      if (tries === 1024 || !(dt > 0)) return;
      dt = Math.min(left, dt);
      flux.fill(0);
      local.flow(collect, false, undefined, dt);
      let valid = true;
      for (let i = 0; i < NF; i++) {
        const change = source[i] + k[i] * (pool.c0[i] - c[i]) + flux[i] / w.holds(i);
        end[i] = c[i] + change * dt / (1 + k[i] * dt);
        if (!(end[i] >= 0 && Number.isFinite(end[i]))) valid = false;
      }
      if (!valid || local.refine(dt, tol / 2, end)) { dt /= 2; continue; }
      local.record(null, dt, true);
      for (let i = 0; i < NF; i++) amount[i] += flux[i] * dt;
      c.set(end);
      left -= dt;
      dt *= 1.25;
    }
    // Compare like with like at the outer step. The last local
    // concentration can differ from backward Euler's response to the
    // mean uptake even when the atmosphere was constant throughout.
    const expected = pool.c0.slice();
    for (const i of inputs) expected[i] += (source[i] * h + amount[i] / w.holds(i)) / (1 + k[i] * h);
    this.#pulse = { expected, inputs, local, amount };
    return () => { this.#pulse = null; };
  }
  // Backward Euler would otherwise evaluate hundreds of thousands of
  // years of starvation in water that was initially full of food.
  // Compare available ATP and actual births. ATP use alone may jump
  // when different inputs limit copying, even at steady energy supply.
  refine(h, tol, compare = this.pool.c0) {
    if (this.#pulse) {
      // If other processes materially change any substrate, discard the
      // entire provisional history and take ordinary coupled steps.
      for (const i of this.#pulse.inputs) {
        const a = this.#pulse.expected[i], b = this.pool.c[i];
        if (Math.abs(a - b) > 1e-14 + tol / 2 * Math.max(a, b)) return true;
      }
      return false;
    }
    if (!this.#active.length) return false;
    const before = this.#before, w = this.pool, one = 1 / (h * this.P.turnover);
    for (let i = 0; i < NF; i++) before[i] = compare[i] * w.holds(i) / w.depth;
    for (const s of this.#active) {
      // A remnant from an older save returns its mass without feeding.
      if ((this.#accepted.get(s)?.pop ?? s.pop) < this.oneCell) continue;
      // Evaluate the start in a budget of its own: the residual's rates
      // and flags stay as the Jacobian trials that may follow need them.
      const { supplyATP, rate, starve } = s.ex.scratch, ex = this.#starting(s.ex);
      if (!s.aggregation && (s.capacity ?? Infinity) === Infinity && (rate - starve - (s.dying ?? 0)) * (h * this.P.turnover) > 1) return true;
      ex.evaluate(s.ex.c, before);
      // At short times, use a per-cell absolute tolerance in units
      // of a single copy. This handles very fast startup transients
      // without requiring the biology to resolve instantaneous chemistry.
      if (Math.abs(supplyATP - ex.supplyATP) > tol * Math.max(ex.q.upkeep, supplyATP, ex.supplyATP, one * ex.q.copyATP)
          || Math.abs(rate - ex.rate) > tol * Math.max(ex.q.limit, one)) return true;
    }
    return false;
  }
  #starting(assay) {
    if (assay.start?.q !== assay.q) assay.start = new CellBudget(assay.q);
    return assay.start;
  }
  // Jacobian trials only increase a single concentration. If no pathway
  // was limited by that input, all fluxes stay exactly as in the residual.
  // Keep the residual's flags intact throughout all the trials.
  unchanged(i) { return !!this.#pulse || !(this.#limited & (1 << i)); }
  flow(add, trial, compound, h = 1, smooth = 0) {
    if (this.#pulse) {
      const { amount } = this.#pulse;
      for (let i = 0; i < NF; i++) if (amount[i]) add(this.pool, i, amount[i] / h);
      return;
    }
    const w = this.pool, scale = h * this.P.squaresPerPopulation, per = this.#per;
    for (let i = 0; i < NF; i++) per[i] = scale * HOLDS[i];
    const available = trial ? this.#available : this.#concentrations();
    const original = trial ? available[compound] : 0;
    if (trial) available[compound] = w.amount(compound) / w.depth;
    // Sum in species order before handing each compound to the solver once.
    const total = this.#flux.fill(0);
    // Species and assays are fixed across all trials for a residual.
    const active = this.#active, trialBit = trial ? 1 << compound : 0;
    if (!trial) {
      this.#limited = 0;
      active.length = 0;
      for (const s of this.P.living(this.k, false)) {
        if (!(s.ex && s.mass && (this.#accepted.get(s)?.pop ?? s.pop) > 0)) continue;
        this.#prepare(s.ex);
        active.push(s);
      }
    }
    for (const s of active) {
      const ex = s.ex.scratch;
      // Unaffected species contribute their residual flux unchanged. Add
      // these in place so that rounding is identical to a full evaluation.
      if (trial && !(ex.limited & trialBit)) {
        for (let i = 0; i < NF; i++) total[i] += ex.base[i];
        continue;
      }
      const mask = ex.evaluate(s.ex.c, available, trialBit, smooth);
      // The booked population and per-cell composition are fixed across
      // the trials that follow a residual. Read them once, in the residual.
      if (!trial) {
        ex.limited = mask; this.#limited |= mask;
        ex.prev = this.#accepted.get(s);
        const old = s.replacing?.old, previous = ex.previous ??= new Float64Array(NF);
        for (let i = 0; i < NF; i++) previous[i] = old ? old[i] : s.mass[i] / s.pop;
      }
      const prev = ex.prev, previous = ex.previous;
      if (!trial) ex.coupled = this.coupling && this.#couples(s, prev);
      let step;
      if (ex.coupled) {
        // Over a geological substep, a food-limited population changes by
        // exp(net D): a tiny change in food moves it by many e-folds, and
        // at its attachment limit it stops responding at all. Solve for
        // the log change u with the chemistry instead, from the census
        // law u = min(log(limit / start), net D), which is linear in net.
        const U = this.#target(s, ex.rate, ex.starve, h, prev);
        if (trial) ex.trials[compound] = U;
        else {
          if (ex.round !== this.#round) {
            ex.round = this.#round; ex.u = U;
            ex.trials ??= new Float64Array(NF); ex.dR ??= new Float64Array(NF);
          }
          ex.U = U;
        }
        step = this.#coupledCensus(s, ex.rate, ex.starve, h, prev, ex.u);
      } else step = this.census(s, ex.rate, ex.starve, h, prev, true);
      const { seconds, retired, change } = step;
      for (let i = 0; i < NF; i++) {
        const body = ex.bodyAt(i);
        // All dead biomass returns to water. Use the net population change
        // and any change of composition to avoid subtracting gross turnover.
        const stock = retired * (previous[i] - body) - body * change;
        const v = seconds * ex.chemistry[i] + stock;
        const amount = v ? v / per[i] : 0;
        if (!trial) ex.base[i] = amount;
        total[i] += amount;
      }
      if (!trial && ex.coupled) this.#slope(s, ex, h, prev, previous, per);
    }
    if (trial) available[compound] = original;
    for (let i = 0; i < NF; i++) if (total[i]) add(w, i, total[i]);
  }
  // Only accepted substeps reach record(). Newton trials must never
  // change the population or the inventory of solvent.
  record(into, h = 0, more = false) {
    if (!more) {
      this.#accepted.clear(); this.water = 0;
      // Several substeps can reach the swimming window in one batch.
      if (!this.P.carryReleases) { this.dead.fill(0); this.P.excreted[this.k].fill(0); }
    }
    if (!h) return;
    if (this.#pulse) {
      const { local } = this.#pulse;
      this.#accepted = local.#accepted;
      this.water = local.water;
      this.#pulse = null;
      return;
    }
    for (const [s, rate, net, water, starve] of this.going()) {
      let a = this.#accepted.get(s);
      // Book the population the solved chemistry was balanced against.
      const ex = s.ex.scratch;
      const step = this.coupling && ex.coupled && ex.round === this.#round
        ? this.#coupledCensus(s, rate, starve, h, a, ex.u) : this.census(s, rate, starve, h, a);
      if (!a) this.#accepted.set(s, a = { born: 0, dead: 0, minutes: 0, retired: 0 });
      a.pop = step.pop; a.left = step.left;
      // Keep only net exports after the cell has supplied its own copy.
      for (const i of MADE) if (net[i] > 0) {
        a.exports ??= new Float64Array(NF);
        a.exports[i] += step.seconds * net[i];
      }
      a.minutes += step.seconds / 60;
      a.retired += step.retired;
      a.born += step.born;
      a.dead += step.dead;
      // Count direct mortality here. At commit, separate surplus deaths
      // at a phage equilibrium from resource or space displacement.
      a.intrinsic = (a.intrinsic || 0) + step.intrinsic;
      this.water += step.seconds * water / this.P.squaresPerPopulation;
    }
  }
  // Use the same surviving and newly built bodies for the inventory
  // check and the population commit, including replacement cohorts.
  #mass(s, pop, left, i) {
    const survivor = s.replacing ? left * s.replacing.old[i] : (left / s.pop) * s.mass[i];
    return survivor + Math.max(0, pop - left) * s.ex.q.body[i];
  }
  balance(b) {
    const area = this.P.cover[this.k] || 0, scale = area / this.P.squaresPerPopulation;
    for (const [s, { born, dead, pop, left }] of this.#accepted) {
      if (!born && !dead) continue;
      for (let i = 0; i < NF; i++) b.add(i, (this.#mass(s,pop,left,i) - s.mass[i]) * scale);
    }
  }
  commit(observed) {
    for (const [s, { born, dead: deaths, minutes, retired, pop, left, intrinsic, exports }] of this.#accepted) {
      if (exports) for (const i of MADE)
        this.P.excreted[this.k][i] += exports[i] / (this.P.squaresPerPopulation * HOLDS[i]);
      const body = s.ex.q.body;
      if (observed) {
        // Population is per representative window.
        // Do not train the proposed genome on its parent’s metabolism.
        const key = s.replacing ? (s.parentRecord ??= { source: s, g: s.replacing.from }) : s;
        const did = this.P.world.record(observed, key);
        did.t += minutes;
        did.up += born;
        did.dead += deaths;
        if (deaths > intrinsic) {
          const cause = s.phageLimit ? 'lysed' : 'displaced';
          did[cause] = (did[cause] || 0) + (deaths - intrinsic);
        }
      }
      if (!born && !deaths) continue;
      const r = s.replacing;
      if (deaths > retired) this.P.recordDebris(this.k, body, deaths - retired);
      if (retired) this.P.recordDebris(this.k, r ? r.old : s.mass, r ? retired : retired / s.pop);
      for (let i = 0; i < NF; i++) s.mass[i] = this.#mass(s,pop,left,i);
      s.pop = pop;
      if (r) {
        r.left = pop > 0 ? left / pop : 0;
        if (!r.left) {
          s.replacing = s.parentRecord = null;
          s.ex = null;
          this.P.freshen(s);
        }
      }
    }
    this.#accepted.clear();
  }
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
