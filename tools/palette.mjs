// The compound palette solver. Rerun it whenever a compound is added or a look changes:
//   node tools/palette.mjs           shows what it would choose
//   node tools/palette.mjs --write   puts its choice into js/chem.js
//   node tools/palette.mjs --only fe2,fe3 [--write]   solves for these alone, holding every other compound at its colour now
//
// Every compound has a look in js/chem.js: the colour to start from. The look is the colour people know the compound by, as sugar is
// pale, or the colour of the part of the cell it builds, as drawn (fatty acids the membrane, nucleotides the genome's DNA), or else its
// atoms' colours in chemical diagrams: hydrogen white, carbon black, nitrogen blue, oxygen red, sulfur yellow, phosphorus orange.
// Each compound may stray up to STRAY (distance in CIELAB) from its look.
// Compounds are drawn on dark water, so a look too dark to read there is first lifted to the darkest readable lightness, keeping its hue
// and as much of its saturation as a screen can show, as molecule viewers draw carbon grey on a dark background. It strays from there.
// Lifting keeps hue in OKLab, where a lighter blue stays blue; in CIELAB it turns violet.
// Within that, compounds are pushed apart the more often they share a cell. A player needs to tell apart what is in their own cell's
// store list and reactions, and never needs to tell apart two compounds that no cell has together: such a pair puts no limit on either
// colour, and a compound that no cell has at all keeps its look, so adding one moves no other colour. How often two share a cell is
// measured on plausible cells: wild species made in every biome, and each start with a few complexes from near it on its web.
// Telling apart is judged at the size compounds are drawn, small: store dots, bars and text. On small marks blue–yellow differences fade
// first and lightness differences last (Stone, Szafir and Setlur, An engineering model for color difference as a function of size, 2014),
// so pale yellow beside white is no difference at all. Straying from a look is judged by plain distance in CIELAB, which stays meaningful
// for large moves: 32 from white is a pastel. (CIEDE2000, made for small differences, squashes big ones: 32 from white reaches neon green.)
import { readFileSync, writeFileSync } from 'fs';
import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { Rng } from '../js/util.js';

// ---- Sample cells while preparing colours ----
// Each seed is independent. Only co-occurrence counts matter, so samples can
// be collected in any order. Cap workers to keep module startup costs down.
const jobs = Math.min(6, availableParallelism());
const next = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
const sampling = Promise.all(Array.from({ length: jobs }, async () => {
  const worker = new Worker(new URL('./palette-cells.mjs', import.meta.url), { workerData: next });
  const [sample] = await once(worker, 'message');
  return sample;
}));
// Start the reaction enumeration on the main thread alongside the workers.
const { CHEM } = await import('../js/chem.js');
const n = CHEM.length, ids = CHEM.map(c => c.id);
const STRAY = 32; // 8 is slight, 16 noticeable, 32 loose but still in the family: 32 from white is a pastel
const missing = CHEM.filter(c => !c.look);
if (missing.length) { console.error('Give these a look in js/chem.js first:', missing.map(c => c.id).join(', ')); process.exit(1); }

// ---- Colour ----
const toLab = hex => {
  const lin = c => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92), [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const f = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};
