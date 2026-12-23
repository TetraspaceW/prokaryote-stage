// Macromolecular complexes and the hexagonal web they are discovered on.
import { Rng, clamp, hashStr, TAU } from './util.js';
import { CHEM, IX, NF, REACTIONS, RX, formula, heatDrive } from './chem.js';
import { BIOMES } from './biomes.js';
import { START_TEXT } from './copy.js';

export const TYPES = {
  movement: { name: 'Movement', cat: 'external', col: '#ff7f5f' },
  secretion: { name: 'Secretion', cat: 'external', col: '#ec5f9d' },
  attachment: { name: 'Attachment', cat: 'external', col: '#ffb257' },
  enzyme: { name: 'Membrane enzyme', cat: 'membrane', col: '#45c6a4' },
  micro: { name: 'Microcompartment', cat: 'internal', col: '#79a8ff' },
  plasmid: { name: 'Plasmid', cat: 'internal', col: '#ffe26b' },
  phago: { name: 'Phagocytosis', cat: 'goal', col: '#ffffff' },
};
export const CATS = { external: 'External', membrane: 'Membrane', internal: 'Internal' };

export const WALLS = {
  peptidoglycan: { name: 'Peptidoglycan', aa: 0.5, glc: 0.5, col: '#e3b27a', dark: '#a8743f', by: 'lysozyme', note: 'Equal amino acids and glucose. Cut by lysozyme.' },
  polysaccharide: { name: 'Polysaccharide', aa: 0.12, glc: 0.88, col: '#b9d27a', dark: '#74913b', by: 'glycosidase', note: 'Mostly glucose. Cut by glycosidase.' },
  glycoprotein: { name: 'Glycoprotein', aa: 0.88, glc: 0.12, col: '#d59ac0', dark: '#94557d', by: 'protease', note: 'Mostly amino acids. Cut by protease.' },
};
export const WALL_MAX = 80, WALL_MIN = 4;

export const AGENTS = {
  bacteriocin: { name: 'Bacteriocin', noun: 'toxin', col: '#ff5d8f', does: 'Punches holes in any membrane. Thick walls blunt it.', cost: { aa: 1.2, atp: 2.5 } },
  lysozyme: { name: 'Lysozyme', noun: 'wall enzyme', col: '#ff9d5c', does: 'Cuts peptidoglycan walls. Weak on anything else.', cost: { aa: 1, atp: 2 } },
  protease: { name: 'Protease', noun: 'digestive enzyme', col: '#d08bff', does: 'Cuts glycoprotein walls and digests protein flakes into amino acids.', cost: { aa: 0.8, atp: 1.6 } },
  glycosidase: { name: 'Glycosidase', noun: 'digestive enzyme', col: '#d6e06a', does: 'Cuts polysaccharide walls and digests sugar flakes into glucose.', cost: { aa: 0.8, atp: 1.6 } },
  slime: { name: 'Exopolysaccharide', noun: 'slime', col: '#a5e8dc', does: 'A slime capsule: soaks up toxins for a while and bogs down cells that swim into it.', cost: { glc: 2, atp: 1.5 } },
};

const pct = v => Math.round(v * 100) / 100;
const KNOWN_W = r => (r.who ? 7 : 0.35);
const EARLY = REACTIONS.filter(r => !r.late);

// How alike two reactions are (shared species), so related enzymes sit together on the web.
// past: grow the web by the rules from before hydrogen was a resource, as older saves need.
const shares = (a, b, past) => { let m = past ? a.past.mask & b.past.mask : a.mask & b.mask, n = 0; while (m) { m &= m - 1; n++; } return n; };

// How far a reaction could go in one biome's water, and which biomes have water like this
const runs = (r, b) => { let ok = r.E < 0 ? 1 : Math.max(b.light, heatDrive(b.T)); for (const [i] of r.reL) ok = Math.min(ok, CHEM[i].id === 'glc' || CHEM[i].id === 'aa' ? 0.35 : b.c[i]); return ok; };
const waters = (T, pH) => { const l = BIOMES.map(b => [b, Math.exp(-0.5 * (((T - b.T) / 14) ** 2 + ((pH - b.pH) / 1.2) ** 2)) + 1e-9]), sum = l.reduce((s, x) => s + x[1], 0); return l.map(([b, a]) => [b, a / sum]); };

