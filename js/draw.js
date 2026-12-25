// Cells and their parts, drawn like a molecular cross-section: flat colour, dark keyline, lumpy proteins.
// Everything here works in micrometres; callers set the scale.
import { Rng, TAU, clamp, lerp, smooth } from './util.js';
import { CHEM } from './chem.js';
import { wallOf, isBare, AGENTS, TYPES, rxOf } from './parts.js';
import { shape, pack, rim, widthOf, radiusOf, driven, filamentOf } from './cell.js';
import { pigmentOf, pigmentColor, tintOf, antennaColor, sulfurOf, rustOf, SULFUR, RUST, CYTO } from './pigment.js';

const INK = [12, 36, 45], PAPER = [255, 252, 238];
const memo = new Map();
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
export function shade(c, k) {
  const key = c + k; let v = memo.get(key);
  if (!v) { const a = hex(c), b = k < 0 ? INK : PAPER, t = Math.abs(k); v = '#' + a.map((x, i) => Math.round(lerp(x, b[i], t)).toString(16).padStart(2, '0')).join(''); memo.set(key, v); }
  return v;
}
export function hsl(h, s, l) {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
const dot = (c, x, y, r) => { c.moveTo(x + r, y); c.arc(x, y, Math.max(0, r), 0, TAU); };

// A protein: a clump of spheres sharing one outline
function clump(c, list, col, ow = 0.018) {
  c.fillStyle = shade(col, -0.72); c.beginPath(); for (const [x, y, r] of list) dot(c, x, y, r + ow); c.fill();
  c.fillStyle = col; c.beginPath(); for (const [x, y, r] of list) dot(c, x, y, r); c.fill();
  c.fillStyle = shade(col, 0.38); c.beginPath(); for (const [x, y, r] of list) dot(c, x + r * 0.22, y - r * 0.28, r * 0.46); c.fill();
}

export const partColor = p => p.type === 'enzyme' ? shade(CHEM[rxOf(p).mainP].col, -0.12) : p.type === 'secretion' ? AGENTS[p.agent].col : p.type === 'micro' ? CHEM[p.res].col : TYPES[p.type].col;

// Rim parts: origin on the membrane, +x pointing out of the cell. wall = um of wall outside the membrane.
export function drawRimPart(c, p, wall = 0.1, live = false) {
  const r = Rng(p.seed), s = p.size, w = widthOf(p) / 2, col = partColor(p);
  if (p.type === 'enzyme') {
    const n = Math.max(2, Math.round(1 + s * 0.8)), L = [];
    for (let i = 0; i < n; i++) { const y = (i - (n - 1) / 2) / n * w * 2, q = w / n * 1.05; L.push([0.045 + r() * 0.02, y, q], [-0.075 - r() * 0.03, y + r.range(-0.02, 0.02), q * r.range(0.9, 1.15)]); }
    for (let i = 0; i < 1 + s * 0.6; i++) L.push([-0.15 - r() * 0.05 * s, r.range(-w, w) * 0.6, w * r.range(0.28, 0.44)]);
    clump(c, L, col);
    if (!driven(p)) {} // downhill where it likes to work: nothing to pay
    else if (p.source === 'light') { const g = pigmentColor(pigmentOf(p)) || '#7fd957'; clump(c, [[0.09, -w * 0.62, w * 0.24], [0.115, 0, w * 0.27], [0.09, w * 0.62, w * 0.24]], g, 0.012); } // the antenna, in its pigment's colour
    else clump(c, [[0.1, -w * 0.36, w * 0.26], [0.1, w * 0.36, w * 0.26]], '#ffc24d', 0.012); // paid with ATP
    c.fillStyle = shade(col, -0.6); c.beginPath(); c.ellipse(-0.02, 0, 0.055, 0.018 + 0.006 * s, 0, 0, TAU); c.fill(); // the channel
  } else if (p.type === 'movement') {
    const b = '#8fb8c4', k = 0.75 + s * 0.13;
    clump(c, [[-0.13, -0.05 * k, 0.05 * k], [-0.13, 0.05 * k, 0.05 * k], [-0.15, 0, 0.05 * k]], shade(b, -0.25));
    c.lineCap = 'round';
    for (const [x, h] of [[-0.06, 0.1], [0.02, 0.12], [0.06 + wall * 0.8, 0.085]]) { c.strokeStyle = shade(b, -0.72); c.lineWidth = 0.075; line(c, x, -h * k, x, h * k); c.strokeStyle = b; c.lineWidth = 0.04; line(c, x, -h * k, x, h * k); }
    c.strokeStyle = shade(col, -0.72); c.lineWidth = 0.09; line(c, -0.08, 0, 0.12 + wall, 0); c.strokeStyle = col; c.lineWidth = 0.055; line(c, -0.08, 0, 0.12 + wall, 0);
    if (!live) { c.save(); filament(c, p, 1, 0, 0.9, 0.12 + wall); c.restore(); }
  } else if (p.type === 'secretion') {
    const k = 0.8 + s * 0.1, b = '#d9c7e8';
    clump(c, [[-0.17, 0, 0.075 * k], [-0.12, -0.075 * k, 0.05 * k], [-0.12, 0.075 * k, 0.05 * k]], col);
    c.lineCap = 'round';
    for (const [x, h] of [[-0.04, 0.12], [0.03, 0.135], [0.06 + wall * 0.7, 0.1]]) { c.strokeStyle = shade(b, -0.72); c.lineWidth = 0.085; line(c, x, -h * k, x, h * k); c.strokeStyle = b; c.lineWidth = 0.05; line(c, x, -h * k, x, h * k); }
    c.strokeStyle = shade(b, -0.72); c.lineWidth = 0.09; line(c, 0, 0, 0.28 + wall, 0); c.strokeStyle = shade(b, 0.3); c.lineWidth = 0.05; line(c, 0, 0, 0.28 + wall, 0);
    clump(c, [[0.31 + wall, 0, 0.035 + 0.01 * s]], col, 0.012);
  } else if (p.type === 'attachment') {
    c.lineCap = 'round';
    clump(c, [[-0.05, -0.05, 0.05], [-0.05, 0.05, 0.05], [0.03, 0, 0.055]], shade(col, -0.18));
    const n = p.kind === 'pilus' ? 1 : 5 + Math.round(s), L = p.kind === 'pilus' ? 0.45 + Math.min(5, p.reach) * 0.09 : 0.3 + Math.min(3, p.reach) * 0.14;
    for (let i = 0; i < n; i++) {
      const a = n > 1 ? (i / (n - 1) - 0.5) * 1.5 : r.range(-0.1, 0.1), l = L * r.range(0.85, 1.1), y0 = n > 1 ? (i / (n - 1) - 0.5) * w * 1.7 : 0;
      const x1 = Math.cos(a * 0.55) * l + wall, y1 = y0 + Math.sin(a * 0.55) * l, b = r.range(-0.07, 0.07);
      for (const [cl, lw] of [[shade(col, -0.72), 0.052], [col, 0.026]]) { c.strokeStyle = cl; c.lineWidth = lw; c.beginPath(); c.moveTo(0.02, y0 * 0.7); c.quadraticCurveTo(x1 * 0.5, (y0 + y1) / 2 + b, x1, y1); c.stroke(); }
      if (p.kind === 'pilus') clump(c, [[x1, y1, 0.035]], shade(col, 0.2), 0.012);
    }
  }
}
const line = (c, x0, y0, x1, y1) => { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };

// Rotating helical filament, seen from the side. (ux,uy) is the way it leaves, trailing towards (bx,by).
export function filament(c, p, ux, uy, scale = 1, x0 = 0, y0 = 0, phase = 0, bx = ux, by = uy, spread = 1) {
  const arc = p.kind === 'archaellum', len = filamentOf(p) * scale, wl = arc ? 0.62 : 1.05, A = (arc ? 0.075 : 0.135) * spread, n = Math.ceil(len / 0.075);
  let x = x0, y = y0; const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i * len / n, m = smooth(0, 0.9, u); let dx = lerp(ux, bx, m), dy = lerp(uy, by, m); const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    if (i) { x += dx * len / n; y += dy * len / n; }
    const o = A * smooth(0, 0.5, u) * Math.sin(u / wl * TAU - phase); pts.push(x - dy * o, y + dx * o);
  }
  const col = partColor(p); c.lineCap = c.lineJoin = 'round';
  for (const [cl, w] of [[shade(col, -0.75), arc ? 0.07 : 0.095], [arc ? shade(col, 0.25) : col, arc ? 0.032 : 0.05]]) { c.strokeStyle = cl; c.lineWidth = w; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.stroke(); }
}

