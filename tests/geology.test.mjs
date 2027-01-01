import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, definitions, geology, land, luminosity, patch, uvReach } from '../js/geology.js';
import { compileHabitats } from '../js/habitats.js';
import { expression } from '../js/expression.js';
import { headlessPlanet as planet } from './fixtures/planet.mjs';
import { IX, CHEM, RX, NF, formula } from '../js/chem.js';
import { Reaction } from '../js/bulk.js';
import { Climate, GEO, LIT_MA, MIX, brightness, startingAir } from '../js/climate.js';
import { BIOME, sunlit } from '../js/habitats.js';
import { decay } from '../js/virus.js';

test('geological history evaluates the configured curves at absolute ages', () => {
  const history = { land: '0.25 + ageMa / 10000', luminosity: '1 - ageMa / 20000' };
  const model = compile(patch(geology, { history }));
  for (const t of [4200, 2800, 2200, 1700]) {
    assert.equal(model.land(t), 0.25 + t / 10000);
    assert.equal(model.luminosity(t), 1 - t / 20000);
    assert.ok(land(t) >= 0 && land(t) < 1);
    assert.ok(luminosity(t) > 0);
  }
  assert.ok(luminosity(4200) < luminosity(1700));
});

test('swimming preferences follow the reference temperature, light and pH after mods', () => {
  const habitat = (T,light,pH) => ({ ...geology.habitats.open, T, light, pH });
  const data = { habitatDefaults:geology.habitatDefaults, habitats:{
    cold:habitat(-1,0,10), mild:habitat(9,0.04,7), hot:habitat(39,1,6),
  }};
  const { cold, mild, hot } = compileHabitats(data);
  assert.deepEqual(cold.like,[0,0,0]);
  assert.deepEqual(mild.like,[0.25,0.2,0.75]);
  assert.deepEqual(hot.like,[1,1,1]);

  const edited = compileHabitats(patch(data,{habitats:{hot:{T:19,pH:4},mild:{light:0.25}}}));
  assert.deepEqual(edited.mild.like,[0.5,0.5,0.5]);
  assert.throws(() => compileHabitats(patch(data,{habitats:{mild:{like:[0,0,0]}}})),/habitats.mild.like/);
});

test('uniform temperature and pH leave only light to distinguish swimming habitats', () => {
  const dark = { ...geology.habitats.open, light:0 };
  const { a, b } = compileHabitats({ habitatDefaults:geology.habitatDefaults,
    habitats:{a:dark, b:{...dark, light:0.25}} });
  assert.deepEqual(a.like,[0.5,0,0.5]);
  assert.deepEqual(b.like,[0.5,0.5,0.5]);
});

test('rock inputs respond to their own source factors and respect site boundaries', () => {
  const p = planet();
  const rock = k => p.flows.find(t => t.id === k + "'s rock");
  const vents = p.burns.filter(r => r.key === geology.processes.hydrogen.reaction);
  assert.deepEqual(vents.map(r => r.pool.id).sort(), ['alkaline','smoker','spring']);
  const spring = vents.find(r => r.pool.id === 'spring'), onshore = spring.pace(IX.h2);
  assert.ok(onshore > 0);
  const h = vents[0].pace(IX.h2), sulfide = rock('mat').pace(IX.h2s);
  assert.ok(h > 0 && sulfide > 0);
  assert.equal(rock('spring').pace(IX.h2), 0);
  p.crustMol.ferrous *= 0.5;
  p.k.sea = 0.25;
  p.updateSources(0.5);
  assert.equal(vents[0].pace(IX.h2), h / 8);
  assert.equal(spring.pace(IX.h2), onshore / 2);
  assert.equal(rock('mat').pace(IX.h2s), sulfide);
  assert.equal(rock('smoker').pace(IX.fe2), 0);
  const save = p.save();
  assert.ok(!('modName' in save));
  assert.throws(() => p.load({ ...save, modName:'different' }), /different geology/);
  p.load(save);
});

