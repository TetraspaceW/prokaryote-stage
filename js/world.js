// The pool: a vertical slice of shallow vent water, sunlit on top, hot and sulfidic below.
import { Rng, clamp, TAU, angDiff, hashStr, smooth } from './util.js';
import { CHEM, IX, NF, heatDrive } from './chem.js';
import { live, newCell, speedAt, comfort, fit, AA, GLC, rim } from './cell.js';
import { newSpecies, mutate, dress } from './species.js';
import { AGENTS, WALLS } from './parts.js';

export const W = 320, H = 210, GS = 2.5, GX = 128, GY = 84;
const HX = Math.ceil(W / 8), HY = Math.ceil(H / 8), NONE = []; // neighbour grid, 8 um squares
const HOLDS = CHEM.map(c => 8 * (c.rich || 1)); // units of each compound in one grid square at concentration 1
const NPC_CAP = 150;

// A cell is a rod: a line of half-length halfOf(c) along its heading, with a round cap on each end. Cells have no
// top size, so anything asking what touches one has to ask about the whole line, not just its middle.
const halfOf = c => c.sp.ph.sh.l / 2 * (1 + c.grow * 0.8);
const reachOf = c => halfOf(c) + c.sp.ph.radius;
// Distance from a point to a cell's line
function lineDist(c, x, y) {
  const h = halfOf(c), cs = Math.cos(c.dir), sn = Math.sin(c.dir), dx = x - c.x, dy = y - c.y, t = clamp(dx * cs + dy * sn, -h, h);
  return Math.hypot(dx - cs * t, dy - sn * t);
}
// Shortest step from a's line to b's, as [dx, dy, length]. Lines that cross part sideways, towards b's middle.
function between(a, b) {
  const la = halfOf(a), lb = halfOf(b), ax = Math.cos(a.dir), ay = Math.sin(a.dir), bx = Math.cos(b.dir), by = Math.sin(b.dir);
  const rx = b.x - a.x, ry = b.y - a.y, dot = ax * bx + ay * by, ra = rx * ax + ry * ay, rb = rx * bx + ry * by, den = 1 - dot * dot;
  let s = den > 1e-6 ? clamp((ra - rb * dot) / den, -la, la) : clamp(ra, -la, la), t = s * dot - rb;
  if (t < -lb || t > lb) { t = clamp(t, -lb, lb); s = clamp(ra + t * dot, -la, la); }
  const dx = rx + bx * t - ax * s, dy = ry + by * t - ay * s, d = Math.hypot(dx, dy);
  if (d > 1e-6) return [dx, dy, d];
  const side = rx * -ay + ry * ax < 0 ? -1e-6 : 1e-6; return [-ay * side, ax * side, 1e-6];
}

export class World {
  constructor(seed) {
    this.seed = seed;
    this.rng = Rng(hashStr(seed + '/world'));
    const r = this.rng, flip = r() < 0.5;
    const fx = x => (flip ? W - x : x);
    this.vents = [
      { x: fx(48 + r.range(-8, 8)), k: 'alk', T: 74, pH: 3.1, h: 52 },
      { x: fx(104 + r.range(-8, 8)), k: 'alk', T: 40, pH: 1.7, h: 26 },
      { x: fx(236 + r.range(-8, 8)), k: 'acid', T: 98, pH: -3.4, h: 60 },
      { x: fx(288 + r.range(-6, 6)), k: 'acid', T: 62, pH: -2.3, h: 32 },
    ];
    for (const v of this.vents) v.y = H - 9 - v.h;
    this.flip = flip;
    this.t = 0; this.fieldT = 0; this.o2 = 0;
    this.F = Array.from({ length: NF }, () => new Float32Array(GX * GY));
    this.B = Array.from({ length: NF }, () => new Float32Array(GX * GY));
    this.tmp = new Float32Array(GX * GY);
    this.Tg = new Float32Array(GX * GY); this.Pg = new Float32Array(GX * GY); this.Lg = new Float32Array(GX * GY);
    this.floorT = Float32Array.from({ length: W * 2 + 2 }, (_, i) => this.floorY(i / 2));
    this.due = new Float32Array(NF); this.turn = 0; this.tick = 0;
    this.makeSolids(); this.makeClimate();
    for (let i = 0; i < NF; i++) this.F[i].set(this.B[i]);
    this.wells = []; this.flakes = []; this.puffs = []; this.cells = []; this.species = []; this.fx = []; this.sounds = [];
    for (let i = 0; i < 24; i++) this.spawnWell(true);
    for (let i = 0; i < 46; i++) this.spawnFlake(r.range(0, W), r.range(4, H - 14), r() < 0.5 ? 'sugar' : 'protein', r.range(10, 34));
    this.player = null; this.log = []; this.all = []; this.longest = 0; this.found = []; this.head = new Int32Array(HX * HY); this.link = new Int32Array(256);
    this.menace = 0; // how boldly hunters treat the player; rises over the first generations
    this.conj = {}; this.eaten = 0;
  }

  floorY(x) {
    const s = this.vents[0].x * 0.13;
    let y = H - 9 - 3.2 * Math.sin(x * 0.045 + s) - 1.6 * Math.sin(x * 0.13 + 2 * s);
    for (const v of this.vents) y -= v.h * Math.exp(-(((x - v.x) / 5.6) ** 2)) * 0.96 + v.h * 0.18 * Math.exp(-(((x - v.x) / 19) ** 2));
    return y;
  }

