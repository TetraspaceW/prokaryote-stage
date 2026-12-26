// Bind data-defined processes to the existing bulk solver. All unit
// conversions and reservoir lookups are shared across process definitions.
import { CHEM, IX, HOLDS } from './chem.js';
import { BIOMES, BIOME, sunlit } from './biomes.js';
import { MIX, GEO, NA, perSecond, deep } from './climate.js';
import { Transfer, Reaction } from './bulk.js';
import { clamp } from './util.js';
import { geology, definitions } from './geology.js';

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
// NOAA ocean volume and surface area, assuming a representative 50 m mixed layer.
export const OCEAN = Object.freeze(ocean);
// François and Gérard (1986), 4 m/year of upwelling. Zeebe & Wolf-Gladrow
// (2001), 4.2 m/day gas transfer velocity in open water.
export const RENEWAL = YEARS(OCEAN.mixedMetres / ocean.upwellingMetresYear);
export const KX = 1 / YEARS(OCEAN.mixedMetres / (ocean.gasMetresDay * 365.25));
const mixed = OCEAN.area * OCEAN.mixedMetres;
export const OCEAN_MOLES = OCEAN.m3 * 1000 / 0.01801528; // water at 1000 kg/m³
export const MOLES_PER_UNIT = NA * MIX(IX.o2) / HOLDS[IX.o2];
const molPerM3 = 1e5 / (8.314462618 * 298.15) * CHEM[IX.o2].sol[0] * 0.21 / BIOME.open.c[IX.o2];
export const AIR = NA * MIX(IX.o2) / (molPerM3 * mixed);
export const DEEP_DEPTH = (OCEAN.m3 - mixed) / mixed;
// Ferrous concentration in deep water at the start, independent of the size
// of the ocean. Hydrothermal supply starts at 7e11 mol/year (Kump & Seyfried
// 2005), declining with submarine volcanism (LAND).
const overridden = key => definitions.find(d => d.rate.override === key)?.rate;
export const IRON = { start: ocean.ferrousStart, volc: perSecond(FE2, overridden('volc')?.molYear ?? 0) / 4 };
const MINUTES = GEO.myr * 1e6 * 365.25 * 1440;
const SEA = ocean.sulfateStart;
const settlingTime = YEARS(days(ocean.mixedMetres / constants.settlingMetresDay));
// Reference inventories in mol C, FeS2, and Fe. Ozaki et al. (2022)
// give pyrite as mol S. Subtract its iron from the reduced iron in
// Lécuyer & Ricard (1999), table 3, Ronov & Yaroshevsky column.
export const MODERN_CRUST = Object.freeze(mapValues(geology.stocks, s => s.modernMol));
export const globalMol = MOLES_PER_UNIT / AIR;
// Annual mol of CH2O, FeS2 or FeO equivalent at modern O2. Products use the
// game's H2SO4 and Fe(OH)3 conventions. See tools/physical-rates.md.
const weathering = definitions.filter(d => d.type === 'stockPower');
const referenceDemand = weathering.reduce((sum,d) => sum + (d.rate.driver === 'o2' ? d.rate.molYear * d.cost : 0), 0);
const weatheringLifetime = referenceDemand ? TODAY / perSecond(O2, referenceDemand) : 1;
export const AIR_BUF = { o2: weatheringLifetime, ch4: YEARS(overridden('ch4')?.lifetimeYears ?? 27000) };
export const scaleWeathering = (v, driver) => driver === 'o2' ? v * weatheringLifetime / AIR_BUF.o2 : v;
// Ozone shades the ultraviolet. Its column, of today's, for oxygen at x of today's, as photochemical models roughly have it (Kasting &
// Donahue 1980; Segura et al. 2003): a fifth of today's at a thousandth of today's oxygen, half at a hundredth; and the share of the
// ultraviolet that reaches below it, a thousandth through today's
const column = x => 1.15 * Math.sqrt(x) / (Math.sqrt(x) + 0.15);
export const shade = o2 => Math.exp(-Math.log(1000) * column(Math.max(0, o2) / TODAY));
// Retain the oxygen dependence of the Goldblatt et al. fit, using its
// ratio to today's value. Below its domain extrapolate linearly to zero.
const GLW = [0.0030, -0.1655, 3.2305, -25.8343, 71.5398];
const omega = w => GLW.reduce((a, k) => a * w + k, 0);
const modern = omega(Math.log10(3.7e19));
export function burnsMethane(o2) {
  const mol = Math.max(0, o2) / TODAY * 3.7e19;
  return Math.min(1, mol / 1e8) * 10 ** (omega(Math.log10(clamp(mol, 1e8, 1e20))) - modern);
}
// Reference chemical lifetimes in modern air. --kox multiplies these rates.
export const BURN = { air: 1 };
const localBudgets = {};
for (const d of definitions) if (d.type === 'flux' && d.to === 'site')
  localBudgets[d.compound] = (localBudgets[d.compound] || 0) + d.rate.molYear;