test('cell and geological chemistry share one formula catalogue with stable cell slots', () => {
  const read = name => JSON.parse(readFileSync(new URL('../data/' + name,import.meta.url),'utf8'));
  assert.ok(!('molecules' in read('geology.json')));
  const { molecules } = read('molecules.json');
  const { chem, reactions } = compile(geology);
  assert.deepEqual(new Set(chem.map(c => c.id)),new Set(Object.keys(molecules)));
  assert.equal(chem.length,Object.keys(molecules).length);
  for (const c of CHEM) assert.equal(chem[IX[c.id]],c);
  // Existing saves use positional slots. New stored compounds can append.
  const saved = ['co2','o2','nh3','glc','aa','ace','ch4','h2s','so4','n2','no3','h2','fa','pho','nuc','fe2','fe3','n2o','no2'];
  assert.deepEqual(CHEM.slice(0, saved.length).map(c => c.id), saved);
  assert.equal(IX.h2o,NF);
  const reversed = Object.fromEntries(Object.entries(molecules).reverse());
  assert.deepEqual(compile({...geology,molecules:reversed}).chem.slice(0,NF+1),CHEM);
  assert.deepEqual(CHEM[IX.fe2].a,{Fe:1,O:2,H:2});
  assert.deepEqual(chem.find(c => c.id === 'vivianite').a,{Fe:3,P:2,O:16,H:16});
  assert.equal(CHEM[IX.aa].name,'Amino acids');
  assert.equal(CHEM[IX.aa].as,'alanine');
  assert.deepEqual(chem.find(c => c.id === 'organic').a,{C:2,H:4,O:2});
  const oxidation = reactions[geology.processes.carbonWeathering.reaction];
  assert.equal(formula(oxidation),'2 O₂ + Kerogen → 2 CO₂ + 2 H₂O');
  assert.ok(formula(oxidation,true).includes('title="Kerogen (as glycolaldehyde)">Kerogen</abbr>'));
});

test('invalid molecule definitions fail before reactions run', () => {
  for (const molecules of [
    {co2:{slot:1}}, {h2o:null}, {co2:{sol:[-1,2]}}, {n2:{col:'red'}}, {n2:{col:[50,0]}}, {n2:{col:[101,0,0]}},
    {ace:{E:0}}, {aa:{formula:'CaO'}}, {nuc:{a:{C:99}}}, {organic:{name:'<b>bad</b>'}},
    {organic:{as:'<b>bad</b>'}}, {organic:{as:''}}, {organic:{root:'rock'}},
  ]) assert.throws(() => compile(patch(geology,{molecules})),/Invalid geology: molecule/);
});

test('geological equations conserve each element and keep rocks out of the cell catalogue', () => {
  const { chem, reactions } = compile(geology);
  assert.deepEqual(chem.slice(0,CHEM.length),CHEM);
  for (const c of chem.slice(CHEM.length)) assert.equal(IX[c.id],undefined);
  for (const rx of Object.values(reactions)) {
    const atoms = side => {
      const totals = {};
      for (const [i,n] of side) for (const [e,a] of Object.entries(chem[i].a))
        totals[e] = (totals[e] || 0) + a * n;
      return totals;
    };
    assert.deepEqual(atoms(rx.re),atoms(rx.pr),rx.key);
    assert.ok([...rx.reL,...rx.prL].every(([i]) => i < NF));
    if (rx.abiotic) assert.equal(RX[rx.key],undefined);
    else assert.equal(RX[rx.key],rx);
  }
  const equation = id => formula(reactions[geology.processes[id].reaction]);
  assert.equal(equation('pyriteWeathering'),'14 H₂O + 15 O₂ + 4 FeS₂ → 4 Rust + 8 H₂SO₄');
  assert.equal(equation('vivianite'),'3 Fe(OH)₂ + 2 H₂O + 2 H₃PO₄ → Fe₃(PO₄)₂·8H₂O');
  assert.equal(equation('gypsum'),'Ca(OH)₂ + H₂SO₄ → CaSO₄·2H₂O');
  assert.equal(equation('sulfate'),'CaSO₄·2H₂O → Ca(OH)₂ + H₂SO₄');
  assert.equal(equation('apatite'),'5 Ca(OH)₂ + 3 H₃PO₄ → Ca₅(PO₄)₃OH + 9 H₂O');
  assert.equal(equation('landWeathering'),'CO₂ + CaSiO₃ → CaCO₃ + SiO₂');
});

