// The web of hexagonal tiles that complexes are discovered on. It has no edge: a tile is worked out from the seed when it is first looked at.
import { Rng, TAU, clamp, hashStr, angDiff, smooth } from './util.js';
import { RX } from './chem.js';
import { BIOMES, richIn, findable, levels } from './biomes.js';
import { fit, works } from './cell.js';
import { makePart, waters, rxOf } from './parts.js';

export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const hexDist = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
export const kid = (q, r) => q + ',' + r;
const SPOTS = [[0, 0], ...DIRS, [2, -1], [-2, 1], [1, 1]]; // where the starting organism's own complexes go
const PATCH = 4.4; // how far apart patches of one kind are
const SHARE = { enzyme: 0.42, movement: 0.13, secretion: 0.14, attachment: 0.12, micro: 0.11, plasmid: 0.08 }, KINDS = Object.keys(SHARE);
const HEAT = 15, ACID = 1.6; // °C and pH that matter about equally to a complex: one unit of difference between waters
const KEEP = 0.85, STEP = 0.17; // how much of its neighbours' direction the drift keeps, and the size of its random steps, in those units
const LIMIT = f => [Math.min(...BIOMES.map(f)), Math.max(...BIOMES.map(f))], [T0, T1] = LIMIT(b => b.T), [P0, P1] = LIMIT(b => b.pH);
// Water a complex could be made for: at most ROOM units from some biome, or from the way between two biomes that are not too different
const ROOM = 0.45, WAYS = BIOMES.flatMap((a, i) => BIOMES.slice(i + 1).map(b => [a.T / HEAT, a.pH / ACID, (b.T - a.T) / HEAT, (b.pH - a.pH) / ACID])).filter(([, , x, y]) => Math.hypot(x, y) < 2.45);
function livable(x, y) {
  let bd = 1e9, X = x, Y = y;
  for (const [ax, ay, dx, dy] of WAYS) { const k = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)), px = ax + dx * k, py = ay + dy * k, d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; X = px; Y = py; } }
  const k = Math.min(1, ROOM / (bd || 1)); return [clamp(X + (x - X) * k, T0 / HEAT, T1 / HEAT), clamp(Y + (y - Y) * k, P0 / ACID, P1 / ACID)];
}
const phagoOdds = ring => Math.min(0.1, 0.002 * Math.max(0, ring - 3) ** 2);

