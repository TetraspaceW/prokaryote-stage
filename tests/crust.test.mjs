import test from 'node:test';
import assert from 'node:assert/strict';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { System } from '../js/bulk.js';
import { ReactionSum } from '../js/cell.js';
import { IX, HOLDS, NF } from '../js/chem.js';
import { GEO, MIX, NA, P0, climateReference, shares } from '../js/climate.js';
import { geology } from '../js/geology.js';
import { PlanetSystem, TODAY } from '../js/processes.js';
import { AIR, AIR_BUF, MODERN_CRUST } from '../js/planet.js';

const mol = (i, amount) => amount * NA * MIX(i) / AIR;
const mineral = (p, name) => p.burns.find(r => r.id === name);
const flow = (p, name) => p.flows.find(t => t.id === name);
const close = (v, expected) => assert.ok(Math.abs(v - expected) <= Math.abs(expected) * 1e-8, v + ' vs ' + expected);
const carbonFlows = p => p.bulk.procs.filter(t => t.annual);
function cycle(p, h) {
  const carbon = new System([], [p.air], carbonFlows(p));
  carbon.step(h);
  assert.ok(!carbon.skipped);
  p.carbon();
}

test('one volcanic carbon budget feeds smokers, pools and air while weathering sees trial pressure', () => {
  const p = planet(), i = IX.co2, before = p.air.amount(i);
  const vent = p.water.smoker, source = flow(p, 'smoker volcanic CO2');
  const injected = source.pace(i) * p.cover.smoker;
  assert.ok(injected > 0);
  const netWeathering = () => -carbonFlows(p).reduce((sum, t) => sum + t.annual(), 0);
  const atmospheric = carbonFlows(p).find(t => t.id === 'volcanic CO2').annual();
  const pools = ['spring','acid'].map(k => flow(p,k + ' volcanic CO2'));
  const inland = pools.reduce((v,t) => v + t.pace(i) * t.a.holds(i) * p.cover[t.a.id],0);
  assert.ok(pools.every(t => t.pace(i) > 0));
  close(atmospheric + mol(i, injected + inland) / (GEO.myr * 1e6), geology.constants.referenceCarbon);
  const initial = netWeathering();
  const system = new System([vent], [p.air], [...carbonFlows(p), source]);
  const start = vent.c[i];
  system.step(0.5);
  assert.ok(!system.skipped && vent.c[i] > start);
  close((vent.c[i] - start) * vent.holds(i) * p.cover.smoker, injected * 0.5);
  // Atmospheric weathering responds to the new pressure during the solve.
  assert.ok((p.air.amount(i) - before) * (netWeathering() - initial) > 0);
  close(mol(i, p.air.amount(i)), mol(i, before) - netWeathering() * 0.5 * GEO.myr * 1e6);
});

test('matching physical states have the same carbon cycle regardless of starting era', () => {
  const common = planet('oxic'), i = IX.co2;
  common.water.mat.c[i] /= 2; // include a real local departure from equilibrium
  function compare(era) {
    const p = planet(era), c = p.climate;
    p.t = (GEO[era] - GEO.oxic) / GEO.myr;
    c.T.set(common.climate.T);
    p.bulk.order.forEach((pool, j) => {
      pool.liquid = common.bulk.order[j].liquid;
      pool.c.set(common.bulk.order[j].c);
    });
    for (const [id, stocks] of Object.entries(common.inventory.mol)) Object.assign(p.inventory.mol[id], stocks);
    p.carbon();
    p.updateSources(0);
    const before = {
      fluxes: carbonFlows(p).map(t => t.annual()),
      oceanPH: p.acidity(), habitats: structuredClone(c.at),
      exchange: p.trades.map(([,t]) => t.pace(i)),
    };
    p.step(0.5);
    return { before, air: p.air.c[i], water: Object.values(p.water).map(w => w.c[i]), temperature: c.Tm };
  }
  const expected = compare('oxic');
  assert.deepEqual(compare('archean'), expected);
  assert.deepEqual(compare('hadean'), expected);
});

test('land weathering follows exposed rock while seafloor weathering continues under ice', () => {
  const p = planet(), { temperature0, free0 } = climateReference;
  p.climate.T.fill(temperature0);
  p.air.c[IX.co2] = P0 / MIX(IX.co2);
  p.k.exposedLand = free0;
  const land = mineral(p, 'weathering on land'), sea = mineral(p, 'weathering of the sea floor');
  const floor = sea.annual();
  close(-land.annual() - floor, geology.constants.weatheringMolYear);
  p.climate.T.fill(240);
  p.forcing();
  close(land.annual(), 0);
  assert.ok(sea.annual() < 0 && sea.annual() > floor);
  p.air.c[IX.co2] = 0;
  close(sea.annual(), 0);
});

