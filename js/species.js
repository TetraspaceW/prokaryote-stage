// Wild species: designed by rough natural selection, and redesigned a little every generation.
import { clamp, speciesName } from './util.js';
import { IX, RX, REACTIONS, BOUGHT, ATP_PER_MJ, energyAt, isNeutral } from './chem.js';
import { feedingExchange, FLAKE, flakeEnzyme } from './digestion.js';
import { lit } from './biomes.js';
import { offensive, makePart, WALLS, TYPES, centre, energyOf, enzymeName } from './parts.js';
import { express, fit, comfort, AA, GLC, ACE, BUILD, byLight, drawRate, cruise, share, CellBudget } from './cell.js';

// A genome's settled population in some water (feedingExchange): t, seconds to copy itself, or Infinity if it
// cannot; atp, the ATP it could make beyond upkeep; fit, how well its parts suit the water.
export function appraise(g, at) {
  const ph = express(g), q = feedingExchange(ph, at), budget = new CellBudget(q);
  if (!q.died) budget.evaluate(q.draw && at.c, at.c);
  const atp = q.died ? -ph.keepUp : budget.supplyATP - q.upkeep;
  return { t: budget.rate > 0 ? 1 / budget.rate : Infinity, atp, ph, fit: comfort(ph, at.T, at.pH) };
}

const spot = (rng, p) => (TYPES[p.type].cat === 'internal' ? { p, x: rng.range(-0.3, 0.3), y: rng.range(-0.3, 0.3) } : { p, s: p.type === 'movement' ? 0.5 + rng.range(-0.14, 0.14) : rng() });

// Proposal weights only. The physiology and selection steps still decide what actually runs.
const usable = (r, supply, ok) => {
  for (let k = 0; k < r.reL.length; k++) ok = Math.min(ok, supply[r.reL[k][0]]);
  return ok;
};

