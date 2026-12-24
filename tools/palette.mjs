// The compound palette solver. Rerun it whenever a compound is added or a look changes:
//   node tools/palette.mjs           shows what it would choose
//   node tools/palette.mjs --write   puts its choice into js/chem.js
//
// Every compound has a look in js/chem.js: [the colour to start from, how far it may stray (ΔE, CIEDE2000), why]. The look is the
// colour people know the compound by, as sugar is pale, or else its atoms' colours in chemical diagrams: hydrogen white, carbon grey,
// nitrogen blue, oxygen red, sulfur yellow. A firm look strays little; a compound with no colour of its own may stray far.
// Within that, compounds are pushed apart the more often they share a cell. A player needs to tell apart what is in their own cell's
// store list and reactions, and hardly ever compares two compounds that no cell has together. How often two share a cell is measured
// on plausible cells: wild species made in every biome, and each start with a few complexes from near it on its web.
// Telling apart is judged at the size compounds are drawn, small: store dots, bars and text. On small marks blue–yellow differences fade
// first and lightness differences last (Stone, Szafir and Setlur, An engineering model for color difference as a function of size, 2014),
// so pale yellow beside white is no difference at all. Straying from a look is judged in CIEDE2000.
import { readFileSync, writeFileSync } from 'fs';
import { CHEM, RX } from '../js/chem.js';
import { BIOMES } from '../js/biomes.js';
import { newSpecies, mutate } from '../js/species.js';
import { STARTS } from '../js/parts.js';
import { makeWeb } from '../js/web.js';
import { BLOCKS } from '../js/cell.js';
import { Rng } from '../js/util.js';

const NOW = Infinity; // webs grown by the latest rules
const n = CHEM.length, ids = CHEM.map(c => c.id);
const missing = CHEM.filter(c => !c.look);
if (missing.length) { console.error('Give these a look in js/chem.js first:', missing.map(c => c.id).join(', ')); process.exit(1); }

// ---- How often each pair of compounds shares a cell ----
// A cell shows the building blocks, everything its complexes' reactions use or make (water too, in its reactions), and what it stores.
const seen = parts => {
  const s = new Set(BLOCKS);
  for (const p of parts) {
    if (p.type === 'enzyme') for (const [i] of RX[p.rx].re.concat(RX[p.rx].pr)) s.add(i);
    if (p.type === 'micro') s.add(p.res);
  }
  return [...s];
};
const cells = [];
for (const b of BIOMES) for (let k = 0; k < 30; k++) {
  const at = { T: b.T, pH: b.pH, light: b.light, c: Array.from(b.c) }, s = newSpecies(Rng(b.id + '/palette/' + k), at, 2 + (k % 4), { x: 0, y: 0 });
  for (let g = 0; g < 4; g++) mutate(s, Rng(b.id + '/palette/' + k + '/' + g), at, 3);
  cells.push(seen(s.g.items.map(it => it.p)));
}
for (const st of STARTS) for (let k = 0; k < 8; k++) {
  const w = makeWeb('palette/' + k + st.id, st, NOW), rng = Rng('palette/pick/' + k + st.id), near = [];
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) if (Math.abs(q) + Math.abs(r) + Math.abs(q + r) <= 6) {
    const p = w.tile(q + ',' + r).part; if (p.type === 'enzyme' || p.type === 'micro') near.push(p);
  }
  for (let m = 0; m < 4; m++) { const pick = st.parts.slice(); for (let j = 0; j < 2 + m; j++) pick.push(near[Math.floor(rng() * near.length)]); cells.push(seen(pick)); }
}
const share = Array.from({ length: n }, () => new Array(n).fill(0));
for (const l of cells) for (const i of l) for (const j of l) share[i][j] += 1 / cells.length;
// Pairs in at least a quarter of the cells count in full; rarer pairs need less, down to a third as much for pairs that hardly meet
const weight = (i, j) => 1 / Math.sqrt(Math.max(Math.min(1, share[i][j] / 0.25), 0.1));

// ---- Colour ----
const toLab = hex => {
  const lin = c => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92), [r, g, b] = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const f = v => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};
