import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, NF, RX } from '../js/chem.js';
import { STARTS, WALLS, makePart } from '../js/parts.js';
import { biomass, contents, express, forecast, kept, live, newCell, timeFor, BUILD, MIN_COPY_SECONDS } from '../js/cell.js';
import { appraise, newSpecies, mutate } from '../js/species.js';
import { traits, TRAITS } from '../js/selection.js';
import { Rng } from '../js/util.js';
import { enzymeGenome, richWater } from './fixtures/cells.mjs';

function anaerobicWater() {
  const at = richWater();
  at.c[IX.o2] = 0;
  return at;
}

const acetogen = () => enzymeGenome('co2+h2>ace+h2o');
const wall = { type: 'peptidoglycan', nm: 20 };

test('zero demand needs no supply and negative ATP cannot pay for a copy', () => {
  assert.equal(timeFor(0, 0), 0);
  assert.equal(timeFor(1, -1), Infinity);
  assert.equal(timeFor(1, 0.0001), 10000);
  const g = acetogen(), at = anaerobicWater();
  at.c[IX.h2] = 0;
  const a = appraise(g, at);
  assert.ok(a.atp < 0);
  assert.equal(a.t, Infinity);
  assert.equal(traits(g, at, 0, 0)[TRAITS.indexOf('formula')], 0);
});

test('only the wall needs glucose to copy an acetogen', () => {
  const g = acetogen(), at = anaerobicWater();
  at.c[IX.glc] = at.c[IX.fe2] = at.c[IX.fe3] = 0;
  const ph = express(g);
  assert.equal(ph.cost.glc, 0);
  const doubled = express({ ...g, items: [...g.items, { ...g.items[0], s: 0 }] });
  assert.ok(ph.cost.parts.complexes > 0);
  assert.equal(doubled.cost.parts.complexes, 2 * ph.cost.parts.complexes);
  assert.equal(doubled.cost.aa - ph.cost.aa, ph.cost.parts.complexes);
  const cell = newCell({ g, ph }, 0, 0, () => 0.5);
  cell.st[IX.glc] = 0;
  const env = { ...at, conc: i => at.c[i], avail: i => at.c[i], give() {} };
  for (let t = 0; t < 2 * MIN_COPY_SECONDS && cell.grow < 1; t += 0.2) live(cell, env, 0.2);
  assert.equal(cell.grow, 1);
  assert.equal(cell.gGlc, 0);

  g.wall = wall;
  const walled = express(g);
  assert.ok(walled.cost.parts.wall > 0);
  assert.equal(walled.cost.glc, walled.cost.parts.wall * WALLS[wall.type].glc);
  const thin = express({ ...g, wall: { ...wall, nm: wall.nm / 2 } });
  assert.equal(walled.cost.glc, 2 * thin.cost.glc);
  assert.equal(appraise(g, at).t, Infinity);
});

test('copy time follows trace building blocks down to zero', () => {
  for (const { k: key, i } of BUILD) {
    const g = acetogen(), at = anaerobicWater();
    if (key === 'glc') g.wall = wall;
    at.c[i] = 1e-8;
    const t = appraise(g, at).t;
    assert.ok(Number.isFinite(t) && t > 0);
    at.c[i] /= 2;
    assert.equal(appraise(g, at).t, 2 * t, key);
    at.c[i] = 0;
    assert.equal(appraise(g, at).t, Infinity, key);
  }
});

test('acetate feeds membrane growth only through a fatty acid complex', () => {
  const g = acetogen(), at = anaerobicWater();
  // Acetate kept for membranes stops being made once its store is full, so
  // the cell powers itself with methanogenesis (as vent founders do).
  g.items.push({ ...g.items[0], p: { ...g.items[0].p, rx: 'co2+h2>ch4+h2o' } });
  at.c[IX.fa] = 0;
  const env = { ...at, conc: i => at.c[i], avail: i => at.c[i], give() {} };
  const run = () => {
    const cell = newCell({ g, ph: express(g) }, 0, 0);
    for (let i = 0; i < 20; i++) live(cell, env, 0.2);
    return cell;
  };
  assert.equal(run().gFa, 0);
  assert.equal(appraise(g, at).t, Infinity);
  g.items.push({ ...g.items[0], p: { ...g.items[0].p, rx: 'ace>co2+fa+h2o' } });
  assert.ok(run().gFa > 0);
  assert.ok(Number.isFinite(appraise(g, at).t));
  const ph = express(enzymeGenome('glc+o2>co2+h2o'));
  assert.ok(!ph.use.includes(IX.ace) && !ph.makes.includes(IX.ace));
});

