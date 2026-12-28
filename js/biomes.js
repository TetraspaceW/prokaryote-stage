// The lie of the land: an endless map of big regions, worked out from the seed alone, so any spot can be asked about
// at any time. The live part of the world (world.js) is a small window that slides over it.
import { Rng, clamp, lerp, hashStr, TAU } from './util.js';
import { CHEM, IX, NF, RESOURCES, RX } from './chem.js';
import { PLACES } from './copy.js';

// Micrometres between the middles of neighbouring regions: a little further than a cell with one flagellum gets in a generation
// (11 um/s for a minute and a half) if it does nothing but swim straight. One that stops to feed stays where it was born.
// EDGE is how gradually one region's water gives way to the next. Regions sit far enough apart that the middle of each, where at
// least 95% of the water is its own, takes up about two fifths of it.
export const REGION = 1240;
const EDGE = 130, JITTER = 0.25, CLIMES = 1.9; // how gradually regions blend, how irregular they are, and how many share a climate
// Water is patchy, each compound in a pattern of its own, so that none rises and falls with another: two waves crossing, each 90-140 µm
// long, at its own angle and phase, spread by the golden ratio. For each compound, for each wave: its wavenumber along x and y, and phase.
const GOLD = (Math.sqrt(5) - 1) / 2, frac = v => v - Math.floor(v);
const RIPPLE = Float64Array.from({ length: NF * 6 }, (_, n) => {
  const i = n / 6 | 0, j = (n % 6) / 3 | 0, a = Math.PI * frac(i * GOLD + j / 2), k = TAU / (90 + 50 * frac((2 * i + j + 1) * GOLD));
  return [k * Math.cos(a), k * Math.sin(a), TAU * frac(i * 0.7548776662 + j * 0.5698402910)][n % 3];
});
const ripple = (i, x, y) => { const r = RIPPLE, q = 6 * i; return 0.5 + 0.25 * Math.sin(r[q] * x + r[q + 1] * y + r[q + 2]) + 0.25 * Math.sin(r[q + 3] * x + r[q + 4] * y + r[q + 5]); }; // 0 to 1, 0.5 on average
export const CHUNK = 80; // rocks and chimneys are laid out in squares this wide

