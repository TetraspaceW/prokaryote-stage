// The pigments that catch light for a cell's light-driven complexes, and the colour they give it. A cell is tinted the way a filter
// is: each pigment's absorbance spectrum is added up, light passes through as 10^-absorbance, and what is left is turned into a colour
// through the eye's colour matching functions. Pigments mix subtractively, so a cell with two of them goes darker and duller, as a
// purple bacterium full of carotenoids goes brown.
import { clamp } from './util.js';
import { RX, CHEM } from './chem.js';
import { rxOf, energyOf } from './parts.js';

// Absorbance bands in a living cell, where proteins shift them: [peak nm, width nm (sigma), height]. Only 380 to 720 nm is seen, so the
// near-infrared bands of the bacteriochlorophylls count only by the edge of them that reaches the red.
const BANDS = {
  chla: [[437, 17, 1], [676, 13, 0.78], [622, 12, 0.18]], // chlorophyll a
  pc: [[620, 27, 1]], // phycocyanin, the blue of cyanobacteria
  bcar: [[452, 15, 0.8], [480, 15, 1], [425, 12, 0.45]], // beta-carotene
  bchla: [[375, 20, 1], [590, 14, 0.32], [805, 18, 0.9], [855, 22, 1.1]], // bacteriochlorophyll a
  spx: [[468, 17, 0.7], [497, 17, 1], [532, 17, 0.85]], // spirilloxanthin, the red of purple sulfur bacteria
  sph: [[455, 15, 0.8], [485, 15, 1], [515, 15, 0.8]], // spheroidene, the brown of purple non-sulfur bacteria
  bchlc: [[460, 22, 0.5], [745, 36, 1], [675, 30, 0.3]], // bacteriochlorophyll c, in chlorosomes, with the shoulder on the near side of its red band
  cbx: [[437, 14, 0.6], [462, 14, 1], [492, 14, 0.8]], // chlorobactene
};
// What harvests light for each kind of light-driven complex, after the bacteria that do it that way: [band set, share]
export const PIGMENTS = {
  oxygenic: { name: 'Chlorophyll a and phycocyanin', mix: [['chla', 1], ['pc', 0.9], ['bcar', 0.22]] }, // cyanobacteria: blue-green
  purple: { name: 'Bacteriochlorophyll a and spirilloxanthin', mix: [['bchla', 1], ['spx', 0.85]] }, // purple sulfur bacteria
  green: { name: 'Bacteriochlorophyll c and chlorobactene', mix: [['bchlc', 1], ['cbx', 0.25]] }, // green sulfur bacteria
  brown: { name: 'Bacteriochlorophyll a and spheroidene', mix: [['bchla', 1], ['sph', 0.8]] }, // purple non-sulfur bacteria
};
// Which a complex uses: those that split water use chlorophyll; those that take electrons from sulfide, bacteriochlorophyll a as purple
// sulfur bacteria do; from hydrogen, the chlorosomes of green sulfur bacteria; anything else, bacteriochlorophyll a as purple non-sulfur
// bacteria do, which live on many things
const has = (l, id) => l.some(([i]) => CHEM[i].id === id);
export const pigmentOf = p => {
  if (p.type !== 'enzyme' || p.source !== 'light' || energyOf(p) <= 0) return null;
  const r = rxOf(p);
  return has(r.prL, 'o2') ? 'oxygenic' : has(r.reL, 'h2s') ? 'purple' : has(r.reL, 'h2') ? 'green' : 'brown';
};