// tone: the colour of the cell's antennae, which hold the pigment of the reaction centres they serve (pigment.js)
export function drawInner(c, p, tone) {
  const r = radiusOf(p), g = Rng(p.seed), col = (p.type === 'antenna' && tone) || partColor(p);
  if (p.type === 'micro') {
    const pt = (k, q) => [Math.cos(k * TAU / 6 + 0.26) * q, Math.sin(k * TAU / 6 + 0.26) * q], hexa = q => { c.beginPath(); for (let k = 0; k < 6; k++) c.lineTo(...pt(k, q)); c.closePath(); };
    c.lineJoin = 'round'; hexa(r); c.fillStyle = shade(col, -0.35); c.fill(); c.strokeStyle = shade(col, -0.75); c.lineWidth = 0.06; c.stroke(); c.strokeStyle = shade(col, 0.15); c.lineWidth = 0.028; c.stroke();
    c.fillStyle = shade(col, 0.1); c.beginPath(); for (let k = 0; k < 26 * r * 5; k++) { const a = g() * TAU, d = Math.sqrt(g()) * r * 0.74; dot(c, Math.cos(a) * d, Math.sin(a) * d, 0.021); } c.fill();
    c.strokeStyle = shade(col, 0.45); c.globalAlpha = 0.5; c.lineWidth = 0.012; for (let k = 0; k < 6; k += 2) line(c, 0, 0, ...pt(k, r * 0.94)); c.globalAlpha = 1;
  } else if (p.type === 'plasmid') ring(c, 0, 0, r * 0.82, 5, r * 0.2, col, 0.05);
  else if (p.type === 'antenna') { // rods of pigment discs fanning out from a core on a patch of membrane, like a phycobilisome
    const y0 = r * 0.42, d = r * 0.14, n = 3 + Math.round(p.size), tilt = (g() - 0.5) * 0.3; // drawn within its radius, which keeps bodies apart
    c.lineCap = 'round'; for (const [cl, w] of [[shade(col, -0.75), 0.075], [shade(col, -0.3), 0.04]]) { c.strokeStyle = cl; c.lineWidth = w; line(c, -r * 0.75, y0 + d, r * 0.75, y0 + d); }
    const disc = (x, y, k) => { c.fillStyle = shade(col, -0.75); c.beginPath(); dot(c, x, y, d * 1.12); c.fill(); c.fillStyle = shade(col, k); c.beginPath(); dot(c, x, y, d * 0.8); c.fill(); };
    for (let j = 0; j < 3; j++) disc((j - 1) * d * 1.7, y0 - d * 0.2, -0.25);
    for (let k = 0; k < n; k++) { const a = Math.PI * (1.1 + 0.8 * k / (n - 1)) + tilt, ca = Math.cos(a), sa = Math.sin(a); for (let j = 1; j <= 3; j++) disc(ca * (d * 1.2 + j * d * 1.6), y0 - d * 0.2 + sa * (d * 1.2 + j * d * 1.6), -0.15 + j * 0.15); }
  }
  else if (p.type === 'virus') { c.save(); c.translate(r * 0.45, 0); drawVirion(c, p, r * 0.42); c.restore(); }
}
// A virus, side on: a protein shell round its genome, and the tail that fits it to a cell, pointing along -x. Drawn, legs to
// shell, as big as a complex in the membrane, some 4 R or 0.35 to 0.45 um, as complexes are drawn far bigger than they are
export const virionR = p => 0.07 + 0.04 * p.size;
export function drawVirion(c, p, R = virionR(p)) {
  const col = partColor(p), k = shade(col, -0.72), hexa = q => { c.beginPath(); for (let i = 0; i < 6; i++) c.lineTo(Math.cos(i * TAU / 6) * q, Math.sin(i * TAU / 6) * q); c.closePath(); };
  c.lineCap = 'round'; c.strokeStyle = k; c.lineWidth = R * 0.5; line(c, 0, 0, -R * 2.2, 0); for (const s of [-1, 1]) line(c, -R * 2.2, 0, -R * 2.8, s * R * 0.9);
  c.strokeStyle = shade(col, 0.25); c.lineWidth = R * 0.22; line(c, 0, 0, -R * 2.2, 0);
  hexa(R + R * 0.3); c.fillStyle = k; c.fill(); hexa(R); c.fillStyle = col; c.fill(); hexa(R * 0.5); c.fillStyle = shade(col, 0.35); c.fill();
}
function ring(c, x, y, R, k, amp, col, w, ph = 0) {
  c.lineJoin = 'round';
  c.beginPath(); for (let i = 0; i <= 90; i++) { const a = i / 90 * TAU, q = R + Math.sin(a * k + ph) * amp; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath();
  c.strokeStyle = shade(col, -0.72); c.lineWidth = w; c.stroke(); c.strokeStyle = col; c.lineWidth = w * 0.52; c.stroke();
}

function capsule(c, sh, off) { const r = Math.max(0.01, sh.r + off), h = sh.l / 2; c.beginPath(); c.arc(h, 0, r, -Math.PI / 2, Math.PI / 2); c.arc(-h, 0, r, Math.PI / 2, -Math.PI / 2); c.closePath(); }
export const wallW = nm => 0.02 + nm * 0.0036;

// The whole body except moving filaments. grow 0..1 shows the copy being built.
// o.only picks one layer: 'wall', 'inside' (cytoplasm, DNA, membrane) or 'rim' (complexes set in the membrane).
export function drawBody(c, g, hue, grow = 0, o = {}) {
  const sh = shape(g, grow), extra = [];
  if (grow > 0) { const n = Math.floor(grow * g.items.length + 1e-6); for (let i = 0; i < n; i++) { const it = g.items[i]; extra.push(it.s !== undefined ? { p: it.p, s: (it.s + 0.5) % 1, copy: 1 } : { p: it.p, x: -(it.x || 0) - 0.3, y: -(it.y || 0), copy: 1 }); } }
  const k = pack(g, sh, extra), ww = wallW(g.wall.nm), W = wallOf(g.wall), seed = 77 + Math.round(hue), done = { sh, k, ww };
  const px = o.px || 0.03, key = '#23454d'; // um per pixel decides how much detail is worth drawing
  if ((!o.only || o.only === 'wall') && !isBare(g.wall)) drawWall(c, g, sh, ww, W, Rng(seed + 500), px < 0.02);
  if (!o.only || o.only === 'wall') drawRust(c, sh, isBare(g.wall) ? 0 : ww, rustOf(g), Rng(seed + 900));
  if (!o.only || o.only === 'inside') drawInside(c, sh, k, Rng(seed), px < 0.02, key, tintOf(g, area(sh)), antennaColor(g), sulfurOf(g));
  if (o.only && o.only !== 'rim') return done;
  for (const a of k.rim) { const q = rim(sh, a.s); c.save(); c.translate(q.x, q.y); c.rotate(q.a); if (a.it.copy) c.globalAlpha = 0.9; drawRimPart(c, a.it.p, ww, true); c.restore(); }
  if (grow > 0.8) { // the septum closes in from both sides
    const d = (grow - 0.8) * 5 * sh.r * 0.8; c.fillStyle = W.col; c.strokeStyle = key; c.lineWidth = 0.03;
    for (const s of [1, -1]) { c.beginPath(); c.moveTo(-0.11, s * (sh.r + 0.06)); c.quadraticCurveTo(-0.02, s * (sh.r - d * 0.6), 0, s * (sh.r - d)); c.quadraticCurveTo(0.02, s * (sh.r - d * 0.6), 0.11, s * (sh.r + 0.06)); c.closePath(); c.fill(); c.stroke(); }
  }
  return done;
}
function drawWall(c, g, sh, ww, W, rng, fine) {
  capsule(c, sh, 0.05 + ww); c.fillStyle = W.col; c.fill(); c.strokeStyle = shade(W.dark, -0.55); c.lineWidth = 0.035; c.stroke();
  c.lineCap = 'round';
  const n = Math.round(sh.P / (fine ? 0.055 : 0.12)), layers = Math.max(1, Math.round(ww / 0.05));
  if (g.wall.type === 'glycoprotein') {
    c.fillStyle = W.dark; c.beginPath(); const m = Math.round(sh.P / 0.1);
    for (let j = 0; j < layers; j += 1) for (let i = 0; i < m; i++) { const q = rim(sh, (i + (j % 2) * 0.5) / m, 0.075 + (j + 0.4) * ww / layers); dot(c, q.x, q.y, 0.02); } c.fill();
  } else {
    c.strokeStyle = W.dark; c.lineWidth = g.wall.type === 'polysaccharide' ? 0.016 : 0.014; c.beginPath();
    for (let j = 0; j < layers; j++) for (let i = 0; i < n; i++) {
      const s = (i + rng() * 0.8) / n, a = rim(sh, s, 0.065 + (j + rng() * 0.7) * ww / layers);
      if (g.wall.type === 'polysaccharide') { const b = rim(sh, s + 1.5 / n, 0.065 + (j + rng()) * ww / layers), m = rim(sh, s + 0.7 / n, 0.06 + (j + 0.5 + rng() * 0.6) * ww / layers); c.moveTo(a.x, a.y); c.quadraticCurveTo(m.x, m.y, b.x, b.y); }
      else { const b = i % 3 ? rim(sh, s + 0.9 / n, 0.065 + (j + rng() * 0.8) * ww / layers) : rim(sh, s, 0.065 + Math.min(1, (j + 1) / layers) * ww); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); }
    }
    c.stroke();
  }
}
// The body seen side on, um2: what light crosses to reach the pigments
const area = sh => Math.PI * sh.r ** 2 + 2 * sh.r * sh.l;
// Rust an iron oxidiser leaves crusted on its outside, flecks of it more the faster it oxidises iron (rustOf)
function drawRust(c, sh, ww, n, rng) {
  const m = Math.min(90, Math.round(n * 22 * sh.P / 4)); if (!m) return;
  c.fillStyle = shade(RUST, -0.55); c.beginPath(); const at = [];
  for (let i = 0; i < m; i++) { const q = rim(sh, rng(), 0.07 + ww + rng() * 0.07), r = rng.range(0.022, 0.05); at.push([q.x, q.y, r]); dot(c, q.x, q.y, r + 0.012); } c.fill();
  c.fillStyle = RUST; c.beginPath(); for (const [x, y, r] of at) dot(c, x, y, r); c.fill();
  c.fillStyle = shade(RUST, 0.3); c.beginPath(); for (const [x, y, r] of at) dot(c, x - r * 0.25, y - r * 0.3, r * 0.4); c.fill();
}
// Cytoplasm is near colourless: pigment (tintOf) is all that colours a cell, and sulfur globules all that whiten it
function drawInside(c, sh, k, rng, fine, key, tint, tone, sulfur) {
  capsule(c, sh, 0); c.fillStyle = CYTO; c.fill();
  c.save(); capsule(c, sh, -0.03); c.clip();
  const lobes = k.lobes;
  c.fillStyle = shade(CYTO, 0.45); c.beginPath(); for (const b of lobes) dot(c, b.x, b.y, b.r * 1.06); c.fill();
  // crowding: ribosomes and small proteins
  const area = Math.PI * sh.r ** 2 + 2 * sh.r * sh.l, N = Math.round(area * (fine ? 82 : 46)), rib = [], prot = [];
  for (let i = 0; i < N; i++) {
    const x = rng.range(-sh.l / 2 - sh.r, sh.l / 2 + sh.r), y = rng.range(-sh.r, sh.r), hx = clamp(x, -sh.l / 2, sh.l / 2);
    if (Math.hypot(x - hx, y) > sh.r - 0.05) continue;
    if (lobes.some(b => Math.hypot(b.x - x, b.y - y) < b.r * 0.92) && rng() < 0.86) continue;
    (rng() < 0.42 ? rib : prot).push([x, y, rng.range(0.026, 0.045)]);
  }
  const small = (L, col) => { if (fine) return clump(c, L, col, 0.009); c.fillStyle = shade(col, -0.5); c.beginPath(); for (const q of L) dot(c, q[0], q[1], q[2] + 0.012); c.fill(); c.fillStyle = col; c.beginPath(); for (const q of L) dot(c, q[0], q[1], q[2]); c.fill(); };
  small(prot, shade(CYTO, -0.22)); small(rib.flatMap(q => [q, [q[0] + q[2] * 1.1, q[1] + q[2] * 0.7, q[2] * 0.72]]), shade(CYTO, -0.34));
  // DNA
  lobes.forEach((b, i) => { ring(c, b.x, b.y, b.r * 0.52, 7, b.r * 0.4, '#ffd84a', 0.036, i * 1.7); ring(c, b.x, b.y, b.r * 0.46, 5, b.r * 0.32, '#ffc02e', 0.03, i + 1); });
  c.restore();
  for (const b of k.bodies) { c.save(); c.translate(b.x, b.y); if (b.it.copy) c.globalAlpha = 0.85; drawInner(c, b.it.p, tone); c.restore(); }
  // pigment: everything inside the membrane seen through it, multiplied as a filter (pigment.js)
  if (tint) { c.save(); capsule(c, sh, 0); c.clip(); c.globalCompositeOperation = 'multiply'; c.fillStyle = tint; c.fillRect(-sh.l / 2 - sh.r - 1, -sh.r - 1, sh.l + 2 * sh.r + 2, 2 * sh.r + 2); c.restore(); }
  // sulfur: refractile globules, white because they scatter light rather than absorb it, so drawn over the pigment
  const ns = Math.min(18, Math.round(sulfur * 2.5 * Math.sqrt(area / 0.7)));
  if (ns) { const L = []; for (let i = 0, t = 0; L.length < ns && t < 400; t++) { const r = rng.range(0.05, 0.09), x = rng.range(-sh.l / 2 - sh.r, sh.l / 2 + sh.r), y = rng.range(-sh.r, sh.r); if (Math.hypot(x - clamp(x, -sh.l / 2, sh.l / 2), y) > sh.r - r - 0.06 || L.some(q => Math.hypot(q[0] - x, q[1] - y) < q[2] + r)) continue; L.push([x, y, r]); }
    c.fillStyle = shade(SULFUR, -0.4); c.beginPath(); for (const [x, y, r] of L) dot(c, x, y, r + 0.012); c.fill(); c.fillStyle = SULFUR; c.beginPath(); for (const [x, y, r] of L) dot(c, x, y, r); c.fill(); c.fillStyle = '#ffffff'; c.beginPath(); for (const [x, y, r] of L) dot(c, x - r * 0.3, y - r * 0.32, r * 0.35); c.fill(); }
  // membrane: two leaflets of lipid
  const lip = '#f3e3b0';
  capsule(c, sh, 0); c.strokeStyle = key; c.lineWidth = 0.115; c.stroke(); c.strokeStyle = shade(lip, -0.28); c.lineWidth = 0.085; c.stroke();
  if (fine) {
    c.fillStyle = lip; c.beginPath(); const m = Math.round(sh.P / 0.036); for (let i = 0; i < m; i++) { const a = rim(sh, i / m, 0.032), b = rim(sh, (i + 0.5) / m, -0.032); dot(c, a.x, a.y, 0.0165); dot(c, b.x, b.y, 0.0155); } c.fill();
  } else { c.strokeStyle = lip; c.lineWidth = 0.022; capsule(c, sh, 0.03); c.stroke(); capsule(c, sh, -0.03); c.stroke(); }
}