class Web {
  constructor(seed, start, rules) {
    this.endless = true; this.rules = rules; this.seed = seed; this.start = start; this.memo = new Map(); this.patches = new Map(); this.done = false; // done: phagocytosis has been unlocked, so no more of it turns up
    this.T = start.parts[0].T; this.pH = start.parts[0].pH; const rng = Rng(seed);
    if (rules < 5) this.wedges(rng);
    else if (rules > 5) this.steps = new Map([['0,0', { x: this.T / HEAT, y: this.pH / ACID, vx: 0, vy: 0 }]]);
    else { const field = () => Array.from({ length: 14 }, () => { const a = rng() * TAU, k = TAU / rng.range(9, 26); return [Math.cos(a) * k, Math.sin(a) * k, rng() * TAU]; }); this.heat = field(); this.acid = field(); }
    this.unlocked = {}; start.parts.forEach((p, i) => { const [q, r] = SPOTS[i], id = kid(q, r); this.memo.set(id, { q, r, ring: hexDist(q, r), part: { ...p, id } }); this.unlocked[id] = 1; });
  }
  variety(R) { // the share of biomes whose water the drift comes to within so many rings
    const left = new Set(BIOMES);
    for (let q = -R; q <= R; q++) for (let r = Math.max(-R, -q - R); r <= Math.min(R, R - q); r++) { const s = this.step(q, r); for (const b of left) if (Math.hypot(s.x - b.T / HEAT, s.y - b.pH / ACID) < 0.7) left.delete(b); }
    return 1 - left.size / BIOMES.length;
  }
  // Neighbouring tiles fall into patches of one kind, whose first member the others take after
  patch(q, r) {
    const x = Math.sqrt(3) * (q + r / 2) / PATCH, y = 1.5 * r / PATCH; let best = null, bd = 1e9;
    for (let i = Math.floor(x) - 1; i <= Math.floor(x) + 1; i++) for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
      const k = kid(i, j); let p = this.patches.get(k);
      if (!p) { const g = Rng(hashStr(this.seed + '/patch/' + k)); p = { x: i + 0.1 + g() * 0.8, y: j + 0.1 + g() * 0.8, g, type: g.weighted(KINDS, t => SHARE[t]) }; this.patches.set(k, p); }
      const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; }
    }
    if (!best.lead) { const r = Math.round(best.y * PATCH / 1.5), q = Math.round(best.x * PATCH / Math.sqrt(3) - r / 2); best.lead = makePart(best.type, this.climate(q, r, best.g), best.g); }
    return best;
  }
  // Temperature and pH drift: each tile takes after the ones it grows out from, plus a small step that tends to carry on the way they were going
  step(q, r) {
    const id = kid(q, r); let s = this.steps.get(id); if (s) return s;
    const ring = hexDist(q, r), g = Rng(hashStr(this.seed + '/step/' + id)), from = DIRS.map(([a, b]) => [q + a, r + b]).filter(n => hexDist(...n) < ring).map(n => this.step(...n)), mean = k => from.reduce((t, f) => t + f[k], 0) / from.length;
    const x = mean('x'), y = mean('y'), [X, Y] = livable(x + mean('vx') * KEEP + g.norm() * STEP, y + mean('vy') * KEEP + g.norm() * STEP); s = { x: X, y: Y, vx: X - x, vy: Y - y };
    this.steps.set(id, s); return s;
  }
  climate(q, r, g) {
    const ring = hexDist(q, r); let T, pH;
    if (this.steps) { const s = this.step(q, r); T = s.x * HEAT; pH = s.y * ACID; } else if (this.ways) { const w = this.way(q, r), at = !w.home && g() < smooth(1, 5, ring) ? w.b : this; T = at.T + g.norm() * 4.5; pH = at.pH + g.norm() * 0.35; } else {
      const x = Math.sqrt(3) * (q + r / 2), y = 1.5 * r, far = Math.sqrt(Math.min(ring, 14)), drift = f => f.reduce((s, [a, b, c]) => s + Math.cos(a * x + b * y + c), 0) * Math.sqrt(2 / f.length) * far;
      T = this.T + drift(this.heat) * 7; pH = this.pH + drift(this.acid) * 0.7;
      const gap = b => Math.hypot((T - b.T) / HEAT, (pH - b.pH) / ACID), b = BIOMES.reduce((m, b) => (gap(b) < gap(m) ? b : m)), k = Math.min(1, 0.6 / (gap(b) || 1));
      T = clamp(b.T + (T - b.T) * k + g.norm() * 3, T0, T1); pH = clamp(b.pH + (pH - b.pH) * k + g.norm() * 0.25, P0, P1);
    }
    return { ring, T, pH, water: waters(T, pH), rules: this.rules };
  }
  tile(id) {
    let t = this.memo.get(id);
    if (!t) {
      const [q, r] = id.split(',').map(Number), ring = hexDist(q, r), g = Rng(hashStr(this.seed + '/' + id)), o = this.climate(q, r, g), p = this.patch(q, r), type = g() < 0.2 ? g.weighted(KINDS, t => SHARE[t]) : p.type;
      if (type === p.type) { o.kin = p.lead; if (type === 'enzyme') o.near = [RX[p.lead.rx]]; }
      t = { q, r, ring, part: { ...makePart(type, o, g), id } };
      if (g() < phagoOdds(ring)) t.goal = { id, type: 'phago', name: 'Phagocytosis', size: 4, seed: 1, T: Math.round(o.T), Tw: 20, pH: 7, pHw: 2, cx: 8 };
      this.memo.set(id, t);
    }
    return t.goal && (!this.done || this.unlocked[id]) ? { ...t, part: t.goal } : t;
  }
  // Rules 4: each direction led to one biome
  wedges(rng) {
    const { T, pH, start } = this; this.wob = [rng() * TAU, rng() * TAU];
    const HOME = 0.32; // the share of all directions that keeps the home climate
    // Each direction leads to the water of one biome, similar ones side by side. The emptiest direction, and biomes that are much like home, stay as home is.
    const l = BIOMES.filter(b => Math.exp(-0.5 * (((b.T - T) / 15) ** 2 + ((b.pH - pH) / 1.6) ** 2)) < 0.7).map(b => ({ b, a: Math.atan2((b.pH - pH) / 1.6, (b.T - T) / 15) })).sort((p, q) => p.a - q.a);
    let first = 0, gap = -1; l.forEach((w, i) => { const g = (w.a - l[(i + l.length - 1) % l.length].a + TAU) % TAU; if (g > gap) { gap = g; first = i; } });
    const turn = rng() * TAU, side = rng() < 0.5 ? -1 : 1, each = TAU * (1 - HOME) / l.length;
    this.ways = [{ b: BIOMES.find(b => b.id === start.biome), a: turn, half: TAU * HOME / 2, home: true }]
      .concat(l.map((_, i) => ({ b: l[(first + i) % l.length].b, a: turn + side * (TAU * HOME / 2 + each * (i + 0.5)), half: each / 2 })));
  }
  way(q, r) { // which way a tile lies, with borders that wander
    const ring = hexDist(q, r), a = Math.atan2(1.5 * r, Math.sqrt(3) * (q + r / 2)) + 0.1 * Math.sin(ring * 0.9 + this.wob[0]) + 0.07 * Math.sin(ring * 0.37 + this.wob[1]);
    return this.ways.find(w => Math.abs(angDiff(w.a, a)) <= w.half) || this.ways[0];
  }
}

