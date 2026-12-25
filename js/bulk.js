// The bulk: everything that changes compounds outside a cell, in the window's water, each biome's water, the sea at large and the
// air. Pools hold compounds, and two kinds of thing change them, each one class with many instances:
//   A transfer moves compounds between two pools. Mostly it evens them out: each compound flows from the side with more of it, as
//   the two sides' equilibrium has it, to the side with less, at a rate; a source moves them one way only, at a rate of its own.
//   A mineral is a source of several compounds at once, in the proportions of what forms or dissolves: pyrite takes ferrous iron and
//   sulfide out of water together, and gives back the hydrogen left over.
//   Diffusion through the window and its drift towards the water behind it, what makes a biome's water new, gases between water and
//   air, the air's loss to rock and space, volcanoes, weathering, burial, minerals settling out, and food welling up or spilling from
//   flakes and dead cells are all transfers (world.js, planet.js).
//   A reaction is one of chemistry's reactions (chem.js) running in a pool with no cell to drive it, as fast as its rate law says:
//   oxygen rusting iron and burning sulfide, methane and hydrogen, in water and in air. The reaction says what goes in and what
//   comes out, so the rate law is all an instance has of its own.
// The third kind of change, reactions that cells' complexes run, is cell.js's, and out of sight it reaches a biome's water through
// its species' exchange (planet.js).
// A pool holds each compound as a concentration, as the window's water does, and a unit of concentration is the same number of
// molecules in every pool, water or air: HOLDS of them for each unit of depth. Depth is how much water or air stands over each patch
// of the pool, against a biome's water. A transfer counts what it moves per patch of the pool it is seen from (a), so a's
// concentration changes by what moves over a's depth; where a covers only a share of b's area, b changes by that share of it.
import { clamp } from './util.js';
import { NF, HOLDS, RX } from './chem.js';

const NONE = new Float64Array(NF);

export class Pool {
  // c: each compound's concentration, an array that others may share. o.depth: how much stands over each patch, against a biome's
  // water. o.rest: the pool as it is at rest, which rate laws can go by. o.room: how many times more a unit holds than plain water or
  // air would, for compound i at concentration v: the air's CO2 is buffered by the sea's carbonate. o.most: the highest any
  // concentration goes. o.endless: too big for anything here to change, as rock, the mantle and space are; its c may still follow
  // the planet. o.pH, for rate laws.
  constructor(id, c = new Float64Array(NF), o = {}) {
    this.id = id; this.c = c; this.depth = o.depth ?? 1; this.rest = o.rest || NONE; this.room = o.room || null; this.most = o.most ?? Infinity;
    this.endless = !!o.endless; this.pH = o.pH ?? 7;
  }
  // How much one unit of compound i's concentration holds, per patch
  holds(i) { return this.depth * (this.room ? this.room(i, this.c[i]) : 1); }
  // Add an amount of compound i, per patch, as concentration times depth; take some away if negative
  add(i, a) { if (!this.endless && a) this.c[i] = clamp(this.c[i] + a / this.holds(i), 0, this.most); }
}

// k, a rate for each compound: a number for every one, an array, or a function of the compound, read each time it runs, for rates
// that change as the planet does. A compound with no rate does not move.
const rateOf = (k, i) => (typeof k === 'function' ? k(i) : typeof k === 'number' ? k : k[i] || 0);