// ---- sprites: rigid bodies are cached per genome, growth stage and zoom
const cache = new Map(), MAX_PX = 16e6; let stamp = 0, held = 0, built = 0, most = 1, owing = false;
export const newFrame = (n = 1) => { stamp++; built = 0; most = n; owing = false; }; // n: how many sprites it may make
export const forgetSprites = () => { cache.clear(); held = 0; }; // species ids start again in a new pool
export const unfinished = () => owing; // did this frame make do without a sprite?
const canvasFor = (sh, ww, res, old) => {
  const pad = 1.15 + ww, w = 2 * Math.ceil((sh.l / 2 + sh.r + pad) * res), h = 2 * Math.ceil((sh.r + pad) * res), cv = old || document.createElement('canvas');
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } else { const c = cv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); }
  return cv;
};
const centred = (cv, res) => { const c = cv.getContext('2d'); c.setTransform(res, 0, 0, res, cv.width / 2, cv.height / 2); return c; };
const sprite = (cv, res, ph, d) => { const ends = (type, off) => d.k.rim.filter(a => a.it.p.type === type).map(a => ({ p: a.it.p, q: rim(d.sh, a.s, off + d.ww) })); return { cv, res, ph, sh: d.sh, ww: d.ww, tails: ends('movement', 0.12), spots: d.k.rim.filter(a => a.it.p.type === 'enzyme').map(a => ({ i: a.i, w: widthOf(a.it.p), q: rim(d.sh, a.s) })), used: stamp }; };

