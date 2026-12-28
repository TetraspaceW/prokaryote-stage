import assert from 'node:assert/strict';
import test from 'node:test';
import { System } from '../js/bulk.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { IX, HOLDS, NF } from '../js/chem.js';
import { GEO, NA, MIX } from '../js/climate.js';
import { MODERN_CRUST, AIR, AIR_BUF, ABIOTIC, ROCK_MOL_YR, OCEAN, ions, solubility } from '../js/planet.js';
import { BIOME } from '../js/biomes.js';
import { geology, land } from '../js/geology.js';
import { WATERS } from '../js/hydrology.js';

const years = GEO.myr * 1e6;
const annual = (i, amount) => amount * NA * MIX(i) / AIR / years;
const close = (v, expected, tol = 1e-8) =>
  assert.ok(Math.abs(v - expected) <= tol * Math.abs(expected), v + ' vs ' + expected);
const reaction = (p, w, key) => p.burns.find(r => r.pool === w && r.key === key);
const mineral = (p, id) => p.burns.find(r => r.id === id);
const flow = (p, id) => p.flows.find(t => t.id === id);
function rates(r) {
  const f = new Float64Array(NF);
  r.flow((pool, i, amount) => { f[i] += amount / pool.holds(i); });
  return f;
}

test('atmospheric lifetimes include ozone, and oxidation stops without oxygen', () => {
  const p = planet(), c = p.air.c;
  c.fill(1e-6);
  c[IX.o2] = 0.15;
  for (const [key, i, lifetime] of [
    ['ch4+o2>co2+h2o', IX.ch4, 9.1], ['h2+o2>h2o', IX.h2, 8.3],
    ['h2s+o2>so4', IX.h2s, 3 / 365.25], ['n2o>n2+o2', IX.n2o, 120],
    ['ch4+h2o>co2+h2', IX.ch4, 27000],
  ]) close(-years * c[i] / rates(reaction(p, p.air, key))[i], lifetime);
  c[IX.o2] = 0;
  close(-years * c[IX.nh3] / rates(reaction(p, p.air, 'nh3>h2+n2'))[IX.nh3], 10);
  for (const gas of ['ch4+o2>co2+h2o', 'h2+o2>h2o', 'h2s+o2>so4'])
    assert.equal(rates(reaction(p, p.air, gas))[IX.o2], 0);
});

test('organic and pyrite weathering couple modern fluxes to atmospheric O2 and route products once', () => {
  const p = planet('oxic');
  Object.assign(p.crustMol, MODERN_CRUST);
  p.updateSources(0);
  close(AIR_BUF.o2, 0.15 * NA * MIX(IX.o2) / ((68e12 / 12 + 0.65e12 * 3.75 + 1.25e12) * years));
  assert.equal(flow(p, 'oxygen weathering rock'), undefined);
  assert.equal(flow(p, 'weathered pyrite'), undefined);
  for (const [name, demand, response, products] of [
    ['kerogen oxidation', 68e12 / 12, x => 1.334 * x / (x + 0.334), [[p.air, IX.co2, 1]]],
    ['pyrite oxidation', 1.3e12 * 15 / 8, x => 1.017 * x / (x + 0.017), [[p.sea, IX.so4, 8 / 15], [p.sea, IX.fe3, 4 / 15]]],
  ]) {
    const t = mineral(p, name);
    for (const pal of [0, 1e-8, 0.01, 0.017, 0.1, 0.334, 1, 2]) {
      p.air.c[IX.o2] = pal * 0.15;
      const expected = demand * response(pal) * geology.constants.erosionPgYear / geology.constants.modernErosionPgYear;
      const changes = [];
      t.flow((pool, i, amount) => {
        if (!pool.endless) changes.push([pool, i, annual(i, amount)]);
      });
      if (!pal) { assert.deepEqual(changes, []); continue; }
      assert.equal(changes.length, products.length + 1);
      for (const [pool, i, ratio] of [[p.air, IX.o2, -1], ...products])
        close(changes.find(([q, j]) => q === pool && j === i)[2], expected * ratio);
    }
  }
});

