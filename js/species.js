// Wild species: designed by rough natural selection, and redesigned a little every generation.
import { clamp, speciesName } from './util.js';
import { CHEM, IX, NF, RX, REACTIONS, BOUGHT, ATP_PER_MJ, energyAt, GLC_PER_FA } from './chem.js';
import { lit } from './biomes.js';
import { makePart, WALLS, TYPES } from './parts.js';
import { express, fit, AA, GLC, FA, byLight, drive, drawRate, cruise, cruiseCost, swimSpeed, share } from './cell.js';

// Rough steady-state fitness of a genome in its home water: energy first, then building blocks. It feeds as fast as its
// transporters and the water allow, swimming whenever it can, as wild cells do.
export function appraise(g, at) {
  const ph = express(g), v = cruise(ph, at), swim = cruiseCost(ph, at), bonus = 1 + Math.min(swimSpeed(ph, at), 16) * 0.02 + (ph.sec.length ? 0.12 : 0);
  const drawn = Array.from({ length: NF }, (_, i) => at.c[i] * drawRate(ph, i, v) * (CHEM[i].gas ? 0.6 : 1));
  const order = ph.enz.slice().sort((a, b) => (a.rx.prL.some(x => x[0] === GLC) ? 0 : 1) - (b.rx.prL.some(x => x[0] === GLC) ? 0 : 1));
  const buys = e => e.E > 0 && !byLight(e.p), pool = share(ph, at.light, p => fit(p, at.T, at.pH));
  // The steady state with the complexes paid with ATP at pace f of their best
  const run = f => {
    const supply = drawn.slice(), spare = supply[GLC] * 0.35; // glucose held back for building
    let atp = -ph.keepUp - swim;
    for (const e of order) {
      const rx = e.rx, buy = buys(e); let k = e.rate * fit(e.p, at.T, at.pH) / rx.norm;
      if (e.E > 0) k *= buy ? (e.wanted ? f : 0) : e.p.rc ? pool : lit(rx, at.light, e.E);
      for (const [i, n] of rx.reL) k = Math.min(k, i === GLC ? Math.max(0, supply[i] - spare) / n : supply[i] / n * 0.9);
      for (const [i, n] of rx.reL) supply[i] -= k * n;
      for (const [i, n] of rx.prL) supply[i] += k * n;
      atp += k * (buy ? -e.price : e.atp);
    }
    // Fatty acid can stand in for the membrane's glucose but no more: the rest of the glucose must be glucose
    const sugar = Math.max(0.01, supply[GLC]), fat = Math.max(0, supply[FA]) * GLC_PER_FA;
    const tGlc = Math.max((ph.cost.glc - ph.cost.lipid) / sugar, ph.cost.glc / (sugar + fat));
    const t = Math.max(ph.cost.aa / Math.max(0.01, supply[AA]), tGlc, ph.costATP / Math.max(0.004, atp));
    return { score: (atp > 0 ? 1 : 0.15) / (t + 25) * 100 * bonus, atp, t, ph };
  };
  // Complexes paid with ATP spend only what the cell has left once it has grown (live), so they settle where what they make and the
  // ATP the cell builds with run out together: the pace at which it copies itself soonest. Run flat out regardless, they once sank
  // any cell that could not afford them, and wild species all but never kept one.
  let best = run(0);
  if (ph.enz.some(e => buys(e) && e.wanted)) for (let k = 1; k <= 8; k++) { const r = run(k / 8); if (r.score > best.score) best = r; }
  return best;
}

const spot = (rng, p) => (TYPES[p.type].cat === 'internal' ? { p, x: rng.range(-0.3, 0.3), y: rng.range(-0.3, 0.3) } : { p, s: p.type === 'movement' ? 0.5 + rng.range(-0.14, 0.14) : rng() });

// How far a reaction could go in this water, judged at its temperature, which a complex made here would be near
const usable = (r, at) => {
  const E = energyAt(r, at.T); let ok = E < 0 ? 1 : Math.max(lit(r, at.light, E), BOUGHT);
  for (const [i] of r.reL) ok = Math.min(ok, at.c[i]);
  return ok;
};

// at.rules: the rules of the game the species lives in. From 17 they make its complexes paid with light reaction centres (makePart);
// before, wild complexes were made without them, and still are, so older games go on as they did
function randomPart(rng, at, ring, type, rx) {
  const o = { ring, T: at.T + rng.norm() * 5, pH: at.pH + rng.norm() * 0.4, rules: at.rules >= 17 ? at.rules : undefined };
  if (type === 'enzyme') {
    const r = rx || rng.weighted(REACTIONS, q => usable(q, at) * (q.who ? 8 : 0.25) * (energyAt(q, at.T) < 0 ? 1 : 0.8)), E = energyAt(r, at.T);
    o.rx = r.key; o.source = E > 0 ? (lit(r, at.light, E) > BOUGHT ? 'light' : 'atp') : undefined; // light if it would pay better than ATP's baseline
  }
  return makePart(type, o, rng);
}