export function makePart(type, o, rng) {
  const tier = 1 + (o.ring || 0) * 0.11;
  const size = pct(o.size || clamp(1.9 + rng.norm() * 0.7, 1, 4));
  const p = {
    type, size, seed: Math.floor(rng() * 1e9),
    T: Math.round(clamp(o.T, 4, 112)), Tw: Math.round(rng.range(11, 20)),
    pH: Math.round(clamp(o.pH, 2.2, 11.4) * 10) / 10, pHw: pct(rng.range(1.1, 2.1)),
  };
  if (type === 'movement') {
    p.kind = o.kind || rng.weighted(['flagellum', 'archaellum'], k => (k === 'flagellum' ? 0.6 : 0.4 + (p.T > 60 ? 0.6 : 0)));
    p.force = pct((o.force || rng.range(0.05, 0.085) * size * tier) * (p.kind === 'archaellum' ? 0.85 : 1));
    p.name = p.kind === 'flagellum' ? 'Flagellum' : 'Archaellum';
  } else if (type === 'secretion') {
    p.agent = o.agent || rng.weighted(Object.keys(AGENTS), k => (o.kin && o.kin.agent === k ? 0.7 : 1));
    p.power = pct(rng.range(0.75, 1.2) * tier * (0.7 + size * 0.18));
    p.name = AGENTS[p.agent].name + ' secretor';
  } else if (type === 'attachment') {
    p.kind = o.kind || rng.pick(['pilus', 'fimbriae']);
    p.reach = pct((p.kind === 'pilus' ? rng.range(2.4, 3.6) : rng.range(0.7, 1.2)) * (0.75 + size * 0.14) * tier);
    p.grip = pct((p.kind === 'pilus' ? rng.range(0.25, 0.5) : rng.range(0.8, 1.4)) * tier * (0.6 + size * 0.2));
    p.name = p.kind === 'pilus' ? 'Pilus' : 'Fimbriae';
  } else if (type === 'enzyme') {
    let r = o.rx && RX[o.rx];
    if (!r) {
      const near = o.near || [];
      r = rng.weighted(o.past ? EARLY : REACTIONS, q => {
        let w = KNOWN_W(q);
        for (const n of near) { if (n === q) w *= 0.12; else w *= 1 + shares(n, q, o.past) * 0.45; }
        if (q.E < 0) w *= 1.5;
        if (o.water) w *= 0.1 + Math.min(1, 3 * o.water.reduce((s, [b, a]) => s + a * runs(q, b), 0));
        return w;
      });
    }
    p.rx = r.key;
    p.rate = pct(o.rate || rng.range(0.75, 1.25) * (0.55 + size * 0.42) * tier);
    if (r.E > 0) p.source = o.source || (p.T > 62 ? 'heat' : rng() < 0.2 ? 'heat' : 'light');
    if (p.source === 'heat') p.T = Math.max(p.T, 58);
    p.name = r.name;
  } else if (type === 'micro') {
    p.res = o.res !== undefined ? o.res : rng.weighted([...Array(o.past ? IX.h2 : NF).keys()], i => ({ h2: 1.2, glc: 4, aa: 4, no3: 3, nh3: 2.5, o2: 2, so4: 1.6, ace: 2, co2: 1.6, h2s: 1.6 }[CHEM[i].id] || 0.5));
    p.cap = Math.round(rng.range(16, 24) * size * tier);
    p.name = CHEM[p.res].name + ' microcompartment';
  } else if (type === 'plasmid') {
    p.cap = pct(rng.range(2.6, 3.8) * size * tier);
    p.mp = Math.round(rng.range(6, 9) * (0.6 + size * 0.35) * tier);
    p.name = 'Plasmid';
  }
  const base = { movement: 2.4, secretion: 2.2, attachment: 1.2, enzyme: 1.5, micro: 1, plasmid: 0.4, phago: 6 }[type];
  p.cx = pct(base + size * 0.5 + (o.ring || 0) * 0.12);
  return p;
}

export const rxOf = p => RX[p.rx];
export const placeCost = p => Math.round(5 + p.size * 4);

// One-line facts for cards and tooltips
export function facts(p) {
  const f = [];
  if (p.type === 'movement') f.push(['Force', p.force.toFixed(2) + ' pN']);
  if (p.type === 'secretion') f.push(['Agent', AGENTS[p.agent].name], ['Potency', '×' + p.power.toFixed(2)]);
  if (p.type === 'attachment') f.push(['Reach', p.reach.toFixed(1) + ' µm'], ['Grip', p.grip.toFixed(2)]);
  if (p.type === 'enzyme') {
    const r = rxOf(p);
    f.push(['Rate', p.rate.toFixed(2) + ' /s']);
    f.push(r.E > 0 ? ['Needs', r.E.toFixed(2) + ' MJ/mol from ' + p.source] : ['Releases', (-r.E).toFixed(2) + ' MJ/mol (' + r.atp.toFixed(1) + ' ATP)']);
  }
  if (p.type === 'micro') f.push(['Stores', '+' + p.cap + ' ' + CHEM[p.res].short]);
  if (p.type === 'plasmid') f.push(['Mutation points', '+' + p.mp + ' each generation'], ['Genome room', '+' + p.cap.toFixed(1)]);
  f.push(['Size', p.size.toFixed(1)], ['Likes', p.T + ' ± ' + p.Tw + ' °C, pH ' + p.pH.toFixed(1) + ' ± ' + p.pHw.toFixed(1)], ['Complexity', p.cx.toFixed(1)]);
  return f;
}
export { formula };