// ppu is the zoom to draw for. Few new sprites are made each frame, being the dearest thing there is to draw; past
// that, a cell borrows its sprite from another zoom, stage or last generation, or (unless it must be seen) waits.
export function bodySprite(sp, stage, ppu, must = true) {
  const bucket = Math.round(Math.log(ppu) / Math.log(1.22)), key = sp.id + '/' + stage + '/' + bucket; let s = cache.get(key);
  if (s && s.ph === sp.ph) { s.used = stamp; return s; }
  if (built >= most) {
    let best = null, bd = 1e9; const own = sp.id + '/';
    for (const [k, q] of cache) if (k.startsWith(own)) { const [, st, b] = k.split('/'), d = (q.ph === sp.ph ? 0 : 1000) + Math.abs(st - stage) * 10 + Math.abs(b - bucket); if (d < bd) { bd = d; best = q; } }
    if (best || !must) { owing = true; if (best) best.used = stamp; return best; }
  }
  const res = Math.pow(1.22, bucket), grow = stage / 6, cv = canvasFor(shape(sp.g, grow), wallW(sp.g.wall.nm), res, s && s.cv);
  if (s) held -= s.cv.width * s.cv.height;
  s = sprite(cv, res, sp.ph, drawBody(centred(cv, res), sp.g, sp.hue, grow, { px: 1 / res })); cache.set(key, s); held += cv.width * cv.height;
  if (held > MAX_PX) for (const [k, q] of [...cache].sort((a, b) => a[1].used - b[1].used)) { if (held < MAX_PX * 0.7 || q.used > stamp - 2) break; cache.delete(k); held -= q.cv.width * q.cv.height; }
  built++; return s;
}

