// The planet's climate, and the slow carbon cycle that steers it.
//   Temperature: a latitudinal energy balance model (Budyko, Sellers, North): bands from the equator to the pole, each warmed by
//   the Sun, cooled by infrared, and sharing heat with its neighbours by diffusion; ice reflects sunlight, so a planet that cools
//   far enough can freeze over and stay frozen until it warms well past where it froze. The Sun shone fainter in the past
//   (Gough 1981). Infrared goes by Williams & Kasting's (1997) fit to a radiative-convective model, which carries water vapour's
//   greenhouse; CO2 and methane add their forcings from line-by-line calculations (Byrne & Goldblatt 2014), methane's net of the
//   sunlight it absorbs at Archean amounts, and nitrous oxide its forcing as Myhre et al. (1998) fit it.
//   Carbon: volcanoes breathe out CO2; rain weathers silicate rock, faster the warmer and wetter it is and the more CO2 there is,
//   and the rivers carry it to the sea, where it settles as limestone; seawater reacting with the hot rock of the sea floor takes
//   up a little more. So the planet keeps its own temperature (Walker, Hays & Kasting 1981): too cold and CO2 builds up, too warm
//   and it is drawn down. Ice-covered land does not weather, which is how a frozen planet eventually thaws. The CO2 is the air's
//   (planet.js), where volcanoes and weathering move it as transfers (bulk.js), at the rates worked out here, and life's breathing
//   moves it too; the sea's carbonate takes up most of any change (store).
// Geology keeps its own clock (GEO): a second of play is a million years. The first cells to keep their genes in DNA begin near the
// last universal common ancestor, an acetogen living on vent hydrogen some 4.2 billion years ago (Moody et al. 2024), half an hour
// of play before the Great Oxygenation, 2.43 billion years ago; lineages from later begin later.
// The game starts each era at 10 °C, with ice on the polar seas, which its sea-ice biome (biomes.js) stands for, as the glacial
// deposits of 2.9 billion years ago (the Pongola glaciation) show the Archean could have; and with the CO2 the faint Sun needs for that;
// what changes after that is what each biome feels (at).
import { geology, luminosity } from './geology.js';
import { clamp } from './util.js';
import { BIOMES } from './biomes.js';
import { HOLDS } from './chem.js';

export const GEO = { myr: 1, hadean: 4200, archean: 2800, oxic: 2200 }; // millions of years per second of play, and when each era's games begin, in millions of years ago
export { luminosity }; // the Sun's brightness, of today's (Gough 1981)
const S0 = 1361, START = 283.15; // sunlight today, W m-2; how warm each era starts out, K

// Infrared to space for a surface temperature T (K) under pCO2 p (bar), with water vapour, from Williams & Kasting (1997, eq. A18).
const WK = [9.468980, -7.714727e-5, -2.794778, -3.244753e-3, -3.547406e-4, 2.212108e-2, 2.229142e-3, 3.088497e-5, -2.789815e-5, -3.442973e-3,
  -3.361939e-5, 9.173169e-3, -7.775195e-5, -1.679112e-7, 6.590999e-8, 1.528125e-7, -3.367567e-2, -1.631909e-4, 3.663871e-6, -9.255646e-9];
