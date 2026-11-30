// The app now lives in ./app/. This retires the first version's offline cache.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k === 'prayer-v1').map(k => caches.delete(k))))
    .then(() => self.registration.unregister()));
});
