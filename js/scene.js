// Draws everything alive or solid on the 2D canvas above the water shader.
import { Rng, TAU, clamp, lerp } from './util.js';
import { CHEM } from './chem.js';
import { labString } from './colour.js';
import { AGENTS, TYPES } from './parts.js';
import { flakeRadius } from './cell.js';
import { foodDirections } from './feeding.js';
import { FLAKE } from './world.js';
import { REGION } from './biomes.js';

import { spriteContext, bodySprite, draftSprite, drawTails, shade, virionR, drawVirion } from './draw.js';

const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const css = c => `rgb(${c.map(v => clamp(v, 0, 255) | 0).join(',')})`;
// Same colour ramp as the shader, for rocks and maps
export function waterColor(L, T, pH, silt = 0) {
  const s = [[8, 34, 46], [19, 77, 88], [60, 143, 138], [168, 224, 196]];
  let c = L < 0.14 ? mix(s[0], s[1], L / 0.14) : L < 0.45 ? mix(s[1], s[2], (L - 0.14) / 0.31) : mix(s[2], s[3], Math.min(1, (L - 0.45) / 0.5));
  c = mix(c, [84, 64, 43], silt * 0.49); c = mix(c, [56, 97, 158], clamp((18 - T) / 13) * 0.36);
  c = mix(c, [204, 77, 51], clamp((T - 40) / 60) * 0.62); c = mix(c, [107, 110, 41], clamp((6.4 - pH) / 2.6) * 0.38); return mix(c, [128, 102, 158], clamp((pH - 8.2) / 2.2) * 0.36);
}

const ROCK = { rock: [92, 104, 112], quartz: [206, 188, 196], clay: [156, 116, 112], pyrite: [214, 176, 78], carbonate: [214, 208, 190], salt: [232, 226, 232], ice: [186, 222, 240], chimney: [226, 216, 200], smoker: [112, 70, 54] };
function rockLook(w, s) {
  if (s.look) return s.look;
  const r = Rng(Math.floor(s.seed * 1000)), n = 8 + Math.floor(s.r), pts = [], at = w.climate(s.x, s.y), deep = [14, 44, 56];
  for (let i = 0; i < n; i++) { const a = (i + r() * 0.5) / n * TAU, q = s.r * r.range(0.88, 1.07); pts.push([Math.cos(a) * q, Math.sin(a) * q]); }
  const poly = (k, dx, dy) => { const p = new Path2D(); for (const [x, y] of pts) p.lineTo(x * k + dx, y * k + dy); p.closePath(); return p; };
  const c = mix(deep, ROCK[s.k], clamp(at.light * 1.1 + 0.3 + (at.T > 45 ? 0.15 : 0), 0.34, 1));
  return s.look = { body: poly(1, 0, 0), lit: poly(0.8, -s.r * 0.08, -s.r * 0.12), top: poly(0.5, -s.r * 0.2, -s.r * 0.26), a: css(mix(c, deep, 0.4)), b: css(c), t: css(mix(c, [255, 250, 230], 0.24)), k: css(mix(c, [6, 20, 28], 0.8)), specks: Array.from({ length: 5 + s.r * 2 | 0 }, () => { const a = r() * TAU, d = Math.sqrt(r()) * s.r * 0.75; return [Math.cos(a) * d, Math.sin(a) * d, r.range(0.06, 0.2)]; }) };
}

