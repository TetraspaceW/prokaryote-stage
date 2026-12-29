// A genome is what the player edits; a phenotype is everything physical derived from it.
import { clamp, TAU } from './util.js';
import { AtomBalance, CHEM, IX, RX, NF, RESOURCES, HOLDS, ATP_PER_MJ, GLC_PER_FA, NUC_UNITS } from './chem.js';
import { wallOf, TYPES, rxOf, energyOf, centre, byLight, coreShare } from './parts.js';
import { sunlit, lit, caught, CORE, photoATP, photonCost } from './biomes.js';
import { ecology } from './geology.js';
import { replicate } from './virus.js';

export const AA = IX.aa, GLC = IX.glc, FA = IX.fa, NUC = IX.nuc, ACE = IX.ace;
// What a cell builds from: amino acids for its complexes, amino acids and glucose for its wall, lipids for its membrane and nucleotides for its genome
export const BLOCKS = new Set([AA, GLC, FA, NUC]);
// Each block, with what it is called in ph.cost, the share of the body copied so far (on the cell), how much body one unit of it lays down
// (chem.js), and how much of a full store the cell keeps back for its complexes to work on
export const BUILD = [
  { i: AA, k: 'aa', g: 'gAA', per: 1, keep: 0.06 },
  { i: GLC, k: 'glc', g: 'gGlc', per: 1, keep: 0.1 },
  { i: FA, k: 'fa', g: 'gFa', per: GLC_PER_FA, keep: 0 },
  { i: NUC, k: 'nuc', g: 'gNuc', per: NUC_UNITS, keep: 0 },
];
// An absent supply only blocks copying if the cell still needs that component.
export const timeFor = (cost, supply) => cost <= 0 ? 0 : supply > 0 ? cost / supply : Infinity;
export const laid = c => c.gAA + c.gGlc + c.gFa + c.gNuc; // how much of its next body a cell has copied
export const unlaid = c => { c.gAA = c.gGlc = c.gFa = c.gNuc = c.grow = 0; };

// Rust is solid: a cell takes in only what its surface can dissolve, this share of what it would of a dissolved compound, unless a
// complex of its own works on rust, which reaches the grains with cytochromes on the cell's surface, as Geobacter's nanowires do
export const SOLID = 0.1;
const solid = (ph, i) => ph.take[i];
export const fit = (p, T, pH) => { const a = (T - p.T) / p.Tw, b = (pH - p.pH) / p.pHw; return Math.exp(-0.5 * (a * a + b * b)); };
// How much of a complex keeps its shape in some water. Heat past what it likes unfolds it, as acid and alkali do either way, but cold
// only slows it (fit), as a fridge keeps bacteria alive: proteins unfold in the cold only well below freezing, colder than any water here.
export const intact = (p, T, pH) => fit(p, Math.max(T,p.T), pH);
// Uphill reactions are paid for with light or with ATP. Light is a budget (lit, in biomes.js); ATP is spent as they run, in live(),
// so water never holds those back. Near-neutral complexes (neutralAt) pay with ATP whatever they were grown to be paid with, as light
// cannot pay a complex less than it needs to bank.
export { byLight, payment } from './parts.js';

