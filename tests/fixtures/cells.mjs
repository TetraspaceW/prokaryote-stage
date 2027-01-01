import assert from 'node:assert/strict';
import { NF } from '../../js/chem.js';
import { BARE_WALL, makePart } from '../../js/parts.js';
import { dress } from '../../js/species.js';
import { Rng } from '../../js/util.js';

// Skip the web search when exercising an already generated game or save.
export const webSeed = 'fixture-web';

// A single enzyme at its optimum, independent of the playable starting builds.
export function enzymeGenome(rx, { source, wall = BARE_WALL } = {}) {
  const p = makePart('enzyme', { rx, source, T: 25, pH: 8, size: 2, rate: 2 }, Rng(rx));
  return { items: [{ p, s: 0.5 }], wall: { ...wall }, extra: 0 };
}

export function antenna() {
  return { p: makePart('antenna', { T: 25, pH: 8, size: 1, ant: 2 }, Rng('light')), s: 0.2 };
}

export function richWater() {
  return { c: new Float64Array(NF).fill(1), T: 25, pH: 8, light: 1 };
}

// A small, distinct cohort for tests that need residents but aren't selecting founders.
export function fermenter(w, k, id = -1) {
  const { x, y } = w.planet.near[k];
  return dress({ id, name: 'Test ' + id, g: enzymeGenome('glc>ch4+co2'),
    home: { k, x, y, T: 25, pH: 8 }, hue: 0, nerve: 0, pop: 16 }, w.rng);
}

// Propose one specific new enzyme. Still require a viable proposal in the real pool.
export function proposeEnzyme(rx) {
  let first = true;
  return Object.assign(() => {
    if (!first) return 0.99; // don't duplicate a resident enzyme
    first = false;
    return 0; // gain a complex
  }, Rng(rx), {
    weighted(items, weight) {
      if (items.includes('enzyme')) return 'enzyme';
      const target = items.find(r => r.key === rx);
      assert.ok(target && weight(target) > 0, rx + ' must be available');
      return target;
    },
    pick: items => items.at(-1),
  });
}
