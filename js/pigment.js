// The pigments that catch light for a cell's light-driven complexes, and the colour they give it. A cell is tinted the way a filter
// is: each pigment's absorbance spectrum is added up, light passes through as 10^-absorbance, and what is left is turned into a colour
// through the eye's colour matching functions. Pigments mix subtractively, so a cell with two of them goes darker and duller, as a
// purple bacterium full of carotenoids goes brown.
import { clamp } from './util.js';
import { RX, CHEM } from './chem.js';
import { rxOf, energyOf, ironOf } from './parts.js';
import { CORE } from './biomes.js';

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
  haem: [[414, 13, 1], [521, 9, 0.08], [550, 6, 0.13]], // cytochromes, mostly reduced in a living cell: the Soret band and the alpha and beta bands
};
// What harvests light for each kind of light-driven complex, after the bacteria that do it that way: [band set, share]. core: the pigment
// held in the reaction centre itself. antenna: what pigment antennae serving it hold. Cyanobacteria keep chlorophyll in their reaction
// centres and phycocyanin in their phycobilisomes; green sulfur bacteria keep bacteriochlorophyll c in their chlorosomes; purple bacteria
// hold bacteriochlorophyll a and carotenoids in both, as LH1 round the reaction centre and LH2 beside it.
export const PIGMENTS = {
  oxygenic: { name: 'Chlorophyll a', ant: 'Phycocyanin, in a phycobilisome', core: [['chla', 1], ['bcar', 0.3]], antenna: [['pc', 1], ['chla', 0.12]] }, // blue-green
  purple: { name: 'Bacteriochlorophyll a and spirilloxanthin', ant: 'Bacteriochlorophyll a and spirilloxanthin, in LH2', core: [['bchla', 1], ['spx', 0.85]], antenna: [['bchla', 1], ['spx', 0.85]] },
  green: { name: 'Bacteriochlorophyll a', ant: 'Bacteriochlorophyll c and chlorobactene, in a chlorosome', core: [['bchla', 1]], antenna: [['bchlc', 1], ['cbx', 0.25]] },
  brown: { name: 'Bacteriochlorophyll a and spheroidene', ant: 'Bacteriochlorophyll a and spheroidene, in LH2', core: [['bchla', 1], ['sph', 0.8]], antenna: [['bchla', 1], ['sph', 0.8]] },
};
// Which a complex uses. Oxygenic photosystems are the ones that split water: the reaction uses up water and gives off oxygen, so some of
// its electrons, if not all, come from water through photosystem II and chlorophyll a, as a cyanobacterium may take some from sulfide as
// well. One that frees oxygen from nitrate, sulfate or rust without touching water is not splitting it. Those that take electrons from
// sulfide use bacteriochlorophyll a as purple sulfur bacteria do; from hydrogen, the chlorosomes of green sulfur bacteria; anything else,
// bacteriochlorophyll a as purple non-sulfur bacteria do, which live on many things
const has = (l, id) => l.some(([i]) => CHEM[i].id === id);
export const splitsWater = r => has(r.re, 'h2o') && has(r.pr, 'o2'); // re and pr count water; reL and prL leave it out
export const pigmentOf = p => {
  if (p.type !== 'enzyme' || p.source !== 'light' || energyOf(p) <= 0) return null;
  const r = rxOf(p);
  return splitsWater(r) ? 'oxygenic' : has(r.reL, 'h2s') ? 'purple' : has(r.reL, 'h2') ? 'green' : 'brown';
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
const spectrum = mix => NM.map(l => mix.reduce((s, [b, w]) => s + w * BANDS[b].reduce((t, [m, sd, h]) => t + h * lobe(l, m, sd, sd), 0), 0));
const SPECTRA = Object.fromEntries(Object.entries(PIGMENTS).map(([k, v]) => [k, { core: spectrum(v.core), antenna: spectrum(v.antenna) }]));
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

// How much pigment a cell holds, as what it catches in full sun, in the units of caught() in biomes.js: a unit catches what a unit of
// rate of the oxygenic photosystem uses. A reaction centre (p.rc) holds its own small core, CORE of what it could use; its antennae are
// parts of their own. A complex paid with light from older rules carries its antenna with it, and holds what it can use.
const OXY = RX['co2+h2o>glc+o2'], FULL = OXY.E / OXY.norm;
const uses = p => p.rate * energyOf(p) / rxOf(p).norm / FULL;

// Light through an absorbance spectrum A, as a colour
const OWN = {};
export const pigmentColor = (k, part = 'core') => k && (OWN[k + part] || (OWN[k + part] = hexOf(through(fill(SPECTRA[k][part], 0.6))))); // as in a cell stocked with it

// Scales an absorbance spectrum until it takes out the share f of white light
function fill(A, f) {
  if (f <= 0) return A.map(() => 0);
  let lo = 0, hi = 1; while (dim(through(A.map(a => a * hi))) < f && hi < 1e3) hi *= 2;
  for (let n = 0; n < 30; n++) { const m = (lo + hi) / 2; if (dim(through(A.map(a => a * m))) < f) lo = m; else hi = m; }
  return A.map(a => a * hi);
}

// What a cell's antennae hold: the antenna pigment of the reaction centres they serve, in the shares those can use. With no reaction
// centre to serve, phycobilisomes, the commonest
function served(items) {
  const w = {}; let all = 0;
  for (const p of items) { const k = pigmentOf(p); if (k) { const u = uses(p); w[k] = (w[k] || 0) + u; all += u; } }
  if (!all) return { oxygenic: 1 };
  for (const k in w) w[k] /= all; return w;
}
// The colour of a cell's antennae, as drawn
export function antennaColor(g) { const w = served(g.items.map(it => it.p)); return hexOf(through(fill(NM.map((_, i) => Object.entries(w).reduce((s, [k, f]) => s + f * SPECTRA[k].antenna[i], 0)), 0.6))); }

// The colour light through a cell's body comes out, as a filter to multiply over it, or null if nothing in it absorbs. Absorbances add.
// Light-harvesting pigment counts as how much of it the cell holds, and the share of white light it takes out goes as all of it over
// the body's area, so a cell crowded with antennae is deeply coloured and one with a single small reaction centre only faintly tinged.
// Cytochromes add their haem, in the iron of the complexes that move electrons (ironOf), which gives cells that breathe hard the pink to
// red-brown of a dense culture of Paracoccus. DEPTH and HAEM set the scales.
const DEPTH = 0.2, HAEM = 0.08, MOST = 0.85;
const HAEM_A = spectrum([['haem', 1]]);
const memo = new WeakMap();
export function tintOf(g, area) {
  const ps = g.items.map(it => it.p), k = ps.filter(p => pigmentOf(p) || p.type === 'antenna' || p.fe).map(p => p.seed + ':' + (p.rate || p.ant)).join() + '/' + area.toFixed(3);
  const m = memo.get(g); if (m && m.k === k) return m.v;
  const L = NM.map(() => 0); let all = 0;
  const hold = (S, n) => { all += n; for (let i = 0; i < L.length; i++) L[i] += n * S[i]; };
  for (const p of ps) {
    const q = pigmentOf(p); if (!q) continue;
    if (p.rc) hold(SPECTRA[q].core, CORE * p.rate);
    else { const u = uses(p); hold(SPECTRA[q].core, CORE * u); hold(SPECTRA[q].antenna, (1 - CORE) * u); }
  }
  const ants = ps.filter(p => p.type === 'antenna');
  if (ants.length) { const w = served(ps), n = ants.reduce((s, p) => s + p.ant, 0); for (const q in w) hold(SPECTRA[q].antenna, n * w[q]); }
  const fe = ps.reduce((s, p) => s + ironOf(p), 0), part = (A, n, d) => fill(A, n > 0 ? MOST * (1 - Math.exp(-d * n / area)) : 0);
  const A = part(L, all, DEPTH), H = part(HAEM_A, fe, HAEM);
  const v = all > 0 || fe > 0 ? hexOf(through(A.map((a, i) => a + H[i]))) : null;
  memo.set(g, { k, v }); return v;
}

// Rust a cell holds (its store of Fe(OH)3, as ferrihydrite, which is also what bacterioferritin keeps iron as). It changes as the cell
// works, so it is laid over each cell as it is drawn rather than baked into its species' sprite. Ferrihydrite absorbs most in the
// violet and less and less towards the red, with a band at 485 nm, which leaves it orange-brown. n: how much it holds, area: um2.
const RUST_A = NM.map(l => Math.exp(-(l - 380) / 85) + 0.45 * lobe(l, 485, 32, 32));
const RUST = 0.25, rusts = new Map();
export function rustTint(n, area) {
  const f = Math.round(50 * MOST * (1 - Math.exp(-RUST * n / area))) / 50; if (f <= 0) return null; // in steps of 2%, to keep few
  let v = rusts.get(f); if (!v) rusts.set(f, v = hexOf(through(fill(RUST_A, f)))); return v;
}
// Sulfur globules, which scatter light and so cloud a cell white rather than colouring it. The game has no elemental sulfur, so they go by
// the sulfate a cell holds beyond what its water gives it: what it has made itself, faster than it can let out, which only a cell busy
// oxidising sulfide does, as Beggiatoa and the purple sulfur bacteria fill with sulfur on the way to sulfate. n: that excess, area: um2.
// Returns how much of the light it scatters, to blend the cell towards white by.
const MILK = 3, MILKIEST = 0.75;
export const sulfurMilk = (n, area) => (n > 0 ? MILKIEST * (1 - Math.exp(-MILK * n / area)) : 0);
export const SULFUR = '#f7f6ef';
// Cytoplasm itself: near colourless, the grey of protein seen through water. Pigment (tintOf) is all that colours a cell.
export const CYTO = '#e6e4dc';
// The colour of a cell's inside, cytoplasm seen through its pigment: for what spills out when it bursts. sh: its shape (cell.js)
export function bodyColor(g, sh) {
  const t = tintOf(g, Math.PI * sh.r ** 2 + 2 * sh.r * sh.l); if (!t) return CYTO;
  const h = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16) / 255);
  return '#' + h(CYTO).map((v, i) => Math.round(255 * v * h(t)[i]).toString(16).padStart(2, '0')).join('');
}