const lab = new Map(), L = hex => lab.get(hex) || (lab.set(hex, toLab(hex)), lab.get(hex));
const stray = (h1, h2) => { const p = L(h1), q = L(h2); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
// How many 50%-noticeable steps apart two colours are on a mark SIZE degrees across: about 0.4° for a store dot seen from 60 cm
const SIZE = 0.4, ND = [5.079 + 0.751 / SIZE, 5.339 + 1.541 / SIZE, 5.349 + 2.871 / SIZE];
const apart = (h1, h2) => { const p = L(h1), q = L(h2); return Math.hypot((p[0] - q[0]) / ND[0], (p[1] - q[1]) / ND[1], (p[2] - q[2]) / ND[2]); };
// OKLab, to and from a screen colour (null if no screen can show it)
const toOk = hex => {
  const lin = c => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92), [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const fromOk = (Lo, a, b) => {
  const l = (Lo + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (Lo - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (Lo - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  if (rgb.some(v => v < -0.0005 || v > 1.0005)) return null;
  return '#' + rgb.map(v => Math.round(255 * Math.min(1, Math.max(0, v > 0.0031308 ? 1.055 * v ** (1 / 2.4) - 0.055 : 12.92 * v))).toString(16).padStart(2, '0')).join('');
};
const READ = 62; // the darkest CIELAB lightness that reads on the dark water and panels
// The lightest a colour of this hue and saturation can be shown at OKLab lightness Lo: its saturation cut until it fits the screen
const fit = (Lo, a, b) => { let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fromOk(Lo, a * m, b * m)) lo = m; else hi = m; } return fromOk(Lo, a * lo, b * lo); };
const lift = look => {
  look = look.toLowerCase(); if (L(look)[0] >= READ) return look;
  const [l0, a, b] = toOk(look); let lo = l0, hi = 1;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (L(fit(m, a, b))[0] >= READ + 0.5) hi = m; else lo = m; }
  return fit(hi, a, b);
};
const hex = (h, s, l) => { // from hue, saturation and lightness, each 0 to 1
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, t = x => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  return '#' + [t(h + 1 / 3), t(h), t(h - 1 / 3)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
};
// Colours bright enough to read on the dark water and panels, and no more vivid than the most vivid look, so the palette keeps its style
const looks = CHEM.map(c => lift(c.look));
const chroma = c => Math.hypot(L(c)[1], L(c)[2]), vivid = Math.max(...looks.map(chroma)), grid = [];
for (let h = 0; h < 360; h += 3) for (let l = 45; l <= 97; l += 3) for (let s = 0; s <= 100; s += 6) { const c = hex(h / 360, s / 100, l / 100); if (L(c)[0] >= READ && chroma(c) <= vivid) grid.push(c); }
// Prepare candidate lists for each distinct look while the workers are
// sampling. If the most vivid look turns out to be unused, trim again.
const ONLY = (k => (k >= 0 ? process.argv[k + 1].split(',') : null))(process.argv.indexOf('--only'));
const fixed = i => ONLY && !ONLY.includes(ids[i]);
const COARSE = 0.5;
function prepare(cs) {
  // Scale distances to noticeable steps, then thin nearest the look first.
  const p = new Float64Array(cs.length * 3);
  cs.forEach((c, k) => { const lab = L(c); for (let d = 0; d < 3; d++) p[3 * k + d] = lab[d] / ND[d]; });
  const step = (a, b) => { const x = p[3 * a] - p[3 * b], y = p[3 * a + 1] - p[3 * b + 1], z = p[3 * a + 2] - p[3 * b + 2]; return Math.sqrt(x * x + y * y + z * z); };
  const kept = [], distances = cs.map(c => stray(c, cs[0])), indices = cs.map((_, k) => k);
  for (const k of indices.slice().sort((a, b) => distances[a] - distances[b])) if (kept.every(m => step(k, m) >= COARSE)) kept.push(k);
  return { cs, p, kept, tree: group(p, indices) };
}
const byLook = new Map();
for (const [i, a] of looks.entries()) if (!fixed(i) && !byLook.has(a)) byLook.set(a, prepare([a, ...grid.filter(c => stray(c, a) <= STRAY)]));

// ---- How often each pair of compounds shares a cell ----
const cells = (await sampling).flat();
const share = Array.from({ length: n }, () => new Array(n).fill(0));
for (const l of cells) for (const i of l) for (const j of l) share[i][j] += 1 / cells.length;
// Pairs in at least a quarter of the cells count in full; rarer pairs need less, down to a third as much for pairs that hardly meet. A pair
// that no cell has together never needs telling apart, so it puts no limit on either colour
const weight = (i, j) => (share[i][j] > 0 ? 1 / Math.sqrt(Math.max(Math.min(1, share[i][j] / 0.25), 0.1)) : Infinity);
// A compound that no cell has at all stays at its look and takes no part in the choosing, so adding one changes no other colour
const used = ids.map((_, i) => share[i][i] > 0), moving = ids.map((_, i) => i).filter(i => used[i]);

const limit = Math.max(...looks.filter((_, i) => used[i]).map(chroma));
const prepared = looks.map((a, i) => {
  if (fixed(i)) return prepare([CHEM[i].col]);
  if (!used[i]) return prepare([a]);
  const row = byLook.get(a);
  return limit === vivid ? row : prepare(row.cs.filter(c => chroma(c) <= limit));
});
const cand = prepared.map(r => r.cs), P = prepared.map(r => r.p), thin = prepared.map(r => r.kept);

// ---- Solve ----
// The aim, in order: the pair that looks most alike for how often it shares a cell should look as unalike as any palette can make it;
// then the next closest pair, and so on (leximin: the smallest gap as large as it can be, then the next smallest, and so on).
// 1. Exhaustive search on a thinned grid, where each compound keeps candidates at least COARSE noticeable steps apart. For a threshold,
//    it either finds a palette that keeps every pair at least that far apart or proves there is none; halving the threshold closes in on
//    the best palette there is on that grid.
// 2. Refinement on the full grid by local search, from that palette, from today's colours and from the looks, then from many random
//    changes to the best so far. Everything is seeded, so a rerun gives the same palette.
const RESTARTS = 200, started = Date.now();
const W = ids.map((_, i) => ids.map((_, j) => weight(i, j)));
const far = (i, a, j, b) => { const p = P[i], q = P[j], x = p[3 * a] - q[3 * b], y = p[3 * a + 1] - q[3 * b + 1], z = p[3 * a + 2] - q[3 * b + 2]; return W[i][j] === Infinity ? Infinity : Math.sqrt(x * x + y * y + z * z) * W[i][j]; };
const gap = (col, i, j) => (weight(i, j) === Infinity ? Infinity : apart(col[i], col[j]) * weight(i, j));

// A palette whose every pair is at least t apart, or null if there is none. The search keeps every compound's colours arc-consistent: a
// colour stays only while every other compound still has some colour far enough from it. It colours next the compound with fewest
// colours left for how often its constraints have caused dead ends, and goes back when a compound has none left.
const COUNT = cand.map(c => c.length);
const resid = ids.map((_, j) => ids.map((_, k) => (j === k ? null : new Int32Array(COUNT[j]).fill(-1)))); // the colour of k that last let j's stay
const wdeg = ids.map(() => new Float64Array(n).fill(1));
const aliveOf = (D, k) => { const a = new Uint8Array(COUNT[k]); for (const c of D) a[c] = 1; return a; };
let steps = 0;
function palette(t) {
  const x = ids.map((_, i) => (used[i] ? -1 : 0)); // compounds no cell has are coloured from the start
  const revise = (dom, alive, j, k) => { // j's colours that still have a far enough colour in k
    const Dj = dom[j], Dk = dom[k], al = alive[k], r = resid[j][k]; let out = null, m = 0;
    for (let s = 0; s < Dj.length; s++) {
      const b = Dj[s], c = r[b]; let ok = c >= 0 && al[c] === 1 && far(j, b, k, c) >= t;
      if (!ok) for (let u = 0; u < Dk.length; u++) if (far(j, b, k, Dk[u]) >= t) { r[b] = Dk[u]; ok = true; break; }
      if (ok) { if (out) out[m++] = b; } else if (!out) { out = new Int32Array(Dj.length); out.set(Dj.subarray(0, s)); m = s; }
    }
    return out ? out.subarray(0, m) : Dj;
  };
  const settle = (dom, alive, queue) => { // arc consistency over the uncoloured compounds; false if one runs out
    while (queue.length) {
      const [j, k] = queue.pop(), D = revise(dom, alive, j, k);
      if (D === dom[j]) continue;
      if (!D.length) { wdeg[j][k]++; wdeg[k][j]++; return false; }
      dom[j] = D; alive[j] = aliveOf(D, j);
      for (let h = 0; h < n; h++) if (h !== j && h !== k && x[h] < 0) queue.push([h, j]);
    }
    return true;
  };
  const go = (dom, alive) => {
    let i = -1, bi = Infinity;
    for (let k = 0; k < n; k++) if (x[k] < 0) { let w = 0; for (let h = 0; h < n; h++) if (h !== k && x[h] < 0) w += wdeg[k][h]; const v = dom[k].length / (w || 1); if (v < bi) { bi = v; i = k; } }
    if (i < 0) return true;
    for (const a of dom[i]) {
      steps++;
      const d2 = dom.slice(), a2 = alive.slice(); d2[i] = Int32Array.of(a); a2[i] = aliveOf(d2[i], i); x[i] = a;
      const queue = []; for (let j = 0; j < n; j++) if (x[j] < 0) queue.push([j, i]);
      if (settle(d2, a2, queue) && go(d2, a2)) return true;
      x[i] = -1;
    }
    return false;
  };
  const dom = thin.map(o => Int32Array.from(o)), alive = dom.map(aliveOf), queue = [];
  for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) if (j !== k) queue.push([j, k]);
  return settle(dom, alive, queue) && go(dom, alive) ? x : null;
}
const minGap = x => { let m = Infinity; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) m = Math.min(m, far(i, x[i], j, x[j])); return m; };
let coarse = palette(0), lo = minGap(coarse), hi = lo + 1;
while (palette(hi)) hi += 1;
while (hi - lo > 0.002) { const mid = (lo + hi) / 2, x = palette(mid); if (x) { coarse = x; lo = minGap(x); } else hi = mid; }
const exhaustive = Date.now() - started;

// 2. Leximin: u beats v if, both sorted smallest first, u's first difference from v is larger
const pairs = x => { const v = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) v.push(far(i, x[i], j, x[j])); return v.sort((a, b) => a - b); };
const EPS = 1e-9;
const beats = (u, v) => { for (let k = 0; k < u.length; k++) { if (u[k] > v[k] + EPS) return true; if (u[k] < v[k] - EPS) return false; } return false; };
// Group nearby candidates. A neighbour that rules out the farthest
// corner of a box also rules out every colour inside it.
function group(p, indices, axis = 0) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const k of indices) for (let d = 0; d < 3; d++) {
    lo[d] = Math.min(lo[d], p[3 * k + d]);
    hi[d] = Math.max(hi[d], p[3 * k + d]);
  }
  let left = null, right = null;
  if (indices.length > 12) {
    indices.sort((i, j) => p[3 * i + axis] - p[3 * j + axis]);
    const mid = indices.length >> 1;
    left = group(p, indices.slice(0, mid), (axis + 1) % 3);
    right = group(p, indices.slice(mid), (axis + 1) % 3);
    indices = null;
  }
  return { lo, hi, indices, left, right };
}
const viable = new Int32Array(Math.max(...COUNT)), neighbours = new Float64Array(4 * n);
function collect(box, end, cutoff, count) {
  for (let k = 0; k < end; k += 4) {
    const x = Math.max(neighbours[k] - box.lo[0], box.hi[0] - neighbours[k]);
    const y = Math.max(neighbours[k + 1] - box.lo[1], box.hi[1] - neighbours[k + 1]);
    const z = Math.max(neighbours[k + 2] - box.lo[2], box.hi[2] - neighbours[k + 2]);
    if (Math.sqrt(x * x + y * y + z * z) * neighbours[k + 3] < cutoff) return count;
  }
  if (!box.indices) return collect(box.right, end, cutoff, collect(box.left, end, cutoff, count));
  for (const i of box.indices) viable[count++] = i;
  return count;
}
// Recolour one compound at a time to whatever beats the palette most, until none can
function descend(x) {
  // Only gaps touching i can change. Their minimum decides the comparison unless
  // it is nearly tied: unchanged gaps between the two minima could split their
  // difference into up to one EPS-sized step per pair in the sorted lists.
  const margin = n * (n - 1) / 2 * EPS;
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 0; i < n; i++) {
      if (COUNT[i] === 1) continue;
      // Try neighbours closest to the current colour first for quicker rejection.
      const near = moving.filter(j => j !== i && W[i][j] !== Infinity);
      if (!near.length) continue;
      near.sort((a, b) => far(i, x[i], a, x[a]) - far(i, x[i], b, x[b]));
      let pick = x[i], best = far(i, pick, near[0], x[near[0]]);
      for (let k = 0; k < near.length; k++) {
        const j = near[k], q = P[j], b = x[j] * 3;
        neighbours[4 * k] = q[b]; neighbours[4 * k + 1] = q[b + 1]; neighbours[4 * k + 2] = q[b + 2]; neighbours[4 * k + 3] = W[i][j];
      }
      // Each near tie can lower best by at most margin. Allow for all of
      // them before pruning, then scan survivors in original grid order.
      const count = collect(prepared[i].tree, 4 * near.length, best - (COUNT[i] + 1) * margin, 0);
      viable.subarray(0, count).sort();
      candidate: for (let u = 0; u < count; u++) {
        const a = viable[u];
        if (a === x[i]) continue;
        let low = Infinity;
        const p = P[i], l = p[3 * a], ca = p[3 * a + 1], cb = p[3 * a + 2];
        for (let m = 0; m < 4 * near.length; m += 4) {
          const dx = l - neighbours[m], dy = ca - neighbours[m + 1], dz = cb - neighbours[m + 2];
          const v = Math.sqrt(dx * dx + dy * dy + dz * dz) * neighbours[m + 3];
          if (v < best - margin) continue candidate;
          if (v < low) low = v;
        }
        if (low <= best + margin) { // near tie: compare the full sorted lists
          const y = x.slice(); y[i] = a;
          const z = x.slice(); z[i] = pick;
          if (!beats(pairs(y), pairs(z))) continue;
        }
        pick = a; best = low;
      }
      if (pick !== x[i]) { x[i] = pick; moved = true; }
    }
  }
  return { x, v: pairs(x) };
}
const today = CHEM.map((c, i) => (used[i] ? cand[i].indexOf(c.col) : 0));
const starts = [coarse, looks.map(() => 0)].concat(today.every(k => k >= 0) ? [today] : []);
let won = null;
for (const s of starts) { const got = descend(s.slice()); if (!won || beats(got.v, won.v)) won = got; }
const rng = Rng('palette/restarts');
for (let r = 0; r < RESTARTS; r++) {
  const x = won.x.slice();
  for (let k = 2 + Math.floor(rng() * 3); k > 0; k--) { const i = moving[Math.floor(rng() * moving.length)]; x[i] = Math.floor(rng() * COUNT[i]); }
  const got = descend(x);
  if (beats(got.v, won.v)) won = got;
}
const col = won.x.map((a, i) => cand[i][a]);

