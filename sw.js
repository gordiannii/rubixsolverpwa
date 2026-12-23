// Bei jeder Änderung an der App hochzählen, sonst sehen Nutzer die alte Version.
const CACHE = 'zweimalzwei-7';
const FILES = ['./', 'style.css', 'js/app.js', 'js/cube.js', 'js/vision.js', 'js/draw.js', 'js/scan.js', 'js/debug.js', 'js/pose.js', 'js/detect.js', 'fonts/rubik.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('zweimalzwei-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
