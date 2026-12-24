// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it:
// region by region, and through the air that every region shares. Each region the player has come near, and each kind of biome
// as a whole, remembers how far its water has come from that start: x, by compound, which the live window drifts back to.
//   Life: a species gives off and takes up what exchange (cell.js) says one of its cells would, living in that water. A region's
//   species share its cells by how many of each are in view, or else evenly, and it is as thick with cells as a full window.
//   Regions nobody has come near are like the rest of their biome: a stand-in ecosystem of its own wild species, which evolve
//   between generations as the ones in view do.
//   Rocks, rivers, vents and the sea at large put back what life takes, slowly (BUF), and oxygen burns what is reduced in the
//   water: sulfide, methane and hydrogen. Gases trade with the air, quickly in open sunlit water and hardly at all in deep or
//   buried water (biome air). The Archean sea is full of dissolved iron, and volcanoes add reduced gas: together they burn
//   oxygen wherever life makes it, rusting as they go, so the water stays all but free of it. Once life has rusted the last of
//   the iron, faster than volcanoes add more, oxygen builds up everywhere the air reaches: the Great Oxygenation.
// Sugar, amino acids and fatty acids are not remembered: welling patches and bursting cells keep them as they were.
import { Rng, clamp, hashStr } from './util.js';
import { CHEM, IX, NF, HOLDS } from './chem.js';
import { BIOMES } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { exchange, BLOCKS } from './cell.js';
import { newSpecies, mutate } from './species.js';

const KINDS = 8; // species to a biome's stand-in, as to a region
const DEN = 150 / (128 * 84); // cells to a 2.5 um square of water, where life is as thick as a full window holds
const DEPTH = 1; // water to a square, in squares: how much water a region's cells live in
// Seconds for what life has done to fade, if it stopped. Carbonate holds carbon dioxide steady; sulfate and nitrogen are a big pool.
const BUF = { co2: 150, o2: 900, nh3: 120, ace: 300, ch4: 450, h2s: 600, so4: 400, n2: 1800, no3: 200, h2: 300 };
const AIR_BUF = { o2: 3600 }; // and in the air, where unlike these, oxygen lasts longer than in water
const KX = 1 / 60, KMIX = 1 / 300, AIR = 1; // gases to and from the air, in open water; a region with the rest of its biome; air for each region's water
const BURNT = 0.02; // how fast oxygen burns what is reduced, by both concentrations
const RED0 = 0.65, VOLC = 1e-4; // iron in the Archean sea and reduced gas in its air, as oxygen it could burn, at the start and the most there is again; what volcanoes add each second
const RUST = 0.2; // how fast it burns oxygen in water, while there is plenty, each second
const BURNS = [[IX.h2s, 2, IX.so4], [IX.ch4, 2, IX.co2], [IX.h2, 0.5, -1]]; // what is reduced, the oxygen it takes, what it becomes

export const MEMORY = [...Array(NF).keys()].filter(i => !BLOCKS.has(i));
const GAS = MEMORY.filter(i => CHEM[i].gas), rate = o => Float64Array.from({ length: NF }, (_, i) => (o[CHEM[i].id] ? 1 / o[CHEM[i].id] : 0)), K = rate(BUF), KA = rate({ ...BUF, ...AIR_BUF });
const O2 = IX.o2;

// How much of the map each biome covers
function cover(land) {
  const n = {}; let all = 0;
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) { const b = land.site(i, j).b.id; n[b] = (n[b] || 0) + 1; all++; }
  for (const k in n) n[k] /= all; return n;
}