// A passable fissure in the sediment. The first solute in rockPlumes
// colours the crust. Regenerate the same broken rim on every visit.
function outletLook(s) {
  const r = Rng('seep/' + s.x + '/' + s.y), col = CHEM[s.i].col;
  const rim = new Path2D(), cleft = new Path2D(), grains = new Path2D(), tips = new Path2D();
  const ridge = [], angle = r.range(-0.76, 0.76);
  for (let j = -8; j <= 8; j++) {
    const scale = 1 - Math.abs(j) / 8;
    ridge.push({ x: j ? j * 0.38 + r.range(-0.12, 0.12) : 0, y: j ? r.range(-0.24, 0.24) : 0,
      width: scale * r.range(0.09, 0.3) });
  }
  for (const side of [-1, 1]) {
    for (const { x, y, width } of ridge) {
      const edge = y + side * width * r.range(0.55, 1.45), crust = r.range(0.15, 0.55);
      cleft.lineTo(x, edge);
      rim.lineTo(x, edge + side * crust);
      for (let j = 0; j < 5; j++) {
        const u = x + r.range(-0.18, 0.18), d = r() ** 2;
        const v = edge + side * (0.09 + d * crust * 2.2), a = (1 - 0.81 * d) * r.range(0.045, 0.09 + crust * 0.25);
        grains.moveTo(u - a, v); grains.lineTo(u - 0.45 * a, v - a);
        grains.lineTo(u + 0.68 * a, v - 0.8 * a); grains.lineTo(u + a, v + 0.35 * a);
        grains.lineTo(u - 0.15 * a, v + a); grains.closePath();
        tips.moveTo(u - a, v); tips.lineTo(u - 0.45 * a, v - a);
        tips.lineTo(u + 0.68 * a, v - 0.8 * a); tips.closePath();
      }
    }
    ridge.reverse();
  }
  rim.closePath(); cleft.closePath();
  // Give every delivered compound its own wisp along the tilted crack.
  const count = Math.max(3, s.compounds.length);
  const jets = Array.from({ length: count }, (_, n) => {
    const j = 6 + Math.round(4 * n / (count - 1)), i = s.compounds[n % s.compounds.length];
    const { x, y } = ridge[j], a = Math.cos(angle), b = Math.sin(angle);
    return { i, x: x * a - y * b, y: x * b + y * a, phase: r() * TAU, height: j === 8 ? 4.8 : r.range(3.1, 4.1) };
  });
  return { angle, col, rim, cleft, grains, tips, jets };
}

// A map of the regions around at.x, at.y, at.span um wide. Its colours are the water's own. known: the only regions to show, if not all
const DARK = [11, 33, 43];
export function paintMap(cv, w, at, marks, known) {
  const c = cv.getContext('2d'), k = cv.width / at.span, dots = known ? Math.ceil(Math.min(400, at.span / REGION * 26)) : 96, st = at.span / dots, x0 = at.x - at.span / 2, y0 = at.y - cv.height / k / 2, i0 = Math.floor(x0 / st) - 1, j0 = Math.floor(y0 / st) - 1, nx = dots + 3, ny = Math.ceil(cv.height / k / st) + 3;
  const key = [w.seed, i0, j0, st, ny, known && known.map(s => s.key)].join(), has = known && new Set(known); let b = cv.base;
  if (!b || b.key !== key) { // kept until the view has moved by one dot of it
    b = cv.base = document.createElement('canvas'); b.key = key; b.width = nx; b.height = ny; const q = b.getContext('2d'), im = q.createImageData(nx, ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const o = w.land.water((i0 + i + 0.5) * st, (j0 + j + 0.5) * st), l = w.land, dim = has ? l.hood.reduce((t, s, k) => t - (has.has(s) ? l.W[k] : 0), 1) : 0, col = mix(waterColor(o.light, o.T, o.pH, o.silt), DARK, clamp(dim)); im.data.set([col[0], col[1], col[2], 255], (j * nx + i) * 4); }
    q.putImageData(im, 0, 0);
  }
  c.imageSmoothingEnabled = true; c.drawImage(b, (i0 * st - x0) * k, (j0 * st - y0) * k, nx * st * k, ny * st * k);
  for (const m of marks) { c.beginPath(); c.arc((m.x - x0) * k, (m.y - y0) * k, m.r, 0, TAU); c.fillStyle = m.c; c.fill(); if (m.o) { c.strokeStyle = m.o; c.lineWidth = m.r * 0.45; c.stroke(); } }
}

