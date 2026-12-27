import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world.js';
import { AA, GLC, FA, NUC, BUILD, express, live, newCell } from '../js/cell.js';
import { HOLDS } from '../js/chem.js';
import { AGENTS, makePart, offensive } from '../js/parts.js';
import { Rng } from '../js/util.js';

function pond() {
  const w = new World('feeding', 'open', 0, 0);
  w.flakes = []; w.flow = () => [0, 0]; w.jiggle = () => {}; w.solidsNear = () => [];
  w.Tg.fill(25); w.Pg.fill(7); w.Hg.fill(1);
  for (const field of w.F) field.fill(0);
  return w;
}

function cell(...parts) {
  const rng = Rng('feeding');
  const items = parts.map((agent, i) => {
    const type = ['pilus', 'fimbriae'].includes(agent) ? 'attachment' : agent === 'flagellum' ? 'movement' : 'secretion';
    const p = makePart(type, { agent, kind: agent, T: 25, pH: 7 }, rng);
    if (type === 'secretion') p.power = 1;
    return { p, s: i / parts.length, x: 0, y: 0 };
  });
  const g = { items, wall: { type: 'glycoprotein', nm: 12 }, extra: 0 };
  return newCell({ g, ph: express(g) }, 0, 0, () => 0);
}

test('secretors alone have to share the whole yield of a ranged shot', () => {
  const w = pond(), c = cell('protease');
  w.spawnFlake(1, 0, 'protein', 22);
  const aa = c.st[AA];
  assert.equal(w.attach(c), false);
  assert.ok(w.secrete(c, 0));
  w.buildHash();
  for (let i = 0; i < 50; i++) w.stepPuffs(0.02);
  assert.ok(w.flakes[0].m < 22);
  assert.equal(c.st[AA], aa - 0.8);
});

test('pili require a matching enzyme and a flake in reach, and let go on depletion', () => {
  const w = pond(), c = cell('pilus', 'protease');
  w.spawnFlake(1, 0, 'sugar', 20); w.spawnFlake(12, 0, 'protein', 8);
  assert.equal(w.attach(c), false);
  w.flakes[1].x = 2;
  assert.equal(w.attach(c), 'flake');
  const aa = c.st[AA], atp = c.atp;
  assert.ok(w.secrete(c, 0));
  assert.equal(c.st[AA], aa - 0.8 + 4);
  assert.equal(c.atp, atp - 1.6);
  assert.equal(w.flakes[1].m, 0);
  assert.equal(c.hold, null);
  assert.equal(w.puffs.length, 0);
  assert.equal(w.secrete(c, 0), false);
});

test('fimbriae follow a drifting flake and spill everything that cannot fit', () => {
  const w = pond(), c = cell('fimbriae', 'glycosidase');
  w.spawnFlake(1.5, 0, 'sugar', 22);
  const f = w.flakes[0];
  assert.equal(w.attach(c), 'flake');
  for (let i = 0; i < 50; i++) { f.x += 0.02; w.moveCell(c, 0.02); }
  assert.ok(c.x > 0.3);
  c.st[GLC] = c.sp.ph.caps[GLC] - 1;
  assert.ok(w.secrete(c, 0));
  assert.equal(c.st[GLC], c.sp.ph.caps[GLC]);
  assert.equal(f.m, 11);
  const released = w.F[GLC].reduce((a, b) => a + b, 0) * HOLDS[GLC];
  assert.ok(Math.abs(released - 10) < 1e-5);
  w.flakes = [];
  w.moveCell(c, 0.02);
  assert.equal(c.hold, null);
});

test('attached attacks hit only the held cell, respect shields and trigger escape', () => {
  const w = pond(), c = cell('pilus', 'protease', 'slime'), prey = cell('slime'), other = cell('slime');
  prey.x = 1; other.x = 2; w.player = c; w.cells = [prey, other];
  assert.equal(w.attach(c), 'cell');
  prey.shield = 2;
  const hp = prey.hp;
  assert.ok(w.secrete(c, 0));
  assert.ok(Math.abs(hp - prey.hp - 15 * 1.35 * 0.22) < 1e-6);
  assert.equal(other.hp, hp);
  w.think(prey);
  assert.equal(prey.want, 0);
  assert.equal(prey.thrust, 1);
  c.cd = 0;
  assert.ok(w.secrete(c, 1));
  assert.ok(prey.slow > 0);
  assert.equal(c.shield, 0);
  assert.equal(w.puffs.length, 1);
  assert.equal(w.puffs[0].c, prey);
  assert.equal(w.puffs[0].agent, 'slime');
  assert.equal(w.attach(c), null);
  c.cd = 0; w.secrete(c, 0);
  assert.equal(w.puffs.length, 2);
  assert.equal(w.puffs[1].c, c);
});

