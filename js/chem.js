// Chemistry. Every energy is a bond (atomization) energy in MJ/mol, as in the design table, so
//   energy needed by a reaction = sum(reactants) - sum(products)
// Checks out against nature: 6 CO2 + 6 H2O -> glucose + 6 O2 needs 2.77 MJ/mol (measured: 2.80).

import { CHEM, EL, IX, NF, RESOURCES } from './molecules.js';
export { CHEM, EL, IX, NF, RESOURCES };
export const HOLDS = RESOURCES.map(c => 4 * (c.rich || 1)); // units of each compound in any grid square at concentration 1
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
export const ENTROPY = CHEM.map(c => (c.unlimited ? 0 : GAS * wander(Object.keys(c.a).reduce((m, e) => m + MASS[e] * c.a[e], 0), ROOM))); // MJ/(mol K)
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

// Only individually attributed reactions get curated names and the discovery bonus.
// Community balances and other unsupported reactions use the ordinary generator.
const KNOWN = new Map();
function recordReaction(key, name, who, lightName) {
  if (KNOWN.has(key)) throw new Error('Duplicate reaction: ' + key);
  if (!who) throw new Error('Missing biological example: ' + key);
  KNOWN.set(key, { name, who, lightName });
}

// Citation keys refer to REFERENCES.bib. The examples identify biological machinery,
// while the game balances use representative compounds and simplified yields.

// Carbon fixation and fermentation
// Photosystem II splits water. Producing H₂ also takes electron transport and a hydrogenase. [@Brudvig2008, @Chandrasekhar2015]
recordReaction('co2+h2o>glc+o2', 'Oxygen-evolving glucose synthase', 'Cyanobacteria', 'Oxygenic photosystem');
// Photosynthesis in purple sulfur bacteria. [@Madigan2024]
recordReaction('co2+h2o+h2s>glc+so4', 'Sulfide-driven glucose synthase', 'Chromatiaceae', 'Purple sulfur photosystem');
recordReaction('co2+fe2+h2o>fe3+glc', 'Iron-driven glucose synthase', 'Rhodobacter ferrooxidans', 'Photoferrotroph photosystem');
// Carbon fixation through the reverse TCA cycle in green sulfur bacteria. [@Berg2011, @Tang2010]
recordReaction('co2+h2>glc+h2o', 'Reverse Krebs complex', 'Chlorobiaceae');
// Acetyl-CoA synthase participates in both directions of this pathway. [@Hegg2004, @Hattori2005]
recordReaction('co2+h2>ace+h2o', 'Wood–Ljungdahl complex', 'Acetobacterium woodii');
// Homoacetogenesis is one of several fermentation routes. [@Durre2014]
recordReaction('glc>ace', 'Homoacetogenic complex', 'Moorella thermoacetica');
// A. woodii ferments alanine alone. Stickland fermentation pairs amino acids. [@Donig2018, @Stickland1935]
// Deamination is one step. Other alanine fermenters can release H₂. [@Vancurova1989, @Adams2006]
recordReaction('aa+h2o>ace+nh3', 'Alanine fermentation complex', 'Acetobacterium woodii');
// P. prevotii fermented adenosine, adenine and ribose. We assume AMP hydrolysis and fold butyrate into acetate. [@Reece1976, @Grove2025]
// Adenine use alone and ribose use alone each leave part of the nucleotide unaccounted for. [@Durre1981, @Poehlein2017, @Mura1978, @Rimaux2011]
recordReaction('h2o+nuc>ace+co2+nh3+pho', 'Nucleotide fermentation complex', 'Peptococcus prevotii');
// T. phaeum runs the acetyl-CoA pathway in reverse. [@Hattori2005]
// Thermotoga fermentation retains acetate, so its hydrogenase cannot explain complete glucose oxidation. [@Singh2019, @Chongdar2020]
recordReaction('ace+h2o>co2+h2', 'Reverse Wood–Ljungdahl complex', 'Thermacetogenium phaeum');
recordReaction('fa+h2o>ace+h2', 'Syntrophic beta-oxidation chain', 'Syntrophomonas');