test('volcanic carbon can reach vents in the same step and is counted once', () => {
  const h = 0.5, i = IX.co2, p = planet('oxic'), vent = p.water.alkaline;
  const source = carbonFlows(p).find(t => t.annual() > 0);
  const transport = p.flows.filter(t => t.batch && t.compounds.includes(i));
  for (const w of p.bulk.order) w.c[i] = 0;
  const system = new PlanetSystem(p, [source, ...transport]);
  system.step(h);
  assert.ok(!system.skipped && vent.c[i] > 0);
  const after = p.air.c[i];
  const total = system.order.reduce((n,w) => n + w.amount(i) * (p.cover[w.id] ?? 1), 0);
  close(mol(i, total), source.annual() * h * 1e6);
  p.carbon(h);
  assert.equal(p.air.c[i], after);
});

test('depleted CO₂ leaves all climate bands above absolute zero without adding carbon', () => {
  for (const pressure of [0, 9.14e-11]) {
    const p = planet('oxic');
    p.air.c[IX.co2] = pressure / MIX(IX.co2);
    p.carbon();
    assert.ok(p.climate.T.every(T => T > 0 && Number.isFinite(T)));
    assert.equal(p.air.c[IX.co2], pressure / MIX(IX.co2));
  }
});

test('a large nitrous oxide pulse leaves finite climate and weathering without consuming gas', () => {
  const p = planet('hadean');
  p.t = 13;
  const before = p.climate.Tm;
  p.air.c[IX.n2o] = 0.002 / MIX(IX.n2o);
  for (let i = 0; i < 4; i++) {
    p.carbon();
    assert.ok(p.climate.Tm > before);
    assert.ok(carbonFlows(p).every(t => Number.isFinite(t.annual())));
    assert.equal(p.air.c[IX.n2o], 0.002 / MIX(IX.n2o));
  }
});

test('nearly balanced carbon flows keep late-Earth climate finite', () => {
  // Rounded hadean-118 state at +931.5 Myr. Bulk chemistry has changed
  // atmospheric CO₂ since the preceding climate solution.
  const p = planet();
  p.t = 5131.5;
  p.air.c[IX.co2] = 118.46e-6 / MIX(IX.co2);
  p.air.c[IX.ch4] = 2.33e-10 / MIX(IX.ch4);
  p.air.c[IX.n2o] = 0;
  p.climate.settle(p.t - 0.5, { ...shares(p.air.c), co2: 101e-6 });
  cycle(p, 0.5);
  assert.ok(p.climate.T.every(Number.isFinite));
  assert.ok(p.climate.gases.co2 > 0);
  close(p.air.holds(IX.co2), AIR);
});

test('weathering requires buried substrate and scales with its inventory', () => {
  const p = planet();
  assert.equal(p.crustMol.organic, 0);
  assert.equal(p.crustMol.pyrite, 0);
  close(p.crustMol.ferrous + p.crustMol.pyrite, MODERN_CRUST.ferrous + MODERN_CRUST.pyrite);
  p.air.c[IX.o2] = 0.15;
  for (const { reaction, stock } of p.weathering) {
    p.crustMol[stock] = 0;
    close(reaction.pace(IX.o2), 0);
    p.crustMol[stock] = MODERN_CRUST[stock.split('.')[0]];
    const full = reaction.pace(IX.o2);
    assert.ok(full < 0);
    p.crustMol[stock] /= 4;
    close(reaction.pace(IX.o2), full / 4);
  }
});

test('only previously deposited gypsum can return sulfate to the shallows', () => {
  const p = planet(), shore = p.water.shallows, i = IX.so4;
  const dissolve = p.burns.find(r => r.key === 'gypsum>calcium+so4');
  const precipitate = mineral(p, 'gypsum precipitation');
  const s = new System([], [p.sea, shore], [precipitate, dissolve]);
  p.sea.c[i] = 0.05;
  shore.c[i] = 0;
  const sea = () => mol(i, p.sea.c[i] * p.sea.holds(i));
  const coast = () => mol(i, shore.c[i] * shore.holds(i) * p.cover.shallows);
  const total = sea();
  const step = () => {
    p.updateSources(0.5);
    s.step(0.5);
    assert.ok(!s.skipped);
    p.inventory.settle();
    close(sea() + coast() + p.crustMol.gypsum, total);
  };
  assert.equal(p.crustMol.gypsum, 0);
  step();
  assert.equal(coast(), 0);
  assert.ok(p.crustMol.gypsum > 0);
  const stock = p.crustMol.gypsum;
  step();
  close(coast(), 0.5e6 * 1.5e12 * stock / MODERN_CRUST.gypsum);
  const save = p.save(), restored = planet();
  restored.load(save);
  close(restored.crustMol.gypsum, p.crustMol.gypsum);
  delete save.crustMol.gypsum;
  restored.load(save);
  assert.equal(restored.crustMol.gypsum, 0);
});