// T, pH, light and the resting level of each compound. like: where it falls on the heat, sun and acid maps (0 to 1).
// Lipids gather where cells pile up and burst, in mud and mats. Phosphate is scarce in open water, where life strips it, richer in
// mud and acid water, where rotting and acid free it, and richest in soda lakes, whose water keeps the calcium that would take it out of
// solution. Nucleotides, from cells that burst, are a trace everywhere but mud, and the vents
// that carried the first cells, which lived on what the rock made, as the last common ancestor seems to have [@Weiss2016].
// Silt browns the water and its grains soak up loose viruses.
// Rocks specify the count per square, smallest and largest size, and kinds.
// Physical areas, circulation and gas transfer are in data/geology.json.
// data/geology.json assigns each global geological input to its receiving habitats.
// Rivers bring weathered phosphate, sulfate and iron, vents bring reduced gases, and seeps release gas from buried mud.
// The deep ocean receives hydrothermal iron directly. Inland waters start with their local mineral inventories.
// Marine food entries count local patch units. Planet.ground converts
// them to bulk concentrations, sets phosphate from the deep ocean and
// uses oxic nitrogen proportions to partition dissolved fixed nitrogen.
// Carbonate exchange replaces the CO₂ entries with the buffered concentration.
// c is the local oxic reference. Earlier starts use start for surface
// patches. Planet.ground separately initializes the atmosphere, deep
// ocean and rocks for each date. Without oxygen there was
// next to no sulfate, which comes from rock that oxygen weathers, and next to no nitrate, which cells make from ammonia with oxygen.
// archean: a biome's own share of today's levels then, where it differs. then: its levels then outright, for iron. The Archean sea was
// full of dissolved ferrous iron, which oxygen has since rusted out of all but acid, buried and vent water; the rust settled, and
// grains of it hang in water wherever iron meets oxygen, as at iron springs and in mats.
const ARCHEAN = { o2: 0.03, so4: 0.02, no3: 0.02 }; // what is left of each compound then, of c
const UNLISTED = { n2: 0.42 }; // what water holds of what a biome does not list: dissolved nitrogen, the same everywhere
const B = (id, T, pH, light, like, c, o) => {
  const b = { id, name: PLACES[id], T, pH, light, like, silt: 0, ...o, c: Float64Array.from(RESOURCES, compound => c[compound.id] || UNLISTED[compound.id] || 0) };
  b.start = b.c.map((v, i) => (o && o.then && o.then[CHEM[i].id]) ?? v * ((o && o.archean && o.archean[CHEM[i].id]) ?? ARCHEAN[CHEM[i].id] ?? 1));
  // Split the oxic starting inventory of oxidised nitrogen. Give the mat enough
  // nitrite to support specialists. In early water it must first be produced.
  b.c[IX.no2] = b.c[IX.no3] * (id === 'mat' ? 0.25 : 0.1);
  b.c[IX.no3] -= b.c[IX.no2];
  return b;
};
export const BIOMES = [
  B('shallows', 26, 7.7, 0.85, [0.4, 0.85, 0.5], { co2: 0.36, o2: 0.16, nh3: 0.19, glc: 0.045, aa: 0.045, ace: 0.05, ch4: 0.03, h2s: 0.02, so4: 0.28, h2: 0.01, no3: 0.26, fa: 0.004, pho: 0.03, nuc: 0.02, fe2: 0.004, fe3: 0.06 },
    { then: { fe2: 0.3, fe3: 0.03 }, rocks: [2, 1.6, 4.2, ['quartz', 'quartz', 'clay']] }),
  B('open', 25, 7.4, 0.26, [0.32, 0.5, 0.45], { co2: 0.36, o2: 0.12, nh3: 0.18, glc: 0.045, aa: 0.045, ace: 0.05, ch4: 0.03, h2s: 0.03, so4: 0.2, h2: 0.01, no3: 0.12, fa: 0.004, pho: 0.02, nuc: 0.02, fe2: 0.003, fe3: 0.03 },
    { then: { fe2: 0.35, fe3: 0.02 }, rocks: [1.2, 1.4, 3.4, ['quartz', 'clay', 'pyrite']] }),
  B('mud', 33, 6.9, 0.03, [0.55, 0.2, 0.45], { co2: 0.42, o2: 0.012, nh3: 0.24, glc: 0.06, aa: 0.06, ace: 0.16, ch4: 0.16, h2s: 0.08, so4: 0.1, h2: 0.06, no3: 0.02, fa: 0.04, pho: 0.2, nuc: 0.05, fe2: 0.5, fe3: 0.6 },
    { then: { fe2: 0.6, fe3: 0.25 }, silt: 1, rocks: [4.5, 2, 6.5, ['rock', 'rock', 'clay', 'clay', 'quartz']] }),
  B('mat', 35, 6.6, 0.12, [0.55, 0.45, 0.72], { co2: 0.4, o2: 0.03, nh3: 0.2, glc: 0.045, aa: 0.045, ace: 0.08, ch4: 0.04, h2s: 0.32, so4: 0.25, h2: 0.03, no3: 0.2, fa: 0.03, pho: 0.1, nuc: 0.03, fe2: 0.15, fe3: 0.3 },
    { then: { fe2: 0.4, fe3: 0.1 }, silt: 0.45, rocks: [3, 1.6, 4.6, ['pyrite', 'clay', 'rock']] }),
  B('seep', 8, 7.8, 0.01, [0.12, 0.2, 0.45], { co2: 0.3, o2: 0.02, nh3: 0.2, glc: 0.04, aa: 0.045, ace: 0.12, ch4: 0.6, h2s: 0.12, so4: 0.36, h2: 0.04, no3: 0.04, fa: 0.015, pho: 0.08, nuc: 0.025, fe2: 0.2, fe3: 0.15 },
    { then: { fe2: 0.4, fe3: 0.05 }, silt: 0.3, rocks: [3, 2, 5.5, ['carbonate', 'rock', 'rock']] }),
  B('ice', 4, 8, 0.6, [0.08, 0.8, 0.45], { co2: 0.42, o2: 0.34, nh3: 0.16, glc: 0.04, aa: 0.04, ace: 0.04, ch4: 0.02, h2s: 0.01, so4: 0.28, h2: 0.006, no3: 0.3, fa: 0.003, pho: 0.04, nuc: 0.015, fe2: 0.003, fe3: 0.05 },
    { then: { fe2: 0.25, fe3: 0.02 }, rocks: [2.4, 2, 6, ['ice', 'ice', 'ice', 'quartz']] }),
  B('alkaline', 58, 8.8, 0.02, [0.85, 0.2, 0.2], { co2: 0.44, o2: 0.01, nh3: 0.4, glc: 0.04, aa: 0.055, ace: 0.24, ch4: 0.34, h2s: 0.05, so4: 0.08, h2: 0.42, no3: 0.015, fa: 0.006, pho: 0.05, nuc: 0.04, fe2: 0.03, fe3: 0.05 },
    { then: { fe2: 0.08, fe3: 0.01 }, vent: { k: 'alk', p: 0.4, T: 17, pH: 0.7 }, rocks: [2, 1.8, 4.6, ['carbonate', 'carbonate', 'rock']] }),
  B('smoker', 78, 4.6, 0.01, [0.95, 0.15, 0.8], { co2: 0.56, o2: 0.02, nh3: 0.24, glc: 0.04, aa: 0.04, ace: 0.06, ch4: 0.06, h2s: 0.6, so4: 0.16, h2: 0.14, no3: 0.03, fa: 0.004, pho: 0.04, nuc: 0.02, fe2: 0.8, fe3: 0.25 },
    { then: { fe2: 0.9, fe3: 0.03 }, vent: { k: 'acid', p: 0.4, T: 24, pH: -1 }, rocks: [2.4, 1.8, 5, ['pyrite', 'rock', 'rock']] }),
  B('spring', 56, 7.6, 0.72, [0.88, 0.8, 0.45], { co2: 0.45, o2: 0.12, nh3: 0.2, glc: 0.05, aa: 0.045, ace: 0.08, ch4: 0.03, h2s: 0.12, so4: 0.2, h2: 0.08, no3: 0.08, fa: 0.008, pho: 0.06, nuc: 0.02, fe2: 0.02, fe3: 0.3 },
    { then: { fe2: 0.4, fe3: 0.05 }, rocks: [2.4, 1.8, 5, ['quartz', 'quartz', 'carbonate']] }),
  B('acid', 38, 2.9, 0.5, [0.6, 0.65, 0.95], { co2: 0.4, o2: 0.14, nh3: 0.22, glc: 0.045, aa: 0.045, ace: 0.05, ch4: 0.02, h2s: 0.2, so4: 0.8, h2: 0.04, no3: 0.05, fa: 0.004, pho: 0.15, nuc: 0.015, fe2: 0.7, fe3: 0.15 },
    { then: { fe2: 0.8, fe3: 0.04 }, archean: { so4: 1 }, rocks: [2.4, 1.6, 4.6, ['pyrite', 'clay', 'quartz']] }), // volcanic gas makes sulfuric acid in hot water, oxygen or not
  B('soda', 30, 10.2, 0.65, [0.5, 0.75, 0.05], { co2: 0.55, o2: 0.2, nh3: 0.38, glc: 0.05, aa: 0.05, ace: 0.08, ch4: 0.05, h2s: 0.06, so4: 0.3, h2: 0.015, no3: 0.08, fa: 0.008, pho: 0.6, nuc: 0.03, fe2: 0.002, fe3: 0.04 },
    { then: { fe2: 0.04, fe3: 0.01 }, rocks: [2, 1.6, 4.4, ['salt', 'salt', 'clay']] }),
];
// Light as a share of the brightest there is, the open shallows
export const SUN = Math.max(...BIOMES.map(b => b.light));
export const sunlit = light => clamp(light / SUN);
// Light is a budget. A run of an uphill reaction needs E, and a rate counts its busiest compound, so each unit of rate needs
// E / norm. Full sun gives each unit of rate as much as the oxygenic photosystem needs, so that runs flat out in the shallows;
// anything needing less gets by on dimmer light, and nothing goes faster than its own rate, however bright.
const OXY = RX['co2+h2o>glc+o2'], FULL_SUN = OXY.E / OXY.norm;
export const lit = (rx, light, E = rx.E) => clamp(sunlit(light) * FULL_SUN * rx.norm / E); // E: what the complex's reaction needs, if not its energy at 25 °C
// The light pigment catches, as energy per second, for so much antenna: in full sun, a unit catches what a unit of rate of oxygenic
// photosynthesis needs before its shield against oxygen
export const caught = (light, ant) => sunlit(light) * FULL_SUN * ant;
// A bare reaction centre's own core of pigment catches this share of the light it could use; antennae must catch the rest
export const CORE = 0.15;
export const BIOME = Object.fromEntries(BIOMES.map(b => [b.id, b]));

