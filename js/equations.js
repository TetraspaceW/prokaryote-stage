import { CHEM, EL, NF } from './molecules.js';

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const abs = x => (x < 0 ? -x : x);

// Smallest whole-number balance of a set of species, or null if there is not exactly one. Every species must take part, but the one at maybe
// (or those, given several) may not. It is worked in whole numbers as big as they need to be, so a balance is found exactly however large
// its numbers come out.
export const balance = (set, maybe = -1) => solve(set, [].concat(maybe));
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

// Rocks can take part in bulk reactions without becoming cell substrates.
// Use the same exact solver, but no enzyme, ATP or membrane constraints.
// A key fixes the sides. Only a unique balance using every species is valid.
export function stoichiometry(key, chem) {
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
  return { key, chem, abiotic: true, re, pr, reL: re.filter(limited), prL: pr.filter(limited) };
}