export const ROCK_MOL_YR = Object.freeze(localBudgets);
export const ABIOTIC = Object.freeze(Object.fromEntries(definitions.filter(d => d.type === 'yield').map(d => [d.reaction,d.rate.molKg])));
// How much of gas i water at T °C holds against the air: real water's (sol in chem.js), in the game's units, which put as much oxygen in
// today's open sea as today's air gives it (biomes.js)
const SOL = BIOME.open.c[O2] / TODAY / CHEM[O2].sol[0];
export const solubility = (i, T) => { const [s, k] = CHEM[i].sol; return SOL * s * Math.exp(k * (1 / (T + 273.15) - 1 / 298.15)); };
// How many times as much of gas i water at pH holds as the gas itself, with its ion (pKa in chem.js). Only the gas itself crosses to the
// air, so water holds that many times more against the air, and trades with it that many times more slowly.
export const ions = (i, pH) => { const p = CHEM[i].pKa; return p ? 1 + 10 ** (p[1] * (p[0] - pH)) : 1; };
const bisulfide = pH => 1 - 1 / ions(H2S, pH);
const carbonate = pH => 1 / (1 + 10 ** (10.33 - pH) + 10 ** (16.68 - 2 * pH)), phosphate = pH => 1 / (1 + 10 ** (12.35 - pH) + 10 ** (19.55 - 2 * pH) + 10 ** (21.7 - 3 * pH));
const S0 = BIOME.open.start, FES = SEA * S0[H2S] * bisulfide(7.5), FECO3 = SEA * S0[CO2] * carbonate(7.5), VIV = SEA ** 3 * (S0[PHO] * phosphate(7.5)) ** 2;

const UNIT = HOLDS[FE2];
const helpers = {
  yearsRate: inverseYears, clamp01: x => clamp(x), shade, oxidation: burnsMethane,
  ironRate: n => perSecond(FE2, n), nitrogenRate: n => perSecond(IX.n2, n),
};
const fixed = mapValues({
  ...constants, FeS: FES, FeCO3: FECO3, vivianiteK: VIV, openOxygen: BIOME.open.c[O2],
  pyriteK: constants.pyriteConstant * (molPerM3 / 1000) * MINUTES * 60,
  hydrogenThreshold: constants.hydrogenMolM3 / (molPerM3 * HOLDS[IX.h2] / UNIT),
  minutes: MINUTES, molPerM3, airDepth: AIR, oceanVolume: ocean.m3, co2Mix: MIX(CO2),
  renewal: RENEWAL, gasVelocity: KX, settlingTime,
}, value => () => value);
const concentrations = mapValues(IX, i => q => q[i]);

// The physical-rate diagnostic evaluates the same expression as the solver.
export function oxygenLoss(fe2, pH) {
  const law = definitions.find(d => d.report === 'rust');
  return law ? law.k.bind({ ...fixed, fe2: () => fe2, pH: () => pH }, helpers)() : 0;
}

function readers(p, pool) {
  const b = BIOME[pool.id], c = p.climate;
  const pH = b ? () => b.pH + c.at[b.id].dpH : () => p.acidity();
  return {
    ...fixed, ...concentrations, pH, depth: () => pool.depth, oxidationScale: () => BURN.air,
    airOxygen: () => p.air.c[O2], oxygenEquilibrium: () => p.even(O2),
    sunlight: () => b ? sunlit(b.light * c.at[b.id].light) : 0,
    dic: pool === p.sea ? () => p.carbonate('open', p.air.c[CO2]) : q => q[CO2],
    sulfideIons: () => ions(H2S,pH()), carbonateFraction: () => carbonate(pH()), phosphateFraction: () => phosphate(pH()),
  };
}

// Infer trial dependencies from the same expression that provides the rate.
// Changes to ice, temperature, illumination and pH occur between solves.
function dependencies(p, pool, k) {
  const reads = [], modifiers = [];
  for (const key of k.used) {
    if (Object.hasOwn(IX,key)) modifiers.push(IX[key]);
    if (key === 'airOxygen' || key === 'dic' && pool === p.sea) {
      if (pool !== p.air && !reads.includes(p.air)) reads.push(p.air);
    }
    if (key === 'airOxygen') modifiers.push(O2);
    if (key === 'dic') modifiers.push(CO2);
  }
  return { reads, modifiers };
}

