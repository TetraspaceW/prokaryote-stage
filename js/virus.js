// Viruses. To this game a virus is a macromolecular complex like any other, with a size, a cost and water it likes, that
// happens to be outside a cell. It fits one complex on a cell's surface: one kind, and of that kind only the version one
// lineage carries, as a phage fits the exact shape of its receptor. A cell without it, or with a version that evolved separately, is safe.
// Inside, the cell builds more of it as it would any complex of its own, out of its own matter, until it bursts.
import { TAU, clamp, Rng } from './util.js';
import { fit, brownian, LAG, AA, NUC, COPY_ATP, MIN_COPY_SECONDS, cruise } from './cell.js';
import { NUC_UNITS } from './chem.js';
import { makePart, socket } from './parts.js';
import { ecology, geology } from './geology.js';
import { WATERS } from './hydrology.js';

const { phageDispersal:PATCHY, wallHalfNm, phageMutation:DRIFT } = ecology;
export { PATCHY };
const DOCKING = 1.5; // seconds from touching a cell to being inside
// How fast a loose virus spreads and turns by Brownian motion: its own size, um, which is drawn far bigger to be seen beside
// the complexes (draw.js virionR), and how fast it turns, rad2/s
const BODY = p => 0.05 + 0.03 * p.size, SPIN = 0.18;
// A cell here is built of far fewer, bigger pieces than a real one, so a burst gives 5 to 10 viruses where a real one gives 25 to 50
// or more. Each virus in the game stands for 5 real ones, and lasts until all 5 have broken down. It still gets into only one cell
const STANDS = 5;
const STRAINS = 3, SOWN = 5, DRIFTERS = 1; // kinds in a biome to begin with, how many of a new kind a window holds when it turns up, and new kinds each generation.
// Both components scale with size. Keep one material budget until the
// particles have been packed, then convert the residue to body units.
const material = size => ({ aa: 2.2 * size, nuc: 0.35 * size });
export const costOf = p => material(p.size);

// The swimming cell and the bulk ecology use the same environmental loss.
// reach: the share of the UV above that gets into the water there (Climate.reach). uv: the UV above, below the ozone (Planet.sky)
const { modernUV } = geology.constants;
export function decay(p, T, pH, light, silt, reach, uv) {
  const loss = ecology.phageLoss({ fit:fit(p,T,pH), light, silt, uvReach:reach, uv, modernUV });
  if (!(loss > 0)) throw Error('Expected positive ecology.phageLoss');
  return Math.LN2 / ecology.phageHalfLife * loss;
}
// One the game shows stands for STANDS real ones and lasts until all of them have broken up: on average this many times as long as one
export const LASTS = Array.from({ length: STANDS }, (_, i) => 1 / (i + 1)).reduce((a, b) => a + b, 0);
// How many a cell of phenotype ph bursts into, well fed, in water at T and pH: it copies the virus as fast as it would copy itself
// (replicate), for as long as the virus holds off (hold)
export const burst = (p, ph, T, pH) => Math.max(1, Math.floor(ph.cost.all / MIN_COPY_SECONDS * fit(p, T, pH) / (costOf(p).aa + costOf(p).nuc) * p.hold));
// Host phosphate status affects cyanophage infection [@Wilson1996].
// Like replicate(), a phage can divert a growing host's unfinished copy.
// Approximate the fraction of the cohort's *booked* protein in nascent
// daughters. With linear assembly and uniformly distributed progress x,
// the mean accessible share is integral x/(1+x) dx from 0 to 1. This
// partitions existing biomass, so lysis still returns just one body after
// phage decay. Stationary hosts have no such reserve. ATP must be earned.
const COPYING_SHARE = 1 - Math.LN2;
export function poweredBurst(p, budget, maximum, ph, growing = budget.rate > 0) {
  const { q, chemistry, supply } = budget, cost = costOf(p);
  const power = Math.max(0, budget.atp - q.upkeep);
  const energy = p.hold * power / (COPY_ATP * (cost.aa + cost.nuc));
  if (energy < 2 || maximum <= 1) return 1;
  // Only measured cell assays have transport budgets. Synthetic reaction
  // ledgers can still be used to study the energy bound in isolation.
  if (!q.draw) return Math.min(maximum, Math.floor(energy));
  const available = i => p.hold * Math.max(0, chemistry[i] + supply[i]);
  const copying = growing ? COPYING_SHARE * ph.cost.aa : 0;
  const protein = (copying + available(AA)) / cost.aa;
  const genome = (ph.cost.nuc + available(NUC) * NUC_UNITS) / cost.nuc;
  return Math.max(1, Math.min(maximum, Math.floor(Math.min(protein, genome, energy))));
}
// The area a cell of phenotype ph sweeps each second for loose viruses of kind p, um2/s: as wide as the two of them side by side, as
// fast as it swims and the virus jiggles (stepViruses); and how likely each touch is to get in (grip, and how the water suits it)
export const sweeps = (p, ph, at) => 2 * (ph.radius + BODY(p)) * (cruise(ph, at) + Math.sqrt(2 * brownian(at.T, BODY(p)) / LAG));
// Suspended cells encounter particles in a volume [@Slomka2023].
// Use the dominant of diffusion and straight swimming to avoid counting
// the same collision twice. Use the same biological clock as plankton aggregation.
export function sweptVolume(p, ph, at) {
  const a = BODY(p), b = ph.radius, r = a + b;
  const diffusion = 4 * Math.PI * r * (brownian(at.T, a) + brownian(at.T, b));
  const swimming = Math.PI * r * r * cruise(ph, at);
  return Math.max(diffusion, swimming) * ecology.secondsPerTick * 1e-18; // m³ per active second
}
const outer = g => g.items.filter(i => socket(i.p));
const fits = (p, q) => socket(q) === p.on && q.seed === p.fit;
export const infects = (p, g) => g.items.some(i => fits(p, i.p));
export const grip = (p, g) => (infects(p, g) ? wallHalfNm / (wallHalfNm + g.wall.nm) : 0); // a thick wall is hard to get through

