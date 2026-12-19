/*
 * JYX3 offline copy service worker (web only; never registered inside the Tauri shell).
 *
 * The page downloads whole MODs into Cache Storage (see src/platform/webAssetCache.ts). This
 * worker answers requests from that cache, but only while the player's MOD load mode is "full":
 * in stream mode every request goes to the network as before.
 *
 * - Requests carrying `jyx3-net` in the query always go to the network (downloads, update checks).
 * - Page loads and the catalog: network first, cached copy when offline.
 * - Everything else: cached copy first (Range requests answered from it), network otherwise.
 */
const CACHE_NAME = 'jyx3-mod-assets-v1';
const SCOPE = self.registration.scope;
const CONFIG_URL = new URL('__jyx3__/asset-cache-config', SCOPE).href;
const INDEX_URL = new URL('index.html', SCOPE).href;
const CATALOG_URL = new URL('mods/catalog.json', SCOPE).href;

let serving = null;

async function isServing() {
  if (serving === null) {
    try {
      const cache = await caches.open(CACHE_NAME);
      const res = await cache.match(CONFIG_URL);
      serving = res ? (await res.json()).serve === true : false;
    } catch {
      serving = false;
    }
  }
  return serving;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'jyx3-asset-cache-config') serving = data.serve === true;
});

function cacheKey(url) {
  return url.origin + url.pathname;
}

async function fromCache(key) {
  const cache = await caches.open(CACHE_NAME);
  return cache.match(key);
}

async function rangeResponse(res, rangeHeader) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  const blob = await res.blob();
  const size = blob.size;
  if (!m || (m[1] === '' && m[2] === '')) return new Response(blob, { status: 200, headers: res.headers });
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  const headers = new Headers(res.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}

async function networkFirst(request, key) {
  try {
    return await fetch(request);
  } catch (err) {
    const cached = await fromCache(key);
    if (cached) return cached;
    throw err;
  }
}

async function handle(request, url) {
  if (!(await isServing())) return fetch(request);
  if (request.mode === 'navigate') return networkFirst(request, INDEX_URL);
  const key = cacheKey(url);
  if (key === CATALOG_URL) return networkFirst(request, key);
  const cached = await fromCache(key);
  if (!cached) return fetch(request);
  const range = request.headers.get('range');
  return range ? rangeResponse(cached, range) : cached;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (url.searchParams.has('jyx3-net')) return;
  event.respondWith(handle(request, url));
});
