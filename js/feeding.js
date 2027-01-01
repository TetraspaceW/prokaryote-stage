// What the swimming cell still has to find. Stores count units of food,
// while the copy bar counts the body each molecule can build.
import { BUILD, COPY_INTACT, copyBill, drawRate, GROWS, kept, MIN_COPY_SECONDS } from './cell.js';
import { CHEM, IX } from './chem.js';
import { AGENTS } from './parts.js';
import { clamp, TAU } from './util.js';

const block = new Map(BUILD.map(b => [b.i, b]));
const copyRate = (ph, b) => ph.cost[b.k] / (b.per * MIN_COPY_SECONDS);

export function missing(c, b) {
  const ph = c.sp.ph;
  const left = ph.cost[b.k] - c[b.g];
  return left > 0 ? Math.max(0, copyBill(b, kept(ph, b), left) - c.st[b.i]) : 0;
}

// A gradient matters if swimming up it would supply an appreciable part of
// a copy. A lipid trickle can do that even in nearly colourless water.
export function foodSignal(c, i, here, rise) {
  if (rise <= 0) return 0;
  const ph = c.sp.ph, b = block.get(i);
  const ordinary = clamp(rise * 2.4) * clamp((1 - c.st[i] / ph.caps[i]) * 1.6);
  if (!b) return ordinary;
  // An enzyme or secretor may still need a block after copying is paid for.
  const other = ph.M[i] > 0 || ph.enz.some(e => e.rx.reL.some(([j]) => j === i))
    || ph.sec.some(s => AGENTS[s.p.agent].cost[b.k]);
  const base = other ? ordinary : 0;
  if (c.grow >= 1 || c.load || !missing(c, b)) return base;
  // Compare the fraction of gathering time saved, up to the fastest
  // the cell can build. Ignore gains too small to register in the HUD.
  const draw = drawRate(ph, i), full = copyRate(ph, b);
  const there = Math.min(full, draw * (here + rise));
  const gain = there - Math.min(full, draw * here);
  return gain > flowThreshold(ph, i) ? Math.max(base, gain / there) : base;
}

// Sample out to the edge of the water that stays loaded as the player
// swims. Space the samples about one patch radius apart, even far away.
const samples = [], reach = 78;
for (let d = 6; d <= reach; d += 8) {
  const n = Math.ceil(TAU * d / 8);
  for (let k = 0; k < n; k++) {
    const a = TAU * k / n;
    samples.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, weight: reach / (reach + d) });
  }
}

// Aim at a real patch. Averaging the gradients from two food sources
// could send the swimmer down the empty channel between them.
export function foodDirections(w, c) {
  const arrows = [];
  for (const i of c.sp.ph.use) {
    if (i === IX.co2 || CHEM[i].unlimited) continue;
    const here = w.conc(i, c.x, c.y);
    let best, rise = 0, score = 0;
    for (const point of samples) {
      const gain = w.conc(i, c.x + point.dx, c.y + point.dy) - here;
      // Prefer nearby food, but even the farthest cloud wins if it
      // offers twice the gain. Ignore food underneath a rock.
      if (gain * point.weight > score) {
        const x = c.x + point.dx, y = c.y + point.dy;
        if (w.solidsNear(x, y).some(s => (x - s.x) ** 2 + (y - s.y) ** 2 < s.r ** 2)) continue;
        best = point;
        rise = gain;
        score = gain * point.weight;
      }
    }
    const strength = foodSignal(c, i, here, rise);
    if (strength >= 0.12) arrows.push({ i, strength, x: c.x + best.dx, y: c.y + best.dy });
  }
  return arrows;
}

// The arrows beside a store show both flows when food goes straight into
// the new cell. The store threshold alone can miss even full-speed growth.
function flowThreshold(ph, i) {
  const b = block.get(i), ordinary = Math.min(0.04, 0.01 * ph.caps[i]);
  return b && ph.cost[b.k] ? Math.min(ordinary, 0.01 * copyRate(ph, b)) : ordinary;
}

export function trend(c, i) {
  const tiny = flowThreshold(c.sp.ph, i), a = c.came[i], d = c.went[i];
  return a <= tiny && d <= tiny ? '' : a > 1.2 * d ? 'up' : d > 1.2 * a ? 'dn' : 'both';
}

function amount(b, n) {
  const food = CHEM[b.i], v = Number(n.toFixed(n < 1 ? 2 : 1));
  return (v || '<0.01') + '\u00a0' + (v === 1 ? food.root : food.name.toLowerCase());
}

export function copyStatus(c, fuel) {
  if (c.grow >= 1) return { text: 'Ready to divide' };
  if (c.load) return { text: 'Copying virus instead' };
  if (c.intact <= COPY_INTACT) return { text: 'Copying paused by damage' };
  // The ATP store is measured *after* paying for this frame's growth.
  // Show the shortage only when the cell actually stopped building.
  if (c.atp <= c.sp.ph.atpCap * GROWS && !(c.run?.sinceCopy < 1)) {
    return fuel == null ? { text: 'Too little ATP to copy' }
      : { i: fuel, text: 'Low ATP · Find ' + CHEM[fuel].name.toLowerCase() };
  }
  const needs = [];
  for (const b of BUILD) {
    const n = missing(c, b);
    if (n > 0) needs.push({ i: b.i, label: amount(b, n) });
  }
  if (!needs.length) return { text: 'All materials collected' };
  if (needs.length > 1) return { text: 'Need ' + needs.map(q => q.label).join(', ') };
  // This is the incoming flow (including synthesis), not a time estimate.
  const { i, label } = needs[0], rate = c.came[i];
  const incoming = rate > flowThreshold(c.sp.ph, i) ? ' · +' + Number(rate.toPrecision(2)) + '/s' : '';
  return { i, text: 'Need ' + label + incoming };
}
