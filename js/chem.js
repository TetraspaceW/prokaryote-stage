// Chemistry. Every energy is a bond (atomization) energy in MJ/mol, as in the design table, so
//   energy needed by a reaction = sum(reactants) - sum(products)
// Checks out against nature: 6 CO2 + 6 H2O -> glucose + 6 O2 needs 2.77 MJ/mol (measured: 2.80).

export const EL = ['C', 'H', 'N', 'O', 'S', 'P'];

// The first six are the design table (ammonia corrected to NH3: 1.16 MJ is three N-H bonds).
// The rest use the same bond-energy bookkeeping and exist so early-Earth metabolisms are possible.
// w: width in Å, the narrowest hole the molecule passes through. For small molecules this is the measured kinetic diameter, from how
// they pass molecular sieves; for the big ones it is the width of a ball of their volume, summed from their atoms, which no channel
// sorts finely anyway, save the fatty acid, whose chain threads through as an alkane does. rad: a radical, with unpaired electrons, as
// oxygen has two (see rule 4).
// look: the colour a compound starts from; col is where tools/palette.mjs settled it, near its look (run it after adding one).
const compounds = [
  { id: 'co2', name: 'Carbon dioxide', root: 'carbon dioxide', short: 'CO₂', a: { C: 1, O: 2 }, E: 1.60, w: 3.30, gas: 1, look: '#000000', col: '#7d9f75' },
  { id: 'o2', name: 'Oxygen', root: 'oxygen', short: 'O₂', a: { O: 2 }, E: 0.49, w: 3.46, rad: 1, gas: 1, look: '#ff0000', col: '#fc648a' },
  { id: 'nh3', name: 'Ammonia', root: 'ammonia', short: 'NH₃', a: { N: 1, H: 3 }, E: 1.16, w: 2.60, gas: 1, look: '#0000ff', col: '#b87cf4' },
  { id: 'glc', name: 'Glucose', root: 'glucose', short: 'C₆H₁₂O₆', a: { C: 6, H: 12, O: 6 }, E: 9.41, w: 6.7, gas: 0, look: '#ffffff', col: '#fed7be' },
  { id: 'aa', name: 'Amino acids', root: 'amino acid', short: 'C₃H₇NO₂', a: { C: 3, H: 7, N: 1, O: 2 }, E: 5.04, w: 5.5, gas: 0, look: '#ff00ff', col: '#ff36fe' },
  { id: 'ace', name: 'Acetate', root: 'acetate', short: 'C₂H₄O₂', a: { C: 2, H: 4, O: 2 }, E: 3.21, w: 4.8, gas: 0, look: '#ff8000', col: '#fa6a0a' },
  { id: 'ch4', name: 'Methane', root: 'methane', short: 'CH₄', a: { C: 1, H: 4 }, E: 1.65, w: 3.80, gas: 1, look: '#000000', col: '#cd849d' },
  { id: 'h2s', name: 'Hydrogen sulfide', root: 'sulfide', short: 'H₂S', a: { H: 2, S: 1 }, E: 0.73, w: 3.60, gas: 1, look: '#ffff00', col: '#b2fa0a' },
  { id: 'so4', name: 'Sulfate', root: 'sulfate', short: 'H₂SO₄', a: { H: 2, S: 1, O: 4 }, E: 2.44, w: 4.9, gas: 0, look: '#ffff00', col: '#fad919', renew: 600 }, // the sea's vast store tops it up fast
  { id: 'n2', name: 'Nitrogen', root: 'dinitrogen', short: 'N₂', a: { N: 2 }, E: 0.94, w: 3.64, gas: 1, look: '#0000ff', col: '#c2b4f8' },
  { id: 'no3', name: 'Nitrate', root: 'nitrate', short: 'HNO₃', a: { H: 1, N: 1, O: 3 }, E: 1.57, w: 4.4, gas: 0, look: '#0000ff', col: '#0ca6e9' },
  // The smallest molecule there is: it slips through water and membranes faster than the rest, and vent water is
  // loaded with it (up to 16 mM), so each unit of concentration holds more.
  { id: 'h2', name: 'Hydrogen', root: 'hydrogen', short: 'H₂', a: { H: 2 }, E: 0.436, w: 2.89, gas: 1, quick: 2.5, rich: 4, look: '#ffffff', col: '#8ae5f5' },
  // Palmitic acid stands for all of them, as alanine does for amino acids: the commonest in bacterial membranes, cyanobacteria's
  // included. Its bonds are acetate's and fourteen more CH2 links, each a C-C bond (0.347) and two C-H (0.4125, as in methane).
  { id: 'fa', name: 'Fatty acids', root: 'fatty acid', short: 'C₁₆H₃₂O₂', a: { C: 16, H: 32, O: 2 }, E: 19.62, w: 4.3, gas: 0, look: '#f3e3b0', col: '#d3faa3' }, // the membrane's colour, as cells are drawn
  // Phosphoric acid: a P=O bond (0.544), three P-O (0.335) and three O-H (0.46). Rocks give it up slowly, so most water has little.
  // Orange, phosphorus's colour in molecule diagrams (CPK), as oxygen is red and nitrogen blue.
  { id: 'pho', name: 'Phosphate', root: 'phosphate', short: 'H₃PO₄', a: { H: 3, P: 1, O: 4 }, E: 2.93, w: 5.0, gas: 0, look: '#ffa500', col: '#fcce64' },
  // Adenosine monophosphate stands for all of them, as alanine does for amino acids. Its bonds are phosphate's with one O-H given up to
  // ribose, ribose's (four C-C, five C-O, two O-H, six C-H) and adenine's (three C=N at 0.615, a C=C at 0.614, a C-C, seven C-N at 0.305
  // counting the one to ribose, two N-H and two C-H), 15.58 in all, and about 0.21 for adenine's two aromatic rings (benzene's one gets 0.15).
  // Gold, the colour of the genome's DNA, as cells are drawn.
  { id: 'nuc', name: 'Nucleotides', root: 'nucleotide', short: 'C₁₀H₁₄N₅O₇P', a: { C: 10, H: 14, N: 5, O: 7, P: 1 }, E: 15.79, w: 8.0, gas: 0, look: '#ffd84a', col: '#c49031' },
  // Unlimited: the cell sits in it.
  { id: 'h2o', unlimited: true, name: 'Water', root: 'water', short: 'H₂O', a: { H: 2, O: 1 }, E: 0.92, w: 2.65, look: '#00ffff', col: '#0bdaa6' },
];
// Put stored compounds first so chemical indices also address cell stores and world fields.
export const RESOURCES = compounds.filter(c => !c.unlimited);
const unlimited = compounds.filter(c => c.unlimited);
export const CHEM = RESOURCES.concat(unlimited);
export const HOLDS = RESOURCES.map(c => 4 * (c.rich || 1)); // units of each compound in one grid square of the world at concentration 1, times its biome's food
export const IX = Object.fromEntries(CHEM.map((c, i) => [c.id, i]));
export const ATP_PER_MJ = 11.5; // aerobic respiration then yields 32 ATP per glucose, the textbook figure
// The biological energy quantum: the smallest step a cell can bank or pay for, about one proton across the membrane, or a quarter of an ATP
export const QUANTUM = 0.25 / ATP_PER_MJ;

