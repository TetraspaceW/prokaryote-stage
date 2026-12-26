import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile, geology, land, luminosity, patch } from '../js/geology.js';
import { expression } from '../js/expression.js';
import { World } from '../js/world.js';
import { IX } from '../js/chem.js';

test('default forcings and source factors reproduce the original curves exactly', () => {
  for (const t of [4200,2800,2500,2444,2400,2356,2200,1700]) {
    assert.equal(land(t), 0.2 + 0.5 / (1 + Math.exp((t - 2400) / 20)));
    assert.equal(luminosity(t), 1 / (1 + 0.4 * t / 4570));
  }
  const p = new World('hadean-01','shallows').planet;
  assert.equal(p.flows.length, 132);
  assert.equal(p.burns.length, 53);
  const rock = k => p.flows.find(t => t.id === k + "'s rock");
  const h = rock('alkaline').pace(IX.h2), spring = rock('spring').pace(IX.h2);
  assert.ok(h > 0 && spring > 0);
  p.k.crust = 0.5;
  p.k.sea = 0.25;
  p.updateSources(0.5);
  assert.equal(rock('alkaline').pace(IX.h2), h / 8);
  assert.equal(rock('spring').pace(IX.h2), spring / 2);
  assert.equal(rock('smoker').pace(IX.fe2), 0);
  const save = p.save();
  assert.ok(!('modName' in save));
  assert.throws(() => p.load({ ...save, modName:'different' }), /different geology/);
  p.load(save);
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
    {ocean:{mixedMetres:-1}}, {history:{land:'elapsed'}}, {unknown:0},
    {stocks:{ferrous:null}}, {processes:{hydrogen:{sites:['@vents','smoker']}}},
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

test('a mod can add finite stocks, overlapping sources and local reactions', t => {
  fixture(t,{
    stocks:{reserve:{modernMol:1e12,earlyMol:1e12}},
    processes:{
      extra:{compound:'h2',stock:'reserve',from:'crust',to:'site',sites:['@vents'],rate:{type:'flux',molYear:1e12}},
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
    const draws = p.deposits.filter(d => d.stock === 'reserve');
    assert.equal(draws.length,2);
    for (const d of draws) d.transfer.run(0.5);
    p.accountCrust();
    assert.ok(p.crustMol.reserve >= 0 && p.crustMol.reserve < 1);
    assert.equal(p.save().crustMol.reserve,p.crustMol.reserve);
  `);
});

test('a route, rather than a process ID, controls escape and reservoir accounting', t => {
  fixture(t,{processes:{
    hydrogenEscape: { to:'crust', stock:'ferrous', rate:{lifetimeYears:10} },
    loss: { from:'air', to:'space', compound:'ch4', rate:{type:'firstOrder', lifetimeYears:50} },
  }},`
    assert.equal(p.escapes.length,1);
    const [loss] = p.escapes;
    assert.equal(loss.id,'loss');
    assert.equal(loss.b,p.space);
    p.air.c[IX.ch4] = 0.25;
    assert.equal(loss.pace(IX.ch4),-5000);
    const sink = p.deposits.find(d => d.transfer.id === 'hydrogen escaping').transfer;
    assert.equal(sink.b,p.crust);
    p.air.c[IX.h2] = 0.25;
    assert.ok(Math.abs(sink.pace(IX.h2) + 25000) < 1e-10);
    const before = p.crustMol.ferrous;
    sink.run(1e-7);
    p.accountCrust();
    assert.ok(p.crustMol.ferrous > before);
  `);
});

test('removing or replacing processes changes the solver, including buffered carbon', t => {
  fixture(t,{processes:{
    upwelling:null, rain:null, pyrite:null, carbonWeathering:null, photoIron:null,
    volcanicCarbon:null, basaltWeathering:null, landWeathering:null,
    extraCarbon:{from:'mantle',to:'air',compound:'co2',rate:{type:'climateFlux',molYear:'2 * referenceCarbon'}},
    gypsum:{rate:{lifetimeYears:10}},
    extraMineral:{from:'site',to:'crust',stock:'ferric',sites:['mud'],terms:{fe3:-1},basis:'fe3',
      rate:{type:'extent',perStep:'fe3 * 0.001'}},
  }},`
    assert.equal(p.flows.some(t => /and the sea|rain|^pyrite$/.test(t.id)),false);
    assert.equal(p.weathering.length,2);
    assert.equal(p.burns.some(r => r.key === 'fe2+h2o>fe3+h2'),false);
    assert.equal(p.carbonFlows.length,1);
    assert.equal(p.carbonFlows[0].annual(),3e13);
    const before = p.air.c[IX.co2];
    p.carbon(0.1);
    assert.ok(p.air.c[IX.co2] > before);
    p.sea.c[IX.so4] = 0.01;
    assert.ok(Math.abs(p.flows.find(t => t.id === 'the sea floor').pace(IX.so4) + 1000) < 1e-9);
    const custom = p.flows.filter(t => t.id?.endsWith('extraMineral'));
    assert.equal(custom.length,1);
    assert.equal(custom[0].a,p.water.mud);
    p.water.mud.c[IX.fe3] = 1;
    assert.equal(custom[0].pace(IX.fe3),-0.001);
  `);
});

test('removing organicBurial stops all organic deposits, including after extinction', t => {
  fixture(t,{processes:{organicBurial:null}},`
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
    p.prepareStep(0.5);
    assert.equal(p.useOpening({ seed:p.world.seed, modName:'' }), false);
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