const wk = (T, p) => {
  const f = Math.log(clamp(p, 1e-5, 10) / 3.3e-4), t = clamp(T, 190, 380), C = WK, f2 = f * f, f3 = f2 * f, f4 = f3 * f, t2 = t * t, t3 = t2 * t;
  return C[0] + C[1] * f + C[2] * t + C[3] * f * t + C[4] * f2 + C[5] * t2 + C[6] * f2 * t + C[7] * f * t2 + C[8] * f2 * t2 + C[9] * f3 + C[10] * t3 + C[11] * f3 * t
    + C[12] * f3 * t2 + C[13] * f * t3 + C[14] * f2 * t3 + C[15] * f3 * t3 + C[16] * f4 + C[17] * f4 * t + C[18] * f4 * t2 + C[19] * f4 * t3;
};
// That fit's own CO2 greenhouse is weaker than today's line data give, so it is held at pre-industrial CO2 and CO2's forcing added on:
// Myhre et al.'s (1998) 5.35 W m-2 per e-fold near today, growing faster at high CO2 to match Byrne & Goldblatt's (2014) 26 W m-2 at 1%.
export const P0 = 2.8e-4;
const co2Forcing = p => { const u = Math.log(p / P0); return 5.35 * u + (u > 0 ? 0.54 * u * u : 0); };
// Methane's net forcing, W m-2, against none, by mixing ratio. Byrne & Goldblatt (2014) give 7.2 at 1e-4 (8.6 infrared less 1.4 of
// sunlight absorbed); above 1e-3 the sunlight it absorbs all but cancels what more it adds (Byrne & Goldblatt 2015). Below 1e-6, Myhre et al.
const CH4F = [[-7, 0.36], [-6, 1.14], [-5, 3.0], [-4, 7.2], [-3, 10.0], [-2, 11.0]];
const ch4Forcing = m => {
  if (m <= 1e-7) return 0.036 * Math.sqrt(Math.max(0, m) * 1e9);
  const l = Math.log10(m); for (let i = 1; i < CH4F.length; i++) if (l <= CH4F[i][0]) { const [a, fa] = CH4F[i - 1], [b, fb] = CH4F[i]; return fa + (fb - fa) * (l - a) / (b - a); }
  return CH4F[CH4F.length - 1][1];
};
// Nitrous oxide's, W m-2, against none, by mixing ratio: Myhre et al.'s (1998) square root, 0.12 for each root of a part per billion
const n2oForcing = n => 0.12 * Math.sqrt(Math.max(0, n) * 1e9);

// The energy balance model: N bands of equal area, from the equator (x = sin latitude = 0) to the pole; the hemispheres alike.
const N = 18, X = Float64Array.from({ length: N }, (_, i) => (i + 0.5) / N), P2 = x => (3 * x * x - 1) / 2;
const SUNX = X.map(x => 1 - 0.482 * P2(x)); // each band's share of the year's sunlight, of the mean (North 1975)
// Planetary albedo: open water and land under half cloud, brighter toward the poles where the Sun is low, and ice. Ice spreads below
// -10 °C, as a year's mean. D: heat carried poleward, W m-2 K-1. OFFSET: infrared the fit misses, set so today's Earth is 15 °C with
// its ice edge at 70° and the tropics at 30 °C (the fit assumes a saturated troposphere, which overstates water vapour's greenhouse).
const A0 = 0.28, A2 = 0.08, AICE = 0.6, TICE = 263.15, D = 0.6, OFFSET = 9.75;
export const iceOf = T => 1 / (1 + Math.exp((T - TICE) / 3));
const COSZ = 2 / 3; // CO2 also scatters sunlight back to space (Pierrehumbert 2010)
const albedo = (i, T, p) => {
  const f = A0 + A2 * P2(X[i]), g = f + (AICE - f) * iceOf(T), tau = 0.19513 * p, aa = ((0.5 - 0.75 * COSZ) * (1 - Math.exp(-tau / COSZ)) + 0.75 * tau) / (1 + 0.75 * tau), a0 = 0.75 * tau / (1 + 0.75 * tau);
  return 1 - (1 - g) * (1 - aa) / ((1 - g) * a0 + (1 - a0));
};
const E = Float64Array.from({ length: N + 1 }, (_, i) => (i === 0 ? 0 : D * (1 - (i / N) ** 2) * N * N)); // no heat crosses the equator or leaves the pole
const TA = new Float64Array(N), TB = new Float64Array(N), TC = new Float64Array(N), TR = new Float64Array(N);
// Settle the bands (K, changed in place) to the climate for this sunlight and air. Heat settles in centuries: no time at all here.
// Starting from where they were keeps a frozen planet frozen, and a warm one warm.
function settle(T, L, p, m, most = 400, n = 0) {
  const Q = S0 * L / 4, k = 0.3, F = co2Forcing(p) + ch4Forcing(m) + n2oForcing(n) - OFFSET;
  for (let it = 0; it < most; it++) {
    for (let i = 0; i < N; i++) {
      const R = Q * SUNX[i] * (1 - albedo(i, T[i], p)) - (wk(T[i], P0) - F);
      TA[i] = -k * E[i]; TC[i] = -k * E[i + 1]; TB[i] = 1 + k * (E[i] + E[i + 1]); TR[i] = T[i] + k * R;
    }
    for (let i = 1; i < N; i++) { const w = TA[i] / TB[i - 1]; TB[i] -= w * TC[i - 1]; TR[i] -= w * TR[i - 1]; }
    let next = TR[N - 1] / TB[N - 1], moved = Math.abs(next - T[N - 1]); T[N - 1] = next;
    for (let i = N - 2; i >= 0; i--) { next = (TR[i] - TC[i] * T[i + 1]) / TB[i]; moved = Math.max(moved, Math.abs(next - T[i])); T[i] = next; }
    if (moved < 1e-3) break;
  }
  return T;
}
const mean = T => T.reduce((s, v) => s + v, 0) / N;
const iced = T => T.reduce((s, v) => s + iceOf(v), 0) / N;
const deep = Tm => Math.max(271.35, 275.15 + 1.02 * (Tm - 288)); // the deep sea, filled from cold surface water, which cannot freeze below -1.8 °C
const band = (T, lat) => { const u = clamp(Math.sin(lat * Math.PI / 180) * N - 0.5, 0, N - 1.001), i = u | 0; return T[i] + (T[i + 1] - T[i]) * (u - i); };

