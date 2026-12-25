// Chemistry. Every energy is a bond (atomization) energy in MJ/mol, as in the design table, so
//   energy needed by a reaction = sum(reactants) - sum(products)
// Checks out against nature: 6 CO2 + 6 H2O -> glucose + 6 O2 needs 2.77 MJ/mol (measured: 2.80).
import { clamp } from './util.js';

export const EL = ['C', 'H', 'N', 'O', 'S', 'P', 'Fe'];

// The first six are the design table (ammonia corrected to NH3: 1.16 MJ is three N-H bonds).
// The rest use the same bond-energy bookkeeping and exist so early-Earth metabolisms are possible.
// w: width in Å, the narrowest hole the molecule passes through. For small molecules this is the measured kinetic diameter, from how
// they pass molecular sieves; for the big ones it is the width of a ball of their volume, summed from their atoms, which no channel
// sorts finely anyway, save the fatty acid, whose chain threads through as an alkane does. rad: a radical, with unpaired electrons, as
// oxygen has two (see rule 4). since: the rules a compound arrived with; webs grown by earlier rules never see it.
// look: the colour a compound starts from; col is where tools/palette.mjs settled it, near its look (run it after adding one).
// sol: how much of a gas water holds against the air, as real water's Ostwald coefficient at 25 °C (molecules in a litre of water for
// each in a litre of air at evenness), and how fast that falls as water warms, as a van 't Hoff temperature in K (Sander 2015).
// pKa: a gas that water also holds as an ion, which never leaves for the air: the ion's pKa, and 1 if the gas takes a proton to make it
// (ammonia, as ammonium) or -1 if it gives one up (hydrogen sulfide, as bisulfide).
export const CHEM = [
  { id: 'co2', name: 'Carbon dioxide', short: 'CO₂', a: { C: 1, O: 2 }, E: 1.60, w: 3.30, sol: [0.83, 2400], gas: 1, look: '#000000', col: '#6ea67c' },
  { id: 'o2', name: 'Oxygen', short: 'O₂', a: { O: 2 }, E: 0.49, w: 3.46, rad: 1, sol: [0.0318, 1700], gas: 1, look: '#ff0000', col: '#f7698c' },
  { id: 'nh3', name: 'Ammonia', short: 'NH₃', a: { N: 1, H: 3 }, E: 1.16, w: 2.60, sol: [1440, 4200], pKa: [9.25, 1], gas: 1, look: '#0000ff', col: '#b87cf4' },
  { id: 'glc', name: 'Glucose', short: 'C₆H₁₂O₆', a: { C: 6, H: 12, O: 6 }, E: 9.41, w: 6.7, gas: 0, look: '#ffffff', col: '#91f2fd' },
  { id: 'aa', name: 'Amino acids', short: 'C₃H₇NO₂', a: { C: 3, H: 7, N: 1, O: 2 }, E: 5.04, w: 5.5, gas: 0, look: '#ff00ff', col: '#ff36fe' },
  { id: 'ace', name: 'Acetate', short: 'C₂H₄O₂', a: { C: 2, H: 4, O: 2 }, E: 3.21, w: 4.8, gas: 0, look: '#ff8000', col: '#fa6a0a' },
  { id: 'ch4', name: 'Methane', short: 'CH₄', a: { C: 1, H: 4 }, E: 1.65, w: 3.80, sol: [0.0342, 1600], gas: 1, look: '#000000', col: '#8e93c2' },
  { id: 'h2s', name: 'Hydrogen sulfide', short: 'H₂S', a: { H: 2, S: 1 }, E: 0.73, w: 3.60, sol: [2.45, 2100], pKa: [7.0, -1], gas: 1, look: '#ffff00', col: '#fae20a' },
  { id: 'so4', name: 'Sulfate', short: 'H₂SO₄', a: { H: 2, S: 1, O: 4 }, E: 2.44, w: 4.9, gas: 0, look: '#ffff00', col: '#b1fb28' },
  { id: 'n2', name: 'Nitrogen', short: 'N₂', a: { N: 2 }, E: 0.94, w: 3.64, sol: [0.0156, 1300], gas: 1, look: '#0000ff', col: '#0ca6e9' },
  { id: 'no3', name: 'Nitrate', short: 'HNO₃', a: { H: 1, N: 1, O: 3 }, E: 1.57, w: 4.4, gas: 0, look: '#0000ff', col: '#c2b4f8' },
  // The smallest molecule there is: it slips through water and membranes faster than the rest, and vent water is
  // loaded with it (up to 16 mM), so each unit of concentration holds more.
  { id: 'h2', name: 'Hydrogen', short: 'H₂', a: { H: 2 }, E: 0.436, w: 2.89, sol: [0.0191, 500], gas: 1, quick: 2.5, rich: 4, look: '#ffffff', col: '#febec8' },
  // Palmitic acid stands for all of them, as alanine does for amino acids: the commonest in bacterial membranes, cyanobacteria's
  // included. Its bonds are acetate's and fourteen more CH2 links, each a C-C bond (0.347) and two C-H (0.4125, as in methane).
  { id: 'fa', name: 'Fatty acids', short: 'C₁₆H₃₂O₂', a: { C: 16, H: 32, O: 2 }, E: 19.62, w: 4.3, gas: 0, since: 14, look: '#f3e3b0', col: '#fdf2af' }, // the membrane's colour, as cells are drawn
  // What a fermenter makes when it hands glycolysis's electrons back to pyruvate, and what others live on after it: soured milk, pale
  // butter yellow to look at. Its bonds are acetate's with a CH(OH) put in: a C-C bond (0.347), a C-H (0.4125), a C-O (0.358) and an
  // O-H (0.46).
  { id: 'lac', name: 'Lactate', short: 'C₃H₆O₃', a: { C: 3, H: 6, O: 3 }, E: 4.79, w: 5.4, gas: 0, since: 16, look: '#ffffbf', col: '#a6df81' },
  // Phosphoric acid: a P=O bond (0.544), three P-O (0.335) and three O-H (0.46). Rocks give it up slowly, so most water has little.
  // Orange, phosphorus's colour in molecule diagrams (CPK), as oxygen is red and nitrogen blue.
  { id: 'pho', name: 'Phosphate', short: 'H₃PO₄', a: { H: 3, P: 1, O: 4 }, E: 2.93, w: 5.0, gas: 0, since: 17, look: '#ffa500', col: '#f5d03d' },
  // Adenosine monophosphate stands for all of them, as alanine does for amino acids. Its bonds are phosphate's with one O-H given up to
  // ribose, ribose's (four C-C, five C-O, two O-H, six C-H) and adenine's (three C=N at 0.615, a C=C at 0.614, a C-C, seven C-N at 0.305
  // counting the one to ribose, two N-H and two C-H), 15.58 in all, and about 0.21 for adenine's two aromatic rings (benzene's one gets 0.15).
  // Gold, the colour of the genome's DNA, as cells are drawn.
  { id: 'nuc', name: 'Nucleotides', short: 'C₁₀H₁₄N₅O₇P', a: { C: 10, H: 14, N: 5, O: 7, P: 1 }, E: 15.79, w: 8.0, gas: 0, since: 17, look: '#ffd84a', col: '#be9127' },
  // Iron as it sits in water. Ferrous iron dissolves wherever there is no oxygen, as the Archean sea was full of it; ferric iron is rust,
  // grains of ferrihydrite a few nanometres across, which settle (solid: a cell takes in only what its surface can dissolve). The sea at
  // large tops up each biome's ferrous iron quickly while it has some (planet.js), and rust settles out of the water in half an hour. Both are
  // written as hydroxides, as sulfate and nitrate are written as acids, so that they balance with water alone. Fe(OH)₂'s bonds are its
  // heat of formation from the atoms. Rust's are set by how readily it takes an electron: from hydrogen, at 0.34 V, as ferrihydrite
  // does at pH 7 beside millimolar Fe²⁺. So rusting iron with oxygen earns about one ATP an iron, and fixing carbon with ferrous iron's
  // electrons is 0.3 V uphill, which light must pay. Iron is also in nearly every complex that moves electrons (ironOf, cell.js).
  { id: 'fe2', name: 'Ferrous iron', short: 'Fe(OH)₂', a: { Fe: 1, O: 2, H: 2 }, E: 1.92, w: 4.0, gas: 0, since: 18, look: '#008000', col: '#8ecc19' },
  { id: 'fe3', name: 'Rust', short: 'Fe(OH)₃', a: { Fe: 1, O: 3, H: 3 }, E: 2.589, w: 30, gas: 0, since: 18, solid: 1, look: '#800000', col: '#d27f8b' },
  // Laughing gas, what denitrifiers give off when they stop one step short of nitrogen, and a greenhouse gas (climate.js). Its bonds are
  // its heat of formation from the atoms. Nitrogen's colour, as ammonia, nitrogen and nitrate have.
  { id: 'n2o', name: 'Nitrous oxide', short: 'N₂O', a: { N: 2, O: 1 }, E: 1.113, w: 3.3, sol: [0.59, 2700], gas: 1, since: 20, look: '#0000ff', col: '#5598fc' },
  // Unlimited: the cell sits in it.
  { id: 'h2o', name: 'Water', short: 'H₂O', a: { H: 2, O: 1 }, E: 0.92, w: 2.65, look: '#00ffff', col: '#12f3ba' },
];
export const NF = 19; // number of limited compounds: these have a field in the world and a store in the cell
export const HOLDS = CHEM.map(c => 4 * (c.rich || 1)); // units of each compound in one grid square of the world at concentration 1, times its biome's food
export const IX = Object.fromEntries(CHEM.map((c, i) => [c.id, i]));
export const ATP_PER_MJ = 11.5; // aerobic respiration then yields 32 ATP per glucose, the textbook figure
// The biological energy quantum: the smallest step a cell can bank or pay for, about one proton across the membrane, or a quarter of an ATP
export const QUANTUM = 0.25 / ATP_PER_MJ;

