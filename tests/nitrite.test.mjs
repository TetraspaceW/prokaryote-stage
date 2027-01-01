import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF, RX } from '../js/chem.js';
import { BIOMES } from '../js/biomes.js';
import { express, live, newCell } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { Rng } from '../js/util.js';
import { Game } from '../js/game.js';
import { webSeed } from './fixtures/cells.mjs';

const first = 'nh3+o2>h2o+no2', second = 'no2+o2>no3';

test('two nitrifiers share the yield of complete nitrification at room temperature', () => {
  const per = (key, i) => RX[key].atp / RX[key].re.find(([j]) => j === i)[1];
  const split = per(first, IX.nh3) + per(second, IX.no2);
  assert.ok(Math.abs(split - per('nh3+o2>h2o+no3', IX.nh3)) < 1e-10);
  assert.equal(RX['nh3+no2>h2o+n2'].name, 'Anammox complex');
  assert.equal(RX['h2+no3>h2o+no2'].name, 'Hydrogen-dependent nitrate reductase');
  assert.ok(BIOMES.every(b => b.start[IX.no2] === 0));
});

test('nitrite released into water by one cell feeds the next', () => {
  const water = new Float64Array(NF);
  water[IX.nh3] = water[IX.o2] = 5;
  const env = { T: 26, pH: 7.7, light: 0, conc: i => water[i], avail: i => water[i], give: (i, n) => water[i] += n };
  function run(rx) {
    const p = makePart('enzyme', { ring: 0, rx, rate: 2, T: env.T, pH: env.pH, size: 1.5 }, Rng(1));
    const g = { items: [{ p, s: 0.1 }], wall: { type: 'bare', nm: 0 }, extra: 0 };
    const cell = newCell({ g, ph: express(g) }, 0, 0, Rng(2));
    for (let i = 0; i < 20; i++) live(cell, env, 0.1);
  }
  run(second);
  assert.equal(water[IX.no3], 0);
  run(first);
  const made = water[IX.no2];
  assert.ok(made > 0);
  run(second);
  assert.ok(water[IX.no2] < made && water[IX.no3] > 0);
});

test('saves retain nitrite and older inventories load with zero nitrite', () => {
  const game = new Game({ start: 'sulfur', seed: 'nitrite', name: 'Test', webSeed });
  game.world.planet.sea.c[IX.no2] = 0.02;
  game.world.land.chem.mat[IX.no2] = 0.03;
  game.world.player.st[IX.no2] = 0.01;
  const data = JSON.stringify(game.save());
  const w = Game.load(JSON.parse(data)).world;
  assert.equal(w.planet.sea.c[IX.no2], 0.02);
  assert.equal(w.land.chem.mat[IX.no2], 0.03);
  assert.equal(w.player.st[IX.no2], 0.01);

  const old = JSON.parse(data);
  delete old.parts;
  delete old.planet.sea.no2;
  for (const a of [old.p.st, ...Object.values(old.chem), old.kin.mass]) a.length = IX.no2;
  const restored = Game.load(old);
  assert.equal(restored.sp.mass[IX.no2], 0);
  assert.equal(restored.world.land.chem.mat[IX.no2], 0);
  assert.equal(restored.world.planet.sea.c[IX.no2], 0);
});