// Carbon, mol and mol per year. The air holds 1.77e20 mol per bar; the sea holds today's 3.2e18 mol of dissolved carbon at
// pre-industrial CO2, more as the square root of pCO2 at higher (its carbonate saturated). The young mantle was hotter, and breathed out
// about twice today's 7.5e12 mol a year (Gerlach 2011).
export const NA = 1.77e20, OUT = geology.carbon.volcanicMolYear; const SEA = 3.2e18;
const store = p => NA + 0.5 * SEA / Math.sqrt(p * P0); // carbon per bar of CO2, at p
// What share of the air one unit of a compound's concentration is, the same for every compound by the molecule (HOLDS): today's
// oxygen, 0.15 of concentration, is 21% of the air.
export const MIX = i => HOLDS[i] * 0.21 / 0.15 / 4;
// How many times what the air alone holds the air and the sea's carbonate hold together, for CO2 at a share p of the air
export const buffered = p => store(Math.max(p, 1e-7)) / NA;
// Mol a year of compound i, as concentration of the air per second of play
export const perSecond = (i, mol) => mol * GEO.myr * 1e6 / (NA * MIX(i));
// Silicate weathering on land as Berner & Kothavala (2001) have it, with Walker et al.'s (1981) square-root-or-less dependence on CO2
// for land without plants; on the sea floor, by how warm the water in the rock is (90 kJ/mol) and a weak dependence on CO2, as in
// models of the early carbon cycle (Krissansen-Totton et al. 2018). A quarter is on the sea floor at the start.
const { landPower: BETA, activation: KACT, runoff: KRUN, floorPower: GAMMA, floorFraction: FLOOR } = geology.carbon;
const EBAS = geology.carbon.basaltJMol / 8.314;
const land = (T, p, r) => (p / r.p) ** BETA * Math.exp(KACT * (T - r.Tm)) * Math.max(0.01, 1 + KRUN * (T - r.Tm)) ** geology.carbon.runoffPower;
const floor = (Td, p, r) => (p / r.p) ** GAMMA * Math.exp(EBAS * (1 / (r.Td + 9) - 1 / (Td + 9)));

// How each biome feels the climate. lat: where it lies, for its warmth and whether ice covers it; deep: in the deep sea instead.
// T, pH: how much of the change in its band's warmth, and of the sea's pH, reaches it (vents and hot springs make their own).
// sky: whether ice over it shuts out light and air.
const FEEL = {
  shallows: { lat: 15, T: 1, pH: 1, sky: 1 }, open: { lat: 35, T: 1, pH: 1, sky: 1 }, mud: { lat: 25, T: 0.8, pH: 0.7, sky: 1 }, mat: { lat: 25, T: 1, pH: 0.7, sky: 1 },
  seep: { deep: true, T: 1, pH: 0.8 }, ice: { lat: 70, T: 1, pH: 1 }, alkaline: { deep: true, T: 0.15, pH: 0.2 }, smoker: { deep: true, T: 0.1, pH: 0 },
  spring: { lat: 30, T: 0.4, pH: 0.3, sky: 1 }, acid: { lat: 30, T: 0.5, pH: 0, sky: 1 }, soda: { lat: 25, T: 1, pH: 0.5, sky: 1 },
};
// What methane there is at each era's start without life: about 10 ppm from impacts and rock before oxygen (Kasting 2005), 1 ppm after
export const BACKGROUND = { hadean: 1e-5, archean: 1e-5, oxic: 1e-6 };

