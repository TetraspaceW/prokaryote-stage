// The planet's chemistry over a game. Every biome starts with the water it had in the Archean (biomes.js), and life changes it
// for good (Land.chem): the cells in view as they feed (world.js), and wherever no one is looking, a biome's species by
// their numbers, through what one of their cells would give off and take up living there (exchange, cell.js). Biomes the
// window has not been to yet are settled all the same, as the window would find them, and every biome's species evolve
// between generations, in sight or not.
// Beside life, everything that changes the planet's compounds is a transfer between pools or a reaction in one (bulk.js):
//   Pools: each biome's water; the sea at large, which every biome's water mixes with; the air every biome shares; and rock, the
//   mantle and space, which nothing here can use up.
//   Transfers: each biome's own sources (rock, sediment, springs) slowly make its water new, back to how it began (RENEWAL, or renew
//   in chem.js), and the sea at large brings it iron and sulfate, as much as the sea has. Gases trade with the air, quickly in open
//   sunlit water and hardly at all in deep or buried water (biome air), and the sea's surface trades oxygen with it. What life puts
//   into the air fades into rock and space (AIR_BUF). Volcanoes breathe out CO2, and silicate rock weathers it away (climate.js), so the
//   air's CO2, which life also breathes in and out, sets the planet's warmth. Hydrothermal water brings ferrous iron to the sea. Once
//   there is oxygen in the air it weathers sulfate out of rock (WEATHERED), and sulfate is buried as life reduces it, so the sea fills
//   with sulfate as the air does with oxygen.
//   Reactions: oxygen rusts ferrous iron, fast in alkaline water and hardly at all in acid, so acid water keeps its iron beside oxygen,
//   as it does today; and burns sulfide, methane and hydrogen. In the air it burns methane, and with it the warmth methane gave.
// The Archean sea is full of dissolved ferrous iron, which renews each biome's own and so is drawn down as it rusts there or the
// sea's own surface rusts it, and volcanoes add more: together they burn oxygen wherever life makes it, so the water stays all but
// free of it. Rusting by life counts too: iron oxidizers and photoferrotrophs drain the sea as well, and iron reducers give some
// back. Once life has rusted the last of the sea's iron, faster than volcanoes add more, oxygen builds up everywhere the air reaches:
// the Great Oxygenation, after which the iron left in each biome is what its own water keeps dissolved (today's, in biomes.js).
// Food (sugar, amino acids, fatty acids, nucleotides, acetate and lactate) comes only from life and the rock at vents: every cell that dies, in view or
// not, comes apart into what it was built of and what it had stored (flux, World.lyse); vent rock catalyses a little acetate and
// amino acids out of hydrogen (ABIOTIC); and life eats it again, or renewal carries it off into the mud. No spring brings any. Most
// of a biome's sugar, amino acids and nucleotides is in the clumps of the dead (CLUMPS), which the window finds as welling patches and flakes,
// drawn from its biome's water and given back when they leave sight (world.js).
import { clamp } from './util.js';
import { CHEM, IX, NF, HOLDS } from './chem.js';
import { BIOMES } from './biomes.js';
import { PLANET_NEWS } from './copy.js';
import { exchange, BUILD } from './cell.js';
import { branch } from './species.js';
import { Climate, BACKGROUND, MIX, OUT, buffered, perSecond } from './climate.js';
import { Pool, Transfer, Reaction } from './bulk.js';

