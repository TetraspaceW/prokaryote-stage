// Load the same plain JSON from a static site or from the command-line tools.
import { IX, RX, CHEM } from './chem.js';
import { BIOME } from './biomes.js';
import { hashStr } from './util.js';
import { expression } from './expression.js';

async function read(path) {
  const url = new URL(path, import.meta.url);
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { readFile } = await import('node:fs/promises');
    return JSON.parse(await readFile(url, 'utf8'));
  }
  const response = await fetch(url);
  if (!response.ok) throw Error('Cannot load ' + url.pathname + ' (' + response.status + ')');
  return response.json();
}

const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function check(ok, path) { if (!ok) throw Error('Invalid geology: ' + path); }
function fields(obj, path, required, optional = []) {
  check(record(obj), path);
  for (const k of required) check(Object.hasOwn(obj, k), path + '.' + k);
  for (const k of Object.keys(obj)) check(required.includes(k) || optional.includes(k), path + '.' + k);
}

// JSON merge patch. Arrays replace, null deletes, keyed process tables merge by ID.
export function patch(base, changes) {
  if (!record(changes)) return changes;
  const result = { ...(record(base) ? base : {}) };
  for (const [k, v] of Object.entries(changes)) {
    check(!['prototype','constructor','__proto__'].includes(k), k);
    if (v === null) delete result[k];
    else result[k] = patch(result[k], v);
  }
  return result;
}

const defaults = await read('../data/geology.json');
const selection = typeof process !== 'undefined' && process.versions?.node ? process.env.GEOLOGY_MOD :
  new URLSearchParams(globalThis.location.search).get('geology');
if (selection) check(/^[a-zA-Z0-9_-]+$/.test(selection), 'mod name');
export const geology = selection ? patch(defaults, await read('../mods/' + selection + '.json')) : defaults;
export const geologyId = hashStr(JSON.stringify(geology)).toString(16);
export const modName = selection || '';

const compound = id => Object.hasOwn(IX, id);
const number = x => Number.isFinite(x) && x >= 0;
const positive = x => number(x) && x > 0;
const factorNames = ['crust', 'ventActivity', 'sea', 'ageMa', 'temperature', 'ice', 'o2', 'co2', 'sulfate'];
const types = { positive, number, record, list: Array.isArray, text: x => typeof x === 'string' && x.length > 0 };
const parameters = {
  ocean: { positive: ['m3','area','mixedMetres','deepPH','upwellingMetresYear','gasMetresDay','rainDays','sulfateStart'], number: ['ferrousStart'] },
  history: { positive: ['crustOxygenMol'], text: ['land','luminosity'] },
  sediment: {
    positive: ['sinkMetresDay','organicYears','gypsumMolKg','gypsumMolYear','apatiteYears','clayKgYear','ammoniaPartition','sideriteYears','vivianiteDays'],
    number: ['scavenge','retained','pyriteConstant'], record: ['burial'],
  },
  carbon: { number: ['volcanicMolYear','floorFraction','landPower','activation','runoff','runoffPower','floorPower','basaltJMol'] },
  waterChemistry: {
    number: ['ironOxidation','photoIronMolYear','ventKgYear'], positive: ['hydrogenMolM3','sulfideHalfHours'],
    list: ['ventSites'], record: ['yields'],
  },
  atmosphere: { record: ['escape','lifetimeYears','oxidationYears','photolysis','lightning'] },
};