// The cell on the editor's bench changes with every nudge, so its layers are kept apart and only the ones that
// differ are redrawn.
const bench = { wall: {}, inside: {} };
export function draftSprite(sp, ppu) {
  if (bench.s && bench.s.ph === sp.ph && bench.s.res === ppu) return bench.s;
  const g = sp.g, sh = shape(g), ww = wallW(g.wall.nm), px = 1 / ppu, cv = bench.cv = canvasFor(sh, ww, ppu, bench.cv), c = cv.getContext('2d'), base = [ppu, sp.hue, sh.r, sh.l];
  const layer = (only, w, sig) => {
    const L = bench[only]; if (L.sig !== sig) { L.cv = canvasFor(sh, w, ppu, L.cv); drawBody(centred(L.cv, ppu), g, sp.hue, 0, { px, only }); L.sig = sig; }
    c.drawImage(L.cv, (cv.width - L.cv.width) / 2, (cv.height - L.cv.height) / 2);
  };
  layer('wall', ww, [...base, g.wall.type, g.wall.nm, rustOf(g)].join());
  layer('inside', 0, [...base, sh.shown, tintOf(g, area(sh)), antennaColor(g), sulfurOf(g), ...g.items.filter(i => TYPES[i.p.type].cat === 'internal').map(i => i.p.seed + ':' + i.x + ':' + i.y)].join());
  return bench.s = sprite(cv, ppu, sp.ph, drawBody(centred(cv, ppu), g, sp.hue, 0, { px, only: 'rim' }));
}

