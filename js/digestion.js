// Fresh nutrients released into water are available to everybody. A cell
// with the right enzyme can also open a flake. Only a tether gives it a
// private share. The forecast below reads the food supply, never spends it.
import { AA, GLC, FA, NUC, GROWS, cruise, drawRate, settledExchange, fit } from './cell.js';
import { HOLDS } from './chem.js';
import { AGENTS } from './parts.js';

// Keep the order of the original debris save slots.
export const FLAKE = { protein: AA, sugar: GLC, membrane: FA, dna: NUC };
export const flakeEnzyme = { protein: 'protease', sugar: 'glycosidase', membrane: 'lipase', dna: 'nuclease' };
export const SEARCH = 14, MIN_FLAKE = 2, LINGER = 2.5, PLUME = 2.6, TETHER = 11, SHARE = 0.5;

export function appetite(c, k, recovered = 0) {
  const ph = c.sp.ph, i = FLAKE[k], cost = AGENTS[flakeEnzyme[k]].cost;
  const hunger = 1 - c.st[i] / ph.caps[i];
  return hunger >= 0.15 && c.st[AA] + recovered >= cost.aa && c.atp >= cost.atp + GROWS * ph.atpCap ? hunger : 0;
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

// Separate intact flakes before either selection or an assay. The
// standing particle inventory uses the same mass units as standing
// cells. The biological clock only converts fluxes, never densities.
export function particleDiet(at, { locked, grid, mass, stock }) {
  const c = at.c.slice(), flakes = [];
  for (const [k,i] of Object.entries(FLAKE)) {
    const amount = c[i] * locked[i];
    if (!amount) continue;
    c[i] -= amount;
    flakes.push(flakeFood(k, amount * HOLDS[i] / (grid ** 2 * mass * stock), mass, grid));
  }
  return { ...at, c, flakes, bulk:false };
}

// What a settled population exchanges with its water (settledExchange), catching flakes as it needs their food.
// The solver sees the unsplit inventory at.particles and catch rates in proportion to that same inventory, so a
// catch displaces other uses, including further sinking. Flakes seen nearby (at.flakes) give fixed catch rates.
export function feedingExchange(ph, at, recipe) {
  const speed = cruise(ph, at), food = at.particles ? particleDiet(at, at.particles) : at, feeding = {};
  if (at.particles) {
    feeding.stock = at.c;
    feeding.draw = Float64Array.from(at.c, (_, i) => drawRate(ph, i, speed) * (1 - (at.particles.locked[i] || 0)));
  }
  const graze = grazes(ph, food, speed, at.particles && at.c);
  if (graze.length) feeding.graze = graze;
  return settledExchange(ph, food, recipe, feeding);
}

// How often a grazer at speed can catch each kind of flake it digests (rate, per second), what one catch brings in
// (meal) and what firing at it costs (atp, aa). Handling one flake prevents searching for another. stock: the water
// the flakes' inventory was counted in, which scales the catch rate as the solver depletes it.
export function grazes(ph, at, speed, stock) {
  const choices = meals(ph, at, speed);
  const busy = choices.reduce((b, m) => b + m.encounters * LINGER, 0);
  return choices.map(({ i, meal, encounters, cost }) => ({ i, meal, rate: encounters / (1 + busy),
    stock: stock ? stock[i] : 0, atp: cost.atp, aa: cost.aa }));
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
function meals(ph, at, speed) {
  const choices = [];
  if (!speed || !ph.sec.length || !at.flakes?.length) return choices;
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
    choices.push({ k, i, cost, meal, encounters:2 * SEARCH * speed * density });
  }
  return choices;
}

