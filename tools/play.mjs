// A player that plays, for testing balance. A cell left sitting still runs out of food and says nothing about the game, so this one
// swims as a person does: it looks around, scores the water by what the cell is short of (what the arrowheads round the player's cell
// point to), and swims toward the best of it. It divides as soon as it can and goes through the editor, buying nothing, so wild species
// evolve between generations as they do in play.
//   node tools/play.mjs                             every start, 8 seeds of 5 minutes each
//   node tools/play.mjs sulfur fermenter            only these starts
//   node tools/play.mjs --seeds 20 --secs 600       more seeds, longer games
//   node tools/play.mjs --root ../other-checkout    the same games in another copy of the game, to compare two versions
// For each start: the mean time to the first division, the divisions and deaths over all its games, and each game's first division
// (a dash where there was none, counted as the whole game in the mean). Compare several seeds.
import { resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { execFile } from 'child_process';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const me = fileURLToPath(import.meta.url);
const root = resolve(opt('--root', resolve(dirname(me), '..'))), seeds = +opt('--seeds', 8), secs = +opt('--secs', 300);
const load = f => import(pathToFileURL(resolve(root, 'js', f)).href);
const [{ Game }, { comfort, byLight, BUILD }, { IX }, { STARTS }, { Rng }] =
  await Promise.all(['game.js', 'cell.js', 'chem.js', 'parts.js', 'util.js'].map(load));
const { foodDirections, missing } = await load('feeding.js').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {}; // --root can point at a build predating food arrows.
});
const starts = args.length ? args : STARTS.map(s => s.id);
const unknown = starts.filter(id => !STARTS.some(s => s.id === id));
if (unknown.length) { console.error(`No start called ${unknown.join(', ')}. The starts are: ${STARTS.map(s => s.id).join(', ')}.`); process.exit(1); }

// How good some water looks to this cell, by the game's own measure (World.think): water that suits it, and whatever it is short of
function value(w, c, x, y) {
  const ph = c.sp.ph; let v = 2.6 * comfort(ph, w.T(x, y), w.pH(x, y));
  for (const i of ph.use) { if (i === IX.co2) continue; const q = w.conc(i, x, y), short = Math.max(0, 1 - c.st[i] / ph.caps[i]); v += 1.5 * short * q / (q + 0.18); }
  if (ph.enz.some(e => byLight(e.p))) v += 1.6 * w.light(x, y);
  return v;
}
// The best of twelve directions, 8 and 20 um out, a little against going far: swim there flat out if it beats staying, or else stay and feed
function steer(w, p) {
  const here = value(w, p, p.x, p.y); let best = here, a = p.dir;
  for (let k = 0; k < 12; k++) for (const d of [8, 20]) { const b = k / 12 * 2 * Math.PI, v = value(w, p, p.x + Math.cos(b) * d, p.y + Math.sin(b) * d) - d * 0.002; if (v > best) { best = v; a = b; } }
  if (best > here + 0.02) { p.want = a; p.thrust = p.meal ? 0.4 : 1; } else p.thrust = 0; // a cell swallowing something swims slowly, as the player's does
}

// Use the same distant arrows the player sees. With little energy, seek
// the scarcest reactant of the best energy source. Stop inside the patch.
function follow(w, c) {
  if (!foodDirections) return steer(w, c);
  const ph = c.sp.ph, low = c.atp < 0.55 * ph.atpCap;
  const energy = ph.enz.filter(e => e.atp > 0 && !e.light)
    .sort((a, b) => b.atp / b.rx.norm - a.atp / a.rx.norm)[0];
  const fuel = energy?.rx.reL.length ? energy.rx.reL.reduce((a, b) =>
    c.st[a[0]] / a[1] <= c.st[b[0]] / b[1] ? a : b)[0] : undefined;
  const sugar = ph.sec.findIndex(s => s.p.agent === 'glycosidase');
  if (sugar >= 0 && (low || missing(c, BUILD.find(b => b.i === IX.glc)))) {
    const cost = w.price(ph.sec[sugar]);
    if (c.st[IX.aa] >= cost.aa && c.atp >= cost.atp) {
      const dist = f => Math.hypot(f.x - c.x, f.y - c.y);
      const flake = w.flakes.filter(f => f.k === 'sugar' && f.m > 3 && dist(f) < 35).sort((a,b) => dist(a) - dist(b))[0];
      if (flake) {
        c.aim = c.want = Math.atan2(flake.y - c.y, flake.x - c.x);
        c.thrust = dist(flake) > 2 ? 1 : 0;
        if (dist(flake) < 3 && !flake.dig) w.secrete(c, sugar);
        return;
      }
    }
  }
  if (low && fuel != null && w.conc(fuel, c.x, c.y) > 0.07) { c.thrust = 0; return; }
  let best = 0, target;
  for (const { i, strength, x, y } of foodDirections(w, c)) {
    const block = BUILD.find(b => b.i === i), hungry = low && fuel === i;
    if (!hungry && !(block && missing(c, block))) continue;
    if (comfort(ph, w.T(x, y), w.pH(x, y)) < 0.35) continue;
    const score = hungry ? 2 + strength : strength;
    if (score > best) { best = score; target = Math.atan2(y - c.y, x - c.x); }
  }
  if (target == null) return steer(w, c);
  c.want = target;
  c.thrust = 1;
}

function play(id) {
  const firsts = []; let divs = 0, deaths = 0;
  for (let s = 0; s < seeds; s++) {
    Math.random = Rng('play' + s + '/swim');
    const g = new Game({ start: id, seed: 'play' + s, name: 'Bot' }), w = g.world, dt = 1 / 40; let first = null;
    for (let t = 0; t < secs / dt; t++) {
      if (t % 10 === 0) follow(w, w.player);
      w.step(dt);
      if (w.player.dead) { deaths++; g.rebirth(); }
      if (w.player.grow >= 1 && g.divide()) { if (first === null) first = (t + 1) * dt; g.closeEditor(); divs++; }
    }
    firsts.push(first);
  }
  const mean = firsts.reduce((m, f) => m + (f === null ? secs : f), 0) / seeds;
  return `${id.padEnd(12)} first division ${mean.toFixed(0).padStart(4)} s   divisions ${String(divs).padStart(3)}   deaths ${String(deaths).padStart(2)}   ${firsts.map(f => (f === null ? '-' : f.toFixed(0))).join(' ')}`;
}

if (starts.length === 1) console.log(play(starts[0]));
else { // each start in its own process, side by side
  console.log(`${root}: ${seeds} games of ${secs} s for each start`);
  const runs = starts.map(id => new Promise((ok, no) => execFile(process.execPath, [me, id, '--root', root, '--seeds', String(seeds), '--secs', String(secs)], { maxBuffer: 1 << 20 }, (e, out, err) => (e ? no(new Error(err || e.message)) : ok(out)))));
  for (const r of runs) process.stdout.write(await r);
}
