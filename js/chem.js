// Chemistry. Every energy is a bond (atomization) energy in MJ/mol, as in the design table, so
//   energy needed by a reaction = sum(reactants) - sum(products)
// Checks out against nature: 6 CO2 + 6 H2O -> glucose + 6 O2 needs 2.77 MJ/mol (measured: 2.80).
import { clamp } from './util.js';

export const EL = ['C', 'H', 'N', 'O', 'S'];

// The first six are the design table (ammonia corrected to NH3: 1.16 MJ is three N-H bonds).
// The rest use the same bond-energy bookkeeping and exist so early-Earth metabolisms are possible.
export const CHEM = [
  { id: 'co2', name: 'Carbon dioxide', short: 'CO₂', a: { C: 1, O: 2 }, E: 1.60, gas: 1, col: '#a9c3c9' },
  { id: 'o2', name: 'Oxygen', short: 'O₂', a: { O: 2 }, E: 0.49, gas: 1, col: '#ff8a76' },
  { id: 'nh3', name: 'Ammonia', short: 'NH₃', a: { N: 1, H: 3 }, E: 1.16, gas: 1, col: '#6d9bff' },
  { id: 'glc', name: 'Glucose', short: 'C₆H₁₂O₆', a: { C: 6, H: 12, O: 6 }, E: 9.41, gas: 0, col: '#fbeeb0' },
  { id: 'aa', name: 'Amino acids', short: 'C₃H₇NO₂', a: { C: 3, H: 7, N: 1, O: 2 }, E: 5.04, gas: 0, col: '#d3a4ff' },
  { id: 'ace', name: 'Acetate', short: 'C₂H₄O₂', a: { C: 2, H: 4, O: 2 }, E: 3.21, gas: 0, col: '#ffb066' },
  { id: 'ch4', name: 'Methane', short: 'CH₄', a: { C: 1, H: 4 }, E: 1.65, gas: 1, col: '#7ce6c3' },
  { id: 'h2s', name: 'Hydrogen sulfide', short: 'H₂S', a: { H: 2, S: 1 }, E: 0.73, gas: 1, col: '#d3d948' },
  { id: 'so4', name: 'Sulfate', short: 'H₂SO₄', a: { H: 2, S: 1, O: 4 }, E: 2.44, gas: 0, col: '#d9a441' },
  { id: 'n2', name: 'Nitrogen', short: 'N₂', a: { N: 2 }, E: 0.94, gas: 1, col: '#8a90e6' },
  { id: 'no3', name: 'Nitrate', short: 'HNO₃', a: { H: 1, N: 1, O: 3 }, E: 1.57, gas: 0, col: '#f587bd' },
  // The smallest molecule there is: it slips through water and membranes faster than the rest, and vent water is
  // loaded with it (up to 16 mM), so each unit of concentration holds more.
  { id: 'h2', name: 'Hydrogen', short: 'H₂', a: { H: 2 }, E: 0.436, gas: 1, quick: 2.5, rich: 4, col: '#ffffff' },
  // Unlimited: the cell sits in it.
  { id: 'h2o', name: 'Water', short: 'H₂O', a: { H: 2, O: 1 }, E: 0.92, col: '#9adcf0' },
];
export const NF = 12; // number of limited compounds: these have a field in the world and a store in the cell
export const IX = Object.fromEntries(CHEM.map((c, i) => [c.id, i]));
export const ATP_PER_MJ = 11.5; // aerobic respiration then yields 32 ATP per glucose, the textbook figure
// The biological energy quantum: the smallest step a cell can bank or pay for, about one proton across the membrane, or a quarter of an ATP
export const QUANTUM = 0.25 / ATP_PER_MJ;

