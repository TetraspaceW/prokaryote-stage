// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it
// for good (Land.chem): the cells in view as they feed (world.js), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
// Beside life, everything that changes the planet's compounds is a transfer between pools or a reaction in one (bulk.js), and nothing
// comes from nowhere or goes nowhere: what one pool loses, another gains, save what rock and volcanoes give, and what is buried in rock
// or escapes to space. Each kind of process is one table, a reaction or a mineral to an entry, and what the era starts with is
// worked out from the same processes (ground).
//   Pools: each biome's water; the sea at large, which every biome's water mixes through; the air every biome shares; and the crust,
//   the mantle and space, which nothing here can use up or fill.
//   Geology, the only source of anything that life and sunlight do not make: volcanoes breathe out CO2 (climate.js) and hydrothermal
//   water brings ferrous iron to the sea; each biome's own rock gives its water what rock there gives (rock, biomes.js), as vent fluid,
//   volcanic gas, seeps, springs and rivers, as fast as keeps that water as the game's era began, before life, and less of what is
//   reduced as the crust oxidizes (CRUST) and volcanism moves onto land (LAND); and oxygen weathers pyrite into sulfate, as silicate
//   rock weathers CO2 away (climate.js).
//   Exchange: each biome's water mixes through the sea at large (RENEWAL), and trades gases with the air as fast as its surface lets
//   it, quickly in open sunlit water and hardly at all in deep or buried water (biome air), towards as much as the gas's solubility
//   says water holds against the air (sol in chem.js); the sea's surface trades gases with the air too. CO2 dissolves as carbonate,
//   which is part of the air's own buffered store (climate.js). What the air holds that is no gas falls with rain (RAIN).
//   Sinks: hydrogen escapes to space, methane, ammonia and nitrous oxide break up in sunlight (LIGHT), and oxygen weathers rock (AIR_BUF);
//   rust sinks to the bottom, as banded iron in the sea, carrying phosphate down with it (SCAVENGE); the dead's food that no one eats is
//   buried in mud; ferrous iron settles out wherever water holds more of it than it can with sulfide, as pyrite, with carbonate, as
//   siderite, and with phosphate, as vivianite, and sulfide turns rust to pyrite (MINERALS); gypsum settles out of the sea; and its floor
//   buries phosphate and ammonium, the phosphate less well where its water has no oxygen, which gives it back (KEPT).
//   Reactions: oxygen rusts ferrous iron, fast in alkaline water and hardly at all in acid, so acid water keeps its iron beside oxygen,
//   as it does today; and burns sulfide, methane and hydrogen, in water and in air (BURNS). Sunlight rusts a little ferrous iron too,
//   making hydrogen; vent rock makes a little acetate, amino acids, fatty acids, methane and ammonia (ABIOTIC); and lightning fixes
//   nitrogen as nitrate, with the air's oxygen, or without it, CO2's (LIGHTNING).
//   Ozone, which oxygen in the air makes, shades the ultraviolet that breaks up ammonia and nitrous oxide and rusts iron (shade), and
//   that lets oxygen burn methane in the air (burnsMethane). Each biome's pH follows the carbon dissolved in it (climate.js), so life that draws
//   it down raises the pH, and with it how fast iron rusts and how much ammonia and sulfide water holds.
// The Archean sea is full of dissolved ferrous iron, which mixes into each biome's water and so is drawn down as it rusts there or the
// sea's own surface rusts it, and volcanoes add more: together they burn oxygen wherever life makes it, so the water stays all but
// free of it. Rusting by life counts too: iron oxidizers and photoferrotrophs drain the sea as well, and iron reducers give some
// back. Once life has rusted the last of the sea's iron, faster than volcanoes add more, oxygen builds up everywhere the air reaches:
// the Great Oxygenation, after which the iron left in each biome is what its own rock gives it. Rock gives ever less of what burns
// oxygen as hydrogen escapes to space and oxidizes the crust (CRUST) and volcanism moves onto land (LAND), which brings it on.
// Food (sugar, amino acids, fatty acids, nucleotides and acetate) comes only from life and the rock at vents: every cell that
// dies, in view or not, comes apart into what it was built of and what it had stored (flux, World.lyse); vent rock catalyses a little
// acetate, amino acids and fatty acids out of hydrogen (ABIOTIC); and life eats it again, or it is buried, some of the dead as they die
// (LIFE). Life out of sight takes what it takes in proportion to how much of it its water has, as cells do (Life). Most of a biome's sugar, amino acids and
// nucleotides is in the clumps of the dead (CLUMPS), which the window finds as welling patches and flakes, as often as its biome's life
// makes them (world.js). The window is a sample of its biomes, far too little of them to change them.
import { clamp } from './util.js';
import { CHEM, IX, NF, HOLDS, RX } from './chem.js';
import { BIOMES, BIOME, sunlit } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { exchange, express, fit } from './cell.js';
import { branch } from './species.js';
import { Climate, BACKGROUND, MIX, OUT, GEO, NA, buffered, perSecond } from './climate.js';
import { Pool, Transfer, Reaction, System } from './bulk.js';
import { decay, burst, sweeps, grip, LASTS, drift } from './virus.js';

