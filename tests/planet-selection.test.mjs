import test from 'node:test';
import assert from 'node:assert/strict';
import { decay, LASTS, poweredBurst } from '../js/virus.js';
import { BIOME } from '../js/biomes.js';
import { TURNOVER } from '../js/planet.js';
import { World, biota } from '../js/world.js';
import { ReactionSum, COPY_ATP } from '../js/cell.js';
import { makePart } from '../js/parts.js';
import { Selection, TRAITS } from '../js/selection.js';
import { IX, NF, RX } from '../js/chem.js';
import { fermenter, richWater } from './fixtures/cells.mjs';

function setup() {
  const w = new World('selection', 'shallows'), p = w.planet;
  w.expect = richWater;
  const l = biota({ list: [fermenter(w, 'open', -1), fermenter(w, 'open', -2)] });
  w.life.set('open', l);
  const life = p.lives.open;
  for (const s of l.list) {
    const receptor = s.g.items[0].p;
    const virus = makePart('virus', { ...s.home, on: receptor.rx, fit: receptor.seed }, w.rng);
    l.strains.push({ p: virus, k: 'open', pop: 1 });
    const body = new Float64Array(NF);
    body[IX.fe2] = 1;
    s.pop = 120;
    s.mass = body.map(n => n * s.pop);
    s.ex = { q: new ReactionSum().exchange(1, 0.1, body, 0), c: new Float64Array(NF).fill(1) };
    s.dying = 0.05;
  }
  life.pool.c.fill(1);
  return { w, p, l, life, s: l.list[0] };
}

test('offscreen selection receives committed copies, deaths and cell-minutes once', () => {
  const { p, l, life, s } = setup();
  p.lifeScale = 350000;
  life.record(); // initial clumps
  life.flow(() => {}); // solver trial
  life.record(null, 0.25 / TURNOVER);
  life.pool.c[IX.fe2] = 0.5;
  life.record(null, 0.25 / TURNOVER, true);
  assert.equal(l.did.size, 0);
  p.births();
  p.births(); // no new accepted chemistry
  const growth = 120 * Math.expm1(0.05 * 0.25);
  const steady = (120 + growth) * 0.25;
  const did = l.did.get(s);
  assert.ok(Math.abs(did.t - (growth / 0.05 + steady) / 60) < 1e-12);
  assert.ok(Math.abs(did.up - (2 * growth + 0.05 * steady)) < 1e-12);
  assert.ok(Math.abs(did.dead - (growth + 0.05 * steady)) < 1e-12);
  assert.ok(Math.abs(s.pop - 120 - growth) < 1e-12);
  assert.equal([...l.did.values()].reduce((sum, d) => sum + d.up, 0), 2 * did.up);
});

test('headless biomes learn from extinct and surviving species before mutation', t => {
  const { w, p, l, life, s } = setup();
  l.list[1].capacity = 120;
  // One species loses its whole population in the accepted step.
  s.ex.q = new ReactionSum().exchange(1, 0, new Float64Array(NF), 0, 0.5);
  s.dying = 0;
  life.record(null, 0.5);
  p.births();
  assert.equal(s.pop, 0);
  assert.equal(l.did.get(s).dead, 120);
  // One cell-minute before extinction, plus the entire surviving cohort.
  assert.equal(l.did.get(s).t, 1);
  assert.equal(l.did.get(l.list[1]).t, 120 * 0.5 * TURNOVER / 60);
  const committed = structuredClone([...l.did.values()]);
  const learn = t.mock.method(l.sel, 'learn');
  const catchUp = w.catchUp.bind(w);
  let checked = false;
  w.catchUp = biome => {
    assert.equal(biome.list.includes(s), false);
    assert.equal(biome.did.size, 0);
    assert.equal(learn.mock.callCount(), 1);
    const [observations] = learn.mock.calls[0].arguments;
    assert.deepEqual(observations.map(o => o.did), committed);
    const expected = new Selection();
    expected.learn(observations);
    assert.deepEqual(biome.sel.save(), expected.save());
    checked = true;
    return catchUp(biome);
  };
  w.ring = 1;
  p.evolve();
  assert.ok(checked);
});

