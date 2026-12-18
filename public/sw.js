// KuruMai offline-first Service Worker.
// - App framework & pages (kurumai-app-*): network-first for HTML, cache-first + background refresh for bundles,
//   so the entire editor works offline and syncs to newer versions automatically when online.
// - Skins, fonts, SFX, demo (kurumai-assets-*): cache-first with background revalidation.
const APP_CACHE = 'kurumai-app-v0.1.0';
const ASSET_CACHE = 'kurumai-assets-v1';
const APP_SHELL = ['./', './index.html', './manifest.json'];
const APP_FILES = /\/(assets\/|manifest\.json$)/;
const MEDIA_FILES = /\/(skin|skin-deluxe|fonts|sfx|demo)\//;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(APP_CACHE)
      .then((c) => c.addAll(APP_SHELL).catch(() => {}))
      .then(() => {
        // If there is no active controller yet (first install), activate immediately.
        if (!self.registration.active) return self.skipWaiting();
      }),
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => (k.startsWith('kurumai-') || k.startsWith('maicanvas-')) && k !== APP_CACHE && k !== ASSET_CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.headers.has('range')) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')).then((r) => r || Response.error())),
    );
    return;
  }

  const bucket = APP_FILES.test(url.pathname) ? APP_CACHE : MEDIA_FILES.test(url.pathname) ? ASSET_CACHE : null;
  if (!bucket) return;

  e.respondWith(
    caches.open(bucket).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req)
        .then((res) => {
          if (res.ok) c.put(req, res.clone());
          return res;
        })
        .catch(() => hit || Response.error());
      return hit || net;
    }),
  );
});
