// The metabolism readout: one row per reaction, how hard it runs and what holds it back, then where the ATP goes.
import { clamp } from './util.js';
import { CHEM } from './chem.js';
import { drawBlob } from './draw.js';

// Everyday words for the compounds whose formulas are hard to recognise
const WORD = { glc: 'glucose', aa: 'amino\u00a0acid', ace: 'acetate', no3: 'nitrate', so4: 'sulfate', h2s: 'sulfide' };
const word = (i, n) => { const c = CHEM[i], w = WORD[c.id] || c.short; return c.id === 'aa' && n > 1 ? w + 's' : w; };
const plain = i => (CHEM[i].id === 'co2' ? CHEM[i].short : WORD[CHEM[i].id] ? word(i, 2).replace('\u00a0', ' ') : CHEM[i].name.toLowerCase());

export function equation(rx, source, brief = false) {
  const side = l => l.filter(x => !brief || l.length === 1 || CHEM[x[0]].id !== 'h2o').map(([i, n]) => `${n > 1 && !brief ? n + '\u00a0' : ''}<b ${WORD[CHEM[i].id] ? '' : `title="${CHEM[i].name}" `}style="color:${CHEM[i].col}">${word(i, n)}</b>`);
  return side(rx.re).concat(source && !brief ? source : []).join(' + ') + ' <span>→ ' + side(rx.pr).join(' + ') + '</span>';
}

// Enzymes doing the same thing share a row. Energy comes first, then building; the order holds while you swim.
export function processes(ph) {
  const by = new Map();
  ph.enz.forEach((e, j) => {
    const k = e.rx.key + (e.p.source || ''); let g = by.get(k);
    if (!g) by.set(k, g = { rx: e.rx, p: e.p, source: e.rx.E > 0 ? e.p.source : '', enz: [], items: new Set(), rate: 0 });
    g.enz.push(j); g.items.add(e.i); g.rate += e.rate;
  });
  return [...by.values()].sort((a, b) => b.rx.atp * b.rate / b.rx.norm - a.rx.atp * a.rate / a.rx.norm);
}

const blobs = new Map(); // drawn once each: the editor rebuilds its list often
const blob = p => { let b = blobs.get(p.seed); if (!b) { if (blobs.size > 200) blobs.clear(); drawBlob(b = document.createElement('canvas'), p, 60); blobs.set(p.seed, b); } return b; };

// Rows as buttons in el; fields of each row are kept on its process as g.el
export function listInto(el, procs, tip) {
  el.innerHTML = procs.map((g, k) => `<button data-k="${k}" aria-pressed="false" title="${tip(g)}"><canvas></canvas><u>${g.p.name}</u><em></em><q>${equation(g.rx, g.source)}</q><q class="brief">${equation(g.rx, g.source, true)}</q><s>${g.enz.length > 1 ? '×' + g.enz.length : ''}</s><span class="st"><i><b></b></i><small></small></span></button>`).join('');
  procs.forEach((g, k) => { const b = el.children[k]; g.el = { b, em: b.querySelector('em'), bar: b.querySelector('i b'), say: b.querySelector('small') }; b.firstChild.width = b.firstChild.height = 60; b.firstChild.getContext('2d').drawImage(blob(g.p), 0, 0); });
}

function because(k, g, ph, at) {
  if (k === 'push') return g.source === 'heat' ? 'Needs hotter water' : 'Too dark';
  if (k === 'atp') return 'Enough ATP for now';
  if (k[0] === '+') return `Enough ${plain(+k.slice(1))}`;
  if (k[0] === '-') return `Short of ${plain(+k.slice(1))}`;
  let t = 0, a = 0; for (const j of g.enz) { const { p } = ph.enz[j]; t += (at.T - p.T) / p.Tw; a += (at.pH - p.pH) / p.pHw; }
  return Math.abs(t) > Math.abs(a) ? (t > 0 ? 'Too hot' : 'Too cold') : a > 0 ? 'Too alkaline' : 'Too acidic';
}

// What one row should say now. at: the T and pH around the cell.
export function reading(c, g, at) {
  const run = c.run, ph = c.sp.ph, s = {}; if (!run || run.ph !== ph || !run.enz[g.enz[0]]) return { f: 0, made: 0, text: '', mood: '' };
  let made = 0; for (const j of g.enz) { const r = run.enz[j], w = ph.enz[j].rate / g.rate; made += r.made; for (const k in r) if (k !== 'made') s[k] = (s[k] || 0) + r[k] * w; }
  const f = clamp(s.f); delete s.f;
  g.good = f > (g.good ? 0.5 : 0.58); // both this and the reason stick a little, so neither flickers
  if (g.good) { g.why = null; return { f, made, text: 'Running well', mood: 'good' }; }
  const low = Object.keys(s).reduce((a, b) => (s[b] < s[a] ? b : a));
  if (!(g.why in s) || s[g.why] > s[low] + 0.07) g.why = low;
  const rest = g.why === 'atp' || g.why[0] === '+';
  return { f, made, text: because(g.why, g, ph, at), mood: rest ? 'rest' : f < 0.12 ? 'poor' : 'slow' };
}

// ATP per second, in and out
export function ledger(c) {
  const r = c.run; if (!r) return { made: 0, keep: 0, swim: 0, copy: 0, net: 0 };
  const made = r.enz.reduce((s, e) => s + e.made, 0);
  return { made, keep: -r.keep, swim: -r.swim, copy: -r.copy, net: made - r.keep - r.swim - r.copy };
}
export const signed = v => { const t = Math.abs(v).toFixed(Math.abs(v) < 9.95 ? 1 : 0); return +t ? (v > 0 ? '+' : '−') + t : '0'; };