test('the solver binds each configured reaction once per site, including buffered carbon', () => {
  const p = planet();
  const installed = p.bulk.procs.filter(r => r instanceof Reaction);
  const expected = definitions.filter(d => d.rx).flatMap(d => d.sites.map(site => [site, d.rx.key]));
  assert.deepEqual(installed.map(r => [r.pool.id, r.key]).sort(), expected.sort());
  assert.deepEqual(installed.filter(r => r.annual).map(r => r.key).sort(),
    definitions.filter(d => d.type === 'climateFlux' && d.rx).map(d => d.rx.key).sort());
  assert.deepEqual(Object.keys(p.lives).sort(), Object.keys(p.water).sort());
  for (const flow of p.flows) assert.equal(p.bulk.procs.filter(r => r === flow).length, 1);
  const pyrite = p.burns.find(r => r.key === geology.processes.pyriteWeathering.reaction);
  const i = pyrite.rx.chem.findIndex(c => c.id === 'pyrite');
  assert.equal(pyrite.of(IX.fe3),-pyrite.of(i));
  assert.equal(pyrite.of(IX.so4),-2 * pyrite.of(i));
  assert.equal(pyrite.water,-14);
});

test('mods cannot override a balance, route an absent product or mint iron from a transfer', () => {
  const weather = change => ({processes:{pyriteWeathering:change}});
  for (const bad of [
    weather({rate:{halfSaturation:0}}), weather({rate:{halfSaturation:-1}}),
    weather({rate:{halfSaturation:null}}), weather({rate:{order:0.5}}),
    weather({terms:{'sea.fe3':99}}), weather({water:99}),
    weather({reaction:'h2o+o2+pyrite>99fe3+so4'}), weather({reaction:'o2+pyrite>fe3+so4'}),
    weather({reaction:'h2o+o2+pyrite>fe3+fe3+so4'}), weather({reaction:'h2o+o2+pyrite>fe2+fe3+so4'}),
    weather({reaction:'h2o+o2+pyrite+so4>fe3'}), weather({route:{h2:'air'}}),
    weather({basis:'feo'}), weather({route:{pyrite:'crust.organic'}}),
    {processes:{hydrogenEscape:{to:'crust.ferrous'}}},
    {processes:{siderite:{route:{siderite:'crust.pyrite'}}}},
    {processes:{hydrogenEscape:{compound:'h2o'}}},
    {molecules:{h2o:{name:'Duplicate water',formula:'H2O'}}},
    {molecules:{fe3:{name:'Fake iron',formula:'Fe99'}}},
    ...['Fe0','Fe(OH','Fe3(PO4)2·0H2O','Fe2+','Fe1.5','Fe9007199254740992'].map(formula =>
      ({molecules:{bad:{name:'Invalid',formula}}})),
  ]) assert.throws(() => compile(patch(geology,bad)), /Invalid geology/);
});

test('a constant rate factor still reads the current trial concentrations', () => {
  const k = Object.assign(() => 3, { constant: 3 });
  const rate = expression('sqrt(k^2) * max(0, x - k)', name => name === 'k' ? k : q => q[name]);
  const q = { x: 4 };
  assert.equal(rate(q), 3);
  q.x = 2;
  assert.equal(rate(q), 0);
  q.x = 5;
  assert.equal(rate(q), 6);
});

