import { t } from '../core/i18n';
import type { ModPackage } from '../core/schema/modSchema';
import {
  isProtectedModEnvelope,
  unpackProtectedModEnvelope,
  type ProtectedModEnvelope,
} from '../core/mod/modProtection';
import type { GameSaveData } from '../core/schema/saveSchema';
import {
  makeScopedSaveStorageKey,
  normalizeScopedSavesRecord,
} from '../core/save/saveIsolation';
import type {
  ModCloneOrigin,
  ModSourceConfig,
  ModStorePrefs,
} from '../core/store/modSourceSchema';

const LS_MODS_KEY = 'jyx3_custom_mods_v1';
const LS_SAVES_KEY = 'jyx3_game_saves_v1';
const LS_SOURCES_KEY = 'jyx3_mod_sources_v1';
const LS_STORE_PREFS_KEY = 'jyx3_store_prefs_v1';
const LS_RECENT_PROJECT_PATHS_KEY = 'jyx3_recent_project_paths_v1';
const LS_HIDDEN_PROJECT_PATHS_KEY = 'jyx3_hidden_project_paths_v1';

const IDB_NAME = 'jyx3_workspace_db_v1';
const IDB_VERSION = 3;
const STORE_CUSTOM_MODS = 'custom_mods';
const STORE_FS_HANDLES = 'fs_handles';
const STORE_PROJECT_META = 'project_meta';
const STORE_MOD_ASSETS = 'mod_assets';
const STORE_AI_TASKS = 'ai_tasks';

export interface StoredModAssetBlob {
  key: string;
  modId: string;
  relPath: string;
  mimeType: string;
  buffer: ArrayBuffer;
  updatedAt: string;
}

export interface StoredProjectMeta {
  modId: string;
  clonedFrom?: ModCloneOrigin;
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let migratedLsMods = false;

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openWorkspaceDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CUSTOM_MODS)) {
          db.createObjectStore(STORE_CUSTOM_MODS);
        }
        if (!db.objectStoreNames.contains(STORE_FS_HANDLES)) {
          db.createObjectStore(STORE_FS_HANDLES);
        }
        if (!db.objectStoreNames.contains(STORE_PROJECT_META)) {
          db.createObjectStore(STORE_PROJECT_META);
        }
        if (!db.objectStoreNames.contains(STORE_MOD_ASSETS)) {
          db.createObjectStore(STORE_MOD_ASSETS);
        }
        if (!db.objectStoreNames.contains(STORE_AI_TASKS)) {
          db.createObjectStore(STORE_AI_TASKS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openWorkspaceDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openWorkspaceDb();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

async function idbPut<T>(storeName: string, key: string, value: T): Promise<boolean> {
  const db = await openWorkspaceDb();
  if (!db) return false;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(value, key);
      req.onerror = () => finish(false);
      tx.oncomplete = () => finish(true);
      tx.onerror = () => finish(false);
      tx.onabort = () => finish(false);
    } catch {
      finish(false);
    }
  });
}

async function idbDelete(storeName: string, key: string): Promise<boolean> {
  const db = await openWorkspaceDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export interface ModSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  updatedAt: string;
}

export interface SaveSlotSummary {
  slotId: string;
  label: string;
  modId: string;
  modName: string;
  sceneName: string;
  savedAt: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function readLocalRecord<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(key);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, T>;
  } catch (err) {
    console.warn(`[storage] Failed to parse localStorage key "${key}":`, err);
    if (raw) {
      try {
        window.localStorage.setItem(`${key}_corrupt_backup`, raw);
      } catch {
        // best-effort backup only
      }
    }
    return {};
  }
}

function writeLocalRecord<T>(key: string, data: Record<string, T>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch (err) {
    console.warn(`[storage] Failed to write localStorage key "${key}":`, err);
    throw err;
  }
}

export async function getPlatformRuntimeLabel(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const info = await tauriInvoke<{ os: string; arch: string }>('get_platform_info');
      return `Tauri v2 (${info.os} / ${info.arch})`;
    } catch {
      return 'Tauri v2 Native';
    }
  }
  return 'Web Browser';
}

function decodeStoredMod(raw: ModPackage | ProtectedModEnvelope): ModPackage | null {
  if (isProtectedModEnvelope(raw)) {
    const res = unpackProtectedModEnvelope(raw, { forEdit: false });
    return res.ok ? res.mod : null;
  }
  return raw;
}