test('subduction transfers sedimentary carbon once without consuming atmospheric oxygen', () => {
  const p = planet(), t = flow(p, 'organic carbon subduction');
  const air = p.air.c[IX.o2];
  p.updateSources(0.5);
  assert.equal(t.maximum(), 0);
  p.crustMol.organic = MODERN_CRUST.organic / 2;
  const initial = p.crustMol.organic;
  p.updateSources(0.5);
  close(t.maximum(), 0.25e12 * 1e6); // mol glycolaldehyde per Myr at half the reference stock
  t.record(null, 0.25, false);
  t.record(null, 0.25, true);
  p.inventory.settle();
  close(p.inventory.mol.mantle.organic, 0.25e18);
  close(initial - p.crustMol.organic, p.inventory.mol.mantle.organic);
  assert.equal(p.air.c[IX.o2], air);
  const restored = planet(), save = p.save();
  restored.load(save);
  assert.equal(restored.inventory.mol.mantle.organic, p.inventory.mol.mantle.organic);
  delete save.stocks;
  restored.load(save);
  assert.equal(restored.inventory.mol.mantle.organic, 0);
  assert.equal(restored.crustMol.organic, p.crustMol.organic);
});

test('buried organics retain carbon, reducing power and nutrients through subduction and oxidation', () => {
  const p = planet(), floor = flow(p, 'the sea floor'), unit = 1e19;
  // One mole each of glucose, acetate, alanine, palmitate and AMP.
  // Their oxidation uses 6 + 2 + 3 + 23 + 7.5 mol O₂ and yields 37 mol C.
  for (const key of ['glc', 'ace', 'aa', 'fa', 'nuc']) {
    const i = IX[key];
    floor.moved[i] = -unit / mol(i, 1);
  }
  p.inventory.settle();
  floor.moved.fill(0);
  const rock = p.crustMol, mantle = p.inventory.mol.mantle;
  close(rock.organic, 37 * unit);
  const weather = p.weathering.filter(w => w.id.startsWith('carbonWeathering')).map(w => w.reaction);
  const slab = p.flows.filter(t => t.id?.startsWith('organic carbon subduction'));
  p.air.c[IX.o2] = TODAY;
  const before = p.waterMol, carbonBefore = p.air.amount(IX.co2);
  const system = new System([], [p.air, p.sea], [...weather, ...slab]);
  p.updateSources(0.5);
  system.step(0.5);
  assert.ok(!system.skipped);
  p.inventory.settle();
  p.accountWater();
  const change = (pool, i) => mol(i, (pool.c[i] - pool.c0[i]) * pool.holds(i));
  const oxidised = mol(IX.co2, p.air.amount(IX.co2) - carbonBefore) / 37;
  assert.ok(oxidised > 0);
  close(change(p.air, IX.o2), -41.5 * oxidised);
  close(change(p.sea, IX.nh3), 6 * oxidised);
  close(change(p.sea, IX.pho), oxidised);
  close(p.waterMol - before, 24 * oxidised);
  const subducted = unit * (0.5e6 * 1e12 / MODERN_CRUST.organic);
  close(mantle.organic, 37 * subducted);
  close(rock.organic + mantle.organic + 37 * oxidised, 37 * unit);
  for (const [id, carbon] of Object.entries({ organic:8, aa:3, fa:16, nuc:10 })) {
    close(mantle['organic.' + id], carbon * subducted);
    close(rock['organic.' + id], carbon * (unit - subducted - oxidised));
  }

  const restored = planet(), save = p.save();
  restored.load(save);
  assert.deepEqual(restored.crustMol, rock);
  assert.deepEqual(restored.inventory.mol.mantle, mantle);
  for (const stock of [save.crustMol, save.stocks.mantle]) {
    for (const key of Object.keys(stock)) if (key.startsWith('organic.')) delete stock[key];
  }
  restored.load(save);
  close(restored.crustMol['organic.organic'], rock.organic);
  close(restored.inventory.mol.mantle['organic.organic'], mantle.organic);
  assert.equal(restored.crustMol['organic.fa'], 0);
});

