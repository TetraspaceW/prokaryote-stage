// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it
// for good (Land.chem): the cells in view as they feed (World.weather), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
//   Rocks, rivers, vents and the sea at large slowly make each biome's water new, back to how it began (RENEWAL, or renew in
//   chem.js), and oxygen burns what is reduced in the water: sulfide, methane and hydrogen. Once there is oxygen in the air it
//   weathers sulfate out of rock (WEATHERED), so the sea fills with it as the air does with oxygen. Gases trade with the air every
//   biome shares, quickly in open sunlit water and hardly at all in deep or buried water (biome air). The Archean sea is full of
//   dissolved ferrous iron, which tops up each biome's own (ferrous iron's renew in chem.js) and is drawn down as it rusts there, and
//   volcanoes add reduced gas: together they burn oxygen wherever life makes it, so the water stays all but free of it. Ferrous iron
//   rusts in oxygen fast in alkaline water and hardly at all in acid, so acid water keeps its iron beside oxygen, as it does today.
//   Rusting by life counts too: iron oxidizers and photoferrotrophs drain the sea as well, and iron reducers give some back. Once
//   life has rusted the last of the sea's iron, faster than volcanoes add more, oxygen builds up everywhere the air reaches: the Great
//   Oxygenation, after which the iron left in each biome is what its own water keeps dissolved (today's, in biomes.js).
//   Oxygen in the air also burns the methane life breathes into it, and with it the warmth that methane gave (climate.js), and the
//   sea's dissolved carbon follows the CO2 the climate's carbon cycle leaves in the air.
// Sugar, amino acids and fatty acids are left to World.weather: welling patches and bursting cells keep them up.
import { clamp } from './util.js';
import { CHEM, IX, NF, HOLDS } from './chem.js';
import { BIOMES } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { exchange, BLOCKS } from './cell.js';
import { branch } from './species.js';
import { Climate, BACKGROUND } from './climate.js';

export const DEPTH = 1, RENEWAL = 14400; // how much water stands behind what is in sight, in windows, and the seconds it takes to be made new
export const AIR_BUF = { co2: 150, o2: 3600, nh3: 120, ch4: 450, h2s: 600, n2: 1800, h2: 300 }; // seconds for what life put into the air to fade
const KX = 1 / 60, AIR = 1; // gases to and from the air, in open water; air for each biome's water
const BURNT = 0.02; // how fast oxygen burns what is reduced, by both concentrations
// Iron in the Archean sea and reduced gas in its air, as oxygen it could burn: at the start, and the most there is again; and what
// volcanoes add each second. Half what it was when the sea's iron was a pool that burnt oxygen wherever life made it: now only iron in
// water that oxygen reaches rusts, and where it runs short, cells breathe what would have rusted it, so the planet oxygenates as late.
export const IRON = { start: 0.1, volc: 2e-5 };
const RUST = 0.2; // how fast ferrous iron burns oxygen in water, while there is plenty of it (PLENTY) and the water is not acid, each second
const PLENTY = 0.1, FE2 = IX.fe2, FE3 = IX.fe3, IRONS = [FE2, FE3];
// Ferrous iron rusts in proportion to the hydroxide in the water squared, a hundredfold for each step of pH, so slowly in acid
const rustsAt = pH => clamp(100 ** (pH - 7));
const BURNS = [[IX.h2s, 2, IX.so4], [IX.ch4, 2, IX.co2], [IX.h2, 0.5, -1]]; // what is reduced, the oxygen it takes, what it becomes
const SETTLE = 12; // seconds between settling one more biome the window has not been to
const GONE = 0.005, OXIC = 0.02;
const WEATHERED = [IX.so4], TODAY = 0.15; // what oxygen in the air weathers out of rock and rivers wash into the sea; oxygen in today's air // iron as good as gone, as the news tells it; oxygen in the air that counts as the Great Oxygenation

export const MEMORY = [...Array(NF).keys()].filter(i => !BLOCKS.has(i));
const GAS = MEMORY.filter(i => CHEM[i].gas);
const KR = Float64Array.from({ length: NF }, (_, i) => 1 / (CHEM[i].renew || RENEWAL)), O2 = IX.o2, CH4 = IX.ch4, CO2 = IX.co2;
// Oxygen in the air burns methane there, by both: in sunlit air with any oxygen, methane lasts years, not the thousands it does without
// (Zahnle et al. 2006), which on the geological clock is no time at all: whichever of the two there is more of burns up the other. With
// 0.001 of oxygen, methane lasts 10 s instead of AIR_BUF's 450. PCH4: methane in the air, as a mixing ratio, for each
// unit life has put there: the median Archean world gets to about 1000 ppm, within the 100 to 35 000 ppm Kharecha et al. (2005)
// find life could keep up, on top of what rock and impacts give (BACKGROUND).
const KOX = 100, PCH4 = 5e-3, O2MIX = 0.21 / 0.15; // and oxygen, as a share of the air, for each unit: today's 0.15 is 21%

