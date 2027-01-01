// Bind data-defined processes to the existing bulk solver. All unit
// conversions and reservoir lookups are shared across process definitions.
import { AtomBalance, CHEM, IX, NF, HOLDS } from './chem.js';
import { BIOMES, BIOME, sunlit } from './habitats.js';
import { MIX, GEO, NA, perSecond, deep, climateReference } from './climate.js';
import { System, Transfer, Reaction, tolerance } from './bulk.js';
import { clamp } from './util.js';
import { HYDROLOGY, INLAND_M3, OCEAN, RAIN_AREA, VENT_FLOW, WATERS } from './hydrology.js';
import { AVOGADRO } from './molecules.js';
import { solvent } from './reservoirs.js';
import { destination } from './geology-model.js';
import { geology, skyLaws, definitions, plan, chem, uvReach } from './geology.js';

const { ocean, constants } = geology;
const { fe2: FE2, o2: O2, h2s: H2S, co2: CO2, pho: PHO } = IX;
export const TODAY = 0.15;
const mapValues = (obj, f) => Object.fromEntries(Object.entries(obj).map(([k,v]) => [k,f(v)]));
// Physical inputs and their limitations are listed in tools/physical-rates.md.
// Convert durations once. Rates below are per simulation second.
export const YEARS = y => y / (GEO.myr * 1e6);
const inverseYears = years => 1 / YEARS(years);
const days = d => d / 365.25;
// One unit of depth is the area-weighted biome layer. Convert the atmosphere
// to the same units using O2's 25 C Ostwald coefficient and the ideal gas law.
// Modern ocean volume and area [@NOAAVolume, @NOAAArea] with an assumed 50 m mixed layer.
export { OCEAN };
// The default upwelling speed is 4 m/year [@Francois1986].
export const RENEWAL = YEARS(HYDROLOGY.renewalYears);
// Open-water gas transfer velocity of 4.2 m/day [@Zeebe2001].
export const KX = 1 / YEARS(OCEAN.mixedMetres / (ocean.gasMetresDay * 365.25));
const mixed = OCEAN.area * OCEAN.mixedMetres;
export const OCEAN_MOLES = OCEAN.m3 * 1000 / 0.01801528; // water at 1000 kg/m³
export const WATER_MOLES = OCEAN_MOLES + INLAND_M3 * 1000 / 0.01801528;
export const MOLES_PER_UNIT = NA * MIX(IX.o2) / HOLDS[IX.o2];
const molPerM3 = 1e5 / (8.314462618 * 298.15) * CHEM[IX.o2].sol[0] * 0.21 / ocean.referenceOxygen;
export const AIR = NA * MIX(IX.o2) / (molPerM3 * mixed);
export const DEEP_DEPTH = (OCEAN.m3 - mixed) / mixed;
// Ferrous concentration in deep water at the start, independent of the size
// of the ocean. High-temperature supply [@JohnsonMolnar2019] declines
// with submarine volcanism (LAND).
const overridden = key => definitions.find(d => d.rate.override === key)?.rate;
export const IRON = { start: ocean.ferrousStart, volc: perSecond(FE2, overridden('volc')?.molYear ?? 0) / 4 };
const MINUTES = GEO.myr * 1e6 * 365.25 * 1440;
const settlingTime = YEARS(days(ocean.mixedMetres / constants.settlingMetresDay));
// Reference inventories in mol C, FeS2, gypsum and Fe. Convert pyrite sulfur
// [@Ozaki2022, §2.5] to FeS2 and subtract its iron from the reduced
// iron in the Ronov & Yaroshevsky column [@Lecuyer1999, table 3].
export const MODERN_CRUST = Object.freeze(mapValues(geology.reservoirs.crust?.stocks ?? {}, s => s.modernMol));
export const globalMol = MOLES_PER_UNIT / AIR;
// Annual mol of C, FeS2 or FeO equivalent at modern O2. Products use the
// game's H2SO4 and Fe(OH)3 conventions. See tools/physical-rates.md.
// Component rates share a single modern carbon flux. The reference
// inventory consists entirely of the parent material (glycolaldehyde for kerogen).
const weathering = definitions.filter(d => d.stockDriven && !d.component);
const referenceDemand = weathering.reduce((sum,d) => sum + (d.rate.driver === 'o2' ? d.rate.molYear * d.cost : 0), 0);
const weatheringLifetime = referenceDemand ? TODAY / perSecond(O2, referenceDemand) : 1;
export const AIR_BUF = { o2: weatheringLifetime, ch4: YEARS(overridden('ch4')?.lifetimeYears ?? 27000) };
// Terrestrial exposure scales with erosion [@Ozaki2019Fe, eqs. S44–S45].
// AIR_BUF remains the modern reference, independent of the scenario.
const erosion = constants.erosionPgYear / constants.modernErosionPgYear;
export const scaleWeathering = (v, driver) => driver === 'o2' ? v * erosion * weatheringLifetime / AIR_BUF.o2 : v;
// One air inventory counts both sides of 3 O₂ ⇌ 2 O₃ in O₂ equivalents.
// 300 Dobson units today, 2.69e20 molecules/m² per DU [@NASADobson].
// Spread the column over the whole planet, including land.
const MODERN_DU = geology.photochemistry.modernDU;
const molPerDU = 2.69e20 * 5.1e14 / AVOGADRO;
const ozoneCost = 1.5 * MODERN_DU * molPerDU / (TODAY * NA * MIX(O2));
const freeToday = 1 - ozoneCost;
if (!(freeToday > 0)) throw Error('Invalid geology: modernDU exceeds the oxygen inventory');
const { ozoneHalfPAL, modernUV } = constants;
const skyInputs = {
  ...mapValues({ ...constants, freeToday }, value => Object.assign(() => value, { constant:value })),
  incidentUV:s => s.incident, ozone:s => s.ozone, freeOxygen:s => s.free,
};
const lightLaw = skyLaws.uv.bind(skyInputs), oxygenLaw = skyLaws.oxygenAvailability.bind(skyInputs);

