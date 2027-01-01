import test from 'node:test';
import assert from 'node:assert/strict';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { IX } from '../js/chem.js';
import { NA, MIX } from '../js/climate.js';
import { System } from '../js/bulk.js';
import { geology, compile, patch } from '../js/geology.js';
import { TODAY, YEARS, photochemistry } from '../js/processes.js';

const close = (a,b) => assert.ok(Math.abs(a-b) <= Math.abs(b)*1e-10, a+' vs '+b);
const mol = id => NA * MIX(IX[id]);
const ozoneMol = sky => sky.ozoneDU * 2.69e20 * 5.1e14 / 6.02214076e23;
const atoms = sky => 2 * sky.o2 * mol('o2') + 3 * ozoneMol(sky);
const air = (p,key) => p.burns.find(r => r.pool === p.air && r.key === key);

test('ozone borrows exactly three oxygen atoms per molecule over the whole oxygen range', () => {
  const K = geology.constants.ozoneHalfPAL, modern = photochemistry(TODAY).o2;
  const production = o2 => o2 / (o2 + K * TODAY);
  for (const incident of [0, 0.1, 1, 2]) {
    let previous = 0;
    for (const pal of [0, 1e-25, 1e-12, 1e-6, 0.001, 0.01, 0.02, 0.1, 1, 20]) {
      const total = pal * TODAY, sky = photochemistry(total,incident);
      assert.ok(sky.o2 >= 0 && sky.ozoneDU >= previous);
      close(atoms(sky), 2 * total * mol('o2'));
      close(sky.ozoneDU / 300, incident * production(sky.o2) / production(modern));
      close(sky.uv, incident * geology.constants.modernUV ** (sky.ozoneDU / 300));
      if (!incident || !pal) assert.equal(sky.ozoneDU,0);
      else assert.ok(sky.ozoneDU > previous && sky.o2 < total);
      previous = sky.ozoneDU;
    }
  }
  close(photochemistry(TODAY).ozoneDU,300);
});

test('loading an atmospheric inventory rebuilds the shield without counting ozone twice', () => {
  const p = planet('oxic');
  p.air.c[IX.o2] = 0.0015;
  const before = p.sky(), saved = p.save();
  assert.equal(saved.air.o2, before.total);
  p.air.c[IX.o2] = 0;
  assert.equal(p.sky().ozoneDU, 0);
  p.load(saved);
  assert.deepEqual(p.sky(), before);
});

test('one trial sky supplies lower air and surface water while methane photolysis sees incident UV', () => {
  const p = planet(), c = p.air.c, w = p.water.shallows;
  c.fill(1e-6);
  w.c[IX.fe2] = 1;
  const rust = p.burns.find(r => r.pool === w && r.key === 'fe2+h2o>fe3+h2');
  c[IX.o2] = 0;
  const unshielded = rust.pace(IX.fe3);
  assert.ok(unshielded > 0 && rust.reads.includes(p.air));
  const gas = (key,i) => -air(p,key).pace(i) * YEARS(1) / c[i];
  const modern = photochemistry(TODAY);
  for (const pal of [0, 1e-12, 1e-4, 0.01, 1, 2, 0.01]) {
    c[IX.o2] = pal * TODAY;
    for (const incident of [1, 0.5, 0]) {
      p.k.incidentUV = incident;
      const sky = p.sky();
      close(gas('h2s>h2+sulfur',IX.h2s) * 3 / 365.25, sky.uv);
      close(gas('nh3>h2+n2',IX.nh3) * 10, sky.uv);
      close(gas('n2o>n2+o2',IX.n2o) * 0.12, sky.uv);
      close(rust.pace(IX.fe3) / unshielded, sky.uv);
      close(gas('ch4+h2o>co2+h2',IX.ch4) * 27000, incident);
      const oxidising = (sky.uv / modern.uv) * (sky.o2 / modern.o2);
      close(gas('h2+o2>h2o',IX.h2) * 8.3, oxidising);
      close(gas('ch4+o2>co2+h2o',IX.ch4) * 9.1, oxidising);
      close(gas('h2s+o2>so4',IX.h2s) * 3 / 365.25, oxidising);
    }
  }
});

test('trial methane loss scales with methane, free oxygen and transmitted UV', () => {
  const p = planet(), trial = p.air.c.slice();
  const methane = air(p,'ch4+o2>co2+h2o');
  const modern = photochemistry(TODAY);
  for (const pal of [0, 1e-10, 1e-4, 0.01, 0.1, 1]) {
    trial[IX.o2] = pal * TODAY;
    const sky = photochemistry(trial[IX.o2]);
    const rate = (sky.o2 / modern.o2) * (sky.uv / modern.uv) / YEARS(9.1);
    for (const gas of [0, 1e-5, 2e-5]) {
      trial[IX.ch4] = gas;
      close(-methane.pace(IX.ch4,trial), gas * rate);
    }
  }
  assert.equal(p.sky().ozoneDU,0);
  assert.equal(p.sky().uv,1);
});

test('an accepted H₂ oxidation draws from one oxygen inventory as ozone re-equilibrates', () => {
  const p = planet(), c = p.air.c;
  c[IX.o2] = TODAY * 0.01;
  c[IX.h2] = 0.001;
  const before = p.sky(), hydrogen = c[IX.h2];
  const system = new System([], [p.air], [air(p,'h2+o2>h2o')]);
  system.step(YEARS(1));
  assert.ok(!system.skipped && c[IX.h2] < hydrogen);
  assert.ok(p.sky().ozoneDU < before.ozoneDU && p.sky().uv > before.uv);
  close(atoms(before) - atoms(p.sky()), (hydrogen - c[IX.h2]) * mol('h2'));
});

test('UV has its own history and rejects invalid rates', () => {
  const custom = compile(patch(geology,{history:{incidentUV:'ageMa / 4200'}}));
  assert.equal(custom.incidentUV(2100),0.5);
  assert.equal(custom.incidentUV(0),0);
  assert.throws(() => custom.incidentUV(-1),/incident UV/);
  for (const constants of [{ozoneHalfPAL:0},{modernUV:0},{modernUV:2}])
    assert.throws(() => compile(patch(geology,{constants})),/Invalid geology/);
});
