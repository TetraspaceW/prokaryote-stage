// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it
// for good (Land.chem): the cells in view as they feed (world.js), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
// Beside life, everything that changes the planet's compounds is a transfer between pools or a reaction in one (bulk.js), and nothing
// comes from nowhere or goes nowhere: what one pool loses, another gains, save what rock and volcanoes give, and what is buried in rock
// or escapes to space. Each kind of process is one table, a reaction or a mineral to an entry, and what the era starts with is
// worked out from the same processes (ground).
//   Pools: each biome's water; the deep ocean, which only marine waters mix through; the air every biome shares; and the crust,
//   the mantle and space, which nothing here can use up or fill.
//   Geology, the only source of anything that life and sunlight do not make: volcanoes breathe out CO2 (climate.js) and hydrothermal
//   water brings ferrous iron to the sea; marine habitats receive geological inputs (rock, biomes.js) from vent fluid,
//   volcanic gas, seeps and rivers, sharing a global flux, and less of what is
//   reduced as the crust oxidizes (CRUST) and volcanism moves onto land (LAND); and oxygen weathers pyrite into sulfate, as silicate
//   rock weathers CO2 away (climate.js).
//   Exchange: marine waters mix through the deep ocean. Exposed water trades gases with the air as fast as its surface lets
//   it, quickly in open sunlit water and hardly at all in deep or buried water (biome air), towards as much as the gas's solubility
//   says water holds against the air (sol in chem.js); the deep sea exchanges gases through biome waters. CO2 dissolves as carbonate,
//   which is part of the air's own buffered store (climate.js). What the air holds that is no gas falls with rain (RAIN).
//   Sinks: hydrogen escapes to space, methane, ammonia and nitrous oxide break up in sunlight (LIGHT), and oxygen weathers rock (WEATHERING);
//   rust sinks to the bottom, as banded iron in the sea, carrying phosphate down with it (SCAVENGE); the dead's food that no one eats is
//   buried in mud; ferrous iron settles out wherever water holds more of it than it can with sulfide, as pyrite, with carbonate, as
//   siderite, and with phosphate, as vivianite, and sulfide turns rust to pyrite (MINERALS); gypsum settles out of the sea; and its floor
//   buries phosphate and ammonium, the phosphate less well where its water has no oxygen, which gives it back (KEPT).
//   Reactions: oxygen rusts ferrous iron, fast in alkaline water and hardly at all in acid, so acid water keeps its iron beside oxygen,
//   as it does today; and burns sulfide in water, plus methane and hydrogen in air. Sunlight rusts a little ferrous iron too,
//   making hydrogen; vent rock makes a little acetate, amino acids, fatty acids, methane and ammonia (ABIOTIC); and lightning fixes
//   nitrogen as nitrate, with the air's oxygen, or without it, CO2's (LIGHTNING).
//   Ozone, which oxygen in the air makes, shades the ultraviolet that breaks up ammonia and nitrous oxide and rusts iron (shade), and
//   that lets oxygen burn methane in the air (burnsMethane). Each biome's pH follows the carbon dissolved in it (climate.js), so life that draws
//   it down raises the pH, and with it how fast iron rusts and how much ammonia and sulfide water holds.
// The Archean sea starts rich in ferrous iron. Marine waters exchange iron with the deep sea. Both precipitation
// and oxidation draw it down, while hydrothermal sources and iron reducers replenish it. Oxygen can accumulate
// when production exceeds all sinks, including reduced gases and weathering. Hydrogen escape oxidizes the crust
// (CRUST), and the shift in volcanic activity onto land (LAND) reduces the submarine supply of reductants.
// Food (sugar, amino acids, fatty acids, nucleotides and acetate) comes only from life and the rock at vents: every cell that
// dies, in view or not, comes apart into what it was built of and what it had stored (flux, World.lyse); vent rock catalyses a little
// acetate, amino acids and fatty acids out of hydrogen (ABIOTIC); and life eats it again, or it is buried, some of the dead as they die
// (LIFE). Life out of sight takes what it takes in proportion to how much of it its water has, as cells do (Life). Most of a biome's sugar, amino acids and
// nucleotides is in the clumps of the dead (CLUMPS), which the window finds as welling patches and flakes, as often as its biome's life
// makes them (world.js). The window is a sample of its biomes, far too little of them to change them.
import { clamp } from './util.js';
import { CHEM, IX, NF, HOLDS, RX } from './chem.js';
import { OCEAN, VENT_FLOW, WATERS, COVER, RAIN_AREA, INLAND_M3 } from './hydrology.js';
import { BIOMES, BIOME, sunlit } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { CellBudget, feedingSquares, biomass, exchangePhenotype, express, fit, MIN_COPY_SECONDS } from './cell.js';
import { branch } from './species.js';
import { Climate, BACKGROUND, MIX, OUT, GEO, NA, buffered, perSecond } from './climate.js';
import { Pool, Transfer, Reaction, System } from './bulk.js';
import { decay, burst, poweredBurst, sweeps, grip, LASTS, drift } from './virus.js';

export { OCEAN };
export const DEPTH = 1; // the mixed layer defines one unit of water inventory per unit area
// Physical inputs and their limitations are listed in tools/physical-rates.md.
// Convert durations once. Rates below are per simulation second.
const YEARS = y => y / (GEO.myr * 1e6);
const inverseYears = years => 1 / YEARS(years);
const days = d => d / 365.25;
// Effective preservation from the deep organic pool, distinct from respiration
// by organisms and the fraction buried directly at death (LIFE.buried).
const ORGANIC_BURIAL = inverseYears(660 / 0.16); // Pg C / (Pg C per year)
// One unit of depth is the area-weighted biome layer. Convert the atmosphere
// to the same units using O2's 25 C Ostwald coefficient and the ideal gas law.
// NOAA ocean volume and surface area, assuming a representative 50 m mixed layer.
// François and Gérard (1986), 4 m/year of upwelling. Zeebe & Wolf-Gladrow
// (2001), 4.2 m/day gas transfer velocity in open water.
export const RENEWAL = YEARS(1 / WATERS.open.exchangesPerYear);
export const KX = 1 / YEARS(OCEAN.mixedMetres / (4.2 * 365.25));
const mixed = OCEAN.area * OCEAN.mixedMetres;
export const OCEAN_MOLES = OCEAN.m3 * 1000 / 0.01801528; // water at 1000 kg/m³
export const WATER_MOLES = OCEAN_MOLES + INLAND_M3 * 1000 / 0.01801528;
const MOLES_PER_UNIT = NA * MIX(IX.o2) / HOLDS[IX.o2];
const molPerM3 = 1e5 / (8.314462618 * 298.15) * CHEM[IX.o2].sol[0] * 0.21 / BIOME.open.c[IX.o2];
export const AIR = NA * MIX(IX.o2) / (molPerM3 * mixed);
const DEEP_DEPTH = (OCEAN.m3 - mixed) / mixed;
// Ferrous concentration in deep water at the start, independent of the size
// of the ocean. Hydrothermal supply starts at 7e11 mol/year (Kump & Seyfried
// 2005), declining with submarine volcanism (LAND).
export const IRON = { start: 0.4, volc: perSecond(IX.fe2, 7e11) / 4 };
const FE2 = IX.fe2, FE3 = IX.fe3, O2 = IX.o2, CH4 = IX.ch4, CO2 = IX.co2, SO4 = IX.so4, H2 = IX.h2, H2S = IX.h2s, N2 = IX.n2, N2O = IX.n2o, PHO = IX.pho;
const GLC = IX.glc, AA = IX.aa, FA = IX.fa, ACE = IX.ace, NUC = IX.nuc;
// François and Gérard (1986), eqs. 4–5: Fe(II) loss = k [Fe(II)] [O2] [OH-]^2.
// 25 °C reference, dilute solution (M ≈ mol/kg). Four Fe(II) per O2.
// Hold the alkaline end at pH 8, the upper limit of the quadratic regime
// measured at 25 °C by Millero et al. (1987). No iron saturation threshold.
const MINUTES = GEO.myr * 1e6 * 365.25 * 1440;
export function oxygenLoss(fe2, pH) {
  const hydroxide = 10 ** (Math.min(8, pH) - 14);
  return 1.09e15 * hydroxide ** 2 * (fe2 * molPerM3 / 1000) * MINUTES / 4;
}
const rusting = (pool, pH) => new Reaction('fe2+h2o+o2>fe3', pool,
  q => q[O2] * HOLDS[O2] * oxygenLoss(q[FE2], pH()), { massAction: true, modifiers: [] });