// Fast photostationary balance. Formation needs incident UV and free O₂
// and saturates as the available photons are absorbed. Loss is first order
// in the ozone column z. The assumed half-saturation gives ~102 DU at
// 1% PAL, within the range of models compared by Ji et al. [@Ji2023].
export function photochemistry(total, incident = 1) {
  const x = Math.max(0, total) / TODAY;
  const production = incident * (1 + ozoneHalfPAL / freeToday);
  // x = free + ozoneCost * z, z = production * free / (free + K).
  // Use the positive root without subtracting nearly equal terms at low O₂.
  const b = ozoneHalfPAL + ozoneCost * production - x;
  const root = Math.sqrt(b * b + 4 * ozoneHalfPAL * x);
  const free = b >= 0 ? 2 * ozoneHalfPAL * x / (root + b) : (root - b) / 2;
  const z = production * free / (free + ozoneHalfPAL);
  const state = { incident, ozone:z, free };
  const uv = nonnegative(lightLaw(state),'uv');
  const oxygenAvailability = nonnegative(oxygenLaw(state),'oxygenAvailability');
  return Object.freeze({ total, incident, o2:free * TODAY, ozoneDU:z * MODERN_DU, uv, oxygenAvailability });
}

// Keep the original single-argument expression helpers for mods and
// diagnostics at unit incident UV. Live rates share the planet's trial sky.
export const shade = o2 => photochemistry(o2).uv;
export function burnsMethane(o2) {
  const sky = photochemistry(o2);
  return sky.uv / modernUV * sky.oxygenAvailability;
}
// Reference chemical lifetimes in modern air. --kox multiplies these rates.
// The default cold-water reactions omit direct uncatalysed CH₄ and H₂ oxidation
// because of kinetic barriers [@Sato2023, @Carbol2005]. Microbial routes remain.
export const BURN = { air: 1 };
const localBudgets = {};
// The opening gas cap uses the reference supply from both direct transfers
// and fluxes specified in moles of a local reaction product.
for (const d of definitions) if (d.type === 'flux') {
  const basis = d.basisTerm;
  if (d.to !== 'site' && !(basis?.id === 'site' && basis.n > 0)) continue;
  const product = d.compound ?? d.basis;
  const annual = d.retention ? erosion * d.retention.rate.molYear : d.rate.molYear;
  localBudgets[product] = (localBudgets[product] || 0) + annual;
}
export const ROCK_MOL_YR = Object.freeze(localBudgets);
export const ABIOTIC = Object.freeze(Object.fromEntries(definitions.filter(d => d.type === 'yield').map(d => [d.reaction,d.rate.molKg])));
// Adjust the gas solubility at 25 °C [@Sander2015] to water temperature T.
// Scale so today's air equilibrates with the fixed open-water O₂ reference.
const SOL = ocean.referenceOxygen / TODAY / CHEM[O2].sol[0];
export const solubility = (i, T) => { const [s, k] = CHEM[i].sol; return SOL * s * Math.exp(k * (1 / (T + 273.15) - 1 / 298.15)); };
// How many times as much of gas i water at pH holds as the gas itself, with its ion (pKa in data/molecules.json). Only the gas itself crosses to the
// air, so water holds that many times more against the air, and trades with it that many times more slowly.
export const ions = (i, pH) => { const p = CHEM[i].pKa; return p ? 1 + 10 ** (p[1] * (p[0] - pH)) : 1; };
const carbonate = pH => 1 / (1 + 10 ** (10.33 - pH) + 10 ** (16.68 - 2 * pH));
// Siderite equilibrium for seeded growth [@Jiang2022]. One divalent
// carbonate ion per Fe²⁺. Convert the molar activity product only once.
const FECO3 = 10 ** -constants.sideritePK / (molPerM3 / 1000) ** 2;
// FeS + 2 H⁺ ⇌ Fe²⁺ + H₂S, log K = 3.5 [@Rickard2006]. Express the
// Fe²⁺ × HS⁻ threshold at pH 7.5 in model units, before the seawater correction.
// Mods without HS⁻ speciation retain their zero bisulfide threshold.
const FES = CHEM[H2S].pKa ? 10 ** (3.5 - CHEM[H2S].pKa[0] - 7.5) / (molPerM3 / 1000) ** 2 : 0;
// Vivianite equilibrium at 25 °C [@Brady2022]. Express Ksp in model
// concentration units using three Fe²⁺ and two orthophosphate activities.
// Approximate the dominant HPO₄²⁻ ion with the same divalent correction
// as Fe²⁺. We omit ion pairs and changes in salinity.
const VIV = 10 ** -constants.vivianitePK / (molPerM3 / 1000) ** 5;
const phosphate = (pH, gamma) => 1 / (1 + 10 ** (12.35 - pH) / gamma
  + 10 ** (19.55 - 2 * pH) + 10 ** (21.7 - 3 * pH));

