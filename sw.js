// Offline support. Every file of this version is cached at install time.
// Add new files to FILES, and raise the version in js/version.js on every release.
importScripts('./js/version.js');

const CACHE = `cadence-${self.APP_VERSION}`;
const FILES = [
  './',
  './manifest.webmanifest',
  './css/app.css',
  './fonts/figtree.woff2',
  './fonts/sora.woff2',
  './icons/icon.svg',
  './icons/tick.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/version.js',
  './js/main.js',
  './js/store.js',
  './js/db.js',
  './js/backup.js',
  './js/seed.js',
  './js/domain/dates.js',
  './js/domain/habit.js',
  './js/domain/stats.js',
  './js/domain/transfer.js',
  './js/ui/dom.js',
  './js/ui/icon-data.js',
  './js/ui/today.js',
  './js/ui/habits.js',
  './js/ui/settings.js',
  './js/ui/dialogs.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  // Only our own old caches: other sites on the same github.io address share this storage.
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith('cadence-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const isAppPage = request.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname);
  event.respondWith(
    caches.open(CACHE)
      .then((cache) => cache.match(isAppPage ? './' : request, { ignoreSearch: true }))
      .then((hit) => hit ?? fetch(request)),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
});
