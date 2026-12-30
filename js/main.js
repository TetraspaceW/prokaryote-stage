// Glue: the loop, input, camera, HUD and the screens around the pool.
import { Rng, clamp, lerp, speciesName, angDiff } from './util.js';
import { CHEM, IX, RESOURCES, formula } from './chem.js';
import { STARTS, AGENTS, TYPES, socketName } from './parts.js';
import { World, flakeEnzyme } from './world.js';
import { AA, GLC, BUILD, fit, shape, enzymeAt } from './cell.js';
import { Game } from './game.js';
import { copyStatus, trend } from './feeding.js';
import { prepareOpening, discardOpening, backgroundSolver } from './opening.js';
import { mutate } from './species.js';
import { REGION, sunlit } from './biomes.js';
import { HINTS, GUIDE_PLACES, GUIDE_HABITATS } from './copy.js';
import { Water } from './water.js';
import { GEO } from './climate.js';
import { Scene, paintMap } from './scene.js';
import { configureSprites, newFrame, unfinished, forgetSprites } from './draw.js';
import { Editor, esc, portrait } from './editor.js';
import { processes, samePayments, listInto, reading, ledger, signed } from './metabolism.js';
import { sound } from './sound.js';
import { SaveSlot } from './saves.js';

import { modName, definitions, ecology } from './geology.js';
const $ = id => document.getElementById(id), KEY = 'prokaryote-stage' + (modName ? '-' + modName : '');
if (modName) document.querySelector('#titlebox h1').textContent += ' · ' + modName;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// Let the browser composite the water underneath the transparent scene.
const waterCv = $('water');
const BORDER = 40; // extra CSS pixels on each side for short camera pans
const water = new Water(waterCv);
configureSprites(water.gl);
const modal = $('modal');
const app = {
  m: null, manualPause: false,
  get mode() { return this.m?.phase ?? 'title'; },
  get paused() { return this.manualPause || modal.open; },
  get swimming() { return this.mode === 'swim' && !this.paused; },
  view: { x: 0, y: 0, ppu: 30, cx: 0, cy: 0 }, want: { ppu: 30 }, dpr: 1, zoom: 46, agent: 0, wscale: 2 / 3,
  water, scene: new Scene($('scene')), t: 0,
};
const keys = new Set(), ptr = { down: false, x: 0, y: 0, seen: 0 };

function stopSteering() { keys.clear(); ptr.down = false; }

const MAX_PIXELS = 9.5e6; // about a 4K screen; beyond that the extra sharpness is not worth the frames
function resize() {
  const w = innerWidth, h = innerHeight, d = app.dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (w * h))); app.stale = true; $('scene').width = Math.round(w * d); $('scene').height = Math.round(h * d);
  sharpen(app.wscale);
  if (app.mode === 'editor') app.frameCell(); else if (!$('hud').hidden) fold();
}

// Start the water at two thirds resolution. The scene and HUD stay at native resolution.
function sharpen(q) {
  const k = Math.min(app.dpr, 1.5) * (app.wscale = q);
  const width = innerWidth + 2 * BORDER, height = innerHeight + 2 * BORDER;
  Object.assign(waterCv.style, { left: -BORDER + 'px', top: -BORDER + 'px', width: width + 'px', height: height + 'px' });
  waterCv.width = Math.round(width * k); waterCv.height = Math.round(height * k);
  app.stale = true; app.waterAnchor = null;
}

