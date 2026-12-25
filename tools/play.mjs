// A player that plays, for testing balance. A cell left sitting still runs out of food and says nothing about the game, so this one
// swims as a person does: it looks around, scores the water by what the cell is short of (what the arrowheads round the player's cell
// point to), and swims toward the best of it. It divides as soon as it can and goes through the editor, buying nothing, so wild species
// evolve between generations as they do in play.
//   node tools/play.mjs                             every start, 8 seeds of 5 minutes each
//   node tools/play.mjs sulfur fermenter            only these starts
//   node tools/play.mjs --seeds 20 --secs 600       more seeds, longer games
//   node tools/play.mjs --root ../other-checkout    the same games in another copy of the game
//   node tools/play.mjs --vs ../other-checkout      both copies, the same games side by side, to compare two versions
//   node tools/play.mjs --jobs 2                    at most two games at once (default: one per CPU)
//   node tools/play.mjs --fresh                     play every game again, even those the cache remembers
// For each start: the mean time to the first division, the divisions and deaths over all its games, and each game's first division
// (a dash where there was none, counted as the whole game in the mean). 45 s is as fast as any cell can grow.
//
// Every game is the same each time it is played: its own seeded randomness, in a fresh copy of the game's modules, and the planet's
// slow work (Planet.work) done in full each time rather than as much as a few milliseconds allow. That is what a fast enough computer
// does, and it keeps a game from playing differently when the computer is busy. So a change that should change nothing can be checked
// in one run: the numbers are the same, or something changed. Different seeds still differ, so compare means over several seeds.
//
// Games are spread over every CPU, and each game's result is cached under the bot's code, the game's js/, the game's settings and Node's
// version: a game already played with exactly that code is not played again. With --vs the copy that has not changed costs nothing
// after its first run. The cache is in $PLAY_CACHE, or prokaryote-play in the temporary directory.
import { resolve, dirname, join } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';
import { availableParallelism, tmpdir } from 'os';

const me = fileURLToPath(import.meta.url);
const load = (root, f) => import(pathToFileURL(resolve(root, 'js', f)).href);

// mulberry32, as in util.js, kept here so that an older copy of the game is played with the same randomness
function rng(s) {
  let a = 2166136261; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); }
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// A worker plays one copy of the game, game after game, so that the JIT's work is done once. Before each game it puts back the only
// thing a game leaves behind in the game's modules, the count species are numbered by (species.js), which places cells (World.furnish),
// so that a game plays the same whichever games went before it.
async function worker(root) {
  performance.now = () => 0; // Planet.work stops when its few milliseconds run out; a clock that stands still lets it finish every time
  const [{ Game }, { comfort, byLight }, { IX }, { setNextId }] = await Promise.all(['game.js', 'cell.js', 'chem.js', 'species.js'].map(f => load(root, f)));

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

  function game({ start, seed, secs }) {
    setNextId?.(1);
    Math.random = rng(`play${seed}/random`); // the cells' jiggling and choices, so that a game can be played again
    const g = new Game({ start, seed: 'play' + seed, name: 'Bot' }), w = g.world, dt = 1 / 30; let first = null, divs = 0, deaths = 0;
    for (let t = 0; t < secs / dt; t++) {
      if (t % 8 === 0) steer(w, w.player); // four times a second, about as often as a person corrects course
      w.step(dt);
      if (w.player.dead) { deaths++; g.rebirth(); }
      if (w.player.grow >= 1 && g.divide()) { if (first === null) first = t * dt; g.closeEditor(); divs++; }
    }
    return { first, divs, deaths };
  }
  parentPort.on('message', job => parentPort.postMessage(game(job)));
  parentPort.postMessage('ready');
}