const UNIT = HOLDS[FE2];
const helpers = {
  yearsRate: inverseYears, clamp01: x => clamp(x), shade, oxidation: burnsMethane,
  ironRate: n => perSecond(FE2, n), nitrogenRate: n => perSecond(IX.n2, n),
};
const fixed = mapValues({
  ...constants, ...climateReference, ventFlow:VENT_FLOW, deepVolume:ocean.m3 - mixed,
  bottomVolume:WATERS.sea.volumeM3, openOxygen:ocean.referenceOxygen,
  pyriteK: constants.pyriteConstant * (molPerM3 / 1000) * MINUTES * 60,
  hydrogenThreshold: constants.hydrogenMolM3 / (molPerM3 * HOLDS[IX.h2] / UNIT),
  minutes: MINUTES, molPerM3, airDepth: AIR, oceanVolume: ocean.m3, co2Mix: MIX(CO2),
  renewal: RENEWAL, gasVelocity: KX, settlingTime, rainArea: RAIN_AREA,
}, value => Object.assign(() => value, { constant: value }));
// The expression compiler reads a marked concentration directly.
const concentration = i => Object.assign(q => q[i], { index: i });
const concentrations = mapValues(IX, concentration);

// The physical-rate diagnostic evaluates the same expression as the solver.
export function oxygenLoss(fe2, pH) {
  const law = definitions.find(d => d.report === 'rust');
  return law ? law.k.bind({ ...fixed, fe2: () => fe2, pH: () => pH }, helpers)() : 0;
}

// Acid dissociation and mineral speciation are constant through a
// Newton solve. Cache by pH rather than by step, including during probes.
function atPH(pH, calculate) {
  let last, value;
  return () => {
    const x = pH();
    if (x !== last) { last = x; value = calculate(x); }
    return value;
  };
}

function readers(p, pool) {
  const b = BIOME[pool.id], c = p.climate;
  // pace() can probe an alternative air inventory, including at startup.
  const sky = pool === p.air ? q => p.sky(q[O2]) : () => p.sky();
  const pH = b ? () => b.pH + c.at[b.id].dpH : pool === p.sea || pool === p.air ? () => p.acidity() : () => pool.pH;
  // A seawater Fe²⁺ activity coefficient [@VandeVelde2021, table 3].
  // Approximate inland solutions and molecular H₂S as ideal.
  const gamma = pool === p.sea || WATERS[pool.id]?.marine ? 0.23 : 1;
  const vivianiteK = VIV / gamma ** 3;
  return {
    ...fixed, ...concentrations, FeS: () => FES / gamma, pH, depth: () => pool.wetDepth, oxidationScale: () => BURN.air,
    liquid: () => pool.liquid,
    thaw: () => p.sourceInterval ? (c.at[pool.id]?.thaw ?? 0) / p.sourceInterval : 0,
    exposedLand: () => p.k.exposedLand, FeCO3: () => FECO3 / gamma ** 2, vivianiteK: () => vivianiteK,
    airOxygen: () => p.air.c[O2], oxygenEquilibrium: () => p.even(O2),
    incidentUV: () => p.k.incidentUV, uv: q => sky(q).uv, oxygenAvailability: q => sky(q).oxygenAvailability,
    sunlight: () => b ? sunlit(b.light * c.at[b.id].light) : 0,
    uvReach: () => b ? uvReach(sunlit(b.light * c.at[b.id].light)) : 0, // the share of the UV above that gets into the water
    dic: concentration(CO2),
    sulfideIons: atPH(pH, x => ions(H2S, x)), carbonateFraction: atPH(pH, carbonate),
    phosphateFraction: atPH(pH, x => phosphate(x,gamma)),
  };
}

// Infer trial dependencies from the same expression that provides the rate.
// Changes to ice, temperature, illumination and pH occur between solves.
function dependencies(p, pool, k) {
  const reads = [], modifiers = [];
  for (const key of k.used) {
    if (Object.hasOwn(IX,key)) modifiers.push(IX[key]);
    const atmosphere = key === 'airOxygen' || key === 'uv' || key === 'oxygenAvailability';
    if (atmosphere) {
      if (pool !== p.air && !reads.includes(p.air)) reads.push(p.air);
    }
    if (atmosphere && !modifiers.includes(O2)) modifiers.push(O2);
    if (key === 'dic') modifiers.push(CO2);
  }
  return { reads, modifiers };
}

