// Mod inputs shared by climate, cells and planetary ecology. The equations
// are compiled once. Only the quantities named here are visible to a mod.
import { check, fields, record } from './data.js';
import { BIOME } from './habitats.js';
import { CHEM, GASES } from './molecules.js';
import { expression } from './expression.js';

const positive = n => Number.isFinite(n) && n > 0;
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;
function settings(values, path, required, fractions, other) {
  fields(values, path, [...required,...fractions,...other]);
  for (const k of required) check(positive(values[k]), path+'.'+k);
  for (const k of fractions) check(fraction(values[k]), path+'.'+k);
}

export function compileClimate(c, habitatsById = BIOME) {
  settings(c,'climate',['solarFlux','diffusion','startK','iceK','iceWidthK','referenceCO2','airMol','carbonateMol'],
    ['iceAlbedo','iceLight','iceAir','albedo','polarContrast','scattering'],
    ['initialCO2','methane','acidityShift','cooling','greenhouse','deep','habitats']);
  check(c.albedo >= c.polarContrast / 2 && c.albedo + c.polarContrast <= 1,'climate.albedo');
  const eras = ['hadean','archean','oxic'];
  fields(c.initialCO2,'climate.initialCO2',[],eras);
  for (const p of Object.values(c.initialCO2)) check(positive(p),'climate.initialCO2');
  fields(c.methane,'climate.methane',eras);
  for (const v of Object.values(c.methane)) check(fraction(v),'climate.methane');
  fields(c.habitats,'climate.habitats',Object.keys(habitatsById));
  const habitats = {};
  for (const [k,h] of Object.entries(c.habitats)) {
    const path = 'climate.habitats.'+k;
    fields(h,path,['heat','pH'],['deep','latitude','underIce','liquid']);
    const liquid = 'liquid' in h ? expression(String(h.liquid),['ice','celsius']) : null;
    habitats[k] = { ...h, liquid };
    check(fraction(h.heat) && fraction(h.pH) && (!('underIce' in h) || typeof h.underIce === 'boolean'),path);
    check('deep' in h ? h.deep === true && !('latitude' in h) :
      Number.isFinite(h.latitude) && h.latitude >= 0 && h.latitude <= 90,path);
  }
  check(record(c.greenhouse),'climate.greenhouse');
  // A term can read any gas in the air by its molecule id, as a share of the air.
  const gases = GASES.map(i => CHEM[i].id);
  const warming = Object.entries(c.greenhouse).map(([key,term]) => {
    check(/^[a-zA-Z]\w*$/.test(key) && (typeof term === 'string' || Number.isFinite(term)),'climate.greenhouse.'+key);
    return expression(String(term),[...gases,'referenceCO2']);
  });
  const temperature = key => expression(c[key], name => name === 'temperature' ? t => t : undefined);
  return {
    ...c, habitats, acidityShift:expression(c.acidityShift, k => k === 'ratio' ? v => v : undefined),
    cooling:temperature('cooling'), deep:temperature('deep'),
    // The gases some term reads, in slot order
    reads:gases.filter(id => warming.some(f => f.inputs.includes(id))),
    // air: every gas's share of the air, by molecule id
    warming(air) {
      const v = { ...air, referenceCO2:c.referenceCO2 };
      return warming.reduce((total,f) => total + f(v),0);
    },
  };
}

export function compileEcology(e, habitatsById = BIOME) {
  // Retain the original guild sizes for complete older geology files.
  const early = { producers: 1, plankton: 1, others: 7 };
  const late = { producers: 2, plankton: 2, others: 6 };
  e = { swimSecondsPerMyr: 1, cyclicGain: 1, sunlitFounders: { hadean: early, archean: early, oxic: late }, ...e };
  settings(e,'ecology',['swimSecondsPerMyr','biologyMultiplier','squareM3','bodyUnitMol','doublingHours','copySeconds','substrateHalf','antennaGain','phageHalfLife','wallHalfNm'],
    ['sticking','reserveFraction','phageDispersal','phageMutation'],
    ['plankton','sunlitFounders','maintenance','maintenancePerMass','photoATPPerPair','cyclicGain','phageLoss']);
  const eraNames = ['hadean','archean','oxic'];
  fields(e.sunlitFounders,'ecology.sunlitFounders',eraNames);
  for (const era of eraNames) {
    const f = e.sunlitFounders[era], path = 'ecology.sunlitFounders.' + era;
    fields(f,path,['producers','plankton','others']);
    for (const n of Object.values(f)) check(Number.isSafeInteger(n) && n >= 0,path);
  }
  check(e.reserveFraction < 1,'ecology.reserveFraction');
  for (const key of ['maintenance','maintenancePerMass','photoATPPerPair','cyclicGain']) check(Number.isFinite(e[key]) && e[key] >= 0,'ecology.'+key);
  check(Array.isArray(e.plankton) && e.plankton.every(k => Object.hasOwn(habitatsById,k)) &&
    new Set(e.plankton).size === e.plankton.length,'ecology.plankton');
  const secondsPerTick = 3600 * e.doublingHours / e.copySeconds;
  const phageLoss = expression(e.phageLoss,['fit','light','silt','uvReach','uv','modernUV']);
  check(phageLoss({fit:1,light:0,silt:0,uvReach:0,uv:1,modernUV:1}) > 0,'ecology.phageLoss');
  return { ...e, secondsPerTick, ticksPerYear:365.25 * 86400 / secondsPerTick, phageLoss };
}