// What a cell that stays at home could use. An enzyme needs all it works on to be there to find, or made by the first complexes
function usable(start, rules) {
  const { T, pH } = start.parts[0]; if (rules < 7) return p => rules < 4 || fit(p, T, pH) > 0.5;
  const home = BIOMES.find(b => b.id === start.biome), have = new Set(rules < 9 ? richIn(home, levels(home, rules)) : findable(home)); for (const p of start.parts) if (p.type === 'enzyme') for (const [i] of rxOf(p).prL) have.add(i);
  const fed = r => (rules < 9 ? r.reL.some(([i]) => have.has(i)) : r.reL.every(([i]) => have.has(i))); // before 9, one of them was enough
  return p => works(p, home) > 0.5 && (p.type !== 'enzyme' || fed(rxOf(p)));
}
export function makeWeb(seedStr, start, rules) {
  // Reroll until the neighbourhood of the start offers some of everything; keeps every world winnable.
  const past = rules < 2, near = [], fits = usable(start, rules), pays = r => r.atp / (past ? r.past : r).norm; let best = null, bestScore = -1;
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) if (hexDist(q, r) <= 3) near.push(kid(q, r));
  const well = rules < 9 ? 2.5 : Math.min(2.5, Math.max(...start.parts.filter(p => p.type === 'enzyme').map(p => pays(rxOf(p)))) - 1e-9); // ATP that counts as a living: where there is little to be had, as much as the cell starts with
  for (let i = 0; i < 60; i++) {
    const seed = hashStr(seedStr + '/' + i), w = rules > 3 ? new Web(seed, start, rules) : tryWeb(seed, start, rules);
    const close = near.filter(id => !w.unlocked[id]).map(id => w.tile(id).part).filter(fits);
    const n = t => close.filter(p => p.type === t).length;
    const power = close.filter(p => p.type === 'enzyme' && pays(rxOf(p)) > well).length;
    let s = 0;
    for (const t of ['movement', 'secretion', 'attachment', 'micro', 'plasmid']) s += Math.min(1, n(t));
    s += Math.min(3, power) / 3 + Math.min(6, n('enzyme')) / 6;
    if (rules > 5) s += w.variety(10);
    if (s > bestScore) { best = w; bestScore = s; }
    if (s >= (rules > 5 ? 7.99 : 6.99)) break;
  }
  return best;
}

export const neighbours = (web, id) => { const [q, r] = id.split(',').map(Number); return DIRS.map(d => web.tile(kid(q + d[0], r + d[1]))).filter(Boolean); };
export const openNeighbours = (web, id) => { const [q, r] = id.split(',').map(Number); return DIRS.filter(d => web.unlocked[kid(q + d[0], r + d[1])]).length; };

