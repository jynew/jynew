import { useEffect, useState } from 'react';
import { withBasePath } from '../platform/basePath';
import {
  isMediaPackUri,
  resolveMediaPackUriAsync,
  resolveMediaPackUriSync,
} from '../platform/mediaPacks';

export type SyncModAssetResolver = (rawUrl: string) => string;
export type AsyncModAssetResolver = (rawUrl: string) => Promise<string>;

let syncResolver: SyncModAssetResolver | null = null;
let asyncResolver: AsyncModAssetResolver | null = null;
let contextVersion = 0;
const listeners = new Set<() => void>();
const assetCacheInvalidators = new Set<(url?: string) => void>();
const modAssetUrlResolverTargets = new Set<(resolver: AsyncModAssetResolver | null) => void>();
let currentRegisteredUrlResolver: AsyncModAssetResolver | null = null;
const weaponOverlayTargets = new Set<(source: () => unknown) => void>();
let currentWeaponOverlaySource: (() => unknown) | null = null;

/** Registers a 3D/thumbnail cache invalidator without requiring non-3D modules to import Three.js. */
export function registerAssetCacheInvalidator(fn: (url?: string) => void): () => void {
  assetCacheInvalidators.add(fn);
  return () => {
    assetCacheInvalidators.delete(fn);
  };
}

export function invalidateRegisteredAssetCaches(url?: string): void {
  for (const fn of assetCacheInvalidators) {
    try {
      fn(url);
    } catch {
      // ignore invalidator errors
    }
  }
}

export function registerModAssetUrlResolverTarget(
  fn: (resolver: AsyncModAssetResolver | null) => void
): () => void {
  modAssetUrlResolverTargets.add(fn);
  if (currentRegisteredUrlResolver !== null) {
    fn(currentRegisteredUrlResolver);
  }
  return () => {
    modAssetUrlResolverTargets.delete(fn);
  };
}

export function setRegisteredModAssetUrlResolver(resolver: AsyncModAssetResolver | null): void {
  currentRegisteredUrlResolver = resolver;
  for (const fn of modAssetUrlResolverTargets) {
    try {
      fn(resolver);
    } catch {
      // ignore
    }
  }
}

export function registerWeaponOverlayTarget(fn: (source: () => unknown) => void): () => void {
  weaponOverlayTargets.add(fn);
  if (currentWeaponOverlaySource) {
    fn(currentWeaponOverlaySource);
  }
  return () => {
    weaponOverlayTargets.delete(fn);
  };
}

export function setRegisteredWeaponOverlaySource(source: () => unknown): void {
  currentWeaponOverlaySource = source;
  for (const fn of weaponOverlayTargets) {
    try {
      fn(source);
    } catch {
      // ignore
    }
  }
}

export function setRuntimeAssetResolvers(
  nextSync: SyncModAssetResolver | null,
  nextAsync: AsyncModAssetResolver | null
): void {
  syncResolver = nextSync;
  asyncResolver = nextAsync;
  notifyRuntimeAssetContextChanged();
}

export function hasRuntimeAssetResolvers(): boolean {
  return Boolean(syncResolver || asyncResolver);
}

export function notifyRuntimeAssetContextChanged(): void {
  contextVersion++;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

/** Bumped whenever the active MOD's asset resolvers or imported files change. */
export function getRuntimeAssetContextVersion(): number {
  return contextVersion;
}

export function subscribeRuntimeAssetContext(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useRuntimeAssetVersion(): number {
  const [version, setVersion] = useState(contextVersion);
  useEffect(() => {
    setVersion(contextVersion);
    return subscribeRuntimeAssetContext(() => setVersion(contextVersion));
  }, []);
  return version;
}

export function isLocalModAssetPath(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (isMediaPackUri(trimmed)) return true;
  if (!trimmed || /^(https?:|blob:|data:|jyx3mod:|\/)/i.test(trimmed)) return false;
  const norm = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  return norm.startsWith('assets/');
}

export function resolveModAssetUrlSync(rawUrl: string): string {
  if (!rawUrl) return rawUrl;
  if (isMediaPackUri(rawUrl)) return resolveMediaPackUriSync(rawUrl);
  if (!isLocalModAssetPath(rawUrl) || !syncResolver) return rawUrl;
  return syncResolver(rawUrl);
}

export async function resolveModAssetUrlAsync(rawUrl: string): Promise<string> {
  if (!rawUrl) return rawUrl;
  if (isMediaPackUri(rawUrl)) return resolveMediaPackUriAsync(rawUrl);
  if (!isLocalModAssetPath(rawUrl) || !asyncResolver) return rawUrl;
  return asyncResolver(rawUrl);
}

export function useResolvedAssetUrl(rawUrl: string | undefined): string {
  return useResolvedAsset(rawUrl).url;
}

/**
 * Like `useResolvedAssetUrl`, plus `pending` while a local MOD asset (zip / folder / IndexedDB) is
 * still being turned into a loadable URL. Until then `url` is the raw `assets/...` path, which 404s —
 * callers that treat a load error as "missing" must wait for `pending` to clear.
 */
export function useResolvedAsset(rawUrl: string | undefined): { url: string; pending: boolean } {
  const [version, setVersion] = useState(contextVersion);
  const [asyncResolved, setAsyncResolved] = useState<{ raw: string; ver: number; url: string } | null>(
    null
  );

  useEffect(() => {
    const onChange = () => setVersion(contextVersion);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const input = (rawUrl ?? '').trim();
  const syncUrl = input ? resolveModAssetUrlSync(input) : '';

  useEffect(() => {
    if (!input || !isLocalModAssetPath(input)) return;
    if (syncUrl && !isLocalModAssetPath(syncUrl)) return;
    let alive = true;
    void resolveModAssetUrlAsync(input).then((resolved) => {
      // Record the answer even when it is the input unchanged, so `pending` settles.
      if (alive) setAsyncResolved({ raw: input, ver: version, url: resolved || input });
    });
    return () => {
      alive = false;
    };
  }, [input, syncUrl, version]);

  const appendRev = (url: string): string => {
    if (!url || !isLocalModAssetPath(input) || version <= 0) return url;
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    return `${url}${url.includes('?') ? '&' : '?'}rev=${version}`;
  };

  if (!input) return { url: '', pending: false };
  if (syncUrl && !isLocalModAssetPath(syncUrl)) return { url: appendRev(withBasePath(syncUrl)), pending: false };
  if (!isLocalModAssetPath(input)) return { url: appendRev(withBasePath(syncUrl || input)), pending: false };
  if (asyncResolved && asyncResolved.raw === input && asyncResolved.ver === version) {
    if (isMediaPackUri(asyncResolved.url)) return { url: '', pending: false };
    return { url: appendRev(withBasePath(asyncResolved.url)), pending: false };
  }
  const fallback = syncUrl || input;
  if (isMediaPackUri(fallback)) return { url: '', pending: true };
  return { url: appendRev(withBasePath(fallback)), pending: true };
}
