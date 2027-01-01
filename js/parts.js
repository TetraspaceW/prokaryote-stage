// Macromolecular complexes, and the organisms a lineage can start from.
import { Rng, clamp } from './util.js';
import { CHEM, IX, RESOURCES, REACTIONS, RX, formula, symbol, BOUGHT, ATP_PER_MJ, energyAt, referenceEnergy, isNeutral } from './chem.js';
import { BIOMES, lit, CORE, caught, SUN, photonCost, photoATP } from './biomes.js';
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
  // V. cholerae scavenges external lipids via surface-bound VolA [@Pride2013].
  // We model this as a secreted enzyme that releases lipids into shared water.
  lipase: { name: 'Lipase', noun: 'digestive enzyme', col: '#ffc964', does: 'Digests membrane flakes into lipids.', cost: { aa: 0.8, atp: 1.6 }, debrisOnly: true },
  // Extracellular DNA digestion [@Pressler2019] can supply phosphate [@McDonough2016].
  // The game represents the recovered material as nucleotide units.
  nuclease: { name: 'Nuclease', noun: 'digestive enzyme', col: '#64e1e3', does: 'Digests DNA flakes into nucleotides.', cost: { aa: 0.8, atp: 1.6 }, debrisOnly: true },
  slime: { name: 'Exopolysaccharide', noun: 'slime', col: '#a5e8dc', does: 'A slime capsule: soaks up toxins for a while and bogs down cells that swim into it.', cost: { glc: 2, atp: 1.5 } },
};

export const offensive = agent => agent !== 'slime' && !AGENTS[agent].debrisOnly;

const pct = v => Math.round(v * 100) / 100;
const KNOWN_W = r => (r.known ? 7 : 0.35);

// How alike two reactions are (shared species), so related enzymes sit together on the web.
const shares = (a, b) => { let m = a.mask & b.mask, n = 0; while (m) { m &= m - 1; n++; } return n; };