// Costs climb with distance and with every neighbour already unlocked, so reaching out beats filling in.
export function unlockCost(web, id) {
  const t = web.tile(id), n = openNeighbours(web, id);
  if (!n || web.unlocked[id]) return Infinity;
  const base = t.part.type === 'phago' ? 240 : 28 + t.ring * 9;
  return Math.round(base * (1 + 0.35 * (n - 1)));
}

// ---- The finite webs of older saves (rules 1 to 3), with phagocytosis in one place 7 rings out ----
const WEB_R = 8;
const EXT = { movement: 1, secretion: 1, attachment: 1 };
const BASE = { enzyme: 1, movement: 0.3, secretion: 0.34, attachment: 0.28, micro: 0.36, plasmid: 0.2 };

function rollType(rng, near) {
  return rng.weighted(Object.keys(BASE), t => {
    let w = BASE[t];
    for (const n of near) { if (n === t) w += 3; else if (EXT[n] && EXT[t]) w += 0.85; }
    return w;
  });
}

function tryWeb(seed, start, rules) {
  const rng = Rng(seed), tiles = {}, past = rules < 2;
  const put = (q, r, part) => { tiles[kid(q, r)] = { q, r, ring: hexDist(q, r), part }; };
  // The starting organism's own complexes are the heart of the web.
  const spots = SPOTS;
  start.parts.forEach((p, i) => put(spots[i][0], spots[i][1], { ...p, id: kid(...spots[i]) }));
  const ga = rng.int(0, 5), gs = rng.int(1, 6), D = DIRS[ga], D2 = DIRS[(ga + 2) % 6];
  const goal = [D[0] * 7 + D2[0] * gs, D[1] * 7 + D2[1] * gs];
  // One way across the web likes heat, the other cold; acid and alkali lie across that. So a lineage can head for a climate.
  const hot = rules > 2 ? rng() * TAU : null, alk = hot + (hot !== null && rng() < 0.5 ? -1 : 1) * TAU / 4;
  const along = (q, r, a) => (Math.sqrt(3) * (q + r / 2) * Math.cos(a) + 1.5 * r * Math.sin(a)) / 1.65; // in rings
  const order = [];
  for (let q = -WEB_R; q <= WEB_R; q++) for (let r = -WEB_R; r <= WEB_R; r++) if (hexDist(q, r) <= WEB_R) order.push([q, r, hexDist(q, r) + rng() * 0.9]);
  order.sort((a, b) => a[2] - b[2]);
  for (const [q, r] of order) {
    const k = kid(q, r);
    if (tiles[k]) continue;
    const ring = hexDist(q, r);
    const near = DIRS.map(d => tiles[kid(q + d[0], r + d[1])]).filter(t => t && t.part.type !== 'phago');
    const avg = f => (near.length ? near.reduce((s, t) => s + f(t.part), 0) / near.length : f(start.parts[0]));
    if (q === goal[0] && r === goal[1]) {
      put(q, r, { id: k, type: 'phago', name: 'Phagocytosis', size: 4, seed: 1, T: Math.round(avg(p => p.T)), Tw: 20, pH: 7, pHw: 2, cx: 8 });
      continue;
    }
    const type = rollType(rng, near.map(t => t.part.type));
    const same = near.filter(t => t.part.type === type).map(t => t.part);
    const o = { past, ring, T: avg(p => p.T) + rng.norm() * 6.5, pH: avg(p => p.pH) + rng.norm() * 0.55, kin: same[0] };
    if (hot !== null) { o.T = start.parts[0].T + 7 * along(q, r, hot) + rng.norm() * 4.5; o.pH = start.parts[0].pH + 0.6 * along(q, r, alk) + rng.norm() * 0.35; o.water = waters(o.T, o.pH); }
    if (type === 'enzyme') o.near = same.map(p => RX[p.rx]);
    put(q, r, { ...makePart(type, o, rng), id: k });
  }
  return { tiles, tile: id => tiles[id], goal: kid(...goal), seed, hot, alk, unlocked: Object.fromEntries(start.parts.map((_, i) => [kid(...spots[i]), 1])) };
}
