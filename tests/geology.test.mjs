import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, geology, land, luminosity, patch } from '../js/geology.js';
import { expression } from '../js/expression.js';
import { World } from '../js/world.js';
import { IX, CHEM, RX, NF, formula } from '../js/chem.js';
import { Reaction } from '../js/bulk.js';

test('default forcings and source factors reproduce the original curves exactly', () => {
  for (const t of [4200,2800,2500,2444,2400,2356,2200,1700]) {
    assert.equal(land(t), 0.2 + 0.5 / (1 + Math.exp((t - 2400) / 20)));
    assert.equal(luminosity(t), 1 / (1 + 0.4 * t / 4570));
  }
  const p = new World('hadean-01','shallows').planet;
  p.begin('hadean');
  assert.equal(p.flows.length, 77);
  assert.equal(p.burns.length, 112);
  const rock = k => p.flows.find(t => t.id === k + "'s rock");
  const h = rock('alkaline').pace(IX.h2), sulfide = rock('mat').pace(IX.h2s);
  assert.ok(h > 0 && sulfide > 0);
  assert.equal(rock('spring').pace(IX.h2), 0);
  p.k.crust = 0.5;
  p.k.sea = 0.25;
  p.updateSources(0.5);
  assert.equal(rock('alkaline').pace(IX.h2), h / 8);
  assert.equal(rock('mat').pace(IX.h2s), sulfide / 2);
  assert.equal(rock('smoker').pace(IX.fe2), 0);
  const save = p.save();
  assert.ok(!('modName' in save));
  assert.throws(() => p.load({ ...save, modName:'different' }), /different geology/);
  p.load(save);
});

test('cell and geological chemistry share one formula catalogue with stable cell slots', () => {
  const read = name => JSON.parse(readFileSync(new URL('../data/' + name,import.meta.url),'utf8'));
  assert.ok(!('molecules' in read('geology.json')));
  const { molecules } = read('molecules.json');
  const { chem, reactions } = compile(geology);
  assert.deepEqual(new Set(chem.map(c => c.id)),new Set(Object.keys(molecules)));
  assert.equal(chem.length,Object.keys(molecules).length);
  for (const c of CHEM) assert.equal(chem[IX[c.id]],c);
  assert.deepEqual(CHEM.map(c => c.id), [
    'co2','o2','nh3','glc','aa','ace','ch4','h2s','so4','n2','no3','h2','fa','pho','nuc','fe2','fe3','n2o','no2','h2o',
  ]);
  assert.equal(IX.h2o,NF);
  const reversed = Object.fromEntries(Object.entries(molecules).reverse());
  assert.deepEqual(compile({...geology,molecules:reversed}).chem.slice(0,NF+1),CHEM);
  assert.deepEqual(CHEM[IX.fe2].a,{Fe:1,O:2,H:2});
  assert.deepEqual(chem.find(c => c.id === 'vivianite').a,{Fe:3,P:2,O:16,H:16});
  assert.equal(CHEM[IX.aa].name,'Amino acids');
  assert.equal(CHEM[IX.aa].as,'alanine');
  const oxidation = reactions[geology.processes.carbonWeathering.reaction];
  assert.match(formula(oxidation,true), /title="Kerogen">CH₂O/);
});

test('invalid molecule definitions fail before reactions run', () => {
  for (const molecules of [
    {co2:{slot:1}}, {h2o:null}, {co2:{sol:[-1,2]}}, {n2:{col:'red'}}, {n2:{col:[50,0]}}, {n2:{col:[101,0,0]}},
    {ace:{E:0}}, {aa:{formula:'CaO'}}, {nuc:{a:{C:99}}}, {organic:{name:'<b>bad</b>'}},
  ]) assert.throws(() => compile(patch(geology,{molecules})),/Invalid geology: molecule/);
});

test('geological equations conserve each element and keep rocks out of the cell catalogue', () => {
  const { chem, reactions } = compile(geology);
  assert.deepEqual(chem.slice(0,CHEM.length),CHEM);
  for (const c of chem.slice(CHEM.length)) assert.equal(IX[c.id],undefined);
  for (const rx of Object.values(reactions)) {
    const atoms = side => {
      const totals = {};
      for (const [i,n] of side) for (const [e,a] of Object.entries(chem[i].a))
        totals[e] = (totals[e] || 0) + a * n;
      return totals;
    };
    assert.deepEqual(atoms(rx.re),atoms(rx.pr),rx.key);
    assert.ok([...rx.reL,...rx.prL].every(([i]) => i < NF));
    if (rx.abiotic) assert.equal(RX[rx.key],undefined);
    else assert.equal(RX[rx.key],rx);
  }
  const equation = id => formula(reactions[geology.processes[id].reaction]);
  assert.equal(equation('pyriteWeathering'),'14 H₂O + 15 O₂ + 4 FeS₂ → 4 Fe(OH)₃ + 8 H₂SO₄');
  assert.equal(equation('vivianite'),'3 Fe(OH)₂ + 2 H₂O + 2 H₃PO₄ → Fe₃(PO₄)₂·8H₂O');
  assert.equal(equation('gypsum'),'Ca(OH)₂ + H₂SO₄ → CaSO₄·2H₂O');
  assert.equal(equation('sulfate'),'CaSO₄·2H₂O → Ca(OH)₂ + H₂SO₄');
  assert.equal(equation('apatite'),'5 Ca(OH)₂ + 3 H₃PO₄ → Ca₅(PO₄)₃OH + 9 H₂O');
  assert.equal(equation('landWeathering'),'CO₂ + CaSiO₃ → CaCO₃ + SiO₂');
});

