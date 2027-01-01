// The lie of the land: an endless map of big regions, worked out from the seed alone, so any spot can be asked about
// at any time. The live part of the world (world.js) is a small window that slides over it.
import { Rng, clamp, lerp, hashStr, TAU } from './util.js';
import { CHEM, IX, NF, RESOURCES, RX, ATP_PER_MJ } from './chem.js';
import { ecology } from './geology.js';
import { BIOME, BIOMES, sunlit } from './habitats.js';
export { BIOME, BIOMES, SUN, sunlit } from './habitats.js';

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

// The local plume is a spatial variation within the swimming sample.
// Bulk vent inputs and their finite sources go through the geology plan.
const plumes = new Map(BIOMES.filter(b => b.vent).map(b => [b,
  Object.entries(b.vent.enrichment ?? {}).map(([id,v]) => [IX[id],v]),
]));

// Each arm has a triangular cross-section of unit integral across its
// strip. Forking, joining and widening redistribute the same solutes.
const channel = (u, centre, width) => Math.max(0, 1 - Math.abs(u - centre) / width) / width;
const trapped = RESOURCES.flatMap((c,i) => c.gas ? [] : [i]);
const layers = new Map(BIOMES.filter(b => b.strata).map(b => [b, [
  ...b.strata.below.map(k => [IX[k],1]), ...b.strata.above.map(k => [IX[k],-1]),
]]));
function mixWater(o, b, q, chem, w, x, y) {
  const c = o.c;
  o.T += w * (q ? Math.max(-1.8,b.T + q.dT) : b.T);
  o.pH += w * (q ? b.pH + q.dpH : b.pH);
  o.light += w * b.light * (q ? q.light * q.sun : 1);
  o.silt += w * b.silt;
  for (let i = 0; i < NF; i++) c[i] += w * chem[i];
  if (b.brine && q?.ice) {
    const strip = Math.floor(x / CHUNK), u = frac(x / CHUNK), v = y / CHUNK;
    const t = 4 * v + strip * 2.4;
    const centre = 0.5 + 0.12 * Math.sin(t) + 0.05 * Math.sin(11 * v - strip);
    const width = 0.14 + 0.052 * Math.sin(6 * v + 3 * strip) + 0.012 * Math.sin(23 * v);
    const fork = centre + 0.21 * Math.sin(0.76 * t) + 0.018 * Math.sin(19 * v + strip);
    const pocket = 0.72 * channel(u, centre, width) + 0.28 * channel(u, fork, 0.09);
    const extra = w * q.ice * b.brine * (pocket - 1);
    for (const i of trapped) c[i] += extra * chem[i];
    o.ice += w * q.ice;
    o.brine += w * q.ice * Math.min(1, pocket / 7);
  }
  if (b.strata) {
    // Outlets occur in the even (lower, sulfide-rich) half of each band.
    const edge = 4 * Math.sin(x / 32) + 1.5 * Math.sin(x / 8);
    const below = Math.sin(Math.PI * (y - edge) / CHUNK);
    for (const [i,sign] of layers.get(b)) c[i] += w * chem[i] * sign * below;
    o.strata += w * below;
  }
}

function plume(o,v,near,far) {
  o.T += v.T * near;
  o.pH += v.pH * near;
  if (far > 0) for (const [i,amount] of v.enrichment) o.c[i] += amount * far;
}
function finishWater(o) {
  o.T = Math.max(-1.8, o.T);
  o.light = clamp(o.light);
  // Only the renderer saturates. A channel can hold many times the
  // background concentration after salt rejection or evaporation.
  for (let i = 0; i < NF; i++) o.c[i] = Math.max(0, o.c[i]);
  return o;
}

// Light must pay for both the uphill chemistry and any ATP kept by the
// cell. One ATP per net electron pair is a game abstraction, inspired by
// linear electron transport in cyanobacteria [@Erdrich2014]. It is not a
// measured net yield after fixation. A rearrangement earns no light ATP.
export const photoATP = rx => rx.pairs * ecology.photoATPPerPair;
export const photonCost = (rx, E = rx.E) => E + photoATP(rx) / ATP_PER_MJ;

