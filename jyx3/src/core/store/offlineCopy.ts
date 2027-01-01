import { t as tr } from '../i18n';
import { fetchWithRetry } from '../../platform/resilientFetch';
import { ModNotInstalledOfflineError, type ModInstallProgress } from './modInstaller';

/**
 * Web "full download" for files the website itself hosts: built-in MODs, and the page plus shared
 * engine assets that remote MODs run on. The build writes one manifest per built-in MOD
 * (`mods/<key>.assets.json`) and one for the shared files (`mods/core.assets.json`), see
 * `scripts/modBundleUtils.ts`. Files go into Cache Storage under their own URLs, where the
 * service worker (`public/jyx3-sw.js`) answers the game's requests from them in full load mode.
 *
 * - A file is stored once however many manifests list it, and kept while any copy lists it.
 * - An update downloads only files whose hash changed, into a staging cache first; the copy is
 *   switched over only after every file arrived, so a failed update leaves the old copy whole.
 * - The manifest is written last: a manifest in the cache means a complete copy.
 */

export const OFFLINE_COPY_CACHE = 'jyx3-mod-assets-v1';
export const OFFLINE_COPY_SCHEMA = 1;
export const CORE_OFFLINE_COPY_KEY = 'core';
/** Query flag that makes the service worker skip its cache (downloads and update checks). */
export const NETWORK_ONLY_PARAM = 'jyx3-net';
const HASH_HEADER = 'x-jyx3-hash';
const INSTALLED_AT_HEADER = 'x-jyx3-installed-at';
const DOWNLOAD_CONCURRENCY = 6;

export interface OfflineCopyManifest {
  schema: number;
  key: string;
  buildId: string;
  totalBytes: number;
  /** `[site-relative path, size in bytes, content hash]` */
  files: Array<[string, number, string]>;
  /** Optional device/locale filter key so changing filter criteria triggers backfill. */
  filterKey?: string;
}

export interface OfflineCopySummary {
  key: string;
  manifestUrl: string;
  buildId: string;
  fileCount: number;
  totalBytes: number;
  installedAt: string;
}

export interface OfflineCopyDeps {
  caches: CacheStorage;
  fetch: typeof fetch;
}

export type OfflineCopyResult =
  | { status: 'installed' | 'updated' | 'up-to-date'; summary: OfflineCopySummary }
  | { status: 'offline'; summary: OfflineCopySummary; error: string }
  /** The site has no manifest for it (a dev server, or an older build): keep streaming. */
  | { status: 'unavailable' }
  /** This browser cannot keep offline copies (no service worker, e.g. private browsing). */
  | { status: 'unsupported'; error: string };

export interface InstallOfflineCopyOptions {
  manifestUrl: string;
  /** Shown in progress and error messages. */
  name: string;
  deps: OfflineCopyDeps;
  onProgress?: (p: ModInstallProgress) => void;
  /** Optional filter to skip non-essential files (e.g. inactive locales or desktop editor chunks on mobile). */
  skipFile?: (relPath: string) => boolean;
  /** Optional key identifying the active `skipFile` policy (locale/device). */
  filterKey?: string;
  now?: () => Date;
}

/**
 * Ensures arbitrary site-hosted URLs (e.g. built-in `/assets/jyx2-3d/...` referenced by a remote
 * or locally imported MOD) are present in the offline asset cache so scene switches never stream.
 */
export async function ensureOfflineUrlsCached(
  urls: readonly string[],
  deps: OfflineCopyDeps
): Promise<void> {
  if (!urls.length) return;
  const cache = await deps.caches.open(OFFLINE_COPY_CACHE);
  const unique = [...new Set(urls.filter((u) => /^https?:\/\//i.test(u)))];
  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const url = unique[cursor++];
      try {
        if (await cache.match(url)) continue;
        const r = await fetchWithRetry(
          networkOnlyUrl(url),
          { cache: 'no-cache' },
          { retries: 2, timeoutMs: 30_000, baseDelayMs: 200, fetchImpl: deps.fetch }
        );
        if (r.ok) {
          await cache.put(url, r);
        }
      } catch {
        // best-effort prefetch
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, unique.length) }, worker));
}