export class Planet {
  // stocked: puts in the food welling patches keep standing in the water (world.js)
  constructor(land, seed, stocked) {
    this.land = land; this.stocked = stocked; this.rng = Rng(hashStr(seed + '/planet')); this.world = null;
    this.t = 0; this.due = 0; this.ring = 0; this.turn = 0;
    this.version = 0; this.moved = 0; // counts up each time the water has moved enough to be worth drawing again
    this.air = new Float64Array(NF); this.red = RED0;
    this.boxes = {}; for (const b of BIOMES) this.boxes[b.id] = { b, x: new Float64Array(NF), f: new Float64Array(NF), life: [] };
    this.regions = new Map(); this.cover = cover(land); this.told = {}; // the planet's news already told
  }
  // How far life has moved a region's water from its start
  shift(site) { return (this.regions.get(site.key) || this.boxes[site.b.id]).x; }
  // A region the player has come near remembers its own water from now on
  region(key) {
    let r = this.regions.get(key); if (r) return r;
    const [i, j] = key.split(',').map(Number), b = this.land.site(i, j).b, box = this.boxes[b.id];
    this.regions.set(key, r = { b, x: Float64Array.from(box.x), f: new Float64Array(NF) }); return r;
  }
  // The water a biome's stand-in lives in
  water(box) { const b = box.b; return this.stocked({ T: b.T, pH: b.pH, light: b.light, c: Array.from(b.start, (v, i) => clamp(v + box.x[i], 0, 2)) }, b.food); }
  conc(box, i) { return box.b.start[i] + box.x[i]; }

  // Every species whose exchange counts, each with the water it lives in
  everyone() {
    const l = [], w = this.world;
    for (const id in this.boxes) { const box = this.boxes[id]; for (const s of box.life) l.push([s, () => this.water(box)]); }
    if (w) {
      for (const k of this.regions.keys()) { const r = w.life.get(k); if (r) for (const s of r.list) l.push([s, () => w.homeWater(s.home.x, s.home.y)]); }
      const p = w.player; if (p && !p.dead) l.push([p.sp, () => w.homeWater(p.x, p.y)]);
    }
    return l;
  }
  // Work out again what a species does to its water, if it has changed or its water has. Returns whether it did.
  freshen(s, at) {
    const e = s.ex; if (e && e.g === s.g && MEMORY.every(i => Math.abs(at.c[i] - e.c[i]) < 0.01 + 0.2 * e.c[i])) return false;
    const q = exchange(s.g, at); s.ex = { g: s.g, c: Float64Array.from(at.c), q, live: q.some(v => v !== 0) }; return true;
  }
  // A little of the slow work at a time: stand-ins still to be made, then exchanges out of date. ms: how long it may take
  work(ms) {
    const end = performance.now() + ms;
    for (const id in this.boxes) {
      const box = this.boxes[id];
      while (box.life.length < KINDS) { if (performance.now() > end) return; box.life.push(newSpecies(this.rng, this.water(box), this.ring, { k: 'biome:' + id, x: NaN, y: NaN })); }
    }
    const l = this.everyone();
    for (let n = 0; n < l.length && performance.now() < end; n++) { const [s, at] = l[this.turn = (this.turn + 1) % l.length]; this.freshen(s, at()); }
  }

