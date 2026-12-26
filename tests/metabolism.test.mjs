import test from 'node:test';
import assert from 'node:assert/strict';
import { ReactionSum } from '../js/cell.js';
import { CHEM, IX, NF, RX, HOLDS } from '../js/chem.js';
import { AIR, OCEAN_MOLES } from '../js/planet.js';
import { NA, MIX } from '../js/climate.js';
import { World } from '../js/world.js';

function planet() {
  const p = new World('hadean-16', 'shallows').planet;
  p.begin('hadean');
  return p;
}

function close(a, b, tol = 1e-11) {
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + ' vs ' + b);
}

test('a reaction exchange preserves all elements including water and new biomass', () => {
  const body = Float64Array.from({ length: NF }, (_, i) => (i + 1) / 100);
  for (const rx of Object.values(RX)) {
    const sum = new ReactionSum();
    sum.run(rx, 2);
    const q = sum.exchange(5, 0.2, body, 0);
    const atoms = {};
    for (const [i, { a }] of CHEM.entries()) {
      const amount = i === IX.h2o ? q.water : q[i] + q.rate * q.body[i];
      for (const [element, n] of Object.entries(a)) atoms[element] = (atoms[element] || 0) + n * amount;
    }
    for (const v of Object.values(atoms)) close(v, 0);
  }
  const sum = new ReactionSum();
  assert.throws(() => sum.run({ key: 'h2o>h2+o2', re: [], pr: [[IX.o2, 1]] }, 1));
  assert.throws(() => sum.run(RX['h2o>h2+o2'], -1));
});

test('a 303-fold acetate surplus cannot accelerate water splitting', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  sum.run(RX['ace>ch4+co2'], 1e-9);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  c[IX.ace] = 1e-9;
  const s = { pop: 1, mass: new Float64Array(NF), dying: 0, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  const activity = () => [...life.going()][0][1];
  close(activity(), 1);
  c[IX.ace] *= 303;
  close(activity(), 1);
  const flux = new Float64Array(NF);
  life.flow((_, i, v) => { flux[i] += v * HOLDS[i] * p.squaresPerPopulation; });
  close(flux[IX.o2], 1);
  close(flux[IX.h2], 2);
  close(q.water, -2);
  c[IX.ace] = 5e-10;
  close(activity(), 0.5);
  c[IX.ace] = 0;
  assert.equal(activity(), 0);
});

test('accepted substeps move the same material into water and biomass', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.fe2] = 3;
  const q = new ReactionSum().exchange(1, 0.2, body, 0);
  c[IX.fe2] = 1;
  const s = { pop: 2, mass: body.map(v => v * 2), dying: 0.1, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  let dissolved = 0;
  const accept = (h, more) => {
    life.flow((_, i, v) => { if (i === IX.fe2) dissolved += h * v * HOLDS[i] * p.squaresPerPopulation; });
    life.record(null, h, more);
  };
  life.flow(() => {}); // unaccepted Newton trial
  accept(0.1, false);
  c[IX.fe2] = 0.25;
  accept(0.4, true);
  assert.equal(s.pop, 2);
  life.commit();
  close(s.mass[IX.fe2] + dissolved, 6);
  close(s.pop, 2 + 2 * 0.2 * (0.1 + 0.4 * 0.25) - 2 * 0.1 * 0.5);
  close(s.mass[IX.fe2], 3 * s.pop);
});

test('water splitting debits solvent and recombination returns it', () => {
  const p = planet(), life = p.lives.open;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0, new Float64Array(NF), 0);
  const pop = p.squaresPerPopulation * AIR * HOLDS[IX.o2] / p.cover.open;
  p.living = () => [{ pop, dying: 0, mass: new Float64Array(NF), ex: { live: true, q } }];
  life.record(null, 0.5, false);
  life.record(null, 0.5, true);
  p.accountWater();
  close(OCEAN_MOLES - p.waterMol, 2 * NA * MIX(IX.o2));
  const saved = p.save();
  const restored = planet();
  restored.load(saved);
  assert.equal(restored.waterMol, p.waterMol);
  const burn = restored.burns.find(r => r.pool === restored.air && r.key === 'h2+o2>h2o');
  burn.ran = HOLDS[IX.o2];
  restored.accountWater();
  close(restored.waterMol, OCEAN_MOLES);
});

test('a measured exchange cannot be changed independently of its body or water', () => {
  const body = new Float64Array(NF);
  body[IX.glc] = 1;
  const sum = new ReactionSum();
  sum.run(RX['h2o>h2+o2'], 1);
  const q = sum.exchange(1, 0.25, body, 0);
  body[IX.glc] = 0;
  assert.equal(q.body[IX.glc], 1);
  assert.equal(q[IX.glc], -0.25);
  assert.throws(() => { q[IX.o2] *= 303; }, TypeError);
  assert.throws(() => { q.body[IX.glc] = 0; }, TypeError);
  assert.throws(() => { q.water = 0; }, TypeError);
});

test('one plentiful input cannot compensate for another shortage', () => {
  const p = planet(), life = p.lives.open, c = life.pool.c;
  const body = new Float64Array(NF);
  body[IX.ace] = body[IX.co2] = 1;
  const q = new ReactionSum().exchange(1, 1, body, 0);
  c[IX.ace] = c[IX.co2] = 0.1;
  const s = { pop: 1, mass: body, ex: { live: true, q, c: c.slice() } };
  p.living = () => [s];
  c[IX.co2] /= 2;
  const x = [...life.going()][0][1];
  close(x, 2 / 3);
  c[IX.ace] *= 303;
  close([...life.going()][0][1], x);
});
