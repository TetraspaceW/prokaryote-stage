// Load the same plain JSON from a static site or from the command-line tools.
import { IX, RX, CHEM, NF, mineral, abioticReaction } from './chem.js';
import { BIOME } from './biomes.js';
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
export const modName = selection || '';

const solutes = CHEM.slice(0,NF);
const compound = id => typeof id === 'string' && Object.hasOwn(IX, id) && IX[id] < NF;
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
  const groups = { all: solutes, gases: solutes.filter(c => c.gas), nonGases: solutes.filter(c => !c.gas) };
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

// Keep the cell indices intact. A mod's rocks exist only in its own
// catalogue, after water, with no membrane, energy or concentration slot.
const element = e => typeof e === 'string' && /^[A-Z][a-z]?$/.test(e);
function catalogue(molecules) {
  const chem = [...CHEM];
  for (const [id,m] of Object.entries(molecules)) {
    fields(m,id,['name','formula']);
    check(!Object.hasOwn(IX,id) && text(m.name),id);
    chem.push(mineral(id,m.name,m.formula));
  }
  return chem;
}

function definition(id, d, model, groups, chem, reactions) {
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
  const kineticRate = v => formula(v,[...constants,...solutes.map(c => c.id),...kinetic],id,true);
  if ('name' in d) check(text(d.name),id+'.name');
  if ('batch' in d) check(text(d.batch),id+'.batch');
  if ('stock' in d) check(text(d.stock) && Object.hasOwn(model.stocks,d.stock),id+'.stock');
  if (reaction) {
    check(text(reaction) && reaction.length <= 1024 && ['firstOrder','extent','yield','stockPower','climateFlux'].includes(type),id+'.reaction');
    const rx = reactions[reaction] ??= (Object.hasOwn(RX,reaction) ? RX[reaction] : abioticReaction(reaction,chem));
    check(rx && (rx.reL.length || rx.prL.length),id+'.reaction ('+reaction+')');
    result.rx = rx;
    const options = {
      firstOrder:['basis','massAction','report'], extent:['basis','massAction','route','stock','predict'],
      yield:['massAction'], stockPower:['basis','stock','route'], climateFlux:['basis'],
    };
    def(['reaction','sites'],options[type]);
    if ('massAction' in d) check(typeof d.massAction === 'boolean',id+'.massAction');
    if ('report' in d) check(d.report === 'rust',id+'.report');
    if ('route' in d) {
      check(record(d.route),id+'.route');
      for (const [key,pool] of Object.entries(d.route)) {
        check(rx.reL.concat(rx.prL).some(([i]) => i === IX[key]) &&
          (pool === 'carbon' && key === 'co2' || finite(pool) && sites.every(finite)),id+'.route.'+key);
      }
    }
    if (type === 'firstOrder') check(rx.reL.some(([i]) => i === IX[d.basis]),id+'.basis');
    if (type === 'stockPower' || type === 'extent' && (d.stock || 'basis' in d)) {
      const side = type === 'stockPower' ? rx.re : rx.pr;
      const term = side.find(([i]) => chem[i].abiotic && chem[i].id === d.basis);
      check(term,id+'.basis');
      result.units = term[1];
      if (d.stock) {
        const stock = model.stocks[d.stock], solid = chem[term[0]];
        check(!stock.molecule || stock.molecule === solid.id,id+'.stock');
        result.atoms = solid.a[stock.element];
        check(positive(result.atoms) && Number.isSafeInteger(result.units * result.atoms),id+'.stock');
      }
    }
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
      if (d.stock) {
        const s = model.stocks[d.stock];
        check(!s.molecule && positive(CHEM[result.i].a[s.element]),id+'.stock');
        result.atoms = CHEM[result.i].a[s.element];
      }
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
        def(['from','to'],['compound','compounds','exclude','batch','stock']);
        result.of = selectCompounds(d,id);
        const site = k => k === 'site' && sites.every(local);
        check(((finite(d.from) || site(d.from)) && (rock(d.to) || d.to === 'space') ||
          finite(d.from) && (site(d.to) || finite(d.to) && d.to !== d.from)) && (!d.stock || d.to === 'crust'),id);
        if (d.stock) {
          const s = model.stocks[d.stock];
          check(!s.molecule && result.of.every(i => CHEM[i].a[s.element] > 0),id+'.stock');
        }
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
      rate(['driver','molYear','reference','order','floor']);
      check(reaction && d.stock && sites.length === 1 && finite(sites[0]) &&
        number(r.molYear) && positive(r.reference) && positive(r.order) && positive(r.floor) && r.floor <= 1,id);
      check(result.rx.reL.length === 1 && result.rx.reL[0][0] === IX[r.driver] && !d.route?.[r.driver],id+'.driver');
      result.cost = result.rx.reL[0][1] / (result.units * result.atoms);
      break;
    case 'extent':
      check(reaction,id+'.reaction');
      if ('predict' in d) check(d.predict === 'vivianite',id+'.predict');
      rate(['perStep']);
      result.k = kineticRate(r.perStep);
      break;
    case 'yield':
      rate(['molKg','kgYear','product','factor']);
      check(reaction && sites.every(local) && number(r.molKg) && number(r.kgYear) &&
        result.rx.prL.some(([i]) => i === IX[r.product]),id);
      result.k = kineticRate(r.factor);
      break;
    case 'climateFlux':
      rate(['molYear']);
      if (reaction) {
        const rx = result.rx;
        check(sites.length === 1 && sites[0] === 'air' && d.basis === 'co2' &&
          rx.reL.length === 1 && rx.reL[0][0] === IX.co2 && !rx.prL.length,id);
      } else {
        def(['from','to','compound']);
        check(d.compound === 'co2' && (d.from === 'air' && rock(d.to) || rock(d.from) && d.to === 'air'),id);
      }
      result.k = formula(r.molYear,[...constants,...climate],id);
      break;
    default: check(false,id+'.rate.type');
  }
  return result;
}

