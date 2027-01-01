import test from 'node:test';
import assert from 'node:assert/strict';
import { World, biota } from '../js/world.js';
import { Game } from '../js/game.js';
import { BIOME, CHUNK } from '../js/biomes.js';
import { IX, HOLDS, NF } from '../js/chem.js';
import { CellBudget, express } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { feedingExchange, particleDiet } from '../js/digestion.js';
import { newSpecies } from '../js/species.js';
import { Rng } from '../js/util.js';
import { CLUMPED, CLUMPS } from '../js/planet.js';
import { YEARS, globalMol, PlanetSystem } from '../js/processes.js';
import { ecology } from '../js/geology.js';
import { model } from '../js/data.js';
import { analyse } from '../js/geology-graph.js';
import { GEO } from '../js/climate.js';
import { webSeed, fermenter, enzymeGenome } from './fixtures/cells.mjs';

function close(a, b, tol = 1e-8) {
  assert.ok(Math.abs(a-b) <= tol * Math.max(Math.abs(a), Math.abs(b), 1e-20), a + ' != ' + b);
}
const oceans = () => new World('snowfall','twilight');
const total = (p,i) => Object.keys(p.water).reduce((n,k) => n + p.cover[k] * p.water[k].amount(i),0);
const channel = (w,from,to) => w.settling.find(f => f.a.id === from && f.b.id === to);

test('the graph and the solver agree on the snow pathways, with real cells in each layer', () => {
  const w = oceans(), p = w.planet, graph = analyse();
  assert.equal(Object.keys(p.water).length,15);
  assert.deepEqual(Object.keys(p.near).sort(),Object.keys(p.water).sort());
  assert.equal(graph.nodes.thermal.name, 'Hydrothermal mud');
  assert.equal(graph.nodes.thermal.light, 0);
  assert.ok(p.lives.thermal && p.lives.thermal.pool === p.water.thermal);
  const routes = ['open>lower','ice>lower','lower>twilight','twilight>sea','sea>thermal','mat>mud','shallows>mud'].sort();
  assert.deepEqual(w.settling.map(t => t.a.id+'>'+t.b.id).sort(),routes);
  assert.deepEqual(graph.operations.filter(o => o.phase === 'particles')
    .map(o => o.from+'>'+[...new Set(o.channels.map(c => c.to))].join(',')).sort(),routes);
  for (const t of w.settling) {
    assert.deepEqual(new Set(t.compounds),new Set(CLUMPED));
    assert.ok(!t.compounds.includes(IX.ace) && !t.compounds.includes(IX.no3));
    close(t.share,p.cover[t.a.id]/p.cover[t.b.id]);
  }
});

test('one pulse settles through the column without copying food or dragging dissolved acetate', () => {
  const w = oceans(), p = w.planet, i = IX.glc;
  for (const a of Object.values(p.water)) a.c[i] = a.c[IX.ace] = 0;
  p.water.open.c[i] = p.water.open.c[IX.ace] = 1;
  const amount = total(p,i), acetate = total(p,IX.ace);
  const system = new PlanetSystem(p,w.settling);
  system.step(YEARS(1));
  assert.ok(!system.skipped);
  for (const k of ['lower','twilight','sea','thermal']) assert.ok(p.water[k].c[i] > 0, k);
  assert.equal(p.water.mud.c[i],0);
  assert.equal(p.water.lower.c[IX.ace],0);
  close(total(p,i),amount);
  close(total(p,IX.ace),acetate);
  const t = channel(w,'mat','mud');
  t.a.c[i] = 0.1;
  const before = total(p,i);
  t.run(YEARS(1));
  assert.ok(p.water.mud.c[i] > 0);
  close(total(p,i),before);
});

test('only the suspended fraction sinks and only the dissolved fraction mixes', () => {
  const w = oceans(), p = w.planet;
  const snow = channel(w,'lower','twilight');
  const mixing = p.flows.find(t => t.a === snow.a && t.b === snow.b && t.batch);
  const v = model.constants.settlingMetresDay * 365.25 / (model.ocean.mixedMetres * snow.a.depth);
  close(snow.relaxation(IX.glc) * YEARS(1),v * (1 - 1 / CLUMPS));
  close(mixing.relaxation(IX.glc) * CLUMPS,mixing.relaxation(IX.no3));
  assert.equal(snow.relaxation(IX.no3),0);
  const hot = channel(w,'sea','thermal');
  const burial = p.flows.find(t => t.a === p.sea && t.b.endless && t.compounds?.includes(IX.glc));
  close(hot.relaxation(IX.glc),burial.relaxation(IX.glc) * p.cover.thermal * (1 - 1 / CLUMPS));
});

