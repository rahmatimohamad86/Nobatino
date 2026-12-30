const CACHE_NAME = 'nobatino-shell-v12';
const SHELL = ['/', '/css/app.css', '/css/booking-experience.css', '/css/dashboard-ultimate.css', '/js/jalali-calendar.js', '/js/app.js', '/data/iran-provinces.json', '/data/iran-cities.json', '/assets/logo.svg', '/assets/gender-male.webp', '/assets/gender-female.webp', '/manifest.webmanifest', '/customer.html', '/manager.html', '/barber.html', '/owner-subscriptions.html', '/css/customer.css', '/js/customer.js', '/js/manager.js', '/js/barber.js', '/js/owner-subscriptions.js'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).then((response) => {
    if (response.ok && new URL(event.request.url).origin === self.location.origin) {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match(event.request).then((cached) => cached || caches.match('/'))));
});