// Each era's starting climate: the CO2 that warms the Sun of then to 10 °C, worked out once
const REFS = {};
function reference(era) {
  if (REFS[era]) return REFS[era];
  const L = luminosity(GEO[era]), m = BACKGROUND[era]; let lo = Math.log(1e-4), hi = Math.log(3), T;
  for (let k = 0; k < 50; k++) { const c = (lo + hi) / 2; T = settle(new Float64Array(N).fill(START), L, Math.exp(c), m); if (mean(T) > START) hi = c; else lo = c; }
  const p = Math.exp((lo + hi) / 2); T = settle(new Float64Array(N).fill(START), L, p, m, 4000);
  const Tm = mean(T), r = { era, p, T: Float64Array.from(T), Tm, Td: deep(Tm), m, free: 1 - iced(T) };
  r.wl = (1 - FLOOR) * OUT / r.free; r.wf = FLOOR * OUT; // what each sink takes at the start, so that they balance the volcanoes
  return (REFS[era] = r);
}

export class Climate {
  constructor(era = 'archean', t = 0) { this.at = Object.fromEntries(BIOMES.map(b => [b.id, { dT: 0, dpH: 0, light: 1, air: 1 }])); this.reset(era, t); }
  // A fresh start of an era, at planet time t. ref: its start, whose CO2 (ref.p) the air starts with; at0: what each biome felt then.
  reset(era, t) {
    const r = this.ref = reference(era); this.era = era; this.t0 = t; this.p = r.p; this.m = r.m; this.n = 0; this.T = Float64Array.from(r.T); this.feel(true);
    this.at0 = Object.fromEntries(Object.entries(this.at).map(([k, v]) => [k, { ...v }])); this.feel();
  }
  ago(t) { return GEO[this.era] - (t - this.t0) * GEO.myr; } // millions of years ago
  get Tm() { return mean(this.T); }
  get ice() { return iced(this.T); } // the share of the surface under ice
  get dpH() { return clamp(-0.5 * Math.log10(this.p / this.ref.p), -1.5, 1.5); } // the sea's pH, against the start, as the air's CO2 has it
  get edge() { for (let i = 0; i < N; i++) if (this.T[i] < TICE) return i ? Math.asin(i / N) * 180 / Math.PI : 0; return 90; } // latitude the ice reaches down to
  // The climate at planet time t, with p of CO2, m of methane and n of nitrous oxide in the air (shares of it)
  settle(t, p, m, n = 0) { this.p = p; this.m = m; this.n = n; settle(this.T, luminosity(this.ago(t)), p, m, 400, n); this.feel(); }
  // Silicate weathering now, in molecules of CO2 a year: on land, which ice stops, and on the sea floor
  weathering() { const r = this.ref, Tm = this.Tm; return { land: r.wl * (1 - this.ice) * land(Tm, this.p, r), floor: r.wf * floor(deep(Tm), this.p, r) }; }
  // What each biome feels, against the start. Its pH falls by a unit for each tenfold of carbon dissolved in it, as water whose
  // alkalinity holds still does; at calcite saturation the sea holds carbon as the square root of the air's CO2, so that pH falls half a
  // unit for each tenfold CO2. carbon(k), if given, is how many times its start's carbon a biome's water holds (planet.js), so that life
  // that draws its carbon down raises its pH, as photosynthesis does in mats; otherwise, or as the era starts, it is what the air's CO2
  // leaves it with.
  feel(start = false) {
    const r = this.ref, even = Math.sqrt(this.p / r.p), dd = deep(this.Tm) - r.Td;
    for (const b of BIOMES) {
      const f = FEEL[b.id], o = this.at[b.id], ice = f.sky ? iceOf(band(this.T, f.lat)) : 0, k = this.carbon && !start ? this.carbon(b.id) : even;
      o.dT = f.T * (f.deep ? dd : band(this.T, f.lat) - band(r.T, f.lat)); o.dpH = f.pH * clamp(-Math.log10(Math.max(k, 1e-9)), -1.5, 1.5); o.light = 1 - 0.9 * ice; o.air = 1 - 0.95 * ice;
    }
  }
  save() { return { era: this.era, t0: Math.round(this.t0), T: Array.from(this.T, v => +v.toFixed(2)) }; }
  load(d) { this.reset(d.era, d.t0); this.T.set(d.T); this.feel(); }
}
