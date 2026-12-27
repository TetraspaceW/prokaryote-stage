// A pool has trial concentrations in the implicit solve. A stock has
// global moles, held fixed until we can commit the accepted extents.
// A bare boundary is external, even when it also has named finite stocks.
import { check, fields, record } from './data.js';
import { BIOME } from './biomes.js';
import { IX, NF } from './chem.js';

const amount = x => Number.isFinite(x) && x >= 0;
const positive = x => amount(x) && x > 0;
const validId = k => /^[a-zA-Z][\w-]*$/.test(k) && !Object.hasOwn(Object.prototype,k);
export const solvent = 'water.h2o';

export function validateReservoirs(table, chem) {
  const solute = k => Object.hasOwn(IX,k) && IX[k] < NF;
  check(table.site?.type === 'biomes' && table.air?.type === 'pool' && table.sea?.type === 'pool','climate reservoirs');
  for (const [id,r] of Object.entries(table)) {
    check(record(r) && id !== 'carbon' && !Object.hasOwn(BIOME,id),id);
    if (id === 'site') {
      fields(r,id,['type','depth','clumps','capacity']);
      check(positive(r.depth) && positive(r.capacity) && r.capacity >= 1 && Array.isArray(r.clumps) &&
        r.clumps.length && r.clumps.every(solute) && new Set(r.clumps).size === r.clumps.length,id);
    } else if (r.type === 'pool') {
      fields(r,id,['type','depth'],['pH','initial','archean','oxic','capacity']);
      check(positive(r.depth) || ['deepDepth','airDepth'].includes(r.depth),id+'.depth');
      if ('pH' in r) check(amount(r.pH) || r.pH === 'deepPH',id+'.pH');
      for (const key of ['initial','archean','oxic','capacity']) if (key in r)
        check(record(r[key]) && Object.entries(r[key]).every(([k,v]) =>
          solute(k) && (key === 'capacity' ? positive(v) : amount(v))),id+'.'+key);
    } else {
      if (r.type === 'inventory') fields(r,id,['type','stocks']);
      else {
        fields(r,id,['type'],['escape','stocks']);
        check(r.type === 'boundary' && (!('escape' in r) || typeof r.escape === 'boolean'),id);
      }
      if (!('stocks' in r)) continue;
      check(record(r.stocks),id+'.stocks');
      for (const [key,s] of Object.entries(r.stocks)) {
        const path = id+'.'+key;
        check(validId(key) && record(s),path);
        const single = 'initialMol' in s;
        fields(s,path,single ? ['initialMol'] : ['earlyMol','modernMol'],['element','molecule','capacityMol','archeanMol','oxicMol']);
        const molecule = chem.find(c => c.id === s.molecule);
        if ('molecule' in s) check(molecule,path+'.molecule');
        if ('element' in s) check(typeof s.element === 'string' && /^[A-Z][a-z]?$/.test(s.element) &&
          (molecule ? molecule.a[s.element] : chem.some(c => c.a[s.element])),path+'.element');
        check(molecule || s.element,path+'.composition');
        const max = s.capacityMol ?? Infinity;
        if ('capacityMol' in s) check(positive(max),path+'.capacityMol');
        const fits = n => amount(n) && n <= max;
        for (const field of ['archeanMol','oxicMol']) if (field in s) check(fits(s[field]),path+'.'+field);
        check(single ? fits(s.initialMol) || ['oceanMoles','waterMoles'].includes(s.initialMol) && max === Infinity :
          fits(s.earlyMol) && fits(s.modernMol),path+'.inventory');
      }
    }
  }
  const water = table.water?.stocks?.h2o;
  check(water?.molecule === 'h2o' && !water.element,solvent);
}

// Resolve and check every term, including external minerals. Never silently
// drop a missing stock or substitute an unlimited source for one.
export function endpoint(table, path, molecule, input, label) {
  check(typeof path === 'string',label);
  const [id,key,...rest] = path.split('.');
  const r = table[id];
  check(Object.hasOwn(table,id) && !rest.length,label+' ('+path+')');
  if (key !== undefined) {
    const s = r.stocks?.[key];
    check(s && Object.hasOwn(r.stocks,key) && (!s.molecule || s.molecule === molecule.id),label+' ('+path+')');
    const atoms = s.element ? molecule.a[s.element] : 1;
    check(positive(atoms),label+' ('+path+')');
    return { id, stock:path, atoms, reference:s.modernMol };
  }
  if (r.type === 'boundary') {
    check(!input || !r.escape,label+' ('+path+')');
    return { id, external:true, escape:r.escape };
  }
  check((r.type === 'pool' || r.type === 'biomes') && IX[molecule.id] < NF,label+' ('+path+')');
  return { id, bulk:true };
}

