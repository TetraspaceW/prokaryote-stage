// Physical extent and exchange are independent of the map used for swimming.
// Areas are relative to the ocean, with one 50 m active layer per habitat.
// These modern proxies and the assumed splits are documented in tools/physical-rates.md.
import { model } from './data.js';

export const OCEAN = Object.freeze(model.ocean);
export const VENT_FLOW = OCEAN.ventKgYear; // kg/yr of primary hydrothermal fluid
const km2 = area => area * 1e6 / OCEAN.area;
const shelf = 0.0891; // Harris et al. (2014), Table 6
const polar = 1 - Math.sin(70 * Math.PI / 180); // both polar caps, using the ice biome's latitude
const seeps = km2(10000), vents = km2(50);
const marine = OCEAN.upwellingMetresYear / OCEAN.mixedMetres; // 4 m/year upwelling
// Near-field plumes entrain about 10^2–10^3 volumes of seawater per volume
// of vent fluid (German & Seyfried 2014). Apply the combined flow only once.
const plume = 100 * (VENT_FLOW / 1000) / (vents * OCEAN.area * OCEAN.mixedMetres);
const water = (area, exchangesPerYear, sky = true) => Object.freeze({ area, exchangesPerYear, sky });
export const WATERS = Object.freeze({
  open: water(1 - shelf - polar - seeps - vents, marine),
  ice: water(polar, marine),
  shallows: water(shelf / 3, marine),
  mud: water(shelf / 3, marine),
  mat: water(shelf / 3, marine),
  seep: water(seeps, marine, false),
  alkaline: water(vents / 2, plume, false),
  smoker: water(vents / 2, plume, false),
  // Inland waters have local inventories and see the atmosphere, but
  // neither draw from nor discharge directly into the deep ocean.
  soda: water(km2(3600), 0),
  spring: water(km2(50), 0),
  acid: water(km2(50), 0),
});
export const COVER = Object.freeze(Object.fromEntries(Object.entries(WATERS).map(([k, w]) => [k, w.area])));
const areaOf = filter => Object.values(WATERS).reduce((sum, w) => sum + (filter(w) ? w.area : 0), 0);
export const RAIN_AREA = areaOf(w => w.sky);
export const INLAND_M3 = areaOf(w => !w.exchangesPerYear) * OCEAN.area * OCEAN.mixedMetres;