export function networkOnlyUrl(url: string): string {
  const u = new URL(url);
  u.searchParams.set(NETWORK_ONLY_PARAM, '1');
  return u.href;
}

/** Manifest of a built-in MOD, next to its package: `mods/sample.json` → `mods/sample.assets.json`. */
export function offlineManifestUrlForPackage(packageUrl: string): string | null {
  const u = new URL(packageUrl);
  if (!/\.json$/i.test(u.pathname) || /\.assets\.json$/i.test(u.pathname)) return null;
  u.pathname = u.pathname.replace(/\.json$/i, '.assets.json');
  u.search = '';
  u.hash = '';
  return u.href;
}

export function coreOfflineManifestUrl(siteBaseUrl: string): string {
  return new URL(`mods/${CORE_OFFLINE_COPY_KEY}.assets.json`, siteBaseUrl).href;
}

/** Manifests sit in `<site>/mods/`; their paths are relative to `<site>/`. */
function siteBaseOf(manifestUrl: string): string {
  return new URL('../', manifestUrl).href;
}

function stagingCacheName(manifestUrl: string): string {
  return `${OFFLINE_COPY_CACHE}-staging:${new URL(manifestUrl).pathname}`;
}

export function parseOfflineManifest(raw: unknown): OfflineCopyManifest {
  const m = raw as Partial<OfflineCopyManifest> | null;
  const ok =
    !!m &&
    m.schema === OFFLINE_COPY_SCHEMA &&
    typeof m.key === 'string' &&
    typeof m.buildId === 'string' &&
    Array.isArray(m.files) &&
    m.files.every(
      (f) =>
        Array.isArray(f) &&
        typeof f[0] === 'string' &&
        f[0].length > 0 &&
        !f[0].startsWith('/') &&
        !f[0].split('/').includes('..') &&
        typeof f[1] === 'number' &&
        typeof f[2] === 'string'
    );
  if (!ok) throw new Error(tr('MOD 资源清单格式无效'));
  return {
    schema: m.schema!,
    key: m.key!,
    buildId: m.buildId!,
    totalBytes: m.files!.reduce((n, f) => n + f[1], 0),
    files: m.files!,
    ...(typeof m.filterKey === 'string' ? { filterKey: m.filterKey } : {}),
  };
}

function fileUrl(siteBase: string, rel: string): string {
  return new URL(rel, siteBase).href;
}

function summarize(manifestUrl: string, m: OfflineCopyManifest, installedAt: string): OfflineCopySummary {
  return {
    key: m.key,
    manifestUrl,
    buildId: m.buildId,
    fileCount: m.files.length,
    totalBytes: m.totalBytes,
    installedAt,
  };
}

async function readCommitted(
  cache: Cache,
  manifestUrl: string
): Promise<{ manifest: OfflineCopyManifest; installedAt: string } | null> {
  const res = await cache.match(manifestUrl);
  if (!res) return null;
  try {
    return {
      manifest: parseOfflineManifest(await res.json()),
      installedAt: res.headers.get(INSTALLED_AT_HEADER) ?? '',
    };
  } catch {
    return null;
  }
}

async function committedManifestUrls(cache: Cache): Promise<string[]> {
  const keys = await cache.keys();
  return keys.map((r) => r.url).filter((u) => /\.assets\.json$/i.test(new URL(u).pathname));
}

/** URLs every other complete copy still needs. */
async function urlsKeptByOthers(cache: Cache, exceptManifestUrl: string): Promise<Set<string>> {
  const keep = new Set<string>();
  for (const url of await committedManifestUrls(cache)) {
    if (url === exceptManifestUrl) continue;
    const other = await readCommitted(cache, url);
    if (!other) continue;
    const base = siteBaseOf(url);
    for (const [rel] of other.manifest.files) keep.add(fileUrl(base, rel));
  }
  return keep;
}

