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
// Keep save slots for the two equivalent v1 configurations. Any other
// change to the merged data still gets its own fingerprint.
const fingerprint = hashStr(JSON.stringify(geology)).toString(16);
const previousIds = { '7037a4cf': '5d6023f2', '8992380e': 'e0c317f4' };
export const geologyId = previousIds[fingerprint] ?? fingerprint;
export const modName = selection || '';

const compound = id => typeof id === 'string' && Object.hasOwn(IX, id);
const number = x => Number.isFinite(x) && x >= 0;
const positive = x => number(x) && x > 0;
const text = s => typeof s === 'string' && s.length > 0;
const forcing = ['crust','ventActivity','sea','ageMa','temperature','ice','o2','co2','sulfate'];
const climate = ['temperature','temperature0','ice','pressure','pressure0','free0','deep','deep0'];
const kinetic = ['pH','depth','sunlight','airOxygen','dic','sulfideIons','carbonateFraction',
  'phosphateFraction','oxygenEquilibrium','FeS','FeCO3','vivianiteK','pyriteK','openOxygen',
  'minutes','molPerM3','airDepth','oceanVolume','co2Mix','oxidationScale','hydrogenThreshold','settlingTime'];
const exchange = ['renewal','gasVelocity','exposure','iceExposure','dissolved'];
const unary = ['yearsRate','nitrogenRate','ironRate','clamp01','shade','oxidation'];

// Compile against a closed vocabulary. Bind reservoir readers after the planet
// exists. Keep the variable list for the solver's sparse dependency graph.
function formula(value, names, id, helpers = false) {
  const source = Number.isFinite(value) ? String(value) : value;
  const used = new Set();
  const allowed = new Set(names);
  const functions = helpers ? Object.fromEntries(unary.map(k => [k, x => x])) : {};
  try {
    expression(source, key => {
      if (!allowed.has(key)) return;
      used.add(key);
      return v => v[key];
    }, null, functions);
  } catch (error) { throw Error('Invalid geology: ' + id + ': ' + error.message); }
  return {
    used: [...used],
    bind: (readers, fns = {}) => expression(source, key => used.has(key) ? readers[key] : undefined, null, fns),
  };
}

function selectCompounds(d, id) {
  const groups = { all: CHEM, gases: CHEM.filter(c => c.gas), nonGases: CHEM.filter(c => !c.gas) };
  check(('compound' in d) !== ('compounds' in d), id + '.compound');
  const list = 'compound' in d ? [d.compound] : Array.isArray(d.compounds) ? d.compounds :
    text(d.compounds) && Object.hasOwn(groups,d.compounds) && groups[d.compounds].map(c => c.id);
  const omit = d.exclude ?? [];
  check(Array.isArray(list) && list.every(compound) && new Set(list).size === list.length &&
    Array.isArray(omit) && omit.every(k => list.includes(k)), id + '.compounds');
  const of = list.filter(k => !omit.includes(k)).map(k => IX[k]);
  check(of.length, id + '.compounds');
  return of;
}