  floorAt(x) { const u = clamp(x, 0, W) * 2, i = u | 0; return this.floorT[i] + (this.floorT[i + 1] - this.floorT[i]) * (u - i); } // table lookup for per-step use

  makeSolids() {
    const r = this.rng, s = this.solids = [];
    for (let x = -4; x < W + 4;) {
      const y = this.floorY(x), slope = Math.abs(this.floorY(x + 1) - this.floorY(x - 1)) / 2;
      const R = r.range(3, 5.4) / (1 + slope * 0.13);
      s.push({ x, y: y + R * 0.85, r: R, k: 'rock', seed: r() * 999 });
      x += R * 1.15 / Math.sqrt(1 + slope * slope);
    }
    for (let i = 0; i < 34; i++) {
      const x = r.range(8, W - 8), y = r.range(14, H - 30), R = r.range(1.6, 4.6);
      if (y > this.floorY(x) - 10 || s.some(o => Math.hypot(o.x - x, o.y - y) < o.r + R + 7)) continue;
      s.push({ x, y, r: R, k: r() < 0.3 ? 'pyrite' : r() < 0.5 ? 'clay' : 'quartz', seed: r() * 999 });
    }
    this.solidGrid = new Map();
    s.forEach((o, i) => {
      for (let gx = Math.floor((o.x - o.r - 3) / 10); gx <= (o.x + o.r + 3) / 10; gx++) for (let gy = Math.floor((o.y - o.r - 3) / 10); gy <= (o.y + o.r + 3) / 10; gy++) {
        const k = gx * 1000 + gy; if (!this.solidGrid.has(k)) this.solidGrid.set(k, []); this.solidGrid.get(k).push(i);
      }
    });
  }