test('expressions have arithmetic precedence and only expose declared inputs', () => {
  assert.equal(expression('min(8, 2^3) - 2*3 + max(-1, sqrt(x))', ['x'])({x:9}), 5);
  for (const text of ['x.y','eval(1)','1 +','1 2','constructor','exp(x, 0)','unknown'])
    assert.throws(() => expression(text, ['x']));
  assert.throws(() => expression('1/0', [])({}), /Non-finite/);
});

test('invalid mod references and conflicting sites fail before simulation', () => {
  for (const change of [
    {processes:{vivianite:{predict:"unknown"}}},
    {processes:{riverIron:{rate:{unretained:'pyriteWeathering'}}}},
    {processes:{riverIron:{from:'crust.ferric'}}},
    {processes:{duplicate:{...geology.processes.riverIron}}},
    {ocean:{mixedMetres:-1}}, {ocean:{sulfateStart:-1}}, {constants:{sideritePK:0}},
    {constants:{modernErosionPgYear:0}}, {constants:{erosionPgYear:-1}},
    {constants:{vivianitePK:0}}, {constants:{rustPartitionPerUM:0}},
    {processes:{hydrogen:{rate:{factor:'crust * ventActivity'}}}},
    {reservoirs:{sea:{archean:{o2:-1}}}}, {reservoirs:{sea:{archean:{unknown:1}}}},
    {reservoirs:{crust:{stocks:{organic:{oxicMol:-1}}}}},
    {reservoirs:{water:{stocks:{h2o:{archeanMol:'bad'}}}}},
    {history:{land:'elapsed'}}, {unknown:0},
    {reservoirs:{crust:{stocks:{ferrous:null}}}}, {processes:{hydrogen:{sites:['@vents','smoker']}}},
    {processes:{methane:{sites:['missing']}}}, {processes:{hydrogen:{stock:'missing'}}},
    {processes:{rust:{rate:{type:'unknown'}}}}, {processes:{carbonWeathering:{terms:{'sea.xyz':2}}}},
    {processes:{aqueousIron:{reaction:'bad'}}}, {processes:{hydrogenEscape:{to:'vacuum'}}},
    {processes:{hydrogenEscape:{rate:{lifetimeYears:-1}}}}, {processes:{apatite:{rate:{perStep:'misspelled'}}}},
    {processes:{gasExchange:{rate:{overrides:{o2:{equilibrium:'carbonate',perStep:'1'}}}}}},
    {processes:{landWeathering:{rate:{molYear:'anything()'}}}}, {processes:{population:null}},
  ]) assert.throws(() => compile(patch(geology,change)), /geology/);
  assert.throws(() => patch(geology,JSON.parse('{"__proto__":1}')));
  assert.equal(compile(patch(geology,{processes:{hydrogen:null}})).definitions.some(s => s.id === 'hydrogen'), false);
  assert.ok(geology.processes.hydrogen);
});

test('a mod can share a first-order rate across balanced reactions with different substrates', () => {
  const d = {
    sites:['air'], massAction:true, reactions:{h2:'h2+o2>h2o', ch4:'ch4+o2>co2+h2o'},
    rate:{type:'firstOrder', perStep:'yearsRate(10) * gasOxidation'},
  };
  const build = spec => compile(patch(geology, {processes:{
    hydrogenOxidation:null, methaneOxidation:null, oxidation:spec,
  }}));
  const variants = build(d).definitions.filter(p => p.id.startsWith('oxidation.'));
  assert.deepEqual(variants.map(v => v.basis).sort(), Object.keys(d.reactions).sort());
  for (const v of variants) {
    assert.equal(v.rx.key, d.reactions[v.basis]);
    assert.ok(v.basisTerm.n < 0);
  }
  for (const invalid of [{reactions:{}}, {basis:'h2'}, {reaction:d.reactions.h2},
    {reactions:{ch4:d.reactions.h2}}, {reactions:{bad:d.reactions.ch4}}, {rate:{type:'extent',perStep:1}}]) {
    assert.throws(() => build({...d,...invalid}), /Invalid geology/);
  }
});

