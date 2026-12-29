// Fresh nutrients released into water are available to everybody. A cell
// with the right enzyme can also open a flake. Only a tether gives it a
// private share. The forecast below reads the food supply, never spends it.
import { AA, GLC, FA, NUC, GROWS, drawRate, fit } from './cell.js';
import { HOLDS } from './chem.js';
import { AGENTS } from './parts.js';

// Keep the order of the original debris save slots.
export const FLAKE = { protein: AA, sugar: GLC, membrane: FA, dna: NUC };
export const flakeEnzyme = { protein: 'protease', sugar: 'glycosidase', membrane: 'lipase', dna: 'nuclease' };
export const SEARCH = 14, MIN_FLAKE = 2, LINGER = 2.5, PLUME = 2.6, TETHER = 11, SHARE = 0.5;

export function appetite(c, k) {
  const ph = c.sp.ph, i = FLAKE[k], cost = AGENTS[flakeEnzyme[k]].cost;
  const hunger = 1 - c.st[i] / ph.caps[i];
  return hunger >= 0.15 && c.st[AA] >= cost.aa && c.atp >= cost.atp + GROWS * ph.atpCap ? hunger : 0;
}

// One shot split across all copies of the same secretor.
export function shot(sec, T, pH) {
  const f = sec.at.map(a => fit(a.p, T, pH));
  const go = f.map(x => 0.6 + 0.4 * x), all = go.reduce((s, x) => s + x, 0);
  const power = i => sec.at[i].p.power * (0.35 + 0.65 * f[i]) * go[i] / all;
  return { power, dose: go.reduce((sum, _, i) => sum + power(i), 0), cooldown: 0.9 / all };
}

// The effective volume at the centre of World.pour's Gaussian spill.
export function flakeFood(k, density, mass, grid) {
  return { k, density, mass, volume: HOLDS[FLAKE[k]] * Math.PI * (PLUME / grid) ** 2 };
}

// Sample a lineage's search area once per evolutionary assessment. A
// single scrap in reach of several siblings still only supplies one meal.
export function nearbyFlakes(cells, flakes, grid) {
  const found = new Map();
  if (!cells[0]?.st) return []; // map and editor probes are points, not cells
  for (const f of flakes) {
    if (f.m < MIN_FLAKE || !cells.some(c => !c.dead &&
        (c.x - f.x) ** 2 + (c.y - f.y) ** 2 <= SEARCH ** 2 && appetite(c, f.k))) continue;
    const a = found.get(f.k) || { k: f.k, n: 0, m: 0 };
    a.n++; a.m += f.m; found.set(f.k, a);
  }
  const area = cells.length * Math.PI * SEARCH ** 2;
  return Array.from(found.values(), a => flakeFood(a.k, a.n / area, a.m / a.n, grid));
}

// Optimistic catch at the centre of the Gaussian spill. The released
// amount must diffuse through the same transporters as ordinary food.
export function catchRate(ph, at, speed, drew) {
  if (!speed || !ph.sec.length || !at.flakes?.length) return;
  let supply, work = 0, busy = 0, aa = 0;
  for (const { k, density, mass, volume } of at.flakes) {
    const sec = ph.sec.find(s => s.p.agent === flakeEnzyme[k]);
    if (!sec) continue;
    const i = FLAKE[k], cost = AGENTS[sec.p.agent].cost;
    const released = ph.reach ? Math.min(mass, TETHER * shot(sec, at.T, at.pH).dose) : mass;
    const direct = ph.reach ? released * SHARE : 0;
    const capture = -Math.expm1(-drawRate(ph, i) * LINGER / volume);
    const meal = Math.min(ph.caps[i], direct + (released - direct) * capture);
    // Encounters per second of search. Handling one prevents searching
    // for another. The live firing cooldown is shorter than this pause.
    const encounters = 2 * SEARCH * speed * density;
    (supply ??= new Float64Array(drew.length))[i] += encounters * meal;
    busy += encounters * LINGER;
    work += encounters * cost.atp;
    aa += encounters * cost.aa;
  }
  if (!supply) return;
  for (let i = 0; i < supply.length; i++) supply[i] = drew[i] + supply[i] / (1 + busy);
  return { supply, work: work / (1 + busy), aa: aa / (1 + busy) };
}
