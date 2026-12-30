import test from 'node:test';
import assert from 'node:assert/strict';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { System } from '../js/bulk.js';
import { IX, HOLDS } from '../js/chem.js';
import { MIX, P0 } from '../js/climate.js';
import { geology, land } from '../js/geology.js';
import { globalMol, MODERN_CRUST, OCEAN, YEARS } from '../js/processes.js';

const mol = i => globalMol * HOLDS[i];
const uM = i => 1000 * mol(i) / (OCEAN.area * OCEAN.mixedMetres);
const flow = (p, name) => p.flows.find(t => t.id === name);
const close = (v, expected) =>
  assert.ok(Math.abs(v - expected) <= Math.abs(expected) * 1e-8, v + ' vs ' + expected);

test('one rock budget pays for terrestrial oxidation and unoxidised river export', () => {
  const p = planet(), rock = p.burns.find(r => r.id === 'ferrous mineral oxidation');
  const rivers = geology.processes.riverIron.sites.map(k => flow(p, k + "'s rock"));
  assert.ok(rivers.some(t => t.a === p.water.spring));
  p.crustMol.ferrous = MODERN_CRUST.ferrous;
  p.crustMol.ferric = 0;
  const annualFe = 5e12 * geology.constants.erosionPgYear / geology.constants.modernErosionPgYear;
  const h = YEARS(1e5);
  p.updateSources(h);
  // Vary trial O₂ without refreshing the frozen geological sources.
  let previous = -1;
  for (const pal of [0, 1e-8, 0.001, 0.01, 0.1, 1, 2]) {
    p.air.c[IX.o2] = pal * 0.15;
    const oxidised = -4 * rock.pace(IX.o2) * p.air.holds(IX.o2) * mol(IX.o2);
    const exported = rivers.reduce((sum, t) => sum + p.cover[t.a.id] * t.pace(IX.fe2) *
      t.a.holds(IX.fe2) * mol(IX.fe2), 0);
    close((oxidised + exported) * YEARS(1), annualFe);
    assert.ok(oxidised > previous && exported >= 0);
    if (!pal) close(oxidised, 0);
    previous = oxidised;
  }
  const oxygen = p.air.c[IX.o2] = 0.01 * 0.15;
  const system = new System(rivers.map(t => t.a), [p.air], [rock, ...rivers]);
  system.step(h);
  assert.ok(!system.skipped && rock.ran > 0);
  p.inventory.settle();
  const toSea = rivers.reduce((sum, t) => sum + p.cover[t.a.id] * t.moved[IX.fe2] * mol(IX.fe2), 0);
  assert.ok(toSea > 0);
  close(p.crustMol.ferric, 4 * (oxygen - p.air.c[IX.o2]) * p.air.holds(IX.o2) * mol(IX.o2));
  close(toSea + p.crustMol.ferric, annualFe * 1e5);
  close(MODERN_CRUST.ferrous - p.crustMol.ferrous, annualFe * 1e5);
});

test('local oxygen controls how much phosphate settling rust retains in each layer', () => {
  const p = planet();
  const ratio = geology.constants.anoxicPReleaseRatio;
  for (const [w, iron, phosphate] of [
    [p.water.open, "open's bottom", "open's rust and phosphate"],
    [p.sea, 'the sea floor', 'rust and phosphate settling'],
  ]) {
    const rust = flow(p, iron), scavenging = flow(p, phosphate);
    w.c[IX.fe3] = 10 / uM(IX.fe3);
    const settled = -rust.pace(IX.fe3) * mol(IX.fe3);
    assert.ok(settled > 0);
    for (const oxygen of [0, 8, 250]) {
      w.c[IX.o2] = oxygen / uM(IX.o2);
      const retained = 1 - ratio / (1 + ratio) * 8 / (8 + oxygen);
      for (const dissolved of [0, 0.06, 1000]) {
        w.c[IX.pho] = dissolved / uM(IX.pho);
        const loading = 0.042 * dissolved;
        close(-rust.pace(IX.fe3) * mol(IX.fe3), settled);
        close(-scavenging.pace(IX.pho) * mol(IX.pho) / settled, retained * loading / (1 + loading));
      }
    }
    w.c[IX.fe3] = 0;
    close(scavenging.pace(IX.pho), 0);
  }
});

