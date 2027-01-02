/*
 * JYX3 offline copy & resilient asset service worker (web only; never registered inside the Tauri shell).
 *
 * The page downloads whole MODs into Cache Storage (see src/platform/webOfflineCopies.ts). This
 * worker answers requests from that cache while the player's MOD load mode is "full", and hardens
 * network fetches with timeouts + transient retries so slow/flaky CDNs never lock the page on a
 * stale 304 or dropped TCP transfer.
 *
 * - Requests carrying `jyx3-net`, `__jyx3_reload`, or `_jyx3_r` bypass cache (fresh network).
 * - Page loads and the catalog: network first with timeout, cached copy when offline or on 5xx.
 * - Everything else (in full mode): cached copy first (Range requests answered from it), resilient network otherwise.
 */
const CACHE_NAME = 'jyx3-mod-assets-v1';
const RUNTIME_HASH_CACHE = 'jyx3-runtime-hashed-v1';
const RUNTIME_ASSET_CACHE = 'jyx3-runtime-assets-v1';
const SCOPE = self.registration.scope;
const CONFIG_URL = new URL('__jyx3__/asset-cache-config', SCOPE).href;
const INDEX_URL = new URL('index.html', SCOPE).href;
const CATALOG_URL = new URL('mods/catalog.json', SCOPE).href;
const NAV_TIMEOUT_MS = 12000;
const ASSET_TIMEOUT_MS = 60000;
const IMMUTABLE_HASHED_ASSET_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css|wasm|webp|png|jpg|jpeg|svg|woff2)$/i;
const RUNTIME_GAME_ASSET_RE = /\/assets\/(?:jyx2(?:-3d|-vfx)?|mods)\//i;
const RANGE_MEDIA_RE = /\.(?:mp4|webm|mp3|ogg|oga|wav|m4a)$/i;

let serving = null;
let assetCachePromise = null;

function openAssetCache() {
  if (!assetCachePromise) {
    assetCachePromise = caches.open(CACHE_NAME).catch((err) => {
      assetCachePromise = null;
      throw err;
    });
  }
  return assetCachePromise;
}

async function isServing() {
  if (serving === null) {
    try {
      const cache = await openAssetCache();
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
  const cache = await openAssetCache();
  return cache.match(key);
}

async function fetchWithTimeout(request, timeoutMs, init) {
  if (!timeoutMs || typeof AbortController === 'undefined') {
    return init ? fetch(request, init) : fetch(request);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, init ? { ...init, signal: controller.signal } : { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resilientNetworkFetch(request, url, timeoutMs) {
  try {
    const res = await fetchWithTimeout(request, timeoutMs);
    if (res.status >= 500 && res.status <= 504) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res;
  } catch (err) {
    // One cache-bypass retry on transient CDN drop/timeout so browsers don't stall on a broken transfer.
    const retryUrl = new URL(url.href);
    retryUrl.searchParams.set('_jyx3_sw_r', '1');
    return fetchWithTimeout(retryUrl.href, timeoutMs, {
      mode: request.mode === 'navigate' ? 'same-origin' : request.mode,
      credentials: request.credentials,
      cache: 'reload',
    });
  }
}

function withAcceptRanges(res, pathname) {
  if (res.status !== 200 || !RANGE_MEDIA_RE.test(pathname)) return res;
  if (res.headers.get('accept-ranges')) return res;
  const headers = new Headers(res.headers);
  headers.set('Accept-Ranges', 'bytes');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function rangeResponse(res, rangeHeader) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  const blob = await res.blob();
  const size = blob.size;
  if (!m || (m[1] === '' && m[2] === '')) {
    const headers = new Headers(res.headers);
    headers.set('Accept-Ranges', 'bytes');
    return new Response(blob, { status: 200, headers });
  }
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
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(blob.slice(start, end + 1), { status: 206, headers });
}

async function networkFirst(request, url, key) {
  try {
    const res = await fetchWithTimeout(request, NAV_TIMEOUT_MS, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res;
  } catch (err) {
    const cached = await fromCache(key);
    if (cached) return cached;
    return resilientNetworkFetch(request, url, NAV_TIMEOUT_MS);
  }
}

async function handleImmutableHashed(request, url) {
  const key = cacheKey(url);
  try {
    const cache = await caches.open(RUNTIME_HASH_CACHE);
    const cached = await cache.match(key);
    if (cached) return cached;
    const res = await resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
    if (res && res.ok) {
      void cache.put(key, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    return resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
  }
}

async function handleRuntimeGameAsset(request, url) {
  const key = cacheKey(url);
  const range = request.headers.get('range');
  try {
    const cache = await caches.open(RUNTIME_ASSET_CACHE);
    const cached = await cache.match(key);
    if (cached) {
      return range ? rangeResponse(cached, range) : withAcceptRanges(cached, url.pathname);
    }
    const res = await resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
    if (res && res.ok && res.status === 200 && !range) {
      void cache.put(key, res.clone()).catch(() => {});
    }
    return res;
  } catch {
    return resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
  }
}

async function handle(request, url) {
  if (!(await isServing())) {
    if (IMMUTABLE_HASHED_ASSET_RE.test(url.pathname)) {
      return handleImmutableHashed(request, url);
    }
    if (RUNTIME_GAME_ASSET_RE.test(url.pathname)) {
      return handleRuntimeGameAsset(request, url);
    }
    return resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
  }
  if (request.mode === 'navigate') return networkFirst(request, url, INDEX_URL);
  const key = cacheKey(url);
  if (key === CATALOG_URL) return networkFirst(request, url, key);
  const cached = await fromCache(key);
  if (!cached) {
    if (IMMUTABLE_HASHED_ASSET_RE.test(url.pathname)) {
      return handleImmutableHashed(request, url);
    }
    if (RUNTIME_GAME_ASSET_RE.test(url.pathname)) {
      return handleRuntimeGameAsset(request, url);
    }
    return resilientNetworkFetch(request, url, ASSET_TIMEOUT_MS);
  }
  const range = request.headers.get('range');
  return range ? rangeResponse(cached, range) : withAcceptRanges(cached, url.pathname);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (
    url.pathname.includes('/__jyx3_fs__/') ||
    url.searchParams.has('rev') ||
    url.searchParams.has('jyx3-net') ||
    url.searchParams.has('__jyx3_reload') ||
    url.searchParams.has('_jyx3_r') ||
    url.searchParams.has('_jyx3_sw_r')
  ) {
    return;
  }
  event.respondWith(handle(request, url));
});