// Keep the unit of collected light tied to the chemical energy of oxygenic
// carbon fixation. A centre can only use what its own rate allows.
const OXY = RX['co2+h2o>glc+o2'], FULL_SUN = OXY.E / OXY.norm;
export const lit = (rx, light, E = rx.E) => clamp(caught(light, 1) * rx.norm / photonCost(rx, E));
export const caught = (light, ant) => sunlit(light) * FULL_SUN * ant;
// A reaction centre can collect a little light by itself. Antennae can
// serve multiple centres. The gain is a scenario at the scale of hundreds
// of pigments [@Lokstein2021], not a universal pigment-count conversion.
export const CORE = 1 / ecology.antennaGain;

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
  constructor(seed, home, map) {
    this.seed = seed; this.sites = new Map(); this.marks = new Map(); this.di = this.dj = 0;
    this.chem = Object.fromEntries(BIOMES.map(b => [b.id, b.start.slice()])); // the water of each biome as life has made it
    this.from = Object.fromEntries(BIOMES.map(b => [b.id, b.start])); // and as it was when the game began: the Archean's, or today's for a lineage from after the planet changed
    this.hood = []; this.W = new Float64Array(9); this.D = new Float64Array(9); this.out = { T: 0, pH: 0, light: 0, silt: 0, c: new Float64Array(NF) };
    this.clim = null; // habitat warmth, pH and light relative to the common reference climate, and the Sun's brightness
    this.spots = new Map(); // waterAt: what stays the same about the spots asked after
    // Number the regions so that the nearest one of the wanted kind is 0,0: lineages start where they can live
    this.roster = BIOMES;
    if (map?.legacy) {
      // Reconstruct the old start and the part of the seeded map the
      // player knows. Leave unexplored territory open to new habitats.
      this.roster = BIOMES.filter(b => map.legacy.includes(b.id));
      this.settleOn(home);
      for (const key of ['0,0', ...map.been]) {
        const [i,j] = key.split(',').map(Number);
        if (Number.isSafeInteger(i) && Number.isSafeInteger(j)) this.site(i,j);
      }
      for (const pos of map.homes) if (Number.isFinite(pos?.x) && Number.isFinite(pos.y)) this.regionAt(pos.x,pos.y);
      map = { di:this.di, dj:this.dj, ...(this.forced && {forced:this.forced}),
        known:Object.fromEntries([...this.sites].map(([key,s]) => [key,s.b.id])) };
      this.roster = BIOMES;
      this.marks.clear();
    }
    if (map) {
      if (!Number.isSafeInteger(map.di) || !Number.isSafeInteger(map.dj)) throw Error('Invalid map origin');
      this.map = map;
      this.di = map.di; this.dj = map.dj; this.forced = map.forced;
      for (const [key,k] of Object.entries(map.known)) {
        const [i,j] = key.split(',').map(Number);
        if (BIOME[k]) this.marks.set('s' + (i + this.di) + ',' + (j + this.dj), BIOME[k]);
      }
    } else if (home) this.settleOn(home);
  }
  settleOn(home) {
    let best = null, bd = 1e9;
    for (let R = 0; R < 40 && !best; R++) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const d = i * i + j * j; if (Math.max(Math.abs(i), Math.abs(j)) === R && d < bd && this.kind(i, j).id === home) { best = [i, j]; bd = d; }
    }
    if (best) [this.di, this.dj] = best; else this.forced = home;
  }
  roll(kind, i, j) { return Rng(hashStr(this.seed + '/' + kind + '/' + i + ',' + j)); }
  // Smooth random maps, much wider than a region, so neighbours tend to resemble each other
  clime(kind, u, v) {
    const at = (i, j) => { const k = kind + i + ',' + j; let q = this.marks.get(k); if (q === undefined) this.marks.set(k, q = this.roll(kind, i, j)()); return q; };
    const i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
    return clamp((lerp(lerp(at(i, j), at(i + 1, j), a), lerp(at(i, j + 1), at(i + 1, j + 1), a), b) - 0.5) * 1.7 + 0.5);
  }
  // Even squares take their closest climate match. Odd squares exclude
  // their four even neighbours. Only the winning biome needs caching.
  kind(i, j) {
    const key = 's' + i + ',' + j, known = this.marks.get(key);
    if (known) return known;
    const taken = (i + j) & 1 ? [this.kind(i - 1, j), this.kind(i + 1, j), this.kind(i, j - 1), this.kind(i, j + 1)] : [];
    const r = this.roll('kind', i, j);
    const w = ['heat', 'sun', 'acid'].map(k => clamp(this.clime(k, i / CLIMES, j / CLIMES) + r.range(-0.13, 0.13)));
    let best, distance = Infinity;
    for (const b of this.roster) if (!taken.includes(b)) {
      const d = b.like.reduce((t, x, k) => t + (x - w[k]) ** 2, 0);
      if (d < distance) { best = b; distance = d; }
    }
    this.marks.set(key, best);
    return best;
  }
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
  now(b) { const k = this.clim && this.clim[b.id]; return k ? { ...b, c: this.chem[b.id], T: Math.max(-1.8, b.T + k.dT), pH: b.pH + k.dpH, light: b.light * k.light * k.sun } : { ...b, c: this.chem[b.id] }; }
  regionAt(x, y) { const k = this.blend(x, y); return this.hood[k]; }
  share(s, x, y) { this.blend(x, y); const k = this.hood.indexOf(s); return k < 0 ? 0 : this.W[k]; }
  // The resting state of the water, as life has left it. vents: chimneys near enough to matter. The answer is reused by the next call.
  water(x, y, vents) {
    const at = this.blend(x, y), o = this.out, c = o.c;
    o.T = o.pH = o.light = o.silt = o.ice = o.brine = o.strata = 0; c.fill(0);
    for (let k = 0; k < 9; k++) {
      const w = this.W[k], b = this.hood[k].b, q = this.clim && this.clim[b.id]; if (!w) continue;
      mixWater(o,b,q,this.chem[b.id],w,x,y);
    }
    // Patches: a little warmer here, a little more of this or that there. Never enough to need another cell.
    const m = Math.sin(x / 130 + 1) * Math.sin(y / 105) + 0.5 * Math.sin(x / 61 - y / 74);
    o.T += 2 * m; o.pH += 0.12 * Math.sin(x / 95 - y / 120);
    // Adjacent regions in the swimming map can be kilometres apart in
    // depth. A dark region cannot borrow sunlight across that border.
    o.light *= this.hood[at].b.light ? 1 + 0.12 * Math.sin(x / 88 + y / 210 + 4) : 0;
    for (let i = 0; i < NF; i++) c[i] *= 0.72 + 0.56 * ripple(i, x, y);
    if (vents) for (const v of vents) {
      const dy = y - v.y, q = Math.hypot(x - v.x, dy * (dy < 0 ? 0.55 : 0.75)); if (q > 110) continue; const near = Math.exp(-q / 17), far = Math.exp(-q / 30) - 0.025;
      plume(o,v,near,far);
    }
    return finishWater(o);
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
      const at = this.blend(x, y);
      const w = [], b = [];
      for (let k = 0; k < 9; k++) if (this.W[k]) { w.push(this.W[k]); b.push(this.hood[k].b); }
      const m = Math.sin(x / 130 + 1) * Math.sin(y / 105) + 0.5 * Math.sin(x / 61 - y / 74);
      s = { w, b, T: 2 * m, pH: 0.12 * Math.sin(x / 95 - y / 120), light: this.hood[at].b.light ? 1 + 0.12 * Math.sin(x / 88 + y / 210 + 4) : 0,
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
    const o = this.out, c = o.c;
    o.T = o.pH = o.light = o.silt = o.ice = o.brine = o.strata = 0; c.fill(0);
    for (let k = 0; k < s.w.length; k++) {
      const w = s.w[k], b = s.b[k], q = this.clim && this.clim[b.id], chem = this.chem[b.id];
      mixWater(o,b,q,chem,w,x,y);
    }
    o.T += s.T; o.pH += s.pH; o.light *= s.light;
    for (let i = 0; i < NF; i++) c[i] *= s.ripple[i];
    if (vents) for (const { v, near, far } of s.near) plume(o,v,near,far);
    return finishWater(o);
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
    const chunk = { cx, cy, ...this.rocks(b, r, X, Y) };
    // One outlet per two-by-two block. Draw it after the rock layout
    // so enabling a seep never changes the map or the swimming RNG.
    if (b.rockPlumes?.length && cx % 2 === 0 && cy % 2 === 0) {
      for (let n = 0; n < 16; n++) {
        const x = X + r.range(8, CHUNK - 8), y = Y + r.range(8, CHUNK - 8);
        if (chunk.solids.some(o => Math.hypot(x - o.x, y - o.y) < o.r + 4)) continue;
        const compounds = b.rockPlumes.map(k => IX[k]);
        chunk.outlet = { x, y, site:b.id, area:(2 * CHUNK) ** 2, i:compounds[0], compounds,
          T:b.outletHeat ?? 0, pH:0, enrichment:[], lastRelease:-Infinity, released:[] };
        break;
      }
    }
    return chunk;
  }
  rocks(b, r, X, Y) {
    const solids = [], vents = [], add = (x, y, q, k) => solids.push({ x, y, r: q, k, seed: r() * 999 });
    if (b.vent && r() < b.vent.p) {
      const k = b.vent.k === 'alk' ? 'chimney' : 'smoker', x = X + r.range(24, CHUNK - 24), y = Y + CHUNK - r.range(7, 14), h = r.range(18, 42), lean = r.range(-0.1, 0.1);
      for (let i = 0; i < 7; i++) { const a = i / 6 * 2 - 1; add(x + a * 13 + r.range(-1, 1), y + Math.abs(a) * 2 + r.range(-1, 1), r.range(3.2, 5) * (1 - Math.abs(a) * 0.35), k); }
      for (let t = 0; t < h;) { const q = lerp(4.4, 1.7, t / h) * r.range(0.85, 1.15); add(x + lean * t + r.range(-0.6, 0.6), y - 2 - t, q, k); t += q * 0.95; }
      vents.push({ x: x + lean * h, y: y - h - 3, k: b.vent.k, enrichment: plumes.get(b), T: b.vent.T * r.range(0.7, 1.1), pH: b.vent.pH, h, w: r.range(0.6, 1) });
    }
    const [n, lo, hi, kinds] = b.rocks;
    for (let i = Math.floor(n + r()); i > 0; i--) {
      const q = lerp(lo, hi, r() ** 1.6), x = X + r.range(q + 1, CHUNK - q - 1), y = Y + r.range(q + 1, CHUNK - q - 1), k = r.pick(kinds);
      if (!solids.some(o => Math.hypot(o.x - x, o.y - y) < o.r + q + 5)) add(x, y, q, k);
    }
    return { solids, vents };
  }
}