  makeClimate() {
    const B = this.B, n1 = (x, y) => 0.5 + 0.25 * Math.sin(x * 0.05 + y * 0.03) + 0.25 * Math.sin(x * 0.021 - y * 0.06 + 2);
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const x = (i + 0.5) * GS, y = (j + 0.5) * GS, k = j * GX + i, d = y / H;
      let T = 21 + 17 * Math.pow(d, 1.5), pH = 7.3, alk = 0, acid = 0;
      for (const v of this.vents) {
        const dy = y - v.y, q = Math.hypot(x - v.x, dy * (dy < 0 ? 0.55 : 0.75));
        T += v.T * Math.exp(-q / 17) * 0.86; pH += v.pH * Math.exp(-q / 34);
        if (v.k === 'alk') alk += Math.exp(-q / 30) * v.T / 74; else acid += Math.exp(-q / 34) * v.T / 98;
      }
      const light = Math.exp(-3.3 * d) * 1.06, n = n1(x, y);
      this.Tg[k] = T; this.Pg[k] = pH; this.Lg[k] = clamp(light);
      const set = (id, v) => { B[IX[id]][k] = clamp(v, 0, 1.2); };
      set('co2', 0.34 + 0.3 * acid + 0.12 * alk + 0.06 * n);
      set('o2', 0.2 * Math.exp(-d * 9) + 0.02);
      set('nh3', 0.13 + 0.1 * n + 0.34 * alk + 0.1 * acid);
      set('glc', 0.03 + 0.03 * n);
      set('aa', 0.03 + 0.03 * (1 - n) + 0.03 * alk);
      set('ace', 0.05 + 0.34 * alk);
      set('ch4', 0.03 + 0.5 * alk);
      set('h2s', 0.02 + 0.75 * acid + 0.1 * smooth(0.55, 1, d));
      set('so4', 0.24 * Math.exp(-d * 2.4) + 0.08 + 0.06 * acid);
      set('h2', 0.01 + 0.85 * alk + 0.1 * acid + 0.03 * smooth(0.7, 1, d)); // rock and hot water make it under the white chimneys
      set('n2', 0.42);
      set('no3', 0.32 * Math.exp(-d * 3.6) + 0.015);
    }
  }

  cellIx(x, y) { return clamp(Math.floor(y / GS), 0, GY - 1) * GX + clamp(Math.floor(x / GS), 0, GX - 1); }
  sample(A, x, y) {
    const u = clamp(x / GS - 0.5, 0, GX - 1.001), v = clamp(y / GS - 0.5, 0, GY - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * GX + i;
    return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + GX] * (1 - a) + A[k + GX + 1] * a) * b;
  }
  T(x, y) { return this.sample(this.Tg, x, y); }
  pH(x, y) { return this.sample(this.Pg, x, y); }
  light(x, y) { return this.sample(this.Lg, x, y); }
  conc(i, x, y) { return this.sample(this.F[i], x, y); }
  climate(x, y) { return { T: this.T(x, y), pH: this.pH(x, y), light: this.light(x, y), c: Array.from({ length: NF }, (_, i) => this.sample(this.B[i], x, y)) }; }
  add(i, x, y, amt) { const k = this.cellIx(x, y); this.F[i][k] = clamp(this.F[i][k] + amt / HOLDS[i], 0, 2.5); }
  envAt(x, y) {
    const w = this, k = this.cellIx(x, y); // one set of bilinear weights serves every field at this spot
    const u = clamp(x / GS - 0.5, 0, GX - 1.001), v = clamp(y / GS - 0.5, 0, GY - 1.001), q = (v | 0) * GX + (u | 0), a = u - (u | 0), b = v - (v | 0);
    const w0 = (1 - a) * (1 - b), w1 = a * (1 - b), w2 = (1 - a) * b, w3 = a * b, at = A => A[q] * w0 + A[q + 1] * w1 + A[q + GX] * w2 + A[q + GX + 1] * w3;
    return { T: at(w.Tg), pH: at(w.Pg), light: at(w.Lg), conc: i => at(w.F[i]), avail: i => w.F[i][k] * HOLDS[i], give: (i, a) => { w.F[i][k] = clamp(w.F[i][k] + a / HOLDS[i], 0, 2.5); } };
  }
  zone(x, y) {
    let near = null, bd = 34;
    for (const v of this.vents) { const d = Math.hypot(x - v.x, (y - v.y) * (y < v.y ? 0.7 : 0.6)); if (d < bd) { bd = d; near = v; } }
    if (near) return near.k === 'alk' ? 'Alkaline chimney' : 'Black smoker';
    if (y < H * 0.24) return 'Sunlit shallows';
    if (y > H * 0.8) return 'Sediment';
    return y > H * 0.52 ? 'Dim water' : 'Mid-water';
  }

  // Patches of dissolved food well up slowly, so nothing pops into view.
  spawnWell(old) {
    const r = this.rng;
    const kind = r.weighted(['glc', 'aa', 'nh3', 'ace', 'no3'], k => ({ glc: 8.5, aa: 5, nh3: 1.3, ace: 0.8, no3: 0.7 }[k]));
    const x = r.range(8, W - 8), y = r.range(8, this.floorY(clamp(x, 8, W - 8)) - 4);
    const w = { i: IX[kind], x, y, r: r.range(6, 11), left: r.range(120, 260), dx: r.range(-0.3, 0.3), dy: r.range(-0.2, 0.2) };
    this.wells.push(w);
    if (old) { this.pour(w, w.left * 0.75); w.left *= 0.25; }
  }
  pour(w, amt) {
    const n = Math.ceil(w.r / GS * 1.6); let sum = 0; const ks = [];
    const ci = Math.floor(w.x / GS), cj = Math.floor(w.y / GS);
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
      const gi = ci + i, gj = cj + j; if (gi < 0 || gj < 0 || gi >= GX || gj >= GY) continue;
      const g = Math.exp(-((i * i + j * j) * GS * GS) / (w.r * w.r)); sum += g; ks.push([gj * GX + gi, g]);
    }
    for (const [k, g] of ks) this.F[w.i][k] = clamp(this.F[w.i][k] + amt * g / sum / HOLDS[w.i], 0, 1.3);
  }
  spawnFlake(x, y, k, m) { if (this.flakes.length < 110) this.flakes.push({ x, y, k, m, m0: m, a: this.rng() * TAU, seed: this.rng() * 999, w: this.rng.range(-0.2, 0.2), dig: 0 }); }

  // Diffusion and drift back to the baseline, for one compound
  diffuse(i, dt) {
    const F = this.F[i], B = this.B[i], G = this.tmp, gas = CHEM[i].gas, D = 0.16 * dt * (gas ? 2.4 : 1) * (CHEM[i].quick ? 1.25 : 1), k0 = (i === GLC || i === AA ? 0.004 : gas ? 0.035 : 0.02) * dt, keep = 1 - 4 * D - k0, X = GX - 1;
    for (let j = 0; j < GY; j++) {
      const r = j * GX, up = j ? -GX : 0, dn = j < GY - 1 ? GX : 0;
      G[r] = keep * F[r] + D * (F[r + up] + F[r + dn] + F[r] + F[r + 1]) + k0 * B[r];
      for (let k = r + 1, e = r + X; k < e; k++) G[k] = keep * F[k] + D * (F[k + up] + F[k + dn] + F[k - 1] + F[k + 1]) + k0 * B[k];
      const q = r + X; G[q] = keep * F[q] + D * (F[q + up] + F[q + dn] + F[q - 1] + F[q]) + k0 * B[q];
    }
    this.F[i] = G; this.tmp = F;
  }
  // Compounds take turns, so every step does a little instead of every fifth of a second doing it all
  stepFields(dt) {
    for (let i = 0; i < NF; i++) this.due[i] += dt;
    for (let n = Math.ceil(NF * dt / 0.22); n > 0; n--) { const i = this.turn = (this.turn + 1) % NF; if (this.due[i] > 0) { this.diffuse(i, Math.min(this.due[i], 0.5)); this.due[i] = 0; } }
  }
  upwell(dt) {
    for (const w of this.wells) { const p = Math.min(w.left, 22 * dt); this.pour(w, p); w.left -= p; w.x += w.dx * dt; w.y += w.dy * dt; }
    this.wells = this.wells.filter(w => w.left > 0);
    // Standing stock of food is regulated, so the pool neither starves nor turns to soup.
    let stock = 0; const g = this.F[GLC], h = this.F[AA];
    for (let k = 0; k < g.length; k += 3) stock += g[k] + h[k];
    this.stock = stock * 3 / g.length;
    if (this.stock < 0.27 && this.wells.length < 16) this.spawnWell();
    if (this.flakes.length < 40 && this.rng() < 0.5) this.spawnFlake(this.rng.range(4, W - 4), 1, this.rng() < 0.5 ? 'sugar' : 'protein', this.rng.range(10, 34));
  }

  flow(x, y) {
    const t = this.t * 0.05;
    let u = 0.75 * Math.sin(y * 0.047 + t) * Math.cos(x * 0.021 - t * 0.7), v = 0.6 * Math.cos(x * 0.043 - t) * Math.sin(y * 0.03);
    for (const s of this.vents) { const dx = x - s.x, up = s.y + 5 - y; if (up > 0 && up < 80 && Math.abs(dx) < 16) { const g = Math.exp(-(dx * dx) / (14 + up)) * (1 - up / 80); v -= 4.4 * g; u += dx * 0.07 * g; } }
    return [u, v];
  }

  solidsNear(x, y) { return this.solidGrid.get(Math.floor(x / 10) * 1000 + Math.floor(y / 10)) || NONE; }

  hitSolids(c) {
    const ph = c.sp.ph, R = ph.radius, l = halfOf(c);
    // Grid squares reach 3 um past each rock, so a short cell in an empty square cannot be touching one
    if (l + R > 3 || this.solidsNear(c.x, c.y) !== NONE) this.pushOut(c, R, l);
    c.x = clamp(c.x, R + 0.4, W - R - 0.4); c.y = clamp(c.y, R + 0.6, Math.min(H - 6, this.floorAt(c.x) + 1.5));
  }
  pushOut(c, R, l) {
    const cs = Math.cos(c.dir), sn = Math.sin(c.dir);
    const n = l < 0.15 ? 0 : Math.ceil(l / 1.5); // enough points that no rock fits between two
    for (let o = -n; o <= n; o++) {
      const at = n ? l * o / n : 0, px = c.x + cs * at, py = c.y + sn * at;
      for (const i of this.solidsNear(px, py)) {
        const s = this.solids[i], dx = px - s.x, dy = py - s.y, d = Math.hypot(dx, dy) || 0.01, m = s.r + R - d;
        if (m > 0) { c.x += dx / d * m; c.y += dy / d * m; c.touch = i; }
      }
    }
  }

  populate(ring) {
    while (this.species.filter(s => !s.kin).length < 9) this.addSpecies(ring);
    this.balancePop(true);
  }
  addSpecies(ring, home) {
    const r = this.rng, spots = [[0.3, 0.08], [0.7, 0.12], [0.5, 0.35], [0.2, 0.45], [0.8, 0.5], ...this.vents.map(v => [v.x / W, (v.y - 6) / H]), [0.5, 0.7]];
    const taken = this.species.filter(s => !s.kin).map(s => s.home.k);
    let k = r.int(0, spots.length - 1);
    for (let i = 0; i < 6 && taken.includes(k); i++) k = r.int(0, spots.length - 1);
    if (home) k = home.k;
    const x = clamp(spots[k][0] * W + r.range(-14, 14), 6, W - 6), y = clamp(spots[k][1] * H + r.range(-10, 10), 6, this.floorY(x) - 6);
    const sp = newSpecies(r, this.climate(x, y), ring, { k, x, y });
    this.species.push(sp);
    return sp;
  }
  spotFor(sp, far) {
    const r = this.rng;
    for (let i = 0; i < 24; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 52, x = clamp(sp.home.x + Math.cos(a) * d * 1.3, 4, W - 4), y = clamp(sp.home.y + Math.sin(a) * d, 4, this.floorY(x) - 3);
      if (far && this.player && Math.hypot(x - this.player.x, y - this.player.y) < 48) continue;
      if (i < 12 && comfort(sp.ph, this.T(x, y), this.pH(x, y)) < 0.5) continue;
      if (this.solidsNear(x, y).some(q => Math.hypot(this.solids[q].x - x, this.solids[q].y - y) < this.solids[q].r + 1.5)) continue;
      return [x, y];
    }
    return null;
  }
  balancePop(first) {
    const wild = this.species.filter(s => !s.kin);
    const n = {}; for (const c of this.cells) n[c.sp.id] = (n[c.sp.id] || 0) + 1;
    for (const s of wild) {
      const want = first ? this.rng.int(11, 16) : 7;
      for (let i = n[s.id] || 0; i < want && this.cells.length < NPC_CAP; i++) {
        const p = this.spotFor(s, !first); if (!p) break;
        const c = newCell(s, p[0], p[1], this.rng); c.gAA = s.ph.cost.aa * this.rng() * 0.7; c.gGlc = s.ph.cost.glc * this.rng() * 0.7; this.cells.push(c);
      }
    }
  }
  census() { const n = {}; for (const c of this.cells) n[c.sp.id] = (n[c.sp.id] || 0) + 1; return n; }

  // Between generations everyone else evolves too.
  evolve(ring) {
    const r = this.rng, news = [], n = this.census();
    const wild = this.species.filter(s => !s.kin);
    for (const s of wild) {
      s.last = s.pop || 0; s.pop = n[s.id] || 0;
      const at = this.climate(s.home.x, s.home.y), how = mutate(s, r, at, ring);
      if (how) news.push({ sp: s.name, id: s.id, text: how });
    }
    const weak = wild.filter(s => s.age > 2).sort((a, b) => (a.pop + a.fit * 3) - (b.pop + b.fit * 3))[0];
    if (weak && r() < 0.5) {
      this.species = this.species.filter(s => s !== weak);
      this.cells = this.cells.filter(c => c.sp !== weak);
      news.unshift({ sp: weak.name, id: weak.id, text: 'went extinct' });
      const nu = this.addSpecies(ring); news.push({ sp: nu.name, id: nu.id, text: 'colonised its ' + this.zone(nu.home.x, nu.home.y).toLowerCase() + ' niche' });
    }
    // cells keep living, but on their updated genome
    for (const c of this.cells) if (!c.sp.kin) { c.hp = Math.min(c.hp, c.sp.ph.hpMax); c.gAA = Math.min(c.gAA, c.sp.ph.cost.aa * 0.9); c.gGlc = Math.min(c.gGlc, c.sp.ph.cost.glc * 0.9); c.grow = 0; }
    this.balancePop(false);
    return this.log = news;
  }

  say(kind, x, y, o = {}) { this.fx.push({ kind, x, y, t: 0, ...o }); if (this.fx.length > 80) this.fx.shift(); }

  secrete(c, k) {
    const sec = c.sp.ph.sec[k]; if (!sec || c.cd > 0) return false;
    const A = { cost: Object.fromEntries(Object.entries(AGENTS[sec.p.agent].cost).map(([q, v]) => [q, v * (0.7 + 0.3 * sec.n)])) };
    if (c.atp < A.cost.atp || c.st[AA] < (A.cost.aa || 0) || c.st[GLC] < (A.cost.glc || 0)) return false;
    c.atp -= A.cost.atp; c.st[AA] -= A.cost.aa || 0; c.st[GLC] -= A.cost.glc || 0;
    const p = sec.p, f = fit(p, this.T(c.x, c.y), this.pH(c.x, c.y));
    c.cd = 0.9 / (0.6 + 0.4 * f);
    if (p.agent === 'slime') { c.shield = Math.max(c.shield, 7 * sec.power * (0.4 + 0.6 * f)); this.puffs.push({ x: c.x, y: c.y, vx: 0, vy: 0, r: 1.4, t: 0, life: 9, agent: 'slime', pow: sec.power, sp: c.sp, c }); }
    else {
      const q = rim(c.sp.ph.sh, sec.s, 0.3), cs = Math.cos(c.dir), sn = Math.sin(c.dir), aim = c.aim !== undefined ? c.aim : c.dir;
      this.puffs.push({ x: c.x + q.x * cs - q.y * sn, y: c.y + q.x * sn + q.y * cs, vx: Math.cos(aim) * 9, vy: Math.sin(aim) * 9, r: 0.7, t: 0, life: 4.5, agent: p.agent, pow: sec.power * (0.35 + 0.65 * f), sp: c.sp, c });
    }
    return true;
  }

  damage(c, amt, by, why) {
    if (c === this.player) amt *= 0.35 + 0.65 * this.menace;
    if (c.shield > 0) { c.shield -= amt * 0.16; amt *= 0.22; }
    c.hp -= amt; c.flash = Math.min(1, c.flash + amt * 0.12); c.why = why;
    if (c.hp <= 0 && by && by.sp !== c.sp) c.killer = by;
  }

  lyse(c) {
    c.dead = true; c.sp.deaths = (c.sp.deaths || 0) + 1;
    if (c.killer) { c.killer.sp.kills = (c.killer.sp.kills || 0) + 1; if (c.killer === this.player) this.kills = (this.kills || 0) + 1; }
    for (let i = 0; i < NF; i++) this.pour({ i, x: c.x, y: c.y, r: 3 }, c.st[i]);
    this.pour({ i: AA, x: c.x, y: c.y, r: 3.5 }, 6 + c.gAA + c.sp.ph.cost.aa * 0.35); this.pour({ i: GLC, x: c.x, y: c.y, r: 3.5 }, 4 + c.gGlc + c.sp.ph.cost.glc * 0.35);
    this.spawnFlake(c.x, c.y, 'protein', c.sp.ph.cost.aa * 0.5); this.spawnFlake(c.x + 1, c.y + 0.6, 'sugar', 5 + c.sp.ph.cost.glc * 0.5);
    this.say('lyse', c.x, c.y, { hue: c.sp.hue, r: c.sp.ph.L });
  }

  attach(c) {
    if (c.hold) { this.release(c); return null; }
    const ph = c.sp.ph; if (!ph.reach) return false;
    let best = null, bd = ph.reach + ph.L / 2;
    for (const o of this.cells.concat(this.player || [])) if (o !== c && !o.dead && !(c === this.player && o.sp === c.sp)) { const d = Math.hypot(o.x - c.x, o.y - c.y) - o.sp.ph.L / 2; if (d < bd) { bd = d; best = { cell: o, d: Math.hypot(o.x - c.x, o.y - c.y) }; } }
    for (const g of [-1, 0, 1]) for (const h of [-1, 0, 1]) for (const i of this.solidsNear(c.x + g * 6, c.y + h * 6)) { const s = this.solids[i], d = Math.hypot(s.x - c.x, s.y - c.y) - s.r; if (d < bd - 0.8) { bd = d; best = { solid: i, a: Math.atan2(c.y - s.y, c.x - s.x) }; } }
    if (!best) return false;
    c.hold = { ...best, t: 0 }; return best.cell ? 'cell' : 'solid';
  }
  release(c) { c.hold = null; }

  // Gifts of the late stage: a soft-walled cell can wrap itself around a smaller one.
  engulf(c) {
    const ph = c.sp.ph; if (c.meal || c.atp < 6) return 'tired';
    let best = null, bd = 1e9;
    for (const o of this.near(c.x, c.y, reachOf(c) + this.longest + 1)) { if (o === c || o.dead || o.sp === c.sp) continue; const d = between(c, o)[2] - ph.sh.r - o.sp.ph.sh.r; if (d < bd) { bd = d; best = o; } }
    if (!best || bd > 0.9) return 'none';
    if (best.sp.ph.V > ph.V * 0.85) return 'big';
    if (c.sp.g.wall.nm > 14) return 'wall';
    c.atp -= 5; c.meal = { o: best, t: 0 }; best.held = true; c.hold = null; return 'ok';
  }
  digest(c, dt) {
    const m = c.meal; if (!m) return; m.t += dt / 1.8; const o = m.o, k = Math.min(1, dt * 5);
    if (o.dead) { c.meal = null; return; }
    o.x += (c.x - o.x) * k; o.y += (c.y - o.y) * k; o.sunk = clamp(m.t);
    if (m.t >= 1) {
      const co = o.sp.ph.cost; o.dead = true; c.meal = null; this.eaten++; o.sp.deaths = (o.sp.deaths || 0) + 1;
      c.st[AA] = Math.min(c.sp.ph.caps[AA], c.st[AA] + co.aa * 0.8 + o.gAA); c.st[GLC] = Math.min(c.sp.ph.caps[GLC], c.st[GLC] + co.glc * 0.8 + o.gGlc);
      const f = Math.min(1 - c.grow, 0.25); c.gAA = Math.min(c.sp.ph.cost.aa, c.gAA + f * c.sp.ph.cost.aa); c.gGlc = Math.min(c.sp.ph.cost.glc, c.gGlc + f * c.sp.ph.cost.glc);
      this.say('gulp', c.x, c.y);
    }
  }

  moveCell(c, dt) {
    const ph = c.sp.ph, r = Math.random;
    let sp = 0;
    if (c.thrust > 0 && !(c.hold && c.hold.solid !== undefined)) {
      if (!(c.topT > this.t) || c.topPh !== ph) { // how well the motors run here changes slowly; look again a few times a second
        const T = this.T(c.x, c.y), pH = this.pH(c.x, c.y); let F = 0, tot = 0; for (const m of ph.mov) { F += m.F * (0.25 + 0.75 * fit(m.p, T, pH)); tot += m.F; }
        c.top = speedAt(ph, T, tot ? F / tot : 1); c.idle = speedAt(ph, T, 0); c.topT = this.t + 0.15; c.topPh = ph;
      }
      sp = (c.atp > 0.5 ? c.top : c.idle) * c.thrust;
      if (c.slow > 0) sp *= 0.4;
      if (c.hold && c.hold.cell) sp *= 0.6;
    }
    const turn = (ph.F ? 4.2 : 2.4) / (0.7 + ph.L * 0.35), d = angDiff(c.dir, c.want);
    if (c.thrust > 0 || c.turning) c.dir += clamp(d, -turn * dt, turn * dt);
    c.dir += (r() - 0.5) * 0.9 * Math.sqrt(dt) / ph.L; // Brownian tumbling
    const go = sp * (c.thrust > 0 ? clamp(Math.cos(d) * 0.7 + 0.45, 0.15) : 0);
    const [u, v] = this.flow(c.x, c.y), jig = 0.55 / ph.a * Math.sqrt(dt);
    c.vx = Math.cos(c.dir) * go + u + (c.px || 0); c.vy = Math.sin(c.dir) * go + v + (c.py || 0); c.px = c.py = 0;
    c.speed = go;
    c.x += c.vx * dt + (r() - 0.5) * jig; c.y += c.vy * dt + (r() - 0.5) * jig;
    c.phase += dt * (c.thrust > 0 && c.atp > 0.5 ? 13 : 1.2);
    c.slow = Math.max(0, c.slow - dt); c.cd = Math.max(0, c.cd - dt); c.shield = Math.max(0, c.shield - dt * 0.6); c.flash = Math.max(0, c.flash - dt * 2.5);
    if (c.hold) this.holdOn(c, dt);
    this.hitSolids(c);
  }
  holdOn(c, dt) {
    const h = c.hold, ph = c.sp.ph; h.t += dt;
    if (h.solid !== undefined) {
      const s = this.solids[h.solid], R = s.r + ph.radius + Math.min(0.5, ph.reach * 0.2);
      if (c.thrust > 0) h.a += clamp(Math.sin(c.want - h.a), -1, 1) * dt * 2.2 / s.r; // crawl along the surface
      const tx = s.x + Math.cos(h.a) * R, ty = s.y + Math.sin(h.a) * R, k = 1 - Math.exp(-dt * 5);
      c.x += (tx - c.x) * k; c.y += (ty - c.y) * k;
      if (c.thrust > 0 && Math.cos(c.want - h.a) > 0.92 && h.t > 0.5) { h.pull = (h.pull || 0) + dt; if (h.pull > 0.35 + ph.grip * 0.3) c.hold = null; } else h.pull = 0;
    } else {
      const o = h.cell; if (o.dead) { c.hold = null; return; }
      const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy) || 0.01, L = (ph.L + o.sp.ph.L) * 0.42 + 0.25;
      if (d > L) { const m = (d - L) * Math.min(1, dt * 4); c.x += dx / d * m * 0.5; c.y += dy / d * m * 0.5; o.x -= dx / d * m * 0.5; o.y -= dy / d * m * 0.5; o.slow = Math.max(o.slow, 0.2); }
      if (d > L + ph.reach * 1.8 + ph.grip) c.hold = null;
      if (c === this.player && o.sp !== c.sp && !this.conj[o.sp.id] && h.t > 4) { this.conj[o.sp.id] = 1; this.say('conj', o.x, o.y, { sp: o.sp }); }
    }
  }

  think(c, dt) {
    // E. coli's own algorithm: keep going while things improve, tumble when they do not.
    const sp = c.sp, ph = sp.ph, w = this, rnd = Math.random;
    const T = w.T(c.x, c.y), pH = w.pH(c.x, c.y);
    let v = 2.6 * comfort(ph, T, pH);
    for (const i of ph.use) { const q = w.conc(i, c.x, c.y), hungry = 1 - c.st[i] / ph.caps[i]; v += (i === GLC || i === AA ? 1.5 : 0.8) * hungry * q / (q + 0.18); }
    if (ph.enz.some(e => e.p.source === 'light')) v += 1.6 * w.light(c.x, c.y);
    c.mem = c.mem === undefined ? v : c.mem + (v - c.mem) * (1 - Math.exp(-dt / 1.4));
    const better = v - c.mem;
    c.thrust = c.atp > ph.atpCap * 0.12 || !ph.F ? (ph.F ? 0.75 : 0.5) : 0;
    if (rnd() < dt * (better > 0.004 ? 0.18 : better < -0.004 ? 1.5 : 0.6)) c.want = c.dir + (rnd() - 0.5) * 3.8;
    if (c.y < 3) c.want = Math.PI / 2 + (rnd() - 0.5); if (c.touch !== undefined && rnd() < 0.3) { c.want += Math.PI * (0.6 + rnd() * 0.8); }
    c.touch = undefined;
    // hunters close in and let go
    if (sp.hunter && c.atp > ph.atpCap * 0.4) {
      let prey = null, bd = 13;
      for (const o of w.near(c.x, c.y, 13)) if (o.sp !== sp && !o.dead && !(o === w.player && w.menace < 0.15)) { const d = Math.hypot(o.x - c.x, o.y - c.y) * (o === w.player ? 1.25 : 1); if (d < bd && w.harm(ph.sec, o) > 0.6) { bd = d; prey = o; } }
      if (prey) {
        c.want = Math.atan2(prey.y - c.y, prey.x - c.x); c.thrust = 1;
        if (bd < 5.5 && rnd() < dt * 1.1) { c.aim = c.want; w.secrete(c, ph.sec.findIndex(s => s.p.agent !== 'slime')); }
      }
    } else if (ph.sec.length && c.flash > 0.3 && rnd() < 0.3) { const k = ph.sec.findIndex(s => s.p.agent === 'slime'); if (k >= 0) w.secrete(c, k); }
    if (c.flash > 0.4 && !sp.hunter) { c.thrust = 1; if (rnd() < dt * 2) c.want += (rnd() - 0.5) * 2; }
    if (ph.reach && !c.hold && better < 0 && c.comfort > 0.6 && rnd() < dt * 0.25) w.attach(c) === 'cell' && w.release(c);
    else if (c.hold && rnd() < dt * 0.05) w.release(c);
  }
  harm(sec, o) { let m = 0; for (const s of sec) m = Math.max(m, this.bite(s.p.agent, o)); return m; }
  bite(agent, c) {
    const g = c.sp.g;
    if (agent === 'bacteriocin') return 1.25 * 32 / (32 + g.wall.nm);
    if (agent === 'slime') return 0;
    return WALLS[g.wall.type].by === agent ? 1.35 : 0.1;
  }

  buildHash() {
    const all = this.all; all.length = 0; for (const c of this.cells) all.push(c); if (this.player && !this.player.dead) all.push(this.player);
    this.head.fill(-1); this.longest = 0; if (this.link.length < all.length) this.link = new Int32Array(all.length * 2);
    for (let i = 0; i < all.length; i++) { const c = all[i], k = clamp(c.y >> 3, 0, HY - 1) * HX + clamp(c.x >> 3, 0, HX - 1); c.ix = i; this.longest = Math.max(this.longest, reachOf(c)); this.link[i] = this.head[k]; this.head[k] = i; }
    return all;
  }
  near(x, y, r) {
    const out = this.found, x0 = clamp((x - r - 1) >> 3, 0, HX - 1), x1 = clamp((x + r + 1) >> 3, 0, HX - 1), y0 = clamp((y - r - 1) >> 3, 0, HY - 1), y1 = clamp((y + r + 1) >> 3, 0, HY - 1), all = this.all; out.length = 0;
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) for (let k = this.head[j * HX + i]; k >= 0; k = this.link[k]) { const c = all[k], dx = c.x - x, dy = c.y - y; if (dx * dx + dy * dy < r * r) out.push(c); }
    return out; // reused by the next call
  }

  collide(all) {
    for (const a of all) if (!a.rest) for (const b of this.near(a.x, a.y, reachOf(a) + this.longest)) {
      if (b === a || (!b.rest && a.ix > b.ix)) continue; // each pair once, whoever is awake does it
      const reach = a.sp.ph.radius + b.sp.ph.radius; if (Math.hypot(a.x - b.x, a.y - b.y) > halfOf(a) + halfOf(b) + reach) continue;
      const [dx, dy, d] = between(a, b), m = reach - d;
      if (m > 0) { const s = m / d * 0.4; a.x -= dx * s; a.y -= dy * s; b.x += dx * s; b.y += dy * s; }
      if (b === this.player) b.bump = a; if (a === this.player) a.bump = b;
    }
  }

  stepPuffs(dt) {
    for (const p of this.puffs) {
      p.t += dt; const k = Math.exp(-dt * 1.6); p.vx *= k; p.vy *= k;
      const [u, v] = this.flow(p.x, p.y); p.x += (p.vx + u) * dt; p.y += (p.vy + v) * dt;
      if (p.agent === 'slime') { p.r = Math.min(3, p.r + dt * 0.8); if (p.c && !p.c.dead && p.t < 6) { p.x += (p.c.x - p.x) * Math.min(1, dt * 3); p.y += (p.c.y - p.y) * Math.min(1, dt * 3); } }
      else p.r += dt * (1.5 / (0.6 + p.t * 0.5));
      const dose = p.pow * (1 - p.t / p.life) / (0.7 + 0.32 * p.r * p.r);
      for (const c of this.near(p.x, p.y, p.r + this.longest)) {
        if (c.sp === p.sp || c.dead) continue;
        const d = lineDist(c, p.x, p.y) - c.sp.ph.sh.r * 0.7; if (d > p.r) continue;
        if (p.agent === 'slime') c.slow = Math.max(c.slow, 0.5);
        else this.damage(c, 15 * dose * this.bite(p.agent, c) * dt, p.c, 'lysed by ' + AGENTS[p.agent].name.toLowerCase());
      }
      if (p.agent === 'protease' || p.agent === 'glycosidase' || p.agent === 'lysozyme') for (const f of this.flakes) {
        if (Math.hypot(f.x - p.x, f.y - p.y) > p.r + 1) continue;
        const good = (f.k === 'protein') === (p.agent === 'protease') ? (p.agent === 'lysozyme' ? 0.3 : 1) : 0.05;
        const m = Math.min(f.m, 11 * p.pow * good * dt); f.m -= m; f.dig = 0.3; this.pour({ i: f.k === 'protein' ? AA : GLC, x: f.x, y: f.y, r: 2.6 }, m * 1.9);
      }
    }
    this.puffs = this.puffs.filter(p => p.t < p.life);
  }

  divide(c) {
    const sp = c.sp, a = c.dir, L = sp.ph.L * 0.55;
    const d = newCell(sp, c.x - Math.cos(a) * L, c.y - Math.sin(a) * L); d.dir = a + Math.PI; d.want = d.dir;
    c.x += Math.cos(a) * L; c.y += Math.sin(a) * L;
    for (let i = 0; i < NF; i++) { c.st[i] *= 0.5; d.st[i] = c.st[i]; }
    c.atp *= 0.5; d.atp = c.atp; d.hp = c.hp; c.gAA = c.gGlc = c.grow = 0;
    this.say('split', c.x, c.y);
    return d;
  }

  step(dt) {
    this.t += dt; this.fieldT += dt;
    this.stepFields(dt); if (this.fieldT > 0.2) { this.upwell(this.fieldT); this.fieldT = 0; }
    // Far from whoever is being watched, cells take every third step, three times as long
    const eye = this.player || this.eye, turn = this.tick = (this.tick + 1) % 3, now = dt;
    const all = this.buildHash();
    for (const c of all) { c.lag = (c.lag || 0) + now; c.rest = !!eye && c !== eye && c.ix % 3 !== turn && ((c.x - eye.x) ** 2 > 3025 || Math.abs(c.y - eye.y) > 40) && !c.hold && !c.held; }
    this.collide(all);
    const kids = [];
    let kinN = 0; for (const c of this.cells) if (c.sp.kin) kinN++;
    for (const c of this.cells) {
      if (c.dead || c.rest) continue;
      const dt = Math.min(c.lag, 0.12); c.lag = 0; c.tick += dt; c.age += dt;
      if (c.tick > 0.2) {
        live(c, this.envAt(c.x, c.y), c.tick, { work: c.thrust && c.sp.ph.F ? c.sp.ph.F * 1.4 : 0, uptake: 0.75, growth: 0.45 });
        this.think(c, c.tick); c.tick = 0;
        if (c.grow >= 1) {
          if (this.cells.length + kids.length < NPC_CAP && !(c.sp.kin && kinN > 16)) { kids.push(this.divide(c)); c.sp.born = (c.sp.born || 0) + 1; if (c.sp.kin) kinN++; }
          else c.grow = 0.995, c.gAA *= 0.98;
        }
      }
      if (c.age > 320 && Math.random() < dt / 90) { c.hp = 0; c.why = 'old age'; }
      this.moveCell(c, dt);
      if (c.hp <= 0 && !c.dead) this.lyse(c);
    }
    if (kids.length) this.cells.push(...kids);
    this.cells = this.cells.filter(c => !c.dead);
    this.stepPuffs(dt);
    for (const f of this.flakes) {
      const [u, v] = this.flow(f.x, f.y); f.x += u * 0.7 * dt; f.y += (v * 0.7 + 0.32) * dt; f.a += f.w * dt; f.dig = Math.max(0, f.dig - dt);
      const fl = this.floorAt(f.x) - 0.6; if (f.y > fl) { f.y = fl; f.m -= dt * 0.12; }
      const leak = Math.min(f.m, 0.14 * dt); f.m -= leak * 0.5; this.add(f.k === 'protein' ? AA : GLC, f.x, f.y, leak * 2);
    }
    this.flakes = this.flakes.filter(f => f.m > 0.6 && f.x > -2 && f.x < W + 2);
    if ((this.popT = (this.popT || 0) + dt) > 6) { this.popT = 0; this.balancePop(false); }
    for (const e of this.fx) e.t += dt; this.fx = this.fx.filter(e => e.t < 3);
    const p = this.player;
    if (p && !p.dead) {
      p.age += dt;
      const env = this.envAt(p.x, p.y);
      live(p, env, dt, { work: p.thrust && p.sp.ph.F ? p.sp.ph.F * 1.1 : 0, trace: true });
      this.moveCell(p, dt);
      this.digest(p, dt);
      if (p.hp <= 0) this.lyse(p);
    }
  }
}
export { heatDrive, dress };