test('weathering and precipitation use Reaction, including the buffered carbon step', () => {
  const p = new World('hadean-01','shallows').planet;
  const all = [...p.bulk.procs,...p.carbonFlows];
  for (const d of Object.values(geology.processes).filter(d => d.reaction)) {
    assert.ok(all.some(r => r instanceof Reaction && r.key === d.reaction),d.reaction);
  }
  const pyrite = p.burns.find(r => r.key === geology.processes.pyriteWeathering.reaction);
  const i = pyrite.rx.chem.findIndex(c => c.id === 'pyrite');
  assert.equal(pyrite.of(IX.fe3),-pyrite.of(i));
  assert.equal(pyrite.of(IX.so4),-2 * pyrite.of(i));
  assert.equal(pyrite.water,-14);
  assert.equal(p.carbonFlows.filter(r => r instanceof Reaction).length,2);
});

test('mods cannot override a balance, route an absent product or mint iron from a transfer', () => {
  const weather = change => ({processes:{pyriteWeathering:change}});
  for (const bad of [
    weather({rate:{halfSaturation:0}}), weather({rate:{halfSaturation:-1}}),
    weather({rate:{halfSaturation:null}}), weather({rate:{order:0.5}}),
    weather({terms:{'sea.fe3':99}}), weather({water:99}),
    weather({reaction:'h2o+o2+pyrite>99fe3+so4'}), weather({reaction:'o2+pyrite>fe3+so4'}),
    weather({reaction:'h2o+o2+pyrite>fe3+fe3+so4'}), weather({reaction:'h2o+o2+pyrite>fe2+fe3+so4'}),
    weather({reaction:'h2o+o2+pyrite+so4>fe3'}), weather({route:{h2:'air'}}),
    weather({basis:'feo'}), weather({route:{pyrite:'crust.organic'}}),
    {processes:{hydrogenEscape:{to:'crust.ferrous'}}},
    {processes:{siderite:{route:{siderite:'crust.pyrite'}}}},
    {processes:{hydrogenEscape:{compound:'h2o'}}},
    {molecules:{h2o:{name:'Duplicate water',formula:'H2O'}}},
    {molecules:{fe3:{name:'Fake iron',formula:'Fe99'}}},
    ...['Fe0','Fe(OH','Fe3(PO4)2·0H2O','Fe2+','Fe1.5','Fe9007199254740992'].map(formula =>
      ({molecules:{bad:{name:'Invalid',formula}}})),
  ]) assert.throws(() => compile(patch(geology,bad)), /Invalid geology/);
});

test('a constant rate factor still reads the current trial concentrations', () => {
  const k = Object.assign(() => 3, { constant: 3 });
  const rate = expression('sqrt(k^2) * max(0, x - k)', name => name === 'k' ? k : q => q[name]);
  const q = { x: 4 };
  assert.equal(rate(q), 3);
  q.x = 2;
  assert.equal(rate(q), 0);
  q.x = 5;
  assert.equal(rate(q), 6);
});

test('expressions have arithmetic precedence and only expose declared inputs', () => {
  assert.equal(expression('min(8, 2^3) - 2*3 + max(-1, sqrt(x))', ['x'])({x:9}), 5);
  for (const text of ['x.y','eval(1)','1 +','1 2','constructor','exp(x, 0)','unknown'])
    assert.throws(() => expression(text, ['x']));
  assert.throws(() => expression('1/0', [])({}), /Non-finite/);
});