test('starter cells use iron only as an enzyme substrate and release only stored iron', () => {
  for (const start of STARTS) {
    const items = start.put.map(([i, s]) => ({ p: start.parts[i], s, x: 0, y: 0 }));
    const { T, pH } = start.parts[0];
    const g = { items, wall: start.wall, extra: 0 }, at = { ...richWater(), T, pH };
    const { ph, t } = appraise(g, at);
    const cell = newCell({ g, ph }, 0, 0);
    const { body } = biomass(ph);
    for (const i of [IX.fe2, IX.fe3]) {
      const substrate = items.some(({ p }) => p.rx && RX[p.rx].reL.some(([j]) => j === i));
      assert.equal(ph.use.includes(i), substrate);
      if (!substrate) at.c[i] = 0;
      assert.equal(cell.st[i], 0);
      assert.equal(body[i], 0);
      cell.st[i] = 0.5;
      assert.equal(contents(cell)[i], 0.5);
    }
    assert.equal(appraise(g, at).t, t);
  }
});

test('iron oxidation still requires ferrous iron and produces rust', () => {
  const g = enzymeGenome('fe2+h2o+o2>fe3'), at = richWater();
  const { ph, t } = appraise(g, at);
  assert.ok(ph.use.includes(IX.fe2));
  assert.ok(ph.makes.includes(IX.fe3));
  assert.ok(Number.isFinite(t));
  at.c[IX.fe2] = 0;
  assert.equal(appraise(g, at).t, Infinity);
});

test('forecast requires every unfinished component and cannot grow in solute-free water', () => {
  const g = acetogen(), at = anaerobicWater();
  assert.ok(Number.isFinite(forecast(g, at).t));
  assert.equal(forecast(g, { ...at, c: new Float64Array(NF) }).t, Infinity);
  at.c[IX.nuc] = 0;
  const stalled = forecast(g, at);
  assert.equal(stalled.t, Infinity);
  assert.equal(stalled.died, false);
});

test('founders can still be chosen when all copy times are infinite', () => {
  const at = richWater();
  at.c.fill(0);
  const sp = newSpecies(Rng('empty'), at, 1, {}, g => -appraise(g, at).t);
  assert.equal(appraise(sp.g, at).t, Infinity);
});

test('copying from a trace store spends its last unit exactly', () => {
  const g = acetogen(), sp = { g, ph: express(g) };
  const env = { ...anaerobicWater(), conc: () => 0, avail: () => 0, give() {} };
  const blocks = BUILD.filter(b => sp.ph.cost[b.k] > 0);
  for (let n = 1; n <= 64; n++) {
    const cell = newCell(sp, 0, 0, () => 0.5), amount = n / 1e5;
    for (const b of blocks) cell.st[b.i] = kept(sp.ph, b) + amount;
    live(cell, env, 0.1);
    for (const b of blocks) {
      assert.equal(cell[b.g], (kept(sp.ph, b) + amount - kept(sp.ph, b)) * b.per);
      assert.equal(cell.st[b.i], kept(sp.ph, b));
    }
  }
});

test('one complete supply buys one daughter at every timestep, and a shortfall still blocks it', () => {
  const g = { items: [], wall, extra: 0 }, ph = express(g);
  const empty = { T: 25, pH: 8, light: 0, conc: () => 0, avail: () => 0, give() {} };
  for (const dt of [0.25, 0.2, 1 / 40, 1 / 60]) for (const fraction of [1, 0.9996]) {
    const c = newCell({ g, ph }, 0, 0);
    // Lay down beforehand whatever of a component its store cannot hold above the reserve copying keeps.
    for (const b of BUILD) {
      c[b.g] = Math.max(0, ph.cost[b.k] - (ph.caps[b.i] - kept(ph, b)) * b.per);
      c.st[b.i] = kept(ph, b) + (ph.cost[b.k] - c[b.g]) / b.per * fraction;
    }
    const before = contents(c);
    for (let j = 0; j < Math.ceil(MIN_COPY_SECONDS / dt) + 2; j++) {
      c.atp = ph.atpCap; // supply energy alone
      live(c, empty, dt);
    }
    assert.equal(c.canDivide, fraction === 1);
    const after = contents(c);
    for (const b of BUILD) {
      assert.equal(c.st[b.i], kept(ph, b));
      assert.ok(Math.abs(after[b.i] - before[b.i]) < 1e-11);
    }
  }
});

