// Macromolecular complexes, and the organisms a lineage can start from.
import { Rng, clamp } from './util.js';
import { CHEM, IX, NF, reactionsFor, PAST_REACTIONS, RX, formula, symbol, heatDrive, BOUGHT, ATP_PER_MJ, energyAt, movesElectrons } from './chem.js';
import { BIOMES, lit, CORE, caught, SUN } from './biomes.js';
import { START_TEXT } from './copy.js';
import { pigmentOf, PIGMENTS } from './pigment.js';

export const TYPES = {
  movement: { name: 'Movement', cat: 'external', col: '#ff7f5f' },
  secretion: { name: 'Secretion', cat: 'external', col: '#ec5f9d' },
  attachment: { name: 'Attachment', cat: 'external', col: '#ffb257' },
  enzyme: { name: 'Membrane enzyme', cat: 'membrane', col: '#45c6a4' },
  micro: { name: 'Microcompartment', cat: 'internal', col: '#79a8ff' },
  plasmid: { name: 'Plasmid', cat: 'internal', col: '#ffe26b' },
  antenna: { name: 'Pigment antenna', cat: 'internal', col: '#a6e05a' },
  virus: { name: 'Virus', cat: 'internal', col: '#f0475b' }, // at home inside a cell, but found outside
  phago: { name: 'Phagocytosis', cat: 'goal', col: '#ffffff' },
};
export const CATS = { external: 'External', membrane: 'Membrane', internal: 'Internal' };

export const WALLS = {
  peptidoglycan: { name: 'Peptidoglycan', aa: 0.5, glc: 0.5, col: '#e3b27a', dark: '#a8743f', by: 'lysozyme', note: 'Equal amino acids and glucose. Cut by lysozyme.' },
  polysaccharide: { name: 'Polysaccharide', aa: 0.12, glc: 0.88, col: '#b9d27a', dark: '#74913b', by: 'glycosidase', note: 'Mostly glucose. Cut by glycosidase.' },
  glycoprotein: { name: 'Glycoprotein', aa: 0.88, glc: 0.12, col: '#d59ac0', dark: '#94557d', by: 'protease', note: 'Mostly amino acids. Cut by protease.' },
};
export const WALL_MAX = 80, WALL_MIN = 4;
// No wall at all, only the membrane: type 'bare' and 0 nm, so there is nothing to copy, nothing in the way of food, toxins or viruses,
// and nothing for wall enzymes to cut. The membrane's own colours, for the septum.
export const BARE = { name: 'Bare membrane', aa: 0, glc: 0, col: '#f3e3b0', dark: '#b5a06a', note: 'Nothing to copy, and feeds fastest, but toxins and viruses get straight through. Wall enzymes find nothing to cut.' };
export const BARE_WALL = { type: 'bare', nm: 0 };
export const isBare = w => w.type === 'bare';
export const wallOf = w => WALLS[w.type] || BARE;

export const AGENTS = {
  bacteriocin: { name: 'Bacteriocin', noun: 'toxin', col: '#ff5d8f', does: 'Punches holes in any membrane. Thick walls blunt it.', cost: { aa: 1.2, atp: 2.5 } },
  lysozyme: { name: 'Lysozyme', noun: 'wall enzyme', col: '#ff9d5c', does: 'Cuts peptidoglycan walls. Weak on anything else.', cost: { aa: 1, atp: 2 } },
  protease: { name: 'Protease', noun: 'digestive enzyme', col: '#d08bff', does: 'Cuts glycoprotein walls and digests protein flakes into amino acids.', cost: { aa: 0.8, atp: 1.6 } },
  glycosidase: { name: 'Glycosidase', noun: 'digestive enzyme', col: '#d6e06a', does: 'Cuts polysaccharide walls and digests sugar flakes into glucose.', cost: { aa: 0.8, atp: 1.6 } },
  slime: { name: 'Exopolysaccharide', noun: 'slime', col: '#a5e8dc', does: 'A slime capsule: soaks up toxins for a while and bogs down cells that swim into it.', cost: { glc: 2, atp: 1.5 } },
};

const pct = v => Math.round(v * 100) / 100;
const KNOWN_W = r => (r.who ? 7 : 0.35);
const EARLY = PAST_REACTIONS.filter(r => !r.late);

// How alike two reactions are (shared species), so related enzymes sit together on the web.
// past: grow the web by the rules from before hydrogen was a resource, as older saves need. rules: draw from the reactions those rules allowed, as webs grown by them do.
const shares = (a, b, past) => { let m = past ? a.past.mask & b.past.mask : a.mask & b.mask, n = 0; while (m) { m &= m - 1; n++; } return n; };