// A kind of virus made for a species, or one changed a little
const kindFor = (r, g, at, ring) => { const q = r.pick(outer(g)).p; return makePart('virus', { ring, size: r.range(0.35, 0.7), T: at.T + r.norm() * 3, pH: at.pH + r.norm() * 0.3, on: socket(q), fit: q.seed }, r); };
// A changed kind now and then fits the same kind of complex in another lineage, or another complex of the cell it came out of
const retarget = (r, p, g, list) => { const there = list.flatMap(s => s.g.items.filter(i => socket(i.p) === p.on && i.p.seed !== p.fit)), roll = r(), q = roll < 0.25 && there.length ? r.pick(there).p : roll > 0.85 ? r.pick(outer(g))?.p : null; return q ? { on: socket(q), fit: q.seed } : { on: p.on, fit: p.fit }; };
const changed = (r, p, g, list, receptor) => makePart('virus', { size: clamp(p.size + r.norm() * 0.06, 0.25, 1), T: p.T + r.norm() * 2, pH: p.pH + r.norm() * 0.2, hold: clamp(p.hold * r.range(0.8, 1.25), 12, 120), ...(receptor ?? retarget(r, p, g, list)) }, r);

function introduce(l, k, p, pop) {
  const strain = { p, k, pop };
  l.strains.push(strain);
  return strain;
}

const add = (w, strain, x, y) => w.virions.push({ s: strain, x, y, a: w.rng() * TAU, n: STANDS, bx: 0, by: 0, ba: 0 });
const sow = (w, strain, k, [x, y, W, H]) => { for (let i = Math.floor(k * w.sampleFraction() + w.rng()); i > 0; i--) { const u = w.rng.range(x, x + W), v = w.rng.range(y, y + H); if (w.land.regionAt(u, v).b.id === strain.k) add(w, strain, u, v); } };
// A new kind turns up, fitting whatever lives here: the commoner a host, the likelier, whether it is wild or the player's kind
function arrive(w, r, l, k) {
  const hosts = l.list.map(s => [s.ex?.active || s.g, s.pop, s.home]), kin = w ? w.cells.filter(c => c.sp.kin && w.land.regionAt(c.x, c.y).b.id === k) : [];
  if (kin.length) { const c = r.pick(kin); hosts.push([c.sp.g, kin.length / Math.max(0.08, w.share[k] || 0), { T: w.T(c.x, c.y), pH: w.pH(c.x, c.y) }]); }
  const live = hosts.filter(([g, n]) => n > 0 && outer(g).length);
  if (!live.length) return;
  const [g, , at] = r.weighted(live, h => h[1]);
  introduce(l, k, kindFor(r, g, at, l.ring), SOWN);
}