function randomGenome(rng, at, ring) {
  const items = [], add = (t, rx, n = 1) => { const p = randomPart(rng, at, ring, t, rx); for (let i = 0; i < n; i++) items.push(spot(rng, p)); };
  const power = REACTIONS.filter(r => energyAt(r, at.T) < 0 && r.who && usable(r, at) > 0.05);
  add('enzyme', power.length ? rng.weighted(power, r => usable(r, at) * Math.min(6, -energyAt(r, at.T) * ATP_PER_MJ / r.norm)) : null, rng.int(1, 3));
  if (at.light > 0.35 && rng() < 0.7) add('enzyme', RX[at.c[IX.h2s] > 0.15 ? 'co2+h2o+h2s>glc+so4' : 'co2+h2o>glc+o2'], 2);
  else if (rng() < 0.4) add('enzyme', at.c[IX.h2] > 0.12 ? RX['co2+h2>glc+h2o'] : null);
  if (rng() < 0.55) add('enzyme', RX[rng() < 0.6 || at.c[IX.h2] < 0.12 ? 'glc+nh3>aa+h2o' : 'co2+h2+nh3>aa+h2o']);
  if (rng() < 0.35) add('enzyme');
  if (rng() < 0.72) add('movement', null, rng.int(1, 3));
  if (rng() < 0.32) add('secretion');
  if (rng() < 0.4) add('attachment', null, rng.int(1, 4));
  if (rng() < 0.3) add('micro');
  if (rng() < 0.25) add('plasmid');
  if (items.some(it => it.p.rc)) add('antenna', null, rng.int(1, 3)); // reaction centres need pigment
  return { items, wall: { type: rng.pick(ring > 2 ? Object.keys(WALLS) : ['peptidoglycan', 'peptidoglycan', 'peptidoglycan', 'glycoprotein']), nm: Math.round(rng.range(6, 46)) }, extra: 0 };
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

export function newSpecies(rng, at, ring, home) {
  let best = null, bs = -1;
  for (let i = 0; i < 26; i++) {
    const g = randomGenome(rng, at, ring), a = appraise(g, at);
    if (a.score > bs) { bs = a.score; best = g; }
  }
  return dress({ id: nextId++, g: best, hue: Math.round(rng.range(0, 360)), home: { ...home, T: at.T, pH: at.pH }, nerve: rng(), born: 0, deaths: 0, kills: 0, fit: bs, age: 0 }, rng);
}

// A generation of selection on one species. Returns a sentence when something visible changed.
export function mutate(sp, rng, at, ring) {
  const cur = appraise(sp.g, at), now = cur.score;
  let best = null, bs = now * 1.02, how = '';
  for (let i = 0; i < 14; i++) {
    const g = { items: sp.g.items.map(x => ({ ...x })), wall: { ...sp.g.wall }, extra: sp.g.extra || 0 };
    const roll = rng(); let msg;
    if (roll < 0.34 || g.items.length < 3) { // gaining a complex is as likely as losing one
      const t = rng.weighted(['enzyme', 'movement', 'secretion', 'attachment', 'micro', 'plasmid'].concat(at.rules >= 17 ? ['antenna'] : []), x => ({ enzyme: 3, movement: 1.2, secretion: 0.9, attachment: 0.7, micro: 0.5, plasmid: 0.5, antenna: 0.6 }[x]));
      const same = g.items.find(x => x.p.type === t), p = same && rng() < 0.45 ? same.p : randomPart(rng, at, ring, t);
      g.items.push(spot(rng, p));
      msg = same && same.p === p ? 'grew another ' + p.name.toLowerCase() : 'evolved ' + (/^[aeiou]/i.test(p.name) ? 'an ' : 'a ') + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.68) {
      const k = rng.int(0, g.items.length - 1), p = g.items[k].p; g.items.splice(k, 1); msg = 'lost a ' + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.9) {
      const d = Math.round(rng.range(-14, 16)); g.wall.nm = clamp(g.wall.nm + d, 4, 80); msg = (d < 0 ? 'thinned' : 'thickened') + ' its wall to ' + g.wall.nm + ' nm';
    } else if (ring > 1) { g.wall.type = rng.pick(Object.keys(WALLS)); msg = 'switched to a ' + WALLS[g.wall.type].name.toLowerCase() + ' wall'; }
    if (!g.items.some(x => x.p.type === 'enzyme') || !msg) continue;
    const s = appraise(g, at).score * rng.range(0.92, 1.12);
    if (s > bs) { bs = s; best = g; how = msg; }
  }
  sp.age++;
  if (!best) return null;
  sp.g = best; sp.fit = bs; dress(sp, rng);
  return how;
}