test('weathering accounts for solvent from accepted extents across substeps', () => {
  const p = planet('oxic'), before = p.waterMol;
  p.air.c[IX.o2] = 0.15;
  const system = new System([], [p.air, p.sea], p.weathering.map(w => w.reaction));
  system.step(0.25);
  system.step(0.25, true);
  assert.ok(!system.skipped);
  p.accountWater();
  const oxygen = name => {
    const r = mineral(p,name);
    return -annual(IX.o2, r.ran * r.of(IX.o2) / HOLDS[IX.o2]) * years;
  };
  const c = oxygen('kerogen oxidation');
  const pyrite = oxygen('pyrite oxidation') / 3.75;
  const iron = oxygen('ferrous mineral oxidation') * 4;
  assert.ok(c > 0 && pyrite > 0 && iron > 0);
  close(before - p.waterMol, 3.5 * pyrite + 1.5 * iron - c);
  // The implicit solver bounds the residual relative to the whole pool.
  close(p.air.c[IX.o2] * NA * MIX(IX.o2) + c + 3.75 * pyrite + 0.25 * iron, 0.15 * NA * MIX(IX.o2));
});

test('precipitation accounts for hydration and solvent on accepted balances, weighted by area', () => {
  const p = planet(), before = p.waterMol;
  const perPatch = NA * MIX(IX.o2) / (AIR * HOLDS[IX.o2]);
  for (const id of ['pyrite', 'pyrite from rust', 'siderite', 'vivianite', 'gypsum precipitation', 'apatite precipitation'])
    mineral(p,id).ran = 1 / p.sea.depth;
  mineral(p, "open's pyrite from rust").ran = 2;
  p.accountWater();
  close(p.waterMol - before, perPatch * (2 + 6 + 1 - 2 + 0 + 9 + p.cover.open * 2 * 6));
});

test('trace oxygen limits weathering and leaves dissolved iron for export', () => {
  const p = planet('oxic'), start = 0.15e-10;
  p.air.c[IX.o2] = start;
  const reactions = p.weathering.map(w => w.reaction);
  const system = new System([], [p.air, p.sea], reactions);
  system.step(0.5);
  assert.ok(!system.skipped && p.air.c[IX.o2] >= 0);
  assert.ok(mineral(p, 'kerogen oxidation').ran > 0 && mineral(p, 'pyrite oxidation').ran > 0);
  const iron = mineral(p, 'ferrous mineral oxidation');
  assert.ok(iron.ran > 0 && iron.ran * iron.units < 0.5 * iron.maximum());
  assert.ok(flow(p, "mud's rock").pace(IX.fe2) > 0);
  // At 10⁻¹⁰ PAL the solver uses its absolute tolerance (1e-14). Check
  // the signed balance directly, down to a thousandth of that tolerance.
  const change = reactions.reduce((sum, r) => sum + r.ran * r.of(IX.o2), 0) / (AIR * HOLDS[IX.o2]);
  assert.ok(Math.abs(p.air.c[IX.o2] - start - change) < 1e-17);
});

test('lightning fixes mol N, rain deposits the inventory once, both independent of weathering', () => {
  const p = planet(), c = p.air.c, before = AIR_BUF.o2;
  c[IX.o2] = 0.15;
  c[IX.co2] = 0.1 / MIX(IX.co2);
  c[IX.no3] = 0.01;
  try {
    AIR_BUF.o2 *= 3;
    for (const [key, atoms] of [['h2o+n2+o2>no3', 5e12 / 14], ['h2o+n2>h2+no3', 6.7e7]]) {
      const f = rates(reaction(p, p.air, key));
      close(annual(IX.no3, f[IX.no3] * AIR), atoms);
      close(f[IX.no3], -2 * f[IX.n2]);
    }
    const rain = p.flows.filter(t => t.id?.endsWith("'s rain"));
    const destinations = rain.map(t => t.a.id);
    assert.deepEqual(destinations.sort(), Object.keys(WATERS).filter(k => WATERS[k].sky).sort());
    const removed = rain.reduce((v, t) => v + t.share * t.pace(IX.no3), 0);
    close(years * 365.25 * c[IX.no3] * AIR / removed, 5);
  } finally { AIR_BUF.o2 = before; }
});

