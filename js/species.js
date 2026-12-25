// Wild species: designed by rough natural selection, and redesigned a little every generation.
import { clamp, speciesName } from './util.js';
import { CHEM, IX, NF, RX, reactionsFor, BOUGHT, ATP_PER_MJ, energyAt, ACE_PER_FA } from './chem.js';
import { lit } from './biomes.js';
import { makePart, WALLS, TYPES } from './parts.js';
import { express, fit, comfort, AA, GLC, ACE, FA, FE2, FE3, BUILD, byLight, drive, drawRate, cruise, cruiseCost, share } from './cell.js';

// Rough steady state of a genome in some water: energy first, then building blocks. It feeds as fast as its
// transporters and the water allow. Like wild cells, it swims and runs complexes paid with ATP on spare energy only.
// t: seconds to copy itself.
export function appraise(g, at) {
  const ph = express(g), drawn = v => Array.from({ length: NF }, (_, i) => at.c[i] * drawRate(ph, i, v, at.food) * (CHEM[i].gas ? 0.6 : 1));
  const order = ph.enz.slice().sort((a, b) => (a.rx.prL.some(x => x[0] === GLC) ? 0 : 1) - (b.rx.prL.some(x => x[0] === GLC) ? 0 : 1));
  const buys = e => e.E > 0 && !byLight(e.p), pool = share(ph, at.light, at);
  // The steady state drawing water at swimming speed v, paying work for it, with the complexes paid with ATP at pace f of their best
  const run = (drew, f, work) => {
    const supply = drew.slice(), spare = supply[GLC] * 0.35; // glucose held back for building
    let atp = -ph.keepUp - work;
    for (const e of order) {
      const rx = e.rx, buy = buys(e); let k = e.rate * fit(e.p, at.T, at.pH) / rx.norm;
      if (e.E > 0) k *= buy ? (e.wanted ? f : 0) : e.p.rc ? pool : lit(rx, at.light, e.E);
      for (const [i, n] of rx.reL) k = Math.min(k, i === GLC ? Math.max(0, supply[i] - spare) / n : supply[i] / n * 0.9);
      for (const [i, n] of rx.reL) supply[i] -= k * n;
      for (const [i, n] of rx.prL) supply[i] += k * n;
      atp += k * (buy ? -e.price : e.atp);
    }
    // Each block lays down its own part of the body. Fatty acids also come from acetate, as fast as the cell's own enzymes allow (live)
    supply[FA] = Math.max(0, supply[FA]) + Math.min(ph.lipo, Math.max(0, supply[ACE]) / ACE_PER_FA);
    let t = Math.max(ph.costATP / Math.max(0.004, atp), ph.cost.fe / Math.max(0.001, supply[FE2] + supply[FE3]));
    for (const b of BUILD) if (ph.cost[b.k] > 0) t = Math.max(t, ph.cost[b.k] / Math.max(0.01, supply[b.i] * b.per));
    return { atp, t, ph, fit: comfort(ph, at.T, at.pH) };
  };
  // Motors and complexes paid with ATP both run on what the cell has left once it has grown (live), so a cell swims only if that
  // pays, and its paid complexes settle where what they make and the ATP it builds with run out together. Judged flat out
  // regardless, either once sank any cell that could not afford it. Of every such way to live, the one that copies it soonest.
  const ways = ph.F ? [[cruise(ph, at), cruiseCost(ph, at)], [0, 0]] : [[cruise(ph, at), 0]];
  const paces = ph.enz.some(e => buys(e) && e.wanted) ? [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => k / 8) : [0];
  let best = null;
  for (const [v, work] of ways) { const drew = drawn(v); for (const f of paces) { const r = run(drew, f, work); if (!best || r.t < best.t || (r.t === best.t && r.atp > best.atp)) best = r; } }
  return best;
}

const spot = (rng, p) => (TYPES[p.type].cat === 'internal' ? { p, x: rng.range(-0.3, 0.3), y: rng.range(-0.3, 0.3) } : { p, s: p.type === 'movement' ? 0.5 + rng.range(-0.14, 0.14) : rng() });

// How far a reaction could go in this water, judged at its temperature, which a complex made here would be near
const usable = (r, at) => {
  const E = energyAt(r, at.T); let ok = E < 0 ? 1 : Math.max(lit(r, at.light, E), BOUGHT);
  for (const [i] of r.reL) ok = Math.min(ok, at.c[i]);
  return ok;
};

// at.rules: the rules of the game the species lives in. From 18 they make its complexes paid with light reaction centres, and those that
// move electrons need iron (makePart), and iron's reactions join the rest; before, wild complexes were made without them, and still are,
// so older games go on as they did
const wildReactions = at => reactionsFor(at.rules >= 18 ? at.rules : 17);
function randomPart(rng, at, ring, type, rx) {
  const o = { ring, T: at.T + rng.norm() * 5, pH: at.pH + rng.norm() * 0.4, rules: at.rules >= 18 ? at.rules : undefined };
  if (type === 'enzyme') {
    const r = rx || rng.weighted(wildReactions(at), q => usable(q, at) * (q.who ? 8 : 0.25) * (energyAt(q, at.T) < 0 ? 1 : 0.8)), E = energyAt(r, at.T);
    o.rx = r.key; o.source = E > 0 ? (lit(r, at.light, E) > BOUGHT ? 'light' : 'atp') : undefined; // light if it would pay better than ATP's baseline
  }
  return makePart(type, o, rng);
}

