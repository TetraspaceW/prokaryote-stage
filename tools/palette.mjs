// The compound palette solver. Rerun it whenever a compound is added or a look changes:
//   node tools/palette.mjs           shows what it would choose
//   node tools/palette.mjs --write   puts its choice into js/chem.js
//
// Every compound has a look in js/chem.js: [the colour to start from, how far it may stray (distance in CIELAB), why]. The look is the
// colour people know the compound by, as sugar is pale, or else its atoms' colours in chemical diagrams: hydrogen white, carbon grey,
// nitrogen blue, oxygen red, sulfur yellow. A firm look strays little; a compound with no colour of its own may stray far.
// Compounds are drawn on dark water, so a look too dark to read there is first lifted to the darkest readable lightness, keeping its hue
// and as much of its saturation as a screen can show, as molecule viewers draw carbon grey on a dark background. It strays from there.
// Lifting keeps hue in OKLab, where a lighter blue stays blue; in CIELAB it turns violet.
// Within that, compounds are pushed apart the more often they share a cell. A player needs to tell apart what is in their own cell's
// store list and reactions, and hardly ever compares two compounds that no cell has together. How often two share a cell is measured
// on plausible cells: wild species made in every biome, and each start with a few complexes from near it on its web.
// Telling apart is judged at the size compounds are drawn, small: store dots, bars and text. On small marks blue–yellow differences fade
// first and lightness differences last (Stone, Szafir and Setlur, An engineering model for color difference as a function of size, 2014),
// so pale yellow beside white is no difference at all. Straying from a look is judged by plain distance in CIELAB, which stays meaningful
// for large moves: 32 from white is a pastel. (CIEDE2000, made for small differences, squashes big ones: 32 from white reaches neon green.)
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
const looks = CHEM.map(c => lift(c.look[0])), give = CHEM.map(c => c.look[1]);
const chroma = c => Math.hypot(L(c)[1], L(c)[2]), VIVID = Math.max(...looks.map(chroma)), GRID = [];
for (let h = 0; h < 360; h += 3) for (let l = 45; l <= 97; l += 3) for (let s = 0; s <= 100; s += 6) { const c = hex(h / 360, s / 100, l / 100); if (L(c)[0] >= READ && chroma(c) <= VIVID) GRID.push(c); }
const cand = looks.map((a, i) => [a, ...GRID.filter(c => stray(c, a) <= give[i])]);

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
      const k = [Math.round(Math.min(rest, mine[0]) * 20), Math.round((mine[0] + mine[1] + mine[2]) * 2), -stray(c, looks[i])];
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
CHEM.forEach((c, i) => console.log(`${c.id.padEnd(4)} ${c.col} -> ${col[i]}   ${stray(col[i], looks[i]).toFixed(0).padStart(2)} from its look ${looks[i]}${looks[i] === c.look[0].toLowerCase() ? '' : ` (lifted from ${c.look[0]})`}, may stray ${give[i]}: ${c.look[2]}`));

if (process.argv.includes('--write')) {
  const file = new URL('../js/chem.js', import.meta.url);
  let src = readFileSync(file, 'utf8');
  CHEM.forEach((c, i) => { src = src.replace(new RegExp(`(\\{ id: '${c.id}',[^\\n]*?col: ')#[0-9a-fA-F]{6}(')`), `$1${col[i]}$2`); });
  writeFileSync(file, src);
  console.log('\nWritten to js/chem.js.');
}