export function compile(model) {
  fields(model,'model',['groups','history','ocean','molecules','stocks','constants','processes'],['$schema']);
  const { groups, history, ocean, molecules, stocks, constants, processes } = model;
  fields(history,'history',['land','luminosity','crustOxygenMol']);
  check(positive(history.crustOxygenMol),'crustOxygenMol');
  fields(ocean,'ocean',['m3','area','mixedMetres','deepPH','upwellingMetresYear','gasMetresDay','ferrousStart','sulfateStart']);
  for (const [k,v] of Object.entries(ocean)) check(k === 'ferrousStart' ? number(v) : positive(v),'ocean.'+k);
  check(ocean.m3 > ocean.area * ocean.mixedMetres,'ocean depth');
  for (const table of [groups,molecules,stocks,constants,processes]) {
    check(record(table),'table');
    for (const id of Object.keys(table)) check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id),id);
  }
  for (const k of ['organic','pyrite','ferrous','ferric']) check(Object.hasOwn(stocks,k),k);
  for (const [id,s] of Object.entries(stocks)) {
    fields(s,id,['modernMol','earlyMol','element'],['molecule']);
    check(element(s.element),id+'.element');
    if ('molecule' in s) check(text(s.molecule) && Object.hasOwn(molecules,s.molecule),id+'.molecule');
    check(positive(s.modernMol) && number(s.earlyMol),id);
  }
  for (const [k,v] of Object.entries(groups)) check(k !== 'biomes' && Array.isArray(v) && v.every(id => Object.hasOwn(BIOME,id)),k);
  for (const k of ['settlingMetresDay','hydrogenMolM3','pyriteConstant']) check(positive(constants[k]),k);
  for (const [k,v] of Object.entries(constants))
    check(number(v) && /^\w+$/.test(k) && ![...kinetic,...climate,...exchange,...Object.keys(IX)].includes(k),k);
  const selectors = { ...groups, biomes: Object.keys(BIOME) };
  const chem = catalogue(molecules), reactions = Object.create(null);
  const definitions = Object.entries(processes).map(([id,d]) => definition(id,d,model,selectors,chem,reactions));
  check(definitions.filter(d => d.type === 'biology').length === 1,'population binding');
  const land = expression(history.land,['ageMa']), sun = expression(history.luminosity,['ageMa']);
  return { definitions, chem, reactions,
    land(ageMa) { const x = land({ ageMa }); check(x >= 0 && x < 1, 'land fraction'); return x; },
    luminosity(ageMa) { const x = sun({ ageMa }); check(x > 0, 'luminosity'); return x; },
  };
}
export const { definitions, chem, reactions, land, luminosity } = compile(geology);
