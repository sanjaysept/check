/* RELAY service worker. Generated at build time from src/sw-template.js. */
const VERSION = '__VERSION__';
const SHELL = __SHELL__;
const SHELL_CACHE = `relay-shell-${VERSION}`;
const API_CACHE = 'relay-api-v1';
// API reads that are kept for offline reading of the last downloaded edition.
const CACHEABLE = [/^\/api\/auth\/me$/, /^\/api\/edition\//, /^\/api\/editions$/, /^\/api\/items/, /^\/api\/categories/, /^\/api\/recap$/, /^\/api\/notifications$/, /^\/api\/since/, /^\/api\/watchlist$/];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('relay-shell-') && k !== SHELL_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }

async function apiNetworkFirst(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const res = await Promise.race([fetch(request), timeout(6000)]);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch {
    const hit = await cache.match(request);
    if (!hit) return new Response(JSON.stringify({ error: 'offline', message: 'You are offline and this was not downloaded yet.' }), { status: 503, headers: { 'content-type': 'application/json', 'x-relay-cache': 'offline' } });
    const headers = new Headers(hit.headers);
    headers.set('x-relay-cache', 'offline');
    return new Response(await hit.blob(), { status: hit.status, headers });
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (CACHEABLE.some((r) => r.test(url.pathname))) event.respondWith(apiNetworkFirst(req));
    return;
  }
  if (req.mode === 'navigate') {
    // '/' not '/index.html': the asset server redirects /index.html, and a redirected response cannot answer a navigation.
    event.respondWith(fetch(req).catch(async () => (await caches.match('/')) || Response.error()));
    return;
  }
  event.respondWith((async () => (await caches.match(req)) || fetch(req).then(async (res) => {
    if (res.ok && url.pathname.startsWith('/assets/')) (await caches.open(SHELL_CACHE)).put(req, res.clone());
    return res;
  }))());
});

self.addEventListener('push', (event) => {
  let data = { title: 'RELAY', body: 'Today’s edition is ready.', link: '/#/today' };
  try { const d = event.data.json(); data = { ...data, ...d, link: d.url || d.link || data.link }; } catch { /* plain push */ }
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: data.tag || 'relay-daily', data: { link: data.link } }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/#/today';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) { if ('focus' in c) { await c.focus(); c.navigate && c.navigate(link); return; } }
    await self.clients.openWindow(link);
  })());
});
