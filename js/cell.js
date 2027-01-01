// A genome is what the player edits; a phenotype is everything physical derived from it.
import { clamp, TAU } from './util.js';
import { MOBILITY, IX, NF, RESOURCES, HOLDS, ATP_PER_MJ, GLC_PER_FA, NUC_UNITS, neutralAt } from './chem.js';
import { wallOf, TYPES, rxOf, energyOf, centre, byLight, coreShare } from './parts.js';
import { sunlit, lit, caught, CORE, photoATP, photonCost } from './biomes.js';
import { ecology } from './geology.js';
import { CellBudget, ReactionSum } from './flux.js';
export { CellBudget, ReactionSum };
import { replicate } from './virus.js';

export const AA = IX.aa, GLC = IX.glc, FA = IX.fa, NUC = IX.nuc, ACE = IX.ace;
// What a cell builds from: amino acids for its complexes, amino acids and glucose for its wall, lipids for its membrane and nucleotides for its genome
export const BLOCKS = new Set([AA, GLC, FA, NUC]);
// Each block, with what it is called in ph.cost, the share of the body copied so far (on the cell), how much body one unit of it lays down
// (chem.js), and how much of a full store the cell keeps back for its complexes to work on
export const BUILD = [
  { i: AA, k: 'aa', g: 'gAA', per: 1 },
  { i: GLC, k: 'glc', g: 'gGlc', per: 1 },
  { i: FA, k: 'fa', g: 'gFa', per: GLC_PER_FA },
  { i: NUC, k: 'nuc', g: 'gNuc', per: NUC_UNITS },
];
// An absent supply only blocks copying if the cell still needs that component.
export const timeFor = (cost, supply) => cost <= 0 ? 0 : supply > 0 ? cost / supply : Infinity;
export const laid = c => c.gAA + c.gGlc + c.gFa + c.gNuc; // how much of its next body a cell has copied
export const unlaid = c => { c.gAA = c.gGlc = c.gFa = c.gNuc = 0; };

// Rust is solid: a cell takes in only what its surface can dissolve, this share of what it would of a dissolved compound, unless a
// complex of its own works on rust, which reaches the grains with cytochromes on the cell's surface, as Geobacter's nanowires do
export const SOLID = 0.1;
export const fit = (p, T, pH) => { const a = (T - p.T) / p.Tw, b = (pH - p.pH) / p.pHw; return Math.exp(-0.5 * (a * a + b * b)); };
// How much of a complex keeps its shape in some water. Heat past what it likes unfolds it, as acid and alkali do either way, but cold
// only slows it (fit), as a fridge keeps bacteria alive: proteins unfold in the cold only well below freezing, colder than any water here.
export const intact = (p, T, pH) => fit(p, Math.max(T,p.T), pH);
// Near-neutral reactions always use ATP. Other uphill reactions can use light or ATP.
export { byLight, payment } from './parts.js';

// Keep the genome's nominal yield for the catalogue. The pond assay,
// swimming cell and selection forecast use the same price in this water.
export function enzymeAt(e, T = e.p.T) {
  const { p, rx, rate, i } = e;
  const E = energyOf(p, T, e.E);
  const light = E > 0 && byLight(p);
  if (e.E === E && e.light === light) return e;
  const cyclic = light && photoATP(rx) > 0;
  return { p, rx, i, rate, E, light, cyclic,
    atp: light ? photoATP(rx) : Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ };
}
// Cyclic electron flow can supply ATP in anoxygenic phototrophs [@Klamt2008].
// Model light-driven redox complexes as complete electron transport chains.
// Active centres earn ATP with their products. Only the unused part of the
// same photon-limited throughput can cycle without converting substrates.
// A cyclic route can use the energy that would otherwise have gone
// into uphill chemistry. The light collected per turnover bounds both
// modes, even if a mod sets a very efficient cyclic chain.
const idleYield = e => e.cyclic ? Math.min(e.atp * ecology.cyclicGain, e.atp + e.price) : 0;
export function cyclicATP(e, capacity, extent) {
  return Math.max(0, capacity - extent) * idleYield(e);
}
// Reaction centres (complexes paid with light, centre in parts.js) share what the cell's pigment catches: their own small cores and its
// antennae. Each gets the same share of what it could use, so none runs faster than its own rate. In water at (its T and pH; without
// it, as each complex likes best), cold slows reaction centres and so cuts what they can use (fit), but catching light is not chemistry:
// only heat and pH, unfolding the pigment's proteins, cut what it catches (intact). extra: a reaction centre not in the cell, shared out
// as though one were added.
export const share = (ph, light, at, extra, priced) => {
  const like = p => (at ? fit(p, at.T, at.pH) : 1), whole = p => (at ? intact(p, at.T, at.pH) : 1);
  let need = 0, ant = 0;
  const add = (p, rate, E, norm) => { need += rate * like(p) * E / norm; ant += CORE * rate * whole(p); };
  for (const e of priced || (at ? ph.enz.map(e => enzymeAt(e, at.T)) : ph.enz))
    if (e.light) add(e.p, e.rate, photonCost(e.rx, e.E), e.rx.norm);
  if (extra && centre(extra) && !ph.enz.some(e => e.p === extra)) {
    const rx = rxOf(extra), T = at?.T ?? extra.T, E = energyOf(extra, T);
    if (E > 0 && byLight(extra)) add(extra, extra.rate * ph.boost, photonCost(rx, E), rx.norm);
  }
  for (const a of ph.ants) ant += a.ant * whole(a.p);
  return need > 0 ? clamp(caught(light, ant) / need) : 1;
};
// Use the same water temperature when estimating the cost of adding a complex.
// ph: the cell, whose pigment a reaction centre shares, in water at as for share; without it, a reaction centre has only its own core.
export const drive = (p, light, ph, at) => {
  const T = at?.T ?? p.T;
  if (!byLight(p)) return 1;
  return ph ? share(ph, light, at, p) : coreShare(rxOf(p), light, energyOf(p, T));
};
export const driven = (p, T = p.T) => p.type === 'enzyme' && energyOf(p, T) > 0;
// How well a complex would do in some water, of its best. fit alone says whether the water harms it: darkness stops a complex but does not
export const works = (p, at, ph) => fit(p, at.T, at.pH) * (driven(p, at.T) ? drive(p, at.light, ph, at) : 1);
// How well a reaction centre would do with pigment enough to run it flat out in full sun, of the same make as itself: then only the
// dark, and the water, hold it back. A cell may have more pigment than that, and do better in dim light.
export const pigmented = (p, at) => Math.min(fit(p, at.T, at.pH), sunlit(at.light) * intact(p, at.T, at.pH));
// Keep the web's original light test so loading a seed still gives the same tiles. Only web generation
// judges light by the raw energy at the complex's preferred temperature.
export const grown = (p, at) => {
  const r = rxOf(p), d = p.type === 'enzyme' && r.E > 0;
  const light = d && p.source === 'light' && !neutralAt(r, p.T);
  return fit(p, at.T, at.pH) * (light ? lit(r, at.light) : 1);
};
export const widthOf = p => (p.type === 'enzyme' ? 0.17 + 0.085 * p.size : p.type === 'movement' ? 0.2 + 0.03 * p.size : 0.18 + 0.05 * p.size);
export const radiusOf = p => (p.type === 'plasmid' ? 0.07 + 0.025 * p.size : 0.1 + 0.055 * p.size); // internal bodies, um
const onRim = p => TYPES[p.type].cat !== 'internal';