const SETTLE = 12; // seconds between settling one more biome the window has not been to
const STEP = 0.5; // minimum time between planetary updates
export const LOW_IRON = 0.02; // ferrous concentration, 5% of the original 0.4
const OXIC = 0.02, TODAY = 0.15; // oxygen in the air that counts as the Great Oxygenation; oxygen in today's air
// A common sinking velocity for aggregated iron particles, 5 m/day.
const SEA = 0.4, SINKS = YEARS(days(OCEAN.mixedMetres / 5));
const BANDED = 1 / (SINKS * DEEP_DEPTH);
// What the sea floor buries of what rock gives (ground): phosphate as apatite, and ammonium in clay. Sediments under water with no
// oxygen give back three quarters of the phosphate they would keep (Ingall & Jahnke 1994), so that more oxygen buries more phosphate
// and starves the life that makes it (Van Cappellen & Ingall 1996): they keep KEPT of it then, all once the sea has the oxygen of an
// oxygenated air (OXIC).
const KEPT = 0.25;
const APATITE = 0.5 * inverseYears(20000);
// Modern weathering fluxes (mol S/yr). Assume long-term evaporite
// input and burial balance at modern seawater sulfate (28 mmol/kg).
const EVAPORITES = 1.5e12;
const GYPSUM = inverseYears(0.028 * OCEAN.m3 * 1000 / EVAPORITES);
// Sediment delivery (kg/y) times ammonium partition coefficient (m³/kg).
const CLAY = inverseYears(OCEAN.m3 / (1.5e13 * 0.01));
// Existing P/Fe partition per concentration unit. Removal follows the
// actual local ferric settling flux, including during implicit substeps.
const SCAVENGE = 4;
// Reference inventories in mol C, FeS2, and Fe. Ozaki et al. (2022)
// give pyrite as mol S. Subtract its iron from the reduced iron in
// Lécuyer & Ricard (1999), table 3, Ronov & Yaroshevsky column.
const pyriteMol = 200e18 / 2;
export const MODERN_CRUST = Object.freeze({
  organic: 1250e18, pyrite: pyriteMol,
  ferrous: 2.36e22 * 0.0435 / 0.055845 - pyriteMol,
  ferric: 2.36e22 * 0.0168 / 0.055845,
});
const globalMol = MOLES_PER_UNIT / AIR;
// Annual mol of CH2O, FeS2 or FeO equivalent at modern O2. Products use the
// game's H2SO4 and Fe(OH)3 conventions. See tools/physical-rates.md.
const WEATHERING = [
  { name: 'sedimentary organic carbon oxidation', stock: 'organic', annual: 68e12 / 12, order: 0.5, oxygen: 1, water: 1, products: [[CO2, 1]] },
  { name: 'pyrite oxidation', stock: 'pyrite', annual: 1.3e12 / 2, order: 0.5, oxygen: 3.75, water: -3.5, products: [[SO4, 2], [FE3, 1]] },
  { name: 'ferrous mineral oxidation', stock: 'ferrous', annual: 4e12, order: 1, oxygen: 0.25, water: -1.5, products: [[FE3, 1]] },
];
// Keep --air-o2 as an optional override of the combined modern lifetime.
const weatheringLifetime = TODAY / perSecond(O2, WEATHERING.reduce((sum, w) => sum + w.annual * w.oxygen, 0));
export const AIR_BUF = {
  o2: weatheringLifetime, h2: YEARS(27000), ch4: YEARS(27000),
  nh3: YEARS(10), n2o: YEARS(0.12),
};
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
const BURNS = { 'h2s+o2>so4': inverseYears(days(3)), 'ch4+o2>co2+h2o': inverseYears(9.1), 'h2+o2>h2o': inverseYears(8.3) };
// Sulfide half-life 26 h in air-saturated seawater. No common abiotic
// cold-water rate for methane and hydrogen. Their microbial reactions remain.
const SULFIDE = Math.LN2 * inverseYears(days(26 / 24)) / BIOME.open.c[O2];
//   What sunlight breaks up, in AIR_BUF of what it acts on: high above any ozone (false), or under it, as much more slowly as it
// shades it (shade).
const LIGHT = { 'ch4+h2o>co2+h2': false, 'nh3>h2+n2': true, 'n2o>n2+o2': true };
//   Lightning fixes nitrogen with the oxygen it frees from the air it heats: [where that comes from, how much of it, how the nitrogen
// fixed goes with it, mol of nitrogen fixed a year then]. With oxygen, as the square root of it, as nitric oxide even with nitrogen and
// oxygen where it freezes out does: 5 Tg in today's air (Schumann & Huntrieser 2007). Without, with CO2's, giving back carbon monoxide,
// which water turns to CO2 and hydrogen: 2.5e5 per cm² each second at 0.1 bar of CO2 (Wong et al. 2017, in Ranjan et al. 2019),
// about a hundredth of what the CO2-rich early air fixed (Navarro-González, McKay & Nna Mvondo 2001), and in proportion to the CO2.
// mol N atoms/year. Both reaction extents are expressed in molecules of N2.
const LIGHTNING = { 'h2o+n2+o2>no3': [O2, TODAY, 0.5, 5e12 / 14], 'h2o+n2>h2+no3': [CO2, 0.1 / MIX(CO2), 1, 6.7e7] };

