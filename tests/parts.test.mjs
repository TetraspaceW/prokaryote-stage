import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEM, IX, RX, REACTIONS, energyAt } from '../js/chem.js';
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

test('synthesis names describe the building block even when oxygen accepts electrons', () => {
  assert.equal(RX['ch4+nh3+o2>aa+h2o'].name, 'Methane-fed amino acid synthesis complex');
  assert.equal(RX['ace+nh3+o2+pho>h2o+nuc'].name, 'Acetate-fed nucleotide synthesis complex');
  assert.equal(RX['ace+o2>co2+h2o'].name, 'Acetate oxidase');
  assert.equal(RX['glc+o2>co2+h2o'].name, 'Aerobic respiratory chain');
});

test('nitrate reduction, ammonification, denitrification and synthesis have distinct names', () => {
  assert.equal(RX['glc+no3>co2+h2o+no2'].name, 'Glucose-dependent nitrate reductase');
  assert.equal(RX['glc+no3>co2+h2o+nh3'].name, 'Glucose-dependent nitrate ammonifier');
  assert.equal(RX['ch4+no3>co2+h2o+n2'].name, 'Methane denitrification chain');
  assert.equal(RX['ch4+no3>co2+h2o+n2o'].name, 'Truncated methane denitrification chain');
  assert.equal(RX['ace+no2>co2+h2o+nh3'].name, 'Acetate-dependent nitrite ammonifier');
  assert.equal(RX['ace+no3>aa+co2+h2o'].name, 'Acetate-fed nitrate assimilation chain');
  assert.equal(RX['glc+no3+pho>co2+h2o+nuc'].name, 'Glucose-fed nucleotide synthesis complex');
  assert.equal(RX['ch4+no3>ace+h2o+nh3'].name, 'Acetate-forming nitrate ammonifier');
});

test('mixed nitrogen sources and split products do not imply a specific nitrogen pathway', () => {
  assert.equal(RX['aa+no3>co2+h2o+nh3'].name, 'Ammonia-forming amino acid dehydrogenase');
  assert.equal(RX['aa+no3>co2+h2o+n2'].name, 'Nitrogen-forming amino acid dehydrogenase');
  assert.equal(RX['ch4+no3>aa+h2o+nh3'].name, 'Methane-fed amino acid synthesis complex');
  for (const r of REACTIONS.filter(r => !r.known && /ammonifier|denitrification|assimilation/.test(r.name))) {
    for (const side of [r.re, r.pr]) assert.equal(side.filter(([i]) => CHEM[i].a.N).length, 1, r.key);
  }
});

test('ambiguous donors can be omitted while retaining the product and inferred enzyme type', () => {
  assert.equal(RX['co2+h2o>ch4+o2'].name, 'Oxygen-forming carbon dioxide reductase');
  const r = RX['co2+h2o+nuc>aa+o2+pho'];
  assert.equal(r.name, 'Oxygen-evolving amino acid synthesis complex');
  assert.equal(r.enzymeType, 'oxidoreductase');
});

test('generated names, including power-specific variants, never reuse curated names', () => {
  const labels = r => [r.name, r.lightName, r.ligase?.name].filter(Boolean);
  const curated = new Set(REACTIONS.filter(r => r.known).flatMap(labels));
  for (const r of REACTIONS.filter(r => !r.known)) {
    for (const label of labels(r)) assert.ok(!curated.has(label), r.key + ' uses ' + label);
    assert.equal(r.who, null, r.key);
  }
});