// Entropy, from each compound's mass alone. A dissolved molecule's entropy is mostly its freedom to wander, which the Sackur–Tetrode
// formula gives: S/R = (3/2) ln M + ln(1 / (n Λ³)) + 5/2, with n molecules to the cubic metre (here 1 mol/L) and Λ = h / √(2π u k T) the
// quantum wavelength of a molecule of one atomic mass unit. Water is free: the cell sits in it, so it counts for nothing. Water hems in
// small gases more than this allows, so reactions that give off hydrogen or carbon dioxide gain about twice what they would.
const MASS = { C: 12.011, H: 1.008, N: 14.007, O: 15.999, S: 32.06 };
const PLANCK = 6.62607015e-34, BOLTZMANN = 1.380649e-23, UNIT = 1.66053907e-27, PER_M3 = 6.02214076e26; // the last: molecules in a cubic metre at 1 mol/L
const GAS = 8.314462618e-6; // R, in MJ/(mol K)
export const ROOM = 298.15; // 25 °C, where bond energies are measured, and so where E holds
const wander = (M, T) => 1.5 * Math.log(M) - Math.log(PER_M3 * (PLANCK / Math.sqrt(2 * Math.PI * UNIT * BOLTZMANN * T)) ** 3) + 2.5;
export const ENTROPY = CHEM.map(c => (c.id === 'h2o' ? 0 : GAS * wander(Object.keys(c.a).reduce((m, e) => m + MASS[e] * c.a[e], 0), ROOM))); // MJ/(mol K)
// The energy a reaction needs at a temperature in °C. E holds at 25 °C, and away from it the entropy moves it, since dG/dT = -S. Each
// molecule's entropy itself grows as (3/2) R ln T, which the last term follows.
export const energyAt = (r, T) => { const K = T + 273.15; return r.E - r.dS * (K - ROOM) - 1.5 * GAS * r.dn * (K * Math.log(K / ROOM) - K + ROOM); };

