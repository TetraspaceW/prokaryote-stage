// A genome is what the player edits; a phenotype is everything physical derived from it.
import { clamp, TAU } from './util.js';
import { CHEM, IX, NF, ATP_PER_MJ, GLC_PER_FA } from './chem.js';
import { WALLS, TYPES, rxOf, energyOf } from './parts.js';
import { sunlit, heated, lit } from './biomes.js';

export const AA = IX.aa, GLC = IX.glc, FA = IX.fa;
// What a cell builds from: amino acids, glucose, and fatty acids for its membrane
export const BLOCKS = new Set([AA, GLC, FA]);
export const fit = (p, T, pH) => { const a = (T - p.T) / p.Tw, b = (pH - p.pH) / p.pHw; return Math.exp(-0.5 * (a * a + b * b)); };
// Uphill reactions are paid for with light or with ATP. Light is a budget (lit, in biomes.js); ATP is spent as they run, in live(),
// so water never holds those back. Complexes that were heat-driven, in older saves, pay with ATP now.
export const byLight = p => p.source === 'light';
export const payment = p => (byLight(p) ? 'light' : 'ATP');
// Whether a complex's reaction is uphill, and so must be paid, goes by its energy at the temperature the complex likes best (energyOf)
export const drive = (p, light) => (byLight(p) ? lit(rxOf(p), light, energyOf(p)) : 1);
export const driven = p => p.type === 'enzyme' && energyOf(p) > 0;
// How well a complex would do in some water, of its best. fit alone says whether the water harms it: darkness stops a complex but does not
export const works = (p, at) => fit(p, at.T, at.pH) * (driven(p) ? drive(p, at.light) : 1);
// The same, as webs judge it while they grow, by each reaction's energy at 25 °C, so that they grow as they always have.
// hot: as when heat drove complexes and light was not yet a budget, which webs grown then (rules up to 9) go by.
export const grown = (p, at, hot) => {
  const r = rxOf(p), d = p.type === 'enzyme' && r.E > 0;
  return fit(p, at.T, at.pH) * (!d ? 1 : hot ? (p.source === 'heat' ? heated(at.T) : sunlit(at.light)) : byLight(p) ? lit(r, at.light) : 1);
};
export const widthOf = p => (p.type === 'enzyme' ? 0.17 + 0.085 * p.size : p.type === 'movement' ? 0.2 + 0.03 * p.size : 0.18 + 0.05 * p.size);
export const radiusOf = p => (p.type === 'plasmid' ? 0.07 + 0.025 * p.size : 0.1 + 0.055 * p.size); // internal bodies, um
const onRim = p => TYPES[p.type].cat !== 'internal';

// Genome bookkeeping: the nucleoid has a minimum size set by complexity, less whatever plasmids carry.
export function complexity(g) {
  const kinds = new Set(); let c = 4;
  for (const it of g.items) { c += it.p.cx; kinds.add(it.p.id || it.p.seed); }
  return c + 1.6 * kinds.size;
}
export const plasmidRoom = g => g.items.reduce((s, it) => s + (it.p.type === 'plasmid' ? it.p.cap : 0), 0);
export const nucleoidMin = g => Math.max(6, complexity(g) - plasmidRoom(g));