async function hasFile(cache: Cache, url: string, hash: string): Promise<boolean> {
  const res = await cache.match(url);
  return !!res && res.headers.get(HASH_HEADER) === hash;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Downloads or updates a complete copy. Offline with a copy already present, the copy is used as
 * it is; offline without one, throws `ModNotInstalledOfflineError`.
 */
export async function installOfflineCopy(opts: InstallOfflineCopyOptions): Promise<OfflineCopyResult> {
  const { manifestUrl, name, deps, onProgress, skipFile } = opts;
  const now = opts.now ?? (() => new Date());
  const cache = await deps.caches.open(OFFLINE_COPY_CACHE);
  const prev = await readCommitted(cache, manifestUrl);
  onProgress?.({ phase: 'checking', done: 0, total: 0, bytes: 0 });

  const keepOld = (error: string): OfflineCopyResult => ({
    status: 'offline',
    summary: summarize(manifestUrl, prev!.manifest, prev!.installedAt),
    error,
  });

  let res: Response;
  try {
    res = await fetchWithRetry(
      networkOnlyUrl(manifestUrl),
      { cache: 'no-store' },
      { retries: 2, timeoutMs: 20_000, baseDelayMs: 200, fetchImpl: deps.fetch }
    );
  } catch (err) {
    if (prev) return keepOld(errorText(err));
    throw new ModNotInstalledOfflineError(name, errorText(err));
  }
  if (res.status === 404) {
    // The site stopped publishing this copy; a copy already here still runs.
    return prev
      ? { status: 'up-to-date', summary: summarize(manifestUrl, prev.manifest, prev.installedAt) }
      : { status: 'unavailable' };
  }
  if (!res.ok) {
    const error = tr('下载 MOD 资源清单失败: HTTP {status}', { status: res.status });
    if (prev) return keepOld(error);
    throw new Error(error);
  }
  const nextRaw = parseOfflineManifest(await res.json());
  const filteredFiles = skipFile ? nextRaw.files.filter(([rel]) => !skipFile(rel)) : nextRaw.files;
  const next: OfflineCopyManifest =
    filteredFiles.length === nextRaw.files.length
      ? nextRaw
      : {
          ...nextRaw,
          files: filteredFiles,
          totalBytes: filteredFiles.reduce((n, f) => n + f[1], 0),
        };
  const siteBase = siteBaseOf(manifestUrl);

  const filterKey = opts.filterKey;
  if (prev && prev.manifest.buildId === next.buildId && (!filterKey || prev.manifest.filterKey === filterKey)) {
    return { status: 'up-to-date', summary: summarize(manifestUrl, prev.manifest, prev.installedAt) };
  }

  const stagingName = stagingCacheName(manifestUrl);
  const staging = await deps.caches.open(stagingName);
  const todo: Array<[string, number, string]> = [];
  const staged: string[] = [];
  for (const file of next.files) {
    const url = fileUrl(siteBase, file[0]);
    if (await hasFile(cache, url, file[2])) continue;
    // Left over from an interrupted attempt: no need to download it again.
    if (await hasFile(staging, url, file[2])) staged.push(url);
    else todo.push(file);
  }

  const total = todo.length;
  const totalBytes = todo.reduce((sum, f) => sum + f[1], 0);
  let done = 0;
  let bytes = 0;
  onProgress?.({ phase: 'assets', done, total, bytes, totalBytes });
  let cursor = 0;
  let failure: Error | null = null;
  const worker = async () => {
    while (!failure && cursor < todo.length) {
      const [rel, , hash] = todo[cursor++];
      const url = fileUrl(siteBase, rel);
      try {
        const r = await fetchWithRetry(
          networkOnlyUrl(url),
          { cache: 'no-cache' },
          { retries: 3, timeoutMs: 45_000, baseDelayMs: 250, fetchImpl: deps.fetch }
        );
        if (!r.ok) throw new Error(tr('下载 {path} 失败: HTTP {status}', { path: rel, status: r.status }));
        const blob = await r.blob();
        const headers = new Headers({ [HASH_HEADER]: hash, 'content-length': String(blob.size) });
        const type = r.headers.get('content-type');
        if (type) headers.set('content-type', type);
        await staging.put(url, new Response(blob, { status: 200, headers }));
        staged.push(url);
        done += 1;
        bytes += blob.size;
        onProgress?.({ phase: 'assets', done, total, bytes, totalBytes, currentFile: rel });
      } catch (err) {
        failure ??= err instanceof Error ? err : new Error(String(err));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, todo.length) }, worker));
  if (failure) {
    // Staged files stay for the next attempt; the old copy is untouched.
    // On a first-time install (`!prev`), flush already-downloaded files into the main cache
    // WITHOUT writing `manifestUrl`, so the service worker can serve everything that arrived
    // and the next install attempt resumes only the remaining files instead of losing all progress.
    if (!prev && staged.length > 0) {
      for (const url of staged) {
        const r = await staging.match(url);
        if (r) await cache.put(url, r);
      }
      await deps.caches.delete(stagingName);
    }
    const error = errorText(failure);
    if (prev) return keepOld(error);
    throw failure;
  }

  onProgress?.({ phase: 'saving', done, total, bytes, totalBytes });
  for (const url of staged) {
    const r = await staging.match(url);
    if (r) await cache.put(url, r);
  }
  const installedAt = now().toISOString();
  const committedManifest = filterKey ? { ...next, filterKey } : next;
  await cache.put(
    manifestUrl,
    new Response(JSON.stringify(committedManifest), {
      headers: { 'content-type': 'application/json', [INSTALLED_AT_HEADER]: installedAt },
    })
  );
  await deps.caches.delete(stagingName);

  if (prev) {
    const nextUrls = new Set(next.files.map(([rel]) => fileUrl(siteBase, rel)));
    const kept = await urlsKeptByOthers(cache, manifestUrl);
    for (const [rel] of prev.manifest.files) {
      const url = fileUrl(siteBase, rel);
      if (!nextUrls.has(url) && !kept.has(url)) await cache.delete(url);
    }
  }
  return { status: prev ? 'updated' : 'installed', summary: summarize(manifestUrl, next, installedAt) };
}

