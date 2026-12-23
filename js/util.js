// Small shared helpers: seeded randomness, maths, naming.
export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// mulberry32, plus the distributions the generators need
export function Rng(seed) {
  let a = (typeof seed === 'string' ? hashStr(seed) : seed) >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * r());
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.norm = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r());
  r.weighted = (items, weight) => {
    let sum = 0;
    const w = items.map((it, i) => { const v = Math.max(0, weight(it, i)); sum += v; return v; });
    let x = r() * sum;
    for (let i = 0; i < items.length; i++) { x -= w[i]; if (x <= 0) return items[i]; }
    return items[items.length - 1];
  };
  return r;
}

const EPITHET = ['velox', 'profundus', 'lucens', 'minor', 'gracilis', 'vagans', 'tenax', 'pallidus', 'rubescens', 'fontis',
  'abyssi', 'litoralis', 'curvatus', 'sociabilis', 'antiquus', 'fervens', 'mirabilis', 'limosus', 'solitarius', 'errans',
  'viridans', 'caldarius', 'subtilis', 'hirsutus', 'pumilus', 'nitens', 'agilis', 'obscurus', 'vorax', 'placidus'];

export function speciesName(rng, traits = {}) {
  const pre = [];
  if (traits.methane) pre.push('Methano', 'Methano');
  if (traits.light) pre.push('Chloro', 'Photo', 'Helio', 'Cyano');
  if (traits.sulfur) pre.push('Thio', 'Sulfo', 'Desulfo');
  if (traits.nitrogen) pre.push('Nitro', 'Azo');
  if (traits.hot) pre.push('Thermo', 'Pyro', 'Caldi');
  if (traits.acid) pre.push('Acido', 'Oxy');
  if (traits.base) pre.push('Alkali', 'Natrono');
  if (traits.toxic) pre.push('Lyso', 'Bdello');
  if (!pre.length) pre.push('Aceto', 'Glyco', 'Hydro', 'Halo', 'Gluco', 'Mari', 'Fermenti');
  const suf = traits.long ? ['bacillus', 'bacter', 'spira', 'nema', 'thrix', 'vibrio'] : ['coccus', 'monas', 'plasma', 'sphaera', 'bacter'];
  return rng.pick(pre) + rng.pick(suf) + ' ' + rng.pick(EPITHET);
}
