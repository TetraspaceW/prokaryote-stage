import test from 'node:test';
import assert from 'node:assert/strict';
import { IX, RX, REACTIONS } from '../js/chem.js';
import { Game } from '../js/game.js';
import { facts, makePart, socketName } from '../js/parts.js';
import { Rng } from '../js/util.js';

const enzyme = (rx, source) => makePart('enzyme', { rx, source, T: 25, pH: 7, ring: 1 }, Rng(42));
const inferred = part => Object.fromEntries(facts(part))['Inferred name'];

test('only light-powered enzymes use photosystem names', () => {
  for (const rx of ['co2+h2o>glc+o2', 'co2+h2o+h2s>glc+so4', 'co2+fe2+h2o>fe3+glc', 'h2o>h2+o2']) {
    assert.match(enzyme(rx, 'light').name, /photosystem/i, rx);
    assert.doesNotMatch(enzyme(rx, 'atp').name, /photo/i, rx);
    assert.doesNotMatch(socketName(rx), /photo/i, rx);
  }
});

test('oxygen acceptance takes precedence over donor and product names', () => {
  assert.equal(RX['ch4+nh3+o2>aa+h2o'].name, 'Aminating methane oxidase');
  assert.equal(RX['glc+o2>co2+h2o'].name, 'Aerobic respiratory chain');
});

test('a unique donor takes precedence over a known acceptor', () => {
  assert.equal(RX['aa+no3>co2+h2o+nh3'].name, 'Ammonia-forming amino acid dehydrogenase');
  assert.equal(RX['aa+no3>co2+h2o+n2'].name, 'Carbon-dioxide-forming amino acid dehydrogenase');
  assert.equal(RX['ace+no2>co2+h2o+nh3'].name, 'Nitrite-reducing acetate dehydrogenase');
  assert.equal(RX['co2+h2o+h2s+nuc>aa+pho+so4'].name, 'Carboxylating sulfide dehydrogenase');
});

test('ambiguous donors use the acceptor or a generic redox name', () => {
  assert.equal(RX['co2+h2o>ch4+o2'].name, 'Oxygen-forming carbon dioxide reductase');
  assert.equal(RX['co2+h2o+nuc>aa+o2+pho'].name, 'Oxidoreductase');
});

test('catalogue reactions have usable names', () => {
  for (const r of Object.values(RX)) {
    assert.match(r.name, /^[A-Z]/, r.key);
    assert.doesNotMatch(r.name, /undefined|\(\)|photosystem/i, r.key);
  }
  for (const r of REACTIONS) if (!r.who) assert.doesNotMatch(r.name, /conversion complex|[()]/, r.key);
});

test('loading a save refreshes enzyme names even without a web tile', () => {
  const game = new Game({ start: 'phototroph', seed: 'naming', name: 'Test' });
  const save = JSON.parse(JSON.stringify(game.save()));
  const part = save.base.i.find(it => it.p.rx === 'co2+h2o>glc+o2').p;
  delete part.id;
  part.source = 'atp';
  const loaded = Game.load(save);
  const enzyme = loaded.sp.g.items.find(it => it.p.rx === part.rx && it.p.source === 'atp');
  assert.equal(enzyme.p.name, 'Oxygen-evolving glucose synthase');
});

test('details name the donor first and omit ambiguous pairs', () => {
  assert.equal(inferred(enzyme('ch4+nh3+o2>aa+h2o', 'atp')), 'methane:oxygen oxidoreductase');
  assert.equal(inferred(enzyme('co2+h2o+nuc>aa+o2+pho', 'light')), undefined);
});

test('oxidation and reduction of one element can involve one or two substrates', () => {
  assert.equal(RX['h2o+n2>nh3+no3'].systematic, 'dinitrogen:dinitrogen oxidoreductase');
  assert.equal(RX['ch4+co2>glc'].systematic, 'methane:carbon dioxide oxidoreductase');
  assert.equal(RX['glc>co2+fa+h2o'].systematic, 'glucose:glucose oxidoreductase');
});

test('hydrolysis requires evidence of a bound group, and water alone is insufficient', () => {
  assert.equal(RX['aa+h2o>glc+nh3'].name, 'Glucose-forming amino acid deaminase');
  assert.equal(RX['h2o+nuc>co2+glc+nh3+pho'].systematic, 'nucleotide phosphohydrolase');
  assert.doesNotMatch(RX['fa+h2o>ch4+co2'].systematic, /hydrolase/);
});