// Genome bookkeeping. One copy of the genome holds the genes for each kind of complex once, however many of it the
// cell makes, and the regulation that switches them on and off. Regulators grow faster than the genes they govern:
// about 7% of E. coli's 4.6 Mbp (84 units here), and a bigger share of bigger genomes.
export function complexity(g) {
  const kinds = new Map(); for (const it of g.items) kinds.set(it.p.id || it.p.seed, it.p.cx);
  let c = 4 + 1.6 * kinds.size; for (const cx of kinds.values()) c += cx;
  return c * (1 + 0.07 * (c / 84) ** 0.9);
}
// Genes plasmids carry instead of the nucleoid. Two of the same plasmid carry the same genes.
export const plasmidRoom = g => { const k = new Map(); for (const it of g.items) if (it.p.type === 'plasmid') k.set(it.p.id || it.p.seed, it.p.cap); let s = 0; for (const c of k.values()) s += c; return s; };
// What one copy of the nucleoid holds: the genome, less whatever plasmids carry
export const nucleoidMin = g => Math.max(6, complexity(g) - plasmidRoom(g));
// All the DNA in one copy of the genome. Plasmids are copied along with the nucleoid, so genes on them save nothing
export const genomeSize = g => { const cx = complexity(g); return Math.max(6, cx - plasmidRoom(g)) + Math.min(plasmidRoom(g), cx); };
// A copy of the genome can only keep so much cytoplasm supplied with fresh mRNA, so a big cell carries many, spread
// through it, and makes all of them again each time it divides. Cells keep this ratio up by themselves.
export const SUPPLY = 4; // um3 per copy. E. coli manages about 1, but DNA here costs more beside protein than it does there
export const SPARE_MAX = 4; // spare copies, in quarters of what the cell needs
// Every copy folds into a nucleoid of the same size, and each needs its room. Nucleoids are sized by the cytoplasm
// around them rather than by their DNA, which a bigger genome packs tighter [@Gray2019].
export const NUC_A = 0.2; // um2, one nucleoid as drawn
// Cytoplasm to make and serve each complex, by its size: cells keep their protein at a steady density, so more
// machinery means a bigger cell, wherever the machinery sits
export const CYTO = 0.03; // um2

export function shape(g, grow = 0) {
  const nuc = nucleoidMin(g), k = 1 + g.extra / 4; // k: all the copies, over those the cell needs
  let Ai = 0, need = 0;
  for (const it of g.items) { Ai += CYTO * it.p.size; if (onRim(it.p)) need += widthOf(it.p); else { const r = radiusOf(it.p); Ai += Math.PI * r * r; } }
  const r = clamp(0.33 + 0.24 * Math.sqrt(NUC_A + Ai), 0.46, 1.15); // wide enough for a nucleoid beside what else is inside
  const vol = l => Math.PI * r * r * l + 4 / 3 * Math.PI * r ** 3, copiesAt = l => k * Math.max(1, vol(l) / SUPPLY);
  const fill = n => (1.9 * (n * NUC_A + Ai) - Math.PI * r * r) / (2 * r); // long enough to hold n nucleoids and the rest
  let l = Math.max(0, (need * 1.22 - TAU * r) / 2); // long enough for the membrane's complexes
  if (fill(copiesAt(l)) > l) { // the nucleoids set the length, and the length sets how many there are: solve for both
    l = Math.max(l, fill(k));
    if (vol(l) > SUPPLY) l = (1.9 * NUC_A * k * 4 / 3 * Math.PI * r ** 3 / SUPPLY + 1.9 * Ai - Math.PI * r * r) / (2 * r * (1 - 0.95 * NUC_A * k * Math.PI * r / SUPPLY));
  }
  const copies = copiesAt(l);
  // grows lengthwise only, like a real rod, until the two halves can part, copying its genome as it goes
  if (grow > 0) l += grow * (l + 1.5 * r);
  return { r, l, P: TAU * r + 2 * l, nuc, nucA: NUC_A, need: copies / k, copies, shown: Math.min(40, Math.max(1, Math.round(copiesAt(l)))) };
}

// Point on the membrane at fraction s of the perimeter, starting at the front pole.
export function rim(sh, s, off = 0) {
  const { r, l } = sh, q = Math.PI * r / 2; let d = ((s % 1) + 1) % 1 * sh.P, a, cx;
  if (d < q) { a = d / r; cx = l / 2; }
  else if ((d -= q) < l) { return { x: l / 2 - d, y: r + off, nx: 0, ny: 1, a: Math.PI / 2 }; }
  else if ((d -= l) < 2 * q) { a = Math.PI / 2 + d / r; cx = -l / 2; }
  else if ((d -= 2 * q) < l) { return { x: -l / 2 + d, y: -r - off, nx: 0, ny: -1, a: -Math.PI / 2 }; }
  else { d -= l; a = -Math.PI / 2 + d / r; cx = l / 2; }
  const nx = Math.cos(a), ny = Math.sin(a);
  return { x: cx + nx * (r + off), y: ny * (r + off), nx, ny, a };
}
export function rimNearest(sh, x, y) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < 360; i++) { const p = rim(sh, i / 360), d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = i / 360; } }
  return best;
}

// Push rim complexes apart until none overlap. Works on [{s,w}] and edits s in place.
export function relaxRim(list, P) {
  if (list.length < 2) return;
  for (let k = 0; k < 60; k++) {
    list.sort((a, b) => a.s - b.s);
    let moved = 0;
    for (let i = 0; i < list.length; i++) {
      const a = list[i], b = list[(i + 1) % list.length];
      let gap = b.s - a.s; if (i === list.length - 1) gap += 1;
      const want = (a.w + b.w) / 2 * 1.06 / P;
      if (gap < want) { const m = (want - gap) / 2; a.s -= m; b.s += m; moved = Math.max(moved, m); }
    }
    for (const a of list) a.s = ((a.s % 1) + 1) % 1;
    if (moved < 1e-4) break;
  }
}

const inside = (sh, b, pad) => {
  const hx = clamp(b.x, -sh.l / 2, sh.l / 2), dx = b.x - hx, d = Math.hypot(dx, b.y), m = Math.max(0.02, sh.r - pad - b.r);
  if (d > m) { const f = m / d; b.x = hx + dx * f; b.y *= f; }
};

// Where each rim complex ends up once none overlap
export function settleRim(items, sh) {
  const l = [];
  items.forEach((it, i) => { if (onRim(it.p)) l.push({ it, i, s: it.s, w: widthOf(it.p) }); });
  relaxRim(l, sh.P); return l;
}

