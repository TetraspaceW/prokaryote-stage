import test from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../js/util.js';
import { IX, NF, HOLDS } from '../js/chem.js';
import { MIN_COPY_SECONDS, ReactionSum, biomass, cruise, cruiseCost, drawRate, exchange, express,
  exchangePhenotype, feedingSquares, live, newCell, unlaid, waterRate, enzymeAt } from '../js/cell.js';
import { newSpecies, mutate } from '../js/species.js';
import { BARE_WALL, makePart } from '../js/parts.js';
import { SUN } from '../js/biomes.js';
import { enzymeGenome } from './fixtures/cells.mjs';

// Use the swimming interface, all solutes and an explicit refill after
// each tick. This exercises uptake and enzyme pricing independently of
// the pond's precomputed habitat and reduced set of channels.
function reference(ph, at, recipe) {
  const dt = 0.25, v = cruise(ph, at), work = cruiseCost(ph, at);
  const c = newCell({ g: ph.g, ph }, 0, 0, () => 0.5);
  const local = at.c.slice(), q = HOLDS.map(n => n * feedingSquares(ph));
  const back = q.map((n, i) => Math.exp(-waterRate(ph, i, v) * dt / n));
  const env = { ...at, conc: i => local[i], avail: i => local[i] * q[i],
    give(i, n) { if (n < 0) local[i] = Math.max(0, local[i] + n / q[i]); } };
  const throttles = ph.enz.map(e => enzymeAt(e, at.T)).some(e => !e.wanted && (e.E <= 0 || e.light));
  c.st.fill(0);
  const { body, copyATP } = recipe || biomass(ph);
  const draw = new Float64Array(NF);
  for (let i = 0; i < NF; i++) draw[i] = drawRate(ph, i, v);
  let t0 = 30, end = 70, whole = false, reactions;
  const finish = () => reactions.exchange(end - t0, c.intact > 0.12 ? 1 / MIN_COPY_SECONDS : 0,
    body, ph.keepUp + work, 0, copyATP, { draw, c: at.c });
  const count = t => { reactions = new ReactionSum(); t0 = t; };
  for (let t = 0; t < end; t += dt) {
    if (c.grow >= 1) {
      for (let i = 0; i < NF; i++) c.st[i] *= 0.5;
      c.atp *= 0.5; unlaid(c);
      if (whole) { end = t; break; }
      if (t >= 5 && end === 70) { count(t); end = 120; whole = true; }
    }
    if (!reactions && t >= t0) count(t);
    live(c, env, dt, { work, reactions });
    for (let i = 0; i < NF; i++) local[i] = at.c[i] + (local[i] - at.c[i]) * back[i];
    if (c.hp <= 0) return new ReactionSum().exchange(1, 0, body, 0, t + dt);
    if (t + dt === 70 && !whole && c.atp > ph.atpCap * 0.7 && ph.keepUp + work > 0 &&
        throttles && finish().starve) {
      t0 = 70 + dt * Math.min(4096, Math.ceil(2 * ph.atpCap / ((ph.keepUp + work) * dt)));
      end = t0 + 40;
      reactions = null;
    }
  }
  const measured = finish();
  // The full swimmer can also have incidental leakage of an unused
  // solute. The assay never samples those channels. Their net flux,
  // all reactions and every actual input or product must still agree.
  const release = measured.release.map((v, i) => ph.assayInputs.includes(i) ? v : 0);
  return Object.assign(measured.slice(), measured, { release });
}

function water(r, light) {
  const c = new Float64Array(NF);
  for (let i = 0; i < NF; i++) c[i] = r() < 0.3 ? 0 : r() ** 3 * 2;
  return { c, T: 5 + r() * 70, pH: 5 + r() * 5, light };
}

