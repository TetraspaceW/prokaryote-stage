// On the first visit, wait for the worker to claim the page before
// importing any simulation modules. Once imported, even a fresh fetch
// cannot replace a module in the current document.
async function revalidate() {
  const workers = navigator.serviceWorker;
  if (!workers) return;
  const url = new URL('../refresh.js', import.meta.url);
  if (workers.controller?.scriptURL === url.href) return;
  const registration = await workers.register(url, { updateViaCache: 'none' });
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker) return;
  await new Promise(resolve => {
    function check() {
      if (worker.state === 'activated' || worker.state === 'redundant') {
        worker.removeEventListener('statechange', check);
        resolve();
      }
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

// Private browsing and some development servers disable service workers.
try { await revalidate(); }
catch (error) { console.warn('Using normal HTTP caching.', error); }