// Between genome edits, sample one currently uncovered host by abundance.
// A persisting relative on another version of its receptor can seed a
// mutant. Otherwise draw from the same background pool as drift(). Keep
// the parent's specificity intact. There is no guarantee of invasion.
export function coloniseViruses(r, l, k, hosts = l.list) {
  l.strains = l.strains.filter(v => v.pop > 0);
  const list = hosts.filter(s => s.pop > 0 && s.ex?.active && outer(s.ex.active).length &&
    !l.strains.some(v => infects(v.p, s.ex.active)));
  if (!list.length) return;
  const host = r.weighted(list, s => s.pop), g = host.ex.active;
  const receptors = outer(g).map(i => i.p);
  const parents = l.strains.filter(v => receptors.some(q => socket(q) === v.p.on));
  if (!parents.length) return introduce(l, k, kindFor(r, g, host.ex.at, l.ring), SOWN);
  const parent = r.weighted(parents, v => v.pop);
  const q = r.pick(receptors.filter(q => socket(q) === parent.p.on));
  const p = changed(r, parent.p, g, [], { on: parent.p.on, fit: q.seed });
  const pop = parent.pop * DRIFT;
  parent.pop -= pop;
  if (pop) return introduce(l, k, p, pop);
}

// Regional host coverage is independent of which water the player
// visits. Only the local sample of a new arrival depends on the view.
export function disperseViruses(w, t, k, l, hosts) {
  const v = coloniseViruses(Rng(w.seed + '/phages/' + k + '/' + t), l, k, hosts);
  if (v && w.share?.[k]) sow(w, v, v.pop * PATCHY * w.share[k], w.window());
}

export const settleViruses = (r, l, k) => { for (let i = 0; i < STRAINS; i++) arrive(null, r, l, k); };
// The window simulates local bursts directly, including all their offspring.
export function furnishViruses(w, box, part) {
  for (const k in w.share) for (const s of w.life.get(k).strains)
    sow(w, s, s.pop * PATCHY * w.share[k] * part, box);
}

// How exposed a genome is to a biome's viruses
export const exposure = (l, g) => Math.min(3, l.strains.reduce((s, q) => s + q.pop * grip(q.p, g), 0) / 40);

// Between generations, in sight. How common each kind is the planet keeps, as it does its cells' (planet.js turnover): the window is
// only a sample of it. A kind that first burst out of a cell in the window starts as common as it is there; those gone from the biome
// and the window are gone, and a new kind drifts in (drift)
export function countViruses(w) {
  const n = new Map(), count = s => n.set(s, (n.get(s) || 0) + 1);
  for (const v of w.virions) count(v.s); for (const c of w.player ? w.cells.concat(w.player) : w.cells) if (c.load) count(c.load.s);
  // A strain lost from the regional population may still be spreading
  // locally. Rejoin it by identity, including viruses inside cells.
  for (const s of n.keys()) {
    const l = w.life.get(s.k);
    if (l && w.share[s.k] && !l.strains.includes(s)) l.strains.push(s);
  }
  for (const k in w.share) {
    const l = w.life.get(k); if (!l) continue;
    for (const s of l.strains) if (!s.pop && n.has(s)) s.pop = n.get(s) / Math.max(w.share[k], 0.08);
    const was = l.strains.length; drift(w.rng, l, k, s => n.has(s), w);
    if (l.strains.length > was) sow(w, l.strains[l.strains.length - 1], SOWN * w.share[k], w.window());
  }
}
// A density below one virion per window can still be a persistent
// population across the biome. Preserve it until biological decay
// removes it, or while individual virions survive in the window.
export function drift(r, l, k, keep = () => false, w = null) {
  l.strains = l.strains.filter(s => s.pop > 0 || keep(s));
  if (l.list.length && r() < DRIFTERS) arrive(w, r, l, k);
}

// What a cell still has of its own body, once its viruses have taken their share of its genome
export const bodyLeft = c => { const { aa, glc, fa, nuc } = c.sp.ph.cost, q = c.load; return { aa, glc, fa, nuc: nuc - (q ? q.nuc : 0) }; };