// Settles everything in place; returns bodies for drawing. There is a round nucleoid for each copy of the genome.
export function pack(g, sh, extraItems = []) {
  const items = g.items.concat(extraItems);
  const rimL = settleRim(items, sh), bodies = [];
  items.forEach((it, i) => {
    if (!onRim(it.p)) bodies.push({ it, i, x: (it.x || 0) * (1 + sh.l / (2 * sh.r)), y: it.y || 0, r: radiusOf(it.p) });
  });
  const n = sh.shown, rc = Math.min(sh.r * 0.56, Math.sqrt(sh.nucA / Math.PI)), lobes = [];
  for (let i = 0; i < n; i++) lobes.push({ x: n > 1 ? (i / (n - 1) - 0.5) * sh.l : 0, y: 0.05 * Math.sin(i * 2.3), r: rc, dna: 1 }); // spread along the cell
  const all = lobes.concat(bodies);
  for (let k = 0; k < 50; k++) {
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); const want = (a.r + b.r) * (a.dna && b.dna ? 0.9 : 0.98);
      if (d < want) { if (d < 1e-4) { dx = 0.01; dy = 0.012 * (i % 2 ? 1 : -1); d = 0.016; } const m = (want - d) / d / 2, wa = a.dna ? 0.6 : 1; a.x -= dx * m * wa; a.y -= dy * m * wa; b.x += dx * m; b.y += dy * m; }
    }
    for (const b of all) inside(sh, b, 0.13);
  }
  return { rim: rimL, bodies, lobes };
}

// Users before makers, so each complex hears in the same step what its products are wanted for. In a loop, where a
// maker also uses what its users make, the first complex in the genome goes first and takes the previous step's requests.
function requestOrder(ph) {
  const n = ph.enz.length, done = new Uint8Array(n), order = [];
  const waits = j => ph.enz[j].rx.prL.some(([i]) => {
    const u = ph.users[i];
    for (let k = 0; k < u.length; k += 2) if (u[k] !== j && !done[u[k]]) return true;
    return false;
  });
  while (order.length < n) {
    let next = 0;
    while (next < n && (done[next] || waits(next))) next++;
    if (next === n) next = done.indexOf(0);
    done[next] = 1; order.push(next);
  }
  return order;
}

export function express(g) {
  const sh = shape(g), { r, l } = sh;
  const V = Math.PI * r * r * l + 4 / 3 * Math.PI * r ** 3, SA = TAU * r * l + 4 * Math.PI * r * r;
  const cap = 12 + 9 * V;
  const spare = g.extra / 4;
  const ph = { g, sh, V, SA, cap, L: l + 2 * r, nuc: sh.nuc, cx: complexity(g), genome: genomeSize(g), need: sh.need, copies: sh.copies };
  ph.dna = ph.genome * sh.copies;
  ph.M = new Float64Array(NF); ph.caps = new Float64Array(NF).fill(cap);
  ph.enz = []; ph.mov = []; ph.sec = []; ph.att = []; ph.mpBonus = 0; ph.ants = [];
  const use = new Set(BLOCKS), makes = new Set();
  let size = 0, aa = 0;
  const boost = ph.boost = 1 + 0.6 * spare / (1 + spare); // spare genome copies raise expression
  const sOf = new Map(settleRim(g.items, sh).map(a => [a.i, a.s]));
  g.items.forEach((it, i) => {
    const p = it.p; size += p.size; aa += 2.2 * p.size;
    if (p.type === 'enzyme') {
      const rx = rxOf(p);
      ph.enz.push(enzymeAt({ p, rx, rate: p.rate * boost, i }));
      rx.reL.forEach(x => use.add(x[0])); rx.prL.forEach(x => makes.add(x[0]));
    } else if (p.type === 'movement') {
      const n = rim(sh, sOf.get(i)); // pushes best from the back; tufts elsewhere still bundle
      ph.mov.push({ p, F: p.force * (0.45 + 0.55 * clamp(-n.nx)), s: sOf.get(i) });
    } else if (p.type === 'secretion') { // secretors of one agent fire together, each from its own place on the rim, and each counts in full
      const q = ph.sec.find(x => x.p.agent === p.agent), at = { p, s: sOf.get(i) };
      if (q) { q.n++; q.power += p.power; q.at.push(at); if (p.power > q.p.power) q.p = p; } else ph.sec.push({ p, n: 1, power: p.power, at: [at] });
    }
    else if (p.type === 'attachment') ph.att.push({ p, s: sOf.get(i) });
    else if (p.type === 'micro') { ph.M[p.res] += p.cap; ph.caps[p.res] += p.cap; }
    else if (p.type === 'plasmid') ph.mpBonus += p.mp * Math.pow(0.8, ph.nPlasmid = (ph.nPlasmid || 0) + 1) / 0.8;
    else if (p.type === 'antenna') ph.ants.push({ p, ant: p.ant * boost }); // pigment for the cell's reaction centres (share)
  });
  ph.mpBonus = Math.round(ph.mpBonus);

  // Keep building blocks, inputs to other enzymes and compounds with dedicated storage.
  const keep = i => use.has(i) || ph.M[i] > 0;
  for (const e of ph.enz) {
    // Flat index/count pairs are traversed on every cell tick.
    e.inputs = e.rx.reL.flat();
    // Copying comes first on every store it draws from, as on the ATP store: complexes leave it the part below RESERVE.
    e.kept = e.rx.reL.map(([i]) => BLOCKS.has(i) ? RESERVE * ph.caps[i] : 0);
    e.outputs = e.rx.prL.flat();
    // The first of its products that copying or a complex uses, for the readout
    e.product = e.rx.prL.find(([i]) => use.has(i))?.[0] ?? -1;
  }
  // Who uses and who makes each compound, as flat [complex, count] pairs, so requests can pass from users to makers (live)
  ph.users = Array.from({ length: NF }, () => []); ph.makers = Array.from({ length: NF }, () => []);
  ph.enz.forEach((e, j) => { for (const [i, n] of e.rx.reL) ph.users[i].push(j, n); for (const [i, n] of e.rx.prL) ph.makers[i].push(j, n); });
  ph.order = requestOrder(ph);
  ph.use = [...use]; ph.makes = [...makes];
  // External products matter too. The surrounding concentration
  // determines how much can diffuse back out through the membrane.
  const sensesOxygen = ph.enz.some(e => e.rx.oxygenCost || e.rx.oxygenSensitive);
  ph.assayInputs = [...new Set([...ph.use, ...ph.makes, ...(sensesOxygen ? [IX.o2] : [])])];
  ph.sensesOxygen = sensesOxygen;
  ph.mass = size + 0.12 * ph.dna + 2 * V;
  const w = wallOf(g.wall), nm = g.wall.nm, wallQ = sh.P * nm * 0.034;
  // In units of body (BUILD): the membrane is lipids and the genome nucleotides, each laying down as much body as chem.js says.
  ph.cost = { aa: aa + wallQ * w.aa + 2, glc: wallQ * w.glc, fa: 0.5 * SA, nuc: 0.35 * ph.dna };
  ph.cost.all = ph.cost.aa + ph.cost.glc + ph.cost.fa + ph.cost.nuc;
  ph.cost.parts = { complexes: aa, genome: 0.35 * ph.dna, wall: wallQ, membrane: 0.5 * SA + 2 };
  // Free fatty acids are detergents, so a cell takes in only what its next membrane needs, as E. coli turns on its fatty acid pumps
  // only when it can burn them. A complex that works on them, or a lipid body to keep them in, lets it hold more.
  if (!ph.enz.some(e => e.rx.reL.some(x => x[0] === FA))) ph.caps[FA] = ph.M[FA] + ph.cost.fa / GLC_PER_FA;

  ph.costATP = COPY_ATP * ph.cost.all;
  // The same membrane limits uptake in the pond, the swimmer and the
  // planet. A thicker wall reduces the area available for transport.
  const surface = SA / (1 + nm / 110);
  ph.channels = RESOURCES.map((solute, i) => {
    const loose = !!solute.gas || !keep(i);
    const access = solute.solid && !ph.enz.some(e => e.rx.reL.some(([j]) => j === i)) ? SOLID : 1;
    const k = (loose ? 1.7 * (solute.quick || 1) : 0.56) * access * surface;
    return { i, loose, k };
  });
  ph.atpCap = 16 + 12 * V;
  ph.hpMax = 34 + 7 * V + 0.75 * nm;
  ph.keepUp = ecology.maintenance + ecology.maintenancePerMass * ph.mass; // maintenance, ATP/s
  ph.F = ph.mov.reduce((s, m) => s + m.F, 0);
  ph.F0 = GLIDE; // its own, with no motor at all
  // Stokes drag, as viscosity times a length (6 pi a for a ball of radius a): inertia does not exist down here. The body
  // is a rod pulled lengthwise (Tirado and de la Torre), and every motor drags its filament along with it, which
  // is why more motors stop paying: the speed tends to what one filament could push itself to.
  const d = 2 * (r + nm / 1000), p = Math.max(1, ph.L / d);
  let drag = TAU * ph.L / (Math.log(p) - 0.207 + 0.98 / p - 0.133 / (p * p));
  for (const m of ph.mov) drag += filamentDrag(m.p);
  ph.a = drag / (6 * Math.PI); // the ball that drags as much; Brownian motion feels the same drag
  ph.reach = ph.att.reduce((m, a) => Math.max(m, a.p.reach), 0);
  ph.grip = ph.att.reduce((s, a) => s + a.p.grip, 0);
  ph.radius = r + nm * 0.0035;
  return ph;
}