test('bad endpoints, capacities and stock inputs are rejected before binding', () => {
  for (const changes of [
    {reservoirs:{pond:{type:'pool',depth:0}}},
    {reservoirs:{pond:{type:'pool',depth:2,initial:{organic:1}}}},
    {reservoirs:{crust:{stocks:{pyrite:{capacityMol:1}}}}},
    {reservoirs:{crust:{stocks:{pyrite:{element:'P'}}}}},
    {reservoirs:{crust:{stocks:{organic:{components:{organic:['fa'],fa:null}}}}}},
    {reservoirs:{crust:{stocks:{organic:{components:{organic:['glc','glc']}}}}}},
    {processes:{carbonWeathering:{componentReactions:{fa:null}}}},
    {processes:{carbonWeathering:{componentReactions:{aa:{reaction:'fa+o2>co2+h2o'}}}}},
    {processes:{gypsum:{route:{calcium:null}}}},
    {processes:{gypsum:{route:{gypsum:'sea'}}}},
    {processes:{pyrite:{route:{pyrite:'crust.missing'}}}},
    {processes:{pyriteWeathering:{route:{h2o:'space'}}}},
    {processes:{hydrogen:{rate:{inputs:{fuel:'mantle'}}}}},
  ]) assert.throws(() => compile(patch(geology,changes)), /Invalid geology/);
});

test('compiling a patch uses its own hydrology and resolves named expressions independently of order', () => {
  const edited = patch(geology,{hydrology:{
    variables:{shelf:'coast + coast',coast:0.05,entrainment:80},
    habitats:{mud:{sky:false},open:{exchangesPerYear:0},seep:{sky:true}},
  }});
  const { hydrology, definitions } = compile(edited);
  assert.equal(hydrology.cover.mat,0.1/3);
  assert.equal(hydrology.waters.alkaline.exchangesPerYear,576);
  assert.equal(hydrology.waters.open.exchangesPerYear,0);
  assert.ok(definitions.find(d => d.id === 'upwelling').sites.includes('open'));
  const exposed = definitions.find(d => d.id === 'rain').sites;
  assert.ok(!exposed.includes('mud') && exposed.includes('seep'));
  assert.equal(compile(geology).hydrology.cover.mat,0.0891/3);
});

test('hydrology rejects invalid geometry, circulation, exposure and expressions before simulation', () => {
  for (const hydrology of [
    {habitats:{open:null}}, {habitats:{bog:{area:1}}},
    {habitats:{mud:{area:0.2}}}, {habitats:{spring:{area:-1}}},
    {habitats:{soda:{exchangesPerYear:2}}}, {habitats:{ice:{sky:'true'}}},
    {habitats:{ice:{marine:1}}}, {habitats:{seep:{exposure:-1}}},
    {variables:{vents:'unknown'}}, {variables:{vents:'km2(0)'}},
    {variables:{a:'b',b:'a'}}, {variables:{pi:3}}, {variables:{tanh:1}},
    {variables:{entrainment:-1}}, {renewalYears:'1/0'},
  ]) assert.throws(() => compile(patch(geology,{hydrology})),/Invalid geology/);
});

test('the starting climate balances in each era and gases warm the same bands that control ice', () => {
  for (const era of ['hadean','archean','oxic']) {
    const c = new Climate(era);
    const { gases, Tm, ice } = c;
    assert.ok(Math.abs(Tm - geology.climate.startK) < 0.1);
    c.settle(0,{ ...gases, n2o:1e-5 });
    assert.ok(c.Tm > Tm && c.ice < ice);
    assert.ok(c.at.open.dT > 0 && c.at.smoker.dT < c.at.open.dT);
  }
});

