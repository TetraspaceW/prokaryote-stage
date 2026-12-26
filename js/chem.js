import { labString } from './colour.js';

// Chemistry. Every energy is a bond (atomization) energy in MJ/mol, as in the design table, so
//   energy needed by a reaction = sum(reactants) - sum(products)
// Checks out against nature: 6 CO2 + 6 H2O -> glucose + 6 O2 needs 2.77 MJ/mol (measured: 2.80).

export const EL = ['C', 'H', 'N', 'O', 'S', 'P', 'Fe'];

// The first six are the design table (ammonia corrected to NH3: 1.16 MJ is three N-H bonds).
// The rest use the same bond-energy bookkeeping and exist so early-Earth metabolisms are possible.
// w: width in Å, the narrowest hole the molecule passes through. For small molecules this is the measured kinetic diameter, from how
// they pass molecular sieves; for the big ones it is the width of a ball of their volume, summed from their atoms, which no channel
// sorts finely anyway, save the fatty acid, whose chain threads through as an alkane does. rad: a radical, with unpaired electrons, as
// oxygen has two (see rule 4).
// look: the colour a compound starts from; lab is the floating-point D50 colour where tools/palette.mjs settled it, near its look (run it after adding one).
// Elemental molecules, simple oxides, hydrides, hydroxides and oxyanions use the base atom’s Jmol colour. Water stays cyan.
// https://jmol.sourceforge.net/jscolors/
// sol: how much of a gas water holds against the air, as real water's Ostwald coefficient at 25 °C (molecules in a litre of water for
// each in a litre of air at evenness), and how fast that falls as water warms, as a van 't Hoff temperature in K (Sander 2015).
// pKa: a gas that water also holds as an ion, which never leaves for the air: the ion's pKa, and 1 if the gas takes a proton to make it
// (ammonia, as ammonium) or -1 if it gives one up (hydrogen sulfide, as bisulfide).
export const CHEM = [
  { id: 'co2', name: 'Carbon dioxide', short: 'CO₂', a: { C: 1, O: 2 }, E: 1.60, w: 3.30, sol: [0.83, 2400], gas: 1, look: '#909090', lab: [62.000032512608854,-14.300352369016007,20.37044268311512] },
  { id: 'o2', name: 'Oxygen', short: 'O₂', a: { O: 2 }, E: 0.49, w: 3.46, rad: 1, sol: [0.0318, 1700], gas: 1, look: '#ff0d0d', lab: [62.00041431803748,65.60782459356611,19.548735834095208] },
  { id: 'nh3', name: 'Ammonia', short: 'NH₃', a: { N: 1, H: 3 }, E: 1.16, w: 2.60, sol: [1440, 4200], pKa: [9.25, 1], gas: 1, look: '#3050f8', lab: [62.000215869774955,41.32678893159095,-58.37346338399362] },
  { id: 'glc', name: 'Glucose', short: 'C₆H₁₂O₆', a: { C: 6, H: 12, O: 6 }, E: 9.41, w: 6.7, gas: 0, look: '#ffffff', lab: [93.97013995018283,-29.911844769348402,-9.639020680626395] },
  { id: 'aa', name: 'Amino acids', short: 'C₃H₇NO₂', a: { C: 3, H: 7, N: 1, O: 2 }, E: 5.04, w: 5.5, gas: 0, look: '#ff00ff', lab: [62.00012466755319,88.35533941183387,-57.591055713993285] },
  { id: 'ace', name: 'Acetate', short: 'C₂H₄O₂', a: { C: 2, H: 4, O: 2 }, E: 3.21, w: 4.8, gas: 0, look: '#ff8000', lab: [62.24199882748447,59.39202666377824,72.25997958554565] },
  { id: 'ch4', name: 'Methane', short: 'CH₄', a: { C: 1, H: 4 }, E: 1.65, w: 3.80, sol: [0.0342, 1600], gas: 1, look: '#909090', lab: [62.000505492815165,-4.190296195007925,-31.724286146255672] },
  { id: 'h2s', name: 'Hydrogen sulfide', short: 'H₂S', a: { H: 2, S: 1 }, E: 0.73, w: 3.60, sol: [2.45, 2100], pKa: [7.0, -1], gas: 1, look: '#ffff30', lab: [82.56721961819329,12.672020475908198,83.38961154864938] },
  { id: 'so4', name: 'Sulfate', short: 'H₂SO₄', a: { H: 2, S: 1, O: 4 }, E: 2.44, w: 4.9, gas: 0, look: '#ffff30', lab: [92.1746714712946,-46.76075420497714,86.56265292890598] },
  { id: 'n2', name: 'Nitrogen', short: 'N₂', a: { N: 2 }, E: 0.94, w: 3.64, sol: [0.0156, 1300], gas: 1, look: '#3050f8', lab: [62.481528941065946,30.626965083176145,-27.14411482140302] },
  { id: 'no3', name: 'Nitrate', short: 'HNO₃', a: { H: 1, N: 1, O: 3 }, E: 1.57, w: 4.4, gas: 0, look: '#3050f8', lab: [62.00061491487854,-7.176996045266203,-58.99605030781967] },
  // The smallest molecule there is: it slips through water and membranes faster than the rest, and vent water is
  // loaded with it (up to 16 mM), so each unit of concentration holds more.
  { id: 'h2', name: 'Hydrogen', short: 'H₂', a: { H: 2 }, E: 0.436, w: 2.89, sol: [0.0191, 500], gas: 1, quick: 2.5, rich: 4, look: '#ffffff', lab: [84.46820956719112,26.832341472453184,-7.923343594701342] },
  // Palmitic acid stands for all of them, as alanine does for amino acids: the commonest in bacterial membranes, cyanobacteria's
  // included. Its bonds are acetate's and fourteen more CH2 links, each a C-C bond (0.347) and two C-H (0.4125, as in methane).
  { id: 'fa', name: 'Fatty acids', short: 'C₁₆H₃₂O₂', a: { C: 16, H: 32, O: 2 }, E: 19.62, w: 4.3, gas: 0, look: '#f3e3b0', lab: [79.12492561986943,25.13838074519076,38.33566540111024] }, // the membrane's colour, as cells are drawn
  // Phosphoric acid: a P=O bond (0.544), three P-O (0.335) and three O-H (0.46). Rocks give it up slowly, so most water has little.
  // Orange, phosphorus's colour in molecule diagrams (CPK), as oxygen is red and nitrogen blue.
  { id: 'pho', name: 'Phosphate', short: 'H₃PO₄', a: { H: 3, P: 1, O: 4 }, E: 2.93, w: 5.0, gas: 0, look: '#ff8000', lab: [75.01407618560599,29.01238045602112,75.8543175204241] },
  // Adenosine monophosphate stands for all of them, as alanine does for amino acids. Its bonds are phosphate's with one O-H given up to
  // ribose, ribose's (four C-C, five C-O, two O-H, six C-H) and adenine's (three C=N at 0.615, a C=C at 0.614, a C-C, seven C-N at 0.305
  // counting the one to ribose, two N-H and two C-H), 15.58 in all, and about 0.21 for adenine's two aromatic rings (benzene's one gets 0.15).
  // Gold, the colour of the genome's DNA, as cells are drawn.
  { id: 'nuc', name: 'Nucleotides', short: 'C₁₀H₁₄N₅O₇P', a: { C: 10, H: 14, N: 5, O: 7, P: 1 }, E: 15.79, w: 8.0, gas: 0, look: '#ffd84a', lab: [97.04231774503054,-17.30187846211191,50.856036208947934] },
  // Iron as it sits in water. Ferrous iron dissolves wherever there is no oxygen, as the Archean sea was full of it; ferric iron is rust,
  // grains of ferrihydrite a few nanometres across, which settle (solid: a cell takes in only what its surface can dissolve). The sea at
  // large tops up each biome's ferrous iron quickly while it has some (planet.js), and rust settles as aggregates. Both are
  // written as hydroxides, as sulfate and nitrate are written as acids, so that they balance with water alone. Fe(OH)₂'s bonds are its
  // heat of formation from the atoms. Rust's are set by how readily it takes an electron: from hydrogen, at 0.34 V, as ferrihydrite
  // does at pH 7 beside millimolar Fe²⁺. So rusting iron with oxygen earns about one ATP an iron, and fixing carbon with ferrous iron's
  // electrons is 0.3 V uphill, which light must pay. Iron is also in nearly every complex that moves electrons (ironOf, cell.js).
  { id: 'fe2', name: 'Ferrous iron', short: 'Fe(OH)₂', a: { Fe: 1, O: 2, H: 2 }, E: 1.92, w: 4.0, gas: 0, look: '#e06633', lab: [62.00125370286278,54.32003991633389,38.806125684749325] },
  { id: 'fe3', name: 'Rust', short: 'Fe(OH)₃', a: { Fe: 1, O: 3, H: 3 }, E: 2.589, w: 30, gas: 0, solid: 1, look: '#e06633', lab: [62.43250378757807,18.77615305016145,67.23874935378217] },
  // Laughing gas, what denitrifiers give off when they stop one step short of nitrogen, and a greenhouse gas (climate.js). Its bonds are
  // its heat of formation from the atoms. Nitrogen's colour, as ammonia, nitrogen and nitrate have.
  { id: 'n2o', name: 'Nitrous oxide', short: 'N₂O', a: { N: 2, O: 1 }, E: 1.113, w: 3.3, sol: [0.59, 2700], gas: 1, look: '#3050f8', lab: [64.61354802064581,13.727141143751638,-35.90543649376051] },
  // Use the acid formula as for nitrate. HNO2 atomization energy in kJ/mol:
  // 218 + 473 + 2 × 249 + 76.73 (NIST WebBook, nitrous acid, Chase 1998).
  { id: 'no2', name: 'Nitrite', short: 'HNO₂', a: { H: 1, N: 1, O: 2 }, E: 1.266, w: 4.1, gas: 0, look: '#3050f8', lab: [78.86512045821382,20.004243897211502,-31.84023018227879] },
  // Unlimited: the cell sits in it.
  { id: 'h2o', name: 'Water', short: 'H₂O', a: { H: 2, O: 1 }, E: 0.92, w: 2.65, look: '#00ffff', lab: [90.66601217606481,-50.65650491461404,-14.961671340663552] },
];
for (const c of CHEM) c.col = labString(c.lab);
export const NF = CHEM.length - 1; // number of limited compounds: these have a field in the world and a store in the cell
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
// The energy a reaction itself needs at a temperature in °C. E holds at 25 °C, and away from it the entropy moves it, since dG/dT = -S.
// Each molecule's entropy itself grows as (3/2) R ln T, which the last term follows.
export const ownEnergyAt = (r, T) => { const K = T + 273.15; return r.E + r.toll - r.dS * (K - ROOM) - 1.5 * GAS * r.dn * (K * Math.log(K / ROOM) - K + ROOM); };
// What a complex is paid to run a reaction, or banks from it, at a temperature. A complex banks or is paid no less than the quantum for each
// unit of rate, so a reaction that moves less than that either way, near-neutral, can neither bank anything nor go by itself: the cell
// drives it with a quantum of ATP for each unit, as real cells spend ATP building what is nearly free to make.
export const neutralAt = (r, T) => Math.abs(ownEnergyAt(r, T)) < QUANTUM * r.norm;
export const energyAt = (r, T) => {
  const energy = ownEnergyAt(r, T), minimum = QUANTUM * r.norm;
  return Math.abs(energy) < minimum ? minimum : energy;
};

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
  'h2o+h2s+no3>nh3+so4': ['Sulfide-dependent nitrate ammonifier', 'Thioploca'],
  'nh3+o2>h2o+no2': ['Ammonia oxidation pathway', 'Nitrosopumilus'],
  'no2+o2>no3': ['Nitrite oxidoreductase', 'Nitrospira'],
  'nh3+o2>h2o+no3': ['Complete nitrification', 'Nitrospira'],
  'nh3+no2>h2o+n2': ['Anammox pathway', 'Brocadia'],
  'h2+no3>h2o+no2': ['Nitrate reductase', 'Paracoccus'],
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
  'fa+o2>co2+h2o': ['Beta-oxidation chain', 'Escherichia coli'],
  'fa+so4>co2+h2o+h2s': ['Fatty acid–sulfate reductase', 'Desulfococcus'],
  'fa+h2o>ace+h2': ['Syntrophic beta-oxidation', 'Syntrophomonas'],
  // Ribose from glucose, the rings' carbon from glycine, formate and carbon dioxide, their nitrogen from ammonia by way of glutamine and
  // aspartate: what the whole pathway comes to. The first cells may not have had it, and took nucleotides from the water.
  'co2+glc+nh3+pho>h2o+nuc': ['Purine synthesis pathway', 'Escherichia coli'],
  'h2o+nuc>ace+co2+nh3+pho': ['Purine fermentase', 'Clostridium purinilyticum'],
  'h2o+nuc+o2>co2+nh3+pho': ['Purine oxidation chain', 'Bacillus subtilis'],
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
  'aa+h2o>ace+nh3': ['Stickland complex', 'Clostridium sporogenes'],
  'aa+h2o>ch4+co2+nh3': ['Methanogenic consortium chain', 'anaerobic digesters'],
};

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