// Entropy, from each compound's mass alone. A dissolved molecule's entropy is mostly its freedom to wander, which the Sackur–Tetrode
// formula gives: S/R = (3/2) ln M + ln(1 / (n Λ³)) + 5/2, with n molecules to the cubic metre (here 1 mol/L) and Λ = h / √(2π u k T) the
// quantum wavelength of a molecule of one atomic mass unit. Water is free: the cell sits in it, so it counts for nothing. Water hems in
// small gases more than this allows, so reactions that give off hydrogen or carbon dioxide gain about twice what they would.
const MASS = { C: 12.011, H: 1.008, N: 14.007, O: 15.999, S: 32.06, P: 30.974 };
const PLANCK = 6.62607015e-34, BOLTZMANN = 1.380649e-23, UNIT = 1.66053907e-27, PER_M3 = 6.02214076e26; // the last: molecules in a cubic metre at 1 mol/L
const GAS = 8.314462618e-6; // R, in MJ/(mol K)
export const ROOM = 298.15; // 25 °C, where bond energies are measured, and so where E holds
const wander = (M, T) => 1.5 * Math.log(M) - Math.log(PER_M3 * (PLANCK / Math.sqrt(2 * Math.PI * UNIT * BOLTZMANN * T)) ** 3) + 2.5;
export const ENTROPY = CHEM.map(c => (c.unlimited ? 0 : GAS * wander(Object.keys(c.a).reduce((m, e) => m + MASS[e] * c.a[e], 0), ROOM))); // MJ/(mol K)

// The energy at 25 °C, including shielding, determines how the reaction is powered for every complex.
export const referenceEnergy = r => r.E + r.toll;
export const isNeutral = r => Math.abs(referenceEnergy(r)) < QUANTUM * r.norm;

// The energy a reaction itself needs at a temperature in °C. E holds at 25 °C, and away from it the entropy moves it, since dG/dT = -S.
// Each molecule's entropy itself grows as (3/2) R ln T, which the last term follows.
export const ownEnergyAt = (r, T) => { const K = T + 273.15; return referenceEnergy(r) - r.dS * (K - ROOM) - 1.5 * GAS * r.dn * (K * Math.log(K / ROOM) - K + ROOM); };
// Only the seeded web's light test uses the raw threshold at the preferred temperature.
export const neutralAt = (r, T) => Math.abs(ownEnergyAt(r, T)) < QUANTUM * r.norm;