// Water's viscosity in mPa s, thinning as it warms
export const viscosity = T => Math.max(0.28, 1.75 * Math.exp(-0.0265 * T) + 0.06);
// A motor's filament, um long, and its drag pulled along its axis. A helix drags about twice what a straight rod of the
// same length would, close to what was measured for E. coli's flagellum.
export const filamentOf = p => (p.kind === 'archaellum' ? 1.7 + p.size * 0.35 : 2.5 + p.size * 0.6);
export const filamentDrag = p => { const f = filamentOf(p); return 2 * TAU * f / (Math.log(f / (p.kind === 'archaellum' ? 0.012 : 0.02)) - 0.2); };
// Every cell has a little thrust of its own with no motor at all, as gliding bacteria do, pN. It barely moves a big
// cell: anything long needs motors
export const GLIDE = 0.02;
// Effective radius in micrometres for both drawing and Brownian motion.
// Even single-cell fragments start visible, then shrink as cells collect material.
// A loose marine aggregate includes the space between its fibres. The
// rider and the collision test use the very same radius as the sprite.
export const flakeRadius = f => Math.max(0.08, (f.snow ? 0.28 + 0.21 * Math.cbrt(f.m0) :
  0.14 + 0.065 * Math.sqrt(f.m0)) * Math.sqrt(f.m / f.m0));
// How fast a body of radius a (um) spreads by Brownian motion, in um2/s: Stokes-Einstein. Thin, hot water matters most
export const brownian = (T, a) => 7.32e-4 * (T + 273) / (viscosity(T) * a);
// Seconds a Brownian push lasts. Everything that jiggles is pushed smoothly over this long, so it drifts instead of flickering,
// and still spreads as far over a second or more as brownian says
export const LAG = 0.15;
// How fast the water around a cell refills with compound i, units/s for each unit of concentration it is short. Measured
// on the world's grid, with the world's own spreading: drifting for a minute, a cell draws as if from a patch that grows
// with its length; swimming at v um/s, it also meets fresh water across a strip about 5 um wide.
export const waterRate = (ph, i, v = 0) =>
  HOLDS[i] * (MOBILITY[i] * (0.55 + 0.048 * ph.L) + 0.8 * v);
// How fast a cell can draw compound i from water at concentration 1, units/s: its transporters in series with the water
// around them, which it runs down. Small cells are held back by their transporters, big ones by the water.
export function drawRate(ph, i, v = 0) {
  const T = ph.channels[i].k, W = waterRate(ph, i, v);
  return T * W / (T + W);
}
// What a cell's motors push with in some water (T, pH), pN. They run worse in water that does not suit them
export const motorForce = (ph, at) => ph.mov.reduce((s, m) => s + m.F * (0.25 + 0.75 * fit(m.p, at.T, at.pH)), 0);
// How fast a cell swims flat out in that water, um/s
export const swimSpeed = (ph, at) => speedAt(ph, at.T, ph.F ? motorForce(ph, at) / ph.F : 1);
// What a generation costs, kept in the proportions of E. coli dividing about twice a day: building a copy most,
// swimming flat out at 25 um/s about three fifths of that, upkeep about a sixth [@Lynch2015, @Schavemaker2022].
// ATP to lay down one unit of amino acid or glucose as body:
export const COPY_ATP = 1.95;
// Swimming costs the work the motors do, thrust times speed, and motors waste most of what they burn. ATP per pN um
export const SWIM_ATP = 0.0166;
// How fast a cell swims on average, um/s, and the ATP/s that costs: three quarters of its best when it has energy to
// spare, as wild cells do
export const cruise = (ph, at) => swimSpeed(ph, at) * (ph.F ? 0.75 : 0.5);
export const cruiseCost = (ph, at) => SWIM_ATP * motorForce(ph, at) * 0.75 * cruise(ph, at);
// Thrust over drag: v = F / (6 pi eta a). pN in, um/s out. f is how well the motors run, 0 when they stop
export const speedAt = (ph, T, f = 1) => ((ph.F0 + ph.F * f) * 1000) / (6 * Math.PI * viscosity(T) * ph.a);