  // What a list of species does to the water, in concentration per second. n: cells of each in view, if counted
  flux(list, n, f) {
    f.fill(0); let all = 0; const many = s => (n ? n[s.id] || 0 : 1);
    for (const s of list) if (s.ex && s.ex.live) all += many(s);
    if (!all && n) return this.flux(list, null, f);
    if (!all) return f;
    for (const s of list) if (s.ex && s.ex.live) { const k = many(s) / all; for (const i of MEMORY) f[i] += k * s.ex.q[i]; }
    for (const i of MEMORY) f[i] *= DEN / (HOLDS[i] * DEPTH);
    return f;
  }
  // One box of water over h seconds: life, what puts it back, the air and, for a region, the rest of its biome
  move(box, h, mix) {
    const x = box.x, s = box.b.start, ka = KX * box.b.air, f = box.f;
    for (const i of MEMORY) {
      let d = f[i] - K[i] * x[i];
      if (CHEM[i].gas) d += ka * (this.air[i] - x[i]);
      if (mix) d += KMIX * (mix[i] - x[i]);
      const was = x[i]; x[i] = clamp(x[i] + d * h, -s[i], 2 - s[i]); this.most = Math.max(this.most, Math.abs(x[i] - was));
    }
    box.rust = 0; const e = x[O2]; if (e <= 0) return; // oxygen life added burns what is reduced, in units, not concentration
    let u = e * HOLDS[O2];
    if (this.red > 0) { const b = u * (1 - Math.exp(-RUST * Math.min(1, this.red / (0.1 * RED0)) * h)); u -= b; box.rust = b / HOLDS[O2]; } // iron first, while the sea has some
    for (const [r, n, p] of BURNS) {
      const c = s[r] + x[r], burnt = Math.min(c * HOLDS[r], u / n, BURNT * e * c * HOLDS[r] * h); if (!(burnt > 0)) continue;
      x[r] -= burnt / HOLDS[r]; u -= burnt * n; if (p >= 0) x[p] = Math.min(2 - s[p], x[p] + burnt / HOLDS[p]);
    }
    x[O2] = u / HOLDS[O2];
  }
  step(dt) {
    this.due += dt; if (this.due < 0.5) return;
    const h = this.due, w = this.world, air = this.air, into = new Float64Array(NF); let rust = 0; this.due = 0; this.t += h; this.most = 0;
    for (const id in this.boxes) {
      const box = this.boxes[id], a = this.cover[id] || 0; this.flux(box.life, null, box.f);
      if (a) for (const i of GAS) into[i] += a * KX * box.b.air * (box.x[i] - air[i]);
      this.move(box, h); rust += a * box.rust;
    }
    let n = null, here = null, kin = null;
    if (w) {
      n = w.census(); const p = w.player; if (p && !p.dead) { n[p.sp.id] = (n[p.sp.id] || 0) + 1; kin = p.sp; here = w.land.regionAt(p.x, p.y).key; }
    }
    for (const [k, r] of this.regions) {
      const box = this.boxes[r.b.id], l = w && w.life.get(k);
      if (l) this.flux(k === here ? l.list.concat(kin) : l.list, w.share && w.share[k] ? n : null, r.f); else r.f.set(box.f);
      this.move(r, h, box.x);
    }
    for (const i of GAS) air[i] = Math.max(-0.5, air[i] + (into[i] / AIR - KA[i] * air[i]) * h);
    this.into = into; this.moved += this.most; if (this.moved > 0.002) { this.version++; this.moved = 0; } // by the most any water moved, each step
    // What oxygen reaches the air burns there too. Volcanoes add more to burn it with, which gathers while there is none.
    const burnt = clamp(air[O2], 0, this.red); air[O2] -= burnt; this.red = clamp(this.red - burnt - rust + VOLC * h, 0, RED0); this.rusted = rust / h;
  }
  // Between generations the stand-ins evolve too, and now and then a weak one dies out and another takes its place.
  // Returns news of the planet, if any, for the list of what happened while the player divided.
  evolve(ring) {
    const r = this.rng, news = []; this.ring = ring;
    const tell = k => { if (!this.told[k]) { this.told[k] = 1; news.push({ text: PLANET_NEWS[k] }); } };
    if (this.red <= 0) tell('rusted');
    if (this.air[O2] > 0.05) tell('oxic');
    for (const id in this.boxes) {
      const box = this.boxes[id], at = this.water(box); for (const s of box.life) mutate(s, r, at, ring);
      const weak = box.life.filter(s => s.age > 2).sort((a, b) => a.fit - b.fit)[0];
      if (weak && r() < 0.5) box.life[box.life.indexOf(weak)] = newSpecies(r, at, ring, { k: 'biome:' + id, x: NaN, y: NaN });
    }
    return news;
  }
  // The world as it is today, already oxygenated, for lineages that began before the planet changed (and saves from then)
  oxic() {
    for (const box of [...Object.values(this.boxes), ...this.regions.values()]) box.x[O2] = box.b.c[O2] - box.b.start[O2];
    this.air[O2] = 0.15; this.red = 0; this.told = { rusted: 1, oxic: 1 };
  }

  save() {
    const o = a => { const d = {}; for (const i of MEMORY) if (a[i]) d[CHEM[i].id] = +a[i].toPrecision(4); return d; }, b = {};
    for (const id in this.boxes) b[id] = o(this.boxes[id].x);
    return { t: Math.round(this.t), told: this.told, red: +this.red.toPrecision(4), air: o(this.air), b, r: [...this.regions].map(([k, r]) => [k, o(r.x)]) };
  }
  load(d) {
    const into = (a, o) => { for (const k in o) if (IX[k] !== undefined) a[IX[k]] = o[k]; };
    this.t = d.t || 0; this.told = d.told || {}; this.red = d.red ?? RED0; into(this.air, d.air || {});
    for (const id in d.b || {}) if (this.boxes[id]) into(this.boxes[id].x, d.b[id]);
    for (const [k, o] of d.r || []) into(this.region(k).x, o);
  }
}
