import { normalizeModAssetPath } from '../core/store/modAssetPlan';

/**
 * Where `assets/...` paths of MODs from online sources resolve to, per MOD id:
 * - `installed`: full load mode; each path maps to a blob: URL of the local copy;
 * - `stream`: web streaming mode; paths resolve against the MOD's remote asset base URL.
 * Local projects are handled by their binding in `localWorkspace.ts`; this only applies when a
 * MOD runs without one.
 */
type RemoteModAssetRoute =
  | { kind: 'installed'; installKey: string; urls: Map<string, string> }
  | { kind: 'stream'; baseUrl: string };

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
}

export function setInstalledModAssetRoute(modId: string, installKey: string, urls: Map<string, string>): void {
  const prev = routes.get(modId);
  if (prev !== undefined && !(prev.kind === 'installed' && prev.urls === urls)) revoke(prev);
  // Only one downloaded MOD's blob URLs are kept alive at a time.
  for (const [id, r] of routes) {
    if (id !== modId && r.kind === 'installed') {
      revoke(r);
      routes.delete(id);
    }
  }
  routes.set(modId, { kind: 'installed', installKey, urls });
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
  if (route.kind === 'installed') return route.urls.get(path);
  try {
    return new URL(path, route.baseUrl).href;
  } catch {
    return undefined;
  }
}

export function resetRemoteModAssetRoutesForTests(): void {
  for (const r of routes.values()) revoke(r);
  routes.clear();
}