const mean = (ph, f) => {
  let s = 0, w = 0;
  for (const it of ph.g.items) { s += f(it.p) * it.p.size; w += it.p.size; }
  return w ? s / w : 1;
};
export const comfort = (ph, T, pH) => mean(ph, p => fit(p, T, pH));
export const suited = (ph, at) => mean(ph, p => works(p, at, ph));

// Progress is a view of the material in the daughter. A rounded sum
// cannot certify that each of its components has been paid for.
function copyFraction(cost, aa, glc, fa, nuc) {
  const fraction = (aa + glc + fa + nuc) / cost.all;
  if (fraction < 1) return fraction;
  return aa === cost.aa && glc === cost.glc && fa === cost.fa && nuc === cost.nuc
    ? 1 : 1 - Number.EPSILON / 2; // greatest representable fraction below one
}

class Cell {
  constructor(sp, x, y, rng) {
    this.sp = sp; this.x = x; this.y = y;
    this.dir = rng() * TAU; this.vx = this.vy = this.bx = this.by = this.br = 0;
    this.st = new Float64Array(NF);
    this.st[AA] = sp.ph.cap * 0.25; this.st[GLC] = sp.ph.cap * 0.35;
    this.atp = sp.ph.atpCap * 0.7; this.hp = sp.ph.hpMax;
    unlaid(this);
    this.want = rng() * TAU; this.thrust = 0; this.phase = rng() * 9;
    this.cd = this.shield = this.slow = this.flash = 0;
    this.tick = rng() * 0.2;
    this.net = new Float64Array(NF + 1);
    this.came = new Float64Array(NF); this.went = new Float64Array(NF);
  }
  get grow() { return copyFraction(this.sp.ph.cost, this.gAA, this.gGlc, this.gFa, this.gNuc); }
  get canDivide() { return !this.dead && this.hp > 0 && this.grow === 1; }
}

export function newCell(sp, x, y, rng = Math.random) {
  return new Cell(sp, x, y, rng);
}

const { substrateHalf } = ecology;
const fed = (v, cap) => v / (v + substrateHalf * cap);
// The share of the ATP store a cell needs before it grows
export const COPY_INTACT = 0.12;
export const GROWS = 0.3;
export const MIN_COPY_SECONDS = ecology.copySeconds;
// The share that complexes paid with ATP leave alone: they slow from half full and stop here, a little above where growth stops, so
// they spend only what is left once the cell has grown. Stopping below it would hold the store where the cell cannot grow, making
// building blocks it has no energy to build with.
const RESERVE = 0.35, EASY = 0.5;
const buys = e => e.E > 0 && !e.light;
// ATP is one more product: a complex whose reaction runs downhill also runs for it (live's throttle). A reaction centre
// earns as much from cyclic flow (cyclicATP) as from its products, so it runs only for what they are wanted for.
const earns = e => e.E < 0;
// What one complex can do here, before the cell's stores decide how much of it to use. The swimming cell (live) and a
// settled population (settledExchange) share these rules. like: heat and pH (fit). push: what pays an uphill reaction,
// the light share or the spare ATP. risk: oxygen exposure (oxygenExposure). Rate at full substrate, per rx.norm.
export const pushOf = (e, pool, spare) => e.E <= 0 ? 1 : buys(e) ? spare : pool;
export const enzymeRate = (e, like, push, risk) => e.rate * like * push * (e.rx.oxygenSensitive ? 1 - risk : 1);
// ATP each reaction costs, or earns if negative, including shielding from oxygen.
export const enzymePrice = (e, risk) => (buys(e) ? e.price : -e.atp) + e.rx.oxygenCost * risk;
// Heat or acid past what its complexes can take unfolds a cell: hit points lost per second.
const unfolding = intact => intact < 0.16 ? (0.16 - intact) * 55 : 0;
// What came into each store and what left it in one step, for the player's cell: a store can fill and empty at once, as when what it
// takes in is used as fast as it arrives, and its level then shows nothing of either
const CAME = new Float64Array(NF), WENT = new Float64Array(NF);

// For the player's cell: how hard each enzyme runs, and everything that can hold it back as a factor from 0 to 1,
// smoothed enough to read. like: heat and pH. push: the light, or the spare ATP, that pays for it. atp: use for more ATP.
// want: whether anything uses what it makes. '-i': enough of reactant i. '+i': enough of product i for what uses it.
// wanted: which of these the share of its rate that it is asked for (demand) counts against.
function watch(c, e, j, q, demand, wanted, short, ext, cycle, price, a, dt) {
  const { st, run } = c, { ph } = run, rx = e.rx;
  let least = 0;
  rx.reL.forEach(([i, n], k) => { q['-' + i] = fed(st[i], ph.cap); if (st[i] / n < st[rx.reL[least][0]] / rx.reL[least][1]) least = k; });
  if (short < 1 && rx.reL.length) q['-' + rx.reL[least][0]] *= short;
  q[wanted] = demand;
  const now = { ...q, f: ext / dt * rx.norm / e.rate, made: (cycle - ext * price) / dt }, r = run.enz[j];
  if (!r) { run.enz[j] = now; return; }
  // A limit that no longer applies eases off rather than vanishing, so the reason shown does not flicker.
  for (const k in r) if (!(k in now)) r[k] += (1 - r[k]) * a;
  for (const k in now) r[k] = k in r ? r[k] + (now[k] - r[k]) * a : now[k];
}

// Scratch for one step of one cell: each complex's heat-and-pH fit (LIKE), top rate (RATE), what it can do at the levels
// in its stores now (TOP) and with full stores and ATP to spare (FULL), per second, the product it is asked for (BY), and
// the least saturation among the inputs it can only take up (SAT, at ARG, then SAT2 without that one).
let LIKE = new Float64Array(16), RATE = LIKE.slice(), TOP = LIKE.slice(), FULL = LIKE.slice(), SAT = LIKE.slice(), SAT2 = LIKE.slice();
let BY = new Int32Array(16), ARG = BY.slice();
const DRAW = new Float64Array(NF);
// What each complex is asked to make, per second (asks), and how much of that goes to what its products are used for
// (flows, the rest refilling their stores). Each product must feed what uses it (what copying draws, and what its users
// run at) and keep its store at the level its users need to run as fast as their own products are used (fed), above the
// part complexes leave for copying. A user held back by an input the cell can only take up needs no more than that
// input lets it use. Makers of one compound share what it needs by what each can do now. A complex that earns ATP by
// running also runs for that (throttle), and its users must feed it. Nothing else fills a store.
function requests(c, ph, enzymes, asks, flows, throttle, dt, copying) {
  DRAW.fill(0);
  if (copying) for (const b of BUILD) DRAW[b.i] = Math.min(ph.cost[b.k] * copying / MIN_COPY_SECONDS, (ph.cost[b.k] - c[b.g]) / dt) / b.per;
  for (const j of ph.order) {
    let ask = 0, flow = 0, by = ph.enz[j].product;
    const out = ph.enz[j].outputs;
    for (let r = 0; r < out.length; r += 2) {
      const i = out[r], users = ph.users[i], makers = ph.makers[i];
      let use = DRAW[i], asked = 0;
      for (let u = 0; u < users.length; u += 2) {
        const k = users[u], power = earns(enzymes[k]) ? throttle : 0;
        // A user asks for what it is asked to make, as far as the inputs it can only take up allow, however low this
        // store is now: that is how a store its users have drained gets filled again.
        use += Math.max(Math.min(asks[k], RATE[k] / enzymes[k].rx.norm * SAT[k]), power * TOP[k]) * users[u + 1];
        if (FULL[k] > 0) asked = Math.max(asked, Math.min(Math.max(flows[k] / FULL[k], power),
          RATE[k] / enzymes[k].rx.norm / FULL[k] * (ARG[k] === i ? SAT2[k] : SAT[k])));
      }
      let all = 0;
      for (let k = 0; k < makers.length; k += 2) all += TOP[makers[k]] * makers[k + 1];
      const share = all > 0 ? TOP[j] / all : 1 / out[r + 1];
      flow = Math.max(flow, use * share);
      const level = (BLOCKS.has(i) ? RESERVE * ph.caps[i] : 0) + (asked < 1 ? substrateHalf * ph.cap * asked / (1 - asked) : Infinity);
      const gap = use * dt + Math.min(level, ph.caps[i]) - c.st[i];
      if (gap / dt * share > ask) { ask = gap / dt * share; by = i; }
    }
    asks[j] = ask; flows[j] = flow; BY[j] = by;
  }
}

