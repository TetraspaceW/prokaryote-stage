// What pays in this pool, learned from how its cells have actually done.
// Every generation each species is one observation: how fast its cells grew, how often they died, and what they were
// like. Two regressions turn that into selection gradients: growth and death per minute, for a little more of each trait.
import { clamp } from './util.js';
import { offensive } from './parts.js';
import { appraise } from './species.js';
import { swimSpeed } from './cell.js';

export const TRAITS = ['base', 'formula', 'energy', 'fit', 'speed', 'toxin', 'slime', 'grip', 'stores', 'wall', 'threat', 'size', 'virus'];
const N = TRAITS.length, FADE = 0.85; // old generations count for less, since the pool they lived in is gone

// threat: how hard the toxins around would bite this wall. exposed: how many viruses around fit it
export function traits(g, at, threat, exposed) {
  const a = appraise(g, at), ph = a.ph, tox = ph.sec.filter(s => offensive(s.p.agent)).reduce((s, q) => s + q.power, 0), slime = ph.sec.filter(s => s.p.agent === 'slime').reduce((s, q) => s + q.power, 0);
  return [1, 60 / Math.max(45, a.t), clamp(a.atp * 60 / ph.costATP, -1, 3) / 2, a.fit, swimSpeed(ph, at) / 15, Math.min(tox, 4) / 1.5, Math.min(slime, 4) / 1.5, Math.min(ph.grip, 4) / 1.5, Math.min(3, ph.M.reduce((s, v) => s + v, 0) / 50), g.wall.nm / 25, threat, ph.V / 2, exposed];
}

// Bayesian ridge regression. Keep the triangular factor of the weighted
// observation rows [traits, outcome minus prior prediction]. Forming XᵀX
// loses the prior to rounding when a single biome records ~10¹⁵ cell-minutes.
const row = () => new Array(N + 1).fill(0);
function append(R, x) {
  // Givens rotations eliminate x one coordinate at a time. The remaining
  // residual is independent of the coefficients, so it can be discarded.
  for (let i = 0; i < N; i++) {
    if (!x[i]) continue;
    const r = R[i], length = Math.hypot(r[i], x[i]), c = r[i] / length, s = x[i] / length;
    r[i] = length;
    for (let j = i + 1; j <= N; j++) {
      const a = r[j], b = x[j];
      r[j] = c * a + s * b;
      // Differently weighted copies of an identical trait vector should
      // cancel. Multiplying a roundoff-sized remainder by the very large
      // outcome residual would otherwise fabricate a selection gradient.
      const u = c * b, v = s * a, error = N * Number.EPSILON * (Math.abs(u) + Math.abs(v));
      x[j] = Math.abs(u - v) <= error ? 0 : u - v;
    }
  }
}

class Gradient {
  constructor(prior, sd) {
    this.prior = prior;
    this.sd = sd;
    this.R = Array.from({ length: N }, row);
  }
  fade() {
    const scale = Math.sqrt(FADE);
    for (const r of this.R) for (let j = 0; j <= N; j++) r[j] *= scale;
  }
  see(x, y, w) {
    const scale = Math.sqrt(w), a = row();
    for (let i = 0; i < N; i++) a[i] = scale * x[i];
    a[N] = scale * (y - dot(this.prior, x));
    append(this.R, a);
  }
  mean() {
    // The prior has fixed precision. Only evidence fades across generations.
    const R = this.R.map(r => r.slice()), z = new Array(N);
    for (let i = 0; i < N; i++) {
      const a = row(); a[i] = 1 / this.sd;
      append(R, a);
    }
    for (let i = N - 1; i >= 0; i--) {
      let s = R[i][N];
      for (let j = i + 1; j < N; j++) s -= R[i][j] * z[j];
      z[i] = s / R[i][i];
    }
    return z.map((v, i) => v + this.prior[i]);
  }
  save() { return this.R.map((r, i) => r.slice(i)); }
  load(rows) { this.R = rows.map((r, i) => new Array(i).fill(0).concat(r)); }
  legacy(matrix, rhs) {
    // Old saves rounded XᵀX and Xᵀy independently to five significant
    // digits, which can leave an indefinite matrix. Pivoted Cholesky
    // recovers the independent rows resolved by that precision.
    const D = matrix.slice(), v = rhs.slice();
    // Compare each remaining diagonal to its own original scale so that
    // independent, rare traits survive. Dii - Dip²/Dpp carries up to four
    // rounding errors of half a unit in the fifth significant digit.
    const uncertainty = 4 * 0.5e-4;
    for (let k = 0; k < N; k++) {
      let p = -1, pivot = 0;
      for (let i = 0; i < N; i++) {
        const j = i * N + i;
        if (D[j] > pivot && D[j] > uncertainty * matrix[j]) { p = i; pivot = D[j]; }
      }
      if (p < 0) break;
      const scale = Math.sqrt(pivot), a = row();
      for (let i = 0; i < N; i++) a[i] = D[p * N + i] / scale;
      a[N] = v[p] / scale;
      for (let i = 0; i < N; i++) {
        v[i] -= a[i] * a[N];
        for (let j = 0; j < N; j++) D[i * N + j] -= a[i] * a[j];
      }
      append(this.R, a);
    }
  }
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

export class Selection {
  constructor(d) {
    this.grow = new Gradient(TRAITS.map(t => +(t === 'formula')), 0.25); this.die = new Gradient(TRAITS.map(t => (t === 'base' ? 0.07 : 0)), 0.08);
    if (d?.qr) {
      this.grow.load(d.qr[0]); this.die.load(d.qr[1]);
    } else if (d?.m) {
      this.grow.legacy(d.m[0], d.m[1]); this.die.legacy(d.m[2], d.m[3]);
    }
  }
  // Each observation records cell-minutes, copies made and deaths.
  learn(seen) {
    this.grow.fade(); this.die.fade();
    for (const { x, did } of seen) {
      if (did.t <= 0.5) continue;
      this.grow.see(x, did.up / did.t, 1 / (0.04 * (1 + 4 / did.t)));
      this.die.see(x, (did.dead - (did.displaced || 0)) / did.t, did.t / 0.1);
    }
  }
  // Negative growth predictions penalize fitness.
  judge() {
    const g = this.grow.mean(), d = this.die.mean();
    return x => dot(g, x) - Math.max(0, dot(d, x));
  }
  save() { return { qr: [this.grow.save(), this.die.save()] }; }
}