// Entropy, from each compound's mass alone. A dissolved molecule's entropy is mostly its freedom to wander, which the Sackur–Tetrode
// formula gives: S/R = (3/2) ln M + ln(1 / (n Λ³)) + 5/2, with n molecules to the cubic metre (here 1 mol/L) and Λ = h / √(2π u k T) the
// quantum wavelength of a molecule of one atomic mass unit. Water is free: the cell sits in it, so it counts for nothing. Water hems in
// small gases more than this allows, so reactions that give off hydrogen or carbon dioxide gain about twice what they would.
const MASS = { C: 12.011, H: 1.008, N: 14.007, O: 15.999, S: 32.06, P: 30.974, Fe: 55.845 };
const PLANCK = 6.62607015e-34, BOLTZMANN = 1.380649e-23, UNIT = 1.66053907e-27, PER_M3 = 6.02214076e26; // the last: molecules in a cubic metre at 1 mol/L
const GAS = 8.314462618e-6; // R, in MJ/(mol K)
export const ROOM = 298.15; // 25 °C, where bond energies are measured, and so where E holds
const wander = (M, T) => 1.5 * Math.log(M) - Math.log(PER_M3 * (PLANCK / Math.sqrt(2 * Math.PI * UNIT * BOLTZMANN * T)) ** 3) + 2.5;
export const ENTROPY = CHEM.map(c => (c.id === 'h2o' ? 0 : GAS * wander(Object.keys(c.a).reduce((m, e) => m + MASS[e] * c.a[e], 0), ROOM))); // MJ/(mol K)
// The energy a reaction needs at a temperature in °C. E holds at 25 °C, and away from it the entropy moves it, since dG/dT = -S. Each
// molecule's entropy itself grows as (3/2) R ln T, which the last term follows.
export const energyAt = (r, T) => { const K = T + 273.15; return r.E + r.toll - r.dS * (K - ROOM) - 1.5 * GAS * r.dn * (K * Math.log(K / ROOM) - K + ROOM); };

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
  'glc+no3>co2+h2o+n2o': ['Truncated denitrification chain', 'Agrobacterium'],
  'h2+n2o>h2o+n2': ['Nitrous oxide reductase', 'Wolinella'],
  'nh3+o2>h2o+n2o': ['Nitrifier denitrification', 'Nitrosomonas'],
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
  'fa+o2>co2+h2o': ['Beta-oxidation chain', 'Escherichia coli'],
  'fa+so4>co2+h2o+h2s': ['Fatty acid–sulfate reductase', 'Desulfococcus'],
  'fa+h2o>ace+h2': ['Syntrophic beta-oxidation', 'Syntrophomonas'],
  'fe2+h2o+o2>fe3': ['Iron oxidase', 'Gallionella'],
  'co2+fe2+h2o>fe3+glc': ['Photoferrotroph photosystem', 'Rhodobacter ferrooxidans'],
  'fe3+h2>fe2+h2o': ['Iron-reducing hydrogenase', 'Pyrobaculum islandicum'],
  'ace+fe3>co2+fe2+h2o': ['Iron respiratory chain', 'Geobacter'],
  'fe3+glc>co2+fe2+h2o': ['Glucose–rust respiratory chain', 'Rhodoferax ferrireducens'],
  'fe2+h2o+no3>fe3+n2': ['Nitrate-dependent iron oxidase', 'Acidovorax'],
  'fe3+nh3>fe2+h2o+n2': ['Feammox complex', 'Acidimicrobium A6'],
  'ch4+fe3>co2+fe2+h2o': ['Iron-dependent methane oxidase', 'Methanoperedens'],
  'glc>lac': ['Homolactic fermentase', 'Lactobacillus'],
  'lac+o2>co2+h2o': ['Lactate oxidase', 'Neisseria'],
  'lac+so4>ace+co2+h2o+h2s': ['Lactate–sulfate reductase', 'Desulfovibrio'],
  // Ribose from glucose, the rings' carbon from glycine, formate and carbon dioxide, their nitrogen from ammonia by way of glutamine and
  // aspartate: what the whole pathway comes to. The first cells may not have had it, and took nucleotides from the water.
  'co2+glc+nh3+pho>h2o+nuc': ['Purine synthesis pathway', 'Escherichia coli'],
  'h2o+nuc>ace+co2+nh3+pho': ['Purine fermentase', 'Clostridium purinilyticum'],
  'h2o+nuc+o2>co2+nh3+pho': ['Purine oxidation chain', 'Bacillus subtilis'],
  // How the dead's amino acids are used up without oxygen: fermented to acetate and ammonia, as in the Stickland reaction, broken down
  // to methane by the consortia that turn sugar to methane too, and to acetate, carbon dioxide and hydrogen, as hyperthermophiles do
  // with the peptides they live on
  'aa+h2o>ace+nh3': ['Stickland complex', 'Clostridium sporogenes'],
  'aa+h2o>ch4+co2+nh3': ['Methanogenic consortium chain', 'anaerobic digesters'],
  'aa+h2o>ace+co2+h2+nh3': ['Peptide-fermenting hydrogenase', 'Pyrococcus furiosus'],
};
// The rules from which a pathway is known, where that is later than the rest, so that webs grown before still draw as they did
const KNOWN_SINCE = { 'aa+h2o>ace+nh3': 19, 'aa+h2o>ch4+co2+nh3': 19, 'aa+h2o>ace+co2+h2+nh3': 19, 'glc+no3>co2+h2o+n2o': 20, 'h2+n2o>h2o+n2': 20, 'nh3+o2>h2o+n2o': 20 };
// Real pathways with more than one way to balance, which the search below cannot pin down by itself: [compound, change], and the rules
// they join from where that is later than their compounds. Fermenting sugar or an amino acid to acetate gives off the hydrogen of what
// is oxidized, which the search would take for two reactions side by side (rule 1), though in the cell the electrons from one step make
// the hydrogen of the next. Desulfovibrio oxidizes lactate only as far as acetate, which leaves room for lactate to become acetate by
// itself as well
const BY_HAND = [
  [['glc', -1], ['h2o', -2], ['ace', 2], ['co2', 2], ['h2', 4]],
  [['lac', -2], ['so4', -1], ['ace', 2], ['co2', 2], ['h2s', 1], ['h2o', 2]],
  Object.assign([['aa', -1], ['h2o', -2], ['ace', 1], ['co2', 1], ['nh3', 1], ['h2', 2]], { since: 19 }),
];

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Smallest whole-number balance of a set of species, or null if there is not exactly one. Every species must take part, but the one at maybe
// (or those, given several) may not.
function balance(set, maybe = -1) {
  const may = [].concat(maybe);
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
  if (v.some((x, j) => !may.includes(j) && Math.abs(x) < 1e-9)) return null;
  for (let s = 1; s <= 120; s++) {
    const w = v.map(x => x * s);
    if (w.every(x => Math.abs(x - Math.round(x)) < 1e-6)) {
      const q = w.map(Math.round), g = q.reduce((a, b) => gcd(Math.abs(a), Math.abs(b)));
      return q.map(x => x / g);
    }
  }
  return null;
}