export const DEPTH = 1, RENEWAL = 14400; // how much water stands behind what is in sight, in windows, and the seconds it takes to be made new
// Seconds for what life puts into the air to fade into rock and space. Methane breaks up in sunlight and its hydrogen escapes to space
// in a tenth of a second of play, 27 thousand years (Goldblatt, Lenton & Watson 2006), as against the hour that oxygen takes to weather
// into rock. The air's CO2 is the carbon cycle's instead.
export const AIR_BUF = { o2: 3600, nh3: 120, ch4: 0.1, h2s: 600, n2: 1800, h2: 300 };
const KX = 1 / 60, AIR = 1; // gases to and from the air, in open water; how much air stands over the planet, against a biome's water
// Iron in the Archean sea, as oxygen it could burn, of the air's concentration; and what volcanoes add each second while the sea
// has none. Only iron in water that oxygen reaches rusts, and where it runs short, cells breathe what would have rusted it.
export const IRON = { start: 0.1, volc: 2e-5 };
const RUST = 0.2; // how fast ferrous iron burns oxygen in water, while there is plenty of it (PLENTY) and the water is not acid, each second
const PLENTY = 0.1, FE2 = IX.fe2, FE3 = IX.fe3, O2 = IX.o2, CH4 = IX.ch4, CO2 = IX.co2, SO4 = IX.so4, GLC = IX.glc, AA = IX.aa, FA = IX.fa, ACE = IX.ace, LAC = IX.lac, NUC = IX.nuc;
// Ferrous iron rusts in proportion to the hydroxide in the water squared, a hundredfold for each step of pH, so slowly in acid
const rustsAt = pH => clamp(100 ** (pH - 7));
const SETTLE = 12; // seconds between settling one more biome the window has not been to
export const STEP = { s: 0.025 }; // the longest the bulk's transfers and reactions take turns over, seconds
const GONE = 0.005, OXIC = 0.02, TODAY = 0.15; // iron as good as gone, as the news tells it; oxygen in the air that counts as the Great Oxygenation; oxygen in today's air
// The sea at large: its ferrous iron at the start, and its sulfate today, which oxygen weathers out of rock (WEATHERED) and life buries
// as pyrite in its mud (BURY, each second); its surface trades oxygen with the air (SURFACE) and its iron rusts like a biome's, but
// it is never short of iron where oxygen is (SEA_RUST); and its rust settles to the sea floor as banded iron (BANDED).
const SEA = 0.4, BURY = 1 / 600, SURFACE = 4, SEA_RUST = 2, BANDED = 1 / 1800;
// How fast oxygen burns what is reduced: in water, by both concentrations, and methane in the air, likewise. Real air with any oxygen
// burns methane far faster, within centuries (Zahnle et al. 2006), so that whichever of the two there is more of, two oxygen to each
// methane, burns up the other; and the air fills with oxygen only once life makes more of it than that. Here life makes nearly as much
// methane as oxygen, from food that wells up from the deep with no oxygen made for it, so at the real rate the air would never fill. The
// air here burns methane slowly enough that in an air with little oxygen, most of it breaks up in sunlight before it burns.
export const BURN = { water: 0.02, air: 10 };

