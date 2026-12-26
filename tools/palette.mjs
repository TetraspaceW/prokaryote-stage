// The compound palette solver. Rerun it whenever a compound is added or a look changes:
//   node tools/palette.mjs           shows what it would choose
//   node tools/palette.mjs --write   puts its choice into js/chem.js
//   node tools/palette.mjs --only fe2,fe3 [--write]   solves for these alone, holding every other compound at its colour now
//
// Every compound has a look in js/chem.js: the colour to start from. The look is the colour people know the compound by, as sugar is
// pale, or the colour of the part of the cell it builds, as drawn (fatty acids the membrane, nucleotides the genome's DNA), or else its
// base atom’s Jmol colour (see js/chem.js). Water stays cyan and is excluded from pair scoring.
// Each compound may stray up to STRAY (distance in CIELAB) from its look.
// Compounds are drawn on dark water, so a look too dark to read there is first lifted to the darkest readable lightness, keeping its hue
// and as much of its saturation as a screen can show, as molecule viewers draw carbon grey on a dark background. It strays from there.
// Lifting, candidate generation and CIE76 scoring all use CSS D50 Lab.
// Within that, compounds are pushed apart the more often they share a cell. A player needs to tell apart what is in their own cell's
// store list and reactions, and never needs to tell apart two compounds that no cell has together: such a pair puts no limit on either
// colour, and a compound that no cell has at all keeps its look, so adding one moves no other colour. How often two share a cell is
// measured on plausible cells: wild species made in every biome, and each start with a few complexes from near it on its web.
// Telling apart and straying from a look are both judged by plain distance in CIELAB (CIE76 ΔE), which stays meaningful for large
// differences: 32 from white is a pastel. (CIEDE2000, made for small differences, squashes big ones: 32 from white reaches neon green.)
import { readFileSync, writeFileSync } from 'fs';
import { once } from 'node:events';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { rgbToLab, labToRGB, linearRGB } from '../js/colour.js';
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
const dE = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const inGamut = rgb => rgb.every(v => v >= -1e-12 && v <= 1 + 1e-12);
const READ = 62;
const allowed = (p, look) => p[0] >= READ && dE(p, look) <= STRAY && inGamut(labToRGB(p));
// Raise L* to the readability floor, reducing chroma along the same
// D50 Lab hue angle only as far as necessary to stay inside sRGB.
const lift = look => {
  const base = rgbToLab(linearRGB(look));
  if (base[0] >= READ) return base;
  const at = scale => [READ, base[1] * scale, base[2] * scale];
  if (inGamut(labToRGB(at(1)))) return at(1);
  let lo = 0, hi = 1;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (inGamut(labToRGB(at(mid)))) lo = mid; else hi = mid;
  }
  return at(lo);
};
// Sample concentric shells directly in Lab. Fibonacci directions cover
// each sphere at roughly two units between neighbours, including its poles.
const directions = count => Array.from({ length: count }, (_, i) => {
  const y = 1 - 2 * i / (count - 1), r = Math.sqrt(1 - y * y);
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  return [y, r * Math.cos(angle), r * Math.sin(angle)];
});
const move = (p, direction, step) => p.map((v, k) => v + step * direction[k]);
const looks = CHEM.map(c => lift(c.look));
const offsets = [];
for (let r = 2; r <= STRAY; r += 2) {
  for (const dir of directions(Math.ceil(Math.PI * r * r))) offsets.push(dir.map(v => v * (r - 1e-12)));
}
// Prepare candidate lists for each distinct look while the workers are sampling.
const ONLY = (k => (k >= 0 ? process.argv[k + 1].split(',') : null))(process.argv.indexOf('--only'));
const fixed = i => ONLY && !ONLY.includes(ids[i]);
const COARSE = 5;
function prepare(cs) {
  // Thin nearest the look first.
  const p = new Float64Array(cs.length * 3);
  cs.forEach((c, k) => p.set(c, 3 * k));
  const step = (a, b) => { const x = p[3 * a] - p[3 * b], y = p[3 * a + 1] - p[3 * b + 1], z = p[3 * a + 2] - p[3 * b + 2]; return Math.sqrt(x * x + y * y + z * z); };
  const kept = [], distances = cs.map(c => dE(c, cs[0])), indices = cs.map((_, k) => k);
  for (const k of indices.slice().sort((a, b) => distances[a] - distances[b])) if (kept.every(m => step(k, m) >= COARSE)) kept.push(k);
  return { cs, p, kept, tree: group(p, indices) };
}
const byLook = new Map();
for (const [i, a] of looks.entries()) {
  const key = CHEM[i].look;
  if (!fixed(i) && !byLook.has(key)) {
    const grid = offsets.map(v => move(a, v, 1)).filter(p => allowed(p, a));
    byLook.set(key, prepare([a, ...grid]));
  }
}
// ---- How often each pair of compounds shares a cell ----
const cells = (await sampling).flat();
const share = Array.from({ length: n }, () => new Array(n).fill(0));
for (const l of cells) for (const i of l) for (const j of l) share[i][j] += 1 / cells.length;
// Pairs in at least a quarter of the cells count in full; rarer pairs need less, down to a third as much for pairs that hardly meet. A pair
// that no cell has together never needs telling apart, so it puts no limit on either colour
const weight = (i, j) => (share[i][j] > 0 ? 1 / Math.sqrt(Math.max(Math.min(1, share[i][j] / 0.25), 0.1)) : Infinity);
// A compound that no cell has at all stays at its look and takes no part in the choosing, so adding one changes no other colour
const used = ids.map((_, i) => share[i][i] > 0), moving = ids.map((_, i) => i).filter(i => used[i]);