export async function listStoredMods(): Promise<ModPackage[]> {
  if (isTauriRuntime()) {
    const rawList = await tauriInvoke<string[]>('list_mods');
    const out: ModPackage[] = [];
    for (const raw of rawList) {
      try {
        const decoded = decodeStoredMod(JSON.parse(raw) as ModPackage | ProtectedModEnvelope);
        if (decoded) out.push(decoded);
      } catch {
        // ignore corrupted mod file
      }
    }
    return out;
  }

  const db = await openWorkspaceDb();
  if (db) {
    if (!migratedLsMods) {
      migratedLsMods = true;
      const legacyMap = readLocalRecord<ModPackage | ProtectedModEnvelope>(LS_MODS_KEY);
      const legacyList = Object.values(legacyMap);
      if (legacyList.length > 0) {
        for (const item of legacyList) {
          if (item?.meta?.id) {
            await idbPut(STORE_CUSTOM_MODS, item.meta.id, item);
          }
        }
        try {
          window.localStorage.removeItem(LS_MODS_KEY);
        } catch {
          // ignore
        }
      }
    }
    const rawAll = await idbGetAll<ModPackage | ProtectedModEnvelope>(STORE_CUSTOM_MODS);
    return rawAll.map(decodeStoredMod).filter((m): m is ModPackage => Boolean(m));
  }

  const map = readLocalRecord<ModPackage | ProtectedModEnvelope>(LS_MODS_KEY);
  return Object.values(map).map(decodeStoredMod).filter((m): m is ModPackage => Boolean(m));
}

export async function saveStoredMod(mod: ModPackage | ProtectedModEnvelope): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('save_mod', {
      modId: mod.meta.id,
      payload: JSON.stringify(mod, null, 2),
    });
    return;
  }
  const wroteIdb = await idbPut(STORE_CUSTOM_MODS, mod.meta.id, mod);
  if (wroteIdb) return;
  const map = readLocalRecord<ModPackage | ProtectedModEnvelope>(LS_MODS_KEY);
  map[mod.meta.id] = mod;
  writeLocalRecord(LS_MODS_KEY, map);
}

const storedModDeletedListeners = new Set<(modId: string) => void>();

export function onStoredModDeleted(listener: (modId: string) => void): () => void {
  storedModDeletedListeners.add(listener);
  return () => {
    storedModDeletedListeners.delete(listener);
  };
}

export async function deleteStoredMod(modId: string): Promise<void> {
  for (const listener of storedModDeletedListeners) listener(modId);
  if (isTauriRuntime()) {
    await tauriInvoke<void>('delete_mod', { modId });
    return;
  }
  await idbDelete(STORE_CUSTOM_MODS, modId);
  await idbDelete(STORE_PROJECT_META, modId);
  const map = readLocalRecord<ModPackage>(LS_MODS_KEY);
  if (modId in map) {
    delete map[modId];
    writeLocalRecord(LS_MODS_KEY, map);
  }
}

export async function saveDirectoryHandle(
  handleKey: string,
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  return idbPut(STORE_FS_HANDLES, handleKey, handle);
}

export async function getDirectoryHandle(
  handleKey: string
): Promise<FileSystemDirectoryHandle | undefined> {
  return idbGet<FileSystemDirectoryHandle>(STORE_FS_HANDLES, handleKey);
}

export async function deleteDirectoryHandle(handleKey: string): Promise<void> {
  await idbDelete(STORE_FS_HANDLES, handleKey);
}

export async function saveLocalProjectMeta(meta: StoredProjectMeta): Promise<void> {
  await idbPut(STORE_PROJECT_META, meta.modId, meta);
}

export async function getLocalProjectMeta(
  modId: string
): Promise<StoredProjectMeta | undefined> {
  return idbGet<StoredProjectMeta>(STORE_PROJECT_META, modId);
}

export async function deleteLocalProjectMeta(modId: string): Promise<void> {
  await idbDelete(STORE_PROJECT_META, modId);
}

function makeAssetBlobKey(modId: string, relPath: string): string {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  return `${modId}::${norm}`;
}

export async function saveModAssetBlob(
  modId: string,
  relPath: string,
  buffer: ArrayBuffer,
  mimeType = 'application/octet-stream'
): Promise<boolean> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const key = makeAssetBlobKey(modId, norm);
  return idbPut<StoredModAssetBlob>(STORE_MOD_ASSETS, key, {
    key,
    modId,
    relPath: norm,
    mimeType,
    buffer,
    updatedAt: new Date().toISOString(),
  });
}

export async function getModAssetBlob(
  modId: string,
  relPath: string
): Promise<StoredModAssetBlob | undefined> {
  return idbGet<StoredModAssetBlob>(STORE_MOD_ASSETS, makeAssetBlobKey(modId, relPath));
}

