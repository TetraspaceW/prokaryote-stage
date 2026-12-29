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
const HISTORY = 80;
const COMPANY = 2; // relatives the first cell begins beside
// Older saves have no inventory entry for compounds added later.
const loaded = m => m && Float64Array.from({ length: NF }, (_, i) => m[i] ?? 0);
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // how far wild species have got after this many generations

// The caller chooses a position. Identity and refund value come from the draft.
function position(p, at) {
  if (TYPES[p.type].cat === 'internal')
    return Number.isFinite(at?.x) && Number.isFinite(at.y) && { x: at.x, y: at.y };
  return Number.isFinite(at?.s) && at.s >= 0 && at.s <= 1 && { s: at.s };
}

// History entries share unchanged placements. Only the draft owns receipts.
function freezeDraft(g) {
  for (const it of g.items) Object.freeze(it);
  Object.freeze(g.items);
  Object.freeze(g.wall);
  return Object.freeze(g);
}

// The surrounding swimmers are a fresh sample on resume. The player's cell,
// including any infection in progress, continues from the checkpoint.
const motion = ['dir', 'want', 'vx', 'vy', 'bx', 'by', 'br', 'phase', 'cd', 'shield', 'slow', 'flash'];
function saveCell(w, c) {
  if (!c) return null;
  const strain = s => ({ k: s.k, index: w.life.get(s.k)?.strains.indexOf(s), p: s.p, pop: 0 });
  const data = { x: c.x, y: c.y, hp: c.hp, atp: c.atp, st: Array.from(c.st), why: c.why };
  for (const k of motion) data[k] = c[k];
  for (const b of BUILD) data[b.g] = c[b.g];
  // live() rounds a nearly finished copy up. Keep that decision only
  // if the paid fraction is still the same after loading the genome.
  if (c.grow === 1) data.finishedAt = laid(c) / c.sp.ph.cost.all;
  if (c.load) data.load = { ...c.load, s: strain(c.load.s) };
  data.docking = w.virions.filter(v => v.c === c).map(({ c, s, repelled, ...v }) => ({ ...v, s: strain(s) }));
  return data;
}

function restoreCell(w, sp, data) {
  const { x, y, hp, atp, st } = data, ph = sp.ph;
  if (![x, y, hp, atp].every(Number.isFinite)) throw new Error('Invalid player cell in save');
  const c = newCell(sp, x, y);
  c.dir = c.want = 0;
  for (const k of motion) if (Number.isFinite(data[k])) c[k] = data[k];
  c.hp = Math.min(hp, ph.hpMax); c.why = data.why;
  const stock = (amount = 0, cap) => {
    if (!Number.isFinite(amount)) throw new Error('Invalid player inventory in save');
    return Math.max(0, Math.min(amount, cap));
  };
  c.atp = stock(atp, ph.atpCap);
  for (let i = 0; i < NF; i++) c.st[i] = stock(st[i], ph.caps[i]);
  for (const b of BUILD) c[b.g] = stock(data[b.g], ph.cost[b.k]);
  const progress = laid(c) / ph.cost.all;
  c.grow = progress === data.finishedAt ? 1 : Math.min(1, progress);
  // The regional census keys strains by identity. If the strain has died out
  // in the region, the player can still be carrying its last local infection.
  const strain = s => w.life.get(s.k)?.strains[s.index] ?? s;
  if (data.load) {
    const { s, n, nuc, t } = data.load;
    c.load = { s: strain(s), n: stock(n, Infinity), nuc: stock(nuc, ph.cost.nuc), t: stock(t, Infinity) };
  }
  for (const v of data.docking ?? []) w.virions.push({ ...v, s: strain(v.s), c });
  return c;
}