// Methane
// Hydrogenotrophic methanogenesis and interspecies hydrogen transfer. [@Smith2019]
recordReaction('co2+h2>ch4+h2o', 'Methyl-CoM reductase', 'Methanobacteriales');
recordReaction('ace>ch4+co2', 'Acetoclastic complex', 'Methanosarcina');
recordReaction('ch4+o2>co2+h2o', 'Methane monooxygenase', 'Methylococcus');
// Methanoperedens supplies nitrite to Methylomirabilis in the paired methane oxidation route. [@GuerreroCruz2019, @Arshad2015]
recordReaction('ch4+no3>co2+h2o+no2', 'Methane–nitrate respiratory chain', 'Candidatus Methanoperedens');
recordReaction('ch4+no2>co2+h2o+n2', 'Nitrite-dependent methane oxidation chain', 'Candidatus Methylomirabilis');
// The ammonium branch comes from a metabolic model. [@Arshad2015]
recordReaction('ch4+no3>co2+h2o+nh3', 'Methane-dependent nitrate ammonifier', 'Candidatus Methanoperedens nitroreducens');
recordReaction('ch4+fe3>co2+fe2+h2o', 'Iron-dependent methane oxidase', 'Candidatus Methanoperedens');

// Aerobic respiration
// The chain allows different terminal oxidases, including cytochrome bo₃. [@Morris2013, @Abramson2000]
recordReaction('glc+o2>co2+h2o', 'Aerobic respiratory chain', 'Bacteria');
// [@Orr2019]
recordReaction('ace+o2>co2+h2o', 'Acetate oxidase', 'Escherichia coli');
// Amino acids are represented by alanine. [@Reitzer2005]
recordReaction('aa+o2>co2+h2o+nh3', 'Amino acid oxidase', 'Escherichia coli');
recordReaction('fa+o2>co2+h2o', 'Beta-oxidation chain', 'Escherichia coli');
recordReaction('h2+o2>h2o', 'Knallgas hydrogenase', 'Aquifex');

// Sulfur
// Sulfite reduction is a shared downstream step in sulfate respiration. [@Venceslau2013]
recordReaction('h2+so4>h2o+h2s', 'Hydrogen–sulfate respiratory chain', 'Desulfovibrio');
// Environmental iron stands in for redox conduction between the methane oxidizer and sulfate reducer.
// The partners can transfer electrons directly during anaerobic methane oxidation. [@Scheller2017, @McGlynn2015, @Yu2025b]
recordReaction('fe2+h2o+so4>fe3+h2s', 'Iron–sulfate respiratory chain', 'Candidatus Desulfofervidus');
// Glucose use by sulfate reducers alone does not establish complete glucose oxidation. [@Visser2014]
recordReaction('ace+so4>co2+h2o+h2s', 'Acetate–sulfate respiratory chain', 'Desulfobacter');
recordReaction('fa+so4>co2+h2o+h2s', 'Fatty acid–sulfate respiratory chain', 'Desulfococcus');
recordReaction('h2s+o2>so4', 'Sulfide oxidase', 'Thiobacillus');
recordReaction('h2s+no3>h2o+n2+so4', 'Sulfide denitrification chain', 'Thiobacillus denitrificans');
recordReaction('h2o+h2s+no3>nh3+so4', 'Sulfide-dependent nitrate ammonifier', 'Thioploca');

// Nitrogen
// The balance omits ATP consumption and hydrogen evolution. [@Brill1980]
recordReaction('h2+n2>nh3', 'Nitrogenase', 'Azotobacter');
// [@Shrestha2001]
recordReaction('nh3+o2>h2o+no2', 'Ammonia oxidation chain', 'Nitrosomonas');
// [@DiSpirito1986]
recordReaction('no2+o2>no3', 'Nitrite oxidoreductase', 'Nitrobacter');
// One organism carries out both nitrification steps. [@Daims2015, @Kits2017]
recordReaction('nh3+o2>h2o+no3', 'Comammox respiratory chain', 'Nitrospira inopinata');
// Brocadiia includes anammox bacteria that consume ammonium and nitrite. [@Lodha2021, @ClaretFernandez2026]
recordReaction('nh3+no2>h2o+n2', 'Anammox complex', 'Candidatus Brocadiia');
recordReaction('nh3+o2>h2o+n2o', 'Nitrifier denitrification chain', 'Nitrosomonas');
// Hydrogen oxidation in E. coli couples to nitrate reduction through nitrite formation. [@Laurinavichene2001]
recordReaction('h2+no3>h2o+no2', 'Hydrogen-dependent nitrate reductase', 'Escherichia coli');
recordReaction('h2+no3>h2o+n2', 'Hydrogen denitrification chain', 'Paracoccus');
// [@Hunt1983]
recordReaction('glc+no3>co2+h2o+n2', 'Glucose denitrification chain', 'Pseudomonas aeruginosa');
// [@Sun2024]
recordReaction('ace+no3>co2+h2o+n2', 'Acetate denitrification chain', 'Paracoccus denitrificans');
// The C58 strain releases N₂O. [@Lecomte2020]
recordReaction('glc+no3>co2+h2o+n2o', 'Truncated glucose denitrification chain', 'Agrobacterium fabrum');
// Wolinella can reduce N₂O as well as ammonify nitrate. NosZ also occurs in other ammonifiers. [@Luckmann2014, @Hein2017, @Yoon2023]
recordReaction('h2+n2o>h2o+n2', 'Nitrous oxide reductase', 'Wolinella');
recordReaction('h2+no3>h2o+nh3', 'Hydrogen-dependent nitrate ammonifier', 'Wolinella');
// Strain SZ is also called Trichlorobacter lovleyi. Related bacteria occur in acetate-fed enrichments. [@Sung2006, @Tabares2025, @vandenBerg2015]
recordReaction('ace+no3>co2+h2o+nh3', 'Acetate-dependent nitrate ammonifier', 'Geobacter lovleyi');

