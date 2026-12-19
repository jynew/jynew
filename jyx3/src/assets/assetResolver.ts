import { useEffect, useState } from 'react';
import { withBasePath } from '../platform/basePath';

export type SyncModAssetResolver = (rawUrl: string) => string;
export type AsyncModAssetResolver = (rawUrl: string) => Promise<string>;

let syncResolver: SyncModAssetResolver | null = null;
let asyncResolver: AsyncModAssetResolver | null = null;
let contextVersion = 0;
const listeners = new Set<() => void>();

export function setRuntimeAssetResolvers(
  nextSync: SyncModAssetResolver | null,
  nextAsync: AsyncModAssetResolver | null
): void {
  syncResolver = nextSync;
  asyncResolver = nextAsync;
  notifyRuntimeAssetContextChanged();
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

/** Bumped whenever the active MOD's asset resolvers change. */
export function getRuntimeAssetContextVersion(): number {
  return contextVersion;
}

export function isLocalModAssetPath(raw: string | undefined | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || /^(https?:|blob:|data:|jyx3mod:|\/)/i.test(trimmed)) return false;
  const norm = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  return norm.startsWith('assets/');
}

export function resolveModAssetUrlSync(rawUrl: string): string {
  if (!rawUrl || !isLocalModAssetPath(rawUrl) || !syncResolver) return rawUrl;
  return syncResolver(rawUrl);
}

export async function resolveModAssetUrlAsync(rawUrl: string): Promise<string> {
  if (!rawUrl || !isLocalModAssetPath(rawUrl) || !asyncResolver) return rawUrl;
  return asyncResolver(rawUrl);
}

export function useResolvedAssetUrl(rawUrl: string | undefined): string {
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
      if (alive && resolved && resolved !== input) {
        setAsyncResolved({ raw: input, ver: version, url: resolved });
      }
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

  if (!input) return '';
  if (syncUrl && !isLocalModAssetPath(syncUrl)) return appendRev(withBasePath(syncUrl));
  if (asyncResolved && asyncResolved.raw === input && asyncResolved.ver === version) {
    return appendRev(withBasePath(asyncResolved.url));
  }
  return appendRev(withBasePath(syncUrl || input));
}