test('greenhouse terms read every gas in the air by molecule id, and nothing else', () => {
  const gases = CHEM.filter(c => c.gas).map(c => c.id);
  assert.deepEqual(compile(geology).climateModel.reads, ['co2','ch4','n2o']);
  const { climateModel } = compile(patch(geology,{climate:{greenhouse:{
    ammonia:'5 * sqrt(nh3 / (nh3 + 1e-5))', collisions:'100 * h2 * n2',
  }}}));
  assert.deepEqual(climateModel.reads, gases.filter(id => ['co2','nh3','ch4','n2','h2','n2o'].includes(id)));
  const air = Object.fromEntries(gases.map(id => [id, 0]));
  air.co2 = geology.climate.referenceCO2; air.n2 = 0.8;
  const base = climateModel.warming(air);
  assert.ok(Math.abs(climateModel.warming({ ...air, nh3:1e-5 }) - base - 5 * Math.SQRT1_2) < 1e-12);
  assert.ok(Math.abs(climateModel.warming({ ...air, h2:1e-3 }) - base - 0.08) < 1e-12);
  assert.throws(() => compile(patch(geology,{climate:{greenhouse:{haze:'c2h6'}}})),/Invalid geology/);
});

test('a start holds the gases it is given, finds CO₂ for startK unless given and remembers the answer', () => {
  const { startK, methane } = geology.climate;
  assert.deepEqual(startingAir('archean'), { ch4: methane.archean / MIX(IX.ch4) });
  assert.deepEqual(startingAir('oxic'), { ch4: methane.oxic / MIX(IX.ch4), o2: geology.reservoirs.air.oxic.o2 });
  const c = new Climate('archean'), { co2 } = c.gases;
  assert.equal(c.gases.ch4, methane.archean);
  assert.equal(c.reset('archean', 0), false); // the same start
  // Nitrous oxide warms the start, so less CO₂ gives the same temperature
  assert.ok(c.reset('archean', 0, { ...startingAir('archean'), n2o:1e-6 }));
  assert.ok(Math.abs(c.Tm - startK) < 0.1 && c.gases.co2 < 0.9 * co2);
  assert.equal(c.gases.n2o, 1e-6 * MIX(IX.n2o));
  // Given CO₂ is held, whatever the temperature
  c.reset('archean', 0, { ...startingAir('archean'), co2:0.02 });
  assert.equal(c.gases.co2, 0.02 * MIX(IX.co2));
  assert.ok(c.gases.co2 > co2 && c.Tm > startK + 1);
});

test('the Sun lights each habitat as it shone then, as fully as the tables say only at 1.7 Ga', () => {
  assert.equal(brightness(LIT_MA), 1);
  const c = new Climate('hadean', 0), start = c.sun;
  assert.equal(start, luminosity(GEO.hadean) / luminosity(LIT_MA));
  assert.ok(start > 0.8 && start < 0.85);
  c.settle(500, c.gases);
  assert.ok(c.sun > start && c.sun === brightness(GEO.hadean - 500));
  assert.ok(Object.values(c.at).every(at => at.sun === c.sun));
  const again = new Climate('archean');
  again.load(c.save(), 500); // a save made later in the era wakes up under the Sun of then, not of the era's start
  assert.equal(again.sun, c.sun);
  // What cells see, in a habitat and at a spot in it, scales with the Sun; ice still takes its own share
  const p = planet('hadean'), b = BIOME.shallows, at = p.climate.at.shallows, { x, y } = p.near.shallows;
  assert.ok(Math.abs(p.land.now(b).light - b.light * at.light * p.climate.sun) < 1e-12);
  const dim = p.land.waterAt(x, y, null).light;
  p.climate.sun = 1; p.climate.feel();
  assert.ok(Math.abs(dim / p.land.waterAt(x, y, null).light - brightness(GEO.hadean)) < 1e-12);
});