export const DEPTH = 1, RENEWAL = 14400; // how much water stands behind what is in sight, in windows, and the seconds a biome's water takes to mix through the sea at large
// Seconds for the air to lose a gas, with no ozone to shade it. Hydrogen escapes to space as fast as the top of the air lets it through,
// in 27 thousand years (Goldblatt, Lenton & Watson 2006); methane, which sunlight breaks up into CO2 and hydrogen high above any
// ozone, goes as fast; ammonia breaks up into nitrogen and hydrogen in two minutes of play; and nitrous oxide, which lasts 120 years
// under today's ozone, where sunlight can break it up only high in the air (Prather et al. 2015), in weeks, today's ozone letting
// through a thousandth of the ultraviolet (shade). Oxygen takes an hour of play to weather into rock (EARTH). The air's CO2 is the
// carbon cycle's.
const YEARS = y => y / (GEO.myr * 1e6); // years, as seconds of play
export const AIR_BUF = { o2: 3600, h2: YEARS(2.7e4), ch4: YEARS(2.7e4), nh3: 120, n2o: YEARS(0.12) };
// Gases to and from the air, in open water (KX). How much air stands over the planet, against a biome's water (AIR), in which life
// lives as thickly as in the window: the less air, the more what life does in a second of play weighs against what geology does in it,
// a million years of it (GEO). Fitted with the clock, so that the median world oxygenates about when Earth did (IRON).
const KX = 1 / 60, AIR = 0.25 / GEO.myr;
// Iron in the Archean sea, as oxygen it could burn, of the air's concentration; and what hydrothermal vents add each second: 7e11 mol
// a year, several times today's ridges, as the hotter Archean mantle and a sea too short of sulfate to hold iron back as sulfide would
// give (Kump & Seyfried 2005), fitted so that the median world oxygenates about when Earth did, 2.43 Ga (Gumsley et al. 2017), once
// volcanism under the sea has waned (LAND). Only iron in water that oxygen reaches rusts, and where it runs short, cells breathe what
// would have rusted it.
export const IRON = { start: 0.1, volc: perSecond(IX.fe2, 7e11) / 4 };
const RUST = 0.2; // how fast ferrous iron burns oxygen in water, while there is plenty of it (PLENTY) and the water is not acid, each second
const PLENTY = 0.1, FE2 = IX.fe2, FE3 = IX.fe3, O2 = IX.o2, CH4 = IX.ch4, CO2 = IX.co2, SO4 = IX.so4, H2 = IX.h2, H2S = IX.h2s, N2 = IX.n2, N2O = IX.n2o, PHO = IX.pho;
const GLC = IX.glc, AA = IX.aa, FA = IX.fa, ACE = IX.ace, NUC = IX.nuc;
// Ferrous iron rusts in proportion to the hydroxide in the water squared, a hundredfold for each step of pH, so slowly in acid
const rustsAt = pH => clamp(100 ** (pH - 7));
const SETTLE = 12; // seconds between settling one more biome the window has not been to
const GONE = 0.005, OXIC = 0.02, TODAY = 0.15; // iron as good as gone, as the news tells it; oxygen in the air that counts as the Great Oxygenation; oxygen in today's air
// The sea at large: its ferrous iron at the start, as much as it holds before iron carbonate and phosphate settle out of it
// (MINERALS); its sulfate today, which oxygen weathers out of rock as it burns pyrite, and which settles
// out as gypsum (bury, each second: as fast as keeps pyrite burning a fifth of the oxygen that today's air loses to rock, as it does);
// its surface trades gases with the air (SURFACE); its iron rusts like a biome's, but it is never short of iron where oxygen is
// (SEA_RUST); its rust settles to the sea floor as banded iron (BANDED); and what it holds past saturation settles out of it as
// minerals DEEP times as fast as out of a biome's water, the sea's seconds being a million years, so that it holds no more iron than
// it can, as less CO2 lets it hold more, rather than piling up what vents bring.
const SEA = 0.4, SURFACE = 4, SEA_RUST = 2, BANDED = 1 / 1800, DEEP = 100;
const SINKS = 1800; // seconds for rust grains to sink out of a biome's water
// What the sea floor buries of what rock gives (ground): phosphate as apatite, and ammonium in clay. Sediments under water with no
// oxygen give back three quarters of the phosphate they would keep (Ingall & Jahnke 1994), so that more oxygen buries more phosphate
// and starves the life that makes it (Van Cappellen & Ingall 1996): they keep KEPT of it then, all once the sea has the oxygen of an
// oxygenated air (OXIC).
const BURIED = [IX.pho, IX.nh3], KEPT = 0.25;
// Rust grains carry phosphate down with them as they settle, as much for each as the water's phosphate and their surface hold: about
// 0.04 for each µM (Bjerrum & Canfield 2002), which, with today's open sea at 0.02 of phosphate here and about 2 µM, is 4 for each unit
const SCAVENGE = 4;
// Ozone shades the ultraviolet. Its column, of today's, for oxygen at x of today's, as photochemical models roughly have it (Kasting &
// Donahue 1980; Segura et al. 2003): a fifth of today's at a thousandth of today's oxygen, half at a hundredth; and the share of the
// ultraviolet that reaches below it, a thousandth through today's
const column = x => 1.15 * Math.sqrt(x) / (Math.sqrt(x) + 0.15);
export const shade = o2 => Math.exp(-Math.log(1000) * column(Math.max(0, o2) / TODAY));
// Ozone shades the air below it from the ultraviolet that splits water into the hydroxyl that burns methane, so that for each oxygen the
// air burns methane ever more slowly as oxygen builds up: as Goldblatt, Lenton & Watson (2006) fitted photochemical models, 10^Ω for O
// moles of oxygen in the air (today's 3.7e19), from 1e8 to 1e20. Of what each oxygen burns with all but no ozone.
const GLW = [0.0030, -0.1655, 3.2305, -25.8343, 71.5398], omega = w => GLW.reduce((a, k) => a * w + k, 0);
export const burnsMethane = o2 => { const w = Math.log10(clamp(Math.max(0, o2) / TODAY * 3.7e19, 1e8, 1e20)); return Math.min(1, 10 ** (omega(w) - w - omega(11) + 11)); };

