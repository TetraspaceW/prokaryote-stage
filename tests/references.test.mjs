import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { model } from '../js/data.js';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('citations in source comments resolve to bibliography entries', () => {
  const keys = new Set(Array.from(read('REFERENCES.bib').matchAll(/^@\w+\{([^,]+),/gm), m => m[1]));
  for (const dir of ['data', 'js', 'tools']) {
    for (const file of readdirSync(new URL(dir, root))) {
      if (!/\.(?:m?js|json)$/.test(file)) continue;
      const path = dir + '/' + file;
      for (const [citation] of read(path).matchAll(/\[@[^\]\n]+\]/g)) {
        for (const [, key] of citation.matchAll(/@([\w-]+)/g))
          assert.ok(keys.has(key), `${path} cites unknown key ${key}`);
      }
    }
  }
});

test('source notes stay out of the model used for experiment IDs', () => {
  assert.doesNotMatch(JSON.stringify(model), /"\$comment":/);
});
