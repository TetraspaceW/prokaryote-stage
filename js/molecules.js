import { labString, linearRGB, rgbToLab } from './colour.js';
import { model, check, fields, record } from './data.js';

export const AVOGADRO = 6.02214076e23; // entities per mol

// The element set used by cellular chemistry. Geology can use additional
// elements, such as calcium and silicon, in its own balanced reactions.
export const EL = ['C', 'H', 'N', 'O', 'S', 'P', 'Fe'];

// Neutral formulas, including groups like (PO4)2 and waters of
// hydration. Derive both the atom counts and the display from one formula.
function parseFormula(id, formula) {
  const a = {};
  function invalid() { throw Error('Invalid geology: molecules.' + id + '.formula'); }
  function count(part, scale) {
    let end = 0;
    for (const m of part.matchAll(/([A-Z][a-z]?|\([A-Za-z0-9]+\))([1-9][0-9]*)?/g)) {
      if (m.index !== end) invalid();
      end += m[0].length;
      const atom = m[1], n = scale * Number(m[2] || 1);
      if (atom[0] === '(') count(atom.slice(1,-1), n);
      else {
        a[atom] = (a[atom] || 0) + n;
        if (!Number.isSafeInteger(a[atom])) invalid();
      }
    }
    if (!end || end !== part.length) invalid();
  }
  if (typeof formula !== 'string' || formula.length > 128) invalid();
  const [base, water, ...extra] = formula.split('·');
  if (extra.length) invalid();
  count(base, 1);
  if (water !== undefined) {
    const hydrate = water.match(/^([1-9][0-9]*)?H2O$/);
    if (!hydrate) invalid();
    count('H2O', Number(hydrate[1] || 1));
  }
  const sub = s => s.replace(/[0-9]/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);
  const short = sub(base) + (water ? '·' + water.replace('H2O','H₂O') : '');
  return { a, short };
}

const positive = n => Number.isFinite(n) && n > 0;
// Names are also used as titles in HTML reaction diagrams.
const label = s => typeof s === 'string' && s.trim() && !/[<>&"]/.test(s);
const colour = s => typeof s === 'string' && /^#[a-fA-F0-9]{6}$/.test(s);
const pair = v => Array.isArray(v) && v.length === 2;

function molecule(id, spec) {
  const path = 'molecules.' + id;
  check(/^[a-zA-Z][\w-]*$/.test(id) && !Object.hasOwn(Object.prototype,id) && record(spec), path);
  const cell = 'slot' in spec;
  const required = ['name','formula'], optional = ['as'];
  if (cell) {
    required.push('slot','E','w','rank','look','col');
    optional.push('root','unlimited','gas','sol','pKa','solid','rad','quick','rich');
  }
  fields(spec,path,required,optional);
  check(label(spec.name),path+'.name');
  if ('as' in spec) check(label(spec.as),path+'.as');
  const parsed = parseFormula(id,spec.formula);
  if (!cell) return { id, ...spec, ...parsed, abiotic:true };

  // Only the solvent is unlimited for cells. Geology still tracks its inventory.
  check((spec.unlimited ?? false) === (id === 'h2o'),path+'.unlimited');
  check(Number.isSafeInteger(spec.slot) && spec.slot >= 0,path+'.slot');
  check(Object.keys(parsed.a).every(e => EL.includes(e)),path+'.formula');
  check(positive(spec.E) && positive(spec.w) && Number.isFinite(spec.rank),path);
  // The solver writes D50 Lab triples. Mods can still specify hex colours.
  const hex = colour(spec.col);
  check(colour(spec.look) && (hex || (Array.isArray(spec.col) && spec.col.length === 3 &&
    spec.col.every(Number.isFinite) && spec.col[0] >= 0 && spec.col[0] <= 100)),path+'.colour');
  const lab = hex ? rgbToLab(linearRGB(spec.col)) : spec.col;
  if ('root' in spec) check(label(spec.root),path+'.root');
  for (const k of ['gas','solid','rad']) if (k in spec) check([0,1].includes(spec[k]),path+'.'+k);
  for (const k of ['rich','quick']) if (k in spec) check(positive(spec[k]),path+'.'+k);
  if (spec.gas || 'sol' in spec) check(spec.gas && pair(spec.sol) && spec.sol.every(positive),path+'.sol');
  if ('pKa' in spec) check(spec.gas && pair(spec.pKa) && Number.isFinite(spec.pKa[0]) && [1,-1].includes(spec.pKa[1]),path+'.pKa');
  return { id, ...spec, ...parsed, lab, col:hex ? spec.col : labString(lab), root:spec.root ?? spec.name.toLowerCase() };
}

// Slots fix the order of saved cell inventories and the seeded reaction web.
// The solvent follows the limited compounds. Unslotted molecules participate
// in geology without taking a cell slot or changing the metabolic search.
function build(table) {
  check(record(table),'molecules');
  const entries = Object.entries(table).map(([id,spec]) => molecule(id,spec));
  const cells = entries.filter(c => !c.abiotic).sort((a,b) => a.slot - b.slot);
  check(cells.every((c,i) => c.slot === i) && cells.at(-1)?.id === 'h2o','molecule slots');
  return { cells, all:cells.concat(entries.filter(c => c.abiotic)) };
}

const { cells, all } = build(model.molecules);
export const CHEM = cells;
export const RESOURCES = cells.filter(c => !c.unlimited);
export const NF = RESOURCES.length;
export const IX = Object.fromEntries(cells.map((c,i) => [c.id,i]));
// The compounds that can be in the air, by slot. Mods cannot add slots, so this list is fixed once loaded.
export const GASES = RESOURCES.flatMap((c,i) => c.gas ? [i] : []);

// Alternate compilations can add or replace rocks. A different cell table
// requires a fresh module load because enzyme enumeration has already run.
export function catalogue(table) {
  if (table === model.molecules) return all;
  const other = build(table);
  check(JSON.stringify(other.cells) === JSON.stringify(cells),'cell chemistry already initialised');
  return other.all;
}
