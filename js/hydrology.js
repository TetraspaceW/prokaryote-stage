// Evaluate physical habitat areas and exchange rates once per model.
// Areas are fractions of the ocean surface, independent of the swimming map.
import { model, check, fields, record } from './data.js';
import { BIOME } from './habitats.js';
import { expression, isBuiltin } from './expression.js';

// Use the same restricted expression language as process rates. Resolve
// references on demand so patches can introduce a variable in any order.
function calculator(ocean, variables) {
  const values = { ...ocean, oceanArea:ocean.area, pi:Math.PI };
  const helpers = { sin:Math.sin, km2:x => x * 1e6 / ocean.area };
  const pending = new Set();
  const names = Object.keys(variables);
  for (const k of names) {
    check(/^[a-zA-Z]\w*$/.test(k) && !(k in values) && !Object.hasOwn(helpers,k) &&
      !isBuiltin(k), 'hydrology.variables.'+k);
  }
  function resolve(k) {
    if (Object.hasOwn(values,k)) return values[k];
    check(Object.hasOwn(variables,k),'unknown hydrology variable '+k);
    check(!pending.has(k),'cyclic hydrology variable '+k);
    pending.add(k);
    values[k] = evaluate(variables[k],'hydrology.variables.'+k);
    pending.delete(k);
    return values[k];
  }
  function evaluate(value,path) {
    if (Number.isFinite(value)) return value;
    try {
      return expression(value,k => () => resolve(k),null,helpers)();
    } catch (error) {
      throw Error('Invalid geology: '+path+': '+error.message);
    }
  }
  for (const k of names) resolve(k);
  return evaluate;
}

export function compileHydrology({ ocean, hydrology }, habitatsById = BIOME) {
  fields(ocean,'ocean',['m3','area','mixedMetres','deepPH','upwellingMetresYear','ventKgYear','referenceOxygen','gasMetresDay','ferrousStart','sulfateStart']);
  for (const [k,v] of Object.entries(ocean))
    check(Number.isFinite(v) && (k === 'ferrousStart' || k === 'sulfateStart' ? v >= 0 : v > 0),'ocean.'+k);
  check(ocean.m3 > ocean.area * ocean.mixedMetres,'ocean depth');
  fields(hydrology,'hydrology',['variables','renewalYears','habitats','column']);
  const { variables, habitats, column } = hydrology;
  check(record(variables),'hydrology.variables');
  check(record(habitats) && Array.isArray(column) && column.at(-1)?.id === 'sea','hydrology.column');
  const evaluate = calculator(ocean,variables);
  const renewalYears = evaluate(hydrology.renewalYears,'hydrology.renewalYears');
  check(renewalYears > 0,'hydrology.renewalYears');

  const waters = {}, cover = {};
  let marineArea = 0, inlandArea = 0, rainArea = 0;
  for (const [id,w] of Object.entries(habitats)) {
    const path = 'hydrology.habitats.'+id;
    fields(w,path,['area','marine','exchangesPerYear','sky','exposure']);
    const { marine, sky } = w;
    check(typeof marine === 'boolean' && typeof sky === 'boolean',path);
    const area = evaluate(w.area,path+'.area');
    const exchangesPerYear = evaluate(w.exchangesPerYear,path+'.exchangesPerYear');
    const exposure = evaluate(w.exposure,path+'.exposure');
    check(area > 0,path+'.area');
    check(exchangesPerYear >= 0 && (marine || !exchangesPerYear),path+'.exchangesPerYear');
    check(exposure >= 0,path+'.exposure');
    check(Object.hasOwn(habitatsById,id),path);
    waters[id] = Object.freeze({ area, marine, exchangesPerYear, sky, exposure,
      depth:1, volumeM3:area * ocean.area * ocean.mixedMetres });
    cover[id] = area;
    if (marine) marineArea += area;
    else inlandArea += area;
    if (sky) rainArea += area;
  }
  check(Math.abs(marineArea - 1) < 1e-12,'marine habitat areas must sum to one ocean');
  // Each entry starts where the last ended. One unit of solver depth is
  // the thickness of the mixed layer. The last layer owns the remainder.
  let top = ocean.mixedMetres;
  const layers = [];
  for (const entry of column) {
    fields(entry,'hydrology.column',['id','bottomMetres']);
    const { id } = entry;
    check(Object.hasOwn(habitatsById,id) && !Object.hasOwn(waters,id),'hydrology.column.'+id);
    const bottom = evaluate(entry.bottomMetres,'hydrology.column.'+id);
    check(bottom > top && Number.isFinite(bottom),'increasing column depth at '+id);
    const thickness = bottom - top;
    waters[id] = Object.freeze({ area:1, marine:true, sky:false, exposure:0, topMetres:top, bottomMetres:bottom,
      depth:thickness / ocean.mixedMetres, volumeM3:thickness * ocean.area,
      exchangesPerYear:ocean.upwellingMetresYear / thickness });
    cover[id] = 1;
    layers.push(id);
    top = bottom;
  }
  check(Math.abs(top * ocean.area / ocean.m3 - 1) < 1e-12,'column must fill the ocean');
  fields(waters,'hydrology waters',Object.keys(habitatsById));
  check(Number.isFinite(rainArea) && rainArea > 0,'exposed habitat area');
  const inlandM3 = inlandArea * ocean.area * ocean.mixedMetres;
  check(Number.isFinite(inlandM3),'inland water volume');
  return Object.freeze({ waters:Object.freeze(waters), cover:Object.freeze(cover), layers:Object.freeze(layers),
    renewalYears, rainArea, inlandM3 });
}

export const HYDROLOGY = compileHydrology(model);
export const { waters:WATERS, cover:COVER, layers:LAYERS, rainArea:RAIN_AREA, inlandM3:INLAND_M3 } = HYDROLOGY;
export const OCEAN = Object.freeze(model.ocean);
export const VENT_FLOW = OCEAN.ventKgYear;
