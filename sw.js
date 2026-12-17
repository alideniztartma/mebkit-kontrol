/* Çevrimdışı kullanım için basit önbellek (ağ öncelikli) */
const CACHE = 'mebkit-v8';
const FILES = ['./', './index.html', './css/style.css', './js/util.js', './js/links.js', './js/sim.js', './js/grid.js', './js/map.js', './js/widgets.js', './js/pet.js', './js/voice.js', './js/app.js', './manifest.webmanifest', './icons/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