export const MEMORY = [...Array(NF).keys()];
const GAS = MEMORY.filter(i => CHEM[i].gas);
// What each compound could burn of oxygen, for each molecule, from its formula: what it would give up to have its carbon, hydrogen,
// sulfur, iron and phosphorus as oxidized as they go (CO2, water, sulfate, rust, phosphate), and its nitrogen as N2. Oxygen's is -1.
const RED = Float64Array.from(MEMORY, i => { const a = CHEM[i].a, n = k => a[k] || 0; return (4 * n('C') + n('H') - 2 * n('O') + 6 * n('S') + 3 * n('Fe') + 5 * n('P')) / 4; });
// The crust's reducing power, the hydrogen hourglass (Catling, Zahnle & McKay 2001; Zahnle, Catling & Claire 2013), in mol of oxygen it
// could burn. Hydrogen that escapes to space never comes back, and what it could have burnt is gone from the planet, which on Earth
// is the crust's to lose, the sea and air holding next to nothing beside it: so the store runs down by what escapes, and rock gives
// that much less of what is reduced (gives), the more methane and hydrogen life makes, the sooner. The Archean's escape, 7e12 mol a
// year with 1000 ppm of methane, oxidized the crust by about as much as it holds of oxygen beyond what its organic carbon accounts for,
// 2.5e21 mol (Catling 2014), which is how much the store holds as an era begins.
export const CRUST = { mol: 2.5e21 };
const STORE = () => CRUST.mol / (NA * MIX(O2)); // the same, as concentration of the air's oxygen
// Kump & Barley (2007) suggest a change from <20% to >70% subaerial
// eruptions. Use the onset of geographically widespread continental
// eruptions in Liebmann et al. (2022) for the timing. Their record does
// not measure global fluxes. Retain the original end members and 20 Myr
// smoothing time. The sensitivity to this choice is reported in tools/goe.md.
// Submarine volcanism supplies reduced vent gases and hydrothermal iron
// (Gaillard et al. 2011, Kump & Seyfried 2005). Land sources are separate.
const LAND = ago => 0.2 + 0.5 / (1 + Math.exp((ago - 2400) / 20));
// Of what a biome's dead come apart into out of sight, LIFE.buried sinks and is buried before anything eats it, as sediment keeps
// organic matter where it settles without oxygen; and with it stays the oxygen its making left.
// Use the cell energy budget's two divisions/day as the reference pace
// for a fastest copy. Slower cells keep their measured relative rates.
// One geological second spans many seconds of representative activity.
// scale fits total throughput. Only one cohort is alive at any instant.
export const TURNOVER = GEO.myr * 1e6 * 365.25 * 2 * MIN_COPY_SECONDS;
// Scale fitted before separating planetary areas from map frequencies. See tools/goe.md.
export const LIFE = { buried: 0.1, scale: 650 };
// Rain distributes non-gaseous products across exposed waters in proportion to their surface areas.
const RAINED = MEMORY.filter(i => !CHEM[i].gas), RAIN = inverseYears(days(5));
// What only life and the chemistry here make, which rock never gives: food. What of it reaches the sea uneaten is buried there, at
// ORGANIC_BURIAL, and some of the dead in each biome (LIFE).
const MADE = new Set([GLC, AA, FA, ACE, NUC]);
// Most of a biome's sugar, amino acids and nucleotides are in clumps of the dead, coming apart: the patches and flakes the window shows
// (world.js). Its water holds CLUMPS times what is dissolved in it, which is what the window's water settles back to.
export const CLUMPS = 2.5, CLUMPED = [GLC, AA, NUC];
// The player's lineage can recruit up to one representative per window
// while visible, provided its home water can supply the missing biomass.
export const KIN_FEW = 1;
// Source fluxes in mol/year. The vents' iron budget is already supplied
// through IRON.volc. Water at a vent is not a fresh rock source every turnover.
export const ROCK_MOL_YR = Object.freeze({
  pho: 2.8e10, fe2: 3e9, h2: 3e12, h2s: 5e10, so4: EVAPORITES + 8e11, ch4: 1e10, nh3: 1e9,
});
// Hydrothermal flow in kg/year and reference product yields in mol/kg.
// Limit synthesis by available hydrogen. Each extent still consumes the
// balanced reaction's substrates, including CO2, nitrogen and solvent.
export const ABIOTIC = Object.freeze({
  'co2+h2>ace+h2o': 1e-5, 'co2+h2+nh3>aa+h2o': 1e-6,
  'co2+h2>fa+h2o': 1e-5 * 0.7 ** 14, 'co2+h2>ch4+h2o': 2e-4, 'h2+n2>nh3': 1e-6,
});
// How much of gas i water at T °C holds against the air: real water's (sol in chem.js), in the game's units, which put as much oxygen in
// today's open sea as today's air gives it (biomes.js)
const SOL = BIOME.open.c[O2] / TODAY / CHEM[O2].sol[0];
export const solubility = (i, T) => { const [s, k] = CHEM[i].sol; return SOL * s * Math.exp(k * (1 / (T + 273.15) - 1 / 298.15)); };
// How many times as much of gas i water at pH holds as the gas itself, with its ion (pKa in chem.js). Only the gas itself crosses to the
// air, so water holds that many times more against the air, and trades with it that many times more slowly.
export const ions = (i, pH) => { const p = CHEM[i].pKa; return p ? 1 + 10 ** (p[1] * (p[0] - pH)) : 1; };
// Minerals that settle out of water that holds more of what they are made of than it can, in every biome and the sea, counted in runs
// as reactions are, by HOLDS[fe2] (UNIT): of: what each takes (and gives) for each one, from the water or, for carbon in the sea, from
// the air's buffered store that holds the sea's carbonate (climate.js); rate(c, pH, dic): how many form each second, in concentration,
// with dic the water's dissolved carbon.
//   Iron sulfide settles out of water that holds more ferrous iron and bisulfide than it can, which is less the more alkaline it is: an
// acid hot spring or black smoker holds both, and mixing them into the sea makes the smoker's black smoke. The Archean sea at large was
// saturated with it, its iron holding its sulfide down (FES, at the sea's pH, 7.5). Each second, PYRITE of the iron it holds beyond
// that, for each unit of sulfide, settles, and turns to pyrite, which takes a second sulfide and gives back hydrogen. Sulfide turns rust
// to pyrite too, as fast, whatever there is of either, as it does in mud today, where most pyrite is made of iron that rivers bring as
// rust (Canfield 1989): with less hydrogen left over, the rust having taken its oxygen already.
//   Siderite, iron carbonate, and vivianite, iron phosphate, remove the excess above saturation: of
// iron, against its carbonate, which there is more of the more carbon and the more alkaline the water; and of phosphate, against its
// iron and phosphate ions, which there are more of the more alkaline the water (pK 6.35, 10.33; 2.15, 7.2, 12.35). The Archean sea at
// large was saturated with both, as iron rich lakes are today (Matano: Crowe et al. 2008), and so held its iron and phosphate down.
const bisulfide = pH => 1 - 1 / ions(H2S, pH);
function pyriteRate(c, pH) {
  const hs = c[H2S] * bisulfide(pH);
  if (hs <= 0) return 0;
  const excess = Math.max(0, c[FE2] - FES * 10 ** (7.5 - pH) / hs);
  return PYRITE * excess * c[H2S] / ions(H2S, pH);
}
const carbonate = pH => 1 / (1 + 10 ** (10.33 - pH) + 10 ** (16.68 - 2 * pH)), phosphate = pH => 1 / (1 + 10 ** (12.35 - pH) + 10 ** (19.55 - 2 * pH) + 10 ** (21.7 - 3 * pH));
const S0 = BIOME.open.start, FES = SEA * S0[H2S] * bisulfide(7.5), FECO3 = SEA * S0[CO2] * carbonate(7.5), VIV = SEA ** 3 * (S0[PHO] * phosphate(7.5)) ** 2;
// Effective relaxation of supersaturation. The pyrite step includes
// conversion of the initial FeS precipitate. Use Rickard (1997) at
// 25 °C, 1.03e-4 L/(mol s) times molecular H2S. Supersaturated iron
// represents the reactive FeS precursor in this single-step model.
const PYRITE = 1.03e-4 * (molPerM3 / 1000) * MINUTES * 60;
const SIDERITE = inverseYears(2), VIVIANITE = inverseYears(days(10));
const UNIT = HOLDS[FE2];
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
const MINERALS = [
  { name: 'pyrite', stock: 'pyrite', of: [[FE2, -1], [H2S, -2], [H2, 1]], rate: pyriteRate },
  { name: 'pyrite from rust', stock: 'pyrite', of: [[FE3, -1], [H2S, -2], [H2, 0.5]], rate: (c, pH) => PYRITE * c[FE3] * c[H2S] / ions(H2S, pH) },
  { name: 'siderite', stock: 'ferrous', of: [[FE2, -1], [CO2, -1, 'carbon']], rate: (c, pH, dic) => SIDERITE * Math.max(0, c[FE2] - FECO3 / Math.max(1e-30, dic * carbonate(pH))) },
  { name: 'vivianite', stock: 'ferrous', of: [[FE2, -3], [PHO, -2]], predict: predictVivianite,
    rate: (c, pH) => VIVIANITE / 2 * Math.max(0, c[PHO] - saturatedPhosphate(c[FE2], phosphate(pH))) },
];
// Upper estimate for the planet-wide UV pathway under unshielded full
// illumination. Use the initial reference Fe inventory, independent of --iron.
const PHOTO = perSecond(FE2, 1e13) * AIR;

// The map locates representative habitat for the ecology, never planetary areas.
function survey(land) {
  const near = {};
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
    const s = land.site(i, j), b = s.b.id, d = i * i + j * j;
    if (!near[b] || d < near[b].d) near[b] = { s, d };
  }
  return Object.fromEntries(Object.entries(near).map(([k, v]) => [k, v.s]));
}

