import test from 'node:test';
import assert from 'node:assert/strict';
import { CHEM, IX, RX, REACTIONS } from '../js/chem.js';
import { makePart, socketName } from '../js/parts.js';
import { Rng } from '../js/util.js';

test('the default catalog resolves 63 distinct curated reactions with biological examples', () => {
  const names = new Set();
  for (const r of REACTIONS) {
    assert.equal(r.known, Boolean(r.who), r.key);
    if (!r.known) continue;
    assert.ok(r.name && !names.has(r.name), r.key);
    names.add(r.name);
    assert.equal(socketName(r.key), r.name);
  }
  assert.equal(names.size, 63);
});

test('both prokaryotic lipid synthesis routes use the palmitic acid representative', () => {
  const lipid = CHEM[IX.fa];
  assert.equal(lipid.name, 'Lipids');
  assert.equal(lipid.root, 'lipid');
  assert.equal(lipid.as, 'palmitic acid');
  assert.equal(lipid.formula, 'C16H32O2');
  for (const [input, label] of [['ace', 'Acetate'], ['glc', 'Glucose']]) {
    const r = RX[input + '>co2+fa+h2o'];
    assert.equal(r.name, label + '-fed lipid synthesis complex');
    assert.equal(r.who, 'prokaryotes');
  }
});

test('a curated name takes precedence over the generated donor name', () => {
  const r = RX['ace+h2o>co2+h2'];
  assert.equal(r.name, 'Reverse Wood–Ljungdahl complex');
  assert.equal(r.who, 'Thermacetogenium phaeum');
  assert.equal(r.baseName, 'acetate dehydrogenase');
});

test('alternative biosynthesis routes have distinct names and examples', () => {
  for (const [key, name, who] of [
    ['glc+no3>aa+co2+h2o', 'Nitrate assimilation chain', 'Klebsiella oxytoca'],
    ['glc+no2>aa+co2+h2o', 'Nitrite assimilation chain', 'Klebsiella oxytoca'],
    ['ace+nh3>aa+h2o', 'Acetate-fed amino acid synthesis complex', 'Escherichia coli'],
    ['aa+co2+nh3+pho>h2o+nuc', 'Amino acid-fed purine synthesis pathway', 'Escherichia coli'],
    ['aa+h2o>co2+fa+nh3', 'Amino acid-fed lipid synthesis complex', 'Shewanella piezotolerans'],
  ]) {
    assert.equal(RX[key].name, name);
    assert.equal(RX[key].who, who);
  }
});

test('nitrogen fixation keeps its biological name and example', () => {
  const reaction = RX['h2+n2>nh3'];
  assert.equal(reaction.known, true);
  assert.equal(reaction.name, 'Nitrogenase');
  assert.equal(reaction.who, 'Azotobacter');
});

test('unsupported balances remain playable with generated names and ordinary discovery weights', () => {
  for (const key of [
    'ch4+no3>co2+h2o+n2', 'ch4+so4>co2+h2o+h2s', 'glc+so4>co2+h2o+h2s',
    'co2+h2+nh3>aa+h2o', 'h2o>h2+o2', 'glc+h2o>co2+h2', 'glc>ch4+co2', 'aa+h2o>ch4+co2+nh3',
    'h2o+nuc+o2>co2+nh3+pho',
    'fe3+nh3>fe2+h2o+n2', 'ch4+h2o>co2+h2',
  ]) {
    const r = RX[key];
    assert.equal(r.known, false, key);
    assert.equal(r.who, null, key);
    assert.ok(r.name, key);
    const part = makePart('enzyme', { rx: key, ring: 0, T: 25, pH: 7 }, Rng(key));
    assert.equal(part.name, r.name);
    assert.equal(part.rx, key);
  }
  assert.equal(RX['glc>ch4+co2'].name, 'Decarboxylating glucose oxidoreductase');
});

test('iron-dependent nitrate reduction distinguishes nitrogen gas from nitrite', () => {
  const chain = RX['fe2+h2o+no3>fe3+n2'];
  const reductase = RX['fe2+h2o+no3>fe3+no2'];
  assert.equal(chain.name, 'Iron–nitrate respiratory chain');
  assert.equal(reductase.name, 'Iron-dependent nitrate reductase');
  assert.equal(chain.who, 'Pseudogulbenkiania sp. strain 2002');
  assert.equal(reductase.who, chain.who);
});