test('marine inputs and maximum synthesis yields retain the global budgets', () => {
  for (const id of ['hadean-01', 'hadean-16']) {
    // Evaluate the tabulated rates at their reference inventories and
    // submarine fraction. The Paleoproterozoic has different stocks.
    const p = planet('hadean', id);
    Object.assign(p.crustMol, MODERN_CRUST);
    p.k.exposedLand = 1;
    p.updateSources(0);
    const rock = k => flow(p, k + "'s rock");
    for (const k of ['soda', 'spring', 'acid'])
      for (const name of Object.keys(ROCK_MOL_YR)) assert.equal(rock(k).pace(IX[name]), 0);
    const gypsum = reaction(p, p.water.shallows, 'gypsum>calcium+so4');
    close(annual(IX.so4, p.cover.shallows * gypsum.pace(IX.so4)), 1.5e12);
    assert.equal(rock('shallows').pace(IX.so4), 0);
    for (const [name, mol] of Object.entries(ROCK_MOL_YR)) {
      const i = IX[name];
      // Mantle carbon and crustal inputs can arrive in separate batches.
      const direct = p.flows.reduce((sum, t) => t.flux && t.b.endless && p.water[t.a.id] === t.a
        ? sum + p.cover[t.a.id] * t.pace(i) : sum, 0);
      if (name === 'h2') {
        assert.equal(direct, 0);
        const vents = p.burns.filter(r => r.key === geology.processes.hydrogen.reaction);
        const total = vents.reduce((sum, r) => sum + r.area * r.pace(i) * r.pool.holds(i), 0);
        const exposure = p.sourceRates.find(f => f.definition.id === 'hydrogen').value;
        close(annual(i, total), mol * exposure);
      } else close(annual(i, direct), mol);
    }
    close(annual(IX.fe2, flow(p, 'hydrothermal iron').pace(IX.fe2) * p.sea.depth),
      geology.processes.hydrothermalIron.rate.molYear);
    for (const [key, yieldPerKg] of Object.entries(ABIOTIC)) {
      let total = 0;
      for (const r of p.burns.filter(r => r.key === key)) {
        const i = r.rx.prL[0][0];
        r.pool.c.fill(10);
        const f = rates(r);
        total += p.cover[r.pool.id] * annual(i, f[i] * r.pool.holds(i));
        assert.ok(f[IX.h2] < 0);
        r.pool.c[IX.h2] = 0;
        assert.equal(rates(r)[i], 0);
      }
      close(total, OCEAN.ventKgYear * yieldPerKg);
    }
  }
});

test('net vent phosphate follows deep-water draw and smoker carbon shares the volcanic budget', () => {
  const p = planet();
  const carbon = flow(p, 'smoker volcanic CO2');
  assert.equal(carbon.a, p.water.smoker);
  const smoker = annual(IX.co2, carbon.pace(IX.co2) * p.cover.smoker);
  close(smoker, 9e10);
  close(flow(p, 'volcanic CO2').annual() + smoker, geology.constants.referenceCarbon);

  const recharge = flow(p, 'hydrothermal recharge');
  const effluent = ['alkaline', 'smoker'].reduce((sum, k) =>
    sum + annual(IX.pho, flow(p, k + "'s rock").pace(IX.pho) * p.cover[k]), 0);
  close(effluent, 9e6);
  // The crust supplies the difference in nutrient-poor water. In
  // phosphate-rich water the same circulation is a net sink.
  const volume = OCEAN.area * OCEAN.mixedMetres;
  for (const molKg of [0, 5e-7, 1e-6]) {
    p.sea.c[IX.pho] = 1000 * molKg * volume / annual(IX.pho, years);
    close(-annual(IX.pho, recharge.pace(IX.pho) * p.sea.depth), molKg * OCEAN.ventKgYear);
  }
});

test('sulfide oxidation and particle removal resolve the correct physical depths', () => {
  const p = planet();
  for (const pool of [p.water.open, p.sea]) {
    const c = pool.c;
    c[IX.h2s] = 1e-5;
    c[IX.o2] = BIOME.open.c[IX.o2];
    const f = rates(reaction(p, pool, 'h2s+o2>so4'));
    close(-Math.LN2 * years * 365.25 * 24 * c[IX.h2s] / f[IX.h2s], 26);
    close(f[IX.o2], 2 * f[IX.h2s]);
    close(f[IX.so4], -f[IX.h2s]);
    const sink = flow(p, pool === p.sea ? 'the sea floor' : "open's bottom");
    c[IX.fe3] = 0.001;
    close(-years * 365.25 * c[IX.fe3] / sink.pace(IX.fe3), pool.depth * 50 / 5);
  }
});