export function shape(g, grow = 0) {
  const nuc = nucleoidMin(g) + (g.extra || 0);
  const nucA = 0.013 * nuc;
  let Ai = nucA, need = 0;
  for (const it of g.items) { if (onRim(it.p)) need += widthOf(it.p); else { const r = radiusOf(it.p); Ai += Math.PI * r * r; } }
  const r = clamp(0.33 + 0.24 * Math.sqrt(Ai), 0.46, 1.15);
  const l1 = (1.9 * Ai - Math.PI * r * r) / (2 * r), l2 = (need * 1.22 - TAU * r) / 2;
  let l = Math.max(0, l1, l2);
  // grows lengthwise only, like a real rod, until the two halves can part
  if (grow > 0) l += grow * (l + 1.5 * r);
  return { r, l, P: TAU * r + 2 * l, nuc, nucA };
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

// Settles everything in place; returns bodies for drawing. Nucleoid is a chain of lobes along the axis.
export function pack(g, sh, extraItems = []) {
  const items = g.items.concat(extraItems);
  const rimL = settleRim(items, sh), bodies = [];
  items.forEach((it, i) => {
    if (!onRim(it.p)) bodies.push({ it, i, x: (it.x || 0) * (1 + sh.l / (2 * sh.r)), y: it.y || 0, r: radiusOf(it.p) });
  });
  const rc = Math.min(sh.r * 0.56, Math.sqrt(sh.nucA / Math.PI));
  const n = clamp(Math.round(sh.nucA / (Math.PI * rc * rc) * 1.15), 1, 7);
  const lobes = [];
  for (let i = 0; i < n; i++) lobes.push({ x: (i - (n - 1) / 2) * rc * 1.3, y: 0.05 * Math.sin(i * 2.3), r: rc * (n > 1 ? 0.92 : 1), dna: 1 });
  const all = lobes.concat(bodies);
  for (let k = 0; k < 50; k++) {
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j]; if (a.dna && b.dna) {
        const d = Math.hypot(b.x - a.x, b.y - a.y); if (j === i + 1 && d > rc * 1.45) { const m = (d - rc * 1.45) / d / 2; a.x += (b.x - a.x) * m; b.x -= (b.x - a.x) * m; a.y += (b.y - a.y) * m; b.y -= (b.y - a.y) * m; }
        if (d >= rc * 1.2) continue;
      }
      let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy); const want = a.dna && b.dna ? rc * 1.2 : (a.r + b.r) * 0.98;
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
  const ph = { g, sh, V, SA, cap, L: l + 2 * r, nuc: sh.nuc, cx: complexity(g) };
  ph.M = new Float64Array(NF); ph.caps = new Float64Array(NF).fill(cap);
  ph.enz = []; ph.mov = []; ph.sec = []; ph.att = []; ph.mpBonus = 0;
  const use = new Set(BLOCKS), makes = new Set();
  let size = 0, aa = 0;
  const boost = 1 + 0.012 * (g.extra || 0) / (1 + 0.012 * (g.extra || 0)); // spare genome copies raise expression
  const sOf = new Map(settleRim(g.items, sh).map(a => [a.i, a.s]));
  g.items.forEach((it, i) => {
    const p = it.p; size += p.size; aa += 2.2 * p.size;
    if (p.type === 'enzyme') {
      const rx = rxOf(p), E = energyOf(p); ph.enz.push({ p, rx, rate: p.rate * boost, i, E, atp: Math.max(0, -E) * ATP_PER_MJ, price: Math.max(0, E) * ATP_PER_MJ });
      rx.reL.forEach(x => use.add(x[0])); rx.prL.forEach(x => makes.add(x[0]));
    } else if (p.type === 'movement') {
      const n = rim(sh, sOf.get(i)); // pushes best from the back; tufts elsewhere still bundle
      ph.mov.push({ p, F: p.force * (0.45 + 0.55 * clamp(-n.nx)), s: sOf.get(i) });
    } else if (p.type === 'secretion') { // secretors of one agent fire together, each extra one adding a little less
      const q = ph.sec.find(x => x.p.agent === p.agent);
      if (q) { q.n++; q.power += p.power * 0.6; if (p.power > q.p.power) { q.p = p; q.s = sOf.get(i); } } else ph.sec.push({ p, s: sOf.get(i), n: 1, power: p.power });
    }
    else if (p.type === 'attachment') ph.att.push({ p, s: sOf.get(i) });
    else if (p.type === 'micro') { ph.M[p.res] += p.cap; ph.caps[p.res] += p.cap; }
    else if (p.type === 'plasmid') ph.mpBonus += p.mp * Math.pow(0.8, ph.nPlasmid = (ph.nPlasmid || 0) + 1) / 0.8;
  });
  ph.mpBonus = Math.round(ph.mpBonus);
  ph.keep = CHEM.slice(0, NF).map((_, i) => use.has(i) || ph.M[i] > 0);
  // What an enzyme makes is wanted if the cell builds from it, stores it or works on it with another enzyme: only then is it worth paying ATP for
  for (const e of ph.enz) e.wanted = e.rx.prL.some(([i]) => BLOCKS.has(i) || ph.M[i] > 0 || ph.enz.some(f => f !== e && f.rx.reL.some(x => x[0] === i)));
  ph.use = [...use]; ph.makes = [...makes];
  ph.mass = size + 0.12 * sh.nuc + 2 * V;
  const w = WALLS[g.wall.type], nm = g.wall.nm, wallQ = sh.P * nm * 0.034;
  ph.cost = {
    aa: aa + 0.13 * sh.nuc + wallQ * w.aa + 2,
    glc: 0.22 * sh.nuc + 0.5 * SA + wallQ * w.glc + size * 0.35,
    lipid: 0.5 * SA, // the membrane: counted in glucose, but fatty acid pays for it when the cell has some
  };
  ph.cost.parts = { complexes: aa + size * 0.35, genome: 0.35 * sh.nuc, wall: wallQ, membrane: 0.5 * SA + 2 };
  ph.costATP = 0.55 * (ph.cost.aa + ph.cost.glc);
  ph.wf = 1 / (1 + nm / 110);
  ph.atpCap = 16 + 12 * V;
  ph.hpMax = 34 + 7 * V + 0.75 * nm;
  ph.keepUp = 0.08 + 0.018 * ph.mass; // maintenance, ATP/s
  ph.F = ph.mov.reduce((s, m) => s + m.F, 0);
  // Stokes drag on a rod: what matters is size, because inertia does not exist down here
  ph.a = r * Math.pow(ph.L / (2 * r), 0.42) + nm * 0.0012;
  ph.speed = speedAt(ph, 25);
  ph.reach = ph.att.reduce((m, a) => Math.max(m, a.p.reach), 0);
  ph.grip = ph.att.reduce((s, a) => s + a.p.grip, 0);
  ph.radius = r + nm * 0.0035;
  return ph;
}