// A simple cell like the protocell, though walled: two enzymes in a thin wall. Anything more has to evolve.
function simpleGenome(rng, at, ring) {
  const items = [], add = (rx, n) => { const p = randomPart(rng, at, ring, 'enzyme', rx); for (let i = 0; i < n; i++) items.push(spot(rng, p)); };
  const power = wildReactions(at).filter(r => energyAt(r, at.T) < 0 && r.who && usable(r, at) > 0.05), pair = rng() < 0.5;
  add(power.length ? rng.weighted(power, r => usable(r, at) * Math.min(6, -energyAt(r, at.T) * ATP_PER_MJ / r.norm)) : null, pair ? 2 : 1);
  if (!pair) add(null, 1);
  return { items, wall: { type: 'peptidoglycan', nm: rng.int(4, 10) }, extra: 0 };
}

let nextId = 1;
export const setNextId = n => { nextId = n; };
export function dress(sp, rng) {
  sp.ph = express(sp.g);
  const k = sp.g.items.filter(i => i.p.type === 'enzyme').map(i => i.p.rx).join(' ');
  if (!sp.name) sp.name = speciesName(rng, {
    methane: k.includes('ch4'), light: sp.g.items.some(i => i.p.source === 'light'), sulfur: /h2s|so4/.test(k), nitrogen: /no3|n2/.test(k),
    hot: sp.home.T > 55, acid: sp.home.pH < 5.5, base: sp.home.pH > 8.6, toxic: sp.ph.sec.some(s => s.p.agent !== 'slime'), long: sp.ph.L / (2 * sp.ph.sh.r) > 1.4,
  });
  sp.hunter = sp.ph.sec.some(s => s.p.agent !== 'slime') && sp.nerve > 0.45;
  return sp;
}

// worth(g): how well a genome should do, as learned from the pool
export function newSpecies(rng, at, ring, home, worth) {
  let best = null, bs = -Infinity;
  for (let i = 0; i < 26; i++) {
    const g = simpleGenome(rng, at, ring), s = worth(g);
    if (s > bs) { bs = s; best = g; }
  }
  return dress({ id: nextId++, g: best, hue: Math.round(rng.range(0, 360)), home: { ...home, T: at.T, pH: at.pH }, nerve: rng(), born: 0, deaths: 0, kills: 0 }, rng);
}

// A generation of selection on one species. Returns a sentence when something visible changed.
// tries: mutations to choose from. Few cells come up with few.
export function mutate(sp, rng, at, ring, worth, tries = 14) {
  let best = null, bs = worth(sp.g), how = '';
  for (let i = 0; i < tries; i++) {
    const g = { items: sp.g.items.map(x => ({ ...x })), wall: { ...sp.g.wall }, extra: sp.g.extra || 0 };
    const roll = rng(); let msg;
    if (roll < 0.34 || g.items.length < 3) { // gaining a complex is offered as often as losing one, so genomes grow only where it pays
      const t = rng.weighted(['enzyme', 'movement', 'secretion', 'attachment', 'micro', 'plasmid'].concat(at.rules >= 18 ? ['antenna'] : []), x => ({ enzyme: 3, movement: 1.2, secretion: 0.9, attachment: 0.7, micro: 0.5, plasmid: 0.5, antenna: 0.6 }[x]));
      const same = g.items.find(x => x.p.type === t), p = same && rng() < 0.45 ? same.p : randomPart(rng, at, ring, t);
      g.items.push(spot(rng, p));
      // Photosynthesis genes travel together, the pigment's beside the reaction centre's, as in purple bacteria's photosynthesis gene
      // cluster: a cell that gains its first reaction centre gains pigment with it
      if (p.rc && !g.items.some(x => x.p.type === 'antenna')) g.items.push(spot(rng, randomPart(rng, at, ring, 'antenna')));
      msg = same && same.p === p ? 'grew another ' + p.name.toLowerCase() : 'evolved ' + (/^[aeiou]/i.test(p.name) ? 'an ' : 'a ') + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.68) { // losing one
      const k = rng.int(0, g.items.length - 1), p = g.items[k].p; g.items.splice(k, 1); msg = 'lost a ' + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.9) {
      const d = Math.round(rng.range(-14, 16)); g.wall.nm = clamp(g.wall.nm + d, 4, 80); msg = (d < 0 ? 'thinned' : 'thickened') + ' its wall to ' + g.wall.nm + ' nm';
    } else if (ring > 1) { g.wall.type = rng.pick(Object.keys(WALLS)); msg = 'switched to a ' + WALLS[g.wall.type].name.toLowerCase() + ' wall'; }
    if (!g.items.some(x => x.p.type === 'enzyme') || !msg) continue;
    const s = worth(g);
    if (s > bs) { bs = s; best = g; how = msg; }
  }
  if (!best) return null;
  sp.g = best; dress(sp, rng);
  return how;
}

// A copy of a genome that can change without changing the one it was copied from
export const cloneG = g => ({ items: g.items.map(i => ({ ...i })), wall: { ...g.wall }, extra: g.extra || 0 });

// A daughter species: kin in name, colour and genome, a few steps of selection towards its own home.
export function branch(sp, rng, at, ring, home, taken, worth) {
  const genus = sp.name.split(' ')[0]; let name = sp.name;
  for (let i = 0; i < 99 && taken.includes(name); i++) name = genus + ' ' + speciesName(rng).split(' ')[1];
  const d = { id: nextId++, name, g: cloneG(sp.g), hue: (sp.hue + rng.pick([-1, 1]) * rng.int(20, 50) + 360) % 360, home: { ...home, T: at.T, pH: at.pH }, nerve: clamp(sp.nerve + rng.norm() * 0.15), born: 0, deaths: 0, kills: 0 };
  for (let i = 0; i < 4; i++) mutate(d, rng, at, ring, worth);
  return dress(d, rng);
}
