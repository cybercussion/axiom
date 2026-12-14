/**
 * Axiom PWA service worker (template — seeded by `node tools/create-seo.js --pwa`).
 *
 * Strategy, and why:
 *  - NAVIGATIONS are network-first; the cached shell is an OFFLINE FALLBACK only. The
 *    site's _headers make every HTML load revalidate so a deploy reaches everyone at
 *    once — a cache-first worker would defeat that.
 *  - Same-origin ASSETS (JS/CSS/img) are stale-while-revalidate: served from cache so
 *    route-module imports never stall a view transition, refreshed in the background.
 *  - Same-origin API paths (API_PREFIXES) are NEVER touched. Per-user responses served
 *    stale put the UI permanently one refresh behind (ev, 2026-06-21). Cross-origin
 *    requests pass straight through.
 *  - RUNTIME_CONFIG is network-first: its whole point is to change without a build, so a
 *    cached copy is for offline only.
 *  - CACHE carries this worker's scope and the build id (tools/minify.js replaces
 *    __BUILD_ID__ at build time). Cache Storage belongs to the ORIGIN: every app on it sees
 *    the same list. So activate() purges only names with this scope's prefix, and lookups
 *    read this cache alone. (Workers from before 2026-12 named theirs `axiom-<id>`; one such
 *    cache may be left behind. It is never read; delete it by hand if you want the space.)
 *
 * Validation gotcha: after a deploy, a hard reload bypasses HTTP cache for the DOCUMENT
 * only — lazily imported feature modules still come from this worker's cache until the
 * new worker activates (~2 natural loads). To see a fresh build immediately:
 *   (await navigator.serviceWorker.getRegistrations()).forEach(r => r.unregister());
 *   (await caches.keys()).forEach(k => caches.delete(k));
 */
const PREFIX = `axiom|${self.registration.scope}|`;
const CACHE = `${PREFIX}__BUILD_ID__`;
const API_PREFIXES = ['/api/'];
const RUNTIME_CONFIG = /\/axiom-config\.js$/;
const STATIC = /\.(?:m?js|css|svg|png|jpe?g|webp|avif|gif|ico|woff2?)$/i;
// Minimal offline shell. Everything else is cached on first successful fetch.
const SHELL = ['/', '/index.html', '/manifest.json'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('authorization')) return; // a signed-in user's response is theirs

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (API_PREFIXES.some((p) => url.pathname.startsWith(p))) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => (await cached('/index.html')) || (await cached('/')) || offline())
    );
    return;
  }

  const isConfig = RUNTIME_CONFIG.test(url.pathname);
  // no-cache: ask the server even when the browser's HTTP cache still holds a copy. (A reload
  // in Chromium may not ask this worker at all while the host's max-age lasts: serve the
  // config with no-store or no-cache, as _headers does.)
  const fetched = fetch(request, isConfig ? { cache: 'no-cache' } : undefined)
    .then((res) => { event.waitUntil(cachePut(request, res.clone())); return res; })
    .catch(() => null);
  if (isConfig) {
    event.respondWith(fetched.then(async (res) => res || (await cached(request)) || offline()));
    return;
  }
  event.waitUntil(fetched);
  event.respondWith((async () => (await cached(request)) || (await fetched) || offline())());
});

const offline = () => new Response('', { status: 504, statusText: 'Offline' });
const cached = (request) => caches.open(CACHE).then((cache) => cache.match(request));

function cachePut(request, response) {
  // Only complete, same-origin OK responses (skip opaque/range/error responses), and only what
  // the server lets us keep. Static files are the exception to `no-store`: the _headers template
  // sends it for every path (Cloudflare Pages merges the rules), and offline needs the app's code.
  // By path, not request.destination: components fetch() their CSS, which has no destination.
  const control = response.headers.get('cache-control') || '';
  const keep = !/\b(?:private|no-store)\b/i.test(control)
    || (STATIC.test(new URL(request.url).pathname) && !/\bprivate\b/i.test(control));
  if (!response.ok || response.type === 'opaque' || !keep) return undefined;
  return caches.open(CACHE).then((cache) => cache.put(request, response)).catch(() => {});
}