// Near-neutral reactions cost one quantum of ATP per unit of rate. For the others, adaptation can
// reduce the yield or cost to that minimum while keeping the sign of the reference energy.
export function energyAt(r, T) {
  const step = QUANTUM * r.norm;
  if (isNeutral(r)) return step;
  const E = ownEnergyAt(r, T);
  return referenceEnergy(r) < 0 ? Math.min(E, -step) : Math.max(E, step);
}

// Known metabolisms, keyed reactants>products.
// Reaction name, example organism and optionally a name for light-powered complexes.
const KNOWN = {
  'co2+h2o>glc+o2': ['Oxygen-evolving glucose synthase', 'Cyanobacteria', 'Oxygenic photosystem'],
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
  'co2+h2o+h2s>glc+so4': ['Sulfide-driven glucose synthase', 'Allochromatium', 'Purple sulfur photosystem'],
  'co2+h2>glc+h2o': ['Reverse Krebs complex', 'Chlorobium'],
  'glc+nh3>aa+h2o': ['Transaminase', 'nearly all cells'],
  'co2+h2+nh3>aa+h2o': ['Reductive aminase', 'Methanococcus'],
  'ace+o2>co2+h2o': ['Acetate oxidase', 'Pseudomonas'],
  'aa+o2>co2+h2o+nh3': ['Amino acid oxidase', 'Pseudomonas'],
  'glc+no3>co2+h2o+n2': ['Nitrate respiratory chain', 'Pseudomonas'],
  'glc+so4>co2+h2o+h2s': ['Sulfate respiratory chain', 'Desulfotomaculum'],
  'ace>glc': ['Glyoxylate shunt', 'Escherichia coli'],
  'h2o>h2+o2': ['Water-splitting complex', 'Cyanobacteria', 'Photosystem II core'],
  'glc+h2o>co2+h2': ['Dark-fermentation hydrogenase', 'Thermotoga'],
  'glc>ch4+co2': ['Methanogenic consortium chain', 'anaerobic digesters'],
  'glc+h2o>ace+co2+h2': ['Hydrogen-evolving fermentase', 'Clostridium'],
  'fa+o2>co2+h2o': ['Beta-oxidation chain', 'Escherichia coli'],
  'fa+so4>co2+h2o+h2s': ['Fatty acid–sulfate reductase', 'Desulfococcus'],
  'fa+h2o>ace+h2': ['Syntrophic beta-oxidation', 'Syntrophomonas'],
  // Ribose from glucose, the rings' carbon from glycine, formate and carbon dioxide, their nitrogen from ammonia by way of glutamine and
  // aspartate: what the whole pathway comes to. The first cells may not have had it, and took nucleotides from the water.
  'co2+glc+nh3+pho>h2o+nuc': ['Purine synthesis pathway', 'Escherichia coli'],
  'h2o+nuc>ace+co2+nh3+pho': ['Purine fermentase', 'Clostridium purinilyticum'],
  'h2o+nuc+o2>co2+nh3+pho': ['Purine oxidation chain', 'Bacillus subtilis'],
};
// Real pathways with more than one way to balance, which the search below cannot pin down by itself: [compound, change].
const BY_HAND = [[['glc', -1], ['h2o', -2], ['ace', 2], ['co2', 2], ['h2', 4]]];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const abs = x => (x < 0 ? -x : x);

// Smallest whole-number balance of a set of species, or null if there is not exactly one. Every species must take part, but the one at maybe
// (or those, given several) may not. It is worked in whole numbers as big as they need to be, so a balance is found exactly however large
// its numbers come out.
const balance = (set, maybe = -1) => solve(set, [].concat(maybe));
// Ordinary numbers hold whole numbers exactly up to 2^53, and are quick. Should a step ever need more, the set is solved again in BigInt,
// which holds any whole number, so the answer is exact either way. fits: whether a step's result, or the most it could come to, is held exactly.
function solve(set, may, big = false) {
  const N = big ? BigInt : Number, fits = x => big || abs(x) <= Number.MAX_SAFE_INTEGER, top = l => l.reduce((t, x) => (abs(x) > t ? abs(x) : t), N(0));
  const m = EL.map(e => set.map(i => N(CHEM[i].a[e] || 0)));
  const k = set.length, piv = [];
  let row = 0;
  for (let c = 0; c < k && row < EL.length; c++) {
    let p = row;
    while (p < EL.length && !m[p][c]) p++;
    if (p === EL.length) continue;
    [m[row], m[p]] = [m[p], m[row]];
    // Clear the column from every other row by scaling, never dividing, then take out what the row's numbers have in common
    for (let r = 0; r < EL.length; r++) {
      if (r === row || !m[r][c]) continue;
      const a = m[row][c], f = m[r][c];
      if (!fits(top(m[r]) * abs(a) + top(m[row]) * abs(f))) return solve(set, may, true);
      m[r] = m[r].map((x, j) => x * a - m[row][j] * f);
      const g = m[r].reduce((s, x) => gcd(s, abs(x)), N(0));
      if (g > 1) m[r] = m[r].map(x => x / g);
    }
    piv.push(c); row++;
  }
  if (piv.length !== k - 1) return null;
  // Each row now ties one species to the free one alone: m[r][c] v[c] + m[r][free] v[free] = 0
  const free = [...Array(k).keys()].find(c => !piv.includes(c)), v = Array(k).fill(N(0));
  let L = N(1);
  for (const [r, c] of piv.entries()) { const d = abs(m[r][c]); L = L / gcd(L, d) * d; if (!fits(L)) return solve(set, may, true); }
  v[free] = L;
  for (const [r, c] of piv.entries()) { v[c] = -m[r][free] * (L / m[r][c]); if (!fits(v[c])) return solve(set, may, true); }
  if (v.some((x, j) => !may.includes(j) && !x)) return null;
  const g = v.reduce((s, x) => gcd(s, abs(x)), N(0));
  return v.map(x => Number(x / g));
}

