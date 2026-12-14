// Чтобы словарик открывался без интернета: файлы программы хранятся в телефоне
// и тихо обновляются, когда интернет есть.
const CACHE = 'slovarik-v7';
const PRAISE = [];
for (const d of ['kz', 'en']) for (const l of ['great', 'good', 'ok', 'try']) for (const i of [0, 1]) PRAISE.push('./' + d + '/praise/' + l + '_' + i + '.mp3');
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
  './biz/',
  './biz/index.html',
  './biz/manifest.json',
  './biz/biz.js',
  './biz/biz.css',
  './biz/qrcode.js',
  './biz/icon-192.png',
  './biz/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.concat(PRAISE))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      // звуки слов (slovarik-audio-…) не трогаем — их ведёт сам словарик
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith('slovarik-audio')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Список слов не трогаем: он всегда берётся свежим из интернета,
  // а без интернета словарик учит слова, уже сохранённые в телефоне.
  if (url.pathname.endsWith('/words.json')) return;
  // Звуки не меняются (у каждого своё имя) — сразу из телефона.
  if (url.pathname.endsWith('.mp3')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
    return;
  }
  // Программа: сначала свежая из интернета (чтобы улучшения появлялись сразу),
  // без интернета — сохранённая в телефоне.
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((r) => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return r;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
