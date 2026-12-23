// Wild species: designed by rough natural selection, and redesigned a little every generation.
import { clamp, speciesName } from './util.js';
import { CHEM, IX, NF, RX, REACTIONS, heatDrive } from './chem.js';
import { makePart, WALLS } from './parts.js';
import { express, fit, AA, GLC } from './cell.js';

// Rough steady-state fitness of a genome at one spot: energy first, then building blocks.
export function appraise(g, at) {
  const ph = express(g), SA = ph.SA * ph.wf;
  const supply = Array.from({ length: NF }, (_, i) => (CHEM[i].gas ? 1.7 * (CHEM[i].quick || 1) * SA * at.c[i] * 0.6 : 0.56 * SA * Math.max(at.c[i], i === GLC || i === AA ? 0.42 : 0)));
  const spare = supply[GLC] * 0.35; // glucose held back for building
  let atp = -ph.keepUp - (ph.F ? 0.25 : 0);
  const order = ph.enz.slice().sort((a, b) => (a.rx.prL.some(x => x[0] === GLC) ? 0 : 1) - (b.rx.prL.some(x => x[0] === GLC) ? 0 : 1));
  for (const e of order) {
    const rx = e.rx; let k = e.rate * fit(e.p, at.T, at.pH) / rx.norm;
    if (rx.E > 0) k *= e.p.source === 'heat' ? heatDrive(at.T) : at.light;
    for (const [i, n] of rx.reL) k = Math.min(k, i === GLC ? Math.max(0, supply[i] - spare) / n : supply[i] / n * 0.9);
    for (const [i, n] of rx.reL) supply[i] -= k * n;
    for (const [i, n] of rx.prL) supply[i] += k * n;
    atp += k * rx.atp;
  }
  const t = Math.max(ph.cost.aa / Math.max(0.01, supply[AA]), ph.cost.glc / Math.max(0.01, supply[GLC]), ph.costATP / Math.max(0.004, atp));
  return { score: (atp > 0 ? 1 : 0.15) / (t + 25) * 100 * (1 + Math.min(ph.speed, 16) * 0.02 + (ph.sec.length ? 0.12 : 0)), atp, t, ph };
}

const spot = (rng, p) => (p.type === 'micro' || p.type === 'plasmid' ? { p, x: rng.range(-0.3, 0.3), y: rng.range(-0.3, 0.3) } : { p, s: p.type === 'movement' ? 0.5 + rng.range(-0.14, 0.14) : rng() });

const usable = (r, at) => {
  let ok = r.E < 0 ? 1 : Math.max(at.light, heatDrive(at.T));
  for (const [i] of r.reL) ok = Math.min(ok, i === GLC || i === AA ? 0.35 : at.c[i]);
  return ok;
};

function randomPart(rng, at, ring, type, rx) {
  const o = { ring, T: at.T + rng.norm() * 5, pH: at.pH + rng.norm() * 0.4 };
  if (type === 'enzyme') {
    const r = rx || rng.weighted(REACTIONS, q => usable(q, at) * (q.who ? 8 : 0.25) * (q.E < 0 ? 1 : 0.8));
    o.rx = r.key; if (r.E > 0) o.source = at.light > heatDrive(at.T) ? 'light' : 'heat';
  }
  return makePart(type, o, rng);
}

function randomGenome(rng, at, ring) {
  const items = [], add = (t, rx, n = 1) => { const p = randomPart(rng, at, ring, t, rx); for (let i = 0; i < n; i++) items.push(spot(rng, p)); };
  const power = REACTIONS.filter(r => r.E < 0 && r.who && usable(r, at) > 0.05);
  add('enzyme', power.length ? rng.weighted(power, r => usable(r, at) * Math.min(6, r.atp / r.norm)) : null, rng.int(1, 3));
  if (at.light > 0.35 && rng() < 0.7) add('enzyme', RX[at.c[IX.h2s] > 0.15 ? 'co2+h2o+h2s>glc+so4' : 'co2+h2o>glc+o2'], 2);
  else if (rng() < 0.4) add('enzyme', at.c[IX.h2] > 0.12 ? RX['co2+h2>glc+h2o'] : null);
  if (rng() < 0.55) add('enzyme', RX[rng() < 0.6 || at.c[IX.h2] < 0.12 ? 'glc+nh3>aa+h2o' : 'co2+h2+nh3>aa+h2o']);
  if (rng() < 0.35) add('enzyme');
  if (rng() < 0.72) add('movement', null, rng.int(1, 3));
  if (rng() < 0.32) add('secretion');
  if (rng() < 0.4) add('attachment', null, rng.int(1, 4));
  if (rng() < 0.3) add('micro');
  if (rng() < 0.25) add('plasmid');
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
  // Soft cap by metabolism: a cell can run about 8·√(gross ATP/s) complexes; past that, new ones rarely take.
  const most = 8 * Math.sqrt(Math.max(0.05, cur.atp + cur.ph.keepUp)), room = 1 / (1 + (sp.g.items.length / most) ** 2);
  let best = null, bs = now * 1.02, how = '';
  for (let i = 0; i < 14; i++) {
    const g = { items: sp.g.items.map(x => ({ ...x })), wall: { ...sp.g.wall }, extra: sp.g.extra || 0 };
    const roll = rng(); let msg;
    if (roll < 0.5 || g.items.length < 3) {
      const t = rng.weighted(['enzyme', 'movement', 'secretion', 'attachment', 'micro', 'plasmid'], x => ({ enzyme: 3, movement: 1.2, secretion: 0.9, attachment: 0.7, micro: 0.5, plasmid: 0.5 }[x]));
      if (rng() >= room) continue;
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