test('a particle feeder pays for secretion and draws its catch from the same finite water', () => {
  const w = oceans(), site = w.planet.near.twilight;
  const at = { ...w.expect(site.x, site.y), T:25, pH:8, c:new Float64Array(NF).fill(1e-7) };
  at.c[IX.o2] = 0.35;
  const g = enzymeGenome('glc+o2>co2+h2o'), r = Rng(1);
  const free = feedingExchange(express(g),at);
  for (const agent of ['pilus','glycosidase','protease']) {
    const type = agent === 'pilus' ? 'attachment' : 'secretion';
    const p = makePart(type,{agent,kind:agent,T:25,pH:8},r);
    g.items.push({p,s:g.items.length/7});
  }
  const ph = express(g), q = feedingExchange(ph,at);
  const noCatch = feedingExchange(ph,{...at,particles:undefined});
  const i = IX.glc, separated = particleDiet(at,at.particles);
  const sugar = separated.flakes.find(f => f.k==='sugar');
  close(separated.c[i]+sugar.mass*sugar.density*at.particles.stock*at.particles.grid**2/HOLDS[i],at.c[i]);
  const paid = new CellBudget(q);
  paid.evaluate(at.c,at.c);
  assert.ok(paid.catching>0 && !noCatch.graze);
  assert.ok(q.starve===0 && free.starve>0 && q.rate>0);
  assert.ok(q[i]<0 && q[IX.o2]<0 && q[IX.co2]>0);
  const budget = new CellBudget(q), depleted = at.c.slice();
  depleted[i] = 0;
  budget.evaluate(at.c,depleted);
  assert.equal(budget.net[i],0);
  assert.equal(budget.rate,0);
  assert.ok(budget.starve>0);

  // With the same paid population and initial water, switching on
  // the living consumer leaves less sugar for the next habitat.
  const p = w.planet, k = 'twilight', water = p.water[k], next = p.water.sea;
  for (let j = 0; j < NF; j++) water.c[j] = at.c[j] / (water.capacity?.[j] ?? 1);
  const s = {home:{k}, pop:5, capacity:5, dying:0, ex:{q,c:at.c}};
  p.found(s);
  assert.ok(s.pop > 0);
  w.life.set(k,biota({list:[s]}));
  const initial = water.c.slice(), bottom = next.c.slice(), fall = channel(w,k,'sea');
  const run = processes => {
    water.c.set(initial); next.c.set(bottom);
    const system = new PlanetSystem(p,processes);
    system.step(YEARS(0.1));
    assert.ok(!system.skipped);
    return -fall.moved[i];
  };
  const control = run([fall]), intercepted = run([fall,p.lives[k]]);
  assert.ok(intercepted > 0 && intercepted < control);
  assert.ok(water.c[IX.co2] > initial[IX.co2]);
});

test('a dark founder can power digestion with dissolved fuel and take building blocks from snow', () => {
  const w = oceans(), site = w.planet.near.thermal;
  const at = { ...w.expect(site.x, site.y), T:70, pH:6.5, light:0, c:new Float64Array(NF) };
  for (const [k,v] of Object.entries({ ace:0.02, no3:0.1, aa:4e-4, glc:8e-6, fa:8e-6, nuc:6e-5 }))
    at.c[IX[k]] = v;
  let offered = false;
  newSpecies(Rng('hot mud'),at,0,site,g => {
    const ph = express(g);
    if (ph.sec.length && ph.enz.some(e => e.rx.reL.some(([i]) => i === IX.ace) &&
        e.rx.reL.every(([i]) => !at.particles.locked[i]))) offered = true;
    return 0;
  });
  assert.ok(offered);

  const g = enzymeGenome('ace+no3>co2+h2o+n2', { wall:{type:'peptidoglycan',nm:4} }), r = Rng(1);
  Object.assign(g.items[0].p, {T:at.T,pH:at.pH});
  for (const agent of ['pilus','protease','glycosidase','lipase','nuclease']) {
    const type = agent === 'pilus' ? 'attachment' : 'secretion';
    const p = makePart(type,{agent,kind:agent,T:at.T,pH:at.pH},r);
    g.items.push({p,s:g.items.length/7});
  }
  const ph = express(g), q = feedingExchange(ph,at);
  const loose = feedingExchange(ph,{...at,particles:undefined});
  assert.ok(q.rate > loose.rate && !q.starve);
  assert.ok(q[IX.ace] < 0 && q[IX.no3] < 0 && q[IX.glc] < 0 && q[IX.nuc] < 0);
  at.c[IX.ace] = 0;
  assert.ok(feedingExchange(ph,at).starve > 0);
});

