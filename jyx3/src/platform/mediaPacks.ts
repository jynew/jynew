/**
 * Cross-platform optional MOD media pack storage & `pack://<packId>/<relPath>` URI resolver.
 *
 * - Desktop (Tauri): packs live permanently under `<app_data_dir>/mod-media-packs/<modId>/<packId>/`
 *   and stream directly via `jyx3mod://localhost/pack~<modId>~<packId>/<relPath>` with zero RAM bloat.
 * - Web (Browser): packs live in IndexedDB (`jyx3_media_packs_v1`) with LRU `URL.createObjectURL`
 *   resolution and support importing `.zip` archives (via zero-dep `readZipArchive`) or folders.
 */

import { invoke } from '@tauri-apps/api/core';
import { openLazyZipBlob, readZipArchive, type LazyZipArchive } from '../core/editor/zipArchive';
import type { ModMediaPackDecl } from '../core/schema/modSchema';
import {
  invalidateRegisteredAssetCaches,
  notifyRuntimeAssetContextChanged,
} from '../assets/assetResolver';
import { isTauriRuntime } from './storage';
import { t as tr } from '../core/i18n';

export interface ModMediaPackInfo {
  packId: string;
  label?: string;
  fileCount: number;
  totalBytes: number;
  importedAt: string;
  source?: 'imported' | 'auto';
  archivePath?: string;
}

export interface ModMediaPackImportResult {
  ok: boolean;
  cancelled?: boolean;
  info?: ModMediaPackInfo;
  error?: string;
}

const PACK_URI_RE = /^pack:\/\/([^/]+)\/(.+)$/i;

export function isMediaPackUri(raw: string | undefined | null): boolean {
  if (!raw) return false;
  return PACK_URI_RE.test(raw.trim());
}

export function buildMediaPackUri(packId: string, relPath: string): string {
  const cleanPack = packId.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanRel = relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  return `pack://${cleanPack}/${cleanRel}`;
}

export function parseMediaPackUri(raw: string): { packId: string; relPath: string } | null {
  const m = PACK_URI_RE.exec(raw.trim());
  if (!m) return null;
  const packId = m[1].trim();
  const relPath = m[2].replace(/\\/g, '/').replace(/^\/+/, '');
  if (!packId || !relPath || relPath.split('/').some((s) => !s || s === '.' || s === '..')) {
    return null;
  }
  return { packId, relPath };
}

function sanitizeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
}

function getTauriModOrigin(): string {
  if (typeof navigator !== 'undefined' && /windows|android/i.test(navigator.userAgent)) {
    return 'http://jyx3mod.localhost';
  }
  return 'jyx3mod://localhost';
}