const VALUE = { nuc: 9.5, glc: 9, fa: 8.5, aa: 8, lac: 6, nh3: 5, pho: 4.5, ace: 4, no3: 3.5, n2o: 3.2, o2: 3, so4: 2.5, fe3: 2.2, ch4: 2, h2s: 1.8, fe2: 1.5, n2: 1, co2: 0.6, h2o: 0.1, h2: 0 };
const ROOT = { nuc: 'nucleotide', pho: 'phosphate', fa: 'fatty acid', lac: 'lactate', co2: 'carbon', o2: 'oxygen', nh3: 'ammonia', glc: 'glucose', aa: 'amino acid', ace: 'acetate', ch4: 'methane', h2s: 'sulfide', so4: 'sulfate', n2: 'dinitrogen', n2o: 'nitrous oxide', no3: 'nitrate', h2o: 'water', h2: 'hydrogen', fe2: 'iron', fe3: 'rust' };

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
// Whether a reaction moves electrons from one compound to another, as every respiration and photosynthesis does and a fermentation
// that only rearranges sugar into acetate does not
export const movesElectrons = r => redox(r.re, r.pr) > 0;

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
// Whether rule 4 rules a reaction out. Rules 12 allowed no reduction a radical could reach at all.
const exposed = (reach, rules) => reach.some(d => rules === 12 || !holds(d.i));
const tollOf = reach => reach.filter(d => holds(d.i)).reduce((t, d) => t + d.n * FARADAY * (LOW - d.V), 0);

