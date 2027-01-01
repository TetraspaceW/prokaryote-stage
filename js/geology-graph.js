// A serialisable view of the same process plan that install() binds. Keep
// reactions as signed hyperedges. A reaction has no unique atom-by-atom
// assignment of reactants to products. A biology call has no static extent.
import { model } from './data.js';
import { labToRGB, rgbToHex } from './colour.js';
import { compileModel, destination } from './geology-model.js';
import { RESOURCES } from './molecules.js';
import { solvent } from './reservoirs.js';

const composition = c => Object.fromEntries(RESOURCES.map(({id},i) => [id,c[i]]));
const root = path => path.split('.')[0];

// Retain a channel unless its expression is identically zero at this
// habitat. In particular a buried site can still have a carbonate link
// through ocean mixing. Temperature, pH and ice are unknown here.
function exchange(d, channel, water, constants) {
  const { i,law,k } = channel, compound = RESOURCES[i].id;
  const rate = d.rate.overrides?.[compound] ?? d.rate;
  const fixed = { ...constants, sky:Number(water.sky), exposure:water.exposure };
  if (!water.exchangesPerYear) fixed.mixing = 0;
  const readers = Object.fromEntries(k.used.map(key => {
    const read = () => fixed[key];
    if (Object.hasOwn(fixed,key)) read.constant = fixed[key];
    return [key,read];
  }));
  return { compound, law, perStep:rate.perStep, reads:k.used, zero:k.bind(readers).zero };
}

function operation(d,site,water,constants,ventFlow) {
  const reads = new Set([...(d.k?.used ?? []),...(d.lifetime?.used ?? []),...(d.factor?.inputs ?? [])]);
  if (d.rate.driver) reads.add(d.rate.driver);
  // Only display a configured annual amount when all of its inputs
  // are static. The actual flux still depends on the accepted step.
  let molYear = d.rate.molYear;
  if (d.type === 'climateFlux') {
    const fixed = { ...constants, ventFlow };
    molYear = d.k.used.every(k => Object.hasOwn(fixed,k))
      ? d.k.bind(Object.fromEntries(d.k.used.map(k=>[k,()=>fixed[k]])))() : undefined;
  }
  const base = { id:d.id, process:root(d.id), site, type:d.type, basis:d.basis,
    reads:[...reads], kinetics:d.k?.terms, molYear, phase:d.phase, weights:d.weights };
  if (d.type === 'biology') return { ...base, kind:'biology', call:d.rate.call };
  if (d.terms) {
    const terms = d.terms.map(t => ({
      compound:t.compound, n:t.n, path:destination(t,site), retained:t.retained, atoms:t.atoms,
    }));
    // For a drawing, anchor weathering and mineral sources at the rock.
    // The rate still runs at 'site'. Keep the exact ports for inspection.
    const mineral = d.terms.find(t => t.n < 0 && !t.bulk && t.stock !== solvent);
    const at = mineral && (d.stockDriven || d.type === 'climateFlux' || !d.terms.some(t => t.bulk && t.n < 0))
      ? mineral.id : site;
    return { ...base, kind:'reaction', equation:d.reaction, at, terms };
  }
  if (d.channels) return { ...base, kind:'exchange', from:d.from, to:site,
    channels:d.channels.map(c => exchange(d,c,water,constants)) };
  const from = destination(d.source ?? { id:d.from },site);
  const channels = (d.of ?? [d.i]).map(i => {
    const sink = d.sinks?.[i] ?? d.sink ?? { id:d.to };
    return { compound:d.of ? RESOURCES[i].id : d.compound, to:destination(sink,site),
      retained:sink.retained, atoms:sink.atoms };
  });
  return { ...base, kind:'transfer', from, sourceAtoms:d.source?.atoms, sourceRetained:d.source?.retained, channels };
}

export function analyse(data = model) {
  const { plan, habitats, hydrology, chem, skyLaws } = compileModel(data);
  const nodes = {};
  for (const [id,r] of Object.entries(data.reservoirs)) if (r.type !== 'biomes') nodes[id] = r;
  for (const [id,b] of Object.entries(habitats)) {
    nodes[id] = { ...nodes[id], type:'habitat', name:b.name, T:b.T, pH:b.pH, light:b.light,
      water:composition(b.c), early:composition(b.start), vent:b.vent, rockPlumes:b.rockPlumes,
      outletHeat:b.outletHeat, strata:b.strata, brine:b.brine,
      climate:data.climate.habitats[id], ...hydrology.waters[id] };
  }
  // Standalone SVG readers can render CSS lab() fills and stops as black.
  // Give every map format the same portable sRGB palette.
  const molecules = Object.fromEntries(chem.map(c => [c.id,{
    name:c.name, as:c.as, formula:c.short, atoms:c.a, colour:c.lab ? rgbToHex(labToRGB(c.lab)) : '#a39077',
  }]));
  const operations = [];
  for (const { items } of plan) for (const {d,site,empty} of items) {
    if (!empty) operations.push(operation(d,site,hydrology.waters[site],data.constants,data.ocean.ventKgYear));
  }
  const { processes, kinetics, constants, photochemistry, history, climate, ocean, groups } = data;
  return { nodes, molecules, operations, processes, kinetics, constants, photochemistry, history, climate, ocean,
    groups, hydrology:data.hydrology, site:data.reservoirs.site,
    skyReads:Object.fromEntries(Object.entries(skyLaws).map(([name,k]) => [name,k.used])) };
}