// Reuse the water for up to 50 ms. Pan and zoom it with the camera every
// frame, redrawing immediately if the border runs out or the fields change.
function drawWater(v, cv) {
  const x = v.x - (v.cx - cv.width / 2) / v.ppu, y = v.y - (v.cy - cv.height / 2) / v.ppu;
  const ppu = v.ppu * innerWidth / cv.width, a = app.waterAnchor;
  if (a && Math.abs(ppu / a.ppu - 1) < 0.04 && Math.abs(a.dim - app.dim) < 0.001 && a.version === water.version &&
      water.moves === water.world.moves && app.t - a.t < 0.05 - 1e-6) {
    const dx = (a.x - x) * ppu, dy = (a.y - y) * ppu;
    const scale = ppu / a.ppu;
    const pad = span => BORDER * scale + span * (scale - 1) / 2;
    if (Math.abs(dx) < pad(innerWidth) && Math.abs(dy) < pad(innerHeight)) {
      waterCv.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${scale})`;
      return;
    }
  }
  waterCv.style.transform = 'none';
  water.draw({ x, y }, ppu * waterCv.width / (innerWidth + 2 * BORDER), app.t, app.dim, calm);
  app.waterAnchor = { x, y, ppu, dim: app.dim, t: app.t, version: water.version };
}

// ---------- camera
app.frameCell = () => { // in the editor the camera closes in on the draft cell
  if (app.mode !== 'editor' || !app.ed.sp) return; const r = $('stage').getBoundingClientRect(), d = app.dpr, sh = app.ed.sp.ph.sh, tails = app.ed.sp.ph.F ? 1.5 : 0.8, foot = r.width > 600 ? 84 : 100;
  app.want = { ppu: Math.min(r.width / (sh.l + 2 * sh.r + 2 * tails), Math.max(120, r.height - foot) / (2 * sh.r + 1.7)) * d, cx: (r.left + r.width / 2) * d, cy: (r.top + 14 + (r.height - foot) / 2) * d };
};
// Long cells are seen from further off, though they still look bigger than short ones. Goes by growth stage, as sprites
// do, so the zoom is not forever moving, and stops before the view reaches water where cells may appear (48 um away).
const ROOMY = 6; // um; cells up to this long are seen at the plain zoom
function backOff(z, c) {
  const sh = shape(c.sp.g, Math.min(6, Math.floor(c.grow * 6 + 1e-6)) / 6), len = sh.l + 2 * sh.r;
  return len <= ROOMY ? z : Math.min(z, Math.max(z * Math.pow(ROOMY / len, 0.85), innerWidth / 110, innerHeight / 84));
}
function camera(dt) {
  const v = app.view, cv = $('scene'), k = calm ? 1 : 1 - Math.exp(-dt * 5.5), p = app.m.world.player, d = app.dpr;
  if (app.mode === 'editor') { v.res = app.want.ppu; v.ppu = Math.exp(lerp(Math.log(v.ppu), Math.log(app.want.ppu), k)); v.cx = lerp(v.cx, app.want.cx, k); v.cy = lerp(v.cy, app.want.cy, k); v.x = lerp(v.x, p.x, k); v.y = lerp(v.y, p.y, k); p.dir += angDiff(p.dir, 0) * k; return; }
  const small = Math.min(innerWidth, innerHeight * 1.5) / 900, near = app.zoom * clamp(small, 0.62, 1.35), z = (app.mode === 'title' ? near : backOff(near, p)) * d; v.near = near * d; if (z !== app.zTo) { app.zTo = z; app.zAt = app.t; } if (!v.res || app.t - app.zAt > 0.12) v.res = z; v.ppu = Math.exp(lerp(Math.log(v.ppu), Math.log(z), k)); v.cx = lerp(v.cx, cv.width / 2, k); v.cy = lerp(v.cy, cv.height / 2, k);
  if (app.star && app.star.dead) app.star = app.m.world.cells[0]; app.m.world.eye = app.star; const f = app.mode === 'title' ? app.star : p, q = calm && f && Math.hypot(f.x - v.x, f.y - v.y) > 6 ? 1 : 1 - Math.exp(-dt * 7); if (f) { const ty = f.y + (app.mode === 'title' ? cv.height * 0.24 / v.ppu : 0); v.x = lerp(v.x, f.x, q); v.y = lerp(v.y, ty, q); }
}

// ---------- the loop
let prev = 0, slow = 0, late = 0, frames = 0, tried = 0;
// Mostly late frames mean the water is too much for this machine, so draw it smaller. If that does not help, the
// limit is elsewhere (a phone saving power, say), so put the sharpness back and leave it.
function pace(raw) {
  slow += raw; if (raw > 0.026) late++; if (++frames < 90) return;
  const avg = slow / frames, bad = late > 60; slow = late = frames = 0; if (tried < 0) return;
  if (tried && avg > tried * 0.88) { tried = -1; sharpen(app.wscale / 0.75); } else if (bad && app.wscale > 0.5) { tried = avg; sharpen(app.wscale * 0.75); } else tried = 0;
}
// True when this frame would look the same as the last
function still(v) {
  const now = [v.x, v.y, v.ppu, v.cx, v.cy, app.dim], near = [1e-3, 1e-3, 0.02, 0.05, 0.05, 2e-3], ed = app.mode === 'editor' && app.ed.tab !== 'cell', was = app.last; app.last = now;
  if (app.stale || !was || !(ed || (app.mode === 'swim' && app.paused))) { app.stale = false; return false; }
  return ed || now.every((q, i) => Math.abs(q - was[i]) < near[i]);
}
function frame(now) {
  requestAnimationFrame(frame); const raw = (now - prev) / 1000; prev = now; const dt = Math.min(raw, 0.08); app.t += dt;
  const m = app.m; if (!m) return;
  // A step can kill the player. Finish the frame that started in the water.
  const w = m.world, swimming = app.swimming, live = swimming || (app.mode === 'title' && !modal.open);
  if (live) {
    if (swimming) steer();
    const start = w.t, n = Math.ceil(dt * 40) || 1;
    for (let i = 0; i < n && !w.player?.dead; i++) w.step(dt / n);
    if (swimming) { m.time += w.t - start; m.visit(); events(); }
  }
  if (app.mode === 'editor') app.ed.tick();
  camera(dt); if (live && app.t - (app.ft || 0) > 0.2) { app.ft = app.t; app.water.refresh(); }
  if (!still(app.view)) { if (raw < 0.2 && document.visibilityState === 'visible') pace(raw); draw(); }
  if (app.swimming && app.t - (app.ht || 0) > 0.14) { app.ht = app.t; hud(); hints(); }
}
function draw() {
  newFrame(app.mode === 'title' ? 12 : 1); const v = app.view, m = app.m, ed = app.mode === 'editor', cv = $('scene'); app.dim = lerp(app.dim || 0, ed ? 0.5 : 0, calm ? 1 : 0.1);
  drawWater(v, cv);
  const s = app.scene; s.clear();
  if (ed) { if (app.ed.tab === 'cell') { const p = m.world.player; s.cell({ x: p.x, y: p.y, dir: p.dir, sp: app.ed.sp, grow: 0, thrust: 0.4, phase: calm ? 0 : app.t * 3, flash: 0, hp: 1e9 }, v, m.world, false, { mark: app.ed.marked() }); app.ed.draw(s.c, v); } return; }
  s.pool(m.world, v, { calm, halo: app.mode === 'swim', player: app.mode !== 'title', mark: app.mode === 'swim' && app.mark }); if (app.mode === 'swim') s.senses(m.world, v); if (unfinished()) app.stale = true;
}

// ---------- playing
function steer() {
  const p = app.m.world.player, v = app.view, d = app.dpr, k = (a, b) => (keys.has(a) || keys.has(b) ? 1 : 0), dx = k('d', 'arrowright') - k('a', 'arrowleft'), dy = k('s', 'arrowdown') - k('w', 'arrowup');
  const px = ptr.x * d - ((p.x - v.x) * v.ppu + v.cx), py = ptr.y * d - ((p.y - v.y) * v.ppu + v.cy);
  if (dx || dy) { p.want = Math.atan2(dy, dx); p.thrust = 1; } else if (ptr.down && Math.hypot(px, py) > 14 * d) { p.want = Math.atan2(py, px); p.thrust = 1; } else p.thrust = 0;
  p.aim = ptr.seen && app.t - ptr.seen < 6 ? Math.atan2(py, px) : p.dir; if (p.meal) p.thrust *= 0.4;
}
function secrete() { const m = app.m, p = m.world.player, s = p.sp.ph.sec; if (!s.length) return hint('Your cell has no secretion complex yet.', 3); app.agent %= s.length; if (m.world.secrete(p, app.agent)) { sound.play('puff'); m.told.sec = 1; } else if (p.cd <= 0) { sound.play('no'); const glc = m.world.price(s[app.agent]).glc; hint(glc ? `Slime needs ${glc} glucose and some ATP.` : 'Not enough amino acids or ATP to secrete that.', 2.5); } }
function attach() {
  const w = app.m.world, p = w.player, r = w.attach(p);
  if (r === false) {
    sound.play('no');
    return hint(p.sp.ph.reach ? 'Nothing within reach of your pili.' : 'Your cell has no pili or fimbriae yet.', 2.5);
  }
  sound.play('grab');
  if (r === 'flake') {
    const kind = p.hold.flake.k;
    app.agent = p.sp.ph.sec.findIndex(s => s.p.agent === flakeEnzyme[kind]);
    const verb = p.hold.flake.snow ? 'Riding' : 'Gripping';
    hint(`${verb} a ${kind} flake. Space digests a bite. E lets go.`, 4);
  } else if (r === 'cell' && p.sp.ph.sec.length) hint('Attached. Space delivers the selected agent directly to this cell. E lets go.', 4);
  else if (r === 'solid') hint('Holding on. Swim straight out to let go.', 3);
}
function engulf() { const r = app.m.world.engulf(); if (r === 'ok') sound.play('gulp'); else { sound.play('no'); hint({ none: 'Get right up against a smaller cell first.', big: 'That one is too big to swallow.', wall: 'Your wall is too stiff. Thin it to 14 nm or less.', tired: 'Not enough ATP to wrap the membrane.' }[r], 2.6); } }
function divide() { if (!app.m.divide()) return; sound.play('split'); enterEditor(); save(); }
function enterEditor() { stopSteering(); $('hud').hidden = true; app.ed.open(); app.frameCell(); }
app.release = () => { const m = app.m; if (modal.open || !m.closeEditor?.()) return; m.world.player.want = 0; app.ed.close(); $('hud').hidden = false; buildHud(); save(); sound.play('split'); if (m.gen === 2) hint('A new generation. Your relatives carry the same changes.', 5); };
app.later = () => { clearTimeout(app.sv); app.sv = setTimeout(save, 500); };

function events() {
  const m = app.m, w = m.world, p = w.player; for (const e of w.fx) if (!e.heard) { e.heard = 1; if (Math.hypot(e.x - p.x, e.y - p.y) < 22) sound.play({ lyse: 'lyse', split: 'tick', gulp: 'gulp', conj: 'unlock', caught: 'no' }[e.kind]); if (e.kind === 'caught' && p.load) hint(`A virus that fits your ${socketName(p.load.s.p.on).toLowerCase()} got in. It will have copies of itself built until your cell bursts. It fits only that version of the complex: drop it or take another version from the web, or thicken your wall, and the next one gets in less easily.`, 9); if (e.kind === 'conj') hint(`${e.sp.name} passed you a plasmid: 20 extra mutation points when you divide.`, 5); }
  if (p.dead) { const why = p.why || 'lost'; m.kills += w.kills || 0; w.kills = 0; sheet(`<h2>Your cell was ${esc(why)}</h2><p>${{ 'starved of energy': 'ATP ran out. Its enzymes need their reactants, water warm enough to work in, and light if they run on it.', 'burst by a virus': 'A virus fitted one of its surface complexes, got inside and had copies of itself built. It fits only that version of the complex: lose it, or take another version from the web, and it cannot get in; a thicker wall or slime makes it harder.', 'denatured by the water': 'The water was hotter, or more acidic or alkaline, than its complexes can stand. Cold only slows them down. Watch the bands on the gauges.' }[why] || 'Keep away from cells that chase you, thicken the wall, or change what it is made of.'}</p><p>${m.successor() ? 'You can carry on as an uninfected sister cell nearby.' : 'No healthy sister is available. A dormant spore from this generation wakes up.'}</p><button class="go" data-close>Carry on</button>`); }
}

// ---------- HUD
const GT = [0, 120], GP = [2, 12]; let rows = [];
function band(el, lo, hi, f) { const st = []; for (let i = 0; i <= 24; i++) st.push(`rgba(127,220,154,${(f(lerp(lo, hi, i / 24)) * 0.95).toFixed(2)}) ${(i / 24 * 100).toFixed(1)}%`); el.style.background = `linear-gradient(90deg, ${st.join(',')}), #0a1d25`; }
function buildHud() {
  const m = app.m, ph = m.sp.ph, it = m.sp.g.items; $('spName').textContent = m.name; generationLabel();
  const avg = f => { let s = 0, w = 0; for (const i of it) { s += f(i.p) * i.p.size; w += i.p.size; } return w ? s / w : 1; };
  band($('gT'), ...GT, T => avg(p => fit(p, T, p.pH))); band($('gP'), ...GP, q => avg(p => fit(p, p.T, q)));
  const list = [...new Set([GLC, AA, ...ph.use, ...ph.makes, ...ph.M.map((v, i) => (v ? i : -1)).filter(i => i >= 0)])].filter(i => !CHEM[i].unlimited);
  const sensed = i => (m.sensed && m.sensed[i] !== undefined ? m.sensed[i] : ph.use.includes(i) && i !== IX.co2 && (i === GLC || i === AA || !ph.makes.includes(i))); app.water.show = RESOURCES.map((_, i) => sensed(i)); app.water.refresh();
  $('stores').innerHTML = list.map(i => {
    const c = CHEM[i], detail = c.as ? 'as ' + c.as : c.short;
    return `<button data-i="${i}" aria-pressed="${sensed(i)}" style="--c:${c.col}" title="${c.name} (${detail}). Click to show or hide it in the water."><s></s><u>${c.name}</u><i><b></b></i><em></em><small></small></button>`;
  }).join('');
  rows = [...$('stores').children].map(b => ({ i: +b.dataset.i, bar: b.querySelector('b'), n: b.querySelector('em'), d: b.querySelector('small') })); buildMetab(ph, m.world.T(m.world.player.x, m.world.player.y));
  $('aSecrete').hidden = !ph.sec.length; $('aSwap').hidden = ph.sec.length < 2; $('aAttach').hidden = !ph.reach; $('aEngulf').hidden = !m.won; hud();
}
// The metabolism card: rows of what each reaction is doing, from metabolism.js
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {}; } catch { return {}; } })();
let procs = [], picked = null, pickedPart = null, over = null;
function buildMetab(ph, T) {
  procs = processes(ph, T); over = null;
  $('gL').style.background = procs.some(g => g.source === 'light') ? 'linear-gradient(90deg,#0a1d25,#7fdc9a)' : '';
  if (procs.length) listInto($('mRows'), procs, g => `Point out ${g.enz.length > 1 ? 'these complexes' : 'this complex'} on your cell`); else $('mRows').innerHTML = '<p>This cell has no enzymes, so it makes no ATP.</p>';
  // A change of temperature can merge rows and split them again.
  picked = pickedPart && procs.find(g => g.enz.some(j => ph.enz[j].p === pickedPart));
  if (!picked) pickedPart = null;
  $('mSwim').hidden = $('mSwim').previousSibling.hidden = !ph.F; mark(); fold();
}
function mark() { for (const g of procs) g.el.b.setAttribute('aria-pressed', g === picked); const g = over || picked; app.mark = g ? g.items : null; app.stale = true; more(); }
function fold() { const full = ui.metab === undefined ? innerWidth > 860 : ui.metab; $('metab').classList.toggle('full', full); $('mHead').setAttribute('aria-expanded', full); place(); }
function toggleMetab() { ui.metab = !$('metab').classList.contains('full'); try { localStorage.setItem(KEY + '-ui', JSON.stringify(ui)); } catch { /* not kept, then */ } fold(); }
// Both side columns stack under cards whose height varies, and must stay clear of the dock
function place() {
  if ($('hud').hidden) return;
  $('stores').style.top = $('who').offsetTop + $('who').offsetHeight + 8 + 'px';
  const m = $('metab'), d = $('dock').getBoundingClientRect(), top = $('topright').offsetTop + $('topright').offsetHeight + 8; m.style.top = top + 'px';
  m.style.maxHeight = (m.getBoundingClientRect().left < d.right + 8 ? d.top : innerHeight - 4) - top - 8 + 'px'; more();
}
function more() { const r = $('mRows'); r.classList.toggle('more', r.scrollTop + r.clientHeight < r.scrollHeight - 4); } // fade the last row when others follow
function metab(p, T, pH, light) {
  if (!samePayments(procs, p.sp.ph, T)) buildMetab(p.sp.ph, T);
  const at = { T, pH, light }, l = ledger(p);
  for (const g of procs) {
    const r = reading(p, g, at), w = Math.round(r.f * 100) + '%'; put(g.el.em, signed(r.made)); put(g.el.say, r.text);
    if (g.el.bar.style.width !== w) g.el.bar.style.width = w; if (g.el.b.dataset.mood !== r.mood) g.el.b.dataset.mood = r.mood;
  }
  put($('mNet'), $('metab').classList.contains('full') ? 'ATP/s' : signed(l.net) + (innerWidth < 640 ? '' : ' ATP/s')); put($('mKeep'), signed(l.keep)); put($('mSwim'), signed(l.swim)); put($('mCopy'), signed(l.copy)); put($('mBal'), signed(l.net));
}
const put = (el, t) => { t = String(t); if (el.textContent !== t) el.textContent = t; }; // writing the same text still costs a layout
const ARROWS = { up: '▲', dn: '▼', both: '<span>▲</span><span>▼</span>', '': '' };
const COPIED = { aa: 'bAa', glc: 'bGlc', fa: 'bFa', nuc: 'bNuc' };
for (const b of BUILD) $(COPIED[b.k]).style.background = CHEM[b.i].col;
function hud() {
  const m = app.m, w = m.world, p = w.player, ph = p.sp.ph, T = w.T(p.x, p.y), q = w.pH(p.x, p.y), L = sunlit(w.light(p.x, p.y)), at = (el, v, r) => { el.firstElementChild.style.left = clamp((v - r[0]) / (r[1] - r[0])) * 100 + '%'; };
  at($('gT'), T, GT); at($('gP'), q, GP); at($('gL'), L, [0, 1]); put($('vT'), Math.round(T) + ' °C'); put($('vP'), q.toFixed(1)); put($('vL'), Math.round(L * 100) + '%');
  for (const r of rows) {
    const v = Math.max(0, p.st[r.i]), t = trend(p, r.i);
    r.bar.style.width = clamp(v / ph.caps[r.i]) * 100 + '%';
    put(r.n, v < 1 ? v.toFixed(2) : v < 9.95 ? v.toFixed(1) : Math.round(v));
    if (r.d.className !== t) { r.d.className = t; r.d.innerHTML = ARROWS[t]; }
  }
  $('bAtp').style.width = p.atp / ph.atpCap * 100 + '%'; put($('vAtp'), Math.round(p.atp) + ' / ' + Math.round(ph.atpCap)); $('bHp').style.width = clamp(p.hp / ph.hpMax) * 100 + '%'; $('bHp').style.background = p.hp < ph.hpMax * 0.4 ? 'var(--bad)' : ''; put($('vHp'), Math.max(0, Math.round(p.hp)) + ' / ' + Math.round(ph.hpMax));
  metab(p, T, q, w.light(p.x, p.y));
  for (const b of BUILD) $(COPIED[b.k]).style.width = p[b.g] / ph.cost.all * 100 + '%';
  put($('vGrow'), Math.floor(p.grow * 1000) / 10 + '%');
  const power = procs.find(g => g.pow > 0 && g.source !== 'light' && g.why?.startsWith('-'));
  const need = copyStatus(p, power && Number(power.why.slice(1))), el = $('vNeed');
  put(el, need.text);
  el.classList.toggle('single', need.i != null);
  if (need.i != null) el.style.setProperty('--food', CHEM[need.i].col);
  const ready = app.swimming && app.m.canDivide;
  $('aDivide').disabled = !ready; $('aDivide').classList.toggle('ready', ready); $('aAttach').classList.toggle('on', !!p.hold);
  const grip = $('aAttach').firstChild;
  const action = p.hold ? 'Let go' : 'Attach';
  if (grip.nodeValue !== action) grip.nodeValue = action;
  if (ph.sec.length) { app.agent %= ph.sec.length; const n = AGENTS[ph.sec[app.agent].p.agent].name; if ($('aSecrete').dataset.n !== n) { $('aSecrete').dataset.n = n; $('aSecrete').innerHTML = `${n === 'Exopolysaccharide' ? 'Slime' : n}<kbd>Space</kbd>`; } }
  put($('zone'), w.zone(p.x, p.y)); if (app.t - (app.mt || 0) > 0.4) { app.mt = app.t; paintMap($('map'), w, { x: p.x, y: p.y, span: REGION * 1.6 }, m.kin.map(c => ({ x: c.x, y: c.y, r: 2.4, c: '#ffffff' })).concat({ x: p.x, y: p.y, r: 5.5, c: '#ff7f5f', o: '#ffffff' })); }
}
let hintEnd = 0;
function hint(t, s = 6) { $('hint').textContent = t; $('hint').classList.add('on'); hintEnd = app.t + s; }
function hints() {
  const m = app.m, p = m.world.player, ph = p.sp.ph, w = m.world, once = (id, ok, t, s = 7) => { if (!ok || !t || m.told[id]) return false; m.told[id] = 1; hint(t, s); return true; };
  if (app.t > hintEnd) $('hint').classList.remove('on'); if (app.t < hintEnd - 0.4) return;
  const T = w.T(p.x, p.y), power = ph.enz.map(e => enzymeAt(e, T)).sort((a, b) => b.atp / b.rx.norm - a.atp / a.rx.norm)[0], row = power && procs.find(g => g.items.has(power.i)), why = row && p.run ? reading(p, row, { T, pH: w.pH(p.x, p.y), light: w.light(p.x, p.y) }) : null;
  // Heat and pH unfold complexes. Cold only slows them, which matters once that leaves the cell too short of energy to grow
  const cold = p.comfort < 0.3 && p.atp < ph.atpCap * 0.3;
  if ((p.intact < 0.3 || cold) && app.t - (app.w1 || -99) > 14) {
    app.w1 = app.t; const q = w.pH(p.x, p.y); let heat = 0, acid = 0;
    for (const { p: k } of ph.g.items) { heat += Math.max(0, T - k.T) / k.Tw * k.size; acid += Math.abs(q - k.pH) / k.pHw * k.size; }
    return hint(p.intact >= 0.3 ? HINTS.cold : heat > acid ? HINTS.hot : 'The pH here is wrong for your complexes. Watch the green band.', 5);
  }
  if (p.atp < ph.atpCap * 0.2 && app.t - (app.w2 || -99) > 16) { app.w2 = app.t; return hint(!power ? 'Energy is running low, and your cell has no enzymes.' : why && why.mood !== 'good' && why.mood !== 'rest' && why.text ? `Energy is running low. ${power.p.name}: ${why.text[0].toLowerCase() + why.text.slice(1)}.` : 'Energy is running low. Your cell spends ATP faster than it makes it.', 5); }
  once('move', m.time > 0.6, matchMedia('(pointer: coarse)').matches ? 'Press and hold to swim. Follow the arrow that matches what you need.' : 'Swim with WASD or hold the mouse button. Follow the arrow that matches what you need.') || once('food', m.time > 8, 'No matching arrow? Swim on to find richer water. Flakes need digestive enzymes.', 8)
    || once('sense', m.time > 18, 'Food can go straight into the copy even when the store reads zero. Watch the amount still needed.')
    || once('h2', m.time > 20 && ph.use.includes(IX.h2), 'Your cell runs on hydrogen. It seeps from the alkaline vents, and some fermenters give it off.', 8)
    || once('metab', m.time > 34 && procs.length, 'The metabolism panel shows what each reaction is doing and what holds it back. Pick one to see its complexes on your cell.', 9)
    || once('region', m.time > 45, HINTS.region, 9) || once('grow', p.grow > 0.35, 'Your cell is copying itself. When the bar is full, divide to earn mutation points.') || once('ready', p.grow >= 1, 'Everything is copied. Press R or Divide.', 9)
    || once('sec', ph.sec.length, 'Space secretes. Aim with the pointer; enzymes also digest drifting flakes into food.') || once('att', ph.reach, 'Press E to grip an edible flake or rock, or hold another species for four seconds to take its plasmid.', 8) || once('eng', m.won, 'Press Q against a smaller cell to swallow it.');
}

