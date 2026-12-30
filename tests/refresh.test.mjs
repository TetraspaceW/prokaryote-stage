import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('a normal launch revalidates game assets within its own installation', async () => {
  const scope = 'https://example.org/game/';
  const events = {};
  const self = { registration: { scope }, addEventListener: (key, fn) => { events[key] = fn; } };
  const fetch = (request, options) => ({ request, cache: options.cache });
  runInNewContext(await readFile(new URL('../refresh.js', import.meta.url), 'utf8'), { self, fetch });
  function load(path, method = 'GET') {
    let response;
    const request = { url: new URL(path, scope).href, method };
    events.fetch({ request, respondWith: r => { response = r; } });
    if (response) assert.equal(response.request, request);
    return response?.cache;
  }
  for (const path of ['', '?geology=early', 'index.html', 'geology.html', 'js/environment.js',
    'js/chemistry-worker.js?geology=early', 'css/style.css', 'data/geology.json', 'mods/early.json'])
    assert.equal(load(path), 'no-cache', path);
  for (const path of ['../js/main.js', 'https://cdn.example.org/js/main.js', 'saves/game.json'])
    assert.equal(load(path), undefined, path);
  assert.equal(load('data/geology.json', 'POST'), undefined);
});