export class Transfer {
  // a, b: the pools. k: how fast a evens out with b, as a share of the gap each second, seen from a. o.share: how much of b's area a
  // covers, 1 if the same. o.eq(i, v): a's concentration that is even with v in b (v if not given). o.gone: compounds that vanish
  // instead of reaching b when they flow from a to b. o.flux(i): a source instead, which moves this much from b into a each second,
  // per patch of a (from a into b if negative), whatever either holds. o.of: which compounds a source moves (all with a rate if not).
  // o.mineral: a mineral instead, [compound, how many of it into a for each one that forms (out of a if negative), and where it comes
  // from if not a], and o.flux() how many form each second, per patch of a, in molecules as HOLDS counts them. It never takes more of
  // anything than there is.
  constructor(id, a, b, k, o = {}) {
    this.id = id; this.a = a; this.b = b; this.k = k ?? 0; this.share = o.share ?? 1; this.eq = o.eq || null; this.gone = o.gone || null;
    this.flux = o.flux || null; this.of = o.of || null; this.mineral = o.mineral || null; this.moved = new Float64Array(NF); // what it moved into a, the last time it ran
  }
  // Over h seconds. Returns what it moved, into a.
  run(h) {
    const { a, b, moved } = this; moved.fill(0);
    if (this.mineral) return this.settle(h);
    for (let i = 0; i < NF; i++) {
      if (this.of && !this.of.includes(i)) continue;
      let m; // into a, per patch of a
      if (this.flux) { m = this.flux(i) * h; if (m < 0) m = Math.max(m, -a.c[i] * a.holds(i)); else if (!b.endless) m = Math.min(m, b.c[i] * b.holds(i) / this.share); }
      else {
        const k = rateOf(this.k, i); if (!(k > 0)) continue;
        const v = b.c[i], e = this.eq ? this.eq(i, v) : v, gap = e - a.c[i]; if (!gap) continue;
        // as b's side moves too, how far a's equilibrium shifts for each unit a gains, so that the two even out exactly however long h is
        const s = b.endless ? 0 : slope(this.eq, i, v) * a.holds(i) * this.share / b.holds(i);
        m = gap * (1 - Math.exp(-k * (1 + s) * h)) / (1 + s) * a.holds(i);
      }
      if (!m) continue;
      a.add(i, m); moved[i] = m;
      if (!(m < 0 && this.gone && this.gone.has(i))) b.add(i, -m * this.share);
    }
    return moved;
  }
  settle(h) {
    const { a, b, moved } = this; let x = this.flux() * h; if (!(x > 0)) return moved;
    for (const [i, n, p = a] of this.mineral) x = Math.min(x, n < 0 ? (p.endless ? Infinity : p.c[i] * p.holds(i) * HOLDS[i] / -n) : b.endless ? Infinity : b.c[i] * b.holds(i) * HOLDS[i] / (n * this.share));
    if (!(x > 0)) return moved;
    for (const [i, n, p = a] of this.mineral) { const m = n * x / HOLDS[i]; p.add(i, m); b.add(i, -m * this.share); if (p === a) moved[i] = m; }
    return moved;
  }
  // How fast it would change compound i's concentration in a, each second, with a's concentrations ca and b's cb
  pace(i, ca = this.a.c, cb = this.b.c) {
    const a = this.a;
    if (this.mineral) return this.mineral.reduce((v, [j, n, p = a]) => v + (j === i && p === a ? n * this.flux() / HOLDS[i] / a.holds(i) : 0), 0);
    if (this.of && !this.of.includes(i)) return 0;
    if (this.flux) return this.flux(i) / a.holds(i);
    const k = rateOf(this.k, i); return k > 0 ? k * ((this.eq ? this.eq(i, cb[i]) : cb[i]) - ca[i]) : 0;
  }
}
// How fast an equilibrium moves with b's concentration
function slope(eq, i, v) {
  if (!eq) return 1;
  const d = Math.max(1e-9, v * 1e-4); return (eq(i, v + d) - eq(i, v)) / d;
}

export class Reaction {
  // key: the reaction, as chem.js writes it ('ch4+o2>co2+h2o'). pool: where it runs. rate(c, h, pool): how many times it runs over h
  // seconds, in molecules per unit of concentration, by the instance's rate law. It never uses more of anything than there is.
  constructor(key, pool, rate) {
    const rx = RX[key]; if (!rx) throw new Error('no reaction ' + key);
    this.rx = rx; this.key = key; this.pool = pool; this.rate = rate; this.ran = 0; // how many times it ran, the last time
  }
  run(h) {
    const p = this.pool, c = p.c; let x = this.rate(c, h, p); this.ran = 0; if (!(x > 0)) return 0;
    for (const [i, n] of this.rx.reL) x = Math.min(x, c[i] * HOLDS[i] * p.holds(i) / p.depth / n);
    if (!(x > 0)) return 0;
    for (const [i, n] of this.rx.reL) p.add(i, -n * x * p.depth / HOLDS[i]);
    for (const [i, n] of this.rx.prL) p.add(i, n * x * p.depth / HOLDS[i]);
    return (this.ran = x);
  }
  // How fast it would change compound i's concentration in its pool, each second, with the pool's concentrations c
  pace(i, c = this.pool.c) { const h = 1e-6, p = this.pool; return this.of(i) * this.rate(c, h, p) / h * p.depth / HOLDS[i] / p.holds(i); }
  // How much of compound i one run takes (negative) or makes
  of(i) { for (const [j, n] of this.rx.reL) if (j === i) return -n; for (const [j, n] of this.rx.prL) if (j === i) return n; return 0; }
}

// A pool of many patches side by side, each with its own concentrations, as the window's water is, square by square (world.js):
// F holds each compound's concentration in every square. Transfers to and from it run square by square.
export class Grid {
  constructor(id, F, o = {}) { this.id = id; this.F = F; this.depth = o.depth ?? 1; }
}
