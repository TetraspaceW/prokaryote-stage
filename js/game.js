// Campaign state: generations, mutation points, the editor's transactions, saving.
import { World, biota } from './world.js';
import { STARTS, WALLS, WALL_MAX, WALL_MIN, BARE_WALL, isBare, TYPES, placeCost, enzymeName } from './parts.js';
import { makeWeb, unlockCost } from './web.js';
import { express, newCell, comfort, nucleoidMin, AA, GLC, SPARE_MAX, BUILD, NUC, laid, unlaid } from './cell.js';
import { dress, setNextId, cloneG } from './species.js';
import { IX, NF } from './chem.js';
import { infects } from './virus.js';

export const MP_GEN = 100, WALL_OPENS = 6, WALL_SWITCH = 40, CONJ_MP = 20, REMOVE_COST = 3;
export const FIRST_WALL = 'peptidoglycan'; // the wall a bare membrane can grow before the wall is open
const COMPANY = 2; // relatives the first cell begins beside
// Older saves have no inventory entry for compounds added later.
const loaded = m => m && Float64Array.from({ length: NF }, (_, i) => m[i] ?? 0);
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // how far wild species have got after this many generations

export class Game {
  constructor(o) {
    const start = STARTS.find(x => x.id === o.start) || STARTS[0];
    // Starter parts occupy the first tiles in the web. Keep the original
    // tile layout when a saved lineage predates an extra starter enzyme.
    const s = o.startTiles < start.parts.length ? { ...start, parts: start.parts.slice(0, o.startTiles),
      put: start.put.filter(([i]) => i < o.startTiles) } : start;
    this.start = s; this.seed = o.seed; this.name = o.name; this.gen = 1; this.mp = s.mp; this.won = false;
    this.web = makeWeb(o.seed + s.id, s, o.webSeed); this.startTiles = Object.keys(this.web.unlocked).length;
    this.spent = 0; this.deaths = 0; this.kills = 0; this.time = 0; this.history = []; this.undoStack = []; this.phase = 'swim'; this.told = {}; this.been = new Set(); // keys of the regions the cell has been in, which stay on the map
    const ids = Object.keys(this.web.unlocked);
    this.g = { items: s.put.map(([i, f]) => (TYPES[s.parts[i].type].cat === 'internal' ? { p: this.web.tile(ids[i]).part, x: 0.25, y: 0.1 } : { p: this.web.tile(ids[i]).part, s: f })), wall: { ...s.wall }, extra: 0 };
    this.world = new World(o.seed + s.id, s.biome, o.at?.[0], o.at?.[1], o.bare ? o.era : s.era, !o.bare);
    // Compare map changes against the initialized water, including the
    // starting atmosphere and the conversion from patch units.
    this.initialWater = Object.fromEntries(Object.entries(this.world.land.chem).map(([k, c]) => [k, c.slice()]));
    // The player's kind lives all over the biome it began in, of which what the window shows is a sample (World.settle, furnish,
    // trade): to begin with, as many to a window full of it as the first cell and the relatives beside it (spawn)
    const home = this.world.land.site(0, 0);
    this.sp = { id: 0, kin: true, name: o.name, hue: s.hue, g: this.g, ph: express(this.g), nerve: 0, home: { x: home.x, y: home.y, T: s.parts[0].T, pH: s.parts[0].pH, k: home.b.id }, pop: 1 + COMPANY, born: 0, deaths: 0, kills: 0 };
    this.world.species.push(this.sp);
    if (!o.bare) { this.world.populate(0, undefined, false, o.founders); this.spawn(this.startSpot(), true); }
  }
  startSpot() {
    const w = this.world, { x, y } = w.land.site(0, 0); w.focus(x, y);
    const v = w.vents.filter(v => w.inside(v.x, v.y, -20)).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]; // beside a chimney, where there are any
    return v ? [v.x + 9, v.y - 7] : [x, y];
  }
  // Prefer open, comfortable water clear of a matching burst at the birth site.
  settle([x, y]) {
    const w = this.world, range = 40;
    w.focus(x, y);
    const nearby = w.virions.filter(v => !v.c && infects(v.s.p, this.sp.g));
    let best = [x, y], bs = -Infinity;
    for (let r = 0; r < range; r += 4) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos(a * 0.524) * r, py = y + Math.sin(a * 0.524) * r;
      if (w.solids.some(s => Math.hypot(s.x - px, s.y - py) < s.r + 2.5)) continue;
      // Travel the full search radius to avoid a burst in equally suitable water.
      const exposed = nearby.some(q => Math.hypot(q.x - px, q.y - py) < this.sp.ph.L);
      const distance = r + (exposed ? range : 0);
      const score = Math.min(0.8, comfort(this.sp.ph, w.T(px, py), w.pH(px, py))) * 3 - distance * 0.02;
      if (score > bs) { bs = score; best = [px, py]; }
    }
    return best;
  }
  spawn(at, fresh) {
    const w = this.world, [x, y] = this.settle(at), c = newCell(this.sp, x, y);
    w.player = c; c.dir = c.want = 0; c.thrust = 0;
    if (fresh) { // something to eat within sight
      w.pour({ i: GLC, x: x + 9, y: y - 3, r: 6 }, 90); w.pour({ i: AA, x: x - 6, y: y + 6, r: 6 }, 90); w.pour({ i: NUC, x: x + 3, y: y + 9, r: 5 }, 20);
      for (const o of w.cells) if (Math.hypot(o.x - x, o.y - y) < 12) { const p = w.spotFor(o.sp, true); if (p) { o.x = p[0]; o.y = p[1]; } }
      if (c.sp.ph.M[IX.no3]) c.st[IX.no3] = c.sp.ph.caps[IX.no3] * 0.8;
      const near = this.kin.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y)); // its relatives in sight, the nearest beside it
      for (let k = 0; k < COMPANY; k++) { const q = near[k] || newCell(this.sp, 0, 0); q.x = x - 4 + k * 9; q.y = y - 4 + k * 7; if (!near[k]) w.cells.push(q); }
    }
    return c;
  }
  visit() { const p = this.world.player; if (p && !p.dead) this.been.add(this.world.land.regionAt(p.x, p.y).key); }
  get ring() { return Math.max(0, ...Object.keys(this.web.unlocked).map(k => this.web.tile(k).ring)); }
  get unlockedCount() { return Object.keys(this.web.unlocked).length - this.startTiles; }
  get wallOpen() { return this.unlockedCount >= WALL_OPENS; }
  // Losing the wall, or growing the first one, can be done from the start; the other walls once the wall is open
  canWall(t) { return t === 'bare' || t === FIRST_WALL || (this.wallOpen && !!WALLS[t]); }
  get kin() { return this.world.cells.filter(c => c.sp === this.sp && !c.dead); } // in sight: the rest are its population (sp.pop)

  // A cell already taken over (or with a virus already docking) can burst
  // before the player has a chance to act. Leave those sisters in the water.
  successor() {
    const w = this.world, p = w.player;
    const docking = new Set();
    for (const v of w.virions) if (v.c?.sp === this.sp && infects(v.s.p, this.sp.g)) docking.add(v.c);
    const distance = c => Math.hypot(c.x - p.x, c.y - p.y);
    return this.kin.filter(c => c.hp > 0 && !c.load && !docking.has(c))
      .sort((a, b) => distance(a) - distance(b))[0];
  }

  rebirth() {
    const w = this.world, k = this.successor();
    this.deaths++;
    if (k) { w.cells = w.cells.filter(c => c !== k); k.hp = Math.max(k.hp, k.sp.ph.hpMax * 0.7); k.atp = Math.max(k.atp, k.sp.ph.atpCap * 0.5); k.thrust = 0; k.hold = null; w.player = k; w.focus(k.x, k.y); return 'sister'; }
    this.spawn(this.lastBirth || this.startSpot()); return 'spore';
  }

  divide() {
    const w = this.world, p = w.player; if (p.grow < 1 || this.phase !== 'swim') return false;
    if (p.hold) p.hold = null;
    w.cells.push(w.divide(p));
    this.lastBirth = [p.x, p.y]; this.sp.born++;
    this.history.push({ gen: this.gen, V: this.sp.ph.V, L: this.sp.ph.L, n: this.g.items.length, cx: this.sp.ph.cx });
    this.gained = MP_GEN + this.sp.ph.mpBonus + Object.keys(w.conj).length * CONJ_MP; this.conjN = Object.keys(w.conj).length;
    this.mp += this.gained; w.conj = {};
    this.news = w.evolve(ringAt(this.gen));
    this.openEditor(); return true;
  }
  openEditor() { this.phase = 'editor'; this.undoStack = []; this.redoStack = []; this.g = cloneG(this.sp.g); this.placedNow = new Set(); }
  closeEditor() {
    this.phase = 'swim'; this.gen++; const w = this.world, p = w.player;
    w.planet.transition(this.sp, this.sp.replacing?.from || this.sp.g);
    this.sp.g = this.g; dress(this.sp, w.rng); this.sp.hunter = false;
    const ph = this.sp.ph; p.hp = ph.hpMax; p.atp = Math.max(p.atp, ph.atpCap * 0.55); unlaid(p); p.load = null; // only the cell that was edited comes out refreshed, and rid of viruses
    for (const c of this.kin) { c.hp = Math.min(c.hp, ph.hpMax); for (const b of BUILD) c[b.g] = Math.min(c[b.g], ph.cost[b.k] * 0.9); c.grow = 0; } // relatives carry on, as wild cells do
    for (const c of [p, ...this.kin]) { c.atp = Math.min(c.atp, ph.atpCap); for (let i = 0; i < c.st.length; i++) c.st[i] = Math.min(c.st[i], ph.caps[i]); }
  }

  // --- editor transactions; every change can be undone until the cell is released
  mark() { this.undoStack.push(this.snap()); this.redoStack = []; if (this.undoStack.length > 80) this.undoStack.shift(); }
  snap() { return { g: cloneG(this.g), mp: this.mp, un: { ...this.web.unlocked }, spent: this.spent, won: this.won, placed: new Set(this.placedNow) }; }
  restore(s) { this.g = s.g; this.mp = s.mp; this.web.unlocked = s.un; this.spent = s.spent; this.won = this.web.done = s.won; this.placedNow = s.placed; }
  undo() { if (!this.undoStack.length) return false; this.redoStack.push(this.snap()); this.restore(this.undoStack.pop()); return true; }
  redo() { if (!this.redoStack.length) return false; this.undoStack.push(this.snap()); this.restore(this.redoStack.pop()); return true; }
  pay(n) { this.mp -= n; this.spent += n; }

  unlock(id) {
    const c = unlockCost(this.web, id); if (!(c <= this.mp)) return false;
    this.mark(); this.pay(c); this.web.unlocked[id] = 1;
    if (this.web.tile(id).part.type === 'phago') this.won = this.web.done = true;
    return true;
  }
  place(p, at) {
    const c = placeCost(p); if (c > this.mp) return false;
    this.mark(); this.pay(c); const it = { p, ...at }; this.g.items.push(it); this.placedNow.add(this.g.items.length - 1); return true;
  }
  remove(i) {
    const it = this.g.items[i], fresh = this.placedNow.has(i);
    if (!fresh && this.mp < REMOVE_COST) return false;
    this.mark(); this.pay(fresh ? -placeCost(it.p) : REMOVE_COST); this.g.items.splice(i, 1);
    this.placedNow = new Set([...this.placedNow].filter(k => k !== i).map(k => (k > i ? k - 1 : k))); return true;
  }
  setWall(nm) { // thickness: a bare membrane has none to change
    if (isBare(this.g.wall)) return false;
    nm = Math.max(WALL_MIN, Math.min(WALL_MAX, nm)); const d = Math.abs(nm - this.g.wall.nm), c = Math.ceil(d / 2);
    if (!d || c > this.mp) return false; this.pay(c); this.g.wall.nm = nm; return true;
  }
  setWallType(t) { // every change costs the same, to or from a bare membrane too. A new wall starts as thin as a wall can be
    if (t === this.g.wall.type || this.mp < WALL_SWITCH || !this.canWall(t)) return false;
    this.mark(); this.pay(WALL_SWITCH); this.g.wall = t === 'bare' ? { ...BARE_WALL } : { type: t, nm: isBare(this.g.wall) ? WALL_MIN : this.g.wall.nm }; return true;
  }
  setExtra(v) { v = Math.max(0, Math.min(SPARE_MAX, v)); const d = v - this.g.extra, c = 4 * Math.abs(d); if (!d || c > this.mp) return false; this.pay(c); this.g.extra = v; return true; } // spare genome copies, in quarters of what the cell needs
  nucMin() { return nucleoidMin(this.g); }

  save() {
    // Rounding population and mass independently can leave even a
    // fully funded species short of structure on the next load.
    const inventory = s => ({
      pop: s.pop, mass: s.mass && Array.from(s.mass),
      replacing: s.replacing && { ...s.replacing, from: G(s.replacing.from) },
    });
    const p = this.world.player, G = g => ({ w: g.wall, e: g.extra, i: g.items.map(it => ({ ...it })) });
    return {
      parts: Object.keys(this.web.unlocked).map(id => this.web.tile(id).part),
      seed: this.seed, webSeed: this.web.seed, start: this.start.id, startTiles: this.startTiles, name: this.name, gen: this.gen, mp: this.mp, un: Object.keys(this.web.unlocked), g: G(this.g), base: G(this.sp.g), phase: this.phase, won: this.won,
      deaths: this.deaths, kills: this.kills + (this.world.kills || 0), eaten: this.world.eaten, time: this.time, spent: this.spent, history: this.history, told: this.told, news: this.news || [], gained: this.gained || 0, been: [...this.been],
      p: p && { x: p.x, y: p.y, st: Array.from(p.st), atp: p.atp, hp: p.hp, gAA: p.gAA, gGlc: p.gGlc, gFa: p.gFa, gNuc: p.gNuc, load: p.load && { ...p.load, s: { p: p.load.s.p, k: p.load.s.k, pop: 0 } } },
      planet: this.world.planet.save(), kin: { ...inventory(this.sp), home: this.sp.home },
      remains: structuredClone(this.world.remains), localReleases: true,
      // Column habitats already have a single full-precision entry in planet.
      chem: Object.fromEntries(Object.entries(this.world.land.chem)
        .filter(([k]) => !this.world.planet.reservoirs[k]).map(([k, c]) => [k, Array.from(c)])),
      life: [...this.world.life].map(([k, l]) => ({ k, ring: l.ring, sel: l.sel.save(), strains: l.strains.map(s => ({ p: s.p, k: s.k, pop: s.pop })), list: l.list.map(s => ({ id: s.id, name: s.name, hue: s.hue, home: s.home, nerve: s.nerve, ...inventory(s), g: G(s.g) })) })),
    };
  }
  static load(d) {
    if (!d) return null;
    const G = g => {
      // Names are derived from the current catalogue and the enzyme's power source.
      for (const { p } of g.i) if (p.type === 'enzyme') p.name = enzymeName(p);
      return { wall: g.w, extra: g.e, items: g.i };
    };
    const at = d.p ? [d.p.x, d.p.y] : null;
    const startTiles = d.startTiles ?? (d.start === 'phototroph' ? 4 : undefined);
    const m = new Game({ start: d.start, startTiles, seed: d.seed, webSeed: d.webSeed, name: d.name, bare: true, era: d.planet.climate.era, at }), w = m.world;
    w.planet.load(d.planet);
    Object.assign(m, { gen: d.gen, mp: d.mp, won: d.won, deaths: d.deaths, kills: d.kills, time: d.time, spent: d.spent, history: d.history, told: d.told, news: d.news, gained: d.gained, been: new Set(d.been) });
    m.web.unlocked = Object.fromEntries(d.un.map(k => [k, 1])); m.web.done = d.won;
    // Adding reactions can change which parts a seed generates. Older saves
    // only recorded the parts placed in the cell or its editor draft.
    for (const p of d.parts ?? [...d.base.i, ...d.g.i].map(it => it.p)) if (p.id) {
      const { q, r, ring } = m.web.tile(p.id);
      if (p.type === 'enzyme') p.name = enzymeName(p);
      m.web.memo.set(p.id, { q, r, ring, part: p });
    }
    const own = g => { for (const it of g.items) if (it.p.id) it.p = m.web.tile(it.p.id).part; return g; };
    const inventory = s => {
      const replacing = s.replacing && { ...s.replacing, from: G(s.replacing.from) };
      // Recompute obsolete construction costs without changing mass already acquired.
      const body = replacing?.recipe?.body || replacing?.body;
      if (body?.[IX.fe2] || body?.[IX.fe3]) {
        delete replacing.recipe;
        delete replacing.body;
        delete replacing.copyATP;
      }
      return { mass: loaded(s.mass), replacing };
    };
    m.sp.g = own(G(d.base)); m.sp.ph = express(m.sp.g); Object.assign(m.sp, d.kin, inventory(d.kin));
    for (const l of d.life) w.life.set(l.k, biota({ ring: l.ring, sel: l.sel, strains: l.strains, list: l.list.map(s => dress({ ...s, ...inventory(s), g: G(s.g), born: 0, deaths: 0, kills: 0 }, w.rng)) }));
    setNextId(1 + Math.max(0, ...d.life.flatMap(l => l.list.map(s => s.id))));
    w.restore(d.chem, d.planet.turnover ?? 1, Object.values(d.remains ?? {})[0]?.flake.length === 2);
    w.populate(ringAt(m.gen - 1), w.restoreDebris(d.remains, d.localReleases)); w.eaten = d.eaten;
    const c = m.spawn(at || m.startSpot(), true);
    if (d.p) {
      [c.x, c.y] = at; d.p.st.forEach((v, i) => { c.st[i] = Math.min(v, c.sp.ph.caps[i]); }); c.atp = d.p.atp; c.hp = Math.max(d.p.hp, 5); c.load = d.p.load;
      // Keep the new cell's zero progress for any block the save didn't track.
      for (const b of BUILD) if (d.p[b.g] != null) c[b.g] = Math.min(d.p[b.g], c.sp.ph.cost[b.k]);
      c.grow = laid(c) / c.sp.ph.cost.all;
    }
    m.g = own(G(d.g)); if (d.phase === 'editor') { m.openEditor(); m.g = own(G(d.g)); } else m.g = m.sp.g;
    return m;
  }
}