// ---- The web -------------------------------------------------------------
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const WEB_R = 8;
export const hexDist = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
export const kid = (q, r) => q + ',' + r;
const EXT = { movement: 1, secretion: 1, attachment: 1 };
const BASE = { enzyme: 1, movement: 0.3, secretion: 0.34, attachment: 0.28, micro: 0.36, plasmid: 0.2 };

function rollType(rng, near) {
  return rng.weighted(Object.keys(BASE), t => {
    let w = BASE[t];
    for (const n of near) { if (n === t) w += 3; else if (EXT[n] && EXT[t]) w += 0.85; }
    return w;
  });
}

function tryWeb(seed, start, rules) {
  const rng = Rng(seed), tiles = {}, past = rules < 2;
  const put = (q, r, part) => { tiles[kid(q, r)] = { q, r, ring: hexDist(q, r), part }; };
  // The starting organism's own complexes are the heart of the web.
  const spots = [[0, 0], ...DIRS, [2, -1], [-2, 1], [1, 1]];
  start.parts.forEach((p, i) => put(spots[i][0], spots[i][1], { ...p, id: kid(...spots[i]) }));
  const ga = rng.int(0, 5), gs = rng.int(1, 6), D = DIRS[ga], D2 = DIRS[(ga + 2) % 6];
  const goal = [D[0] * 7 + D2[0] * gs, D[1] * 7 + D2[1] * gs];
  // One way across the web likes heat, the other cold; acid and alkali lie across that. So a lineage can head for a climate.
  const hot = rules > 2 ? rng() * TAU : null, alk = hot + (hot !== null && rng() < 0.5 ? -1 : 1) * TAU / 4;
  const along = (q, r, a) => (Math.sqrt(3) * (q + r / 2) * Math.cos(a) + 1.5 * r * Math.sin(a)) / 1.65; // in rings
  const order = [];
  for (let q = -WEB_R; q <= WEB_R; q++) for (let r = -WEB_R; r <= WEB_R; r++) if (hexDist(q, r) <= WEB_R) order.push([q, r, hexDist(q, r) + rng() * 0.9]);
  order.sort((a, b) => a[2] - b[2]);
  for (const [q, r] of order) {
    const k = kid(q, r);
    if (tiles[k]) continue;
    const ring = hexDist(q, r);
    const near = DIRS.map(d => tiles[kid(q + d[0], r + d[1])]).filter(t => t && t.part.type !== 'phago');
    const avg = f => (near.length ? near.reduce((s, t) => s + f(t.part), 0) / near.length : f(start.parts[0]));
    if (q === goal[0] && r === goal[1]) {
      put(q, r, { id: k, type: 'phago', name: 'Phagocytosis', size: 4, seed: 1, T: Math.round(avg(p => p.T)), Tw: 20, pH: 7, pHw: 2, cx: 8 });
      continue;
    }
    const type = rollType(rng, near.map(t => t.part.type));
    const same = near.filter(t => t.part.type === type).map(t => t.part);
    const o = { past, ring, T: avg(p => p.T) + rng.norm() * 6.5, pH: avg(p => p.pH) + rng.norm() * 0.55, kin: same[0] };
    if (hot !== null) { o.T = start.parts[0].T + 7 * along(q, r, hot) + rng.norm() * 4.5; o.pH = start.parts[0].pH + 0.6 * along(q, r, alk) + rng.norm() * 0.35; o.water = waters(o.T, o.pH); }
    if (type === 'enzyme') o.near = same.map(p => RX[p.rx]);
    put(q, r, { ...makePart(type, o, rng), id: k });
  }
  return { tiles, goal: kid(...goal), seed, hot, alk, unlocked: Object.fromEntries(start.parts.map((_, i) => [kid(...spots[i]), 1])) };
}

export function makeWeb(seedStr, start, rules) {
  // Reroll until the neighbourhood of the start offers some of everything; keeps every world winnable.
  let best = null, bestScore = -1;
  for (let i = 0; i < 60; i++) {
    const w = tryWeb(hashStr(seedStr + '/' + i), start, rules), past = rules < 2;
    const close = Object.values(w.tiles).filter(t => t.ring <= 3 && !w.unlocked[t.part.id]).map(t => t.part);
    const n = t => close.filter(p => p.type === t).length;
    const power = close.filter(p => p.type === 'enzyme' && rxOf(p).atp / (past ? rxOf(p).past : rxOf(p)).norm > 2.5).length;
    let s = 0;
    for (const t of ['movement', 'secretion', 'attachment', 'micro', 'plasmid']) s += Math.min(1, n(t));
    s += Math.min(3, power) / 3 + Math.min(6, n('enzyme')) / 6;
    if (s > bestScore) { best = w; bestScore = s; }
    if (s >= 6.99) break;
  }
  return best;
}

