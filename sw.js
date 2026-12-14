/* KOMI — service worker : l'app s'ouvre même sans réseau.
   Les appels vers l'API (Apps Script) et Open Food Facts ne sont JAMAIS mis en cache :
   les données du frigo viennent toujours du serveur (ou du dernier état mémorisé par la page). */
const CACHE = 'komi-v2';
const SHELL = ['./', 'index.html', 'style.css', 'logo.png', 'manifest.json', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const MAX_RUNTIME = 150;   // nombre maximum de fichiers externes gardés (polices, scripts, images produits)

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('komi-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  if (keys.length > MAX_RUNTIME) await Promise.all(keys.slice(0, keys.length - MAX_RUNTIME).map(k => cache.delete(k)));
}

// Réseau d'abord (on reçoit toujours la dernière version de l'app), cache si hors ligne
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await cache.match('index.html') : null);
    if (hit) return hit;
    throw err;
  }
}

// Cache d'abord (polices, lecteur de code-barres, lecteur PDF, photos de produits)
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === 'opaque')) { cache.put(req, res.clone()); trim(cache); }
  return res;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Jamais de cache pour l'API et les recherches Open Food Facts
  if (url.hostname === 'script.google.com' || url.hostname.endsWith('googleusercontent.com')) return;
  if (/(^|\.)openfoodfacts\.org$/.test(url.hostname) && req.destination !== 'image') return;

  if (url.origin === self.location.origin) { e.respondWith(networkFirst(req)); return; }
  if (/(^|\.)(jsdelivr\.net|googleapis\.com|gstatic\.com|openfoodfacts\.org)$/.test(url.hostname) || req.destination === 'image') {
    e.respondWith(cacheFirst(req));
  }
});