// How much of the map each biome covers, and the stretch of each nearest the middle
function survey(land) {
  const n = {}, near = {}; let all = 0;
  for (let i = -16; i <= 16; i++) for (let j = -16; j <= 16; j++) {
    const s = land.site(i, j), b = s.b.id, d = i * i + j * j; n[b] = (n[b] || 0) + 1; all++;
    if (!near[b] || d < near[b].d) near[b] = { s, d };
  }
  for (const k in n) n[k] /= all;
  return { cover: n, near: Object.fromEntries(Object.entries(near).map(([k, v]) => [k, v.s])) };
}

export class Planet {
  constructor(world) {
    this.world = world; this.land = world.land; this.t = 0; this.due = 0; this.turn = 0; this.next = SETTLE;
    this.air = new Float64Array(NF); this.red = IRON.start; this.told = {}; this.oxicStart = false; // told: the planet's news already told
    const { cover, near } = survey(this.land); this.cover = cover; this.near = near;
    this.f = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)])); this.rust = {}; this.drew = {};
    this.ka = Float64Array.from({ length: NF }, (_, i) => (AIR_BUF[CHEM[i].id] ? 1 / AIR_BUF[CHEM[i].id] : 0));
    this.climate = new Climate('archean', 0); this.land.clim = this.climate.at; // what the climate does to each biome's warmth, pH and light
  }
  // Methane in the air, as a mixing ratio: what life put there, and what rock and impacts keep up, which oxygen burns as fast
  methane() { const ka = this.ka[CH4], bg = BACKGROUND[this.climate.era] * ka / (ka + KOX * Math.max(0, this.air[O2])); return bg + PCH4 * Math.max(0, this.air[CH4]); }
  // Oxygen in the air, of today's
  oxygen() { return Math.max(0, (this.oxicStart ? TODAY : 0) + this.air[O2]) / TODAY; }
  // How much of a biome is out of sight, 0 to 1
  out(k) { const w = this.world; return 1 - Math.min(1, (w.share && w.share[k]) || 0); }
  // Every species whose exchange counts: those of biomes not wholly in sight
  everyone() { const l = []; for (const [k, life] of this.world.life) if (this.out(k) > 0.01) l.push(...life.list); return l; }
  // Work out again what a species does to its water, if it has changed or its water has. Returns whether it did.
  freshen(s) {
    const at = this.world.expect(s.home.x, s.home.y), e = s.ex;
    if (e && e.g === s.g && MEMORY.every(i => Math.abs(at.c[i] - e.c[i]) < 0.01 + 0.2 * e.c[i])) return false;
    const q = exchange(s.g, at); s.ex = { g: s.g, c: Float64Array.from(at.c), q, rate: q.rate, live: q.some(v => v !== 0) }; return true;
  }
  // A little of the slow work at a time: now and then one more biome settled, and exchanges out of date. ms: how long it may take
  work(ms) {
    const w = this.world, end = performance.now() + ms;
    if (this.t >= this.next) { // as the window would find it, were it to go there now
      this.next = this.t + SETTLE; const k = BIOMES.map(b => b.id).find(id => !w.life.has(id) && this.near[id]);
      if (k) w.life.set(k, w.catchUp(w.settlers(k, this.near[k])));
    }
    const l = this.everyone();
    for (let n = 0; n < l.length && performance.now() < end; n++) this.freshen(l[this.turn = (this.turn + 1) % l.length]);
  }

  // What a biome's species do to its water out of sight, in concentration per second
  flux(k, f) {
    f.fill(0); const w = this.world, life = w.life.get(k), out = this.out(k); if (!life || out <= 0) return f;
    for (const s of life.list) if (s.ex && s.ex.live && s.pop > 0) for (const i of MEMORY) f[i] += s.pop * s.ex.q[i];
    const per = out / (DEPTH * w.F[0].length); for (const i of MEMORY) f[i] *= per / HOLDS[i];
    return f;
  }
  // One biome's water over h seconds: life out of sight, what makes it new, the air, and oxygen burning what is reduced
  move(b, h) {
    const k = b.id, c = this.land.chem[k], o = this.land.from[k], ka = KX * b.air * this.climate.at[k].air, f = this.flux(k, this.f[k]);
    const wf = clamp(this.air[O2] / TODAY), ck = this.climate.co2k, sea = clamp(this.red / IRON.start); // how far weathering has come towards today's; the sea's carbon, of the start's; how much iron the sea has left
    this.drew[k] = 0;
    for (const i of MEMORY) {
      // what the water is made new towards: iron, from today's levels up to the Archean's as the sea has it
      const base = i === CO2 ? o[i] * ck : o[i], to = WEATHERED.includes(i) ? base + (b.c[i] - base) * wf : IRONS.includes(i) ? b.c[i] + (b.start[i] - b.c[i]) * sea : base;
      let d = f[i] + KR[i] * (to - c[i]);
      if (i === FE2) this.drew[k] = KR[i] * (to - c[i]) * h * HOLDS[i] / (4 * HOLDS[O2]); // the sea's iron it drew, or got back, as oxygen it could burn
      if (CHEM[i].gas) d += ka * (base + this.air[i] - c[i]);
      c[i] = clamp(c[i] + d * h, 0, 1.2);
    }
    this.rust[k] = 0; const e = c[O2] - o[O2]; if (e <= 0) return; // oxygen life added burns what is reduced, in units, not concentration
    let u = e * HOLDS[O2];
    { // ferrous iron first, four to each oxygen, as fast as there is enough of it and the water lets it
      const r = Math.min(u * (1 - Math.exp(-RUST * rustsAt(b.pH + this.climate.at[k].dpH) * Math.min(1, c[FE2] / PLENTY) * h)), c[FE2] * HOLDS[FE2] / 4);
      if (r > 0) { u -= r; this.rust[k] = r / HOLDS[O2]; c[FE2] -= 4 * r / HOLDS[FE2]; c[FE3] = Math.min(1.2, c[FE3] + 4 * r / HOLDS[FE3]); }
    }
    for (const [r, n, p] of BURNS) {
      const burnt = Math.min(c[r] * HOLDS[r], u / n, BURNT * e * c[r] * HOLDS[r] * h); if (!(burnt > 0)) continue;
      c[r] -= burnt / HOLDS[r]; u -= burnt * n; if (p >= 0) c[p] = Math.min(1.2, c[p] + burnt / HOLDS[p]);
    }
    c[O2] = o[O2] + u / HOLDS[O2];
  }
  step(dt) {
    this.due += dt; if (this.due < 0.5) return;
    const h = this.due, air = this.air, into = new Float64Array(NF); let rust = 0, drew = 0; this.due = 0; this.t += h;
    for (const b of BIOMES) {
      const k = b.id, a = this.cover[k] || 0; this.move(b, h); rust += a * this.rust[k]; drew += a * this.drew[k];
      if (a) { const c = this.land.chem[k], o = this.land.from[k], ka = a * KX * b.air * this.climate.at[k].air; for (const i of GAS) into[i] += ka * (c[i] - (i === CO2 ? o[i] * this.climate.co2k : o[i]) - air[i]); }
    }
    for (const i of GAS) air[i] = Math.max(-0.5, air[i] + (into[i] / AIR - this.ka[i] * air[i]) * h);
    this.into = into;
    // What oxygen reaches the air burns there too. Volcanoes add more to burn it with, which gathers while there is none. The sea
    // loses what iron the biomes draw from it as theirs rusts, and gets back what they have more of than it.
    const burnt = clamp(air[O2], 0, this.red); air[O2] -= burnt; this.red = this.oxicStart ? 0 : clamp(this.red - burnt - drew + IRON.volc * h, 0, IRON.start); this.rusted = rust / h; // today's air burns it as it comes
    // What oxygen is left burns methane, two of oxygen to each, counted as shares of the air: 1000 ppm of methane takes 0.2% of oxygen
    const ox = Math.min(Math.max(0, air[CH4]) * PCH4, Math.max(0, air[O2]) * O2MIX / 2, KOX * Math.max(0, air[O2]) * Math.max(0, air[CH4]) * PCH4 * h);
    if (ox > 0) { air[CH4] -= ox / PCH4; air[O2] -= 2 * ox / O2MIX; }
    const c = this.climate, k = this.chill || (this.chill = { edge: 90, ice: 0 }); c.step(this.t, h, this.methane());
    k.edge = Math.min(k.edge, c.edge); k.ice = Math.max(k.ice, c.ice); // the coldest it got since the last news, so that a brief ice age is told of
  }
  // Between generations the species of biomes out of sight change in number and evolve, as those in sight do (World.evolve).
  // Each grows by how often one of its cells copies itself in its water (exchange), against the others there, which share the
  // room the biome has: those that copy faster than most gain, the rest lose, and one with less than half a cell left dies out.
  // A common one may split, on the same odds as in sight (split: World's SPLIT_MIN and SPLIT_ODDS). Each goes by its exchange as
  // work last worked it out, a newcomer not yet worked out by the rest's mean.
  // Returns news of the planet, if any, for the list of what happened while the player divided.
  evolve(split) {
    const w = this.world, news = [], h = this.t - (this.last || 0); this.last = this.t;
    const tell = k => { if (!this.told[k]) { this.told[k] = 1; news.push({ text: PLANET_NEWS[k] }); } };
    if (this.red < GONE) tell('rusted');
    if (this.air[O2] > OXIC) tell('oxic');
    const c = this.climate, k = this.chill || { edge: c.edge, ice: c.ice }; this.chill = null; // ice can come and go, and so be told of again
    if (k.ice > 0.97) tell('snowball'); else if (k.edge < 60 && !this.told.snowball) tell('ice'); // not as a snowball thaws
    if (this.told.snowball && c.ice < 0.3) { tell('thaw'); delete this.told.snowball; }
    if (this.told.ice && c.edge > 72) delete this.told.ice;
    for (const [k, l] of w.life) {
      if (w.share && k in w.share) continue;
      const rate = s => (s.ex ? s.ex.rate : null), seen = l.list.filter(s => rate(s) !== null); // as work last found it
      const all = l.list.reduce((a, s) => a + s.pop, 0), was = seen.reduce((a, s) => a + s.pop, 0), mean = seen.reduce((a, s) => a + s.pop * rate(s), 0) / (was || 1);
      for (const s of seen) s.pop *= Math.exp(clamp((rate(s) - mean) * h, -6, 3));
      const now = l.list.reduce((a, s) => a + s.pop, 0); for (const s of l.list) s.pop *= all / (now || 1);
      if (l.list.some(s => s.pop >= 0.5)) l.list = l.list.filter(s => s.pop >= 0.5);
      w.catchUp(l);
      if (split) for (const s of [...l.list]) if (s.pop >= Math.max(2, split[0] * all) && w.rng() < s.pop / all / split[1]) {
        const at = w.expect(s.home.x, s.home.y), d = branch(s, w.rng, at, w.ring, s.home, w.species.map(q => q.name).concat(l.list.map(q => q.name)), w.worth(l, at, s));
        d.pop = s.pop / 2; s.pop -= d.pop; l.list.push(d);
      }
    }
    return news;
  }
  // The world as it is today, already oxygenated, for lineages that began after the planet changed (and saves from before it did)
  oxic() {
    for (const b of BIOMES) { this.land.from[b.id] = b.c; this.land.chem[b.id].set(b.c); }
    this.air[O2] = 0; this.red = 0; this.told = { rusted: 1, oxic: 1 }; this.oxicStart = true; // the air as against that water: as it is today
    this.climate.reset('oxic', this.t);
  }

  save() {
    const o = a => { const d = {}; for (const i of MEMORY) if (a[i]) d[CHEM[i].id] = +a[i].toPrecision(4); return d; };
    return { t: Math.round(this.t), told: this.told, red: +this.red.toPrecision(4), fe: 1, air: o(this.air), oxic: this.oxicStart || undefined, climate: this.climate.save() };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    if (d.oxic) this.oxic();
    this.t = d.t || 0; this.next = this.t + SETTLE; this.told = d.told || {}; this.red = d.red === undefined ? IRON.start : d.fe ? d.red : d.red / 2; this.air.fill(0); // fe: saved since the sea's iron was real, when it came to half as much
    for (const k in d.air || {}) if (IX[k] !== undefined) this.air[IX[k]] = d.air[k];
    if (d.climate) this.climate.load(d.climate); else this.climate.reset(this.oxicStart ? 'oxic' : 'archean', this.t); // saves from before the climate start it now
  }
}
