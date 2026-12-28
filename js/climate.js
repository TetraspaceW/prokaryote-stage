// The planet's climate, and the slow carbon cycle that steers it.
//   Temperature: a latitudinal energy balance model (Budyko, Sellers, North): bands from the equator to the pole, each warmed by
//   the Sun, cooled by infrared, and sharing heat with its neighbours by diffusion; ice reflects sunlight, so a planet that cools
//   far enough can freeze over and stay frozen until it warms well past where it froze. The Sun shone fainter in the past
//   [@Gough1981]. The climate table sets cooling, greenhouse forcing, ice cover and the reach of climate into each habitat.
//   Carbon: volcanoes breathe out CO2; rain weathers silicate rock, faster the warmer and wetter it is and the more CO2 there is,
//   and the rivers carry it to the sea, where it settles as limestone; seawater reacting with the hot rock of the sea floor takes
//   up a little more. So the planet keeps its own temperature [@Walker1981]. Too cold and CO2 builds up, too warm
//   and it is drawn down. Ice-covered land does not weather, which is how a frozen planet eventually thaws. The CO2 is the air's
//   (planet.js), where volcanoes and weathering move it as transfers (bulk.js), at the rates worked out here, and life's breathing
//   moves it too; the sea's carbonate takes up most of any change (carbonate).
// Geology keeps its own clock (GEO): a second of play is a million years. The first cells to keep their genes in DNA begin near the
// last universal common ancestor, an acetogen living on vent hydrogen some 4.2 billion years ago [@Moody2024], half an hour
// of play before the onset of the Great Oxygenation around 2.43 billion years ago [@Gumsley2017].
// By default each era starts at 10 °C, with ice on the polar seas, which its sea-ice biome (biomes.js) stands for, as the glacial
// deposits of 2.9 billion years ago (the Pongola glaciation) show the Archean could have; and with the CO2 the faint Sun needs for that;
// what changes after that is what each biome feels (at).
import { climateModel as model, luminosity } from './geology.js';
import { clamp } from './util.js';
import { BIOMES } from './biomes.js';
import { HOLDS, IX } from './chem.js';

export const GEO = { myr: 1, hadean: 4200, archean: 2800, oxic: 2200 }; // millions of years per second of play, and when each era's games begin, in millions of years ago
export { luminosity }; // the Sun's brightness, of today's [@Gough1981]
const { solarFlux:S0, startK:START, iceK:TICE, habitats:FEEL } = model;
export const P0 = model.referenceCO2;
const SIGMA = 5.670374419e-8; // Blackbody limit [@NISTStefanBoltzmann].

// Equal-area bands from the equator to the pole. Keep the band count stable
// across saves. P₂ controls the equator-to-pole sunlight gradient [@North1975].
const N = 18, shape = Float64Array.from({length:N}, (_,i) => (3 * ((i + 0.5) / N) ** 2 - 1) / 2);
const SUNX = shape.map(x => 1 - 0.482 * x);
const bare = shape.map(x => model.albedo + model.polarContrast * x);
export const iceOf = T => clamp(0.5 + (TICE - T) / model.iceWidthK);
function absorbed(i,T,p) {
  const surface = bare[i] + (model.iceAlbedo - bare[i]) * iceOf(T);
  // Multiple reflection between a partly scattering atmosphere and the
  // surface, reduced at mean solar cosine 2/3 [@Pierrehumbert2010].
  return (1 - surface) / (1 + model.scattering * p * (1 - surface));
}

// Factor the implicit diffusion matrix once. Only the energy balance on
// the right changes as the atmosphere warms or the ice retreats.
const step = 0.3;
const edge = Float64Array.from({ length:N+1 }, (_,i) => i ? step * model.diffusion * (N*N - i*i) : 0);
const diag = new Float64Array(N), rhs = new Float64Array(N);
for (let i = 0; i < N; i++)
  diag[i] = 1 / (1 + edge[i] + edge[i+1] - (i ? edge[i] ** 2 * diag[i-1] : 0));

function settle(T, L, p, m, most = 400, n = 0) {
  const Q = S0 * L / 4, warming = model.warming(p, m, n);
  for (let it = 0; it < most; it++) {
    for (let i = 0; i < N; i++) {
      const cooling = Math.min(model.cooling(T[i]) - warming, SIGMA * T[i] ** 4);
      const balance = Q * SUNX[i] * absorbed(i,T[i],p) - cooling;
      rhs[i] = (T[i] + step * balance + (i ? edge[i] * rhs[i-1] : 0)) * diag[i];
    }
    let moved = 0, next = 0;
    for (let i = N-1; i >= 0; i--) {
      next = rhs[i] + edge[i+1] * diag[i] * next;
      moved = Math.max(moved, Math.abs(next - T[i]));
      T[i] = next;
    }
    if (moved < 1e-3) break;
  }
  return T;
}
const mean = T => T.reduce((s, v) => s + v, 0) / N;
const iced = T => T.reduce((s, v) => s + iceOf(v), 0) / N;
export const deep = model.deep;
const band = (T, lat) => { const u = clamp(Math.sin(lat * Math.PI / 180) * N - 0.5, 0, N - 1.001), i = u | 0; return T[i] + (T[i + 1] - T[i]) * (u - i); };