// Pay from stores, then the unfinished daughter. Return any part that
// must come from the host genome. Amounts here are in body units.
function withdraw(c, i, per, laidDown, need) {
  const available = c.st[i] * per;
  const stored = Math.min(need, available);
  c.st[i] = (available - stored) / per;
  const rest = need - stored, copied = Math.min(rest, c[laidDown]);
  c[laidDown] -= copied;
  return rest - copied;
}

// One nonnegative extent controls every debit and the copies produced.
// Maintenance has already been charged and may have exhausted the cell's ATP.
export function replicate(c, env, dt) {
  const q = c.load, p = q.s.p, ph = c.sp.ph, one = costOf(p), whole = one.aa + one.nuc;
  q.t += dt;
  const copies = Math.max(0, Math.min(
    ph.cost.all / MIN_COPY_SECONDS * fit(p, env.T, env.pH) * dt / whole,
    c.atp / (COPY_ATP * whole),
    (c.st[AA] + c.gAA) / one.aa,
    (c.st[NUC] * NUC_UNITS + c.gNuc + (ph.cost.nuc - q.nuc)) / one.nuc,
  ));
  if (copies > 0) {
    withdraw(c, AA, 1, 'gAA', copies * one.aa);
    const genome = withdraw(c, NUC, NUC_UNITS, 'gNuc', copies * one.nuc);
    q.nuc = Math.min(ph.cost.nuc, q.nuc + genome);
    q.n += copies;
    c.atp = Math.max(0, c.atp - copies * whole * COPY_ATP);
  }
  if (q.t > p.hold && q.n >= 1) { c.hp = -99; c.why = 'burst by a virus'; }
}

// Editing clears the player's infection. Dismantle the particles, using
// any stolen host DNA to restore that genome before returning the rest.
export function clearInfection(c) {
  if (!c.load) return;
  const { n, s, nuc } = c.load, paid = material(n * s.p.size);
  c.st[AA] += paid.aa;
  c.st[NUC] += Math.max(0, paid.nuc - nuc) / NUC_UNITS;
  c.load = null;
}

// Mutation changes the size of a particle after the cell has paid for
// its contents. Only whole particles that fit that investment can leave.
export function release(w, c) {
  const left = bodyLeft(c), q = c.load;
  if (!q) return left;
  let s = q.s, n = Math.floor(q.n);
  const paid = q.n * s.p.size;
  const l = w.life.get(s.k);
  if (n && l && c.why === 'burst by a virus' && w.rng() < DRIFT) {
    const p = changed(w.rng, s.p, c.sp.g, l.list), capacity = paid / p.size;
    // Allow roundoff in the product and quotient at an exact whole particle.
    const funded = Math.min(n, Math.floor(capacity * (1 + 2 * Number.EPSILON)));
    if (funded) { s = introduce(l, s.k, p, 0); n = funded; }
  }
  const spare = material(Math.max(0, paid - n * s.p.size));
  for (let i = 0; i < n; i++) {
    const a = w.rng() * TAU, d = w.rng() * 0.6 + 0.2;
    add(w, s, c.x + Math.cos(a) * d, c.y + Math.sin(a) * d);
  }
  left.aa += spare.aa;
  left.nuc += spare.nuc;
  c.load = null;
  return left;
}

// How far a point is from the surface of a cell, and which way out
function surface(c, x, y) {
  const { sh, radius } = c.sp.ph, l = sh.l / 2 * (1 + c.grow * 0.8), cs = Math.cos(c.dir), sn = Math.sin(c.dir), t = clamp((x - c.x) * cs + (y - c.y) * sn, -l, l), dx = x - c.x - cs * t, dy = y - c.y - sn * t, d = Math.hypot(dx, dy) || 1e-3;
  return { gap: d - radius - 0.1, nx: dx / d, ny: dy / d };
}

