// A player that plays, for testing balance. A cell left sitting still runs out of food and says nothing about the game, so this one
// swims as a person does: it looks around, scores the water by what the cell is short of (what the arrowheads round the player's cell
// point to), and swims toward the best of it. It divides as soon as it can and goes through the editor, buying nothing, so wild species
// evolve between generations as they do in play.
//   node tools/play.mjs                             every start, 8 seeds of 5 minutes each
//   node tools/play.mjs sulfur fermenter            only these starts
//   node tools/play.mjs --seeds 20 --secs 600       more seeds, longer games
//   node tools/play.mjs --root ../other-checkout    the same games in another copy of the game, to compare two versions
// For each start: the mean time to the first division, the divisions and deaths over all its games, and each game's first division
// (a dash where there was none, counted as the whole game in the mean). Wild cells move at random, so a seed varies a little between runs:
// compare means over several seeds, not single games. 45 s is as fast as any cell can grow.
import { resolve, dirname } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { execFile } from 'child_process';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const me = fileURLToPath(import.meta.url);
const root = resolve(opt('--root', resolve(dirname(me), '..'))), seeds = +opt('--seeds', 8), secs = +opt('--secs', 300);
const load = f => import(pathToFileURL(resolve(root, 'js', f)).href);
const [{ Game }, { comfort }, { IX }, { STARTS }] = await Promise.all(['game.js', 'cell.js', 'chem.js', 'parts.js'].map(load));
const starts = args.length ? args : STARTS.map(s => s.id);
const unknown = starts.filter(id => !STARTS.some(s => s.id === id));
if (unknown.length) { console.error(`No start called ${unknown.join(', ')}. The starts are: ${STARTS.map(s => s.id).join(', ')}.`); process.exit(1); }

// How good some water looks to this cell, by the game's own measure (World.think): water that suits it, and whatever it is short of
function value(w, c, x, y) {
  const ph = c.sp.ph; let v = 2.6 * comfort(ph, w.T(x, y), w.pH(x, y));
  for (const i of ph.use) { if (i === IX.co2) continue; const q = w.conc(i, x, y), short = Math.max(0, 1 - c.st[i] / ph.caps[i]); v += 1.5 * short * q / (q + 0.18); }
  if (ph.enz.some(e => e.p.source === 'light')) v += 1.6 * w.light(x, y);
  return v;
}
// The best of twelve directions, 8 and 20 um out, a little against going far: swim there flat out if it beats staying, or else stay and feed
function steer(w, p) {
  const here = value(w, p, p.x, p.y); let best = here, a = p.dir;
  for (let k = 0; k < 12; k++) for (const d of [8, 20]) { const b = k / 12 * 2 * Math.PI, v = value(w, p, p.x + Math.cos(b) * d, p.y + Math.sin(b) * d) - d * 0.002; if (v > best) { best = v; a = b; } }
  if (best > here + 0.02) { p.want = a; p.thrust = p.meal ? 0.4 : 1; } else p.thrust = 0; // a cell swallowing something swims slowly, as the player's does
}

function play(id) {
  const firsts = []; let divs = 0, deaths = 0;
  for (let s = 0; s < seeds; s++) {
    const g = new Game({ start: id, seed: 'play' + s, name: 'Bot' }), w = g.world, dt = 1 / 30; let first = null;
    for (let t = 0; t < secs / dt; t++) {
      if (t % 8 === 0) steer(w, w.player); // four times a second, about as often as a person corrects course
      w.step(dt);
      if (w.player.dead) { deaths++; g.rebirth(); }
      if (w.player.grow >= 1 && g.divide()) { if (first === null) first = t * dt; g.closeEditor(); divs++; }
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
