// Compounds over a game, biome by biome: runs the live world headless in each biome's home region, with its wild species, for a
// game's worth of generations, and records how much of each compound the water holds.
//   node tools/compounds.mjs [out.json] [--gens 24] [--gen-s 90] [--seed pool] [--biomes mud,seep]
//
// The window sits still on the middle of the biome's nearest region, as if the player stayed home; the player's own lineage is
// left out, so what changes the water is wild life alone. Every gen-s seconds wild species evolve, as they do each time the player
// divides (World.evolve), and the ring they draw complexes from climbs as it does in a game (ringAt in game.js). What life does to
// the region's water and to the air (planet.js) moves the resting water the window drifts back to: rest, sampled with the rest.
import { writeFileSync } from 'fs';
import { World, GX, GY } from '../js/world.js';
import { BIOMES } from '../js/biomes.js';
import { CHEM, NF, HOLDS } from '../js/chem.js';
import { Rng } from '../js/util.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'compounds.json';
const GENS = +arg('gens', 24), GEN_S = +arg('gen-s', 90), SEED = arg('seed', 'pool'), ONLY = arg('biomes', '');
const DT = 1 / 40, EVERY = 1; // the game steps at 1/40 s; a sample every second
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // as in game.js

// Mean of a field over the window, in concentration units
const mean = A => { let s = 0; for (let k = 0; k < A.length; k++) s += A[k]; return s / A.length; };

function run(b) {
  Math.random = Rng(SEED + '/random/' + b.id); // cells' jiggling and choices, so that a run can be repeated
  const w = new World(SEED + '/' + b.id, b.id), site = w.land.site(0, 0);
  w.eye = { x: site.x, y: site.y }; w.focus(site.x, site.y); w.populate(0);
  const t = [], c = Array.from({ length: NF }, () => []), base = w.B.map(mean), rest = Array.from({ length: NF }, () => []), air = []; // base: the resting water at the start
  const cells = [], stored = Array.from({ length: NF }, () => []), gens = [];
  const census = () => { // who lives here, and what they run
    const sp = new Map(); for (const q of w.cells) sp.set(q.sp, (sp.get(q.sp) || 0) + 1);
    return [...sp].map(([s, n]) => ({ name: s.name, n, rx: s.g.items.filter(i => i.p.type === 'enzyme').map(i => i.p.rx) })).sort((a, z) => z.n - a.n);
  };
  let gen = 1, next = GEN_S, sample = 0, time = 0;
  gens.push({ gen, t: 0, ring: 0, species: census() });
  const total = GENS * GEN_S;
  while (time < total - 1e-9) {
    w.step(DT); time += DT;
    if (time >= sample - 1e-9) {
      sample += EVERY; t.push(+time.toFixed(2)); cells.push(w.cells.length); air.push(+w.planet.air.c[CHEM.findIndex(q => q.id === 'o2')].toFixed(5));
      for (let i = 0; i < NF; i++) {
        c[i].push(+mean(w.F[i]).toFixed(5)); rest[i].push(+mean(w.B[i]).toFixed(5));
        let s = 0; for (const q of w.cells) s += q.st[i]; stored[i].push(+(s / HOLDS[i] / (GX * GY)).toFixed(5)); // held in cells, as concentration over the window
      }
    }
    if (time >= next - 1e-9 && gen < GENS) {
      const ring = ringAt(gen); w.evolve(ring); gen++; next += GEN_S;
      gens.push({ gen, t: +time.toFixed(2), ring, species: census() });
    }
  }
  return { id: b.id, name: b.name, T: b.T, pH: b.pH, light: b.light, base, t, c, rest, air, stored, cells, gens };
}

const list = BIOMES.filter(b => !ONLY || ONLY.split(',').includes(b.id)), res = [];
for (const b of list) {
  const t0 = Date.now(); res.push(run(b));
  console.error(`${b.name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
writeFileSync(out, JSON.stringify({ seed: SEED, gens: GENS, genS: GEN_S, compounds: CHEM.slice(0, NF).map(c => ({ id: c.id, name: c.name, short: c.short, col: c.col })), biomes: res }));
console.error('wrote ' + out);