test('the iron–nitrite chain completes the iron–nitrate balance', () => {
  const r = RX['fe2+h2o+no2>fe3+n2'];
  assert.equal(r.name, 'Iron–nitrite respiratory chain');
  assert.equal(r.who, 'Pseudogulbenkiania sp. strain 2002');
  assertBalance('fe2+h2o+no3>fe3+n2', 'fe2+h2o+no3>fe3+no2', 2, r.key, 1, 1);
});

test('iron-coupled sulfate reduction has a curated partner example', () => {
  const r = RX['fe2+h2o+so4>fe3+h2s'];
  assert.equal(r.name, 'Iron–sulfate respiratory chain');
  assert.equal(r.who, 'Candidatus Desulfofervidus');
});

test('the two ferredoxin steps have distinct biological examples', () => {
  const photosystems = RX['fe3>fe2+h2o+o2'];
  const hydrogenase = RX['fe2+h2o>fe3+h2'];
  assert.equal(photosystems.name, 'Oxygenic photosynthetic electron transport chain');
  assert.equal(photosystems.who, 'Cyanobacteria');
  assert.equal(hydrogenase.name, 'Ferredoxin-dependent hydrogenase');
  assert.equal(hydrogenase.who, 'Synechocystis');
});

test('the single amino acid balance represents alanine fermentation', () => {
  const r = RX['aa+h2o>ace+nh3'];
  assert.equal(r.name, 'Alanine fermentation complex');
  assert.equal(r.who, 'Acetobacterium woodii');
});

test('acetate-producing nucleotide fermentation has a biological example', () => {
  const r = RX['h2o+nuc>ace+co2+nh3+pho'];
  assert.equal(r.name, 'Nucleotide fermentation complex');
  assert.equal(r.who, 'Peptococcus prevotii');
});

test('named constituents can replace aggregate balances with matching intermediate fluxes', () => {
  for (const [target, a, m, b, n, count] of [
    ['h2o+nuc+o2>co2+nh3+pho', 'h2o+nuc>ace+co2+nh3+pho', 1, 'ace+o2>co2+h2o', 15, 2],
    ['h2o>h2+o2', 'fe3>fe2+h2o+o2', 1, 'fe2+h2o>fe3+h2', 2, 1],
    ['ch4+so4>co2+h2o+h2s', 'ch4+fe3>co2+fe2+h2o', 1, 'fe2+h2o+so4>fe3+h2s', 1, 1],
    ['aa+h2o>ch4+co2+nh3', 'aa+h2o>ace+nh3', 1, 'ace>ch4+co2', 3, 1],
    ['glc>ch4+co2', 'glc>ace', 1, 'ace>ch4+co2', 3, 1],
    ['glc+so4>co2+h2o+h2s', 'glc>ace', 1, 'ace+so4>co2+h2o+h2s', 3, 1],
    ['glc+h2o>co2+h2', 'glc>ace', 1, 'ace+h2o>co2+h2', 3, 1],
    ['co2+h2+nh3>aa+h2o', 'co2+h2>glc+h2o', 1, 'glc+nh3>aa+h2o', 1, 2],
    ['ch4+no3>co2+h2o+n2', 'ch4+no3>co2+h2o+no2', 2, 'ch4+no2>co2+h2o+n2', 1, 1],
    ['fe3+nh3>fe2+h2o+n2', 'fe3+nh3>fe2+h2o+no2', 1, 'nh3+no2>h2o+n2', 1, 1],
  ]) {
    assert.ok(RX[a].known && RX[b].known && !RX[target].known, target);
    assertBalance(target, a, m, b, n, count);
  }
});

function assertBalance(target, a, m, b, n, count) {
  const delta = new Map();
  for (const [key, runs] of [[a, m], [b, n], [target, -count]]) {
    for (const [side, sign] of [[RX[key].pr, 1], [RX[key].re, -1]]) {
      for (const [i, amount] of side) delta.set(i, (delta.get(i) || 0) + sign * runs * amount);
    }
  }
  assert.ok([...delta.values()].every(x => x === 0), target);
}