export class Scene {
  constructor(cv) { this.cv = cv; this.c = spriteContext(cv); this.flakes = new WeakMap(); this.arrows = []; }
  // v = {x,y,ppu,cx,cy} in device pixels; v.res is the zoom the camera is heading for, which sprites are made for
  sx(v, x) { return (x - v.x) * v.ppu + v.cx; }
  sy(v, y) { return (y - v.y) * v.ppu + v.cy; }
  clear() { const c = this.c; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.clearRect(0, 0, this.cv.width, this.cv.height); }

  pool(w, v, o) {
    const c = this.c, cv = this.cv, p = v.ppu, see = (x, y, m) => { const a = this.sx(v, x), b = this.sy(v, y), q = m * p; return a > -q && b > -q && a < cv.width + q && b < cv.height + q; };
    const um = () => c.setTransform(p, 0, 0, p, v.cx - v.x * p, v.cy - v.y * p);
    um();
    for (const s of w.outlets) if (see(s.x, s.y, 5)) this.outlet(s, w.t, o.calm);
    for (const s of w.solids) if (see(s.x, s.y, s.r * 1.2)) {
      const k = rockLook(w, s); c.save(); c.translate(s.x, s.y); c.lineJoin = 'round'; c.strokeStyle = k.k; c.lineWidth = 0.26; c.stroke(k.body); c.fillStyle = k.a; c.fill(k.body); c.fillStyle = k.b; c.fill(k.lit); c.fillStyle = k.t; c.fill(k.top);
      c.fillStyle = k.k; c.globalAlpha = 0.28; c.beginPath(); for (const [x, y, r] of k.specks) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } c.fill(); c.restore();
    }
    for (const f of w.flakes) if (see(f.x, f.y, 3)) this.flake(f, v.res || p);
    for (const q of w.puffs) if (see(q.x, q.y, q.r + 1)) this.puff(q);
    this.virions(w.virions.filter(v => see(v.x, v.y, 1)));
    const me = w.player, shown = me && !me.dead && o.player !== false; // sprites are rationed, so the player's comes first
    if (shown) bodySprite(me.sp, Math.min(6, Math.floor(me.grow * 6 + 1e-6)), v.res || p);
    for (const q of w.cells) if (see(q.x, q.y, 5 + q.sp.ph.L)) this.cell(q, v, w, false, o);
    if (shown) this.cell(me, v, w, true, o);
    um(); for (const e of w.fx) if (see(e.x, e.y, 6)) this.effect(e, o);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  outlet(s, time, calm) {
    const c = this.c, k = s.look ??= outletLook(s);
    c.save(); c.translate(s.x, s.y); c.rotate(k.angle); c.lineJoin = 'round';
    c.lineWidth = 0.19; c.strokeStyle = '#12282da8'; c.stroke(k.rim);
    c.fillStyle = shade(k.col, -0.63); c.fill(k.rim);
    c.lineWidth = 0.14; c.strokeStyle = shade(k.col, -0.24); c.stroke(k.cleft);
    c.fillStyle = '#081e25'; c.fill(k.cleft);
    c.lineWidth = 0.07; c.strokeStyle = shade(k.col, -0.4); c.stroke(k.grains);
    c.fillStyle = shade(k.col, 0.38); c.fill(k.grains);
    c.fillStyle = shade(k.col, 0.81); c.fill(k.tips);

    // The crust remains when flow stops. Wisps follow fresh deliveries
    // on the swimming clock, so pausing freezes them with the water.
    if (time - s.lastRelease < 2) {
      c.rotate(-k.angle);
      for (const { i, x, y, phase, height } of k.jets) {
        const flow = clamp(2 - (time - (s.released[i] ?? -Infinity)));
        if (!flow) continue;
        const mist = c.createLinearGradient(0, y, 0, y - height);
        mist.addColorStop(0, shade(CHEM[i].col, 0.42));
        mist.addColorStop(0.55, labString(CHEM[i].lab, 0.58));
        mist.addColorStop(1, labString(CHEM[i].lab, 0));
        c.fillStyle = mist; c.globalAlpha = flow * 0.78;
        const t = phase + (calm ? 0 : time * 2), h = height + 0.25 * Math.sin(t);
        c.beginPath();
        for (let j = -20; j <= 20; j++) {
          const d = 1 - Math.abs(j) / 20, bend = 0.45 * d * Math.sin(t - d * 7);
          const width = (0.055 + 0.16 * d) * Math.sin(Math.PI * d);
          c.lineTo(x + bend + Math.sign(j) * width, y - d * h);
        }
        c.fill();
        // Small highlights follow the wisp back to its source. Use the
        // compound colour even when several streams share one fissure.
        c.fillStyle = CHEM[i].col; c.strokeStyle = '#faffffdd'; c.lineWidth = 0.034;
        for (let j = 0; j < 3; j++) {
          const d = (t / Math.PI + j / 3) % 1;
          c.globalAlpha = flow * (1 - d*d);
          c.beginPath();
          c.arc(x + 0.45*d*Math.sin(t - d*7), y - d*h, 0.07 + 0.045*d, 0, TAU);
          c.fill(); c.stroke();
        }
      }
    }
    c.restore();
  }