// rules: which rules judge the reaction: up to 10 the hand rules from before, 11 the one-job rules (see REACTIONS), 12 and on those and radicals
function makeReaction(set, q, dir, rules) {
  const onejob = rules >= 11;
  const side = s => set.map((i, k) => [i, q[k] * dir * s]).filter(x => x[1] > 0).sort((a, b) => VALUE[CHEM[b[0]].id] - VALUE[CHEM[a[0]].id]);
  const re = side(-1), pr = side(1);
  const has = (l, id) => l.some(x => CHEM[x[0]].id === id);
  const ids = l => l.map(x => CHEM[x[0]].id).sort();
  const key = ids(re).join('+') + '>' + ids(pr).join('+');
  const known = (KNOWN_SINCE[key] || 0) <= rules ? KNOWN[key] : undefined;
  const kept = l => l.filter(x => x[0] < NF), lim = l => kept(l).filter(x => x[0] !== IX.h2); // lim: leaving out hydrogen too, as the hand rules and the names do
  // Rule 3, one wire: a complex passes electrons from one donor to one acceptor, so at most two elements change oxidation state.
  // One element may be both ends, as when glucose splits into methane and carbon dioxide.
  if (onejob && !known && redox(re, pr) > 2) return null;
  const reach = reached(re, pr);
  if (rules >= 12 && !known && exposed(reach, rules)) return null;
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
    const donor = lim(re).find(x => !['no3', 'so4', 'o2', 'fe3', 'n2o'].includes(CHEM[x[0]].id)) || re[0];
    const R = ROOT[CHEM[donor[0]].id], P = ROOT[CHEM[mainP].id];
    if (has(re, 'o2')) name = R + ' oxidase';
    else if (['no3', 'so4', 'fe3', 'n2o'].some(x => has(re, x) && lim(re).length > 1)) name = R + ' ' + (has(re, 'no3') ? 'nitrate' : has(re, 'so4') ? 'sulfate' : has(re, 'fe3') ? 'rust' : 'nitrous oxide') + ' oxidoreductase';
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
  // toll: what attaching ATP costs, to keep a radical from its reductions (rule 4). E leaves it out, as webs judge reactions without it.
  const tally = f => kept(pr).reduce((t, [i, n]) => t + f(i) * n, 0) - kept(re).reduce((t, [i, n]) => t + f(i) * n, 0);
  return { key, name, mask: bits(kept), norm: most(kept), past: { mask: bits(lim), norm: most(lim) }, who: known ? known[1] : null, re, pr, reL: kept(re), prL: kept(pr), E, mainP, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ, dS: tally(i => ENTROPY[i]), dn: tally(() => 1), toll: tollOf(reach) };
}