// What stands out in some water: compounds well above what they are elsewhere, most striking first
const USUAL = RESOURCES.map((_, i) => BIOMES.reduce((s, b) => s + b.c[i], 0) / BIOMES.length);
export const richIn = b => [...b.c.keys()].filter(i => b.c[i] > 0.12 && b.c[i] > USUAL[i] * 1.25).sort((x, y) => b.c[y] / USUAL[y] - b.c[x] / USUAL[x]);
// What life there has used up, or let build up, against how the water started out (Land.from)
export const shifted = (o, c) => { const l = [...c.keys()].filter(i => Math.abs(c[i] - o[i]) > 0.04).sort((x, y) => Math.abs(c[y] - o[y]) - Math.abs(c[x] - o[x])); return { less: l.filter(i => c[i] < o[i] * 0.7), more: l.filter(i => c[i] > o[i] * 1.4) }; };
// What a cell could find there, more than a trace of it. By weight, since one glucose goes as far as six CO₂; water holds more hydrogen than its level says
const ATOM = { H: 1, C: 12, N: 14, O: 16, S: 32, P: 31, Fe: 56 }, WEIGHT = CHEM.map(c => Object.keys(c.a).reduce((s, k) => s + ATOM[k] * c.a[k], 0) * (c.rich || 1));
export const findable = (b, c = b.c) => [...c.keys()].filter(i => c[i] * WEIGHT[i] > 2); // c: the water to look in, if not today's

