// Campaign state: generations, mutation points, the editor's transactions, saving.
import { World, biota } from './world.js';
import { STARTS, PAST_STARTS, WALLS, WALL_MAX, WALL_MIN, BARE_WALL, isBare, TYPES, placeCost, startFor } from './parts.js';
import { makeWeb, unlockCost } from './web.js';
import { express, newCell, comfort, nucleoidMin, AA, GLC, SPARE_MAX, BUILD, NUC, laid, unlaid } from './cell.js';
import { dress, setNextId } from './species.js';
import { IX } from './chem.js';
import { BIOME, REGION } from './biomes.js';

export const MP_GEN = 100, WALL_OPENS = 6, WALL_SWITCH = 40, CONJ_MP = 20, REMOVE_COST = 3;
export const FIRST_WALL = 'peptidoglycan'; // the wall a bare membrane can grow before the wall is open
export const RULES = 20; // which rules a web was grown by: 1 is from before hydrogen was a resource, 2 from before the web was endless, 9 from when heat drove complexes, 10 from before reactions had to be one complex's job, 11 from before radicals counted, 12 from before ATP could keep them away, 13 from before fatty acids, 14 from before light and ATP were as likely as each other to pay for an uphill complex, wherever it likes to be, 15 from before lactate, 16 from before phosphate, 17 from before webs were chosen to suit the Archean water a game starts with and then heeded only heat, pH and light, complexes paid with light were bare reaction centres needing pigment antennae, and iron, 18 from before the dead's amino acids had named ways to be fermented, 19 from before nitrous oxide. 3 to 8 were only tried out on the way to 9
const DNA = 2; // what g.extra counts: 1 was spare genome units, 2 is spare copies
const MAP = 3; // which map positions belong to: 1 was a single small pool, 2 had regions closer together
const SPACED = { 2: 1000 }; // um between regions, on maps since gone
const COMPANY = 2; // relatives the first cell begins beside
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // how far wild species have got after this many generations
const cloneG = g => ({ items: g.items.map(i => ({ ...i })), wall: { ...g.wall }, extra: g.extra || 0 });