test('subducted pyrite leaves the weatherable stock and stays in the mantle on reload', () => {
  const p = planet(), t = flow(p, 'pyrite subduction');
  p.updateSources(0.5);
  assert.equal(t.maximum(), 0);
  const initial = p.crustMol.pyrite = MODERN_CRUST.pyrite / 2;
  p.updateSources(0.5);
  t.record(null, 0.5, false);
  p.inventory.settle();
  const lost = initial - p.crustMol.pyrite;
  close(lost, 0.5 * 0.5e6 * 0.17e12 / 2);
  close(p.inventory.mol.mantle.pyrite, lost);
  const restored = planet(), save = p.save();
  restored.load(save);
  close(restored.inventory.mol.mantle.pyrite, lost);
  delete save.stocks.mantle.pyrite;
  restored.load(save);
  assert.equal(restored.inventory.mol.mantle.pyrite, 0);
});

test('pyrite can form in sterile water, drawing sulfide and iron from that water only', () => {
  for (const i of [IX.fe2, IX.fe3]) {
    const p = planet(), c = p.sea.c;
    const reactions = [mineral(p, 'pyrite'), mineral(p, 'pyrite from rust')];
    const system = new System([], [p.sea], reactions);
    const ferric = p.crustMol.ferric;
    const amount = i => mol(i, p.sea.amount(i));
    const step = () => {
      const h = 1 / (GEO.myr * 1e6);
      p.updateSources(h);
      system.step(h);
      assert.ok(!system.skipped);
      p.inventory.settle(p.waterChange());
    };
    c.fill(0);
    c[IX.h2s] = 0.1;
    step(); // Buried ferric iron is not in contact with dissolved sulfide.
    assert.equal(p.crustMol.pyrite, 0);
    c[i] = 0.1;
    const iron = amount(i), sulfur = amount(IX.h2s);
    step();
    const deposited = p.crustMol.pyrite;
    assert.ok(deposited > 0);
    close(iron - amount(i), deposited);
    close(sulfur - amount(IX.h2s), 2 * deposited);
    close(amount(IX.h2), (i === IX.fe2 ? 1 : 0.5) * deposited);
    assert.equal(p.crustMol.ferric, ferric);
  }
});

test('weathering cannot spend more rock than exists even with a short lifetime', () => {
  const p = planet('oxic'), before = AIR_BUF.o2;
  try {
    AIR_BUF.o2 = 1e-8;
    p.air.c[IX.o2] = 0.3;
    for (const { stock } of p.weathering) p.crustMol[stock] = 1e15;
    p.updateSources(0.5);
    const rivers = geology.processes.riverIron.sites.map(k => flow(p,k + "'s rock"));
    const system = new System(rivers.map(t => t.a), [p.air, p.sea], [...p.weathering.map(w => w.reaction), ...rivers]);
    system.step(0.25);
    system.step(0.25, true);
    assert.ok(!system.skipped);
    p.inventory.settle();
    for (const { stock, reaction } of p.weathering) {
      const exported = stock === 'ferrous' ? rivers.reduce((n,t) => n + mol(IX.fe2, t.moved[IX.fe2] * p.cover[t.a.id]),0) : 0;
      close(1e15 - p.crustMol[stock], mol(IX.o2, reaction.ran * reaction.units / HOLDS[IX.o2]) + exported);
      // The isolated solve excludes seafloor and sediment reactions.
      // Their independent reservations must survive extreme erosion.
      const held = p.inventory.accounts['crust.' + stock].inputs.reduce((sum, claim) =>
        claim.process === reaction ? sum : sum + 0.5 * claim.process.limit * claim.scale, 0);
      assert.ok(p.crustMol[stock] >= 0 && Math.abs(p.crustMol[stock] - held) < 1e7,
        stock + ' remaining ' + p.crustMol[stock] + ', reserved ' + held);
    }
  } finally { AIR_BUF.o2 = before; }
});