const VALUE = { nuc: 9.5, glc: 9, fa: 8.5, aa: 8, nh3: 5, pho: 4.5, ace: 4, no3: 3.5, no2: 3.4, n2o: 3.2, o2: 3, so4: 2.5, fe3: 2.2, ch4: 2, h2s: 1.8, fe2: 1.5, n2: 1, co2: 0.6, h2o: 0.1, h2: 0 };
const ROOT = { nuc: 'nucleotide', pho: 'phosphate', fa: 'fatty acid', co2: 'carbon', o2: 'oxygen', nh3: 'ammonia', glc: 'glucose', aa: 'amino acid', ace: 'acetate', ch4: 'methane', h2s: 'sulfide', so4: 'sulfate', n2: 'dinitrogen', n2o: 'nitrous oxide', no3: 'nitrate', no2: 'nitrite', h2o: 'water', h2: 'hydrogen', fe2: 'iron', fe3: 'rust' };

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
// Whether rule 4 rules a reaction out
const exposed = reach => reach.some(d => !holds(d.i));
const tollOf = reach => reach.filter(d => holds(d.i)).reduce((t, d) => t + d.n * FARADAY * (LOW - d.V), 0);

function makeReaction(set, q, dir) {
  const side = s => set.map((i, k) => [i, q[k] * dir * s]).filter(x => x[1] > 0).sort((a, b) => VALUE[CHEM[b[0]].id] - VALUE[CHEM[a[0]].id]);
  const re = side(-1), pr = side(1);
  const has = (l, id) => l.some(x => CHEM[x[0]].id === id);
  const ids = l => l.map(x => CHEM[x[0]].id).sort();
  const key = ids(re).join('+') + '>' + ids(pr).join('+');
  const known = KNOWN[key];
  const kept = l => l.filter(x => x[0] < NF), lim = l => kept(l).filter(x => x[0] !== IX.h2); // lim: leaving out hydrogen too, as the names do
  // Rule 3, one wire: a complex passes electrons from one donor to one acceptor, so at most two elements change oxidation state.
  // One element may be both ends, as when glucose splits into methane and carbon dioxide.
  if (!known && redox(re, pr) > 2) return null;
  const reach = reached(re, pr);
  if (!known && exposed(reach)) return null;
  const sum = l => l.reduce((s, [i, n]) => s + CHEM[i].E * n, 0);
  const E = sum(re) - sum(pr);
  const most = f => Math.max(...f(re).concat(f(pr)).map(x => x[1])), bits = f => f(re).concat(f(pr)).reduce((m, x) => m | (1 << x[0]), 0);
  const mainP = pr[0][0];
  let name = known && known[0];
  if (!name) {
    const donor = lim(re).find(x => !['no3', 'no2', 'so4', 'o2', 'fe3', 'n2o'].includes(CHEM[x[0]].id)) || re[0];
    const R = ROOT[CHEM[donor[0]].id], P = ROOT[CHEM[mainP].id];
    if (has(re, 'o2')) name = R + ' oxidase';
    else if (['no3', 'no2', 'so4', 'fe3', 'n2o'].some(x => has(re, x) && lim(re).length > 1)) name = R + ' ' + (has(re, 'no3') ? 'nitrate' : has(re, 'no2') ? 'nitrite' : has(re, 'so4') ? 'sulfate' : has(re, 'fe3') ? 'rust' : 'nitrous oxide') + ' oxidoreductase';
    else if (has(re, 'h2')) name = R + '–' + P + ' reductase';
    else if (has(pr, 'h2')) name = R + ' dehydrogenase';
    else if (lim(re).length === 1 && lim(pr).length > 1) name = R + ' lyase';
    else name = P + ' synthase';
    name = name[0].toUpperCase() + name.slice(1);
  }
  // norm: the busiest compound's share, so a rate counts molecules handled. mask: which compounds take part.
  // atp: what a downhill run banks. price: what an uphill run costs when ATP pays for it, the same rate of exchange, so no loop of the two gains anything.
  // dS: the entropy it makes, at 25 °C, and dn: the molecules it makes, both leaving out water (see energyAt).
  // toll: what attaching ATP costs, to keep a radical from its reductions (rule 4). E leaves it out, as webs judge reactions without it.
  const tally = f => kept(pr).reduce((t, [i, n]) => t + f(i) * n, 0) - kept(re).reduce((t, [i, n]) => t + f(i) * n, 0);
  return { key, name, mask: bits(kept), norm: most(kept), who: known ? known[1] : null, re, pr, reL: kept(re), prL: kept(pr), E, mainP, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ, dS: tally(i => ENTROPY[i]), dn: tally(() => 1), toll: tollOf(reach) };
}