export class Planet {
  constructor(world) {
    this.lifeScale = LIFE.scale;
    this.waterMol = WATER_MOLES;
    this.world = world; this.land = world.land; this.t = 0; this.due = 0; this.turn = 0; this.next = SETTLE;
    this.told = {}; this.oxicStart = false; // told: the planet's news already told
    this.cover = COVER; this.near = survey(this.land);
    // Gross returns from dead cells over the last planet step, before
    // uptake by other cells. The window samples these without changing the pools.
    this.dead = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)]));
    this.climate = new Climate('archean', 0); this.land.clim = this.climate.at; // what the climate does to each biome's warmth, pH and light
    this.climate.carbon = k => this.land.chem[k][CO2] / this.land.from[k][CO2]; // each biome's pH follows its own carbon
    this.pools(); this.processes(); this.ground();
  }

  pools() {
    const P = (id, o) => new Pool(id, new Float64Array(NF), o);
    const capacity = MEMORY.map(i => CLUMPED.includes(i) ? CLUMPS : 1);
    const room = i => capacity[i];
    this.water = Object.fromEntries(BIOMES.map(b => [b.id, new Pool(b.id, this.land.chem[b.id], { depth: DEPTH, room })]));
    this.rock = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)])); // what each biome's rock gives its water each second (ground)
    this.sea = P('sea', { depth: DEEP_DEPTH, pH: 7.5 });
    this.air = P('air', { depth: AIR, room: (i, v) => (i === CO2 ? buffered(v * MIX(CO2)) : 1) });
    this.space = P('space', { endless: true }); // where hydrogen escapes to
    this.mantle = P('mantle', { endless: true }); this.crust = P('crust', { endless: true });
  }
  processes() {
    const { air, sea, climate: c } = this, flows = this.flows = [], burns = this.burns = [], lives = this.lives = {};
    // Record accepted transfers once, including the area of each biome.
    // The solver may evaluate a trial flux many times before accepting it.
    this.deposits = [];
    const track = (transfer, stock, i, count = 1) => {
      const area = transfer.a === sea ? 1 : this.cover[transfer.a.id] || 0;
      this.deposits.push({ transfer, stock, i, mol: area * globalMol * HOLDS[i] * count });
    };
    const predictions = [];
    const mineral = (m, pool, carbon, pH, dic) => {
      if (m.predict) predictions.push({ pool, pH, predict: m.predict });
      const name = pool === sea ? m.name : pool.id + "'s " + m.name;
      const of = m.of.map(([i, n, where]) => where === 'carbon' ? [i, n, carbon] : [i, n]);
      const t = new Transfer(name, pool, this.crust, null, {
        mineral: of, dependsOn: of.filter(([, n]) => n < 0).map(([i]) => i), reads: carbon === pool ? [] : [carbon],
        flux: () => m.rate(pool.c, pH(), dic()) * UNIT * pool.depth,
      });
      flows.push(t);
      // Each mole of Fe removed gives one mole of FeS2 or ferrous Fe.
      track(t, m.stock, m.of.find(([i]) => i === FE2 || i === FE3)[0]);
    };
    const ventArea = BIOMES.reduce((a, b) => a + (b.vent ? this.cover[b.id] || 0 : 0), 0);
    for (const b of BIOMES) {
      const k = b.id, w = this.water[k], cover = this.cover[k] || 0, T = () => Math.max(-1.8, b.T + c.at[k].dT), pH = () => b.pH + c.at[k].dpH;
      const { exchangesPerYear, sky } = WATERS[k], mixing = exchangesPerYear / YEARS(1);
      if (mixing) flows.push(new Transfer(k + ' and the sea', w, sea, i => i === CO2 ? 0 : mixing, { share: cover, independent: true }));
      const rock = new Transfer(k + "'s rock", w, this.crust, null, { independent: true, of: (b.rock || []).map(id => IX[id]), flux: i => this.rock[k][i] * this.gives(b, i) });
      flows.push(rock);
      track(rock, 'ferrous', FE2);
      // Water conditions stay fixed while the solver tries many gas pressures.
      const ratios = new Float64Array(NF), dissolved = new Float64Array(NF);
      let lastT, lastPH;
      const refresh = () => {
        const t = T(), ph = pH();
        if (t === lastT && ph === lastPH) return;
        for (const gas of GAS) if (gas !== CO2) {
          dissolved[gas] = ions(gas, ph);
          ratios[gas] = solubility(gas, t) * dissolved[gas];
        }
        lastT = t;
        lastPH = ph;
      };
      const rate = i => {
        const kx = sky ? KX * b.air * c.at[k].air : 0;
        // Dissolved carbon is in the buffered air–ocean reservoir.
        if (i === CO2) return kx + mixing;
        refresh();
        return kx / dissolved[i];
      };
      const eq = (i, v) => {
        if (i === CO2) return this.carbonate(k, v);
        refresh();
        return ratios[i] * v;
      };
      flows.push(this.exchange(k, new Transfer(k + ' and the air', w, air, rate,
        { independent: true, of: GAS, share: cover, eq })));
      if (sky) flows.push(new Transfer(k + "'s rain", w, air, null, { independent: true, share: cover, of: RAINED, flux: i => RAIN * air.c[i] * AIR / RAIN_AREA }));
      const bottom = new Transfer(k + "'s bottom", w, this.crust, i => (i === FE3 ? 1 / SINKS : 0), { independent: true, of: [FE3] });
      flows.push(bottom);
      track(bottom, 'ferric', FE3);
      flows.push(lives[k] = new Life(this, k)); // life out of sight, and its dead
      flows.push(new Transfer(k + "'s rust and phosphate", w, this.crust, i => i === PHO ? SCAVENGE * w.c[FE3] / SINKS : 0, { of: [PHO], dependsOn: [FE3, PHO] }));
      for (const m of MINERALS) mineral(m, w, w, pH, () => w.c[CO2]);
      // Fast aqueous oxidation and UV-driven iron oxidation.
      burns.push(this.rusts(rusting(w, pH), cover));
      burns.push(oxidizeSulfide(w));
      burns.push(new Reaction('fe2+h2o>fe3+h2', w, q => PHOTO * sunlit(b.light * c.at[k].light) * shade(air.c[O2]) * Math.min(1, q[FE2] / 0.4) * HOLDS[FE2] / 2, { reads: [air], massAction: true, modifiers: [O2] }));
      if (b.vent && cover) for (const [key, yieldPerKg] of Object.entries(ABIOTIC)) {
        const productCount = RX[key].prL[0][1];
        const capacity = VENT_FLOW * yieldPerKg / (ventArea * productCount * MOLES_PER_UNIT * YEARS(1)) * AIR;
        const hydrogen = 10 / (molPerM3 * HOLDS[H2] / UNIT); // 10 mmol/kg
        burns.push(new Reaction(key, w, q => capacity * Math.min(1, q[H2] / hydrogen), { modifiers: [] }));
      }
    }
    flows.push(new Transfer('hydrothermal iron', sea, this.mantle, null, { independent: true, of: [FE2], flux: () => 4 * IRON.volc * AIR * this.k.sea }));
    this.weathering = WEATHERING.map(({ name, stock, annual, order, oxygen, water, products }) => {
      const capacity = annual / (globalMol * YEARS(1));
      const transfer = new Transfer(name, air, this.crust, null, {
        dependsOn: [O2], mineral: [[O2, -oxygen], ...products.map(([i, n]) => [i, n, i === CO2 ? air : sea])],
        flux: () => capacity * this.crustMol[stock] / MODERN_CRUST[stock] * this.supply[stock]
          * weatheringLifetime / AIR_BUF.o2 * weathered(air.c[O2], order),
      });
      flows.push(transfer);
      return { transfer, stock, oxygen, waterPerOxygen: water / oxygen };
    });
    for (const m of MINERALS) mineral(m, sea, air, () => this.acidity(), () => this.carbonate('open', air.c[CO2]));
    flows.push(new Transfer('rust and phosphate settling', sea, this.crust, i => i === PHO ? SCAVENGE * sea.c[FE3] * BANDED : 0, { of: [PHO], dependsOn: [FE3, PHO] }));
    const floor = new Transfer('the sea floor', sea, this.crust, i => {
      if (i === SO4) return GYPSUM;
      if (i === FE3) return BANDED;
      if (i === PHO) return APATITE * this.kept();
      if (i === IX.nh3) return CLAY;
      return MADE.has(i) ? ORGANIC_BURIAL : 0;
    });
    flows.push(floor);
    track(floor, 'ferric', FE3);
    for (const i of MADE) track(floor, 'organic', i, CHEM[i].a.C);
    // Atmospheric losses to rock and space, photochemistry and lightning.
    const sinks = this.sinks = [
      new Transfer('hydrogen escaping', air, this.space, i => (i === H2 ? 1 / AIR_BUF.h2 : 0), { independent: true, of: [H2] }),
      ...Object.keys(BURNS).map(key => firstOrder(key, air, q => BURNS[key] * BURN.air * burnsMethane(q[O2]), true)),
      ...Object.keys(LIGHT).map(key => firstOrder(key, air, q => (LIGHT[key] ? shade(q[O2]) : 1) / AIR_BUF[CHEM[acting(RX[key])[0]].id], true)),
      ...Object.entries(LIGHTNING).map(([key, [ox, at, p, mol]]) => firstOrder(key, air, q => perSecond(N2, mol / 2) * (Math.max(0, q[ox]) / at) ** p / Math.max(q[N2], 1e-9))),
    ];
    for (const s of sinks) (s instanceof Transfer ? flows : burns).push(s);
    this.escapes = flows.filter(t => t.b === this.space); // what the crust's store loses (step)
    burns.push(this.seaRust = rusting(sea, () => this.acidity()));
    burns.push(oxidizeSulfide(sea));
    this.bulk = new System(BIOMES.map(b => this.water[b.id]), [sea, air], [...flows, ...burns]); // all at once, each step
    this.bulk.ptc = true; // same fallback as the calibration ensemble
    this.bulk.predict = dx => {
      for (const { pool, pH, predict } of predictions) predict(pool.c, pH(), dx, this.bulk.at.get(pool) * NF);
    };
    this.activityTolerance = 0.1; // maximum fractional change in ATP supply or copying capacity per substep
    const populations = Object.values(lives);
    this.bulk.refine = h => populations.some(life => life.refine(h, this.activityTolerance));
    // the slow carbon cycle, which runs in steps short enough for the climate to keep up with it (carbon)
    const co2 = mol => perSecond(CO2, mol) * AIR;
    this.carbonFlows = [
      new Transfer('volcanic CO2', air, this.mantle, null, { of: [CO2], flux: () => co2(OUT) }),
      new Transfer('weathering on land', air, this.crust, null, { of: [CO2], flux: () => -co2(c.weathering().land) }),
      new Transfer('weathering of the sea floor', air, this.crust, null, { of: [CO2], flux: () => -co2(c.weathering().floor) }),
    ];
  }
  // How much of what its rock gave as the era began a biome's rock gives of compound i: of what is reduced, as much less as the crust's
  // store has run down, and at vents, as the share of volcanism under the sea has fallen
  gives(b, i) {
    const available = i === FE2 ? this.crustMol.ferrous / MODERN_CRUST.ferrous * this.supply.ferrous : 1;
    return RED[i] > 0 ? available * this.k.crust * (b.vent ? this.k.sea : 1) : 1;
  }
  exchange(k, t) { (this.trades || (this.trades = [])).push([k, t]); return t; }
  rusts(r, cover) { (this.rusting || (this.rusting = [])).push([r, cover]); return r; }
  // A biome's water that is even with v of CO2 in the air: its carbonate, which holds dissolved carbon as the square root of the air's CO2
  carbonate(k, v) { return this.land.from[k][CO2] * Math.sqrt(Math.max(0, v) / this.x0[CO2]); }
  // Distribute each annual flux to the marine habitats receiving it, by area.
  // The initial concentrations describe a transient, not a maintained state.
  ground() {
    this.crustMol = { ...MODERN_CRUST };
    if (!this.oxicStart) {
      this.crustMol.organic = this.crustMol.pyrite = 0;
      this.crustMol.ferrous += MODERN_CRUST.pyrite;
    }
    this.supply = { organic: 1, pyrite: 1, ferrous: 1 };
    this.store = STORE(); this.k = { crust: 1, sea: 1 }; // the crust's reducing power, and what rock gives of what is reduced (step)
    const ox = this.oxicStart, c = this.climate, from = this.land.from, x0 = this.x0 = new Float64Array(NF), s = this.sea.c;
    const Ts = Math.max(-1.8, c.ref.Tm - 273.15), even = i => solubility(i, Ts) * ions(i, this.sea.pH); // the sea then
    s.set(from.open); s[CO2] = 0; s[FE2] = ox ? 0 : IRON.start; s[SO4] = ox ? SEA : 0;
    x0[CO2] = c.ref.p / MIX(CO2); x0[CH4] = BACKGROUND[c.era] / MIX(CH4); x0[O2] = ox ? TODAY : 0;
    for (const [id, annual] of Object.entries(ROCK_MOL_YR)) {
      const i = IX[id], rocks = BIOMES.filter(b => WATERS[b.id].exchangesPerYear && b.rock?.includes(id) && !(b.vent && i === FE2));
      const area = rocks.reduce((sum, b) => sum + (this.cover[b.id] || 0), 0);
      for (const b of rocks) this.rock[b.id][i] = area ? AIR * perSecond(i, annual) / area : 0;
    }
    for (const i of GAS) if (i !== CO2) {
      // Limit initial trace gases by geological supply and atmospheric
      // lifetime, rather than outgassing a biome's abundance planet-wide.
      if (i !== CH4 && i !== O2) {
        x0[i] = s[i] / even(i);
        const source = ROCK_MOL_YR[CHEM[i].id];
        if (source && x0[i] > 0) {
          const loss = -this.sinks.reduce((sum, t) => sum + t.pace(i, x0), 0);
          if (loss > 0) x0[i] *= Math.min(1, perSecond(i, source) / loss);
        }
      }
      s[i] = even(i) * x0[i];
    }
    this.air.c.set(x0);
  }
  // The sea's surface, in °C, as warm as the planet on average, but never below where sea water freezes; its pH, as the air's CO2 has
  // it (climate.js); and how much of gas i it holds for each unit of it in the air
  warmth() { return Math.max(-1.8, this.climate.Tm - 273.15); }
  acidity() { return this.sea.pH + this.climate.dpH; }
  even(i) { return solubility(i, this.warmth()) * ions(i, this.acidity()); }
  // How much of the phosphate it would keep the sea floor keeps, for o2 of oxygen in the air the sea is even with (its own if not given)
  kept(o2 = this.sea.c[O2] / this.even(O2)) { return KEPT + (1 - KEPT) * clamp(o2 / OXIC); }
  // The sea's iron, as oxygen it could burn, of the air's concentration
  get red() { return this.sea.c[FE2] * this.sea.depth / (4 * AIR); }
  // Methane and nitrous oxide in the air, as shares of it
  methane() { return this.air.c[CH4] * MIX(CH4); }
  nitrous() { return this.air.c[N2O] * MIX(N2O); }
  // Oxygen in the air, of today's
  oxygen() { return this.air.c[O2] / TODAY; }
  // The player's kind, once it has a home biome to live in out of sight
  kin() { const s = this.world.species.find(q => q.kin); return s && s.home && s.home.k in BIOME ? s : null; }
  // Who lives in a biome, all of it, out of sight: what the window shows is only a sample of it
  living(k) { const l = this.world.life.get(k), kin = this.kin(); return (l ? l.list : []).concat(kin && kin.home.k === k ? [kin] : []); }
  // Every species whose exchange counts
  everyone() { return [...this.world.life.keys()].flatMap(k => this.living(k)); }
  // The genome can change before the machinery it encodes is built.
  // Track the old cohort per cell so a split preserves its composition.
  transition(s, parent) {
    if (!s.mass || !s.pop) return;
    s.parentRecord = null;
    s.replacing = { from: parent, left: 1, old: Array.from(s.mass, v => v / s.pop) };
    s.ex = null;
  }
  // Work out again what a species does to its water, if it has changed or its water has. Returns whether it did.
  freshen(s) {
    const at = this.world.expect(s.home.x, s.home.y), e = s.ex;
    if (e && e.g === s.g && MEMORY.every(i => Math.abs(at.c[i] - e.c[i]) < 0.01 + 0.2 * e.c[i])) return false;
    if (e && e.g !== s.g) this.transition(s, e.active || e.g);
    const r = s.replacing, active = r?.from || s.g;
    const ph = express(active);
    // A mixed cohort must still support the parent until the switch.
    if (r && !r.recipe) {
      // Older saves stored the incoming composition directly. Finish that
      // cohort at its booked composition rather than rewriting paid mass.
      r.recipe = r.body ? { body: r.body, copyATP: r.copyATP } : biomass(ph, at, express(s.g));
    }
    const q = exchangePhenotype(ph, at, r?.recipe);
    s.ex = { g: s.g, active, c: Float64Array.from(at.c), at: { T: at.T, pH: at.pH, light: at.light, food: at.food }, ph, q, meets: new Map() };
    if (!s.mass) this.found(s);
    return true;
  }
  // Cells and their body masses are stored in gameplay units. Convert to
  // bulk water units once wherever a living or dead cell crosses that boundary.
  get squaresPerFlux() { return this.world.F[0].length / this.lifeScale; }
  get squaresPerPopulation() { return this.squaresPerFlux * TURNOVER; }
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
    for (let i = 0; i < NF; i++) if (b[i] > 0) count = Math.min(count, p.c[i] * p.holds(i) * n * HOLDS[i] / b[i]);
    // Recruits are already funded at the incoming composition.
    if (s.replacing && count) s.replacing.left *= s.pop / (s.pop + count);
    s.pop += count;
    for (let i = 0; i < NF; i++) {
      const amount = count * b[i];
      s.mass[i] += amount;
      p.add(i, -amount / (n * HOLDS[i]));
    }
  }
  // Old saves used the throughput multiplier for biomass too. Return
  // their actual inventory before founding the saved populations anew.
  restoreBiomass(savedTurnover) {
    if (savedTurnover === TURNOVER) return;
    const n = this.squaresPerFlux * savedTurnover;
    for (const s of this.everyone()) if (s.mass) {
      const p = this.water[s.home.k];
      for (let i = 0; i < NF; i++) p.add(i, s.mass[i] / (n * HOLDS[i]));
      s.mass = null;
    }
  }
  // A share f of species a's cells become species b's, bodies and all: half of them as one splits in two, or those that go elsewhere
  part(a, b, f) {
    b.pop = (b.pop || 0) + a.pop * f; a.pop *= 1 - f;
    if (a.mass) { b.mass ||= new Float64Array(NF); for (let i = 0; i < NF; i++) { b.mass[i] += a.mass[i] * f; a.mass[i] *= 1 - f; } }
    if (a.mass) this.transition(b, a.replacing?.from || a.g);
  }
  // A species gone from its biome: its last cells die, and come apart into its water as all the dead do (Life)
  lose(s) {
    const p = this.water[s.home.k], n = this.squaresPerPopulation;
    if (s.mass && p) {
      this.buryBody(s.home.k, s.mass, 1);
      for (let i = 0; i < NF; i++) p.add(i, s.mass[i] * kept(i) / (n * HOLDS[i]));
    }
    s.mass = null; s.pop = 0;
  }
  // A little of the slow work at a time: now and then one more biome settled, and exchanges out of date. ms: how long it may take
  work(ms) {
    const w = this.world, end = performance.now() + ms;
    if (this.t >= this.next) { // as the window would find it, were it to go there now
      this.next = this.t + SETTLE; const k = BIOMES.map(b => b.id).find(id => !w.life.has(id) && this.near[id]);
      if (k) w.life.set(k, w.catchUp(w.settlers(k, this.near[k])));
      for (const [id, biome] of w.life) {
        if (biome.list.some(s => s.pop >= 0.5)) continue;
        // A lineage may still have individual survivors in the local patch.
        const visible = this.inView(id);
        if (visible && w.cells.some(c => biome.list.includes(c.sp))) continue;
        if (biome.did.size) w.learn(biome);
        for (const s of biome.list) this.lose(s);
        biome.list.length = 0;
        w.immigrate(id, biome, visible);
      }
    }
    const l = this.everyone();
    for (let n = 0; n < l.length && performance.now() < end; n++) this.freshen(l[this.turn = (this.turn + 1) % l.length]);
  }

  buryBody(k, mass, fraction) {
    let carbon = 0;
    // The same deaths fund burial and local debris. Count the unburied
    // share before consumers remove it, in bulk units per square.
    for (const i of MADE) {
      carbon += mass[i] * CHEM[i].a.C;
      this.dead[k][i] += mass[i] * fraction * kept(i) / (this.squaresPerPopulation * HOLDS[i]);
    }
    this.crustMol.organic += carbon * fraction * LIFE.buried * (this.cover[k] || 0) * globalMol / this.squaresPerPopulation;
  }
  // Hold inventories fixed for the solve. Even at full oxygen, weathering
  // and river export together can consume at most the starting inventory.
  limitWeathering(h) {
    for (const { stock, annual } of WEATHERING) {
      const river = stock === 'ferrous' ? ROCK_MOL_YR.fe2 : 0;
      const demand = (annual * weatheringLifetime / AIR_BUF.o2 + river) * h / YEARS(1);
      this.supply[stock] = Math.min(1, MODERN_CRUST[stock] / demand);
    }
  }
  accountCrust() {
    const delta = { organic: 0, pyrite: 0, ferrous: 0, ferric: 0 };
    for (const { transfer, stock, oxygen } of this.weathering)
      delta[stock] += transfer.moved[O2] * HOLDS[O2] * globalMol / oxygen;
    for (const { transfer, stock, i, mol } of this.deposits)
      delta[stock] -= transfer.moved[i] * mol;
    for (const stock in delta) {
      const before = this.crustMol[stock], next = before + delta[stock];
      if (!Number.isFinite(next) || next < -1e-12 * before) throw Error('Invalid crust inventory: ' + stock);
      this.crustMol[stock] = Math.max(0, next);
    }
  }
  prepareStep(h) {
    this.t += h;
    const c = this.climate;
    this.k.crust = clamp(this.store / STORE()); this.k.sea = (1 - LAND(c.ago(this.t))) / (1 - LAND(GEO[c.era]));
    this.limitWeathering(h);
    this.deaths(h);
  }
  // Run on the worker's disposable copy of a new world. Only the stiff
  // first solve is speculative. The live game commits its fluxes, climate
  // and births at the usual time, against the live species objects.
  solveOpening() {
    this.prepareStep(STEP);
    const initial = this.bulk.order.map(p => p.c.slice());
    this.bulk.step(STEP);
    if (this.bulk.skipped) throw Error('Incomplete opening chemistry');
    return {
      seed: this.world.seed, initial, pools: this.bulk.order.map(p => p.c),
      moved: this.flows.map(f => f.moved), ran: this.burns.map(r => r.ran),
      life: Object.values(this.lives).map(l => l.opening()),
    };
  }
  useOpening(result) {
    const lives = Object.values(this.lives);
    // Changed water or populations must be solved afresh. Check everything
    // before writing to any pool or accepting any population change.
    if (this.t !== STEP || this.world.seed !== result.seed) return false;
    if (!this.bulk.order.every((p, i) => p.c.every((v, j) => v === result.initial[i][j]))) return false;
    if (!lives.every((l, i) => l.matches(result.life[i]))) return false;
    this.bulk.order.forEach((p, i) => p.c.set(result.pools[i]));
    this.flows.forEach((f, i) => f.moved?.set(result.moved[i]));
    this.burns.forEach((r, i) => { r.ran = result.ran[i]; });
    lives.forEach((l, i) => l.acceptOpening(result.life[i]));
    return true;
  }
  async waitForOpening(chemistry) {
    this.waiting = true;
    this.opening = await chemistry;
    this.catchup = 0;
    this.waiting = false;
  }
  step(dt, chemistrySteps = 1) {
    this.due += dt;
    if (this.waiting || this.due < STEP) return;
    // If the player started before the worker finished, repay the
    // elapsed time in ordinary half-Myr steps spaced across frames.
    if (this.catchup > 0 && (this.catchup -= dt) > 0) return;
    const opening = this.opening;
    const h = this.catchup != null ? STEP : this.due;
    this.due -= h;
    this.catchup = this.due >= STEP ? 0.1 : null;
    this.prepareStep(h);
    const into = this.into = new Float64Array(NF), c = this.climate; let rust = 0;
    if (opening) this.opening = null;
    if (!opening || !this.useOpening(opening)) {
      // A convergence check can subdivide the chemistry without changing the
      // climate or population clock. Accumulate all accepted fluxes until births.
      this.bulk.step(h / chemistrySteps);
      for (let i = 1; i < chemistrySteps && !this.bulk.skipped; i++) this.bulk.step(h / chemistrySteps, true);
    }
    for (const t of this.escapes) for (const i of MEMORY) if (t.moved[i]) this.store += t.moved[i] * HOLDS[i] * RED[i] / HOLDS[O2] / AIR; // the crust's store, as concentration of the whole air
    for (const [, t] of this.trades) for (const i of GAS) into[i] -= t.moved[i] * t.share / h; // what the biomes gave the air, each second
    for (const [r, a] of this.rusting) rust += a * r.ran;
    this.rusted = rust / HOLDS[O2] / h; // what rusting burnt, as oxygen each second
    this.accountCrust();
    this.accountWater();
    this.births();
    this.carbon(h); this.climate.feel(); // and each biome's pH follows what life did to its carbon
    const k = this.chill || (this.chill = { edge: 90, ice: 0 });
    k.edge = Math.min(k.edge, c.edge); k.ice = Math.max(k.ice, c.ice); // the coldest it got since the last news, so that a brief ice age is told of
  }
  // The carbon cycle over h seconds, with the climate settling as it goes, in steps that change the air's CO2 by no more than 5%
  carbon(h) {
    const c = this.climate, a = this.air.c; let left = h;
    while (left > 1e-9) {
      const w = c.weathering(), net = perSecond(CO2, OUT - w.land - w.floor) / buffered(a[CO2] * MIX(CO2));
      const step = Math.min(left, Math.max(h / 400, 0.05 * a[CO2] / Math.max(1e-30, Math.abs(net)))); left -= step;
      for (const t of this.carbonFlows) t.run(step);
      c.settle(this.t - left, a[CO2] * MIX(CO2), this.methane(), this.nitrous());
    }
  }
  // Who dies out of sight, in the step to come, in every biome, by the window's own rules: cells as their viruses burst them, as they
  // starve, and as they die where they cannot live at all (exchange's died); and loose viruses as they break up in the biome's water,
  // as they do in sight (virus.js decay). A virus gets into a cell as often as the cell sweeps into one that fits it (sweeps, grip),
  // patchy as they are (PATCHY), and the cell bursts into as many as it would make (burst). So a virus holds the species it fits where
  // it only just keeps up with it, at m / (beta (b - 1)) cells to a window full, whatever the species eats: of several that fit it, the
  // one that holds it lowest, the rest dying out; and a species that none hold, or that has not yet grown so many, grows until its food
  // runs short: the kill-the-winner balance of the sea (Thingstad 2000). A biome is countless patches, each booming and crashing out of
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
  deaths(h) {
    const w = this.world, [, , W, H] = w.window(), area = W * H;
    for (const [k, l] of w.life) {
      const life = this.lives[k], here = this.living(k).filter(s => s.ex);
      // Residents and their potential surviving offspring compete for
      // feeding patches. Use the initial rates just to allocate space.
      // Life.census still requires paid births and recycles displaced cells.
      // Do not compound these initial rates over a geological step.
      const duration = h * TURNOVER, rates = [...life.going()];
      const occupied = here.reduce((n, s) => n + s.pop * feedingSquares(s.ex.ph), 0);
      const offspring = (s, born, starve) => s.pop * Math.max(0, born - starve) * duration;
      const demand = rates.reduce((n, [s, born, , , starve]) => n + offspring(s, born, starve) * feedingSquares(s.ex.ph), 0);
      const share = Math.min(1, w.F[0].length / (occupied + demand));
      const site = this.near[k], at = site ? w.climate(site.x, site.y) : here.length ? here[0].ex.at : null; if (!at) continue;
      const fade = l.strains.map(v => decay(v.p, at.T, at.pH, at.light, BIOME[k].silt) / LASTS);
      const susceptible = l.strains.map(() => []), held = new Map(), exposed = [];
      for (const [s, born, , , starve] of rates) {
        const e = s.ex, fits = [];
        l.strains.forEach((v, j) => {
          if (!v.pop) return;
          let m = e.meets.get(v);
          if (!m) e.meets.set(v, (m = meeting(v.p, s, e, area)));
          // Cache only the well-fed maximum. ATP supply varies with the water.
          if (m.beta) fits.push([j, { beta: m.beta, b: poweredBurst(v.p, e.scratch, m.b, e.ph) }]);
        });
        const [j, m, n] = fits.filter(([, m]) => m.b > 1).map(([j, m]) => [j, m, fade[j] / (m.beta * (m.b - 1))]).sort((a, b) => a[2] - b[2])[0] || [];
        s.capacity = share * (s.pop + offspring(s, born, starve));
        s.dying = 0;
        if (m && born > starve && n <= s.capacity && (s.pop >= n || (born - starve) * duration >= (Math.log(n) - Math.log(s.pop)))) {
          // A growing host can reach phage equilibrium within this step.
          // Thereafter new hosts replace lysed ones at the same rate.
          s.capacity = n;
          held.set(j, Math.max(held.get(j) || 0, (born - starve) / m.beta));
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
          v.pop = particles * Math.exp(-x);
          return particles * (x ? -Math.expm1(-x) / x : 1);
        }
        v.pop = target + excess * Math.exp(-x);
        return target + excess * (x ? -Math.expm1(-x) / x : 1);
      });
      for (const [s, fits] of exposed) for (const [j, m] of fits) s.dying += mean[j] * m.beta;
    }
  }
  // Water is a shared solvent, outside the per-cell solute arrays. Use
  // accepted reaction extents and convert the same way as atmospheric O2.
  accountWater() {
    let net = 0;
    for (const { transfer, waterPerOxygen } of this.weathering)
      net -= transfer.moved[O2] * HOLDS[O2] * waterPerOxygen;
    for (const r of this.burns) {
      const area = r.pool === this.air || r.pool === this.sea ? 1 : this.cover[r.pool.id] || 0;
      net += area * r.pool.depth * r.ran * r.water;
    }
    for (const [k, life] of Object.entries(this.lives)) net += (this.cover[k] || 0) * life.water;
    const next = this.waterMol + net * MOLES_PER_UNIT / AIR;
    if (!(next >= 0 && Number.isFinite(next))) throw Error('Reaction exceeds available ocean water');
    this.waterMol = next;
  }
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
    if (era === 'oxic') this.oxic(); else if (era !== this.climate.era) { this.climate.reset(era, this.t); this.ground(); } else return;
    for (const s of this.everyone()) { s.mass = null; if (s.ex) this.found(s); }
  }
  oxic() {
    for (const b of BIOMES) { this.land.from[b.id] = b.c; this.land.chem[b.id].set(b.c); }
    this.told = { rusted: 1, oxic: 1 }; this.oxicStart = true;
    this.climate.reset('oxic', this.t); this.ground();
  }

  save() {
    const o = a => { const d = {}; for (const i of MEMORY) if (a[i]) d[CHEM[i].id] = +a[i].toPrecision(4); return d; };
    return { t: this.t, due: this.due, lifeScale: this.lifeScale, turnover: TURNOVER, waterMol: this.waterMol, crustMol: { ...this.crustMol }, told: this.told, air: o(this.air.c), sea: o(this.sea.c), oxic: this.oxicStart || undefined, climate: this.climate.save(), crust: +(this.store / STORE()).toPrecision(4) };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    this.due = d.due ?? 0;
    this.catchup = this.due >= STEP ? 0 : null;
    this.lifeScale = d.lifeScale ?? LIFE.scale;
    this.waterMol = d.waterMol ?? WATER_MOLES;
    if (d.oxic) this.oxic(); else this.oxicStart = false;
    this.t = d.t; this.next = this.t + SETTLE; this.told = d.told;
    this.climate.load(d.climate); this.ground(); this.store = d.crust * STORE();
    if (d.crustMol) Object.assign(this.crustMol, d.crustMol);
    const fill = (pool, o) => { for (const k in o) pool.c[IX[k]] = o[k]; };
    fill(this.air, d.air); fill(this.sea, d.sea);
  }
}