export function stepViruses(w, dt) {
  const [X, Y, W, H] = w.window(), keep = [], norm = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
  const hold = Math.exp(-dt / LAG), kick = Math.sqrt(1 - hold * hold), spin = Math.sqrt(SPIN / LAG) * kick; // pushed smoothly, as cells are (World.jiggle)
  const stop = (v, nx, ny) => { const d = v.bx * nx + v.by * ny; if (d < 0) { v.bx -= d * nx; v.by -= d * ny; } }; // no longer pushed into what it hit
  const crumble = (v, k) => { const one = costOf(v.s.p); w.add(AA, v.x, v.y, one.aa * k / STANDS); w.add(NUC, v.x, v.y, one.nuc / NUC_UNITS * k / STANDS); }; // k of the real ones it stands for
  for (const v of w.virions) {
    const p = v.s.p;
    if (v.c) { // on its way in
      const c = v.c, q = v.at; if (c.dead || !infects(p, c.sp.g)) v.c = null;
      else {
        const cs = Math.cos(c.dir), sn = Math.sin(c.dir); v.x = c.x + q[0] * cs - q[1] * sn; v.y = c.y + q[0] * sn + q[1] * cs; v.a = q[2] + c.dir; v.t += dt;
        if (v.t < DOCKING) { keep.push(v); continue; }
        if (!c.load) { c.load = { s: v.s, n: v.n / STANDS, t: 0, nuc: 0 }; if (c === w.player) w.say('caught', c.x, c.y); continue; }
        v.c = null;
      }
    }
    v.lag = (v.lag || 0) + dt; // water it dislikes breaks it up, as it would any complex. Looked at a few times a second, as there are thousands
    if (v.good === undefined || v.lag > 0.25) {
      // Replacement water carries a free particle away intact. Docked
      // particles stay with their host.
      const flow = WATERS[v.s.k]?.exchangesPerYear;
      if (flow && Math.random() < -Math.expm1(-v.lag * flow / ecology.ticksPerYear)) continue;
      const T = w.T(v.x, v.y); v.good = fit(p, T, w.pH(v.x, v.y)); v.push = Math.sqrt(brownian(T, BODY(p)) / LAG); const L = w.light(v.x, v.y), odds = 1 - Math.exp(-v.lag * decay(p, T, w.pH(v.x, v.y), L, w.silt(v.x, v.y), w.planet.climate.reach(L), w.planet.sky().uv)); let gone = 0; for (let i = 0; i < v.n; i++) if (Math.random() < odds) gone++;
      v.lag = 0; if (gone) { crumble(v, gone); v.n -= gone; if (v.n <= 0) continue; } }
    const good = v.good, [u, q] = w.flow(v.x, v.y), k = v.push * kick;
    v.bx = (v.bx || 0) * hold + norm() * k; v.by = (v.by || 0) * hold + norm() * k; v.ba = (v.ba || 0) * hold + norm() * spin;
    v.x += (u + v.bx) * dt; v.y += (q + v.by) * dt; v.a += v.ba * dt;
    // the water goes on past the window: as many drift in as drift out
    if (!w.inside(v.x, v.y)) { v.x = X + ((v.x - X) % W + W) % W; v.y = Y + ((v.y - Y) % H + H) % H; if (w.land.regionAt(v.x, v.y).b.id !== v.s.k) continue; }
    for (const s of w.solidsNear(v.x, v.y)) { const dx = v.x - s.x, dy = v.y - s.y, d = Math.hypot(dx, dy) || 0.01; if (d < s.r) { v.x = s.x + dx / d * s.r; v.y = s.y + dy / d * s.r; stop(v, dx / d, dy / d); } }
    // A wall or slime gets one chance to repel a particle per encounter.
    // A failed particle must move clear before trying that cell again.
    if (v.repelled) for (const c of v.repelled) {
      if (c.dead || surface(c, v.x, v.y).gap > BODY(p)) v.repelled.delete(c);
    }
    for (const c of w.near(v.x, v.y, 3)) {
      if (c.dead) continue; const o = surface(c, v.x, v.y); if (o.gap > 0) continue;
      v.x -= o.nx * o.gap; v.y -= o.ny * o.gap; stop(v, o.nx, o.ny);
      if (c.load || v.repelled?.has(c)) continue;
      const chance = grip(p, c.sp.g) * good * (c.shield > 0 ? 0.1 : 1);
      if (!(chance > 0)) continue;
      if (Math.random() >= chance) {
        (v.repelled ??= new Set()).add(c);
        continue;
      }
      const dx = v.x - c.x, dy = v.y - c.y, cs = Math.cos(c.dir), sn = Math.sin(c.dir); v.c = c; v.t = 0; v.bx = v.by = v.ba = 0; v.at = [dx * cs + dy * sn, dy * cs - dx * sn, Math.atan2(o.ny, o.nx) - c.dir]; break;
    }
    keep.push(v);
  }
  w.virions = keep;
}