const VALUE = { nuc: 9.5, glc: 9, fa: 8.5, aa: 8, nh3: 5, pho: 4.5, ace: 4, no3: 3.5, o2: 3, so4: 2.5, ch4: 2, h2s: 1.8, n2: 1, co2: 0.6, h2o: 0.1, h2: 0 };

// Oxidation states: hydrogen +1 and oxygen -2 unless they are H2 and O2; in a compound with carbon, nitrogen -3, sulfur -2 and phosphorus
// +5, as in amines, thiols and phosphate esters, which is how nearly all of life's carbon compounds hold them; and whatever balances the rest
const OX = CHEM.map(c => {
  const s = {}, els = Object.keys(c.a);
  if (els.length === 1) return { [els[0]]: 0 };
  if (c.a.H) s.H = 1; if (c.a.O) s.O = -2; if (c.a.C) { if (c.a.N) s.N = -3; if (c.a.S) s.S = -2; if (c.a.P) s.P = 5; }
  const rest = els.filter(e => !(e in s)), fixed = Object.keys(s).reduce((t, e) => t + s[e] * c.a[e], 0);
  if (rest.length === 1) s[rest[0]] = -fixed / c.a[rest[0]];
  return s;
});
// How many elements change oxidation state between the two sides
const charge = (l, e) => l.reduce((t, [i, n]) => t + n * (CHEM[i].a[e] || 0) * (OX[i][e] || 0), 0);
const redox = (re, pr) => EL.filter(e => Math.abs(charge(pr, e) - charge(re, e)) > 1e-9).length;

// Where an element sits when it is not the one that changes: hydrogen and oxygen in water, nitrogen and sulfur in ammonia and sulfide,
// phosphorus in phosphate, at the states the rule above gives them beside carbon. Moving an element at its carrier's state moves no electrons.
const CARRIER = { H: IX.h2o, O: IX.h2o, N: IX.nh3, S: IX.h2s, P: IX.pho };
const carried = (i, e) => (CARRIER[e] !== undefined && OX[i][e] === OX[CARRIER[e]][e] ? CARRIER[e] : i);
// The reductions in a reaction: element e goes from reactant i to product j, which holds it lower, where the reactant holds it above every
// product or the product holds it below every reactant, so that glucose splitting into methane and carbon dioxide counts its carbon going
// down to methane. x and y: the two ends, each its element's carrier where that holds the element just as well. n: the electrons it takes,
// as many atoms as can pass from one to the other.
function reductions(re, pr) {
  const out = [];
  for (const e of EL) {
    const R = re.filter(([i]) => e in OX[i]), P = pr.filter(([i]) => e in OX[i]);
    if (!R.length || !P.length) continue;
    const top = Math.max(...P.map(([j]) => OX[j][e])), floor = Math.min(...R.map(([i]) => OX[i][e]));
    for (const [i, a] of R) for (const [j, b] of P) if (OX[j][e] < OX[i][e] && (OX[i][e] > top || OX[j][e] < floor))
      out.push({ i, e, x: carried(i, e), y: carried(j, e), n: Math.min(a * CHEM[i].a[e], b * CHEM[j].a[e]) * (OX[i][e] - OX[j][e]) });
  }
  return out;
}
const FARADAY = 0.0964853; // MJ per mole of electrons per volt
// How readily x is reduced to y: the energy per electron that hydrogen releases doing it, in volts above hydrogen's own couple, which is 0
// by definition. Water is free, and any element besides e comes and goes in its carrier.
function potential(x, y, e) {
  if (y === IX.h2) return 0;
  const set = [...new Set([x, y, IX.h2, IX.h2o])];
  for (const f of EL) if (f !== e && CARRIER[f] !== undefined && (CHEM[x].a[f] || CHEM[y].a[f]) && !set.includes(CARRIER[f])) set.push(CARRIER[f]);
  const q = balance(set, set.map((_, k) => k).slice(2)), h = set.indexOf(IX.h2);
  if (!q) return Infinity;
  const s = q.map(v => v * Math.sign(q[0])), E = s.reduce((t, v, k) => t + v * CHEM[set[k]].E, 0);
  return s[h] > 0 && s[1] < 0 ? -E / (2 * s[h] * FARADAY) : Infinity;
}
// Rule 4, radicals. A radical, such as oxygen with its two unpaired electrons, takes electrons one at a time from any site that holds them
// low enough to reduce a compound below LOW volts, and wrecks it. There are two ways out.
//   A site keeps the radical out if both ends of the reduction are narrower than it by SLACK, about how far a protein's channels flex.
//   Hydrogen and water are narrow enough, which is why a hydrogenase can work in air, as some real ones do; nothing else is yet.
//   Or the cell first attaches ATP to the compound, which lifts its reduction to LOW, out of the radical's reach, as the Calvin cycle does
//   to fix carbon in air. ATP attaches to a lone pair or to the positive end of a polar bond, so to any compound of more than one
//   element. It costs the energy of the lift, the reaction's toll: electrons x FARADAY x (LOW - potential). A compound of a single
//   element, like dinitrogen, offers ATP nothing to hold, so nothing reduces it beside a radical, as no nitrogenase works in air.
// LOW sits between the reductions that oxygen-sensitive enzymes do (0.34 V and below) and nitrate's to ammonia (0.79 V), which aerobes do
// freely. It makes carbon fixed from carbon dioxide beside oxygen cost 2.0 ATP more per carbon; the Calvin cycle spends about 1.7 more
// than the cheapest way to fix carbon without oxygen.
const LOW = 0.5, SLACK = 0.4;
const holds = i => Object.keys(CHEM[i].a).length > 1; // ATP can attach to it
// The low reductions that a radical in the reaction can reach
function reached(re, pr) {
  const rad = re.concat(pr).filter(([i]) => CHEM[i].rad).map(([i]) => CHEM[i].w);
  if (!rad.length) return [];
  const gap = Math.min(...rad) - SLACK;
  return reductions(re, pr).map(d => ({ ...d, V: potential(d.x, d.y, d.e) })).filter(d => d.V < LOW && Math.max(CHEM[d.x].w, CHEM[d.y].w) > gap);
}
// Whether rule 4 rules a reaction out
const exposed = reach => reach.some(d => !holds(d.i));
const tollOf = reach => reach.filter(d => holds(d.i)).reduce((t, d) => t + d.n * FARADAY * (LOW - d.V), 0);