export const neighbours = (web, id) => { const t = web.tiles[id]; return DIRS.map(d => web.tiles[kid(t.q + d[0], t.r + d[1])]).filter(Boolean); };
export const openNeighbours = (web, id) => neighbours(web, id).filter(t => web.unlocked[t.part.id]).length;

// Costs climb with distance and with every neighbour already unlocked, so reaching out beats filling in.
export function unlockCost(web, id) {
  const t = web.tiles[id], n = openNeighbours(web, id);
  if (!n || web.unlocked[id]) return Infinity;
  const base = t.part.type === 'phago' ? 240 : 28 + t.ring * 9;
  return Math.round(base * (1 + 0.35 * (n - 1)));
}

// ---- Starting organisms --------------------------------------------------
const part = (type, o, seed) => makePart(type, { ring: 0, ...o }, Rng('start' + type + seed));
const E = (rx, rate, T, pH, size, source) => part('enzyme', { rx, rate, T, pH, size, source }, rx);
export const STARTS = [
  {
    id: 'protobiont', title: 'Your protobiont', tag: 'Carried over from the last stage', biome: 'open',
    blurb: 'A bare membrane that ferments sugar and barely moves. It brings 120 banked mutation points, so you decide what it becomes.',
    hue: 172, mp: 120, wall: { type: 'peptidoglycan', nm: 6 },
    parts: [E('glc>ace', 1.9, 32, 7.2, 1.8)], put: [[0, 0.12], [0, 0.62]],
  },
  {
    id: 'fermenter', title: 'Fermenter', tag: 'Like Clostridium', biome: 'mud',
    blurb: 'Hunts sugar and amino acids with a flagellum. Simple and quick to divide, but fermenting wins little ATP from each glucose.',
    hue: 18, mp: 0, wall: { type: 'peptidoglycan', nm: 20 },
    parts: [E('glc>ace', 2.2, 34, 7.1, 2), part('movement', { kind: 'flagellum', force: 0.13, size: 2, T: 32, pH: 7.2 }, 'a')],
    put: [[0, 0.1], [0, 0.32], [0, 0.72], [1, 0.5]],
  },
  {
    id: 'phototroph', ...START_TEXT.phototroph, tag: 'Like the first cyanobacteria', biome: 'shallows',
    hue: 140, mp: 0, wall: { type: 'peptidoglycan', nm: 24 },
    parts: [E('co2+h2o>glc+o2', 2.3, 26, 7.6, 2.4, 'light'), E('glc+o2>co2+h2o', 1.5, 26, 7.5, 1.8), E('glc+nh3>aa+h2o', 1.3, 27, 7.4, 1.5)],
    put: [[0, 0.08], [0, 0.4], [0, 0.72], [1, 0.24], [2, 0.88]],
  },
  {
    id: 'methanogen', ...START_TEXT.methanogen, tag: 'Like Methanocaldococcus', biome: 'alkaline',
    hue: 268, mp: 0, wall: { type: 'peptidoglycan', nm: 16 },
    parts: [E('co2+h2>ch4+h2o', 2.4, 62, 8.8, 2), E('co2+h2>glc+h2o', 2.2, 60, 8.7, 2), E('co2+h2+nh3>aa+h2o', 2.3, 62, 8.7, 2), part('movement', { kind: 'archaellum', force: 0.12, size: 1.8, T: 62, pH: 8.6 }, 'b')],
    put: [[0, 0.07], [0, 0.35], [1, 0.22], [1, 0.8], [2, 0.65], [2, 0.93], [3, 0.5]],
  },
  {
    id: 'sulfur', ...START_TEXT.sulfur, tag: 'Like Thiomargarita', biome: 'mat',
    hue: 48, mp: 0, wall: { type: 'peptidoglycan', nm: 20 },
    parts: [E('h2s+no3>h2o+n2+so4', 1.8, 38, 6.4, 2.2), E('glc+nh3>aa+h2o', 1.1, 36, 6.8, 1.5), part('movement', { kind: 'flagellum', force: 0.14, size: 2, T: 36, pH: 6.6 }, 'c'), part('micro', { res: IX.no3, size: 2.2, T: 36, pH: 6.6 }, 'd')],
    put: [[0, 0.12], [0, 0.7], [1, 0.32], [2, 0.5], [3, 0]],
  },
];