test('phosphate that escapes burial stays in the water without a second source or an oxygen debit', () => {
  const settle = oxygen => {
    const p = planet(), w = p.sea;
    const rust = flow(p, 'the sea floor'), phosphate = flow(p, 'rust and phosphate settling');
    w.c.fill(0);
    w.c[IX.fe3] = 10 / uM(IX.fe3);
    w.c[IX.pho] = 1 / uM(IX.pho);
    w.c[IX.o2] = oxygen / uM(IX.o2);
    const fe = w.amount(IX.fe3), P = w.amount(IX.pho);
    const system = new System([], [w], [rust, phosphate]);
    system.step(YEARS(1));
    assert.ok(!system.skipped);
    close(w.amount(IX.fe3) - fe, rust.moved[IX.fe3]);
    close(w.amount(IX.pho) - P, phosphate.moved[IX.pho]);
    close(w.c[IX.o2] * uM(IX.o2), oxygen);
    return {iron: -rust.moved[IX.fe3], buried: -phosphate.moved[IX.pho]};
  };
  const low = settle(0), high = settle(250);
  close(low.iron, high.iron);
  assert.ok(low.buried > 0 && high.buried > low.buried);
});

test('river input and Fe-enhanced clay burial share one ice-free continental budget', () => {
  const p = planet();
  const annual = (name, i) => (name !== 'rock' ? geology.processes.detritalPhosphate :
    i === IX.pho ? geology.processes.riverPhosphate : geology.processes.riverIron).sites.reduce((sum, k) =>
    sum + p.cover[k] * flow(p, k + "'s " + name).pace(i) * p.water[k].holds(i) * mol(i) * YEARS(1), 0);
  assert.ok(annual('rock', IX.fe2) > 0);
  p.crustMol.ferrous = 0;
  p.updateSources(0.5);
  close(annual('rock', IX.fe2), 0);
  for (const [age, kelvin] of [[4200, 290], [2200, 290], [2200, 260]]) {
    p.t = YEARS((4200 - age) * 1e6);
    p.climate.T.fill(kelvin);
    p.forcing();
    p.updateSources(0);
    const exposure = land(age) / land(0) * (1 - p.climate.ice);
    close(annual('rock', IX.pho), 20e9 * exposure);
    for (const [fe, pho, loss] of [[0, 32.3, 0], [20, 0, 0], [20, 3.23, 4.8e9], [20, 32.3, 48e9], [20, 100, 48e9]]) {
      for (const w of Object.values(p.water)) {
        w.c[IX.fe2] = fe / uM(IX.fe2);
        w.c[IX.pho] = pho / uM(IX.pho);
      }
      close(-annual('clay-bound phosphate', IX.pho), loss * exposure);
    }
  }
});

test('vivianite saturation and accepted burial use three Fe per two P even in phosphate excess', () => {
  const p = planet(), w = p.sea, v = p.burns.find(r => r.id === 'vivianite');
  // Hold local DIC at its reference value for this mineral assay.
  w.c[IX.co2] = p.carbonate(P0 / MIX(IX.co2));
  p.climate.feel();
  p.crustMol.ferrous = 0;
  const h = YEARS(10 / 365.25);
  p.updateSources(h);
  // At pH 7.5 and 80 µM Fe²⁺ the marine activity product crosses Ksp at 5.54 µM total P.
  close(p.acidity(), 7.5);
  const fe = w.c[IX.fe2] = 80 / uM(IX.fe2);
  w.c[IX.pho] = 5.5 / uM(IX.pho);
  close(v.pace(IX.pho), 0);
  w.c[IX.pho] = 5.6 / uM(IX.pho);
  assert.ok(v.pace(IX.pho) < 0);
  const pho = w.c[IX.pho] = 500 / uM(IX.pho);
  assert.ok(-v.pace(IX.fe2) * h <= fe);
  const system = new System([], [w], [v]);
  system.step(h);
  assert.ok(!system.skipped && v.ran > 0);
  p.inventory.settle();
  close((fe - w.c[IX.fe2]) * HOLDS[IX.fe2], 3 * v.ran);
  close((pho - w.c[IX.pho]) * HOLDS[IX.pho], 2 * v.ran);
  close(p.crustMol.ferrous, 3 * v.ran * w.depth * globalMol);
});
