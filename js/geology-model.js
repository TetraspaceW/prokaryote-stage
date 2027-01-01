// Pure model expansion. No solver, cell reactions, world or clock.
import { IX, CHEM, NF, catalogue } from './molecules.js';
import { stoichiometry } from './equations.js';
import { BIOME, compileHabitats } from './habitats.js';
import { model as geology, check, fields, record } from './data.js';
import { compileHydrology, HYDROLOGY } from './hydrology.js';
import { endpoint, routeEquation, stockAt, validateReservoirs } from './reservoirs.js';
import { compileClimate, compileEcology } from './environment.js';
import { expression, isBuiltin } from './expression.js';

const solutes = CHEM.slice(0,NF);
const compound = id => typeof id === 'string' && Object.hasOwn(IX, id) && IX[id] < NF;
const number = x => Number.isFinite(x) && x >= 0;
const positive = x => number(x) && x > 0;
const text = s => typeof s === 'string' && s.length > 0;
const forcing = ['ventActivity','sea','exposedLand','ageMa','temperature','ice','o2','co2','sulfate'];
const climate = ['ventFlow','temperature','temperature0','ice','exposedLand','pressure','pressure0','free0','deep','deep0'];
const kinetic = ['pH','depth','sunlight','uvReach','airOxygen','incidentUV','uv','oxygenAvailability','dic','sulfideIons','carbonateFraction',
  'phosphateFraction','oxygenEquilibrium','FeS','FeCO3','vivianiteK','pyriteK','openOxygen',
  'minutes','molPerM3','airDepth','oceanVolume','bottomVolume','co2Mix','oxidationScale','hydrogenThreshold','settlingTime','rainArea',
  'exposedLand','receivingVolume','liquid','thaw','targetArea','footprint'];
const exchange = ['renewal','mixing','sky','gasVelocity','exposure','iceExposure','dissolved'];
const unary = ['yearsRate','nitrogenRate','ironRate','clamp01','shade','oxidation'];