test('ligase requires an ATP-powered two-molecule join', () => {
  const rx = 'ch4+co2>ace', light = enzyme(rx, 'light'), atp = enzyme(rx, 'atp');
  assert.equal(light.name, 'Methane carboxylase');
  assert.equal(inferred(light), 'acetate carboxy-lyase');
  assert.equal(atp.name, 'Methane–carbon dioxide ligase');
  assert.equal(inferred(atp), 'methane:carbon dioxide ligase');
  assert.doesNotMatch(enzyme('ch4+co2>glc', 'atp').name, /ligase/);
});

test('a single redox partner uses oxidoreductase, except for oxygen-releasing oxyanions', () => {
  assert.equal(RX['glc>fa+o2'].name, 'Oxygen-forming glucose oxidoreductase');
  assert.equal(RX['nh3>h2+n2'].name, 'Ammonia oxidoreductase');
  assert.equal(RX['so4>h2s+o2'].name, 'Oxygen-forming sulfate reductase');
  assert.equal(RX['no3>h2o+n2+o2'].name, 'Nitrogen-forming nitrate reductase');
});

test('hydrogen and nitrogen donors have specific names, with oxygen acceptance first', () => {
  assert.equal(RX['co2+h2>fa+h2o'].name, 'Carbon-fixing hydrogenase');
  assert.equal(RX['co2+h2o+n2>glc+no3'].name, 'Dinitrogen-oxidizing carbon dioxide reductase');
  assert.equal(RX['h2o+n2+o2>no3'].name, 'Nitrate-forming dinitrogen oxidase');
});

test('oxygenase requires all products to be organic', () => {
  for (const id of ['glc', 'ace']) assert.match(RX['fa+o2>' + id].name, / lipid oxygenase$/);
  assert.equal(RX['fa+nh3+o2>aa+h2o'].name, 'Aminating lipid oxidase');
});

test('a distinctive secondary transformation outranks a product', () => {
  // This methane oxidase is the only one making either nucleotides or consuming phosphate.
  assert.equal(RX['ch4+nh3+o2+pho>h2o+nuc'].name, 'Phosphorylating methane oxidase');
  assert.equal(RX['aa+ch4>fa+h2o+nh3'].name, 'Deaminating methane dehydrogenase');
  assert.equal(RX['h2o+no3>nh3+o2'].name, 'Ammonia-forming nitrate reductase');
});

test('an adjective can narrow a group without picking out just one reaction', () => {
  for (const product of ['glc', 'ace', 'fa']) {
    assert.equal(RX['ch4+so4>' + product + '+h2o+h2s'].name, 'Sulfate-reducing methane dehydrogenase');
  }
  assert.equal(RX['ch4+h2o>co2+h2'].name, 'Hydrogen-forming methane dehydrogenase');
  assert.equal(RX['nh3+o2>h2o+n2'].name, 'Ammonia oxidase');
});

test('every generated adjective narrows its group with just one word', () => {
  const generated = REACTIONS.filter(r => !r.who);
  for (const r of generated.filter(r => r.adjective)) {
    assert.equal(r.name.toLowerCase(), r.adjective + ' ' + r.baseName);
    assert.ok(generated.some(q => q.baseName === r.baseName && q.adjective !== r.adjective), r.key);
  }
});

test('secondary redox names follow the oxidation change across different substrates', () => {
  assert.equal(RX['glc+h2o+n2>co2+nh3'].name, 'Dinitrogen-reducing glucose dehydrogenase');
  assert.equal(RX['glc+no3>co2+h2o+nh3'].name, 'Nitrate-reducing glucose dehydrogenase');
  assert.equal(RX['glc+nh3>ch4+h2o+n2'].name, 'Glucose-reducing ammonia dehydrogenase');
  // Two nitrogen sources make the atom transfer ambiguous, even though both feed ammonia.
  assert.equal(RX['h2o+n2+nuc>co2+nh3+pho'].name, 'Dinitrogen-consuming nucleotide dehydrogenase');
});

test('generated names retain the enzyme type and compound indices', () => {
  const oxidase = RX['ch4+nh3+o2>aa+h2o'];
  assert.equal(oxidase.enzymeType, 'oxidase');
  assert.deepEqual(oxidase.namedCompounds, [IX.ch4]);
  const ligase = RX['ch4+co2>ace'].ligase;
  assert.equal(ligase.enzymeType, 'ligase');
  assert.deepEqual(ligase.namedCompounds, [IX.ch4, IX.co2]);
  assert.deepEqual(RX['co2+h2>fa+h2o'].namedCompounds, []);
});