function definition(id, d, model, groups) {
  const r = d?.rate, type = r?.type, reaction = d?.reaction;
  check(record(d) && record(r) && text(type), id + '.rate');
  const siteList = d.sites ?? [];
  check(Array.isArray(siteList) && siteList.every(text), id + '.sites');
  const sites = siteList.flatMap(k => k.startsWith('@') && Object.hasOwn(groups,k.slice(1)) ? groups[k.slice(1)] : k);
  const local = k => Object.hasOwn(BIOME,k);
  const finite = k => k === 'sea' || k === 'air';
  const rock = k => k === 'crust' || k === 'mantle';
  check(sites.every(k => local(k) || finite(k)) && sites.length === new Set(sites).size, id + '.sites');
  check(!!sites.length === !!(reaction || type === 'biology' || d.from === 'site' || d.to === 'site'), id + '.sites');
  const result = { ...d, id, sites, type };
  const def = (required, optional = []) => fields(d,id,['rate',...required],['name','sites',...optional]);
  const rate = (required, optional = []) => fields(r,id+'.rate',['type',...required],optional);
  const constants = Object.keys(model.constants);
  const kineticRate = v => formula(v,[...constants,...Object.keys(IX),...kinetic],id,true);
  const stock = () => check(text(d.stock) && Object.hasOwn(model.stocks,d.stock),id+'.stock');
  if ('name' in d) check(text(d.name),id+'.name');
  if ('batch' in d) check(text(d.batch),id+'.batch');
  if ('stock' in d) stock();
  if (reaction) {
    def(['reaction','sites'],['basis','massAction','report']);
    check(text(reaction) && Object.hasOwn(RX,reaction) && ['firstOrder','extent','yield'].includes(type),id+'.reaction');
    if ('massAction' in d) check(typeof d.massAction === 'boolean',id+'.massAction');
    if ('report' in d) check(d.report === 'rust',id+'.report');
    if (type === 'firstOrder') check(RX[reaction].reL.some(([i]) => i === IX[d.basis]),id+'.basis');
  }
  function equilibrium(spec) {
    check(['equal','solubility','carbonate'].includes(spec.equilibrium),id+'.equilibrium');
    return { law: spec.equilibrium, k: formula(spec.perStep,[...exchange,...constants],id) };
  }
  switch (type) {
    case 'biology':
      def(['sites']); rate([]);
      check(sites.length === Object.keys(BIOME).length && sites.every(local),id);
      break;
    case 'flux':
      def(['from','to','compound'],['stock','batch']); rate(['molYear'],['factor','override']);
      check(rock(d.from) && (finite(d.to) || d.to === 'site' && sites.every(local)) &&
        (!d.stock || d.from === 'crust') && compound(d.compound) && number(r.molYear),id);
      if ('override' in r) check(r.override === 'volc' && d.to === 'sea' && d.compound === 'fe2' && !d.stock,id);
      result.i = IX[d.compound];
      result.factor = expression(r.factor ?? '1',forcing);
      break;
    case 'exchange':
      def(['from','to','sites'],['compound','compounds','exclude']);
      rate(['equilibrium','perStep'],['overrides']);
      check(finite(d.from) && d.to === 'site' && sites.every(local),id);
      result.of = selectCompounds(d,id);
      const overrides = r.overrides ?? {};
      check(record(overrides) && Object.keys(overrides).every(k => result.of.includes(IX[k])),id+'.overrides');
      for (const v of Object.values(overrides)) fields(v,id,['equilibrium','perStep']);
      result.channels = result.of.map(i => {
        const channel = equilibrium(overrides[CHEM[i].id] || r);
        if (channel.law === 'solubility' || channel.k.used.includes('dissolved')) check(CHEM[i].gas,id);
        if (channel.law === 'carbonate') check(i === IX.co2,id);
        return { i, ...channel };
      });
      break;
    case 'firstOrder':
      if (!reaction) {
        def(['from','to'],['compound','compounds','exclude','batch','stock','countElement']);
        result.of = selectCompounds(d,id);
        const site = k => k === 'site' && sites.every(local);
        check(((finite(d.from) || site(d.from)) && (rock(d.to) || d.to === 'space') ||
          finite(d.from) && (site(d.to) || finite(d.to) && d.to !== d.from)) && (!d.stock || d.to === 'crust'),id);
        if ('countElement' in d) check(d.stock && result.of.every(i => CHEM[i].a[d.countElement] > 0),id);
      }
      check(('lifetimeYears' in r) !== ('perStep' in r),id+'.rate');
      if ('lifetimeYears' in r) {
        rate(['lifetimeYears'],['factor','override']);
        if (typeof r.lifetimeYears === 'number') check(positive(r.lifetimeYears),id);
        if ('override' in r) check(r.override === 'ch4' && positive(r.lifetimeYears),id);
        result.lifetime = formula(r.lifetimeYears,[...constants,'oceanVolume'],id);
        result.k = kineticRate(r.factor ?? '1');
      } else {
        rate(['perStep']);
        result.k = kineticRate(r.perStep);
      }
      break;
    case 'stockPower':
      def(['from','to','stock','terms','water']);
      rate(['driver','molYear','reference','order','floor']);
      check(d.from === 'crust' && finite(d.to) && Number.isFinite(d.water) && record(d.terms) &&
        number(r.molYear) && positive(r.reference) && positive(r.order) && positive(r.floor) && r.floor <= 1,id);
      check(compound(r.driver) && d.terms[d.to+'.'+r.driver] < 0,id+'.driver');
      for (const [key,n] of Object.entries(d.terms)) {
        const [pool,k] = key.split('.');
        check(key === pool+'.'+k && finite(pool) && compound(k) && Number.isFinite(n) &&
          (key === d.to+'.'+r.driver ? n < 0 : n > 0),id+'.'+key);
      }
      result.cost = -d.terms[d.to+'.'+r.driver];
      break;
    case 'extent':
      if (!reaction) {
        def(['from','to','sites','terms'],['basis','stock']);
        check(d.from === 'site' && d.to === 'crust' && record(d.terms) &&
          Object.values(d.terms).some(n => n < 0) && (!d.stock || compound(d.basis) && d.terms[d.basis] < 0),id);
        for (const [key,n] of Object.entries(d.terms))
          check((compound(key) || key === 'carbon.co2') && Number.isFinite(n) && n !== 0,id+'.'+key);
      }
      rate(['perStep']);
      result.k = kineticRate(r.perStep);
      break;
    case 'yield':
      rate(['molKg','kgYear','product','factor']);
      check(reaction && sites.every(local) && number(r.molKg) && number(r.kgYear) &&
        RX[reaction].prL.some(([i]) => i === IX[r.product]),id);
      result.k = kineticRate(r.factor);
      break;
    case 'climateFlux':
      def(['from','to','compound']); rate(['molYear']);
      check(d.compound === 'co2' && (d.from === 'air' && rock(d.to) || rock(d.from) && d.to === 'air'),id);
      result.k = formula(r.molYear,[...constants,...climate],id);
      break;
    default: check(false,id+'.rate.type');
  }
  return result;
}

