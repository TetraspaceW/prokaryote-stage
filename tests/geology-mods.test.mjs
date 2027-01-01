import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Each mod needs a fresh module graph because JSON selection happens on import.
function runMod(cwd, mod, script) {
  execFileSync(process.execPath, ['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import { World } from './js/world.js';
    import { IX } from './js/chem.js';
    const p = new World('hadean-01','shallows').planet;
    ${script}
  `], { cwd, stdio:"inherit", env:{...process.env, GEOLOGY_MOD:mod} });
}

test('example mod supplies mantle hydrogen independently and still responds to vent activity', () => {
  runMod(new URL('../',import.meta.url), 'constant-mantle', `
    p.begin('hadean');
    const t = p.flows.find(t => t.a === p.water.alkaline && t.b === p.mantle);
    const start = t.pace(IX.h2);
    assert.ok(start > 0);
    p.crustMol.ferrous = 0;
    p.k.sea = 0.5;
    p.updateSources(0.5);
    assert.equal(t.pace(IX.h2), start / 2);
    assert.ok(!p.burns.some(r => r.terms.some(t => t.stock === 'crust.ferrous') && r.of(IX.h2) > 0));
    assert.equal(p.flows.find(t => t.id === "alkaline's rock").pace(IX.h2), 0);
    const saved = p.save();
    assert.equal(saved.modName, 'constant-mantle');
    p.load(saved);
    delete saved.modName;
    assert.throws(() => p.load(saved), /different geology/);
  `);
});

function fixture(t,changes,script) {
  const dir = mkdtempSync(join(tmpdir(),'geology-test-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  for (const name of ['js','data']) cpSync(new URL('../' + name,import.meta.url), join(dir,name), {recursive:true});
  mkdirSync(join(dir,'mods'));
  writeFileSync(join(dir,'mods/custom.json'), JSON.stringify(changes));
  runMod(dir,'custom',script);
}

test('a planet assay respects the same substrate affinity as the swimming cell', t => {
  fixture(t, { ecology: { substrateHalf: 100 } }, `
    import { express, settledExchange, CellBudget } from './js/cell.js';
    import { BARE_WALL, makePart } from './js/parts.js';
    import { NF } from './js/chem.js';
    import { Rng } from './js/util.js';
    const rx = 'glc>ch4+co2';
    const enzyme = makePart('enzyme', { rx, T:25, pH:8, size:2, rate:2 }, Rng(rx));
    const ph = express({ items:[{p:enzyme,s:0.5}], wall:BARE_WALL, extra:0 });
    const c = new Float64Array(NF);
    c[IX.glc] = 5;
    const q = settledExchange(ph, { c, T:25, pH:8, light:0 });
    // Even a full glucose store can run at most 1/101 of the maximum.
    const e = ph.enz[0], bound = e.rate / e.rx.norm / 101;
    assert.equal(q.paths.length, 1);
    assert.ok(q.paths[0].extent > 0 && q.paths[0].extent <= bound * (1 + 1e-12));
    const budget = new CellBudget(q);
    budget.evaluate(c, c);
    assert.ok(budget.starve > 0);
  `);
});

test('changing initial sulfate does not change iron mineral saturation', t => {
  fixture(t,{ocean:{sulfateStart:0}},`
    import { OCEAN, globalMol, ions } from './js/processes.js';
    import { HOLDS } from './js/chem.js';
    p.begin('oxic');
    import { BIOME } from './js/biomes.js';
    assert.equal(p.sea.c[IX.so4],0);
    // At saturation a(Fe²⁺) × [H₂S] = K × a(H⁺)². Use 1 µM molecular
    // H₂S and account for speciation in the total sulfide concentration.
    const M = i => globalMol * HOLDS[i] / (OCEAN.mixedMetres * OCEAN.area * 1000);
    for (const [w, gamma] of [[p.sea,0.23], [p.water.open,0.23], [p.water.spring,1]]) {
      const pH = w === p.sea ? p.acidity() : BIOME[w.id].pH + p.climate.at[w.id].dpH;
      const saturation = 10 ** (3.5 - 2 * pH) / (gamma * 1e-6);
      w.c[IX.h2s] = 1e-6 * ions(IX.h2s, pH) / M(IX.h2s);
      const pyrite = p.burns.find(r => r.pool === w && r.key === 'fe2+h2s>h2+h2o+pyrite');
      w.c[IX.fe2] = 0.99 * saturation / M(IX.fe2);
      assert.equal(Math.abs(pyrite.pace(IX.fe2)),0);
      w.c[IX.fe2] = 1.01 * saturation / M(IX.fe2);
      assert.ok(pyrite.pace(IX.fe2) < 0);
    }
  `);
});

test('geology mods can still omit bisulfide speciation', t => {
  fixture(t,{molecules:{h2s:{pKa:null}}},`
    import { ions } from './js/processes.js';
    p.begin('archean');
    assert.equal(ions(IX.h2s,7.5),1);
    p.sea.c[IX.fe2] = p.sea.c[IX.h2s] = 0.001;
    assert.ok(p.burns.find(r => r.id === 'pyrite').pace(IX.fe2) < 0);
  `);
});

test('one mod updates shared molecule data before cellular and planetary chemistry initialise', t => {
  fixture(t,{molecules:{fe2:{col:'#abcdef'},pyrite:{name:'Iron disulfide'}}},`
    import { CHEM, formula } from './js/chem.js';
    import { chem } from './js/geology.js';
    assert.equal(chem[IX.fe2],CHEM[IX.fe2]);
    assert.equal(CHEM[IX.fe2].col,'#abcdef');
    const r = p.burns.find(r => r.key === 'fe2+h2s>h2+h2o+pyrite');
    assert.equal(r.rx.chem,chem);
    assert.match(formula(r.rx,true),/title="Iron disulfide"/);
  `);
});

test('a mod can add finite stocks, overlapping sources and local reactions', t => {
  fixture(t,{
    reservoirs:{crust:{stocks:{reserve:{element:'H',modernMol:1e12,earlyMol:1e12}}}},
    processes:{
      extra:{compound:'h2',from:'crust.reserve',to:'site',sites:['@vents'],rate:{type:'flux',molYear:1e12}},
      local:{sites:['mud'],reaction:'h2+o2>h2o',basis:'h2',rate:{type:'firstOrder',perStep:'0.01 * o2'}},
    },
  },`
    const reaction = p.burns.find(r => r.key === 'h2+o2>h2o' && r.pool === p.water.mud);
    const q = reaction.pool.c;
    q[IX.o2] = q[IX.h2] = 0.1;
    const v = reaction.rate(q);
    q[IX.o2] *= 2;
    assert.ok(v > 0);
    assert.equal(reaction.rate(q), 2*v);
    p.updateSources(0.5);
    const draws = p.flows.filter(t => t.id === 'extra');
    assert.equal(draws.length,2);
    for (const t of draws) t.run(0.5);
    p.inventory.settle();
    assert.ok(p.crustMol.reserve >= 0 && p.crustMol.reserve < 1);
    assert.equal(p.save().crustMol.reserve,p.crustMol.reserve);
  `);
});

test('the destination determines which fluxes escape and which credit stocks', t => {
  fixture(t,{reservoirs:{crust:{stocks:{hydrogen:{element:'H',modernMol:1e12,earlyMol:0}}}},processes:{
    hydrogenEscape: { to:'crust.hydrogen', rate:{lifetimeYears:10} },
    loss: { from:'air', to:'space', compound:'ch4', rate:{type:'firstOrder', lifetimeYears:50} },
  }},`
    const loss = p.escapes.find(t => t.id === 'loss');
    assert.equal(loss.b,p.space);
    p.air.c[IX.ch4] = 0.25;
    assert.equal(loss.pace(IX.ch4),-5000);
    const sink = p.flows.find(t => t.id === 'hydrogen escaping');
    assert.equal(sink.b,p.crust);
    assert.ok(!p.escapes.includes(sink));
    p.air.c[IX.h2] = 0.25;
    assert.ok(Math.abs(sink.pace(IX.h2) + 25000) < 1e-10);
    const before = p.crustMol.hydrogen;
    sink.run(1e-7);
    p.inventory.settle();
    assert.ok(p.crustMol.hydrogen > before);
  `);
});

test('removing or replacing processes changes the solver, including buffered carbon', t => {
  fixture(t,{molecules:{hematite:{name:'Hematite',formula:'Fe2O3'}},processes:{
    upwelling:null, rain:null, pyrite:null, carbonWeathering:null, photoIron:null,
    volcanicCarbon:null, basaltWeathering:null, landWeathering:null,
    extraCarbon:{from:'mantle',to:'air',compound:'co2',rate:{type:'climateFlux',molYear:'2 * referenceCarbon'}},
    gypsum:{rate:{lifetimeYears:10}},
    extraMineral:{route:{hematite:'crust.ferric'},sites:['mud'],reaction:'fe3>h2o+hematite',basis:'hematite',
      rate:{type:'extent',perStep:'fe3 * 0.001'}},
  }},`
    assert.equal(p.flows.some(t => /and the lower sunlit ocean|'s rain$|^pyrite$/.test(t.id)),false);
    assert.equal(p.burns.some(r => r.key === "fe2+h2s>h2+h2o+pyrite"),false);
    const stocks = p.weathering.map(t => t.stock);
    assert.ok(!stocks.includes('organic') && stocks.includes('pyrite') && stocks.includes('ferrous'));
    assert.equal(p.burns.some(r => r.key === 'fe2+h2o>fe3+h2'),false);
    import { definitions, geology } from './js/geology.js';
    const configured = definitions.filter(d => d.type === 'climateFlux').map(d => d.name || d.id);
    import { System } from './js/bulk.js';
    const climate = p.bulk.procs.filter(t => t.annual);
    assert.deepEqual(climate.map(t => t.id).sort(), configured.sort());
    assert.equal(climate.find(t => t.id === 'extraCarbon').annual(), 2 * geology.constants.referenceCarbon);
    const before = p.air.c[IX.co2];
    new System([], [p.air], climate).step(0.1);
    p.carbon();
    assert.ok(p.air.c[IX.co2] > before);
    p.sea.c[IX.so4] = 0.01;
    assert.ok(Math.abs(p.burns.find(t => t.id === 'gypsum precipitation').pace(IX.so4) + 1000) < 1e-9);
    const custom = p.burns.filter(t => t.id?.endsWith('extraMineral'));
    assert.equal(custom.length,1);
    assert.equal(custom[0].pool,p.water.mud);
    p.water.mud.c[IX.fe3] = 1;
    assert.equal(custom[0].pace(IX.fe3),-0.002);
  `);
});

test('removing organicBurial stops all organic deposits, including after extinction', t => {
  fixture(t,{processes:{organicBurial:null}},`
    p.begin('hadean');
    const pool = p.water.open;
    const mass = new Float64Array(pool.c.length);
    mass[IX.glc] = 1;
    pool.c[IX.glc] = 0;
    p.lose({home:{k:'open'}, mass, pop:1});
    assert.ok(pool.c[IX.glc] > 0);
    p.sea.c[IX.glc] = 0.01;
    p.step(0.5);
    assert.ok(!p.bulk.skipped);
    assert.equal(p.crustMol.organic, 0);
  `);
});

test('the opening worker waits for the mod and receives the selected geology', () => {
  runMod(new URL('../', import.meta.url), 'constant-mantle', `
    const { prepareOpening, discardOpening } = await import('./js/opening.js');
    let worker;
    globalThis.Worker = class {
      constructor(url) { worker = this; this.url = url; }
      postMessage(data) { this.request = data; }
      terminate() {}
    };
    prepareOpening({ seed:'hadean-01', start:'fermenter' });
    assert.equal(worker.url.searchParams.get('geology'), 'constant-mantle');
    assert.equal(worker.request, undefined);
    worker.onmessage({ data: { ready:true } });
    assert.equal(worker.request.seed, 'hadean-01');
    discardOpening();
    assert.equal(p.matchesOpening({ seed:p.world.seed, modName:'' }), false);
  `);
});

test('the vivianite solver hint follows the selected sites and rate law', t => {
  fixture(t, { processes: { vivianite: { sites: ['mud'] } } }, `
    assert.deepEqual(p.predictions.map(item => item.pool.id), ['mud']);
  `);
  for (const vivianite of [null, {rate:{perStep:'0'}}, {predict:null}]) {
    fixture(t, { processes: { vivianite } }, `
      assert.equal(p.predictions.length, 0);
      assert.equal(p.bulk.predict, undefined);
    `);
  }
});

test('metamorphic degassing uses finite kerogen and credits both atmospheric gases', () => {
  runMod(new URL('../',import.meta.url), 'metamorphism', `
    import { System } from './js/bulk.js';
    import { HOLDS, formula } from './js/chem.js';
    import { globalMol } from './js/processes.js';
    p.begin('hadean');
    const r = p.burns.find(r => r.key === 'organic>ch4+co2');
    assert.equal(formula(r.rx),'Kerogen → CH₄ + CO₂');
    assert.equal(r.rate(p.air.c),0);
    p.crustMol.organic = 1.25e21;
    p.updateSources(0.5);
    const initial = r.rate(p.air.c);
    p.k.sea = 0.5;
    p.updateSources(0.5);
    assert.equal(r.rate(p.air.c),initial / 2);
    const rock = p.crustMol.organic;
    const system = new System([], [p.air], [r]);
    system.step(0.5);
    p.inventory.settle();
    assert.ok(!system.skipped);
    const used = rock - p.crustMol.organic;
    assert.ok(Math.abs(used / 2.5e17 - 1) < 1e-10);
    for (const i of [IX.ch4,IX.co2]) {
      const delta = (p.air.amount(i) - p.air.amount(i, p.air.c0[i])) * HOLDS[i] * globalMol;
      assert.ok(Math.abs(delta / used - 0.5) < 1e-9);
    }
  `);
});

test('competing reactions share finite inputs and stop at the first full destination', t => {
  const process = { sites:['sea'],reaction:'h2o+o2+pyrite>fe3+so4',
    route:{pyrite:'ore.pyrite',h2o:'ore.water',o2:'ore.oxygen',fe3:'bed.rust',so4:'bed.sulfur'},
    rate:{type:'flux',molYear:1e12} };
  fixture(t,{reservoirs:{
    ore:{type:'inventory',stocks:{
      pyrite:{molecule:'pyrite',initialMol:8e15},water:{molecule:'h2o',initialMol:28e15},
      oxygen:{molecule:'o2',initialMol:15e15}}},
    bed:{type:'inventory',stocks:{rust:{element:'Fe',initialMol:0},sulfur:{element:'S',initialMol:0,capacityMol:4e15}}},
  },processes:{first:process,second:process}},`
    import { System } from './js/bulk.js';
    import { globalMol } from './js/processes.js';
    const reactions = p.burns.filter(r => ['first','second'].includes(r.id));
    const { ore,bed } = p.inventory.mol, before = p.waterMol;
    const system = new System([], [p.sea], reactions);
    const close = (a,b) => assert.ok(Math.abs(a-b) < 100,a+' vs '+b);
    p.updateSources(0.5);
    system.step(0.25); system.step(0.25,true);
    p.inventory.settle(); p.accountWater();
    assert.equal(p.waterMol,before);
    assert.equal(reactions.length,2);
    for (const r of reactions) close(r.ran * globalMol,0.25e15);
    close(ore.pyrite,6e15); close(ore.oxygen,7.5e15); close(ore.water,21e15);
    close(bed.rust,2e15); close(bed.sulfur,4e15);
    p.updateSources(0.5); system.step(0.5); p.inventory.settle();
    close(ore.pyrite,6e15);
    bed.sulfur = 0;
    p.updateSources(0.5); system.step(0.5); p.inventory.settle();
    close(ore.oxygen,0); close(ore.pyrite,4e15); close(bed.rust,4e15);
    bed.sulfur = 0;
    p.updateSources(0.5); system.step(0.5); p.inventory.settle();
    close(bed.sulfur,0);
  `);
});

test('custom pools, external sources, subduction and stock balances survive saves and worker openings', t => {
  fixture(t,{reservoirs:{
    basin:{type:'pool',depth:4,pH:8,initial:{h2:0.3},oxic:{o2:0.2},capacity:{h2:2}},
    source:{type:'boundary'},
    slab:{type:'inventory',stocks:{fuel:{molecule:'organic',initialMol:1e15}}},
  },processes:{
    gas:{from:'source',to:'basin',compound:'h2',rate:{type:'flux',molYear:1e10}},
    subduct:{from:'slab.fuel',to:'crust.organic',compound:'organic',rate:{type:'flux',molYear:1e12}},
    oxidize:{sites:['basin'],reaction:'h2+o2>h2o',basis:'h2',route:{o2:'air'},
      rate:{type:'firstOrder',perStep:'o2 * pH'}},
  }},`
    const basin = p.reservoirs.basin;
    assert.equal(basin.holds(IX.h2),8);
    assert.equal(basin.c[IX.h2],0.3);
    p.air.c[IX.o2] = 0.1;
    const r = p.burns.find(r => r.id === 'oxidize');
    const rate = r.rate(basin.c);
    assert.ok(rate > 0);
    p.air.c[IX.o2] = 0.2;
    assert.equal(r.rate(basin.c),rate*2);
    p.air.c[IX.o2] = 0;
    const result = structuredClone(p.solveOpening());
    const live = new World('hadean-01','shallows').planet;
    live.opening = result;
    live.step(0.5);
    assert.ok(!live.bulk.skipped);
    assert.ok(live.inventory.mol.slab.fuel < 10);
    assert.ok(live.crustMol.organic >= 2e15 - 20); // two mol C per mol of slab fuel
    assert.ok(live.reservoirs.basin.c[IX.h2] > 0.3);
    const saved = live.save();
    const another = new World('hadean-01','shallows').planet;
    another.begin('oxic');
    assert.equal(another.reservoirs.basin.c[IX.o2],0.2);
    another.load(saved);
    assert.deepEqual(another.reservoirs.basin.c,live.reservoirs.basin.c);
    assert.deepEqual(another.inventory.mol,live.inventory.mol);
    const changed = new World('hadean-01','shallows').planet;
    changed.inventory.mol.slab.fuel = 0;
    assert.equal(changed.matchesOpening(result),false);
  `);
});

test('pressure-independent weathering cannot spend absent carbon', t => {
  fixture(t,{processes:{
    volcanicCarbon:null, basaltWeathering:null, landWeathering:{rate:{molYear:'referenceCarbon'}},
  }},`
    import { System } from './js/bulk.js';
    const weathering = p.burns.find(t => t.annual);
    assert.ok(weathering.extent(0.5) > 0);
    p.air.c[IX.co2] = 0;
    const carbon = new System([], [p.air], [weathering]);
    carbon.step(0.5);
    assert.ok(!carbon.skipped);
    assert.equal(weathering.ran, 0);
    assert.equal(p.air.c[IX.co2], 0);
  `);
});

test('a finite silicate supply limits buffered climate weathering and both solid products', t => {
  const route = {silicate:'bed.rock',calcite:'bed.chalk',silica:'bed.sand'};
  fixture(t,{reservoirs:{bed:{type:'inventory',stocks:{
    rock:{molecule:'silicate',initialMol:1e15},
    chalk:{molecule:'calcite',initialMol:0},sand:{molecule:'silica',initialMol:0},
  }}},processes:{landWeathering:{route},basaltWeathering:{route}}},`
    import { System } from './js/bulk.js';
    p.updateSources(0.5);
    const carbon = new System([], [p.air], p.bulk.procs.filter(t => t.annual));
    carbon.step(0.5);
    assert.ok(!carbon.skipped);
    p.carbon();
    p.inventory.settle();
    const bed = p.inventory.mol.bed;
    assert.ok(bed.rock < 10);
    assert.ok(Math.abs(bed.chalk - 1e15) < 10);
    assert.equal(bed.sand,bed.chalk);
  `);
});

test('kinetic stock limits use only accepted substeps and release no unearned products', t => {
  fixture(t,{reservoirs:{bed:{type:'inventory',stocks:{
    rock:{molecule:'organic',initialMol:1e16},
    gas:{molecule:'ch4',initialMol:0},carbon:{molecule:'co2',initialMol:0},
  }}},processes:{
    release:{sites:['sea'],reaction:'organic>ch4+co2',basis:'organic',
      route:{organic:'bed.rock',ch4:'bed.gas',co2:'bed.carbon'},
      rate:{type:'firstOrder',perStep:'100 * fe2'}},
  }},`
    import { System } from './js/bulk.js';
    const bed = p.inventory.mol.bed;
    p.sea.c[IX.fe2] = 1;
    p.updateSources(0.5);
    const r = p.burns.find(r => r.id === 'release');
    const system = new System([], [p.sea], [r]);
    system.step(0.001);
    system.step(0.499,true);
    assert.equal(bed.rock,1e16);
    p.inventory.settle();
    assert.ok(bed.rock < 20);
    assert.ok(Math.abs(bed.gas - 1e16) < 20);
    assert.equal(bed.gas,bed.carbon);
    p.updateSources(0.5);
    system.step(0.5);
    p.inventory.settle();
    assert.ok(Math.abs(bed.gas - 1e16) < 20);
  `);
});

test('local reactions credit a global pool by area and can route water into a separate stock', t => {
  fixture(t,{reservoirs:{
    atmosphere:{type:'pool',depth:5},
    trap:{type:'inventory',stocks:{steam:{molecule:'h2o',initialMol:0}}},
  },processes:{
    burn:{sites:['mud'],reaction:'ch4+o2>co2+h2o',basis:'ch4',route:{co2:'atmosphere',h2o:'trap.steam'},
      rate:{type:'firstOrder',perStep:1}},
  }},`
    import { System } from './js/bulk.js';
    import { HOLDS } from './js/chem.js';
    import { globalMol } from './js/processes.js';
    const r = p.burns.find(r => r.id === 'burn');
    const mud = p.water.mud, air = p.reservoirs.atmosphere;
    const system = new System([mud],[air],[r]);
    const before = p.waterMol;
    mud.c[IX.ch4] = 0.1;
    mud.c[IX.o2] = 0.5;
    p.updateSources(0.5);
    system.step(0.5);
    p.inventory.settle(); p.accountWater();
    const used = (0.1 - mud.c[IX.ch4]) * HOLDS[IX.ch4] * p.cover.mud * globalMol;
    const carbon = air.amount(IX.co2) * HOLDS[IX.co2] * globalMol;
    assert.ok(used > 0);
    assert.ok(Math.abs(carbon / used - 1) < 1e-7);
    assert.ok(Math.abs(p.inventory.mol.trap.steam / used - 2) < 1e-7);
    assert.equal(p.waterMol,before);
  `);
});

test('the same modded vent throughput drives plume exchange and synthesis', t => {
  fixture(t,{ocean:{ventKgYear:9e12,upwellingMetresYear:2}},`
    import { WATERS, VENT_FLOW } from './js/hydrology.js';
    import { globalMol, YEARS } from './js/processes.js';
    assert.equal(VENT_FLOW,9e12);
    import { HOLDS } from './js/chem.js';
    const carbon = p.flows.find(t => t.id === 'smoker volcanic CO2');
    const ocean = carbon.pace(IX.co2) * p.cover.smoker * globalMol * HOLDS[IX.co2] * YEARS(1);
    assert.ok(Math.abs(ocean / 4.5e10 - 1) < 1e-10);
    assert.equal(p.flows.find(t => t.id === 'volcanic CO2').annual(), 15e12 - 4.5e10 - 1e10);
    assert.equal(WATERS.open.exchangesPerYear,0.04);
    const water = p.water.alkaline;
    const plume = p.flows.find(t => t.a === water && t.b === p.sea);
    water.c[IX.fe2] = 0;
    p.sea.c[IX.fe2] = 1;
    assert.ok(Math.abs(plume.pace(IX.fe2) * YEARS(1) - 360) < 1e-10);
    let yieldMolYear = 0;
    for (const r of p.burns.filter(r => r.key === 'co2+h2>ch4+h2o')) {
      r.pool.c.fill(10);
      yieldMolYear += r.rate(r.pool.c) * r.area * globalMol * YEARS(1);
    }
    assert.ok(Math.abs(yieldMolYear / (VENT_FLOW * 0.0002) - 1) < 1e-10);
  `);
});

test('reducing volcanic input neither reverses outgassing nor rescales weathering', t => {
  fixture(t,{constants:{referenceCarbon:1e10}},`
    import { definitions, geology } from './js/geology.js';
    import { climateReference, MIX } from './js/climate.js';
    assert.equal(definitions.find(d => d.id === 'ventCarbon').rate.molYear, 1e10);
    assert.equal(p.flows.find(t => t.id === 'volcanic CO2').annual(), 0);
    p.air.c[IX.co2] = climateReference.pressure0 / MIX(IX.co2);
    p.climate.T.fill(climateReference.temperature0);
    p.k.exposedLand = climateReference.free0;
    const uptake = -p.burns.filter(t => t.annual).reduce((total,t) => total + t.annual(), 0);
    assert.ok(Math.abs(uptake / geology.constants.weatheringMolYear - 1) < 1e-12);
  `);
});

test('the wider-vents mod redistributes area and circulation without changing total plume flow', () => {
  runMod(new URL('../',import.meta.url),'wider-vents',`
    import { OCEAN, WATERS, VENT_FLOW } from './js/hydrology.js';
    import { YEARS } from './js/processes.js';
    let total = 0;
    for (const k of ['alkaline','smoker']) {
      assert.equal(p.cover[k],50e6 / OCEAN.area);
      assert.equal(WATERS[k].exchangesPerYear,360);
      const t = p.flows.find(t => t.a === p.water[k] && t.b === p.sea);
      p.water[k].c[IX.fe2] = 0;
      p.sea.c[IX.fe2] = 1;
      total += t.pace(IX.fe2) * YEARS(1) * t.share * OCEAN.area * OCEAN.mixedMetres;
    }
    assert.ok(Math.abs(total / (100 * VENT_FLOW / 1000) - 1) < 1e-12);
    assert.equal(p.cover.open,1 - 0.0891 - p.cover.ice - p.cover.seep - 100e6 / OCEAN.area - p.cover.thermal);
  `);
});

test('habitat connections, gas exchange, rain and inland water follow a single JSON patch', t => {
  fixture(t,{hydrology:{
    variables:{lake:'km2(3600)'},
    habitats:{
      open:{area:'1 - shelf - polar - seeps - vents - heatedMud - lake',sky:false},
      soda:{area:'lake',marine:true,exchangesPerYear:12},
      alkaline:{sky:true,exposure:0.5},
    },
  }},`
    import { OCEAN, INLAND_M3, RAIN_AREA } from './js/hydrology.js';
    import { KX, YEARS, OCEAN_MOLES } from './js/processes.js';
    const close = (a,b) => assert.ok(Math.abs(a / b - 1) < 1e-12, a+' vs '+b);
    const flow = id => p.flows.find(t => t.id === id);
    close(INLAND_M3,100e6 * OCEAN.mixedMetres);
    assert.equal(p.waterMol,OCEAN_MOLES + INLAND_M3 * 1000 / 0.01801528);
    p.water.soda.c[IX.fe2] = 0;
    p.water.lower.c[IX.fe2] = 1;
    close(flow('soda and the lower sunlit ocean').pace(IX.fe2) * p.water.soda.holds(IX.fe2) * YEARS(1),12);
    assert.equal(flow("open's rain"),undefined);
    assert.ok(flow("alkaline's rain"));
    p.water.alkaline.c[IX.o2] = p.water.open.c[IX.o2] = 1;
    p.air.c[IX.o2] = 0;
    assert.equal(flow('open and the air'),undefined);
    close(-flow('alkaline and the air').pace(IX.o2),0.5 * KX * p.climate.at.alkaline.air);
    const rain = p.flows.filter(t => t.id?.endsWith("'s rain"));
    close(rain.reduce((sum,t) => sum+t.share,0),RAIN_AREA);
    p.air.c[IX.no3] = 1;
    close(rain.reduce((sum,t) => sum+t.share*t.pace(IX.no3)*t.a.holds(IX.no3),0),p.air.depth / YEARS(5 / 365.25));
  `);
});

test('stacked scenarios share the same world and keep a distinct save identity', () => {
  runMod(new URL('../',import.meta.url),'gradual-emergence,wider-vents',`
    import { land } from './js/geology.js';
    import { OCEAN } from './js/hydrology.js';
    p.begin('hadean');
    assert.equal(land(2100),0.45);
    assert.equal(p.cover.alkaline,50e6 / OCEAN.area);
    const saved = p.save();
    assert.equal(saved.modName,'gradual-emergence,wider-vents');
    p.load(saved);
    assert.throws(() => p.load({...saved,modName:'wider-vents'}), /different geology/);
  `);
});

test('a shared kinetic term changes every user and carries trial pool dependencies through aliases', t => {
  fixture(t,{
    kinetics:{ventHydrogen:'exposureToAir',exposureToAir:'airOxygen * no3'},
    processes:{ferrousWeathering:{rate:{fraction:'x / (1 + x)'}}}
  },`
    import { ABIOTIC } from './js/processes.js';
    p.begin('oxic');
    const vents = p.burns.filter(r => Object.hasOwn(ABIOTIC,r.key));
    assert.ok(new Set(vents.map(r => r.key)).size > 1);
    p.air.c[IX.o2] = 0.15;
    const iron = p.weathering.find(w => w.id === 'ferrousWeathering').reaction;
    assert.equal(iron.rate(p.air.c),Math.min(iron.maximum(),iron.limit) / 2);
    for (const r of vents) {
      assert.ok(r.reads.includes(p.air) && r.dependsOn.includes(IX.o2) && r.dependsOn.includes(IX.no3));
      const c = r.pool.c.slice();
      c[IX.no3] = 1;
      const first = r.rate(c);
      assert.ok(first > 0);
      c[IX.no3] = 2;
      assert.equal(r.rate(c),first * 2);
      p.air.c[IX.o2] = 0;
      assert.equal(r.rate(c),0);
      p.air.c[IX.o2] = 0.15;
    }
  `);
});

test('climate, life and viral encounters use one patched set of inputs', t => {
  fixture(t,{
    climate:{initialCO2:{hadean:0.12},greenhouse:{nitrous:null},habitats:{open:{heat:0}}},
    ecology:{biologyMultiplier:0.2,copySeconds:60,doublingHours:24,phageHalfLife:100,phageLoss:'1 + silt',phageDispersal:0.25}
  },`
    import { ecology } from './js/geology.js';
    import { MIN_COPY_SECONDS } from './js/cell.js';
    import { decay, PATCHY } from './js/virus.js';
    p.begin('hadean');
    const c = p.climate;
    assert.equal(c.gases.co2,0.12);
    const air = c.gases;
    c.settle(0,air);
    const tm = c.Tm;
    c.settle(0,{ ...air, n2o:0.01 });
    assert.ok(Math.abs(c.Tm - tm) < 0.01);
    c.settle(0,{ ...air, co2:2*air.co2 });
    assert.ok(c.Tm > tm);
    assert.equal(c.at.open.dT,0);
    assert.equal(MIN_COPY_SECONDS,60);
    assert.equal(ecology.secondsPerTick * MIN_COPY_SECONDS,24*3600);
    assert.equal(ecology.ticksPerYear,365.25*60);
    assert.equal(p.turnover,1e6 * ecology.ticksPerYear);
    assert.ok(Math.abs(p.biologyMultiplier - 0.2) < 1e-14);
    const { globalMol } = await import('./js/processes.js');
    const { geology } = await import('./js/geology.js');
    const density = p.stock * globalMol / (geology.ocean.mixedMetres * geology.ocean.area);
    assert.ok(Math.abs(density - 0.2 * ecology.bodyUnitMol / ecology.squareM3) < 1e-18);
    assert.equal(PATCHY,0.25);
    assert.equal(decay({T:20,Tw:1,pH:7,pHw:1},20,7,1,1),2*Math.LN2/100);
  `);
});

test('the air reservoir sets the starting climate too, and any gas in the air can warm it', t => {
  fixture(t,{
    climate:{greenhouse:{ammonia:'5 * sqrt(nh3 / (nh3 + 1e-5))'}},
    reservoirs:{air:{archean:{ch4:0.0007,nh3:0.0001}}},
  },`
    const { geology, climateModel } = await import('./js/geology.js');
    const { shares } = await import('./js/climate.js');
    const c = p.climate;
    assert.equal(c.era,'archean');
    assert.equal(p.air.c[IX.ch4],0.0007);
    assert.equal(p.air.c[IX.nh3],0.0001);
    assert.deepEqual(c.gases,shares(p.air.c));
    assert.ok(climateModel.warming(c.gases) > climateModel.warming({ ...c.gases, nh3:0 }) + 1);
    // The CO₂ search allowed for both, so the planet starts where the mod says
    // and settling again with the same air keeps that climate.
    assert.ok(Math.abs(c.Tm - geology.climate.startK) < 0.1);
    const T = c.T.slice();
    c.settle(p.t,shares(p.air.c));
    assert.ok(c.T.every((v,i) => Math.abs(v - T[i]) < 1e-3));
  `);
});

test('gases the starting water supplies are part of the starting climate', t => {
  fixture(t,{ climate:{greenhouse:{hydrogen:'2000 * h2'}} },`
    const { geology } = await import('./js/geology.js');
    const { Climate, shares } = await import('./js/climate.js');
    const c = p.climate;
    assert.ok(c.gases.h2 > 1e-4);
    assert.ok(Math.abs(c.Tm - geology.climate.startK) < 0.1);
    // Without the water's hydrogen the same start needs more CO₂
    assert.ok(new Climate('archean').gases.co2 > 1.05 * c.gases.co2);
    // The deep water equilibrated with that air in the climate it started in
    assert.ok(Math.abs(p.sea.c[IX.h2] / (p.even(IX.h2) * p.air.c[IX.h2]) - 1) < 1e-12);
    const T = c.T.slice();
    c.settle(p.t,shares(p.air.c));
    assert.ok(c.T.every((v,i) => Math.abs(v - T[i]) < 1e-3));
  `);
});

test('habitat reference water, plume chemistry and sky expressions reach the live engine', t => {
  fixture(t,{
    habitats:{smoker:{T:67,vent:{p:1,enrichment:{fe2:0.4}}},spring:{early:{n2:0.39}}},
    reservoirs:{sea:{initialFrom:'spring'}},
    photochemistry:{uv:'incidentUV * 0.5',oxygenAvailability:'freeOxygen'},
    climate:{acidityShift:'ratio * 0'},
  },`
    const { BIOME } = await import('./js/habitats.js');
    const { Rng } = await import('./js/util.js');
    const { photochemistry, TODAY } = await import('./js/processes.js');
    const { vents } = p.land.rocks(BIOME.smoker,Rng('plume'),0,0);
    assert.equal(BIOME.smoker.T,67);
    assert.equal(new Map(vents[0].enrichment).get(IX.fe2),0.4);
    assert.ok(Math.abs(p.sea.c[IX.n2]-0.39)<1e-12);
    const sky = photochemistry(TODAY,0.8);
    assert.equal(sky.uv,0.4);
    assert.equal(sky.oxygenAvailability,sky.o2/TODAY);
    assert.equal(p.climate.dpH,0);
  `);
});

test('a mod can seed different plankton and attached producers without removing other candidates', t => {
  fixture(t, { ecology: { sunlitFounders: {
    oxic: { producers: 1, plankton: 3, others: 2 },
    archean: { producers: 2, plankton: 1, others: 0 }
  } } }, `
    const w = p.world;
    for (const [era, open, mud] of [['oxic', 5, 3], ['archean', 1, 2]]) {
      p.begin(era);
      w.rewater();
      assert.equal(w.settlers('open', p.near.open).list.length, open);
      assert.equal(w.settlers('mud', p.near.mud).list.length, mud);
      assert.equal(p.t, 0);
    }
  `);
});
