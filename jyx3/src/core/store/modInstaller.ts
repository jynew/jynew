import { t as tr } from '../i18n';
import { fetchWithRetry } from '../../platform/resilientFetch';
import { isProtectedModEnvelope, unpackProtectedModEnvelope } from '../mod/modProtection';
import { validateMod } from '../mod/validateMod';
import type { ModPackage } from '../schema/modSchema';
import type { ModCatalogEntry } from './modSourceSchema';
import {
  planGlbDependencies,
  planGltfDependencies,
  planModAssets,
  planSceneMetaDependencies,
  planVfxCatalogDependencies,
  planWeaponCatalogDependencies,
  urlDirectory,
  type PlannedModAsset,
} from './modAssetPlan';

/**
 * "Full" load mode: downloads a remote MOD (package JSON and every file it uses) into local
 * storage, then runs it from there. Updates use HTTP validators (ETag / Last-Modified), so files
 * that did not change are not downloaded again. A failed update keeps the previous copy.
 */

export interface InstalledModFile {
  path: string;
  url: string;
  sizeBytes: number;
  etag?: string;
  lastModified?: string;
}

export interface InstalledModRecord {
  /** `${sourceId}::${modId}` */
  installKey: string;
  sourceId: string;
  modId: string;
  name: string;
  version: string;
  catalogVersion?: string;
  packageUrl?: string;
  baseUrl: string;
  packageHash: string;
  packageEtag?: string;
  packageLastModified?: string;
  /** Package with every downloaded reference rewritten to its local `assets/...` path. */
  package: ModPackage;
  /** Catalog entry as last seen online, so the MOD stays listed while offline. */
  entry: ModCatalogEntry;
  generation: number;
  files: InstalledModFile[];
  /** Files the server reported missing (404/410); the MOD runs without them, as it would online. */
  missingFiles: string[];
  totalBytes: number;
  installedAt: string;
  checkedAt: string;
}

export interface ModInstallStorage {
  getRecord(installKey: string): Promise<InstalledModRecord | null>;
  putFile(installKey: string, generation: number, path: string, blob: Blob): Promise<void>;
  getFile(installKey: string, generation: number, path: string): Promise<Blob | null>;
  /** Saves the record, then drops files of every other generation. */
  commit(record: InstalledModRecord): Promise<void>;
  /** Drops one generation's files (used to clean up a failed download). */
  dropGeneration(installKey: string, generation: number): Promise<void>;
  touch(installKey: string, patch: Partial<InstalledModRecord>): Promise<void>;
}

export interface ModInstallProgress {
  phase: 'checking' | 'package' | 'assets' | 'saving';
  done: number;
  total: number;
  bytes: number;
  /** Total expected bytes when known from an offline manifest. */
  totalBytes?: number;
  /** Currently downloading or recently completed relative asset path. */
  currentFile?: string;
}

export interface InstallModOptions {
  sourceId: string;
  entry: ModCatalogEntry;
  /** URL of the catalog the entry came from; used as asset base when nothing better is known. */
  sourceUrl?: string;
  storage: ModInstallStorage;
  fetchFn?: typeof fetch;
  onProgress?: (p: ModInstallProgress) => void;
  concurrency?: number;
  now?: () => Date;
}

export type InstallModResult =
  | { status: 'installed' | 'updated' | 'up-to-date'; record: InstalledModRecord }
  /** Network unavailable: the existing local copy is used as is. */
  | { status: 'offline'; record: InstalledModRecord; error: string };

export class ModNotInstalledOfflineError extends Error {
  constructor(public readonly modName: string, public readonly causeMessage: string) {
    super(tr('【{name}】还没有下载到本地，请连接网络后再试', { name: modName }));
    this.name = 'ModNotInstalledOfflineError';
  }
}

export function installKeyFor(sourceId: string, modId: string): string {
  return `${sourceId}::${modId}`;
}