export function drawTails(c, s, phase, thrust, alpha = 1) {
  s.tails.forEach((t, i) => { filament(c, t.p, t.q.nx, t.q.ny, 1, t.q.x, t.q.y, phase + i * 0.9, -1, t.q.y * 0.35 * (1 - thrust * 0.7), 0.7 + 0.3 * thrust); });
}

// Whole part as an icon: a patch of membrane, or the free body
export function drawIcon(c, p, size) {
  c.save(); c.translate(size / 2, size / 2); c.lineCap = 'round';
  if (p.type === 'phago') { phagoIcon(c, size); c.restore(); return; }
  if (TYPES[p.type].cat === 'internal') { const k = size * 0.36 / radiusOf(p); c.scale(k, k); drawInner(c, p); }
  else {
    const k = size / 1.02 * (p.type === 'enzyme' ? 1.12 : 0.86); c.rotate(-Math.PI / 2); c.scale(k, k); c.translate(p.type === 'enzyme' ? 0.03 : -0.24, 0);
    c.strokeStyle = '#23454d'; c.lineWidth = 0.115; line(c, 0, -0.34, 0, 0.34); c.strokeStyle = '#d8c58f'; c.lineWidth = 0.085; line(c, 0, -0.34, 0, 0.34);
    c.fillStyle = '#f3e3b0'; c.beginPath(); for (let i = 0; i < 18; i++) { dot(c, 0.032, -0.33 + i * 0.039, 0.0165); dot(c, -0.032, -0.31 + i * 0.037, 0.0155); } c.fill();
    if (p.type === 'movement') { drawRimPart(c, p, 0.02, true); filament(c, p, 1, 0, 0.2, 0.14); } else drawRimPart(c, p, 0.02);
  }
  c.restore();
}
// Just the protein, to go beside text
export function drawBlob(cv, p, size) {
  cv.width = cv.height = size; const c = cv.getContext('2d'), k = size / (widthOf(p) * 1.12); c.translate(size / 2, size / 2); c.rotate(-Math.PI / 2); c.scale(k, k); c.translate(0.05, 0); c.lineCap = 'round'; drawRimPart(c, p, 0.02);
}
function phagoIcon(c, s) {
  const r = s * 0.34; c.lineWidth = s * 0.13; c.strokeStyle = '#0c242d'; c.beginPath(); c.arc(0, 0, r, 0.55, TAU - 0.55); c.stroke(); c.lineWidth = s * 0.075; c.strokeStyle = '#ffffff'; c.stroke();
  c.fillStyle = '#ff7f5f'; c.beginPath(); c.arc(s * 0.1, 0, s * 0.11, 0, TAU); c.fill();
}
