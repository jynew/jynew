import { normalizeModAssetPath } from '../core/store/modAssetPlan';

/**
 * Where `assets/...` paths of MODs from online sources resolve to, per MOD id:
 * - `installed`: full load mode; each path maps to a blob: URL of the local copy;
 * - `stream`: web streaming mode; paths resolve against the MOD's remote asset base URL.
 * Local projects are handled by their binding in `localWorkspace.ts`; this only applies when a
 * MOD runs without one.
 */
type RemoteModAssetRoute =
  | {
      kind: 'installed';
      installKey: string;
      urls: Map<string, string>;
      lazyLoader?: (path: string) => Promise<string | undefined>;
      lazyUrls?: Map<string, string>;
      lazyInFlight?: Map<string, Promise<string | undefined>>;
    }
  | { kind: 'stream'; baseUrl: string };

const LAZY_BLOB_LRU_CAP = 48;
const routes = new Map<string, RemoteModAssetRoute>();

function revoke(route: RemoteModAssetRoute | undefined): void {
  if (route?.kind !== 'installed') return;
  for (const url of route.urls.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  if (route.lazyUrls) {
    for (const url of route.lazyUrls.values()) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    route.lazyUrls.clear();
  }
}

export function setInstalledModAssetRoute(
  modId: string,
  installKey: string,
  urls: Map<string, string>,
  lazyLoader?: (path: string) => Promise<string | undefined>
): void {
  const prev = routes.get(modId);
  if (prev !== undefined && !(prev.kind === 'installed' && prev.urls === urls)) revoke(prev);
  // Only one downloaded MOD's blob URLs are kept alive at a time.
  for (const [id, r] of routes) {
    if (id !== modId && r.kind === 'installed') {
      revoke(r);
      routes.delete(id);
    }
  }
  routes.set(modId, {
    kind: 'installed',
    installKey,
    urls,
    lazyLoader,
    lazyUrls: lazyLoader ? new Map() : undefined,
    lazyInFlight: lazyLoader ? new Map() : undefined,
  });
}

export function setStreamModAssetRoute(modId: string, baseUrl: string): void {
  revoke(routes.get(modId));
  routes.set(modId, { kind: 'stream', baseUrl });
}

export function clearRemoteModAssetRoute(modId: string): void {
  revoke(routes.get(modId));
  routes.delete(modId);
}

export function getInstalledRouteKey(modId: string): string | null {
  const r = routes.get(modId);
  return r?.kind === 'installed' ? r.installKey : null;
}

/** Resolved URL for a MOD-relative `assets/...` path, or undefined when no route applies. */
export function resolveRemoteModAsset(modId: string, rawUrl: string): string | undefined {
  const route = routes.get(modId);
  if (!route) return undefined;
  const path = normalizeModAssetPath(rawUrl);
  if (!path) return undefined;
  if (route.kind === 'installed') {
    const eager = route.urls.get(path);
    if (eager) return eager;
    if (route.lazyUrls) {
      const hit = route.lazyUrls.get(path);
      if (hit) {
        // Touch LRU entry.
        route.lazyUrls.delete(path);
        route.lazyUrls.set(path, hit);
        return hit;
      }
    }
    return undefined;
  }
  try {
    return new URL(path, route.baseUrl).href;
  } catch {
    return undefined;
  }
}

/**
 * Async variant of `resolveRemoteModAsset` that materializes heavy installed-MOD blobs
 * (> 512 KB, e.g. scene GLBs / MP4s / BGM) on demand with bounded LRU caching so mobile
 * browsers never pull hundreds of MB into RAM simultaneously.
 */
export async function resolveRemoteModAssetAsync(
  modId: string,
  rawUrl: string
): Promise<string | undefined> {
  const syncHit = resolveRemoteModAsset(modId, rawUrl);
  if (syncHit) return syncHit;
  const route = routes.get(modId);
  if (!route || route.kind !== 'installed' || !route.lazyLoader || !route.lazyUrls || !route.lazyInFlight) {
    return undefined;
  }
  const path = normalizeModAssetPath(rawUrl);
  if (!path) return undefined;
  const inflight = route.lazyInFlight.get(path);
  if (inflight) return inflight;
  const p = route
    .lazyLoader(path)
    .then((blobUrl) => {
      if (!blobUrl) return undefined;
      if (routes.get(modId) !== route) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // ignore
        }
        return undefined;
      }
      route.lazyUrls!.set(path, blobUrl);
      while (route.lazyUrls!.size > LAZY_BLOB_LRU_CAP) {
        const oldestKey = route.lazyUrls!.keys().next().value;
        if (oldestKey === undefined) break;
        const oldestUrl = route.lazyUrls!.get(oldestKey);
        route.lazyUrls!.delete(oldestKey);
        if (oldestUrl) {
          try {
            URL.revokeObjectURL(oldestUrl);
          } catch {
            // ignore
          }
        }
      }
      return blobUrl;
    })
    .finally(() => {
      route.lazyInFlight?.delete(path);
    });
  route.lazyInFlight.set(path, p);
  return p;
}

export function resetRemoteModAssetRoutesForTests(): void {
  for (const r of routes.values()) revoke(r);
  routes.clear();
}
