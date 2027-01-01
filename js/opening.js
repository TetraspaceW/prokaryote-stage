import { modName } from './geology.js';

function startWorker(path) {
  // Workers have their own location. Load the same static patch as the game.
  const url = new URL(path, import.meta.url);
  if (modName) url.searchParams.set('geology', modName);
  return new Worker(url, { type: 'module' });
}

// One solver per live game and one outstanding step at a time. Wait until
// the worker's module imports finish before sending the first snapshot.
export function backgroundSolver() {
  let worker;
  try { worker = startWorker('./chemistry-worker.js'); }
  catch { return null; }
  let ready = false, input, finish;
  function close() {
    worker?.terminate();
    worker = input = null;
    finish?.(null);
    finish = null;
  }
  function send() {
    try { worker.postMessage(input); input = null; }
    catch { close(); }
  }
  worker.onerror = worker.onmessageerror = close;
  worker.onmessage = ({ data }) => {
    if (data.ready) {
      ready = true;
      if (input) send();
    } else {
      finish?.(data);
      finish = null;
    }
  };
  return {
    close,
    solve(snapshot) {
      if (!worker) return Promise.resolve(null);
      return new Promise(resolve => {
        finish = resolve;
        input = snapshot;
        if (ready) send();
      });
    },
  };
}

// Keep at most one pending or ready world. A name change has no effect
// on the web, founders, or chemistry. Replacing a seed cancels its work.
let pending;
export function discardOpening() {
  pending?.cancel();
  pending = null;
}

export function prepareOpening(options) {
  const { save } = options, { seed, start } = save || options;
  if (!save && pending?.seed === seed && pending.start === start) return pending;
  discardOpening();
  let worker, prepare, solve;
  const initial = new Promise(resolve => { prepare = resolve; });
  const chemistry = new Promise(resolve => { solve = resolve; });
  const finish = result => {
    worker?.terminate();
    worker = null;
    prepare(null);
    solve(result);
  };
  pending = { seed, start, initial, chemistry, cancel: () => finish(null) };
  try {
    worker = startWorker('./opening-worker.js');
    worker.onmessage = ({ data }) => {
      if (data.ready) worker?.postMessage({ seed, start, save });
      else if (data.webSeed != null) prepare({ webSeed: data.webSeed, founders: data.founders });
      else finish(data.opening);
    };
    worker.onerror = worker.onmessageerror = () => finish(null);
  } catch {
    // Embedded browsers may prohibit workers. Use the ordinary solver.
    finish(null);
  }
  return pending;
}