const RAD = Math.PI / 180, lab = new Map(), L = hex => lab.get(hex) || (lab.set(hex, toLab(hex)), lab.get(hex));
// CIEDE2000: how different two colours look
function dE(h1, h2) {
  const [L1, a1, b1] = L(h1), [L2, a2, b2] = L(h2), Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2, G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const A1 = a1 * (1 + G), A2 = a2 * (1 + G), C1 = Math.hypot(A1, b1), C2 = Math.hypot(A2, b2);
  const H1 = (Math.atan2(b1, A1) / RAD + 360) % 360, H2 = (Math.atan2(b2, A2) / RAD + 360) % 360;
  let dh = C1 * C2 === 0 ? 0 : H2 - H1; if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dL = L2 - L1, dC = C2 - C1, dH = 2 * Math.sqrt(C1 * C2) * Math.sin(dh / 2 * RAD), Lb = (L1 + L2) / 2, Cp = (C1 + C2) / 2;
  const hb = C1 * C2 === 0 ? H1 + H2 : Math.abs(H1 - H2) <= 180 ? (H1 + H2) / 2 : H1 + H2 < 360 ? (H1 + H2 + 360) / 2 : (H1 + H2 - 360) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * RAD) + 0.24 * Math.cos(2 * hb * RAD) + 0.32 * Math.cos((3 * hb + 6) * RAD) - 0.2 * Math.cos((4 * hb - 63) * RAD);
  const SL = 1 + 0.015 * (Lb - 50) ** 2 / Math.sqrt(20 + (Lb - 50) ** 2), SC = 1 + 0.045 * Cp, SH = 1 + 0.015 * Cp * T;
  const RT = -2 * Math.sqrt(Cp ** 7 / (Cp ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hb - 275) / 25) ** 2)) * RAD);
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}
// How many 50%-noticeable steps apart two colours are on a mark SIZE degrees across: about 0.4° for a store dot seen from 60 cm
const SIZE = 0.4, ND = [5.079 + 0.751 / SIZE, 5.339 + 1.541 / SIZE, 5.349 + 2.871 / SIZE];
const apart = (h1, h2) => { const p = L(h1), q = L(h2); return Math.hypot((p[0] - q[0]) / ND[0], (p[1] - q[1]) / ND[1], (p[2] - q[2]) / ND[2]); };
const hex = (h, s, l) => { // from hue, saturation and lightness, each 0 to 1
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, t = x => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
  return '#' + [t(h + 1 / 3), t(h), t(h - 1 / 3)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
};
// Colours bright enough to read on the dark water and panels, and no more vivid than the most vivid look, so the palette keeps its style
const looks = CHEM.map(c => c.look[0]), give = CHEM.map(c => c.look[1]);
const chroma = c => Math.hypot(L(c)[1], L(c)[2]), VIVID = Math.max(...looks.map(chroma)), GRID = [];
for (let h = 0; h < 360; h += 3) for (let l = 45; l <= 97; l += 3) for (let s = 0; s <= 100; s += 6) { const c = hex(h / 360, s / 100, l / 100); if (L(c)[0] >= 62 && chroma(c) <= VIVID) GRID.push(c); }
const cand = looks.map((a, i) => [a, ...GRID.filter(c => dE(c, a) <= give[i])]);

// ---- Solve ----
// Most of all, the pair that looks most alike for how often it shares a cell should look as unalike as it can. Then each compound
// keeps the rest of its pairs apart, and stays as near its look as that allows. Each compound in turn takes its best colour, until none moves.
const gap = (col, i, j) => apart(col[i], col[j]) * weight(i, j);
const col = looks.slice();
for (let sweep = 0, moved = true; moved && sweep < 20; sweep++) {
  moved = false;
  for (let i = 0; i < n; i++) {
    let rest = Infinity; // the closest pair not involving i
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (a !== i && b !== i) rest = Math.min(rest, gap(col, a, b));
    let best = col[i], key = null;
    for (const c of cand[i]) {
      const mine = []; for (let j = 0; j < n; j++) if (j !== i) mine.push(apart(c, col[j]) * weight(i, j));
      mine.sort((x, y) => x - y);
      const k = [Math.round(Math.min(rest, mine[0]) * 20), Math.round((mine[0] + mine[1] + mine[2]) * 2), -dE(c, looks[i])];
      if (!key || k[0] > key[0] || (k[0] === key[0] && (k[1] > key[1] || (k[1] === key[1] && k[2] > key[2])))) { key = k; best = c; }
    }
    if (best !== col[i]) { col[i] = best; moved = true; }
  }
}

// ---- Report ----
const now = CHEM.map(c => c.col);
const closest = (cols, k) => {
  const out = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) out.push([gap(cols, a, b), a, b]);
  return out.sort((x, y) => x[0] - y[0]).slice(0, k).map(([, a, b]) => `${ids[a]}–${ids[b]} ${apart(cols[a], cols[b]).toFixed(1)} steps (share ${(share[a][b] * 100).toFixed(0)}%)`).join(', ');
};
console.log(`${cells.length} plausible cells. Share of cells each compound is in: ` + ids.map((id, i) => `${id} ${(share[i][i] * 100).toFixed(0)}%`).join(', '));
console.log('\nClosest pairs for how often they share a cell, now:   ' + closest(now, 5));
console.log('Closest pairs for how often they share a cell, solved: ' + closest(col, 5) + '\n');
CHEM.forEach((c, i) => console.log(`${c.id.padEnd(4)} ${c.col} -> ${col[i]}   ${dE(col[i], looks[i]).toFixed(0).padStart(2)} from its look (may stray ${give[i]}): ${c.look[2]}`));

if (process.argv.includes('--write')) {
  const file = new URL('../js/chem.js', import.meta.url);
  let src = readFileSync(file, 'utf8');
  CHEM.forEach((c, i) => { src = src.replace(new RegExp(`(\\{ id: '${c.id}',[^\\n]*?col: ')#[0-9a-fA-F]{6}(')`), `$1${col[i]}$2`); });
  writeFileSync(file, src);
  console.log('\nWritten to js/chem.js.');
}