function kinetic(d, env, area) {
  if (d.k.used.includes('footprint')) env = { ...env, footprint: () => area };
  if (d.k.used.includes('receivingVolume')) {
    if (!area) return () => 0;
    const depth = env.depth;
    env = { ...env, receivingVolume: () => area * mixed * depth() };
  }
  const f = d.k.bind(env,helpers);
  if (!d.lifetime) {
    if (!d.k.used.every(key => Object.hasOwn(fixed,key))) return f;
    const value = f();
    return () => value;
  }
  const reference = d.basisTerm?.reference;
  const years = d.lifetime.bind(reference ? { ...fixed, modernMol: () => reference } : fixed)();
  if (!(years > 0)) throw Error('Invalid lifetime: ' + d.id);
  const duration = YEARS(years);
  return d.rate.override ? q => f(q) / AIR_BUF[d.rate.override] : q => f(q) / duration;
}

function nonnegative(rate, id) {
  if (!(rate >= 0 && Number.isFinite(rate))) throw Error('Invalid rate: ' + id);
  return rate;
}

const shareOf = (p,pool) => BIOME[pool.id] ? p.cover[pool.id] || 0 : 1;

// The solver uses concentration rows for solutes and a single accepted
// extent for all other terms. Keep coefficients in reaction units, even
// when the rate is given per molecule or per atom of the basis.
function routedReaction(p,d,pool,name,rate,options,maximum) {
  const share = shareOf(p,pool);
  const proc = new Reaction(d.rx,pool,rate,{ ...options, terms:d.terms, share });
  proc.definition = d;
  proc.maximum = maximum;
  proc.id = name;
  proc.area = share;
  for (const t of d.terms) {
    if (!t.stock) continue;
    const mol = t.n * t.atoms * share * globalMol;
    // Aggregate solvent extents with cellular water in patch units
    // before the single conversion to mol, in the original solver order.
    const change = t.stock === solvent ? null : () => proc.ran * proc.depth * mol;
    p.inventory.bind(t.stock,proc,mol * proc.depth / proc.units,change);
  }
  return proc;
}

const accountKey = path => path.slice(path.indexOf('.') + 1);

function reaction(p, d, pool, env, area, name) {
  const { rx, rate:r, basisTerm:basis } = d;
  const route = {};
  for (const t of d.terms) if (t.bulk && t.id !== 'site') {
    const id = destination(t,pool.id);
    const dest = id === pool.id ? pool : p.reservoirs[id];
    route[t.i] = dest;
    if (dest !== pool) env[t.compound] = () => dest.c[t.i];
  }
  const options = { route, massAction:d.massAction, units:d.units };
  let rate, maximum;
  if (d.stockDriven) {
    const i = IX[r.driver], capacity = r.molYear / (globalMol * YEARS(1));
    const account = p.inventory.accounts[basis.stock];
    Object.assign(options, { perPatch:true, units:d.units * basis.atoms, modifiers:[i],
      massAction:d.terms.every(t => t.n > 0 || !t.bulk || t.i === i) });
    // Normalise the laws to the measured flux at the reference concentration.
    // The Monod curve reaches half its asymptote at K times the reference
    // [@Ozaki2022, eqs. 96–97]. Reserve its full asymptote in the stock budget.
    const K = r.halfSaturation;
    const limit = K === undefined ? capacity : capacity * (1 + K);
    maximum = () => scaleWeathering(limit * account.mol / basis.reference, r.driver);
    rate = q => {
      const x = Math.max(0, (route[i]?.c ?? q)[i] / r.reference);
      if (d.type === 'stockRetention') return Math.min(maximum(), proc.limit) * clamp(d.fraction(x));
      if (K !== undefined) return maximum() * (x / (x + K));
      // Extrapolate the power law linearly below the floor for a finite slope at zero.
      const capped = Math.min(x, 1);
      return maximum() * (capped * Math.max(capped,r.floor) ** (r.order - 1));
    };
  } else if (d.type === 'flux') {
    const factor = forcing(p,d,BIOME[pool.id]);
    const base = area ? r.molYear / (globalMol * YEARS(1) * area) : 0;
    options.perPatch = true;
    maximum = rate = () => base * factor.value;
  } else {
    const k = kinetic(d,env,area);
    Object.assign(options,dependencies(p,pool,d.k));
    if (d.type === 'firstOrder' && basis.stock) {
      const account = p.inventory.accounts[basis.stock];
      options.perPatch = true;
      rate = q => area ? account.mol / (basis.atoms * globalMol * area) * nonnegative(k(q),d.id) : 0;
      if (d.k.used.every(key => key === 'footprint' || Object.hasOwn(fixed,key))) maximum = rate;
    } else if (d.type === 'firstOrder') {
      const i = basis.i;
      rate = q => (route[i]?.c ?? q)[i] * HOLDS[i] * nonnegative(k(q),d.id) * pool.liquid;
    } else if (d.type === 'yield') {
      const [,n] = rx.prL.find(([i]) => i === IX[r.product]);
      const throughput = r.kgYear === 'ventFlow' ? VENT_FLOW : r.kgYear;
      const capacity = throughput * r.molKg / (area * n * MOLES_PER_UNIT * YEARS(1)) * AIR;
      rate = q => capacity * nonnegative(k(q),d.id);
    } else rate = q => nonnegative(k(q),d.id) * UNIT * pool.liquid;
    // A mod may replace the rate law while inheriting the solver hint.
    if (d.predict === 'vivianite' && ['fe2','pho','vivianiteK','phosphateFraction'].every(k => d.k.used.includes(k)))
      p.predictions.push({ pool, predict: (c,dx,offset) =>
        predictVivianite(c,dx,offset,env.vivianiteK() / env.phosphateFraction() ** 2) });
  }
  const proc = routedReaction(p,d,pool,name,rate,options,maximum);
  if (d.stockDriven) p.weathering.push({ id:d.id, reaction:proc, stock:accountKey(basis.stock) });
  if (d.report === 'rust') {
    if (pool === p.sea) p.seaRust = proc;
    else p.rusting.push([proc,p.cover[pool.id] || 0]);
  }
  if (pool === p.air && !d.stockDriven && d.type !== 'flux') p.sinks.push(proc);
  // Preserve accumulation order for the stiff solve. Mineral reactions
  // run alongside sedimentation, before the aqueous and gas reactions.
  (rx.abiotic ? p.flows : p.burns).push(proc);
}