test('visible biomes retain only their local cell observations', () => {
  const { w, p, l, life, s } = setup();
  w.share = { open: 0.2 };
  const local = { t: 2, up: 1, dead: 1 };
  l.did.set(s, { ...local });
  life.record(null, 0.5 / TURNOVER);
  p.births();
  assert.equal(s.pop, 120 * Math.exp(0.025));
  assert.equal(l.did.size, 1);
  assert.deepEqual(l.did.get(s), local);
  w.learn(l);
  const learned = l.sel.save();
  p.evolve();
  assert.deepEqual(l.sel.save(), learned);
});

test('repeated mutation contests use the same learned growth and mortality weights', () => {
  const { w, l, s } = setup();
  const at = w.expect(s.home.x, s.home.y);
  const before = w.worth(l, at, s)(s.g);
  l.did.set(s, { t: 10, up: 6, dead: 1 });
  w.learn(l);
  const score = w.worth(l, at, s)(s.g);
  assert.ok(Number.isFinite(score));
  assert.notEqual(score, before);
  assert.equal(w.worth(l, at, s)(s.g), score);
});

test('an extinct biome admits a funded immigrant instead of evolving dead genomes', () => {
  const { w, l, p } = setup();
  const former = [...l.list];
  for (const s of former) p.lose(s);
  w.ring = 1;
  p.evolve();
  assert.equal(l.list.length, 1);
  const [s] = l.list;
  assert.ok(!former.includes(s));
  assert.ok(s.pop > 0 && s.mass.some(x => x > 0));
  assert.equal(s.home.k, 'open');
});

test('a vacated local patch receives new cells during swimming', () => {
  const w = new World('arrivals', 'shallows'), p = w.planet;
  p.begin('hadean');
  w.rewater();
  w.populate(0);
  const k = Object.keys(w.share).sort((a, b) => w.share[b] - w.share[a])[0];
  const l = w.life.get(k), former = [...l.list];
  w.cells = [];
  for (const s of former) p.lose(s);
  p.t = p.next;
  p.work(Infinity);
  assert.ok(w.cells.some(c => c.sp.home.k === k && c.sp.pop > 0 && !former.includes(c.sp)));
  assert.ok(w.species.every(s => !former.includes(s)));
});

test('biological reproduction fills finite habitat and continues replacing cells', () => {
  const { life, s, l } = setup();
  s.capacity = 240;
  s.dying = 0;
  life.record(null, 0.5);
  life.commit(l);
  const d = l.did.get(s);
  assert.equal(s.pop, 240);
  assert.equal(s.mass[IX.fe2], 240);
  // After one doubling, every additional birth displaces a resident.
  const replacements = 240 * 0.1 * (0.5 * TURNOVER - Math.log(2) / 0.1);
  assert.ok(Math.abs(d.dead / replacements - 1) < 1e-12);
  assert.equal(d.up - d.dead, 120);
  assert.ok(Math.abs(d.up / d.t - 6) < 1e-12);
});

test('free phages without hosts decay on biological time', () => {
  const { p, l } = setup();
  l.list.length = 0;
  assert.ok(l.strains.some(v => v.pop > 0));
  p.deaths(0.5);
  assert.ok(l.strains.every(v => v.pop === 0));
});

test('an extinct cohort cannot resume feeding in a later chemistry substep', () => {
  const { l, life, s } = setup();
  s.ex.q = new ReactionSum().exchange(1, 0, s.ex.q.body, 0, 1);
  s.dying = 0;
  life.record(null, 0.25);
  s.ex.q = new ReactionSum().exchange(1, 0.1, s.ex.q.body, 0);
  life.record(null, 0.25, true);
  life.commit(l);
  assert.equal(s.pop, 0);
  assert.deepEqual(l.did.get(s), { t: 2, up: 0, dead: 120 });
});