// How far a reaction could go in the biomes with water like this: by their light (or, as webs grown when heat drove complexes judged it, hot),
// and for webs grown before rules 18 by what their water holds too. From rules 18 a web heeds only heat, pH and light once it is chosen,
// as compounds change over a game (planet.js): what its start can find is checked once, when the web is chosen (usable, web.js).
const runs = (r, b, hot, rules) => { let ok = r.E < 0 ? 1 : hot ? Math.max(b.light, heatDrive(b.T)) : Math.max(lit(r, b.light), BOUGHT); if (rules < 18) for (const [i] of r.reL) ok = Math.min(ok, CHEM[i].id === 'glc' || CHEM[i].id === 'aa' ? 0.35 : b.c[i]); return ok; };
export const waters = (T, pH) => { const l = BIOMES.map(b => [b, Math.exp(-0.5 * (((T - b.T) / 14) ** 2 + ((pH - b.pH) / 1.2) ** 2)) + 1e-9]), sum = l.reduce((s, x) => s + x[1], 0); return l.map(([b, a]) => [b, a / sum]); };

// Complexes improve steadily for 8 rings, then ever more slowly, since the web has no edge
export const reach = ring => (ring > 8 ? 8 + 4 * Math.log1p((ring - 8) / 4) : ring || 0);

export function makePart(type, o, rng) {
  const far = reach(o.ring), tier = 1 + far * 0.11;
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
      r = rng.weighted(o.past ? EARLY : reactionsFor(o.rules), q => {
        let w = KNOWN_W(q);
        for (const n of near) { if (n === q) w *= 0.12; else w *= 1 + shares(n, q, o.past) * 0.45; }
        if (q.E < 0) w *= 1.5;
        if (o.water) w *= 0.1 + Math.min(1, 3 * o.water.reduce((s, [b, a]) => s + a * runs(q, b, o.hot, o.rules), 0));
        return w;
      });
    }
    p.rx = r.key;
    p.rate = pct(o.rate || rng.range(0.75, 1.25) * (0.55 + size * 0.42) * tier);
    // Paid with light or with ATP, as likely one as the other, wherever the complex likes to be. Webs grown before rules 15 paid with
    // ATP one time in five, and for everything liking it above 62 °C, left over from when heat paid there (as it still does in webs
    // grown then, rules up to 9), and keep doing so, so that saves keep the webs they had.
    if (o.source) p.source = o.source;
    else if (r.E > 0) p.source = (o.rules < 15 ? p.T > 62 || rng() < 0.2 : rng() < 0.5) ? (o.hot ? 'heat' : 'atp') : 'light';
    if (p.source === 'heat') p.T = Math.max(p.T, 58);
    // From rules 18 a complex paid with light is a bare reaction centre: its own core of pigment catches a little light, and pigment
    // antennae catch the rest. Before, each one came with an antenna of its own, as complexes in older webs and saves still do.
    if (p.source === 'light' && o.rules >= 18) p.rc = 1;
    if (o.rules >= 18 && movesElectrons(r)) p.fe = 1; // needs iron to build (ironOf)
    p.name = r.name;
  } else if (type === 'micro') {
    p.res = o.res !== undefined ? o.res : rng.weighted([...Array(o.past ? IX.h2 : NF).keys()], i => ((CHEM[i].since || 0) > (o.rules ?? 17) ? 0 : { h2: 1.2, glc: 4, aa: 4, no3: 3, nh3: 2.5, o2: 2, so4: 1.6, ace: 2, co2: 1.6, h2s: 1.6, fa: 1.6 }[CHEM[i].id] || 0.5));
    p.cap = Math.round(rng.range(16, 24) * size * tier);
    p.name = CHEM[p.res].name + ' microcompartment';
  } else if (type === 'antenna') { // pigment-holding proteins, like a cyanobacterium's phycobilisomes or a green sulfur bacterium's chlorosome
    p.ant = pct(o.ant || rng.range(0.75, 1.25) * (1.1 + size * 0.84) * tier); // twice an enzyme's rate: pigment gathers light cheaply
    p.name = 'Pigment antenna';
  } else if (type === 'plasmid') {
    p.cap = pct(rng.range(2.6, 3.8) * size * tier);
    p.mp = Math.round(rng.range(6, 9) * (0.6 + size * 0.35) * tier);
    p.name = 'Plasmid';
  } else if (type === 'virus') {
    p.on = o.on; p.fit = o.fit; p.hold = Math.round(o.hold || rng.range(25, 55)); // the kind of complex it fits, whose version of it, and the seconds it stays inside
    p.name = 'Virus';
  }
  const base = { movement: 2.4, secretion: 2.2, attachment: 1.2, enzyme: 1.5, micro: 1, plasmid: 0.4, antenna: 1, virus: 0.4, phago: 6 }[type];
  p.cx = pct(base + size * 0.5 + far * 0.12);
  return p;
}