// Compile against a closed vocabulary. Bind reservoir readers after the planet
// exists. Keep the variable list for the solver's sparse dependency graph.
function formula(value, names, id, helpers = false, variables = {}) {
  const source = Number.isFinite(value) ? String(value) : value;
  const used = new Set(), terms = new Set(), allowed = new Set(names);
  // Resolve named terms through to the actual pool reads. A mod changing
  // one shared law must change the sparse solver dependencies as well.
  function bind(readers, functions = {}) {
    const compiled = new Map();
    function lookup(key) {
      if (allowed.has(key)) {
        used.add(key);
        return readers ? readers[key] : v => v[key];
      }
      if (!Object.hasOwn(variables,key)) return;
      if (compiled.has(key)) {
        check(compiled.get(key),'cyclic kinetic expression: '+key);
        return compiled.get(key);
      }
      terms.add(key);
      compiled.set(key,null);
      const fn = expression(String(variables[key]),lookup,null,functions);
      compiled.set(key,fn);
      return fn;
    }
    return expression(source,lookup,null,functions);
  }
  try { bind(null,helpers ? Object.fromEntries(unary.map(k => [k,x => x])) : {}); }
  catch (error) { throw Error('Invalid geology: ' + id + ': ' + error.message); }
  return { used:[...used], terms:[...terms], bind };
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

function definition(id, d, model, groups, chem, reactions, kineticNames, resolve) {
  const r = d?.rate, type = r?.type, reaction = d?.reaction;
  check(record(d) && record(r) && text(type), id + '.rate');
  const siteList = d.sites ?? [];
  check(Array.isArray(siteList) && siteList.every(text), id + '.sites');
  const sites = siteList.flatMap(k => k.startsWith('@') && Object.hasOwn(groups,k.slice(1)) ? groups[k.slice(1)] : k);
  const local = k => groups.biomes.includes(k);
  const table = model.reservoirs;
  const finite = k => table[k]?.type === 'pool';
  const boundary = k => table[k]?.type === 'boundary';
  const at = (path,c,input) => endpoint(table,path,c,input,id+'.'+c.id);
  check(sites.every(k => local(k) || finite(k)) && sites.length === new Set(sites).size, id + '.sites');
  check(!!sites.length === !!(reaction || type === 'biology' || d.from === 'site' || d.to === 'site'), id + '.sites');
  const result = { ...d, id, sites, type };
  const def = (required, optional = []) => fields(d,id,['rate',...required],['name','sites',...optional]);
  const rate = (required, optional = []) => fields(r,id+'.rate',['type',...required],optional);
  const constants = Object.keys(model.constants);
  const kineticRate = v => formula(v,kineticNames,id,true,model.kinetics);
  if ('name' in d) check(text(d.name),id+'.name');
  if ('batch' in d) check(text(d.batch),id+'.batch');
  if (reaction) {
    check(text(reaction) && reaction.length <= 1024 && ['firstOrder','extent','yield','stockRetention','stockPower','stockMonod','climateFlux','flux'].includes(type),id+'.reaction');
    const rx = reactions[reaction] ??= resolve(reaction,chem);
    check(rx,id+'.reaction ('+reaction+')');
    result.rx = rx;
    const options = {
      firstOrder:['basis','massAction','report'], extent:['basis','massAction','predict'],
      yield:['massAction'], stockRetention:['basis'], stockPower:['basis'], stockMonod:['basis'], climateFlux:['basis'], flux:['basis','weights'],
    };
    def(['reaction','sites'],['route',...options[type]]);
    if ('massAction' in d) check(typeof d.massAction === 'boolean',id+'.massAction');
    if ('report' in d) check(d.report === 'rust',id+'.report');
    const route = d.route ?? {};
    check(record(route),id+'.route');
    const terms = result.terms = routeEquation(rx,route,table,chem,id);
    const basis = result.basisTerm = terms.find(t => t.compound === d.basis);
    if ('basis' in d) check(basis,id+'.basis');
    if (type === 'firstOrder') check((basis?.bulk || basis?.stock) && basis.n < 0,id+'.basis');
    if (type === 'stockRetention' || type === 'stockPower' || type === 'stockMonod') check(basis?.stock && basis.n < 0 && positive(basis.reference),id+'.basis');
    result.units = basis ? Math.abs(basis.n) : 1;
  }
  function equilibrium(spec) {
    check(['equal','solubility','carbonate'].includes(spec.equilibrium),id+'.equilibrium');
    return { law: spec.equilibrium, k: formula(spec.perStep,[...exchange,...constants],id) };
  }
  switch (type) {
    case 'biology':
      def(['sites']); rate(['call']);
      check(sites.every(local) && text(r.call) && /^[a-zA-Z][\w-]*$/.test(r.call) &&
        !Object.hasOwn(Object.prototype,r.call),id+'.call');
      break;
    case 'flux': {
      if ('unretained' in r) {
        rate(['unretained']);
        check(!reaction && d.to === 'site' && text(r.unretained),id+'.unretained');
      } else {
        rate(['molYear'],['factor','override','inputs']);
        check(number(r.molYear),id+'.molYear');
      }
      if (!reaction) {
        def(['from','to','compound'],['batch','weights']);
        const c = chem.find(c => c.id === d.compound);
        check(c && d.from !== d.to,id+'.compound');
        const from = result.source = at(d.from,c,true), to = result.sink = at(d.to,c,false);
        check(!from.bulk && (to.bulk || (from.stock || to.stock) && !d.batch) &&
          (d.to !== 'site' || sites.every(local)),id);
        result.i = chem.indexOf(c);
        result.from = from.id;
        result.to = to.id;
      }
      // Weights multiply the local catchment per unit area. Normalise
      // them together so a new outlet shares the same total supply.
      if ('weights' in d) check(sites.length && sites.every(local) && record(d.weights) &&
        Object.entries(d.weights).every(([k,x]) => sites.includes(k) && positive(x)),id+'.weights');
      if ('override' in r) check(!reaction && r.override === 'volc' && d.to === 'sea' && d.compound === 'fe2' && !result.source.stock,id);
      const inputs = r.inputs ?? {};
      check(record(inputs),id+'.inputs');
      for (const [key,path] of Object.entries(inputs))
        check(/^[a-zA-Z]\w*$/.test(key) && !forcing.includes(key) && text(path) && stockAt(table,path),id+'.inputs.'+key);
      result.factor = expression(r.factor ?? '1',[...forcing,...Object.keys(inputs)]);
      break;
    }
    case 'exchange':
      def(['from','to','sites'],['compound','compounds','exclude','phase']);
      if ('phase' in d) check(d.phase === 'dissolved' && local(d.from),id+'.phase');
      rate(['equilibrium','perStep'],['overrides']);
      check(finite(d.from) && d.to === 'site' && sites.every(local) && !sites.includes(d.from),id);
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
        def(['from','to'],['compound','compounds','exclude','batch','phase']);
        result.of = selectCompounds(d.compounds === 'clumps' ? {...d, compounds:table.site.clumps} : d,id);
        const site = k => k === 'site' && sites.every(local);
        check((finite(d.from) || site(d.from)) && d.to !== d.from && (d.to !== 'site' || site(d.to)),id);
        if (d.from === 'site') check(!sites.includes(d.to),id+'.to');
        if ('phase' in d) {
          check(d.from === 'site' && local(d.to) && !d.batch &&
            (d.phase === 'dissolved' || d.phase === 'particles' &&
              result.of.every(i => table.site.clumps.includes(CHEM[i].id))),id+'.phase');
        }
        result.sinks = Object.fromEntries(result.of.map(i => [i,
          d.from === 'site' && local(d.to) ? {id:d.to, bulk:true} : at(d.to,CHEM[i],false)]));
        result.to = result.sinks[result.of[0]].id;
      }
      check(('lifetimeYears' in r) !== ('perStep' in r),id+'.rate');
      if ('lifetimeYears' in r) {
        rate(['lifetimeYears'],['factor','override']);
        if (typeof r.lifetimeYears === 'number') check(positive(r.lifetimeYears),id);
        if ('override' in r) check(r.override === 'ch4' && positive(r.lifetimeYears),id);
        const names = [...constants,'oceanVolume','deepVolume','bottomVolume','ventFlow'];
        if (result.basisTerm?.reference) names.push('modernMol');
        result.lifetime = formula(r.lifetimeYears,names,id);
        result.k = kineticRate(r.factor ?? '1');
      } else {
        rate(['perStep']);
        result.k = kineticRate(r.perStep);
      }
      break;
    case 'stockRetention':
    case 'stockMonod':
    case 'stockPower':
      result.stockDriven = true;
      if (type === 'stockRetention') {
        rate(['driver','molYear','reference','fraction']);
        result.fraction = expression(r.fraction,k => k === 'x' ? x => x : undefined);
        check(result.fraction(0) === 0,id+'.fraction');
        check(r.driver === 'o2' && sites[0] === 'air' && !d.route?.o2 &&
          result.terms.every(t => !t.bulk || t.n > 0 || t.compound === r.driver), id+'.retention');
      } else if (type === 'stockMonod') {
        rate(['driver','molYear','reference','halfSaturation']);
        check(positive(r.halfSaturation),id+'.halfSaturation');
      } else {
        rate(['driver','molYear','reference','order','floor']);
        check(positive(r.order) && positive(r.floor) && r.floor <= 1,id);
      }
      check(reaction && sites.length === 1 && finite(sites[0]) && number(r.molYear) && positive(r.reference),id);
      const driver = result.terms.find(t => t.compound === r.driver);
      check(driver?.bulk && driver.n < 0 && driver.id !== 'carbon',id+'.driver');
      result.cost = -driver.n / (result.units * result.basisTerm.atoms);
      break;
    case 'extent':
      check(reaction,id+'.reaction');
      if ('predict' in d) check(d.predict === 'vivianite',id+'.predict');
      rate(['perStep']);
      result.k = kineticRate(r.perStep);
      break;
    case 'yield':
      rate(['molKg','kgYear','product','factor']);
      check(reaction && sites.every(local) && number(r.molKg) && (number(r.kgYear) || r.kgYear === 'ventFlow') &&
        result.rx.prL.some(([i]) => i === IX[r.product]),id);
      result.k = kineticRate(r.factor);
      break;
    case 'climateFlux':
      rate(['molYear']);
      if (reaction) {
        check(sites.length === 1 && sites[0] === 'air' && d.basis === 'co2' &&
          result.basisTerm.id === 'site' && result.basisTerm.n < 0 &&
          result.terms.every(t => !t.bulk || t === result.basisTerm),id);
      } else {
        def(['from','to','compound']);
        check(d.compound === 'co2' && (d.from === 'air' && boundary(d.to) || boundary(d.from) && d.to === 'air'),id);
        result.boundary = at(d.from === 'air' ? d.to : d.from,CHEM[IX.co2],d.to === 'air');
      }
      result.k = formula(r.molYear,[...constants,...climate],id);
      break;
    default: check(false,id+'.rate.type');
  }
  if (result.k?.used.includes('targetArea')) check(type === 'firstOrder' && !reaction && local(d.to),id+'.targetArea');
  return result;
}