function exchange(p,d,b,name) {
  const k = b.id, at = p.climate.at[k], pool = p.water[k];
  // Cache only the equilibrium parameters, never a trial concentration.
  const rates = [], ratios = [], dissolved = [], coefficients = [];
  let lastT, lastPH, lastIce, lastLiquid;
  function refresh() {
    const t = Math.max(-1.8,b.T + at.dT), ph = b.pH + at.dpH;
    if (t === lastT && ph === lastPH && at.air === lastIce && pool.liquid === lastLiquid) return;
    lastLiquid = pool.liquid;
    lastIce = at.air;
    lastT = t; lastPH = ph;
    for (const { i,law } of d.channels) {
      if (law !== 'solubility' && !CHEM[i].gas) continue;
      dissolved[i] = ions(i,ph);
      ratios[i] = solubility(i,t) * dissolved[i];
    }
    for (const { i } of d.channels) coefficients[i] = rates[i]();
  }
  const { exchangesPerYear, sky, exposure } = WATERS[k];
  const mixing = exchangesPerYear / YEARS(1);
  const eqs = [];
  for (const { i,law,k: formula } of d.channels) {
    const f = formula.bind({ ...fixed, mixing: () => mixing, sky: () => Number(sky),
      exposure: () => exposure, iceExposure: () => at.air, dissolved: () => dissolved[i] });
    // Transport through a fixed area depends on dissolved concentration.
    // Neither entrained clumps nor absent solvent multiply the throughput.
    const capacity = d.phase === 'dissolved' ? pool.capacity?.[i] ?? 1 : 1;
    rates[i] = () => nonnegative(f(),d.id) / (capacity * pool.liquid);
    if (law === 'carbonate') eqs[i] = v => p.carbonate(v);
    else if (law === 'solubility') eqs[i] = i === O2 && d.from === 'air' ?
      v => ratios[i] * p.sky(v).o2 : v => ratios[i] * v;
  }
  const eq = eqs.length ? (i,v) => eqs[i] ? eqs[i](v) : v : null;
  // Bulk evaluation refreshes the whole table once for all compounds.
  // Direct rate queries still see the latest temperature, pH and ice.
  const t = new Transfer(name,pool,p.reservoirs[d.from],i => { refresh(); return coefficients[i] ?? 0; },
    { independent:true, of:d.of, share:p.cover[k] || 0,
      eq: eq && ((i,v) => { refresh(); return eq(i,v); }),
      batch: { refresh, coefficients, eq } });
  if (d.from === 'air') {
    p.trades.push([k,t]);
    if (d.channels.some(c => c.law === 'carbonate')) p.carbonTrades.push(t);
  }
  p.flows.push(t);
}

// All carbon fluxes participate in the same implicit solve as gas exchange
// and metabolism. Weathering sees the trial CO₂ pressure. Temperature
// and ice are held at their opening values, as for the other processes.
function carbonProcess(p,d,name) {
  const c = p.climate, incoming = d.to === 'air';
  const rate = d.k.bind({
    ...fixed, temperature: () => c.Tm, deep: () => deep(c.Tm),
    ice: () => c.ice, exposedLand: () => p.k.exposedLand,
    pressure: () => p.air.c[CO2] * MIX(CO2),
  });
  const annual = () => (incoming ? 1 : -1) * nonnegative(rate(),d.id);
  const flux = () => perSecond(CO2,annual()) * AIR;
  // The default pressure laws vanish with CO₂. A pressure-independent
  // weathering mod needs the ordinary substrate guard when the air empties.
  const t = d.rx ? routedReaction(p,d,p.air,name,() => -flux() * HOLDS[CO2],
    { perPatch:true, units:d.units, massAction:d.k.used.includes('pressure'), modifiers:[CO2] }) :
    new Transfer(name,p.air,p.reservoirs[d.boundary.id],null,{ of:[CO2], flux, independent:true, endpoints:{ [CO2]:d.boundary } });
  t.id = name;
  t.annual = d.rx ? () => Math.max(annual(),-t.limit * globalMol * YEARS(1)) : annual;
  p.flows.push(t);
}