export function compile(model) {
  fields(model,'model',['version','groups','history','ocean','stocks','constants','processes'],['$schema']);
  const { groups, history, ocean, stocks, constants, processes } = model;
  check(model.version === 2,'version');
  fields(history,'history',['land','luminosity','crustOxygenMol']);
  check(positive(history.crustOxygenMol),'crustOxygenMol');
  fields(ocean,'ocean',['m3','area','mixedMetres','deepPH','upwellingMetresYear','gasMetresDay','ferrousStart','sulfateStart']);
  for (const [k,v] of Object.entries(ocean)) check(k === 'ferrousStart' ? number(v) : positive(v),'ocean.'+k);
  check(ocean.m3 > ocean.area * ocean.mixedMetres,'ocean depth');
  for (const table of [groups,stocks,constants,processes]) {
    check(record(table),'table');
    for (const id of Object.keys(table)) check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id),id);
  }
  for (const k of ['organic','pyrite','ferrous','ferric']) check(Object.hasOwn(stocks,k),k);
  for (const [id,s] of Object.entries(stocks)) {
    fields(s,id,['modernMol','earlyMol']);
    check(positive(s.modernMol) && number(s.earlyMol),id);
  }
  for (const [k,v] of Object.entries(groups)) check(k !== 'biomes' && Array.isArray(v) && v.every(id => Object.hasOwn(BIOME,id)),k);
  for (const k of ['settlingMetresDay','hydrogenMolM3','pyriteConstant']) check(positive(constants[k]),k);
  for (const [k,v] of Object.entries(constants))
    check(number(v) && /^\w+$/.test(k) && ![...kinetic,...climate,...exchange,...Object.keys(IX)].includes(k),k);
  const selectors = { ...groups, biomes: Object.keys(BIOME) };
  const definitions = Object.entries(processes).map(([id,d]) => definition(id,d,model,selectors));
  check(definitions.filter(d => d.type === 'biology').length === 1,'population binding');
  const land = expression(history.land,['ageMa']), sun = expression(history.luminosity,['ageMa']);
  return { definitions,
    land(ageMa) { const x = land({ ageMa }); check(x >= 0 && x < 1, 'land fraction'); return x; },
    luminosity(ageMa) { const x = sun({ ageMa }); check(x > 0, 'luminosity'); return x; },
  };
}
export const { definitions, land, luminosity } = compile(geology);