test('the pond assay agrees with a swimmer in replenished water across genomes and habitats', () => {
  const r = Rng('assay equivalence');
  let cases = 0, grew = 0, died = 0;
  for (let n = 0; n < 24; n++) {
    const at = water(r, n % 3 ? SUN * r() : 0);
    const producer = n % 2 === 0;
    const sp = newSpecies(r, at, 2, { k: 'open', x: 0, y: 0 }, g => exchange(g, at).rate, producer, n % 4 === 0);
    // Mutants carry motors, secretors and walls that change work and drag.
    for (let k = 0; k < 3; k++) mutate(sp, r, at, 3, () => r());
    // Water that unfolds its complexes kills it within the assay.
    const hostile = { ...at, T: at.T + 45, pH: at.pH > 7 ? 2.5 : 11.5 };
    for (const g of [sp.g, ...sp.g.items.length > 2 ? [{ ...sp.g, items: sp.g.items.slice(1) }] : []]) {
      const ph = express(g);
      for (const recipe of [undefined, biomass(ph, express(sp.g))]) for (const there of [at, hostile]) {
        const fast = exchangePhenotype(ph, there, recipe), slow = reference(ph, there, recipe);
        assert.deepStrictEqual(fast, slow);
        cases++;
        if (fast.rate > 0) grew++;
        if (fast.died) died++;
      }
    }
  }
  // Exercise growing, starving and dying cells, not just one outcome.
  assert.ok(cases >= 96 && grew > 0 && died > 0 && grew + died < cases, `${cases} ${grew} ${died}`);
});

test('cyclic phototrophs and ATP-paid enzymes take the same paths as live()', () => {
  for (const [rx, source] of [['co2+h2o+h2s>glc+so4', 'light'], ['co2+fe2+h2o>fe3+glc', 'light'], ['glc+nh3>aa+h2o', 'atp']]) {
    const g = enzymeGenome(rx, { source, wall: { type: 'peptidoglycan', nm: 4 } });
    g.items.push({ p: enzymeGenome('glc>ch4+co2').items[0].p, s: 0.2 });
    const ph = express(g);
    for (const light of [0, SUN / 3, SUN]) {
      const c = new Float64Array(NF).fill(0.4);
      c[IX.o2] = 0;
      const at = { c, T: 25, pH: 8, light };
      assert.deepStrictEqual(exchangePhenotype(ph, at), reference(ph, at));
    }
  }
});

test('ATP-limited purchases and starvation take the same paths as live()', () => {
  // An ATP-paid aa synthase that a fermenter feeds runs into its reserve.
  const enzyme = ([rx, source, size, rate, s]) => ({ p: makePart('enzyme', { rx, source, T: 25, pH: 8, size, rate }, Rng(rx)), s });
  const items = [['co2+h2o+nh3>aa+o2', 'atp', 3.5, 3.8, 0.45], ['fa+h2o+n2o>aa+nh3', undefined, 2, 1, 0.21],
    ['glc+no2+pho>co2+h2o+nuc', undefined, 3.9, 4.1, 0.48]].map(enzyme);
  const motor = k => ({ p: makePart('movement', { ring: 3, T: 25, pH: 8 }, Rng('motor ' + k)), s: 0.5 });
  for (const motors of [0, 4]) {
    const ph = express({ items: [...items, ...Array.from({ length: motors }, (_, k) => motor(k))], wall: { ...BARE_WALL }, extra: 0 });
    for (const fill of [0.1, 0.4, 1]) {
      const at = { c: new Float64Array(NF).fill(fill), T: 25, pH: 8, light: 0 };
      assert.deepStrictEqual(exchangePhenotype(ph, at), reference(ph, at));
    }
  }
  // Swimmers in thin water spend their ATP faster than they make it.
  const r = Rng('assay starvation 9');
  let died = 0;
  for (let n = 0; n < 8; n++) {
    const at = water(r, n % 3 ? SUN * r() : 0);
    const sp = newSpecies(r, at, 2, { k: 'open', x: 0, y: 0 }, g => exchange(g, at).rate, n % 2 === 0, false);
    const g = { ...sp.g, items: [...sp.g.items] };
    for (let k = 3 + Math.floor(r() * 9); k > 0; k--) g.items.push({ p: makePart('movement', { ring: 3, T: at.T, pH: at.pH }, r), s: 0.5 });
    const ph = express(g);
    for (const there of [at, { ...at, c: at.c.map(v => v * r() ** 4) }]) {
      const fast = exchangePhenotype(ph, there);
      assert.deepStrictEqual(fast, reference(ph, there));
      if (fast.died) died++;
    }
  }
  // Some starve to death, which is when the harm done by starving shows.
  assert.ok(died > 0);
});