test('marine oxidation uses dissolved food and is half as fast at 8 µM oxygen', () => {
  const p = planet(), unit = NA * MIX(IX.o2) * 1000 / (AIR * OCEAN.mixedMetres * OCEAN.area);
  for (const pool of [p.sea, ...Object.values(p.water)]) {
    for (const [key, rx] of Object.entries(geology.processes.aerobic.reactions)) {
      const r = reaction(p, pool, rx), i = IX[key];
      if (pool !== p.sea && !WATERS[pool.id].marine) {
        assert.equal(r, undefined);
        continue;
      }
      // Only the dissolved fraction reacts, while the stock includes clumps.
      const storage = pool === p.sea || key === 'ace' ? 1 : 2.5;
      pool.c[i] = 1e-14; // even traces should decay at the same specific rate
      for (const oxygen of [0, 8, 300]) {
        pool.c[IX.o2] = oxygen / unit;
        const loss = -rates(r)[i] / (years * pool.c[i]);
        close(loss, 0.045 * 365.25 * oxygen / ((oxygen + 8) * storage));
      }
    }
  }
});

test('deep aerobic recycling shares finite oxygen and returns carbon, nutrients and water', () => {
  const p = planet(), c = p.sea.c, food = [IX.glc, IX.ace, IX.aa, IX.fa, IX.nuc];
  const reactions = p.burns.filter(r => r.pool === p.sea && r.id === geology.processes.aerobic.name);
  const system = new System([], [p.sea, p.air], reactions);
  c.fill(0);
  for (const i of food) c[i] = 1e-4;
  c[IX.o2] = 0.001; // less than the 0.00415 needed to oxidise everything
  const water = p.waterMol, carbon = p.air.c[IX.co2], capacity = p.air.holds(IX.co2);
  const h = 1 / (0.045 * 365.25 * years);
  p.updateSources(h);
  system.step(h);
  assert.ok(!system.skipped);
  p.accountWater();

  // Equal inputs with the same rate lose equal amounts, including AMP
  // whose balanced reaction consumes two molecules per extent.
  const used = 1e-4 - c[IX.glc];
  assert.ok(used > 0 && c[IX.o2] >= 0);
  for (const i of food) close(1e-4 - c[i], used);
  close(0.001 - c[IX.o2], 41.5 * used);
  close(c[IX.nh3], 6 * used);
  close(c[IX.pho], used);
  close((p.air.c[IX.co2] - carbon) * capacity, 37 * used * p.sea.depth);
  close(p.waterMol - water, 24 * used * p.sea.depth * NA * MIX(IX.o2) / AIR);
});

test('oxygen diverts shared food to respiration without charging sulfate reduction twice', () => {
  const p = planet(), c = p.sea.c;
  const unit = i => NA * MIX(i) * 1000 / (AIR * OCEAN.mixedMetres * OCEAN.area);
  const floor = flow(p, 'the sea floor');
  for (const k of ['glc','ace','aa','fa','nuc']) {
    const i = IX[k];
    const r = p.burns.find(t => t.id === 'Sedimentary sulfate reduction' && t.of(i) < 0);
    c[i] = 0.001;
    c[IX.o2] = c[IX.so4] = 0;
    assert.equal(Math.abs(r.pace(i)), 0);
    c[IX.so4] = 2.6 / unit(IX.so4);
    close(r.pace(i) / floor.pace(i), 1.7 / 2);
    c[IX.o2] = 8 / unit(IX.o2);
    close(r.pace(i) / floor.pace(i), 1.7 / 2);
  }
  const pyrite = p.burns.find(t => t.id === 'Sedimentary sulfate reduction' && t.of(IX.glc) < 0);
  const respiration = p.burns.find(t => t.pool === p.sea && t.id === 'Dissolved organic carbon oxidation' && t.of(IX.glc) < 0);
  const run = o2 => {
    c[IX.glc] = 1e-6;
    c[IX.o2] = o2;
    c[IX.so4] = 0.01;
    p.crustMol.ferric = 1e20;
    const duration = 100 / years;
    p.updateSources(duration);
    const system = new System([], [p.sea, p.air], [pyrite, respiration]);
    system.step(duration);
    assert.ok(!system.skipped);
    return pyrite.ran;
  };
  const anoxic = run(0), oxic = run(0.1);
  assert.ok(oxic > 0 && oxic < anoxic);
});