test('UV gets into water as the cube of its sunlight, for iron and viruses alike, whatever the Sun', () => {
  assert.equal(uvReach(0.5), 0.125);
  assert.equal(uvReach(1), 1);
  const old = structuredClone(geology);
  delete old.photochemistry.reach;
  assert.equal(compile(old).uvReach(0.5), 0.5); // older files let it in as sunlight does
  assert.throws(() => compile(patch(geology,{photochemistry:{reach:'2 * sunlight'}})),/Invalid geology/);
  assert.match(geology.processes.photoIron.rate.perStep, /\buvReach \* uv\b/);
  // What a virus sees: the faint Sun dims the light but not the UV that reaches it
  const c = new Climate('hadean'), b = BIOME.open;
  assert.ok(c.sun < 0.85 && Math.abs(c.reach(b.light * c.sun) - uvReach(sunlit(b.light))) < 1e-15);
  const p = { T:20, Tw:1, pH:7, pHw:1 }, { modernUV } = geology.constants, dark = decay(p, 20, 7, 0, 0, 0, 1);
  assert.equal(decay(p, 20, 7, 0.85, 0, 0, 1), dark); // by default light alone no longer breaks viruses up
  // 25 times as fast in full sun under today's ozone, as measured, and as the ozone thins, faster still
  assert.ok(Math.abs(decay(p, 20, 7, 0, 0, 1, modernUV) / dark - 25) < 1e-12);
  assert.ok(Math.abs(decay(p, 20, 7, 0, 0, 1, 1) / dark - (1 + 24 / modernUV)) < 1e-9);
});

test('a complete older geology file retains its original lit founders', () => {
  const old = structuredClone(geology);
  delete old.ecology.sunlitFounders;
  const f = compile(old).ecology.sunlitFounders;
  assert.deepEqual(f.hadean, { producers: 1, plankton: 1, others: 7 });
  assert.deepEqual(f.archean, f.hadean);
  assert.deepEqual(f.oxic, { producers: 2, plankton: 2, others: 6 });
});

test('mod expressions reject hidden cycles, ambiguous names and invalid environmental settings', () => {
  const invalid = changes => assert.throws(() => compile(patch(geology,changes)), /Invalid geology/);
  invalid({kinetics:{left:'right',right:'left'}});
  for (const k of ['uv','o2','sqrt','yearsRate','modernUV']) invalid({kinetics:{[k]:0}});
  invalid({kinetics:{oxygenAccess:'typo'}});
  invalid({climate:{greenhouse:{methane:[]}}});
  invalid({climate:{iceWidthK:0}});
  invalid({climate:{habitats:{smoker:{latitude:30}}}});
  invalid({climate:{habitats:{ice:{liquid:'temperatureOfMysteryPool'}}}});
  invalid({habitats:{ice:{brine:1.1}}});
  invalid({habitats:{mat:{strata:{above:['h2s'],below:['h2s']}}}});
  invalid({habitats:{spring:{rockPlumes:['fe2','fe2']}}});
  invalid({processes:{surfaceSnow:{compounds:['ace']}}});
  invalid({processes:{springRunoff:{to:'spring'}}});
  invalid({processes:{sulfide:{weights:{open:1}}}});
  invalid({processes:{hydrogen:{weights:{spring:-1}}}});
  invalid({ecology:{plankton:['unknown']}});
  invalid({ecology:{sunlitFounders:{archean:{others:-1}}}});
  invalid({ecology:{sunlitFounders:{oxic:{plankton:0.5}}}});
  invalid({ecology:{sunlitFounders:{hadean:{producers:null}}}});
  invalid({ecology:{reserveFraction:1}});
  invalid({ecology:{phageLoss:'0'}});
  invalid({processes:{ferrousWeathering:{rate:{fraction:'1'}}}});
});