// ---------- sheets
// A native modal blocks focus and clicks outside it. Opening and closing
// the Guide never writes the player's pause choice.
function sheet(html) {
  stopSteering();
  const el = $('sheet');
  el.innerHTML = html;
  el.querySelector('h2').id = 'sheetTitle';
  modal.showModal();
  (el.querySelector('.go') || el).focus({ preventScroll: true });
  el.scrollTop = 0;
}
function closeSheet() {
  if (!modal.open) return;
  modal.close();
  if (app.mode === 'dead') { app.m.rebirth(); buildHud(); save(); }
}
modal.addEventListener('cancel', e => { e.preventDefault(); closeSheet(); });
modal.addEventListener('click', e => {
  if (e.target.closest('[data-new]')) { save(); modal.close(); toTitle(); }
  else if (e.target.closest('[data-close]') || (e.target === modal && app.mode !== 'dead' && app.mode !== 'editor')) closeSheet();
  else if (e.target.closest('#bSound')) e.target.textContent = sound.toggle() ? 'Sound is on' : 'Sound is off';
});
function mineralGuide() {
  const rows = definitions.filter(d => d.rx?.abiotic).map(d =>
    `<tr><td>${esc(d.name || d.id)}</td><td>${formula(d.rx, true)}</td></tr>`);
  const url = 'geology.html' + (modName ? '?geology=' + encodeURIComponent(modName) : '');
  const map = `<p><a href="${url}" target="_blank" rel="noopener">Explore the planet’s geology map ↗</a></p>`;
  if (!rows.length) return map;
  return map + `<details><summary>Geological reactions</summary>
    <p>These reactions can happen without cells. The numbers count molecules or mineral formula units. Your cell can use the dissolved compounds, while the rock stays outside it.</p>
    <table><tr><th>Process</th><th>Balanced reaction</th></tr>${rows.join('')}</table></details>`;
}
function guide() {
  sheet(`<h2>Guide</h2><p>Take in what the cell builds from until it has copied itself, then divide. Use amino acids for its complexes, amino acids and glucose for its wall if it has one, lipids for its membrane, and nucleotides for its genome. Absorb lipids and nucleotides from the water or evolve complexes that make them. Every division earns 100 mutation points, plus more for plasmids. Spend them opening tiles on the complex web and placing what you find. The stage ends when you unlock phagocytosis.</p>
<p>Swim into coloured clouds to absorb food. Your neighbours feed there too. The arrows point to richer water nearby. If a cloud runs out and there’s no arrow, swim farther afield.</p>
<p>The copy bar shows how much more you need after using your stores. A plus sign shows how much of the last missing material enters your stores each second, including what your cell makes. It can go straight into the copy.</p>
<p>Each million years takes ${ecology.swimSecondsPerMyr} ${ecology.swimSecondsPerMyr === 1 ? 'second' : 'seconds'} of swimming. The planet keeps changing while you search for food. Pausing or opening the editor stops the clock.</p>
<h3>Controls</h3><table><tr><td>Swim</td><td>Hold the pointer, or WASD</td></tr><tr><td>Secrete, change agent</td><td>Space, Tab</td></tr><tr><td>Attach or let go</td><td>E</td></tr><tr><td>Divide</td><td>R</td></tr><tr><td>Engulf, once unlocked</td><td>Q</td></tr><tr><td>Zoom</td><td>Scroll</td></tr><tr><td>Pause</td><td>P</td></tr><tr><td>Show more or less metabolism</td><td>M</td></tr></table>
<h3>Feeding on flakes</h3><p>Each flake matches the colour of the compound it releases. Protease turns protein flakes into amino acids. Glycosidase turns sugar flakes into glucose. Lipase releases lipids from membrane flakes. Nuclease releases nucleotides from DNA flakes. Aim and press Space to release food into the water. With pili or fimbriae, press E near a matching flake to grip it and select the enzyme. Press Space for each bite. Up to half goes straight into your stores. The rest drifts free. Press E to let go.</p>
<p>Flakes wrapped in pale threads are marine snow. Grip one to ride it as it sinks. Cells higher up can eat it before it reaches the depths.</p>
<h3>Metabolism</h3><p>Each row shows a reaction, its inputs and outputs, and the ATP it makes or spends each second. The bar shows how fast the reaction runs. The words beside it tell you what slows it down. Balance is what the whole cell has left after upkeep, swimming and copying.</p>
<p>Water that is too hot or too cold slows a reaction down. A reaction that makes ATP will keep making it as long as it runs. Your cell can still spend ATP faster than it makes it.</p>
<h3>Resources</h3><p>To find the energy a reaction needs, add up the bond energies of its reactants and subtract those of its products. Include any shielding cost. At 25 °C this tells you whether the reaction releases energy for the cell to store as ATP or needs energy from ATP or light. Each complex has a yield or cost at its preferred temperature. The surrounding water can lower that yield or raise that cost. All complexes in the same cell share this limit.</p>
<p>The smallest amount a complex can bank or spend is a quarter ATP per molecule of its busiest compound. If a reaction releases or needs less than that at 25 °C, the cell pays that minimum in ATP to drive it. Light is a budget, so a reaction that needs twice the energy runs half as fast in the same light. A complex paid with light is a reaction centre. Its own pigment catches a little light and its antennae catch the rest. All the cell’s reaction centres share that light.</p>
<p>Oxygen steals electrons from a complex that holds them low enough to reduce carbon dioxide, sulfate or nitrogen. Beside oxygen, such a complex must first spend ATP on the compound to lift it out of reach, which adds to what it needs. Nitrogen gives ATP nothing to hold on to, so nothing fixes it beside oxygen. Water never runs out. Everything else has to come from somewhere: hydrogen seeps from the alkaline vents, and some fermenters give it off as waste. Iron comes ferrous, dissolved in water without oxygen, as the early sea was full of it, or as rust, which oxygen makes of it and which dissolves slowly. Some cells live by rusting iron, others by breathing rust.</p><table><tr><th>Chemical</th><th>Formula or representative</th><th>MJ/mol</th></tr>${CHEM.map(c => `<tr><td><span class="swatch" style="background:${c.col}"></span>${esc(c.name)}</td><td>${esc(c.as ?? c.short)}</td><td>${c.E.toFixed(2)}</td></tr>`).join('')}</table>
<h3>Nitrogen cycle</h3><p>Ammonia oxidizers release nitrite (HNO₂). Nitrite oxidizers use oxygen to turn it into nitrate (HNO₃). Complete nitrification does both jobs. Anammox instead combines nitrite with ammonia to release nitrogen gas.</p>
${mineralGuide()}
<h3>Reading the water</h3><p>${GUIDE_PLACES}</p>
<table>${GUIDE_HABITATS.map(([name, text]) => `<tr><td>${name}</td><td>${text}</td></tr>`).join('')}</table>
<h3>Staying alive</h3><p>Lysozyme cuts peptidoglycan walls, glycosidase cuts polysaccharide, and protease cuts glycoprotein. While attached to another cell, Space delivers the agent directly to it. Slime slows the held cell instead of forming a capsule. Dead cells leave nutrient patches and drifting flakes. An enzyme cloud dissolves every matching flake it touches. Any nearby cell can absorb the released food. Use protease for protein, glycosidase for sugar, lipase for membrane fragments or nuclease for DNA. Bacteriocin harms everyone, less so behind a thick wall.</p>
<div class="row"><button class="go" data-close>Back</button><button id="bSound">${sound.on ? 'Sound is on' : 'Sound is off'}</button>${app.mode === 'title' ? '' : '<button data-new>New lineage</button>'}</div>`);
}
app.victory = () => {
  const m = app.m; sound.play('win'); save(); const h = m.history, max = Math.max(...h.map(x => x.L), m.sp.ph.L);
  sheet(`<canvas id="vic"></canvas><h2>Phagocytosis</h2><p><i>${esc(m.name)}</i> can fold its membrane around another cell. Swallowing something without digesting it is how mitochondria began, so the prokaryotic stage ends here.</p><div class="big3"><div><b>${m.gen}</b>${m.gen === 1 ? 'generation' : 'generations'}</div><div><b>${Math.max(1, Math.round(m.time / 60))}</b>minutes swimming</div><div><b>${m.g.items.length}</b>complexes</div></div><div class="lineage" title="Cell length by generation">${h.map(x => `<i style="height:${Math.round(x.L / max * 100)}%"></i>`).join('')}</div><p class="note">Cell length by generation, from ${h[0] ? h[0].L.toFixed(1) : m.sp.ph.L.toFixed(1)} to ${m.sp.ph.L.toFixed(1)} µm.</p><div class="row"><button class="go" data-close>Keep swimming and engulf</button><button data-new>New lineage</button></div>`);
  portrait($('vic'), m.g, m.sp.hue, Math.min(620, innerWidth - 80), 190);
};