const prepared = looks.map((a, i) => {
  if (fixed(i)) return prepare([CHEM[i].lab]);
  if (!used[i]) return prepare([a]);
  return byLook.get(CHEM[i].look);
});
const cand = prepared.map(r => r.cs), P = prepared.map(r => r.p), thin = prepared.map(r => r.kept);

// ---- Solve ----
// The aim, in order: the pair that looks most alike for how often it shares a cell should look as unalike as any palette can make it;
// then the next closest pair, and so on (leximin: the smallest gap as large as it can be, then the next smallest, and so on).
// 1. Exhaustive search on a thinned grid, where each compound keeps candidates at least COARSE apart. For a threshold,
//    it either finds a palette that keeps every pair at least that far apart or proves there is none; halving the threshold closes in on
//    the best palette there is on that grid.
// 2. Refinement on the full grid by local search, from that palette, from today's colours and from the looks, then from many random
//    changes to the best so far. Everything is seeded, so a rerun gives the same palette.
const RESTARTS = 200, started = Date.now();
const W = ids.map((_, i) => ids.map((_, j) => weight(i, j)));
const far = (i, a, j, b) => { const p = P[i], q = P[j], x = p[3 * a] - q[3 * b], y = p[3 * a + 1] - q[3 * b + 1], z = p[3 * a + 2] - q[3 * b + 2]; return W[i][j] === Infinity ? Infinity : Math.sqrt(x * x + y * y + z * z) * W[i][j]; };
const gap = (col, i, j) => (weight(i, j) === Infinity ? Infinity : dE(col[i], col[j]) * weight(i, j));