function makeModAssetRange(modId: string): IDBKeyRange | null {
  if (typeof IDBKeyRange === 'undefined') return null;
  const prefix = `${modId}::`;
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

async function listRawModAssetKeys(modId: string): Promise<string[]> {
  const db = await openWorkspaceDb();
  if (!db) return [];
  const range = makeModAssetRange(modId);
  const prefix = `${modId}::`;
  return new Promise((resolve) => {
    const keys: string[] = [];
    try {
      const tx = db.transaction(STORE_MOD_ASSETS, 'readonly');
      const store = tx.objectStore(STORE_MOD_ASSETS);
      const req = range ? store.openKeyCursor(range) : store.openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(keys);
          return;
        }
        const k = String(cursor.key);
        if (k.startsWith(prefix)) keys.push(k);
        cursor.continue();
      };
      req.onerror = () => resolve(keys);
    } catch {
      resolve(keys);
    }
  });
}

export async function iterateModAssetBlobs(
  modId: string,
  visitor: (entry: StoredModAssetBlob) => Promise<void> | void
): Promise<number> {
  const keys = await listRawModAssetKeys(modId);
  let count = 0;
  for (const key of keys) {
    const entry = await idbGet<StoredModAssetBlob>(STORE_MOD_ASSETS, key);
    if (!entry || entry.modId !== modId) continue;
    await visitor(entry);
    count++;
  }
  return count;
}

export async function listModAssetBlobs(modId: string): Promise<StoredModAssetBlob[]> {
  const list: StoredModAssetBlob[] = [];
  await iterateModAssetBlobs(modId, (entry) => {
    list.push(entry);
  });
  return list;
}

export async function listModAssetKeys(modId: string): Promise<Array<{ path: string; sizeBytes: number }>> {
  const db = await openWorkspaceDb();
  if (!db) return [];
  const range = makeModAssetRange(modId);
  const prefix = `${modId}::`;
  return new Promise((resolve) => {
    const out: Array<{ path: string; sizeBytes: number }> = [];
    try {
      const tx = db.transaction(STORE_MOD_ASSETS, 'readonly');
      const store = tx.objectStore(STORE_MOD_ASSETS);
      const req = range ? store.openCursor(range) : store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(out.sort((a, b) => a.path.localeCompare(b.path)));
          return;
        }
        const k = String(cursor.key);
        if (k.startsWith(prefix)) {
          const entry = cursor.value as StoredModAssetBlob | undefined;
          if (entry && entry.modId === modId) {
            out.push({
              path: entry.relPath,
              sizeBytes: entry.buffer?.byteLength ?? 0,
            });
          }
        }
        cursor.continue();
      };
      req.onerror = () => resolve(out.sort((a, b) => a.path.localeCompare(b.path)));
    } catch {
      resolve(out.sort((a, b) => a.path.localeCompare(b.path)));
    }
  });
}

export async function moveModAssetBlobs(
  fromModId: string,
  toModId: string,
  knownRelPaths?: string[]
): Promise<{ moved: number; failed: string[] }> {
  const failed: string[] = [];
  let moved = 0;
  const targets = knownRelPaths?.length
    ? knownRelPaths.map((p) => makeAssetBlobKey(fromModId, p))
    : await listRawModAssetKeys(fromModId);
  for (const key of targets) {
    const entry = await idbGet<StoredModAssetBlob>(STORE_MOD_ASSETS, key);
    if (!entry || entry.modId !== fromModId) continue;
    const ok = await saveModAssetBlob(toModId, entry.relPath, entry.buffer, entry.mimeType);
    if (!ok) {
      failed.push(entry.relPath);
      continue;
    }
    await idbDelete(STORE_MOD_ASSETS, key);
    moved++;
  }
  return { moved, failed };
}

export async function deleteModAssetBlob(modId: string, relPath: string): Promise<void> {
  await idbDelete(STORE_MOD_ASSETS, makeAssetBlobKey(modId, relPath));
}

export async function deleteModAssetBlobsByModId(modId: string): Promise<void> {
  const keys = await listRawModAssetKeys(modId);
  for (const key of keys) {
    await idbDelete(STORE_MOD_ASSETS, key);
  }
}

