// Keeps a copy of every file. Each is stored under its own content hash, so an update
// downloads only what changed (the engine and Maia are large and rarely do).
const FILES = __FILES__; // { path: hash }
const CACHE = 'chess-drill';
const key = path => new URL(path + '?v=' + FILES[path], self.registration.scope).href;

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  for (const path in FILES) {
    if (await cache.match(key(path))) continue;
    const response = await fetch(new URL(path, self.registration.scope), { cache: 'reload' });
    if (!response.ok) throw new Error(path + ' ' + response.status);
    await cache.put(key(path), response);
  }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE), keep = new Set(Object.keys(FILES).map(key));
  for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
  const path = url.pathname.slice(scope.pathname.length) || 'index.html';
  if (!(path in FILES)) return;
  event.respondWith(caches.open(CACHE).then(c => c.match(key(path))).then(hit => hit || fetch(event.request)));
});