// ---------- saving
const slot = new SaveSlot(KEY);
const TAB_ONLY = 'Progress will last only in this tab. Reloading or closing it will lose your changes.';
const UNREADABLE = 'This save could not be opened. Starting a new game will replace it.';
function generationLabel() {
  $('spGen').textContent = 'Generation ' + app.m.gen + (slot.temporary ? ' · Tab only' : '');
  $('spGen').title = slot.temporary ? TAB_ONLY : '';
}
function save() {
  if (app.mode === 'title') return;
  const wasTemporary = slot.temporary;
  slot.write(app.m.save());
  if (wasTemporary !== slot.temporary) {
    generationLabel();
    hint(slot.temporary ? TAB_ONLY : 'Progress saved in this browser.');
  }
}
function saveNotice(text) {
  $('saveNotice').hidden = !text;
  $('saveNotice').textContent = text;
}
setInterval(() => { if (app.mode === 'swim') save(); }, 12000); addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); stopSteering(); });

// ---------- title
let chosen = 'fermenter', hello = 0;
let warmup;
const choice = () => ({ start: chosen, seed: $('inSeed').value.trim() || 'pool' });
function warm() {
  clearTimeout(warmup);
  discardOpening();
  warmup = setTimeout(() => prepareOpening(choice()), 250);
}
$('inSeed').addEventListener('input', warm);
function useGame(m) {
  app.m?.world.planet.solver?.close();
  app.m = m; app.agent = 0; setPause(false); forgetSprites(); app.water.bind(m.world);
}
function toTitle() {
  $('title').hidden = false; $('hud').hidden = true; app.ed.close();
  const { data, invalid, temporary } = slot.read();
  saveNotice(invalid ? UNREADABLE : temporary ? TAB_ONLY : '');
  $('bResume').hidden = !data;
  if (data) $('bResume').textContent = `Resume ${data.name.split(' ')[0]}, generation ${data.gen}`;
  // Just water: there is no lineage yet
  useGame({ world: new World('mat', 'shallows') }); showcase(); cards(); $('inSeed').value = Math.random().toString(36).slice(2, 8); rename(); warm();
}
// A crowd of evolved species around one well-equipped cell, as the picture behind the title
function showcase() {
  const w = app.m.world, r = Rng(41), X = w.ox + 160, Y = w.oy + 105; w.populate(5, null, true); w.cells = []; for (const s of w.species) for (let k = 0; k < 14; k++) { const at = w.expect(s.home.x, s.home.y); mutate(s, r, at, 5, w.worth(w.life.get(s.home.k), at, s)); }
  w.settle(); const l = w.species.filter(s => !s.kin).sort((a, b) => b.g.items.length - a.g.items.length);
  l.concat(l).forEach((s, i) => { const c = w.cells.find(c => c.sp === s && !c.posed); if (!c) return; c.posed = true; const a = i * 2.4, d = i ? 3.4 + 1.9 * Math.sqrt(i) * 1.5 : 0; c.x = X + Math.cos(a) * d * 1.5; c.y = Y + Math.sin(a) * d * 0.62; if (!i) app.star = c; });
  w.player = null; Object.assign(app.view, { x: X, y: Y + $('scene').height * 0.24 / (46 * app.dpr), ppu: 46 * app.dpr, cx: $('scene').width / 2, cy: $('scene').height / 2 });
}
function rename() { const s = STARTS.find(x => x.id === chosen); $('inName').value = speciesName(Rng(Date.now() + hello++), { light: s.id === 'phototroph', sulfur: s.id === 'sulfur', long: true }); }
// The starting organisms along a timeline: each era a stretch of the line, labelled with when its games begin, and the
// Great Oxygenation between them. Time runs left to right, toward today.
const ERAS = [
  { id: 'hadean', name: 'Hadean', note: 'Soon after life began' },
  { id: 'archean', name: 'Neoarchean', note: 'No oxygen in the air or sea' },
  { id: 'oxic', name: 'Paleoproterozoic', note: '<i>After the Great Oxygenation</i>' },
];
const eraOf = s => s.era || 'archean', startBtns = () => [...$('starts').querySelectorAll('button')];
const ga = era => (GEO[era] / 1000).toFixed(1).replace(/\.0$/, '');
function pick(b) {
  chosen = b.dataset.s; for (const x of startBtns()) x.setAttribute('aria-checked', x === b);
  for (const e of $('starts').querySelectorAll('.era')) e.classList.toggle('on', e.dataset.era === eraOf(STARTS.find(s => s.id === chosen)));
}
function cards() {
  let h = '', col = 1;
  for (const e of ERAS) {
    const l = STARTS.filter(s => eraOf(s) === e.id); if (!l.length) continue;
    h += `<div class="era" data-era="${e.id}" style="grid-column: ${col} / span ${l.length}"><div><b>${ga(e.id)} billion years ago</b><span>${e.name} · ${e.note}</span></div></div>`;
    h += l.map(s => `<button role="radio" data-s="${s.id}" aria-checked="false" aria-label="${s.title}, ${ga(e.id)} billion years ago" style="grid-column: ${col++}"><canvas></canvas><b>${s.title}</b><em>${s.tag}</em><span>${s.blurb}</span></button>`).join('');
  }
  $('starts').innerHTML = h; $('starts').style.setProperty('--n', col - 1);
  for (const b of startBtns()) { const s = STARTS.find(x => x.id === b.dataset.s); portrait(b.firstChild, { items: s.put.map(([i, f]) => (TYPES[s.parts[i].type].cat === 'internal' ? { p: s.parts[i], x: 0.25, y: 0.1 } : { p: s.parts[i], s: f })), wall: s.wall, extra: 0 }, s.hue, 200, 104); }
  pick(startBtns().find(b => b.dataset.s === chosen) || startBtns()[0]);
  if ($('starts').scrollWidth > $('starts').clientWidth) { const b = $('starts').querySelector('[aria-checked=true]'); $('starts').scrollLeft = b.offsetLeft - $('starts').offsetLeft - 60; }
}
$('starts').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; sound.wake(); sound.play('tick'); if (chosen !== b.dataset.s) warm(); pick(b); rename(); });
$('starts').addEventListener('keydown', e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const l = startBtns(), n = l[(l.findIndex(x => x.dataset.s === chosen) + d + l.length) % l.length]; n.click(); n.focus(); n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
function begin(m) {
  clearTimeout(warmup);
  m.world.planet.solver = backgroundSolver();
  useGame(m); $('title').hidden = true; app.star = null;
  const p = m.world.player; Object.assign(app.view, { x: p.x, y: p.y, ppu: 9 * app.dpr, res: 0 });
  if (m.phase === 'editor') enterEditor();
  else {
    $('hud').hidden = false;
    buildHud();
    if (m.phase === 'dead') events();
  }
}
$('bStart').onclick = async () => {
  const button = $('bStart');
  if (button.disabled || app.mode !== 'title') return;
  sound.wake(); document.activeElement.blur(); clearTimeout(warmup);
  const options = { ...choice(), name: $('inName').value.trim() || 'Nameless microbe' };
  const controls = $('title').querySelectorAll('input,button');
  for (const c of controls) c.disabled = true;
  button.textContent = 'Preparing world…';
  button.setAttribute('aria-busy', 'true');
  try {
    const ready = prepareOpening(options);
    const m = new Game({ ...options, ...await ready.initial });
    m.world.planet.waitForOpening(ready.chemistry);
    begin(m); sound.play('split'); save();
  } finally {
    for (const c of controls) c.disabled = false;
    button.textContent = 'New game';
    button.removeAttribute('aria-busy');
  }
};
function resume(save) {
  if (!save) return false;
  try {
    discardOpening();
    // A game can be saved even before its first planet update. Recreate
    // that exact save on the worker, including any elapsed time.
    const ready = save.planet.t === 0 && prepareOpening({ save });
    const m = Game.load(save);
    if (ready) m.world.planet.waitForOpening(ready.chemistry);
    document.activeElement.blur();
    begin(m);
    return true;
  } catch (e) { console.error(e); discardOpening(); return false; }
}
$('bResume').onclick = () => {
  sound.wake();
  if (!resume(slot.read().data)) {
    $('bResume').hidden = true;
    saveNotice(UNREADABLE);
  }
};
$('bHelp').onclick = $('bHelp2').onclick = guide;

// ---------- input
const sc = $('scene');
sc.addEventListener('pointerdown', e => {
  if (!app.swimming) return;
  sound.wake(); ptr.x = e.clientX; ptr.y = e.clientY;
  if (e.button === 2) return act(' ');
  ptr.down = true; sc.setPointerCapture(e.pointerId); if (e.pointerType === 'mouse') ptr.seen = app.t; });
sc.addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; if (e.pointerType === 'mouse') ptr.seen = app.t; }); for (const k of ['pointerup', 'pointercancel']) sc.addEventListener(k, () => { ptr.down = false; });
sc.addEventListener('contextmenu', e => e.preventDefault()); sc.addEventListener('wheel', e => { e.preventDefault(); app.zoom = clamp(app.zoom * Math.exp(-e.deltaY * 0.001), 13, 74); }, { passive: false });
function setPause(paused) {
  stopSteering();
  app.manualPause = paused;
  $('bPause').textContent = paused ? 'Play' : 'Pause';
  for (const b of $('acts').children) b.disabled = paused;
}
function pause() {
  if (app.mode !== 'swim' || modal.open) return;
  setPause(!app.manualPause);
  hud();
}
$('mHead').onclick = toggleMetab; $('mRows').addEventListener('scroll', more, { passive: true });
const sides = new ResizeObserver(place); sides.observe($('who')); sides.observe($('topright')); // their text and fonts arrive after the panel does
const rowOf = e => { const b = e.target.closest && e.target.closest('[data-k]'); return b ? procs[b.dataset.k] : null; };
$('mRows').addEventListener('click', e => { const g = rowOf(e); if (!g) return; picked = picked === g ? null : g; pickedPart = picked?.p; if (e.detail) { over = null; g.el.b.blur(); } sound.play('tick'); mark(); });
$('mRows').addEventListener('pointerover', e => { const g = e.pointerType === 'mouse' ? rowOf(e) : null; if (g !== over) { over = g; mark(); } }); $('mRows').addEventListener('pointerleave', () => { if (over) { over = null; mark(); } });
// Keyboard, pointer and button actions all pass through the same gate.
const actions = new Map();
function bind(key, id, action) {
  actions.set(key, action);
  $(id).onclick = () => act(key);
}
function act(key) {
  if (!app.swimming) return;
  actions.get(key)();
}
$('bPause').onclick = pause;
bind('r', 'aDivide', divide);
bind(' ', 'aSecrete', secrete);
bind('e', 'aAttach', attach);
bind('q', 'aEngulf', () => { if (app.m.won) engulf(); });
bind('tab', 'aSwap', () => {
  if (app.m.sp.ph.sec.length < 2) return;
  app.agent++; sound.play('tick'); hud();
});
$('stores').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i, on = b.getAttribute('aria-pressed') !== 'true'; app.m.sensed = { ...app.m.sensed, [i]: on }; app.water.show[i] = on; b.setAttribute('aria-pressed', on); app.water.refresh(); app.stale = true; b.blur(); });
for (const b of document.querySelectorAll('#hud button')) b.addEventListener('pointerup', () => b.blur());
addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('input')) { if (e.key === 'Enter') $('bStart').click(); return; } const k = e.key.toLowerCase(); sound.wake();
  if (modal.open) return;
  if (app.mode === 'editor') { if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); app.ed.history(e.shiftKey ? 1 : -1); } else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); app.ed.history(1); } else if (k === 'delete' || k === 'backspace') app.ed.removePick(); else if (k === 'escape') { app.ed.deselect(); app.ed.panel(); app.ed.tip(); } return; }
  if (app.mode !== 'swim' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (app.swimming && ('wasd'.includes(k) || k.startsWith('arrow'))) { keys.add(k); e.preventDefault(); }
  if (e.repeat) return;
  if (k === 'p') pause();
  else if (k === 'm') toggleMetab();
  else if (k === 'h') guide();
  else if (actions.has(k) && app.swimming) {
    if (k === 'tab' && $('aSwap').hidden) return;
    if (k === ' ' && e.target.closest?.('button')) return;
    e.preventDefault();
    act(k);
  }
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase())); addEventListener('blur', stopSteering); addEventListener('resize', resize);

// ---------- start
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: $('fonts').href })); // preloaded in the page; added here so a slow font host cannot hold up the game
app.ed = new Editor(app); resize();
const hot = window.claude && window.claude.hot; if (hot && hot.snapshot) hot.snapshot(() => (app.m && app.mode !== 'title' ? { game: app.m.save() } : {}));
const boot = data => { if (!resume(data?.game)) toTitle(); requestAnimationFrame(t => { prev = t; frame(t); }); };
if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
if (location.hash === '#debug') window.app = app;