const saturatedPhosphate = (iron, k) => Math.sqrt(k / Math.max(1e-30, iron ** 3));
// Vivianite switches on at P = K Fe^(-3/2). A full Newton correction
// from below saturation can jump far into precipitation. In the other
// direction its tangent can still predict precipitation even after the
// proposed point has crossed back below saturation. In either case try
// the active side of the boundary, then solve the original equations.
function predictVivianite(c, dx, offset, k) {
  const iron = c[FE2], next = iron + dx[offset + FE2], p = c[PHO] + dx[offset + PHO];
  if (!(next > 0 && p > 0)) return;
  const limit = saturatedPhosphate(iron, k);
  const active = c[PHO] > limit;
  if (active === (p > saturatedPhosphate(next, k))) return;
  if (active && p <= limit * (1 - 1.5 * dx[offset + FE2] / iron)) return;
  const atBoundary = Math.cbrt(k / p ** 2);
  dx[offset + FE2] = atBoundary * (1 + 8 * Number.EPSILON) - iron;
}

function forcing(p,d,b) {
  const f = { definition:d, vent:b?.vent, value:1,
    inputs:Object.entries(d.rate.inputs ?? {}).map(([k,path]) => [k,p.inventory.accounts[path]]) };
  p.sourceRates.push(f);
  return f;
}

function supply(p,d,b,area) {
  if (d.retention) {
    // The soil reaction and the river see the same trial O₂ and share
    // its single finite-stock reservation. The global process binds last.
    let rock;
    const units = area * HOLDS[d.i] * d.source.atoms;
    return () => {
      rock ??= p.weathering.find(w => w.id === d.retention.id).reaction;
      return units ? (Math.min(rock.maximum(), rock.limit) - rock.rate(p.air.c)) / units : 0;
    };
  }
  const f = forcing(p,d,b);
  const base = area ? AIR * perSecond(d.i,d.rate.molYear) / area : 0;
  if (d.rate.override) return () => 4 * IRON.volc * AIR / area * f.value;
  return () => base * f.value;
}

// A transfer between stocks (e.g. subduction) has no concentration
// row. Record only the time accepted by System, as for a bulk transfer.
class StockTransfer {
  constructor(p, d, name) {
    const factor = forcing(p,d);
    this.id = name;
    this.definition = d;
    this.reads = [];
    this.outputs = [];
    this.moved = new Float64Array(1);
    this.limit = Infinity;
    this.maximum = () => d.rate.molYear * factor.value / YEARS(1);
    for (const [term,sign] of [[d.source,-1],[d.sink,1]]) if (term.stock) {
      const n = sign * term.atoms;
      p.inventory.bind(term.stock,this,n,() => n * this.moved[0]);
    }
  }
  flow() {}
  amount(h) { return h ? Math.min(this.limit,this.maximum()) * h : 0; }
  record(_,h,more) {
    this.moved[0] = (more ? this.moved[0] : 0) + this.amount(h);
  }
}

// Combine only disjoint channels on identical routes. This retains the original
// solver order and leaves distinct accepted amounts for overlapping budgets.
function batchTransfers(p,items,b,name,env) {
  const first = items[0].d, source = first.type === 'flux';
  const from = first.from === 'site' ? p.water[b.id] : p.reservoirs[first.from];
  const to = first.to === 'site' ? p.water[b.id] : p.reservoirs[first.to] ?? p.water[first.to];
  if (BIOME[to.id]) env = { ...env, targetArea: () => shareOf(p,to) };
  const localExport = first.from === 'site' && !to.endless;
  const forward = !source && !to.endless && !localExport;
  const a = source || forward ? to : from, other = a === from ? to : from;
  const rates = [], of = [], endpoints = [], reads = new Set(), depends = new Set();
  let independent = true;
  for (const { d,area } of items) {
    const indices = source ? [d.i] : d.of;
    if (source && area === null) continue;
    const k = source ? supply(p,d,b,area) : kinetic(d,env,area);
    if (d.retention) {
      reads.add(p.air);
      depends.add(O2);
      independent = false;
    } else if (!source) {
      const deps = dependencies(p,from,d.k);
      for (const v of deps.reads) reads.add(v);
      for (const i of deps.modifiers) depends.add(i);
      if (deps.modifiers.length) independent = false;
    }
    for (const i of indices) {
      of.push(i);
      depends.add(i);
      const endpoint = endpoints[i] = source ? d.source : d.sinks[i];
      // Capacity is the ratio of total to dissolved inventory. A channel
      // transports either a phase or the whole stock, never both twice.
      const dissolved = 1 / (from.capacity?.[i] ?? 1);
      const part = d.phase === 'dissolved' ? dissolved : d.phase === 'particles' ? 1 - dissolved : 1;
      let rate = source ? k : () => nonnegative(k(from.c),d.id) * part;
      if (endpoint.stock) {
        const mol = shareOf(p,a) * globalMol * HOLDS[i] * endpoint.atoms;
        const channel = { limit:Infinity, maximum:source ? k : null };
        const change = () => -t.moved[i] * mol;
        // Unretained export debits the stock but its maximum was already reserved.
        p.inventory.bind(endpoint.stock,channel,d.retention ? 0 : source ? -mol : mol,change);
        if (source) rate = () => Math.min(channel.limit,k());
        else rate = () => {
          const loss = nonnegative(k(from.c),d.id) * part;
          return channel.limit < Infinity && from.c[i] > 0 ?
            Math.min(loss,channel.limit / (from.c[i] * from.holds(i))) : loss;
        };
      }
      rates[i] = rate;
    }
  }
  const share = other.endless ? (b && !source ? p.cover[b.id] || 0 : 1) : shareOf(p,a) / shareOf(p,other);
  const options = { independent, of, endpoints, reads:[...reads], dependsOn:[...depends], share };
  if (source) options.flux = i => rates[i]();
  if (localExport) options.eq = () => 0;
  if (forward) options.flux = i => rates[i]() * from.c[i] * from.holds(i);
  const t = new Transfer(name,a,other,options.flux ? null : i => rates[i]?.() ?? 0,options);
  t.phase = first.phase;
  if (to.escape) p.escapes.push(t);
  if (from === p.air && !forward) p.sinks.push(t);
  p.flows.push(t);
}