test('sediment burial credits C atoms and Fe atoms once, weighted by biome area', () => {
  const p = planet(), area = p.cover.open;
  assert.ok(area > 0);
  p.crustMol.ferrous = p.crustMol.ferric = 0;
  const floor = flow(p, 'the sea floor');
  floor.moved[IX.glc] = -2;
  floor.moved[IX.fa] = -3;
  floor.moved[IX.fe3] = -4;
  flow(p, "open's bottom").moved[IX.fe3] = -5;
  // Accepted whole balances, per unit depth. The rust reaction makes
  // two pyrites and each vivianite holds three ferrous irons.
  mineral(p, 'pyrite').ran = 6 * HOLDS[IX.fe2] / p.sea.depth;
  mineral(p, "open's pyrite from rust").ran = 7 * HOLDS[IX.fe3] / 2;
  mineral(p, "open's siderite").ran = 8 * HOLDS[IX.fe2];
  mineral(p, 'vivianite').ran = 9 * HOLDS[IX.fe2] / (3 * p.sea.depth);
  p.inventory.settle();
  close(p.crustMol.organic, 6 * mol(IX.glc, 2) + 16 * mol(IX.fa, 3));
  close(p.crustMol.ferric, mol(IX.fe3, 4 + area * 5));
  close(p.crustMol.ferrous, mol(IX.fe2, area * 8 + 9));
  close(p.crustMol.pyrite, mol(IX.fe2, 6) + area * mol(IX.fe3, 7));
});

test('mortality and extinction return whole bodies to the biome before seafloor burial', () => {
  const p = planet(), life = p.lives.open, pool = life.pool;
  pool.c.fill(0);
  p.sea.c.fill(0);
  const mass = new Float64Array(NF);
  mass[IX.aa] = 2;
  mass[IX.ace] = 3;
  const q = new ReactionSum().exchange(1, 0, new Float64Array(NF), 0);
  const s = { home: { k: 'open' }, pop: 1, mass, dying: 0.5, ex: { q, c: pool.c.slice() } };
  p.living = () => [s];
  const inventory = (w, i) => w.c[i] * w.holds(i);
  const released = i => inventory(pool, i) * HOLDS[i] * p.squaresPerPopulation;
  const h = -Math.log(0.75) / p.turnover; // two intervals at hazard 0.5 kill one quarter
  const system = new System([], [pool], [life]);
  for (const more of [false, true]) system.step(h, more);
  life.commit();
  close(s.pop, 0.75);
  close(released(IX.aa), 0.5);
  close(released(IX.ace), 0.75);
  assert.equal(p.crustMol.organic, 0);
  p.lose(s);
  close(life.dead[IX.aa] * HOLDS[IX.aa] * p.squaresPerPopulation, 2);
  close(released(IX.aa), 2);
  close(released(IX.ace), 3);
  assert.equal(p.crustMol.organic, 0);

  const carbon = w => 3 * mol(IX.aa, inventory(w, IX.aa)) + 2 * mol(IX.ace, inventory(w, IX.ace));
  const initial = p.cover.open * carbon(pool);
  for (const name of ['open and the lower sunlit ocean', 'thermocline mixing', 'deep mixing'])
    flow(p, name).run(0.01);
  const deep = carbon(p.sea);
  assert.ok(deep > 0);
  close(p.cover.open * carbon(pool) + carbon(p.water.lower) + carbon(p.water.twilight) + deep, initial);
  flow(p, 'the sea floor').run(0.01);
  p.inventory.settle();
  assert.ok(p.crustMol.organic > 0);
  close(p.crustMol.organic, deep - carbon(p.sea));
});

test('cold basalt circulation oxidizes four rock irons for each bottom-water O₂', () => {
  for (const limited of ['neither', 'iron', 'oxygen']) {
    const p = planet('oxic'), w = p.sea, i = IX.o2;
    const basalt = mineral(p, 'basalt oxidation');
    p.bulk = new PlanetSystem(p, [basalt]);
    const kg = p.volume('sea') * geology.ocean.area * geology.ocean.mixedMetres * 1000;
    w.c[i] = limited === 'oxygen' ? 0 : 180e-6 * kg / mol(i, w.holds(i));
    p.crustMol.ferrous = limited === 'iron' ? 0 : MODERN_CRUST.ferrous;
    const { ferrous, ferric } = p.crustMol;
    const before = mol(i, w.amount(i)), air = p.oxygen();
    if (limited === 'neither')
      close(mol(i, -basalt.pace(i) * w.holds(i)) / (GEO.myr * 1e6), 3.7e15 * 180e-6 * 0.45 / 0.67);
    p.step(0.5, 2);
    const used = before - mol(i, w.amount(i));
    assert.ok(!p.bulk.skipped);
    if (limited === 'neither') assert.ok(used > 0 && used < before);
    else assert.equal(used, 0);
    close(ferrous - p.crustMol.ferrous, 4 * used);
    close(p.crustMol.ferric - ferric, 4 * used);
    assert.equal(p.oxygen(), air);
  }
});

