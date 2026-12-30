// The live water: a window on an endless map, sliding along with whoever is being watched. Everything inside it is
// simulated; the land beyond is worked out by biomes.js when the window gets there.
import { Rng, clamp, TAU, angDiff, hashStr } from './util.js';
import { MOBILITY, IX, NF, RESOURCES, HOLDS } from './chem.js';
import { contents, exchange, express, live, newCell, speedAt, swimSpeed, motorForce, SWIM_ATP, GROWS, brownian, flakeRadius, LAG, comfort, fit, payment, AA, GLC, FA, NUC, ACE, BUILD, laid, unlaid, rim } from './cell.js';
import { newSpecies, founderScore, restoreFounder, ventPower, colony, appraise, mutate, branch, dress } from './species.js';
import { FLAKE, flakeEnzyme, appetite, particleDiet, feedingExchange, nearbyFlakes, shot, SEARCH, MIN_FLAKE, LINGER, PLUME, TETHER, SHARE } from './digestion.js';
import { Selection, traits } from './selection.js';
import { AGENTS, offensive, wallOf } from './parts.js';
import { infects, stepViruses, settleViruses, disperseViruses, furnishViruses, countViruses, exposure, release } from './virus.js';
import { Land, CHUNK, BIOME } from './biomes.js';
import { ecology } from './geology.js';
import { GEO } from './climate.js';
import { Planet, CLUMPS, CLUMPED, KIN_FEW } from './planet.js';
import { WATERS } from './hydrology.js';
import { bodyColor } from './pigment.js';

function producerWater(at, needsLipids = false) {
  for (const b of BUILD) if (!needsLipids || b.i !== IX.fa) at.c[b.i] = 0;
  at.c[IX.ace] = 0;
  return at;
}

export const W = 320, H = 210, GS = 2.5, GX = 128, GY = 84;
// Only the swimming window bridges these clocks. Planet and the headless
// histories always integrate the same physical fluxes per million years.
const SWIM_SECONDS_PER_TICK = ecology.swimSecondsPerMyr * GEO.myr;
const SLIDE = 20, REACH = 120; // the window moves in steps of this; chimneys count from this far outside it
const HX = Math.ceil(W / 8), HY = Math.ceil(H / 8), NONE = []; // neighbour grid, 8 um squares
const RX10 = W / 10 + 4, RY10 = H / 10 + 4; // rock grid, 10 um squares, two spare on each side
const KINDS = 8, MAX_FOUNDERS = 16; // species per starting biome, and cells per starting species
// The swimming view is nearly one-to-one in sparse water. Blooms still
// look denser, with no hard cutoff or biome-specific scale.
export const swimmers = x => 300 * Math.asinh(x / 300);
export const SPLIT_MIN = 0.08, SPLIT_ODDS = 0.53; // a species with 8% of the wild cells in sight may split between generations; one with 53% is sure to
// What lives in a biome, what it has learned pays there, and what its cells have done since the last generation
export const biota = (o = {}) => ({ ring: 0, list: [], strains: [], ...o, sel: new Selection(o.sel), did: new Map() });
function finish(iterator) {
  let part;
  do part = iterator.next(); while (!part.done);
  return part.value;
}
// Patch-forming structural nutrients mix slowly with the background water.
const mixing = RESOURCES.map((c, i) => CLUMPED.includes(i) ? 0.004 : c.gas ? 0.035 : 0.02);
// The renderer limits the tint. A deposit can only increase the stock,
// even in concentrated water. Check the actual precision of the grid.
function deposit(field, k, amount) {
  const next = Math.fround(field[k] + amount);
  if (!(amount >= 0) || !Number.isFinite(next)) throw new RangeError('Invalid deposit into swimming water');
  field[k] = next;
}

function read(A, { k, nw, ne, sw, se }) {
  return A[k] * nw + A[k + 1] * ne + A[k + GX] * sw + A[k + GX + 1] * se;
}

// CLUMPS is total / dissolved. Split the particulate share between
// patches and flakes as for a local death (lyse). Ages are residence
// times in seconds of swimming for water outside the live window.
const PATCH = 1 - 1 / CLUMPS, PORTION = 22, FLAKED = 0.5, WELL_AGE = 200, FLAKE_AGE = 380;
const SNOW_SPEED = 1.6, SNOW_PORTION = 2 * MIN_FLAKE;
const settling = silt => SNOW_SPEED * (1 - 0.9 * silt);
const tetherLimit = (c, o) => (c.sp.ph.L + o.sp.ph.L) * 0.42 + 0.25 + c.sp.ph.reach * 1.8 + c.sp.ph.grip;
const flakeGap = (c, f) => lineDist(c, f.x, f.y) - c.sp.ph.radius - flakeRadius(f);
// Keep the order of the original save slots. Acetate only forms patches
// from biological releases, with no particulate reserve in background water.
const PATCHES = [...new Set([...CLUMPED, ...BUILD.map(b => b.i), ACE])];
export { FLAKE, flakeEnzyme };
const kinds = Object.keys(FLAKE);
const fragment = new Map(kinds.map((k, n) => [FLAKE[k], { kind: k, angle: n * TAU / kinds.length }]));
const digestive = new Set(Object.values(flakeEnzyme));

// The swimming forecast sees either measured dissolved food and nearby
// fragments, or a single bulk inventory. In the latter case take the
// expected flake mass out of that inventory before scoring any genome.
const debris = { grid:GS, mass:PORTION, stock:1, locked:RESOURCES.map((_,i) => CLUMPED.includes(i) ? PATCH * FLAKED : 0) };
const diet = at => at.bulk ? particleDiet(at, at.particles ?? debris) : at;

function portions(amount, dissolved = () => 0) {
  const flake = kinds.map(k => amount(FLAKE[k]) * FLAKED);
  const well = PATCHES.map(i => amount(i) + dissolved(i));
  kinds.forEach((k, n) => { well[PATCHES.indexOf(FLAKE[k])] -= flake[n]; });
  return { well, flake };
}
const particulate = (c, i, squares = GX * GY) => CLUMPED.includes(i) ? c[i] * (CLUMPS - 1) * HOLDS[i] * squares : 0;
const initialDebris = (c, squares) => portions(i => particulate(c, i, squares));
const LOST = biota(); // takes the records of cells in a biome that is hardly in sight
const sum = a => a.reduce((s, v) => s + v, 0);

// Look up the accepted transfer or reaction that feeds each visible
// outlet. A mod can move an outlet without changing the sampling code.
function rockSources(p) {
  const sources = [];
  for (const [site, a] of Object.entries(p.water)) {
    const runoff = p.flows.filter(f => f.a === a && f.phase === 'dissolved' && !f.b.endless);
    for (const key of BIOME[site].rockPlumes || []) {
      const i = IX[key];
      const flush = () => runoff.reduce((rate, f) => rate + f.relaxation(i),
        WATERS[site].exchangesPerYear * GEO.myr * 1e6);
      for (const f of p.flows) if (f.a === a && f.flux && f.b.endless && f.compounds.includes(i))
        sources.push({ site, i, f, flush, amount: () => f.moved[i] * HOLDS[i] });
      for (const r of p.burns) if (r.definition?.type === 'flux' && r.pool === a && r.of(i) > 0)
        sources.push({ site, i, f:r, flush, amount: () => r.ran * r.of(i) * r.depth });
    }
  }
  return sources;
}