if (!isMainThread) await worker(workerData.root);
else {
  const args = process.argv.slice(2), flag = k => { const i = args.indexOf(k); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
  const root = resolve(opt('--root', resolve(dirname(me), '..'))), vsArg = opt('--vs', null), vs = vsArg && resolve(vsArg);
  const seeds = +opt('--seeds', 8), secs = +opt('--secs', 300), jobs = Math.max(1, +opt('--jobs', availableParallelism())), fresh = flag('--fresh');
  const roots = vs ? [root, vs] : [root];
  const kinds = await Promise.all(roots.map(r => load(r, 'parts.js').then(m => m.STARTS.map(s => s.id))));
  const starts = args.length ? args : kinds[0];
  const unknown = starts.filter(id => !kinds[0].includes(id));
  if (unknown.length) { console.error(`No start called ${unknown.join(', ')}. The starts are: ${kinds[0].join(', ')}.`); process.exit(1); }

  // What a game's result depends on: this bot, the game's code, the game's settings, and Node, whose Math.sin and the like may change
  const cache = process.env.PLAY_CACHE || join(tmpdir(), 'prokaryote-play'); mkdirSync(cache, { recursive: true });
  const code = r => { const h = createHash('sha256').update(process.version).update(readFileSync(me)); for (const f of readdirSync(join(r, 'js')).filter(f => f.endsWith('.js')).sort()) h.update(f + '\0').update(readFileSync(join(r, 'js', f))); return h.digest('hex'); };
  const codes = roots.map(code), key = (v, start, seed) => join(cache, createHash('sha256').update(JSON.stringify([codes[v], start, seed, secs])).digest('hex').slice(0, 32) + '.json');
  const remembered = f => { if (fresh) return null; try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

  // Every game of every start in every copy, as many at once as there are jobs. Each job keeps a worker for each copy it has played.
  const queue = [], slots = Array.from({ length: jobs }, () => ({ job: null, workers: [] })), t0 = Date.now(); let cached = 0, played = 0;
  const hire = (slot, v) => slot.workers[v] ||= new Promise((ok, no) => {
    const wk = new Worker(me, { workerData: { root: roots[v] } });
    wk.once('message', () => ok(wk)).once('error', no);
    wk.on('error', e => slot.job && slot.job.no(new Error(`${slot.job.start} seed ${slot.job.seed} in ${roots[v]}: ${e.stack || e}`)));
    wk.on('message', res => { if (res === 'ready') return; const j = slot.job; slot.job = null; played++; writeFileSync(j.f, JSON.stringify(res)); j.ok(res); run(); });
  });
  const run = () => {
    for (const slot of slots) {
      if (slot.job || !queue.length) continue;
      const i = Math.max(0, queue.findIndex(j => slot.workers[j.v])), j = (slot.job = queue.splice(i, 1)[0]); // a copy it has warm, if it can
      hire(slot, j.v).then(wk => wk.postMessage({ start: j.start, seed: j.seed, secs }), j.no);
    }
  };
  const play = (v, start, seed) => {
    const f = key(v, start, seed), got = remembered(f);
    if (got) { cached++; return Promise.resolve(got); }
    return new Promise((ok, no) => queue.push({ v, start, seed, f, ok, no }));
  };
  const results = starts.map(id => roots.map((r, v) => (kinds[v].includes(id) ? Promise.all(Array.from({ length: seeds }, (_, s) => play(v, id, s))) : null)));
  run();

  const line = (label, games) => {
    if (!games) return `${label}not in this copy`;
    const mean = games.reduce((m, g) => m + (g.first === null ? secs : g.first), 0) / seeds, sum = k => games.reduce((a, g) => a + g[k], 0);
    return `${label}first division ${mean.toFixed(0).padStart(4)} s   divisions ${String(sum('divs')).padStart(3)}   deaths ${String(sum('deaths')).padStart(2)}   ${games.map(g => (g.first === null ? '-' : g.first.toFixed(0))).join(' ')}`;
  };
  console.log(vs ? `${seeds} games of ${secs} s for each start, ${root} against ${vs}` : `${root}: ${seeds} games of ${secs} s for each start`);
  for (const [i, id] of starts.entries()) {
    const [a, b] = await Promise.all(results[i]);
    console.log(line(id.padEnd(13), a));
    if (vs) console.log(line('  vs'.padEnd(13), b));
  }
  const s = Math.round((Date.now() - t0) / 1000);
  console.log(`${played} games played in ${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s on ${jobs} jobs` + (cached ? `, ${cached} from the cache (${cache}; --fresh to play them again)` : ''));
  process.exit(0); // the workers would wait for more games
}