// Every reaction a complex can run: each balanced set of compounds, both ways round, that is one complex's job.
//   1. The cell sits in water, so water is free: the compounds must balance in exactly one way however much water is added. Where water
//      opens a second way, the reaction is two smaller ones side by side, each lacking one of its compounds, with nothing passing between
//      them, and two such jobs gain nothing from sharing a complex. So a reaction has at most as many compounds as there are elements in
//      play, and hydrogen meets oxygen only in the Knallgas hydrogenase and Photosystem II core, since alone they balance with water.
//   2. Nothing else is free: hydrogen counts like any other compound.
//   3. One wire, in makeReaction.
//   4. Radicals, in makeReaction.
//   And one that releases or needs less than the biological energy quantum for each unit of rate is near-neutral, and is paid a
//   quantum of ATP for each unit instead (energyAt).
export const REACTIONS = (() => {
  const out = [], order = [...CHEM.keys()].filter(i => i !== IX.h2o), n = order.length; // this order decides which web a seed grows
  const most = EL.filter(e => order.some(i => CHEM[i].a[e])).length; // elements in play
  const rec = (start, set) => {
    if (set.length && EL.every(e => set.filter(i => CHEM[i].a[e]).length !== 1 || e === 'H' || e === 'O')) { // an element in only one compound cannot balance
      const s = set.concat(IX.h2o), q = balance(s, s.length - 1);
      if (q) for (const d of [1, -1]) { const r = makeReaction(s, q, d); if (r) out.push(r); }
    }
    if (set.length < most) for (let i = start; i < n; i++) rec(i + 1, set.concat(order[i]));
  };
  rec(0, []);
  return out;
})();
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
