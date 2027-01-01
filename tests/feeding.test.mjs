import test from 'node:test';
import assert from 'node:assert/strict';
import { IX } from '../js/chem.js';
import { BUILD, GROWS, MIN_COPY_SECONDS, drawRate, express, kept, live, newCell } from '../js/cell.js';
import { copyStatus, foodDirections, foodSignal, missing, trend } from '../js/feeding.js';
import { signed } from '../js/metabolism.js';
import { Water } from '../js/water.js';
import { GX, GY } from '../js/world.js';
import { enzymeGenome } from './fixtures/cells.mjs';

function cell(rx = 'co2+h2>ace+h2o') {
  const g = enzymeGenome(rx);
  return newCell({ g, ph: express(g) }, 0, 0, () => 0.5);
}

test('lipids that go straight into a membrane still show an incoming flow', () => {
  const c = cell(), ph = c.sp.ph, lipid = BUILD.find(b => b.i === IX.fa);
  for (const b of BUILD) c[b.g] = ph.cost[b.k];
  c.gFa -= 0.08 * lipid.per;
  c.st[IX.fa] = kept(ph, lipid);
  const water = { T: 25, pH: 8, light: 0, conc: i => i === IX.fa ? 0.001 : 0, avail: () => 1, give() {} };
  for (let t = 0; t < 40; t++) live(c, water, 1 / 40, { trace: true });

  assert.equal(c.st[IX.fa], kept(ph, lipid));
  assert.ok(missing(c, lipid) > 0 && missing(c, lipid) < 0.08);
  assert.equal(trend(c, IX.fa), 'both');
  const { i, text } = copyStatus(c);
  assert.equal(i, IX.fa);
  assert.match(text, /0\.08\s+lipids/);
  assert.match(text, /\+0\.\d+\/s/);
});

test('the copy bill credits stores but keeps the metabolic reserve', () => {
  const c = cell(), ph = c.sp.ph;
  for (const b of BUILD) {
    c.st[b.i] = ph.cost[b.k] / b.per + kept(ph, b);
    assert.equal(missing(c, b), 0);
    if (ph.cost[b.k]) {
      c.st[b.i] -= 0.125;
      assert.ok(Math.abs(missing(c, b) - 0.125) < 1e-10);
    }
    c[b.g] = ph.cost[b.k];
    c.st[b.i] = 0;
    assert.equal(missing(c, b), 0);
  }
});

test('useful dilute gradients give a cue only while a copy still needs them', () => {
  const c = cell(), ph = c.sp.ph;
  for (const b of BUILD.filter(b => b.i === IX.nuc || b.i === IX.fa)) {
    const supply = ph.cost[b.k] / b.per / MIN_COPY_SECONDS / drawRate(ph, b.i);
    assert.equal(foodSignal(c, b.i, 0, 0), 0);
    assert.ok(foodSignal(c, b.i, 0, 0.5 * supply) > 0.4);
    assert.equal(foodSignal(c, b.i, 2 * supply, supply), 0);
    c.st[b.i] = kept(ph, b) + ph.cost[b.k] / b.per;
    assert.equal(foodSignal(c, b.i, 0, 1), 0);
  }
});

test('a bare membrane needs no glucose, but a glucose-fed enzyme still does', () => {
  assert.equal(foodSignal(cell(), IX.glc, 0, 1), 0);
  assert.ok(foodSignal(cell('glc>ace'), IX.glc, 0, 1) > 0);
  assert.ok(foodSignal(cell(), IX.h2, 0, 1) > 0);
});

test('a distant food arrow picks one patch even with two equally rich sources', () => {
  const c = cell();
  const w = { solidsNear: () => [], conc: (i, x, y) => i === IX.fa && Math.hypot(Math.abs(x) - 46, y) < 6 ? 1 : 0 };
  const [arrow] = foodDirections(w, c);
  assert.equal(arrow.i, IX.fa);
  assert.ok(w.conc(arrow.i, arrow.x, arrow.y) > 0);
  c.gFa = c.sp.ph.cost.fa;
  assert.deepEqual(foodDirections(w, c), []);
});

test('paying for a copy can dip below the ATP threshold without stalling', () => {
  const c = cell('glc>ace'), ph = c.sp.ph;
  const dry = { T: 25, pH: 7, light: 0, conc: () => 0, avail: () => 0, give() {} };
  c.st[IX.glc] = 0;
  c.st[IX.aa] = kept(ph, BUILD[0]) + ph.cost.aa;
  c.atp = ph.atpCap * GROWS + ph.keepUp / 40 + 0.0001;
  live(c, dry, 1 / 40, { trace: true });
  assert.ok(c.grow > 0 && c.atp < ph.atpCap * GROWS);
  assert.doesNotMatch(copyStatus(c).text, /ATP/);
  for (let j = 0; j < 42; j++) live(c, dry, 1 / 40, { trace: true });
  assert.equal(copyStatus(c, IX.glc).i, IX.glc);
  assert.match(copyStatus(c, IX.glc).text, /ATP.*glucose/i);
  assert.equal(signed(-0.04), '−0.04');
});

test('dilute food and rock plumes fade at background while ordinary gas stays diffuse', () => {
  const water = new Water({ getContext: () => null });
  const B = [], F = [];
  water.world = { B, F, rockSources: [{ i: IX.h2s }] };
  for (const i of [IX.fa, IX.aa, IX.nuc, IX.glc, IX.h2s, IX.o2]) {
    water.show[i] = true;
    B[i] = new Float32Array(GX * GY).fill(0.01);
    F[i] = B[i].slice();
    F[i][0] += 0.001;
    water.refresh();
    assert.equal(water.food[3] > 0, i !== IX.o2);
    assert.equal(water.food[7], 0);
    F[i][0] = 0;
    water.refresh();
    assert.equal(water.food[3], 0);
    water.show[i] = false;
  }
});

test('even a trace shortage stays visible until copying can finish', () => {
  const c = cell();
  for (const b of BUILD) c[b.g] = c.sp.ph.cost[b.k];
  c.gFa -= 1e-10;
  c.st[IX.fa] = kept(c.sp.ph, BUILD[2]);
  assert.equal(c.canDivide, false);
  assert.equal(copyStatus(c).i, IX.fa);
  assert.match(copyStatus(c).text, /<0\.01/);
});

test('the readout distinguishes a stalled copy from a shortage of food', () => {
  const c = cell();
  c.atp = 0;
  assert.match(copyStatus(c).text, /ATP/);
  c.load = {};
  assert.match(copyStatus(c).text, /virus/);
  assert.equal(foodSignal(c, IX.nuc, 0, 1), 0);
  c.load = null;
  c.atp = c.sp.ph.atpCap;
  c.intact = 0;
  assert.match(copyStatus(c).text, /damage/);
});