// Only the loose store competes for electrons. Use the same encounter
// law as a substrate, with the oxygen held in microcompartments set aside.
// Reductions that cannot bind ATP slow down instead (rule 4 in chem.js).
export function oxygenExposure(loose, cap) {
  return fed(Math.max(0, loose), cap);
}
function adaptation(ph, env) {
  // comfort: how well its complexes work here. intact: how much of them keeps its shape, which only heat and pH take away. A cell
  // can sit in cold water as long as what still works there keeps it fed.
  let cf = 0, ci = 0, cw = 0;
  for (const it of ph.g.items) { cf += fit(it.p, env.T, env.pH) * it.p.size; ci += intact(it.p, env.T, env.pH) * it.p.size; cw += it.p.size; }
  const enzymes = ph.enz.map(e => enzymeAt(e, env.T));
  return { enzymes, comfort: cw ? cf / cw : 1, intact: cw ? ci / cw : 1, pool: share(ph, env.light, env, null, enzymes) };
}

// Copying draws each building block down to the same share of its store as it does ATP (GROWS).
export const kept = (ph, b) => GROWS * ph.caps[b.i];
// Stock required to finish one component without spending the reserve.
// Swimming, its HUD and the fast pond assay use the same units.
export const copyBill = (b, reserve, left) => reserve + left / b.per;

// Keep a funded copy funded. Its stock is the remaining bill plus any
// surplus. Subtracting thousands of rounded instalments independently
// from stock and bill can strand a complete set of ingredients.
function copyBlock(st, b, reserve, target, done, rate, trace) {
  const before = st[b.i], need = target - done;
  if (before <= reserve || need <= 0 || rate <= 0) return 0;
  const surplus = before - copyBill(b, reserve, need);
  let k = Math.min(target * rate, need);
  if (surplus >= 0) {
    const bill = copyBill(b, reserve, target - (done + k));
    // The full bill was funded. If only the reserve remains in the
    // store's units, this payment has bought the last block.
    if (bill === reserve) k = need;
    st[b.i] = surplus + bill;
  } else {
    // When stock runs out, spend it exactly, without converting twice.
    const available = (before - reserve) * b.per;
    k = Math.min(k, available);
    st[b.i] = k === available ? reserve : before - k / b.per;
  }
  if (trace) WENT[b.i] += before - st[b.i];
  return k;
}

// Half of the available stock every 1/40 s, whatever the step length.
const uptakeFraction = dt => 1 - 0.5 ** (dt * 40);