export function compileModel(model, resolve = stoichiometry) {
  fields(model,'model',['habitats','habitatDefaults','photochemistry','groups','history','climate','ecology','kinetics','ocean','hydrology','molecules','reservoirs','constants','processes'],['$schema']);
  const { groups, history, molecules, reservoirs, constants, processes } = model;
  fields(history,'history',['land','luminosity'],['incidentUV']);
  const habitats = model === geology ? BIOME : compileHabitats(model);
  const climateModel = compileClimate(model.climate,habitats), ecology = compileEcology(model.ecology,habitats);
  const hydrology = model === geology ? HYDROLOGY : compileHydrology(model,habitats);
  for (const table of [groups,molecules,reservoirs,constants,processes]) {
    check(record(table),'table');
    for (const id of Object.keys(table)) check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id),id);
  }
  for (const [k,v] of Object.entries(groups)) check(!['biomes','marine','exposed','surface','benthic','aboveBottom'].includes(k) && Array.isArray(v) && v.every(id => Object.hasOwn(habitats,id)),k);
  check(number(constants.erosionPgYear),'erosionPgYear');
  check(positive(constants.ozoneHalfPAL),'ozoneHalfPAL');
  check(positive(constants.modernUV) && constants.modernUV <= 1,'modernUV');
  for (const k of ['modernErosionPgYear','settlingMetresDay','hydrogenMolM3','pyriteConstant','sideritePK','vivianitePK','rustPartitionPerUM']) check(positive(constants[k]),k);
  for (const [k,v] of Object.entries(constants))
    check(number(v) && /^\w+$/.test(k) && ![...kinetic,...climate,...exchange,'ozone','freeOxygen','freeToday','deepVolume',...Object.keys(IX)].includes(k),k);
  const photo = model.photochemistry;
  fields(photo,'photochemistry',['modernDU','uv','oxygenAvailability'],['reach']);
  check(positive(photo.modernDU),'photochemistry.modernDU');
  // How much of the UV at the surface gets into a habitat's water, from its sunlight. Older files let it in as sunlight does.
  const reach = expression(photo.reach ?? 'sunlight',['sunlight']);
  for (const sunlight of [0, 0.5, 1]) { const x = reach({ sunlight }); check(number(x) && x >= 0 && x <= 1,'photochemistry.reach'); }
  const skyNames = ['incidentUV','ozone','freeOxygen','freeToday'];
  const skyLaws = {
    uv:formula(photo.uv,[...Object.keys(constants),...skyNames],'photochemistry.uv'),
    oxygenAvailability:formula(photo.oxygenAvailability,[...Object.keys(constants),...skyNames],'photochemistry.oxygenAvailability'),
  };
  const kineticNames = [...Object.keys(constants),...solutes.map(c => c.id),...kinetic];
  check(record(model.kinetics),'kinetics');
  for (const [key,value] of Object.entries(model.kinetics)) {
    check(/^[a-zA-Z]\w*$/.test(key) && !kineticNames.includes(key) && !isBuiltin(key) && !unary.includes(key)
      && (text(value) || Number.isFinite(value)),'kinetics.'+key);
    formula(key,kineticNames,'kinetics.'+key,true,model.kinetics);
  }
  const biomes = Object.keys(habitats);
  const { waters, layers } = hydrology;
  const selectors = { ...groups, biomes, marine:biomes.filter(k => waters[k].marine),
    surface:biomes.filter(k => waters[k].marine && waters[k].sky),
    benthic:biomes.filter(k => waters[k].marine && !waters[k].sky && !layers.includes(k)),
    aboveBottom:biomes.filter(k => k !== layers.at(-1)),
    exposed:biomes.filter(k => waters[k].sky) };
  const chem = catalogue(molecules), reactions = Object.create(null);
  validateReservoirs(reservoirs,chem,habitats,layers);
  // Competing substrates can share a first-order rate law. Each gets its own
  // balanced reaction, solver dependencies and claims on finite inventories.
  const definitions = Object.entries(processes).flatMap(([id,d]) => {
    // Resolve physical fluxes once, after applying mods and before
    // splitting them among sites or components. Time-dependent multipliers
    // still belong in factor and are evaluated by Planet.updateSources.
    if (d?.rate?.type === 'flux' && text(d.rate.molYear)) {
      const values = { ...constants, ventFlow:model.ocean.ventKgYear };
      const molYear = expression(d.rate.molYear,Object.keys(values))(values);
      d = { ...d, rate:{...d.rate,molYear} };
    }
    const make = (spec,part) => definition(part ? id+'.'+part : id,spec,model,selectors,chem,reactions,kineticNames,resolve);
    if (record(d) && 'componentReactions' in d) {
      const { componentReactions:variants, ...shared } = d, base = make(shared);
      const path = d.route?.[d.basis], stock = path && stockAt(reservoirs,path);
      check(base.stockDriven && stock?.components && stock.molecule === d.basis && record(variants) &&
        Object.keys(variants).length === Object.keys(stock.components).length - 1,id+'.componentReactions');
      const { [d.basis]:ignored, ...routes } = d.route;
      return [base,...Object.entries(variants).map(([basis,v]) => {
        fields(v,id+'.'+basis,['reaction'],['route']);
        check(basis !== d.basis && Object.hasOwn(stock.components,basis) &&
          (!('route' in v) || record(v.route)),id+'.'+basis);
        const route = { ...routes,...v.route,[basis]:path };
        return { ...make({...shared,basis,reaction:v.reaction,route,name:(d.name || id)+' '+basis},basis),
          component:true };
      })];
    }
    if (d?.rate?.type === 'flux' && typeof d.from === 'string' && typeof d.to === 'string') {
      const from = stockAt(reservoirs,d.from), to = stockAt(reservoirs,d.to);
      // A transfer between two mixtures subducts each fraction at
      // the same rate per mole of stock, regardless of molecule size.
      if (from?.components && to?.components && d.compound === from.molecule) {
        const base = make(d);
        return [base,...Object.keys(from.components).filter(k => k !== d.compound).map(compound => {
          check(Object.hasOwn(to.components,compound),id+'.'+compound);
          const part = make({...d,compound,name:(d.name || id)+' '+compound},compound);
          part.rate = {...d.rate,molYear:d.rate.molYear * base.source.atoms / part.source.atoms};
          return part;
        })];
      }
    }
    if (!record(d) || !('reactions' in d)) return make(d);
    const { reactions: byBasis, ...shared } = d;
    check(record(byBasis) && Object.keys(byBasis).length && d.rate?.type === 'firstOrder' &&
      !('reaction' in d) && !('basis' in d),id+'.reactions');
    return Object.entries(byBasis).map(([basis,reaction]) => {
      check(compound(basis) && text(reaction),id+'.reactions.'+basis);
      return definition(id+'.'+basis,{...shared,basis,reaction},model,selectors,chem,reactions,kineticNames,resolve);
    });
  });
  // Only one river distribution may draw the remainder of a weathering budget.
  const exported = new Set();
  for (const d of definitions) if (d.rate.unretained) {
    const rock = definitions.find(x => x.id === d.rate.unretained);
    check(rock?.type === 'stockRetention' && d.source.stock === rock.basisTerm.stock &&
      !exported.has(rock), d.id+'.unretained');
    d.retention = rock;
    exported.add(rock);
  }
  // Each habitat contributes exactly one population ledger to the solve.
  const calls = definitions.filter(d => d.type === 'biology');
  for (const id of biomes)
    check(calls.filter(d => d.sites.includes(id)).length === 1,'population binding for '+id);
  const plan = expandSites(definitions,habitats);
  const land = expression(history.land,['ageMa']), sun = expression(history.luminosity,['ageMa']);
  const uv = expression(history.incidentUV ?? '1',['ageMa']);
  return { climateModel, skyLaws, ecology, hydrology, habitats, definitions, plan, chem, reactions,
    land(ageMa) { const x = land({ ageMa }); check(x >= 0 && x < 1, 'land fraction'); return x; },
    luminosity(ageMa) { const x = sun({ ageMa }); check(x > 0, 'luminosity'); return x; },
    incidentUV(ageMa) { const x = uv({ ageMa }); check(x >= 0, 'incident UV'); return x; },
    uvReach(sunlight) { const x = reach({ sunlight }); check(x >= 0 && x <= 1, 'UV reach'); return x; },
  };
}

