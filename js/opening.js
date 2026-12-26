import { modName } from './geology.js';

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
  let worker, web, solve;
  const webSeed = new Promise(resolve => { web = resolve; });
  const chemistry = new Promise(resolve => { solve = resolve; });
  const finish = result => {
    worker?.terminate();
    worker = null;
    web(null);
    solve(result);
  };
  pending = { seed, start, webSeed, chemistry, cancel: () => finish(null) };
  try {
    // Workers have their own location. Load the same static patch as the game.
    const url = new URL('./opening-worker.js', import.meta.url);
    if (modName) url.searchParams.set('geology', modName);
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.ready) worker?.postMessage({ seed, start, save });
      else if (data.webSeed != null) web(data.webSeed);
      else finish(data.opening);
    };
    worker.onerror = worker.onmessageerror = () => finish(null);
  } catch {
    // Embedded browsers may prohibit workers. Use the ordinary solver.
    finish(null);
  }
  return pending;
}