// v = F / (6 pi eta a), with water thinning as it warms. pN and um in, um/s out.
export const viscosity = T => Math.max(0.28, 1.75 * Math.exp(-0.0265 * T) + 0.06);
// How fast a body of radius a (um) spreads by Brownian motion, in um2/s: Stokes-Einstein. Thin, hot water matters most
export const brownian = (T, a) => 7.32e-4 * (T + 273) / (viscosity(T) * a);
export const speedAt = (ph, T, f = 1) => 2.4 + (ph.F * f * 53) / (viscosity(T) * ph.a) * 0.62;

const mean = (ph, f) => {
  let s = 0, w = 0;
  for (const it of ph.g.items) { s += f(it.p) * it.p.size; w += it.p.size; }
  return w ? s / w : 1;
};
export const comfort = (ph, T, pH) => mean(ph, p => fit(p, T, pH));
export const suited = (ph, at) => mean(ph, p => works(p, at));

export function newCell(sp, x, y, rng = Math.random) {
  const ph = sp.ph, st = new Float64Array(NF);
  st[AA] = ph.cap * 0.25; st[GLC] = ph.cap * 0.35;
  return {
    sp, x, y, dir: rng() * TAU, vx: 0, vy: 0, bx: 0, by: 0, br: 0, st, atp: ph.atpCap * 0.7, hp: ph.hpMax, gAA: 0, gGlc: 0, grow: 0,
    want: rng() * TAU, thrust: 0, phase: rng() * 9, age: 0, cd: 0, shield: 0, slow: 0, flash: 0, tick: rng() * 0.2, net: new Float64Array(NF + 1), eff: 1,
  };
}

const fed = (v, cap) => v / (v + 0.07 * cap), roomFor = (v, cap) => clamp((1 - v / cap) * 4);
// The share of the ATP store that complexes paid with ATP leave alone: they slow from twice this full and stop here
const RESERVE = 0.25;
const buys = e => e.E > 0 && !byLight(e.p);