function kinetic(d, env) {
  const f = d.k.bind(env,helpers);
  if (!d.lifetime) {
    if (!d.k.used.every(key => Object.hasOwn(fixed,key))) return f;
    const value = f();
    return () => value;
  }
  const years = d.lifetime.bind(fixed)();
  if (!(years > 0)) throw Error('Invalid lifetime: ' + d.id);
  const duration = YEARS(years);
  return d.rate.override ? q => f(q) / AIR_BUF[d.rate.override] : q => f(q) / duration;
}

function nonnegative(rate, id) {
  if (!(rate >= 0 && Number.isFinite(rate))) throw Error('Invalid rate: ' + id);
  return rate;
}

// Keep every balance in reaction units. Convert rates expressed per
// molecule of an individual reactant, product or crustal element here.
function reaction(p, d, pool, env, area, name) {
  const { rx, rate:r, stock } = d;
  const route = {};
  for (const [id,where] of Object.entries(d.route || {}))
    route[IX[id]] = where === 'carbon' ? (pool === p.sea ? p.air : pool) : p[where];
  const options = { route, massAction:d.massAction, units:d.units };
  let rate;
  if (d.type === 'stockPower') {
    const i = IX[r.driver], capacity = r.molYear / (globalMol * YEARS(1));
    Object.assign(options, { perPatch:true, units:d.units * d.atoms, modifiers:[i], massAction:true });
    rate = q => {
      // Extrapolate linearly below the floor for a finite derivative at zero.
      const x = clamp(q[i] / r.reference);
      const supply = capacity * p.crustMol[stock] / MODERN_CRUST[stock] * p.supply[stock];
      return scaleWeathering(supply, r.driver) * (x * Math.max(x,r.floor) ** (r.order - 1));
    };
  } else {
    const k = kinetic(d,env);
    Object.assign(options,dependencies(p,pool,d.k));
    if (d.type === 'firstOrder') {
      const [i,n] = rx.reL.find(([i]) => i === IX[d.basis]);
      options.units = n;
      rate = q => q[i] * HOLDS[i] * nonnegative(k(q),d.id);
    } else if (d.type === 'yield') {
      const [,n] = rx.prL.find(([i]) => i === IX[r.product]);
      const capacity = r.kgYear * r.molKg / (area * n * MOLES_PER_UNIT * YEARS(1)) * AIR;
      rate = q => capacity * nonnegative(k(q),d.id);
    } else rate = q => nonnegative(k(q),d.id) * UNIT;
    // A mod may replace the rate law while inheriting the solver hint.
    if (d.predict === 'vivianite' && ['fe2','pho','vivianiteK','phosphateFraction'].every(k => d.k.used.includes(k)))
      p.predictions.push({ pool, pH: env.pH, predict: predictVivianite });
  }
  const proc = new Reaction(rx,pool,rate,options);
  proc.id = name;
  if (stock) {
    const withdrawal = d.type === 'stockPower';
    const share = pool === p.sea || pool === p.air ? 1 : p.cover[pool.id] || 0;
    const mol = (withdrawal ? -1 : 1) * d.units * d.atoms * share * globalMol;
    p.deposits.push({ stock, change: () => proc.ran * proc.depth * mol });
    if (withdrawal) p.weathering.push({ reaction:proc, stock, annual:r.molYear, driver:r.driver });
  }
  if (d.report === 'rust') {
    if (pool === p.sea) p.seaRust = proc;
    else p.rusting.push([proc,p.cover[pool.id] || 0]);
  }
  if (pool === p.air && d.type !== 'stockPower') p.sinks.push(proc);
  // Preserve accumulation order for the stiff solve. Mineral reactions
  // run alongside sedimentation, before the aqueous and gas reactions.
  (rx.abiotic ? p.flows : p.burns).push(proc);
}