// Known metabolisms, keyed reactants>products.
const KNOWN = {
  'co2+h2o>glc+o2': ['Oxygenic photosystem', 'Cyanobacteria'],
  'glc+o2>co2+h2o': ['Aerobic respiratory chain', 'Escherichia coli'],
  'co2+h2>ch4+h2o': ['Methyl-CoM reductase', 'Methanocaldococcus'],
  'co2+h2>ace+h2o': ['Wood–Ljungdahl complex', 'Acetobacterium woodii'],
  'ace>ch4+co2': ['Acetoclastic complex', 'Methanosarcina'],
  'glc>ace': ['Homoacetic fermentase', 'Moorella thermoacetica'],
  'ch4+o2>co2+h2o': ['Methane monooxygenase', 'Methylococcus'],
  'ch4+no3>co2+h2o+n2': ['Denitrifying methane oxidase', 'Methylomirabilis'],
  'ch4+so4>co2+h2o+h2s': ['Reverse methanogenase', 'ANME archaea'],
  'h2+so4>h2o+h2s': ['Sulfate reductase', 'Desulfovibrio'],
  'ace+so4>co2+h2o+h2s': ['Acetate–sulfate reductase', 'Desulfobacter'],
  'h2s+o2>so4': ['Sulfide oxidase', 'Thiobacillus'],
  'h2s+no3>h2o+n2+so4': ['Sulfide–nitrate oxidase', 'Thiomargarita'],
  'nh3+o2>h2o+no3': ['Ammonia monooxygenase', 'Nitrospira'],
  'nh3+no3>h2o+n2': ['Hydrazine synthase', 'Brocadia (anammox)'],
  'h2+no3>h2o+n2': ['Denitrification chain', 'Paracoccus'],
  'h2+no3>h2o+nh3': ['Nitrate ammonifier', 'Wolinella'],
  'h2+n2>nh3': ['Nitrogenase', 'Azotobacter'],
  'h2+o2>h2o': ['Knallgas hydrogenase', 'Aquifex'],
  'co2+h2o+h2s>glc+so4': ['Purple sulfur photosystem', 'Allochromatium'],
  'co2+h2>glc+h2o': ['Reverse Krebs complex', 'Chlorobium'],
  'glc+nh3>aa+h2o': ['Transaminase', 'nearly all cells'],
  'co2+h2+nh3>aa+h2o': ['Reductive aminase', 'Methanococcus'],
  'ace+o2>co2+h2o': ['Acetate oxidase', 'Pseudomonas'],
  'aa+o2>co2+h2o+nh3': ['Amino acid oxidase', 'Pseudomonas'],
  'glc+no3>co2+h2o+n2': ['Nitrate respiratory chain', 'Pseudomonas'],
  'glc+so4>co2+h2o+h2s': ['Sulfate respiratory chain', 'Desulfotomaculum'],
  'ace>glc': ['Glyoxylate shunt', 'Escherichia coli'],
  'h2o>h2+o2': ['Photosystem II core', 'Cyanobacteria'],
  'glc+h2o>co2+h2': ['Dark-fermentation hydrogenase', 'Thermotoga'],
  'glc>ch4+co2': ['Methanogenic consortium chain', 'anaerobic digesters'],
  'glc+h2o>ace+co2+h2': ['Hydrogen-evolving fermentase', 'Clostridium'],
};
// Real pathways with more than one way to balance, which the search below cannot pin down by itself: [compound, change]
const BY_HAND = [[['glc', -1], ['h2o', -2], ['ace', 2], ['co2', 2], ['h2', 4]]];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Smallest whole-number balance of a set of species, or null if there is not exactly one. Every species must take part, but the one at maybe may not.
function balance(set, maybe = -1) {
  const m = EL.map(e => set.map(i => CHEM[i].a[e] || 0));
  const k = set.length, piv = [];
  let row = 0;
  for (let c = 0; c < k && row < EL.length; c++) {
    let p = -1;
    for (let r = row; r < EL.length; r++) if (Math.abs(m[r][c]) > 1e-9 && (p < 0 || Math.abs(m[r][c]) > Math.abs(m[p][c]))) p = r;
    if (p < 0) continue;
    [m[row], m[p]] = [m[p], m[row]];
    const d = m[row][c];
    for (let j = 0; j < k; j++) m[row][j] /= d;
    for (let r = 0; r < EL.length; r++) if (r !== row) { const f = m[r][c]; if (f) for (let j = 0; j < k; j++) m[r][j] -= f * m[row][j]; }
    piv.push(c); row++;
  }
  if (piv.length !== k - 1) return null;
  const free = [...Array(k).keys()].find(c => !piv.includes(c));
  const v = Array(k).fill(0);
  v[free] = 1;
  piv.forEach((c, r) => { v[c] = -m[r][free]; });
  if (v.some((x, j) => j !== maybe && Math.abs(x) < 1e-9)) return null;
  for (let s = 1; s <= 120; s++) {
    const w = v.map(x => x * s);
    if (w.every(x => Math.abs(x - Math.round(x)) < 1e-6)) {
      const q = w.map(Math.round), g = q.reduce((a, b) => gcd(Math.abs(a), Math.abs(b)));
      return q.map(x => x / g);
    }
  }
  return null;
}

const VALUE = { glc: 9, aa: 8, nh3: 5, ace: 4, no3: 3.5, o2: 3, so4: 2.5, ch4: 2, h2s: 1.8, n2: 1, co2: 0.6, h2o: 0.1, h2: 0 };
const ROOT = { co2: 'carbon', o2: 'oxygen', nh3: 'ammonia', glc: 'glucose', aa: 'amino acid', ace: 'acetate', ch4: 'methane', h2s: 'sulfide', so4: 'sulfate', n2: 'dinitrogen', no3: 'nitrate', h2o: 'water', h2: 'hydrogen' };

// Oxidation states: hydrogen +1 and oxygen -2 unless they are H2 and O2, the amino group's nitrogen -3, and whatever balances the rest
const OX = CHEM.map(c => {
  const s = {}, els = Object.keys(c.a);
  if (els.length === 1) return { [els[0]]: 0 };
  if (c.a.H) s.H = 1; if (c.a.O) s.O = -2; if (c.a.N && c.a.C) s.N = -3;
  const rest = els.filter(e => !(e in s)), fixed = Object.keys(s).reduce((t, e) => t + s[e] * c.a[e], 0);
  if (rest.length === 1) s[rest[0]] = -fixed / c.a[rest[0]];
  return s;
});
// How many elements change oxidation state between the two sides
const charge = (l, e) => l.reduce((t, [i, n]) => t + n * (CHEM[i].a[e] || 0) * (OX[i][e] || 0), 0);
const redox = (re, pr) => EL.filter(e => Math.abs(charge(pr, e) - charge(re, e)) > 1e-9).length;