test('heated sediment only releases acetate paid for by buried carbon', () => {
  const p = oceans().planet, mud = p.water.thermal;
  const heat = p.burns.find(r => r.pool === mud && r.of(IX.ace)>0);
  assert.ok(heat);
  const h = 0.5;
  p.crustMol.organic = 0;
  p.updateSources(h);
  heat.run(h);
  assert.equal(heat.ran,0);
  const start = p.crustMol.organic = 1e20;
  const before = mud.amount(IX.ace);
  p.updateSources(h);
  heat.run(h);
  p.inventory.settle();
  const gained = (mud.amount(IX.ace)-before)*HOLDS[IX.ace]*2*p.cover.thermal*globalMol;
  assert.ok(gained>0);
  close(gained,start-p.crustMol.organic,1e-7);
  close(gained,start * p.cover.thermal * h / YEARS(model.constants.rockHeatingYears));
});

test('freezing, thaw and evaporation change solvent volume without changing any solute inventory', () => {
  const p = oceans().planet, { ice, soda } = p.water;
  const change = T => { p.climate.T.fill(T); p.climate.feel(); p.partition(true); };
  for (const water of [ice,soda]) water.c.fill(0.25);
  const stock = Array.from({length:NF}, (_,i) => [ice.amount(i),soda.amount(i)]);
  change(235);
  const polar = ice.c[IX.pho], lake = soda.c[IX.pho];
  assert.ok(ice.liquid<1);
  assert.equal(p.climate.at.ice.thaw,0);
  change(313);
  assert.ok(ice.c[IX.pho]<polar);
  assert.ok(soda.c[IX.pho]>lake);
  assert.ok(p.climate.at.ice.thaw>0);
  for (const [i,[cold,hot]] of stock.entries()) {
    close(ice.amount(i),cold);
    close(soda.amount(i),hot);
  }
  const drain = p.flows.find(t => t.a === ice && t.b === p.water.open);
  const before = total(p,IX.pho), afterThaw = ice.c[IX.pho];
  // Retrying the next solve at another duration must flush the same pulse.
  for (const h of [0.002, 0.5]) {
    p.updateSources(h);
    close(drain.relaxation(IX.pho) * h,p.climate.at.ice.thaw);
  }
  drain.run(0.5);
  assert.ok(ice.c[IX.pho]<afterThaw);
  close(total(p,IX.pho),before);
  change(313);
  assert.equal(drain.relaxation(IX.pho),0);
});

test('a live window samples a single accepted transfer, including when there are no local cells', () => {
  const w = oceans(), p = w.planet, f = channel(w,'lower','twilight'), i = IX.glc;
  assert.deepEqual(p.living('twilight'),[]);
  w.remains = Object.fromEntries(Object.keys(p.water).map(k => [k,{well:[0,0,0,0,0],flake:[0,0,0,0]}]));
  f.moved[i] = -1;
  w.collectSnow();
  const amount = f.share / f.b.depth * HOLDS[i] * p.squaresPerFlux * GEO.myr * ecology.swimSecondsPerMyr;
  close(w.snow.twilight[1],amount);
  w.recycle(1);
  close(w.remains.twilight.snow[1],amount);
  assert.equal(w.snow.twilight[1],0);
  w.recycle(1);
  assert.ok(w.remains.twilight.snow[1] < amount);
  assert.equal(f.moved[i],-1);
  w.flakes.length = 0;
  w.remains.twilight.snow[1] = 128;
  w.scatterFood(w.window(),true);
  assert.ok(w.flakes.length);
  assert.ok(w.flakes.every(f => f.snow && f.k === 'sugar'));
});