// Keep the genome's nominal yield for the catalogue. The pond assay,
// swimming cell and selection forecast use the same price in this water.
export function enzymeAt(e, T = e.p.T) {
  const { p, rx, rate, i, wanted } = e;
  const E = energyOf(p, T, e.E);
  const light = E > 0 && byLight(p, T);
  if (e.E === E && e.light === light) return e;
  const cyclic = light && photoATP(rx) > 0;
  return { p, rx, i, rate, wanted, E, light, cyclic,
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
    if (E > 0 && byLight(extra, T)) add(extra, extra.rate * ph.boost, photonCost(rx, E), rx.norm);
  }
  for (const a of ph.ants) ant += a.ant * whole(a.p);
  return need > 0 ? clamp(caught(light, ant) / need) : 1;
};
// Use the same water temperature when estimating the cost of adding a complex.
// ph: the cell, whose pigment a reaction centre shares, in water at as for share; without it, a reaction centre has only its own core.
export const drive = (p, light, ph, at) => {
  const T = at?.T ?? p.T;
  if (!byLight(p, T)) return 1;
  return ph ? share(ph, light, at, p) : coreShare(rxOf(p), light, energyOf(p, T));
};
export const driven = (p, T = p.T) => p.type === 'enzyme' && energyOf(p, T) > 0;
// How well a complex would do in some water, of its best. fit alone says whether the water harms it: darkness stops a complex but does not
export const works = (p, at, ph) => fit(p, at.T, at.pH) * (driven(p, at.T) ? drive(p, at.light, ph, at) : 1);
// How well a reaction centre would do with pigment enough to run it flat out in full sun, of the same make as itself: then only the
// dark, and the water, hold it back. A cell may have more pigment than that, and do better in dim light.
export const pigmented = (p, at) => Math.min(fit(p, at.T, at.pH), sunlit(at.light) * intact(p, at.T, at.pH));
// The same, as webs judge it while they grow, by each reaction's energy at 25 °C
export const grown = (p, at) => {
  const r = rxOf(p), d = p.type === 'enzyme' && r.E > 0;
  return fit(p, at.T, at.pH) * (!d ? 1 : byLight(p) ? lit(r, at.light) : 1);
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

  ph.keep = RESOURCES.map((_, i) => use.has(i) || ph.M[i] > 0);
  ph.take = Float64Array.from({ length: NF }, (_, i) => (CHEM[i].solid && !ph.enz.some(e => e.rx.reL.some(x => x[0] === i)) ? SOLID : 1)); // how readily it takes each in
  // What an enzyme makes is wanted if the cell builds from it, stores it or works on it with another enzyme: only then is it worth paying ATP for
  for (const e of ph.enz) e.wanted = e.rx.prL.some(([i]) => BLOCKS.has(i) || ph.M[i] > 0 || ph.enz.some(f => f !== e && f.rx.reL.some(x => x[0] === i)));
  ph.use = [...use]; ph.makes = [...makes];
  // A solute can affect the assay without being food or an enzyme input.
  const sensesOxygen = ph.enz.some(e => e.rx.oxygenCost || e.rx.oxygenSensitive);
  ph.assayInputs = sensesOxygen && !use.has(IX.o2) ? [...ph.use, IX.o2] : ph.use;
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
  ph.wf = 1 / (1 + nm / 110);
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
export const flakeRadius = f => Math.max(0.08, (0.14 + 0.065 * Math.sqrt(f.m0)) * Math.sqrt(f.m / f.m0));
// How fast a body of radius a (um) spreads by Brownian motion, in um2/s: Stokes-Einstein. Thin, hot water matters most
export const brownian = (T, a) => 7.32e-4 * (T + 273) / (viscosity(T) * a);
// Seconds a Brownian push lasts. Everything that jiggles is pushed smoothly over this long, so it drifts instead of flickering,
// and still spreads as far over a second or more as brownian says
export const LAG = 0.15;
// How fast the water around a cell refills with compound i, units/s for each unit of concentration it is short. Measured
// on the world's grid, with the world's own spreading: drifting for a minute, a cell draws as if from a patch that grows
// with its length; swimming at v um/s, it also meets fresh water across a strip about 5 um wide.
export const waterRate = (ph, i, v = 0) => { const c = CHEM[i]; return HOLDS[i] * ((c.gas ? 2.4 : 1) * (c.quick ? 1.25 : 1) * (0.55 + 0.048 * ph.L) + 0.8 * v); };
// How fast a cell can draw compound i from water at concentration 1, units/s: its transporters in series with the water
// around them, which it runs down. Small cells are held back by their transporters, big ones by the water.
export function drawRate(ph, i, v = 0) {
  const T = (CHEM[i].gas ? 1.7 * (CHEM[i].quick || 1) : 0.56 * solid(ph, i)) * ph.SA * ph.wf, W = waterRate(ph, i, v);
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

export function newCell(sp, x, y, rng = Math.random) {
  const ph = sp.ph, st = new Float64Array(NF);
  st[AA] = ph.cap * 0.25; st[GLC] = ph.cap * 0.35;
  return {
    sp, x, y, dir: rng() * TAU, vx: 0, vy: 0, bx: 0, by: 0, br: 0, st, atp: ph.atpCap * 0.7, hp: ph.hpMax, gAA: 0, gGlc: 0, gFa: 0, gNuc: 0, grow: 0,
    want: rng() * TAU, thrust: 0, phase: rng() * 9, cd: 0, shield: 0, slow: 0, flash: 0, tick: rng() * 0.2, net: new Float64Array(NF + 1), came: new Float64Array(NF), went: new Float64Array(NF),
  };
}

const fed = (v, cap) => v / (v + ecology.substrateHalf * cap);
const roomFor = (v, cap) => clamp((1 - v / cap) / (1 - ecology.reserveFraction));
// The share of the ATP store a cell needs before it grows
const COPY_INTACT = 0.12;
export const GROWS = 0.3;
export const MIN_COPY_SECONDS = ecology.copySeconds;
// The share that complexes paid with ATP leave alone: they slow from half full and stop here, a little above where growth stops, so
// they spend only what is left once the cell has grown. Stopping below it would hold the store where the cell cannot grow, making
// building blocks it has no energy to build with.
const RESERVE = 0.35, EASY = 0.5;
const buys = e => e.E > 0 && !e.light;
// What came into each store and what left it in one step, for the player's cell: a store can fill and empty at once, as when what it
// takes in is used as fast as it arrives, and its level then shows nothing of either
const CAME = new Float64Array(NF), WENT = new Float64Array(NF);

// For the player's cell: how hard each enzyme runs, and everything that can hold it back as a factor from 0 to 1,
// smoothed enough to read. like: heat and pH. push: the light, or the spare ATP, that pays for it. atp: use for more ATP.
// want: whether anything uses what a complex paid with ATP makes. '-i': enough of reactant i. '+i': room for product i.
function watch(c, e, j, q, short, thrift, ext, cycle, price, a, dt) {
  const { st, run } = c, { ph } = run, rx = e.rx;
  let least = 0;
  rx.reL.forEach(([i, n], k) => { q['-' + i] = fed(st[i], ph.cap); if (st[i] / n < st[rx.reL[least][0]] / rx.reL[least][1]) least = k; });
  if (short < 1 && rx.reL.length) q['-' + rx.reL[least][0]] *= short;
  if (thrift < 1) q['-' + GLC] *= thrift;
  for (const [i] of rx.prL) if (ph.keep[i] && (BLOCKS.has(i) || ph.M[i])) q['+' + i] = roomFor(st[i], ph.caps[i]);
  const now = { ...q, f: ext / dt * rx.norm / e.rate, made: (cycle - ext * price) / dt }, r = run.enz[j];
  if (!r || ('want' in r) !== ('want' in q)) run.enz[j] = now; else for (const k in now) r[k] += (now[k] - r[k]) * a;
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

// One step of physiology. env supplies T, pH, light and conc(i); give(i, amount) returns matter to the water.
export function live(c, env, dt, o = {}) {
  const ph = c.sp.ph, st = c.st, SA = ph.SA * ph.wf;
  const before = o.trace ? Float64Array.from(st) : null, atp0 = c.atp;
  const uptake = 1 - 0.5 ** (dt * 40); // half of it every 1/40 s, however often it is asked
  if (o.trace) { CAME.fill(0); WENT.fill(0); }
  const water = env.pond;
  for (let j = 0; j < (water ? water.length : NF); j++) {
    const ch = water && water[j], i = ch ? ch.i : j;
    const ce = ch ? ch.c : env.conc(i);
    let d;
    if (ch ? ch.loose : CHEM[i].gas || !ph.keep[i]) {
      const k = ch ? ch.k : 1.7 * (CHEM[i].quick || 1) * solid(ph, i) * SA;
      const loose = Math.max(0, st[i] - ph.M[i]);
      d = k * (ce - loose / ph.cap) * dt;
    } else {
      const k = ch ? ch.k : 0.56 * solid(ph, i) * SA;
      d = k * ce * Math.max(0, 1 - st[i] / ph.caps[i]) * dt;
    }
    if (d > 0) d = Math.min(d, (ch ? ce * ch.q : env.avail(i)) * uptake);
    else d = Math.max(d, -st[i]);
    st[i] += d;
    if (ch) {
      // Only uptake depletes an assay pond. No other operation reads
      // it during this step, so refill immediately after uptake.
      const left = d > 0 ? Math.max(0, ce - d / ch.q) : ce;
      ch.c = ch.concentration + (left - ch.concentration) * ch.back;
    } else env.give(i, -d);
    if (o.trace) { if (d > 0) CAME[i] += d; else WENT[i] -= d; }
  }
  // Temperature, pH and light are constant throughout a pond assay.
  // A swimming cell in the live world reassesses them at every step.
  const habitat = env.habitat || adaptation(ph, env);
  c.comfort = habitat.comfort; c.intact = habitat.intact;
  const atpFull = clamp(c.atp / ph.atpCap), spare = clamp((atpFull - RESERVE) / (EASY - RESERVE)), ease = 1 - Math.exp(-dt * 1.2);
  if (o.trace && (!c.run || c.run.ph !== ph)) c.run = { ph, enz: [], keep: ph.keepUp, swim: 0, copy: 0 };
  const risk = oxygenExposure(st[IX.o2] - ph.M[IX.o2], ph.cap);
  const pool = habitat.pool, throttle = 1 - Math.pow(atpFull, 5) * 0.96;
  for (let j = 0; j < ph.enz.length; j++) {
    const e = habitat.enzymes[j], rx = e.rx, cached = env.enzymes?.[j];
    const buy = cached ? cached.buy : buys(e), like = cached ? cached.like : fit(e.p, env.T, env.pH);
    const push = e.E <= 0 ? 1 : buy ? spare : pool;
    const shield = rx.oxygenCost * risk;
    const k = e.rate * like * push * (rx.oxygenSensitive ? 1 - risk : 1);
    let sat = 1, lim = Infinity;
    for (let r = 0; r < rx.reL.length; r++) {
      const pair = rx.reL[r], v = st[pair[0]];
      sat = Math.min(sat, fed(v, ph.cap));
      lim = Math.min(lim, v / pair[1]);
    }
    let block = 1, builds = false;
    if (cached) {
      builds = cached.storage.length > 0;
      for (let r = 0; r < cached.storage.length; r++) {
        const i = cached.storage[r];
        block = Math.min(block, roomFor(st[i], ph.caps[i]));
      }
    } else {
      for (const [i] of rx.prL) if (ph.keep[i] && (BLOCKS.has(i) || ph.M[i])) {
        builds = true;
        block = Math.min(block, roomFor(st[i], ph.caps[i]));
      }
    }
    let idle = builds ? 1 : throttle;
    if (buy) idle = e.wanted ? 1 : 0; // what ATP pays for runs whenever there is ATP to spare, if anything uses it
    const thrift = builds && (cached ? cached.glucose : rx.reL.some(x => x[0] === GLC)) && st[GLC] < 0.12 * ph.cap ? 0.4 : 1;
    const want = k * sat * (block * idle * thrift) / rx.norm * dt;
    let ext = Math.min(want, lim * 0.9);
    const price = (buy ? e.price : -e.atp) + shield;
    if (price > 0) ext = Math.min(ext, Math.max(0, c.atp - RESERVE * ph.atpCap) / price);
    const cycle = cyclicATP(e, k * dt / rx.norm, ext);
    if (cycle) {
      c.atp += cycle;
      o.reactions?.cycle(e, k * dt / rx.norm, ext);
    }
    if (o.trace) {
      const limits = buy ? { like, push, want: idle } : { like, push, atp: idle };
      if (rx.oxygenSensitive) limits.oxygen = 1 - risk;
      if (rx.oxygenCost) limits.protection = price > 0 && want > 0 ? Math.min(1, ext / want) : 1;
      watch(c, e, j, limits, want > 0 ? ext / want : 1, thrift, ext, cycle, price, ease, dt);
    }
    if (ext <= 0) continue;
    o.reactions?.run(rx, ext, buy ? -e.price : e.atp, j, shield, idleYield(e));
    for (let r = 0; r < rx.reL.length; r++) { const pair = rx.reL[r]; st[pair[0]] -= ext * pair[1]; }
    for (let r = 0; r < rx.prL.length; r++) { const pair = rx.prL[r]; st[pair[0]] += ext * pair[1]; }
    if (o.trace) { for (const [i, n] of rx.reL) WENT[i] += ext * n; for (const [i, n] of rx.prL) CAME[i] += ext * n; }
    c.atp -= ext * price;
  }
  // what does not fit leaves again
  for (let j = 0; j < (water ? water.length : NF); j++) {
    const i = water ? water[j].i : j;
    if (st[i] > ph.caps[i]) {
      if (o.trace) WENT[i] += st[i] - ph.caps[i];
      if (!water) env.give(i, st[i] - ph.caps[i]);
      st[i] = ph.caps[i];
    }
  }
  c.atp -= (ph.keepUp + (o.work || 0)) * dt;
  c.atp = Math.min(c.atp, ph.atpCap);
  let copy = 0, mend = 0;
  // replication: each part of the body is laid down from its own building block (BUILD), paid for in ATP, and none faster than the whole
  // cell could grow
  if (c.load) { // a virus has taken over
    const was = o.trace ? Float64Array.from(st) : null;
    replicate(c, env, dt);
    if (o.trace) for (let i = 0; i < NF; i++) { const d = was[i] - st[i]; if (d > 0) WENT[i] += d; else CAME[i] -= d; }
  } else if (c.grow < 1 && c.atp > ph.atpCap * GROWS && c.intact > COPY_INTACT) {
    const rate = dt / MIN_COPY_SECONDS * (o.growth ?? 1);
    let n = 0;
    for (const b of BUILD) {
      const k = Math.max(0, Math.min(ph.cost[b.k] * rate, ph.cost[b.k] - c[b.g], (st[b.i] - ph.cap * b.keep) * b.per));
      st[b.i] -= k / b.per;
      c[b.g] += k;
      n += k;
      if (o.trace) WENT[b.i] += k / b.per;
    }
    c.atp -= copy = COPY_ATP * n;
    c.grow = laid(c) / ph.cost.all;
    if (c.grow > 0.9995) c.grow = 1;
  }
  let hurt = 0;
  if (c.atp <= 0) { c.atp = 0; hurt += 2; c.why = 'starved of energy'; }
  if (c.intact < 0.16) { hurt += (0.16 - c.intact) * 55; c.why = 'denatured by the water'; }
  if (hurt) c.hp -= hurt * dt;
  else if (c.hp < ph.hpMax && atpFull > 0.25) { c.hp = Math.min(ph.hpMax, c.hp + 1.6 * dt); c.atp -= mend = 0.25 * dt; }
  if (o.trace) {
    for (let i = 0; i < NF; i++) { c.net[i] += ((st[i] - before[i]) / dt - c.net[i]) * ease; c.came[i] += (CAME[i] / dt - c.came[i]) * ease; c.went[i] += (WENT[i] / dt - c.went[i]) * ease; }
    c.net[NF] += ((c.atp - atp0) / dt - c.net[NF]) * ease;
    const r = c.run; r.keep += (ph.keepUp + mend / dt - r.keep) * ease; r.swim += ((o.work || 0) - r.swim) * ease; r.copy += (copy / dt - r.copy) * ease;
  }
}

// The water right around one cell, which it runs down as it feeds and which refills from the water beyond.
export const feedingSquares = ph => ph ? Math.max(1, ph.L / 2.5) : 1;
export function pond(ph, at, v, dt, assay = false) {
  const habitat = adaptation(ph, at);
  const enzymes = habitat.enzymes.map(e => ({
    buy: buys(e), like: fit(e.p, at.T, at.pH), glucose: e.rx.reL.some(x => x[0] === GLC),
    storage: e.rx.prL.map(([i]) => i).filter(i => ph.keep[i] && (BLOCKS.has(i) || ph.M[i])),
  }));
  const Q = [], back = [], squares = feedingSquares(ph);
  for (let i = 0; i < NF; i++) {
    Q[i] = HOLDS[i] * squares;
    back[i] = Math.exp(-waterRate(ph, i, v) * dt / Q[i]);
  }
  // For exchange, stores start empty and only reactants, products
  // and building blocks, plus inhibitors, enter the result. Other solutes
  // cannot affect reactions or growth. Forecast traces still see all.
  if (assay) {
    const active = [...new Set([...ph.assayInputs, ...ph.makes])], SA = ph.SA * ph.wf;
    const channels = active.map(i => {
      const loose = CHEM[i].gas || !ph.keep[i];
      return { i, loose, q: Q[i], back: back[i], concentration: at.c[i], c: at.c[i],
        k: (loose ? 1.7 * (CHEM[i].quick || 1) : 0.56) * solid(ph, i) * SA };
    });
    return { habitat, enzymes, pond: channels };
  }
  const s = Float64Array.from(at.c);
  return { habitat, enzymes, T: at.T, pH: at.pH, light: at.light, conc: i => s[i], avail: i => s[i] * Q[i], give(i, a) { if (a < 0) s[i] = Math.max(0, s[i] + a / Q[i]); }, settle() { for (let i = 0; i < NF; i++) s[i] = at.c[i] + (s[i] - at.c[i]) * back[i]; } };
}
// What a genome would do in its water: the same physiology, run for a while, swimming about as wild cells do and running
// down the water around it as it feeds. at supplies T, pH, light and concentrations c (World.expect or World.around).
// Returns what each enzyme could earn there, the ATP left over, and the time to copy.
export function forecast(g, at) {
  const sp = { g, ph: express(g) }, { ph } = sp, dt = 0.2, v = cruise(ph, at), water = () => pond(ph, at, v, dt);
  const run = (c, env, o) => { live(c, env, dt, o); env.settle(); };
  const able = newCell(sp, 0, 0, () => 0.5), near = water(); for (let i = 0; i < 100; i++) { able.atp = ph.atpCap * 0.5; run(able, near, { trace: true }); } // never so full of ATP that it rests
  const made = able.run.enz.map(e => e.made), c = newCell(sp, 0, 0, () => 0.5), env = water(), work = cruiseCost(ph, at);
  let steps = 0, was;
  while (steps < 60 / dt && c.grow < 1 && c.hp > 0) {
    if (steps === 40 / dt) was = BUILD.map(b => c[b.g]);
    run(c, env, { work }); steps++;
  }
  let t = steps * dt;
  // Extrapolate the last 20 seconds of each unfinished component separately.
  if (c.hp <= 0) t = Infinity;
  else if (c.grow < 1) t += Math.max(...BUILD.map((b, i) => timeFor(ph.cost[b.k] - c[b.g], (c[b.g] - was[i]) / 20)));
  return { ph, made, atp: made.reduce((a, b) => a + b, 0) - ph.keepUp - work, t, died: c.hp <= 0 };
}

// What a cell comes apart into when it dies, of each compound: its stores, its body and what it was laying down for the next, the
// membrane as lipids and the genome as nucleotides (World.lyse, which spreads the same about)
export function contents(c) {
  const o = Float64Array.from(c.st), cost = c.sp.ph.cost;
  for (const b of BUILD) o[b.i] += (c[b.g] + cost[b.k]) / b.per;
  return o;
}
// Only chemical reactions participate in pathway matching. Biomass
// draws on the resulting products and remaining uptake capacity once.
const ATP = CHEM.length, SUN = ATP + 1, EXTENT = SUN + 1;
const vector = () => new Float64Array(EXTENT + 1);
// A subnormal rate can round each stoichiometric coefficient differently.
// Omit the whole unresolved pathway, including ATP, before it can be used.
const MIN_NORMAL = Number.MIN_VALUE / Number.EPSILON;

// Match an internal supply against a demand, coupling just the fraction
// that changes hands. The smaller flow is fully used. The remainder of
// the larger one is still independent. After matching a column, every
// remaining nonzero entry in it has the same sign, so later additions
// cannot reintroduce an internal demand. No matching across solvent.
// Match retained intermediates before freely exchanged gases, then energy.
// Otherwise, e.g. CO₂ recycling can tie two independent syntheses together.
const handoff = [...RESOURCES.keys()].sort((a, b) => +!!CHEM[a].gas - +!!CHEM[b].gas).concat(ATP);
function pathways(rows, upkeep) {
  // An energy-yielding reaction can still run when a consumer of its
  // product stalls. Track its fraction in each matched row. Only use
  // reactions fed entirely from outside, so no internal intermediate
  // or transport capacity can be spent twice.
  const donors = !upkeep || rows.length < 2 ? [] : rows.filter(v => v[ATP] > 0 && !v[SUN] &&
    v.some((n, i) => i < NF && n > 0 && rows.some(w => w[i] < 0)) &&
    !v.some((n, i) => i < NF && n < 0 && rows.some(w => w[i] > 0)));
  if (donors.length) rows = rows.map(v => Float64Array.of(...v, ...donors.map(d => +(v === d))));

  for (const i of handoff) {
    for (;;) {
      let a = rows.find(v => v[i] > 0), b = rows.find(v => v[i] < 0);
      if (!a || !b) break;
      if (a[i] > -b[i]) [a, b] = [b, a];
      const f = -a[i] / b[i];
      for (let j = 0; j < a.length; j++) {
        const x = a[j], y = f * b[j], sum = x + y;
        // A floating-point remainder in a cancelled intermediate must
        // not masquerade as a product capable of driving the whole path.
        a[j] = j < ATP && x * y < 0 && Math.abs(sum) <= 32 * Number.EPSILON * (Math.abs(x) + Math.abs(y)) ? 0 : sum;
        b[j] *= 1 - f;
      }
      a[i] = 0;
    }
  }
  function path(v, sources = []) {
    const inputs = [], flux = [];
    let demand = 0;
    for (let i = 0; i < NF; i++) {
      if (!v[i]) continue;
      const term = Object.freeze([i, v[i]]);
      flux.push(term);
      if (v[i] < 0) { inputs.push(term); demand -= v[i]; }
    }
    const spare = [];
    for (let j = 0; j < sources.length; j++) {
      const fraction = v[EXTENT + 1 + j];
      if (fraction * sources[j][EXTENT] >= MIN_NORMAL) spare.push(path(sources[j].map(n => fraction * n)));
    }
    return Object.freeze({ inputs: Object.freeze(inputs), demand, flux: Object.freeze(flux),
      water: v[IX.h2o], atp: v[ATP], sun: v[SUN], extent: v[EXTENT], spare: Object.freeze(spare) });
  }
  // Any remaining ATP debit has no matching energy source. Starting
  // reserves can pay for it locally but cannot power a recurring flux.
  return Object.freeze(rows.filter(v => v[EXTENT] >= MIN_NORMAL && v[ATP] >= 0).map(v => path(v, donors)));
}

// Only balanced reactions can add to the net chemical change. Include solvent
// water even though it isn't a limited cell store. Each daughter withdraws
// exactly the structural material that the population gains.
export class ReactionSum {
  #rows = new Map();
  #light;
  // Energy from cyclic electron flow moves no atoms. Record it separately
  // so matching an ATP cost cannot force a fictitious carbon or O2 flux.
  cycle(e, capacity, extent) {
    const atp = cyclicATP(e, capacity, extent);
    if (!(Number.isFinite(atp) && atp >= 0)) throw Error('Invalid cyclic ATP');
    if (!atp) return;
    if (!this.#light) {
      this.#light = vector();
      this.#ordered.push(this.#light);
    }
    this.#light[ATP] += atp;
    this.#light[EXTENT] += atp;
  }
  #ordered = []; // preserve insertion order across different ATP yields
  #enzymes = [];
  run(rx, extent, atp = 0, index = 0, shield = 0, sunlight = 0) {
    if (!(extent >= 0 && sunlight >= 0 && shield >= 0 && Number.isFinite(extent + sunlight + shield))) throw Error('Invalid reaction extent');
    // An assay reuses an enzyme for many ticks. Keep the matching
    // coefficient row, including its particular ATP yield.
    let slot = this.#enzymes[index];
    if (!slot || slot.rx !== rx || slot.atp !== atp) {
      if (RX[rx.key] !== rx || !Number.isFinite(atp)) throw Error('Invalid reaction extent');
      let byATP = this.#rows.get(rx);
      if (!byATP) this.#rows.set(rx, byATP = new Map());
      let row = byATP.get(atp);
      if (!row) { byATP.set(atp, row = vector()); this.#ordered.push(row); }
      slot = this.#enzymes[index] = { rx, atp, row };
    }
    const v = slot.row;
    for (let k = 0; k < rx.re.length; k++) { const pair = rx.re[k]; v[pair[0]] -= pair[1] * extent; }
    for (let k = 0; k < rx.pr.length; k++) { const pair = rx.pr[k]; v[pair[0]] += pair[1] * extent; }
    v[ATP] += (atp - shield) * extent;
    // This is the opportunity cost of fixation. Only unused capacity
    // can return to cyclic flow, in addition to cycle() above.
    v[SUN] += sunlight * extent;
    v[EXTENT] += extent;
  }
  exchange(span, rate, body, upkeep, died = 0, copyATP = 0, transport) {
    if (!(span > 0 && Number.isFinite(span) && rate >= 0 && Number.isFinite(rate)) ||
        !(upkeep >= 0 && Number.isFinite(upkeep)) || !(copyATP >= 0 && Number.isFinite(copyATP)) ||
        body.length !== NF || !body.every(v => Number.isFinite(v) && v >= 0) || (rate && !body.some(v => v > 0))) throw Error('Invalid cell exchange');
    const rows = [];
    for (const v of this.#ordered) if (v[EXTENT] / span >= MIN_NORMAL) rows.push(v.map(n => n / span));
    const paths = pathways(rows, upkeep);
    const demand = new Float64Array(NF), imports = new Float64Array(NF);
    for (const path of paths) {
      for (const [i, n] of path.inputs) demand[i] -= n;
      for (const [i, n] of path.flux) imports[i] -= n;
    }
    for (let i = 0; i < NF; i++) imports[i] = Math.max(0, imports[i] + rate * body[i]);
    const q = Object.assign(Array(NF).fill(0), {
      limit: died ? 0 : rate, body: Object.freeze(Array.from(body)), upkeep, copyATP, died, paths,
      demand: Object.freeze(Array.from(demand)),
      draw: transport && Object.freeze(Array.from(transport.draw)),
      imports: transport ? null : Object.freeze(Array.from(imports)),
    });
    // The nominal assay and every planetary trial use exactly the same
    // allocation. A supplied exchange without transport specifies its own
    // import rates at the reference concentration.
    const budget = new CellBudget(q);
    budget.evaluate(transport?.c, transport?.c);
    for (let i = 0; i < NF; i++) q[i] = budget.net[i];
    return Object.freeze(Object.assign(q, { rate: budget.rate, water: budget.water }));
  }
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

// Scratch for one immutable reaction assay. Rates are per cell per
// gameplay second. Every solver trial recomputes both the material
// balance and the ATP balance without touching the standing inventory.
// Each matched branch can run at an independent rate. Validate them
// separately, including maintenance bypasses. A structured clone from a
// worker loses its identity and must pass the same check on the other side.
const checkedPaths = new WeakSet(), balance = new AtomBalance();
function checkPath(path) {
  if (checkedPaths.has(path)) return;
  // Opposing reactions can cancel an intermediate down to roundoff.
  // Measure that error against the gross extent before matching.
  balance.clear(path.extent);
  for (const [i,n] of path.flux) {
    if (!Number.isInteger(i) || i < 0 || i >= NF) throw TypeError('Invalid solute in cell pathway');
    balance.add(i,n);
  }
  balance.add(IX.h2o,path.water);
  balance.check('cell pathway');
  if (Object.isFrozen(path) && Object.isFrozen(path.flux) && path.flux.every(Object.isFrozen))
    checkedPaths.add(path);
}

export class CellBudget {
  // Keep the public assay immutable. Pack its hot coefficients once so
  // repeated Newton trials read only dense numeric storage.
  #body;
  #draw;
  #demand;
  bodyAt(i) { return this.#body[i]; }
  constructor(q) {
    this.q = q;
    this.#body = new Float64Array(q.body);
    this.#draw = q.draw && new Float64Array(q.draw);
    this.#demand = q.draw && new Float64Array(q.demand);
    this.net = new Float64Array(NF);
    this.chemistry = new Float64Array(NF);
    this.rate = this.water = this.starve = this.atp = this.supplyATP = 0;
    this.supply = new Float64Array(NF);
    this.fixed = new Float64Array(NF);
    this.needs = [];
    for (let i = 0; i < NF; i++) if (q.body[i]) this.needs.push(i);
    // Pack (compound, amount) pairs in pathway order. Each path starts
    // at the previous end, with its inputs followed by its full flux.
    const terms = [];
    const append = list => {
      for (const [i, n] of list) terms.push(i, n);
      return terms.length;
    };
    const packPath = p => {
      checkPath(p);
      return {
        start: terms.length, fluxStart: append(p.inputs), end: append(p.flux), demand: p.demand, water: p.water,
        atp: p.atp, sun: p.sun || 0, extra: 0, limited: 0, baseRate: 0, activity: 0, required: 0, ceiling: 0,
        products: p.flux.filter(([i, n]) => n > 0 && q.body[i]).map(([i]) => i),
        spare: p.spare.map(packPath),
        shared: p.inputs.some(([i]) => q.body[i] > 0),
      };
    };
    this.paths = q.paths.map(packPath);
    this.terms = terms;
  }

  #activity(path, was, available, trialBit) {
    const terms = this.terms, draw = this.#draw, { start, fluxStart } = path;
    // Measured transport limits all pathways sharing each input. Where
    // an assay specifies only reference imports, scale its collection
    // times by stoichiometry [@Kooijman2010].
    let time = 0, limited = 0, capacity = 1;
    for (let k = start; k < fluxStart; k += 2) {
      const i = terms[k], n = terms[k + 1];
      // Compare with the actual assay, even for trace substrates.
      // A required external input cannot be supplied by an empty pool.
      const have = available[i];
      if (draw) {
        // A Jacobian probe raises one concentration. Only raising the
        // minimum can increase this path's throughput. Keep one in a tie.
        const supplied = have <= 0 ? 0 : have * draw[i] / this.#demand[i];
        if (supplied < capacity) {
          limited = 1 << i;
          capacity = supplied;
          if (!capacity) break;
        }
        continue;
      }
      if (have <= 0) { limited |= 1 << i; time = Infinity; break; }
      if (have >= was[i]) time -= n;
      else {
        limited |= 1 << i;
        time -= n / (have / was[i]);
      }
    }
    if (!trialBit) path.limited = limited;
    return time ? path.demand / time : capacity;
  }

  // The assay measured reaction capacity while the stores were filling.
  // A population cannot keep filling them for a million years. Retain
  // complete pathways for daughter material not already arriving through
  // transport. A single required coproduct is enough to run the path.
  #allocate(rate) {
    const { q, paths, terms, net } = this;
    let mask = 0, base = 0, optional = 0, spare = 0;
    for (const p of paths) {
      // The imports, enzyme activity and possible births here already
      // respect any competition for the same structural material.
      // Keep ATP made with spare photons. Other paths run for their
      // useful products, then for ATP demand left over after light.
      // An externally driven path without uptake or retained products
      // never fills a store. Keep its measured activity.
      let required = !p.demand && !p.products.length ? 1 : 0, binding = 0;
      for (const i of p.products) {
        if (!rate || net[i] <= 0) continue;
        const shortfall = rate * this.#body[i] - this.supply[i];
        if (shortfall <= 0) continue;
        const fraction = Math.min(1, shortfall / net[i]);
        if (fraction > required) { required = fraction; binding = 1 << i; }
      }
      // Only a largest deficit can lower this pathway's activity
      // when a single structural import increases.
      mask |= binding;
      p.required = p.activity * required;
      // A matched upstream respiration reaction can run instead of
      // the unused part of the synthesis. It shares the same imports.
      let bypass = 0;
      for (const branch of p.spare) {
        bypass += branch.atp;
        spare += branch.activity * branch.atp;
      }
      const gain = p.atp - p.sun;
      p.ceiling = gain > bypass ? p.activity : p.required;
      base += p.sun + p.required * gain;
      spare -= p.required * bypass;
      optional += (p.ceiling - p.required) * (gain - bypass);
    }
    // To make the remaining ATP, upstream donors can respire without
    // surplus downstream synthesis. If the whole route yields more ATP,
    // only the shortfall after respiration justifies this extra activity.
    const need = q.upkeep + rate * q.copyATP, gap = need - base - spare;
    const build = optional ? clamp(gap / optional) : 0;
    const burn = spare ? clamp((need - base) / spare) : 1;
    let water = 0, atp = 0;
    net.fill(0);
    for (const p of paths) {
      const x = p.required + build * (p.ceiling - p.required);
      for (let k = p.fluxStart; k < p.end; k += 2) net[terms[k]] += x * terms[k + 1];
      atp += (1 - x) * p.sun + x * p.atp;
      water += x * p.water;
      for (const branch of p.spare) {
        const y = (branch.activity - x) * burn;
        for (let k = branch.fluxStart; k < branch.end; k += 2) net[terms[k]] += y * terms[k + 1];
        atp += y * branch.atp;
        water += y * branch.water;
      }
    }
    // A rounding error of one ulp at maintenance should not compound
    // into a geological extinction.
    this.atp = Math.abs(atp - need) <= 64 * Number.EPSILON * need ? need : atp;
    this.starve = q.copyATP ? Math.max(0, (q.upkeep - this.atp) / q.copyATP) : 0;
    this.water = water;
    this.supplyATP = Math.max(this.atp, this.supplyATP);
    return mask;
  }
  evaluate(was, available, trialBit = 0, smooth = 0) {
    const { q, paths, terms, net } = this;
    const draw = this.#draw, body = this.#body;
    if (q.died) { this.starve = 1 / q.died; return 0; }
    net.fill(0);
    let mask = 0;
    let water = 0, atp = 0;
    for (const path of paths) {
      // A Jacobian trial raises one concentration. Even for a species
      // affected by that change, unrelated pathways retain their base rate.
      let x = path.baseRate;
      const { fluxStart, end } = path;
      if (!available) x = 1;
      else if (!trialBit || (path.limited & trialBit)) {
        x = this.#activity(path, was, available, trialBit);
        if (!trialBit) {
          path.baseRate = x;
          mask |= path.limited;
        }
      }
      path.activity = x;
      for (let k = fluxStart; k < end; k += 2) net[terms[k]] += x * terms[k + 1];
      water += x * path.water;
      atp += x * path.atp + (1 - x) * path.sun;
      // An upstream donor can also supply ATP when a later step lacks
      // substrate. Count only its unused capacity and reserve its imports
      // alongside the full pathway. Do not promise its byproducts to the
      // daughter, since she may not end up needing all this energy.
      if (draw && available) {
        let extra = 0;
        for (const branch of path.spare) {
          const y = x === 1 ? x : Math.max(x, this.#activity(branch, was, available, trialBit));
          branch.activity = y;
          if (x === 1) continue;
          mask |= branch.limited;
          extra += (y - x) * branch.atp;
          if (branch.shared) for (let k = branch.start; k < branch.fluxStart; k += 2)
            net[terms[k]] += (y - x) * terms[k + 1];
        }
        path.extra = extra;
        atp += extra;
      }
    }
    // An idle respiratory branch can cover maintenance, e.g. nitrate
    // reduction need not stop when glucose for amino acids runs out.
    // Book only the unused fraction. Each reaction retains its share
    // of the transport budget in the complete measured pathway.
    if (!draw && atp < q.upkeep && available) for (const p of paths) {
      if (p.activity === 1) continue;
      for (const branch of p.spare) {
        const unused = this.#activity(branch, was, available, trialBit) - p.activity;
        mask |= branch.limited;
        if (unused <= 0) continue;
        const required = (q.upkeep - atp) / branch.atp;
        const x = Math.min(unused, required);
        for (let k = branch.fluxStart; k < branch.end; k += 2) net[terms[k]] += x * terms[k + 1];
        water += x * branch.water;
        atp = x === required ? q.upkeep : atp + x * branch.atp;
        if (atp >= q.upkeep) break;
      }
      if (atp >= q.upkeep) break;
    }
    // Deduct maintenance before growth [@Pirt1965]. We convert any remaining
    // deficit into starvation using the ATP cost of a copy. Unpaired ATP-consuming
    // paths were excluded after matching so the initial ATP cannot be spent again.
    // Supply determines starvation. The activity chosen below may make
    // less ATP when the daughter competes for the same substrates.
    this.supplyATP = this.atp = atp;
    const surplus = atp - q.upkeep;
    this.starve = q.copyATP ? Math.max(0, -surplus / q.copyATP) : 0;
    let rate = q.copyATP ? Math.min(q.limit, Math.max(0, surplus / q.copyATP)) : q.limit;
    // Allocate shared imports to chemistry and to the daughter together.
    // Maximise birth rate r, then the activity x of paths competing
    // for structural imports. Fixed paths contribute to supply and ATP
    // even at x = 0. A daughter must fit every material and ATP budget.
    // See tools/goe.md for the constraints.
    if (rate && available) {
      const u = this.supply;
      let compete = false, nutrients = 0;
      for (const i of this.needs) {
        const have = available[i];
        u[i] = draw ? have * draw[i] :
          have > 0 ? q.imports[i] * (have >= was[i] ? 1 : have / was[i]) : 0;
        if (net[i] < 0 && draw) {
          if (u[i] < rate * body[i] - net[i]) {
            compete = true;
            mask |= 1 << i;
          }
        } else {
          const supported = Math.max(0, (net[i] + u[i]) / body[i]);
          // During solver continuation only, round the corner of
          // min(rate, supported) with a quadratic tangent to both lines.
          // Both nutrient derivatives matter inside the rounded region.
          const delta = smooth && smooth * Math.max(supported, rate);
          if (delta && Math.abs(supported - rate) < delta) {
            nutrients |= 1 << i;
            rate = Math.min(rate, supported) - (delta - Math.abs(supported - rate)) ** 2 / (4 * delta);
          } else if (supported < rate) {
            nutrients = draw || q.imports[i] ? 1 << i : 0;
            rate = supported;
          }
        }
      }
      // A tighter limit supersedes the preceding constraints on
      // growth. The chemical input and competition flags stay intact.
      mask |= nutrients;
      if (compete && rate && this.needs.some(i => net[i] < 0 && u[i] < rate * body[i] - net[i])) {
        // Only paths consuming a structural import compete. Internal
        // matching guarantees that all paths agree on the sign of each
        // solute, so slowing these cannot starve an independent path.
        const fixed = this.fixed.fill(0);
        let power = 0, solvent = 0;
        for (const p of paths) if (!p.shared) {
          for (let k = p.fluxStart; k < p.end; k += 2) fixed[terms[k]] += p.activity * terms[k + 1];
          power += p.activity * p.atp + (1 - p.activity) * p.sun + p.extra;
          solvent += p.activity * p.water;
        }
        // At full activity a decreasing import bound can fall below
        // the minimum of the constant and increasing bounds. Intersect
        // the lines directly to avoid subtracting two near-equal rates
        // and then dividing that error by a trace consumption flux.
        let x = 1;
        for (const i of this.needs) {
          const used = -net[i], b = body[i];
          if (used <= 0 || u[i] >= used + rate * b) continue;
          let bound = Math.max(0, (u[i] - q.limit * b) / used);
          if (q.copyATP) bound = Math.max(bound,
            (u[i] * q.copyATP + b * (q.upkeep - power)) / (used * q.copyATP + b * (atp - power)));
          for (const j of this.needs) if (net[j] >= 0) {
            mask |= 1 << j;
            bound = Math.max(bound, (u[i] * body[j] - b * (u[j] + fixed[j])) /
              (used * body[j] + b * (net[j] - fixed[j])));
          }
          x = Math.min(x, bound);
        }
        if (x < 1) {
          for (let i = 0; i < NF; i++) net[i] = fixed[i] + x * (net[i] - fixed[i]);
          water = solvent + x * (water - solvent);
          this.atp = power + x * (atp - power);
          for (const p of paths) if (p.shared) {
            p.activity *= x;
            for (const branch of p.spare) branch.activity *= x;
          }
          if (q.copyATP) rate = Math.min(rate, Math.max(0, (this.atp - q.upkeep) / q.copyATP));
          for (const i of this.needs) if (net[i] >= 0) rate = Math.min(rate, (net[i] + u[i]) / body[i]);
        }
      }
    }
    if (draw && available) {
      mask |= this.#allocate(rate);
      water = this.water;
    }
    this.chemistry.set(net);
    this.rate = rate;
    this.water = water;
    if (rate) for (const i of this.needs) net[i] -= rate * body[i];
    return mask;
  }
}

// Sample metabolic capabilities, never extrapolate partially constructed
// material into births. The uptake budget and recurring ATP supply decide
// whether these reactions can build a complete cell.
export function exchange(g, at, recipe) {
  return exchangePhenotype(express(g), at, recipe);
}

export function exchangePhenotype(ph, at, recipe) {
  const dt = 0.25, v = cruise(ph, at), work = cruiseCost(ph, at), env = pond(ph, at, v, dt, true);
  const { body, copyATP } = recipe || biomass(ph);
  const draw = new Float64Array(NF);
  for (let i = 0; i < NF; i++) draw[i] = drawRate(ph, i, v);
  return assay(ph, env, dt, work, body, copyATP, draw, at.c);
}

// The planet and wild evolution run this assay thousands of times per
// generation. It is live() for a cell in a pond (pond(..., true)) with
// fixed temperature, pH, light and work, and no virus or trace. Keep the
// cell in local variables, but perform the same arithmetic in the same
// order, so results match live() exactly (tests/assay.test.mjs).
function assay(ph, env, dt, work, body, copyATP, draw, c) {
  // The newborn's gifts of glucose and amino acids are useful locally,
  // but consuming them during an assay can hide a net fixation pathway.
  // Measure only what enters from water or is synthesised here.
  const st = new Float64Array(NF);
  let atp = ph.atpCap * 0.7, hp = ph.hpMax, grow = 0;
  const laidDown = new Float64Array(BUILD.length);
  const { cap, caps, M, atpCap, hpMax, keepUp, cost } = ph;
  const { intact, pool } = env.habitat;
  const uptake = 1 - 0.5 ** (dt * 40);
  const channels = env.pond, nw = channels.length;
  const ci = new Int32Array(nw), loose = new Uint8Array(nw), ck = new Float64Array(nw), cq = new Float64Array(nw);
  const back = new Float64Array(nw), rest = new Float64Array(nw), conc = new Float64Array(nw);
  channels.forEach((ch, j) => {
    ci[j] = ch.i; loose[j] = ch.loose ? 1 : 0; ck[j] = ch.k; cq[j] = ch.q;
    back[j] = ch.back; rest[j] = ch.concentration; conc[j] = ch.c;
  });
  // live() prices each complex at the pond's temperature (enzymeAt).
  const enzymes = env.habitat.enzymes.map((e, j) => {
    const cached = env.enzymes[j], buy = cached.buy;
    return {
      e, rx: e.rx, norm: e.rx.norm, rate: e.rate, like: cached.like, E: e.E, buy, wanted: e.wanted,
      idle: idleYield(e), gain: buy ? -e.price : e.atp,
      re: e.rx.reL.flat(), pr: e.rx.prL.flat(), storage: cached.storage,
      builds: cached.storage.length > 0, glucose: cached.glucose,
    };
  });
  const growth = dt / MIN_COPY_SECONDS * 1, upkeep = (keepUp + (work || 0)) * dt;
  // Only enzymes that neither build nor buy rest when the store is full.
  const throttles = enzymes.some(z => !z.builds && !z.buy);
  let t0 = 0, end = 120, whole = false, reactions;
  const count = t => { reactions = new ReactionSum(); t0 = t; };
  for (let t = 0; t < end; t += dt) {
    if (grow >= 1) {
      for (let i = 0; i < NF; i++) st[i] *= 0.5;
      atp *= 0.5; laidDown.fill(0); grow = 0;
      if (whole) { end = t; break; }
      if (!reactions && t >= 5) { count(t); whole = true; }
    }
    if (!reactions && t >= 30) { count(t); end = t + 40; }
    // Uptake, refilling the pond as it is drawn down.
    for (let j = 0; j < nw; j++) {
      const i = ci[j], ce = conc[j];
      let d;
      if (loose[j]) d = ck[j] * (ce - Math.max(0, st[i] - M[i]) / cap) * dt;
      else d = ck[j] * ce * Math.max(0, 1 - st[i] / caps[i]) * dt;
      if (d > 0) d = Math.min(d, ce * cq[j] * uptake);
      else d = Math.max(d, -st[i]);
      st[i] += d;
      const left = d > 0 ? Math.max(0, ce - d / cq[j]) : ce;
      conc[j] = rest[j] + (left - rest[j]) * back[j];
    }
    const atpFull = clamp(atp / atpCap), spare = clamp((atpFull - RESERVE) / (EASY - RESERVE));
    const risk = oxygenExposure(st[IX.o2] - M[IX.o2], cap);
    const throttle = throttles ? 1 - Math.pow(atpFull, 5) * 0.96 : 1;
    for (let j = 0; j < enzymes.length; j++) {
      const z = enzymes[j], { re, pr, buy, norm } = z;
      const shield = z.rx.oxygenCost * risk;
      const k = z.rate * z.like * (z.E <= 0 ? 1 : buy ? spare : pool) * (z.rx.oxygenSensitive ? 1 - risk : 1);
      let sat = 1, lim = Infinity;
      for (let r = 0; r < re.length; r += 2) {
        const v = st[re[r]];
        sat = Math.min(sat, v / (v + 0.07 * cap));
        lim = Math.min(lim, v / re[r + 1]);
      }
      let block = 1;
      for (let r = 0; r < z.storage.length; r++) {
        const i = z.storage[r];
        block = Math.min(block, clamp((1 - st[i] / caps[i]) * 4));
      }
      let idle = z.builds ? 1 : throttle;
      if (buy) idle = z.wanted ? 1 : 0;
      const thrift = z.builds && z.glucose && st[GLC] < 0.12 * cap ? 0.4 : 1;
      const want = k * sat * (block * idle * thrift) / norm * dt;
      let ext = Math.min(want, lim * 0.9);
      const price = shield - z.gain;
      if (price > 0) ext = Math.min(ext, Math.max(0, atp - RESERVE * atpCap) / price);
      const cycle = Math.max(0, k * dt / norm - ext) * z.idle;
      if (cycle) {
        atp += cycle;
        reactions?.cycle(z.e, k * dt / norm, ext);
      }
      if (ext <= 0) continue;
      reactions?.run(z.rx, ext, z.gain, j, shield, z.idle);
      for (let r = 0; r < re.length; r += 2) st[re[r]] -= ext * re[r + 1];
      for (let r = 0; r < pr.length; r += 2) st[pr[r]] += ext * pr[r + 1];
      atp -= ext * price;
    }
    // What does not fit leaves again.
    for (let j = 0; j < nw; j++) { const i = ci[j]; if (st[i] > caps[i]) st[i] = caps[i]; }
    atp -= upkeep;
    atp = Math.min(atp, atpCap);
    if (grow < 1 && atp > atpCap * GROWS && intact > COPY_INTACT) {
      let n = 0;
      for (let b = 0; b < BUILD.length; b++) {
        const { i, k: part, per, keep } = BUILD[b];
        const k = Math.max(0, Math.min(cost[part] * growth, cost[part] - laidDown[b], (st[i] - cap * keep) * per));
        st[i] -= k / per;
        laidDown[b] += k;
        n += k;
      }
      atp -= COPY_ATP * n;
      grow = (laidDown[0] + laidDown[1] + laidDown[2] + laidDown[3]) / cost.all;
      if (grow > 0.9995) grow = 1;
    }
    let hurt = 0;
    if (atp <= 0) { atp = 0; hurt += 2; }
    if (intact < 0.16) hurt += (0.16 - intact) * 55;
    if (hurt) hp -= hurt * dt;
    else if (hp < hpMax && atpFull > 0.25) { hp = Math.min(hpMax, hp + 1.6 * dt); atp -= 0.25 * dt; }
    if (hp <= 0) return new ReactionSum().exchange(1, 0, body, 0, t + dt);
  }
  const limit = intact > COPY_INTACT ? 1 / MIN_COPY_SECONDS : 0;
  return reactions.exchange(end - t0, limit, body, keepUp + work, 0, copyATP, { draw, c });
}