export const rxOf = p => RX[p.rx];
// What a complex's reaction needs, at the temperature the complex likes best, wherever it is: the water's own temperature only changes how well it works
export const energyOf = p => energyAt(rxOf(p), p.T);
// Which surface complex this is to a virus. A virus fits one kind, and of that only one lineage's version, by its seed. And what to call that
export const socket = p => p.type === 'enzyme' ? p.rx : p.type === 'movement' || p.type === 'attachment' ? p.kind : p.type === 'secretion' ? p.agent : null;
export const socketName = k => RX[k] ? RX[k].name : AGENTS[k] ? AGENTS[k].name + ' secretor' : k[0].toUpperCase() + k.slice(1);
export const placeCost = p => Math.round(5 + p.size * 4);

// One-line facts for cards and tooltips
// Iron, from rules 18: the iron–sulfur clusters and haems of nearly every complex that moves electrons from one compound to another
// (p.fe). Units of iron a copy of one needs, by its size. One that moves no electrons, as one that only ferments sugar to acetate, needs
// none, as lactic acid bacteria need none. Complexes from before keep without.
export const FE_PER = 0.6;
export const ironOf = p => (p.fe ? FE_PER * p.size : 0);

export function facts(p, html = false) {
  const f = [];
  if (p.type === 'movement') f.push(['Force', p.force.toFixed(2) + ' pN']);
  if (p.type === 'secretion') f.push(['Agent', AGENTS[p.agent].name], ['Potency', '×' + p.power.toFixed(2)]);
  if (p.type === 'attachment') f.push(['Reach', p.reach.toFixed(1) + ' µm'], ['Grip', p.grip.toFixed(2)]);
  if (p.type === 'enzyme') {
    const E = energyOf(p), at = ' at ' + p.T + ' °C';
    f.push(['Rate', p.rate.toFixed(2) + ' /s']);
    f.push(E <= 0 ? ['Releases', (-E).toFixed(2) + ' MJ/mol' + at + ' (' + (-E * ATP_PER_MJ).toFixed(1) + ' ATP)'] : p.source === 'light' ? ['Needs', E.toFixed(2) + ' MJ/mol' + at + ' from light'] : ['Costs', (E * ATP_PER_MJ).toFixed(1) + ' ATP (' + E.toFixed(2) + ' MJ/mol' + at + ')']);
    const pg = pigmentOf(p); if (pg && !p.rc) f.push(['Pigment', PIGMENTS[pg].name + ', with ' + PIGMENTS[pg].ant[0].toLowerCase() + PIGMENTS[pg].ant.slice(1)]);
    const r = rxOf(p), rad = r.re.concat(r.pr).filter(([i]) => CHEM[i].rad).map(([i]) => symbol(i, html)).join(', ');
    if (p.rc) f.push(['Pigment', (pg ? PIGMENTS[pg].name + ', which catches ' : 'Its own catches ') + Math.round(CORE * 100) + '% of the ' + (p.rate * E / r.norm).toFixed(2) + ' MJ/s of light it can use']);
    if (p.fe) f.push(['Iron', ironOf(p).toFixed(2) + ' each copy, in its iron–sulfur clusters and haems']);
    if (r.toll > 0) f.push(['Shield', r.toll.toFixed(2) + ' MJ/mol of that (' + (r.toll * ATP_PER_MJ).toFixed(1) + ' ATP), keeping ' + rad + ' from its electrons']);
  }
  if (p.type === 'virus') f.push(['Fits', socketName(p.on)], ['Bursts a cell after', p.hold + ' s']);
  if (p.type === 'micro') f.push(['Stores', '+' + p.cap + ' ' + symbol(p.res, html)]);
  if (p.type === 'antenna') f.push(['Catches', caught(SUN, p.ant).toFixed(2) + ' MJ/s of light in full sun']);
  if (p.type === 'plasmid') f.push(['Mutation points', '+' + p.mp + ' each generation'], ['Carries', (p.cap * 0.055).toFixed(2) + ' Mbp of genes']);
  f.push(['Size', p.size.toFixed(1)], ['Likes', p.T + ' ± ' + p.Tw + ' °C, pH ' + p.pH.toFixed(1) + ' ± ' + p.pHw.toFixed(1)], ['Complexity', p.cx.toFixed(1)]);
  return f;
}
export { formula };