// How fast oxygen burns what is reduced: in water, by both concentrations, and methane in the air, likewise. Real air with any oxygen
// burns methane far faster, within centuries (Zahnle et al. 2006), so that whichever of the two there is more of, two oxygen to each
// methane, burns up the other; and the air fills with oxygen only once life makes more of it than that. The planet's oxygen turns over
// on the game's clock, not Earth's: life makes it as fast as cells in the window live, and a biome's water trades it with the air in a
// minute and mixes through the sea in hours (KX, RENEWAL), where each second here stands for a million years. At Earth's rates the
// air's sinks would take oxygen hundreds of times faster than any of that could bring it, and the air would never fill; so the air
// weathers oxygen into rock in AIR_BUF, an hour, where Earth's takes 4 million years (EARTH), and burns methane slowly enough that in
// an air with little oxygen, most of it breaks up in sunlight before it burns.
export const BURN = { water: 0.02, air: 10 };
// Each reaction in the air acts on the first gas it takes but oxygen (acting), a share of it each second (firstOrder):
//   What oxygen burns, in water by both concentrations (burning), and in the air through the hydroxyl that ultraviolet makes of it and
// water vapour, which ozone shades (burnsMethane): there, as fast for each as hydroxyl attacks it, of methane, in the 270 K of the lower
// air (Atkinson et al. 2004): hydrogen nine tenths as fast, sulfide 1300 times.
const BURNS = { 'h2s+o2>so4': 1300, 'ch4+o2>co2+h2o': 1, 'h2+o2>h2o': 0.9 };
//   What sunlight breaks up, in AIR_BUF of what it acts on: high above any ozone (false), or under it, as much more slowly as it
// shades it (shade).
const LIGHT = { 'ch4+h2o>co2+h2': false, 'nh3>h2+n2': true, 'n2o>n2+o2': true };
//   Lightning fixes nitrogen with the oxygen it frees from the air it heats: [where that comes from, how much of it, how the nitrogen
// fixed goes with it, mol of nitrogen fixed a year then]. With oxygen, as the square root of it, as nitric oxide even with nitrogen and
// oxygen where it freezes out does: 5 Tg in today's air (Schumann & Huntrieser 2007). Without, with CO2's, giving back carbon monoxide,
// which water turns to CO2 and hydrogen: 2.5e5 per cm² each second at 0.1 bar of CO2 (Wong et al. 2017, in Ranjan et al. 2019),
// about a hundredth of what the CO2-rich early air fixed (Navarro-González, McKay & Nna Mvondo 2001), and in proportion to the CO2.
// Lightning, which burns oxygen as it fixes nitrogen, goes as many times more slowly than Earth's as oxygen weathers into rock here
// (EARTH: Earth's air loses 1e13 mol a year of its 3.7e19, Holland 2002), so that it takes as much beside rock as it does on Earth.
const EARTH = () => YEARS(3.7e19 / 1e13) / AIR_BUF.o2;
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
// Volcanism moved onto land as continents stabilized: the share of large igneous provinces erupted on land rose from under a fifth to
// over seven tenths around 2.5 Ga (Kump & Barley 2007). Under the sea, where gas leaves magma at high pressure as sulfide rather than
// SO2 (Gaillard, Scaillet & Arndt 2011) and wide fields of cooler vents emit it off the ridges' axes, volcanism gives the more of what
// is reduced, iron above all where the sea has little sulfate (Kump & Seyfried 2005); so vents give what is reduced, and the mantle
// iron, in proportion to the share of volcanism still under the sea, of what it was as the era began. Volcanoes on land, whose gas
// is the less reducing, stay as the land's rock has them.
const LAND = ago => 0.2 + 0.5 / (1 + Math.exp((ago - 2500) / 20));
// Of what a biome's dead come apart into out of sight, LIFE.buried sinks and is buried before anything eats it, as sediment keeps
// organic matter where it settles without oxygen; and with it stays the oxygen its making left.
export const LIFE = { buried: 0.1 };
// What the air holds that is no gas, its chemistry's sulfate and nitrate, falls with rain on each biome as it covers the planet: in
// days, which is all but at once here, a share of it each second
const RAINED = MEMORY.filter(i => !CHEM[i].gas), RAIN = 4;
// What only life and the chemistry here make, which rock never gives: food. What of it reaches the sea uneaten is buried there, as
// fast as water mixes, and some of the dead in each biome (LIFE).
const MADE = new Set([GLC, AA, FA, ACE, NUC]);
// Most of a biome's sugar, amino acids and nucleotides are in clumps of the dead, coming apart: the patches and flakes the window shows
// (world.js). Its water holds CLUMPS times what is dissolved in it, which is what the window's water settles back to.
export const CLUMPS = 2.5, CLUMPED = [GLC, AA, NUC];
// The player's kind lives out of sight too, all over the biome it began in (game.js), and while it lives on in sight it never dies out
// there: never fewer than this to a window full of it
export const KIN_FEW = 1;
// Rock catalyses at vents what life's complexes do faster: in the hydrogen of serpentinizing and black-smoker water, nickel-iron
// and iron-sulfide minerals turn CO2 into acetate (as Lost City's water carries formate and acetate that no life made), and with
// ammonia, into amino acids. Each, per second, of the hydrogen in vent water: enough that without life, alkaline vent water would
// hold about a tenth of its hydrogen as acetate, and a hundredth as amino acids. Magnetite and iron-nickel alloy string carbon into
// long chains too, as Fischer and Tropsch's catalysts do, and make fatty acids of them (McCollom, Ritter & Simoneit 1999): a chain
// grows by each carbon it gains about 0.7 of the time, so that one of sixteen is 0.7^14 as common as one of two (Anderson–Schulz–Flory).
// They make methane, a tenth of the hydrogen, as Lost City's water carries methane that no life made, a tenth as much as its hydrogen
// (Proskurowski et al. 2008); and iron minerals turn nitrogen into ammonia (Brandes et al. 1998), here as much as amino acids, for
// want of a measure of how fast at a vent. Rock gives vent water what keeps it as the era began, beside what is made in it (ground).
export const ABIOTIC = {
  'co2+h2>ace+h2o': 1.2e-6, 'co2+h2+nh3>aa+h2o': 1.2e-7, 'co2+h2>fa+h2o': 1.2e-6 * 0.7 ** 14, 'co2+h2>ch4+h2o': 1.2e-6, 'h2+n2>nh3': 1.2e-7,
};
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
//   Siderite, iron carbonate, and vivianite, iron phosphate, settle out more slowly, of what water holds beyond what it can (SALTS): of
// iron, against its carbonate, which there is more of the more carbon and the more alkaline the water; and of phosphate, against its
// iron and phosphate ions, which there are more of the more alkaline the water (pK 6.35, 10.33; 2.15, 7.2, 12.35). The Archean sea at
// large was saturated with both, as iron rich lakes are today (Matano: Crowe et al. 2008), and so held its iron and phosphate down.
const bisulfide = pH => 1 - 1 / ions(H2S, pH);
const carbonate = pH => 1 / (1 + 10 ** (10.33 - pH) + 10 ** (16.68 - 2 * pH)), phosphate = pH => 1 / (1 + 10 ** (12.35 - pH) + 10 ** (19.55 - 2 * pH) + 10 ** (21.7 - 3 * pH));
const S0 = BIOME.open.start, FES = SEA * S0[H2S] * bisulfide(7.5), FECO3 = SEA * S0[CO2] * carbonate(7.5), VIV = SEA ** 3 * (S0[PHO] * phosphate(7.5)) ** 2;
const PYRITE = 1 / 60, SALTS = 1 / 600, UNIT = HOLDS[FE2];
const MINERALS = [
  { name: 'pyrite', of: [[FE2, -1], [H2S, -2], [H2, 1]], rate: (c, pH) => PYRITE * Math.max(0, c[FE2] * c[H2S] * bisulfide(pH) - FES * 10 ** (7.5 - pH)) },
  { name: 'pyrite from rust', of: [[FE3, -1], [H2S, -2], [H2, 0.5]], rate: (c, pH) => PYRITE * c[FE3] * c[H2S] * bisulfide(pH) },
  { name: 'siderite', of: [[FE2, -1], [CO2, -1, 'carbon']], rate: (c, pH, dic) => SALTS * Math.max(0, c[FE2] - FECO3 / Math.max(1e-30, dic * carbonate(pH))) },
  { name: 'vivianite', of: [[FE2, -3], [PHO, -2]], rate: (c, pH) => SALTS / 2 * Math.max(0, c[PHO] - Math.sqrt(VIV / Math.max(1e-30, c[FE2] ** 3)) / phosphate(pH)) },
];
const settling = (c, pH, i, dic = c[CO2]) => MINERALS.reduce((a, m) => a - m.of.reduce((b, [j, n]) => b + (j === i ? n : 0), 0) * m.rate(c, pH, dic) * UNIT / HOLDS[i], 0); // what minerals take of i each second
// Sunlight rusts ferrous iron, splitting off water's hydrogen, as UV did to the Archean sea's iron (Braterman, Cairns-Smith & Sloper
// 1983): each second, this share of the iron in water in full sun, enough to keep the Archean shallows' rust as it began, before life
const PHOTO = BIOME.shallows.start[FE3] / SINKS / BIOME.shallows.start[FE2] / sunlit(BIOME.shallows.light);