test('the unconstrained basalt flux falls with both remaining rock and dissolved oxygen', () => {
  const p = planet('oxic'), basalt = mineral(p, 'basalt oxidation');
  const rate = (rock, oxygen) => {
    p.crustMol.ferrous = MODERN_CRUST.ferrous * rock;
    p.sea.c[IX.o2] = oxygen;
    return -basalt.pace(IX.o2);
  };
  const full = rate(1, 0.1);
  assert.ok(full > 0);
  close(rate(0.5, 0.1) / full, 0.5);
  close(rate(1, 0.05) / full, 0.5);
  close(rate(0.5, 0.05) / full, 0.25);
  close(rate(1e-12, 0.1) / (full * 1e-12), 1);
  assert.ok(rate(0, 0.1) === 0 && rate(1, 0) === 0);
});

test('a subatomic global iron balance is retained until more iron arrives', () => {
  const p = planet('oxic'), basalt = mineral(p, 'basalt oxidation');
  p.bulk = new PlanetSystem(p, [basalt]);
  const dust = 2.9864435792103004e-300; // Local basalt extent rounds up at this balance.
  p.crustMol.ferrous = dust;
  p.sea.c[IX.o2] = 0.1;
  p.step(0.5);
  assert.equal(basalt.ran, 0);
  assert.equal(p.crustMol.ferrous, dust);
  assert.equal(p.sea.c[IX.o2], 0.1);
  p.crustMol.ferrous += 1e19;
  p.step(0.5);
  assert.ok(basalt.ran > 0);
  assert.ok(p.crustMol.ferrous < 1e19);
  assert.ok(p.sea.c[IX.o2] < 0.1);
});

test('vent hydrogen transfers two irons from ferrous to ferric and consumes one water per H₂', () => {
  for (const limited of ['none','iron','water','scarce water']) {
    const p = planet();
    const vents = p.burns.filter(r => r.key === geology.processes.hydrogen.reaction);
    // Isolate production while retaining the real stock reservations and step commit.
    p.bulk = new PlanetSystem(p, vents);
    if (limited === 'iron') p.crustMol.ferrous = 0;
    if (limited === 'water') p.waterMol = 0;
    if (limited === 'scarce water') p.waterMol = 1e17;
    const { ferrous, ferric } = p.crustMol, water = p.waterMol, oxygen = p.oxygen();
    const hydrogen = () => vents.reduce((sum, { pool, area }) =>
      sum + mol(IX.h2, area * pool.c[IX.h2] * pool.holds(IX.h2)), 0);
    const before = hydrogen();
    p.step(0.5, 2);
    assert.ok(!p.bulk.skipped);
    const made = hydrogen() - before;
    if (limited === 'iron' || limited === 'water') assert.equal(made,0);
    else assert.ok(made > 0 && made <= water);
    close(ferrous - p.crustMol.ferrous, 2 * made);
    close(p.crustMol.ferric - ferric, 2 * made);
    close(water - p.waterMol, made);
    assert.equal(p.oxygen(), oxygen);
  }
});

test('hydrogen escape only removes atmospheric H₂ and leaves subsequent vent supply unchanged', () => {
  const p = planet();
  const escape = flow(p, 'hydrogen escaping');
  p.bulk = new PlanetSystem(p, [escape]);
  const air = p.air.c, before = air[IX.h2] = 0.01;
  const stocks = structuredClone(p.inventory.mol), oxygen = p.oxygen();
  const supply = () => p.burns.filter(r => r.key === geology.processes.hydrogen.reaction).map(r => r.pace(IX.h2));
  const initial = supply();
  p.step(0.5);
  assert.ok(air[IX.h2] < before);
  close(before - air[IX.h2], -escape.moved[IX.h2] / p.air.holds(IX.h2));
  assert.equal(p.oxygen(), oxygen);
  assert.deepEqual(p.inventory.mol, stocks);
  p.forcing();
  p.updateSources(0);
  assert.deepEqual(supply(), initial);
});

// Transfer.moved covers the latest trial. Accumulate only committed
// inputs, even if the oxygen response divides the half Myr into pieces.
function integratedInput(p, read) {
  let more, input = 0;
  p.due += 0.5;
  do {
    const before = p.t;
    more = p.advance(0, 2);
    if (p.t > before) input += read();
  } while (more);
  assert.equal(p.t, 0.5);
  assert.ok(!p.bulk.skipped);
  return input;
}

