const CACHE_NAME = 'nobatino-shell-v20';
const SHELL = ['/', '/customer.html', '/manager.html', '/barber.html', '/owner-subscriptions.html', '/css/app.css', '/css/customer.css', '/css/dashboard-glass.css', '/css/dashboard-experience.css', '/css/dashboard-carbon-jade.css', '/css/nobatino-2.28-polish.css', '/css/booking-showcase-2.29.css', '/css/booking-wide-2.30.css', '/css/homepage-2.31.css', '/css/customer-account-2.32.css', '/css/brand-invoice-2.33.css', '/css/luxe-experience-2.34.css', '/css/ice-brown-glass-2.36.css', '/js/jalali-calendar.js', '/js/app.js', '/js/customer.js', '/js/manager.js', '/js/barber.js', '/js/owner-subscriptions.js', '/assets/logo.svg', '/assets/gender-male.webp', '/assets/gender-female.webp', '/assets/salon-luxe-bg.webp', '/manifest.webmanifest'];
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