// A cell is a rod: a line of half-length halfOf(c) along its heading, with a round cap on each end. Cells have no
// top size, so anything asking what touches one has to ask about the whole line, not just its middle.
const halfOf = c => c.sp.ph.sh.l / 2 * (1 + c.grow * 0.8);
// ATP/s for the work a cell's motors have done since it last paid, over dt seconds
const swimWork = (c, dt) => { const w = SWIM_ATP * (c.used || 0) / dt; c.used = 0; return w; };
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
  constructor(seed, home, x, y, era, deferWater = false, map) {
    this.seed = seed;
    this.rng = Rng(hashStr(seed + '/world'));
    this.land = new Land(seed, home, map);
    this.planet = new Planet(this); // the air every biome shares, and what life does to water out of sight
    const p = this.planet;
    this.rockSources = rockSources(p);
    this.settling = p.flows.filter(f => f.phase === 'particles');
    this.sinks = new Set(this.settling.map(f => f.a.id));
    this.snow = Object.fromEntries(this.settling.map(f => [f.b.id, kinds.map(() => 0)]));
    this.sampleTransfers = h => { this.releaseRock(h); this.collectSnow(); };
    this.t = 0; this.fieldT = 0; this.ring = 0;
    const grid = () => new Float32Array(GX * GY);
    this.F = RESOURCES.map(grid); this.B = RESOURCES.map(grid); this.tmp = grid();
    this.Tg = grid(); this.Pg = grid(); this.Lg = grid(); this.Sg = grid();
    this.ice = grid(); this.brine = grid(); this.strata = grid();
    this.due = new Float32Array(NF); this.turn = 0; this.tick = 0;
    this.chunks = new Map(); this.solids = []; this.vents = []; this.rocks = Array.from({ length: RX10 * RY10 }, () => NONE);
    this.wells = []; this.flakes = []; this.puffs = []; this.virions = []; this.cells = []; this.species = []; this.fx = [];
    this.life = new Map(); // what lives in each biome: those the window has been to, and those the planet has settled since (planet.js)
    this.player = null; this.log = []; this.all = null; this.longest = 0; this.found = []; this.head = new Int32Array(HX * HY); this.link = new Int32Array(256);
    this.conj = {}; this.eaten = 0; this.moves = 0;
    // A fresh game can fund its founders before filling the grid.
    this.deferWater = deferWater;
    if (era) this.planet.begin(era);
    const s = this.land.site(0, 0); this.ox = this.oy = NaN; this.focus(x === undefined ? s.x : x, y === undefined ? s.y : y);
  }

  // ---------- the sliding window. ox, oy: its top left corner
  focus(x, y) {
    if (Math.abs(x - this.ox - W / 2) <= 30 && Math.abs(y - this.oy - H / 2) <= 20) return;
    const nx = Math.round((x - W / 2) / SLIDE) * SLIDE, ny = Math.round((y - H / 2) / SLIDE) * SLIDE, dx = nx - this.ox, dy = ny - this.oy, jump = !(Math.abs(dx) < W && Math.abs(dy) < H);
    this.ox = nx; this.oy = ny; this.all = null; this.moves++; // drawing code watches this
    this.layRocks(); if (!this.deferWater) this.slide(jump ? GX : dx / GS, jump ? GY : dy / GS);
    const inn = (o, m) => this.inside(o.x, o.y, m);
    this.wells = this.wells.filter(o => inn(o, 0)); this.flakes = this.flakes.filter(o => inn(o, 2)); this.puffs = this.puffs.filter(o => inn(o, 4)); this.virions = this.virions.filter(o => inn(o, 0)); this.cull();
    // Whatever was already living and drifting in the water that has just come into reach
    for (const q of jump ? [[nx, ny, W, H]] : [dx && [dx > 0 ? nx + W - dx : nx, ny, Math.abs(dx), H], dy && [dx > 0 ? nx : nx - dx, dy > 0 ? ny + H - dy : ny, W - Math.abs(dx), Math.abs(dy)]].filter(Boolean)) this.furnish(q);
    this.people();
  }
  inside(x, y, m = 0) { return x > this.ox - m && y > this.oy - m && x < this.ox + W + m && y < this.oy + H + m; }
  // Only the player engulfs. The meal owns both the tether and its visual progress.
  get prey() { return this.player?.meal?.o; }
  cull() {
    const gone = c => c !== this.prey && !this.inside(c.x, c.y, 2); // back among the rest of their kind, whom the window does not show
    if (this.cells.some(gone)) this.cells = this.cells.filter(c => !gone(c));
  }
  // The water goes on past the window, so for cells that swim out others swim in: as many as left if their kind is as common out
  // there as in here, more if it is commoner. They come in across from where one left, or wherever their biome is.
  trade() {
    let n = null; const r = this.rng;
    for (const c of this.cells.slice()) {
      if (c.dead || c === this.prey || this.inside(c.x, c.y, 2)) continue;
      n = n || this.census(); const s = c.sp, k = this.localCount(s) / n[s.id];
      for (let i = Math.floor(k + r()); i > 0; i--) {
        const q = newCell(s, c.x, c.y, r); for (const f of ['atp', 'hp', 'gAA', 'gGlc', 'gFa', 'gNuc']) q[f] = c[f]; q.st.set(c.st); q.dir = q.want = c.dir;
        q.x = c.x < this.ox ? this.ox + W - 1 : c.x > this.ox + W ? this.ox + 1 : c.x; q.y = c.y < this.oy ? this.oy + H - 1 : c.y > this.oy + H ? this.oy + 1 : c.y;
        for (let t = 0; t < 12 && !this.opens(q); t++) { const side = r.int(0, 3), u = r(); q.x = this.ox + (side === 0 ? 1 : side === 1 ? W - 1 : u * W); q.y = this.oy + (side === 2 ? 1 : side === 3 ? H - 1 : u * H); q.dir = q.want = [0, Math.PI, Math.PI / 2, -Math.PI / 2][side] + r.range(-1, 1); }
        if (this.opens(q)) this.cells.push(q);
      }
    }
  }
  opens(c) { return this.land.regionAt(c.x, c.y).b.id === c.sp.home.k && !this.solidsNear(c.x, c.y).some(s => Math.hypot(s.x - c.x, s.y - c.y) < s.r + 1.5); }
  // Shift the overlapping rectangle in one move per grid. Any values
  // wrapped across row boundaries are in the strips we refill below.
  slide(di, dj) {
    const offset = dj * GX + di, overlap = Math.abs(di) < GX && Math.abs(dj) < GY;
    if (overlap && offset) {
      for (const field of [...this.F, ...this.B, this.Tg, this.Pg, this.Lg, this.Sg, this.ice, this.brine, this.strata])
        field.copyWithin(Math.max(0, -offset), Math.max(0, offset));
    }
    for (let j = 0; j < GY; j++) {
      if (!overlap || j + dj < 0 || j + dj >= GY) this.rest(j, 'new');
      else if (di > 0) this.rest(j, 'new', GX - di, GX);
      else if (di < 0) this.rest(j, 'new', 0, -di);
    }
  }
  layRocks() {
    const x0 = Math.floor((this.ox - REACH) / CHUNK), x1 = Math.floor((this.ox + W + REACH) / CHUNK), y0 = Math.floor((this.oy - REACH) / CHUNK), y1 = Math.floor((this.oy + H + REACH) / CHUNK), was = this.chunks, now = this.chunks = new Map();
    this.solids = []; this.vents = []; this.outlets = []; this.rocks.fill(NONE);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) {
      const k = i + ',' + j, c = was.get(k) || this.land.chunk(i, j);
      now.set(k, c); this.solids.push(...c.solids); this.vents.push(...c.vents);
      if (c.outlet) this.outlets.push(c.outlet);
    }
    this.plumes = this.vents.concat(this.outlets.filter(o => o.T));
    for (const o of this.solids) { // in every square within 3 um of it
      const g = v => Math.floor(v / 10) + 2, X = o.x - this.ox, Y = o.y - this.oy;
      for (let j = Math.max(0, g(Y - o.r - 3)); j <= Math.min(RY10 - 1, g(Y + o.r + 3)); j++) for (let i = Math.max(0, g(X - o.r - 3)); i <= Math.min(RX10 - 1, g(X + o.r + 3)); i++) { const k = j * RX10 + i; if (this.rocks[k] === NONE) this.rocks[k] = []; this.rocks[k].push(o); }
    }
  }
  solidsNear(x, y) { const i = Math.floor((x - this.ox) / 10) + 2, j = Math.floor((y - this.oy) / 10) + 2; return i < 0 || j < 0 || i >= RX10 || j >= RY10 ? NONE : this.rocks[j * RX10 + i]; }
  // Food and cells for a rectangle nobody has been watching, as many as such an area usually has. cells: and cells, not food only
  furnish(box, cells = true) {
    this.scatterFood(box, true);
    if (!this.peopled || !cells) return;
    this.people();
    const part = box[2] * box[3] / (W * H), fraction = this.sampleFraction();
    for (const s of this.species) for (let i = Math.floor(this.localCount(s, fraction) * part + this.rng()); i > 0; i--) this.addCell(s, box);
    furnishViruses(this, box, part);
  }

  cellIx(x, y) { return clamp(Math.floor((y - this.oy) / GS), 0, GY - 1) * GX + clamp(Math.floor((x - this.ox) / GS), 0, GX - 1); }
  // Reuse one set of bilinear weights across all fields at this point.
  #spot(x, y) {
    const u = clamp((x - this.ox) / GS - 0.5, 0, GX - 1.001);
    const v = clamp((y - this.oy) / GS - 0.5, 0, GY - 1.001);
    const a = u - (u | 0), b = v - (v | 0), k = (v | 0) * GX + (u | 0);
    const nw = (1 - a) * (1 - b), ne = a * (1 - b), sw = (1 - a) * b, se = a * b;
    return { k, nw, ne, sw, se };
  }
  sample(A, x, y) { return read(A, this.#spot(x, y)); }
  T(x, y) { return this.sample(this.Tg, x, y); }
  pH(x, y) { return this.sample(this.Pg, x, y); }
  light(x, y) { return this.sample(this.Lg, x, y); }
  silt(x, y) { return this.sample(this.Sg, x, y); }
  conc(i, x, y) { return this.sample(this.F[i], x, y); }
  // The resting water anywhere on the map, in the window or not
  // waterAt caches what stays the same about each spot (biomes.js).
  climate(x, y, vents = this.plumes) { const o = this.land.waterAt(x, y, vents); return { T: o.T, pH: o.pH, light: o.light, c: Array.from(o.c) }; }
  // A planetary assay sees the habitat's bulk vent supply. Individual plumes
  // are local features, loaded and unloaded as the camera moves.
  expect(x, y) {
    const at = this.climate(x, y, null);
    for (const i of CLUMPED) at.c[i] *= CLUMPS;
    at.bulk = true;
    const k = this.land.regionAt(x, y).b.id;
    if (this.sinks.has(k) || this.snow[k])
      at.particles = { ...debris, stock:this.planet.stock, mass:SNOW_PORTION };
    return at;
  }
  // What a group of cells is living in now, on average: this is what wild species evolve for
  felt(cells) {
    const avg = f => cells.reduce((s, c) => s + f(c.x, c.y), 0) / cells.length;
    return { flakes: nearbyFlakes(cells, this.flakes, GS), T: avg((x, y) => this.T(x, y)), pH: avg((x, y) => this.pH(x, y)), light: avg((x, y) => this.light(x, y)), c: RESOURCES.map((_, i) => avg((x, y) => this.conc(i, x, y))) };
  }
  // The water at one spot, but with the food there is around it: that drifts about, so one point says little
  around(x, y) {
    const at = this.felt([{ x, y }]), near = [{ x, y }];
    for (let a = 0; a < 12; a++) for (const d of [12, 24, 36]) { const p = { x: x + Math.cos(a * TAU / 12) * d, y: y + Math.sin(a * TAU / 12) * d }; if (this.inside(p.x, p.y)) near.push(p); }
    const f = this.felt(near); for (const i of CLUMPED) at.c[i] = f.c[i];
    return at;
  }
  add(i, x, y, amt) { deposit(this.F[i], this.cellIx(x, y), amt / HOLDS[i]); }
  // The water around a cell. Its middle sets the warmth, pH and light, but it feeds along its whole body: from every
  // square it lies across, each by how much of the body is there and how rich the water is.
  envAt(x, y, c) {
    const h = c ? halfOf(c) + c.sp.ph.sh.r : 0, n = Math.max(1, Math.ceil(h / (GS / 4)));
    const cs = c ? Math.cos(c.dir) : 0, sn = c ? Math.sin(c.dir) : 0;
    const mid = this.#spot(x, y), points = [], squares = [], fields = this.F;
    // A straight rod crosses each square once. Count consecutive samples
    // together so one withdrawal visits a square only once.
    let last, most = 0;
    for (let j = 0; j < n; j++) {
      const t = h * (2 * (j + 0.5) / n - 1), px = x + cs * t, py = y + sn * t;
      points.push(n > 1 ? this.#spot(px, py) : mid);
      const k = this.cellIx(px, py);
      if (last?.k !== k) squares.push(last = { k, count: 0 });
      most = Math.max(most, ++last.count);
    }
    // Releases sum to one cell's output. For uptake, only the most
    // covered squares can give up all their stock in one pass.
    for (const square of squares) {
      square.share = square.count / n;
      square.draw = square.count / most;
    }
    const avail = i => {
      let sum = 0;
      for (const { k, draw } of squares) sum += draw * fields[i][k];
      return sum * HOLDS[i];
    };
    return {
      T: read(this.Tg, mid), pH: read(this.Pg, mid), light: read(this.Lg, mid), avail,
      conc(i) {
        let sum = 0;
        for (const sample of points) sum += read(fields[i], sample);
        return sum / n;
      },
      give(i, amount) {
        if (amount === 0) return;
        const field = fields[i];
        if (amount > 0) {
          for (const { k, share } of squares) deposit(field, k, amount / HOLDS[i] * share);
          return;
        }
        // At maximum uptake the most-covered square empties.
        const fraction = -amount / avail(i);
        if (!(fraction <= 1)) throw new RangeError('Withdrawal exceeds available swimming water stock');
        for (const { k, draw } of squares) field[k] *= 1 - fraction * draw;
      },
    };
  }
  zone(x, y) { return this.land.regionAt(x, y).b.name; }

  // Sample the rock delivery before dilution just as we sample fresh
  // excretions. The planet already booked it. There is no second source
  // and no food on entering a patch or when the rock runs out.
  releaseRock(h = 0) {
    const perArea = this.planet.squaresPerFlux * SWIM_SECONDS_PER_TICK / (W * H);
    for (const outlet of this.outlets) {
      if (!this.inside(outlet.x, outlet.y)) continue;
      const area = perArea * outlet.area, water = this.planet.water[outlet.site];
      for (const source of this.rockSources) if (source.site === outlet.site) {
        const i = source.i, mass = source.amount() * area / water.wetDepth;
        if (!(mass > 0)) continue;
        // A fast spring replaces its water many times in one bulk step.
        // Integrate the excess in a mixed square at constant inflow. In
        // stagnant water the same expression reduces to an ordinary spill.
        const volume = area * h * source.flush();
        this.spill(outlet.x, outlet.y, GS, (k, share) => {
          const field = this.F[i], turns = share * volume;
          if (!turns) return deposit(field, k, share * mass / HOLDS[i]);
          const excess = Math.max(0, field[k] - this.B[i][k]);
          field[k] += -Math.expm1(-turns) * (mass / volume / HOLDS[i] - excess);
        });
        outlet.released[i] = outlet.lastRelease = this.t;
      }
    }
  }
  // The receiving water has already gained the same particles the
  // upstream layer lost. Sample the flux even in an uninhabited layer.
  collectSnow() {
    const per = this.planet.squaresPerFlux * SWIM_SECONDS_PER_TICK;
    for (const f of this.settling) {
      const incoming = this.snow[f.b.id];
      for (let n = 0; n < kinds.length; n++) {
        const i = FLAKE[kinds[n]];
        incoming[n] += -f.moved[i] * f.share * HOLDS[i] * per / f.b.depth;
      }
    }
  }

  // An unseen window contains recent debris. The live window gets only
  // new arrivals. Its cells compete for the same finite patches in F.
  arrivals(k, fraction = this.sampleFraction(k)) {
    // Convert bulk releases back to the activity of the cells we sample.
    // A local cell eats and excretes at 1×, whatever the planetary multiplier.
    // Sample that rate for the swimming time covered by the accepted step.
    const d = this.planet.dead[k], per = PATCH * this.planet.squaresPerFlux * fraction * SWIM_SECONDS_PER_TICK;
    return portions(i => d[i] * HOLDS[i] * per, i => this.planet.excreted[k][i] * HOLDS[i] * per);
  }
  clumps(x, y, old = false) {
    const k = this.land.regionAt(x, y).b.id;
    return old && this.remains ? this.remains[k] : this.arrivals(k, this.share?.[k] ? this.sampleFraction() : undefined);
  }
  // Keep the expected inventory for a window entering each biome.
  // Sample cohorts when they die, so a later population change cannot
  // retroactively multiply or erase their debris.
  recycle(dt) {
    const well = Math.exp(-dt / WELL_AGE), flake = Math.exp(-dt / FLAKE_AGE);
    for (const [k, stock] of Object.entries(this.remains)) {
      const add = this.arrivals(k);
      for (let i = 0; i < stock.well.length; i++) stock.well[i] = stock.well[i] * well + add.well[i];
      for (let i = 0; i < stock.flake.length; i++) stock.flake[i] = stock.flake[i] * flake + add.flake[i];
      if (this.snow[k]) {
        const left = flake * Math.exp(-dt * settling(BIOME[k].silt) / (H / 2));
        stock.snow ??= kinds.map(() => 0);
        for (let i = 0; i < kinds.length; i++) stock.snow[i] = stock.snow[i] * left + this.snow[k][i];
      }
    }
    this.scatterFood(this.window(), false);
    for (const arrivals of Object.values(this.snow)) arrivals.fill(0);
    // A worker may have committed just part of the planetary interval.
    // Its next substep must not release these same cells a second time.
    this.planet.carryReleases = false;
  }
  scatterFood([x, y, w, h], old) {
    const r = this.rng, c = this.clumps(x + w / 2, y + h / 2, old);
    const part = w * h / (W * H), count = (mass, mean) => Math.floor(sum(mass) / mean * part + r());
    const inset = old ? 0 : 8;
    for (let n = count(c.well, PORTION); n > 0; n--)
      this.spawnWell(old, x + r.range(inset, w - inset), y + r.range(inset, h - inset));
    const edge = old ? 0 : 4;
    for (let n = count(c.flake, PORTION); n > 0; n--)
      this.debris(x + r.range(edge, w - edge), y + r.range(edge, h - edge), old);
    // Sample both sides of a boundary, so a nearby plume of particles
    // doesn't switch on for the entire screen when its centre crosses.
    for (let dx = 0; dx < w; dx += CHUNK) for (let dy = 0; dy < h; dy += CHUNK) {
      const width = Math.min(CHUNK, w - dx), height = Math.min(CHUNK, h - dy);
      const k = this.land.regionAt(x + dx + width / 2, y + dy + height / 2).b.id;
      const snow = old ? this.remains?.[k]?.snow : this.snow[k];
      if (!snow) continue;
      const mass = sum(snow) * width * height / (W * H);
      if (!(mass > 0)) continue;
      // Combine very large fluxes into fewer aggregates, retaining mass.
      const size = Math.max(SNOW_PORTION, mass / 12);
      for (let n = Math.floor(mass / size + r()); n > 0; n--)
        this.spawnFlake(x + dx + r() * width, y + dy + r() * height,
          r.weighted(kinds, (_, j) => snow[j]), size, false, true);
    }
  }
  spawnWell(old, x, y) {
    const r = this.rng, c = this.clumps(x, y, old).well;
    if (!c.some(v => v > 0)) return;
    const w = { i: r.weighted(PATCHES, (_, k) => c[k]), x, y, r: r.range(3, 5), left: r.range(10, PORTION * 2 - 10), dx: r.range(-0.3, 0.3), dy: r.range(-0.2, 0.2) };
    this.wells.push(w);
    if (old) { this.pour(w, w.left * 0.75); w.left *= 0.25; }
  }
  // Distribute an entire spill across the visible part of its patch.
  pour({ i, x, y, r }, amt) {
    if (amt === 0) return;
    this.spill(x, y, r, (k, share) => deposit(this.F[i], k, amt * share / HOLDS[i]));
  }
  spill(x, y, r, add) {
    const n = Math.ceil(r / GS * 1.6), weights = [];
    const cx = Math.floor((x - this.ox) / GS), cy = Math.floor((y - this.oy) / GS);
    let sum = 0;
    for (let dy = -n; dy <= n; dy++) for (let dx = -n; dx <= n; dx++) {
      const a = cx + dx, b = cy + dy;
      if (a < 0 || b < 0 || a >= GX || b >= GY) continue;
      const weight = Math.exp(-((dx * dx + dy * dy) * GS * GS) / (r * r));
      sum += weight;
      weights.push([b * GX + a, weight]);
    }
    for (const [k, weight] of weights) add(k, weight / sum);
  }
  spawnFlake(x, y, k, m, fresh = false, snow = false) {
    if (!(m > 0)) return;
    // Reserve space for local deaths. At capacity, keep excess material particulate.
    if (this.flakes.length >= (fresh ? 224 : 160)) {
      // Combining sinking particles with slow debris would silently stop
      // the snow (or carry a rider away with the wrong current).
      const same = (f, kind, sinking) => f.k === kind && f.snow === sinking;
      const merge = (kind, px, py, mass, sinking) => {
        let nearest, distance = Infinity;
        for (const f of this.flakes) if (same(f, kind, sinking)) {
          const d = (f.x - px) ** 2 + (f.y - py) ** 2;
          if (d < distance) { nearest = f; distance = d; }
        }
        if (!nearest) return false;
        nearest.m += mass;
        nearest.m0 = nearest.m;
        nearest.shakeT = 0;
        return true;
      };
      if (merge(k, x, y, m, snow)) return;
      // Make room without retiring the particle the player is riding.
      const rider = this.player?.hold?.flake;
      const n = this.flakes.findIndex(f => f !== rider && this.flakes.some(q => q !== f && same(q, f.k, f.snow)));
      const [other] = this.flakes.splice(n, 1);
      merge(other.k, other.x, other.y, other.m, other.snow);
    }
    this.flakes.push({ x, y, k, m, m0: m, snow, a: this.rng() * TAU, seed: this.rng() * 999, bx: 0, by: 0, br: 0 });
  }
  debris(x, y, old = false) {
    const r = this.rng, c = this.clumps(x, y, old).flake;
    if (c.some(v => v > 0)) this.spawnFlake(x, y, r.weighted(kinds, (_, k) => c[k]),
      r.range(10, PORTION * 2 - 10), false, this.sinks.has(this.land.regionAt(x,y).b.id));
  }

  // The resting water in sight, two rows at a time, as its biomes' water changes
  restRows() { for (let j = 0; j < 2; j++) this.rest(this.row = ((this.row || 0) + 1) % GY); }
  // Normally only the background changes. Newly visible squares start
  // at that background. Reloading keeps local depletion or enrichment.
  rest(j, mode, left = 0, right = GX) {
    const fresh = mode === 'new', restore = mode === 'restore';
    for (let i = left; i < right; i++) {
      const k = j * GX + i;
      const o = this.land.water(this.ox + (i + 0.5) * GS, this.oy + (j + 0.5) * GS, this.plumes);
      this.Tg[k] = o.T; this.Pg[k] = o.pH; this.Lg[k] = o.light; this.Sg[k] = o.silt;
      this.ice[k] = o.ice; this.brine[k] = o.brine; this.strata[k] = o.strata;
      for (let q = 0; q < NF; q++) {
        const background = Math.fround(o.c[q]);
        if (fresh) this.F[q][k] = background;
        else if (restore) this.F[q][k] = Math.max(0, this.F[q][k] + background - this.B[q][k]);
        this.B[q][k] = background;
      }
    }
  }
  // Water of these make-ups, as saved
  restore(chem, savedTurnover, oldDebris = false) {
    for (const k in chem) {
      const c = this.land.chem[k];
      c.fill(0); // older saves can omit nitrite
      c.set(chem[k]);
      if (oldDebris && CLUMPED.includes(FA)) c[FA] /= CLUMPS;
      const pool = this.planet.water[k], liquid = pool.liquid;
      if (this.planet.savedLiquid) {
        pool.liquid = this.planet.savedLiquid[k] ?? 1;
        if (!(pool.liquid > 0 && pool.liquid <= 1)) throw RangeError('Invalid saved liquid volume');
        pool.partition(liquid);
      }
    }
    if (!chem.thermal && chem.open && this.planet.water.thermal) {
      // The new seafloor patch takes precisely this much volume from
      // open water. Split the old water, keep its residents in the ocean.
      const p = this.planet, open = p.water.open, mud = p.water.thermal;
      for (let i = 0; i < NF; i++) mud.c[i] = open.amount(i) / mud.scale(i);
      const ratio = 1 + p.volume('thermal') / p.volume('open');
      for (const s of p.living('open')) {
        s.pop *= ratio;
        if (s.mass) for (let i = 0; i < NF; i++) s.mass[i] *= ratio;
      }
      for (const strain of this.life.get('open')?.strains ?? []) strain.pop *= ratio;
    }
    this.planet.savedLiquid = undefined;
    if (savedTurnover != null) this.planet.restoreBiomass(savedTurnover);
    this.planet.climate.feel(); // local pH follows the restored dissolved carbon
    this.rewater();
  }
  // The water in sight follows its biomes' water, as it now is
  rewater() { for (let j = 0; j < GY; j++) this.rest(j, 'restore'); }

  // In one pass, diffuse into four neighbours then mix towards the
  // background. At an edge the missing neighbour is the square itself,
  // so diffusion alone neither adds nor removes material.
  mix(i, h) {
    const src = this.F[i], bg = this.B[i], dst = this.tmp;
    const d = 0.16 * MOBILITY[i] * h, keep = 1 - 4 * d, f = -Math.expm1(-mixing[i] * h);
    for (let j = 0; j < GY; j++) {
      const first = j * GX, last = first + GX - 1;
      const up = j ? -GX : 0, down = j < GY - 1 ? GX : 0;
      for (let k = first; k <= last; k++) {
        const near = src[k + up] + src[k + down] + src[k === first ? k : k - 1] + src[k === last ? k : k + 1];
        const spread = keep * src[k] + d * near;
        dst[k] = spread + f * (bg[k] - spread);
      }
    }
    this.F[i] = dst;
    this.tmp = src;
  }
  stepFields(dt) {
    for (let i = 0; i < NF; i++) this.due[i] += dt;
    // Rotate through all solutes over about 0.22 s. At most half
    // a second per update keeps the fastest diffusion weight below 1/4.
    const count = Math.min(NF, Math.ceil(NF * dt / 0.22));
    for (let n = 0; n < count; n++) {
      const i = this.turn = (this.turn + 1) % NF;
      this.mix(i, Math.min(this.due[i], 0.5));
      this.due[i] = 0;
    }
  }
  upwell(dt) {
    for (const w of this.wells) { const p = Math.min(w.left, 22 * dt); this.pour(w, p); w.left -= p; w.x += w.dx * dt; w.y += w.dy * dt; }
    this.wells = this.wells.filter(w => w.left > 0);
  }

  flow(x, y) {
    const t = this.t * 0.05;
    let u = 0.75 * Math.sin(y * 0.047 + t) * Math.cos(x * 0.021 - t * 0.7), v = 0.6 * Math.cos(x * 0.043 - t) * Math.sin(y * 0.03);
    for (const s of this.vents) { const dx = x - s.x, up = s.y + 5 - y; if (up > 0 && up < 80 && Math.abs(dx) < 16) { const g = Math.exp(-(dx * dx) / (14 + up)) * (1 - up / 80); v -= 4.4 * g; u += dx * 0.07 * g; } }
    return [u, v];
  }

  hitSolids(c) {
    const ph = c.sp.ph, R = ph.radius, l = halfOf(c);
    // Grid squares reach 3 um past each rock, so a short cell in an empty square cannot be touching one
    if (l + R > 3 || this.solidsNear(c.x, c.y) !== NONE) this.pushOut(c, R, l);
  }
  pushOut(c, R, l) {
    const cs = Math.cos(c.dir), sn = Math.sin(c.dir);
    const n = l < 0.15 ? 0 : Math.ceil(l / 1.5); // enough points that no rock fits between two
    for (let o = -n; o <= n; o++) {
      const at = n ? l * o / n : 0, px = c.x + cs * at, py = c.y + sn * at;
      for (const s of this.solidsNear(px, py)) {
        const dx = px - s.x, dy = py - s.y, d = Math.hypot(dx, dy) || 0.01, m = s.r + R - d;
        if (m > 0) { c.x += dx / d * m; c.y += dy / d * m; c.touch = s; }
      }
    }
  }

  // ---------- who lives here. Each biome has its own species, the same ones wherever on the map it turns up. They evolve apart
  // from everyone else's, with a record of what pays there. pop, on each species: how many cells a window full of its biome holds.
  restoreDebris(saved, localReleases) {
    // Old saves without a debris ledger used local concentration units.
    if (!saved) return Object.fromEntries(Object.entries(this.land.chem).map(([k, c]) => [k, initialDebris(c)]));
    const remains = structuredClone(saved);
    for (const [k, stock] of Object.entries(remains)) {
      // Earlier saves kept all nucleotide debris in patches and had no membrane slots.
      const missingLipids = stock.flake.length === 2;
      if (missingLipids) {
        const n = PATCHES.indexOf(NUC), dna = stock.well[n] * FLAKED;
        stock.well[n] -= dna;
        const fa = particulate(this.land.chem[k], FA);
        stock.flake.push(fa * FLAKED, dna);
        stock.well[PATCHES.indexOf(FA)] = fa * (1 - FLAKED);
      }
      while (stock.well.length < PATCHES.length) stock.well.push(0);
      // Only releases after the start were multiplied by lifeScale. The
      // original stock decayed independently at the same rates as recycle().
      if (!localReleases) {
        // Only this obsolete save format needs its original water volumes
        // to distinguish the initial stock from scaled releases.
        const volume = { shallows: 0.3, open: 0.45, mud: 0.38, mat: 0.4, seep: 0.45, ice: 0.3,
          alkaline: 0.5, smoker: 0.6, spring: 0.25, acid: 0.28, soda: 0.25 }[k] ?? 1;
        const original = initialDebris(this.land.from[k]);
        for (const [kind, age] of [['well', WELL_AGE], ['flake', FLAKE_AGE]]) {
          const left = Math.exp(-this.planet.t / age);
          stock[kind] = stock[kind].map((amount, i) => {
            // Lipids reconstructed from saved chemistry above are already local.
            if (missingLipids && (kind === 'well' ? PATCHES[i] : FLAKE[kinds[i]]) === FA) return amount;
            const start = original[kind][i] * volume * left;
            return amount > start ? start + (amount - start) / (this.planet.savedScale ?? this.planet.lifeScale) : amount;
          });
        }
      }
    }
    // Older maps gave the new heated footprint to open water. Inherit
    // that window's surviving debris, never a new initial food pulse.
    for (const k of Object.keys(this.land.chem))
      remains[k] ??= structuredClone(remains.open) ?? portions(() => 0);
    return remains;
  }
  // The dissolved fraction is already in F. Start unseen water with
  // the particulate remainder of that same biome inventory.
  populate(ring, remains, preview = false, founders) {
    this.preview = preview;
    this.ring = ring; this.peopled = true; this.people(founders);
    if (!preview) {
      const p = this.planet;
      p.work(1e9);
      // Most marine photosynthesis takes place outside a player's mat.
      // Populate the open ocean before the first oxic solve, spreading
      // the assays over swimming frames like other remote habitats.
      if (p.oxicStart && !p.t && !this.life.has('open') && p.near.open)
        p.settling = p.settle('open');
    }
    // Use the post-founding dissolved concentrations before placing cells.
    if (this.deferWater) { this.slide(GX, GY); this.deferWater = false; }
    this.settle();
    // Marine organic reserves were booked as physical patch inventories.
    // Convert just the particulate remainder after paying the founders.
    this.remains = remains ?? Object.fromEntries(Object.entries(this.land.chem).map(([k, c]) =>
      [k, initialDebris(c, this.planet.water[k].liquid * (WATERS[k].marine ? this.planet.squaresPerPopulation : GX * GY))]));
    this.furnish(this.window(), false);
  }
  wild() { return this.species.filter(s => !s.kin); }
  // How much of a species' biome this window is, 0 to 1
  presence(s) { return this.share[s.home.k] || 0; }
  // The camera can span several biomes. Sum their area-weighted
  // populations before sampling so neighbours keep their proportions.
  // An explicit biome requests a full patch for its unseen debris.
  sampleFraction(k) {
    const count = id => this.planet.living(id, false).reduce((n, s) => n + s.pop, 0);
    let x = 0;
    if (k !== undefined) x = count(k);
    else for (const id in this.share) x += this.share[id] * count(id);
    return x > 0 ? swimmers(x) / x : 1;
  }
  localCount(s, fraction = this.sampleFraction()) { return s.pop * this.presence(s) * fraction; }
  // The first accepted census replaces the provisional founder counts.
  // Sample the missing wild cells once, outside the player's view. Keep
  // existing individuals, including those of lineages that lost ground.
  completeOpening() {
    const counts = this.census(), residents = this.wild(), fraction = this.sampleFraction();
    let deficit = 0, missing = 0;
    const want = residents.map(s => {
      const gap = this.localCount(s, fraction) - (counts[s.id] || 0);
      deficit += gap;
      missing += Math.max(0, gap);
      return Math.max(0, gap);
    });
    let left = Math.round(deficit);
    for (let j = 0; left > 0 && j < residents.length; j++) if (want[j]) {
      const n = Math.round(left * want[j] / missing);
      for (let i = 0; i < n; i++) this.addCell(residents[j]);
      left -= n;
      missing -= want[j];
    }
  }
  people(founders) {
    if (!this.peopled) return; const was = this.share, share = this.share = {}, sites = this.sites = {}, L = this.land;
    for (const u of [0.1, 0.5, 0.9]) for (const v of [0.1, 0.5, 0.9]) { L.blend(this.ox + u * W, this.oy + v * H); for (let k = 0; k < 9; k++) if (L.W[k] > 0.01) { const q = L.hood[k].b.id; sites[q] = L.hood[k]; share[q] = (share[q] || 0) + L.W[k] / 9; } }
    for (const k in share) if (share[k] < 0.08) delete share[k];
    const key = Object.keys(share).sort().join(' '); if (key === this.here) return; this.here = key;
    for (const k in was) if (!(k in share) && this.life.has(k)) this.learn(this.life.get(k)); // while its species are still what they were
    for (const k in share) {
      if (this.life.has(k)) this.catchUp(this.life.get(k));
      else this.planet.foundCommunity(k, this.catchUp(this.settlers(k, sites[k], founders)));
    }
    this.gather();
  }
  gather() { this.species = this.species.filter(s => s.kin).concat(...Object.keys(this.share).map(k => this.life.get(k).list)); }
  // Life starts out simple everywhere, however late the window gets there
  settlers(k, site, founders) {
    // Only the opening worker and its matching seed/start share this map.
    // Record the inoculum before any biomass or phages are funded. Each
    // world settles it against its own water exactly once.
    if (founders?.has(k)) {
      const { list, strains } = structuredClone(founders.get(k));
      return biota({ list: list.map(restoreFounder), strains });
    }
    const l = finish(this.founders(k, site));
    if (founders) founders.set(k, structuredClone({
      list: l.list.map(({ id, ph, hunter, ...s }) => s), strains: l.strains,
    }));
    return l;
  }
  *founders(k, site) {
    const r = Rng(hashStr(this.seed + '/life/' + k)), l = biota();
    // Offer independently established plankton lineages in lit water.
    // Each candidate still competes for nutrients and meets local phages.
    const era = this.planet.climate.era;
    const f = BIOME[k].light ? ecology.sunlitFounders[era] : null;
    const producers = f ? (ecology.plankton.includes(k) ? f.plankton : f.producers) : 1;
    const kinds = f ? producers + f.others : KINDS;
    for (let n = 0; n < kinds; n++) {
      l.list.push(this.newKind(r, k, l, site, era, producers));
      yield;
    }
    settleViruses(r, l, k);
    return l;
  }
  // Each species' home is well inside its region's pure middle
  newKind(r, k, l, site, openingEra, producerSlots = 1) {
    const a = r() * TAU, d = Math.sqrt(r()) * 250, x = site.x + Math.cos(a) * d, y = site.y + Math.sin(a) * d, at = this.expect(x, y);
    // Only the initial guild changes with the start. Later arrivals
    // use the same candidate pool in every era.
    const established = openingEra === 'archean' || openingEra === 'oxic';
    const routes = BIOME[k].vent ? ventPower(at, l.list) : [];
    // In the dark, imported organics can support a consumer before any
    // producer has established locally. Test it in the actual water.
    const fed = !at.light && BUILD.every(b => at.c[b.i] > 0);
    const producer = routes.length > 0 || (at.light ? l.list.length < producerSlots : !l.list.length && !fed);
    if (producer) producerWater(at);
    const worth = producer || !at.light ? (g, best) => founderScore(g, at, best) : this.worth(l, at, null);
    const s = newSpecies(r, at, l.ring, { k, x, y }, worth, producer, established, routes);
    s.pop = r.int(11, MAX_FOUNDERS); return s;
  }
  // Currents can repopulate vacant feeding patches while a few residents
  // survive. Once there is space for a founding community, the chance
  // of a dispersing cell reaching vacant water is its unoccupied fraction.
  disperse(k, l, free, sites = this.F[0].length) {
    if (free < KINDS * MAX_FOUNDERS || this.rng() >= free / sites) return false;
    return this.immigrate(k, l, !!this.share?.[k]);
  }
  // Dispersal into empty patches. Sample established populations by
  // total abundance, screening for growth in the destination water.
  // Populations and biomass are densities, so transfer by volume.
  colonise(k, site, residents) {
    const p = this.planet, volume = p.volume(k);
    if (!volume) return null;
    const { x, y } = site, at = this.expect(x, y);
    const food = at.particles ? diet(at) : at;
    const sources = p.everyone().filter(s => !s.kin && s.home.k !== k && s.mass && s.pop >= 2 &&
      s.ex?.active && !s.replacing && p.volume(s.home.k) &&
      (!residents || (WATERS[s.home.k].exchangesPerYear && !residents.some(r => r.name === s.name))) &&
      // Steady-state appraisal can predict growth for an immigrant that
      // dies from the heat before copying. Check survival before moving it.
      (BIOME[k].vent ? exchange(s.ex.active, at).rate > 0 : Number.isFinite(appraise(s.ex.active, food).t)));
    if (!sources.length) return null;
    const a = this.rng.weighted(sources, s => s.pop * p.volume(s.home.k));
    const b = colony(a, { k, x, y }, at, this.rng);
    const ratio = p.volume(a.home.k) / volume;
    const f = Math.min(0.5, this.rng.int(11, MAX_FOUNDERS) / (a.pop * ratio));
    p.movePopulation(a, b, f);
    // Cells disperse with their associated phages. Carry the same
    // fraction of each matching lineage, also a density per window.
    const destination = this.life.get(k);
    for (const v of this.life.get(a.home.k).strains) {
      if (!(v.pop > 0 && infects(v.p, b.g))) continue;
      destination.strains.push({ k, p: v.p, pop: v.pop * f * ratio });
      v.pop *= 1 - f;
    }
    return b;
  }
  immigrate(k, l, visible) {
    const site = visible ? this.sites[k] : this.planet.near[k];
    // Only an empty habitat can fall back to a new local founder.
    let s = this.colonise(k, site, l.list.length ? l.list : null);
    if (!s && l.list.length) return null;
    if (!s) s = this.newKind(this.rng, k, l, site);
    l.list.push(s);
    this.planet.fundFounder(s);
    // Settlement can happen just after the regional phage draw. A new
    // colony with no accompanying strain meets the local phage pool
    // before its first half-million years of growth, as founders do.
    disperseViruses(this, this.planet.t + '/arrival', k, l, [s]);
    if (visible) {
      this.gather();
      for (let i = Math.round(this.localCount(s)); i > 0; i--) this.addCell(s);
    }
    return s;
  }
  // Finish constructing a selected genome before selecting its successor.
  mutate(s, at, ring, worth, tries) {
    if (s.replacing) return null;
    const parent = s.g, how = mutate(s, this.rng, at, ring, worth, tries);
    if (how) this.planet.transition(s, parent);
    return how;
  }
  catchUp(l) { return finish(this.adapt(l)); }
  *adapt(l) { // they went on evolving while nobody looked
    for (let n = Math.min(8, Math.round((this.ring - l.ring) / 0.6)); n > 0; n--) for (const s of l.list) {
      const at = this.expect(s.home.x, s.home.y);
      if (!s.replacing) this.mutate(s, at, this.ring, this.worth(l, at, s));
      yield;
    }
    l.ring = this.ring; return l;
  }
  // Each species keeps to its own scattered patches
  spotFor(sp, far, [x0, y0, w, h] = [this.ox, this.oy, W, H]) {
    const r = this.rng, eye = far && (this.player || this.eye);
    for (let i = 0; i < 24; i++) {
      const x = r.range(x0, x0 + w), y = r.range(y0, y0 + h);
      if (eye && Math.hypot(x - eye.x, y - eye.y) < 48) continue;
      if (i < 12 && Math.sin(x / 26 + sp.id * 2.4) * Math.sin(y / 23 + sp.id * 1.3) < 0.1) continue;
      if (i < 18 && comfort(sp.ph, this.T(x, y), this.pH(x, y)) < 0.4) continue;
      if (this.solidsNear(x, y).some(s => Math.hypot(s.x - x, s.y - y) < s.r + 1.5)) continue;
      return [x, y];
    }
    return null;
  }
  addCell(s, box) {
    const p = this.spotFor(s, true, box); if (!p) return false;
    const c = newCell(s, p[0], p[1], this.rng); for (const b of BUILD) c[b.g] = s.ph.cost[b.k] * this.rng() * 0.7; this.cells.push(c); return true;
  }
  settle() {
    const fraction = this.sampleFraction();
    // Carry rounding across species so a patch of many rare lineages
    // still gets the nearest whole number of swimmers.
    let remainder = 0;
    for (const s of this.species) {
      const target = this.localCount(s, fraction) + remainder, n = Math.round(target);
      remainder = target - n;
      for (let i = 0; i < n; i++) this.addCell(s);
    }
    furnishViruses(this, this.window(), 1);
  }
  window() { return [this.ox, this.oy, W, H]; }
  census() { const n = {}; for (const c of this.cells) n[c.sp.id] = (n[c.sp.id] || 0) + 1; return n; }


  // ---------- what pays, biome by biome
  // How hard the toxins of a biome's other species would bite this wall, on average
  threat(l, g, sp) {
    let s = 0, n = 0; for (const o of l.list) { n += o.pop; if (o !== sp) for (const q of (o.ex?.ph || o.ph).sec) s += o.pop * q.power * this.bite(q.p.agent, g); }
    return s / (n || 1);
  }
  worth(l, at, sp) {
    // A mutant replacing an entire producer population cannot rely on
    // that population to supply its building blocks. Keep the local
    // fatty acids for lineages that already have to import them.
    if (sp && !this.planet.inView(sp.home.k)) {
      const bare = producerWater({ ...at, c: at.c.slice() }, !sp.ph.makes.includes(IX.fa));
      const parent = feedingExchange(sp.ph, bare);
      if (parent.rate > 0) {
        // A branch can offer the same deletion, gain or wall repeatedly.
        // Reuse assays only in this fixed water. Internal drawing positions
        // do not affect physiology, while membrane positions affect thrust.
        const tried = [sp.g], scores = [parent.rate];
        return g => {
          candidate: for (let j = 0; j < tried.length; j++) {
            const b = tried[j];
            if (b.extra !== g.extra || b.wall.nm !== g.wall.nm || b.wall.type !== g.wall.type || b.items.length !== g.items.length) continue;
            for (let i = 0; i < b.items.length; i++)
              if (b.items[i].p !== g.items[i].p || b.items[i].s !== g.items[i].s) continue candidate;
            return scores[j];
          }
          const q = feedingExchange(express(g), bare);
          tried.push(g);
          scores.push(q.died ? -1 / q.died : q.rate);
          return scores[scores.length - 1];
        };
      }
    }
    const judge = l.sel.judge(), food = diet(at);
    return g => judge(traits(g, food, this.threat(l, g, sp), exposure(l, g)));
  }
  // The biome a cell's life counts for: a wild one's home, or wherever a relative of the player is
  lifeOf(c) { return this.life.get(c.sp.kin ? this.land.regionAt(c.x, c.y).b.id : c.sp.home.k) || LOST; }
  record(l, sp) { let d = l.did.get(sp); if (!d) l.did.set(sp, d = { t: 0, up: 0, dead: 0 }); return d; }
  // Every species' record since last time, the ones that died out included, or the biome would only hear from survivors
  learn(l) {
    const seen = [];
    for (const [record, did] of l.did) {
      const sp = record.source || record, g = record.g;
      const own = this.cells.filter(c => c.sp === sp);
      const at = own.length ? this.felt(own) : this.expect(sp.home.x, sp.home.y);
      seen.push({ x: traits(g, diet(at), this.threat(l, g, sp), exposure(l, g)), did });
    }
    l.sel.learn(seen); l.did.clear();
  }

  // Half of a species goes its own way: the cells around the one farthest from the rest, adapting to where they are now.
  // Where that is across a border, the daughter species belongs to the biome it has moved into.
  speciate(sp) {
    const own = this.cells.filter(c => c.sp === sp), from = (x, y) => (a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y), mean = f => own.reduce((s, c) => s + f(c), 0) / own.length;
    const far = own.sort(from(mean(c => c.x), mean(c => c.y)))[own.length - 1], half = own.sort(from(far.x, far.y)).slice(0, own.length >> 1), { x, y } = half[half.length >> 1], at = this.felt(half);
    const there = this.land.regionAt(x, y).b.id, k = this.life.has(there) && there in this.share ? there : sp.home.k, l = this.life.get(k);
    const d = branch(sp, this.rng, at, this.ring, { k, x, y }, this.species.map(s => s.name), this.worth(l, at, sp));
    for (const c of half) c.sp = d;
    this.planet.part(sp, d, half.length / own.length); l.list.push(d); return d;
  }

  // The player's kind lives where the player divides. Moved into another biome, it leaves those back home to go their own way, as a
  // species split off as any does: as many as there were, and with the relatives still in sight there. Its own numbers there are
  // the relatives around the player, for as much of the window as that biome is.
  rehome(sp, k) {
    const old = sp.home, l = this.life.get(old.k), at = this.expect(old.x, old.y), p = this.player, of = b => c => c.sp === sp && this.land.regionAt(c.x, c.y).b.id === b;
    const d = branch(sp, this.rng, at, this.ring, old, this.species.map(s => s.name), this.worth(l, at, sp)); this.planet.part(sp, d, 1); l.list.push(d);
    for (const c of this.cells.filter(of(old.k))) c.sp = d;
    sp.home = { x: p.x, y: p.y, T: this.T(p.x, p.y), pH: this.pH(p.x, p.y), k }; sp.pop = Math.max(KIN_FEW, (1 + this.cells.filter(of(k)).length) / this.presence(sp));
    sp.mass = null; if (sp.ex) this.planet.found(sp); // its relatives here, as any species found there
    this.gather(); return d;
  }

  // A new genome can need a smaller copy or have less room for food.
  // Recover unused building blocks, then spill only what cannot fit.
  refit(c) {
    const ph = c.sp.ph;
    c.hp = Math.min(c.hp, ph.hpMax);
    c.atp = Math.min(c.atp, ph.atpCap);
    // A virus keeps every copy it made. The host can owe at most its
    // current genome, even when the previous one was longer.
    if (c.load) c.load.nuc = Math.min(c.load.nuc, ph.cost.nuc);
    for (const b of BUILD) {
      const need = ph.cost[b.k];
      if (c[b.g] <= need) continue;
      c.st[b.i] += (c[b.g] - need) / b.per;
      c[b.g] = need;
    }
    for (let i = 0; i < NF; i++) {
      if (c.st[i] <= ph.caps[i]) continue;
      this.add(i, c.x, c.y, c.st[i] - ph.caps[i]);
      c.st[i] = ph.caps[i];
    }
  }

  // Between generations everyone else evolves too, each biome by itself.
  evolve(ring) {
    const r = this.rng, news = [], first = [], n = this.census(), item = (s, text) => ({ sp: s.name, id: s.id, text }); this.ring = ring;
    const kin = this.species.find(s => s.kin), p = this.player, at = p && !p.dead && this.land.regionAt(p.x, p.y).b.id;
    if (kin && at && at !== kin.home.k && at in this.share && this.life.has(at)) { const was = BIOME[kin.home.k].name.toLowerCase(), d = this.rehome(kin, at); first.push(item(d, `split off from ${kin.name}, staying in the ${was}`)); }
    countViruses(this);
    for (const k in this.share) {
      const l = this.life.get(k); l.ring = ring; this.learn(l);
      // An empty window is common when a whole water mass hosts a sparse lineage.
      const one = this.planet.lives[k].oneCell;
      const gone = l.list.filter(s => s.pop < one && !n[s.id]);
      l.list = l.list.filter(s => !gone.includes(s));
      for (const s of gone) this.planet.lose(s);
      first.push(...gone.map(s => item(s, 'went extinct')));
      for (const s of l.list) { const own = this.cells.filter(c => c.sp === s), at = own.length ? this.felt(own) : this.expect(s.home.x, s.home.y), how = this.mutate(s, at, ring, this.worth(l, at, s), clamp(Math.round(s.pop), 1, 14)); if (how) news.push(item(s, how)); }
      if (!l.list.length) { const s = this.immigrate(k, l, true); news.push(item(s, 'drifted into the empty ' + BIOME[k].name.toLowerCase())); }
    }
    const all = this.cells.length; // the player's kind splits as any does, and the half without the player goes its own way
    for (const s of this.species) if (n[s.id] >= Math.max(2, SPLIT_MIN * all) && r() < n[s.id] / all / SPLIT_ODDS) { const d = this.speciate(s); first.push(item(d, 'split off from ' + s.name + (d.home.k !== s.home.k ? ' in the ' + BIOME[d.home.k].name.toLowerCase() : ''))); }
    this.gather();
    LOST.did.clear(); news.unshift(...first);
    // cells keep living, but on their updated genome
    for (const c of this.cells) if (!c.sp.kin) this.refit(c);
    news.unshift(...this.planet.evolve([SPLIT_MIN, SPLIT_ODDS]));
    return this.log = news;
  }

  say(kind, x, y, o = {}) { this.fx.push({ kind, x, y, t: 0, ...o }); if (this.fx.length > 80) this.fx.shift(); }

  // Every secretor is one, doing as much as it would alone. Toxins and enzymes: a shot costs one secretor's, shared among them all, and they
  // fire that much more often. Slime does not build up by coming more often, so every secretor makes and pays for its share of one capsule
  price(sec) { const k = AGENTS[sec.p.agent].cost; return sec.p.agent === 'slime' ? Object.fromEntries(Object.entries(k).map(([q, v]) => [q, v * sec.n])) : k; }
  secrete(c, k) {
    const sec = c.sp.ph.sec[k]; if (!sec || c.cd > 0) return false;
    const victim = c.hold?.cell;
    if (victim && AGENTS[sec.p.agent].debrisOnly) return false;
    if (victim && (victim.dead || victim.hp <= 0 || !c.sp.ph.reach || !this.inside(victim.x, victim.y, 2) || Math.hypot(victim.x - c.x, victim.y - c.y) > tetherLimit(c, victim))) {
      this.release(c); return false;
    }
    const flake = c.hold?.flake;
    if (flake && !this.canGrip(c, flake)) { this.release(c); return false; }
    const cost = this.price(sec);
    if (c.atp < cost.atp || c.st[AA] < (cost.aa || 0) || c.st[GLC] < (cost.glc || 0)) return false;
    c.atp -= cost.atp; c.st[AA] -= cost.aa || 0; c.st[GLC] -= cost.glc || 0;
    const T = this.T(c.x, c.y), pH = this.pH(c.x, c.y);
    if (sec.p.agent === 'slime') {
      const f = sec.at.map(a => fit(a.p, T, pH));
      c.cd = 0.9 / (0.6 + 0.4 * fit(sec.p, T, pH));
      if (victim) {
        victim.slow = Math.max(victim.slow, 2 * sec.power);
        return true;
      }
      c.shield = Math.max(c.shield, 7 * sec.at.reduce((s, a, i) => s + a.p.power * (0.4 + 0.6 * f[i]), 0));
      this.puffs.push({ x: c.x, y: c.y, vx: 0, vy: 0, r: 1.4, t: 0, life: 9, agent: 'slime', pow: sec.power, sp: c.sp, c });
    } else { // a puff from every secretor, as often as they would all fire one after another, each a matching share of one of its own shots
      const { dose, power, cooldown } = shot(sec, T, pH);
      c.cd = cooldown;
      if (victim) {
        this.strike(victim, c, sec.p.agent, dose, c.x, c.y);
        return true;
      }
      if (flake && flakeEnzyme[flake.k] === sec.p.agent) {
        // One second's worth of enzyme delivered down the tether, instead of a free puff.
        this.dissolve(flake, TETHER * dose, c);
        if (flake.m <= 0.6) this.release(c);
        return true;
      }
      const cs = Math.cos(c.dir), sn = Math.sin(c.dir), aim = c.aim ?? c.dir;
      sec.at.forEach((a, i) => {
        const q = rim(c.sp.ph.sh, a.s, 0.3);
        this.puffs.push({ x: c.x + q.x * cs - q.y * sn, y: c.y + q.x * sn + q.y * cs, vx: Math.cos(aim) * 9, vy: Math.sin(aim) * 9, r: 0.7, t: 0, life: 4.5, agent: sec.p.agent, pow: power(i), sp: c.sp, c });
      });
    }
    return true;
  }

  dissolve(f, amount, feeder) {
    const i = FLAKE[f.k], m = Math.min(f.m, amount);
    f.m -= m; f.dig = 0.3;
    let take = 0;
    if (feeder) {
      take = Math.min(m * SHARE, Math.max(0, feeder.sp.ph.caps[i] - feeder.st[i]));
      feeder.st[i] += take;
    }
    this.pour({ i, x: f.x, y: f.y, r: PLUME }, m - take);
  }

  strike(c, by, agent, dose, x, y) {
    if (dose <= 0 || c.sp === by.sp) return;
    this.damage(c, 15 * dose * this.bite(agent, c.sp.g), by, 'lysed by ' + AGENTS[agent].name.toLowerCase());
    if (c !== this.player) c.danger = { x, y, until: this.t + 1.2 };
  }

  damage(c, amt, by, why) {
    if (c.shield > 0) { c.shield -= amt * 0.16; amt *= 0.22; }
    c.hp -= amt; c.flash = Math.min(1, c.flash + amt * 0.12); c.why = why;
    if (c.hp <= 0 && by && by.sp !== c.sp) c.killer = by;
  }

  // Digestion and lysis compete for one body and one death record.
  #takeBody(c) {
    if (c.dead) return null;
    if (c === this.player || c === this.prey) this.player.meal = null;
    if (c !== this.player) this.record(this.lifeOf(c), c.sp).dead++;
    c.dead = true; c.sp.deaths = (c.sp.deaths || 0) + 1;
    if (c.killer) { c.killer.sp.kills = (c.killer.sp.kills || 0) + 1; if (c.killer === this.player) this.kills = (this.kills || 0) + 1; }
    return release(this, c);
  }

  lyse(c) {
    const body = this.#takeBody(c);
    if (!body) return;
    for (let i = 0; i < NF; i++) this.pour({ i, x: c.x, y: c.y, r: 3 }, c.st[i]);
    // Convert both the body and its unfinished copy to compound units before splitting.
    for (const b of BUILD) {
      const amount = (body[b.k] + c[b.g]) / b.per;
      this.pour({ i: b.i, x: c.x, y: c.y, r: 3.5 }, amount * (1 - FLAKED));
      const { kind, angle } = fragment.get(b.i);
      this.spawnFlake(c.x + Math.cos(c.dir + angle), c.y + Math.sin(c.dir + angle), kind, amount * FLAKED, true);
    }
    this.say('lyse', c.x, c.y, { col: bodyColor(c.sp.g, c.sp.ph.sh), r: c.sp.ph.L });
  }

  canGrip(c, f) {
    return c.sp.ph.reach > 0 && f.m > 0.6 && flakeGap(c, f) <= c.sp.ph.reach + (c.hold?.flake === f ? c.sp.ph.grip : 0) && this.flakes.includes(f);
  }
  // Players grab the nearest surface. Wild cells can specify their intended meal.
  attach(c, target) {
    if (c.hold) { this.release(c); return null; }
    const ph = c.sp.ph; if (!ph.reach) return false;
    let best = null, bd = ph.reach;
    const flakes = target ? (target.flake ? [target.flake] : []) : this.flakes;
    for (const f of flakes) {
      if (!ph.sec.some(s => s.p.agent === flakeEnzyme[f.k]) || !this.canGrip(c, f)) continue;
      const d = flakeGap(c, f);
      if (d <= bd) { bd = d; best = { flake: f, x:f.x, y:f.y }; }
    }
    const cells = target ? (target.cell ? [target.cell] : []) : this.cells.concat(this.player || []);
    for (const o of cells) {
      if (o === c || o.dead || o.sp === c.sp) continue;
      const d = between(c, o)[2] - ph.radius - o.sp.ph.radius;
      if (d < bd) { bd = d; best = { cell: o }; }
    }
    if (!target) for (const g of [-1, 0, 1]) for (const h of [-1, 0, 1]) {
      for (const s of this.solidsNear(c.x + g * 6, c.y + h * 6)) {
        const d = Math.hypot(s.x - c.x, s.y - c.y) - s.r - ph.L / 2;
        if (d < bd - 0.8) { bd = d; best = { solid: s, a: Math.atan2(c.y - s.y, c.x - s.x) }; }
      }
    }
    if (!best) return false;
    c.hold = { ...best, t: 0 }; return best.flake ? 'flake' : best.cell ? 'cell' : 'solid';
  }
  release(c) { c.hold = null; }

  // Gifts of the late stage: a soft-walled cell can wrap itself around a smaller one.
  engulf() {
    const c = this.player;
    if (!c || c.dead || c.meal || c.atp < 6) return 'tired';
    const ph = c.sp.ph;
    let best = null, bd = Infinity;
    // A button press can fall between ticks. Use the current occupants,
    // including recent arrivals, even if the previous tick indexed others.
    for (const o of this.cells) {
      if (o.dead || o.sp === c.sp) continue;
      const d = between(c, o)[2] - ph.sh.r - o.sp.ph.sh.r;
      if (d < bd) { bd = d; best = o; }
    }
    if (!best || bd > 0.9) return 'none';
    if (best.sp.ph.V > ph.V * 0.85) return 'big';
    if (c.sp.g.wall.nm > 14) return 'wall';
    c.atp -= 5; c.meal = { o: best, t: 0 }; c.hold = null; return 'ok';
  }
  digest(c, dt) {
    const m = c.meal;
    if (!m || c.hp <= 0) return;
    const o = m.o, k = Math.min(1, dt * 5);
    o.x += (c.x - o.x) * k; o.y += (c.y - o.y) * k;
    m.t += dt / 1.8;
    if (m.t < 1) return;
    const body = this.#takeBody(o);
    if (!body) return;
    this.eaten++;
    this.cells = this.cells.filter(q => q !== o);
    const food = contents(o, body);
    for (let i = 0; i < NF; i++) {
      const take = Math.min(food[i], Math.max(0, c.sp.ph.caps[i] - c.st[i]));
      c.st[i] += take;
      if (food[i] > take) this.pour({ i, x: c.x, y: c.y, r: 3 }, food[i] - take);
    }
    this.say('gulp', c.x, c.y);
  }

  // Brownian motion as short random pushes and twists, smooth over LAG so that it jiggles instead of flickering
  jiggle(c, dt) {
    const ph = c.sp?.ph, n = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
    if (!(c.shakeT > this.t) || c.shakePh !== ph) {
      const T = this.T(c.x, c.y), a = ph ? ph.a : flakeRadius(c);
      // Long bodies and trailing flagella resist rotation. Treat debris as compact.
      const R = ph ? Math.max(a, ph.L * 0.4) + (ph.F ? 0.55 : 0) : a;
      c.push = Math.sqrt(brownian(T, a) / LAG); c.twist = Math.sqrt(0.75 * brownian(T, R) / (R * R) / LAG); c.shakeT = this.t + 0.3; c.shakePh = ph;
    }
    const keep = Math.exp(-dt / LAG), kick = Math.sqrt(1 - keep * keep) * (c.hold ? 0.25 : 1);
    c.bx = c.bx * keep + n() * kick * c.push; c.by = c.by * keep + n() * kick * c.push; c.br = c.br * keep + n() * kick * c.twist;
  }
  moveCell(c, dt) {
    const ph = c.sp.ph; this.jiggle(c, dt);
    let sp = 0;
    if (c.thrust > 0 && (!c.hold || c.hold.cell)) {
      if (!(c.topT > this.t) || c.topPh !== ph) { // how well the motors run here changes slowly; look again a few times a second
        const at = { T: this.T(c.x, c.y), pH: this.pH(c.x, c.y) }; c.top = swimSpeed(ph, at); c.idle = speedAt(ph, at.T, 0); c.motorF = motorForce(ph, at); c.topT = this.t + 0.15; c.topPh = ph;
      }
      const on = c.atp > 0.5; sp = (on ? c.top : c.idle) * c.thrust; // motors stop without ATP; gliding goes on
      if (c.slow > 0) sp *= 0.4;
      if (c.hold && c.hold.cell) sp *= 0.6;
      if (on && ph.F) c.used = (c.used || 0) + c.motorF * c.thrust * sp * dt; // the motors' work, pN um, paid for at the next breath
    }
    const turn = (ph.F ? 4.2 : 2.4) / (0.7 + ph.L * 0.35), d = angDiff(c.dir, c.want);
    if (c.thrust > 0) c.dir += clamp(d, -turn * dt, turn * dt);
    c.dir += c.br * dt;
    const way = ph.F ? c.dir : c.want, go = sp * (c.thrust > 0 ? (ph.F ? clamp(Math.cos(d) * 0.7 + 0.45, 0.15) : 1) : 0); // a cell without motors glides the way it wants, however it is turned
    // A rider follows the displacement of its particle, including
    // settling and Brownian motion. Don't add the current a second time.
    const h = c.hold;
    const [u, v] = h?.flake && dt ? [(h.flake.x - h.x) / dt, (h.flake.y - h.y) / dt] : this.flow(c.x, c.y);
    if (h?.flake) { h.x = h.flake.x; h.y = h.flake.y; }
    c.vx = Math.cos(way) * go + c.bx + u + (c.px || 0); c.vy = Math.sin(way) * go + c.by + v + (c.py || 0); c.px = c.py = 0;
    c.speed = go;
    c.x += c.vx * dt; c.y += c.vy * dt;
    c.phase += dt * (c.thrust > 0 && c.atp > 0.5 ? 13 : 1.2);
    c.slow = Math.max(0, c.slow - dt); c.cd = Math.max(0, c.cd - dt); c.shield = Math.max(0, c.shield - dt * 0.6); c.flash = Math.max(0, c.flash - dt * 2.5);
    if (c.hold) this.holdOn(c, dt);
    this.hitSolids(c);
  }
  holdOn(c, dt) {
    const h = c.hold, ph = c.sp.ph; h.t += dt;
    if (h.flake) {
      const f = h.flake, gap = flakeGap(c, f);
      if (!this.canGrip(c, f)) return this.release(c);
      const a = Math.atan2(f.y - c.y, f.x - c.x), pull = gap * (1 - Math.exp(-dt * (6 + ph.grip)));
      c.x += Math.cos(a) * pull; c.y += Math.sin(a) * pull;
    } else if (h.solid !== undefined) {
      const s = h.solid, R = s.r + ph.radius + Math.min(0.5, ph.reach * 0.2);
      if (c.thrust > 0) h.a += clamp(Math.sin(c.want - h.a), -1, 1) * dt * 2.2 / s.r; // crawl along the surface
      const tx = s.x + Math.cos(h.a) * R, ty = s.y + Math.sin(h.a) * R, k = 1 - Math.exp(-dt * 5);
      c.x += (tx - c.x) * k; c.y += (ty - c.y) * k;
      if (c.thrust > 0 && Math.cos(c.want - h.a) > 0.92 && h.t > 0.5) { h.pull = (h.pull || 0) + dt; if (h.pull > 0.35 + ph.grip * 0.3) c.hold = null; } else h.pull = 0;
    } else {
      const o = h.cell; if (o.dead || !this.inside(o.x, o.y, 2)) { c.hold = null; return; }
      const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy) || 0.01, L = (ph.L + o.sp.ph.L) * 0.42 + 0.25;
      if (d > L) { const m = (d - L) * Math.min(1, dt * 4); c.x += dx / d * m * 0.5; c.y += dy / d * m * 0.5; o.x -= dx / d * m * 0.5; o.y -= dy / d * m * 0.5; o.slow = Math.max(o.slow, 0.2); }
      if (d > tetherLimit(c, o)) c.hold = null;
      if (c === this.player && o.sp !== c.sp && !this.conj[o.sp.id] && h.t > 4) { this.conj[o.sp.id] = 1; this.say('conj', o.x, o.y, { sp: o.sp }); }
    }
  }

  // Slow on approach so fast swimmers don't cross the whole patch between decisions.
  approach(c, o, stop) {
    const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy);
    c.want = Math.atan2(dy, dx);
    const speed = c.top || swimSpeed(c.sp.ph, { T: this.T(c.x, c.y), pH: this.pH(c.x, c.y) });
    c.thrust = Math.min(c.thrust, Math.max(0, d - stop) / (0.55 * speed));
    return d;
  }

  forage(c) {
    const ph = c.sp.ph;
    // Even after the last scrap dissolves, follow the patch for a few breaths.
    if (c.harvest && this.t < c.harvest.until) {
      const f = c.harvest.flake;
      this.approach(c, f, 0.8);
      if (c.hold?.flake) c.thrust = 0;
      return true;
    }
    c.harvest = null;
    let best, score = 0, slot;
    for (const f of this.flakes) {
      const d = Math.hypot(c.x - f.x, c.y - f.y);
      if (d > SEARCH || f.m < MIN_FLAKE) continue;
      const hunger = appetite(c, f.k);
      if (!hunger) continue;
      const k = ph.sec.findIndex(s => s.p.agent === flakeEnzyme[f.k]);
      if (k < 0) continue;
      const value = hunger * Math.min(f.m, 12) / (2 + d);
      if (value > score) { best = f; score = value; slot = k; }
    }
    if (!best) return false;
    if (c.hold && c.hold.flake !== best) this.release(c);
    this.approach(c, best, 0.7);
    if (ph.reach && !c.hold) this.attach(c, { flake: best });
    if (c.hold) c.thrust = 0;
    if (ph.reach ? !c.hold : flakeGap(c, best) > 1.4) return true;
    c.aim = c.want;
    if (best.dig > 0 || this.secrete(c, slot)) c.harvest = { flake: best, until: this.t + LINGER };
    return true;
  }

  hunt(c) {
    const ph = c.sp.ph;
    let prey, slot, score = 0;
    for (const o of this.near(c.x, c.y, 13)) {
      if (o.sp === c.sp || o.dead || o.hp <= 0) continue;
      const d = Math.hypot(o.x - c.x, o.y - c.y);
      for (const [k, sec] of ph.sec.entries()) {
        const bite = this.bite(sec.p.agent, o.sp.g);
        if (bite < 0.6 || c.st[AA] < this.price(sec).aa) continue;
        const value = bite * sec.power / ((2 + d) * (0.5 + o.hp / o.sp.ph.hpMax));
        if (value > score) { prey = o; slot = k; score = value; }
      }
    }
    if (!prey) return false;
    if (c.hold && c.hold.cell !== prey) this.release(c);
    const d = this.approach(c, prey, 0.8);
    if (ph.reach && !c.hold) this.attach(c, { cell: prey });
    if (c.hold || d < 4) {
      c.aim = c.want;
      this.secrete(c, slot);
    }
    return true;
  }

  think(c) {
    const ph = c.sp.ph;
    c.thrust = ph.F ? 0.75 * clamp((c.atp / ph.atpCap - GROWS) / GROWS) : 0.5;
    const rock = c.touch; c.touch = undefined;
    if (c.danger?.until > this.t) {
      this.release(c); c.harvest = null;
      c.want = Math.atan2(c.y - c.danger.y, c.x - c.danger.x);
      c.thrust = 1;
      if (c.shield <= 0) this.secrete(c, ph.sec.findIndex(s => s.p.agent === 'slime'));
      return;
    }
    if (rock && !c.hold && !c.harvest) {
      c.want = Math.atan2(c.y - rock.y, c.x - rock.x) + (Math.random() < 0.5 ? -1 : 1);
      return;
    }
    if (ph.sec.some(s => digestive.has(s.p.agent)) && this.forage(c)) return;
    if (c.sp.hunter && c.atp > ph.atpCap * 0.4 && this.hunt(c)) return;
    if (c.hold && !c.hold.solid) this.release(c);

    // Compare nearby water periodically. Between samples keep the course, or
    // tumble out of a flat patch. Only count substrates this cell can use.
    if (c.senseAt > this.t) { if (c.grazing) c.thrust = 0; return; }
    c.grazing = false;
    c.senseAt = this.t + 0.5;
    const quality = (x, y) => {
      const T = this.T(x, y);
      let v = 2.6 * comfort(ph, T, this.pH(x, y));
      if (ph.enz.some(e => e.p.source === 'light' && payment(e.p, T) === 'light')) v += 1.6 * this.light(x, y);
      for (const i of ph.use) {
        const q = this.conc(i, x, y);
        v += 1.5 * (1 - c.st[i] / ph.caps[i]) * q / (q + 0.18);
      }
      return v;
    };
    const here = quality(c.x, c.y);
    let best = -Infinity, heading;
    for (let j = 0; j < 4; j++) {
      const a = c.dir + j * Math.PI / 2, x = c.x + 3 * Math.cos(a), y = c.y + 3 * Math.sin(a);
      if (!this.inside(x, y)) continue;
      const v = quality(x, y);
      if (v > best) { best = v; heading = a; }
    }
    if (best > here + 0.025) {
      this.release(c); c.want = heading;
    } else if (best < here - 0.025) {
      c.grazing = true; c.thrust = 0;
      if (ph.reach && !c.hold && this.attach(c) !== 'solid') this.release(c);
    } else if (Math.random() < 0.3) {
      this.release(c); c.want = c.dir + (Math.random() - 0.5) * 3.8;
    }
  }
  bite(agent, g) {
    if (agent === 'bacteriocin') return 1.25 * 32 / (32 + g.wall.nm);
    if (!offensive(agent)) return 0;
    return wallOf(g.wall).by === agent ? 1.35 : 0.1; // a bare membrane has nothing for them to cut
  }

  buildHash() {
    const all = this.all ??= []; all.length = 0; for (const c of this.cells) all.push(c); if (this.player && !this.player.dead) all.push(this.player);
    this.head.fill(-1); this.longest = 0; if (this.link.length < all.length) this.link = new Int32Array(all.length * 2);
    for (let i = 0; i < all.length; i++) { const c = all[i], k = clamp((c.y - this.oy) >> 3, 0, HY - 1) * HX + clamp((c.x - this.ox) >> 3, 0, HX - 1); c.ix = i; this.longest = Math.max(this.longest, reachOf(c)); this.link[i] = this.head[k]; this.head[k] = i; }
    return all;
  }
  near(x, y, r) {
    // Input and docking can precede the first tick in a new window.
    const all = this.all ?? this.buildHash();
    const out = this.found, X = x - this.ox, Y = y - this.oy, x0 = clamp((X - r - 1) >> 3, 0, HX - 1), x1 = clamp((X + r + 1) >> 3, 0, HX - 1), y0 = clamp((Y - r - 1) >> 3, 0, HY - 1), y1 = clamp((Y + r + 1) >> 3, 0, HY - 1); out.length = 0;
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
      if (!AGENTS[p.agent].debrisOnly) for (const c of this.near(p.x, p.y, p.r + this.longest)) {
        if (c.sp === p.sp || c.dead) continue;
        const d = lineDist(c, p.x, p.y) - c.sp.ph.sh.r * 0.7; if (d > p.r) continue;
        if (p.agent === 'slime') c.slow = Math.max(c.slow, 0.5);
        else this.strike(c, p.c, p.agent, dose * dt, p.x, p.y);
      }
      if (p.t >= p.life) continue;
      for (const f of this.flakes) {
        if (flakeEnzyme[f.k] !== p.agent || f.m <= 0 || Math.hypot(f.x - p.x, f.y - p.y) > p.r + 1) continue;
        this.dissolve(f, f.m);
      }
    }
    this.puffs = this.puffs.filter(p => p.t < p.life);
  }

  divide(c) {
    if (!c.canDivide) return null;
    const sp = c.sp, a = c.dir, L = sp.ph.L * 0.55;
    const d = newCell(sp, c.x - Math.cos(a) * L, c.y - Math.sin(a) * L); d.dir = a + Math.PI; d.want = d.dir;
    c.x += Math.cos(a) * L; c.y += Math.sin(a) * L;
    for (let i = 0; i < NF; i++) { c.st[i] *= 0.5; d.st[i] = c.st[i]; }
    c.atp *= 0.5; d.atp = c.atp; d.hp = c.hp; unlaid(c);
    if (c.load) { const q = c.load; for (const k of ['n', 'nuc']) q[k] *= 0.5; d.load = { ...q }; }
    this.say('split', c.x, c.y);
    return d;
  }

  step(dt) {
    // The first animation frame on resume can have no elapsed time. A
    // zero-length physiology step would divide every resource rate by zero.
    if (dt === 0) return;
    this.t += dt; this.fieldT += dt; const eye = this.player || this.eye; if (eye) this.focus(eye.x, eye.y);
    this.stepFields(dt); if (this.fieldT > 0.2) { this.upwell(this.fieldT); this.restRows(); this.fieldT = 0; }
    // The title is a local aquarium. It has no geological history to run.
    if (!this.preview) {
      const before = this.planet.t, opening = this.planet.firstInterval;
      this.planet.step(dt / SWIM_SECONDS_PER_TICK, 1, this.sampleTransfers);
      if (opening && !this.planet.firstInterval) this.completeOpening();
      if (this.remains && this.planet.t > before) this.recycle((this.planet.t - before) * SWIM_SECONDS_PER_TICK);
      this.slow = (this.slow || 0) + dt;
      if (!this.planet.pendingStep && (this.slow > 0.1 || this.planet.settling)) {
        this.slow = 0;
        this.planet.work(3);
      }
    }
    // Far from whoever is being watched, cells take every third step, three times as long
    const turn = this.tick = (this.tick + 1) % 3, now = dt;
    const all = this.buildHash();
    for (const c of all) { c.lag = (c.lag || 0) + now; c.rest = !!eye && c !== eye && c.ix % 3 !== turn && ((c.x - eye.x) ** 2 > 3025 || Math.abs(c.y - eye.y) > 40) && !c.hold && c !== this.prey; }
    this.collide(all);
    const kids = [];
    for (const c of this.cells) {
      if (c.dead || c.rest) continue;
      if (c.hp <= 0) { this.lyse(c); continue; }
      const dt = Math.min(c.lag, 0.12); c.lag = 0; c.tick += dt;
      if (c.tick > 0.2) {
        const l = this.lifeOf(c), did = this.record(l, c.sp), min = c.tick / 60, had = laid(c);
        live(c, this.envAt(c.x, c.y, c), c.tick, { work: swimWork(c, c.tick) });
        did.t += min; did.up += (laid(c) - had) / c.sp.ph.cost.all;
        this.think(c); c.tick = 0;
        const daughter = this.divide(c);
        if (daughter) { kids.push(daughter); c.sp.born = (c.sp.born || 0) + 1; }
      }
      this.moveCell(c, dt);
      if (c.hp <= 0 && !c.dead) this.lyse(c);
    }
    if (kids.length) this.cells.push(...kids);
    this.cells = this.cells.filter(c => !c.dead); this.trade(); this.cull();
    this.stepPuffs(dt); stepViruses(this, dt);
    for (const f of this.flakes) {
      if (f.m <= 0) continue;
      if (f.dig > 0) f.dig = Math.max(0, f.dig - dt);
      this.jiggle(f, dt);
      const [u, v] = this.flow(f.x, f.y);
      f.x += (u * 0.7 + f.bx) * dt;
      const sink = f.snow ? settling(this.silt(f.x, f.y)) : 0.32;
      f.y += (v * 0.7 + sink + f.by) * dt;
      f.a += f.br * dt;
      for (const s of this.solidsNear(f.x, f.y)) { const dx = f.x - s.x, dy = f.y - s.y, d = Math.hypot(dx, dy) || 0.01; if (d < s.r) { f.x = s.x + dx / d * s.r; f.y = s.y + dy / d * s.r; } }
    }
    this.flakes = this.flakes.filter(f => f.m > 0 && this.inside(f.x, f.y, 2));
    for (const e of this.fx) e.t += dt; this.fx = this.fx.filter(e => e.t < 3);
    const p = this.player;
    if (p && !p.dead && p.hp <= 0) this.lyse(p);
    if (p && !p.dead) {
      const env = this.envAt(p.x, p.y, p);
      live(p, env, dt, { work: swimWork(p, dt), trace: true });
      this.moveCell(p, dt);
      this.digest(p, dt);
      if (p.hp <= 0) this.lyse(p);
    }
  }
}
export { dress };