// The spectrum, every 5 nm across what the eye sees
const NM = Array.from({ length: 69 }, (_, i) => 380 + i * 5);
const lobe = (l, m, a, b) => { const t = (l - m) / (l < m ? a : b); return Math.exp(-0.5 * t * t); };
// CIE 1931 colour matching functions, as fitted by Wyman, Sloan and Shirley (2013)
const CMF = NM.map(l => [
  1.056 * lobe(l, 599.8, 37.9, 31.0) + 0.362 * lobe(l, 442.0, 16.0, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437.0, 11.8, 36.0) + 0.681 * lobe(l, 459.0, 26.0, 13.8),
]);
const linear = T => { // linear sRGB of white light through a filter passing T at each wavelength
  let X = 0, Y = 0, Z = 0; NM.forEach((_, i) => { X += T[i] * CMF[i][0]; Y += T[i] * CMF[i][1]; Z += T[i] * CMF[i][2]; });
  return [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
};
const WHITE = linear(NM.map(() => 1));
const SPECTRA = Object.fromEntries(Object.entries(PIGMENTS).map(([k, { mix }]) => [k, NM.map(l => mix.reduce((s, [b, w]) => s + w * BANDS[b].reduce((t, [m, sd, h]) => t + h * lobe(l, m, sd, sd), 0), 0))]));
const gamma = v => { v = clamp(v); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)); };
// A colour past what a screen can show (light through chlorophyll is greener than sRGB's green) is moved towards the grey of the same
// brightness until it fits, rather than having the channel that went negative cut off, which would push it further from grey
const hexOf = T => {
  let c = linear(T).map((v, i) => v / WHITE[i]); const Y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], lo = Math.min(...c);
  if (lo < 0) c = c.map(v => Y + (v - Y) * Y / (Y - lo));
  return '#' + c.map(v => gamma(v).toString(16).padStart(2, '0')).join('');
};
const through = A => A.map(a => 10 ** -a);
const dim = T => T.reduce((s, t) => s + (1 - t), 0) / T.length; // the share of white light taken out

// How much light each pigment catches in full sun, as a share of what the oxygenic photosystem needs at its rate: a complex's rate,
// counting only as much of its need as full sun could meet
const OXY = RX['co2+h2o>glc+o2'], FULL = OXY.E / OXY.norm;
export const catches = p => p.rate * Math.min(1, energyOf(p) / rxOf(p).norm / FULL);

// A pigment's own colour, as strong as it is in a cell well stocked with it: for drawing the antenna on its complex
const OWN = Object.fromEntries(Object.keys(PIGMENTS).map(k => [k, hexOf(through(fill(SPECTRA[k], 0.6)))]));
export const pigmentColor = k => OWN[k];

// Scales an absorbance spectrum until it takes out the share f of white light
function fill(A, f) {
  if (f <= 0) return A.map(() => 0);
  let lo = 0, hi = 1; while (dim(through(A.map(a => a * hi))) < f && hi < 1e3) hi *= 2;
  for (let n = 0; n < 30; n++) { const m = (lo + hi) / 2; if (dim(through(A.map(a => a * m))) < f) lo = m; else hi = m; }
  return A.map(a => a * hi);
}

// The colour light through a cell's body comes out, as a filter to multiply over it, or null if it has no pigment. The share of light
// it takes out goes as the light it catches over its area, so a cell crowded with antennae is deeply coloured and one with a single
// small photosystem only faintly tinged. DEPTH sets the scale: the phototroph start takes out about two fifths.
const DEPTH = 0.2, MOST = 0.85;
const memo = new WeakMap();
export function tintOf(g, area) {
  const k = g.items.map(it => it.p).filter(pigmentOf).map(p => p.seed + ':' + p.rate).join() + '/' + area.toFixed(3);
  const m = memo.get(g); if (m && m.k === k) return m.v;
  const per = {}; let all = 0;
  for (const it of g.items) { const q = pigmentOf(it.p); if (q) { const c = catches(it.p); per[q] = (per[q] || 0) + c; all += c; } }
  let v = null;
  if (all > 0) {
    const A = NM.map((_, i) => Object.entries(per).reduce((s, [q, c]) => s + c * SPECTRA[q][i], 0)); // absorbances add
    v = hexOf(through(fill(A, MOST * (1 - Math.exp(-DEPTH * all / area)))));
  }
  memo.set(g, { k, v }); return v;
}
