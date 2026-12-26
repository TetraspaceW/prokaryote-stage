// Sample cells for palette.mjs. Claim one seed at a time so workers share the expensive webs evenly.
import { parentPort, workerData } from 'node:worker_threads';
import { IX, RX } from '../js/chem.js';
import { BIOMES } from '../js/biomes.js';
import { newSpecies, mutate, appraise } from '../js/species.js';
import { STARTS } from '../js/parts.js';
import { makeWeb } from '../js/web.js';
import { BLOCKS, ACE } from '../js/cell.js';
import { Rng } from '../js/util.js';

// A cell shows the building blocks and the acetate it makes fatty acids from, everything its complexes' reactions use or make,
// and what it stores.
const seen = parts => {
  const s = new Set(BLOCKS).add(ACE);
  for (const p of parts) {
    if (p.type === 'enzyme') for (const [i] of RX[p.rx].re.concat(RX[p.rx].pr)) s.add(i);
    if (p.type === 'micro') s.add(p.res);
  }
  // Water is the universal solvent. Its presence in a reaction should never constrain another colour.
  s.delete(IX.h2o);
  return [...s];
};
const cells = [];
let task = 0, next = Atomics.add(workerData, 0, 1);
// Wild species in every biome, in the water it had in the Archean, where games start, and in today's, each as the fittest of what it
// could be: the one that would copy itself soonest there
for (const b of BIOMES) for (const [then, c] of [['', b.c], ['/archean', b.start]]) for (let k = 0; k < 30; k++) {
  if (task++ !== next) continue;
  const at = { T: b.T, pH: b.pH, light: b.light, c: Array.from(c), food: b.food }, worth = g => -appraise(g, at).t, s = newSpecies(Rng(b.id + then + '/palette/' + k), at, 2 + (k % 4), { x: 0, y: 0 }, worth);
  for (let g = 0; g < 4; g++) mutate(s, Rng(b.id + then + '/palette/' + k + '/' + g), at, 3, worth);
  cells.push(seen(s.g.items.map(it => it.p)));
  next = Atomics.add(workerData, 0, 1);
}
for (const st of STARTS) for (let k = 0; k < 8; k++) {
  if (task++ !== next) continue;
  const w = makeWeb('palette/' + k + st.id, st), rng = Rng('palette/pick/' + k + st.id), near = [];
  for (let q = -3; q <= 3; q++) for (let r = -3; r <= 3; r++) if (Math.abs(q) + Math.abs(r) + Math.abs(q + r) <= 6) {
    const p = w.tile(q + ',' + r).part; if (p.type === 'enzyme' || p.type === 'micro') near.push(p);
  }
  for (let m = 0; m < 4; m++) { const pick = st.parts.slice(); for (let j = 0; j < 2 + m; j++) pick.push(near[Math.floor(rng() * near.length)]); cells.push(seen(pick)); }
  next = Atomics.add(workerData, 0, 1);
}
parentPort.postMessage(cells);