async function hashText(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv-${(h >>> 0).toString(16)}-${text.length}`;
}

function validatorHeaders(prev?: { etag?: string; lastModified?: string }): Record<string, string> {
  const h: Record<string, string> = {};
  if (prev?.etag) h['If-None-Match'] = prev.etag;
  if (prev?.lastModified) h['If-Modified-Since'] = prev.lastModified;
  return h;
}

function readValidators(resp: Response): { etag?: string; lastModified?: string } {
  return {
    etag: resp.headers.get('ETag') ?? undefined,
    lastModified: resp.headers.get('Last-Modified') ?? undefined,
  };
}

/** Absolute URL that MOD-relative asset paths of this entry resolve against. */
export function resolveEntryAssetBase(entry: ModCatalogEntry, sourceUrl?: string): string {
  const pageBase = typeof location !== 'undefined' ? location.href : 'http://localhost/';
  const abs = (u: string) => {
    try {
      return new URL(u, pageBase).href;
    } catch {
      return u;
    }
  };
  if (entry.assetBaseUrl?.trim()) {
    const b = abs(entry.assetBaseUrl.trim());
    return b.endsWith('/') ? b : `${b}/`;
  }
  if (entry.packageUrl) return urlDirectory(abs(entry.packageUrl));
  if (sourceUrl) return urlDirectory(abs(sourceUrl));
  return urlDirectory(pageBase);
}

async function loadPackageText(
  opts: InstallModOptions,
  fetchFn: typeof fetch,
  existing: InstalledModRecord | null
): Promise<
  | { kind: 'not-modified' }
  | { kind: 'text'; text: string; etag?: string; lastModified?: string }
> {
  const { entry } = opts;
  if (entry.inlinePackage) return { kind: 'text', text: JSON.stringify(entry.inlinePackage) };
  if (!entry.packageUrl) throw new Error(tr('MOD【{name}】缺少 packageUrl 或内嵌数据包', { name: entry.name }));
  // A previous download that is missing files must re-check them, so ask for the full package.
  const sameUrl = existing?.packageUrl === entry.packageUrl && existing.missingFiles.length === 0;
  const resp = await fetchFn(entry.packageUrl, {
    cache: 'no-cache',
    headers: sameUrl
      ? validatorHeaders({ etag: existing?.packageEtag, lastModified: existing?.packageLastModified })
      : {},
  });
  if (resp.status === 304 && sameUrl) return { kind: 'not-modified' };
  if (!resp.ok) throw new HttpError(resp.status);
  return { kind: 'text', text: await resp.text(), ...readValidators(resp) };
}

class HttpError extends Error {
  constructor(public readonly status: number) {
    super(`HTTP ${status}`);
  }
}

/** A thrown fetch (not an HTTP status) means the network is unavailable. */
function isNetworkFailure(err: unknown): boolean {
  return !(err instanceof HttpError) && !(err instanceof SyntaxError) && !(err instanceof InvalidPackageError);
}

class InvalidPackageError extends Error {}

export async function installOrUpdateMod(opts: InstallModOptions): Promise<InstallModResult> {
  const fetchFn: typeof fetch =
    opts.fetchFn ??
    ((input, init) => {
      const target =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      return fetchWithRetry(target, init, {
        retries: 3,
        timeoutMs: 45_000,
        baseDelayMs: 300,
      });
    });
  const now = opts.now ?? (() => new Date());
  const { storage, entry, sourceId } = opts;
  const installKey = installKeyFor(sourceId, entry.id);
  const existing = await storage.getRecord(installKey);
  opts.onProgress?.({ phase: 'checking', done: 0, total: 0, bytes: 0 });

  let pkgText: Awaited<ReturnType<typeof loadPackageText>>;
  try {
    pkgText = await loadPackageText(opts, fetchFn, existing);
  } catch (err) {
    const msg = (err as Error).message || String(err);
    if (existing && isNetworkFailure(err)) return { status: 'offline', record: existing, error: msg };
    if (!existing && isNetworkFailure(err)) throw new ModNotInstalledOfflineError(entry.name, msg);
    throw err;
  }

  if (pkgText.kind === 'not-modified' && existing) {
    await storage.touch(installKey, { checkedAt: now().toISOString(), entry, catalogVersion: entry.version });
    return { status: 'up-to-date', record: { ...existing, checkedAt: now().toISOString(), entry } };
  }
  if (pkgText.kind !== 'text') throw new Error('unreachable');

  const packageHash = await hashText(pkgText.text);
  const baseUrl = resolveEntryAssetBase(entry, opts.sourceUrl);
  if (
    existing &&
    existing.packageHash === packageHash &&
    existing.baseUrl === baseUrl &&
    existing.missingFiles.length === 0
  ) {
    const patch = {
      checkedAt: now().toISOString(),
      entry,
      catalogVersion: entry.version,
      packageEtag: pkgText.etag ?? existing.packageEtag,
      packageLastModified: pkgText.lastModified ?? existing.packageLastModified,
    };
    await storage.touch(installKey, patch);
    return { status: 'up-to-date', record: { ...existing, ...patch } };
  }

  let raw: ModPackage;
  try {
    const parsed = JSON.parse(pkgText.text) as unknown;
    if (isProtectedModEnvelope(parsed)) {
      const unpacked = unpackProtectedModEnvelope(parsed, { forEdit: false });
      if (!unpacked.ok) throw new InvalidPackageError(unpacked.error);
      raw = unpacked.mod;
    } else {
      raw = parsed as ModPackage;
    }
  } catch (err) {
    if (err instanceof InvalidPackageError) throw err;
    throw new InvalidPackageError(tr('MOD 包不是有效的 JSON: {message}', { message: (err as Error).message }));
  }
  const report = validateMod(raw);
  if (!report.valid) {
    throw new InvalidPackageError(
      tr('MOD 校验失败: {message}', { message: report.errors[0]?.message ?? tr('格式无效') })
    );
  }

  const plan = planModAssets(raw, baseUrl, entry.assetFiles ?? []);
  const generation = (existing?.generation ?? 0) + 1;
  const prevFiles = new Map((existing?.files ?? []).map((f) => [f.path, f]));
  const queue: PlannedModAsset[] = [...plan.assets];
  const seen = new Set(queue.map((a) => a.localPath));
  const optionalProbePaths = new Set<string>();
  for (const extraPath of ['assets/vfx/vfx-catalog.json', 'assets/weapons/weapon-catalog.json']) {
    if (!seen.has(extraPath)) {
      try {
        queue.push({ url: new URL(extraPath, baseUrl).href, localPath: extraPath });
        seen.add(extraPath);
        optionalProbePaths.add(extraPath);
      } catch {
        // ignore invalid baseUrl
      }
    }
  }
  const files: InstalledModFile[] = [];
  const missingFiles: string[] = [];
  let bytes = 0;
  let done = 0;
  const report_ = (phase: ModInstallProgress['phase'], currentFile?: string) =>
    opts.onProgress?.({ phase, done, total: queue.length, bytes, currentFile });
  report_('assets');

  const fetchOne = async (asset: PlannedModAsset): Promise<void> => {
    const prev = prevFiles.get(asset.localPath);
    const reuse = prev && prev.url === asset.url && existing ? prev : undefined;
    const resp = await fetchFn(asset.url, { headers: validatorHeaders(reuse) });
    let blob: Blob;
    let validators: { etag?: string; lastModified?: string } = {};
    if (resp.status === 304 && reuse && existing) {
      const old = await storage.getFile(installKey, existing.generation, asset.localPath);
      if (!old) {
        const fresh = await fetchFn(asset.url);
        if (!fresh.ok) throw new HttpError(fresh.status);
        blob = await fresh.blob();
        validators = readValidators(fresh);
      } else {
        blob = old;
        validators = { etag: reuse.etag, lastModified: reuse.lastModified };
      }
    } else if (resp.status === 404 || resp.status === 410) {
      if (
        !asset.optional &&
        !optionalProbePaths.has(asset.localPath) &&
        !/\.terrain-v1\.bin$/i.test(asset.localPath)
      ) {
        missingFiles.push(asset.localPath);
      }
      return;
    } else if (!resp.ok) {
      throw new HttpError(resp.status);
    } else {
      blob = await resp.blob();
      validators = readValidators(resp);
    }
    const enqueueDeps = (deps: PlannedModAsset[]) => {
      for (const dep of deps) {
        if (!seen.has(dep.localPath)) {
          seen.add(dep.localPath);
          queue.push(dep);
        }
      }
    };
    if (/\.gltf$/i.test(asset.localPath)) {
      enqueueDeps(planGltfDependencies(await blob.text(), asset.url, asset.localPath));
    } else if (/\.meta\.json$/i.test(asset.localPath)) {
      enqueueDeps(planSceneMetaDependencies(await blob.text(), asset.url, asset.localPath, baseUrl));
    } else if (/(?:^|\/)vfx-catalog\.json$/i.test(asset.localPath)) {
      enqueueDeps(planVfxCatalogDependencies(await blob.text(), asset.url, asset.localPath, baseUrl));
    } else if (/(?:^|\/)weapon-catalog\.json$/i.test(asset.localPath)) {
      enqueueDeps(planWeaponCatalogDependencies(await blob.text(), asset.url, asset.localPath, baseUrl));
    } else if (/\.glb$/i.test(asset.localPath)) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      enqueueDeps(planGlbDependencies(bytes, asset.url, asset.localPath));
    }
    await storage.putFile(installKey, generation, asset.localPath, blob);
    files.push({ path: asset.localPath, url: asset.url, sizeBytes: blob.size, ...validators });
    bytes += blob.size;
  };

  try {
    let next = 0;
    const workers = Array.from({ length: Math.max(1, opts.concurrency ?? 4) }, async () => {
      while (next < queue.length) {
        const asset = queue[next++];
        await fetchOne(asset);
        done++;
        report_('assets', asset.localPath);
      }
    });
    await Promise.all(workers);
  } catch (err) {
    await storage.dropGeneration(installKey, generation).catch(() => undefined);
    const msg = (err as Error).message || String(err);
    if (existing && isNetworkFailure(err)) return { status: 'offline', record: existing, error: msg };
    if (!existing && isNetworkFailure(err)) throw new ModNotInstalledOfflineError(entry.name, msg);
    throw err;
  }

  report_('saving');
  const stamp = now().toISOString();
  const record: InstalledModRecord = {
    installKey,
    sourceId,
    modId: raw.meta.id,
    name: raw.meta.name,
    version: raw.meta.version,
    catalogVersion: entry.version,
    packageUrl: entry.packageUrl,
    baseUrl,
    packageHash,
    packageEtag: pkgText.etag,
    packageLastModified: pkgText.lastModified,
    package: plan.localize(raw),
    entry,
    generation,
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
    missingFiles: missingFiles.sort(),
    totalBytes: bytes,
    installedAt: stamp,
    checkedAt: stamp,
  };
  await storage.commit(record);
  return { status: existing ? 'updated' : 'installed', record };
}

/** In-memory storage, for tests and runtimes without IndexedDB. */
export function createMemoryModInstallStorage(): ModInstallStorage & {
  records: Map<string, InstalledModRecord>;
  fileKeys(): string[];
} {
  const records = new Map<string, InstalledModRecord>();
  const blobs = new Map<string, Blob>();
  const k = (key: string, gen: number, path: string) => `${key}\n${gen}\n${path}`;
  return {
    records,
    fileKeys: () => [...blobs.keys()],
    getRecord: async (key) => records.get(key) ?? null,
    putFile: async (key, gen, path, blob) => {
      blobs.set(k(key, gen, path), blob);
    },
    getFile: async (key, gen, path) => blobs.get(k(key, gen, path)) ?? null,
    commit: async (record) => {
      records.set(record.installKey, record);
      for (const fk of [...blobs.keys()]) {
        const [key, gen] = fk.split('\n');
        if (key === record.installKey && Number(gen) !== record.generation) blobs.delete(fk);
      }
    },
    dropGeneration: async (key, gen) => {
      for (const fk of [...blobs.keys()]) {
        const [k2, g] = fk.split('\n');
        if (k2 === key && Number(g) === gen) blobs.delete(fk);
      }
    },
    touch: async (key, patch) => {
      const r = records.get(key);
      if (r) records.set(key, { ...r, ...patch });
    },
  };
}
