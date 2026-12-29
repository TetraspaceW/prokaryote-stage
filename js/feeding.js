// What the swimming cell still has to find. Stores count units of food,
// while the copy bar counts the body each molecule can build.
import { BUILD, COPY_INTACT, drawRate, GROWS, MIN_COPY_SECONDS } from './cell.js';
import { CHEM } from './chem.js';
import { AGENTS } from './parts.js';
import { clamp } from './util.js';

const block = new Map(BUILD.map(b => [b.i, b]));
const copyRate = (ph, b) => ph.cost[b.k] / (b.per * MIN_COPY_SECONDS);

export function missing(c, b) {
  const ph = c.sp.ph;
  const left = (ph.cost[b.k] - c[b.g]) / b.per;
  return left > 0 ? Math.max(0, left + ph.cap * b.keep - c.st[b.i]) : 0;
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

export function copyStatus(c) {
  if (c.grow >= 1) return { text: 'Ready to divide' };
  if (c.load) return { text: 'Copying virus instead' };
  if (c.intact <= COPY_INTACT) return { text: 'Copying paused by damage' };
  if (c.atp <= c.sp.ph.atpCap * GROWS) return { text: 'Too little ATP to copy' };
  const needs = [];
  for (const b of BUILD) {
    const n = missing(c, b);
    if (n > 1e-9) needs.push({ i: b.i, label: amount(b, n) });
  }
  if (!needs.length) return { text: 'All materials collected' };
  if (needs.length > 1) return { text: 'Need ' + needs.map(q => q.label).join(', ') };
  // This is the incoming flow (including synthesis), not a time estimate.
  const { i, label } = needs[0], rate = c.came[i];
  const incoming = rate > flowThreshold(c.sp.ph, i) ? ' · +' + Number(rate.toPrecision(2)) + '/s' : '';
  return { i, text: 'Need ' + label + incoming };
}