export function install(p,biology) {
  for (const d of definitions) if (d.type === 'biology') {
    const key = d.rate.call;
    if (!Object.hasOwn(biology,key) || typeof biology[key] !== 'function')
      throw Error('Missing biology callback '+key+' for '+d.id);
  }
  for (const k of ['flows','burns','weathering','sourceRates','sinks','escapes','rusting','trades','carbonTrades','predictions']) p[k] = [];
  p.lives = {};
  const area = new Map(definitions.map(d => [d, d.sites.length ? BIOMES.reduce((sum,b) =>
    sum + (d.sites.includes(b.id) ? (p.cover[b.id] || 0) * (d.weights?.[b.id] ?? 1) : 0),
    d.sites.filter(id => !BIOME[id]).length) : 1]));
  for (const { habitat:b, items:group } of plan) {
    const items = group.map(({ d,site,name,empty }) => ({
      d, name, pool:b ? p.water[site] : p.reservoirs[site], area:empty ? null : area.get(d) / (d.weights?.[site] ?? 1),
    }));
    const { d,pool,name,area:total } = items[0], env = readers(p,pool);
    if (d.type === 'climateFlux') carbonProcess(p,d,name);
    else if (d.rx) {
      if (d.type !== 'yield' || p.cover[b.id]) reaction(p,d,pool,env,total,b && pool !== p.sea && d.rx.abiotic ? b.id + "'s " + name : name);
    } else if (d.type === 'flux' && !d.sink.bulk) p.flows.push(new StockTransfer(p,d,name));
    else if (d.type === 'biology') {
      const life = biology[d.rate.call](p,b.id);
      const methods = ['flow','record','balance','commit','forecast','refine','going','opening','matches','acceptOpening'];
      if (life?.k !== b.id || life.pool !== pool || life.moved?.length !== NF || !Number.isFinite(life.water) ||
        !methods.every(k => typeof life[k] === 'function'))
        throw TypeError('Invalid biology binding '+d.rate.call+' for '+b.id);
      p.flows.push(p.lives[b.id] = life);
    } else if (d.type === 'exchange') exchange(p,d,b,name);
    else batchTransfers(p,items,b,name,env);
  }
  const ordered = [...p.flows, ...p.burns];
  p.burns = ordered.filter(t => t instanceof Reaction);
  p.flows = ordered.filter(t => !(t instanceof Reaction));
  return new PlanetSystem(p, ordered);
}

// System is also used for isolated numerical experiments. The planet has
// a closed set of operations. Account for every finite destination and
// convert per-patch rates back to the same total on both sides.
export class PlanetSystem extends System {
  constructor(p, operations) {
    // A column layer is both a habitat and a hub for neighbouring
    // waters. Its concentration rows occur exactly once, in the core.
    const sites = BIOMES.map(b => p.water[b.id]).filter(pool => !p.core.includes(pool));
    const pools = new Set([...sites, ...p.core]);
    const requirePool = pool => {
      if (!pools.has(pool)) throw TypeError('Unbound reservoir ' + pool?.id);
    };
    const seen = new Set();
    for (const op of operations) {
      if (seen.has(op)) throw TypeError('Duplicate operation ' + op.id);
      seen.add(op);
      if (op instanceof Reaction && op.terms) {
        requirePool(op.pool);
        for (const [i, n, dest] of op.channels) {
          requirePool(dest);
          const share = dest === op.pool ? 1 : shareOf(p,op.pool) / shareOf(p,dest);
          if (n !== op.of(i) / op.units * share) throw TypeError('Unbalanced route ' + op.id);
        }
      } else if (op instanceof Transfer) {
        requirePool(op.a);
        if (op.b.endless) {
          if (p.reservoirs[op.b.id] !== op.b || !op.compounds.every(i => op.endpoints?.[i]?.id === op.b.id))
            throw TypeError('Unbound boundary ' + op.b.id);
        } else {
          requirePool(op.b);
          if (op.share !== shareOf(p,op.a) / shareOf(p,op.b)) throw TypeError('Unbalanced transfer ' + op.id);
        }
      } else if (!(op instanceof StockTransfer) && p.lives[op.k] !== op) {
        throw TypeError('Unknown material operation');
      }
    }
    // The block solver can eliminate a local pool only if all its
    // neighbours are hubs. Promote the common receivers of local runoff,
    // drainage and settling without changing the saved column layout.
    const hubs = new Set(p.core);
    for (const t of operations) if (t instanceof Transfer && !t.b.endless && !hubs.has(t.a)) hubs.add(t.b);
    super(sites.filter(w => !hubs.has(w)), [...hubs], Object.freeze(operations));
    // Every operation here reads all pools it changes. Transfers read
    // both endpoints, reactions include all routed pools, and each
    // population acts only in its own water. Preserve process order.
    this.screens = this.readers;
    this.balance = new AtomBalance(chem);
    this.posted = new Float64Array(this.N);
    this.throughput = new Float64Array(this.N);
    this.offGrid = operations.filter(t => t instanceof Transfer && t.b.endless);
    this.solid = operations.filter(t => t instanceof StockTransfer);
    this.accounts = p.inventory.stocks.map(a => {
      const i = chem.findIndex(m => m.id === a.s.molecule);
      const units = i >= 0 && a.s.element ? chem[i].a[a.s.element] : 1;
      return { a, i, units };
    });
  }