function exchange(p,d,b,name) {
  const k = b.id, at = p.climate.at[k], pool = p.water[k];
  // Cache only the equilibrium parameters, never a trial concentration.
  const rates = [], ratios = [], dissolved = [], coefficients = [];
  let lastT, lastPH, lastExposure, lastIce;
  function refresh() {
    const t = Math.max(-1.8,b.T + at.dT), ph = b.pH + at.dpH;
    if (t === lastT && ph === lastPH && b.air === lastExposure && at.air === lastIce) return;
    lastExposure = b.air; lastIce = at.air;
    lastT = t; lastPH = ph;
    for (const { i,law } of d.channels) {
      if (law !== 'solubility' && !CHEM[i].gas) continue;
      dissolved[i] = ions(i,ph);
      ratios[i] = solubility(i,t) * dissolved[i];
    }
    for (const { i } of d.channels) coefficients[i] = rates[i]();
  }
  const eqs = [];
  for (const { i,law,k: formula } of d.channels) {
    const f = formula.bind({ ...fixed, exposure: () => b.air, iceExposure: () => at.air, dissolved: () => dissolved[i] });
    rates[i] = () => nonnegative(f(),d.id);
    if (law === 'carbonate') eqs[i] = v => p.carbonate(k,v);
    else if (law === 'solubility') eqs[i] = v => { refresh(); return ratios[i] * v; };
  }
  const eq = eqs.length ? (i,v) => eqs[i] ? eqs[i](v) : v : null;
  const t = new Transfer(name,pool,p[d.from],i => { refresh(); return coefficients[i] ?? 0; },
    { independent:true, of:d.of, share:p.cover[k] || 0, eq });
  if (d.from === 'air') p.trades.push([k,t]);
  p.flows.push(t);
}

// Both the step limiter and the actual buffered transfers consume this list.
function carbonProcess(p,d,name) {
  const c = p.climate, incoming = d.to === 'air';
  const rate = d.k.bind({
    ...fixed, temperature: () => c.Tm, temperature0: () => c.ref.Tm, ice: () => c.ice,
    pressure: () => c.p, pressure0: () => c.ref.p, free0: () => c.ref.free,
    deep: () => deep(c.Tm), deep0: () => c.ref.Td,
  });
  const annual = () => (incoming ? 1 : -1) * nonnegative(rate(),d.id);
  const flux = () => perSecond(CO2,annual()) * AIR;
  const t = d.rx ? new Reaction(d.rx,p.air,() => -flux() * HOLDS[CO2],
    { perPatch:true, units:d.rx.reL[0][1], massAction:true }) :
    new Transfer(name,p.air,p[incoming ? d.from : d.to],null,{ of:[CO2], flux });
  t.id = name;
  t.annual = annual;
  p.carbonFlows.push(t);
}

function track(p,t,d,i) {
  if (!d.stock) return;
  const area = t.a === p.sea || t.a === p.air ? 1 : p.cover[t.a.id] || 0;
  const count = CHEM[i].a[geology.stocks[d.stock].element];
  const mol = area * globalMol * HOLDS[i] * count;
  p.deposits.push({ transfer:t, stock:d.stock, change: () => -t.moved[i] * mol });
}

const saturatedPhosphate = (iron, fraction) => Math.sqrt(VIV / Math.max(1e-30, iron ** 3)) / fraction;
// Vivianite switches on at P = K Fe^(-3/2). A full Newton correction
// from below saturation can jump far into precipitation. In the other
// direction its tangent can still predict precipitation even after the
// proposed point has crossed back below saturation. In either case try
// the active side of the boundary, then solve the original equations.
function predictVivianite(c, pH, dx, offset) {
  const iron = c[FE2], next = iron + dx[offset + FE2], p = c[PHO] + dx[offset + PHO];
  if (!(next > 0 && p > 0)) return;
  const fraction = phosphate(pH), limit = saturatedPhosphate(iron, fraction);
  const active = c[PHO] > limit;
  if (active === (p > saturatedPhosphate(next, fraction))) return;
  if (active && p <= limit * (1 - 1.5 * dx[offset + FE2] / iron)) return;
  const atBoundary = Math.cbrt(VIV / (p * fraction) ** 2);
  dx[offset + FE2] = atBoundary * (1 + 8 * Number.EPSILON) - iron;
}

function supply(p,d,b,area) {
  const { i,stock } = d, annual = d.rate.molYear;
  const share = b ? (area ? (p.cover[b.id] || 0) / area : 0) : 1;
  const r = { source:d, share, vent:b?.vent, factor:1 };
  p.sourceRates.push(r);
  const base = area ? AIR * perSecond(i,annual) / area : 0;
  if (d.rate.override) return () => 4 * IRON.volc * AIR / area * r.factor;
  if (stock) return () => base * (p.crustMol[stock] / MODERN_CRUST[stock] * p.supply[stock] * r.factor);
  return () => base * r.factor;
}