// Follow existing pathways from the water in any genome order. Keep the strongest
// route to each product so duplicating an enzyme or cycling cannot inflate supply.
function substrates(items, at) {
  if (!items.length) return at.c;
  const supply = at.c.slice();
  for (let pass = 0; pass < items.length; pass++) {
    let changed = false;
    for (const { p } of items) {
      if (p.type !== 'enzyme') continue;
      const r = RX[p.rx], E = energyOf(p, at.T);
      const power = E < 0 ? 1 : byLight(p) ? lit(r, at.light, E) : BOUGHT;
      const available = usable(r, supply, power * fit(p, at.T, at.pH));
      for (const [i] of r.prL) if (available > supply[i]) {
        supply[i] = available;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return supply;
}

function randomPart(rng, at, ring, type, items, rx) {
  const o = { ring, T: at.T + rng.norm() * 5, pH: at.pH + rng.norm() * 0.4 };
  if (type === 'enzyme') {
    const supply = rx ? at.c : substrates(items, at);
    // Reaction centres share an evolutionary history [@Cardona2019]. We model
    // oxygen evolution as a mutation that requires existing photochemistry.
    // The editor and the chemistry of every existing part stay unchanged.
    const pool = items.some(({ p }) => centre(p)) ? REACTIONS : BEFORE_OXYGEN;
    const r = rx || rng.weighted(pool, q => {
      const energy = energyAt(q, at.T);
      return usable(q, supply, energy < 0 ? 1 : Math.max(lit(q, at.light, energy), BOUGHT)) * (q.known ? 8 : 0.25) * (energy < 0 ? 1 : 0.8);
    }), E = energyAt(r, at.T);
    o.rx = r.key; o.source = E > 0 ? (!isNeutral(r) && lit(r, at.light, E) > BOUGHT ? 'light' : 'atp') : undefined; // light if it would pay better than ATP's baseline, and could pay at all
  }
  return makePart(type, o, rng);
}

// The founding assay supplies no organic food. These producers make
// acetate, so they can build membranes with an ordinary enzyme. A
// producer sampled with external fatty acids can still depend on them.
const BEFORE_OXYGEN = REACTIONS.filter(q => !q.prL.some(([i]) => i === IX.o2));
const FIXATION = ['co2+h2>ace+h2o', 'co2+h2o+h2s>glc+so4', 'co2+fe2+h2o>fe3+glc'].map(key => RX[key]);
const ESTABLISHED = [...FIXATION, RX['co2+h2o>glc+o2']];
const PHOTOSYSTEMS = ESTABLISHED.slice(1);
// Hydrogen can pay for growth separately from its role in fixing carbon.
// Offer each available electron acceptor a niche in the founding community.
// The ordinary enzymes still have to compete for the same supply of H₂.
const HYDROGEN_POWER = ['co2+h2>ch4+h2o', 'h2+o2>h2o', 'h2+so4>h2o+h2s', 'h2+no3>h2o+nh3'].map(key => RX[key]);
export function ventPower(at, residents) {
  return HYDROGEN_POWER.filter(r => usable(r, at.c, 1) > 0 && energyAt(r, at.T) < 0 &&
    !residents.some(s => s.ph.enz.some(e => e.rx === r)));
}

function producerGenome(rng, at, ring, established, respiration) {
  const items = [];
  const route = respiration ? RX['co2+h2>ace+h2o'] : rng.weighted(established ? ESTABLISHED : FIXATION, r => {
    const energy = energyAt(r, at.T);
    return usable(r, at.c, energy < 0 ? 1 : lit(r, at.light, energy));
  });
  const add = r => {
    const p = randomPart(rng, at, ring, 'enzyme', items, r);
    items.push(spot(rng, p));
    return p;
  };
  const fix = add(route);
  if (route.prL.some(([i]) => i === ACE)) add(RX['ace>glc']);
  else {
    fix.source = 'light';
    fix.name = enzymeName(fix);
    items.push(spot(rng, randomPart(rng, at, ring, 'antenna', items)));
    add(RX['glc>ace']);
  }
  if (!at.c[IX.fa]) add(RX['ace>co2+fa+h2o']);
  // Glucose-producing founders can obtain reduced nitrogen even when
  // external ammonia is scarce. This is an ordinary removable enzyme.
  if (!respiration && route.prL.some(([i]) => i === GLC)) add(RX['glc+h2o+n2>co2+nh3']);
  add(RX['glc+nh3>aa+h2o']);
  add(RX['co2+glc+nh3+pho>h2o+nuc']);
  if (respiration) add(respiration);
  return { items, wall: { type: 'peptidoglycan', nm: rng.int(4, 10) }, extra: 0 };
}

// A simple cell like the protocell, though walled: two enzymes in a thin wall.
function simpleGenome(rng, at, ring, power) {
  const items = [], add = (rx, n) => { const p = randomPart(rng, at, ring, 'enzyme', items, rx); for (let i = 0; i < n; i++) items.push(spot(rng, p)); };
  const pair = rng() < 0.5;
  add(power.length ? rng.weighted(power, p => p.weight).r : null, pair ? 2 : 1);
  if (!pair) add(null, 1);
  return { items, wall: { type: 'peptidoglycan', nm: rng.int(4, 10) }, extra: 0 };
}

// A two-enzyme protocell cannot even try living on marine snow. Where
// particles arrive in the dark, also offer attached scavengers. All
// components are ordinary, removable parts, paid for in full. Selection
// decides between these and the usual free-living candidates.
function scavenger(rng, at, ring, route, food) {
  const items = [spot(rng, randomPart(rng, at, ring, 'enzyme', [], route))];
  const add = (type, options = {}) => items.push(spot(rng, makePart(type,
    { T:at.T + rng.norm() * 5, pH:at.pH + rng.norm() * 0.4, ring, ...options },rng)));
  add('attachment');
  if (rng() < 0.5) add('movement');
  for (const [k,i] of food) {
    // Protein pays for the next secretion. Try specialists as well as
    // cells that spend extra ATP opening other building materials.
    if (i === AA || route.reL.some(([j]) => j === i) || rng() < 0.5)
      add('secretion', { agent:flakeEnzyme[k] });
  }
  if (!items.some(it => it.p.type === 'secretion'))
    add('secretion', { agent:flakeEnzyme[rng.pick(food)[0]] });
  return { items, wall:{ type:'peptidoglycan', nm:rng.int(4,10) }, extra:0 };
}

let nextId = 1;
export const setNextId = n => { nextId = n; };
// IDs belong to this game. A worker-selected founder already has a name.
export const restoreFounder = s => dress({ ...s, id: nextId++ });
export function dress(sp, rng) {
  sp.ph = express(sp.g);
  const k = sp.g.items.filter(i => i.p.type === 'enzyme').map(i => i.p.rx).join(' ');
  if (!sp.name) sp.name = speciesName(rng, {
    methane: k.includes('ch4'), light: sp.g.items.some(i => i.p.source === 'light'), sulfur: /h2s|so4/.test(k), nitrogen: /no[23]|n2/.test(k),
    hot: sp.home.T > 55, acid: sp.home.pH < 5.5, base: sp.home.pH > 8.6, toxic: sp.ph.sec.some(s => offensive(s.p.agent)), long: sp.ph.L / (2 * sp.ph.sh.r) > 1.4,
  });
  sp.hunter = sp.ph.sec.some(s => offensive(s.p.agent)) && sp.nerve > 0.45;
  return sp;
}

// The incumbent is scored in complete copies per second. For a building
// block untouched by the candidate's enzymes, each copy must import its
// entire cost. Even at maximum uptake this may rule out a win. Assay
// near ties in full, since the allocation can round either way.
export function founderScore(g, at, incumbent) {
  const ph = express(g);
  if (incumbent >= 0 && !(at.particles && ph.sec.length)) {
    const v = cruise(ph, at);
    for (const { i, k, per } of BUILD) {
      if (!ph.cost[k] || ph.makes.includes(i) || ph.enz.some(e => e.rx.reL.some(([j]) => j === i))) continue;
      const ceiling = at.c[i] * drawRate(ph, i, v) / (ph.cost[k] / per);
      if (ceiling === 0 || ceiling < incumbent * (1 - 1e-12)) return 0;
    }
  }
  return feedingExchange(ph, at).rate;
}

// worth(g, incumbent) may skip an assay only if the candidate cannot win.
// Still generate every candidate, preserving the seed and first-wins ties.
export function newSpecies(rng, at, ring, home, worth, producer = false, established = false, respiration = []) {
  let best = null, bs = -Infinity;
  // All candidate cells are sampled in the same water.
  const power = [];
  if (!producer) for (const r of REACTIONS) {
    if (!r.known) continue;
    const E = energyAt(r, at.T);
    if (!(E < 0)) continue;
    const u = usable(r, at.c, 1);
    if (u > 0) power.push({ r, weight: u * Math.min(6, -E * ATP_PER_MJ / r.norm) });
  }
  // Flakes can supply building blocks even when dissolved substrates
  // pay for the enzymes. Draw power from the same pool as free swimmers.
  const food = at.particles && !at.light && power.length
    ? Object.entries(FLAKE).filter(([,i]) => at.particles.locked[i] && at.c[i] > 0) : [];
  for (let i = 0; i < 26; i++) {
    // Give even trace acceptors a trial. Growth in this water decides which wins.
    const route = respiration.length ? respiration[i % respiration.length] : null;
    const g = producer ? producerGenome(rng, at, ring, established, route) :
      i % 2 && food.length ? scavenger(rng, at, ring, rng.weighted(power, p => p.weight).r, food) :
      simpleGenome(rng, at, ring, power);
    const s = worth(g, bs);
    if (!best || s > bs) { bs = s; best = g; }
  }
  return dress({ id: nextId++, g: best, hue: Math.round(rng.range(0, 360)), home: { ...home, T: at.T, pH: at.pH }, nerve: rng(), born: 0, deaths: 0, kills: 0 }, rng);
}

// A generation of selection on one species. Returns a sentence when something visible changed.
// tries: mutations to choose from. Few cells come up with few.
export function mutate(sp, rng, at, ring, worth, tries = 14) {
  let best = null, bs = worth(sp.g), how = '';
  for (let i = 0; i < tries; i++) {
    const g = { items: sp.g.items.map(x => ({ ...x })), wall: { ...sp.g.wall }, extra: sp.g.extra };
    const roll = rng(); let msg;
    if (roll < 0.34 || g.items.length < 3) { // gaining a complex is offered as often as losing one, so genomes grow only where it pays
      const t = rng.weighted(['enzyme', 'movement', 'secretion', 'attachment', 'micro', 'plasmid', 'antenna'], x => ({ enzyme: 3, movement: 1.2, secretion: 0.9, attachment: 0.7, micro: 0.5, plasmid: 0.5, antenna: 0.6 }[x]));
      const same = g.items.find(x => x.p.type === t), p = same && rng() < 0.45 ? same.p : randomPart(rng, at, ring, t, g.items);
      // An alternative electron donor for the same light-driven carbon
      // fixation can inherit the resident complex's pigment, size, rate
      // and habitat preferences. Never edit the parent's shared part.
      const old = t === 'enzyme' && PHOTOSYSTEMS.includes(RX[p.rx]) &&
        g.items.find(x => centre(x.p) && PHOTOSYSTEMS.includes(RX[x.p.rx]) && p.rx !== x.p.rx);
      // This proposal already selects a compatible centre. Drawing a
      // second random locus would penalise every unrelated gene in the
      // genome, including the enzymes needed to build a membrane.
      if (old) {
        old.p = { ...old.p, rx: p.rx };
        old.p.name = enzymeName(old.p);
      } else g.items.push(spot(rng, p));
      // Photosynthesis genes travel together, the pigment's beside the reaction centre's, as in purple bacteria's photosynthesis gene
      // cluster: a cell that gains its first reaction centre gains pigment with it
      if (centre(p) && !g.items.some(x => x.p.type === 'antenna')) g.items.push(spot(rng, randomPart(rng, at, ring, 'antenna', g.items)));
      msg = old ? 'switched to ' + old.p.name.toLowerCase() : same && same.p === p ? 'grew another ' + p.name.toLowerCase() : 'evolved ' + (/^[aeiou]/i.test(p.name) ? 'an ' : 'a ') + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.68) { // losing one
      const k = rng.int(0, g.items.length - 1), p = g.items[k].p; g.items.splice(k, 1); msg = 'lost a ' + p.name.replace(/^[A-Z](?=[a-z])/, m => m.toLowerCase());
    } else if (roll < 0.9) {
      const d = Math.round(rng.range(-14, 16)); g.wall.nm = clamp(g.wall.nm + d, 4, 80); msg = (d < 0 ? 'thinned' : 'thickened') + ' its wall to ' + g.wall.nm + ' nm';
    } else if (ring > 1) { g.wall.type = rng.pick(Object.keys(WALLS)); msg = 'switched to a ' + WALLS[g.wall.type].name.toLowerCase() + ' wall'; }
    if (!g.items.some(x => x.p.type === 'enzyme') || !msg) continue;
    const s = worth(g);
    if (s > bs) { bs = s; best = g; how = msg; }
  }
  if (!best) return null;
  sp.g = best; dress(sp, rng);
  return how;
}

// A copy of a genome that can change without changing the one it was copied from
export const cloneG = g => ({ items: g.items.map(i => ({ ...i })), wall: { ...g.wall }, extra: g.extra || 0 });

// Settle a new patch with a copy of the actual migrant phenotype.
export function colony(source, home, at, rng) {
  const { name, hue, nerve } = source;
  return dress({ id: nextId++, name, hue, nerve, g: cloneG(source.ex.active),
    home: { ...home, T: at.T, pH: at.pH }, born: 0, deaths: 0, kills: 0 }, rng);
}

// A daughter species: kin in name, colour and genome, a few steps of selection towards its own home.
export function branch(sp, rng, at, ring, home, taken, worth, requireChange = false) {
  const genus = sp.name.split(' ')[0]; let name = sp.name;
  for (let i = 0; i < 99 && taken.includes(name); i++) name = genus + ' ' + speciesName(rng).split(' ')[1];
  const d = { id: nextId++, name, g: cloneG(sp.g), hue: (sp.hue + rng.pick([-1, 1]) * rng.int(20, 50) + 360) % 360, home: { ...home, T: at.T, pH: at.pH }, nerve: clamp(sp.nerve + rng.norm() * 0.15), born: 0, deaths: 0, kills: 0 };
  const initial = d.g;
  for (let i = 0; i < 4; i++) mutate(d, rng, at, ring, worth);
  // A geographical split can found an identical colony. A failed
  // mutation in the same biome should not create a new competitor.
  if (requireChange && initial === d.g) return null;
  return dress(d, rng);
}
