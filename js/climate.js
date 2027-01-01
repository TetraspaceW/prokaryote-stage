// The planet's climate, and the slow carbon cycle that steers it.
//   Temperature: a latitudinal energy balance model (Budyko, Sellers, North): bands from the equator to the pole, each warmed by
//   the Sun, cooled by infrared, and sharing heat with its neighbours by diffusion; ice reflects sunlight, so a planet that cools
//   far enough can freeze over and stay frozen until it warms well past where it froze. The Sun shone fainter in the past
//   [@Gough1981], and so lit the water less: the habitat tables give light as it was at 1.7 Ga. The climate table sets cooling,
//   greenhouse forcing, ice cover and the reach of climate into each habitat.
//   Carbon: volcanoes breathe out CO2; rain weathers silicate rock, faster the warmer and wetter it is and the more CO2 there is,
//   and the rivers carry it to the sea, where it settles as limestone; seawater reacting with the hot rock of the sea floor takes
//   up a little more. So the planet keeps its own temperature [@Walker1981]. Too cold and CO2 builds up, too warm
//   and it is drawn down. Ice-covered land does not weather, which is how a frozen planet eventually thaws. The CO2 is the air's
//   (planet.js), where volcanoes and weathering move it as transfers (bulk.js), at the rates worked out here, and life's breathing
//   moves it too; the sea's carbonate takes up most of any change (carbonate).
// The Hadean start is near the last universal common ancestor, an acetogen living on vent hydrogen some 4.2 billion years ago
// [@Moody2024]. Great Oxygenation began around 2.43 billion years ago [@Gumsley2017].
// By default each era starts at 10 °C, with ice on the polar seas and
// enough CO₂ to compensate for the faint Sun. This sets initial conditions only.
import { climateModel as model, geology, luminosity, uvReach } from './geology.js';
import { clamp } from './util.js';
import { BIOMES, sunlit } from './habitats.js';
import { CHEM, GASES, HOLDS, IX, NF } from './chem.js';

export const GEO = { myr: 1, hadean: 4200, archean: 2800, oxic: 2200 }; // Myr per planetary second and start ages in Myr
export { luminosity }; // the Sun's brightness, of today's [@Gough1981]
// Habitat light in the tables is as it was at 1.7 Ga, where the calibration runs end, so the Sun then counts as full sun
export const LIT_MA = 1700;
export const brightness = ageMa => luminosity(ageMa) / luminosity(LIT_MA); // the Sun's light, of what it was at LIT_MA
const { solarFlux:S0, startK:START, iceK:TICE, habitats:FEEL } = model;
export const P0 = model.referenceCO2;
const SIGMA = 5.670374419e-8; // Blackbody limit [@NISTStefanBoltzmann].

// Equal-area bands from the equator to the pole. Keep the band count stable
// across saves. P₂ controls the equator-to-pole sunlight gradient [@North1975].
const N = 18, shape = Float64Array.from({length:N}, (_,i) => (3 * ((i + 0.5) / N) ** 2 - 1) / 2);
const SUNX = shape.map(x => 1 - 0.482 * x);
const bare = shape.map(x => model.albedo + model.polarContrast * x);
export const iceOf = T => clamp(0.5 + (TICE - T) / model.iceWidthK);
function absorbed(i,T,co2) {
  const surface = bare[i] + (model.iceAlbedo - bare[i]) * iceOf(T);
  // Multiple reflection between a partly scattering atmosphere and the
  // surface, reduced at mean solar cosine 2/3 [@Pierrehumbert2010].
  return (1 - surface) / (1 + model.scattering * co2 * (1 - surface));
}

// Factor the implicit diffusion matrix once. Only the energy balance on
// the right changes as the atmosphere warms or the ice retreats.
const step = 0.3;
const edge = Float64Array.from({ length:N+1 }, (_,i) => i ? step * model.diffusion * (N*N - i*i) : 0);
const diag = new Float64Array(N), rhs = new Float64Array(N);
for (let i = 0; i < N; i++)
  diag[i] = 1 / (1 + edge[i] + edge[i+1] - (i ? edge[i] ** 2 * diag[i-1] : 0));