export class Game {
  constructor(o) {
    this.rules = o.rules || RULES;
    const s = startFor(STARTS.concat(PAST_STARTS).find(x => x.id === o.start) || STARTS[0], this.rules);
    this.start = s; this.seed = o.seed; this.name = o.name; this.gen = 1; this.mp = s.mp; this.won = false;
    this.web = makeWeb(o.seed + s.id, s, this.rules); this.startTiles = Object.keys(this.web.unlocked).length;
    this.spent = 0; this.deaths = 0; this.kills = 0; this.time = 0; this.history = []; this.undoStack = []; this.phase = 'swim'; this.told = {}; this.been = new Set(); // keys of the regions the cell has been in, which stay on the map
    const ids = Object.keys(this.web.unlocked);
    this.g = { items: s.put.map(([i, f]) => (TYPES[s.parts[i].type].cat === 'internal' ? { p: this.web.tile(ids[i]).part, x: 0.25, y: 0.1 } : { p: this.web.tile(ids[i]).part, s: f })), wall: { ...s.wall }, extra: 0 };
    this.world = new World(o.seed + s.id, s.biome, ...(o.at || [])); this.world.rules = this.rules;
    if (s.era === 'oxic' && !o.bare) { this.world.planet.oxic(); this.world.rewater(); } // a lineage from after the planet changed
    // The player's kind lives all over the biome it began in, of which what the window shows is a sample (World.settle, furnish,
    // trade): to begin with, as many to a window full of it as the first cell and the relatives beside it (spawn)
    const home = this.world.land.site(0, 0);
    this.sp = { id: 0, kin: true, name: o.name, hue: s.hue, g: this.g, ph: express(this.g), nerve: 0, home: { x: home.x, y: home.y, T: s.parts[0].T, pH: s.parts[0].pH, k: home.b.id }, pop: 1 + COMPANY, born: 0, deaths: 0, kills: 0 };
    this.world.species.push(this.sp);
    if (!o.bare) { this.world.populate(0); this.spawn(this.startSpot(), true); }
  }
  startSpot() {
    const w = this.world, { x, y } = w.land.site(0, 0); w.focus(x, y);
    const v = w.vents.filter(v => w.inside(v.x, v.y, -20)).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]; // beside a chimney, where there are any
    return v ? [v.x + 9, v.y - 7] : [x, y];
  }
  // Nearest open, comfortable water to a point
  settle([x, y]) {
    const w = this.world; w.focus(x, y); let best = [x, y], bs = -1e9;
    for (let r = 0; r < 40; r += 4) for (let a = 0; a < 12; a++) {
      const px = x + Math.cos(a * 0.524) * r, py = y + Math.sin(a * 0.524) * r;
      if (w.solids.some(s => Math.hypot(s.x - px, s.y - py) < s.r + 2.5)) continue;
      const v = Math.min(0.8, comfort(this.sp.ph, w.T(px, py), w.pH(px, py))) * 3 - r * 0.02; if (v > bs) { bs = v; best = [px, py]; }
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

  // The player died: carry on as a sister cell if one is alive, otherwise from a spore of the last generation.
  rebirth() {
    const w = this.world, p = w.player, k = this.kin.sort((a, b) => !!a.load - !!b.load || Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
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
  setExtra(v) { v = Math.max(0, Math.min(SPARE_MAX, v)); const d = v - (this.g.extra || 0), c = 4 * Math.abs(d); if (!d || c > this.mp) return false; this.pay(c); this.g.extra = v; return true; } // spare genome copies, in quarters of what the cell needs
  nucMin() { return nucleoidMin(this.g); }

  save() {
    const p = this.world.player, G = g => ({ w: g.wall, e: g.extra, i: g.items.map(it => ({ ...it })) });
    return {
      v: 1, rules: this.rules, map: MAP, dna: DNA, seed: this.seed, start: this.start.id, name: this.name, gen: this.gen, mp: this.mp, un: Object.keys(this.web.unlocked), g: G(this.g), base: G(this.sp.g), phase: this.phase, won: this.won,
      deaths: this.deaths, kills: this.kills + (this.world.kills || 0), eaten: this.world.eaten, time: this.time, spent: this.spent, history: this.history, told: this.told, news: this.news || [], gained: this.gained || 0, been: [...this.been],
      p: p && { x: p.x, y: p.y, st: Array.from(p.st), atp: p.atp, hp: p.hp, gAA: p.gAA, gGlc: p.gGlc, gFa: p.gFa, gNuc: p.gNuc, load: p.load && { ...p.load, s: { p: p.load.s.p, k: p.load.s.k, pop: 0 } } },
      planet: this.world.planet.save(), kin: { pop: +this.sp.pop.toPrecision(4), home: this.sp.home },
      chem: Object.fromEntries(Object.entries(this.world.land.chem).map(([k, c]) => [k, Array.from(c, v => +v.toFixed(4))])),
      life: [...this.world.life].map(([k, l]) => ({ k, ring: l.ring, sel: l.sel.save(), strains: l.strains.map(s => ({ p: s.p, k: s.k, pop: +s.pop.toFixed(1) })), list: l.list.map(s => ({ id: s.id, name: s.name, hue: s.hue, home: s.home, nerve: s.nerve, pop: +s.pop.toFixed(2), g: G(s.g) })) })),
    };
  }
  static load(d) {
    if (!d || d.v !== 1 || (d.rules > 2 && d.rules !== 9 && d.rules !== 10 && d.rules !== 11 && d.rules !== 12 && d.rules !== 13 && d.rules !== 14 && d.rules !== 15 && d.rules !== 16 && d.rules !== 17 && d.rules !== 18 && d.rules !== 19 && d.rules !== RULES)) return null;
    const G = g => ({ wall: g.w, extra: d.dna === DNA ? g.e || 0 : Math.min(SPARE_MAX, Math.round((g.e || 0) / 10)), items: g.i }); // spare DNA used to be counted in genome units
    const was = d.map === MAP ? REGION : SPACED[d.map], old = !was, k = old ? 1 : REGION / was, at = !old && d.p ? [d.p.x * k, d.p.y * k] : null; // a lineage from the old pool keeps its genome and wakes up where its kind lives
    const home = h => ({ ...h, x: h.x * k, y: h.y * k }); // on a map whose regions have moved apart, the same spot in the same region
    const m = new Game({ start: d.start, seed: d.seed, name: d.name, bare: true, rules: d.rules || 1, at }), w = m.world;
    if (d.planet) w.planet.load(d.planet); else w.planet.oxic(); // saves from before the planet changed find it as it is today, or as they kept it (chem, below)
    Object.assign(m, { gen: d.gen, mp: d.mp, won: d.won, deaths: d.deaths, kills: d.kills || 0, time: d.time || 0, spent: d.spent, history: d.history || [], told: d.told || {}, news: d.news, gained: d.gained, been: new Set(old ? [] : d.been) });
    m.web.unlocked = Object.fromEntries(d.un.map(k => [k, 1])); m.web.done = d.won;
    const own = g => { for (const it of g.items) if (it.p.id && m.web.tile(it.p.id)) it.p = m.web.tile(it.p.id).part; return g; };
    m.sp.g = own(G(d.base)); m.sp.ph = express(m.sp.g); if (d.kin && !old) Object.assign(m.sp, { pop: d.kin.pop, home: home(d.kin.home) }); // saves from before it lived out of sight begin it again
    if (!old) for (const l of d.life) { // kept by region in older saves: then the last one visited speaks for its biome
      const b = l.k in BIOME ? l.k : w.land.site(...l.k.split(',').map(Number)).b.id;
      w.life.set(b, biota({ ring: l.ring, sel: l.sel, strains: l.strains || [], list: l.list.map(s => dress({ pop: 12, ...s, home: { ...home(s.home), k: b }, g: G(s.g), born: 0, deaths: 0, kills: 0 }, w.rng)) }));
    }
    setNextId(1 + Math.max(0, ...(old ? [] : d.life.flatMap(l => l.list.map(s => s.id)))));
    if (d.chem) w.restore(d.chem);
    w.populate(ringAt(m.gen - 1)); w.eaten = d.eaten || 0;
    const c = m.spawn(at || m.startSpot(), true);
    if (d.p) {
      if (at && k === 1) [c.x, c.y] = at; d.p.st.forEach((v, i) => { c.st[i] = Math.min(v, c.sp.ph.caps[i]); }); c.atp = d.p.atp; c.hp = Math.max(d.p.hp, 5); c.load = d.p.load || null;
      if (d.p.gFa !== undefined) for (const b of BUILD) c[b.g] = d.p[b.g];
      else { const f = Math.min(1, (d.p.gAA + d.p.gGlc) / c.sp.ph.cost.all); for (const b of BUILD) c[b.g] = c.sp.ph.cost[b.k] * f; } // from before the membrane and genome had blocks of their own: every part as far along as the whole was
      c.grow = laid(c) / c.sp.ph.cost.all;
    }
    m.g = own(G(d.g)); if (d.phase === 'editor') { m.openEditor(); m.g = own(G(d.g)); } else m.g = m.sp.g;
    return m;
  }
}