test('invalid mod references and conflicting sites fail before simulation', () => {
  for (const change of [
    {processes:{vivianite:{predict:"unknown"}}},
    {ocean:{mixedMetres:-1}}, {ocean:{sulfateStart:-1}}, {constants:{mineralReferenceFe2:0}},
    {history:{crustFraction:{archean:1.2}}}, {history:{crustFraction:{oxic:-1}}},
    {reservoirs:{sea:{archean:{o2:-1}}}}, {reservoirs:{sea:{archean:{unknown:1}}}},
    {reservoirs:{crust:{stocks:{organic:{oxicMol:-1}}}}},
    {reservoirs:{water:{stocks:{h2o:{archeanMol:'bad'}}}}},
    {history:{land:'elapsed'}}, {unknown:0},
    {reservoirs:{crust:{stocks:{ferrous:null}}}}, {processes:{hydrogen:{sites:['@vents','smoker']}}},
    {processes:{methane:{sites:['missing']}}}, {processes:{hydrogen:{stock:'missing'}}},
    {processes:{rust:{rate:{type:'unknown'}}}}, {processes:{carbonWeathering:{terms:{'sea.xyz':2}}}},
    {processes:{aqueousIron:{reaction:'bad'}}}, {processes:{hydrogenEscape:{to:'vacuum'}}},
    {processes:{hydrogenEscape:{rate:{lifetimeYears:-1}}}}, {processes:{apatite:{rate:{perStep:'misspelled'}}}},
    {processes:{gasExchange:{rate:{overrides:{o2:{equilibrium:'carbonate',perStep:'1'}}}}}},
    {processes:{landWeathering:{rate:{molYear:'anything()'}}}}, {processes:{population:null}},
  ]) assert.throws(() => compile(patch(geology,change)), /geology/);
  assert.throws(() => patch(geology,JSON.parse('{"__proto__":1}')));
  assert.equal(compile(patch(geology,{processes:{hydrogen:null}})).definitions.some(s => s.id === 'hydrogen'), false);
  assert.ok(geology.processes.hydrogen);
});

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
    p.k.crust = 0;
    p.k.sea = 0.5;
    p.updateSources(0.5);
    assert.equal(t.pace(IX.h2), start / 2);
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