  // Debris rotates every frame but its mass changes slowly. Keep the
  // seeded shape and scale it until the outline needs a fresh stroke.
  flake(f, ppu) {
    if (f.m <= 0) return;
    // A single cell sheds much smaller pieces than a drifting aggregate.
    const r = flakeRadius(f), c = this.c;
    let s = this.flakes.get(f);
    if (!s || Math.abs(r - s.r) > 0.08 * r || ppu > s.ppu * 1.2) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 2 * Math.ceil((1.16 * r + 0.15) * ppu);
      const ctx = spriteContext(cv);
      ctx.setTransform(ppu, 0, 0, ppu, cv.width / 2, cv.height / 2);
      this.paintFlake(ctx, f, r);
      s = { cv, r, ppu }; this.flakes.set(f, s);
    }
    const width = s.cv.width * r / (s.r * s.ppu);
    c.save(); c.translate(f.x, f.y); c.rotate(f.a);
    c.drawImage(s.cv, -width / 2, -width / 2, width, width);
    if (f.dig > 0) {
      c.globalAlpha = f.dig * 2; c.strokeStyle = '#fff'; c.lineWidth = 0.06;
      c.beginPath(); c.arc(0, 0, r + 0.4 - f.dig, 0, TAU); c.stroke();
    }
    c.restore();
  }

  paintFlake(c, f, r) {
    const g = Rng(Math.floor(f.seed * 1000)), col = CHEM[FLAKE[f.k]].col;
    c.lineJoin = c.lineCap = 'round';
    // Fine, pale fibres distinguish sinking aggregates. The material
    // inside keeps the same shape and colour as an ordinary edible flake.
    if (f.snow) {
      const strand = Rng('snow/' + f.seed);
      c.fillStyle = '#dbf6ed40'; c.strokeStyle = '#d9f9e3ac'; c.lineWidth = r * 0.08;
      c.beginPath();
      for (let j = 0; j < 17; j++) {
        const q = TAU * j / 17, d = strand.range(0.7,1.14) * r;
        c.lineTo(Math.cos(q) * d, Math.sin(q) * d);
      }
      c.closePath(); c.fill(); c.stroke();
      c.beginPath();
      for (let j = 0; j < 6; j++) {
        const q = TAU * strand(), x = Math.cos(q) * r, y = Math.sin(q) * r;
        c.moveTo(-x, -y); c.quadraticCurveTo(y, -x, x, y);
      }
      c.stroke();
    }
    if (f.k === 'membrane') {
      // Follow both sides of the curled strip, spacing heads by arc length.
      const bend = g.range(0.46, 0.7), skew = g.range(-0.24, 0.24);
      const offset = (t, side) => {
        const x = 0.82 * t, y = bend * (t * t - 0.55) + skew * Math.sin(3 * t);
        const slope = (2 * bend * t + 3 * skew * Math.cos(3 * t)) / 0.82;
        const d = side * 0.135 / Math.hypot(1, slope);
        return [(x - d * slope) * r, (y + d) * r];
      };
      c.beginPath();
      for (let j = -32; j <= 32; j++) c.lineTo(...offset(j / 32, 0));
      c.strokeStyle = shade(col, -0.8); c.lineWidth = 0.51 * r; c.stroke();
      c.strokeStyle = shade(col, -0.36); c.lineWidth = 0.39 * r; c.stroke();
      c.fillStyle = col; c.beginPath();
      for (const side of [-1, 1]) {
        let last = null;
        for (let j = -64 + (side === 1 ? 4 : 0); j <= 64; j++) {
          const [x, y] = offset(j / 64, side);
          if (last && Math.hypot(x - last[0], y - last[1]) < 0.157 * r) continue;
          c.moveTo(x + 0.073 * r, y); c.arc(x, y, 0.073 * r, 0, TAU);
          last = [x, y];
        }
      }
      c.fill();
    } else if (f.k === 'dna') {
      // At cell scale the duplex reads as one long, tangled thread.
      const phase = g() * TAU, loops = g.range(3.4, 4.7);
      c.beginPath();
      for (let j = 0; j <= 140; j++) {
        const t = j / 140, a = phase + t * loops * TAU;
        const x = 1.38 * (t - 0.5) + 0.32 * Math.sin(a);
        const y = 0.25 * Math.sin(t * TAU + phase) + (0.43 + 0.19 * Math.cos(1.7 * a)) * Math.cos(a);
        c.lineTo(x * r, y * r);
      }
      c.lineWidth = 0.21 * r; c.strokeStyle = shade(col, -0.8); c.stroke();
      c.lineWidth = 0.115 * r; c.strokeStyle = col; c.stroke();
    } else if (f.k === 'sugar') {
      // Short side chains grow from different residues along the backbone.
      const phase = g() * TAU, beads = [];
      for (let j = 0; j < 7; j++) {
        const x = (j - 3) * 0.3, y = 0.17 * Math.sin(1.3 * j + phase);
        beads.push([x, y]);
        if (j === 1 || j === 3 || j === 5) {
          const sign = j === 3 ? 1 : -1, dx = g.range(-0.14, 0.14);
          beads.push([x + dx, y + sign * 0.3]);
          if (j !== 5) beads.push([x + dx + g.range(-0.2, 0.2), y + sign * 0.58]);
        }
      }
      for (const [fill, radius, shift] of [[shade(col, -0.7), 0.205, 0], [col, 0.155, 0], [shade(col, 0.55), 0.062, -0.05]]) {
        c.fillStyle = fill; c.beginPath();
        for (const [x, y] of beads) {
          c.moveTo((x + radius) * r, (y + shift) * r);
          c.arc(x * r, (y + shift) * r, radius * r, 0, TAU);
        }
        c.fill();
      }
    } else {
      c.scale(r, r); r = 1;
      const L = Array.from({ length: 9 }, () => { const a = g() * TAU, d = Math.sqrt(g()) * r * 0.75; return [Math.cos(a) * d, Math.sin(a) * d, r * g.range(0.22, 0.38)]; }); for (const [cl, e] of [[shade(col, -0.68), 0.08], [col, 0]]) { c.fillStyle = cl; c.beginPath(); for (const [x, y, q] of L) { c.moveTo(x + q + e, y); c.arc(x, y, q + e, 0, TAU); } c.fill(); } c.fillStyle = shade(col, 0.4); c.beginPath(); for (const [x, y, q] of L) { c.moveTo(x, y - q * 0.3); c.arc(x, y - q * 0.3, q * 0.36, 0, TAU); } c.fill();
    }
  }

  // The viruses an infected cell has built so far, each where it was put together, and the one under way faint
  brood(q, sh, p) {
    const n = Math.min(30, q.n), c = this.c, g = Rng(q.seed || (q.seed = 1 + Math.floor(Math.random() * 1e9))), h = sh.l / 2, r = sh.r * 0.72; if (n <= 0) return;
    c.save(); c.scale(p, p);
    for (let i = 0; i < Math.ceil(n); i++) {
      let x = 0, y = 0; for (let t = 0; t < 12; t++) { x = (g() * 2 - 1) * (h + r); y = (g() * 2 - 1) * r; if (Math.hypot(Math.max(0, Math.abs(x) - h), y) < r) break; }
      c.save(); c.globalAlpha = Math.min(1, n - i) * 0.9; c.translate(x, y); c.rotate(g() * TAU); drawVirion(c, q.s.p); c.restore();
    }
    c.restore();
  }

  // Every virus in sight at once, as drawVirion draws one: legs and a tail from where it touches, a shell beyond. Far too many to draw one at a time
  virions(l) {
    if (!l.length) return; const c = this.c, col = TYPES.virus.col, k = shade(col, -0.72);
    const L = l.map(v => { const R = virionR(v.s.p), u = Math.cos(v.a), s = Math.sin(v.a); return [v, R, u, s, v.x + u * R * 2.2, v.y + s * R * 2.2]; });
    const hexa = grow => { for (const [v, R, , , x, y] of L) { const q = R * grow; c.moveTo(x + Math.cos(v.a) * q, y + Math.sin(v.a) * q); for (let i = 1; i < 6; i++) c.lineTo(x + Math.cos(v.a + i * TAU / 6) * q, y + Math.sin(v.a + i * TAU / 6) * q); c.closePath(); } };
    c.lineCap = c.lineJoin = 'round'; c.strokeStyle = k; c.lineWidth = 0.045; c.beginPath();
    for (const [v, R, u, s, x, y] of L) { c.moveTo(x, y); c.lineTo(v.x, v.y); for (const e of [-1, 1]) { c.moveTo(v.x, v.y); c.lineTo(v.x - (u * 0.6 + s * e * 0.9) * R, v.y - (s * 0.6 - u * e * 0.9) * R); } }
    c.stroke(); c.strokeStyle = shade(col, 0.25); c.lineWidth = 0.02; c.beginPath(); for (const [v, , , , x, y] of L) { c.moveTo(v.x, v.y); c.lineTo(x, y); } c.stroke();
    for (const [f, grow] of [[k, 1.3], [col, 1], [shade(col, 0.35), 0.5]]) { c.fillStyle = f; c.beginPath(); hexa(grow); c.fill(); }
  }

  puff(p) {
    const c = this.c, col = AGENTS[p.agent].col, a = clamp(1 - p.t / p.life);
    if (p.agent === 'slime') { c.globalAlpha = 0.3 * a; c.fillStyle = col; c.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40 * TAU, r = p.r * (1 + 0.08 * Math.sin(t * 5 + p.t)); c.lineTo(p.x + Math.cos(t) * r, p.y + Math.sin(t) * r); } c.fill(); c.globalAlpha = 0.7 * a; c.strokeStyle = shade(col, 0.4); c.lineWidth = 0.07; c.stroke(); c.globalAlpha = 1; return; }
    c.globalAlpha = 0.18 * a; c.fillStyle = col; c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.fill(); c.globalAlpha = Math.min(1, a * 1.5);
    const n = 26; for (const [cl, e] of [[shade(col, -0.7), 0.035], [col, 0]]) { c.fillStyle = cl; c.beginPath(); for (let i = 0; i < n; i++) { const t = i * 2.4 + p.t * (i % 2 ? 0.5 : -0.4), d = Math.sqrt((i + 0.5) / n) * p.r, x = p.x + Math.cos(t) * d, y = p.y + Math.sin(t) * d, r = 0.1 + e; c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } c.fill(); }
    c.globalAlpha = 1;
  }

  cell(q, v, w, me, o) {
    const c = this.c, p = v.ppu, s = q.sp.id === 'draft' ? draftSprite(q.sp, v.res || p) : bodySprite(q.sp, Math.min(6, Math.floor(q.grow * 6 + 1e-6)), v.res || p, me), x = this.sx(v, q.x), y = this.sy(v, q.y);
    if (!s) return; // its sprite comes in the next frame or two
    if (q.hold) { // a pilus pulled taut
      let tx, ty; if (q.hold.cell) { tx = q.hold.cell.x; ty = q.hold.cell.y; } else { const k = q.hold.solid || q.hold.flake, r = k.r ?? flakeRadius(k), a = Math.atan2(q.y - k.y, q.x - k.x); tx = k.x + Math.cos(a) * r * 0.96; ty = k.y + Math.sin(a) * r * 0.96; }
      c.setTransform(1, 0, 0, 1, 0, 0); c.lineCap = 'round'; for (const [cl, lw] of [['#4b2f12', 0.11], ['#ffb257', 0.06]]) { c.strokeStyle = cl; c.lineWidth = lw * p; c.beginPath(); for (const d of [-0.1, 0.1]) { c.moveTo(x + d * p, y); c.lineTo(this.sx(v, tx) + d * 2 * p, this.sy(v, ty)); } c.stroke(); }
    }
    if (me && o.halo) { c.setTransform(1, 0, 0, 1, x, y); c.rotate(q.dir); const a = (s.sh.l / 2 + s.sh.r + s.ww + 0.34) * p, b = (s.sh.r + s.ww + 0.34) * p; c.strokeStyle = 'rgba(240,249,238,.5)'; c.lineWidth = 0.05 * p; c.beginPath(); c.ellipse(0, 0, a, b, 0, 0, TAU); c.stroke(); }
    const sunk = q === w.prey ? w.player.meal.t : 0;
    const sc = 1 - sunk * 0.55; c.setTransform(sc, 0, 0, sc, x, y); c.rotate(q.dir);
    if (sunk) c.globalAlpha = 1 - sunk * 0.6;
    c.save(); c.scale(p, p); drawTails(c, s, q.phase, q.thrust || 0); c.restore();
    const iw = s.cv.width / s.res * p, ih = s.cv.height / s.res * p; c.drawImage(s.cv, -iw / 2, -ih / 2, iw, ih);
    if (q.load) this.brood(q.load, s.sh, p);
    if (o.mark && (me || q.sp.id === 'draft')) for (const t of s.spots) if (o.mark.has(t.i)) { // the complexes behind the chosen reaction
      c.beginPath(); c.arc(t.q.x * p, t.q.y * p, (t.w / 2 + 0.07) * p, 0, TAU); for (const [cl, lw] of [['#0b2630', 0.11], ['#ffe26b', 0.055]]) { c.strokeStyle = cl; c.lineWidth = lw * clamp(p, 36, 80); c.stroke(); }
    }
    if (q.meal) { c.strokeStyle = 'rgba(240,249,238,.9)'; c.lineWidth = 0.12 * p; const R = (s.sh.r + 0.5 + q.meal.t * 0.3) * p; c.beginPath(); c.arc(0, 0, R, 0.4 - q.meal.t * 0.4, TAU - 0.4 + q.meal.t * 0.4); c.stroke(); }
    if (q.flash > 0.05 || (q.hp < q.sp.ph.hpMax * 0.4)) { const f = Math.max(q.flash * 0.6, 0.22); c.globalAlpha = f; c.fillStyle = '#ff5140'; const h = s.sh.l / 2 * p, r = (s.sh.r + s.ww) * p; c.beginPath(); c.arc(h, 0, r, -Math.PI / 2, Math.PI / 2); c.arc(-h, 0, r, Math.PI / 2, -Math.PI / 2); c.fill(); }
    c.globalAlpha = 1;
    if (q.shield > 0) { c.globalAlpha = Math.min(0.5, q.shield * 0.12); c.strokeStyle = '#a5e8dc'; c.lineWidth = 0.22 * p; c.beginPath(); c.ellipse(0, 0, (s.sh.l / 2 + s.sh.r + s.ww + 0.25) * p, (s.sh.r + s.ww + 0.25) * p, 0, 0, TAU); c.stroke(); c.globalAlpha = 1; }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  effect(e, o) {
    const c = this.c, k = clamp(e.t / 1.6);
    if (e.kind === 'lyse' && k < 1) { const g = Rng(Math.floor(e.x * 100)); c.globalAlpha = 1 - k; for (let i = 0; i < 22; i++) { const a = g() * TAU, d = (0.3 + g() * 2.4) * Math.sqrt(k) * e.r * 0.6, r = 0.05 + g() * 0.1; c.fillStyle = i % 4 ? shade(e.col, (i % 3 - 1) * 0.12) : '#ffd84a'; c.beginPath(); c.arc(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, r, 0, TAU); c.fill(); } c.globalAlpha = 1; }
    if (e.kind !== 'lyse' && k < 1) { c.globalAlpha = (1 - k) * 0.8; c.strokeStyle = e.kind === 'conj' ? '#ffe26b' : '#f0f9ee'; c.lineWidth = 0.12 * (1 - k); c.beginPath(); c.arc(e.x, e.y, 0.8 + k * 4, 0, TAU); c.stroke(); c.globalAlpha = 1; }
  }

  // The direction and strength change each frame, the shape only by colour.
  arrow(i) {
    if (this.arrows[i]) return this.arrows[i];
    const cv = document.createElement('canvas'), z = 80;
    cv.width = cv.height = 2.6 * z;
    const c = spriteContext(cv); c.translate(cv.width / 2, cv.height / 2);
    c.lineJoin = 'round'; c.beginPath(); c.moveTo(z, 0); c.lineTo(-z * 0.5, z * 0.72); c.lineTo(-z * 0.15, 0); c.lineTo(-z * 0.5, -z * 0.72); c.closePath(); c.strokeStyle = '#0b2630'; c.lineWidth = z * 0.42; c.stroke(); c.fillStyle = CHEM[i].col; c.fill();
    return this.arrows[i] = cv;
  }

  // The field changes slowly. Recheck a few times per second and turn
  // towards the same spot between samples as the player swims past it.
  senses(w, v) {
    const q = w.player, c = this.c, p = v.ppu, ph = q.sp.ph;
    const m = Math.max(p, v.near || 0, 30 * this.cv.width / innerWidth);
    const R = (ph.L + q.grow * (ph.sh.l + 1.5 * ph.sh.r)) / 2 * p + 1.15 * m;
    const x = this.sx(v, q.x), y = this.sy(v, q.y);
    if (this.sensed !== q || w.t >= this.nextScan) {
      this.sensed = q;
      this.nextScan = w.t + 0.15;
      this.directions = foodDirections(w, q);
    }
    let slot = 0;
    for (const { i, strength, x: tx, y: ty } of this.directions) {
      const a = Math.atan2(ty - q.y, tx - q.x), rr = R + slot++ * 0.38 * m, z = (0.18 + 0.2 * strength) * m;
      c.setTransform(1, 0, 0, 1, clamp(x + Math.cos(a) * rr, z * 1.3, this.cv.width - z * 1.3), clamp(y + Math.sin(a) * rr, z * 1.3, this.cv.height - z * 1.3)); c.rotate(a); c.drawImage(this.arrow(i), -1.3 * z, -1.3 * z, 2.6 * z, 2.6 * z);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }
}
