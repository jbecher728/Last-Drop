/* Last Drop service worker: keeps the app working with no signal, and keeps map tiles you have viewed. */
const APP = "lastdrop-app-v1", TILES = "lastdrop-tiles-v1", MAX_TILES = 4000;
const SHELL = ["./", "index.html", "app.css", "app.js", "geo.js", "bloodcam.js", "manifest.webmanifest",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css", "icons/last-drop.svg", "icons/last-drop-192.png"];
const TILE_HOSTS = /tile\.openstreetmap\.org|tile\.opentopomap\.org|server\.arcgisonline\.com/;

self.addEventListener("install", e => { e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
let trimming = false;
async function trim() {
  if (trimming) return; trimming = true;
  try { const c = await caches.open(TILES), ks = await c.keys(); for (let i = 0; i < ks.length - MAX_TILES; i++) await c.delete(ks[i]); }
  finally { trimming = false; }
}
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (TILE_HOSTS.test(url.hostname)) {           // tiles: cache first
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { c.put(req, res.clone()); trim(); }
      return res;
    }));
    return;
  }
  if (url.origin === location.origin) {          // app: network first, fall back to cache offline
    e.respondWith(fetch(req).then(res => { if (res.ok) caches.open(APP).then(c => c.put(req, res.clone())); return res; })
      .catch(() => caches.match(req).then(r => r || caches.match("index.html"))));
  }
});