export const MEMORY = [...Array(NF).keys()];
const GAS = MEMORY.filter(i => CHEM[i].gas);
const KR = Float64Array.from({ length: NF }, (_, i) => 1 / (CHEM[i].renew || RENEWAL));
// What only life and the chemistry here make, which no spring brings: food. Renewal carries it off into the mud for good.
const MADE = new Set([GLC, AA, FA, ACE, LAC, NUC]);
// Most of a biome's sugar, amino acids and nucleotides are in clumps of the dead, coming apart: the patches and flakes the window shows
// (world.js).
// Its water holds this many times what is dissolved in it, which is what the window's water settles back to.
export const CLUMPS = 2.5;
// Rock catalyses at vents what life's complexes do faster: in the hydrogen of serpentinizing and black-smoker water, nickel-iron
// and iron-sulfide minerals turn CO2 into acetate (as Lost City's water carries formate and acetate that no life made), and with
// ammonia, into amino acids. Each, per second, of the hydrogen in vent water: enough that without life, alkaline vent water would
// hold about a tenth of its hydrogen as acetate, and a hundredth as amino acids.
export const ABIOTIC = { 'co2+h2>ace+h2o': 1.2e-6, 'co2+h2+nh3>aa+h2o': 1.2e-7 };
// How much of a biome's renewal comes from the sea at large rather than its own sources: for iron, all that the Archean sea gave it
// beyond what its own water keeps today; for sulfate, all that weathering gives it beyond what it had then. So a biome's water is made
// new towards its Archean iron while the sea has its iron, and towards today's sulfate once the sea has today's.
const tide = (b, i) => clamp(i === FE2 ? (b.start[i] - b.c[i]) / SEA : i === SO4 ? (b.c[i] - b.start[i]) / SEA : 0, 0, 0.95);
const TIDE = Object.fromEntries(BIOMES.map(b => [b.id, Float64Array.from({ length: NF }, (_, i) => tide(b, i))]));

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
    this.told = {}; this.oxicStart = false; // told: the planet's news already told
    const { cover, near } = survey(this.land); this.cover = cover; this.near = near;
    this.f = Object.fromEntries(BIOMES.map(b => [b.id, new Float64Array(NF)]));
    this.climate = new Climate('archean', 0); this.land.clim = this.climate.at; // what the climate does to each biome's warmth, pH and light
    this.pools(); this.processes(); this.ground();
  }

  pools() {
    const P = (id, o) => new Pool(id, new Float64Array(NF), o);
    const room = i => (i === GLC || i === AA || i === NUC ? CLUMPS : 1);
    this.water = Object.fromEntries(BIOMES.map(b => [b.id, new Pool(b.id, this.land.chem[b.id], { depth: DEPTH, rest: this.land.from[b.id], most: 1.2, room })]));
    this.springs = Object.fromEntries(BIOMES.map(b => [b.id, P(b.id + ' springs', { endless: true })])); // each biome's own sources
    this.sea = P('sea', { depth: 4 * IRON.start * AIR / SEA, pH: 7.5 }); // as deep as it takes to hold the Archean's iron
    this.air = P('air', { depth: AIR, room: (i, v) => (i === CO2 ? buffered(v * MIX(CO2)) : 1) });
    this.space = P('rock and space', { endless: true }); // what the air fades towards: rock that weathers, space that gases escape to
    this.mantle = P('mantle', { endless: true }); this.crust = P('crust', { endless: true });
  }
  processes() {
    const { air, sea, climate: c } = this, flows = this.flows = [], burns = this.burns = [];
    for (const b of BIOMES) {
      const k = b.id, w = this.water[k], cover = this.cover[k] || 0, tide = TIDE[k];
      flows.push(new Transfer(k + ' renewal', w, this.springs[k], i => (1 - tide[i]) * KR[i]));
      flows.push(new Transfer(k + ' and the sea', w, sea, i => tide[i] * KR[i], { share: cover }));
      flows.push(this.exchange(k, new Transfer(k + ' and the air', w, air, i => (CHEM[i].gas && i < NF ? KX * b.air * c.at[k].air : 0), { share: cover, eq: (i, v) => this.even(k, i, v) })));
      // oxygen life added rusts iron first, as far as there is enough of it and the water lets it, then burns what else is reduced
      burns.push(this.rusts(new Reaction('fe2+h2o+o2>fe3', w, (q, h, p) => over(q, p, O2) * HOLDS[O2] * (1 - Math.exp(-RUST * rustsAt(b.pH + c.at[k].dpH) * Math.min(1, q[FE2] / PLENTY) * h))), cover));
      for (const key of ['h2s+o2>so4', 'ch4+o2>co2+h2o', 'h2+o2>h2o']) burns.push(burning(key, w));
      if (b.vent) for (const key in ABIOTIC) burns.push(new Reaction(key, w, (q, h) => ABIOTIC[key] * q[IX.h2] * HOLDS[IX.h2] * h));
    }
    flows.push(new Transfer('the sea and the air', sea, air, i => (i === O2 ? SURFACE : 0)));
    flows.push(new Transfer('the air into rock and space', air, this.space, i => (AIR_BUF[CHEM[i].id] ? 1 / AIR_BUF[CHEM[i].id] : 0)));
    flows.push(new Transfer('hydrothermal iron', sea, this.mantle, null, { of: [FE2], flux: () => 4 * IRON.volc * AIR * Math.max(0, 1 - sea.c[FE2] / SEA) })); // less as the sea nears saturation
    flows.push(new Transfer('weathered sulfate', sea, this.crust, null, { of: [SO4], flux: () => BURY * SEA * sea.depth * WEATHERED(air.c[O2]) }));
    flows.push(new Transfer('sulfate buried', sea, this.crust, i => (i === SO4 ? BURY : 0)));
    flows.push(new Transfer('banded iron', sea, this.crust, i => (i === FE3 ? BANDED : 0)));
    burns.push(this.seaRust = new Reaction('fe2+h2o+o2>fe3', sea, (q, h, p) => q[O2] * HOLDS[O2] * (1 - Math.exp(-SEA_RUST * rustsAt(p.pH) * Math.min(1, q[FE2] / PLENTY) * h))));
    burns.push(new Reaction('ch4+o2>co2+h2o', air, (q, h) => q[CH4] * HOLDS[CH4] * (1 - Math.exp(-BURN.air * q[O2] * h))));
    // the slow carbon cycle, which runs in steps short enough for the climate to keep up with it (carbon)
    const co2 = mol => perSecond(CO2, mol) * AIR;
    this.carbonFlows = [
      new Transfer('volcanic CO2', air, this.mantle, null, { of: [CO2], flux: () => co2(OUT) }),
      new Transfer('weathering on land', air, this.crust, null, { of: [CO2], flux: () => -co2(c.weathering().land) }),
      new Transfer('weathering of the sea floor', air, this.crust, null, { of: [CO2], flux: () => -co2(c.weathering().floor) }),
    ];
  }
  exchange(k, t) { (this.trades || (this.trades = [])).push([k, t]); return t; }
  rusts(r, cover) { (this.rusting || (this.rusting = [])).push([r, cover]); return r; }
  // A biome's water that is even with v of compound i in the air: as it was at the start, with what the air has gained or lost since.
  // The sea's carbonate holds dissolved carbon as the square root of the air's CO2.
  even(k, i, v) { const o = this.land.from[k][i], x0 = this.x0[i]; return i === CO2 ? o * Math.sqrt(Math.max(0, v) / x0) : Math.max(0, o + v - x0); }
  // The air, sea and sources an era starts with: air without life, as the climate's start has it (x0), and rock and space that keep it
  // so, against what burns it away: methane against oxygen, and in today's air, oxygen against the iron that volcanoes still give the sea
  ground() {
    const ox = this.oxicStart, x0 = this.x0 = new Float64Array(NF), ka = i => 1 / AIR_BUF[CHEM[i].id];
    x0[CO2] = this.climate.ref.p / MIX(CO2); x0[CH4] = BACKGROUND[this.climate.era] / MIX(CH4); x0[O2] = ox ? TODAY : 0;
    const R = this.space.c; R.set(x0); R[CH4] = x0[CH4] * (ka(CH4) + BURN.air * x0[O2]) / ka(CH4); if (ox) R[O2] = TODAY + IRON.volc * AIR / ka(O2);
    this.air.c.set(x0);
    this.sea.c.fill(0); this.sea.c[FE2] = ox ? 0 : SEA; this.sea.c[SO4] = ox ? SEA : 0; this.sea.c[O2] = x0[O2];
    for (const b of BIOMES) this.water[b.id].rest = this.land.from[b.id];
    this.source();
  }
  // What each biome's own sources hold: its water at the start, less what the sea brings it; their carbonate follows the air's CO2
  source() {
    const x = this.air.c[CO2] / this.x0[CO2];
    for (const b of BIOMES) {
      const L = this.springs[b.id].c, o = this.land.from[b.id], tide = TIDE[b.id];
      for (let i = 0; i < NF; i++) L[i] = MADE.has(i) ? 0 : tide[i] ? (i === FE2 ? b.c[i] : b.start[i]) / (1 - tide[i]) : o[i];
      L[CO2] = o[CO2] * Math.sqrt(Math.max(0, x));
    }
  }
  // The sea's iron, as oxygen it could burn, of the air's concentration
  get red() { return this.sea.c[FE2] * this.sea.depth / (4 * AIR); }
  // Methane in the air, as a share of it
  methane() { return this.air.c[CH4] * MIX(CH4); }
  // Oxygen in the air, of today's
  oxygen() { return this.air.c[O2] / TODAY; }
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
    for (const s of life.list) if (s.ex && s.ex.live && s.pop > 0) {
      for (const i of MEMORY) f[i] += s.pop * s.ex.q[i];
      // as many die as are born, and each comes apart into what it was built of and the stores its mother gave it, as cells in sight do (World.lyse)
      const d = s.pop * s.ex.rate, ph = s.ph, c = ph.cost, shed = s.ex.q.shed;
      if (shed) for (const i of MEMORY) f[i] += d * shed[i];
      for (const b of BUILD) f[b.i] += d * c[b.k] / b.per; // the membrane as fatty acids, the genome as nucleotides
      if (c.fe) { const two = Math.max(0, -s.ex.q[FE2]), three = Math.max(0, -s.ex.q[FE3]), r = two + three ? three / (two + three) : 0; f[FE2] += d * c.fe * (1 - r); f[FE3] += d * c.fe * r; } // its iron, as it took it in
    }
    const per = out / (DEPTH * w.F[0].length); for (const i of MEMORY) f[i] *= per / HOLDS[i];
    return f;
  }
  step(dt) {
    this.due += dt; if (this.due < 0.5) return;
    const h = this.due; this.due = 0; this.t += h;
    for (const b of BIOMES) { const w = this.water[b.id], f = this.flux(b.id, this.f[b.id]); for (const i of MEMORY) if (f[i]) w.add(i, f[i] * h * DEPTH); } // life out of sight
    // Transfers and reactions take turns, in steps short enough that the fast ones (gases in the air, the sea's surface) see each other
    const n = Math.ceil(h / STEP.s - 1e-9), d = h / n, into = this.into = new Float64Array(NF); let rust = 0;
    for (let m = 0; m < n; m++) {
      this.source();
      for (const t of this.flows) t.run(d);
      for (const r of this.burns) r.run(d);
      for (const [, t] of this.trades) for (const i of GAS) into[i] -= t.moved[i] * t.share / h; // what the biomes gave the air, each second
      for (const [r, a] of this.rusting) rust += a * r.ran;
    }
    this.rusted = rust / HOLDS[O2] / h; // what rusting burnt, as oxygen each second
    this.carbon(h);
    const c = this.climate, k = this.chill || (this.chill = { edge: 90, ice: 0 });
    k.edge = Math.min(k.edge, c.edge); k.ice = Math.max(k.ice, c.ice); // the coldest it got since the last news, so that a brief ice age is told of
  }
  // The carbon cycle over h seconds, with the climate settling as it goes, in steps that change the air's CO2 by no more than 5%
  carbon(h) {
    const c = this.climate, a = this.air.c; let left = h;
    while (left > 1e-9) {
      const w = c.weathering(), net = perSecond(CO2, OUT - w.land - w.floor) / buffered(a[CO2] * MIX(CO2));
      const step = Math.min(left, Math.max(h / 400, 0.05 * a[CO2] / Math.max(1e-30, Math.abs(net)))); left -= step;
      for (const t of this.carbonFlows) t.run(step);
      c.settle(this.t - left, a[CO2] * MIX(CO2), this.methane());
    }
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
    if (this.air.c[O2] > OXIC) tell('oxic');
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
    this.told = { rusted: 1, oxic: 1 }; this.oxicStart = true;
    this.climate.reset('oxic', this.t); this.ground();
  }

  save() {
    const o = a => { const d = {}; for (const i of MEMORY) if (a[i]) d[CHEM[i].id] = +a[i].toPrecision(4); return d; };
    return { v: 2, t: Math.round(this.t), told: this.told, air: o(this.air.c), sea: o(this.sea.c), oxic: this.oxicStart || undefined, climate: this.climate.save() };
  }
  // World.restore then puts back each biome's water as it was
  load(d) {
    if (d.oxic) this.oxic();
    this.t = d.t || 0; this.next = this.t + SETTLE; this.told = d.told || {};
    const p = d.climate ? this.climate.load(d.climate) : (this.climate.reset(this.oxicStart ? 'oxic' : 'archean', this.t), undefined); // saves from before the climate start it now
    this.ground();
    const fill = (pool, o) => { for (const k in o || {}) if (IX[k] !== undefined && IX[k] < NF) pool.c[IX[k]] = o[k]; };
    if (d.v >= 2) { fill(this.air, d.air); fill(this.sea, d.sea); this.source(); return; }
    // Saves from before the bulk was transfers and reactions: the air held what life had put there, beyond the era's start, methane
    // in units of a share of the air of 0.005 each; the sea's iron was red, as oxygen it could burn, half as much before it was real (fe)
    const a = this.air.c, old = d.air || {};
    for (const k in old) if (IX[k] !== undefined && IX[k] < NF) a[IX[k]] = Math.max(0, this.x0[IX[k]] + old[k] * (IX[k] === CH4 ? 0.005 / MIX(CH4) : 1));
    a[CO2] = (p || this.climate.ref.p) / MIX(CO2);
    const red = d.red === undefined ? IRON.start : d.fe ? d.red : d.red / 2;
    this.sea.c[FE2] = this.oxicStart ? 0 : 4 * red * AIR / this.sea.depth; this.sea.c[SO4] = SEA * WEATHERED(a[O2]); this.sea.c[O2] = a[O2];
    this.source();
  }
}

// How far oxygen in the air has come towards weathering sulfate out of rock as fast as today
const WEATHERED = o2 => clamp(o2 / TODAY);
// What oxygen a pool holds beyond its water at rest, which already has what its own sulfide, methane and iron leave of it
const over = (c, p, i) => Math.max(0, c[i] - p.rest[i]);
// Oxygen life added burning something reduced in a biome's water, by both concentrations
function burning(key, w) {
  const r = new Reaction(key, w, (c, h, p) => {
    const e = over(c, p, O2); if (!(e > 0)) return 0;
    const [i, n] = r.rx.reL.find(([j]) => j !== O2), no = -r.of(O2);
    return Math.min(BURN.water * e * c[i] * HOLDS[i] * h / n, e * HOLDS[O2] / no);
  });
  return r;
}
