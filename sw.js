// Immer zuerst die neueste Version aus dem Netz, ohne Netz die gespeicherte.
const CACHE = 'zweimalzwei-11';
const FILES = ['./', 'style.css', 'js/app.js', 'js/cube.js', 'js/vision.js', 'js/draw.js', 'js/scan.js', 'js/debug.js', 'js/pose.js', 'js/detect.js', 'fonts/rubik.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(n => n.startsWith('zweimalzwei-') && n !== CACHE);
  await Promise.all(old.map(n => caches.delete(n)));
  await self.clients.claim();
  // Wer noch eine alte Version offen hat, bekommt sofort die neue
  if (old.length) for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
const saved = r => caches.open(CACHE).then(c => c.match(r, { ignoreSearch: true }));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const net = fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) (await caches.open(CACHE)).put(e.request, r.clone()); return r; });
    net.catch(() => {});
    const late = new Promise(ok => setTimeout(ok, 3000));
    try { return await Promise.race([net, late.then(() => saved(e.request)).then(r => r || net)]); } catch { return (await saved(e.request)) || Response.error(); }
  })());
});