// ---- Report ----
const now = CHEM.map(c => c.col);
const closest = (cols, k) => {
  const out = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) out.push([gap(cols, a, b), a, b]);
  return out.sort((x, y) => x[0] - y[0]).slice(0, k).map(([, a, b]) => `${ids[a]}–${ids[b]} ${apart(cols[a], cols[b]).toFixed(1)} steps (share ${(share[a][b] * 100).toFixed(0)}%)`).join(', ');
};
console.log(`${cells.length} plausible cells. Share of cells counted for colour separation: ` + ids.map((id, i) => `${id} ${(share[i][i] * 100).toFixed(0)}%`).join(', '));
console.log(`\nExhaustive search on candidates ${COARSE} steps apart (${thin.map(t => t.length).join(', ')} per compound): the closest pair is at best ${lo.toFixed(3)}, proven (${steps} steps, ${(exhaustive / 1000).toFixed(1)} s).`);
console.log(`Refined on the full grid: the closest gaps are ${won.v.slice(0, 4).map(v => v.toFixed(3)).join(', ')} (${((Date.now() - started - exhaustive) / 1000).toFixed(1)} s).`);
console.log('\nClosest pairs for how often they share a cell, now:   ' + closest(now, 5));
console.log('Closest pairs for how often they share a cell, solved: ' + closest(col, 5) + '\n');
CHEM.forEach((c, i) => console.log(`${c.id.padEnd(4)} ${c.col} -> ${col[i]}   ${stray(col[i], looks[i]).toFixed(0).padStart(2)} from its look ${looks[i]}${looks[i] === c.look.toLowerCase() ? '' : ` (lifted from ${c.look})`}${used[i] ? '' : ', excluded from pair scoring'}`));

if (process.argv.includes('--write')) {
  const file = new URL('../js/chem.js', import.meta.url);
  let src = readFileSync(file, 'utf8');
  CHEM.forEach((c, i) => { src = src.replace(new RegExp(`(\\{ id: '${c.id}',[^\\n]*?col: ')#[0-9a-fA-F]{6}(')`), `$1${col[i]}$2`); });
  writeFileSync(file, src);
  console.log('\nWritten to js/chem.js.');
}