// Both the solver and static tools consume these same expanded operations.
// Batching only groups compatible transfers. It never erases their routes.
function expandSites(definitions, habitats) {
  const plan = [];
  // Expand local processes in map order, then global processes in declaration order.
  for (const b of [...Object.values(habitats),null]) {
    const schedule = [], batches = [];
    for (const d of definitions) {
      const sites = b ? (d.sites.includes(b.id) ? [b.id] : []) :
        d.sites.length ? d.sites.filter(k => !habitats[k]) : [null];
      // Preserve empty site slots for a distributed flux batch.
      const empty = b && d.batch && d.type === 'flux' && d.to === 'site' && !sites.length;
      if (empty) sites.push(b.id);
      for (const site of sites) {
        const name = (d.batch || d.name || d.id).replaceAll('{site}',site);
        const item = { d, site:site ?? d.from, name, empty:!!empty };
        if (!d.batch) { schedule.push([item]); continue; }
        const indices = d.type === 'flux' ? [d.i] : d.of;
        let group = batches.find(g => g.name === name && g.from === d.from && g.to === d.to &&
          g.type === d.type && !indices.some(i => g.used.has(i)));
        if (!group) {
          if (batches.some(g => g.name === name)) item.name += ' ' + d.id;
          group = { name,from:d.from,to:d.to,type:d.type,used:new Set(),items:[] };
          batches.push(group);
          schedule.push(group.items);
        }
        if (!empty) for (const i of indices) group.used.add(i);
        group.items.push(item);
      }
    }
    for (const items of schedule) plan.push({ habitat:b, items });
  }
  return plan;
}

// Dissolved inorganic carbon resides in each water layer.
export function destination(term, site) {
  if (term.id === 'site') return site;
  if (term.id === 'carbon') return site;
  return term.stock ?? term.id;
}