// IUBMB common names for cards, with inferred systematic names in the details.
// https://iubmb.qmul.ac.uk/enzyme/rules.html
// These are net reactions. Neither atom mapping nor individual reaction steps are known.
const root = i => CHEM[i].root;
const organic = i => !!CHEM[i].a.C && i !== IX.co2;
const adjectiveRoot = i => root(i).replaceAll(' ', '-');
const capital = s => s[0].toUpperCase() + s.slice(1);
// Keep the ingredients of the common name available to the adjective rules.
function names(enzymeType, namedCompounds = [], systematic) {
  const compounds = namedCompounds.map(root).join('–');
  const baseName = compounds ? compounds + ' ' + enzymeType : enzymeType;
  return { enzymeType, namedCompounds, baseName, name: capital(baseName), systematic };
}

// A net change identifies which elements donate and accept electrons. A second pass
// handles cases where oxidation and reduction of the same element cancel out.
function redoxPartners(re, pr, internal = false) {
  const donors = new Set(), acceptors = new Set();
  for (const e of EL) {
    const change = charge(pr, e) - charge(re, e);
    if (!internal && Math.abs(change) <= 1e-9) continue;
    const states = pr.map(([j]) => OX[j][e]).filter(v => v !== undefined);
    if (!states.length) continue;
    const low = Math.min(...states), high = Math.max(...states);
    for (const [i] of re) {
      const state = OX[i][e];
      if (state === undefined) continue;
      if (internal ? state < low : change > 0 && state < high) donors.add(i);
      if (internal ? state > high : change < 0 && state > low) acceptors.add(i);
    }
    // One reactant can supply both ends of a disproportionation.
    if (internal) {
      const sources = re.filter(([i]) => e in OX[i]);
      if (sources.length === 1) {
        const i = sources[0][0];
        if (low < OX[i][e] && OX[i][e] < high) {
          donors.add(i);
          acceptors.add(i);
        }
      }
    }
  }
  return { donors, acceptors };
}

// Rules 17–20. Give a pair only when both partners can be identified.
function redoxNames({ donors, acceptors }, products) {
  const [d] = donors, [a] = acceptors;
  const pair = donors.size === 1 && acceptors.size === 1;
  const systematic = pair ? root(d) + ':' + root(a) + ' oxidoreductase' : undefined;
  if (acceptors.has(IX.o2)) {
    // All oxygen ends up in organic products. The equation cannot tell us how many bonds formed.
    if (donors.size === 1 && products.every(([i]) => organic(i)))
      return names('oxygenase', [d], systematic);
    return names('oxidase', donors.size === 1 ? [d] : [], systematic);
  }
  if (donors.size === 1) {
    if (d === IX.h2) return names('hydrogenase', [], systematic);
    // Don't imply hydrogen removal from a hydrogen-free donor. Also prefer
    // reduction for inorganic substrates evolving O₂ from their own oxygen.
    const evolvesOxygen = d === a && !organic(d) && CHEM[d].a.O && products.some(([i]) => i === IX.o2);
    if (pair && (!CHEM[d].a.H || evolvesOxygen)) return names('reductase', [a], systematic);
    if (!CHEM[d].a.H || (pair && d === a)) return names('oxidoreductase', [d], systematic);
    return names('dehydrogenase', [d], systematic);
  }
  if (acceptors.size === 1) return names('reductase', [a]);
  return names('oxidoreductase');
}

