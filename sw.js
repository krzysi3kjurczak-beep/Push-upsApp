const V = 5, CACHE = 'pompki-v' + V;
const ASSETS = ['./', './index.html', `./css/app.css?v=${V}`, `./css/desk.css?v=${V}`, ...['config', 'core', 'sound-data', 'sounds', 'cloud', 'desk', 'app'].map(f => `./js/${f}.js?v=${V}`), './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/badge-96.png', './icons/icon.svg',
  ...[500, 600, 700].flatMap(w => [`./fonts/barlow-latin-${w}.woff2`, `./fonts/barlow-latin-ext-${w}.woff2`]), './fonts/cascadia-mono-600.woff2'];
const fill = () => caches.open(CACHE).then(c => c.addAll(ASSETS));

self.addEventListener('install', e => { e.waitUntil(fill()); self.skipWaiting(); });
// Pamięć podręczna jest wspólna dla całego adresu github.io: kasujemy wyłącznie własną, badmintona nie ruszamy.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('pompki-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// Aktualizacja badmintona czyści cudze pamięci, więc przy każdym starcie Pompki sprawdzają swoją i w razie czego ją odtwarzają.
self.addEventListener('message', e => { if (e.data === 'check') e.waitUntil(caches.has(CACHE).then(h => h || fill()).catch(() => {})); });

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const nav = e.request.mode === 'navigate';
  if (nav) return e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put('./index.html', k))); } return r; }).catch(() => caches.match('./index.html')));
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});

self.addEventListener('push', e => {
  let p = {}; try { p = e.data.json(); } catch (_) {}
  const d = p.data || {};
  clients.matchAll({ type: 'window' }).then(l => l.forEach(w => w.postMessage({ type: 'sync' }))); // otwarta aplikacja od razu się odświeża
  e.waitUntil(self.registration.showNotification(p.title || 'Pompki', { body: p.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: d.tag || 'pompki', data: d,
    actions: d.go === 'dzis' ? [{ action: 'licz', title: '💪 Liczę teraz' }] : d.react ? [{ action: 'heart', title: '❤️ Serduszko' }, { action: 'strong', title: '💪 Siła' }] : [] }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data?.eventId, react = ['heart', 'strong'].includes(e.action) ? e.action : '';
  const hash = e.action === 'licz' ? 'licz' : e.notification.data?.go || 'kibic';
  const url = new URL('./' + (id && react ? `?event=${id}&react=${react}` : '') + '#' + hash, self.location).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ type: 'open', id, react, hash }); return w.focus(); }
    return clients.openWindow(url);
  }));
});
