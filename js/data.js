// Load and patch both tables once, before the chemistry and geology modules initialise.
// Keep source notes out of model validation, mod merges and experiment IDs.
function parse(text) {
  return JSON.parse(text, (key, value) => key === '$comment' && typeof value === 'string' ? undefined : value);
}

async function read(path) {
  const url = new URL(path, import.meta.url);
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { readFile } = await import('node:fs/promises');
    return parse(await readFile(url, 'utf8'));
  }
  const response = await fetch(url);
  if (!response.ok) throw Error('Cannot load ' + url.pathname + ' (' + response.status + ')');
  return parse(await response.text());
}

export const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export function check(ok, path) { if (!ok) throw Error('Invalid geology: ' + path); }
export function fields(obj, path, required, optional = []) {
  check(record(obj), path);
  for (const k of required) check(Object.hasOwn(obj, k), path + '.' + k);
  for (const k of Object.keys(obj)) check(required.includes(k) || optional.includes(k), path + '.' + k);
}

// JSON merge patch. Arrays replace, null deletes, keyed process tables merge by ID.
export function patch(base, changes) {
  if (!record(changes)) return changes;
  const result = { ...(record(base) ? base : {}) };
  for (const [k, v] of Object.entries(changes)) {
    check(!['prototype','constructor','__proto__'].includes(k), k);
    if (v === null) delete result[k];
    else result[k] = patch(result[k], v);
  }
  return result;
}

const selection = typeof process !== 'undefined' && process.versions?.node ? process.env.GEOLOGY_MOD :
  new URLSearchParams(globalThis.location.search).get('geology');
if (selection) check(/^[a-zA-Z0-9_-]+$/.test(selection), 'mod name');
export const modName = selection || '';
const [base, catalogue, changes] = await Promise.all([
  read('../data/geology.json'),
  read('../data/molecules.json'),
  modName ? read('../mods/' + modName + '.json') : {},
]);
fields(catalogue,'catalogue',['molecules'],['$schema']);
check(!Object.hasOwn(base,'molecules'), 'use data/molecules.json for the molecule catalogue');
check(record(changes), 'mod');
export const model = patch({ ...base, molecules:catalogue.molecules },changes);

// Slot numbers index existing inventories and saves. A mod can change a
// molecule's properties or add geology-only species without renumbering cells.
check(record(model.molecules),'molecules');
for (const id of Object.keys(changes.molecules ?? {}))
  check(model.molecules[id]?.slot === catalogue.molecules[id]?.slot, 'molecules.' + id + '.slot');
