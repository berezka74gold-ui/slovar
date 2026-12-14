// Чтобы словарик открывался без интернета: файлы программы хранятся в телефоне
// и тихо обновляются, когда интернет есть.
const CACHE = 'slovarik-v1';
const FILES = [
  './',
  './index.html',
  './app/app.js',
  './app/style.css',
  './kz/',
  './kz/index.html',
  './kz/manifest.json',
  './kz/icon-192.png',
  './kz/icon-512.png',
  './en/',
  './en/index.html',
  './en/manifest.json',
  './en/icon-192.png',
  './en/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req)
        .then((r) => {
          if (r.ok) {
            const copy = r.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return r;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