// For the player's cell: how hard each enzyme runs, and everything that can hold it back as a factor from 0 to 1,
// smoothed enough to read. like: heat and pH. push: the light, or the spare ATP, that pays for it. atp: use for more ATP.
// want: whether anything uses what a complex paid with ATP makes. '-i': enough of reactant i. '+i': room for product i.
function watch(c, e, j, q, short, thrift, ext, a, dt) {
  const { st, run } = c, { ph } = run, rx = e.rx;
  let least = 0;
  rx.reL.forEach(([i, n], k) => { q['-' + i] = fed(st[i], ph.cap); if (st[i] / n < st[rx.reL[least][0]] / rx.reL[least][1]) least = k; });
  if (short < 1 && rx.reL.length) q['-' + rx.reL[least][0]] *= short;
  if (thrift < 1) q['-' + GLC] *= thrift;
  for (const [i] of rx.prL) if (ph.keep[i] && (BLOCKS.has(i) || ph.M[i])) q['+' + i] = roomFor(st[i], ph.caps[i]);
  const now = { ...q, f: ext / dt * rx.norm / e.rate, made: ext / dt * (buys(e) ? -e.price : e.atp) }, r = run.enz[j];
  if (!r) run.enz[j] = now; else for (const k in now) r[k] += (now[k] - r[k]) * a;
}

// One step of physiology. env supplies T, pH, light and conc(i); give(i, amount) returns matter to the water.
export function live(c, env, dt, o = {}) {
  const ph = c.sp.ph, st = c.st, SA = ph.SA * ph.wf * (o.uptake || 1);
  const before = o.trace ? Float64Array.from(st) : null, atp0 = c.atp;
  for (let i = 0; i < NF; i++) {
    const ce = env.conc(i), cap = ph.caps[i];
    let d;
    if (CHEM[i].gas || !ph.keep[i]) {
      const loose = Math.max(0, st[i] - ph.M[i]);
      d = 1.7 * (CHEM[i].quick || 1) * SA * (ce - loose / ph.cap) * dt;
      if (ph.M[i] && st[i] < ph.M[i] && d < 0) d = 0;
    } else d = 0.56 * SA * ce * Math.max(0, 1 - st[i] / cap) * dt;
    if (d > 0) d = Math.min(d, env.avail(i) * 0.5); else d = Math.max(d, -st[i]);
    st[i] += d; env.give(i, -d);
  }
  let cf = 0, cw = 0;
  for (const it of ph.g.items) { const f = fit(it.p, env.T, env.pH); cf += f * it.p.size; cw += it.p.size; }
  c.comfort = cw ? cf / cw : 1;
  const atpFull = clamp(c.atp / ph.atpCap), spare = clamp((atpFull - RESERVE) / RESERVE), ease = 1 - Math.exp(-dt * 1.2);
  if (o.trace && (!c.run || c.run.ph !== ph)) c.run = { ph, enz: [], keep: ph.keepUp, swim: 0, copy: 0 };
  for (let j = 0; j < ph.enz.length; j++) {
    const e = ph.enz[j], rx = e.rx, buy = buys(e), like = fit(e.p, env.T, env.pH), push = e.E <= 0 ? 1 : buy ? spare : lit(rx, env.light, e.E);
    const k = e.rate * like * push;
    let sat = 1, lim = Infinity, food = false;
    for (const [i, n] of rx.reL) { sat = Math.min(sat, fed(st[i], ph.cap)); lim = Math.min(lim, st[i] / n); if (BLOCKS.has(i)) food = true; }
    let block = 1, builds = false;
    for (const [i] of rx.prL) if (ph.keep[i] && (BLOCKS.has(i) || ph.M[i])) { builds = true; block = Math.min(block, roomFor(st[i], ph.caps[i])); }
    let idle = builds ? 1 : 1 - Math.pow(atpFull, 5) * 0.96;
    if (food && !builds && atpFull > 0.55) idle *= 0.4; // spare building blocks when energy is fine
    if (buy) idle = e.wanted ? 1 : 0; // what ATP pays for runs whenever there is ATP to spare, if anything uses it
    const thrift = builds && food && rx.reL.some(x => x[0] === GLC) && st[GLC] < 0.12 * ph.cap ? 0.4 : 1;
    const want = k * sat * (block * idle * thrift) / rx.norm * dt;
    let ext = Math.min(want, lim * 0.9);
    if (buy) ext = Math.min(ext, Math.max(0, c.atp - RESERVE * ph.atpCap) / e.price);
    if (o.trace) watch(c, e, j, buy ? { like, push, want: idle } : { like, push, atp: idle }, want > 0 ? ext / want : 1, thrift, ext, ease, dt);
    if (ext <= 0) continue;
    for (const [i, n] of rx.reL) st[i] -= ext * n;
    for (const [i, n] of rx.prL) st[i] += ext * n;
    c.atp += ext * (buy ? -e.price : e.atp);
  }
  // what does not fit leaves again
  for (let i = 0; i < NF; i++) if (st[i] > ph.caps[i]) { env.give(i, st[i] - ph.caps[i]); st[i] = ph.caps[i]; }
  c.atp -= (ph.keepUp + (o.work || 0)) * dt;
  c.atp = Math.min(c.atp, ph.atpCap);
  let copy = 0, mend = 0;
  // replication: biomass is laid down from amino acids and glucose, paid for in ATP. Fatty acid stands in for the glucose that would
  // have made the membrane's share, at the glucose each one saves; without it, the cell makes its own from glucose, as all cells can.
  if (c.grow < 1 && c.atp > ph.atpCap * 0.3 && c.comfort > 0.12) {
    const rate = dt / 45 * (o.growth || 1);
    const a = Math.min(ph.cost.aa * rate, ph.cost.aa - c.gAA, Math.max(0, st[AA] - ph.cap * 0.06));
    const want = Math.min(ph.cost.glc * rate, ph.cost.glc - c.gGlc), fat = Math.max(0, Math.min(want * ph.cost.lipid / ph.cost.glc, st[FA] * GLC_PER_FA));
    const sugar = Math.min(want - fat, Math.max(0, st[GLC] - ph.cap * 0.1)), g = fat + sugar;
    st[AA] -= a; st[GLC] -= sugar; st[FA] -= fat / GLC_PER_FA; c.gAA += a; c.gGlc += g; c.atp -= copy = 0.55 * (a + g);
    c.grow = (c.gAA + c.gGlc) / (ph.cost.aa + ph.cost.glc);
    if (c.grow > 0.9995) c.grow = 1;
  }
  let hurt = 0;
  if (c.atp <= 0) { c.atp = 0; hurt += 2; c.why = 'starved of energy'; }
  if (c.comfort < 0.16) { hurt += (0.16 - c.comfort) * 55; c.why = 'denatured by the water'; }
  if (hurt) c.hp -= hurt * dt;
  else if (c.hp < ph.hpMax && atpFull > 0.25) { c.hp = Math.min(ph.hpMax, c.hp + 1.6 * dt); c.atp -= mend = 0.25 * dt; }
  if (o.trace) {
    for (let i = 0; i < NF; i++) c.net[i] += ((st[i] - before[i]) / dt - c.net[i]) * ease;
    c.net[NF] += ((c.atp - atp0) / dt - c.net[NF]) * ease;
    const r = c.run; r.keep += (ph.keepUp + mend / dt - r.keep) * ease; r.swim += ((o.work || 0) - r.swim) * ease; r.copy += (copy / dt - r.copy) * ease;
  }
}