test('full planet step conserves iron across crust, water and subducted pyrite except for vent input', () => {
  const p = planet('oxic');
  const water = w => [IX.fe2, IX.fe3].reduce((v, i) => v + mol(i, w.c[i] * w.holds(i)), 0);
  const total = () => p.inventory.mol.mantle.pyrite + p.crustMol.pyrite + p.crustMol.ferrous + p.crustMol.ferric +
    Object.entries(p.cover).reduce((v, [k, area]) => v + area * water(p.water[k]), 0);
  const before = total();
  const input = integratedInput(p, () => mol(IX.fe2, flow(p, 'hydrothermal iron').moved[IX.fe2]));
  close(total() - before, input);
});

test('sulfide photolysis in anoxic air returns the hydrogen and deposits each sulfur atom once', () => {
  const p = planet(), c = p.air.c, h = 3 / (365.25 * GEO.myr * 1e6);
  const oxidation = p.burns.find(r => r.pool === p.air && r.key === 'h2s+o2>so4');
  const system = new System([], [p.air], [mineral(p, 'elemental sulfur fallout'), oxidation]);
  c.fill(0);
  c[IX.h2s] = 1e-6;
  const start = mol(IX.h2s, p.air.amount(IX.h2s));
  p.updateSources(h);
  system.step(h);
  assert.ok(!system.skipped);
  p.inventory.settle(p.waterChange());
  const lost = start - mol(IX.h2s, p.air.amount(IX.h2s));
  assert.ok(lost > 0 && lost < start);
  close(mol(IX.h2, p.air.amount(IX.h2)), lost);
  close(p.crustMol.sulfur, lost);
  assert.equal(c[IX.so4], 0);
  assert.equal(c[IX.o2], 0);
});

test('sulfur balances across water, air, fallout, gypsum and both pyrite stocks', () => {
  for (const era of ['hadean','archean','oxic']) {
    const p = planet(era);
    const total = () => p.crustMol.gypsum + p.crustMol.sulfur + 2 * (p.crustMol.pyrite + p.inventory.mol.mantle.pyrite) +
      p.bulk.order.reduce((v, w) => v + (p.cover[w.id] ?? 1) *
        (mol(IX.h2s, w.c[IX.h2s] * w.holds(IX.h2s)) + mol(IX.so4, w.c[IX.so4] * w.holds(IX.so4))), 0);
    const before = total();
    const input = integratedInput(p, () => p.flows.reduce((v, t) => t.b?.endless ?
      v + (p.cover[t.a.id] ?? 1) * mol(IX.h2s, t.moved[IX.h2s]) : v, 0));
    assert.ok(input > 0);
    close(total() - before, input);
  }
});

test('save and restore inventories independently, with era defaults for older saves', () => {
  for (const era of ['hadean', 'archean', 'oxic']) {
    const p = planet(era), initial = { ...p.crustMol };
    p.crustMol.organic = 123456789;
    p.crustMol.pyrite = 0;
    const saved = p.save(), restored = planet();
    restored.load(saved);
    assert.deepEqual(restored.crustMol, p.crustMol);
    restored.crustMol.organic++;
    assert.equal(saved.crustMol.organic, 123456789);
    delete saved.crustMol;
    restored.load(saved);
    assert.deepEqual(restored.crustMol, initial);
  }
});

test('the opening oxygen inventory sets exposed marine gases without oxygenating the deep ocean', () => {
  const o = planet('oxic');
  const initial = geology.reservoirs.air.oxic.o2;
  assert.ok(initial > 0);
  for (const k of ['open', 'ice', 'shallows', 'mat']) {
    const [, gas] = o.trades.find(([id]) => id === k);
    close(o.water[k].c[IX.o2], gas.eq(IX.o2, initial));
  }
  assert.equal(o.sea.c[IX.o2], 0);
});

test('era starts use one volcanic history and newly buried material changes the inherited stocks', () => {
  const h = planet(), a = planet('archean'), o = planet('oxic');
  assert.equal(a.climate.ago(0), GEO.archean);
  assert.equal(o.climate.ago(0), GEO.oxic);
  assert.equal(h.oxygen(), 0);
  assert.equal(a.oxygen(), 0);
  const openingOxygen = geology.reservoirs.air.oxic.o2 / TODAY;
  assert.equal(o.oxygen(), openingOxygen);
  assert.ok(a.crustMol.organic > 0 && a.crustMol.organic < o.crustMol.organic);
  assert.ok(o.crustMol.pyrite > a.crustMol.pyrite && o.crustMol.pyrite < MODERN_CRUST.pyrite);
  assert.ok(o.k.sea < h.k.sea);
  h.t = (GEO.hadean - GEO.oxic) / GEO.myr;
  a.t = (GEO.archean - GEO.oxic) / GEO.myr;
  for (const p of [h, a, o]) p.advanceSources(0.5);
  assert.equal(h.k.sea, o.k.sea);
  assert.equal(a.k.sea, o.k.sea);
  assert.equal(o.sea.c[IX.o2], 0);
  assert.ok(o.sea.c[IX.fe2] > 0);
  assert.ok(o.sea.c[IX.so4] > a.sea.c[IX.so4]);
  const pyrite = o.crustMol.pyrite;
  o.step(0.5);
  assert.ok(o.crustMol.pyrite < pyrite);
  assert.ok(o.oxygen() < openingOxygen);
});

