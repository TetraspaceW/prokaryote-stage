import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEM, IX } from '../js/chem.js';
import { linearRGB, rgbToLab, labToRGB } from '../js/colour.js';
import { shade } from '../js/draw.js';
import { Scene } from '../js/scene.js';

const close = (a, b, tol = 1e-9) => {
  assert.equal(a.length, b.length);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < tol, `${v} vs ${b[i]}`));
};

test('D50 Lab matches CSS reference colours', () => {
  close(rgbToLab([1, 0, 0]), [54.2905, 80.8049, 69.8910], 0.001);
  close(rgbToLab([1, 1, 1]), [100, 0, 0]);
  close(rgbToLab([0, 0, 0]), [0, 0, 0]);
  close(CHEM[IX.h2o].lab, rgbToLab(linearRGB('#00ffff')));
});

test('fractional colour channels survive Lab conversion', () => {
  for (const rgb of [[0.00013, 0.00273, 0.0048], [0.456789, 0.123456, 0.999987]]) {
    close(labToRGB(rgbToLab(rgb)), rgb);
  }
});

test('compound colours stay within ΔE 32 of their original looks, fit sRGB and shade in Lab', () => {
  for (const { id, lab, col, look } of CHEM) {
    const reference = rgbToLab(linearRGB(look));
    assert.ok(Math.hypot(...lab.map((v, i) => v - reference[i])) <= 32, id);
    assert.ok(labToRGB(lab).every(c => c >= -1e-12 && c <= 1 + 1e-12));
    assert.ok(col.startsWith('lab('));
    close(col.slice(4, -1).split(' ').map(Number), lab);
    const shaded = shade(shade(col, -0.12), 0.38);
    assert.ok(shaded.startsWith('lab(') && shaded.slice(4, -1).split(' ').map(Number).every(Number.isFinite));
  }
  assert.equal(shade('#ffffff', -1), '#0c242d');
});

test('flakes are painted in the colour of the compound they release', () => {
  for (const [k, i] of Object.entries({ protein: IX.aa, sugar: IX.glc, membrane: IX.fa, dna: IX.nuc })) {
    const colours = [];
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, scale() {},
      fill() { colours.push(this.fillStyle); },
      stroke() { colours.push(this.strokeStyle); },
    };
    Scene.prototype.paintFlake(ctx, { k, seed: 1 }, 1);
    assert.ok(colours.includes(CHEM[i].col), k);
  }
});
