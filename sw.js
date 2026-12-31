const V = 42, CACHE = 'pompki-v' + V;
const ASSETS = ['./', './index.html', `./css/app.css?v=${V}`, `./css/desk.css?v=${V}`, ...['config', 'core', 'sound-data', 'sounds', 'cloud', 'desk', 'app'].map(f => `./js/${f}.js?v=${V}`), './js/vendor/supabase-2.121.0.js', './manifest.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/badge-96.png', './icons/icon.svg', './sounds/pompki-powiadomienie.mp3?v=29',
  ...[500, 600, 700].flatMap(w => [`./fonts/barlow-latin-${w}.woff2`, `./fonts/barlow-latin-ext-${w}.woff2`]), './fonts/cascadia-mono-600.woff2'];
const fill = () => caches.open(CACHE).then(c => c.addAll(ASSETS));

self.addEventListener('install', e => { e.waitUntil(fill()); self.skipWaiting(); });
// Pamięć podręczna jest wspólna dla całego adresu github.io: kasujemy wyłącznie własną, badmintona nie ruszamy.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('pompki-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// Aktualizacja badmintona czyści cudze pamięci, więc przy każdym starcie Pompki sprawdzają swoją i w razie czego ją odtwarzają.
self.addEventListener('message', e => {
  if (e.data === 'test') e.waitUntil(new Promise(r => setTimeout(r, 6000)).then(() => show({ title: '🔔 Próbne powiadomienie', body: 'Tak brzmią powiadomienia z Pompek.', data: { go: 'dzis', tag: 'pompki-test' } }, false)));
  if (e.data === 'check') e.waitUntil(caches.has(CACHE).then(h => h || fill()).catch(() => {})); });

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const nav = e.request.mode === 'navigate';
  if (nav) { // świeża strona z sieci, ale słaby zasięg nie wstrzymuje otwarcia: po 1,2 s pokazujemy tę z telefonu
    const net = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await (await caches.open(CACHE)).put('./index.html', r.clone()); return r; });
    e.waitUntil(net.catch(() => {}));
    return e.respondWith(Promise.race([net.catch(() => null), new Promise(ok => setTimeout(ok, 1200))]).then(async r => r || await caches.match('./index.html') || net));
  }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});

const WRITE = { action: 'napisz', type: 'text', title: '✏️ Napisz', placeholder: 'Kilka słów od Ciebie' };
const show = (p, silent) => {
  const d = p.data || {};
  return self.registration.showNotification(p.title || 'Pompki', { body: p.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', tag: d.tag || 'pompki', data: d,
    // renotify: nowe powiadomienie w miejscu starego też dzwoni; silent false = zwykły dźwięk systemu
    renotify: !silent, silent, ...(silent ? {} : { vibrate: [200, 100, 200] }),
    // „Napisz” to pole tekstowe w samym powiadomieniu (Chrome na Androidzie); gdzie go nie ma, otwiera okienko w aplikacji
    actions: d.go === 'panel' ? [WRITE] : d.go === 'dzis' ? [{ action: 'licz', title: '💪 Liczę teraz' }] : d.react ? [{ action: 'heart', title: '❤️ Serduszko' }, WRITE] : [] });
};
/** Widoczna aplikacja sama pokazuje dymek i dzwoni; gdy nie może (dźwięki wyłączone albo jeszcze zablokowane), dzwoni system. */
const inApp = (w, p) => new Promise(ok => {
  const c = new MessageChannel(); c.port1.onmessage = m => ok(m.data === true); setTimeout(ok, 500, false);
  w.postMessage({ type: 'push', title: p.title, body: p.body, tag: p.data?.tag || '' }, [c.port2]);
});
self.addEventListener('push', e => {
  let p = {}; try { p = e.data.json(); } catch (_) {}
  e.waitUntil((async () => {
    const l = await clients.matchAll({ type: 'window' }), w = l.find(x => x.visibilityState === 'visible');
    l.forEach(x => x.postMessage({ type: 'sync' })); // otwarta aplikacja od razu się odświeża
    await show(p, w ? await inApp(w, p) : false);
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data?.eventId, react = ['heart', 'clap'].includes(e.action) ? e.action : '';
  const text = e.action === 'napisz' ? (e.reply || '').trim().slice(0, 200) : '';
  const hash = e.action === 'napisz' ? 'napisz' : e.action === 'licz' ? 'licz' : e.notification.data?.go || 'notif';
  const url = new URL('./' + (id && react ? `?event=${id}&react=${react}` : '') + '#' + hash + (text ? '=' + encodeURIComponent(text) : ''), self.location).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(x => x.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ type: 'open', id, react, hash, text, note: e.notification.data?.noteId }); return w.focus(); }
    return clients.openWindow(url);
  }));
});
