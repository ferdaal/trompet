/*
 * Service worker: bewaart de app, de bibliotheken, het trompetgeluid en ALLE stukken op het toestel,
 * zodat de oefenspeler zonder internet werkt.
 * - Elke publicatie krijgt een nieuw VERSION (tools/bump_version.py). De telefoon ziet dat bij openen
 *   met internet, downloadt alles opnieuw op de achtergrond en toont "Nieuwe versie beschikbaar".
 * - Zonder internet wordt gewoon de laatst opgeslagen versie gebruikt.
 */
const VERSION = '2026-12-07.10';
const CACHE = 'trompet-' + VERSION;

const CORE = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'pieces/pieces.json'
];
// Komen in de repository via .github/workflows/vendor.yml
const VENDOR = [
  'vendor/opensheetmusicdisplay.min.js', 'vendor/soundfont-player.min.js', 'vendor/trumpet-mp3.js',
  'vendor/fonts/atkinson-hyperlegible-400.woff2', 'vendor/fonts/atkinson-hyperlegible-700.woff2',
  'vendor/fonts/fraunces-600.woff2', 'vendor/fonts/fraunces-800.woff2'
];

const fresh = (url) => new Request(url, { cache: 'reload' });

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE.map(fresh));
    const pieces = await (await fetch(fresh('pieces/pieces.json'))).json();
    await cache.addAll(pieces.map((p) => fresh(p.file)));
    // vendor-bestanden: zo veel mogelijk (bestaan pas nadat de GitHub Action heeft gedraaid)
    await Promise.all(VENDOR.map((u) => cache.add(fresh(u)).catch(() => {})));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('trompet-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

// Eerst uit de opslag; wat er nog niet in staat van internet halen en meteen bewaren
// (zo worden ook terugvaloplossingen van een externe server offline beschikbaar).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      const page = await cache.match('index.html') || await cache.match('./');
      if (page) return page;
    }
    const hit = await cache.match(req, { ignoreSearch: url.origin === self.location.origin });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (e) {
      return new Response('', { status: 504, statusText: 'offline' });
    }
  })());
});
