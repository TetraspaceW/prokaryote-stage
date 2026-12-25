// The evolution editor: place complexes on the cell, open tiles on the web, look over the map and pick where to live.
import { TAU, clamp } from './util.js';
import { CHEM } from './chem.js';
import { REGION, richIn, shifted, sunlit } from './biomes.js';
import { TYPES, CATS, WALLS, WALL_MAX, WALL_MIN, BARE, isBare, wallOf, AGENTS, facts, formula, rxOf, placeCost, socketName } from './parts.js';
import { infects } from './virus.js';
import { unlockCost, openNeighbours, neighbours, DIRS, kid } from './web.js';
import { shape, pack, rim, rimNearest, radiusOf, widthOf, express, complexity, plasmidRoom, SUPPLY, SPARE_MAX, forecast, swimSpeed, fit, drive, driven, works, suited, pigmented } from './cell.js';
import { drawIcon, drawRimPart, drawInner, drawBody, shade, wallW, filament } from './draw.js';
import { processes, listInto, signed } from './metabolism.js';
import { WALL_OPENS, WALL_SWITCH, REMOVE_COST } from './game.js';
import { paintMap } from './scene.js';
import { sound } from './sound.js';

const $ = id => document.getElementById(id);
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isRim = p => TYPES[p.type].cat !== 'internal';
export const iconInto = (cv, p, px = 104) => { cv.width = cv.height = px; drawIcon(cv.getContext('2d'), p, px); };
const mbp = v => (v * 0.055).toFixed(2) + ' Mbp';
export const keyFact = (p, html = false) => p.type === 'enzyme' ? formula(rxOf(p), html) : p.type === 'secretion' ? AGENTS[p.agent].noun[0].toUpperCase() + AGENTS[p.agent].noun.slice(1) + ', potency ×' + p.power.toFixed(2) : facts(p, html)[0].join(' ') + (p.type === 'attachment' ? ', ' + facts(p)[1].join(' ').toLowerCase() : '');

export function portrait(cv, g, hue, w, h) {
  const d = Math.min(2, devicePixelRatio || 1); cv.width = w * d; cv.height = h * d; const c = cv.getContext('2d'), sh = shape(g), tails = g.items.some(i => i.p.type === 'movement');
  const k = Math.min(cv.width / (sh.l + 2 * sh.r + (tails ? 2.6 : 1.1)), cv.height / (2 * sh.r + 0.85)); c.translate(cv.width / 2 + (tails ? 0.7 * k : 0), cv.height / 2); c.scale(k, k);
  const q = pack(g, sh); q.rim.filter(a => a.it.p.type === 'movement').forEach((a, i) => { const n = rim(sh, a.s, 0.12); filament(c, a.it.p, n.nx, n.ny, 0.55, n.x, n.y, i, -1, n.y * 0.25, 0.9); }); drawBody(c, g, hue, 0, { px: 1 / k });
}

