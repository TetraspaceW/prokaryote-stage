// The planet's chemistry over a whole game, quickly: no cells in sight, only every biome's species by their numbers, the air
// and what they do to each other (js/planet.js), evolving between generations as in a game.
//   node tools/planet.mjs [out.json] [--gens 40] [--gen-s 90] [--seeds a,b,c] [--home shallows] [--rules 20] [--quiet] [--iron 0.1] [--volc 1.8e-4] [--air-o2 3600] [--ch4 0.1] [--kox 10] [--crust 2.5e21] [--buried 0.1]
// rules: the game's, which decide what wild species' complexes are like (from 18 they need iron, and iron's reactions join the rest)
// Prints, every few generations, oxygen in the air and in each biome; writes every 30 s of it to out.json if given.
import { writeFileSync } from 'node:fs';
import { World } from '../js/world.js';
import { BIOMES } from '../js/biomes.js';
import { CHEM, IX, NF } from '../js/chem.js';
import { MEMORY, IRON, AIR_BUF, BURN, CRUST, LIFE } from '../js/planet.js';
import { Rng } from '../js/util.js';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const out = args[0] && !args[0].startsWith('--') ? args[0] : null;
const RULES = +opt('rules', 20), GENS = +opt('gens', 40), GEN_S = +opt('gen-s', 90), SEEDS = opt('seeds', 'pool').split(','), HOME = opt('home', 'shallows'), QUIET = args.includes('--quiet');
IRON.start = +opt('iron', IRON.start); IRON.volc = +opt('volc', IRON.volc); AIR_BUF.o2 = +opt('air-o2', AIR_BUF.o2); AIR_BUF.ch4 = +opt('ch4', AIR_BUF.ch4); BURN.air = +opt('kox', BURN.air); CRUST.mol = +opt('crust', CRUST.mol); LIFE.buried = +opt('buried', LIFE.buried); // to try other amounts
const ringAt = gen => (gen > 0 ? 1 + Math.floor(gen * 0.6) : 0); // as game.js
const r3 = v => +v.toPrecision(3);

const runs = [];
for (const seed of SEEDS) {
  Math.random = Rng(seed + '/random');
  const w = new World(seed, HOME), P = w.planet; w.rules = RULES; const t0 = performance.now(), rows = [];
  const kinds = (k, f, pop) => { const l = w.life.get(k); return l ? l.list.filter(f).reduce((a, s) => a + (pop ? s.pop : 1), 0) : 0; }; // species, or with pop their cells
  const snap = gen => ({
    t: Math.round(P.t), gen, air: Object.fromEntries(MEMORY.filter(i => CHEM[i].gas).map(i => [CHEM[i].id, r3(P.air.c[i])])), red: r3(P.red), into: r3(P.into ? P.into[IX.o2] : 0), rust: r3(P.rusted || 0), crust: r3(P.k.crust), sea: r3(P.k.sea),
    climate: { ago: Math.round(P.climate.ago(P.t)), T: +(P.climate.Tm - 273.15).toFixed(2), co2: +P.climate.p.toPrecision(4), ch4: +P.climate.m.toPrecision(3), ice: +P.climate.ice.toFixed(3), edge: Math.round(P.climate.edge), dT: Object.fromEntries(Object.entries(P.climate.at).map(([k, v]) => [k, +v.dT.toFixed(2)])) },
    b: Object.fromEntries(BIOMES.map(b => [b.id, Object.fromEntries(MEMORY.map(i => [CHEM[i].id, r3(w.land.chem[b.id][i])]))])),
    oxy: Object.fromEntries(BIOMES.map(b => [b.id, kinds(b.id, s => s.g.items.some(it => it.p.rx === 'co2+h2o>glc+o2'))])),
    aer: Object.fromEntries(BIOMES.map(b => [b.id, kinds(b.id, s => s.g.items.some(it => it.p.rx && /\+o2>/.test(it.p.rx)))])),
    cells: Object.fromEntries(BIOMES.map(b => [b.id, Math.round(kinds(b.id, () => true, true))])),
  });
  for (const b of BIOMES) { P.t = P.next; P.work(1e9); } P.t = 0; rows.push(snap(1)); // every biome settled from the start
  for (let gen = 1; gen <= GENS; gen++) {
    for (let t = 0; t < GEN_S; t += 0.5) { P.step(0.5); if (t % 10 === 0) P.work(1e9); if ((t + 0.5) % 30 === 0) rows.push(snap(gen + (t + 0.5) / GEN_S)); }
    w.ring = ringAt(gen); P.evolve([0.08, 0.53]); P.work(1e9);
    if (!QUIET && (gen % 4 === 0 || gen === 1)) {
      const s = rows[rows.length - 1], top = ['shallows', 'open', 'ice', 'spring', 'soda', 'mud', 'smoker'];
      console.log(`${seed} gen ${String(gen).padStart(2)}  air O2 ${s.air.o2.toFixed(3)} CO2 ${s.air.co2.toFixed(3)} CH4 ${s.air.ch4.toFixed(3)}  iron ${s.red.toFixed(3)} rust ${(s.rust * 1e4).toFixed(2)}e-4 | O2 ` + top.map(k => k.slice(0, 5) + ' ' + s.b[k].o2.toFixed(3)).join(' ') + ` | oxy ${Object.values(s.oxy).reduce((a, b) => a + b)} aer ${Object.values(s.aer).reduce((a, b) => a + b)}`);
    }
  }
  console.log(`${seed}: ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  runs.push({ seed, home: HOME, cover: P.cover, rows });
}
if (out) writeFileSync(out, JSON.stringify({ gens: GENS, genS: GEN_S, start: Object.fromEntries(BIOMES.map(b => [b.id, Object.fromEntries(MEMORY.map(i => [CHEM[i].id, b.start[i]]))])), runs }));