// How much of the map each biome covers, and the stretch of each nearest the middle
function survey(land) {
  const n = {}, near = {}; let all = 0;
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
    const s = land.site(i, j), b = s.b.id, d = i * i + j * j; n[b] = (n[b] || 0) + 1; all++;
    if (!near[b] || d < near[b].d) near[b] = { s, d };
  }
  for (const k in n) n[k] /= all;
  return { cover: n, near: Object.fromEntries(Object.entries(near).map(([k, v]) => [k, v.s])) };
}

export class Planet {
  constructor(world) {
    this.world = world; this.land = world.land; this.t = 0; this.due = 0; this.turn = 0; this.next = SETTLE;
    this.told = {}; this.oxicStart = false; // told: the planet's news already told
    const { cover, near } = survey(this.land); this.cover = cover; this.near = near;
    this.dead = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)])); // what each biome's dead come apart into, of food, each second (Life)
    this.climate = new Climate('archean', 0); this.land.clim = this.climate.at; // what the climate does to each biome's warmth, pH and light
    this.climate.carbon = k => this.land.chem[k][CO2] / this.land.from[k][CO2]; // each biome's pH follows its own carbon
    this.pools(); this.processes(); this.ground();
  }

  pools() {
    const P = (id, o) => new Pool(id, new Float64Array(NF), o);
    const room = i => (CLUMPED.includes(i) ? CLUMPS : 1);
    this.water = Object.fromEntries(BIOMES.map(b => [b.id, new Pool(b.id, this.land.chem[b.id], { depth: DEPTH, room })]));
    this.rock = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)])); // what each biome's rock gives its water each second (ground)
    this.buries = new Float64Array(NF); // how fast the sea floor buries what rock gives, each second (ground)
    this.vents = 0; // the iron that vents bring beyond IRON.volc's, to make pyrite of the sulfide that reaches the sea (ground)
    this.sea = P('sea', { depth: 4 * IRON.start * AIR / SEA, pH: 7.5 }); // as deep as it takes to hold the Archean's iron
    this.bury = TODAY * AIR / AIR_BUF.o2 / 5 / (2 * SEA * this.sea.depth); // gypsum, each second
    this.air = P('air', { depth: AIR, room: (i, v) => (i === CO2 ? buffered(v * MIX(CO2)) : 1) });
    this.space = P('space', { endless: true }); // where hydrogen escapes to
    this.mantle = P('mantle', { endless: true }); this.crust = P('crust', { endless: true });
  }
  processes() {
    const { air, sea, climate: c } = this, flows = this.flows = [], burns = this.burns = [], catalysed = this.catalysed = {}, lives = this.lives = {};
    const from = (m, carbon) => m.of.map(([i, n, where]) => (where === 'carbon' ? [i, n, carbon] : [i, n])); // where a mineral's carbon comes from
    for (const b of BIOMES) {
      const k = b.id, w = this.water[k], cover = this.cover[k] || 0, T = () => Math.max(-1.8, b.T + c.at[k].dT), pH = () => b.pH + c.at[k].dpH;
      flows.push(new Transfer(k + ' and the sea', w, sea, i => (i === CO2 ? 0 : 1 / RENEWAL), { share: cover }));
      flows.push(new Transfer(k + "'s rock", w, this.crust, null, { of: (b.rock || []).map(id => IX[id]), flux: i => this.rock[k][i] * this.gives(b, i) }));
      flows.push(this.exchange(k, new Transfer(k + ' and the air', w, air, i => (i === CO2 ? KX * b.air * c.at[k].air + 1 / RENEWAL : CHEM[i].gas ? KX * b.air * c.at[k].air / ions(i, pH()) : 0),
        { share: cover, eq: (i, v) => (i === CO2 ? this.carbonate(k, v) : solubility(i, T()) * ions(i, pH()) * v) })));
      flows.push(new Transfer(k + "'s rain", w, air, null, { share: cover, of: RAINED, flux: i => RAIN * air.c[i] * AIR }));
      flows.push(new Transfer(k + "'s bottom", w, this.crust, i => (i === FE3 ? 1 / SINKS : 0))); // rust sinking
      flows.push(lives[k] = new Life(this, k)); // life out of sight, and its dead
      flows.push(new Transfer(k + "'s rust and phosphate", w, this.crust, null, { of: [PHO], flux: () => -SCAVENGE * w.c[PHO] * w.c[FE3] / SINKS * w.depth }));
      for (const m of MINERALS) flows.push(new Transfer(k + "'s " + m.name, w, this.crust, null, { mineral: from(m, w), flux: () => m.rate(w.c, pH(), w.c[CO2]) * UNIT * w.depth }));
      // oxygen rusts iron, as far as there is enough of it and the water lets it, and burns what else is reduced
      burns.push(this.rusts(new Reaction('fe2+h2o+o2>fe3', w, q => q[O2] * HOLDS[O2] * RUST * rustsAt(pH()) * Math.min(1, q[FE2] / PLENTY)), cover));
      for (const key in BURNS) burns.push(burning(key, w));
      burns.push(new Reaction('fe2+h2o>fe3+h2', w, q => PHOTO * sunlit(b.light * c.at[k].light) * shade(air.c[O2]) * q[FE2] * HOLDS[FE2] / 2, { reads: [air] }));
      burns.push(...(catalysed[k] = b.vent ? Object.keys(ABIOTIC).map(key => new Reaction(key, w, q => ABIOTIC[key] * q[H2] * HOLDS[H2])) : []));
    }
    flows.push(new Transfer('the sea and the air', sea, air, i => (CHEM[i].gas && i !== CO2 ? SURFACE / ions(i, this.acidity()) : 0), { eq: (i, v) => this.even(i) * v }));
    flows.push(new Transfer('hydrothermal iron', sea, this.mantle, null, { of: [FE2], flux: () => (4 * IRON.volc * AIR + this.vents) * this.k.sea }));
    flows.push(new Transfer('weathered pyrite', sea, this.crust, null, { of: [H2S], reads: [air], flux: () => this.bury * SEA * sea.depth * WEATHERED(air.c[O2]) }));
    for (const m of MINERALS) flows.push(new Transfer(m.name, sea, this.crust, null, { mineral: from(m, air), reads: [air], flux: () => m.rate(sea.c, this.acidity(), this.carbonate('open', air.c[CO2])) * UNIT * sea.depth * DEEP }));
    flows.push(new Transfer('rust and phosphate settling', sea, this.crust, null, { of: [PHO], flux: () => -SCAVENGE * sea.c[PHO] * sea.c[FE3] * BANDED * sea.depth }));
    flows.push(new Transfer('the sea floor', sea, this.crust, i => (i === SO4 ? this.bury : i === FE3 ? BANDED : MADE.has(i) ? 1 / RENEWAL : i === PHO ? this.buries[i] * this.kept() : this.buries[i]))); // gypsum, banded iron, the dead, minerals
    // the air's own sinks, which the era's start goes by (ground): what it loses to rock and space, and its chemistry
    const sinks = this.sinks = [
      new Transfer('oxygen weathering rock', air, this.crust, i => (i === O2 ? 1 / AIR_BUF.o2 : 0)),
      new Transfer('hydrogen escaping', air, this.space, i => (i === H2 ? 1 / AIR_BUF.h2 : 0)),
      ...Object.keys(BURNS).map(key => firstOrder(key, air, q => BURNS[key] * BURN.air * q[O2] * burnsMethane(q[O2]))),
      ...Object.keys(LIGHT).map(key => firstOrder(key, air, q => (LIGHT[key] ? shade(q[O2]) : 1) / AIR_BUF[CHEM[acting(RX[key])[0]].id])),
      ...Object.entries(LIGHTNING).map(([key, [ox, at, p, mol]]) => firstOrder(key, air, q => perSecond(N2, mol / 2) * EARTH() * (Math.max(0, q[ox]) / at) ** p / Math.max(q[N2], 1e-9))),
    ];
    for (const s of sinks) (s instanceof Transfer ? flows : burns).push(s);
    this.escapes = flows.filter(t => t.b === this.space); // what the crust's store loses (step)
    burns.push(this.seaRust = new Reaction('fe2+h2o+o2>fe3', sea, (q, p) => q[O2] * HOLDS[O2] * SEA_RUST * rustsAt(p.pH) * Math.min(1, q[FE2] / PLENTY)));
    for (const key in BURNS) burns.push(burning(key, sea));
    this.bulk = new System(BIOMES.map(b => this.water[b.id]), [sea, air], [...flows, ...burns]); // all at once, each step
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
  gives(b, i) { return RED[i] > 0 ? this.k.crust * (b.vent ? this.k.sea : 1) : 1; }
  exchange(k, t) { (this.trades || (this.trades = [])).push([k, t]); return t; }
  rusts(r, cover) { (this.rusting || (this.rusting = [])).push([r, cover]); return r; }
  // A biome's water that is even with v of CO2 in the air: its carbonate, which holds dissolved carbon as the square root of the air's CO2
  carbonate(k, v) { return this.land.from[k][CO2] * Math.sqrt(Math.max(0, v) / this.x0[CO2]); }
  // The air, sea and rock an era starts with. The sea at large is the open sea's water with the iron and sulfate of its era. The air is
  // without life, as the climate's start has it, and otherwise even with the sea, unless its sinks (sinks) take a gas that rock gives
  // faster than rock could keep the sea's (hydrogen): then the air holds as much as rock keeps there, and the sea is even with that.
  // Each biome's rock gives what keeps its water as the era began, against the sea it mixes through, the air it loses gases to, the minerals and phosphate that settle out of
  // it, and what vent rock makes in it (ABIOTIC), before life: with what its rock does not give it, of oxygen, iron, sulfide, rust and
  // phosphate, as the sea, the air, sunlight and settling would leave it (lifeless). What rock gives that the air does not lose ends up
  // in the sea, whose floor buries it again (BURIED), as fast as keeps the sea as the era began, along with what rust takes; iron and
  // sulfate settle out as siderite and gypsum. Hydrothermal water brings an iron sea all the iron it needs to make pyrite of the sulfide
  // that reaches it, as Archean vents did, sulfide being scarce beside iron in what they gave off (Kump & Seyfried 2005); what it brings
  // beyond that settles out as siderite. All as the climate was then (at0).
  ground() {
    this.store = STORE(); this.k = { crust: 1, sea: 1 }; // the crust's reducing power, and what rock gives of what is reduced (step)
    const ox = this.oxicStart, c = this.climate, at = c.at0, from = this.land.from, x0 = this.x0 = new Float64Array(NF), s = this.sea.c;
    const Ts = Math.max(-1.8, c.ref.Tm - 273.15), even = i => solubility(i, Ts) * ions(i, this.sea.pH); // the sea then
    s.set(from.open); s[CO2] = 0; s[FE2] = ox ? 0 : SEA; s[SO4] = ox ? SEA : 0;
    x0[CO2] = c.ref.p / MIX(CO2); x0[CH4] = BACKGROUND[c.era] / MIX(CH4); x0[O2] = ox ? TODAY : 0;
    const cv = b => this.cover[b.id] || 0, pH = b => b.pH + at[b.id].dpH;
    const k = (b, i) => KX * b.air * at[b.id].air / ions(i, pH(b)), sol = (b, i) => solubility(i, Math.max(-1.8, b.T + at[b.id].dT)) * ions(i, pH(b));
    const loss = i => { const q = Float64Array.from(x0), v = (q[i] = x0[i] || 1e-9); return -this.sinks.reduce((a, t) => a + t.pace(i, q), 0) / v; }; // what the air's sinks take of gas i each second, of each unit
    const rocks = i => BIOMES.filter(b => (b.rock || []).includes(CHEM[i].id));
    // what a biome's water at the start sends on to the sea, through the water or the air
    const sends = (b, i) => (from[b.id][i] - s[i]) / RENEWAL + (CHEM[i].gas ? k(b, i) * (from[b.id][i] - sol(b, i) * x0[i]) : 0);
    const into = i => rocks(i).reduce((a, b) => a + cv(b) * Math.max(0, sends(b, i)), 0);
    for (const i of GAS) if (i !== CO2 && i !== CH4 && i !== O2) {
      x0[i] = s[i] / even(i); const r = rocks(i);
      if (r.length && AIR * loss(i) * x0[i] > DEPTH * into(i)) { x0[i] = DEPTH * r.reduce((a, b) => a + cv(b) * k(b, i) * from[b.id][i], 0) / (AIR * loss(i) + DEPTH * r.reduce((a, b) => a + cv(b) * k(b, i) * sol(b, i), 0)); }
    }
    for (const i of GAS) if (i !== CO2) s[i] = even(i) * x0[i];
    this.air.c.set(x0);
    // what settles out of each biome's water as minerals and with rust, and what vent rock makes in it, without life; and what reaches
    // the sea of what the air does not lose: what biomes with rock that gives it send on, and what the others make, less what settles out
    // of their water, which the sea makes up
    const was = Object.fromEntries(BIOMES.map(b => [b.id, this.lifeless(b, s, x0, at)]));
    const settles = (b, i) => { const o = was[b.id]; return (i === PHO ? SCAVENGE * o[PHO] * o[FE3] / SINKS : 0) + settling(o, pH(b), i); };
    const made = (b, i) => this.catalysed[b.id].reduce((a, r) => a + r.pace(i, was[b.id]), 0);
    const net = i => BIOMES.reduce((a, b) => a + cv(b) * ((b.rock || []).includes(CHEM[i].id) ? sends(b, i) : made(b, i) - settles(b, i)), 0);
    this.vents = s[FE2] > 0 ? Math.max(0, net(H2S)) / 2 : 0;
    for (const b of BIOMES) { const f = this.rock[b.id].fill(0); for (const id of b.rock || []) f[IX[id]] = Math.max(0, sends(b, IX[id]) + settles(b, IX[id]) - made(b, IX[id])); }
    this.buries.fill(0);
    const taken = { [PHO]: SCAVENGE * s[PHO] * s[FE3] * BANDED }; // what rust takes of the sea's phosphate then
    for (const i of BURIED) this.buries[i] = Math.max(0, DEPTH * net(i) - AIR * loss(i) * x0[i] - (taken[i] || 0) * this.sea.depth) / (Math.max(s[i], 1e-3) * this.sea.depth * (i === PHO ? this.kept(x0[O2]) : 1));
  }
  // A biome's water at the start as its rock keeps it, with what the rock does not give of oxygen, iron, sulfide, rust and phosphate as the sea,
  // the air, sunlight and settling would leave it without life: oxygen as the air and sea bring it and iron rusts it; ferrous iron and
  // sulfide as the sea and air bring them and rust and minerals take them; rust as sunlight and oxygen make it out of the iron there,
  // and the sea brings it, against its settling; and phosphate as the sea brings it and rust and vivianite take it down. Each is even
  // with the others, found by turns. What rock gives does not count what oxygen rusts or burns of it, so that oxygen rusts no more iron
  // here than the sea brings.
  lifeless(b, s, x0, at) {
    const o = Float64Array.from(this.land.from[b.id]), rock = new Set((b.rock || []).map(id => IX[id])), pH = b.pH + at[b.id].dpH, T = Math.max(-1.8, b.T + at[b.id].dT);
    const k = i => KX * b.air * at[b.id].air / ions(i, pH), e = i => solubility(i, T) * ions(i, pH) * x0[i]; // its air exchange, and what is even with the air
    const R = 1 / RENEWAL, photo = PHOTO * sunlit(b.light * at[b.id].light) * shade(x0[O2]);
    const per = i => settling(o, pH, i) / Math.max(o[i], 1e-9); // what minerals take of each of i, each second
    const rusts = () => (rock.has(FE2) ? 0 : RUST * rustsAt(pH) * Math.min(1, o[FE2] / PLENTY)); // of the oxygen there, each second
    const set = (i, v) => { if (!rock.has(i)) o[i] = (o[i] + v) / 2; };
    for (let n = 0; n < 400; n++) {
      set(O2, (s[O2] * R + k(O2) * e(O2)) / (R + k(O2) + rusts()));
      set(FE2, s[FE2] * R / (R + 4 * o[O2] * rusts() / Math.max(o[FE2], 1e-9) + photo + per(FE2)));
      set(H2S, (s[H2S] * R + k(H2S) * e(H2S)) / (R + k(H2S) + per(H2S)));
      set(FE3, (s[FE3] * R + 4 * o[O2] * rusts() + photo * o[FE2]) / (R + 1 / SINKS + per(FE3)));
      set(PHO, s[PHO] * R / (R + SCAVENGE * o[FE3] / SINKS + per(PHO)));
    }
    return o;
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
  // Work out again what a species does to its water, if it has changed or its water has. Returns whether it did.
  freshen(s) {
    const at = this.world.expect(s.home.x, s.home.y), e = s.ex;
    if (e && e.g === s.g && MEMORY.every(i => Math.abs(at.c[i] - e.c[i]) < 0.01 + 0.2 * e.c[i])) return false;
    const q = exchange(s.g, at);
    s.ex = { g: s.g, c: Float64Array.from(at.c), at: { T: at.T, pH: at.pH, light: at.light }, ph: express(s.g), q, rate: q.rate, live: q.some(v => v !== 0), died: q.died || 0, meets: new Map() };
    if (!s.mass) this.found(s);
    return true;
  }
  // A species' mass: all its cells in a window full of its biome, as what they would come apart into, in the units of an exchange
  // (cell.js). It is only ever what they took from their water to build themselves (found, births), less what their dead gave back
  // (Life), so nothing comes or goes but by chemistry.
  // A species' first cells, there before anyone looked, built from their water, as far as it holds what they are made of
  found(s) {
    const p = this.water[s.home.k], n = this.world.F[0].length, b = s.ex.q.body; let f = 1;
    for (let i = 0; i < NF; i++) if (b[i] > 0) f = Math.min(f, 0.999 * p.c[i] * p.holds(i) * n * HOLDS[i] / (s.pop * b[i]));
    s.mass = new Float64Array(NF);
    for (let i = 0; i < NF; i++) { s.mass[i] = s.pop * b[i] * f; p.add(i, -s.mass[i] / (n * HOLDS[i])); }
  }
  // A share f of species a's cells become species b's, bodies and all: half of them as one splits in two, or those that go elsewhere
  part(a, b, f) {
    b.pop = (b.pop || 0) + a.pop * f; a.pop *= 1 - f;
    if (a.mass) { b.mass ||= new Float64Array(NF); for (let i = 0; i < NF; i++) { b.mass[i] += a.mass[i] * f; a.mass[i] *= 1 - f; } }
  }
  // A species gone from its biome: its last cells die, and come apart into its water as all the dead do (Life)
  lose(s) {
    const p = this.water[s.home.k], n = this.world.F[0].length;
    if (s.mass && p) for (let i = 0; i < NF; i++) p.add(i, s.mass[i] * kept(i) / (n * HOLDS[i]));
    s.mass = null; s.pop = 0;
  }
  // A little of the slow work at a time: now and then one more biome settled, and exchanges out of date. ms: how long it may take
  work(ms) {
    const w = this.world, end = performance.now() + ms;
    if (this.t >= this.next) { // as the window would find it, were it to go there now
      this.next = this.t + SETTLE; const k = BIOMES.map(b => b.id).find(id => !w.life.has(id) && this.near[id]);
      if (k) w.life.set(k, w.catchUp(w.settlers(k, this.near[k])));
    }
    const l = this.everyone();
    for (let n = 0; n < l.length && performance.now() < end; n++) this.freshen(l[this.turn = (this.turn + 1) % l.length]);
  }

  step(dt) {
    this.due += dt; if (this.due < 0.5) return;
    const h = this.due; this.due = 0; this.t += h;
    // Transfers, reactions and life all at once (System)
    const into = this.into = new Float64Array(NF), c = this.climate; let rust = 0;
    this.k.crust = clamp(this.store / STORE()); this.k.sea = (1 - LAND(c.ago(this.t))) / (1 - LAND(GEO[c.era]));
    this.deaths(h); this.bulk.step(h);
    for (const t of this.escapes) for (const i of MEMORY) if (t.moved[i]) this.store += t.moved[i] * HOLDS[i] * RED[i] / HOLDS[O2] / AIR; // the crust's store, as concentration of the whole air
    for (const [, t] of this.trades) for (const i of GAS) into[i] -= t.moved[i] * t.share / h; // what the biomes gave the air, each second
    for (const [r, a] of this.rusting) rust += a * r.ran;
    this.rusted = rust / HOLDS[O2] / h; // what rusting burnt, as oxygen each second
    this.births(h);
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
  // and its virus come to it as fast as they can, the virus as numerous as kills it as fast as it is born. Cells starve as those in
  // sight do, paying their upkeep before they grow: with a share x of the food they were measured in (Life), they are born x times as
  // fast, and so many die as the rest of their food would not keep (exchange's upkeep), so that a species just keeping up with its
  // upkeep neither grows nor shrinks (Pirt 1965). Numbers are to a window full of the biome, cells and viruses alike. Who is born comes
  // after the step (births).
  deaths(h) {
    const w = this.world, [, , W, H] = w.window(), area = W * H;
    for (const [k, l] of w.life) {
      const go = new Map(this.lives[k].going()), here = this.living(k).filter(s => s.ex);
      const site = this.near[k], at = site ? w.climate(site.x, site.y) : here.length ? here[0].ex.at : null; if (!at) continue;
      const fade = l.strains.map(v => decay(v.p, at.T, at.pH, at.light, BIOME[k].silt) / LASTS), made = new Float64Array(l.strains.length), held = new Map();
      for (const s of here) {
        const e = s.ex, x = go.get(s) || 0, born = e.rate * x, starve = e.died ? 1 / e.died : e.q.upkeep * Math.max(0, 1 - x), fits = [];
        l.strains.forEach((v, j) => { let m = e.meets.get(v); if (!m) e.meets.set(v, (m = meeting(v.p, s, e, area))); if (m.beta) fits.push([j, m]); });
        const [j, m, n] = fits.filter(([, m]) => m.b > 1).map(([j, m]) => [j, m, fade[j] / (m.beta * (m.b - 1))]).sort((a, b) => a[2] - b[2])[0] || [];
        const kill = fits.reduce((a, [j, m]) => a + m.beta * l.strains[j].pop, 0);
        if (m && born > starve && s.pop >= n) { // held by its virus, which kills as many as are born, and more till it is down to the balance
          s.dying = born + (1 - (n / s.pop) ** (1 - Math.exp(-(born + fade[j]) * h))) / h;
          held.set(j, Math.max(held.get(j) || 0, (born - starve) / m.beta));
        } else s.dying = starve + kill; // as they come
        s.dying = Math.min(s.dying, 1 / h); // but no more than there are
        // and those that burst, shared among the viruses as often as each gets in: all each makes but the one that got in
        const burst = kill ? Math.max(0, s.dying - starve) * s.pop * h / kill : 0;
        for (const [j, m] of fits) made[j] += burst * m.beta * l.strains[j].pop * (m.b - 1);
      }
      l.strains.forEach((v, j) => { v.pop = held.has(j) ? v.pop * (held.get(j) / v.pop) ** (1 - Math.exp(-fade[j] * h)) : v.pop * Math.exp(-fade[j] * h) + made[j]; });
    }
  }
  // Who was born out of sight, in the step just taken: each species' cells as fast as the water let them copy themselves (exchange,
  // Life), and the bodies and stores they built from it, against those who died (deaths) and what they were. Just as the step's own
  // flows have it, so that what the born took from the water and the dead gave back to it is what the species' mass gained and lost.
  births(h) {
    const kin = this.kin();
    for (const k of this.world.life.keys()) {
      for (const [s, x] of this.lives[k].going()) {
        const d = dying(s, x), { rate, body } = s.ex.q;
        for (let i = 0; i < NF; i++) s.mass[i] += (s.pop * x * rate * body[i] - d * s.mass[i]) * h;
        s.pop += s.pop * (s.ex.rate * x - d) * h;
      }
      if (kin && kin.home.k === k) kin.pop = Math.max(kin.pop, KIN_FEW);
    }
  }
  // Between generations the species of biomes out of sight evolve, as those in sight do (World.evolve), having grown and shrunk as
  // they lived (turnover): one with less than half a cell to a window full dies out, and a common one may split, on the same odds as
  // in sight (split: World's SPLIT_MIN and SPLIT_ODDS). Kinds of virus come and go (virus.js drift).
  // Returns news of the planet, if any, for the list of what happened while the player divided.
  evolve(split) {
    const w = this.world, news = [];
    const tell = k => { if (!this.told[k]) { this.told[k] = 1; news.push({ text: PLANET_NEWS[k] }); } };
    if (this.red < GONE) tell('rusted');
    if (this.air.c[O2] > OXIC) tell('oxic');
    const c = this.climate, k = this.chill || { edge: c.edge, ice: c.ice }; this.chill = null; // ice can come and go, and so be told of again
    if (k.ice > 0.97) tell('snowball'); else if (k.edge < 60 && !this.told.snowball) tell('ice'); // not as a snowball thaws
    if (this.told.snowball && c.ice < 0.3) { tell('thaw'); delete this.told.snowball; }
    if (this.told.ice && c.edge > 72) delete this.told.ice;
    for (const [k, l] of w.life) {
      const here = this.living(k), all = here.reduce((a, s) => a + s.pop, 0);
      if (l.list.some(s => s.pop >= 0.5)) l.list = l.list.filter(s => s.pop >= 0.5 || this.lose(s));
      if (w.share && k in w.share) continue; // in sight, the window's own evolution has done the rest (World.evolve)
      w.catchUp(l); drift(w.rng, l, k);
      if (split) for (const s of here) if (s.pop >= Math.max(2, split[0] * all) && w.rng() < s.pop / all / split[1]) { // the player's kind too, which stays the player's
        const at = w.expect(s.home.x, s.home.y), d = branch(s, w.rng, at, w.ring, s.home, w.species.map(q => q.name).concat(l.list.map(q => q.name)), w.worth(l, at, s));
        this.part(s, d, 0.5); l.list.push(d);
      }
    }
    return news;
  }
  // The planet as a lineage's era began (GEO): today's, already oxygenated, for those that began after it changed (oxic); otherwise
  // the climate of then, with rock giving what keeps the water as it was. Its life is built from the water of then.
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
    return { t: Math.round(this.t), told: this.told, air: o(this.air.c), sea: o(this.sea.c), oxic: this.oxicStart || undefined, climate: this.climate.save(), crust: +(this.store / STORE()).toPrecision(4) };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    if (d.oxic) this.oxic();
    this.t = d.t; this.next = this.t + SETTLE; this.told = d.told;
    this.climate.load(d.climate); this.ground(); this.store = d.crust * STORE();
    const fill = (pool, o) => { for (const k in o) pool.c[IX[k]] = o[k]; };
    this.sea.c.fill(0); // saves omit zero concentrations, including compounds added later
    fill(this.air, d.air); fill(this.sea, d.sea);
  }
}

// How far oxygen in the air has come towards weathering sulfate out of rock as fast as today
const WEATHERED = o2 => clamp(o2 / TODAY);
// What a reaction acts on, the first gas it takes but oxygen, and how many of it each run takes
const acting = rx => rx.reL.find(([j]) => j !== O2);
// A reaction that takes a share k(c) each second of what it acts on, as far as there is enough of the rest it takes
function firstOrder(key, pool, k) {
  const r = new Reaction(key, pool, c => { const [i, n] = acting(r.rx); return c[i] * HOLDS[i] / n * k(c); });
  return r;
}
// What a biome's species do to its water, all of it out of sight: each what its exchange has it do (freshen), for as many cells as it
// has and as fast as the water lets them, and its dead, as many as are dying (deaths), coming apart into what they were built of and
// their stores (a species' mass), as cells in sight do (World.lyse), but for what is buried with them (LIFE). A cell draws what it takes in proportion to how much of it there is (cell.js
// drawRate), against the water it was measured in (World.expect), and the time it spends gathering each adds up, in proportion to how
// much of all it takes is that (a synthesizing unit, Kooijman 2010): so what it takes most of holds it back most as it runs short,
// and a trace of something it happens to take hardly at all. What it gives off and builds goes as what it takes.
class Life {
  constructor(planet, k) { this.P = planet; this.k = k; this.pool = planet.water[k]; this.reads = [this.pool]; this.dead = planet.dead[k]; }
  // Each living species with its exchange, and how fast it goes in the water as it stands: 1 in the water it was measured in, nothing
  // if it cannot live there at all
  *going() {
    const p = this.pool, c = p.c;
    for (const s of this.P.living(this.k)) {
      if (!(s.ex && s.mass && s.pop > 0)) continue;
      if (!s.ex.live) { yield [s, 0]; continue; }
      const { q, c: was } = s.ex; let all = 0, t = 0;
      for (let i = 0; i < NF; i++) if (q[i] < 0) { all -= q[i]; t -= q[i] / Math.max(1e-300, Math.max(0, c[i]) * p.holds(i) / p.depth / Math.max(was[i], 1e-12)); }
      yield [s, all ? all / t : 1];
    }
  }
  flow(add) {
    const w = this.pool, n = this.P.world.F[0].length;
    for (const [s, x] of this.going()) {
      const { q } = s.ex, d = dying(s, x);
      for (let i = 0; i < NF; i++) { const v = s.pop * x * q[i] + d * s.mass[i] * kept(i); if (v) add(w, i, v / (n * HOLDS[i])); }
    }
  }
  // What the dead came apart into, of food, each second, in concentration (World.clumps)
  record() {
    const per = 1 / (DEPTH * this.P.world.F[0].length); this.dead.fill(0);
    for (const [s, x] of this.going()) { const d = dying(s, x); for (const i of MADE) this.dead[i] += d * s.mass[i] * per / HOLDS[i]; }
  }
}
// What of the dead goes back to the water: all but the share of what life alone makes that is buried with them (LIFE)
const kept = i => (MADE.has(i) ? 1 - LIFE.buried : 1);
// How often a cell of species s, its exchange e, takes in a loose virus of kind p, for each to a window full of the area: as often as it
// sweeps into one that gets in (virus.js), of those it would meet were they and the cells spread evenly (PATCHY); and how many it
// bursts into
const meeting = (p, s, e, area) => ({ beta: sweeps(p, e.ph, e.at) * grip(p, s.g) * fit(p, e.at.T, e.at.pH) * PATCHY / area, b: burst(p, e.ph, e.at.T, e.at.pH) });
// Of the meetings that viruses and cells spread evenly through a biome would have, the share they have: viruses burst out of a cell
// together and stay near where it was, among the cells it grew up with, which they mostly get into or are lost with, so that few reach
// cells further off. Fitted, so that viruses hold the species they fit at about as many cells to a window full as the window's own
// viruses leave, a hundred or so, rather than a few
const PATCHY = 0.1;
// How many of a species' cells die each second, of each one: as turnover last found, or until then as many as are born
const dying = (s, x) => (s.dying ?? s.ex.rate * x);
// Oxygen burning something reduced in a pool of water, by both concentrations
function burning(key, w) {
  const r = new Reaction(key, w, c => { const e = c[O2]; if (!(e > 0)) return 0; const [i, n] = acting(r.rx); return BURN.water * e * c[i] * HOLDS[i] / n; });
  return r;
}
