/* ==========================================================================
   Service Worker Web App ISVF
   - Abilita l'installazione automatica 1-click ("Installa Web App ISVF") su Android/Chrome/Edge
   - Strategia Network-First: mostra SEMPRE il calendario partite più aggiornato quando c'è rete,
     e mantiene una copia di backup consultabile anche in palestre senza segnale!
   ========================================================================== */

const CACHE_NAME = 'isvf-webapp-v15';
const CORE_ASSETS = [
  './',
  './index.html',
  './calendario.html',
  './privacy.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/ics.js',
  './data/club.json',
  './data/matches.json',
  './assets/logo-isvf-transparent.png',
  './assets/favicon.png',
  './assets/apple-touch-icon.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Network-first forzando la rivalidazione HTTP (evita i 10 minuti di cache browser di GitHub Pages!)
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' })
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