// Iron
// For these two steps Fe(III) and Fe(II) stand in for oxidized and reduced ferredoxin.
// Photosynthetic electron flow supplies reduced ferredoxin to the hydrogenase. [@Johnson2026, @Gutekunst2014]
recordReaction('fe3>fe2+h2o+o2', 'Oxygenic photosynthetic electron transport chain', 'Cyanobacteria');
recordReaction('fe2+h2o>fe3+h2', 'Ferredoxin-dependent hydrogenase', 'Synechocystis');
recordReaction('fe2+h2o+o2>fe3', 'Iron oxidase', 'Gallionella');
recordReaction('fe3+h2>fe2+h2o', 'Iron-reducing hydrogenase', 'Pyrobaculum islandicum');
recordReaction('ace+fe3>co2+fe2+h2o', 'Acetate–iron respiratory chain', 'Geobacter');
recordReaction('fe3+glc>co2+fe2+h2o', 'Glucose–iron respiratory chain', 'Rhodoferax ferrireducens');
// Strain 2002 reduced nitrate through nitrite to N₂ with mineral Fe(II). [@Zhao2013]
// Chemical oxidation by nitrite can contribute to iron oxidation in culture. [@Klueglein2015, @Jamieson2018, @Huang2023]
recordReaction('fe2+h2o+no3>fe3+n2', 'Iron–nitrate respiratory chain', 'Pseudogulbenkiania sp. strain 2002');
// Washed cells of strain 2002 stopped at nitrite. [@Weber2006]
recordReaction('fe2+h2o+no3>fe3+no2', 'Iron-dependent nitrate reductase', 'Pseudogulbenkiania sp. strain 2002');
// Inferred from transient nitrite in strain 2002. Direct nitrite feeding was tested in mixed cultures. [@Zhao2013, @Yu2025a]
recordReaction('fe2+h2o+no2>fe3+n2', 'Iron–nitrite respiratory chain', 'Pseudogulbenkiania sp. strain 2002');
// Feammox can supply nitrite for a separate anammox step. [@RuizUriguen2018, @Gonzalez2024]
recordReaction('fe3+nh3>fe2+h2o+no2', 'Nitrite-forming Feammox complex', 'Acidimicrobiaceae sp. strain A6');