export async function listSaveSlots(modId?: string): Promise<GameSaveData[]> {
  if (isTauriRuntime()) {
    const rawList = await tauriInvoke<string[]>('list_saves');
    const dedup = new Map<string, GameSaveData>();
    for (const raw of rawList) {
      try {
        const parsed = JSON.parse(raw) as GameSaveData;
        if (!parsed?.modId || !parsed?.slotId) continue;
        const key = makeScopedSaveStorageKey(parsed.modId, parsed.slotId);
        const prev = dedup.get(key);
        if (!prev || (parsed.savedAt ?? '') >= (prev.savedAt ?? '')) {
          dedup.set(key, parsed);
        }
      } catch {
        // ignore corrupted save
      }
    }
    const all = Array.from(dedup.values()).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return modId ? all.filter((sv) => sv.modId === modId) : all;
  }
  const rawMap = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  const { map, migrated } = normalizeScopedSavesRecord(rawMap);
  if (migrated) {
    writeLocalRecord(LS_SAVES_KEY, map);
  }
  const all = Object.values(map).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return modId ? all.filter((sv) => sv.modId === modId) : all;
}

export async function saveGameSlot(save: GameSaveData): Promise<void> {
  const storageKey = makeScopedSaveStorageKey(save.modId, save.slotId);
  if (isTauriRuntime()) {
    await tauriInvoke<void>('save_game_slot', {
      slotId: storageKey,
      payload: JSON.stringify(save, null, 2),
    });
    return;
  }
  const rawMap = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  const { map } = normalizeScopedSavesRecord(rawMap);
  map[storageKey] = save;
  writeLocalRecord(LS_SAVES_KEY, map);
}

export async function deleteSaveSlot(slotId: string, modId?: string): Promise<void> {
  if (isTauriRuntime()) {
    if (modId) {
      await tauriInvoke<void>('delete_save_slot', {
        slotId: makeScopedSaveStorageKey(modId, slotId),
      });
    }
    // Clean up legacy unscoped file if present and either no modId filter or matching legacy file
    if (!modId) {
      await tauriInvoke<void>('delete_save_slot', { slotId });
    }
    return;
  }
  const rawMap = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  const { map } = normalizeScopedSavesRecord(rawMap);
  if (modId) {
    delete map[makeScopedSaveStorageKey(modId, slotId)];
  } else {
    for (const [k, sv] of Object.entries(map)) {
      if (k === slotId || sv.slotId === slotId) {
        delete map[k];
      }
    }
  }
  writeLocalRecord(LS_SAVES_KEY, map);
}

/**
 * Reads a MOD's persistent `sdk.storage` dictionary from disk (desktop Tauri only).
 * Returns `null` on Web or when no disk file exists yet.
 */
export async function readDiskModStorage(modId: string): Promise<Record<string, unknown> | null> {
  if (!isTauriRuntime()) return null;
  try {
    const raw = await tauriInvoke<string | null>('read_mod_storage', { modId });
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore corrupted or unavailable disk storage
  }
  return null;
}

/**
 * Writes a MOD's persistent `sdk.storage` dictionary atomically to disk (desktop Tauri only).
 * No-op on Web.
 */
export async function writeDiskModStorage(
  modId: string,
  obj: Record<string, unknown>
): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    await tauriInvoke<void>('write_mod_storage', {
      modId,
      payload: JSON.stringify(obj),
    });
    return true;
  } catch {
    return false;
  }
}

export async function openSavesDirectory(): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!isTauriRuntime()) {
    return { ok: false, error: t('当前浏览器环境无本地存档目录，请使用打包导出或导入功能') };
  }
  try {
    const openedDir = await tauriInvoke<string>('open_saves_dir');
    return { ok: true, path: openedDir };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('打开存档目录失败') };
  }
}

export function listModSources(): ModSourceConfig[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LS_SOURCES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ModSourceConfig[]) : [];
  } catch {
    return [];
  }
}

export function saveModSources(sources: ModSourceConfig[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LS_SOURCES_KEY, JSON.stringify(sources));
}

export function loadStorePrefs(): ModStorePrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { favorites: [], recentPlayed: {} };
  }
  try {
    const raw = window.localStorage.getItem(LS_STORE_PREFS_KEY);
    if (!raw) return { favorites: [], recentPlayed: {} };
    const parsed = JSON.parse(raw) as Partial<ModStorePrefs>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      recentPlayed:
        parsed.recentPlayed && typeof parsed.recentPlayed === 'object'
          ? parsed.recentPlayed
          : {},
    };
  } catch {
    return { favorites: [], recentPlayed: {} };
  }
}

export function saveStorePrefs(prefs: ModStorePrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LS_STORE_PREFS_KEY, JSON.stringify(prefs));
}