for (const grip of [true, false]) test('wild forager approaches, feeds and lingers ' + (grip ? 'with pili' : 'without pili'), () => {
  const w = pond(), c = cell('flagellum', 'glycosidase', ...(grip ? ['pilus'] : []));
  w.spawnFlake(1, 0, 'protein', 22); w.spawnFlake(10, 0, 'sugar', 22);
  const f = w.flakes[1], start = c.st[GLC];
  w.cells = [c];
  for (let i = 0; i < 500 && !c.harvest; i++) {
    w.t += 0.02; w.buildHash();
    if (i % 11 === 0) w.think(c);
    w.moveCell(c, 0.02);
  }
  assert.equal(c.harvest?.flake, f);
  assert.equal(!!c.hold, grip);
  assert.equal(c.st[GLC] > start, grip);
  const atp = c.atp;
  for (let i = 0; i < 100; i++) {
    w.t += 0.02;
    if (i % 11 === 0) w.think(c);
    w.moveCell(c, 0.02); w.stepPuffs(0.02);
  }
  assert.equal(c.atp, atp);
  assert.ok(f.m < 22);
  assert.ok(Math.abs(c.x - f.x) < 2);
  live(c, w.envAt(c.x, c.y, c), 0.22, { trace: true });
  assert.ok(c.came[GLC] > 0);
  assert.ok(c.st[GLC] > start);
});

test('hunters choose the enzyme matching the wall and use their pilus', () => {
  const w = pond(), c = cell('pilus', 'glycosidase', 'protease'), prey = cell('slime');
  c.sp.hunter = true; prey.x = 1;
  w.cells = [c, prey]; w.buildHash();
  const hp = prey.hp;
  w.think(c);
  assert.equal(c.hold.cell, prey);
  assert.ok(hp - prey.hp > 15);
  assert.equal(w.puffs.length, 0);
});

test('a wild cell follows the gradient of a missing nutrient and saves ATP when depleted', () => {
  const w = pond(), c = cell('flagellum', 'protease');
  w.conc = (i, x, y) => i === AA && y > 2 ? 1 : 0;
  w.think(c);
  assert.equal(c.want, Math.PI / 2);
  w.spawnFlake(1, 0, 'protein', 22);
  c.atp = 2;
  w.think(c);
  assert.equal(c.thrust, 0);
  assert.equal(w.puffs.length, 0);
});

test('a broken tether cannot deliver a remote attack or spend resources', () => {
  const w = pond(), c = cell('pilus', 'bacteriocin'), prey = cell('slime');
  prey.x = 1; w.cells = [prey];
  assert.equal(w.attach(c), 'cell');
  const atp = c.atp, hp = prey.hp;
  prey.x = 50;
  assert.equal(w.secrete(c, 0), false);
  assert.equal(c.hold, null);
  assert.equal(c.atp, atp);
  assert.equal(prey.hp, hp);
  assert.equal(w.puffs.length, 0);
});

for (const [agent, kind, i, other] of [['lipase', 'membrane', FA, 'dna'], ['nuclease', 'dna', NUC, 'membrane']]) {
  test(agent + ' recovers only matching debris without attacking live cells', () => {
    const w = pond(), c = cell(agent), prey = cell('slime');
    assert.equal(AGENTS[agent].who, 'Vibrio cholerae');
    assert.equal(offensive(agent), false);
    assert.equal(w.bite(agent, prey.sp.g), 0);
    const hp = prey.hp;
    w.cells = [prey];
    w.spawnFlake(1, 0, kind, 12);
    w.spawnFlake(1, 0, other, 12);
    assert.ok(w.secrete(c, 0));
    w.buildHash();
    for (let n = 0; n < 50; n++) w.stepPuffs(0.02);
    assert.equal(prey.hp, hp);
    assert.equal(prey.danger, undefined);
    assert.equal(w.flakes[1].m, 12);
    const released = w.F[i].reduce((a, b) => a + b, 0) * HOLDS[i];
    assert.ok(released > 0 && Math.abs(released + w.flakes[0].m - 12) < 1e-5);
  });

  test(agent + ' guides a wild cell to matching debris', () => {
    const w = pond(), c = cell('pilus', agent);
    c.st[i] = 0;
    w.spawnFlake(0, 0, other, 20);
    w.spawnFlake(1, 0, kind, 12);
    w.think(c);
    assert.equal(c.harvest?.flake, w.flakes[1]);
    assert.ok(c.st[i] > 0);
  });

  test(agent + ' can harvest a single lysed cell through a pilus without creating mass', () => {
    const w = pond(), prey = cell('slime'), c = cell('pilus', agent);
    w.player = prey;
    prey.st.fill(0);
    w.lyse(prey);
    const f = w.flakes.find(f => f.k === kind);
    const b = BUILD.find(b => b.i === i);
    const total = prey.sp.ph.cost[b.k] / b.per;
    assert.ok(Math.abs(f.m - total / 2) < 1e-6);
    c.st[i] = 0;
    assert.equal(w.attach(c, { flake: f }), 'flake');
    assert.ok(w.secrete(c, 0));
    assert.ok(c.st[i] > 0);
    const dissolved = w.F[i].reduce((a, b) => a + b, 0) * HOLDS[i];
    assert.ok(Math.abs(c.st[i] + f.m + dissolved - total) < 1e-5);
  });
}