// onejob: judge the reaction by the one-job rules (see REACTIONS) rather than the hand rules from before
function makeReaction(set, q, dir, onejob) {
  const side = s => set.map((i, k) => [i, q[k] * dir * s]).filter(x => x[1] > 0).sort((a, b) => VALUE[CHEM[b[0]].id] - VALUE[CHEM[a[0]].id]);
  const re = side(-1), pr = side(1);
  const has = (l, id) => l.some(x => CHEM[x[0]].id === id);
  const ids = l => l.map(x => CHEM[x[0]].id).sort();
  const key = ids(re).join('+') + '>' + ids(pr).join('+');
  const known = KNOWN[key];
  const kept = l => l.filter(x => x[0] < NF), lim = l => kept(l).filter(x => x[0] !== IX.h2); // lim: leaving out hydrogen too, as the hand rules and the names do
  // Rule 3, one wire: a complex passes electrons from one donor to one acceptor, so at most two elements change oxidation state.
  // One element may be both ends, as when glucose splits into methane and carbon dioxide.
  if (onejob && !known && redox(re, pr) > 2) return null;
  if (!onejob && !lim(pr).length && key !== 'h2+o2>h2o') return null;
  if (!onejob && !lim(re).length && key !== 'h2o>h2+o2') return null;
  if (!onejob && !known) {
    // Chemically balanced, but nothing alive would do it: free hydrogen beside oxygen, and similar.
    if (has(re, 'o2') && (has(pr, 'h2') || has(re, 'h2'))) return null;
    if (has(pr, 'o2') && (!has(re, 'h2o') || has(re, 'h2') || has(pr, 'h2'))) return null;
    if (lim(re).length > 3 || lim(pr).length > 3 || re.length > 3 || pr.length > 3) return null;
    if (Math.max(...lim(re).concat(lim(pr)).map(x => x[1])) > 8) return null;
    if (lim(re).length + lim(pr).length > 4) return null;
    if (has(re, 'n2') && has(re, 'o2')) return null;
    if (has(re, 'no3') && has(pr, 'h2')) return null;
  }
  const sum = l => l.reduce((s, [i, n]) => s + CHEM[i].E * n, 0);
  const E = sum(re) - sum(pr);
  if (Math.abs(E) < (onejob ? QUANTUM : 0.004)) return null;
  const most = f => Math.max(...f(re).concat(f(pr)).map(x => x[1])), bits = f => f(re).concat(f(pr)).reduce((m, x) => m | (1 << x[0]), 0);
  if (!onejob && Math.abs(E) / most(lim) > 1.2) return null;
  const mainP = pr[0][0];
  let name = known && known[0];
  if (!name) {
    const donor = lim(re).find(x => !['no3', 'so4', 'o2'].includes(CHEM[x[0]].id)) || re[0];
    const R = ROOT[CHEM[donor[0]].id], P = ROOT[CHEM[mainP].id];
    if (has(re, 'o2')) name = R + ' oxidase';
    else if (['no3', 'so4'].some(x => has(re, x) && lim(re).length > 1)) name = R + ' ' + (has(re, 'no3') ? 'nitrate' : 'sulfate') + ' oxidoreductase';
    else if (has(re, 'h2')) name = R + '–' + P + ' reductase';
    else if (has(pr, 'h2')) name = R + ' dehydrogenase';
    else if (lim(re).length === 1 && lim(pr).length > 1) name = R + ' lyase';
    else name = P + ' synthase';
    name = name[0].toUpperCase() + name.slice(1);
  }
  // norm: the busiest compound's share, so a rate counts molecules handled. mask: which compounds take part.
  // past: the same two from when hydrogen was unlimited, which webs grown then still go by.
  // atp: what a downhill run banks. price: what an uphill run costs when ATP pays for it, the same rate of exchange, so no loop of the two gains anything.
  // dS: the entropy it makes, at 25 °C, and dn: the molecules it makes, both leaving out water (see energyAt).
  const tally = f => kept(pr).reduce((t, [i, n]) => t + f(i) * n, 0) - kept(re).reduce((t, [i, n]) => t + f(i) * n, 0);
  return { key, name, mask: bits(kept), norm: most(kept), past: { mask: bits(lim), norm: most(lim) }, who: known ? known[1] : null, re, pr, reL: kept(re), prL: kept(pr), E, mainP, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ, dS: tally(i => ENTROPY[i]), dn: tally(() => 1) };
}