test('an explicit zero growth multiplier pauses copying', () => {
  const g = acetogen(), at = anaerobicWater();
  const cell = newCell({ g, ph: express(g) }, 0, 0, () => 0.5);
  const env = { ...at, conc: () => 1, avail: () => 1, give() {} };
  live(cell, env, 0.2, { growth: 0 });
  assert.equal(cell.grow, 0);
  live(cell, env, 0.2);
  assert.ok(cell.grow > 0);
});

test('respiration can evolve from photosynthetic products in anoxic water', () => {
  const g = enzymeGenome('co2+h2o>glc+o2', { source: 'light' }), at = richWater();
  at.c.fill(0);
  at.c[IX.co2] = 1;
  const respiration = 'glc+o2>co2+h2o';
  const offered = () => {
    const rng = Object.assign(() => 0.8, Rng('respiration'));
    let score;
    rng.weighted = (choices, weight) => {
      if (choices.includes('enzyme')) return 'enzyme';
      const r = choices.find(q => q.key === respiration);
      score = weight(r);
      return r;
    };
    mutate({ g }, rng, at, 1, () => 0, 1);
    return score;
  };
  assert.ok(offered() > 0);
  assert.equal(at.c[IX.o2], 0);
  assert.equal(at.c[IX.glc], 0);
  at.light = 0;
  assert.equal(offered(), 0);
  at.light = 1;
  at.c[IX.co2] = 0;
  assert.equal(offered(), 0);
  at.c[IX.glc] = at.c[IX.o2] = 1;
  assert.ok(offered() > 0);
});

test('oxygen outside a reaction can slow it or cost ATP without becoming a reactant', () => {
  const air = richWater(), water = anaerobicWater();
  const acetyl = acetogen(), ph = express(acetyl), [e] = ph.enz;
  assert.ok(e.rx.oxygenCost > e.atp);
  assert.ok(!ph.use.includes(IX.o2) && ph.assayInputs.includes(IX.o2));
  assert.ok(Number.isFinite(forecast(acetyl, water).t));
  assert.equal(forecast(acetyl, air).t, Infinity);
  assert.ok(appraise(acetyl, water).atp > 0 && appraise(acetyl, air).atp < 0);
  const fix = enzymeGenome('glc+h2o+n2>co2+nh3');
  assert.ok(express(fix).enz[0].rx.oxygenSensitive);
  assert.ok(forecast(fix, air).t > forecast(fix, water).t);
  const photo = RX['co2+h2o>glc+o2'];
  assert.ok(photo.toll > 0);
  assert.equal(photo.oxygenCost, 0); // already paid inside the reaction
});

test('oxygen in a separate store does not charge an acetogen for shielding', () => {
  const g = acetogen();
  g.items.push({ p: makePart('micro', { res: IX.o2, T: 25, pH: 8, size: 1 }, Rng('store')), s: 0.3 });
  const ph = express(g), [e] = ph.enz, dt = 0.01;
  const margin = (free, protectedAmount) => {
    const c = newCell({ g, ph }, 0, 0, () => 0.5);
    const t0 = c.atp;
    c.st.fill(0);
    c.st[IX.h2] = c.st[IX.co2] = ph.cap / 2;
    c.st[IX.o2] = free + protectedAmount;
    const env = { T: 25, pH: 8, light: 0, conc: i => i === IX.o2 ? free / ph.cap : 0,
      avail: () => 0, give() {} };
    live(c, env, dt, { growth: 0, trace: true });
    assert.equal(c.st[IX.o2], free + protectedAmount);
    assert.ok(Math.abs((c.atp - t0) / dt - (c.run.enz[0].made - ph.keepUp)) < 1e-10);
    return c.run.enz[0].made;
  };
  const clear = margin(0, 0), stored = margin(0, ph.M[IX.o2]), free = margin(ph.cap / 4, ph.M[IX.o2]);
  assert.ok(clear > 0 && free < 0 && e.rx.oxygenCost > 0);
  assert.equal(stored, clear);
});