// air: every gas's share of the air, by molecule id (shares)
function settle(T, L, air, most = 400) {
  const Q = S0 * L / 4, warming = model.warming(air);
  for (let it = 0; it < most; it++) {
    for (let i = 0; i < N; i++) {
      const cooling = Math.min(model.cooling(T[i]) - warming, SIGMA * T[i] ** 4);
      const balance = Q * SUNX[i] * absorbed(i,T[i],air.co2) - cooling;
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
// Every gas in air concentrations c as its share of the air, by molecule id. Greenhouse terms read these.
export const shares = c => Object.fromEntries(GASES.map(i => [CHEM[i].id, c[i] * MIX(i)]));
const none = shares(new Float64Array(NF));
// Equilibrium dissolved carbon, expressed in air concentration units.
// Each actual water inventory responds to finite exchange with its neighbours.
const B = SEA / NA / Math.sqrt(P0 * MIX(IX.co2));
export const dissolvedCarbon = c => B * Math.sqrt(Math.max(0,c));
// Mol a year of compound i, as concentration of the air per planetary second
export const perSecond = (i, mol) => mol * GEO.myr * 1e6 / (NA * MIX(i));
// The gases a start fixes, in air concentration units by molecule id. The climate table gives the era's
// methane background before biological activity [@Kasting2005] and may give CO₂, both as shares of the air.
// The air reservoir's own starting amounts take precedence over both. The planet supplies the other gases
// from its starting water, and a start without CO₂ finds the pressure that gives startK.
export function startingAir(era) {
  const air = { ch4: model.methane[era] / MIX(IX.ch4) };
  if (Object.hasOwn(model.initialCO2, era)) air.co2 = model.initialCO2[era] / MIX(IX.co2);
  const r = geology.reservoirs.air;
  for (const [id, x] of Object.entries({ ...r.initial, ...r[era] })) if (GASES.includes(IX[id])) air[id] = x;
  return air;
}

// The starting bands at the era's Sun with the other gases held, as shares of the air. If open,
// find the CO₂ pressure that produces the requested mean temperature. Only the gases that some
// greenhouse term reads can change the answer, so remember it by those.
const openings = new Map();
function opening(era, held, open) {
  const key = [era, open ? 'open' : held.co2, ...model.reads.filter(id => id !== 'co2').map(id => held[id])].join();
  let r = openings.get(key);
  if (r) return r;
  const L = luminosity(GEO[era]);
  const bands = (co2, limit) => settle(new Float64Array(N).fill(START), L, { ...held, co2 }, limit);
  let co2 = held.co2;
  if (open) {
    let lo = Math.log(1e-4), hi = Math.log(3);
    for (let k = 0; k < 50; k++) {
      const c = (lo + hi) / 2;
      if (mean(bands(Math.exp(c))) > START) hi = c;
      else lo = c;
    }
    co2 = Math.exp((lo + hi) / 2);
  }
  if (openings.size >= 64) openings.clear();
  openings.set(key, r = { co2, T: bands(co2,4000) });
  return r;
}

// Evaluate the same reference Earth once for all scenarios. Full sunlight,
// reference CO₂ and no other greenhouse gases. 288 K seeds the warm branch.
const bands0 = settle(new Float64Array(N).fill(288), 1, { ...none, co2: P0 }, 4000);
const temperature0 = mean(bands0);
export const climateReference = Object.freeze({
  pressure0: P0, temperature0, deep0: deep(temperature0), free0: 1 - iced(bands0) || 1,
});
const { acidityShift } = model;

export class Climate {
  constructor(era = 'archean', t = 0) { this.at = Object.fromEntries(BIOMES.map(b => [b.id, { dT: 0, dpH: 0, light: 1, sun: 1, air: 1 }])); this.reset(era, t); }
  // Start the era at planet time t. air: the gases the start fixes, in air concentration units by molecule
  // id (startingAir). Others start at none, except CO₂, which is found for startK. Afterwards gases holds
  // every gas's share of the air. Returns whether the starting bands differ from the last start's.
  reset(era, t, air = startingAir(era)) {
    const x = new Float64Array(NF);
    for (const [id, v] of Object.entries(air)) x[IX[id]] = v;
    const held = shares(x), r = opening(era, held, !Object.hasOwn(air, 'co2')), changed = r !== this.start;
    this.start = r;
    this.era = era; this.t0 = t; this.gases = { ...held, co2: r.co2 }; this.T = r.T.slice(); this.sun = brightness(GEO[era]);
    this.feel();
    return changed;
  }
  ago(t) { return GEO[this.era] - (t - this.t0) * GEO.myr; } // millions of years ago
  get Tm() { return mean(this.T); }
  get ice() { return iced(this.T); } // the share of the surface under ice
  get dpH() { return acidityShift(Math.sqrt(this.gases.co2 / P0)); }
  get edge() { for (let i = 0; i < N; i++) if (this.T[i] < TICE) return i ? Math.asin(i / N) * 180 / Math.PI : 0; return 90; } // latitude the ice reaches down to
  // The climate at planet time t, with every gas's share of the air, by molecule id (shares)
  settle(t, gases) { const age = this.ago(t); this.gases = gases; this.sun = brightness(age); settle(this.T, luminosity(age), gases); this.feel(); }
  // A tenfold rise in dissolved carbon lowers pH by one at fixed alkalinity.
  // In the buffered ocean that takes a hundredfold rise in CO₂ pressure.
  // A habitat can depart from equilibrium, e.g. photosynthesis raises mat pH.
  feel() {
    const dd = deep(this.Tm) - climateReference.deep0;
    for (const b of BIOMES) {
      const f = FEEL[b.id], o = this.at[b.id];
      o.ice = f.deep ? 0 : iceOf(band(this.T, f.latitude));
      const ice = f.underIce ? 0 : o.ice;
      o.dT = f.heat && f.heat * (f.deep ? dd : band(this.T, f.latitude) - band(bands0, f.latitude));
      o.liquid = f.liquid ? f.liquid({ice:o.ice, celsius:b.T + o.dT}) : 1;
      if (!(o.liquid > 0 && o.liquid <= 1)) throw RangeError('Invalid liquid fraction in ' + b.id);
      o.dpH = f.pH && f.pH * (this.carbon ? acidityShift(this.carbon(b.id)) : this.dpH);
      o.light = 1 - (1 - model.iceLight) * ice; // what ice lets through
      o.sun = this.sun; // how bright the Sun is, of full sun. Only what lives there sees it: UV is reckoned apart (processes.js)
      o.air = 1 - (1 - model.iceAir) * ice;
    }
  }
  // Ice exposure and weathering must see the same bands across a reload.
  save() { return { era: this.era, t0: this.t0, T: Array.from(this.T) }; }
  // The share of the UV above the water that gets into water lit as brightly as light, as cells see it. The Sun's brightness, the
  // same everywhere, comes back out: incident UV is reckoned apart from it (processes.js).
  reach(light) { return uvReach(sunlit(light / this.sun)); }
  load(d, t = d.t0) { this.reset(d.era, d.t0); this.T.set(d.T); this.sun = brightness(this.ago(t)); this.feel(); } // t: the planet's time now
}