/** Complete copies, and the space they take together (a file shared by several counts once). */
export async function readOfflineCopies(
  deps: Pick<OfflineCopyDeps, 'caches'>
): Promise<{ copies: OfflineCopySummary[]; storedBytes: number }> {
  if (!(await deps.caches.has(OFFLINE_COPY_CACHE))) return { copies: [], storedBytes: 0 };
  const cache = await deps.caches.open(OFFLINE_COPY_CACHE);
  const copies: OfflineCopySummary[] = [];
  const sizes = new Map<string, number>();
  for (const url of await committedManifestUrls(cache)) {
    const c = await readCommitted(cache, url);
    if (!c) continue;
    copies.push(summarize(url, c.manifest, c.installedAt));
    const base = siteBaseOf(url);
    for (const [rel, size] of c.manifest.files) sizes.set(fileUrl(base, rel), size);
  }
  let storedBytes = 0;
  for (const n of sizes.values()) storedBytes += n;
  return { copies, storedBytes };
}

export async function listOfflineCopies(deps: Pick<OfflineCopyDeps, 'caches'>): Promise<OfflineCopySummary[]> {
  return (await readOfflineCopies(deps)).copies;
}

/** Deletes a copy, keeping the files other copies still list. */
export async function deleteOfflineCopy(
  deps: Pick<OfflineCopyDeps, 'caches'>,
  manifestUrl: string
): Promise<void> {
  if (!(await deps.caches.has(OFFLINE_COPY_CACHE))) return;
  const cache = await deps.caches.open(OFFLINE_COPY_CACHE);
  const c = await readCommitted(cache, manifestUrl);
  await cache.delete(manifestUrl);
  await deps.caches.delete(stagingCacheName(manifestUrl));
  if (!c) return;
  const kept = await urlsKeptByOthers(cache, manifestUrl);
  const base = siteBaseOf(manifestUrl);
  for (const [rel] of c.manifest.files) {
    const url = fileUrl(base, rel);
    if (!kept.has(url)) await cache.delete(url);
  }
}