// What a genome would do if it stayed in one place: the same physiology, run for a while in water that never changes.
// at: T, pH, light and concentrations c. Returns what each enzyme could earn there, the ATP left over, and the time to copy.
export function forecast(g, at) {
  const sp = { g, ph: express(g) }, { ph } = sp, dt = 0.2, env = { T: at.T, pH: at.pH, light: at.light, conc: i => (i === GLC || i === AA ? Math.max(at.c[i], 0.42) : at.c[i]), avail: () => 1e9, give() {} }; // a swimmer finds some food
  const able = newCell(sp, 0, 0, () => 0.5); for (let i = 0; i < 100; i++) { able.atp = ph.atpCap * 0.5; live(able, env, dt, { trace: true }); } // never so full of ATP that it rests
  const made = able.run.enz.map(e => e.made), c = newCell(sp, 0, 0, () => 0.5), work = ph.F ? 0.25 : 0; let t = 0, was = 0;
  while (t < 60 && c.grow < 1) { if (t >= 40 && !was) was = c.grow; live(c, env, dt, { work }); t += dt; }
  if (c.grow < 1) t += (1 - c.grow) / Math.max(1e-5, (c.grow - was) / 20);
  return { ph, made, atp: made.reduce((a, b) => a + b, 0) - ph.keepUp - work, t: c.hp > 0 ? t : 1e9 };
}
