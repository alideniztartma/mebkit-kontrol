/* Çevrimdışı kullanım için basit önbellek (ağ öncelikli) */
const CACHE = 'mebkit-v7';
const FILES = ['./', './index.html', './css/style.css', './js/util.js', './js/links.js', './js/sim.js', './js/grid.js', './js/map.js', './js/widgets.js', './js/pet.js', './js/voice.js', './js/app.js', './manifest.webmanifest', './icons/icon.svg', './icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mebkit-v')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin!==self.location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
