import test from 'node:test';
import assert from 'node:assert/strict';
import { IX } from '../js/chem.js';
import { BUILD, MIN_COPY_SECONDS, drawRate, express, live, newCell } from '../js/cell.js';
import { copyStatus, foodSignal, missing, trend } from '../js/feeding.js';
import { enzymeGenome } from './fixtures/cells.mjs';

function cell(rx = 'co2+h2>ace+h2o') {
  const g = enzymeGenome(rx);
  return newCell({ g, ph: express(g) }, 0, 0, () => 0.5);
}

test('lipids that go straight into a membrane still show an incoming flow', () => {
  const c = cell(), ph = c.sp.ph, lipid = BUILD.find(b => b.i === IX.fa);
  for (const b of BUILD) c[b.g] = ph.cost[b.k];
  c.gFa -= 0.08 * lipid.per;
  const water = { T: 25, pH: 8, light: 0, conc: i => i === IX.fa ? 0.001 : 0, avail: () => 1, give() {} };
  for (let t = 0; t < 40; t++) live(c, water, 1 / 40, { trace: true });

  assert.equal(c.st[IX.fa], 0);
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
    c.st[b.i] = ph.cost[b.k] / b.per + ph.cap * b.keep;
    assert.equal(missing(c, b), 0);
    if (ph.cost[b.k] && b.keep) {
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
    c.st[b.i] = ph.cost[b.k] / b.per;
    assert.equal(foodSignal(c, b.i, 0, 1), 0);
  }
});

test('a bare membrane needs no glucose, but a glucose-fed enzyme still does', () => {
  assert.equal(foodSignal(cell(), IX.glc, 0, 1), 0);
  assert.ok(foodSignal(cell('glc>ace'), IX.glc, 0, 1) > 0);
  assert.ok(foodSignal(cell(), IX.h2, 0, 1) > 0);
});

test('even a trace shortage stays visible until copying can finish', () => {
  const c = cell();
  for (const b of BUILD) c[b.g] = c.sp.ph.cost[b.k];
  c.gFa -= 1e-10;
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
