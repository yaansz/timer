// Network first, cache as fallback: whoever is online always gets the latest
// published version; offline (or on a network that is too slow) the cache answers.
// Bump CACHE only when the file list changes; content updates need no bump.
const CACHE = 'timer-v2';
const FILES = [
  './',
  'index.html',
  'style.css',
  'sheets.js',
  'app.js',
  'locales/en.js',
  'locales/pt-BR.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];
const NETWORK_TIMEOUT = 3000;

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(FILES.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(networkFirst(req, e));
});

async function networkFirst(req, e) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? './' : req;
  const network = fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) e.waitUntil(cache.put(key, res.clone()));
    return res;
  });
  try {
    return await Promise.race([
      network,
      new Promise((_, reject) => setTimeout(reject, NETWORK_TIMEOUT)),
    ]);
  } catch {
    return (await cache.match(key, { ignoreSearch: true })) || network;
  }
}