// One step of physiology. env supplies T, pH, light and conc(i); give(i, amount) returns matter to the water.
export function live(c, env, dt, o = {}) {
  const ph = c.sp.ph, st = c.st;
  const { trace, reactions } = o;
  const before = trace ? st.slice() : null, atp0 = c.atp;
  const uptake = env.uptake ?? uptakeFraction(dt);
  if (trace) { CAME.fill(0); WENT.fill(0); }
  const pond = env.pond, channels = pond || ph.channels;
  for (let j = 0; j < channels.length; j++) {
    const ch = channels[j], { i, k, loose } = ch;
    const ce = pond ? ch.c : env.conc(i);
    let d = loose ? k * (ce - Math.max(0, st[i] - ph.M[i]) / ph.cap) * dt
      : k * ce * Math.max(0, 1 - st[i] / ph.caps[i]) * dt;
    if (d > 0) d = Math.min(d, (pond ? ce * ch.q : env.avail(i)) * uptake);
    else d = Math.max(d, -st[i]);
    st[i] += d;
    if (pond) {
      // Only uptake depletes an assay pond. No other operation reads
      // it during this step, so refill immediately after uptake.
      const left = d > 0 ? Math.max(0, ce - d / ch.q) : ce;
      ch.c = ch.concentration + (left - ch.concentration) * ch.back;
    } else env.give(i, -d);
    reactions?.transfer?.(i, -d);
    if (trace) { if (d > 0) CAME[i] += d; else WENT[i] -= d; }
  }
  // Temperature, pH and light are constant throughout a pond assay.
  // A swimming cell in the live world reassesses them at every step.
  const habitat = env.habitat || adaptation(ph, env);
  c.comfort = habitat.comfort; c.intact = habitat.intact;
  const atpFull = clamp(c.atp / ph.atpCap), spare = clamp((atpFull - RESERVE) / (EASY - RESERVE));
  const ease = trace ? 1 - Math.exp(-dt * 1.2) : 0;
  if (trace && (!c.run || c.run.ph !== ph)) c.run = { ph, enz: [], keep: ph.keepUp, swim: 0, copy: 0 };
  const risk = oxygenExposure(st[IX.o2] - ph.M[IX.o2], ph.cap);
  let atp = atp0;
  // Energy metabolism runs for ATP as far as the store is short of full.
  const pool = habitat.pool, throttle = 1 - Math.pow(atpFull, 5), n = ph.enz.length;
  if (TOP.length < n) {
    LIKE = new Float64Array(2 * n); RATE = LIKE.slice(); TOP = LIKE.slice(); FULL = LIKE.slice(); SAT = LIKE.slice(); SAT2 = LIKE.slice();
    BY = new Int32Array(2 * n); ARG = BY.slice();
  }
  for (let j = 0; j < n; j++) {
    const e = habitat.enzymes[j], { inputs } = ph.enz[j];
    const like = LIKE[j] = pond ? env.likes[j] : fit(e.p, env.T, env.pH);
    const k = RATE[j] = enzymeRate(e, like, pushOf(e, pool, spare), risk);
    let sat = 1, least = 1, next = 1, at = -1;
    for (let r = 0; r < inputs.length; r += 2) {
      const f = fed(st[inputs[r]], ph.cap);
      sat = Math.min(sat, f);
      if (ph.makers[inputs[r]].length) continue;
      if (f < least) { next = least; least = f; at = inputs[r]; } else next = Math.min(next, f);
    }
    TOP[j] = k * sat / e.rx.norm; SAT[j] = least; SAT2[j] = next; ARG[j] = at;
    FULL[j] = (buys(e) ? enzymeRate(e, like, 1, risk) : k) / e.rx.norm;
  }
  if (c.asks?.length !== 2 * n) c.asks = new Float64Array(2 * n);
  const asks = c.asks.subarray(0, n), flows = c.asks.subarray(n);
  const copying = !c.load && c.atp > ph.atpCap * GROWS && c.intact > COPY_INTACT ? o.growth ?? 1 : 0;
  requests(c, ph, habitat.enzymes, asks, flows, throttle, dt, copying);
  for (let j = 0; j < n; j++) {
    const e = habitat.enzymes[j], rx = e.rx;
    const { inputs, outputs, kept } = ph.enz[j];
    const buy = buys(e), like = LIKE[j], k = RATE[j];
    const shield = rx.oxygenCost * risk;
    let sat = 1, lim = Infinity;
    for (let r = 0; r < inputs.length; r += 2) {
      const v = st[inputs[r]];
      sat = Math.min(sat, fed(v, ph.cap));
      lim = Math.min(lim, Math.max(0, v - kept[r >> 1]) / inputs[r + 1]);
    }
    const top = k * sat / rx.norm, power = earns(e) ? throttle * top : 0;
    const want = Math.min(top, Math.max(asks[j], power)) * dt, demand = top > 0 ? want / (top * dt) : 0;
    let ext = Math.min(want, lim * 0.9);
    const price = enzymePrice(e, risk);
    if (price > 0) ext = Math.min(ext, Math.max(0, atp - RESERVE * ph.atpCap) / price);
    const cycle = cyclicATP(e, k * dt / rx.norm, ext);
    if (cycle) {
      atp += cycle;
      reactions?.cycle(cycle);
    }
    if (trace) {
      const limits = { like, push: pushOf(e, pool, spare) };
      if (rx.oxygenSensitive) limits.oxygen = 1 - risk;
      if (rx.oxygenCost) limits.protection = price > 0 && want > 0 ? Math.min(1, ext / want) : 1;
      const wanted = power > 0 && power >= asks[j] ? 'atp' : BY[j] >= 0 ? '+' + BY[j] : 'want';
      watch(c, e, j, limits, demand, wanted, want > 0 ? ext / want : 1, ext, cycle, price, ease, dt);
    }
    if (ext <= 0) continue;
    reactions?.run(rx, ext, buy ? -e.price : e.atp, j, shield, idleYield(e));
    for (let r = 0; r < inputs.length; r += 2) st[inputs[r]] -= ext * inputs[r + 1];
    for (let r = 0; r < outputs.length; r += 2) st[outputs[r]] += ext * outputs[r + 1];
    if (trace) { for (const [i, n] of rx.reL) WENT[i] += ext * n; for (const [i, n] of rx.prL) CAME[i] += ext * n; }
    atp -= ext * price;
  }
  // What does not fit leaves again.
  for (let j = 0; j < channels.length; j++) {
    const i = channels[j].i;
    if (st[i] > ph.caps[i]) {
      if (trace) WENT[i] += st[i] - ph.caps[i];
      if (!pond) env.give(i, st[i] - ph.caps[i]);
      reactions?.transfer?.(i, st[i] - ph.caps[i]);
      st[i] = ph.caps[i];
    }
  }
  c.atp = Math.min(atp - (ph.keepUp + (o.work || 0)) * dt, ph.atpCap);
  let copy = 0, mend = 0;
  // replication: each part of the body is laid down from its own building block (BUILD), paid for in ATP, and none faster than the whole
  // cell could grow
  if (c.load) { // a virus has taken over
    const was = trace ? st.slice() : null;
    replicate(c, env, dt);
    if (trace) for (let i = 0; i < NF; i++) { const d = was[i] - st[i]; if (d > 0) WENT[i] += d; else CAME[i] -= d; }
  } else if (c.atp > ph.atpCap * GROWS && c.intact > COPY_INTACT) {
    const rate = dt / MIN_COPY_SECONDS * (o.growth ?? 1);
    const { cost } = ph, block = (k, done) => copyBlock(st, BUILD[k], kept(ph, BUILD[k]), cost[BUILD[k].k], done, rate, trace);
    const aa = block(0, c.gAA), glc = block(1, c.gGlc), fa = block(2, c.gFa), nuc = block(3, c.gNuc);
    c.gAA += aa; c.gGlc += glc; c.gFa += fa; c.gNuc += nuc;
    c.atp -= copy = COPY_ATP * (aa + glc + fa + nuc);
  }
  let hurt = 0;
  if (c.atp <= 0) { c.atp = 0; hurt += 2; c.why = 'starved of energy'; }
  if (unfolding(c.intact)) { hurt += unfolding(c.intact); c.why = 'denatured by the water'; }
  if (hurt) c.hp -= hurt * dt;
  else if (c.hp < ph.hpMax && atpFull > 0.25) { c.hp = Math.min(ph.hpMax, c.hp + 1.6 * dt); c.atp -= mend = 0.25 * dt; }
  if (trace) {
    for (let i = 0; i < NF; i++) { c.net[i] += ((st[i] - before[i]) / dt - c.net[i]) * ease; c.came[i] += (CAME[i] / dt - c.came[i]) * ease; c.went[i] += (WENT[i] / dt - c.went[i]) * ease; }
    c.net[NF] += ((c.atp - atp0) / dt - c.net[NF]) * ease;
    const r = c.run; r.keep += (ph.keepUp + mend / dt - r.keep) * ease; r.swim += ((o.work || 0) - r.swim) * ease; r.copy += (copy / dt - r.copy) * ease;
    r.sinceCopy = copy > 0 ? 0 : (r.sinceCopy || 0) + dt;
  }
}