export function compile(model) {
  check(record(model), 'model');
  const { stocks, sources, minerals, weathering, history, atmosphere, sediment, waterChemistry } = model;
  fields(model, 'model', ['version','groups','reactions','history','ocean','stocks','sources','weathering','minerals','sediment','carbon','waterChemistry','atmosphere'], ['$schema']);
  check(model.version === 1, 'version');
  // Do not infer required keys from the loaded file: users can edit the base model too.
  for (const [section, spec] of Object.entries(parameters)) {
    const values = model[section];
    fields(values, section, Object.values(spec).flat());
    for (const [type, keys] of Object.entries(spec))
      for (const k of keys) check(types[type](values[k]), section + '.' + k);
  }
  check(model.ocean.m3 > model.ocean.area * model.ocean.mixedMetres, 'ocean depth');
  check(model.carbon.floorFraction <= 1 && sediment.retained <= 1, 'fractions');
  for (const section of ['stocks','sources','minerals','weathering']) {
    check(record(model[section]), section);
    for (const id of Object.keys(model[section])) check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id), section + '.' + id);
  }
  for (const key of ['ferrous','ferric','organic','pyrite']) check(Object.hasOwn(stocks,key), key);
  for (const [id, s] of Object.entries(stocks)) {
    fields(s, id, ['modernMol','earlyMol']);
    check(positive(s.modernMol) && number(s.earlyMol), id);
  }
  check(record(model.groups), 'groups');
  for (const [k,sites] of Object.entries(model.groups))
    check(Array.isArray(sites) && sites.every(id => Object.hasOwn(BIOME,id)), 'groups.' + k);
  function expand(list, path) {
    check(Array.isArray(list) && list.every(k => typeof k === 'string'), path);
    const sites = list.flatMap(k => k.startsWith('@') && Object.hasOwn(model.groups,k.slice(1)) ? model.groups[k.slice(1)] : k);
    check(sites.length > 0 && sites.length === new Set(sites).size, path);
    return sites;
  }
  const ventSites = expand(waterChemistry.ventSites, 'ventSites');
  check(ventSites.every(k => Object.hasOwn(BIOME,k)), 'ventSites');
  const emissions = Object.entries(sources).map(([id, s]) => {
    fields(s, id, ['from','compound','molYear','sites'], ['name','factor','stock']);
    check(['crust','mantle'].includes(s.from) && compound(s.compound) && number(s.molYear), id);
    const sites = expand(s.sites, id + '.sites');
    const global = ['sea','air'].includes(sites[0]);
    check(global ? sites.length === 1 : sites.every(k => Object.hasOwn(BIOME,k)), id + '.sites');
    if ('name' in s) check(types.text(s.name), id + '.name');
    if ('stock' in s) check(s.from === 'crust' && Object.hasOwn(stocks,s.stock), id + '.stock');
    return { ...s, sites, id, global, i: IX[s.compound], factor: expression(s.factor ?? '1', factorNames) };
  });
  if (sources.hydrothermalIron) check(sources.hydrothermalIron.compound === 'fe2' &&
    sources.hydrothermalIron.sites[0] === 'sea' && !sources.hydrothermalIron.stock, 'hydrothermalIron');
  for (const [id, w] of Object.entries(weathering)) {
    fields(w, id, ['name','stock','molYear','order','oxygen','water','products']);
    check(types.text(w.name) && Object.hasOwn(stocks,w.stock) && number(w.molYear) && positive(w.order) && positive(w.oxygen) && Number.isFinite(w.water) && record(w.products), id);
    for (const [key, n] of Object.entries(w.products))
      check(/^(air|sea)\.\w+$/.test(key) && compound(key.split('.')[1]) && positive(n) && key !== 'air.o2', id + '.' + key);
  }
  const precipitation = Object.entries(minerals).map(([id,m]) => {
    fields(m, id, ['name','stock','terms','rate'], ['sites','scale']);
    const required = { pyrite: ['fe2','h2s'], rust: ['fe3','h2s'], siderite: ['fe2','carbon.co2'], vivianite: ['fe2','pho'] };
    check(types.text(m.name) && Object.hasOwn(stocks,m.stock) && Object.hasOwn(required,m.rate), id);
    check(record(m.terms) && required[m.rate].every(k => m.terms[k] < 0), id + '.terms');
    for (const [k,n] of Object.entries(m.terms)) check((compound(k) || k === 'carbon.co2') && Number.isFinite(n) && n !== 0, id + '.' + k);
    const sites = 'sites' in m ? expand(m.sites, id) : undefined;
    if (sites) check(sites.every(k => k === 'sea' || Object.hasOwn(BIOME,k)), id);
    if ('scale' in m) check(number(m.scale), id);
    return { ...m, sites };
  });
  for (const [k,law] of Object.entries(sediment.burial))
    check(compound(k) && (positive(law) || ['gypsum','settling','apatite','clay','organic'].includes(law)), 'burial.' + k);
  for (const [k,t] of Object.entries(atmosphere.lifetimeYears)) check(compound(k) && positive(t) && k !== 'o2', 'lifetime.' + k);
  check(positive(atmosphere.lifetimeYears.h2), 'hydrogen lifetime');
  for (const table of [waterChemistry.yields, atmosphere.oxidationYears, atmosphere.photolysis, atmosphere.lightning]) {
    for (const [k,v] of Object.entries(table)) {
      check(Object.hasOwn(RX,k) && RX[k].reL.some(([i]) => i !== IX.o2), k);
      if (table === atmosphere.lightning) {
        fields(v, k, ['gas','reference','order','nitrogenMolYear']);
        check(compound(v.gas) && positive(v.reference) && positive(v.order) && number(v.nitrogenMolYear), k);
      } else if (table === atmosphere.photolysis) {
        const [i] = RX[k].reL.find(([i]) => i !== IX.o2);
        check(typeof v === 'boolean' && positive(atmosphere.lifetimeYears[CHEM[i].id]), k);
      } else check(table === waterChemistry.yields ? number(v) && RX[k].prL.length : positive(v), k);
    }
  }
  for (const [k,name] of Object.entries(atmosphere.escape))
    check(typeof name === 'string' && positive(atmosphere.lifetimeYears[k]), 'escape.' + k);
  // Additional local reactions use the balanced chemistry catalogue. Their
  // rate is in inverse years and applies to the first non-oxygen reactant.
  check(record(model.reactions), 'reactions');
  const reactions = Object.entries(model.reactions).map(([id,r]) => {
    fields(r, id, ['sites','reaction','perYear']);
    const sites = expand(r.sites, id);
    check(sites.every(k => Object.hasOwn(BIOME,k) || k === 'sea' || k === 'air'), id);
    check(Object.hasOwn(RX,r.reaction) && RX[r.reaction].reL.some(([i]) => i !== IX.o2), id);
    const rate = expression(r.perYear, Object.keys(IX), IX);
    return { id, sites, key: r.reaction, rate };
  });
  const land = expression(history.land, ['ageMa']), sun = expression(history.luminosity, ['ageMa']);
  return { emissions, ventSites, reactions, precipitation,
    land(ageMa) { const x = land({ ageMa }); check(x >= 0 && x < 1, 'land fraction'); return x; },
    luminosity(ageMa) { const x = sun({ ageMa }); check(x > 0, 'luminosity'); return x; },
  };
}
export const { emissions, ventSites, reactions, precipitation, land, luminosity } = compile(geology);
