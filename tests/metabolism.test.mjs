import test from 'node:test';
import assert from 'node:assert/strict';
import { BIOME } from '../js/biomes.js';
import { IX, QUANTUM, REACTIONS, RX, energyAt, ownEnergyAt } from '../js/chem.js';
import { STARTS, facts } from '../js/parts.js';
import { express, live, newCell, payment } from '../js/cell.js';
import { equation, processes, reading } from '../js/metabolism.js';

const start = STARTS.find(s => s.id === 'acetogen');

// Hold food, pH and ATP stores steady so only the temperature changes between trials.
function atVent(part, T) {
  const g = { items: start.put.map(([, s]) => ({ p: part, s })), wall: start.wall, extra: 0 };
  const ph = express(g), c = newCell({ g, ph }, 0, 0);
  const env = { ...BIOME.alkaline, T, conc: i => BIOME.alkaline.c[i], avail: () => Infinity, give() {} };
  c.st[IX.co2] = 14;
  c.st[IX.h2] = 11;
  c.atp = 12;
  live(c, env, 1 / 40, { trace: true });
  const [row] = processes(ph);
  const [inputs] = equation(row.rx, row.source).split('→');
  assert.doesNotMatch(inputs, /ATP/);
  return reading(c, row, env).made;
}

test('vent heat slows the starting Wood–Ljungdahl complexes without charging ATP', () => {
  const part = start.parts[0];
  const ideal = atVent(part, part.T), warm = atVent(part, 66);
  assert.ok(ideal > warm && warm > 0);
  // A variant adapted to the hotter water used to show "+ ATP" and idle indefinitely.
  const hot = { ...part, T: 66 };
  assert.ok(atVent(hot, 66) > 0);
  assert.ok(Object.fromEntries(facts(hot)).Releases);
});

test('temperature cannot reverse the ATP balance of a reaction', () => {
  for (const r of REACTIONS) {
    const step = QUANTUM * r.norm;
    const banks = r.E + r.toll <= -step;
    for (let T = 4; T <= 112; T++) {
      const energy = energyAt(r, T);
      assert.ok(banks ? energy <= -step : energy >= step, r.key + ' at ' + T + ' °C');
    }
  }
});

test('the minimum applies equally to making and breaking down acetate', () => {
  const forward = RX['co2+h2>ace+h2o'], reverse = RX['ace+h2o>co2+h2'];
  assert.equal(energyAt(forward, 60), ownEnergyAt(forward, 60));
  assert.equal(energyAt(forward, 66), -QUANTUM * forward.norm);
  assert.equal(energyAt(reverse, 66), -energyAt(forward, 66));
  assert.equal(payment({ rx: reverse.key, source: 'light', T: 66 }), 'light');
});

test('near-neutral reactions still require ATP and uphill reactions still pay for shielding', () => {
  const r = RX['co2+h2>glc+h2o'];
  assert.equal(energyAt(r, 66), QUANTUM * r.norm);
  assert.equal(payment({ rx: r.key, source: 'light', T: 66 }), 'ATP');
  const photo = RX['co2+h2o>glc+o2'];
  assert.ok(photo.toll > 0);
  assert.equal(energyAt(photo, 25), photo.E + photo.toll);
});