// The water right around one cell, which it runs down as it feeds and which refills from the water beyond.
export const feedingSquares = ph => ph ? Math.max(1, ph.L / 2.5) : 1;
export function pond(ph, at, v, dt, assay = false) {
  const habitat = adaptation(ph, at);
  const likes = habitat.enzymes.map(e => fit(e.p, at.T, at.pH));
  // Assays start empty. Only reactants, products, building blocks and
  // inhibitors affect the result. Forecasts can start with full stores.
  const active = assay ? ph.assayInputs : RESOURCES.keys();
  const squares = feedingSquares(ph);
  const channels = Array.from(active, i => {
    const { loose, k } = ph.channels[i], q = HOLDS[i] * squares;
    return { i, loose, k, q, back: Math.exp(-waterRate(ph, i, v) * dt / q), concentration: at.c[i], c: at.c[i] };
  });
  return { habitat, likes, pond: channels, uptake: uptakeFraction(dt) };
}
// What a genome would do in its water: the same physiology, run for a while, swimming about as wild cells do and running
// down the water around it as it feeds. at supplies T, pH, light and concentrations c (World.expect or World.around).
// Returns what each enzyme could earn there, the ATP left over, and the time to copy.
export function forecast(g, at) {
  const sp = { g, ph: express(g) }, { ph } = sp, dt = 0.2, v = cruise(ph, at), water = () => pond(ph, at, v, dt);
  const able = newCell(sp, 0, 0, () => 0.5), near = water();
  for (let i = 0; i < 100; i++) {
    able.atp = ph.atpCap * 0.5; // never so full of ATP that it rests
    live(able, near, dt, { trace: true });
  }
  const made = able.run.enz.map(e => e.made), c = newCell(sp, 0, 0, () => 0.5), env = water(), work = cruiseCost(ph, at);
  let steps = 0, was;
  while (steps < 60 / dt && c.grow < 1 && c.hp > 0) {
    if (steps === 40 / dt) was = BUILD.map(b => c[b.g]);
    live(c, env, dt, { work }); steps++;
  }
  let t = steps * dt;
  // Extrapolate the last 20 seconds of each unfinished component separately.
  if (c.hp <= 0) t = Infinity;
  else if (c.grow < 1) t += Math.max(...BUILD.map((b, i) => timeFor(ph.cost[b.k] - c[b.g], (c[b.g] - was[i]) / 20)));
  return { ph, made, atp: made.reduce((a, b) => a + b, 0) - ph.keepUp - work, t, died: c.hp <= 0 };
}

// What a cell comes apart into when it dies, of each compound: its stores, its body and what it was laying down for the next, the
// membrane as lipids and the genome as nucleotides (World.lyse, which spreads the same about)
export function contents(c, cost = c.sp.ph.cost) {
  const o = Float64Array.from(c.st);
  for (const b of BUILD) o[b.i] += (c[b.g] + cost[b.k]) / b.per;
  return o;
}
// One complete daughter, expressed in the same compounds released by
// lysis. Empty storage capacity and partially built copies cost no extra
// material.
export function biomass(ph, target = ph) {
  const body = Array(NF).fill(0);
  let units = 0;
  for (const { i, k, per } of BUILD) {
    const n = Math.max(ph.cost[k], target.cost[k]);
    body[i] = n / per;
    units += n;
  }
  return Object.freeze({ body: Object.freeze(body), copyATP: COPY_ATP * units });
}

// Sample metabolic capabilities, never extrapolate partially constructed
// material into births. The uptake budget and recurring ATP supply decide
// whether these reactions can build a complete cell.
export function exchange(g, at, recipe) {
  return settledExchange(express(g), at, recipe);
}

// What a settled population's newborn holds in its stores besides its body: the reserve that copying leaves in held
// stores (kept). Whatever else a daughter takes of its mother's stores returns to the water when it dies, so the
// population's books leave it in the water.
export const newbornStores = ph => RESOURCES.map((_, i) =>
  ph.channels[i].loose || !ph.caps[i] || !BLOCKS.has(i) ? 0 : GROWS * ph.caps[i]);
// A settled population: every store holds steady, so what the cells take in or make equals what they use, give off
// or build into daughters. Each complex makes only what copying, its users and the cell's ATP ask of it (requests), so
// the levels in held stores move nothing in or out. What is left is each complex's top rate here, by the swimming cell's
// own rules (enzymeRate, enzymePrice), and the budget of uptake, ATP and daughters that CellBudget solves on every
// chemistry trial, making as little as that budget allows. The water enters only there, through uptake and the
// saturation of loose inputs, so a plan depends on the machinery and on the light, heat, acidity and oxygen that set its
// top rates.
// feeding: { stock, draw, graze } for particulate food (feedingExchange).
export function settledExchange(ph, at, recipe, feeding) {
  const { body, copyATP } = recipe ?? biomass(ph);
  const habitat = adaptation(ph, at), v = cruise(ph, at);
  // Water that unfolds its complexes kills a cell as fast as it kills a swimmer.
  const unfold = unfolding(habitat.intact);
  if (unfold) return new ReactionSum().exchange(1, 0, body, 0, ph.hpMax / unfold);
  const c = feeding?.stock ?? at.c, upkeep = ph.keepUp + cruiseCost(ph, at);
  const limit = habitat.intact > COPY_INTACT ? 1 / MIN_COPY_SECONDS : 0;
  const likes = habitat.enzymes.map(e => fit(e.p, at.T, at.pH));
  const loose = ph.channels.map(ch => +ch.loose);
  const draw = feeding?.draw ?? Float64Array.from(RESOURCES, (_, i) => drawRate(ph, i, v));
  // An enzyme works no faster than a full store of its held inputs allows (live's fed).
  const held = habitat.enzymes.map(e => e.rx.reL.reduce((f, [i]) => loose[i] ? f : Math.min(f, fed(ph.caps[i], ph.cap)), 1));
  // A daughter takes half of each store, and a newborn counts only what copying must leave. Copying leaves a share of
  // the ATP store (GROWS); energy metabolism fills the rest whenever it has energy to spare (live's throttle), so the
  // budget adds up to that much more ATP per newborn once growth is paid for (store).
  const carried = newbornStores(ph), newborn = body.map((n, i) => n + carried[i]);
  const charge = copyATP + GROWS * ph.atpCap;
  const transport = { draw, c, free: true, loose, graze: feeding?.graze, store: (1 - GROWS) * ph.atpCap };
  // Free oxygen inside: the water's, plus what the cell makes itself and
  // must push out through the same membrane and surrounding water.
  let inside = Math.max(0, c[IX.o2]), q;
  for (let pass = 0; pass < 4; pass++) {
    const risk = oxygenExposure(inside * ph.cap, ph.cap), sum = new ReactionSum();
    habitat.enzymes.forEach((e, j) => {
      const most = enzymeRate(e, likes[j], pushOf(e, habitat.pool, 1), risk) / e.rx.norm, top = most * held[j];
      if (top > 0) sum.run(e.rx, top, buys(e) ? -e.price : e.atp, j, e.rx.oxygenCost * risk, idleYield(e));
      // Cyclic flow is not limited by the stores, so it can also use what they leave of the complex (live).
      if (most > top) sum.cycle((most - top) * idleYield(e));
    });
    q = sum.exchange(1, limit, newborn, upkeep, 0, charge, transport);
    const next = Math.max(0, c[IX.o2]) + (draw[IX.o2] > 0 ? Math.max(0, q[IX.o2]) / draw[IX.o2] : 0);
    if (!ph.sensesOxygen || Math.abs(next - inside) <= 1e-3 * next) break;
    inside = next;
  }
  return q;
}