test('sea-floor removal and mineral precipitation use independent physical rates', () => {
  const p = planet(), c = p.sea.c, floor = flow(p, 'the sea floor');
  c.fill(0.1);
  const lifetime = (i, proc = floor) => -years * c[i] / proc.pace(i);
  close(lifetime(IX.glc), 4125);
  close(lifetime(IX.so4, mineral(p,'gypsum precipitation')), 24.92e6);
  // Fresh mud supply controls ammonium burial. Changing it leaves the
  // other sea-floor channels alone (full NH₄⁺ balance in nitrogen.test).
  const ammonium = lifetime(IX.nh3);
  assert.ok(ammonium > 0 && Number.isFinite(ammonium));
  p.k.exposedLand /= 2;
  close(lifetime(IX.nh3), 2 * ammonium);
  close(lifetime(IX.glc), 4125);
  const oxygenated = lifetime(IX.pho, mineral(p,'apatite precipitation'));
  assert.ok(oxygenated > 40000 && oxygenated < 160000);
  c[IX.o2] = 0;
  close(lifetime(IX.pho, mineral(p,'apatite precipitation')), 160000);
  const molPerM3 = NA * MIX(IX.fe2) / (AIR * OCEAN.mixedMetres * OCEAN.area);
  const dt = 365.25 * 86400;
  const h2s = c[IX.h2s] * molPerM3 / 1000 / ions(IX.h2s, p.acidity());
  close(-mineral(p, 'pyrite from rust').pace(IX.fe3) / c[IX.fe3] / years / dt, 1.03e-4 * h2s);
  c[IX.fe2] = 10;
  for (const [key, i, time] of [['siderite', IX.fe2, 2], ['vivianite', IX.pho, 10 / 365.25]]) {
    const t = mineral(p, key), a = t.pace(i);
    assert.ok(a < 0);
    c[i] += 0.01;
    close((a - t.pace(i)) / 0.01, years / time);
  }
});

test('UV photooxidation is bounded by the incident light and conserves iron', () => {
  const p = planet(), w = p.water.shallows;
  w.c[IX.fe2] = 1;
  const r = reaction(p, w, 'fe2+h2o>fe3+h2'), f = rates(r);
  close(-f[IX.fe2], f[IX.fe3]);
  close(f[IX.fe3] * HOLDS[IX.fe3], 2 * f[IX.h2] * HOLDS[IX.h2]);
  close(annual(IX.fe3, f[IX.fe3]), 1e13 * p.climate.at.shallows.light);
  p.air.c[IX.o2] = 0.15;
  close(rates(r)[IX.fe3], 0.001 * f[IX.fe3]);
});

test('planetary rate dependencies reproduce the full chemistry Jacobian', () => {
  const p = planet(), system = p.bulk;
  const full = system.order.flatMap(pool => {
    const readers = system.procs.flatMap((proc, j) => proc.reads.includes(pool) ? [j] : []);
    return Array(NF).fill(readers);
  });
  const sparse = system.by;
  for (const level of [0, 0.03, 0.8]) {
    for (const pool of system.order) pool.c.fill(level);
    system.step(0);
    system.residual(0.25);
    system.by = full;
    system.jacobian(0.25);
    const expected = system.J.slice();
    system.by = sparse;
    system.jacobian(0.25);
    assert.deepEqual(system.J, expected);
  }
});

test('air exchange follows changes in water temperature and pH between solves', () => {
  const p = planet(), t = flow(p, 'open and the air'), b = BIOME.open, at = p.climate.at.open;
  for (const [dT, dpH] of [[0, 0], [5, 0], [5, -1], [0, 0]]) {
    at.dT = dT;
    at.dpH = dpH;
    const ratio = solubility(IX.h2s, b.T + dT) * ions(IX.h2s, b.pH + dpH);
    assert.equal(t.eq(IX.h2s, 0.2), ratio * 0.2);
    assert.equal(t.eq(IX.h2s, 0.3), ratio * 0.3);
  }
});

test('continental emergence changes submarine inputs independently of atmospheric oxygen', () => {
  const p = planet();
  const reference = geology.processes.hydrothermalIron.rate.molYear;
  for (const age of [GEO.hadean, 2400, 1700]) {
    const fraction = (1 - land(age)) / (1 - land(GEO.hadean));
    for (const oxygen of [0, 0.15]) {
      p.air.c[IX.o2] = oxygen;
      p.t = (GEO.hadean - age) / GEO.myr - 0.5;
      p.step(0.5);
      close(p.k.sea, fraction);
      const iron = flow(p, 'hydrothermal iron').pace(IX.fe2) * p.sea.depth;
      close(annual(IX.fe2, iron), reference * fraction);
    }
  }
});
