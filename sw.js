// Keeps the app's own files for moments without a connection. Requests to a server or a map are never kept.
const CACHE = 'companion-1', MOST = 90;
const HOME = new URL('./', self.location).href;
self.addEventListener('install', (event) => { self.skipWaiting(); event.waitUntil(caches.open(CACHE).then((c) => c.add(HOME)).catch(() => {})); });
// The first visit loads its files before this worker runs, so the page names them afterwards
self.addEventListener('message', (event) => {
  const list = Array.isArray(event.data?.files) ? event.data.files.filter((f) => typeof f === 'string' && f.startsWith(HOME)).slice(0, MOST) : [];
  event.waitUntil(caches.open(CACHE).then((c) => Promise.all(list.map(async (f) => { if (!(await c.match(f))) await c.add(f).catch(() => {}); }))));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('companion-') && n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});

const keep = async (request, response) => {
  if (!response.ok || response.type !== 'basic') return;
  const cache = await caches.open(CACHE);
  await cache.put(request, response);
  const all = await cache.keys();
  // The oldest files belong to old versions of the app
  for (const old of all.slice(0, Math.max(0, all.length - MOST))) await cache.delete(old);
};

self.addEventListener('fetch', (event) => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(HOME) || request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    // Newest page first. Every address of the app is the same page.
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) event.waitUntil(keep(HOME, response.clone()));
      return response;
    }).catch(async () => (await caches.match(HOME)) ?? Response.error()));
    return;
  }
  // Files with a mark in their name never change. Others are shown at once and renewed behind the scenes.
  const fixed = url.pathname.includes('/assets/');
  event.respondWith((async () => {
    const saved = await caches.match(request);
    const fresh = () => fetch(request).then((response) => { event.waitUntil(keep(request, response.clone())); return response; });
    if (saved && fixed) return saved;
    if (saved) { event.waitUntil(fresh().catch(() => {})); return saved; }
    return fresh();
  })());
});