// Biosynthesis
// K. oxytoca can use either ion as its nitrogen source. These balances include carbon assimilation into alanine. [@Wu1998]
recordReaction('glc+no3>aa+co2+h2o', 'Nitrate assimilation chain', 'Klebsiella oxytoca');
recordReaction('glc+no2>aa+co2+h2o', 'Nitrite assimilation chain', 'Klebsiella oxytoca');
// Acetate assimilation supplies carbon skeletons for alanine synthesis. [@Clark2005, @Kim2010]
recordReaction('ace+nh3>aa+h2o', 'Acetate-fed amino acid synthesis complex', 'Escherichia coli');
// Distribution of amino acid biosynthesis across prokaryotes. [@HernandezMontes2008]
recordReaction('glc+nh3>aa+h2o', 'Transaminase', 'prokaryotes');
recordReaction('ace>glc', 'Glyoxylate shunt', 'Escherichia coli');
// Palmitate represents both bacterial fatty acid tails and archaeal isoprenoid tails. [@Hopf2022, @Lennen2012, @Jain2014]
// Both routes group distinct pathways by carbon source. Individual species may use only one or neither.
recordReaction('ace>co2+fa+h2o', 'Acetate-fed lipid synthesis complex', 'prokaryotes');
// Central carbon metabolism supplies lipid precursors. [@Wijker2019, @Hu2013]
recordReaction('glc>co2+fa+h2o', 'Glucose-fed lipid synthesis complex', 'prokaryotes');
// WP3 makes fatty acids when grown on alanine. The game pools those products as palmitate. [@Chen2022]
recordReaction('aa+h2o>co2+fa+nh3', 'Amino acid-fed lipid synthesis complex', 'Shewanella piezotolerans');
// Inferred from aerobic growth on alanine and de novo purine synthesis. Alanine stands in for multiple
// amino acid donors and carbon for the ribose backbone. The balance omits growth respiration. [@DiazPascual2021, @HoveJensen2017, @Grove2025]
recordReaction('aa+co2+nh3+pho>h2o+nuc', 'Amino acid-fed purine synthesis pathway', 'Escherichia coli');
// Purine biosynthesis varies across prokaryotes. [@CostaBrandaoCruz2019]
recordReaction('co2+glc+nh3+pho>h2o+nuc', 'Purine synthesis pathway', 'prokaryotes');

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const abs = x => (x < 0 ? -x : x);