// Carbon, mol and mol per year. The air holds 1.77e20 mol per bar; the sea holds today's 3.2e18 mol of dissolved carbon at
// pre-industrial CO2, more as the square root of pCO2 at higher (its carbonate saturated). The young mantle was hotter, and breathed out
// about twice today's 7.5e12 mol a year [@Gerlach2011].
export const NA = model.airMol; const SEA = model.carbonateMol;
// What share of the air one unit of a compound's concentration is, the same for every compound by the molecule (HOLDS): today's
// oxygen, 0.15 of concentration, is 21% of the air.
export const MIX = i => HOLDS[i] * 0.21 / 0.15 / 4;
// Carbon inventory is NA p + SEA √(p/P0). Express it in air concentration
// units. The tangent is useful for Newton steps and instantaneous rates only.
// Rationalise both the difference and the inverse to keep small changes.
const B = SEA / NA / Math.sqrt(P0 * MIX(IX.co2));
export const carbonate = Object.freeze({
  amount: c => c + B * Math.sqrt(c),
  concentration: q => q ? (2 * q / (Math.sqrt(B * B + 4 * q) + B)) ** 2 : 0,
  change: (c, start) => c === start ? 0 : (c - start) * (1 + B / (Math.sqrt(c) + Math.sqrt(start))),
  // At exactly zero use a finite first search direction.
  slope: c => 1 + B / (2 * Math.sqrt(c || 1e-7 / MIX(IX.co2))),
});
export const buffered = p => carbonate.slope(p / MIX(IX.co2));
// Mol a year of compound i, as concentration of the air per second of play
export const perSecond = (i, mol) => mol * GEO.myr * 1e6 / (NA * MIX(i));
// Era methane background before biological activity [@Kasting2005].
export const BACKGROUND = model.methane;

// A scenario may specify atmospheric CO₂ directly. Otherwise find the
// pressure that produces the requested mean temperature at the era's Sun.
const REFS = {};
function reference(era) {
  if (REFS[era]) return REFS[era];
  const L = luminosity(GEO[era]), m = BACKGROUND[era];
  const bands = (p, limit) => settle(new Float64Array(N).fill(START), L, p, m, limit);
  let p = model.initialCO2[era];
  if (p === undefined) {
    let lo = Math.log(1e-4), hi = Math.log(3);
    for (let k = 0; k < 50; k++) {
      const c = (lo + hi) / 2;
      if (mean(bands(Math.exp(c))) > START) hi = c;
      else lo = c;
    }
    p = Math.exp((lo + hi) / 2);
  }
  const T = bands(p,4000);
  const Tm = mean(T), r = { era, p, T, Tm, Td: deep(Tm), m, free: 1 - iced(T) };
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
  // What each biome feels, against the start. Its pH falls by a unit for each tenfold of carbon dissolved in it, as water whose
  // alkalinity holds still does; at calcite saturation the sea holds carbon as the square root of the air's CO2, so that pH falls half a
  // unit for each tenfold CO2. carbon(k), if given, is how many times its start's carbon a biome's water holds (planet.js), so that life
  // that draws its carbon down raises its pH, as photosynthesis does in mats; otherwise, or as the era starts, it is what the air's CO2
  // leaves it with.
  feel(start = false) {
    const r = this.ref, even = Math.sqrt(this.p / r.p), dd = deep(this.Tm) - r.Td;
    for (const b of BIOMES) {
      const f = FEEL[b.id], o = this.at[b.id], ice = f.deep || f.underIce ? 0 : iceOf(band(this.T, f.latitude)), k = this.carbon && !start ? this.carbon(b.id) : even;
      o.dT = f.heat * (f.deep ? dd : band(this.T, f.latitude) - band(r.T, f.latitude)); o.dpH = f.pH * clamp(-Math.log10(Math.max(k, 1e-9)), -1.5, 1.5); o.light = 1 - (1 - model.iceLight) * ice; o.air = 1 - (1 - model.iceAir) * ice;
    }
  }
  save() { return { era: this.era, t0: Math.round(this.t0), T: Array.from(this.T, v => +v.toFixed(2)) }; }
  load(d) { this.reset(d.era, d.t0); this.T.set(d.T); this.feel(); }
}
