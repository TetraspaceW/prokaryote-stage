import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, HOLDS } from '../js/chem.js';
import { NA, MIX, P0 } from '../js/climate.js';
import { model } from '../js/data.js';
import { compileHydrology, LAYERS, OCEAN, WATERS } from '../js/hydrology.js';
import { globalMol, YEARS } from '../js/processes.js';
import { World, biota } from '../js/world.js';
import { Game } from '../js/game.js';
import { fermenter, richWater, webSeed } from './fixtures/cells.mjs';
import { headlessPlanet as planet } from './fixtures/planet.mjs';

function close(value, expected) {
  assert.ok(Math.abs(value - expected) <= Math.abs(expected) * 1e-11, value + ' vs ' + expected);
}

test('each layer is one inhabited solver pool and the column fills the entire marine volume', () => {
  const p = planet();
  let total = 0;
  for (const [k,w] of Object.entries(WATERS)) {
    if (w.marine) total += w.volumeM3;
    close(w.volumeM3, p.volume(k) * OCEAN.area * OCEAN.mixedMetres);
    assert.equal(p.lives[k].pool, p.water[k]);
    assert.equal(p.bulk.order.filter(pool => pool.id === k).length, 1);
  }
  close(total, OCEAN.m3);
  let top = OCEAN.mixedMetres;
  for (const k of LAYERS) {
    assert.equal(p.water[k], p.reservoirs[k]);
    assert.equal(p.water[k].c, p.land.chem[k]);
    assert.equal(WATERS[k].topMetres, top);
    top = WATERS[k].bottomMetres;
  }
  close(top * OCEAN.area, OCEAN.m3);
});

test('column definitions reject overlap, missing water and excess water', () => {
  const [a,b,c] = model.hydrology.column;
  for (const column of [[b,a,c], [a,a,c], [a,b], [a,b,{...c,bottomMetres:3000}],
    [a,b,{...c,bottomMetres:5000}], [{...a,id:'open'},b,c]]) {
    assert.throws(() => compileHydrology({ocean:OCEAN,hydrology:{...model.hydrology,column}}), /column/);
  }
});

test('mixing transfers the same physical volume through successive interfaces', () => {
  const p = planet(), i = IX.fe2;
  for (const [a,b] of [['lower','twilight'],['twilight','sea']]) {
    const t = p.flows.find(t => t.a === p.water[a] && t.b === p.water[b]);
    t.a.c[i] = 0;
    t.b.c[i] = 1;
    close(t.pace(i) * YEARS(1) * WATERS[a].volumeM3, OCEAN.upwellingMetresYear * OCEAN.area);
    const amount = () => t.a.amount(i) + t.b.amount(i);
    const before = amount();
    t.run(YEARS(10));
    assert.ok(t.a.c[i] > 0 && t.b.c[i] < 1);
    close(amount(), before);
  }
});

test('an old uniform deep sea retains its solutes and dissolved carbon on migration', () => {
  const old = planet().save();
  delete old.column;
  delete old.pools;
  delete old.sea.co2;
  old.sea.glc = 0.123;
  const p = planet();
  p.load(old);
  const depth = OCEAN.m3 / OCEAN.area / OCEAN.mixedMetres - 1;
  const total = i => LAYERS.reduce((n,k) => n + p.water[k].amount(i),0);
  close(total(IX.glc), old.sea.glc * depth);
  close(total(IX.fe2), old.sea.fe2 * depth);
  const i = IX.co2, pressure = old.air.co2 * MIX(i);
  close((p.air.amount(i) + total(i)) * globalMol * HOLDS[i],
    NA * pressure + model.climate.carbonateMol * Math.sqrt(pressure / P0));
});

test('the separate layer inventories survive a game save, including zeros', () => {
  const game = new Game({ seed:'deep', name:'inventory', webSeed });
  const p = game.world.planet;
  LAYERS.forEach((k,j) => { p.water[k].c[IX.co2] = j * 0.375; });
  const saved = JSON.parse(JSON.stringify(game.save()));
  const restored = Game.load(saved).world.planet;
  for (const k of LAYERS) {
    assert.ok(!Object.hasOwn(saved.chem,k));
    assert.deepEqual(restored.water[k].c,p.water[k].c);
  }
});

test('light cannot leak across the swimming map into dark water', () => {
  const w = new World('deep-light','sea');
  for (const k of ['sea','twilight','seep','smoker','alkaline']) {
    const {x,y} = w.planet.near[k];
    assert.equal(w.expect(x,y).light,0);
    assert.equal(w.land.water(x,y).light,0);
  }
  const {x,y} = w.planet.near.lower;
  assert.ok(w.expect(x,y).light > 0);
});

test('a sparse deep lineage survives settlement and evolution between sampled windows', () => {
  const w = new World('sparse','open'), p = w.planet, k = 'sea';
  w.expect = richWater;
  p.water[k].c.fill(1);
  const s = fermenter(w,k);
  s.pop = 0.01;
  p.freshen(s);
  const l = biota({list:[s]});
  w.life.set(k,l);
  p.near = { [k]:p.near[k] };
  w.disperse = () => false;
  w.immigrate = () => assert.fail('still inhabited');
  assert.ok(s.pop > p.lives[k].oneCell);
  assert.ok(p.settle().next().done);
  p.evolve();
  assert.deepEqual(l.list,[s]);
  assert.equal(s.pop,0.01);
});