test('density replacement counts as deaths without teaching selection that birth is lethal', () => {
  const { life, s, l } = setup();
  s.capacity = s.pop;
  s.dying = 0;
  life.record(null, 0.5);
  life.commit(l);
  const did = l.did.get(s);
  assert.equal(did.dead, did.up);
  assert.equal(did.displaced, did.dead);
  const x = TRAITS.map(k => Number(k === 'base'));
  l.sel.learn([{ x, did }]);
  const noDeaths = new Selection();
  noDeaths.learn([{ x, did: { ...did, displaced: 0, dead: 0 } }]);
  assert.deepEqual(l.sel.save(), noDeaths.save());
  assert.ok(l.sel.judge()(x) > 0);
});

test('a persistent phage density below one per window survives the generation boundary', () => {
  const { w, p, l } = setup();
  const [rare, gone] = l.strains;
  rare.pop = 1e-7;
  gone.pop = 0;
  w.ring = l.ring;
  p.evolve();
  assert.ok(l.strains.includes(rare));
  assert.ok(!l.strains.includes(gone));
  assert.equal(rare.pop, 1e-7);
});

test('phages in a non-replacing host cohort run out of hosts after a finite outbreak', () => {
  const { w, p, l, life } = setup();
  const v = l.strains[0];
  v.pop = 1;
  l.strains = [v];
  const site = p.near.open, at = w.climate(site.x, site.y);
  const fade = decay(v.p, at.T, at.pH, at.light, BIOME.open.silt) / LASTS;
  const beta = fade / 200;
  for (const s of l.list) {
    const rx = new ReactionSum();
    rx.run(RX['ace>ch4+co2'], 1, 2);
    life.pool.c[IX.ace] = 1;
    s.ex.q = rx.exchange(1, 0, s.ex.q.body, 0);
    s.ex.meets = new Map([[v, { beta, b: 2 }]]);
  }
  // 240 hosts together exceed the invasion threshold of 200, but
  // even infecting all of them can provide at most 241 virions.
  p.deaths(0.5);
  const survivors = l.list.reduce((sum, s) => sum + life.census(s, 0, 0, 0.5).pop, 0);
  assert.equal(v.pop, 0);
  assert.ok(survivors > 240 * Math.exp(-241 / 200) && survivors < 240);
  assert.ok(Math.abs(survivors - 240 * Math.exp(-(241 - survivors) / 200)) < 1e-9);
});

test('phage burst is capped by ATP available after host upkeep', () => {
  const p = { hold: 40, size: 0.5 };
  const q = { upkeep: 1 };
  const perParticle = COPY_ATP * (2.2 + 0.35) * p.size;
  const burst = n => poweredBurst(p, { q, atp: q.upkeep + n * perParticle / p.hold }, 8);
  assert.equal(burst(0), 1);
  assert.equal(burst(3.5), 3);
  assert.equal(burst(10), 8);
});

test('an ATP-rich host still needs capsid material and nucleotides for each phage', () => {
  const p = { hold: 40, size: 0.5 }, ph = { cost: { nuc: 0.35 } };
  const b = { q: { upkeep: 1, draw: [] }, atp: 5, chemistry: new Float64Array(NF), supply: new Float64Array(NF) };
  assert.equal(poweredBurst(p, b, 8, ph), 1);
  b.supply[IX.aa] = 1;
  assert.equal(poweredBurst(p, b, 8, ph), 2);
  b.chemistry[IX.nuc] = 1;
  assert.equal(poweredBurst(p, b, 8, ph), 8);
  b.chemistry[IX.aa] = -1;
  assert.equal(poweredBurst(p, b, 8, ph), 1);
});

test('in a full patch successful reproduction can displace a stagnant resident', () => {
  const { w, p, l, s } = setup(), other = l.list[1];
  l.strains = [];
  const squares = w.F[0].length;
  s.pop = other.pop = squares / 2;
  other.ex.q = new ReactionSum().exchange(1, 0, other.ex.q.body, 0);
  p.deaths(1 / TURNOVER);
  assert.ok(s.capacity > s.pop);
  assert.ok(other.capacity < other.pop);
  assert.ok(Math.abs(s.capacity + other.capacity - squares) < 1e-9);
});