const ease = t => t * t * (3 - 2 * t);
// Borders bend; x, y and the answer are in regions
const warpX = (x, y) => 0.063 * Math.sin(y * 4) + 0.027 * Math.sin(x * 8.6 + y * 10), warpY = (x, y) => 0.063 * Math.sin(x * 4.3 + 2) + 0.027 * Math.sin(x * 10.7 - y * 7.9 + 1);

export class Land {
  constructor(seed, home) {
    this.seed = seed; this.sites = new Map(); this.marks = new Map(); this.di = this.dj = 0;
    this.chem = Object.fromEntries(BIOMES.map(b => [b.id, b.start.slice()])); // the water of each biome as life has made it
    this.from = Object.fromEntries(BIOMES.map(b => [b.id, b.start])); // and as it was when the game began: the Archean's, or today's for a lineage from after the planet changed
    this.hood = []; this.W = new Float64Array(9); this.D = new Float64Array(9); this.out = { T: 0, pH: 0, light: 0, silt: 0, c: new Float64Array(NF) };
    this.clim = null; // habitat warmth, pH and light relative to the common reference climate
    this.spots = new Map(); // waterAt: what stays the same about the spots asked after
    // Number the regions so that the nearest one of the wanted kind is 0,0: lineages start where they can live
    if (home) this.settleOn(home);
  }
  settleOn(home) {
    let best = null, bd = 1e9;
    for (let R = 0; R < 40 && !best; R++) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const d = i * i + j * j; if (Math.max(Math.abs(i), Math.abs(j)) === R && d < bd && this.site(i, j).b.id === home) { best = [i, j]; bd = d; }
    }
    this.sites.clear(); this.spots.clear(); if (best) [this.di, this.dj] = best; else this.forced = home;
  }
  roll(kind, i, j) { return Rng(hashStr(this.seed + '/' + kind + '/' + i + ',' + j)); }
  // Smooth random maps, much wider than a region, so neighbours tend to resemble each other
  clime(kind, u, v) {
    const at = (i, j) => { const k = kind + i + ',' + j; let q = this.marks.get(k); if (q === undefined) this.marks.set(k, q = this.roll(kind, i, j)()); return q; };
    const i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    return clamp((lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), b) - 0.5) * 1.7 + 0.5);
  }
  // Biomes by how well they suit a region's climate, best first
  suits(I, J) {
    const key = 's' + I + ',' + J; let l = this.marks.get(key); if (l) return l;
    const r = this.roll('kind', I, J), w = ['heat', 'sun', 'acid'].map(k => clamp(this.clime(k, I / CLIMES, J / CLIMES) + r.range(-0.13, 0.13))), off = b => b.like.reduce((t, x, k) => t + (x - w[k]) ** 2, 0);
    this.marks.set(key, l = BIOMES.slice().sort((a, b) => off(a) - off(b))); return l;
  }
  // Every other region, as on a chessboard, takes its best that none of the four beside it has, so no biome runs on into the next
  kind(I, J) { const l = this.suits(I, J); if (!(I + J & 1)) return l[0]; const by = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => this.suits(I + a, J + b)[0]); return l.find(b => !by.includes(b)); }
  site(i, j) {
    const key = i + ',' + j; let s = this.sites.get(key); if (s) return s;
    const I = i + this.di, J = j + this.dj, r = this.roll('site', I, J), u = i + 0.5 + r.range(-JITTER, JITTER), v = j + 0.5 + r.range(-JITTER, JITTER);
    const b = this.forced && !i && !j ? BIOME[this.forced] : this.kind(I, J);
    let x = u, y = v; for (let k = 0; k < 8; k++) [x, y] = [u - warpX(x, y), v - warpY(x, y)]; // its middle, allowing for the bent borders
    s = { key, i, j, b, u, v, x: x * REGION, y: y * REGION };
    this.sites.set(key, s); return s;
  }
  // The regions that share a real stretch of border with this one: the line midway between the two, less what lies nearer to a third
  around(s) {
    const near = R => { const l = []; for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (i || j) l.push(this.site(s.i + i, s.j + j)); return l; }, all = near(2);
    return near(1).filter(o => {
      const x = (s.u + o.u) / 2, y = (s.v + o.v) / 2, L = Math.hypot(o.u - s.u, o.v - s.v), dx = (s.v - o.v) / L, dy = (o.u - s.u) / L; let lo = -9, hi = 9;
      for (const q of all) if (q !== o) { // nearer to s than to q where a * t < c
        const a = 2 * (dx * (q.u - s.u) + dy * (q.v - s.v)), c = (q.u - x) ** 2 + (q.v - y) ** 2 - (s.u - x) ** 2 - (s.v - y) ** 2; if (Math.abs(a) < 1e-9) { if (c < 0) hi = lo; } else if (a > 0) hi = Math.min(hi, c / a); else lo = Math.max(lo, c / a);
      }
      return hi - lo > 0.05;
    });
  }
  // Which regions reach this spot, and how strongly: fills this.hood and this.W, returns the index of the strongest
  blend(x, y) {
    const X = x / REGION, Y = y / REGION, u = X + warpX(X, Y), v = Y + warpY(X, Y), i = Math.floor(u), j = Math.floor(v), D = this.D, W = this.W, S = this.hood;
    if (!S.length || i !== this.hi || j !== this.hj) { this.hi = i; this.hj = j; for (let k = 0; k < 9; k++) S[k] = this.site(i + k % 3 - 1, j + (k / 3 | 0) - 1); }
    let lo = 1e9, top = 0, sum = 0; for (let k = 0; k < 9; k++) { D[k] = Math.hypot(S[k].u - u, S[k].v - v); if (D[k] < lo) { lo = D[k]; top = k; } }
    for (let k = 0; k < 9; k++) { const q = (D[k] - lo) * REGION / EDGE; sum += W[k] = q > 7 ? 0 : Math.exp(-q); }
    for (let k = 0; k < 9; k++) W[k] /= sum;
    return top;
  }
  // A biome with its water, warmth, pH and light as they are now. Water under ice stays liquid, at -1.8 °C.
  now(b) { const k = this.clim && this.clim[b.id]; return k ? { ...b, c: this.chem[b.id], T: Math.max(-1.8, b.T + k.dT), pH: b.pH + k.dpH, light: b.light * k.light } : { ...b, c: this.chem[b.id] }; }
  regionAt(x, y) { const k = this.blend(x, y); return this.hood[k]; }
  share(s, x, y) { this.blend(x, y); const k = this.hood.indexOf(s); return k < 0 ? 0 : this.W[k]; }
  // The resting state of the water, as life has left it. vents: chimneys near enough to matter. The answer is reused by the next call.
  water(x, y, vents) {
    this.blend(x, y); const o = this.out, c = o.c; o.T = o.pH = o.light = o.silt = 0; c.fill(0);
    for (let k = 0; k < 9; k++) {
      const w = this.W[k], b = this.hood[k].b, q = this.clim && this.clim[b.id]; if (!w) continue;
      o.T += w * (q ? Math.max(-1.8, b.T + q.dT) : b.T); o.pH += w * (q ? b.pH + q.dpH : b.pH); o.light += w * b.light * (q ? q.light : 1); o.silt += w * b.silt; for (let i = 0; i < NF; i++) c[i] += w * this.chem[b.id][i];
    }
    // Patches: a little warmer here, a little more of this or that there. Never enough to need another cell.
    const m = Math.sin(x / 130 + 1) * Math.sin(y / 105) + 0.5 * Math.sin(x / 61 - y / 74);
    o.T += 2 * m; o.pH += 0.12 * Math.sin(x / 95 - y / 120); o.light *= 1 + 0.12 * Math.sin(x / 88 + y / 210 + 4);
    for (let i = 0; i < NF; i++) c[i] *= 0.72 + 0.56 * ripple(i, x, y);
    if (vents) for (const v of vents) {
      const dy = y - v.y, q = Math.hypot(x - v.x, dy * (dy < 0 ? 0.55 : 0.75)); if (q > 110) continue; const near = Math.exp(-q / 17), far = Math.exp(-q / 30) - 0.025;
      o.T += v.T * near; o.pH += v.pH * near; if (far < 0) continue;
      if (v.k === 'alk') { c[IX.h2] += 0.5 * far; c[IX.ch4] += 0.18 * far; c[IX.nh3] += 0.08 * far; } else { c[IX.h2s] += 0.3 * far; c[IX.co2] += 0.12 * far; c[IX.h2] += 0.08 * far; c[IX.fe2] += 0.25 * far; } // black smokers' smoke is iron sulfide, from iron-laden water
    }
    o.T = Math.max(1, o.T); o.light = clamp(o.light); for (let i = 0; i < NF; i++) c[i] = clamp(c[i], 0, 1.2);
    return o;
  }
  // water() for the same few spots asked after again and again: species'
  // homes and biome sites. Their regions' weights, patches, ripples and
  // nearby vents stay the same, so keep those and redo only the sums over
  // the biomes' current water, exactly as water() orders them. Unlike
  // water(), this leaves hood and W as they were.
  waterAt(x, y, vents) {
    let row = this.spots.get(x);
    if (!row) {
      if (this.spots.size >= 4096) this.spots.clear();
      this.spots.set(x, row = new Map());
    }
    let s = row.get(y);
    if (!s) {
      this.blend(x, y);
      const w = [], b = [];
      for (let k = 0; k < 9; k++) if (this.W[k]) { w.push(this.W[k]); b.push(this.hood[k].b); }
      const m = Math.sin(x / 130 + 1) * Math.sin(y / 105) + 0.5 * Math.sin(x / 61 - y / 74);
      s = { w, b, T: 2 * m, pH: 0.12 * Math.sin(x / 95 - y / 120), light: 1 + 0.12 * Math.sin(x / 88 + y / 210 + 4),
        ripple: Float64Array.from({ length: NF }, (_, i) => 0.72 + 0.56 * ripple(i, x, y)), vents: null, count: 0, near: [] };
      row.set(y, s);
    }
    if (vents && (s.vents !== vents || s.count !== vents.length)) {
      s.vents = vents; s.count = vents.length; s.near = [];
      for (const v of vents) {
        const dy = y - v.y, q = Math.hypot(x - v.x, dy * (dy < 0 ? 0.55 : 0.75)); if (q > 110) continue;
        s.near.push({ v, near: Math.exp(-q / 17), far: Math.exp(-q / 30) - 0.025 });
      }
    }
    const o = this.out, c = o.c; o.T = o.pH = o.light = o.silt = 0; c.fill(0);
    for (let k = 0; k < s.w.length; k++) {
      const w = s.w[k], b = s.b[k], q = this.clim && this.clim[b.id], chem = this.chem[b.id];
      o.T += w * (q ? Math.max(-1.8, b.T + q.dT) : b.T); o.pH += w * (q ? b.pH + q.dpH : b.pH); o.light += w * b.light * (q ? q.light : 1); o.silt += w * b.silt; for (let i = 0; i < NF; i++) c[i] += w * chem[i];
    }
    o.T += s.T; o.pH += s.pH; o.light *= s.light;
    for (let i = 0; i < NF; i++) c[i] *= s.ripple[i];
    if (vents) for (const { v, near, far } of s.near) {
      o.T += v.T * near; o.pH += v.pH * near; if (far < 0) continue;
      if (v.k === 'alk') { c[IX.h2] += 0.5 * far; c[IX.ch4] += 0.18 * far; c[IX.nh3] += 0.08 * far; } else { c[IX.h2s] += 0.3 * far; c[IX.co2] += 0.12 * far; c[IX.h2] += 0.08 * far; c[IX.fe2] += 0.25 * far; }
    }
    o.T = Math.max(1, o.T); o.light = clamp(o.light); for (let i = 0; i < NF; i++) c[i] = clamp(c[i], 0, 1.2);
    return o;
  }
  // A square of scenery: rocks, and in vent fields sometimes a chimney standing on a heap of rubble
  // Attached vent colonies line the wetted rock in the 2-D window. Sample
  // one region of pure habitat with the same geometry as the map. Overlapping
  // disks form a single chimney, so count only arcs exposed to water.
  ventSites(b, area, spacing) {
    const side = Math.round(REGION / CHUNK);
    let length = 0;
    for (let i = 0; i < side; i++) for (let j = 0; j < side; j++) {
      const r = this.roll('substrate/' + b.id, i, j);
      const { solids } = this.rocks(b, r, 0, 0);
      for (const s of solids) {
        const n = Math.ceil(TAU * s.r / spacing);
        for (let a = 0; a < n; a++) {
          const x = s.x + s.r * Math.cos(a * TAU / n), y = s.y + s.r * Math.sin(a * TAU / n);
          if (!solids.some(o => o !== s && (x - o.x) ** 2 + (y - o.y) ** 2 < o.r ** 2))
            length += TAU * s.r / n;
        }
      }
    }
    return length / spacing * area / (side * CHUNK) ** 2;
  }
  chunk(cx, cy) {
    const r = this.roll('rock', cx + this.di * 1e4, cy + this.dj * 1e4), X = cx * CHUNK, Y = cy * CHUNK;
    this.blend(X + CHUNK / 2, Y + CHUNK / 2);
    const b = r.weighted(this.hood, (_, k) => this.W[k]).b;
    return { cx, cy, ...this.rocks(b, r, X, Y) };
  }
  rocks(b, r, X, Y) {
    const solids = [], vents = [], add = (x, y, q, k) => solids.push({ x, y, r: q, k, seed: r() * 999 });
    if (b.vent && r() < b.vent.p) {
      const k = b.vent.k === 'alk' ? 'chimney' : 'smoker', x = X + r.range(24, CHUNK - 24), y = Y + CHUNK - r.range(7, 14), h = r.range(18, 42), lean = r.range(-0.1, 0.1);
      for (let i = 0; i < 7; i++) { const a = i / 6 * 2 - 1; add(x + a * 13 + r.range(-1, 1), y + Math.abs(a) * 2 + r.range(-1, 1), r.range(3.2, 5) * (1 - Math.abs(a) * 0.35), k); }
      for (let t = 0; t < h;) { const q = lerp(4.4, 1.7, t / h) * r.range(0.85, 1.15); add(x + lean * t + r.range(-0.6, 0.6), y - 2 - t, q, k); t += q * 0.95; }
      vents.push({ x: x + lean * h, y: y - h - 3, k: b.vent.k, T: b.vent.T * r.range(0.7, 1.1), pH: b.vent.pH, h, w: r.range(0.6, 1) });
    }
    const [n, lo, hi, kinds] = b.rocks;
    for (let i = Math.floor(n + r()); i > 0; i--) {
      const q = lerp(lo, hi, r() ** 1.6), x = X + r.range(q + 1, CHUNK - q - 1), y = Y + r.range(q + 1, CHUNK - q - 1), k = r.pick(kinds);
      if (!solids.some(o => Math.hypot(o.x - x, o.y - y) < o.r + q + 5)) add(x, y, q, k);
    }
    return { solids, vents };
  }
}