// Rules 24–26. Require one intact substrate and one remaining fragment
// per group lost. Name the systematic reaction in the cleavage direction.
function cleavageName(whole, pieces, reverse) {
  if (whole.length !== 1 || whole[0][1] !== 1 || pieces.length !== 2 || pieces.some(([, n]) => n !== 1)) return;
  const parent = root(whole[0][0]);
  for (const [group, stem, loss, addition] of [
    [IX.co2, 'carboxy', 'decarboxylase', 'carboxylase'],
    [IX.h2o, 'hydro', 'dehydratase', 'hydratase'],
    [IX.nh3, 'ammonia', 'ammonia-lyase', 'ammonia-lyase'],
  ]) {
    if (!pieces.some(([i]) => i === group)) continue;
    const other = pieces.find(([i]) => i !== group)[0];
    return names(reverse ? addition : loss, [reverse ? other : whole[0][0]], parent + ' ' + stem + '-lyase');
  }
}

function reactionNames(re, pr) {
  const gives = i => pr.some(([j]) => j === i);
  const net = redoxPartners(re, pr);
  if (net.donors.size || net.acceptors.size) return redoxNames(net, pr);

  const inputs = re.filter(([i]) => i !== IX.h2o);
  const substrate = inputs[0][0];
  const product = pr.find(([i]) => organic(i));

  // Rule 23. Water alone is weak evidence. Require release of a bound group
  // from a single substrate. Free phosphate as input does not imply a kinase.
  if (inputs.length === 1 && re.length === 2) {
    if (CHEM[substrate].a.P && gives(IX.pho))
      return names('phosphatase', [substrate], root(substrate) + ' phosphohydrolase');
    if (substrate === IX.aa && gives(IX.nh3))
      return names('deaminase', [substrate], root(substrate) + ' aminohydrolase');
  }

  const lyase = cleavageName(re, pr, false) || cleavageName(pr, re, true);
  const internal = redoxPartners(re, pr, true);
  let result;
  if (lyase) result = lyase;
  else if (internal.donors.size && internal.acceptors.size) {
    result = redoxNames(internal, pr);
  } else if (re.length === 1 && pr.length === 1 && re[0][1] === 1 && pr[0][1] === 1) {
    // Balanced one-to-one conversion implies identical molecular formulas.
    result = names('isomerase', [substrate]);
  } else {
    result = product ? names('synthase', [product[0]]) : names('conversion complex', [substrate]);
  }

  // Rules 30–31. Only use the ligase interpretation if the part actually
  // spends ATP. The game has no ADP/AMP distinction to put in the name.
  if (pr.length === 1 && pr[0][1] === 1 && inputs.length === re.length &&
      re.reduce((total, [, n]) => total + n, 0) === 2) {
    const partners = [re[0][0], re[re.length - 1][0]];
    result.ligase = names('ligase', partners, partners.map(root).join(':') + ' ligase');
  }
  return result;
}