// Combine only disjoint channels on identical routes. This retains the original
// solver order and leaves distinct accepted amounts for overlapping budgets.
function batchTransfers(p,items,b,name,env) {
  const first = items[0].d, source = first.type === 'flux';
  const from = first.from === 'site' ? p.water[b.id] : p[first.from];
  const to = first.to === 'site' ? p.water[b.id] : p[first.to];
  const forward = !source && !to.endless;
  const a = source || forward ? to : from, other = a === from ? to : from;
  const rates = [], of = [], reads = new Set(), depends = new Set();
  let independent = true;
  for (const { d,area } of items) {
    const indices = source ? [d.i] : d.of;
    if (source && area === null) continue;
    const k = source ? supply(p,d,b,area) : kinetic(d,env);
    if (!source) {
      const deps = dependencies(p,from,d.k);
      for (const v of deps.reads) reads.add(v);
      for (const i of deps.modifiers) depends.add(i);
      if (deps.modifiers.length) independent = false;
    }
    for (const i of indices) {
      of.push(i);
      depends.add(i);
      rates[i] = source ? k : () => nonnegative(k(from.c),d.id);
    }
  }
  const options = { independent, of, reads:[...reads], dependsOn:[...depends], share:b && (forward || to === p.space) ? p.cover[b.id] || 0 : 1 };
  if (source) options.flux = i => rates[i]();
  if (forward) options.flux = i => rates[i]() * from.c[i] * from.depth;
  const t = new Transfer(name,a,other,options.flux ? null : i => rates[i]?.() ?? 0,options);
  for (const { d,area } of items) if (area !== null) for (const i of source ? [d.i] : d.of) track(p,t,d,i);
  if (to === p.space) p.escapes.push(t);
  if (from === p.air && !forward) p.sinks.push(t);
  p.flows.push(t);
}

export function install(p,Life) {
  for (const k of ['flows','burns','weathering','sourceRates','deposits','sinks','escapes','rusting','trades','carbonFlows','predictions']) p[k] = [];
  p.lives = {};
  const area = new Map(definitions.map(d => [d, d.sites.length ? BIOMES.reduce((sum,b) =>
    sum + (d.sites.includes(b.id) ? p.cover[b.id] || 0 : 0),0) : 1]));
  // Expand local processes in map order, then global processes in declaration order.
  for (const b of [...BIOMES,null]) {
    const schedule = [], batches = [];
    for (const d of definitions) {
      const sites = b ? (d.sites.includes(b.id) ? [b.id] : []) :
        d.sites.length ? d.sites.filter(k => k === 'sea' || k === 'air') : [null];
      // Preserve empty site slots for a distributed flux batch.
      const empty = b && d.batch && d.type === 'flux' && d.to === 'site' && !sites.length;
      if (empty) sites.push(b.id);
      for (const site of sites) {
        const pool = b ? p.water[b.id] : p[site || d.from];
        const name = (d.batch || d.name || d.id).replaceAll('{site}',site);
        const item = { d,pool,name,area:empty ? null : area.get(d) };
        if (!d.batch) { schedule.push([item]); continue; }
        const indices = d.type === 'flux' ? [d.i] : d.of;
        let group = batches.find(g => g.name === name && g.from === d.from && g.to === d.to &&
          g.type === d.type && !indices.some(i => g.used.has(i)));
        if (!group) {
          if (batches.some(g => g.name === name)) item.name += ' ' + d.id;
          group = { name,from:d.from,to:d.to,type:d.type,used:new Set(),items:[] };
          batches.push(group);
          schedule.push(group.items);
        }
        if (!empty) for (const i of indices) group.used.add(i);
        group.items.push(item);
      }
    }
    for (const items of schedule) {
      const { d,pool,name,area:total } = items[0], env = readers(p,pool);
      if (d.type === 'climateFlux') carbonProcess(p,d,name);
      else if (d.rx) {
        if (d.type !== 'yield' || p.cover[b.id]) reaction(p,d,pool,env,total,b && d.rx.abiotic ? b.id + "'s " + name : name);
      } else if (d.type === 'biology') p.flows.push(p.lives[b.id] = new Life(p,b.id));
      else if (d.type === 'exchange') exchange(p,d,b,name);
      else batchTransfers(p,items,b,name,env);
    }
  }
  const ordered = [...p.flows, ...p.burns];
  p.burns = ordered.filter(t => t instanceof Reaction);
  p.flows = ordered.filter(t => !(t instanceof Reaction));
  return ordered;
}
