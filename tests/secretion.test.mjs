import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../js/world.js';
import { AA, GLC, express, live, newCell } from '../js/cell.js';
import { HOLDS, IX } from '../js/chem.js';
import { AGENTS, makePart } from '../js/parts.js';
import { Rng } from '../js/util.js';

function pond() {
  const w = new World('feeding', 'open', 0, 0);
  w.flakes = []; w.flow = () => [0, 0]; w.jiggle = () => {}; w.solidsNear = () => [];
  w.Tg.fill(25); w.Pg.fill(7);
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
  const aa = c.st[AA], atp = c.atp;
  assert.equal(w.attach(c), false);
  assert.ok(w.secrete(c, 0));
  w.buildHash();
  for (let i = 0; i < 50; i++) w.stepPuffs(0.02);
  assert.ok(w.flakes[0].m < 22);
  assert.equal(c.st[AA], aa - AGENTS.protease.cost.aa);
  assert.equal(c.atp, atp - AGENTS.protease.cost.atp);
  const released = w.F[AA].reduce((a, b) => a + b, 0) * HOLDS[AA];
  assert.ok(Math.abs(w.flakes[0].m + released - 22) < 1e-5);
});

test('pili require a matching enzyme and a flake in reach, and let go on depletion', () => {
  const w = pond(), c = cell('pilus', 'protease');
  w.spawnFlake(1, 0, 'sugar', 20); w.spawnFlake(12, 0, 'protein', 8);
  assert.equal(w.attach(c), false);
  w.flakes[1].x = 2;
  assert.equal(w.attach(c), 'flake');
  const aa = c.st[AA], atp = c.atp;
  assert.ok(w.secrete(c, 0));
  assert.equal(c.st[AA], aa - AGENTS.protease.cost.aa + 4);
  assert.equal(c.atp, atp - AGENTS.protease.cost.atp);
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
  assert.ok(f.m > 0 && f.m < 21);
  const released = w.F[GLC].reduce((a, b) => a + b, 0) * HOLDS[GLC];
  assert.ok(Math.abs(f.m + released + 1 - 22) < 1e-5);
  w.flakes = [];
  w.moveCell(c, 0.02);
  assert.equal(c.hold, null);
});

test('crowding preserves both falling food and the flake the player rides', () => {
  const w = pond(), c = w.player = cell('fimbriae', 'glycosidase');
  for (let j = 0; j < 160; j++) w.spawnFlake(1.5 + j, 0, 'sugar', 4);
  assert.equal(w.attach(c), 'flake');
  const ride = c.hold.flake;
  for (const mass of [4, 3]) w.spawnFlake(2, 0, 'sugar', mass, false, true);
  assert.ok(w.flakes.includes(ride));
  assert.equal(w.flakes.length, 160);
  const total = snow => w.flakes.reduce((s, f) => s + (f.snow === snow ? f.m : 0), 0);
  assert.equal(total(false), 640);
  assert.equal(total(true), 7);
});

test('riders travel with sinking snow and can digest it, with slower descent in sheltered mud', () => {
  const travel = silt => {
    const w = pond(), c = cell('fimbriae','glycosidase');
    w.preview = true;
    w.Sg.fill(silt);
    w.spawnFlake(1.5,0,'sugar',4,false,true);
    const f = w.flakes[0];
    assert.equal(w.attach(c),'flake');
    for (let j = 0; j < 50; j++) { w.step(0.02); w.moveCell(c,0.02); }
    assert.equal(c.hold.flake,f);
    assert.ok(c.y>0);
    assert.ok(Math.abs(c.y-f.y)<0.01);
    const dissolved = () => w.F[GLC].reduce((a,b) => a+b,0)*HOLDS[GLC];
    const before = c.st[GLC], water = dissolved();
    assert.ok(w.secrete(c,0));
    const shared = dissolved() - water;
    assert.ok(c.st[GLC]>before && shared>0);
    assert.ok(Math.abs(f.m+shared+c.st[GLC]-before-4)<1e-5);
    return c.y;
  };
  assert.ok(travel(0)>travel(1));
});

test('attached attacks hit only the held cell, respect shields and trigger escape', () => {
  const w = pond(), c = cell('pilus', 'protease', 'slime'), prey = cell('slime'), other = cell('slime');
  prey.x = 1; other.x = 2; w.player = c; w.cells = [prey, other];
  assert.equal(w.attach(c), 'cell');
  prey.shield = 2;
  const hp = prey.hp;
  assert.ok(w.secrete(c, 0));
  const exposed = cell('slime');
  w.strike(exposed, c, 'protease', 1, c.x, c.y);
  assert.ok(exposed.hp < prey.hp && prey.hp < hp);
  assert.ok(prey.shield < 2);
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

for (const [agent, kind, nutrient] of [['lipase', 'membrane', IX.fa], ['nuclease', 'dna', IX.nuc]]) {
  test('a wild cell with only ' + agent + ' can harvest ' + kind + ' flakes', () => {
    const w = pond(), c = cell('pilus', agent);
    c.st[nutrient] = 0;
    w.spawnFlake(0, 0, 'protein', 22);
    w.spawnFlake(1, 0, kind, 22);
    w.cells = [c];
    w.buildHash();
    w.think(c);
    const target = w.flakes[1];
    assert.equal(c.harvest?.flake, target);
    assert.equal(w.flakes[0].m, 22);
    assert.ok(c.st[nutrient] > 0 && c.st[nutrient] <= c.sp.ph.caps[nutrient]);
    const released = w.F[nutrient].reduce((a, b) => a + b, 0) * HOLDS[nutrient];
    assert.ok(Math.abs(target.m + c.st[nutrient] + released - 22) < 1e-5);
  });
}

test('hunters choose the enzyme matching the wall and use their pilus', t => {
  const w = pond(), c = cell('pilus', 'glycosidase', 'protease'), prey = cell('slime');
  c.sp.hunter = true; prey.x = 1;
  w.cells = [c, prey]; w.buildHash();
  const hp = prey.hp;
  const strike = t.mock.method(w, 'strike');
  w.think(c);
  assert.equal(c.hold.cell, prey);
  assert.equal(strike.mock.callCount(), 1);
  assert.equal(strike.mock.calls[0].arguments[2], 'protease');
  assert.ok(prey.hp < hp);
  assert.equal(w.puffs.length, 0);
});

test('a wild cell follows the gradient of a missing nutrient and saves ATP when depleted', () => {
  const w = pond(), c = cell('flagellum', 'protease');
  w.conc = (i, x, y) => i === AA && y > 2 ? 1 : 0;
  w.think(c);
  assert.equal(c.want, Math.PI / 2);
  w.spawnFlake(1, 0, 'protein', 22);
  c.atp = AGENTS.protease.cost.atp; // could pay for a shot but would empty its reserve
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