// Supplementary descriptions for common names. These are heuristics for net
// reactions, in order of preference, not assertions about intermediate steps.
function descriptions({ re, pr, enzymeType, namedCompounds }) {
  const from = re.map(([i]) => i), to = pr.map(([i]) => i);
  const uses = i => from.includes(i), gives = i => to.includes(i);
  const only = (side, element, id) => side.includes(id) && side.every(i => i === id || !CHEM[i].a[element]);
  // Omit transformations and gas uptake already implied by the common name.
  const named = i => namedCompounds.includes(i) ||
    (i === IX.o2 && (enzymeType === 'oxidase' || enzymeType === 'oxygenase')) ||
    (i === IX.h2 && enzymeType === 'hydrogenase');
  // Infer bound phosphate when organic phosphorus has the same oxidation state as phosphate.
  const boundPhosphate = i => organic(i) && OX[i].P === OX[IX.pho].P;
  const result = [];
  if (enzymeType !== 'phosphatase' && from.some(boundPhosphate) && gives(IX.pho)) result.push('dephosphorylating');
  if (uses(IX.pho) && to.some(boundPhosphate)) result.push('phosphorylating');
  // Element counts alone cannot distinguish amino groups from other organic nitrogen.
  if (enzymeType !== 'deaminase' && only(from, 'N', IX.aa) && gives(IX.nh3)) result.push('deaminating');
  if (only(from, 'N', IX.nh3) && gives(IX.aa)) result.push('aminating');
  if (uses(IX.co2) && to.some(organic)) result.push(from.some(organic) ? 'carboxylating' : 'carbon-fixing');
  if (gives(IX.co2) && to.some(organic)) result.push('decarboxylating');

  // Count molecules, not just distinct species, for joins and simple water addition/loss.
  const single = side => side.length === 1 && side[0][1] === 1;
  const plusWater = side => side.length === 2 && side.every(([, n]) => n === 1) && side.some(([i]) => i === IX.h2o);
  if (single(pr) && re.length === 1 && re[0][1] === 2) result.push('dimerizing');
  if (single(pr) && plusWater(re)) result.push('hydrating');
  else if (single(re) && plusWater(pr)) result.push('dehydrating');
  else if (uses(IX.h2o) && from.filter(organic).length === 1 && to.filter(organic).length > 1) result.push('hydrolysing');
  else if (gives(IX.h2o) && from.filter(organic).length > 1 && to.filter(organic).length === 1) result.push('condensing');

  // Only describe a secondary redox change when a single input supplies
  // the element and every destination changes its state in the same direction.
  for (const e of EL) {
    const sources = from.filter(i => CHEM[i].a[e]), sinks = to.filter(i => CHEM[i].a[e]);
    if (!sources.length || !sinks.length || [...sources, ...sinks].some(i => !(e in OX[i]))) continue;
    const [i] = sources, state = OX[i][e];
    const changes = sinks.map(j => OX[j][e] - state);
    if (sources.every(j => OX[j][e] === state) && changes.some(x => x < 0) && changes.some(x => x > 0)
        && Math.abs(charge(pr, e) - charge(re, e)) < 1e-9) result.push('disproportionating');
    if (sources.length !== 1 || named(i) || CHEM[i].unlimited || i === IX.o2 || i === IX.h2) continue;
    if (changes.every(x => x > 0)) result.push(adjectiveRoot(i) + '-oxidizing');
    if (changes.every(x => x < 0)) result.push(adjectiveRoot(i) + '-reducing');
  }
  if (enzymeType !== 'oxygenase' && uses(IX.o2) && to.every(organic)) result.push('oxygenating');

  // Fall back to observed products and gas uptake. Water is least informative.
  const products = [];
  for (const i of to) {
    if (i === IX.pho) products.push('phosphate-releasing');
    else if (!CHEM[i].unlimited) {
      const label = Object.keys(CHEM[i].a).length === 1 ? CHEM[i].name.toLowerCase() : root(i);
      products.push(label.replaceAll(' ', '-') + '-forming');
    }
  }
  for (const i of from) {
    if (!CHEM[i].gas || named(i)) continue;
    products.push(adjectiveRoot(i) + '-consuming');
  }
  return [[...new Set(result)], products, gives(IX.h2o) ? ['water-forming'] : []];
}

// Compare all candidates before assigning any names. Within each tier prefer
// the smallest matching subset, keeping declaration order for ties.
function distinguishNames(reactions) {
  const groups = new Map();
  for (const r of reactions) {
    if (r.who) continue;
    if (!groups.has(r.baseName)) groups.set(r.baseName, []);
    groups.get(r.baseName).push(r);
  }
  for (const [baseName, group] of groups) {
    if (group.length < 2) continue;
    const choices = group.map(descriptions), counts = new Map();
    for (const tiers of choices) for (const word of tiers.flat()) counts.set(word, (counts.get(word) || 0) + 1);
    group.forEach((r, i) => {
      for (const tier of choices[i]) {
        const [best] = tier.sort((a, b) => counts.get(a) - counts.get(b));
        if (best && counts.get(best) < group.length) {
          r.adjective = best;
          r.name = capital(best) + ' ' + baseName;
          break;
        }
      }
    });
  }
}