test('loading an oxygen-depleted save does not restore the opening oxygen stock', () => {
  const p = planet('oxic');
  p.air.c[IX.o2] = 0;
  p.sea.c[IX.so4] = 0;
  p.crustMol.ferrous *= 0.5;
  const restored = planet();
  const saved = p.save();
  assert.ok(!('crust' in saved));
  restored.load({ ...saved, crust: 0 }); // Ignore the retired scalar in older saves.
  assert.equal(restored.oxygen(), 0);
  assert.equal(restored.sea.c[IX.so4], 0);
  close(restored.crustMol.ferrous, p.crustMol.ferrous);
  const vent = q => q.burns.find(r => r.key === geology.processes.hydrogen.reaction);
  p.updateSources(0);
  close(vent(restored).pace(IX.h2), vent(p).pace(IX.h2));
  restored.begin('hadean');
  assert.equal(restored.oxicStart, false);
  assert.deepEqual(restored.sea.c, planet().sea.c);
});

test('sediments release or retain each nucleotide phosphate once and store its nitrogen', () => {
  for (const oxygen of [0, TODAY]) {
    const p = planet(), rock = p.crustMol, sea = p.sea, floor = flow(p, 'the sea floor');
    const unit = 1e18;
    for (const i of [IX.nuc, IX.aa]) floor.moved[i] = -unit / mol(i, 1);
    p.inventory.settle();
    floor.moved.fill(0);
    const reactions = ['kerogen maturation', 'buried nucleotides to apatite', 'buried nucleotides to phosphate']
      .map(name => mineral(p, name));
    sea.c[IX.o2] = oxygen;
    const dt = 0.5;
    const system = new System([], [sea], reactions);
    p.updateSources(dt);
    system.step(dt);
    assert.ok(!system.skipped);
    p.inventory.settle();
    const change = i => mol(i, (sea.c[i] - sea.c0[i]) * sea.holds(i));
    const { organicPYears, rockHeatingYears, anoxicPReleaseRatio } = geology.constants;
    const nuc = unit * dt * 1e6 / organicPYears, aa = unit * dt * 1e6 / rockHeatingYears;
    close(rock['organic.nuc'], 10 * (unit - nuc));
    close(rock['organic.aa'], 3 * (unit - aa));
    close(rock.ammonium, 5 * nuc + aa);
    close(rock['organic.organic'], 7.5 * nuc + 3 * aa);
    close(change(IX.co2), 2.5 * nuc);
    close(rock.organic + change(IX.co2), 13 * unit);
    const release = anoxicPReleaseRatio / (1 + anoxicPReleaseRatio);
    if (!oxygen) close(change(IX.pho), nuc * release);
    else assert.ok(change(IX.pho) > 0 && change(IX.pho) < nuc * release);
    close(change(IX.o2), 0);
    close(change(IX.nh3), 0);
  }
});

test('metamorphic nitrogen return spends an existing ammonium stock and three ferric irons per N', () => {
  for (const ferric of [0, 1e19]) {
    const p = planet(), rock = p.crustMol, sea = p.sea, water = p.waterMol;
    rock.ammonium = 1e19;
    rock.ferric = ferric;
    const ferrous = rock.ferrous;
    const system = new System([], [sea], [mineral(p, 'metamorphic nitrogen release')]);
    p.updateSources(0.5);
    system.step(0.5);
    assert.ok(!system.skipped);
    p.inventory.settle();
    p.accountWater();
    const n = 1e19 - rock.ammonium;
    if (ferric) assert.ok(n > 0);
    else assert.equal(n, 0);
    close(ferric - rock.ferric, 3 * n);
    close(rock.ferrous - ferrous, 3 * n);
    close(mol(IX.n2, (sea.c[IX.n2] - sea.c0[IX.n2]) * sea.holds(IX.n2)), n / 2);
    close(p.waterMol - water, 1.5 * n);
  }
});