// Smallest whole-number balance of a set of species, or null if there is not exactly one. Every species must take part, but the one at maybe
// (or those, given several) may not. It is worked in whole numbers as big as they need to be, so a balance is found exactly however large
// its numbers come out.
const balance = (set, maybe = -1) => solve(set, [].concat(maybe));
// Ordinary numbers hold whole numbers exactly up to 2^53, and are quick. Should a step ever need more, the set is solved again in BigInt,
// which holds any whole number, so the answer is exact either way. fits: whether a step's result, or the most it could come to, is held exactly.
function solve(set, may, big = false, chem = CHEM, elements = EL) {
  const N = big ? BigInt : Number, fits = x => big || abs(x) <= Number.MAX_SAFE_INTEGER, top = l => l.reduce((t, x) => (abs(x) > t ? abs(x) : t), N(0));
  const m = elements.map(e => set.map(i => N(chem[i].a[e] || 0)));
  const k = set.length, piv = [];
  let row = 0;
  for (let c = 0; c < k && row < elements.length; c++) {
    let p = row;
    while (p < elements.length && !m[p][c]) p++;
    if (p === elements.length) continue;
    [m[row], m[p]] = [m[p], m[row]];
    // Clear the column from every other row by scaling, never dividing, then take out what the row's numbers have in common
    for (let r = 0; r < elements.length; r++) {
      if (r === row || !m[r][c]) continue;
      const a = m[row][c], f = m[r][c];
      if (!fits(top(m[r]) * abs(a) + top(m[row]) * abs(f))) return solve(set, may, true, chem, elements);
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
  for (const [r, c] of piv.entries()) { const d = abs(m[r][c]); L = L / gcd(L, d) * d; if (!fits(L)) return solve(set, may, true, chem, elements); }
  v[free] = L;
  for (const [r, c] of piv.entries()) { v[c] = -m[r][free] * (L / m[r][c]); if (!fits(v[c])) return solve(set, may, true, chem, elements); }
  if (v.some((x, j) => !may.includes(j) && !x)) return null;
  const g = v.reduce((s, x) => gcd(s, abs(x)), N(0));
  return v.map(x => Number(x / g));
}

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

// IUBMB enzyme names for the systematic details and the fallback card name.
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

function reactionNames(re, pr, net) {
  const gives = i => pr.some(([j]) => j === i);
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

// Name the job of the whole complex when the balance makes it clear. Only
// curated entries can identify a particular pathway or an example organism.
const buildingBlocks = new Set([IX.aa, IX.fa, IX.nuc, IX.glc]);
const nitrogenous = i => !!CHEM[i].a.N;
const curatedNames = new Set([...KNOWN.values()].flatMap(r => [r.name, r.lightName]).filter(Boolean));
function synthesisName(from, to, product, feed) {
  const job = root(product) + ' synthesis complex';
  if (feed === undefined) {
    const driver = from.find(i => i === IX.h2 || i === IX.h2s || i === IX.fe2);
    if (driver !== undefined) return capital(root(driver)) + '-driven ' + job;
    return (to.includes(IX.o2) ? 'Oxygen-evolving ' : 'Carbon-fixing ') + job;
  }
  const fuel = capital(root(feed));
  // Nitrate or nitrite supplies all of the nitrogen in the amino acids.
  const n = from.filter(nitrogenous);
  if (product === IX.aa && n.length === 1 && (n[0] === IX.no3 || n[0] === IX.no2) &&
      to.filter(nitrogenous).length === 1)
    return fuel + '-fed ' + root(n[0]) + ' assimilation chain';

  if (to.includes(IX.o2)) return 'Oxygen-evolving ' + job;
  const name = fuel + '-fed ' + job;
  if (!curatedNames.has(name)) return name;
  // Generated routes can share a name. If an attributed route already owns
  // it, describe a second substrate or the release of a nitrogen compound.
  const partner = from.find(i => i !== feed && i !== IX.co2 && i !== IX.h2o && i !== IX.pho);
  if (partner !== undefined) return fuel + '–' + root(partner) + ' ' + job;
  const coproduct = to.find(i => i !== product && nitrogenous(i));
  if (coproduct !== undefined) return capital(adjectiveRoot(coproduct)) + '-forming ' + job;
  return capital(job);
}

function complexName(from, to, { donors, acceptors }, reaction) {
  const feeds = from.filter(organic), products = to.filter(organic);
  if (feeds.length <= 1 && products.length === 1 && buildingBlocks.has(products[0]))
    return synthesisName(from, to, products[0], feeds[0]);

  const [d] = donors, [a] = acceptors;
  if (donors.size !== 1 || acceptors.size !== 1 || d === a || CHEM[d].unlimited) return;
  const donor = capital(root(d));
  // Mixed nitrogen sources or destinations leave the atom transfer ambiguous.
  if ((a === IX.no3 || a === IX.no2 || a === IX.n2o) && from.filter(nitrogenous).length === 1) {
    const out = to.filter(nitrogenous);
    if (out.length !== 1) return;
    const partial = products.length === 1 ? root(products[0]) + '-forming' : null;
    const pair = (partial ? capital(partial) : donor + '-dependent') + ' ' + root(a);
    if (out[0] === IX.nh3) return pair + ' ammonifier';
    if ((a === IX.no3 && out[0] === IX.no2) || (a === IX.n2o && out[0] === IX.n2)) return pair + ' reductase';
    const substrate = partial || (a === IX.no2 ? root(d) + '–nitrite' : root(d));
    if (out[0] === IX.n2) return capital(substrate) + ' denitrification chain';
    if (out[0] === IX.n2o) return 'Truncated ' + substrate + ' denitrification chain';
  }
  // Reserve respiration for complete oxidation that can bank ATP at 25 °C.
  // For inorganic oxidases the oxidation product is more informative.
  const respiratory = a === IX.so4 || a === IX.fe3 || (a === IX.o2 && organic(d));
  if (!products.length && respiratory && energyAt(reaction, 25) < 0) {
    const acceptor = a === IX.fe3 ? 'iron' : root(a);
    return donor + '–' + acceptor + ' respiratory chain';
  }
}

// Supplementary descriptions for fallback names, in order of preference.
// Choose from this reaction alone so adding a molecule cannot rename others.
function description({ re, pr }, from, to, { enzymeType, namedCompounds }) {
  if (enzymeType === 'carboxylase' || enzymeType === 'decarboxylase') return;
  const uses = i => from.includes(i), gives = i => to.includes(i);
  const only = (side, element, id) => side.includes(id) && side.every(i => i === id || !CHEM[i].a[element]);
  // Omit transformations and gas uptake already implied by the common name.
  const named = i => namedCompounds.includes(i) ||
    (i === IX.o2 && (enzymeType === 'oxidase' || enzymeType === 'oxygenase')) ||
    (i === IX.h2 && enzymeType === 'hydrogenase');
  // Infer bound phosphate when organic phosphorus has the same oxidation state as phosphate.
  const boundPhosphate = i => organic(i) && OX[i].P === OX[IX.pho].P;
  if (enzymeType !== 'phosphatase' && from.some(boundPhosphate) && gives(IX.pho)) return 'dephosphorylating';
  if (uses(IX.pho) && to.some(boundPhosphate)) return 'phosphorylating';
  // Element counts alone cannot distinguish amino groups from other organic nitrogen.
  if (enzymeType !== 'deaminase' && only(from, 'N', IX.aa) && gives(IX.nh3)) return 'deaminating';
  if (only(from, 'N', IX.nh3) && gives(IX.aa)) return 'aminating';
  if (uses(IX.co2) && !named(IX.co2) && to.some(organic)) return from.some(organic) ? 'carboxylating' : 'carbon-fixing';
  if (gives(IX.co2) && to.some(organic)) return 'decarboxylating';

  // Count molecules, not just distinct species, for joins and simple water addition/loss.
  const single = side => side.length === 1 && side[0][1] === 1;
  const plusWater = side => side.length === 2 && side.every(([, n]) => n === 1) && side.some(([i]) => i === IX.h2o);
  if (single(pr) && re.length === 1 && re[0][1] === 2) return 'dimerizing';
  if (single(pr) && plusWater(re)) return 'hydrating';
  if (single(re) && plusWater(pr)) return 'dehydrating';
  if (uses(IX.h2o) && from.filter(organic).length === 1 && to.filter(organic).length > 1) return 'hydrolysing';
  if (gives(IX.h2o) && from.filter(organic).length > 1 && to.filter(organic).length === 1) return 'condensing';

  // Only describe a secondary redox change when a single input supplies
  // the element and every destination changes its state in the same direction.
  for (const e of EL) {
    const sources = from.filter(i => CHEM[i].a[e]), sinks = to.filter(i => CHEM[i].a[e]);
    if (!sources.length || !sinks.length || [...sources, ...sinks].some(i => !(e in OX[i]))) continue;
    const [i] = sources, state = OX[i][e];
    const changes = sinks.map(j => OX[j][e] - state);
    if (sources.every(j => OX[j][e] === state) && changes.some(x => x < 0) && changes.some(x => x > 0)
        && Math.abs(charge(pr, e) - charge(re, e)) < 1e-9) return 'disproportionating';
    if (sources.length !== 1 || named(i) || CHEM[i].unlimited || i === IX.o2 || i === IX.h2) continue;
    if (changes.every(x => x > 0)) return adjectiveRoot(i) + '-oxidizing';
    if (changes.every(x => x < 0)) return adjectiveRoot(i) + '-reducing';
  }
  if (enzymeType !== 'oxygenase' && uses(IX.o2) && to.every(organic)) return 'oxygenating';

  // Fall back to observed products and gas uptake. Water is least informative.
  if (gives(IX.h2)) return 'hydrogen-forming';
  if (gives(IX.o2) && gives(IX.n2)) return 'nitrogen-forming';
  if (gives(IX.o2) && !to.some(nitrogenous)) return 'oxygen-forming';
  for (const i of to) {
    if (i === IX.pho) return 'phosphate-releasing';
    if (!CHEM[i].unlimited) {
      const label = Object.keys(CHEM[i].a).length === 1 ? CHEM[i].name.toLowerCase() : root(i);
      return label.replaceAll(' ', '-') + '-forming';
    }
  }
  for (const i of from) {
    if (!CHEM[i].gas || named(i)) continue;
    return adjectiveRoot(i) + '-consuming';
  }
  if (gives(IX.h2o)) return 'water-forming';
}

// Keep inferred enzyme details alongside the card label, independent of
// attribution, discovery weight and the energy source of a particular part.
function displayNames(reaction, known) {
  const { re, pr, key } = reaction;
  const net = redoxPartners(re, pr);
  const naming = reactionNames(re, pr, net);
  if (known) {
    naming.name = known.name;
    naming.lightName = known.lightName;
    delete naming.ligase;
    return naming;
  }
  if (key === 'h2o>h2+o2') naming.lightName = 'Hydrogen-evolving photosystem';
  const from = re.map(([i]) => i), to = pr.map(([i]) => i);
  const label = complexName(from, to, net, reaction);
  if (label && !curatedNames.has(label)) naming.name = label;
  else {
    const adjective = description(reaction, from, to, naming);
    if (adjective) {
      naming.adjective = adjective;
      naming.name = capital(adjective) + ' ' + naming.baseName;
    }
  }
  return naming;
}

function makeReaction(set, q, dir) {
  const side = s => set.map((i, k) => [i, q[k] * dir * s]).filter(x => x[1] > 0).sort((a, b) => CHEM[b[0]].rank - CHEM[a[0]].rank);
  const re = side(-1), pr = side(1);
  const ids = l => l.map(x => CHEM[x[0]].id).sort();
  const key = ids(re).join('+') + '>' + ids(pr).join('+');
  const known = KNOWN.get(key);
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
  // norm: the busiest compound's share, so a rate counts molecules handled. mask: which compounds take part.
  // atp: what a downhill run banks. price: what an uphill run costs when ATP pays for it, the same rate of exchange, so no loop of the two gains anything.
  // dS: the entropy it makes, at 25 °C, and dn: the molecules it makes, both leaving out water (see energyAt).
  // toll: what attaching ATP costs, to keep a radical from its reductions (rule 4). E leaves it out, as webs judge reactions without it.
  const tally = f => kept(pr).reduce((t, [i, n]) => t + f(i) * n, 0) - kept(re).reduce((t, [i, n]) => t + f(i) * n, 0);
  const reaction = { key, mask: bits(kept), norm: most(kept), known: !!known, who: known?.who ?? null, re, pr, reL: kept(re), prL: kept(pr), E, mainP, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ, dS: tally(i => ENTROPY[i]), dn: tally(() => 1), toll: tollOf(reach) };
  return Object.assign(reaction, displayNames(reaction, known));
}

// Check a combination of balanced extents after floating-point arithmetic
// or transport across a worker boundary. Each molecular change contributes
// its entire formula. Only the numerical solver has an absolute tolerance.
export class AtomBalance {
  constructor(chem = CHEM) {
    this.elements = [...new Set(chem.flatMap(c => Object.keys(c.a)))];
    this.atoms = chem.map(c => Object.entries(c.a).map(([e,n]) => [this.elements.indexOf(e), n]));
    this.net = new Float64Array(this.elements.length);
    this.error = new Float64Array(this.elements.length);
  }
  clear(extent = 0) { this.net.fill(0); this.error.fill(1e-10 * extent); }
  add(i, amount, tolerance = 0, except) {
    if (!Number.isFinite(amount) || !(tolerance >= 0 && Number.isFinite(tolerance)) || !this.atoms[i])
      throw TypeError('Invalid material quantity');
    const rounding = 1e-10 * Math.abs(amount) + tolerance;
    for (const [e,n] of this.atoms[i]) if (this.elements[e] !== except) {
      this.net[e] += n * amount;
      this.error[e] += n * rounding;
    }
  }
  element(name, amount, tolerance) {
    const e = this.elements.indexOf(name);
    if (e < 0) throw TypeError('Unknown element ' + name);
    this.net[e] += amount;
    this.error[e] += 1e-10 * Math.abs(amount) + tolerance;
  }
  check(label) {
    for (let e = 0; e < this.elements.length; e++) {
      if (!(Math.abs(this.net[e]) <= this.error[e] && Number.isFinite(this.error[e])))
        throw RangeError('Unbalanced ' + label + ' (' + this.elements[e] + '): ' + this.net[e] + ' ± ' + this.error[e]);
    }
  }
}

// Equations are values, minted only here. A matching key or an object
// with plausible-looking coefficients is not proof of atom balance.
const equations = new WeakSet();
export const isEquation = rx => equations.has(rx);
function equation(rx, chem) {
  const net = Object.create(null);
  for (const [side, sign] of [[rx.re, -1], [rx.pr, 1]]) for (const term of side) {
    const [i, n] = term;
    if (!Number.isSafeInteger(n) || n <= 0) throw TypeError('Invalid coefficient in ' + rx.key);
    for (const [element, count] of Object.entries(chem[i].a)) {
      const sum = (net[element] ?? 0) + sign * n * count;
      if (!Number.isSafeInteger(sum)) throw TypeError('Invalid atom count in ' + rx.key);
      net[element] = sum;
    }
    Object.freeze(term);
  }
  if (Object.values(net).some(n => n !== 0)) throw TypeError('Unbalanced equation ' + rx.key);
  for (const side of [rx.re, rx.pr, rx.reL, rx.prL]) Object.freeze(side);
  equations.add(rx);
  return Object.freeze(rx);
}

// Every reaction a complex can run: each balanced set of compounds, both ways round, that is one complex's job.
//   1. The cell sits in water, so water is free: the compounds must balance in exactly one way however much water is added. Where water
//      opens a second way, the reaction is two smaller ones side by side, each lacking one of its compounds, with nothing passing between
//      them, and two such jobs gain nothing from sharing a complex. So a reaction has at most as many compounds as there are elements in
//      play, and hydrogen meets oxygen only in the two directions of water formation, since alone they balance with water.
//   2. Nothing else is free: hydrogen counts like any other compound.
//   3. One wire, in makeReaction.
//   4. Radicals, in makeReaction.
//   And one that releases or needs less than the biological energy quantum for each unit of rate is near-neutral, and is paid a
//   quantum of ATP for each unit instead (energyAt).
export const REACTIONS = (() => {
  const out = [], order = [...RESOURCES.keys()], n = order.length; // this order decides which web a seed grows
  const most = EL.filter(e => order.some(i => CHEM[i].a[e])).length; // elements in play
  // Water supplies H and O. Track which other elements occur only once.
  // Prune branches where none of the remaining compounds can balance one,
  // or where the columns already have more than one independent balance.
  const free = CHEM.filter(c => c.unlimited);
  const elements = EL.filter(e => !free.some(c => c.a[e]));
  const masks = order.map(i => elements.reduce((m, e, j) => CHEM[i].a[e] ? m | (1 << j) : m, 0));
  const suffix = new Uint32Array(n + 1);
  for (let i = n - 1; i >= 0; i--) suffix[i] = suffix[i + 1] | masks[i];
  const rec = (start, set, seen, single) => {
    if (single & ~suffix[start]) return;
    let rows = EL.length - elements.length;
    for (let m = seen; m; m &= m - 1) rows++;
    if (set.length > rows) return;
    if (set.length && !single) {
      const s = set.concat(IX.h2o), q = balance(s, s.length - 1);
      if (q) {
        for (const d of [1, -1]) { const r = makeReaction(s, q, d); if (r) out.push(equation(r, CHEM)); }
        // This balance still exists with a zero coefficient for every
        // added compound. No extension can have a unique full balance.
        return;
      }
    }
    if (set.length < most) for (let i = start; i < n; i++) {
      const m = masks[i];
      set.push(order[i]);
      rec(i + 1, set, seen | m, (single & ~m) | (m & ~seen));
      set.pop();
    }
  };
  rec(0, [], 0, 0);
  return out;
})();
export const RX = Object.freeze(Object.fromEntries(REACTIONS.map(r => [r.key, r])));
// What a building block lays down, in the units of body that amino acids and glucose lay down one each of. A lipid lays down as much
// as the glucose it could be made from: 23 glucose make 6 lipids, 42 carbon dioxide and 42 water. A nucleotide lays down as much as
// the same weight of amino acids and glucose, mixed 0.13 to 0.22.
export const GLC_PER_FA = (q => Math.abs(q[0] / q[1]))(balance([IX.glc, IX.fa, IX.co2, IX.h2o]));
const weight = i => Object.keys(CHEM[i].a).reduce((m, e) => m + MASS[e] * CHEM[i].a[e], 0);
export const NUC_UNITS = weight(IX.nuc) / ((0.13 * weight(IX.aa) + 0.22 * weight(IX.glc)) / 0.35);
// Rocks can take part in bulk reactions without becoming cell substrates.
// Use the same exact solver, but no enzyme, ATP or membrane constraints.
// A key fixes the sides. Only a unique balance using every species is valid.
export function abioticReaction(key, chem) {
  const sides = key.split('>');
  if (sides.length !== 2) return null;
  const [left, right] = sides.map(s => s.split('+').map(id => chem.findIndex(c => c.id === id)));
  const set = left.concat(right);
  if (set.includes(-1) || new Set(set).size !== set.length) return null;
  const elements = [...new Set(set.flatMap(i => Object.keys(chem[i].a)))];
  const q = solve(set, [], false, chem, elements);
  if (!q || !q.every((v, j) => Number.isSafeInteger(v) && (j < left.length ? v < 0 : v > 0))) return null;
  const re = left.map((i, j) => [i, -q[j]]), pr = right.map((i, j) => [i, q[left.length + j]]);
  const limited = ([i]) => i < NF;
  return equation({ key, chem, abiotic: true, re, pr, reL: re.filter(limited), prL: pr.filter(limited) }, chem);
}

// A compound's formula. As HTML it says which chemical it is when you point at it.
export function symbol(i, html = false, chem = CHEM) {
  const c = chem[i];
  if (!html) return c.short;
  const colour = c.col ? ` style="--c:${c.col}"` : '';
  return `<abbr title="${c.name}"${colour}>${c.short}</abbr>`;
}
export function formula(r, html = false) {
  const side = l => l.map(([i, n]) => (n > 1 ? n + ' ' : '') + symbol(i, html, r.chem)).join(' + ');
  return side(r.re) + ' → ' + side(r.pr);
}

// How usable an uphill reaction counts as anywhere, light or not, since ATP can always pay for it
export const BOUGHT = 0.3;
