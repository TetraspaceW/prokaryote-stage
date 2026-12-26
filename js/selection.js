// What pays in this pool, learned from how its cells have actually done.
// Every generation each species is one observation: how fast its cells grew, how often they died, and what they were
// like. Two regressions turn that into selection gradients: growth and death per minute, for a little more of each trait.
import { clamp } from './util.js';
import { appraise } from './species.js';
import { swimSpeed } from './cell.js';

export const TRAITS = ['base', 'formula', 'energy', 'fit', 'speed', 'toxin', 'slime', 'grip', 'stores', 'wall', 'threat', 'size', 'virus'];
const N = TRAITS.length, FADE = 0.85; // old generations count for less, since the pool they lived in is gone

// threat: how hard the toxins around would bite this wall. exposed: how many viruses around fit it
export function traits(g, at, threat, exposed) {
  const a = appraise(g, at), ph = a.ph, tox = ph.sec.filter(s => s.p.agent !== 'slime').reduce((s, q) => s + q.power, 0), slime = ph.sec.filter(s => s.p.agent === 'slime').reduce((s, q) => s + q.power, 0);
  return [1, 60 / Math.max(45, a.t), clamp(a.atp * 60 / ph.costATP, -1, 3) / 2, a.fit, swimSpeed(ph, at) / 15, Math.min(tox, 4) / 1.5, Math.min(slime, 4) / 1.5, Math.min(ph.grip, 4) / 1.5, Math.min(3, ph.M.reduce((s, v) => s + v, 0) / 50), g.wall.nm / 25, threat, ph.V / 2, exposed];
}

// Bayesian ridge regression. Without evidence every gradient stays near its prior, and how unsure it is stays known.
class Gradient {
  constructor(prior, sd) { this.prior = prior; this.sd = sd; this.D = new Array(N * N).fill(0); this.v = new Array(N).fill(0); }
  fade() { this.D = this.D.map(x => x * FADE); this.v = this.v.map(x => x * FADE); }
  see(x, y, w) { const e = y - dot(this.prior, x); for (let i = 0; i < N; i++) { this.v[i] += w * x[i] * e; for (let j = 0; j < N; j++) this.D[i * N + j] += w * x[i] * x[j]; } }
  // Best guess of the gradients, or with rng a random draw from everything still plausible
  read(rng) {
    const L = new Float64Array(N * N), z = new Array(N);
    for (let i = 0; i < N; i++) for (let j = 0; j <= i; j++) { let s = this.D[i * N + j] + (i === j ? 1 / this.sd ** 2 : 0); for (let k = 0; k < j; k++) s -= L[i * N + k] * L[j * N + k]; L[i * N + j] = i === j ? Math.sqrt(s) : s / L[j * N + j]; }
    for (let i = 0; i < N; i++) { let s = this.v[i]; for (let k = 0; k < i; k++) s -= L[i * N + k] * z[k]; z[i] = s / L[i * N + i]; }
    if (rng) for (let i = 0; i < N; i++) z[i] += rng.norm();
    for (let i = N - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < N; k++) s -= L[k * N + i] * z[k]; z[i] = s / L[i * N + i]; }
    return z.map((x, i) => x + this.prior[i]);
  }
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

export class Selection {
  constructor(d) {
    this.grow = new Gradient(TRAITS.map(t => +(t === 'formula')), 0.25); this.die = new Gradient(TRAITS.map(t => (t === 'base' ? 0.07 : 0)), 0.08);
    this.waited = this.births = 0;
    if (d) { [this.waited, this.births] = d.w; [this.grow.D, this.grow.v, this.die.D, this.die.v] = d.m; }
  }
  // seen: [{ x: traits, did: { t, tg, up, dead } }], in minutes lived, minutes spent growing, copies made and deaths
  learn(seen, waited, births) {
    this.grow.fade(); this.die.fade();
    this.waited = this.waited * FADE + waited; this.births = this.births * FADE + births;
    for (const { x, did } of seen) {
      if (did.tg > 0.5) this.grow.see(x, did.up / did.tg, 1 / (0.04 * (1 + 4 / did.tg)));
      if (did.t > 0.5) this.die.see(x, did.dead / did.t, did.t / 0.1); // deaths are counts, so evidence grows with time lived
    }
  }
  // Minutes a full-grown cell waits for room to divide: the fuller the pool, the more survival matters
  get wait() { return this.waited / (this.births + 1); }
  // Negative growth predictions penalize fitness. Only positive growth incurs a division wait.
  judge(rng) {
    const g = this.grow.read(rng), d = this.die.read(rng), wait = this.wait;
    return x => {
      const growth = dot(g, x);
      const adjusted = growth > 0 ? growth / (1 + growth * wait) : growth;
      return adjusted - Math.max(0, dot(d, x));
    };
  }
  save() { const r = a => a.map(x => +x.toPrecision(5)); return { w: r([this.waited, this.births]), m: [this.grow.D, this.grow.v, this.die.D, this.die.v].map(r) }; }
}