// A palette whose every pair is at least t apart, or null if there is none. The search keeps every compound's colours arc-consistent: a
// colour stays only while every other compound still has some colour far enough from it. It colours next the compound with fewest
// colours left for how often its constraints have caused dead ends, and goes back when a compound has none left.
const COUNT = cand.map(c => c.length);
const wdeg = ids.map(() => new Float64Array(n).fill(1));
// One bit per colour, in thin order, with each compound starting on a word boundary.
// Reuse one set of domains and counts per depth so backtracking needs no allocation.
const words = thin.map(d => Math.ceil(d.length / 32));
const offset = [0];
for (const w of words) offset.push(offset.at(-1) + w);
const stack = Array.from({ length: n + 1 }, () => new Int32Array(offset[n]));
const sizes = Array.from({ length: n + 1 }, () => new Int32Array(n));
const queue = [];
let steps = 0, generation = 0;
const masks = thin.map(() => words.map(() => null));
function palette(t) {
  const x = ids.map((_, i) => (used[i] ? -1 : 0));
  // Process four candidates together. Each group of four has 16 possible
  // subsets. For each, cache which colours of j conflict with the entire subset.
  // The last word marks which threshold the row was computed for.
  generation++;
  // An empty row means this subset supports every colour of j. Skip such
  // arcs entirely when the compound indices fit in one bit mask.
  const possible = thin.map((d, k) => {
    let neighbours = 0;
    for (let j = 0; j < n; j++) if (j !== k && W[j][k] !== Infinity) neighbours |= 1 << j;
    return new Int32Array(words[k] * 8 * 16).fill(neighbours);
  });
  let uncoloured = 0;
  for (const j of moving) uncoloured |= 1 << j;
  const push = (dom, k, skip) => {
    let needed = skip < 0 ? uncoloured : uncoloured & ~(1 << skip);
    if (n <= 32) {
      const p = possible[k];
      for (let w = words[k] - 1; w >= 0 && needed; w--) {
        let bits = dom[offset[k] + w];
        while (bits && needed) {
          const sub = 7 - (Math.clz32(bits) >>> 2), mask = (bits >>> (sub * 4)) & 15;
          bits ^= mask << (sub * 4);
          needed &= p[(8 * w + sub) * 16 + mask];
        }
      }
      for (; needed; needed &= needed - 1) queue.push(31 - Math.clz32(needed & -needed), k);
      return;
    }
    for (let j = 0; j < n; j++) if (j !== skip && j !== k && x[j] < 0 && W[j][k] !== Infinity) queue.push(j, k);
  };
  const conflicts = (k, j, group, mask, cache) => {
    const len = words[j], index = group * 16 + mask, row = index * (len + 1);
    if (cache[row + len] === generation) return row;
    const bit = mask & -mask;
    let any = 0;
    if (mask === bit) {
      const a = thin[k][4 * group + 31 - Math.clz32(bit)];
      // The root domain only shrinks. Colours already gone there cannot
      // reappear in any branch at this threshold.
      const p = P[k], q = P[j], l = p[3 * a], u = p[3 * a + 1], v = p[3 * a + 2], weight = W[k][j];
      for (let w = 0; w < len; w++) {
        let bad = 0;
        for (let left = stack[0][offset[j] + w]; left; left &= left - 1) {
          const bit = left & -left, b = thin[j][32 * w + 31 - Math.clz32(bit)] * 3;
          const dx = l - q[b], dy = u - q[b + 1], dz = v - q[b + 2];
          if (Math.sqrt(dx * dx + dy * dy + dz * dz) * weight < t) bad |= bit;
        }
        cache[row + w] = bad;
        any |= bad;
      }
    } else {
      const left = conflicts(k, j, group, bit, cache), right = conflicts(k, j, group, mask ^ bit, cache);
      for (let u = 0; u < len; u++) {
        cache[row + u] = cache[left + u] & cache[right + u];
        any |= cache[row + u];
      }
    }
    if (!any) possible[k][index] &= ~(1 << j);
    cache[row + len] = generation;
    return row;
  };
  // A colour of j is unsupported only if it conflicts with EVERY remaining
  // colour of k. Intersect rows, trying colours farthest from the look first.
  const unsupported = new Int32Array(Math.max(...words));
  const revise = (dom, j, k) => {
    const start = offset[j], len = words[j];
    for (let w = 0; w < len; w++) unsupported[w] = dom[start + w];
    let cache = masks[k][j];
    if (!cache) cache = masks[k][j] = new Int32Array(8 * words[k] * 16 * (len + 1));
    for (let w = words[k] - 1; w >= 0; w--) {
      let bits = dom[offset[k] + w];
      while (bits) {
        const sub = 7 - (Math.clz32(bits) >>> 2);
        const mask = (bits >>> (sub * 4)) & 15;
        bits ^= mask << (sub * 4);
        const group = 8 * w + sub;
        const row = (group * 16 + mask) * (len + 1);
        if (cache[row + len] !== generation) conflicts(k, j, group, mask, cache);
        let any = 0;
        for (let u = 0; u < len; u++) {
          unsupported[u] &= cache[row + u];
          any |= unsupported[u];
        }
        if (!any) return 0;
      }
    }
    let removed = 0;
    for (let w = 0; w < len; w++) {
      dom[start + w] ^= unsupported[w];
      for (let bits = unsupported[w]; bits; bits &= bits - 1) removed++;
    }
    return removed;
  };
  const settle = (dom, size) => {
    while (queue.length) {
      const k = queue.pop(), j = queue.pop();
      const removed = revise(dom, j, k);
      if (!removed) continue;
      size[j] -= removed;
      if (!size[j]) { wdeg[j][k]++; wdeg[k][j]++; queue.length = 0; return false; }
      push(dom, j, k);
    }
    return true;
  };
  const go = depth => {
    const dom = stack[depth], size = sizes[depth];
    let i = -1, bi = Infinity;
    for (let k = 0; k < n; k++) if (x[k] < 0) { let w = 0; for (let h = 0; h < n; h++) if (h !== k && x[h] < 0) w += wdeg[k][h]; const v = size[k] / (w || 1); if (v < bi) { bi = v; i = k; } }
    if (i < 0) return true;
    // Visit low bits first to preserve the original candidate order.
    for (let w = offset[i]; w < offset[i + 1]; w++) for (let bits = dom[w]; bits; bits &= bits - 1) {
      steps++;
      const bit = bits & -bits;
      x[i] = thin[i][32 * (w - offset[i]) + 31 - Math.clz32(bit)];
      const d2 = stack[depth + 1], s2 = sizes[depth + 1];
      d2.set(dom); d2.fill(0, offset[i], offset[i + 1]); d2[w] = bit;
      s2.set(size); s2[i] = 1;
      uncoloured &= ~(1 << i);
      push(d2, i, -1);
      if (settle(d2, s2) && go(depth + 1)) return true;
      uncoloured |= 1 << i;
      x[i] = -1;
    }
    return false;
  };
  const dom = stack[0], size = sizes[0];
  dom.fill(-1);
  for (let j = 0; j < n; j++) {
    size[j] = thin[j].length;
    if (size[j] % 32) dom[offset[j + 1] - 1] >>>= 32 - size[j] % 32;
    for (let k = 0; k < n; k++) if (j !== k && W[j][k] !== Infinity) queue.push(j, k);
  }
  return settle(dom, size) && go(0) ? x : null;
}
const minGap = x => { let m = Infinity; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) m = Math.min(m, far(i, x[i], j, x[j])); return m; };
let coarse = palette(0), lo = minGap(coarse), hi = lo + 2 * COARSE;
while (palette(hi)) hi += 2 * COARSE;
while (hi - lo > 0.01) { const mid = (lo + hi) / 2, x = palette(mid); if (x) { coarse = x; lo = minGap(x); } else hi = mid; }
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
const starts = [coarse, looks.map(() => 0)];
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
const now = CHEM.map(c => c.lab);
const score = cols => {
  const v = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) v.push(gap(cols, i, j));
  return v.sort((a, b) => a - b);
};
// Refine off the grid with progressively smaller floating-point moves.
const dirs = directions(48);
function polish(cols) {
  let best = score(cols);
  for (let step = 1; step >= 0.001; step /= 2) {
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (const i of moving) if (!fixed(i)) {
        const p = cols[i];
        // Only gaps touching i change. Reject obvious losses before sorting
        // all pairs, leaving the same tolerance for ties as the grid search.
        const near = moving.filter(j => j !== i && W[i][j] !== Infinity);
        const minimum = value => {
          let g = Infinity;
          for (const j of near) g = Math.min(g, W[i][j] * dE(value, cols[j]));
          return g;
        };
        let choice = p, min = minimum(p);
        for (const dir of dirs) {
          const trial = move(p, dir, step);
          if (!allowed(trial, looks[i])) continue;
          const g = minimum(trial);
          if (g < min - best.length * EPS) continue;
          cols[i] = trial;
          const v = score(cols);
          if (beats(v, best)) { best = v; choice = trial; min = g; }
        }
        cols[i] = choice;
        if (choice !== p) changed = true;
      }
      if (!changed) break;
    }
  }
  return best;
}
const refined = polish(col);
// Keep a better previously saved solution, including colours between grid points.
if (now.every((p, i) => fixed(i) || (used[i] ? allowed(p, looks[i]) : dE(p, looks[i]) === 0)) && beats(score(now), refined)) col.splice(0, n, ...now);