export class Game {
  #draft = null;
  #earned;
  #spent = 0;
  get spent() { return this.#spent; }
  get mp() { return this.#earned - this.#spent; }
  get phase() { return this.#draft ? 'editor' : this.world.player?.dead ? 'dead' : 'swim'; }
  get canDivide() { return this.phase === 'swim' && this.world.player?.grow === 1; }
  get g() { return this.#draft?.g ?? this.sp.g; }
  get won() { return this.web.done; }
  get canUndo() { return !!this.#draft?.undo.length; }
  get canRedo() { return !!this.#draft?.redo.length; }

  constructor(o) {
    const start = STARTS.find(x => x.id === o.start) || STARTS[0];
    // Starter parts occupy the first tiles in the web. Keep the original
    // tile layout when a saved lineage predates an extra starter enzyme.
    const s = o.startTiles < start.parts.length ? { ...start, parts: start.parts.slice(0, o.startTiles),
      put: start.put.filter(([i]) => i < o.startTiles) } : start;
    this.start = s; this.seed = o.seed; this.name = o.name; this.gen = 1; this.#earned = s.mp;
    this.web = makeWeb(o.seed + s.id, s, o.webSeed); this.startTiles = Object.keys(this.web.unlocked).length;
    this.deaths = 0; this.kills = 0; this.time = 0; this.history = []; this.told = {}; this.been = new Set(); // keys of the regions the cell has been in, which stay on the map
    const ids = Object.keys(this.web.unlocked);
    const g = { items: s.put.map(([i, f]) => (TYPES[s.parts[i].type].cat === 'internal' ? { p: this.web.tile(ids[i]).part, x: 0.25, y: 0.1 } : { p: this.web.tile(ids[i]).part, s: f })), wall: { ...s.wall }, extra: 0 };
    this.world = new World(o.seed + s.id, s.biome, o.at?.[0], o.at?.[1], o.bare ? o.era : s.era, !o.bare);
    // Compare map changes against the initialized water, including the
    // starting atmosphere and the conversion from patch units.
    this.initialWater = Object.fromEntries(Object.entries(this.world.land.chem).map(([k, c]) => [k, c.slice()]));
    // The player's kind lives all over the biome it began in, of which what the window shows is a sample (World.settle, furnish,
    // trade): to begin with, as many to a window full of it as the first cell and the relatives beside it (spawn)
    const home = this.world.land.site(0, 0);
    this.sp = { id: 0, kin: true, name: o.name, hue: s.hue, g, ph: express(g), nerve: 0, home: { x: home.x, y: home.y, T: s.parts[0].T, pH: s.parts[0].pH, k: home.b.id }, pop: 1 + COMPANY, born: 0, deaths: 0, kills: 0 };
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
  canWall(t) { return t === 'bare' || t === FIRST_WALL || (this.wallOpen && typeof t === 'string' && Object.hasOwn(WALLS, t)); }
  get kin() { return this.world.cells.filter(c => c.sp === this.sp && !c.dead); } // in sight: the rest are its population (sp.pop)

  // A cell already taken over (or with a virus already docking) can burst
  // before the player has a chance to act. Leave those sisters in the water.
  successor() {
    const w = this.world, p = w.player;
    // A death screen can be saved. Keep the same choice across a resampling.
    if (p.heir !== undefined) return p.heir;
    const docking = new Set();
    for (const v of w.virions) if (v.c?.sp === this.sp && infects(v.s.p, this.sp.g)) docking.add(v.c);
    const distance = c => Math.hypot(c.x - p.x, c.y - p.y);
    return this.kin.filter(c => c.hp > 0 && !c.load && !docking.has(c))
      .sort((a, b) => distance(a) - distance(b))[0];
  }

  rebirth() {
    if (this.phase !== 'dead') return false;
    const w = this.world, k = this.successor();
    this.deaths++;
    if (k) { w.cells = w.cells.filter(c => c !== k); k.hp = Math.max(k.hp, k.sp.ph.hpMax * 0.7); k.atp = Math.max(k.atp, k.sp.ph.atpCap * 0.5); k.thrust = 0; k.hold = null; w.player = k; w.focus(k.x, k.y); return 'sister'; }
    this.spawn(this.lastBirth || this.startSpot()); return 'spore';
  }

  divide() {
    if (!this.canDivide) return false;
    const w = this.world, p = w.player;
    const donors = Object.keys(w.conj).length, gained = MP_GEN + this.sp.ph.mpBonus + donors * CONJ_MP;
    if (gained < 0 || !Number.isSafeInteger(this.#earned + gained)) return false;
    if (p.hold) p.hold = null;
    w.cells.push(w.divide(p));
    this.lastBirth = [p.x, p.y]; this.sp.born++;
    this.history.push({ gen: this.gen, V: this.sp.ph.V, L: this.sp.ph.L, n: this.g.items.length, cx: this.sp.ph.cx });
    this.#earned += gained;
    this.gained = gained; this.conjN = donors; w.conj = {};
    this.news = w.evolve(ringAt(this.gen));
    this.web.unlocked = Object.freeze(this.web.unlocked);
    this.#draft = { g: freezeDraft(cloneG(this.sp.g)), undo: [], redo: [], group: null };
    return true;
  }
  closeEditor() {
    if (!this.#draft) return false;
    const w = this.world, p = w.player;
    w.planet.transition(this.sp, this.sp.replacing?.from || this.sp.g);
    // Receipts belong to this draft only. A committed part is inherited.
    this.sp.g = cloneG(this.g);
    for (const it of this.sp.g.items) delete it.paid;
    this.#draft = null;
    this.gen++;
    dress(this.sp, w.rng); this.sp.hunter = false;
    const ph = this.sp.ph; p.hp = ph.hpMax; p.atp = Math.max(p.atp, ph.atpCap * 0.55); unlaid(p); p.load = null; // only the cell that was edited comes out refreshed, and rid of viruses
    for (const c of this.kin) { c.hp = Math.min(c.hp, ph.hpMax); for (const b of BUILD) c[b.g] = Math.min(c[b.g], ph.cost[b.k] * 0.9); c.grow = 0; } // relatives carry on, as wild cells do
    for (const c of [p, ...this.kin]) { c.atp = Math.min(c.atp, ph.atpCap); for (let i = 0; i < c.st.length; i++) c.st[i] = Math.min(c.st[i], ph.caps[i]); }
    return true;
  }

  // One transaction owns the points, receipt and history entry. Only adjacent
  // edits with the same gesture token share an undo step.
  #snapshot() {
    return { g: this.g, spent: this.#spent, un: this.web.unlocked, won: this.won };
  }
  #restore(s) {
    this.#draft.g = s.g;
    this.#spent = s.spent;
    this.web.unlocked = s.un;
    this.web.done = s.won;
  }
  #edit(cost, patch, group) {
    const d = this.#draft, spent = this.#spent + cost;
    if (!d || !Number.isSafeInteger(spent) || spent < 0 || spent > this.#earned) return false;
    const before = this.#snapshot(), after = { ...before, ...patch, spent };
    if (patch.g) freezeDraft(after.g);
    if (!group || d.group !== group) {
      d.undo.push(before);
      if (d.undo.length > HISTORY) d.undo.shift();
    }
    d.redo.length = 0;
    d.group = group;
    this.#restore(after);
    return true;
  }
  #travel(from, to) {
    const d = this.#draft;
    if (!d?.[from].length) return false;
    d[to].push(this.#snapshot());
    d.group = null;
    this.#restore(d[from].pop());
    return true;
  }
  undo() { return this.#travel('undo', 'redo'); }
  redo() { return this.#travel('redo', 'undo'); }

  unlock(id) {
    if (!this.#draft) return false;
    const cost = unlockCost(this.web, id);
    if (!Number.isFinite(cost)) return false;
    const won = this.won || this.web.tile(id).part.type === 'phago';
    return this.#edit(cost, { un: Object.freeze({ ...this.web.unlocked, [id]: 1 }), won });
  }
  place(p, at) {
    if (!this.#draft || typeof p?.id !== 'string' || !Object.hasOwn(this.web.unlocked, p.id) || this.web.tile(p.id).part !== p || p.type === 'phago') return false;
    const pos = position(p, at), paid = placeCost(p);
    if (!pos || !(paid > 0)) return false;
    const items = [...this.g.items, { p, ...pos, paid }];
    return this.#edit(paid, { g: { ...this.g, items } });
  }
  move(i, at, gesture) {
    const it = Number.isInteger(i) && this.g.items[i];
    if (!it) return false;
    const pos = position(it.p, at);
    if (!pos || (pos.x === it.x && pos.y === it.y && pos.s === it.s)) return false;
    const items = this.g.items.slice();
    items[i] = { ...it, ...pos };
    return this.#edit(0, { g: { ...this.g, items } }, gesture);
  }
  remove(i) {
    const it = Number.isInteger(i) && this.g.items[i];
    if (!it) return false;
    const items = this.g.items.filter((_, j) => j !== i);
    return this.#edit(it.paid == null ? REMOVE_COST : -it.paid, { g: { ...this.g, items } });
  }
  setWall(nm, gesture) {
    if (isBare(this.g.wall) || !Number.isSafeInteger(nm)) return false;
    nm = Math.max(WALL_MIN, Math.min(WALL_MAX, nm));
    const d = Math.abs(nm - this.g.wall.nm);
    const wall = { ...this.g.wall, nm };
    return d > 0 && this.#edit(Math.ceil(d / 2), { g: { ...this.g, wall } }, gesture);
  }
  setWallType(type) {
    if (type === this.g.wall.type || !this.canWall(type)) return false;
    const nm = isBare(this.g.wall) ? WALL_MIN : this.g.wall.nm;
    const wall = type === 'bare' ? { ...BARE_WALL } : { type, nm };
    return this.#edit(WALL_SWITCH, { g: { ...this.g, wall } });
  }
  setExtra(v, gesture) {
    if (!Number.isSafeInteger(v)) return false;
    v = Math.max(0, Math.min(SPARE_MAX, v));
    const d = Math.abs(v - this.g.extra);
    return d > 0 && this.#edit(4 * d, { g: { ...this.g, extra: v } }, gesture);
  }
  nucMin() { return nucleoidMin(this.g); }

  save() {
    // Rounding population and mass independently can leave even a
    // fully funded species short of structure on the next load.
    const inventory = s => ({
      pop: s.pop, mass: s.mass && Array.from(s.mass),
      replacing: s.replacing && { ...s.replacing, from: G(s.replacing.from) },
    });
    const p = this.world.player, G = g => ({ w: g.wall, e: g.extra, i: g.items });
    // Store each complex definition once across the history, including any
    // unlock currently undone. History needs just the tile ID per placement.
    const ids = new Set(Object.keys(this.web.unlocked));
    const steps = stack => stack?.map(({ g, un, spent, won }) => {
      for (const id of Object.keys(un)) ids.add(id);
      const i = g.items.map(it => ({ ...it, p: { id: it.p.id } }));
      return { g: { ...G(g), i }, un: Object.keys(un), spent, won };
    });
    return structuredClone({
      undo: steps(this.#draft?.undo), redo: steps(this.#draft?.redo),
      parts: Array.from(ids, id => this.web.tile(id).part),
      seed: this.seed, webSeed: this.web.seed, start: this.start.id, startTiles: this.startTiles, name: this.name, gen: this.gen, mp: this.mp, un: Object.keys(this.web.unlocked), g: G(this.g), base: G(this.sp.g), phase: this.phase, won: this.won,
      deaths: this.deaths, kills: this.kills + (this.world.kills || 0), eaten: this.world.eaten, time: this.time, spent: this.spent, history: this.history, told: this.told, news: this.news || [], gained: this.gained || 0, been: [...this.been],
      p: saveCell(this.world, p), heir: p?.dead ? saveCell(this.world, this.successor()) : undefined,
      lastBirth: this.lastBirth, donors: Object.keys(this.world.conj), sensed: this.sensed,
      planet: this.world.planet.save(), kin: { ...inventory(this.sp), home: this.sp.home },
      remains: this.world.remains, localReleases: true,
      // Column habitats already have a single full-precision entry in planet.
      chem: Object.fromEntries(Object.entries(this.world.land.chem)
        .filter(([k]) => !this.world.planet.reservoirs[k]).map(([k, c]) => [k, Array.from(c)])),
      life: [...this.world.life].map(([k, l]) => ({ k, ring: l.ring, sel: l.sel.save(), strains: l.strains.map(s => ({ p: s.p, k: s.k, pop: s.pop })), list: l.list.map(s => ({ id: s.id, name: s.name, hue: s.hue, home: s.home, nerve: s.nerve, ...inventory(s), g: G(s.g) })) })),
    });
  }
  static load(saved) {
    if (!saved) return null;
    // Catalogue upgrades and continued play must never change the checkpoint.
    const d = structuredClone(saved);
    const G = g => {
      // Names are derived from the current catalogue and the enzyme's power source.
      for (const { p } of g.i) if (p.type === 'enzyme') p.name = enzymeName(p);
      return { wall: g.w, extra: g.e, items: g.i };
    };
    const at = d.p ? [d.p.x, d.p.y] : null;
    if (at && !at.every(Number.isFinite)) throw new Error('Invalid player position in save');
    const startTiles = d.startTiles ?? (d.start === 'phototroph' ? 4 : undefined);
    const m = new Game({ start: d.start, startTiles, seed: d.seed, webSeed: d.webSeed, name: d.name, bare: true, era: d.planet.climate.era, at }), w = m.world;
    w.planet.load(d.planet);
    m.#spent = d.spent ?? 0;
    m.#earned = d.mp + m.#spent;
    if (!Number.isSafeInteger(m.#spent) || m.#spent < 0 || !Number.isSafeInteger(m.#earned) || !Number.isSafeInteger(d.mp) || d.mp < 0)
      throw new Error('Invalid mutation points in save');
    Object.assign(m, { gen: d.gen, deaths: d.deaths, kills: d.kills, time: d.time, history: d.history, told: d.told, news: d.news, gained: d.gained, been: new Set(d.been) });
    m.web.unlocked = Object.fromEntries(d.un.map(k => [k, 1])); m.web.done = !!d.won;
    // Adding reactions can change which parts a seed generates. Older saves
    // only recorded the parts placed in the cell or its editor draft.
    for (const p of d.parts ?? [...d.base.i, ...d.g.i].map(it => it.p)) if (p.id) {
      const { q, r, ring } = m.web.tile(p.id);
      if (p.type === 'enzyme') p.name = enzymeName(p);
      if (p.type === 'phago') m.web.memo.get(p.id).goal = p;
      else m.web.memo.set(p.id, { q, r, ring, part: p });
    }
    const own = g => {
      for (const it of g.items) if (it.p.id) it.p = m.web.tile(it.p.id).part;
      return g;
    };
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
    if (d.lastBirth && !(d.lastBirth.length === 2 && d.lastBirth.every(Number.isFinite)))
      throw new Error('Invalid birth position in save');
    m.lastBirth = d.lastBirth;
    m.sensed = d.sensed;
    const donors = (d.donors ?? []).map(Number);
    if (!donors.every(id => Number.isSafeInteger(id) && id > 0)) throw new Error('Invalid plasmid donor in save');
    w.conj = Object.fromEntries(donors.map(id => [id, 1]));
    setNextId(1 + Math.max(0, ...donors, ...d.life.flatMap(l => l.list.map(s => s.id))));
    w.restore(d.chem, d.planet.turnover ?? 1, Object.values(d.remains ?? {})[0]?.flake.length === 2);
    w.populate(ringAt(m.gen - 1), w.restoreDebris(d.remains, d.localReleases)); w.eaten = d.eaten;
    if (d.p) {
      const c = w.player = restoreCell(w, m.sp, d.p);
      if (d.phase === 'dead' || c.hp <= 0) {
        c.dead = true;
        if (d.heir !== undefined) c.heir = d.heir && restoreCell(w, m.sp, d.heir);
      }
    } else m.spawn(m.startSpot(), true);
    if (d.phase === 'editor') {
      if (w.player.dead) throw new Error('Invalid editor phase in save');
      const entry = ({ g, un, spent = 0, won }) => {
        const unlocked = Object.freeze(Object.fromEntries(un.map(k => [k, 1])));
        const genome = own(G(g));
        let receipts = 0;
        for (const it of genome.items) {
          if (!unlocked[it.p.id] || !position(it.p, it)) throw new Error('Invalid editor placement in save');
          if (it.paid == null) continue;
          if (!Number.isSafeInteger(it.paid) || it.paid <= 0) throw new Error('Invalid part refund in save');
          receipts += it.paid;
        }
        if (!Number.isSafeInteger(spent) || spent < receipts || spent > m.#earned)
          throw new Error('Invalid editor spending in save');
        return { g: freezeDraft(genome), un: unlocked, spent, won: !!won };
      };
      const undo = d.undo ?? [], redo = d.redo ?? [];
      if (undo.length + redo.length > HISTORY) throw new Error('Too many editor steps in save');
      m.#draft = { undo: undo.map(entry), redo: redo.map(entry), group: null };
      m.#restore(entry(d));
    }
    return m;
  }
}