export class Editor {
  constructor(app) {
    this.app = app; this.tab = 'cell'; this.sel = null; this.pick = -1; this.hover = null; this.tile = null; this.cam = { x: 0, y: 0, s: 46 }; this.icons = new Map(); this.stageEl = $('stage'); this.webEl = $('web');
    for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => { sound.play('tick'); this.show(b.dataset.tab); };
    $('bUndo').onclick = () => this.history(-1); $('bRedo').onclick = () => this.history(1); $('bRelease').onclick = () => app.release();
    const st = this.stageEl;
    st.addEventListener('pointerdown', e => this.down(e)); st.addEventListener('pointermove', e => this.move(e)); st.addEventListener('pointerup', e => this.up(e)); st.addEventListener('pointercancel', () => { this.drag = null; });
    st.addEventListener('pointerleave', () => { this.hover = null; if (!this.drag) this.ghost = null; });
    st.addEventListener('contextmenu', e => { e.preventDefault(); this.sel = null; this.ghost = null; this.panel(); });
    st.addEventListener('wheel', e => { e.preventDefault(); this.wheel(e); }, { passive: false });
    $('panel').addEventListener('toggle', e => { if (e.target.id === 'edDoing') this.shut = !e.target.open; }, true); this.webEl.addEventListener('keydown', e => this.webKey(e)); $('panel').addEventListener('click', e => this.click(e));
    new ResizeObserver(() => { if (app.mode === 'editor') { this.app.frameCell(); this.drawWeb(); this.drawMap(); } }).observe(st);
  }
  get m() { return this.app.m; }
  open() { const p = this.m.world.player; this.plan = null; this.m.visit(); const land = this.m.world.land, s = land.regionAt(p.x, p.y), been = [...this.m.been].map(k => land.site(...k.split(',').map(Number))); this.map = { cx: (s.i + 0.5) * REGION, cy: (s.j + 0.5) * REGION, span: 0, known: [...new Set([s, ...land.around(s), ...been])], been }; this.mapDue = false; this.home = null; this.base = null; this.sel = null; this.proc = null; this.pick = -1; this.sig = null; $('editor').hidden = false; this.tile = null; this.touch(); this.show('cell'); }
  close() { $('editor').hidden = true; }
  history(d) { if (d < 0 ? this.m.undo() : this.m.redo()) { sound.play('remove'); this.pick = -1; this.touch(); this.show(this.tab); } else sound.play('no'); }
  show(t) {
    this.tab = t; for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === t);
    this.webEl.hidden = t !== 'web'; $('bigmap').hidden = t !== 'map'; $('stats').hidden = t !== 'cell'; this.ghost = null;
    if (t === 'web') { this.fitWeb(); this.drawWeb(); } this.drawMap();
    this.panel(); $('panel').scrollTop = 0; this.tip();
  }
  // The draft changed: refresh the drawn cell, numbers and buttons
  touch() {
    const m = this.m; this.sp = { id: 'draft', g: m.g, hue: m.sp.hue, ph: express(m.g) };
    if ($('mpN').textContent !== String(m.mp)) $('mpN').textContent = m.mp; $('bUndo').disabled = !m.undoStack.length; $('bRedo').disabled = !m.redoStack.length; this.app.frameCell(); this.stats(); this.app.later();
  }
  // The water the draft is judged in: where the cell is, or a region picked on the map
  water() {
    const m = this.m, w = m.world, p = w.player;
    if (!this.home) { const at = w.around(p.x, p.y); this.home = { at, b: forecast(m.sp.g, at) }; } // the world stands still while the editor is open
    if (!this.base) { const s = this.plan; if (s) { const at = w.expect(s.x, s.y); this.base = { at, b: forecast(m.sp.g, at) }; } else this.base = this.home; this.fsig = null; }
    return this.base;
  }
  get there() { return this.plan ? 'in ' + this.plan.b.name.toLowerCase() : ''; }
  works(p) { return works(p, this.water().at, this.sp.ph); } // a reaction centre shares the draft cell's pigment
  // A reaction centre could do better with more pigment: how well, with pigment enough for full sun (pigmented). null for other complexes
  better(p) { return p.rc && driven(p) ? Math.max(this.works(p), pigmented(p, this.water().at)) : null; }
  lacks(p) { // when the light is what holds it back most: for want of pigment, or of sun
    const { at } = this.water(), d = driven(p) ? drive(p, at.light, this.sp.ph, at) : 1, b = this.better(p);
    return d < 0.6 && d < fit(p, at.T, at.pH) ? (b !== null && b > this.works(p) + 0.05 ? ', short of pigment' : ', too dark') : '';
  }
  choose(s) { this.plan = s && s !== this.m.world.land.regionAt(this.m.world.player.x, this.m.world.player.y) ? s : null; this.base = null; this.touch(); this.panel(); this.drawMap(); }
  stats() {
    const m = this.m;
    const { at, b } = this.water(), sig = m.g.wall.type + m.g.wall.nm + '/' + (m.g.extra || 0) + '/' + m.g.items.map(i => i.p.id || i.p.seed); if (sig !== this.fsig) { this.fsig = sig; this.cast = forecast(m.g, at); } // moving things about changes none of it
    const a = this.cast, A = this.sp.ph, B = b.ph, T = t => (t > 600 ? 'over 10 min' : t > 99 ? (t / 60).toFixed(1) + ' min' : Math.round(t) + ' s');
    const rows = [['Swim speed', swimSpeed(A, at), swimSpeed(B, at), v => v.toFixed(1) + ' µm/s', 1], ['Energy ' + (esc(this.there) || 'here'), a.atp, b.atp, v => (v > 0 ? '+' : '') + v.toFixed(1) + ' ATP/s', 1], ['Time to copy' + (this.plan ? ' there' : ''), a.t, b.t, T, -1], ['Membrane', A.hpMax, B.hpMax, v => Math.round(v), 1], ['Storage each', A.cap, B.cap, v => Math.round(v), 1], ['Genome', A.genome, B.genome, v => mbp(v), 0]];
    const html = rows.map(([n, x, y, f, dir]) => { const d = x - y, big = Math.abs(d) > Math.abs(y) * 0.015 + 0.02; return `<div>${n}<b>${f(x)}</b>${big ? `<small class="${dir * d > 0 ? 'good' : dir * d < 0 ? 'poor' : ''}">was ${f(y)}</small>` : ''}</div>`; }).join(''); if (html !== this.shown) $('stats').innerHTML = this.shown = html;
  }
  tip(t) {
    const m = this.m, part = this.sel && this.sel.type;
    $('stagetip').textContent = t !== undefined ? t : this.tab === 'cell' ? (this.sel ? (isRim(this.sel) ? `Click the membrane to place it. ${part === 'movement' ? 'Flagella push best from the back (left).' : ''}` : 'Click inside the cell to place it.') : (m.gen === 1 && !m.spent ? 'You have mutation points. Mutation points can be spent on buying new complexes, or on researching new complexes in the complex web tab.' : ''))
      : this.tab === 'web' ? 'Open a tile next to one you own. Each extra open neighbour raises its price.' : '';
  }

  // ---------- panels
  partRow(p, on) { return `<button class="part" data-part="${esc(p.id)}" aria-pressed="${!!on}"><canvas data-icon="${esc(p.id)}"></canvas><div><b>${esc(p.name)}</b><span>${keyFact(p, true)}</span></div><em>${placeCost(p)}</em></button>`; }
  panel() {
    const m = this.m, P = $('panel'), top = P.scrollTop, doing = `<details id="edDoing" ${this.shut ? '' : 'open'}><summary>Metabolism</summary><div class="procs" id="edRows"></div></details>`, first = innerWidth > 860; let h = '';
    if (this.tab === 'cell') {
      const it = m.g.items[this.pick];
      if (it) { const fresh = m.placedNow.has(this.pick); h += this.head(it.p) + this.factsHtml(it.p) + `<button class="wide" data-act="remove">${fresh ? 'Take back (refunds ' + placeCost(it.p) + ')' : 'Remove (costs ' + REMOVE_COST + ')'}</button>`; }
      if (first) h += doing;
      const have = Object.keys(m.web.unlocked).map(k => m.web.tile(k).part).filter(p => p.type !== 'phago');
      for (const cat of Object.keys(CATS)) {
        const l = have.filter(p => TYPES[p.type].cat === cat);
        h += `<h3>${CATS[cat]}</h3>` + (l.length ? `<div class="parts">${l.map(p => this.partRow(p, this.sel === p)).join('')}</div>` : `<p class="note">None unlocked yet. Look on the complex web.</p>`);
      }
      if (!first) h += doing;
      const w = m.g.wall, left = WALL_OPENS - m.unlockedCount, kinds = [['bare', BARE], ...Object.entries(WALLS)];
      h += `<h3>Cell wall</h3>${isBare(w) ? '' : `<div class="stepper"><button data-act="thin" aria-label="Thinner wall">−</button><b>${w.nm} nm</b><button data-act="thick" aria-label="Thicker wall">+</button></div><p class="note" style="margin-top:8px">1 point per 2 nm. Thicker survives more, but feeds slower and costs more to copy.</p>`}<div class="walls">${kinds.map(([k, q]) => `<button data-wall="${k}" aria-pressed="${w.type === k}" ${w.type !== k && !m.canWall(k) ? 'disabled' : ''}><b>${q.name}${w.type === k ? '' : ` (${WALL_SWITCH} points)`}</b><span>${q.note}</span></button>`).join('')}</div>${m.wallOpen ? '' : `<p class="note" style="margin-top:8px">Unlock ${left} more ${left === 1 ? 'tile' : 'tiles'} to specialize the wall.</p>`}`;
      const ph = this.sp.ph, cx = complexity(m.g), pr = plasmidRoom(m.g), sp = (m.g.extra || 0) * 25, n = v => (v < 9.95 ? v.toFixed(1) : Math.round(v));
      h += `<h3>Nucleoid</h3><dl class="facts"><dt>Genome</dt><dd>${mbp(ph.genome)}</dd><dt>On plasmids</dt><dd>${mbp(Math.min(pr, cx))}</dd><dt>Copies</dt><dd>${n(ph.need)} to supply the cell${sp ? `, ${n(ph.copies - ph.need)} spare` : ''}</dd><dt>All its DNA</dt><dd>${mbp(ph.dna)}</dd></dl><div class="stepper"><button data-act="dnaless" aria-label="Fewer spare genome copies">−</button><b>${sp ? sp + '% spare' : 'No spare copies'}</b><button data-act="dnamore" aria-label="More spare genome copies">+</button></div><p class="note" style="margin-top:8px">Each kind of complex puts its genes in the genome once, however many of it you make. A cell needs a copy for every ${SUPPLY} µm³. Each copy is a nucleoid that takes room, and all are built again at every division, so variety costs most in a big cell. Spare copies speed up every enzyme; 4 points a step.</p>`;
    } else if (this.tab === 'web') h = this.tilePanel(); else h = this.mapPanel();
    P.innerHTML = h; if (this.tab === 'cell') this.reactions(); P.scrollTop = top; this.paintIcons(P);
  }
  // What the draft cell would do in the water it is judged in
  reactions() {
    const { made } = this.cast, el = $('edRows'), l = processes(this.sp.ph); this.procs = l;
    if (!l.length) { el.innerHTML = '<p class="note">No enzymes, so the cell makes no ATP.</p>'; return; }
    listInto(el, l, () => 'Point these out on the cell'); el.insertAdjacentHTML('beforeend', '<p class="note">ATP per second each could make in this water, with food around.</p>');
    for (const g of l) { g.el.em.textContent = signed(g.enz.reduce((s, j) => s + made[j], 0)); g.el.b.setAttribute('aria-pressed', this.proc === g.rx.key + g.source); }
  }
  marked() { const g = this.tab === 'cell' && this.proc && this.procs && this.procs.find(g => this.proc === g.rx.key + g.source); return g ? g.items : null; }
  paintIcons(root) {
    for (const cv of root.querySelectorAll('canvas[data-icon]')) { const t = this.m.web.tile(cv.dataset.icon); if (t) iconInto(cv, t.part, cv.clientWidth > 60 ? 168 : 104); }
    for (const cv of root.querySelectorAll('canvas[data-sp]')) { const s = this.m.world.species.find(x => x.id == cv.dataset.sp); if (s) portrait(cv, s.g, s.hue, 76, 52); }
  }
  head(p) { return `<div class="tilehead"><canvas data-icon="${esc(p.id)}"></canvas><div><h2>${esc(p.name)}</h2><span class="tag">${p.type === 'phago' ? 'The end of this stage' : TYPES[p.type].name}</span></div></div>`; }
  factsHtml(p) {
    let h = ''; if (p.type === 'enzyme') { const r = rxOf(p); h += `<div class="rx">${formula(r, true)}</div><p class="note">${r.who ? 'Seen in ' + (r.who.startsWith('nearly') ? r.who : `<i>${esc(r.who)}</i>`) + '.' : 'Balanced and possible, but not known from any living cell.'}${p.source ? ` Driven by ${p.source}${p.source === 'heat' ? ', from about 45 °C up' : ''}.` : ''}</p>`; }
    if (p.type === 'secretion') h += `<p class="note">${AGENTS[p.agent].does}</p>`;
    if (p.type === 'attachment') h += `<p class="note">${p.kind === 'pilus' ? 'Long reach. Grab rocks to hold against the current, or another species to receive its plasmid.' : 'Short bristles with a firm grip on rocks and neighbours.'}</p>`;
    if (p.type === 'micro') h += `<p class="note">A protein shell that keeps this resource from leaking away.</p>`;
    if (p.type === 'antenna') h += `<p class="note">Pigment held in proteins, catching light for the cell's reaction centres. What every antenna catches is pooled and shared among them, and none runs faster than it can. One can light about two reaction centres its size.</p>`;
    if (p.type === 'plasmid') h += `<p class="note">A small ring of DNA, copied along with the nucleoid. The genes it carries still have to be in every copy, so it saves no DNA, but it speeds up evolution. Each further plasmid adds a little less.</p>`;
    const f = this.works(p), b = this.better(p);
    return h + `<dl class="facts">${facts(p, true).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}<dt>${this.plan ? 'I' + esc(this.there).slice(1) : 'In this water'}</dt><dd class="${f > 0.6 ? 'good' : f < 0.3 ? 'poor' : ''}">works at ${Math.round(f * 100)}%${this.lacks(p)}${b !== null && Math.round(b * 100) > Math.round(f * 100) ? ` (${Math.round(b * 100)}% with enough pigment)` : ''}</dd></dl>`;
  }
  tilePanel() {
    const m = this.m, id = this.tile || (this.tile = Object.keys(m.web.unlocked)[0]), unknown = `<h2>Unknown complex</h2><p class="note">Too far from anything your lineage can make.</p>`; if (m.web.endless && this.sight(id) > 2) return unknown;
    const t = m.web.tile(id), p = t.part, open = m.web.unlocked[id], n = openNeighbours(m.web, id), c = unlockCost(m.web, id);
    if (p.type === 'phago') return this.head(p) + `<p>A soft wall and an inner skeleton, so the membrane can fold around another cell and swallow it whole. Unlocking this ends the prokaryotic stage.</p>` + (open ? '<p class="good">Unlocked.</p>' : n ? `<button class="go wide" data-act="unlock" ${c > m.mp ? 'disabled' : ''}>Unlock for ${c}</button>${c > m.mp ? `<p class="note" style="margin-top:8px">You have ${m.mp}. Points carry over between generations.</p>` : ''}` : '<p class="note">Open a path of tiles to reach it.</p>');
    if (!open && this.sight(id) > 1) return this.sight(id) > 2 ? unknown : `<h2>${TYPES[p.type].name}</h2><p class="note">Something of this kind lies here. Open a tile beside it to learn more.</p>`;
    let h = this.head(p) + this.factsHtml(p);
    if (open) h += `<button class="go wide" data-act="use">Place on the cell (${placeCost(p)} each)</button>`;
    else h += `<button class="go wide" data-act="unlock" ${c > m.mp ? 'disabled' : ''}>Unlock for ${c}</button><p class="note" style="margin-top:8px">${c > m.mp ? `You have ${m.mp}. Points carry over between generations. ` : ''}${n > 1 ? `${n} open neighbours raise the price.` : 'One open neighbour, so this is the lowest price it will have.'} Placing it costs ${placeCost(p)} more.</p>`;
    return h;
  }
  // The picked region, or the one the cell is in: what it is like and how the draft would do there
  placeHtml() {
    const m = this.m, w = m.world, p = w.player, s = this.plan || w.land.regionAt(p.x, p.y), { at } = this.water(), a = this.cast, f = suited(this.sp.ph, at), now = w.land.now(s.b), rich = richIn(now), { less, more } = shifted(w.land.from[s.b.id], now.c), names = l => l.map(i => CHEM[i].name.toLowerCase()).join(', '), good = (v, lo, hi) => (v > hi ? 'good' : v < lo ? 'poor' : '');
    let far = ''; if (this.plan) { // to where the region begins, going straight
      const L = Math.hypot(s.x - p.x, s.y - p.y); let d = 0; while (d < L && w.land.regionAt(p.x + (s.x - p.x) * d / L, p.y + (s.y - p.y) * d / L) !== s) d += REGION / 60;
      const g = Math.ceil(d / (swimSpeed(m.sp.ph, this.home.at) * this.home.b.t)); far = `<dt>Distance</dt><dd>${(d / 1000).toFixed(1)} mm${this.home.b.t < 600 ? `, at least ${g} ${g === 1 ? 'generation' : 'generations'}` : ''}</dd>`;
    }
    return `<h2>${esc(s.b.name)}</h2><dl class="facts"><dt>Heat</dt><dd>${Math.round(at.T)} °C</dd><dt>pH</dt><dd>${at.pH.toFixed(1)}</dd><dt>Light</dt><dd>${Math.round(sunlit(at.light) * 100)}%</dd>${rich.length ? `<dt>Rich in</dt><dd>${names(rich)}</dd>` : ''}${less.length ? `<dt>Used up</dt><dd>${names(less)}</dd>` : ''}${more.length ? `<dt>Building up</dt><dd>${names(more)}</dd>` : ''}${far}</dl><h3>Your cell ${this.plan ? 'there' : 'here'}</h3><dl class="facts"><dt>Complexes</dt><dd class="${good(f, 0.3, 0.6)}">work at ${Math.round(f * 100)}%</dd><dt>Energy</dt><dd class="${good(a.atp, 0, 0)}">${signed(a.atp)} ATP/s</dd><dt>Time to copy</dt><dd>${a.t > 1e8 ? 'dies first' : a.t > 600 ? 'over 10 min' : Math.round(a.t) + ' s'}</dd></dl>${this.planetHtml()}${this.plan ? '<button class="wide" data-act="back">Back to where you are</button>' : ''}`;
  }
  // The whole planet: its age, warmth and air, and how far the ice reaches
  planetHtml() {
    const P = this.m.world.planet, c = P.climate, share = v => (v >= 0.01 ? `${(v * 100).toFixed(v >= 0.1 ? 0 : 1)}%` : v >= 1e-6 ? `${Math.round(v * 1e6)} ppm` : v >= 1e-9 ? `${Math.round(v * 1e9)} ppb` : 'next to none');
    const ice = c.ice > 0.97 ? 'everywhere' : c.edge >= 89 ? 'none' : `poles to ${Math.round(c.edge)}°`;
    return `<h3>The planet</h3><dl class="facts"><dt>When</dt><dd>${(c.ago(P.t) / 1000).toFixed(2)} billion years ago</dd><dt>Warmth</dt><dd>${Math.round(c.Tm - 273.15)} °C on average</dd><dt>CO₂</dt><dd>${share(c.p)} of the air</dd><dt>Methane</dt><dd>${share(c.m)}</dd>${c.n >= 1e-9 ? `<dt>Nitrous oxide</dt><dd>${share(c.n)}</dd>` : ''}<dt>Oxygen</dt><dd>${share(P.oxygen() * 0.21)}</dd><dt>Ice</dt><dd>${ice}</dd></dl>`;
  }
  mapPanel() {
    const m = this.m, n = m.world.census(), W = m.world, l = W.species.filter(s => !s.kin).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0));
    const eats = s => { const p = s.g.items.find(i => i.p.type === 'enzyme'); return p ? p.p.name : 'No enzymes'; };
    const row = s => { const sec = s.g.items.find(i => i.p.type === 'secretion' && i.p.agent !== 'slime'); return `<div class="sp"><canvas data-sp="${s.id}"></canvas><div><b>${esc(s.name)}</b><br>${n[s.id] || 0} cells${s.kin ? ', you among them' : `, ${W.zone(s.home.x, s.home.y).toLowerCase()}`}<br>${esc(eats(s))}. ${isBare(s.g.wall) ? BARE.name : `${wallOf(s.g.wall).name} wall, ${s.g.wall.nm} nm`}.${sec ? ` <span class="poor">Secretes ${AGENTS[sec.p.agent].name.toLowerCase()}.</span>` : ''}</div></div>`; };
    const at = W.player ? W.land.regionAt(W.player.x, W.player.y).b.id : null, life = at && W.life.get(at), seen = new Map();
    for (const v of W.virions) seen.set(v.s, (seen.get(v.s) || 0) + 1); for (const c of W.cells) if (c.load) seen.set(c.load.s, (seen.get(c.load.s) || 0) + 1);
    const vir = life ? life.strains.filter(s => seen.get(s)).sort((a, b) => seen.get(b) - seen.get(a)).slice(0, 6) : [];
    const whose = s => { if (infects(s.p, m.g)) return 'your'; const o = life.list.find(q => infects(s.p, q.g)); return o ? `${esc(o.name)}'s` : 'a lost'; }; // each fits one lineage's version
    const viruses = vir.length ? `<h3>Viruses here</h3><ul class="news">${vir.map(s => `<li>${seen.get(s)} that fit ${whose(s)} ${esc(socketName(s.p.on).toLowerCase())}${infects(s.p, m.g) ? ' <span class="poor">They can get into your cell.</span>' : ''}</li>`).join('')}</ul>` : '';
    return `${this.placeHtml()}${viruses}<h3>While you divided</h3><ul class="news">${(m.news || []).slice(0, 8).map(x => `<li>${x.sp ? `<i>${esc(x.sp)}</i> ` : ''}${esc(x.text)}.</li>`).join('') || '<li>Nobody changed much.</li>'}</ul><h3>Living here</h3>${row(m.sp)}${l.map(row).join('')}`;
  }
  click(e) {
    const m = this.m, b = e.target.closest('button'); if (!b || b.disabled) return; const a = b.dataset.act;
    if (b.dataset.k) { const g = this.procs[b.dataset.k], k = g.rx.key + g.source; this.proc = this.proc === k ? null : k; sound.play('tick'); this.reactions(); $('edRows').children[b.dataset.k].focus({ preventScroll: true }); return; }
    if (b.dataset.part) { const p = m.web.tile(b.dataset.part).part; this.sel = this.sel === p ? null : p; this.pick = -1; sound.play('tick'); this.panel(); this.tip(); return; }
    if (b.dataset.wall) { sound.play(m.setWallType(b.dataset.wall) ? 'unlock' : 'no'); this.touch(); this.panel(); return; }
    if (a === 'back') this.choose(null);
    if (a === 'remove') this.removePick();
    if (a === 'thin' || a === 'thick') this.wall(a === 'thin' ? -2 : 2);
    if (a === 'dnaless' || a === 'dnamore') this.dna(a === 'dnaless' ? -1 : 1);
    if (a === 'unlock') this.unlock(this.tile);
    if (a === 'use') { const p = m.web.tile(this.tile).part; this.show('cell'); this.sel = p; this.panel(); this.tip(); }
  }
  removePick() { if (this.pick < 0) return; sound.play(this.m.remove(this.pick) ? 'remove' : 'no'); this.pick = -1; this.touch(); this.panel(); }
  burst(k) { const t = performance.now(); if (this.bk !== k || t - this.bt > 700) this.m.mark(); this.bk = k; this.bt = t; } // one undo step per run of clicks
  wall(d) { const m = this.m, nm = clamp(m.g.wall.nm + d, WALL_MIN, WALL_MAX); if (isBare(m.g.wall) || nm === m.g.wall.nm || m.mp < 1) return sound.play('no'); this.burst('wall'); if (m.setWall(nm)) sound.play('tick'); this.touch(); this.soon(); }
  dna(d) { const m = this.m, v = clamp((m.g.extra || 0) + d, 0, SPARE_MAX); if (v === (m.g.extra || 0) || m.mp < 4) return sound.play('no'); this.burst('dna'); if (m.setExtra(v)) sound.play('tick'); this.touch(); this.soon(); }
  soon() { clearTimeout(this.pt); this.pt = setTimeout(() => this.app.mode === 'editor' && this.panel(), 60); }
  unlock(id) {
    const m = this.m, won = m.won; if (!m.unlock(id)) return sound.play('no');
    sound.play('unlock'); this.touch(); this.panel(); this.drawWeb(); if (m.won && !won) this.app.victory();
  }

  // ---------- the cell on the stage
  local(e) { const v = this.app.view, d = this.app.dpr; return [(e.clientX * d - v.cx) / v.ppu, (e.clientY * d - v.cy) / v.ppu]; }
  layout() { if (this.lay && this.lay.sp === this.sp) return this.lay; const sh = shape(this.m.g); return this.lay = { sp: this.sp, sh, k: pack(this.m.g, sh), ww: wallW(this.m.g.wall.nm) }; } // touch() makes a new sp for every change
  hit(x, y) {
    const { sh, k, ww } = this.layout(); let best = -1, bd = 1e9;
    for (const a of k.rim) { const p = a.it.p, q = rim(sh, a.s, p.type === 'enzyme' ? -0.03 : 0.1 + ww * 0.5), d = Math.hypot(q.x - x, q.y - y) - widthOf(p) / 2; if (d < 0.09 && d < bd) { bd = d; best = a.i; } }
    for (const b of k.bodies) { const d = Math.hypot(b.x - x, b.y - y) - b.r; if (d < 0.02 && d < bd) { bd = d; best = b.i; } }
    const core = best < 0 && k.lobes.some(l => Math.hypot(l.x - x, l.y - y) < l.r);
    return { i: best, core };
  }
  spotAt(p, x, y) {
    const sh = shape(this.m.g); if (isRim(p)) return { s: rimNearest(sh, x, y) };
    const hx = clamp(x, -sh.l / 2, sh.l / 2), d = Math.hypot(x - hx, y), M = sh.r - radiusOf(p) - 0.1, f = d > M ? M / d : 1; return { x: (hx + (x - hx) * f) / (1 + sh.l / (2 * sh.r)), y: y * f };
  }
  down(e) {
    if (this.tab !== 'cell') { this.drag = { pan: 1, x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, far: 0 }; this.stageEl.setPointerCapture(e.pointerId); return; }
    if (e.button) return; const [x, y] = this.local(e), m = this.m;
    if (this.sel) {
      const sh = shape(m.g), out = Math.hypot(x - clamp(x, -sh.l / 2, sh.l / 2), y); if (out > sh.r + 1.3) { this.sel = null; this.ghost = null; this.panel(); this.tip(); return; }
      if (m.place(this.sel, this.spotAt(this.sel, x, y))) { sound.play('place'); this.touch(); if (placeCost(this.sel) > m.mp) { this.sel = null; this.ghost = null; } this.panel(); this.tip(); }
      else { sound.play('no'); this.tip(`Not enough points: this needs ${placeCost(this.sel)} and you have ${m.mp}.`); } return;
    }
    const h = this.hit(x, y); if (h.i !== this.pick) { this.pick = h.i; this.panel(); if (h.i >= 0) $('panel').scrollTop = 0; } if (h.i >= 0) { this.drag = { i: h.i, x, y, live: false }; this.stageEl.setPointerCapture(e.pointerId); sound.play('tick'); }
  }
  move(e) {
    if (this.tab !== 'cell') {
      const web = this.tab === 'web';
      if (this.drag && this.drag.pan) { const d = this.drag, dx = e.clientX - d.x, dy = e.clientY - d.y; d.far = Math.max(d.far, Math.hypot(dx, dy)); if (web && d.far > 5) { this.cam.x = d.cx - dx; this.cam.y = d.cy - dy; this.drawWeb(); } }
      else if (!web) this.stageEl.style.cursor = this.regionUnder(e) ? 'pointer' : 'default';
      else { const id = this.tileAt(e); if (id !== this.over) { this.over = id; this.stageEl.style.cursor = id ? 'pointer' : 'grab'; this.drawWeb(); } } return;
    }
    const [x, y] = this.local(e), m = this.m;
    if (this.drag) { const d = this.drag; if (!d.live && Math.hypot(x - d.x, y - d.y) < 0.05) return; if (!d.live) { m.mark(); d.live = true; } const it = m.g.items[d.i]; if (it) { this.moved = [it, x, y]; } return; }
    if (this.sel) { this.ghost = this.spotAt(this.sel, x, y); this.stageEl.style.cursor = 'copy'; return; }
    const h = this.hit(x, y); this.hover = h; this.stageEl.style.cursor = h.i >= 0 ? 'grab' : 'default';
    if (h.i >= 0) this.tip(m.g.items[h.i].p.name + ': ' + keyFact(m.g.items[h.i].p)); else if (h.core) this.tip('Nucleoid.'); else this.tip();
  }
  // Once a frame: a mouse can report many moves in that time
  tick() {
    if (this.moved) { const [it, x, y] = this.moved; this.moved = null; Object.assign(it, this.spotAt(it.p, x, y)); this.touch(); }
    if (this.webDue) { this.webDue = false; this.paintWeb(); }
    if (this.mapDue) { this.mapDue = false; this.paintMap(); }
  }
  drawWeb() { this.webDue = true; }
  drawMap() { this.mapDue = true; }
  up(e) { this.tick(); const d = this.drag; this.drag = null; if (!d) return; if (d.pan && d.far <= 5 && this.tab === 'map') { const s = this.regionUnder(e); if (s) { sound.play('tick'); this.choose(s); } } else if (d.pan && d.far <= 5) { const id = this.tileAt(e); if (id) { this.tile = id; sound.play('tick'); this.panel(); this.drawWeb(); } } if (d.live) sound.play('place'); }
  wheel(e) {
    if (this.tab === 'web') { const r = this.webEl.getBoundingClientRect(), mx = e.clientX - r.left - r.width / 2 + this.cam.x, my = e.clientY - r.top - r.height / 2 + this.cam.y, s = clamp(this.cam.s * Math.exp(-e.deltaY * 0.0012), 20, 92), k = s / this.cam.s; this.cam.x += mx * (k - 1); this.cam.y += my * (k - 1); this.cam.s = s; this.drawWeb(); return; }
  }
  // Overlays on the cell: ghost and selection
  draw(c, v) {
    if (this.tab !== 'cell') return; const m = this.m, sh = shape(m.g), ww = wallW(m.g.wall.nm); c.setTransform(v.ppu, 0, 0, v.ppu, v.cx, v.cy);
    if (this.sel && this.ghost) {
      const p = this.sel, ok = placeCost(p) <= m.mp; c.save(); c.globalAlpha = ok ? 0.8 : 0.35;
      if (isRim(p)) { const q = rim(sh, this.ghost.s); c.translate(q.x, q.y); c.rotate(q.a); drawRimPart(c, p, ww); } else { c.translate(this.ghost.x * (1 + sh.l / (2 * sh.r)), this.ghost.y); drawInner(c, p); } c.restore();
    }
    const mark = this.pick >= 0 ? this.pick : this.hover ? this.hover.i : -1; const it = m.g.items[mark];
    if (it) { const { k } = this.layout(), a = k.rim.find(q => q.i === mark), b = k.bodies.find(q => q.i === mark); const q = a ? rim(sh, a.s, it.p.type === 'enzyme' ? -0.02 : 0.12) : b, r = a ? widthOf(it.p) / 2 + 0.12 : b.r + 0.06; c.strokeStyle = '#f0f9ee'; c.lineWidth = 0.03; c.setLineDash(this.pick === mark ? [] : [0.07, 0.05]); c.beginPath(); c.arc(q.x, q.y, r, 0, TAU); c.stroke(); c.setLineDash([]); }
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---------- the hexagonal web
  sight(id) { // 0 open, 1 adjacent (known), 2 its kind is known, 3 dark
    const m = this.m, key = Object.keys(m.web.unlocked).length + '/' + m.mp + '/' + m.gen;
    if (this.sig !== key) { this.sig = key; const s = this.seen = {}; let edge = Object.keys(m.web.unlocked); edge.forEach(k => { s[k] = 0; }); for (let d = 1; d <= 3; d++) { const nx = []; for (const k of edge) for (const t of neighbours(m.web, k)) if (s[t.part.id] === undefined) { s[t.part.id] = d === 1 ? 1 : 2; nx.push(t.part.id); } edge = nx; } }
    return this.seen[id] === undefined ? 3 : this.seen[id];
  }
  pos(t, s = this.cam.s) { return [s * Math.sqrt(3) * (t.q + t.r / 2), s * 1.5 * t.r]; }
  fitWeb() { // frame what is open plus its frontier
    const r = this.stageEl.getBoundingClientRect(), m = this.m; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; this.sight('0,0'); for (const id in this.seen) if (this.seen[id] < 2) { const [x, y] = this.pos(m.web.tile(id), 1); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this.cam.s = clamp(Math.min(r.width / (x1 - x0 + 3.4), r.height / (y1 - y0 + 3.4)), 34, 74); this.cam.x = (x0 + x1) / 2 * this.cam.s; this.cam.y = (y0 + y1) / 2 * this.cam.s;
  }
  tileAt(e) { const r = this.webEl.getBoundingClientRect(), x = (e.clientX - r.left - r.width / 2 + this.cam.x) / this.cam.s, y = (e.clientY - r.top - r.height / 2 + this.cam.y) / this.cam.s; let R = y / 1.5, Q = x / Math.sqrt(3) - R / 2, S = -Q - R, q = Math.round(Q), t = Math.round(R), s = Math.round(S); const a = Math.abs(q - Q), b = Math.abs(t - R), c = Math.abs(s - S); if (a > b && a > c) q = -t - s; else if (b > c) t = -q - s; return this.m.web.endless || this.m.web.tile(kid(q, t)) ? kid(q, t) : null; }
  icon(p, px) { const b = px > 90 ? 160 : 90, k = p.id + b; let cv = this.icons.get(k); if (!cv || cv.seed !== p.seed) { cv = document.createElement('canvas'); iconInto(cv, p, b); cv.seed = p.seed; this.icons.set(k, cv); } return cv; }
  paintWeb() {
    if (this.tab !== 'web' || !this.m) return; const cv = this.webEl, r = this.stageEl.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), m = this.m; if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    const c = cv.getContext('2d'), S = this.cam.s; c.setTransform(d, 0, 0, d, 0, 0); c.fillStyle = '#081d26'; c.fillRect(0, 0, r.width, r.height); c.translate(r.width / 2 - this.cam.x, r.height / 2 - this.cam.y);
    const hexa = (x, y, q) => { c.beginPath(); for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * TAU; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); };
    c.lineJoin = 'round'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const R0 = Math.floor((this.cam.y - r.height / 2) / S / 1.5 - 0.6), R1 = Math.ceil((this.cam.y + r.height / 2) / S / 1.5 + 0.6), W3 = Math.sqrt(3);
    for (let R = R0; R <= R1; R++) for (let Q = Math.floor((this.cam.x - r.width / 2) / S / W3 - R / 2 - 0.5); Q <= (this.cam.x + r.width / 2) / S / W3 - R / 2 + 0.5; Q++) {
      const id = kid(Q, R), k = this.sight(id), [x, y] = this.pos({ q: Q, r: R }), t = k < 3 || m.web.goal ? m.web.tile(id) : null;
      if (!t) { if (m.web.endless) { hexa(x, y, S * 0.94); c.fillStyle = '#0d2934'; c.fill(); } continue; } // too far away to tell what it is
      const col = TYPES[t.part.type].col, goal = t.part.type === 'phago'; hexa(x, y, S * 0.94);
      if (k === 0) { c.fillStyle = shade(col, 0.12); c.fill(); hexa(x, y, S * 0.76); c.fillStyle = shade(col, 0.72); c.fill(); }
      else if (k === 1) { c.fillStyle = shade(col, -0.62); c.fill(); hexa(x, y, S * 0.89); c.strokeStyle = shade(col, -0.05); c.lineWidth = S * 0.075; c.stroke(); }
      else if (k === 2) { c.fillStyle = shade(col, -0.76); c.fill(); }
      else { c.fillStyle = '#0d2934'; c.fill(); }
      if (goal && k) { hexa(x, y, S * 0.89); c.strokeStyle = '#ffffff'; c.lineWidth = S * 0.07; c.stroke(); }
      if (k < 2 || goal) { const q = S * (k === 0 ? 1.14 : 0.98); c.globalAlpha = k > 1 ? 0.85 : 1; c.drawImage(this.icon(t.part, q * d), x - q / 2, y - q / 2 - (k === 1 ? S * 0.18 : 0), q, q); c.globalAlpha = 1; }
      if (k < 2 && !goal) { // how well it works in the water in question. A reaction centre's is split: as the cell's pigment is now on the left, with enough on the right
        const f = this.works(t.part), b = this.better(t.part), dx = x + S * 0.52, dy = y - S * 0.42, R = S * (b === null ? 0.12 : 0.14), hue = v => (v > 0.6 ? '#7fdc9a' : v > 0.3 ? '#ffe26b' : '#ff8f86');
        for (const [a, v] of b === null ? [[0, f]] : [[Math.PI / 2, f], [-Math.PI / 2, b]]) { c.beginPath(); if (b !== null) c.moveTo(dx, dy); c.arc(dx, dy, R, a, a + (b === null ? TAU : Math.PI)); c.closePath(); c.fillStyle = hue(v); c.fill(); }
        c.strokeStyle = '#081d26'; if (b !== null) { c.lineWidth = S * 0.03; c.beginPath(); c.moveTo(dx, dy - R); c.lineTo(dx, dy + R); c.stroke(); }
        c.lineWidth = S * 0.05; c.beginPath(); c.arc(dx, dy, R, 0, TAU); c.stroke();
      }
      if (k === 1) { const cost = unlockCost(m.web, id), can = cost <= m.mp; c.font = `800 ${Math.max(14, S * 0.34)}px Gabarito, sans-serif`; c.fillStyle = can ? '#ffe26b' : '#8fb0ae'; c.fillText(cost, x, y + S * 0.52); }
      else if (k === 2 && !goal && S > 31) { c.fillStyle = shade(col, -0.3); c.font = `700 ${Math.max(13, S * 0.27)}px Gabarito, sans-serif`; c.fillText({ enzyme: 'Enzyme', movement: 'Move', secretion: 'Secrete', attachment: 'Attach', micro: 'Store', plasmid: 'Plasmid', antenna: 'Pigment' }[t.part.type], x, y); }
    }
    for (const [id, col] of [[this.over, 'rgba(240,249,238,.55)'], [this.tile, '#f0f9ee']]) if (id) { const [q0, r0] = id.split(',').map(Number), [x, y] = this.pos({ q: q0, r: r0 }); hexa(x, y, S * 0.97); c.strokeStyle = col; c.lineWidth = 3.5; c.stroke(); }
    if (!m.web.goal) return; // older webs: where the goal lies, when it is off screen
    const [gx, gy] = this.pos(m.web.tile(m.web.goal)), ox = gx - this.cam.x, oy = gy - this.cam.y, hw = r.width / 2 - 40, hh = r.height / 2 - 40;
    if (Math.abs(ox) > hw + 30 || Math.abs(oy) > hh + 30) { const k = Math.min(hw / Math.abs(ox || 1), hh / Math.abs(oy || 1)), x = this.cam.x + ox * k, y = this.cam.y + oy * k, a = Math.atan2(oy, ox); c.save(); c.translate(x, y); c.font = '700 16px Gabarito, sans-serif'; const w = 150, tx = clamp(0, -hw + w / 2 - ox * k - 20, hw - w / 2 - ox * k + 20); c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(tx - w / 2, -17, w, 34, 17); c.fill(); c.fillStyle = '#0b2630'; c.fillText('Phagocytosis', tx - 12, 1); c.translate(tx + w / 2 - 17, 0); c.rotate(a); c.beginPath(); c.moveTo(7, 0); c.lineTo(-5, 6); c.lineTo(-5, -6); c.fill(); c.restore(); }
  }
  webKey(e) {
    const k = { ArrowRight: 0, ArrowLeft: 3, ArrowUp: 2, ArrowDown: 5 }[e.key], m = this.m; const t = m.web.tile(this.tile); if (!t) return;
    if (k !== undefined) { e.preventDefault(); e.stopPropagation(); let i = k; if (e.key === 'ArrowUp' && t.r % 2) i = 1; if (e.key === 'ArrowDown' && t.r % 2) i = 4; const n = m.web.tile(kid(t.q + DIRS[i][0], t.r + DIRS[i][1])); if (n) { this.tile = n.part.id; const [x, y] = this.pos(n), r = this.stageEl.getBoundingClientRect(); this.cam.x = clamp(this.cam.x, x - r.width / 2 + 60, x + r.width / 2 - 60); this.cam.y = clamp(this.cam.y, y - r.height / 2 + 60, y + r.height / 2 - 60); this.panel(); this.drawWeb(); } }
    if (e.key === 'Enter') { e.preventDefault(); if (!m.web.unlocked[this.tile]) this.unlock(this.tile); }
  }
  // ---------- the map: the region your cell is in, the ones that touch it and every one it has been in. The rest stays dark until you go there
  regionUnder(e) { const r = this.stageEl.getBoundingClientRect(), o = this.map, k = o.span / r.width, s = this.m.world.land.regionAt(o.x + (e.clientX - r.left - r.width / 2) * k, o.y + (e.clientY - r.top - r.height / 2) * k); return o.known.includes(s) ? s : null; }
  paintMap() {
    if (this.tab !== 'map' || !this.m) return; const cv = $('bigmap'), r = this.stageEl.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1), m = this.m, w = m.world, p = w.player, o = this.map; if (!r.width) return;
    if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    const a = r.width / r.height, hw = REGION * 1.85 * Math.max(1, a), hh = hw / a, pad = REGION * 0.75; let x0 = o.cx - hw, x1 = o.cx + hw, y0 = o.cy - hh, y1 = o.cy + hh; // around where the cell is, widened to take in where it has been
    for (const s of o.been) { x0 = Math.min(x0, s.x - pad); x1 = Math.max(x1, s.x + pad); y0 = Math.min(y0, s.y - pad); y1 = Math.max(y1, s.y + pad); }
    o.x = (x0 + x1) / 2; o.y = (y0 + y1) / 2; o.span = Math.max(x1 - x0, (y1 - y0) * a); const c = cv.getContext('2d'), k = r.width / o.span, X = x => (x - o.x) * k + r.width / 2, Y = y => (y - o.y) * k + r.height / 2, me = w.land.regionAt(p.x, p.y);
    c.setTransform(1, 0, 0, 1, 0, 0); paintMap(cv, w, o, m.kin.map(q => ({ x: q.x, y: q.y, r: 3 * d, c: '#ffffff' })).concat({ x: p.x, y: p.y, r: (REGION * k < 90 ? 4 : 7) * d, c: '#ff7f5f', o: '#ffffff' }), o.known);
    c.setTransform(d, 0, 0, d, 0, 0); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = 'rgba(8,29,38,.8)';
    const text = (t, x, y, col, f) => { c.font = f; c.lineWidth = 4; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    const tiny = REGION * k < 90, room = tiny ? 18 : 32, bare = REGION * k < 46; // on a phone held sideways, only names fit; far enough out, only the chosen one's
    for (const s of o.known) {
      const x = X(s.x), y = Y(s.y) + (s === me && Math.hypot(s.x - p.x, s.y - p.y) * k < room + 2 ? room : 0), on = s === (this.plan || me); // the name makes room for the cell
      if (bare && !on) continue;
      if (tiny) { s.b.name.split(' ').forEach((t, n, l) => text(t, x, y + (n - (l.length - 1) / 2) * 11, on ? '#ffe26b' : '#f0f9ee', '700 11px Gabarito, sans-serif')); continue; }
      text(s.b.name, x, y - 9, on ? '#ffe26b' : '#f0f9ee', `700 ${on ? 18 : 15}px Gabarito, sans-serif`); text(`${Math.round(this.m.world.land.now(s.b).T)} °C, pH ${this.m.world.land.now(s.b).pH.toFixed(1)}`, x, y + 10, '#d6ebe4', '14px "Atkinson Hyperlegible", sans-serif');
    }
    const mm = [2, 1, 0.5].find(v => v * 1000 * k < r.width * 0.3) || 0.2, L = mm * 1000 * k, x = r.width - 24 - L, y = r.height - 24; for (const [col, lw] of [['rgba(8,29,38,.8)', 7], ['#f0f9ee', 3]]) { c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.moveTo(x, y); c.lineTo(x + L, y); c.stroke(); } c.strokeStyle = 'rgba(8,29,38,.8)'; text(mm + ' mm', x + L / 2, y - 14, '#f0f9ee', '700 14px Gabarito, sans-serif');
  }
}
