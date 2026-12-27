// Saves the app files so MyDigit opens without internet.
// Change v1 to v2 whenever you update the code.
const CACHE = 'mydigit-v3';
const FILES = ['./', 'index.html', 'style.css', 'opensans.woff2', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(k => k.startsWith('mydigit-') && k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', e => e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))));
