// Keeps the app itself available without a connection.
// Scripture is never stored here; Crossway's terms limit caching of ESV text.
const CACHE = 'prayer-app-v5';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'bell.js', 'books.js', 'config.js', 'store.js', 'bcp.js', 'account.js', 'manifest.webmanifest',
  'bcp/office.json', 'bcp/psalter.json', 'fonts/fonts.css', 'fonts/stix-two-math-latin-400-normal.woff2',
  'fonts/stix-two-text-latin-400-italic.woff2', 'fonts/stix-two-text-latin-500-normal.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'api.esv.org' || url.hostname.endsWith('workers.dev') || (self.PRAYER_API && url.href.startsWith(self.PRAYER_API))) return; // scripture always from the network
  if (url.origin === location.origin && url.pathname.startsWith(new URL('./', self.location).pathname)) {
    // network first, so updates arrive; cache when offline
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
    return;
  }
  if (false && url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
      const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
    })));
  }
});
