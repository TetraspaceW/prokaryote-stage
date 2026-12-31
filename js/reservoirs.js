// A pool has trial concentrations in the implicit solve. A stock has
// global moles, held fixed until we can commit the accepted extents.
// A bare boundary is external, even when it also has named finite stocks.
import { check, fields, record } from './data.js';
import { BIOME } from './habitats.js';
import { AVOGADRO, IX, NF } from './molecules.js';

const amount = x => Number.isFinite(x) && x >= 0;
const positive = x => amount(x) && x > 0;
const validId = k => /^[a-zA-Z][\w-]*$/.test(k) && !Object.hasOwn(Object.prototype,k);
export const solvent = 'water.h2o';

export function validateReservoirs(table, chem, habitatsById = BIOME, layers = []) {
  const solute = k => Object.hasOwn(IX,k) && IX[k] < NF;
  check(table.site?.type === 'biomes' && table.air?.type === 'pool' && table.sea?.type === 'pool','climate reservoirs');
  for (const id of layers) check(table[id]?.type === 'pool' && table[id].depth === 'column',id+'.depth');
  for (const [id,r] of Object.entries(table)) {
    check(record(r) && id !== 'carbon' && (!Object.hasOwn(habitatsById,id) || layers.includes(id)),id);
    if (id === 'site') {
      fields(r,id,['type','depth','clumps','capacity']);
      check(r.depth === 1 && positive(r.capacity) && r.capacity >= 1 && Array.isArray(r.clumps) &&
        r.clumps.length && r.clumps.every(solute) && new Set(r.clumps).size === r.clumps.length,id);
    } else if (r.type === 'pool') {
      fields(r,id,['type','depth'],['pH','initialFrom','initial','archean','oxic','capacity']);
      if ('initialFrom' in r) check(id !== 'air' && typeof r.initialFrom === 'string' &&
        Object.hasOwn(habitatsById,r.initialFrom),id+'.initialFrom');
      check(positive(r.depth) || r.depth === 'airDepth' || r.depth === 'column' && layers.includes(id),id+'.depth');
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
        fields(s,path,single ? ['initialMol'] : ['earlyMol','modernMol'],['element','molecule','components','capacityMol','archeanMol','oxicMol']);
        const molecule = chem.find(c => c.id === s.molecule);
        if ('molecule' in s) check(molecule,path+'.molecule');
        if ('element' in s) check(typeof s.element === 'string' && /^[A-Z][a-z]?$/.test(s.element) &&
          (molecule ? molecule.a[s.element] : chem.some(c => c.a[s.element])),path+'.element');
        check(molecule || s.element,path+'.composition');
        if ('components' in s) {
          // A component and its aliases must carry exactly the same
          // atoms per stock unit. Glucose, acetate and glycolaldehyde
          // all have two H and one O per C.
          const parts = s.components, element = s.element, known = new Set();
          check(element && molecule && !('capacityMol' in s) &&
            record(parts) && Object.hasOwn(parts,s.molecule),path+'.components');
          for (const [part,aliases] of Object.entries(parts)) {
            const a = chem.find(c => c.id === part)?.a;
            check(a?.[element] && Array.isArray(aliases),path+'.'+part);
            for (const k of [part,...aliases]) {
              const b = chem.find(c => c.id === k)?.a;
              check(!known.has(k) && b?.[element] && Object.keys({...a,...b}).every(e =>
                a[e] * b[element] === b[e] * a[element]),path+'.'+part);
              known.add(k);
            }
          }
        }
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
    check(s && Object.hasOwn(r.stocks,key) && (s.components || !s.molecule || s.molecule === molecule.id),label+' ('+path+')');
    const atoms = s.element ? molecule.a[s.element] : 1;
    check(positive(atoms),label+' ('+path+')');
    let stock = path;
    if (s.components) {
      const part = Object.keys(s.components).find(k => k === molecule.id || s.components[k].includes(molecule.id));
      check(part,label+' ('+path+')');
      stock += '.'+part;
    }
    // A stock defined solely in atoms (e.g. crustal Fe) retains that
    // element. The rest of the mineral crosses the named boundary.
    return { id, stock, atoms, reference:s.modernMol, retained:s.molecule ? undefined : s.element };
  }
  if (r.type === 'boundary') {
    check(!input || !r.escape,label+' ('+path+')');
    return { id, external:true, escape:r.escape };
  }
  check((r.type === 'pool' || r.type === 'biomes') && IX[molecule.id] < NF,label+' ('+path+')');
  return { id, bulk:true };
}

// A route covers the whole equation, including solvent and minerals.
// Only a route compiled for this exact equation may replace a pool row
// with a named stock or an external boundary.
const routed = new WeakMap();
export const routesEquation = (terms, rx) => routed.get(terms) === rx;
export function routeEquation(rx, route, table, chem, id) {
  const side = (terms, sign) => terms.map(([i,n]) => {
    const c = chem[i], path = route[c.id] ?? (i === IX.h2o ? solvent : 'site');
    const dest = path === 'carbon' && i === IX.co2 ? { id:path, bulk:true }
      : endpoint(table,path,c,sign < 0,id+'.'+c.id);
    check(Number.isSafeInteger(n * (dest.atoms ?? 1)),id+'.route.'+c.id);
    return Object.freeze({ ...dest, i, n:sign*n, compound:c.id });
  });
  const terms = Object.freeze([...side(rx.re,-1),...side(rx.pr,1)]);
  check(Object.keys(route).every(k => terms.some(t => t.compound === k && typeof route[k] === 'string' && route[k])),id+'.route');
  routed.set(terms,rx);
  return terms;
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
    this.stocks = [];
    for (const [id,r] of Object.entries(table)) if (r.stocks) {
      const values = this.mol[id] = {};
      for (const [key,s] of Object.entries(r.stocks)) {
        const add = (key,s) => {
          const path = id+'.'+key;
          const a = this.accounts[path] = { id, path, s, values, key, inputs:[], outputs:[], changes:[],
            get mol() { return values[key]; } };
          this.stocks.push(a);
        };
        if (!s.components) { add(key,s); continue; }
        // Keep each component in stock units with its own reservation.
        // The sum is a readout, never an additional spendable balance.
        // Inherited material and old saves use the reference molecule.
        const keys = [s.molecule,...Object.keys(s.components).filter(k => k !== s.molecule)].map(k => key+'.'+k);
        Object.defineProperty(values,key,{ enumerable:true,
          get() { return keys.reduce((n,k) => n + values[k],0); },
          set(n) { for (const k of keys) values[k] = k === keys[0] ? n : 0; },
        });
        this.accounts[id+'.'+key] = { id,key,get mol() { return values[key]; } };
        for (const k of keys) add(k,k === keys[0] ? s : { initialMol:0, element:s.element, molecule:k.slice(key.length + 1) });
      }
    }
  }
  reset(era, oceanMoles, waterMoles) {
    const volumes = { oceanMoles, waterMoles };
    for (const { s, values, key } of this.stocks)
      values[key] = s[era + 'Mol'] ?? volumes[s.initialMol] ?? s.initialMol ?? (era === 'oxic' ? s.modernMol : s.earlyMol);
  }
  // A worker receives all spendable balances on each request. Copying
  // aggregate readouts as well would reset components in property order.
  restoreSnapshot(snapshot) {
    for (const a of this.stocks) {
      const value = snapshot?.[a.id]?.[a.key];
      if (!amount(value) || value > (a.s.capacityMol ?? Infinity))
        throw RangeError('Invalid worker inventory: ' + a.path);
    }
    for (const a of this.stocks) a.values[a.key] = snapshot[a.id][a.key];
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
    for (const a of this.stocks) {
      if (a.inputs.length) reserve(a.inputs,a.mol,h);
      if (a.outputs.length) reserve(a.outputs,a.s.capacityMol - a.mol,h);
    }
    for (const { process } of this.claims) if (!process.maximum) {
      process.budget = process.limit * h;
      if (!process.budget) process.constrained = true;
    }
  }
  #next(a, delta) {
    const next = a.mol + delta, max = a.s.capacityMol ?? Infinity;
    if (!Number.isFinite(next) || next < -1e-12 * a.mol || next > max * (1 + 1e-12))
      throw Error('Invalid inventory: ' + a.path);
    return Math.max(0,Math.min(max,next));
  }
  // Validate every debit and credit first. A full receiver must not
  // leave a donor debited or half an equation posted to rock.
  settle(water, verify) {
    for (const a of this.stocks) {
      if (a.path === solvent && water === undefined) continue;
      a.next = this.#next(a, a.changes.reduce((v,f) => v + f(), a.path === solvent ? water : 0));
    }
    verify?.();
    for (const a of this.stocks) if (a.path !== solvent || water !== undefined)
      a.values[a.key] = a.next;
  }
  exchangeWater(delta) {
    const a = this.accounts[solvent];
    a.values[a.key] = this.#next(a,delta);
  }
  settleWater(reactionMol) {
    const a = this.accounts[solvent];
    this.exchangeWater(a.changes.reduce((v,f) => v + f(),reactionMol));
  }
}

// Known maximum rates share a shortage proportionally. Laws depending
// on trial concentrations share the remaining budget. A process must
// respect every one of its limits, including room at the destination.
function reserve(claims, mol, h) {
  // An entire global stock (or remaining capacity) below one atom or
  // molecule cannot fund a reaction. Leave it on the books. Otherwise
  // converting a vanishing balance to local rates can underflow and
  // round a reservation up beyond the stock it is meant to protect.
  if (mol < 1 / AVOGADRO) {
    for (const { process } of claims) process.limit = 0;
    return;
  }
  const available = mol / h;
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
