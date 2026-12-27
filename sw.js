// Keeps a copy of every file. Each is stored under its own content hash, so an update
// downloads only what changed (the engine and Maia are large and rarely do).
const FILES = {
 "app.js": "57274538fd95",
 "backup.js": "f60b547cb270",
 "build.js": "d38c9ad83029",
 "chess.js": "1a6803b787dc",
 "claude-api.js": "d18f327d4b5d",
 "core.js": "267aed79b9f0",
 "drive.js": "67eed0e7e9eb",
 "engine.js": "fb096cd5bc93",
 "explain.js": "8c8ebfb1091d",
 "fsrs.js": "507b389524d5",
 "icon-180.png": "dddb504bc096",
 "icon-192.png": "0c1ad4db57d6",
 "icon-512.png": "574609c8d7f5",
 "index.html": "a87306a3be5d",
 "maia/NOTICE.txt": "66cb65c00d57",
 "maia/maia3.onnx": "787c7e4debcb",
 "maia/ort-wasm-simd-threaded.mjs": "30ed0b5cd118",
 "maia/ort-wasm-simd-threaded.wasm": "4b884c203b0f",
 "maia/ort.wasm.min.js": "b8a78c408c40",
 "maia-worker.js": "9d993df9396f",
 "maia.js": "be3a802dc420",
 "manifest.webmanifest": "babb31d6e0ad",
 "openings.js": "b105a71ec430",
 "pieces.js": "78b6423adec3",
 "register.js": "958058e01ba2",
 "seed.js": "fd2f24c4d877",
 "sf.js": "2ecba87750dc",
 "sf.wasm": "ee4f115bdb2d",
 "spots.js": "db72e27bdf37",
 "stockfish-license.txt": "0b383d5a63da",
 "store.js": "907fcd896275",
 "tree.js": "f65d5cac6ec2"
}; // { path: hash }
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