test('each shared rate has one valid balanced reaction per substrate', () => {
  const d = geology.processes.sedimentarySulfateReduction;
  const variants = compile(geology).definitions.filter(p => p.id.startsWith('sedimentarySulfateReduction.'));
  assert.deepEqual(variants.map(v => v.basis).sort(), [...geology.processes.organicBurial.compounds].sort());
  for (const v of variants) {
    assert.equal(v.rx.key, d.reactions[v.basis]);
    assert.ok(v.basisTerm.n < 0);
  }
  for (const invalid of [{reactions:{}}, {basis:'ace'}, {reaction:d.reactions.ace},
    {reactions:{glc:d.reactions.ace}}, {reactions:{bad:d.reactions.glc}}, {rate:{type:'extent',perStep:1}}]) {
    const processes = {...geology.processes, sedimentarySulfateReduction:{...d,...invalid}};
    assert.throws(() => compile({...geology,processes}), /Invalid geology/);
  }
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

test('a route, rather than a process ID, controls escape and reservoir accounting', t => {
  fixture(t,{reservoirs:{crust:{stocks:{hydrogen:{element:'H',modernMol:1e12,earlyMol:0}}}},processes:{
    hydrogenEscape: { to:'crust.hydrogen', rate:{lifetimeYears:10} },
    loss: { from:'air', to:'space', compound:'ch4', rate:{type:'firstOrder', lifetimeYears:50} },
  }},`
    assert.equal(p.escapes.length,1);
    const [loss] = p.escapes;
    assert.equal(loss.id,'loss');
    assert.equal(loss.b,p.space);
    p.air.c[IX.ch4] = 0.25;
    assert.equal(loss.pace(IX.ch4),-5000);
    const sink = p.flows.find(t => t.id === 'hydrogen escaping');
    assert.equal(sink.b,p.crust);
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
    assert.equal(p.flows.some(t => /and the sea|rain|^pyrite$/.test(t.id)),false);
    assert.equal(p.burns.some(r => r.key === "fe2+h2s>h2+h2o+pyrite"),false);
    assert.equal(p.weathering.length,2);
    assert.equal(p.burns.some(r => r.key === 'fe2+h2o>fe3+h2'),false);
    assert.equal(p.carbonFlows.length,1);
    assert.equal(p.carbonFlows[0].annual(),3e13);
    const before = p.air.c[IX.co2];
    p.carbon(0.1);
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
    import { HOLDS } from './js/chem.js';
    import { globalMol } from './js/processes.js';
    p.begin('hadean');
    const r = p.burns.find(r => r.key === 'organic>ch4+co2');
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
      const delta = (p.air.c[i] - p.air.c0[i]) * system.H[i] * HOLDS[i] * globalMol;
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
    assert.ok(live.crustMol.organic >= 1e15 - 10);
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

test('bad endpoints, capacities and stock inputs are rejected before binding', () => {
  for (const changes of [
    {reservoirs:{pond:{type:'pool',depth:0}}},
    {reservoirs:{pond:{type:'pool',depth:2,initial:{organic:1}}}},
    {reservoirs:{crust:{stocks:{pyrite:{capacityMol:1}}}}},
    {reservoirs:{crust:{stocks:{pyrite:{element:'P'}}}}},
    {processes:{gypsum:{route:{calcium:null}}}},
    {processes:{gypsum:{route:{gypsum:'sea'}}}},
    {processes:{pyrite:{route:{pyrite:'crust.missing'}}}},
    {processes:{pyriteWeathering:{route:{h2o:'space'}}}},
    {processes:{hydrogen:{rate:{inputs:{fuel:'mantle'}}}}},
  ]) assert.throws(() => compile(patch(geology,changes)), /Invalid geology/);
});

test('a finite silicate supply limits buffered climate weathering and both solid products', t => {
  const route = {silicate:'bed.rock',calcite:'bed.chalk',silica:'bed.sand'};
  fixture(t,{reservoirs:{bed:{type:'inventory',stocks:{
    rock:{molecule:'silicate',initialMol:1e15},
    chalk:{molecule:'calcite',initialMol:0},sand:{molecule:'silica',initialMol:0},
  }}},processes:{landWeathering:{route},basaltWeathering:{route}}},`
    p.updateSources(0.5);
    p.carbon(0.5);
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
    assert.ok(Math.abs(bed.gas - 5e15) < 20);
    assert.equal(bed.gas,bed.carbon);
    p.updateSources(0.5);
    system.step(0.5);
    p.inventory.settle();
    assert.ok(Math.abs(bed.gas - 5e15) < 20);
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
    const carbon = air.c[IX.co2] * air.holds(IX.co2) * HOLDS[IX.co2] * globalMol;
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
    assert.equal(p.cover.open,1 - 0.0891 - p.cover.ice - p.cover.seep - 100e6 / OCEAN.area);
  `);
});

test('compiling a patch uses its own hydrology and resolves named expressions independently of order', () => {
  const edited = patch(geology,{hydrology:{
    variables:{shelf:'coast + coast',coast:0.05,entrainment:80},
    habitats:{mud:{sky:false},open:{exchangesPerYear:0},seep:{sky:true}},
  }});
  const { hydrology, definitions } = compile(edited);
  assert.equal(hydrology.cover.mat,0.1/3);
  assert.equal(hydrology.waters.alkaline.exchangesPerYear,576);
  assert.equal(hydrology.waters.open.exchangesPerYear,0);
  assert.ok(definitions.find(d => d.id === 'upwelling').sites.includes('open'));
  const exposed = definitions.find(d => d.id === 'rain').sites;
  assert.ok(!exposed.includes('mud') && exposed.includes('seep'));
  assert.equal(compile(geology).hydrology.cover.mat,0.0891/3);
});

test('habitat connections, gas exchange, rain and inland water follow a single JSON patch', t => {
  fixture(t,{hydrology:{
    variables:{lake:'km2(3600)'},
    habitats:{
      open:{area:'1 - shelf - polar - seeps - vents - lake',sky:false},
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
    p.sea.c[IX.fe2] = 1;
    close(flow('soda and the sea').pace(IX.fe2) * YEARS(1),12);
    assert.equal(flow("open's rain"),undefined);
    assert.ok(flow("alkaline's rain"));
    p.water.alkaline.c[IX.o2] = p.water.open.c[IX.o2] = 1;
    p.air.c[IX.o2] = 0;
    assert.equal(flow('open and the air').pace(IX.o2),0);
    close(-flow('alkaline and the air').pace(IX.o2),0.5 * KX * p.climate.at.alkaline.air);
    const rain = p.flows.filter(t => t.id?.endsWith("'s rain"));
    close(rain.reduce((sum,t) => sum+t.share,0),RAIN_AREA);
    p.air.c[IX.no3] = 1;
    close(rain.reduce((sum,t) => sum+t.share*t.pace(IX.no3),0),p.air.depth / YEARS(5 / 365.25));
  `);
});

test('hydrology rejects invalid geometry, circulation, exposure and expressions before simulation', () => {
  for (const hydrology of [
    {habitats:{open:null}}, {habitats:{bog:{area:1}}},
    {habitats:{mud:{area:0.2}}}, {habitats:{spring:{area:-1}}},
    {habitats:{soda:{exchangesPerYear:2}}}, {habitats:{ice:{sky:'true'}}},
    {habitats:{ice:{marine:1}}}, {habitats:{seep:{exposure:-1}}},
    {variables:{vents:'unknown'}}, {variables:{vents:'km2(0)'}},
    {variables:{a:'b',b:'a'}}, {variables:{pi:3}}, {variables:{tanh:1}},
    {variables:{entrainment:-1}}, {renewalYears:'1/0'},
  ]) assert.throws(() => compile(patch(geology,{hydrology})),/Invalid geology/);
});