function buildDesktopPackUrl(modId: string, packId: string, relPath: string): string {
  const safeMod = sanitizeId(modId);
  const safePack = sanitizeId(packId);
  const encodedRel = relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${getTauriModOrigin()}/pack~${safeMod}~${safePack}/${encodedRel}`;
}

function guessMediaMime(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.bmp')) return 'image/bmp';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  return 'application/octet-stream';
}

function isSupportedMediaFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return /\.(jpe?g|png|webp|gif|bmp|svg|mp3|wav|ogg|m4a|flac|mp4|webm)$/.test(lower);
}

// ============================================================================
// Active Mod Context & Web IndexedDB Backend
// ============================================================================

let activeMediaPackModId = 'default';

export function setActiveMediaPackModId(modId: string): void {
  const next = sanitizeId(modId || 'default');
  if (next !== activeMediaPackModId) {
    activeMediaPackModId = next;
    revokeAllPackBlobUrls();
  }
}

export function getActiveMediaPackModId(): string {
  return activeMediaPackModId;
}

const PACK_DB_NAME = 'jyx3_media_packs_v1';
const PACK_DB_VERSION = 1;
const STORE_PACKS = 'packs';
const STORE_FILES = 'files';

interface StoredPackRecord extends ModMediaPackInfo {
  key: string; // `${modId}::${packId}`
  modId: string;
}

interface StoredPackFileRecord {
  key: string; // `${modId}::${packId}::${relPath}`
  packKey: string; // `${modId}::${packId}`
  relPath: string;
  mimeType: string;
  data: ArrayBuffer;
}

let packDbPromise: Promise<IDBDatabase | null> | null = null;
const memoryPacksFallback = new Map<string, StoredPackRecord>();
const memoryFilesFallback = new Map<string, StoredPackFileRecord>();
interface AutoMountedWebPack {
  info: ModMediaPackInfo;
  archive: LazyZipArchive;
  /** Maps normalized relative path (single common root unwrapped) -> raw ZIP entry name. */
  entries: Map<string, string>;
}

const blobUrlCache = new Map<string, string>();
const autoMountedWebPacks = new Map<string, Map<string, AutoMountedWebPack>>();
const MAX_BLOB_URL_CACHE = 96;

function revokeAllPackBlobUrls(): void {
  for (const url of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  blobUrlCache.clear();
}

function cacheBlobUrl(key: string, blob: Blob): string {
  const existing = blobUrlCache.get(key);
  if (existing) return existing;
  if (blobUrlCache.size >= MAX_BLOB_URL_CACHE) {
    const oldest = blobUrlCache.keys().next().value;
    if (oldest) {
      const u = blobUrlCache.get(oldest);
      if (u) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
      blobUrlCache.delete(oldest);
    }
  }
  const url = URL.createObjectURL(blob);
  blobUrlCache.set(key, url);
  return url;
}

function hasIdb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openPackDb(): Promise<IDBDatabase | null> {
  if (!hasIdb()) return Promise.resolve(null);
  if (packDbPromise) return packDbPromise;
  packDbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(PACK_DB_NAME, PACK_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          const store = db.createObjectStore(STORE_FILES, { keyPath: 'key' });
          store.createIndex('byPack', 'packKey', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return packDbPromise;
}

async function idbListPacks(modId: string): Promise<ModMediaPackInfo[]> {
  const safeMod = sanitizeId(modId);
  const db = await openPackDb();
  if (!db) {
    return Array.from(memoryPacksFallback.values())
      .filter((r) => r.modId === safeMod)
      .map(({ packId, label, fileCount, totalBytes, importedAt }) => ({
        packId,
        label,
        fileCount,
        totalBytes,
        importedAt,
      }))
      .sort((a, b) => a.packId.localeCompare(b.packId));
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).getAll();
      req.onsuccess = () => {
        const all = (req.result as StoredPackRecord[]) ?? [];
        resolve(
          all
            .filter((r) => r.modId === safeMod)
            .map(({ packId, label, fileCount, totalBytes, importedAt }) => ({
              packId,
              label,
              fileCount,
              totalBytes,
              importedAt,
            }))
            .sort((a, b) => a.packId.localeCompare(b.packId))
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbListPackFiles(modId: string, packId: string): Promise<string[]> {
  const packKey = `${sanitizeId(modId)}::${sanitizeId(packId)}`;
  const db = await openPackDb();
  if (!db) {
    return Array.from(memoryFilesFallback.values())
      .filter((f) => f.packKey === packKey)
      .map((f) => f.relPath)
      .sort();
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const idx = tx.objectStore(STORE_FILES).index('byPack');
      const req = idx.getAll(IDBKeyRange.only(packKey));
      req.onsuccess = () => {
        const rows = (req.result as StoredPackFileRecord[]) ?? [];
        resolve(rows.map((r) => r.relPath).sort());
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbGetPackFile(
  modId: string,
  packId: string,
  relPath: string
): Promise<StoredPackFileRecord | undefined> {
  const key = `${sanitizeId(modId)}::${sanitizeId(packId)}::${relPath}`;
  const db = await openPackDb();
  if (!db) return memoryFilesFallback.get(key);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).get(key);
      req.onsuccess = () => resolve(req.result as StoredPackFileRecord | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbRemovePack(modId: string, packId: string): Promise<boolean> {
  const packKey = `${sanitizeId(modId)}::${sanitizeId(packId)}`;
  revokeAllPackBlobUrls();
  const db = await openPackDb();
  if (!db) {
    const existed = memoryPacksFallback.delete(packKey);
    for (const [k, v] of memoryFilesFallback.entries()) {
      if (v.packKey === packKey) memoryFilesFallback.delete(k);
    }
    return existed;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_PACKS, STORE_FILES], 'readwrite');
      tx.objectStore(STORE_PACKS).delete(packKey);
      const idx = tx.objectStore(STORE_FILES).index('byPack');
      const curReq = idx.openKeyCursor(IDBKeyRange.only(packKey));
      curReq.onsuccess = () => {
        const cursor = curReq.result;
        if (cursor) {
          tx.objectStore(STORE_FILES).delete(cursor.primaryKey);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function stripCommonSingleRoot(entries: Array<{ relPath: string; bytes: Uint8Array }>): Array<{ relPath: string; bytes: Uint8Array }> {
  if (entries.length === 0) return entries;
  let cur = entries;
  for (let pass = 0; pass < 3; pass++) {
    const firstSegs = new Set<string>();
    let allNested = true;
    for (const e of cur) {
      const slash = e.relPath.indexOf('/');
      if (slash < 0) {
        allNested = false;
        break;
      }
      firstSegs.add(e.relPath.slice(0, slash));
    }
    if (allNested && firstSegs.size === 1) {
      const prefixLen = Array.from(firstSegs)[0].length + 1;
      cur = cur.map((e) => ({ relPath: e.relPath.slice(prefixLen), bytes: e.bytes }));
    } else {
      break;
    }
  }
  return cur;
}

export async function storeMediaPackEntriesInWebDb(
  modId: string,
  packId: string,
  rawEntries: Array<{ relPath: string; bytes: Uint8Array }>,
  label?: string
): Promise<ModMediaPackImportResult> {
  const safeMod = sanitizeId(modId);
  const safePack = sanitizeId(packId);
  const packKey = `${safeMod}::${safePack}`;

  const filtered = stripCommonSingleRoot(
    rawEntries
      .map((e) => ({
        relPath: e.relPath.replace(/\\/g, '/').replace(/^\/+/, ''),
        bytes: e.bytes,
      }))
      .filter((e) => {
        const parts = e.relPath.split('/');
        if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.') || p === '__MACOSX')) {
          return false;
        }
        return isSupportedMediaFileName(parts[parts.length - 1]);
      })
  );

  if (filtered.length === 0) {
    return {
      ok: false,
      error: tr('所选目录或压缩包内未找到可用的图片/音频文件（支持 .jpg/.png/.webp/.mp3/.wav/.ogg）'),
    };
  }

  await idbRemovePack(safeMod, safePack);

  let totalBytes = 0;
  for (const f of filtered) totalBytes += f.bytes.byteLength;
  const info: ModMediaPackInfo = {
    packId: safePack,
    label,
    fileCount: filtered.length,
    totalBytes,
    importedAt: new Date().toISOString(),
  };

  const db = await openPackDb();
  if (!db) {
    setActiveMediaPackModId(safeMod);
    memoryPacksFallback.set(packKey, { ...info, key: packKey, modId: safeMod });
    for (const f of filtered) {
      const copy = new Uint8Array(f.bytes.byteLength);
      copy.set(f.bytes);
      const key = `${packKey}::${f.relPath}`;
      memoryFilesFallback.set(key, {
        key,
        packKey,
        relPath: f.relPath,
        mimeType: guessMediaMime(f.relPath),
        data: copy.buffer,
      });
    }
    invalidateRegisteredAssetCaches();
    notifyRuntimeAssetContextChanged();
    return { ok: true, info };
  }

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PACKS, STORE_FILES], 'readwrite');
    tx.objectStore(STORE_PACKS).put({ ...info, key: packKey, modId: safeMod });
    const filesStore = tx.objectStore(STORE_FILES);
    for (const f of filtered) {
      const copy = new Uint8Array(f.bytes.byteLength);
      copy.set(f.bytes);
      filesStore.put({
        key: `${packKey}::${f.relPath}`,
        packKey,
        relPath: f.relPath,
        mimeType: guessMediaMime(f.relPath),
        data: copy.buffer,
      } satisfies StoredPackFileRecord);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IDB write failed'));
  });

  setActiveMediaPackModId(safeMod);
  invalidateRegisteredAssetCaches();
  notifyRuntimeAssetContextChanged();
  return { ok: true, info };
}

function pickWebFiles(mode: 'zip' | 'folder'): Promise<File[] | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    if (mode === 'folder') {
      input.multiple = true;
      (input as HTMLInputElement & { webkitdirectory?: boolean }).webkitdirectory = true;
    } else {
      input.accept = '.zip,application/zip';
    }
    let settled = false;
    const finish = (files: File[] | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.onchange = () => {
      const list = Array.from(input.files ?? []);
      finish(list.length > 0 ? list : null);
    };
    input.oncancel = () => finish(null);
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    input.click();
  });
}

// ============================================================================
// Public Cross-Platform API (Called by `tsModRuntime` / `assetResolver`)
// ============================================================================

export function resolveMediaPackUriSync(rawUri: string, modId = activeMediaPackModId): string {
  const parsed = parseMediaPackUri(rawUri);
  if (!parsed) return rawUri;
  if (isTauriRuntime()) {
    return buildDesktopPackUrl(modId, parsed.packId, parsed.relPath);
  }
  const cacheKey = `${sanitizeId(modId)}::${sanitizeId(parsed.packId)}::${parsed.relPath}`;
  return blobUrlCache.get(cacheKey) ?? rawUri;
}

function stripCommonSingleRootPaths(rawPaths: string[]): Map<string, string> {
  const items = rawPaths.map((orig) => ({ rel: orig, orig }));
  let cur = items;
  for (let pass = 0; pass < 3; pass++) {
    const firstSegs = new Set<string>();
    let allNested = true;
    for (const e of cur) {
      const slash = e.rel.indexOf('/');
      if (slash < 0) {
        allNested = false;
        break;
      }
      firstSegs.add(e.rel.slice(0, slash));
    }
    if (allNested && firstSegs.size === 1) {
      const prefixLen = Array.from(firstSegs)[0].length + 1;
      cur = cur.map((e) => ({ rel: e.rel.slice(prefixLen), orig: e.orig }));
    } else {
      break;
    }
  }
  const out = new Map<string, string>();
  for (const e of cur) out.set(e.rel, e.orig);
  return out;
}

function mergeWebPackInfos(modId: string, imported: ModMediaPackInfo[]): ModMediaPackInfo[] {
  const safeMod = sanitizeId(modId);
  const byId = new Map<string, ModMediaPackInfo>();
  const autoMap = autoMountedWebPacks.get(safeMod);
  if (autoMap) {
    for (const [k, pack] of autoMap.entries()) {
      byId.set(k, pack.info);
    }
  }
  for (const info of imported) {
    byId.set(info.packId, { ...info, source: 'imported' });
  }
  return Array.from(byId.values()).sort((a, b) => a.packId.localeCompare(b.packId));
}

export interface SyncAutoMediaPacksOptions {
  searchDirs?: string[];
  dirHandles?: FileSystemDirectoryHandle[];
  decls?: ModMediaPackDecl[];
}

export async function syncAutoMediaPacksForMod(
  modId: string,
  opts: SyncAutoMediaPacksOptions = {}
): Promise<ModMediaPackInfo[]> {
  const safeMod = sanitizeId(modId);
  setActiveMediaPackModId(safeMod);
  const searchDirs = (opts.searchDirs ?? []).filter((d) => d && d.trim().length > 0);
  const decls = opts.decls ?? [];

  if (isTauriRuntime()) {
    const merged = await invoke<ModMediaPackInfo[]>('media_pack_sync_auto_mounts', {
      modId: safeMod,
      searchDirs,
      decls: decls.length > 0 ? decls : null,
    });
    invalidateRegisteredAssetCaches();
    notifyRuntimeAssetContextChanged();
    return merged;
  }

  // Web / Mobile browser directory-handle lazy ZIP auto-mount
  autoMountedWebPacks.delete(safeMod);
  revokeAllPackBlobUrls();
  const dirHandles = opts.dirHandles ?? [];
  if (dirHandles.length > 0) {
    const discovered = new Map<string, AutoMountedWebPack>();
    const mountFromFile = async (packId: string, file: File, label?: string) => {
      const safePack = sanitizeId(packId);
      if (discovered.has(safePack)) return;
      try {
        const archive = await openLazyZipBlob(file);
        const mediaRawNames = archive.listEntries().filter((name) => {
          const parts = name.split('/').filter(Boolean);
          if (parts.length === 0) return false;
          if (parts.some((p) => p === '.' || p === '..' || p.startsWith('.') || p === '__MACOSX')) {
            return false;
          }
          return isSupportedMediaFileName(parts[parts.length - 1]);
        });
        if (mediaRawNames.length === 0) return;
        const entries = stripCommonSingleRootPaths(mediaRawNames);
        let totalBytes = 0;
        for (const orig of entries.values()) {
          totalBytes += archive.getEntryMeta(orig)?.uncompressedSize ?? 0;
        }
        discovered.set(safePack, {
          info: {
            packId: safePack,
            label,
            fileCount: entries.size,
            totalBytes,
            importedAt: '',
            source: 'auto',
            archivePath: file.name,
          },
          archive,
          entries,
        });
      } catch {
        // Ignore corrupt/unreadable ZIP archives without blocking MOD launch.
      }
    };

    for (const handle of dirHandles) {
      // 1. Explicit manifest declarations
      for (const decl of decls) {
        const candidates = decl.filenames?.length ? decl.filenames : [`${decl.id}.zip`];
        for (const fname of candidates) {
          try {
            const fh = await handle.getFileHandle(fname);
            await mountFromFile(decl.id, await fh.getFile(), decl.label);
            break;
          } catch {
            // file absent in this dir
          }
        }
      }
      // 2. Generic `media_pack*.zip` auto-discovery
      try {
        const iter = (
          handle as FileSystemDirectoryHandle & {
            values?: () => AsyncIterable<FileSystemHandle>;
          }
        ).values?.();
        if (iter) {
          for await (const ent of iter) {
            if (ent.kind !== 'file') continue;
            const lower = ent.name.toLowerCase();
            if (!lower.startsWith('media_pack') || !lower.endsWith('.zip')) continue;
            const stem = ent.name.slice(0, -4);
            const declLabel = decls.find((d) => sanitizeId(d.id) === sanitizeId(stem))?.label;
            const file = await (ent as FileSystemFileHandle).getFile();
            await mountFromFile(stem, file, declLabel);
          }
        }
      } catch {
        // Ignore directory iteration errors
      }
    }
    if (discovered.size > 0) {
      autoMountedWebPacks.set(safeMod, discovered);
    }
  }
  invalidateRegisteredAssetCaches();
  notifyRuntimeAssetContextChanged();
  const imported = await idbListPacks(safeMod);
  return mergeWebPackInfos(safeMod, imported);
}

export async function resolveMediaPackUriAsync(
  rawUri: string,
  modId = activeMediaPackModId
): Promise<string> {
  const parsed = parseMediaPackUri(rawUri);
  if (!parsed) return rawUri;
  if (isTauriRuntime()) {
    return buildDesktopPackUrl(modId, parsed.packId, parsed.relPath);
  }
  const safeMod = sanitizeId(modId);
  const safePack = sanitizeId(parsed.packId);
  const cacheKey = `${safeMod}::${safePack}::${parsed.relPath}`;
  const cached = blobUrlCache.get(cacheKey);
  if (cached) return cached;
  const rec = await idbGetPackFile(modId, parsed.packId, parsed.relPath);
  if (rec) {
    return cacheBlobUrl(cacheKey, new Blob([rec.data], { type: rec.mimeType }));
  }
  const autoPack = autoMountedWebPacks.get(safeMod)?.get(safePack);
  const rawEntryName = autoPack?.entries.get(parsed.relPath);
  if (autoPack && rawEntryName) {
    const bytes = await autoPack.archive.readEntry(rawEntryName);
    if (bytes) {
      return cacheBlobUrl(
        cacheKey,
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: guessMediaMime(parsed.relPath) })
      );
    }
  }
  return rawUri;
}

export async function listModMediaPacks(modId: string): Promise<ModMediaPackInfo[]> {
  if (isTauriRuntime()) {
    return invoke<ModMediaPackInfo[]>('media_pack_list', { modId });
  }
  const imported = await idbListPacks(modId);
  return mergeWebPackInfos(modId, imported);
}

export async function hasModMediaPack(modId: string, packId: string): Promise<boolean> {
  const packs = await listModMediaPacks(modId);
  const safe = sanitizeId(packId);
  return packs.some((p) => p.packId === safe && p.fileCount > 0);
}

export async function listModMediaPackFiles(modId: string, packId: string): Promise<string[]> {
  if (isTauriRuntime()) {
    return invoke<string[]>('media_pack_list_files', { modId, packId });
  }
  const importedFiles = await idbListPackFiles(modId, packId);
  if (importedFiles.length > 0) return importedFiles;
  const autoPack = autoMountedWebPacks.get(sanitizeId(modId))?.get(sanitizeId(packId));
  if (autoPack) {
    return Array.from(autoPack.entries.keys()).sort();
  }
  return [];
}

export async function importModMediaPack(
  modId: string,
  packId: string,
  opts: { mode?: 'zip' | 'folder'; label?: string } = {}
): Promise<ModMediaPackImportResult> {
  setActiveMediaPackModId(modId);
  const mode = opts.mode ?? 'zip';
  if (isTauriRuntime()) {
    const cmd = mode === 'folder' ? 'media_pack_import_folder' : 'media_pack_import_zip';
    const res = await invoke<ModMediaPackImportResult>(cmd, {
      modId,
      packId,
      label: opts.label ?? null,
    });
    if (res.ok) {
      invalidateRegisteredAssetCaches();
      notifyRuntimeAssetContextChanged();
    }
    return res;
  }

  try {
    const picked = await pickWebFiles(mode);
    if (!picked || picked.length === 0) {
      return { ok: false, cancelled: true };
    }
    if (mode === 'zip') {
      const zipBytes = new Uint8Array(await picked[0].arrayBuffer());
      const entries = await readZipArchive(zipBytes);
      return storeMediaPackEntriesInWebDb(
        modId,
        packId,
        entries.map((e) => ({ relPath: e.name, bytes: e.data })),
        opts.label
      );
    }
    const folderEntries = await Promise.all(
      picked.map(async (file) => ({
        relPath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      }))
    );
    return storeMediaPackEntriesInWebDb(modId, packId, folderEntries, opts.label);
  } catch (err) {
    return {
      ok: false,
      error: (err as Error)?.message ?? String(err),
    };
  }
}

export async function removeModMediaPack(modId: string, packId: string): Promise<boolean> {
  if (isTauriRuntime()) {
    const removed = await invoke<boolean>('media_pack_remove', { modId, packId });
    if (removed) {
      invalidateRegisteredAssetCaches();
      notifyRuntimeAssetContextChanged();
    }
    return removed;
  }
  const removed = await idbRemovePack(modId, packId);
  if (removed) {
    invalidateRegisteredAssetCaches();
    notifyRuntimeAssetContextChanged();
  }
  return removed;
}

export async function openExternalUrlNative(url: string): Promise<boolean> {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (isTauriRuntime()) {
    try {
      return await invoke<boolean>('open_external_url', { url: trimmed });
    } catch {
      return false;
    }
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
    return true;
  }
  return false;
}