test('outlets follow all accepted rock deliveries and dilute with runoff', () => {
  for (const [k,keys] of Object.entries({spring:['fe2','h2','co2'],acid:['h2s','co2'],seep:['ch4','h2s']})) {
    const w = new World('outlets', k), p = w.planet;
    const site = w.outlets.find(o => o.site === k && w.inside(o.x,o.y,5));
    assert.ok(site,k);
    assert.deepEqual(new Set(w.rockSources.filter(s => s.site === k).map(s => s.i)),new Set(keys.map(key => IX[key])));
    const cold = w.expect(site.x, site.y);
    close(w.climate(site.x,site.y).T - cold.T,BIOME[k].outletHeat ?? 0,0.1);
    w.releaseRock(0.5);
    assert.equal(site.lastRelease,-Infinity);
    p.updateSources(0.5);
    for (const s of w.rockSources.filter(s => s.site === k)) {
      if (s.f.pool) s.f.run(0.5);
      else s.f.moved[s.i] = 0.5 * s.f.flux(s.i);
      assert.ok(s.amount() > 0,k+' '+s.i);
    }
    w.releaseRock(0.5);
    for (const key of keys) {
      const i = IX[key];
      assert.equal(site.released[i],w.t);
      assert.ok(w.conc(i,site.x,site.y)>w.sample(w.B[i],site.x,site.y),key);
      const maximum = Math.max(...w.F[i]);
      assert.ok(Number.isFinite(maximum));
      for (let j = 0; j < 20; j++) w.releaseRock(0.5);
      assert.ok(Math.max(...w.F[i]) < maximum * 2,key);
    }
  }
});

test('mat layers and brine pockets redistribute the local stock, with the same map for the fast lookup', () => {
  for (const k of ['ice','mat']) {
    const w = new World('bands',k), {land,planet:p} = w;
    const {x,y} = land.site(0,0);
    p.climate.at.ice.ice = 1;
    const c = land.chem[k]; c.fill(1);
    const measured = [];
    for (let n = 0; n < 128; n++) {
      const a = k==='ice' ? x + CHUNK*n/128 : x, b = k==='mat' ? y + 2*CHUNK*n/128 : y;
      const at = land.water(a,b,[]), v = at.strata;
      const row = Array.from(at.c);
      assert.deepEqual(row,Array.from(land.waterAt(a,b,[]).c));
      if (k==='mat' && v > 0.9) assert.ok(row[IX.h2s]>row[IX.o2] && row[IX.h2s]>row[IX.no3]);
      if (k==='mat' && v < -0.9) assert.ok(row[IX.h2s]<row[IX.o2] && row[IX.h2s]<row[IX.no3]);
      measured.push(row[k==='ice'?IX.pho:IX.no3]);
    }
    assert.ok(Math.max(...measured) > Math.min(...measured)*5);
    close(measured.reduce((a,b)=>a+b)/measured.length,1,0.14);
    if (k==='ice') {
      p.climate.at.ice.ice = 0;
      assert.equal(land.water(x,y,[]).brine,0);
    }
  }
});

test('the 14-habitat checkpoint gives the new hot porewater its share of open water, once', () => {
  const g = new Game({seed:'coast', start:'fermenter', name:'test', webSeed}), p = g.world.planet;
  const s = fermenter(g.world, 'open');
  g.world.life.set('open',biota({list:[s]}));
  p.freshen(s);
  const d = g.save();
  for (const row of [d.chem,d.remains]) if (row) delete row.thermal;
  delete d.planet.liquid;
  delete d.planet.thaw;
  d.life = d.life.filter(l => l.k !== 'thermal');
  d.chem.open[IX.aa] = 0.0123;
  d.chem.soda[IX.pho] = d.chem.ice[IX.pho] = 0.003;
  const loaded = Game.load(d), w = loaded.world;
  for (const k of ['ice','soda']) close(w.planet.water[k].amount(IX.pho),0.003);
  close(w.planet.water.thermal.c[IX.aa],0.0123);
  assert.deepEqual(w.remains.thermal,w.remains.open);
  assert.notEqual(w.remains.thermal,w.remains.open);
  assert.equal(w.land.site(0,0).b.id,g.world.land.site(0,0).b.id);
  const again = Game.load(JSON.parse(JSON.stringify(loaded.save()))).world;
  for (const k of ['ice','soda','open','thermal'])
    for (const i of [IX.aa,IX.pho,IX.co2]) close(w.planet.water[k].amount(i),again.planet.water[k].amount(i));
  assert.deepEqual(again.land.map,w.land.map);
});
