// Static hosts can cache each module and JSON file for a different length
// of time. Revalidate game files, reusing unchanged responses (HTTP 304).
// Leave other applications, cross-origin resources and saved games alone.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const { request } = event, { scope } = self.registration;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = request.url.slice(scope.length).split('?')[0];
  if (!path || /^(?:(?:index|geology)\.html|js\/.*\.js|css\/.*\.css|(?:data|mods)\/.*\.json)$/.test(path))
    event.respondWith(fetch(request, { cache: 'no-cache' }));
});