// ---- Report ----
const format = p => '[' + p.map(v => v.toFixed(4)).join(', ') + ']';
const closest = (cols, k) => {
  const out = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) out.push([gap(cols, a, b), a, b]);
  return out.sort((x, y) => x[0] - y[0]).slice(0, k).map(([, a, b]) => `${ids[a]}–${ids[b]} ΔE ${dE(cols[a], cols[b]).toFixed(1)} (share ${(share[a][b] * 100).toFixed(0)}%)`).join(', ');
};
console.log(`${cells.length} plausible cells. Share of cells counted for colour separation: ` + ids.map((id, i) => `${id} ${(share[i][i] * 100).toFixed(0)}%`).join(', '));
console.log(`\nExhaustive search on candidates ΔE ${COARSE} apart (${thin.map(t => t.length).join(', ')} per compound): the closest pair is at best ${lo.toFixed(3)}, proven (${steps} steps, ${(exhaustive / 1000).toFixed(1)} s).`);
console.log(`After continuous refinement: the closest gaps are ${score(col).slice(0, 4).map(v => v.toFixed(3)).join(', ')} (${((Date.now() - started - exhaustive) / 1000).toFixed(1)} s).`);
console.log('\nClosest pairs for how often they share a cell, now:   ' + closest(now, 5));
console.log('Closest pairs for how often they share a cell, solved: ' + closest(col, 5) + '\n');
CHEM.forEach((c, i) => console.log(`${c.id.padEnd(4)} ${format(now[i])} -> ${format(col[i])}   ΔE ${dE(col[i], looks[i]).toFixed(2)} from ${format(looks[i])}${used[i] ? '' : ', excluded from pair scoring'}`));

if (process.argv.includes('--write')) {
  const file = new URL('../js/chem.js', import.meta.url);
  const src = readFileSync(file, 'utf8');
  let written = 0;
  const out = src.replace(/(\{ id: '(\w+)',[^\n]*?lab: )\[[^\]]+\]/g, (_, prefix, id) => {
    const i = ids.indexOf(id);
    if (i < 0) throw new Error('Unknown compound ' + id);
    written++;
    return prefix + JSON.stringify(col[i]);
  });
  if (written !== n) throw new Error('Expected one Lab triple per compound');
  writeFileSync(file, out);
  console.log('Written to js/chem.js.');
}