// Limit by modern exposure. Extrapolate linearly below 1e-8 PAL so
// fractional orders have a finite slope at zero for the implicit solver.
function weathered(o2, order) {
  const pal = clamp(o2 / TODAY);
  return pal * Math.max(pal, 1e-8) ** (order - 1);
}
// What a reaction acts on, the first gas it takes but oxygen, and how many of it each run takes
const acting = rx => rx.reL.find(([j]) => j !== O2);
// A reaction that takes a share k(c) each second of what it acts on, as far as there is enough of the rest it takes
function firstOrder(key, pool, k, massAction = false) {
  const r = new Reaction(key, pool, c => { const [i, n] = acting(r.rx); return c[i] * HOLDS[i] / n * k(c); }, { massAction, modifiers: [O2, CO2] });
  return r;
}
// What a biome's species do to its water, all of it out of sight: each what its exchange has it do (freshen), for as many cells as it
// has and as fast as the water lets them, and its dead, as many as are dying (deaths), coming apart into what they were built of and
// their stores (a species' mass), as cells in sight do (World.lyse), but for what is buried with them (LIFE).
class Life {
  #accepted = new Map();
  #flux = new Float64Array(NF);
  #available = new Float64Array(NF);
  // One bit per compound (NF = 18). For larger sets a bit collision
  // only triggers an extra evaluation, never skipping a needed one.
  #limited = 0;
  #active = [];
  #kept = new Float64Array(NF);
  #buried;
  constructor(planet, k) { this.P = planet; this.k = k; this.pool = planet.water[k]; this.reads = [this.pool]; this.dead = planet.dead[k]; this.water = 0; }
  // Species IDs are local to the thread. Founder order within a biome
  // is seeded and shared by the two copies.
  opening() {
    return { water: this.water, rows: this.P.living(this.k).map(s => ({
      pop: s.pop, capacity: s.capacity, dying: s.dying, accepted: this.#accepted.get(s),
    })) };
  }
  matches({ rows }) {
    const living = this.P.living(this.k);
    return rows.length === living.length && living.every((s, i) =>
      s.pop === rows[i].pop && s.capacity === rows[i].capacity && s.dying === rows[i].dying);
  }
  acceptOpening({ water, rows }) {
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
    for (let i = 0; i < NF; i++) available[i] = p.c[i] * p.holds(i) / p.depth;
    return available;
  }
  *going() {
    const available = this.#concentrations();
    for (const s of this.P.living(this.k)) {
      if (!(s.ex && s.mass && s.pop > 0)) continue;
      const ex = this.#prepare(s.ex);
      ex.evaluate(s.ex.c, available);
      yield [s, ex.rate, ex.net, ex.water, ex.starve];
    }
  }
  // Integrate constant per-cell rates over the biological time represented
  // by this chemistry substep. At capacity, further births displace cells.
  // Keep the endpoint separate from gross counts (billions of turnovers).
  census(s, rate, starve, h) {
    const a = this.#accepted.get(s), start = a?.pop ?? s.pop;
    const duration = h * TURNOVER, net = rate - starve - (s.dying ?? 0);
    const limit = s.capacity ?? Math.max(s.pop, this.P.world.F[0].length);
    const initial = Math.min(start, limit);
    let pop = initial, seconds = initial * duration;
    if (initial && net) {
      // Adjacent populations can have the same rounded logarithm.
      // Subtracting rounded logs then gives zero time to reach capacity,
      // and dividing the apparent gain by a tiny net rate invents cell-time.
      // For large ratios use separate logs so the ratio cannot overflow.
      const fill = net <= 0 ? Infinity : (limit < 2 * initial
        ? Math.log1p((limit - initial) / initial)
        : Math.log(limit) - Math.log(initial)) / net;
      const t = Math.min(duration, fill);
      // A tiny remnant can undergo more than 709 e-folds before
      // reaching capacity. The growth factor alone would overflow.
      const z = net * t;
      pop = t === fill ? limit : z > 700 ? Math.exp(Math.log(initial) + z) : initial * Math.exp(z);
      const gain = t === fill || z > 700 ? pop - initial : initial * Math.expm1(z);
      seconds = gain / net + (duration - t) * pop;
    }
    const born = rate * seconds, dead = Math.max(0, born + (start - pop));
    const old = a?.left ?? (s.replacing?.left ?? 1) * s.pop;
    const left = Math.min(pop, Math.max(0, old - dead));
    return { pop, seconds, born, dead, retired: old - left, left };
  }
  // Backward Euler would otherwise evaluate hundreds of thousands of
  // years of starvation in water that was initially full of food.
  // Compare available ATP and actual births. ATP use alone may jump
  // when different inputs limit copying, even at steady energy supply.
  refine(h, tol) {
    if (!this.#active.length) return false;
    const before = this.#available, w = this.pool, one = 1 / (h * TURNOVER);
    for (let i = 0; i < NF; i++) before[i] = w.c0[i] * w.holds(i) / w.depth;
    for (const s of this.#active) {
      const ex = s.ex.scratch, { supplyATP, rate } = ex;
      ex.evaluate(s.ex.c, before);
      // At short times, use a per-cell absolute tolerance in units
      // of a single copy. This handles very fast startup transients
      // without requiring the biology to resolve instantaneous chemistry.
      if (Math.abs(supplyATP - ex.supplyATP) > tol * Math.max(ex.q.upkeep, supplyATP, ex.supplyATP, one * ex.q.copyATP)
          || Math.abs(rate - ex.rate) > tol * Math.max(ex.q.limit, one)) return true;
    }
    return false;
  }
  // Jacobian trials only increase a single concentration. If no pathway
  // was limited by that input, all fluxes stay exactly as in the residual.
  // Keep the residual's flags intact throughout all the trials.
  unchanged(i) { return !(this.#limited & (1 << i)); }
  flow(add, trial, compound, h = 1) {
    const w = this.pool, n = this.P.squaresPerFlux;
    const available = trial ? this.#available : this.#concentrations();
    const original = trial ? available[compound] : 0;
    if (trial) available[compound] = w.c[compound] * w.holds(compound) / w.depth;
    // Sum in species order before handing each compound to the solver once.
    const total = this.#flux.fill(0), retains = this.#kept;
    if (this.#buried !== LIFE.buried) {
      for (let i = 0; i < NF; i++) retains[i] = kept(i);
      this.#buried = LIFE.buried;
    }
    // Species and assays are fixed across all trials for a residual.
    const active = this.#active, trialBit = trial ? 1 << compound : 0;
    if (!trial) {
      this.#limited = 0;
      active.length = 0;
      for (const s of this.P.living(this.k)) {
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
      const mask = ex.evaluate(s.ex.c, available, trialBit);
      if (!trial) { ex.limited = mask; this.#limited |= mask; }
      const { seconds, dead, retired, pop } = this.census(s, ex.rate, ex.starve, h);
      const change = pop - (this.#accepted.get(s)?.pop ?? s.pop);
      const old = s.replacing?.old;
      for (let i = 0; i < NF; i++) {
        const body = ex.bodyAt(i), previous = old ? old[i] : s.mass[i] / s.pop;
        // Net stock plus burial avoids subtracting enormous paired fluxes.
        const stock = retired * (previous - body) * retains[i] - body * (change + dead * (1 - retains[i]));
        const v = seconds * ex.chemistry[i] + stock;
        const amount = v ? v / (h * TURNOVER * n * HOLDS[i]) : 0;
        if (!trial) ex.base[i] = amount;
        total[i] += amount;
      }
    }
    if (trial) available[compound] = original;
    for (let i = 0; i < NF; i++) if (total[i]) add(w, i, total[i]);
  }
  // Only accepted substeps reach record(). Newton trials must never
  // change the population or the inventory of solvent.
  record(into, h = 0, more = false) {
    if (!more) { this.#accepted.clear(); this.water = 0; this.dead.fill(0); }
    if (!h) return;
    for (const [s, rate, , water, starve] of this.going()) {
      const step = this.census(s, rate, starve, h);
      let a = this.#accepted.get(s);
      if (!a) this.#accepted.set(s, a = { born: 0, dead: 0, minutes: 0, retired: 0 });
      a.pop = step.pop; a.left = step.left;
      a.minutes += step.seconds / 60;
      a.retired += step.retired;
      a.born += step.born;
      a.dead += step.dead;
      // Births at the feeding-area limit displace residents. These
      // deaths count in the material budget, but cannot predict the
      // intrinsic mortality of a rare mutant in the same environment.
      a.intrinsic = (a.intrinsic || 0) + (starve + (s.dying ?? 0)) * step.seconds;
      this.water += step.seconds * water / this.P.squaresPerPopulation;
    }
  }
  commit(observed) {
    for (const [s, { born, dead: deaths, minutes, retired, pop, left, intrinsic }] of this.#accepted) {
      const body = s.ex.q.body;
      if (observed) {
        // Population is per representative window.
        // Do not train the proposed genome on its parent’s metabolism.
        const key = s.replacing ? (s.parentRecord ??= { source: s, g: s.replacing.from }) : s;
        const did = this.P.world.record(observed, key);
        did.t += minutes;
        did.up += born;
        did.dead += deaths;
        if (deaths > intrinsic) did.displaced = (did.displaced || 0) + (deaths - intrinsic);
      }
      if (!born && !deaths) continue;
      const r = s.replacing;
      if (deaths > retired) this.P.buryBody(this.k, body, deaths - retired);
      if (r) this.P.buryBody(this.k, r.old, retired);
      else this.P.buryBody(this.k, s.mass, retired / s.pop);
      const incoming = Math.max(0, pop - left);
      for (let i = 0; i < NF; i++) {
        const survivor = r ? left * r.old[i] : (left / s.pop) * s.mass[i];
        s.mass[i] = survivor + incoming * body[i];
      }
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
// What of the dead goes back to the water: all but the share of what life alone makes that is buried with them (LIFE)
const kept = i => (MADE.has(i) ? 1 - LIFE.buried : 1);
// How often a cell of species s, its exchange e, takes in a loose virus of kind p, for each to a window full of the area: as often as it
// sweeps into one that gets in (virus.js), of those it would meet were they and the cells spread evenly (PATCHY); and how many it
// bursts into
const meeting = (p, s, e, area) => ({ beta: sweeps(p, e.ph, e.at) * grip(p, e.active || s.g) * fit(p, e.at.T, e.at.pH) * PATCHY / area, b: burst(p, e.ph, e.at.T, e.at.pH) });
// Of the meetings that viruses and cells spread evenly through a biome would have, the share they have: viruses burst out of a cell
// together and stay near where it was, among the cells it grew up with, which they mostly get into or are lost with, so that few reach
// cells further off. Fitted, so that viruses hold the species they fit at about as many cells to a window full as the window's own
// viruses leave, a hundred or so, rather than a few
const PATCHY = 0.1;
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
// Oxygen burning something reduced in a pool of water, by both concentrations
function oxidizeSulfide(w) {
  return new Reaction('h2s+o2>so4', w,
    c => SULFIDE * c[O2] * c[H2S] * HOLDS[H2S], { massAction: true, modifiers: [] });
}