test('shared names have explicit substrates and products in the editor', () => {
  const nitrate = enzyme('glc+no3+pho>co2+h2o+nuc', 'atp');
  const nitrite = enzyme('glc+no2+pho>co2+h2o+nuc', 'atp');
  assert.equal(nitrate.name, nitrite.name);
  for (const html of [false, true]) {
    const details = p => Object.fromEntries(facts(p, html));
    assert.match(details(nitrate).Substrates, /Nitrate/);
    assert.match(details(nitrite).Substrates, /Nitrite/);
    assert.match(details(nitrate).Products, /Nucleotides/);
    assert.equal(details(nitrate)['Inferred name'], 'glucose:nitrate oxidoreductase');
  }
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
  assert.equal(RX['aa+h2o>glc+nh3'].enzymeType, 'deaminase');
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

test('single redox partners retain their enzyme class and can name the gas released', () => {
  assert.equal(RX['glc>fa+o2'].name, 'Oxygen-evolving lipid synthesis complex');
  assert.equal(RX['glc>fa+o2'].enzymeType, 'oxidoreductase');
  assert.equal(RX['nh3>h2+n2'].name, 'Hydrogen-forming ammonia oxidoreductase');
  assert.equal(RX['so4>h2s+o2'].name, 'Oxygen-forming sulfate reductase');
  assert.equal(RX['no3>h2o+n2+o2'].name, 'Nitrogen-forming nitrate reductase');
});

test('carbon fixation identifies the synthesis product and a clear mineral donor', () => {
  assert.equal(RX['co2+h2>fa+h2o'].name, 'Hydrogen-driven lipid synthesis complex');
  assert.equal(RX['co2+h2o+n2>glc+no3'].name, 'Carbon-fixing glucose synthesis complex');
  assert.equal(RX['h2o+n2+o2>no3'].name, 'Nitrate-forming dinitrogen oxidase');
});

test('oxygenase requires all products to be organic', () => {
  for (const id of ['glc', 'ace']) assert.equal(RX['fa+o2>' + id].enzymeType, 'oxygenase');
  assert.equal(RX['fa+nh3+o2>aa+h2o'].enzymeType, 'oxidase');
});

test('multiple organic inputs or no external electron donor retain descriptive enzyme names', () => {
  assert.equal(RX['aa+ch4>fa+h2o+nh3'].name, 'Deaminating methane dehydrogenase');
  assert.equal(RX['h2o+no3>nh3+o2'].name, 'Ammonia-forming nitrate reductase');
});

test('respiratory chains distinguish complete oxidation from synthesis and partial oxidation', () => {
  assert.equal(RX['glc+so4>co2+h2o+h2s'].name, 'Glucose–sulfate respiratory chain');
  assert.equal(RX['fe3+nuc>co2+fe2+h2o+nh3+pho'].name, 'Nucleotide–iron respiratory chain');
  assert.equal(RX['ch4+so4>glc+h2o+h2s'].name, 'Methane-fed glucose synthesis complex');
  assert.equal(RX['ch4+so4>ace+h2o+h2s'].name, 'Sulfate-reducing methane dehydrogenase');
  for (const r of REACTIONS.filter(r => !r.known && r.name.endsWith('respiratory chain'))) {
    assert.ok(energyAt(r, 25) < 0, r.key);
    assert.ok(!r.pr.some(([i]) => i !== IX.co2 && CHEM[i].a.C), r.key);
  }
});

test('fallback names qualify the original enzyme class with one word', () => {
  const generated = REACTIONS.filter(r => !r.who);
  for (const r of generated.filter(r => r.adjective)) {
    assert.equal(r.name.toLowerCase(), r.adjective + ' ' + r.baseName);
    assert.doesNotMatch(r.adjective, /\s/, r.key);
  }
});

test('secondary redox names follow the oxidation change across different substrates', () => {
  assert.equal(RX['glc+h2o+n2>co2+nh3'].name, 'Dinitrogen-reducing glucose dehydrogenase');
  assert.equal(RX['glc+nh3>ch4+h2o+n2'].name, 'Glucose-reducing ammonia dehydrogenase');
  // Two nitrogen sources make the atom transfer ambiguous, even though both feed ammonia.
  assert.doesNotMatch(RX['h2o+n2+nuc>co2+nh3+pho'].name, /dinitrogen-reducing|ammonifier/i);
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