// ---- Starting organisms --------------------------------------------------
const part = (type, o, seed) => makePart(type, { ring: 0, ...o }, Rng('start' + type + seed));
const E = (rx, rate, T, pH, size, source) => part('enzyme', { rx, rate, T, pH, size, source }, rx);
export const STARTS = [
  {
    id: 'acetogen', ...START_TEXT.protobiont, tag: 'Carried over from the last stage', biome: 'alkaline',
    hue: 172, mp: 0, wall: { ...BARE_WALL },
    parts: [E('co2+h2>ace+h2o', 1.9, 60, 8.8, 1.8)], put: [[0, 0.12], [0, 0.62]],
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
    id: 'heterotroph', ...START_TEXT.heterotroph, tag: 'Like Alteromonas', biome: 'open', era: 'oxic', // it breathes oxygen, so it begins after the Great Oxygenation
    hue: 215, mp: 0, wall: { type: 'peptidoglycan', nm: 10 },
    parts: [E('glc+o2>co2+h2o', 2, 25, 7.6, 2), part('movement', { kind: 'flagellum', force: 0.13, size: 2, T: 25, pH: 7.6 }, 'h')],
    put: [[0, 0.12], [0, 0.38], [1, 0.5]],
  },
  {
    id: 'sulfur', ...START_TEXT.sulfur, tag: 'Like Thioploca', biome: 'mat', era: 'oxic', // it breathes nitrate, which there is only once there is oxygen
    hue: 48, mp: 0, wall: { type: 'peptidoglycan', nm: 20 },
    parts: [E('h2s+no3>h2o+n2+so4', 1.8, 38, 6.4, 2.2), E('glc+nh3>aa+h2o', 1.1, 36, 6.8, 1.5), part('movement', { kind: 'flagellum', force: 0.14, size: 2, T: 36, pH: 6.6 }, 'c'), part('micro', { res: IX.no3, size: 2.2, T: 36, pH: 6.6 }, 'd')],
    put: [[0, 0.12], [0, 0.7], [1, 0.32], [2, 0.5], [3, 0]],
  },
];
// A start as games under these rules begin it. From rules 18, its complexes that move electrons need iron, and those paid with light
// are bare reaction centres, given pigment antennae to run as they did; webs and saves from before keep the start as it was.
const LATER = { phototroph: [part('antenna', { ant: 3, size: 1, T: 26, pH: 7.5 }, 'q'), 2] }, later = new Map();
export function startFor(s, rules) {
  if (!(rules >= 18)) return s;
  if (!later.has(s.id)) {
    const [antenna, n] = LATER[s.id] || [null, 0], k = s.parts.length;
    const parts = s.parts.map(p => (p.type !== 'enzyme' ? p : { ...p, ...(p.source === 'light' && { rc: 1 }), ...(movesElectrons(RX[p.rx]) && { fe: 1 }) }));
    later.set(s.id, { ...s, parts: antenna ? parts.concat(antenna) : parts, put: s.put.concat(Array(n).fill([k, 0])) });
  }
  return later.get(s.id);
}
// Starts that are no longer offered, for the saves that began with them
export const PAST_STARTS = [
  { id: 'protobiont', biome: 'open', hue: 172, mp: 120, wall: { type: 'peptidoglycan', nm: 6 }, parts: [E('glc>ace', 1.9, 32, 7.2, 1.8)], put: [[0, 0.12], [0, 0.62]] },
  {
    id: 'methanogen', biome: 'alkaline',
    hue: 268, mp: 0, wall: { type: 'peptidoglycan', nm: 16 },
    parts: [E('co2+h2>ch4+h2o', 2.4, 62, 8.8, 2), E('co2+h2>glc+h2o', 2.2, 60, 8.7, 2), E('co2+h2+nh3>aa+h2o', 2.3, 62, 8.7, 2), part('movement', { kind: 'archaellum', force: 0.12, size: 1.8, T: 62, pH: 8.6 }, 'b')],
    put: [[0, 0.07], [0, 0.35], [1, 0.22], [1, 0.8], [2, 0.65], [2, 0.93], [3, 0.5]],
  },
];