export function stockAt(table,path) {
  const [id,key,...rest] = path.split('.');
  return !rest.length && Object.hasOwn(table,id) && Object.hasOwn(table[id].stocks ?? {}, key) && table[id].stocks[key];
}

// A claim converts one unit of process rate to moles of a stock per
// second. Reserve against the opening balance in each direction. Do not
// count products of this step as available to another reaction yet.
export class Inventories {
  constructor(table) {
    this.mol = {};
    this.accounts = {};
    this.claims = [];
    for (const [id,r] of Object.entries(table)) if (r.stocks) {
      const values = this.mol[id] = {};
      for (const [key,s] of Object.entries(r.stocks)) {
        const path = id+'.'+key;
        this.accounts[path] = { id, path, s, values, key, inputs:[], outputs:[], changes:[],
          get mol() { return values[key]; } };
      }
    }
  }
  reset(era, oceanMoles, waterMoles) {
    const volumes = { oceanMoles, waterMoles };
    for (const { s, values, key } of Object.values(this.accounts))
      values[key] = s[era + 'Mol'] ?? volumes[s.initialMol] ?? s.initialMol ?? (era === 'oxic' ? s.modernMol : s.earlyMol);
  }
  bind(path, process, coefficient, change) {
    const a = this.accounts[path];
    if (change) a.changes.push(change);
    const group = coefficient < 0 ? a.inputs : a.outputs;
    if (!coefficient || group === a.outputs && !a.s.capacityMol) return;
    const claim = { process, scale:Math.abs(coefficient) };
    group.push(claim);
    this.claims.push(claim);
  }
  prepare(h) {
    for (const { process } of this.claims) {
      process.limit = process.budget = Infinity;
      process.constrained = !!process.maximum;
    }
    if (!h) return;
    for (const a of Object.values(this.accounts)) {
      if (a.inputs.length) reserve(a.inputs,a.mol / h);
      if (a.outputs.length) reserve(a.outputs,(a.s.capacityMol - a.mol) / h);
    }
    for (const { process } of this.claims) if (!process.maximum) {
      process.budget = process.limit * h;
      if (!process.budget) process.constrained = true;
    }
  }
  commit(a, delta) {
    const next = a.mol + delta, max = a.s.capacityMol ?? Infinity;
    if (!Number.isFinite(next) || next < -1e-12 * a.mol || next > max * (1 + 1e-12))
      throw Error('Invalid inventory: ' + a.path);
    a.values[a.key] = Math.max(0,Math.min(max,next));
  }
  settle() {
    for (const a of Object.values(this.accounts)) if (a.path !== solvent)
      this.commit(a, a.changes.reduce((v,f) => v + f(),0));
  }
  settleWater(reactionMol) {
    const a = this.accounts[solvent];
    this.commit(a, a.changes.reduce((v,f) => v + f(),reactionMol));
  }
}

// Known maximum rates share a shortage proportionally. Laws depending
// on trial concentrations share the remaining budget. A process must
// respect every one of its limits, including room at the destination.
function reserve(claims, available) {
  let demand = 0, unknown = 0;
  for (const c of claims) {
    if (c.process.maximum) demand += (c.request = c.process.maximum() * c.scale);
    else unknown++;
  }
  if (!unknown && demand <= available) return;
  const share = available / claims.length;
  const fraction = demand ? Math.min(1,(available - unknown * share) / demand) : 1;
  const remainder = unknown ? Math.max(0,available - fraction * demand) / unknown : 0;
  for (const { process, scale, request } of claims) {
    if (process.maximum && fraction === 1) continue;
    const budget = process.maximum ? request * fraction : remainder;
    process.limit = Math.min(process.limit, budget / scale);
  }
}
