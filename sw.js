/* Offline: app files network-first, libraries and fonts cache-first, map tiles cache-first (last ~3000 kept) */
const V = 'spots-v4', TILES = 'spots-tiles-v1';
const SHELL = ['./', 'index.html', 'spots.html', 'urbex.html', 'mines.html', 'style.css', 'app.js', 'urbex.js', 'sv.js', 'ar.js', 'manifest.webmanifest', 'assets/plastic.jpg', 'assets/plastic-inv.jpg', 'assets/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== TILES).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
const isTile = u => /tile\.opentopomap\.org|tile\.openstreetmap\.org|data\.geopf\.fr\/wmts|arcgisonline\.com\/ArcGIS\/rest\/services/.test(u);
const isLib = u => /cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com/.test(u);
async function trim(){ const c = await caches.open(TILES), k = await c.keys(); if (k.length > 3000) await Promise.all(k.slice(0, k.length - 3000).map(r => c.delete(r))); }
self.addEventListener('fetch', e => {
  const r = e.request, u = r.url;
  if (r.method !== 'GET') return;
  if (isTile(u)) { e.respondWith(caches.open(TILES).then(async c => { const hit = await c.match(r); if (hit) return hit; const res = await fetch(r); if (res.ok || res.type === 'opaque') { c.put(r, res.clone()); if (Math.random() < .02) trim(); } return res; })); return; }
  if (isLib(u)) { e.respondWith(caches.open(V).then(async c => (await c.match(r)) || fetch(r).then(res => { c.put(r, res.clone()); return res; }))); return; }
  if (new URL(u).origin === location.origin) { e.respondWith(fetch(r).then(res => { if (res.ok) caches.open(V).then(c => c.put(r, res.clone())); return res; }).catch(() => caches.match(r, {ignoreSearch: true}))); }
});
