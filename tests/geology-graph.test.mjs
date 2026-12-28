import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { model, patch } from '../js/data.js';
import { analyse } from '../js/geology-graph.js';
import { compileModel, destination } from '../js/geology-model.js';
import { labToRGB, linearRGB } from '../js/colour.js';
import { CHEM } from '../js/molecules.js';

const graph = analyse();
const binding = (id,site,source=graph) => source.operations.find(o=>o.id===id && o.site===site);

test('SVG dots and gradient stops use portable hex colours matching the molecule palette', () => {
  for (const m of Object.values(graph.molecules)) assert.match(m.colour,/^#[0-9a-f]{6}$/i);
  for (const { id,lab } of CHEM) {
    const actual = linearRGB(graph.molecules[id].colour), expected = labToRGB(lab);
    // Rounding to an 8-bit sRGB channel costs at most 0.00446 in linear light.
    assert.ok(actual.every((v,i) => Math.abs(v-expected[i]) < 0.0045),id);
  }
});

test('the map can be built without cell chemistry, biology, world or solver modules', () => {
  const cwd = new URL('../',import.meta.url);
  const code = `
    import { registerHooks } from 'node:module';
    registerHooks({load(url,ctx,next) {
      if (['chem','biology','cell','world','planet','processes','bulk'].some(id=>url.endsWith('/'+id+'.js')))
        throw Error('Unexpected runtime dependency '+url);
      return next(url,ctx);
    }});
    import assert from 'node:assert/strict';
    const {analyse} = await import('./js/geology-graph.js');
    const mod = JSON.parse(JSON.stringify(analyse()));
    assert.ok(!mod.operations.some(o=>o.id==='hydrogen'));
    assert.equal(mod.operations.find(o=>o.id==='mantleHydrogen' && o.site==='smoker').from,'mantle');
  `;
  execFileSync(process.execPath,['--input-type=module','-e',code],{
    cwd,stdio:'inherit',env:{...process.env,GEOLOGY_MOD:'constant-mantle'},
  });
});

test('static and runtime plans agree on every material port, signed coefficient and site', async () => {
  const {plan} = await import('../js/geology.js');
  const live = plan.flatMap(batch=>batch.items.filter(item=>!item.empty));
  assert.deepEqual(graph.operations.map(o=>[o.id,o.site]),live.map(({d,site})=>[d.id,site]));
  for (const [i,{d,site}] of live.entries()) {
    const op = graph.operations[i];
    assert.ok(graph.nodes[site]);
    if (d.rx) {
      const expected = d.terms.map(t=>[t.compound,t.n,destination(t,site)]).sort();
      assert.deepEqual(op.terms.map(t=>[t.compound,t.n,t.path]).sort(),expected,d.id);
      for (const {path} of op.terms) assert.ok(graph.nodes[path.split('.')[0]],path);
    }
  }
  assert.equal(binding('aerobic.glc','sea').terms.find(t=>t.compound==='co2').path,'air');
  assert.equal(binding('aerobic.glc','open').terms.find(t=>t.compound==='co2').path,'open');
  assert.equal(binding('organicBurial','sea').channels.find(c=>c.compound==='glc').to,'crust.organic.organic');
  assert.equal(binding('organicSubduction.aa','crust').from,'crust.organic.aa');
  assert.equal(binding('hydrogen','alkaline').terms.find(t=>t.compound==='feo').retained,'Fe');
  assert.ok(binding('methaneOxidation','air').reads.includes('uv'));
  assert.ok(binding('methaneOxidation','air').kinetics.includes('gasOxidation'));
});

test('zero gas channels follow the expression, including indirect carbonate exchange', () => {
  const openGases = g => binding('gasExchange','smoker',g).channels.filter(c=>!c.zero).map(c=>c.compound);
  assert.deepEqual(openGases(graph),['co2']);
  const mod = analyse(patch(model,{hydrology:{habitats:{smoker:{exchangesPerYear:0}}}}));
  assert.deepEqual(openGases(mod),[]);
  const active = analyse(patch(model,{processes:{gasExchange:{rate:{perStep:'gasVelocity / dissolved'}}}}));
  assert.ok(openGases(active).includes('h2'));
});

test('edits to water, catchments, atmospheric feedback and source paths survive expansion', () => {
  const mod = patch(model,{
    habitats:{spring:{name:'Geyser',pH:7,water:{n2:0,no3:1},nitriteFraction:0.4}},
    photochemistry:{uv:'incidentUV'},
    climate:{acidityShift:'ratio - 1'},
    reservoirs:{bed:{type:'boundary'}},
    processes:{riverPhosphate:{from:'bed',sites:['spring']},hydrogenEscape:null},
  });
  const g = analyse(mod), h = g.nodes.spring;
  assert.equal(h.name,'Geyser');
  assert.equal(h.pH,7);
  assert.equal(h.water.n2,0);
  assert.equal(h.water.no3,0.6);
  assert.equal(h.water.no2,0.4);
  assert.equal(h.early.no3,0.02);
  assert.deepEqual(g.skyReads.uv,['incidentUV']);
  assert.equal(compileModel(mod).climateModel.acidityShift(3),2);
  assert.equal(binding('riverPhosphate','spring',g).from,'bed');
  assert.equal(binding('riverPhosphate','mud',g),undefined);
  assert.ok(!g.operations.some(o=>o.id==='hydrogenEscape'));
  assert.throws(()=>analyse(patch(model,{habitats:{open:{water:{foo:1}}}})),/open.water/);
});

test('a named JS population factory runs once per site and cannot skip the conservation interface', async () => {
  const { Land } = await import('../js/biomes.js');
  const { Planet } = await import('../js/planet.js');
  const { biology } = await import('../js/biology.js');
  const world = () => ({land:new Land('callbacks','shallows'),life:new Map()});
  const ids = [];
  const planet = new Planet(world(),{population(p,id) { ids.push(id); return biology.population(p,id); }});
  assert.deepEqual(ids,Object.keys(planet.water));
  assert.throws(()=>new Planet(world(),{}),/Missing biology callback/);
  assert.throws(()=>new Planet(world(),{population:()=>({})}),/Invalid biology binding/);
  const other = {sites:['spring'],rate:{type:'biology',call:'springLife'}};
  const sites = ids.filter(k=>k!=='spring');
  const g = analyse(patch(model,{processes:{population:{sites},other}}));
  assert.equal(binding('other','spring',g).call,'springLife');
  assert.equal(binding('population','spring',g),undefined);
  assert.throws(()=>analyse(patch(model,{processes:{other}})),/population binding/);
  assert.throws(()=>analyse(patch(model,{processes:{population:{rate:{call:'window.eval'}}}})),/call/);
});