// The two lists share each reaction they both have, so that it is the same reaction whichever list it came from
// (a pathway named only from later rules is two reactions, unnamed before and named after)
const made = new Map(), once = r => { if (!r) return null; const k = r.key + (r.who ? '' : '?'); return made.get(k) || (made.set(k, r), r); };
const byHand = rules => BY_HAND.filter(l => (l.since || 0) <= rules && l.every(([id]) => (CHEM[IX[id]].since || 0) <= rules)).map(l => once({ ...makeReaction(l.map(x => IX[x[0]]), l.map(x => x[1]), 1, rules), late: 1 }));

// Every reaction a complex can run: each balanced set of compounds, both ways round, that is one complex's job.
//   1. The cell sits in water, so water is free: the compounds must balance in exactly one way however much water is added. Where water
//      opens a second way, the reaction is two smaller ones side by side, each lacking one of its compounds, with nothing passing between
//      them, and two such jobs gain nothing from sharing a complex. So a reaction has at most as many compounds as there are elements in
//      play, and hydrogen meets oxygen only in the Knallgas hydrogenase and Photosystem II core, since alone they balance with water.
//   2. Nothing else is free: hydrogen counts like any other compound.
//   3. One wire, in makeReaction.
//   4. Radicals, in makeReaction.
//   And it must release or need at least the biological energy quantum.
const oneJob = rules => {
  const out = [], order = [...CHEM.keys()].filter(i => i !== IX.h2o && (CHEM[i].since || 0) <= rules), n = order.length; // this order decides which web a seed grows
  const most = EL.filter(e => order.some(i => CHEM[i].a[e])).length; // elements in play: phosphorus only once phosphate is
  const rec = (start, set) => {
    if (set.length && EL.every(e => set.filter(i => CHEM[i].a[e]).length !== 1 || e === 'H' || e === 'O')) { // an element in only one compound cannot balance
      const s = set.concat(IX.h2o), q = balance(s, s.length - 1);
      if (q) for (const d of [1, -1]) { const r = once(makeReaction(s, q, d, rules)); if (r) out.push(r); }
    }
    if (set.length < most) for (let i = start; i < n; i++) rec(i + 1, set.concat(order[i]));
  };
  rec(0, []);
  return out.concat(byHand(rules));
};
export const REACTIONS = oneJob(20);
// The lists from before radicals counted (rules 11), from when they ruled out every low reduction they could reach (rules 12), from
// before fatty acids (rules 13), from before lactate (rules 14 and 15, which drew from the same list), from before phosphate (rules 16)
// from before iron (rules 17), from before the dead's amino acids had named ways to be fermented (rules 18), and from before nitrous
// oxide (rules 19), which webs grown then still draw from
const UNLACTIC = oneJob(15), BEFORE = { 11: oneJob(11), 12: oneJob(12), 13: oneJob(13), 14: UNLACTIC, 15: UNLACTIC, 16: oneJob(16), 17: oneJob(17), 18: oneJob(18), 19: oneJob(19) };
// The list from before, by hand rules, which webs grown then (rules up to 10) still draw from
export const PAST_REACTIONS = (() => {
  const out = [], order = [...CHEM.keys()].filter(i => i !== IX.h2 && !CHEM[i].since).concat(IX.h2), n = order.length; // this order decides which web a seed grows
  const rec = (start, set) => {
    if (set.length >= 2) {
      const q = balance(set);
      if (q) for (const d of [1, -1]) { const r = once(makeReaction(set, q, d, 10)); if (r) out.push(r); }
    }
    if (set.length < 5) for (let i = start; i < n; i++) rec(i + 1, set.concat(order[i]));
  };
  rec(0, []);
  return out.concat(byHand(10));
})();
export const RX = Object.fromEntries(PAST_REACTIONS.concat(BEFORE[11], BEFORE[12], BEFORE[13], BEFORE[15], BEFORE[16], BEFORE[17], BEFORE[18], BEFORE[19], REACTIONS).map(r => [r.key, r]));
// What a building block lays down, in the units of body that amino acids and glucose lay down one each of. A fatty acid lays down as much
// as the glucose that made it when cells made their membranes from glucose: 23 glucose made 6 fatty acids, 42 carbon dioxide and 42 water.
// A nucleotide lays down as much as the amino acids and glucose that the genome was built from before, 0.13 and 0.22 of each unit, by weight.
export const GLC_PER_FA = (q => Math.abs(q[0] / q[1]))(balance([IX.glc, IX.fa, IX.co2, IX.h2o]));
const weight = i => Object.keys(CHEM[i].a).reduce((m, e) => m + MASS[e] * CHEM[i].a[e], 0);
export const NUC_UNITS = weight(IX.nuc) / ((0.13 * weight(IX.aa) + 0.22 * weight(IX.glc)) / 0.35);
// The fatty acids every cell makes for its membrane, from acetate, as Escherichia coli does when that is all it has to grow on: 23 acetate
// make 2 fatty acids, burning 14 to carbon dioxide for the electrons to reduce the rest
export const LIPOGENESIS = RX['ace>co2+fa+h2o'];
export const ACE_PER_FA = (r => r.reL[0][1] / r.prL.find(x => x[0] === IX.fa)[1])(LIPOGENESIS);
// The reactions a web grown by these rules draws from; the current ones if none are given
export const reactionsFor = rules => (rules <= 10 ? PAST_REACTIONS : BEFORE[rules] || REACTIONS);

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
