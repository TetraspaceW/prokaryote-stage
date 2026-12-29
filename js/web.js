// The web of hexagonal tiles that complexes are discovered on. It has no edge: a tile is worked out from the seed when it is first looked at.
import { Rng, clamp, hashStr } from './util.js';
import { RX } from './chem.js';
import { BIOMES, findable } from './biomes.js';
import { grown } from './cell.js';
import { makePart, waters, rxOf } from './parts.js';

export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const hexDist = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
export const kid = (q, r) => q + ',' + r;
const SPOTS = [[0, 0], ...DIRS, [2, -1], [-2, 1], [1, 1]]; // where the starting organism's own complexes go
const PATCH = 4.4; // how far apart patches of one kind are
const SHARE = { enzyme: 0.42, movement: 0.13, secretion: 0.14, attachment: 0.12, micro: 0.11, plasmid: 0.08, antenna: 0.07 }, KINDS = Object.keys(SHARE);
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
  constructor(seed, start) {
    this.seed = seed; this.memo = new Map(); this.patches = new Map(); this.done = false; // done: phagocytosis has been unlocked, so no more of it turns up
    this.steps = new Map([['0,0', { x: start.parts[0].T / HEAT, y: start.parts[0].pH / ACID, vx: 0, vy: 0 }]]);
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
    if (!best.lead) { const r = Math.round(best.y * PATCH / 1.5), q = Math.round(best.x * PATCH / Math.sqrt(3) - r / 2); best.lead = makePart(best.type, this.climate(q, r), best.g); }
    return best;
  }
  // Temperature and pH drift: each tile takes after the ones it grows out from, plus a small step that tends to carry on the way they were going
  step(q, r) {
    const id = kid(q, r); let s = this.steps.get(id); if (s) return s;
    const ring = hexDist(q, r), g = Rng(hashStr(this.seed + '/step/' + id)), from = DIRS.map(([a, b]) => [q + a, r + b]).filter(n => hexDist(...n) < ring).map(n => this.step(...n)), mean = k => from.reduce((t, f) => t + f[k], 0) / from.length;
    const x = mean('x'), y = mean('y'), [X, Y] = livable(x + mean('vx') * KEEP + g.norm() * STEP, y + mean('vy') * KEEP + g.norm() * STEP); s = { x: X, y: Y, vx: X - x, vy: Y - y };
    this.steps.set(id, s); return s;
  }
  climate(q, r) { const s = this.step(q, r), T = s.x * HEAT, pH = s.y * ACID; return { ring: hexDist(q, r), T, pH, water: waters(T, pH) }; }
  tile(id) {
    let t = this.memo.get(id);
    if (!t) {
      const [q, r] = id.split(',').map(Number), ring = hexDist(q, r), g = Rng(hashStr(this.seed + '/' + id)), o = this.climate(q, r), p = this.patch(q, r), type = g() < 0.2 ? g.weighted(KINDS, t => SHARE[t]) : p.type;
      if (type === p.type) { o.kin = p.lead; if (type === 'enzyme') o.near = [RX[p.lead.rx]]; }
      t = { q, r, ring, part: { ...makePart(type, o, g), id } };
      if (g() < phagoOdds(ring)) t.goal = { id, type: 'phago', name: 'Phagocytosis', size: 4, seed: 1, T: Math.round(o.T), Tw: 20, pH: 7, pHw: 2, cx: 8 };
      this.memo.set(id, t);
    }
    return t.goal && (!this.done || this.unlocked[id]) ? { ...t, part: t.goal } : t;
  }
}

// What a cell that stays at home could use. An enzyme needs all it works on to be there to find, or made by the first complexes: there to
// find in the water the game starts with, the Archean's, unless the lineage begins after the planet changed
function usable(start) {
  const home = BIOMES.find(b => b.id === start.biome), have = new Set(findable(home, start.era !== 'oxic' ? home.start : home.c)); for (const p of start.parts) if (p.type === 'enzyme') for (const [i] of rxOf(p).prL) have.add(i);
  return p => grown(p, home) > 0.5 && (p.type !== 'enzyme' || rxOf(p).reL.every(([i]) => have.has(i)));
}
export function makeWeb(seedStr, start, selectedSeed) {
  // A startup worker may already have done the search. All tiles are
  // generated from the winning seed, independently of memoization.
  if (selectedSeed != null) return new Web(selectedSeed, start);
  // Reroll until the neighbourhood of the start offers some of everything; keeps every world winnable.
  const near = [], fits = usable(start), pays = r => r.atp / r.norm; let best = null, bestScore = -1;
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) if (hexDist(q, r) <= 3) near.push(kid(q, r));
  const well = Math.min(2.5, Math.max(...start.parts.filter(p => p.type === 'enzyme').map(p => pays(rxOf(p)))) - 1e-9); // ATP that counts as a living: where there is little to be had, as much as the cell starts with
  for (let i = 0; i < 60; i++) {
    const seed = hashStr(seedStr + '/' + i), w = new Web(seed, start);
    const close = near.filter(id => !w.unlocked[id]).map(id => w.tile(id).part).filter(fits);
    const n = t => close.filter(p => p.type === t).length;
    const power = close.filter(p => p.type === 'enzyme' && pays(rxOf(p)) > well).length;
    let s = 0;
    for (const t of ['movement', 'secretion', 'attachment', 'micro', 'plasmid']) s += Math.min(1, n(t));
    s += Math.min(3, power) / 3 + Math.min(6, n('enzyme')) / 6;
    // Variety contributes at most one point. Skip the much wider search
    // when even perfect biome coverage cannot beat the current web.
    if (s + 1 <= bestScore) continue;
    s += w.variety(10);
    if (s > bestScore) { best = w; bestScore = s; }
    if (s >= 7.99) break;
  }
  return best;
}

export const neighbours = (web, id) => { const [q, r] = id.split(',').map(Number); return DIRS.map(d => web.tile(kid(q + d[0], r + d[1]))); };
export const openNeighbours = (web, id) => { const [q, r] = id.split(',').map(Number); return DIRS.filter(d => web.unlocked[kid(q + d[0], r + d[1])]).length; };

// Costs climb with distance and with every neighbour already unlocked, so reaching out beats filling in.
export function unlockCost(web, id) {
  // Reject invalid, distant or duplicate coordinates before generating a tile.
  if (typeof id !== 'string' || web.unlocked[id]) return Infinity;
  const [q, r] = id.split(',').map(Number);
  if (!Number.isSafeInteger(q) || !Number.isSafeInteger(r) || kid(q, r) !== id) return Infinity;
  const n = openNeighbours(web, id);
  if (!n) return Infinity;
  const t = web.tile(id);
  const base = t.part.type === 'phago' ? 240 : 28 + t.ring * 9;
  return Math.round(base * (1 + 0.35 * (n - 1)));
}