// How far a reaction could go in one biome, as webs judge it: by its light alone, since what a biome's water holds changes over a game
// (planet.js); what a start can find there is checked once, when its web is chosen (usable, web.js)
// Both tables are in biome order. Light suitability is shared by every
// candidate web, only the weights of the neighbouring waters change.
const runs = REACTIONS.map(r => BIOMES.map(b => r.E < 0 ? 1 : Math.max(lit(r, b.light), BOUGHT)));
export const waters = (T, pH) => {
  const weights = BIOMES.map(b => Math.exp(-0.5 * (((T - b.T) / 14) ** 2 + ((pH - b.pH) / 1.2) ** 2)) + 1e-9);
  const sum = weights.reduce((s, a) => s + a, 0);
  return weights.map(a => a / sum);
};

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
      r = rng.weighted(REACTIONS, (q, i) => {
        let w = KNOWN_W(q);
        for (const n of near) { if (n === q) w *= 0.12; else w *= 1 + shares(n, q) * 0.45; }
        if (q.E < 0) w *= 1.5;
        if (o.water) {
          let light = 0;
          for (let j = 0; j < o.water.length; j++) light += o.water[j] * runs[i][j];
          w *= 0.1 + Math.min(1, 3 * light);
        }
        return w;
      });
    }
    p.rx = r.key;
    p.rate = pct(o.rate || rng.range(0.75, 1.25) * (0.55 + size * 0.42) * tier);
    // Paid with light or with ATP, as likely one as the other, wherever the complex likes to be
    if (o.source) p.source = o.source;
    else if (r.E > 0) p.source = rng() < 0.5 ? 'atp' : 'light';
    p.name = enzymeName(p);
  } else if (type === 'micro') {
    p.res = o.res !== undefined ? o.res : rng.weighted([...RESOURCES.keys()], i => ({ h2: 1.2, glc: 4, aa: 4, no3: 3, nh3: 2.5, o2: 2, so4: 1.6, ace: 2, co2: 1.6, h2s: 1.6, fa: 1.6 }[CHEM[i].id] || 0.5));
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
// The catalogue shows the price at the enzyme's optimum. In a cell,
// the same ambient thermodynamic bound applies to every enzyme. Signed
// costs are positive for purchases and negative for yields. Keep any
// extra cost or lost yield of the evolved coupling, so opposite reactions
// with different optima cannot bank ATP from a closed cycle.
export function energyOf(p, T = p.T, nominal = energyAt(rxOf(p), p.T)) {
  return T === p.T ? nominal : Math.max(nominal, energyAt(rxOf(p), T));
}
// Near-neutral reactions use ATP at every temperature. Other light-driven enzymes keep their source.
export const byLight = p => p.source === 'light' && !isNeutral(rxOf(p));
export function payment(p, T = p.T, E) {
  if (p.type !== 'enzyme' || (E ?? energyOf(p, T)) <= 0) return '';
  return byLight(p) ? 'light' : 'ATP';
}
export const coreShare = (r, light, E) => clamp(caught(light, CORE) * r.norm / photonCost(r, E));
function namingOf(p) {
  const r = rxOf(p);
  return r.ligase && p.source === 'atp' && energyOf(p) > 0 ? r.ligase : r;
}
export function enzymeName(p) {
  const r = namingOf(p);
  return p.source === 'light' && r.lightName ? r.lightName : r.name;
}

// Which surface complex this is to a virus. A virus fits one kind, and of that only one lineage's version, by its seed. And what to call that
export const socket = p => p.type === 'enzyme' ? p.rx : p.type === 'movement' || p.type === 'attachment' ? p.kind : p.type === 'secretion' ? p.agent : null;
export const socketName = k => RX[k] ? RX[k].name : AGENTS[k] ? AGENTS[k].name + ' secretor' : k[0].toUpperCase() + k.slice(1);
export const placeCost = p => Math.round(5 + p.size * 4);

// One-line facts for cards and tooltips
// A complex paid with light is a bare reaction centre: its own core of pigment catches a little light, and pigment antennae catch the
// rest (share, cell.js)
export const centre = p => p.type === 'enzyme' && p.source === 'light';

export function facts(p, html = false, T = p.T) {
  const f = [];
  if (p.type === 'movement') f.push(['Force', p.force.toFixed(2) + ' pN']);
  if (p.type === 'secretion') f.push(['Agent', AGENTS[p.agent].name], ['Potency', '×' + p.power.toFixed(2)]);
  if (p.type === 'attachment') f.push(['Reach', p.reach.toFixed(1) + ' µm'], ['Grip', p.grip.toFixed(2)]);
  if (p.type === 'enzyme') {
    const r = rxOf(p);
    const E = energyOf(p, T), at = ' at ' + (+T.toFixed(1)) + ' °C', own = referenceEnergy(r);
    const source = payment(p, T, E);
    f.push(['Rate', p.rate.toFixed(2) + ' /s']);
    if (isNeutral(r)) f.push(['Costs', (E * ATP_PER_MJ).toFixed(1) + ' ATP, a quarter for each unit of rate. At 25 °C it ' + (own < 0 ? 'releases ' : 'needs ') + Math.abs(own).toFixed(2) + ' MJ/mol, too little to bank or to go']);
    else f.push(E <= 0 ? ['Releases', (-E).toFixed(2) + ' MJ/mol' + at + ' (' + (-E * ATP_PER_MJ).toFixed(1) + ' ATP)'] : source === 'light' ? ['Needs', photonCost(r, E).toFixed(2) + ' MJ/mol' + at + ' from light'] : ['Costs', (E * ATP_PER_MJ).toFixed(1) + ' ATP (' + E.toFixed(2) + ' MJ/mol' + at + ')']);
    const rad = r.re.concat(r.pr).filter(([i]) => CHEM[i].rad).map(([i]) => symbol(i, html)).join(', ');
    const pg = pigmentOf(p);
    if (source === 'light') {
      const share = 100 * coreShare(r, SUN, E), percent = Number(share.toPrecision(2));
      const power = p.rate * photonCost(r, E) / r.norm;
      f.push(['Pigment', (pg ? PIGMENTS[pg].name + ', which catches ' : 'Its own catches ') + percent + '% of the ' + power.toFixed(2) + ' MJ/s needed at full rate in full sun']);
      if (photoATP(r)) f.push(['Light yield', +photoATP(r).toFixed(2) + ' ATP per reaction. Idle centres can also use light to make ATP.']);
    }
    if (r.oxygenSensitive) f.push(['Oxygen', 'Free oxygen in the cell slows this reaction']);
    if (r.oxygenCost) f.push(['Oxygen shielding', 'Up to ' + r.oxygenCost.toFixed(1) + ' extra ATP per reaction as free oxygen rises']);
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
    // Potential acetogens at Lost City [@Brazelton2022]. The Hadean habitat is a hypothesis.
    id: 'acetogen', ...START_TEXT.acetogen, tag: 'Carried over from the last stage', biome: 'alkaline', era: 'hadean',
    hue: 172, mp: 0, wall: { ...BARE_WALL },
    parts: [E('co2+h2>ace+h2o', 1.9, 60, 8.8, 1.8)], put: [[0, 0.12], [0, 0.62]],
  },
  {
    // One real acetogen can use both this sugar route and the Protocell's gas route [@Pierce2008].
    id: 'fermenter', ...START_TEXT.fermenter, tag: 'Like Clostridium', biome: 'mud',
    hue: 18, mp: 0, wall: { type: 'peptidoglycan', nm: 6 },
    parts: [E('glc>ace', 2.2, 34, 7.1, 2), part('movement', { kind: 'flagellum', force: 0.13, size: 2, T: 32, pH: 7.2 }, 'a'),
      part('secretion', { agent: 'glycosidase', size: 1.5, T: 34, pH: 7.1 }, 'sugar')],
    put: [[0, 0.1], [1, 0.5], [2, 0.72]],
  },
  {
    // Cyanobacteria can also respire the carbon they fix in daylight [@McNeely2011].
    id: 'phototroph', ...START_TEXT.phototroph, tag: 'Like the first cyanobacteria', biome: 'shallows',
    hue: 140, mp: 0, wall: { type: 'peptidoglycan', nm: 24 },
    parts: [E('co2+h2o>glc+o2', 2.3, 26, 7.6, 2.4, 'light'), E('glc+o2>co2+h2o', 1.5, 26, 7.5, 1.8), E('glc+nh3>aa+h2o', 1.3, 27, 7.4, 1.5), part('antenna', { ant: 3, size: 1, T: 26, pH: 7.5 }, 'q'),
      E('glc>co2+fa+h2o', 1.3, 27, 7.4, 1.5)],
    put: [[0, 0.08], [0, 0.4], [0, 0.72], [1, 0.24], [2, 0.88], [3, 0], [3, 0], [4, 0.56]],
  },
  {
    // Alteromonas thrives on local pulses of organic matter [@Gonzaga2012].
    id: 'heterotroph', ...START_TEXT.heterotroph, tag: 'Like Alteromonas', biome: 'open', era: 'oxic', // it breathes oxygen, so it begins after the Great Oxygenation
    hue: 215, mp: 0, wall: { type: 'peptidoglycan', nm: 10 },
    parts: [E('glc+o2>co2+h2o', 2, 25, 7.6, 2), part('movement', { kind: 'flagellum', force: 0.13, size: 2, T: 25, pH: 7.6 }, 'h')],
    put: [[0, 0.12], [0, 0.38], [1, 0.5]],
  },
  {
    // Thioploca stores nitrate and uses it to oxidize sulfide [@Otte1999].
    id: 'sulfur', ...START_TEXT.sulfur, tag: 'Like Thioploca', biome: 'mat', era: 'oxic',
    hue: 48, mp: 0, wall: { type: 'peptidoglycan', nm: 20 },
    parts: [E('h2o+h2s+no3>nh3+so4', 1.8, 38, 6.4, 2.2), E('glc+nh3>aa+h2o', 1.1, 36, 6.8, 1.5), part('movement', { kind: 'flagellum', force: 0.14, size: 2, T: 36, pH: 6.6 }, 'c'), part('micro', { res: IX.no3, size: 2.2, T: 36, pH: 6.6 }, 'd')],
    put: [[0, 0.12], [0, 0.7], [1, 0.32], [2, 0.5], [3, 0]],
  },
];
