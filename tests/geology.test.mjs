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
  assert.throws(() => p.load({ ...save, geologyId:'different' }), /different geology/);
  delete save.geologyId;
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
    {ocean:{mixedMetres:-1}}, {history:{land:'elapsed'}}, {unknown:0},
    {stocks:{ferrous:null}}, {sources:{hydrogen:{sites:['@vents','smoker']}}},
    {sources:{methane:{sites:['missing']}}}, {sources:{hydrogen:{stock:'missing'}}},
    {minerals:{rust:{rate:'unknown'}}}, {weathering:{carbon:{products:{'sea.xyz':2}}}},
    {reactions:{test:{sites:['mud'],reaction:'bad',perYear:'1'}}},
  ]) assert.throws(() => compile(patch(geology,change)), /geology/);
  assert.throws(() => patch(geology,JSON.parse('{"__proto__":1}')));
  assert.equal(compile(patch(geology,{sources:{hydrogen:null}})).emissions.some(s => s.id === 'hydrogen'), false);
  assert.ok(geology.sources.hydrogen);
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
    p.load(saved);
    delete saved.geologyId;
    assert.throws(() => p.load(saved), /different geology/);
  `);
});

test('a mod can add finite stocks, overlapping sources and local reactions', t => {
  const dir = mkdtempSync(join(tmpdir(),'geology-test-'));
  t.after(() => rmSync(dir, {recursive:true,force:true}));
  for (const name of ['js','data']) cpSync(new URL('../' + name,import.meta.url), join(dir,name), {recursive:true});
  mkdirSync(join(dir,'mods'));
  writeFileSync(join(dir,'mods/custom.json'), JSON.stringify({
    stocks:{reserve:{modernMol:1e12,earlyMol:1e12}},
    sources:{extra:{compound:'h2',stock:'reserve',from:'crust',sites:['@vents'],molYear:1e12}},
    reactions:{local:{sites:['mud'],reaction:'h2+o2>h2o',perYear:'0.01 * o2'}},
  }));
  runMod(dir,'custom',`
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