// The two lists share each reaction they both have, so that it is the same reaction whichever list it came from
const made = new Map(), once = r => (!r ? null : made.get(r.key) || (made.set(r.key, r), r));
const byHand = onejob => BY_HAND.map(l => once({ ...makeReaction(l.map(x => IX[x[0]]), l.map(x => x[1]), 1, onejob), late: 1 }));

// Every reaction a complex can run: each balanced set of compounds, both ways round, that is one complex's job.
//   1. The cell sits in water, so water is free: the compounds must balance in exactly one way however much water is added. Where water
//      opens a second way, the reaction is two smaller ones side by side, each lacking one of its compounds, with nothing passing between
//      them, and two such jobs gain nothing from sharing a complex. So a reaction has at most as many compounds as it has elements, and
//      hydrogen meets oxygen only in the Knallgas hydrogenase and Photosystem II core, since alone they balance with water.
//   2. Nothing else is free: hydrogen counts like any other compound.
//   3. One wire, in makeReaction.
//   And it must release or need at least the biological energy quantum.
export const REACTIONS = (() => {
  const out = [], order = [...CHEM.keys()].filter(i => i !== IX.h2o), n = order.length; // this order decides which web a seed grows
  const rec = (start, set) => {
    if (set.length) {
      const s = set.concat(IX.h2o), q = balance(s, s.length - 1);
      if (q) for (const d of [1, -1]) { const r = once(makeReaction(s, q, d, true)); if (r) out.push(r); }
    }
    if (set.length < EL.length) for (let i = start; i < n; i++) rec(i + 1, set.concat(order[i]));
  };
  rec(0, []);
  return out.concat(byHand(true));
})();
// The list from before, by hand rules, which webs grown then (rules up to 10) still draw from
export const PAST_REACTIONS = (() => {
  const out = [], order = [...CHEM.keys()].filter(i => i !== IX.h2).concat(IX.h2), n = order.length; // this order decides which web a seed grows
  const rec = (start, set) => {
    if (set.length >= 2) {
      const q = balance(set);
      if (q) for (const d of [1, -1]) { const r = once(makeReaction(set, q, d, false)); if (r) out.push(r); }
    }
    if (set.length < 5) for (let i = start; i < n; i++) rec(i + 1, set.concat(order[i]));
  };
  rec(0, []);
  return out.concat(byHand(false));
})();
export const RX = Object.fromEntries(PAST_REACTIONS.concat(REACTIONS).map(r => [r.key, r]));

// A compound's formula. As HTML it says which chemical it is when you point at it.
export const symbol = (i, html = false) => (html ? `<abbr title="${CHEM[i].name}" style="--c:${CHEM[i].col}">${CHEM[i].short}</abbr>` : CHEM[i].short);
export function formula(r, html = false) {
  const side = l => l.map(([i, n]) => (n > 1 ? n + ' ' : '') + symbol(i, html)).join(' + ');
  return side(r.re) + ' → ' + side(r.pr);
}

// Heat no longer pays for uphill reactions. Webs grown when it did (rules up to 9) still pick their complexes by how hard it
// would have driven them, from ~45 °C up, so that those saves keep the webs they had.
export const heatDrive = T => clamp((T - 42) / 45);
// How usable an uphill reaction counts as anywhere, light or not, since ATP can always pay for it
export const BOUGHT = 0.3;
