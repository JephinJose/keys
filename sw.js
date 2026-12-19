// Offline cache. A new version waits until every open page of the old one is gone:
// skipWaiting() may only run after the user taps "Update", so nothing changes during a gig.
const CACHE = 'keys-9d66d9ed3344';
const FILES = ["./","icon.svg","manifest.webmanifest","assets/index-B68HA1j7.js","assets/PianoPractice-Y5IRmpL7.js","assets/index-Jg3XKA8b.css"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('keys-') && k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'apply-update') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      // ignoreVary: servers that send "Vary: Origin" would otherwise make cached scripts unfindable.
      const hit = await cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true, ignoreVary: true });
      return hit ?? fetch(request);
    }),
  );
});