export function listRecentLocalProjectPaths(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LS_RECENT_PROJECT_PATHS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function addRecentLocalProjectPath(projectPath: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const clean = projectPath.trim();
  if (!clean) return;
  const existing = listRecentLocalProjectPaths().filter(
    (p) => p.toLowerCase() !== clean.toLowerCase()
  );
  window.localStorage.setItem(
    LS_RECENT_PROJECT_PATHS_KEY,
    JSON.stringify([clean, ...existing].slice(0, 30))
  );
}

export function removeRecentLocalProjectPath(projectPath: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const clean = projectPath.trim().toLowerCase();
  const next = listRecentLocalProjectPaths().filter((p) => p.toLowerCase() !== clean);
  window.localStorage.setItem(LS_RECENT_PROJECT_PATHS_KEY, JSON.stringify(next));
}

function normalizeTrackedPathKey(rawPath: string): string {
  return rawPath.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

export function listHiddenLocalProjectPaths(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LS_HIDDEN_PROJECT_PATHS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveHiddenLocalProjectPaths(paths: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const p of paths) {
    const clean = p.trim();
    if (!clean) continue;
    const key = normalizeTrackedPathKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(clean);
  }
  window.localStorage.setItem(LS_HIDDEN_PROJECT_PATHS_KEY, JSON.stringify(deduped.slice(0, 100)));
}

export function addHiddenLocalProjectPath(projectPath: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const clean = projectPath.trim();
  if (!clean) return;
  const key = normalizeTrackedPathKey(clean);
  const existing = listHiddenLocalProjectPaths().filter((p) => normalizeTrackedPathKey(p) !== key);
  saveHiddenLocalProjectPaths([clean, ...existing]);
}

export function removeHiddenLocalProjectPath(projectPath: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = normalizeTrackedPathKey(projectPath);
  const next = listHiddenLocalProjectPaths().filter((p) => normalizeTrackedPathKey(p) !== key);
  saveHiddenLocalProjectPaths(next);
}

const aiTasksMemoryFallback = new Map<string, unknown>();

export async function listStoredAiTasks<T>(): Promise<T[]> {
  if (!hasIndexedDb()) {
    return Array.from(aiTasksMemoryFallback.values()) as T[];
  }
  return idbGetAll<T>(STORE_AI_TASKS);
}

export async function getStoredAiTask<T>(id: string): Promise<T | undefined> {
  if (!hasIndexedDb()) {
    return aiTasksMemoryFallback.get(id) as T | undefined;
  }
  return idbGet<T>(STORE_AI_TASKS, id);
}

export async function saveStoredAiTask<T>(id: string, record: T): Promise<boolean> {
  if (!hasIndexedDb()) {
    aiTasksMemoryFallback.set(id, structuredClone(record));
    return true;
  }
  return idbPut(STORE_AI_TASKS, id, record);
}

export async function deleteStoredAiTask(id: string): Promise<boolean> {
  if (!hasIndexedDb()) {
    return aiTasksMemoryFallback.delete(id);
  }
  return idbDelete(STORE_AI_TASKS, id);
}

export async function clearStoredAiTasks(): Promise<boolean> {
  if (!hasIndexedDb()) {
    aiTasksMemoryFallback.clear();
    return true;
  }
  const db = await openWorkspaceDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_AI_TASKS, 'readwrite');
      const req = tx.objectStore(STORE_AI_TASKS).clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function downloadBlobFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Defer revoke so WebView/browser download managers finish reading the blob URL.
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  downloadBlobFile(filename, blob);
}

export interface SaveExportedFileResult {
  saved: boolean;
  cancelled?: boolean;
  savedPath?: string;
}

/**
 * Saves an exported file reliably across platforms:
 * - On Tauri desktop: opens a native OS Save dialog, writes atomically to disk, and verifies size.
 * - On Web: triggers a browser download with deferred blob URL revocation.
 */
export async function saveExportedBlob(
  filename: string,
  blob: Blob
): Promise<SaveExportedFileResult> {
  if (isTauriRuntime()) {
    const data = Array.from(new Uint8Array(await blob.arrayBuffer()));
    const savedPath = await tauriInvoke<string | null>('save_exported_file', {
      defaultName: filename,
      data,
    });
    if (!savedPath) {
      return { saved: false, cancelled: true };
    }
    return { saved: true, savedPath };
  }
  downloadBlobFile(filename, blob);
  return { saved: true };
}

export async function saveExportedJson(
  filename: string,
  data: unknown
): Promise<SaveExportedFileResult> {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  return saveExportedBlob(filename, blob);
}
