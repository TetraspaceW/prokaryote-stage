// The ordered habitat keys are also the sampling order for land and for
// local solver processes. Keep them available without loading the cell web.
import { model, check, fields, record } from './data.js';
import { IX, RESOURCES } from './molecules.js';

const amount = x => Number.isFinite(x) && x >= 0;
const fraction = x => amount(x) && x <= 1;
function water(values, path) {
  check(record(values), path);
  for (const [id,n] of Object.entries(values))
    check(Object.hasOwn(IX,id) && IX[id] < RESOURCES.length && amount(n), path+'.'+id);
}

export function compileHabitats({ habitats, habitatDefaults:defaults }) {
  fields(defaults,'habitatDefaults',['water','earlyScale','nitriteFraction']);
  water(defaults.water,'habitatDefaults.water');
  water(defaults.earlyScale,'habitatDefaults.earlyScale');
  check(fraction(defaults.nitriteFraction),'habitatDefaults.nitriteFraction');
  check(record(habitats) && Object.keys(habitats).length,'habitats');
  const sites = {};
  for (const [id,h] of Object.entries(habitats)) {
    const path = 'habitats.'+id;
    check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id) && id !== 'carbon',path);
    fields(h,path,['name','T','pH','light','water','rocks'],['early','earlyScale','nitriteFraction','silt','vent','rockPlumes','outletHeat','brine','strata']);
    const compounds = a => Array.isArray(a) && a.every(k => typeof k === 'string' &&
      Object.hasOwn(IX,k) && IX[k] < RESOURCES.length) && new Set(a).size === a.length;
    if ('rockPlumes' in h) check(compounds(h.rockPlumes),path+'.rockPlumes');
    if ('outletHeat' in h) check(h.rockPlumes?.length && amount(h.outletHeat),path+'.outletHeat');
    if ('brine' in h) check(fraction(h.brine),path+'.brine');
    if ('strata' in h) {
      fields(h.strata,path+'.strata',['above','below']);
      const { above,below } = h.strata;
      check(compounds(above) && compounds(below) && compounds([...above,...below]),path+'.strata');
    }
    check(typeof h.name === 'string' && h.name.trim() && !/[<>&"]/.test(h.name),path+'.name');
    check(Number.isFinite(h.T) && h.T > -273.15 && Number.isFinite(h.pH) &&
      fraction(h.light) && fraction(h.silt ?? 0),path);
    const rock = h.rocks;
    check(Array.isArray(rock) && rock.length === 4 && rock.slice(0,3).every(amount) && rock[2] >= rock[1]
      && Array.isArray(rock[3]) && rock[3].length && rock[3].every(k => typeof k === 'string' && /^[a-z]+$/.test(k)),path+'.rocks');
    if ('vent' in h) {
      const v = h.vent;
      fields(v,path+'.vent',['k','p','T','pH'],['enrichment']);
      if ('enrichment' in v) water(v.enrichment,path+'.vent.enrichment');
      check(['alk','acid'].includes(v.k) && fraction(v.p) && Number.isFinite(v.T) && Number.isFinite(v.pH),path+'.vent');
    }
    for (const key of ['water','early','earlyScale']) if (key in h) water(h[key],path+'.'+key);
    const { water:local, early, earlyScale, nitriteFraction = defaults.nitriteFraction, ...place } = h;
    check(fraction(nitriteFraction),path+'.nitriteFraction');
    const c = Float64Array.from(RESOURCES, ({id}) => local[id] ?? defaults.water[id] ?? 0);
    const start = c.map((v,i) => {
      const k = RESOURCES[i].id;
      return early?.[k] ?? v * (earlyScale?.[k] ?? defaults.earlyScale[k] ?? 1);
    });
    // Divide the reference nitrate stock only after deriving the early water.
    const nitrite = c[IX.no3] * nitriteFraction;
    c[IX.no2] += nitrite;
    c[IX.no3] -= nitrite;
    check(c.every(amount) && start.every(amount),path+'.water');
    sites[id] = { id, silt:0, ...place, c, start };
  }
  // Land.kind compares heat, sunlight and acidity on a 0–1 scale. Use
  // reference conditions so the map stays put as the planet changes.
  const biomes = Object.values(sites);
  function relative(key) {
    const values = biomes.map(b => b[key]);
    const lo = Math.min(...values), hi = Math.max(...values);
    return b => hi === lo ? 0.5 : (b[key] - lo) / (hi - lo);
  }
  const heat = relative('T'), pH = relative('pH');
  // Light is already a fraction. Spread out dim habitats near darkness.
  for (const b of biomes) b.like = [heat(b), Math.sqrt(b.light), 1 - pH(b)];
  return sites;
}

export const BIOME = compileHabitats(model);
export const BIOMES = Object.values(BIOME);
export const SUN = Math.max(...BIOMES.map(b => b.light));
export const sunlit = light => SUN ? Math.max(0,Math.min(1,light/SUN)) : 0;