function makeReaction(set, q, dir) {
  const side = s => set.map((i, k) => [i, q[k] * dir * s]).filter(x => x[1] > 0).sort((a, b) => VALUE[CHEM[b[0]].id] - VALUE[CHEM[a[0]].id]);
  const re = side(-1), pr = side(1);
  const ids = l => l.map(x => CHEM[x[0]].id).sort();
  const key = ids(re).join('+') + '>' + ids(pr).join('+');
  const known = KNOWN[key];
  const kept = l => l.filter(([i]) => !CHEM[i].unlimited);
  // Rule 3, one wire: a complex passes electrons from one donor to one acceptor, so at most two elements change oxidation state.
  // One element may be both ends, as when glucose splits into methane and carbon dioxide.
  if (!known && redox(re, pr) > 2) return null;
  const reach = reached(re, pr);
  if (!known && exposed(reach)) return null;
  const sum = l => l.reduce((s, [i, n]) => s + CHEM[i].E * n, 0);
  const E = sum(re) - sum(pr);
  const most = f => Math.max(...f(re).concat(f(pr)).map(x => x[1])), bits = f => f(re).concat(f(pr)).reduce((m, x) => m | (1 << x[0]), 0);
  const mainP = pr[0][0];
  const naming = known ? { name: known[0], lightName: known[2] } : reactionNames(re, pr);
  // norm: the busiest compound's share, so a rate counts molecules handled. mask: which compounds take part.
  // atp: what a downhill run banks. price: what an uphill run costs when ATP pays for it, the same rate of exchange, so no loop of the two gains anything.
  // dS: the entropy it makes, at 25 °C, and dn: the molecules it makes, both leaving out water (see energyAt).
  // toll: what attaching ATP costs, to keep a radical from its reductions (rule 4). E leaves it out, as webs judge reactions without it.
  const tally = f => kept(pr).reduce((t, [i, n]) => t + f(i) * n, 0) - kept(re).reduce((t, [i, n]) => t + f(i) * n, 0);
  return { key, ...naming, mask: bits(kept), norm: most(kept), who: known ? known[1] : null, re, pr, reL: kept(re), prL: kept(pr), E, mainP, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ, dS: tally(i => ENTROPY[i]), dn: tally(() => 1), toll: tollOf(reach) };
}

// Every reaction a complex can run: each balanced set of compounds, both ways round, that is one complex's job.
//   1. The cell sits in water, so water is free: the compounds must balance in exactly one way however much water is added. Where water
//      opens a second way, the reaction is two smaller ones side by side, each lacking one of its compounds, with nothing passing between
//      them, and two such jobs gain nothing from sharing a complex. So a reaction has at most as many compounds as there are elements in
//      play, and hydrogen meets oxygen only in the Knallgas hydrogenase and Photosystem II core, since alone they balance with water.
//   2. Nothing else is free: hydrogen counts like any other compound.
//   3. One wire, in makeReaction.
//   4. Radicals, in makeReaction.
//   And one that releases or needs less than the biological energy quantum per unit at 25 °C is near-neutral, and is paid a
//   quantum of ATP for each unit instead (energyAt).
export const REACTIONS = (() => {
  const out = [], n = RESOURCES.length; // this order decides which web a seed grows
  const most = EL.filter(e => RESOURCES.some(c => c.a[e])).length; // elements in play
  const free = unlimited.map(c => IX[c.id]);
  const required = EL.filter(e => !unlimited.some(c => c.a[e]));
  const rec = (start, set) => {
    if (set.length && required.every(e => set.filter(i => CHEM[i].a[e]).length !== 1)) { // an element in only one compound cannot balance
      const s = set.concat(free), q = balance(s, free.map((_, i) => set.length + i));
      if (q) for (const d of [1, -1]) { const r = makeReaction(s, q, d); if (r) out.push(r); }
    }
    if (set.length < most) for (let i = start; i < n; i++) rec(i + 1, set.concat(i));
  };
  rec(0, []);
  return out.concat(BY_HAND.map(l => makeReaction(l.map(x => IX[x[0]]), l.map(x => x[1]), 1)));
})();
distinguishNames(REACTIONS);
export const RX = Object.fromEntries(REACTIONS.map(r => [r.key, r]));
// What a building block lays down, in the units of body that amino acids and glucose lay down one each of. A fatty acid lays down as much
// as the glucose it could be made from: 23 glucose make 6 fatty acids, 42 carbon dioxide and 42 water. A nucleotide lays down as much as
// the same weight of amino acids and glucose, mixed 0.13 to 0.22.
export const GLC_PER_FA = (q => Math.abs(q[0] / q[1]))(balance([IX.glc, IX.fa, IX.co2, IX.h2o]));
const weight = i => Object.keys(CHEM[i].a).reduce((m, e) => m + MASS[e] * CHEM[i].a[e], 0);
export const NUC_UNITS = weight(IX.nuc) / ((0.13 * weight(IX.aa) + 0.22 * weight(IX.glc)) / 0.35);
// The fatty acids every cell makes for its membrane, from acetate, as Escherichia coli does when that is all it has to grow on: 23 acetate
// make 2 fatty acids, burning 14 to carbon dioxide for the electrons to reduce the rest
export const LIPOGENESIS = RX['ace>co2+fa+h2o'];
export const ACE_PER_FA = (r => r.reL[0][1] / r.prL.find(x => x[0] === IX.fa)[1])(LIPOGENESIS);

// A compound's formula. As HTML it says which chemical it is when you point at it.
export const symbol = (i, html = false) => (html ? `<abbr title="${CHEM[i].name}" style="--c:${CHEM[i].col}">${CHEM[i].short}</abbr>` : CHEM[i].short);
export function formula(r, html = false) {
  const side = l => l.map(([i, n]) => (n > 1 ? n + ' ' : '') + symbol(i, html)).join(' + ');
  return side(r.re) + ' → ' + side(r.pr);
}

// How usable an uphill reaction counts as anywhere, light or not, since ATP can always pay for it
export const BOUGHT = 0.3;