  // The atom check alone cannot detect a credit to the wrong water.
  // Reconstruct each pool's change from the actual receipts, including
  // the other end of each transfer and every product of each reaction.
  #verifyPools(before) {
    const { posted, throughput, at, order } = this;
    posted.fill(0);
    throughput.fill(0);
    const add = (pool, i, amount) => {
      const r = at.get(pool) * NF + i;
      posted[r] += amount;
      throughput[r] += Math.abs(amount);
    };
    for (const op of this.procs) {
      if (op instanceof StockTransfer) continue;
      if (op instanceof Reaction) {
        const extent = op.ran * op.units * op.depth;
        for (const [i,n,pool] of op.channels) add(pool, i, n * extent / HOLDS[i]);
      } else if (op instanceof Transfer) {
        for (const i of op.compounds) {
          add(op.a, i, op.moved[i]);
          if (!op.b.endless) add(op.b, i, -op.share * op.moved[i]);
        }
      } else {
        for (let i = 0; i < NF; i++) add(op.pool, i, op.moved[i]);
      }
    }
    for (let k = 0; k < order.length; k++) for (let i = 0; i < NF; i++) {
      const r = k * NF + i, p = order[k], start = p.level(i, before[k][i]), end = p.level(i);
      const change = (end - start) * p.scale(i);
      const error = tolerance(end, start) * p.scale(i) + 1e-10 * throughput[r];
      if (!(Number.isFinite(error) && Math.abs(change - posted[r]) <= error))
        throw RangeError('Unbalanced planet step in ' + p.id + ' ' + CHEM[i].id + ': ' +
          change + ' vs ' + posted[r] + ' ± ' + error);
    }
  }

  // Check the proposal before committing it, including worker results.
  // Units are molecules per reference patch. Internal exchanges cancel.
  // Count the actual proposed changes in finite stores, including water.
  // Only untracked atoms cross a boundary. For instance, burying FeCO₃
  // charges the crustal Fe stock and exports its C and O to untracked rock.
  verify(p, before) {
    const b = this.balance;
    b.clear();
    for (let k = 0; k < this.order.length; k++) {
      const pool = this.order[k], area = shareOf(p,pool);
      for (let i = 0; i < NF; i++) {
        const start = pool.level(i, before[k][i]), end = pool.level(i);
        if (!(end >= 0 && Number.isFinite(end))) throw RangeError('Invalid inventory in ' + pool.id);
        const scale = area * HOLDS[i] * pool.scale(i);
        b.add(i, (end - start) * scale, tolerance(end,start) * scale);
      }
    }
    for (const { a, i, units } of this.accounts) {
      const change = (a.next - a.mol) / globalMol;
      const rounding = Number.EPSILON * Math.max(a.mol, a.next) / globalMol;
      if (i < 0) b.element(a.s.element, change, rounding);
      else b.add(i, change / units, rounding / units);
    }
    function outside(endpoint, i, amount) {
      if (endpoint.external || endpoint.retained) b.add(i, amount, 0, endpoint.retained);
    }
    for (const t of this.offGrid) for (const i of t.compounds)
      outside(t.endpoints[i], i, -t.moved[i] * HOLDS[i] * shareOf(p,t.a));
    for (const t of this.solid) {
      // Both solid accounts could balance even for a reversed transfer.
      // The rate and reservation are fixed across all accepted substeps.
      const d = t.definition, moved = t.moved[0], expected = t.amount(p.sourceInterval);
      if (!(moved >= 0 && Number.isFinite(expected) && Math.abs(moved - expected) <= 1e-10 * expected))
        throw RangeError('Invalid stock transfer: ' + t.id);
      outside(d.source, d.i, -moved / globalMol);
      outside(d.sink, d.i, moved / globalMol);
    }
    for (const r of this.reactions) {
      const extent = r.ran * r.depth * r.area;
      if (!(extent >= 0 && Number.isFinite(extent))) throw RangeError('Invalid reaction extent ' + r.id);
      for (const term of r.terms) if (!term.bulk) outside(term, term.i, term.n * extent);
    }
    for (const life of Object.values(p.lives)) life.balance(b, p.sourceInterval);
    b.check('planet step');
    this.#verifyPools(before);
  }
}
