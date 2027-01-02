import { resolveRemoteModAsset, resolveRemoteModAssetAsync } from '../assets/remoteModAssets';
import { splitBundledAssets } from '../core/mod/modBundle';
import { isProtectedModEnvelope } from '../core/mod/modProtection';
import {
  deserializeProjectFilesToMod,
  findWrappedProject,
  inferAssetFormatFromPath,
  inferModelFormatFromPath,
  isAudioAssetFormat,
  isImageAssetFormat,
  isVideoAssetFormat,
  isModelAssetFormat,
  isProjectDirContent,
  MANAGED_PRUNE_PREFIXES,
  mergeDiscoveredModelAssets,
  PROJECT_DIR_NOT_EMPTY,
  sanitizeAssetFileName,
  sanitizeProjectFileStem,
  serializeModToProjectFiles,
  type ProjectMarker,
} from '../core/mod/modProjectFormat';
import {
  getRuntimeAssetContextVersion,
  hasRuntimeAssetResolvers,
  invalidateRegisteredAssetCaches,
  isLocalModAssetPath,
  notifyRuntimeAssetContextChanged,
  setRegisteredModAssetUrlResolver,
  setRuntimeAssetResolvers,
} from '../assets/assetResolver';
import { bumpMaterialProfileRevision } from '../assets/modelProfiles';
import { setActiveMediaPackModId } from './mediaPacks';
import { resolveImageAssetUrl } from '../assets/jyx2Assets';
import { validateMod } from '../core/mod/validateMod';
import {
  DEFAULT_LOCAL_COLLECTION,
  ModPackageSchema,
  type ModAssetCategory,
  type ModAssetEntry,
  type ModPackage,
} from '../core/schema/modSchema';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  sanitizeModId,
  type ModCatalogEntry,
  type ModCloneOrigin,
  type ModSourceConfig,
  type ResolvedStoreModItem,
} from '../core/store/modSourceSchema';
import { createBlankMod } from '../data/blankMod';
import {
  addHiddenLocalProjectPath,
  addRecentLocalProjectPath,
  deleteDirectoryHandle,
  deleteModAssetBlob,
  deleteModAssetBlobsByModId,
  deleteStoredMod,
  getDirectoryHandle,
  getLocalProjectMeta,
  getModAssetBlob,
  isTauriRuntime,
  listHiddenLocalProjectPaths,
  iterateModAssetBlobs,
  listModAssetKeys,
  listModSources,
  listRecentLocalProjectPaths,
  listStoredMods,
  onStoredModDeleted,
  removeHiddenLocalProjectPath,
  removeRecentLocalProjectPath,
  saveDirectoryHandle,
  saveHiddenLocalProjectPaths,
  saveLocalProjectMeta,
  saveModAssetBlob,
  saveModSources,
  saveStoredMod,
} from './storage';
import { t } from '../core/i18n';

export interface FsHandleExt extends FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<FileSystemHandle>;
  queryPermission(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission(desc?: { mode?: 'read' | 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

type WindowWithPicker = Window & {
  showDirectoryPicker?: (opts?: {
    mode?: 'read' | 'readwrite';
    startIn?: string;
  }) => Promise<FsHandleExt>;
};

export type LocalProjectBinding =
  | {
      backend: 'disk-path';
      projectPath: string;
      modId: string;
      format: 'directory' | 'single-file';
      clonedFrom?: ModCloneOrigin;
    }
  | {
      backend: 'fs-handle';
      handleKey: string;
      dirName: string;
      relativePath?: string;
      modId: string;
      format: 'directory';
      clonedFrom?: ModCloneOrigin;
    }
  | {
      backend: 'browser-idb';
      modId: string;
      format: 'storage';
      clonedFrom?: ModCloneOrigin;
    };

export interface LocalWorkspaceCapabilities {
  hasDiskBridge: boolean;
  hasDirectoryPicker: boolean;
  defaultWorkspaceDir?: string;
  runtimeKind: 'tauri' | 'vite-dev' | 'browser';
}

interface TauriDirEntry {
  name: string;
  path: string;
  is_dir: boolean;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function fetchFsBridge<T>(
  route: string,
  method: 'GET' | 'POST' = 'POST',
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = { 'X-JYX3-Bridge': '1' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const resp = await fetch(`/__jyx3_fs__${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-cache',
  });
  const json = (await resp.json()) as T & { ok?: boolean; error?: string };
  if (!resp.ok) {
    throw new Error(json.error || `HTTP ${resp.status}`);
  }
  return json;
}

let cachedBridgeProbe: { checkedAt: number; cap: LocalWorkspaceCapabilities } | null = null;

function normalizeProjectPathKey(rawPath: string): string {
  return rawPath.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
}

export function makeFsHiddenProjectKey(handleKey: string, relativePath?: string): string {
  const rel = (relativePath ?? '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return `fs://${handleKey}/${rel}`;
}

export function hasLocalDiskFilesForAsset(binding: LocalProjectBinding | null): boolean {
  if (!binding) return false;
  return (
    (binding.backend === 'disk-path' && binding.format === 'directory') ||
    binding.backend === 'fs-handle'
  );
}

export function formatLocalAssetDisplayPath(
  binding: LocalProjectBinding | null,
  relPath: string
): string {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!binding) return norm;
  if (binding.backend === 'disk-path' && binding.format === 'directory') {
    const usesBackslash = binding.projectPath.includes('\\');
    const sep = usesBackslash ? '\\' : '/';
    const base = binding.projectPath.replace(/[\\/]+$/, '');
    const joinedRel = usesBackslash ? norm.replace(/\//g, '\\') : norm;
    return `${base}${sep}${joinedRel}`;
  }
  if (binding.backend === 'fs-handle') {
    const prefix = binding.relativePath
      ? `${binding.dirName}/${binding.relativePath.replace(/^\/+|\/+$/g, '')}`
      : binding.dirName;
    return `${prefix}/${norm}`;
  }
  return norm;
}

export async function loadPersistedWorkspaceState(): Promise<{
  userSources: ModSourceConfig[];
  recentProjectPaths: string[];
  hiddenProjectPaths: string[];
}> {
  let diskSources: ModSourceConfig[] = [];
  let diskRecent: string[] = [];
  let diskHidden: string[] = [];
  let loadedFromDisk = false;

  try {
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge) {
      if (cap.runtimeKind === 'vite-dev') {
        const res = await fetchFsBridge<{
          ok?: boolean;
          state?: {
            userSources?: ModSourceConfig[];
            recentProjectPaths?: string[];
            hiddenProjectPaths?: string[];
          };
        }>('/workspace-state', 'GET');
        if (res.state) {
          loadedFromDisk = true;
          if (Array.isArray(res.state.userSources)) diskSources = res.state.userSources;
          if (Array.isArray(res.state.recentProjectPaths)) diskRecent = res.state.recentProjectPaths;
          if (Array.isArray(res.state.hiddenProjectPaths)) diskHidden = res.state.hiddenProjectPaths;
        }
      } else if (cap.runtimeKind === 'tauri') {
        const raw = await tauriInvoke<string>('read_workspace_state');
        const parsed = JSON.parse(raw || '{}') as {
          userSources?: ModSourceConfig[];
          recentProjectPaths?: string[];
          hiddenProjectPaths?: string[];
        };
        loadedFromDisk = true;
        if (Array.isArray(parsed.userSources)) diskSources = parsed.userSources;
        if (Array.isArray(parsed.recentProjectPaths)) diskRecent = parsed.recentProjectPaths;
        if (Array.isArray(parsed.hiddenProjectPaths)) diskHidden = parsed.hiddenProjectPaths;
      }
    }
  } catch {
    // fallback cleanly to localStorage
  }

  const localSources = listModSources();
  const mergedSources: ModSourceConfig[] = [];
  const seenSourceKeys = new Set<string>();
  const seenSourceIds = new Set<string>();
  const pushSrc = (cfg: ModSourceConfig) => {
    if (!cfg || !cfg.id || !cfg.kind) return;
    if (seenSourceIds.has(cfg.id)) return;
    const key =
      cfg.kind === 'local-dir' && cfg.localPath
        ? `local-dir:${cfg.localPath.toLowerCase()}`
        : cfg.kind === 'remote' && cfg.url
          ? `remote:${cfg.url}`
          : cfg.kind === 'local-dir' && cfg.fsHandleKey
            ? `fs:${cfg.fsHandleKey}`
            : `id:${cfg.id}`;
    if (seenSourceKeys.has(key)) return;
    seenSourceIds.add(cfg.id);
    seenSourceKeys.add(key);
    mergedSources.push(cfg);
  };
  for (const s of diskSources) pushSrc(s);
  for (const s of localSources) pushSrc(s);

  const localHidden = listHiddenLocalProjectPaths();
  const mergedHidden: string[] = [];
  const seenHiddenKeys = new Set<string>();
  for (const p of [...diskHidden, ...localHidden]) {
    const clean = p.trim();
    if (!clean) continue;
    const key = normalizeProjectPathKey(clean);
    if (seenHiddenKeys.has(key)) continue;
    seenHiddenKeys.add(key);
    mergedHidden.push(clean);
  }

  const localRecent = listRecentLocalProjectPaths();
  const mergedRecent: string[] = [];
  const seenPaths = new Set<string>();
  // When disk state is loaded, respect hidden paths so removed local projects stay hidden
  for (const p of [...diskRecent, ...localRecent]) {
    const clean = p.trim();
    if (!clean) continue;
    const key = normalizeProjectPathKey(clean);
    if (seenHiddenKeys.has(key) && loadedFromDisk) continue;
    if (seenPaths.has(key)) continue;
    seenPaths.add(key);
    mergedRecent.push(clean);
  }

  if (mergedSources.length > 0) {
    saveModSources(mergedSources);
  }
  saveHiddenLocalProjectPaths(mergedHidden);
  for (let i = mergedRecent.length - 1; i >= 0; i--) {
    addRecentLocalProjectPath(mergedRecent[i]);
  }
  if (
    mergedSources.length > diskSources.length ||
    mergedRecent.length > diskRecent.length ||
    mergedHidden.length > diskHidden.length
  ) {
    void savePersistedWorkspaceState({
      userSources: mergedSources,
      recentProjectPaths: mergedRecent,
      hiddenProjectPaths: mergedHidden,
    });
  }

  return {
    userSources: mergedSources,
    recentProjectPaths: mergedRecent,
    hiddenProjectPaths: mergedHidden,
  };
}

export async function savePersistedWorkspaceState(patch: {
  userSources?: ModSourceConfig[];
  recentProjectPaths?: string[];
  hiddenProjectPaths?: string[];
}): Promise<void> {
  try {
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) return;
    if (cap.runtimeKind === 'vite-dev') {
      await fetchFsBridge('/workspace-state', 'POST', patch);
    } else if (cap.runtimeKind === 'tauri') {
      let existing: Record<string, unknown> = {};
      try {
        existing = JSON.parse((await tauriInvoke<string>('read_workspace_state')) || '{}');
      } catch {
        existing = {};
      }
      const next = {
        version: 1,
        ...existing,
        ...(patch.userSources !== undefined ? { userSources: patch.userSources } : {}),
        ...(patch.recentProjectPaths !== undefined
          ? { recentProjectPaths: patch.recentProjectPaths }
          : {}),
        ...(patch.hiddenProjectPaths !== undefined
          ? { hiddenProjectPaths: patch.hiddenProjectPaths }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      await tauriInvoke<void>('write_workspace_state', { payload: JSON.stringify(next, null, 2) });
    }
  } catch {
    // non-fatal persistence mirror
  }
}

export function recordRecentLocalProject(projectPath: string): void {
  removeHiddenLocalProjectPath(projectPath);
  addRecentLocalProjectPath(projectPath);
  void savePersistedWorkspaceState({
    recentProjectPaths: listRecentLocalProjectPaths(),
    hiddenProjectPaths: listHiddenLocalProjectPaths(),
  });
}

export function forgetRecentLocalProject(projectPath: string): void {
  removeRecentLocalProjectPath(projectPath);
  void savePersistedWorkspaceState({
    recentProjectPaths: listRecentLocalProjectPaths(),
    hiddenProjectPaths: listHiddenLocalProjectPaths(),
  });
}

export function hideLocalProjectPath(projectPath: string): void {
  addHiddenLocalProjectPath(projectPath);
  void savePersistedWorkspaceState({
    recentProjectPaths: listRecentLocalProjectPaths(),
    hiddenProjectPaths: listHiddenLocalProjectPaths(),
  });
}

export function unhideLocalProjectPath(projectPath: string): void {
  removeHiddenLocalProjectPath(projectPath);
  void savePersistedWorkspaceState({
    recentProjectPaths: listRecentLocalProjectPaths(),
    hiddenProjectPaths: listHiddenLocalProjectPaths(),
  });
}

export function unhideLocalProjectPathOrDescendants(dirPath: string): void {
  const targetKey = normalizeProjectPathKey(dirPath);
  if (!targetKey) return;
  const prefix = `${targetKey}/`;
  const existing = listHiddenLocalProjectPaths();
  let changed = false;
  for (const p of existing) {
    const k = normalizeProjectPathKey(p);
    if (k === targetKey || k.startsWith(prefix)) {
      removeHiddenLocalProjectPath(p);
      changed = true;
    }
  }
  if (changed) {
    void savePersistedWorkspaceState({
      recentProjectPaths: listRecentLocalProjectPaths(),
      hiddenProjectPaths: listHiddenLocalProjectPaths(),
    });
  }
}

export async function detectLocalWorkspaceCapabilities(
  forceRefresh = false
): Promise<LocalWorkspaceCapabilities> {
  const hasPicker =
    typeof window !== 'undefined' &&
    typeof (window as WindowWithPicker).showDirectoryPicker === 'function';

  if (isTauriRuntime()) {
    try {
      const defaultDir = await tauriInvoke<string>('get_default_projects_dir');
      return {
        hasDiskBridge: true,
        hasDirectoryPicker: hasPicker,
        defaultWorkspaceDir: defaultDir,
        runtimeKind: 'tauri',
      };
    } catch {
      return {
        hasDiskBridge: false,
        hasDirectoryPicker: hasPicker,
        runtimeKind: 'tauri',
      };
    }
  }

  if (
    !forceRefresh &&
    cachedBridgeProbe &&
    Date.now() - cachedBridgeProbe.checkedAt < 10_000
  ) {
    return cachedBridgeProbe.cap;
  }

  if (import.meta.env.DEV && typeof fetch === 'function' && typeof window !== 'undefined') {
    try {
      const info = await fetchFsBridge<{
        available?: boolean;
        defaultWorkspaceDir?: string;
      }>('/info', 'GET');
      if (info?.available) {
        const cap: LocalWorkspaceCapabilities = {
          hasDiskBridge: true,
          hasDirectoryPicker: hasPicker,
          defaultWorkspaceDir: info.defaultWorkspaceDir,
          runtimeKind: 'vite-dev',
        };
        cachedBridgeProbe = { checkedAt: Date.now(), cap };
        return cap;
      }
    } catch {
      // pure static browser runtime without Vite dev fs bridge
    }
  }

  const cap: LocalWorkspaceCapabilities = {
    hasDiskBridge: false,
    hasDirectoryPicker: hasPicker,
    runtimeKind: 'browser',
  };
  cachedBridgeProbe = { checkedAt: Date.now(), cap };
  return cap;
}

export async function ensureDirHandlePermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite' = 'readwrite',
  requestIfPrompt = false
): Promise<boolean> {
  const h = handle as FsHandleExt;
  if (typeof h.queryPermission !== 'function') return true;
  const cur = await h.queryPermission({ mode });
  if (cur === 'granted') return true;
  if (cur === 'denied' || typeof h.requestPermission !== 'function') return false;
  if (!requestIfPrompt) {
    // Chrome keeps "Allow on every visit" grants for restored handles, but queryPermission()
    // may still answer 'prompt' on a fresh visit (e.g. after a new web build is deployed and
    // the tab reopened). Only requestPermission() looks the persistent grant up, and it does
    // so before checking for a user gesture: try it silently, and treat the SecurityError a
    // gesture-less call throws when a real prompt would be needed as "not granted yet".
    try {
      return (await h.requestPermission({ mode })) === 'granted';
    } catch {
      return false;
    }
  }
  const req = await h.requestPermission({ mode });
  return req === 'granted';
}

/**
 * Re-requests permission for stored directory handles from inside a user gesture, without
 * falling back to the folder picker. Chrome shows its restore prompt here, which offers
 * "Allow on every visit": once chosen, later visits (and later web updates) need no re-auth.
 */
export async function regrantStoredDirHandles(
  handleKeys: string[],
  mode: 'read' | 'readwrite' = 'readwrite'
): Promise<string[]> {
  const granted: string[] = [];
  for (const key of handleKeys) {
    try {
      const handle = await getDirectoryHandle(key);
      if (handle && (await ensureDirHandlePermission(handle, mode, true))) granted.push(key);
    } catch {
      // prompt dismissed / no activation left: leave the source in needs-permission
    }
  }
  return granted;
}

async function getSubDirHandle(
  root: FileSystemDirectoryHandle,
  relPath: string,
  create: boolean
): Promise<FileSystemDirectoryHandle> {
  let cur = root;
  const parts = relPath.split('/').filter(Boolean);
  for (const seg of parts) {
    cur = await cur.getDirectoryHandle(seg, { create });
  }
  return cur;
}

async function tryGetFileText(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<string | null> {
  try {
    const fh = await dir.getFileHandle(name, { create: false });
    const file = await fh.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

/** The project folder inside a wrapper folder (`<id>/<id>/`), see `findWrappedProject`. */
async function findWrappedProjectHandle(
  dir: FileSystemDirectoryHandle
): Promise<FileSystemDirectoryHandle | undefined> {
  const subDirs: FileSystemDirectoryHandle[] = [];
  for await (const ent of (dir as FsHandleExt).values()) {
    if (ent.kind === 'directory') subDirs.push(ent as FileSystemDirectoryHandle);
  }
  return findWrappedProject(
    subDirs,
    async (d) => (await tryGetFileText(d, 'mod.manifest.json')) !== null
  );
}

async function findWrappedProjectTauri(dirPath: string): Promise<TauriDirEntry | undefined> {
  const list = (p: string) => tauriInvoke<TauriDirEntry[]>('list_dir_entries', { dirPath: p });
  return findWrappedProject(
    (await list(dirPath)).filter((e) => e.is_dir),
    (d) =>
      list(d.path).then(
        (sub) => sub.some((e) => !e.is_dir && e.name === 'mod.manifest.json'),
        () => false
      )
  );
}

/** Error of a folder scan whose only MOD folders could not be read. */
function unreadableModError(failed: { name: string; error: string }): string {
  return t('MOD 文件夹「{name}」无法读取：{error}', failed);
}

export async function readFilesFromDirHandle(
  rootHandle: FileSystemDirectoryHandle
): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  const readSingle = async (rel: string) => {
    const parts = rel.split('/');
    const fileName = parts.pop()!;
    try {
      const targetDir = parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), false) : rootHandle;
      const txt = await tryGetFileText(targetDir, fileName);
      if (txt !== null) files[rel] = txt;
    } catch {
      // missing file
    }
  };

  await readSingle('.jyx3-project.json');
  await readSingle('mod.manifest.json');
  await readSingle('AGENTS.md');
  await readSingle('ai/ai-context.json');

  const readSub = async (sub: string, ext: string, recursive = false) => {
    const walk = async (dirHandle: FsHandleExt, relPrefix: string) => {
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'directory') {
          if (recursive) {
            await walk(entry as FsHandleExt, `${relPrefix}/${entry.name}`);
          }
          continue;
        }
        if (entry.kind === 'file' && entry.name.endsWith(ext)) {
          const f = await (entry as FileSystemFileHandle).getFile();
          files[`${relPrefix}/${entry.name}`] = await f.text();
        }
      }
    };
    try {
      const subDir = (await rootHandle.getDirectoryHandle(sub, { create: false })) as FsHandleExt;
      await walk(subDir, sub);
    } catch {
      // folder missing
    }
  };

  await readSub('data', '.json');
  await readSub('locales', '.json');
  await readSub('scenes', '.scene.json');
  await readSub('events', '.event.json');
  await readSub('scripts', '.ts', true);

  if (!files['mod.manifest.json']) {
    const h = rootHandle as FsHandleExt;
    for await (const entry of h.values()) {
      if (
        entry.kind === 'file' &&
        entry.name.endsWith('.json') &&
        entry.name !== '.jyx3-project.json' &&
        entry.name !== 'catalog.json'
      ) {
        const f = await (entry as FileSystemFileHandle).getFile();
        files[entry.name] = await f.text();
      }
    }
  }

  return files;
}

export async function writeFilesToDirHandle(
  rootHandle: FileSystemDirectoryHandle,
  files: Record<string, string>,
  pruneStale = true
): Promise<void> {
  const writtenKeys = new Set<string>();
  const dirHandleCache = new Map<string, FileSystemDirectoryHandle>([['', rootHandle]]);
  const subDirInflight = new Map<string, Promise<FileSystemDirectoryHandle>>();
  const ensureDir = async (dirRel: string): Promise<FileSystemDirectoryHandle> => {
    const cached = dirHandleCache.get(dirRel);
    if (cached) return cached;
    const inflight = subDirInflight.get(dirRel);
    if (inflight) return inflight;
    const promise = (async () => {
      const parts = dirRel.split('/').filter(Boolean);
      let cur = rootHandle;
      let acc = '';
      for (const seg of parts) {
        acc = acc ? `${acc}/${seg}` : seg;
        let next = dirHandleCache.get(acc);
        if (!next) {
          next = await cur.getDirectoryHandle(seg, { create: true });
          dirHandleCache.set(acc, next);
        }
        cur = next;
      }
      subDirInflight.delete(dirRel);
      return cur;
    })();
    subDirInflight.set(dirRel, promise);
    return promise;
  };

  const entries: Array<{ norm: string; dirRel: string; fileName: string; content: string }> = [];
  const uniqueDirs = new Set<string>();
  for (const [rawKey, content] of Object.entries(files)) {
    const norm = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    const parts = norm.split('/').filter(Boolean);
    const fileName = parts.pop();
    if (!fileName) continue;
    const dirRel = parts.join('/');
    if (dirRel) uniqueDirs.add(dirRel);
    entries.push({ norm, dirRel, fileName, content });
    writtenKeys.add(norm.toLowerCase());
  }

  // Pre-create subdirectories sequentially to avoid concurrent creation races.
  for (const dirRel of uniqueDirs) {
    await ensureDir(dirRel);
  }

  // Skip unchanged files and write changed ones with bounded concurrency.
  const WRITE_CONCURRENCY = 8;
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < entries.length) {
      const item = entries[nextIdx++];
      const targetDir = dirHandleCache.get(item.dirRel) ?? (await ensureDir(item.dirRel));
      const existing = await tryGetFileText(targetDir, item.fileName);
      const existingIsCrlf = existing?.includes('\r\n') ?? false;
      if (
        existing === item.content ||
        (existing !== null &&
          existingIsCrlf &&
          !item.content.includes('\r') &&
          existing.replace(/\r\n/g, '\n') === item.content)
      ) {
        continue;
      }
      const fh = await targetDir.getFileHandle(item.fileName, { create: true });
      const writable = await fh.createWritable();
      const outContent =
        existingIsCrlf && !item.content.includes('\r')
          ? item.content.replace(/\n/g, '\r\n')
          : item.content;
      await writable.write(outContent);
      await writable.close();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(WRITE_CONCURRENCY, entries.length) }, () => worker())
  );

  if (pruneStale) {
    const pruneDir = async (
      dirHandle: FsHandleExt,
      subName: string,
      relPrefix: string
    ) => {
      const toDelete: string[] = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'directory') {
          if (subName === 'scripts') {
            await pruneDir(entry as FsHandleExt, subName, `${relPrefix}/${entry.name}`);
          }
          continue;
        }
        if (entry.kind !== 'file') continue;
        const isManaged =
          (subName === 'scenes' && entry.name.endsWith('.scene.json')) ||
          (subName === 'events' && entry.name.endsWith('.event.json')) ||
          (subName === 'scripts' && entry.name.endsWith('.ts'));
        if (!isManaged) continue;
        // Case-insensitive: a rewritten file keeps its old casing on Windows/macOS.
        if (!writtenKeys.has(`${relPrefix}/${entry.name}`.toLowerCase())) {
          toDelete.push(entry.name);
        }
      }
      for (const name of toDelete) {
        await dirHandle.removeEntry(name);
      }
    };
    for (const prefix of MANAGED_PRUNE_PREFIXES) {
      const subName = prefix.slice(0, -1);
      try {
        const subDir = (await rootHandle.getDirectoryHandle(subName, { create: false })) as FsHandleExt;
        await pruneDir(subDir, subName, subName);
      } catch {
        // subfolder not present
      }
    }
  }
}

export function createStarterWuxiaMod(opts: {
  id: string;
  name: string;
  author: string;
  description?: string;
}): ModPackage {
  const base = createBlankMod();
  const id = sanitizeModId(opts.id);
  const startScene = base.scenes[0];

  base.meta = {
    id,
    name: opts.name.trim() || t('新建江湖模组'),
    version: '1.0.0',
    author: opts.author.trim() || 'JYX3 Creator',
    description:
      opts.description?.trim() ||
      t('包含初始村落场景、引路侠客 NPC、秘宝木箱与分支剧情的武侠 RPG 起手工程。'),
    tags: [t('本地工程'), t('武侠')],
  };

  base.characters.push({
    id: 'npc_elder_guide',
    name: t('青云老丈'),
    title: t('村口隐士'),
    portraitId: 'elder_sage',
    modelStyle: 'elder',
    sex: 0,
    level: 8,
    exp: 0,
    maxHp: 320,
    maxMp: 180,
    mpType: 'harmony',
    attack: 45,
    defence: 35,
    qinggong: 38,
    iq: 80,
    heal: 25,
    usePoison: 0,
    dePoison: 15,
    antiPoison: 25,
    quanzhang: 40,
    yujian: 45,
    shuadao: 20,
    qimen: 20,
    anqi: 15,
    wuxuechangshi: 40,
    pinde: 85,
    shengwang: 20,
    attackPoison: 0,
    zuoyouhubo: false,
    hpInc: 20,
    skills: [{ skillId: 'basic_fist', level: 3 }],
    items: [],
    bio: t('隐居山谷多年的老侠客，最喜提携初入江湖的少年。'),
  });

  base.events = [
    {
      id: 'ev_welcome',
      name: t('山谷奇遇·开场指点'),
      description: t('与青云老丈交谈并可选择切磋或直接获赠盘缠。'),
      nodes: [
        {
          id: 'n_start',
          type: 'start',
          position: { x: 60, y: 140 },
          data: {},
          next: 'n_talk_1',
          outputs: {},
        },
        {
          id: 'n_talk_1',
          type: 'talk',
          position: { x: 290, y: 140 },
          data: {
            speakerId: 'npc_elder_guide',
            text: t('少侠初临此谷，凉亭东侧尚有一口木箱，若能切磋一二，老夫另有丹药相赠。'),
          },
          next: 'n_ask',
          outputs: {},
        },
        {
          id: 'n_ask',
          type: 'askYesNo',
          position: { x: 530, y: 140 },
          data: { prompt: t('是否与青云老丈切磋武艺？') },
          outputs: { yes: 'n_battle', no: 'n_gift' },
        },
        {
          id: 'n_battle',
          type: 'startBattle',
          position: { x: 780, y: 80 },
          data: { battleId: 'battle_demo' },
          outputs: { win: 'n_gift', lose: 'n_talk_lose' },
        },
        {
          id: 'n_gift',
          type: 'addItem',
          position: { x: 1030, y: 140 },
          data: { itemId: 'jinchuang_pill', count: 2 },
          next: 'n_msg_ok',
          outputs: {},
        },
        {
          id: 'n_msg_ok',
          type: 'showMessage',
          position: { x: 1270, y: 140 },
          data: { message: t('获得青云老丈相赠的金创药 × 2！') },
          outputs: {},
        },
        {
          id: 'n_talk_lose',
          type: 'talk',
          position: { x: 1030, y: 270 },
          data: {
            speakerId: 'npc_elder_guide',
            text: t('无妨，多加修习拳脚，日后再来讨教。'),
          },
          outputs: {},
        },
      ],
    },
  ];

  startScene.name = t('青云村口');
  startScene.subtitle = t('初入江湖 · 可直接使用内置 3D 资产或导入外部模型进行搭建');
  startScene.props = [];
  startScene.npcs = [
    {
      id: 'npc_guide_1',
      characterId: 'npc_elder_guide',
      displayName: t('青云老丈'),
      position: { x: -1.8, y: 0, z: 1.2 },
      rotY: 0.4,
      interactRadius: 2.8,
      hiddenByDefault: false,
      eventId: 'ev_welcome',
    },
  ];
  startScene.chests = [
    {
      id: 'chest_starter_1',
      name: t('山谷木箱'),
      position: { x: 4.5, y: 0, z: -1.5 },
      rotY: -0.4,
      silver: 150,
      items: [{ itemId: 'jinchuang_pill', count: 2 }],
    },
  ];

  return base;
}

export async function pickWritableDirectoryHandle(): Promise<{
  ok: boolean;
  handle?: FileSystemDirectoryHandle;
  name?: string;
  error?: string;
}> {
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: t('当前浏览器不支持文件夹选择 API') };
    }
    const dirHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: t('未获得该本地文件夹的读写权限') };
    }
    return { ok: true, handle: dirHandle, name: dirHandle.name };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: t('已取消选择目录') };
    }
    return { ok: false, error: (err as Error).message || t('选择目录失败') };
  }
}

export async function listDefaultWorkspaceProjects(): Promise<ModCatalogEntry[]> {
  const cap = await detectLocalWorkspaceCapabilities();
  if (!cap.hasDiskBridge || !cap.defaultWorkspaceDir) return [];

  const hiddenKeys = new Set(listHiddenLocalProjectPaths().map(normalizeProjectPathKey));

  let entries: ModCatalogEntry[] = [];
  if (cap.runtimeKind === 'vite-dev') {
    try {
      const res = await fetchFsBridge<{ ok: boolean; mods?: ModCatalogEntry[] }>(
        '/list-workspace',
        'POST',
        { createIfMissing: false }
      );
      entries = res.mods ?? [];
    } catch {
      entries = [];
    }
  } else if (cap.runtimeKind === 'tauri') {
    const scan = await scanDiskDirTauri(cap.defaultWorkspaceDir);
    entries = scan.mods;
  }

  entries = entries.filter(
    (e) => !e.projectPath || !hiddenKeys.has(normalizeProjectPathKey(e.projectPath))
  );

  // Also include recent custom-path local projects outside defaultWorkspaceDir
  const seenPaths = new Set(
    entries
      .map((e) => (e.projectPath ? normalizeProjectPathKey(e.projectPath) : ''))
      .filter(Boolean)
  );
  const recentPaths = listRecentLocalProjectPaths();
  for (const p of recentPaths) {
    const pKey = normalizeProjectPathKey(p);
    if (seenPaths.has(pKey) || hiddenKeys.has(pKey)) continue;
    const opened = await openLocalProjectFromPath(p, { recordRecent: false, optional: true });
    if (opened.ok && opened.mod && opened.binding?.backend === 'disk-path') {
      const resolvedKey = normalizeProjectPathKey(opened.binding.projectPath);
      if (hiddenKeys.has(resolvedKey) || seenPaths.has(resolvedKey)) continue;
      seenPaths.add(resolvedKey);
      entries.push(
        buildEntryFromModPackage(opened.mod, {
          projectPath: opened.binding.projectPath,
          projectFormat: opened.binding.format,
          writable: true,
          clonedFrom: opened.binding.clonedFrom,
          tags: opened.mod.meta.tags?.length ? opened.mod.meta.tags : [t('本地工程'), t('AI友好')],
        })
      );
    }
  }

  return entries;
}

async function scanDiskDirTauri(dirPath: string): Promise<{
  ok: boolean;
  sourceName: string;
  description: string;
  mods: ModCatalogEntry[];
  error?: string;
}> {
  try {
    const entries = await tauriInvoke<TauriDirEntry[]>('list_dir_entries', { dirPath });
    const mods: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    let failed: { name: string; error: string } | undefined;
    let sourceName = dirPath.split(/[\\/]/).filter(Boolean).pop() || t('本地目录');
    let description = t('本地目录 {dirPath}', { dirPath });

    const hasRootManifest = entries.some((e) => !e.is_dir && e.name === 'mod.manifest.json');
    if (hasRootManifest) {
      const files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
        projectPath: dirPath,
      });
      const res = deserializeProjectFilesToMod(files);
      if (res.ok) {
        sourceName = res.mod.meta.name;
        seen.add(dirPath);
        mods.push(
          buildEntryFromModPackage(res.mod, {
            projectPath: dirPath,
            projectFormat: 'directory',
            writable: true,
            clonedFrom: res.marker?.clonedFrom,
          })
        );
      } else {
        failed = { name: sourceName, error: res.error };
      }
    }

    for (const ent of entries) {
      if (ent.is_dir) {
        try {
          let projectPath = ent.path;
          let subFiles = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
            projectPath,
          });
          if (!subFiles['mod.manifest.json']) {
            const inner = hasRootManifest ? undefined : await findWrappedProjectTauri(ent.path);
            if (!inner) continue;
            projectPath = inner.path;
            subFiles = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
              projectPath,
            });
          }
          const res = deserializeProjectFilesToMod(subFiles);
          if (!res.ok) {
            failed ??= { name: ent.name, error: res.error };
          } else if (!seen.has(projectPath)) {
            seen.add(projectPath);
            mods.push(
              buildEntryFromModPackage(res.mod, {
                projectPath,
                projectFormat: 'directory',
                writable: true,
                clonedFrom: res.marker?.clonedFrom,
              })
            );
          }
        } catch {
          // ignore non-project dir
        }
      } else if (
        !hasRootManifest &&
        ent.name.endsWith('.json') &&
        ent.name !== 'catalog.json' &&
        ent.name !== '.jyx3-project.json' &&
        ent.name !== 'mod.manifest.json'
      ) {
        try {
          if (ent.name.toLowerCase().endsWith('.jyx3mod.json')) {
            const loaded = await tauriInvoke<{
              baseJson: string;
              modId: string;
              assetCount: number;
              totalBytes: number;
            }>('load_portable_mod_from_path', { filePath: ent.path });
            if (loaded.assetCount > 0) invalidateTauriStagedAssetsCache(loaded.modId);
            const rawObj = JSON.parse(loaded.baseJson) as unknown;
            if (isProtectedModEnvelope(rawObj) && !seen.has(ent.path)) {
              seen.add(ent.path);
              mods.push({
                id: rawObj.meta.id,
                slug: rawObj.meta.id,
                name: rawObj.meta.name,
                subtitle: rawObj.meta.author || t('加密 MOD'),
                description: rawObj.meta.description || '',
                version: rawObj.meta.version || '1.0.0',
                author: rawObj.meta.author || t('群侠传创作者'),
                category: 'community',
                tags: rawObj.meta.tags ?? [],
                projectPath: ent.path,
                projectFormat: 'single-file',
                protected: true,
                writable: false,
              });
              continue;
            }
            const pkgRes = ModPackageSchema.safeParse(rawObj);
            if (pkgRes.success && !seen.has(ent.path)) {
              seen.add(ent.path);
              mods.push(
                buildEntryFromModPackage(pkgRes.data, {
                  projectPath: ent.path,
                  projectFormat: 'single-file',
                  writable: true,
                })
              );
            }
            continue;
          }
          const files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
            projectPath: ent.path,
          });
          const rawText = Object.values(files)[0];
          if (!rawText) continue;
          const rawObj = JSON.parse(rawText) as unknown;
          if (isProtectedModEnvelope(rawObj) && !seen.has(ent.path)) {
            seen.add(ent.path);
            mods.push({
              id: rawObj.meta.id,
              slug: rawObj.meta.id,
              name: rawObj.meta.name,
              subtitle: rawObj.meta.author || t('加密 MOD'),
              description: rawObj.meta.description || '',
              version: rawObj.meta.version || '1.0.0',
              author: rawObj.meta.author || t('群侠传创作者'),
              category: 'community',
              tags: rawObj.meta.tags ?? [],
              projectPath: ent.path,
              projectFormat: 'single-file',
              protected: true,
              writable: false,
            });
            continue;
          }
          const pkgRes = ModPackageSchema.safeParse(rawObj);
          if (pkgRes.success && !seen.has(ent.path)) {
            seen.add(ent.path);
            mods.push(
              buildEntryFromModPackage(pkgRes.data, {
                projectPath: ent.path,
                projectFormat: 'single-file',
                writable: true,
              })
            );
          }
        } catch {
          // ignore non-mod json
        }
      }
    }

    if (mods.length === 0 && failed) {
      return { ok: false, sourceName, description, mods, error: unreadableModError(failed) };
    }
    return { ok: true, sourceName, description, mods };
  } catch (err) {
    return {
      ok: false,
      sourceName: dirPath,
      description: '',
      mods: [],
      error: (err as Error).message || String(err),
    };
  }
}

/** Tauri rejects with a plain string, the dev bridge with an Error. */
function isProjectDirNotEmptyError(err: unknown): boolean {
  return (err instanceof Error ? err.message : String(err)).includes(PROJECT_DIR_NOT_EMPTY);
}

export async function createLocalModProject(
  mod: ModPackage,
  opts: {
    target: 'workspace-disk' | 'pick-folder' | 'custom-path' | 'browser-idb';
    projectPath?: string;
    parentDir?: string;
    folderName?: string;
    dirHandle?: FileSystemDirectoryHandle;
    clonedFrom?: ModCloneOrigin;
    /** When the target already has content: refuse (default), or use a numbered sibling folder. */
    onConflict?: 'fail' | 'rename';
  }
): Promise<{
  ok: boolean;
  binding?: LocalProjectBinding;
  mod?: ModPackage;
  error?: string;
}> {
  const normalizedMod = JSON.parse(JSON.stringify(mod)) as ModPackage;
  const folderName = sanitizeModId(opts.folderName || normalizedMod.meta.id);
  const files = serializeModToProjectFiles(normalizedMod, { clonedFrom: opts.clonedFrom });

  try {
    if (opts.target === 'workspace-disk' || opts.target === 'custom-path') {
      const cap = await detectLocalWorkspaceCapabilities();
      if (!cap.hasDiskBridge) {
        return {
          ok: false,
          error: t('当前运行环境不支持直接路径写入，请选择「本地文件夹」或使用桌面/开发模式'),
        };
      }
      const directPath = opts.projectPath?.trim();
      const parentDir = opts.parentDir?.trim() || cap.defaultWorkspaceDir;
      if (!directPath && !parentDir) {
        return { ok: false, error: t('未指定本地目录路径') };
      }

      // Backends refuse non-empty targets atomically; they never overwrite or prune on create.
      const createAt = async (folder: string): Promise<string> => {
        if (cap.runtimeKind === 'vite-dev') {
          const res = await fetchFsBridge<{ ok: boolean; projectPath: string }>(
            '/create-project',
            'POST',
            directPath ? { projectPath: directPath, files } : { parentDir, folderName: folder, files }
          );
          return res.projectPath;
        }
        const sep = (directPath || parentDir!).includes('\\') ? '\\' : '/';
        const target =
          directPath ||
          (parentDir!.endsWith(sep) ? `${parentDir!}${folder}` : `${parentDir!}${sep}${folder}`);
        await tauriInvoke<void>('write_mod_project_dir', {
          projectPath: target,
          files,
          pruneStale: false,
          mustBeEmpty: true,
        });
        return target;
      };

      const maxAttempts = opts.onConflict === 'rename' && !directPath ? 100 : 1;
      let projectPath = '';
      for (let attempt = 1; !projectPath; attempt++) {
        try {
          projectPath = await createAt(attempt === 1 ? folderName : `${folderName}_${attempt}`);
        } catch (err) {
          if (!isProjectDirNotEmptyError(err) || attempt >= maxAttempts) throw err;
        }
      }
      recordRecentLocalProject(projectPath);
      return {
        ok: true,
        mod: normalizedMod,
        binding: {
          backend: 'disk-path',
          projectPath,
          modId: normalizedMod.meta.id,
          format: 'directory',
          clonedFrom: opts.clonedFrom,
        },
      };
    }

    if (opts.target === 'pick-folder') {
      let dirHandle = opts.dirHandle;
      if (!dirHandle) {
        const picked = await pickWritableDirectoryHandle();
        if (!picked.ok || !picked.handle) {
          return { ok: false, error: picked.error || t('未选择本地目录') };
        }
        dirHandle = picked.handle;
      } else {
        const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
        if (!granted) {
          return { ok: false, error: t('未获得该本地文件夹的写入权限') };
        }
      }
      for await (const entry of (dirHandle as FsHandleExt).values()) {
        if (isProjectDirContent(entry.name)) throw new Error(PROJECT_DIR_NOT_EMPTY);
      }
      await writeFilesToDirHandle(dirHandle, files, false);
      const handleKey = `proj_${normalizedMod.meta.id}_${Date.now().toString(36)}`;
      await saveDirectoryHandle(handleKey, dirHandle);
      return {
        ok: true,
        mod: normalizedMod,
        binding: {
          backend: 'fs-handle',
          handleKey,
          dirName: dirHandle.name,
          modId: normalizedMod.meta.id,
          format: 'directory',
          clonedFrom: opts.clonedFrom,
        },
      };
    }

    // browser-idb fallback (or explicit browser library target)
    if ((await listStoredMods()).some((m) => m.meta.id === normalizedMod.meta.id)) {
      return {
        ok: false,
        error: `浏览器工程库中已存在 ID 为【${normalizedMod.meta.id}】的工程，请更换工程 ID`,
      };
    }
    await saveStoredMod(normalizedMod);
    await saveLocalProjectMeta({
      modId: normalizedMod.meta.id,
      clonedFrom: opts.clonedFrom,
      updatedAt: new Date().toISOString(),
    });
    return {
      ok: true,
      mod: normalizedMod,
      binding: {
        backend: 'browser-idb',
        modId: normalizedMod.meta.id,
        format: 'storage',
        clonedFrom: opts.clonedFrom,
      },
    };
  } catch (err) {
    if (isProjectDirNotEmptyError(err)) {
      return {
        ok: false,
        error: '目标文件夹已有内容，为避免覆盖已取消创建。请更换工程 ID、路径或选择空文件夹',
      };
    }
    return {
      ok: false,
      error: (err as Error).message || t('创建本地工程失败'),
    };
  }
}

export async function saveLocalModProject(
  binding: LocalProjectBinding,
  mod: ModPackage
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (binding.backend === 'browser-idb') {
      await saveStoredMod(mod);
      await saveLocalProjectMeta({
        modId: mod.meta.id,
        clonedFrom: binding.clonedFrom,
        updatedAt: new Date().toISOString(),
      });
      return { ok: true };
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, error: t('找不到已授权的本地文件夹句柄，请重新打开工程目录') };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
      if (!granted) {
        return { ok: false, error: t('文件夹读写权限已被收回，请重新授权') };
      }
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, true)
        : rootHandle;
      const files = serializeModToProjectFiles(mod, { clonedFrom: binding.clonedFrom });
      await writeFilesToDirHandle(targetHandle, files, true);
      return { ok: true };
    }

    // disk-path
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return { ok: false, error: t('当前运行环境无磁盘桥接服务') };
    }

    const files =
      binding.format === 'single-file'
        ? {
            [binding.projectPath.split(/[\\/]/).pop() || `${mod.meta.id}.jyx3mod.json`]:
              JSON.stringify(mod, null, 2),
          }
        : serializeModToProjectFiles(mod, { clonedFrom: binding.clonedFrom });

    if (cap.runtimeKind === 'vite-dev') {
      if (binding.format === 'single-file') {
        const idx = Math.max(binding.projectPath.lastIndexOf('/'), binding.projectPath.lastIndexOf('\\'));
        const parentDir = binding.projectPath.slice(0, idx);
        const fileName = binding.projectPath.slice(idx + 1);
        await fetchFsBridge('/write-project', 'POST', {
          projectPath: parentDir,
          files: { [fileName]: files[fileName] },
          pruneStale: false,
        });
      } else {
        await fetchFsBridge('/write-project', 'POST', {
          projectPath: binding.projectPath,
          files,
          pruneStale: true,
        });
      }
      return { ok: true };
    }

    if (binding.format === 'single-file') {
      const idx = Math.max(
        binding.projectPath.lastIndexOf('/'),
        binding.projectPath.lastIndexOf('\\')
      );
      const parentDir = idx >= 0 ? binding.projectPath.slice(0, idx) : '.';
      const fileName = idx >= 0 ? binding.projectPath.slice(idx + 1) : binding.projectPath;
      await tauriInvoke<void>('write_mod_project_dir', {
        projectPath: parentDir,
        files: { [fileName]: files[fileName] },
        pruneStale: false,
      });
    } else {
      await tauriInvoke<void>('write_mod_project_dir', {
        projectPath: binding.projectPath,
        files,
        pruneStale: true,
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('保存失败') };
  }
}

export async function reloadLocalModProject(binding: LocalProjectBinding): Promise<{
  ok: boolean;
  mod?: ModPackage;
  marker?: ProjectMarker;
  error?: string;
}> {
  try {
    if (binding.backend === 'browser-idb') {
      return { ok: false, error: t('浏览器内存工程无需从磁盘重载') };
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, error: t('找不到文件夹句柄，请重新打开本地文件夹') };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'read', true);
      if (!granted) {
        return { ok: false, error: t('未获得读取该本地文件夹的权限') };
      }
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, false)
        : rootHandle;
      const files = await readFilesFromDirHandle(targetHandle);
      const res = deserializeProjectFilesToMod(files);
      if (!res.ok) return { ok: false, error: res.error };
      const disc = await listModelAssetsInDirHandle(targetHandle);
      const mergedAssets = mergeDiscoveredModelAssets(
        res.mod.assets,
        disc,
        res.mod.ignoredAssetPaths
      );
      const modWithAssets =
        mergedAssets.length > 0 ? { ...res.mod, assets: mergedAssets } : res.mod;
      clearAssetBlobUrlCache();
      invalidateRegisteredAssetCaches();
      // (thumbnail cache invalidated via invalidateRegisteredAssetCaches);
      notifyRuntimeAssetContextChanged();
      return { ok: true, mod: modWithAssets, marker: res.marker };
    }

    // disk-path
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return { ok: false, error: t('当前运行环境无磁盘桥接服务') };
    }
    const files =
      cap.runtimeKind === 'vite-dev'
        ? await fetchFsBridge<{
            ok: boolean;
            files: Record<string, string>;
            discoveredAssets?: Array<{ path: string; sizeBytes: number }>;
          }>('/read-project', 'POST', { projectPath: binding.projectPath })
        : {
            files: await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
              projectPath: binding.projectPath,
            }),
            discoveredAssets: await tauriInvoke<Array<{ path: string; size_bytes: number }>>(
              'list_mod_project_assets',
              { projectPath: binding.projectPath }
            )
              .then((list) => list.map((a) => ({ path: a.path, sizeBytes: a.size_bytes })))
              .catch(() => []),
          };

    const res = deserializeProjectFilesToMod(files.files);
    if (!res.ok) return { ok: false, error: res.error };
    const mergedAssets = mergeDiscoveredModelAssets(
      res.mod.assets,
      files.discoveredAssets ?? [],
      res.mod.ignoredAssetPaths
    );
    const modWithAssets =
      mergedAssets.length > 0 ? { ...res.mod, assets: mergedAssets } : res.mod;
    clearAssetBlobUrlCache();
    invalidateRegisteredAssetCaches();
    // (thumbnail cache invalidated via invalidateRegisteredAssetCaches);
    notifyRuntimeAssetContextChanged();
    const report = validateMod(modWithAssets);
    if (!report.valid) {
      return {
        ok: true,
        mod: modWithAssets,
        marker: res.marker,
        error: t('已重载但存在校验错误: {message}', { message: report.errors[0]?.message ?? '' }),
      };
    }
    return { ok: true, mod: modWithAssets, marker: res.marker };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('读取磁盘工程失败') };
  }
}

export async function pickNativeDirectoryPath(title?: string): Promise<{
  ok: boolean;
  path?: string;
  cancelled?: boolean;
  error?: string;
}> {
  if (!isTauriRuntime()) {
    return { ok: false, error: t('当前运行环境不支持按磁盘路径打开，请使用文件夹选择或导入 JSON') };
  }
  try {
    const picked = await tauriInvoke<string | null>('pick_project_directory', {
      title: title ?? null,
    });
    if (!picked) {
      return { ok: false, cancelled: true, error: t('已取消选择目录') };
    }
    return { ok: true, path: picked };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('选择本地目录失败') };
  }
}

export async function openLocalProjectFromPicker(): Promise<{
  ok: boolean;
  mod?: ModPackage;
  binding?: LocalProjectBinding;
  error?: string;
}> {
  if (isTauriRuntime()) {
    const picked = await pickNativeDirectoryPath();
    if (!picked.ok || !picked.path) {
      return { ok: false, error: picked.error || t('已取消选择目录') };
    }
    return openLocalProjectFromPath(picked.path);
  }
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: t('当前浏览器不支持选择本地目录（请使用 Chrome/Edge 或桌面端）') };
    }
    let dirHandle: FileSystemDirectoryHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: t('未获得该本地文件夹的读写权限') };
    }
    let files = await readFilesFromDirHandle(dirHandle);
    let res = deserializeProjectFilesToMod(files);
    if (!res.ok && !files['mod.manifest.json']) {
      const inner = await findWrappedProjectHandle(dirHandle);
      if (inner) {
        dirHandle = inner;
        files = await readFilesFromDirHandle(inner);
        res = deserializeProjectFilesToMod(files);
      }
    }
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    const disc = await listModelAssetsInDirHandle(dirHandle);
    const mergedAssets = mergeDiscoveredModelAssets(
      res.mod.assets,
      disc,
      res.mod.ignoredAssetPaths
    );
    const modWithAssets =
      mergedAssets.length > 0 ? { ...res.mod, assets: mergedAssets } : res.mod;
    const handleKey = `proj_${modWithAssets.meta.id}_${Date.now().toString(36)}`;
    await saveDirectoryHandle(handleKey, dirHandle);
    return {
      ok: true,
      mod: modWithAssets,
      binding: {
        backend: 'fs-handle',
        handleKey,
        dirName: dirHandle.name,
        modId: modWithAssets.meta.id,
        format: 'directory',
        clonedFrom: res.marker?.clonedFrom,
      },
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: t('已取消选择目录') };
    }
    return { ok: false, error: (err as Error).message || t('打开目录失败') };
  }
}

export async function openLocalProjectFromPath(
  projectPath: string,
  opts: { recordRecent?: boolean; optional?: boolean; forPlay?: boolean } = {}
): Promise<{
  ok: boolean;
  mod?: ModPackage;
  binding?: LocalProjectBinding;
  error?: string;
}> {
  const clean = projectPath.trim();
  if (!clean) return { ok: false, error: t('请输入工程目录或 .jyx3mod.json 路径') };
  const cap = await detectLocalWorkspaceCapabilities();
  if (!cap.hasDiskBridge) {
    return { ok: false, error: t('当前运行环境不支持按磁盘路径打开，请使用文件夹选择或导入 JSON') };
  }
  try {
    let files: Record<string, string>;
    let format: 'directory' | 'single-file' = 'directory';
    let resolvedPath = clean;
    let discoveredAssets: Array<{ path: string; sizeBytes: number }> = [];
    let alreadyParsed: ReturnType<typeof deserializeProjectFilesToMod> | null = null;
    if (cap.runtimeKind === 'vite-dev') {
      const res = await fetchFsBridge<{
        ok: boolean;
        missing?: boolean;
        error?: string;
        projectPath?: string;
        format?: 'directory' | 'single-file';
        files?: Record<string, string>;
        discoveredAssets?: Array<{ path: string; sizeBytes: number }>;
      }>('/read-project', 'POST', { projectPath: clean, optional: Boolean(opts.optional) });
      if (!res.ok || !res.files || !res.projectPath) {
        return { ok: false, error: res.error || t('路径不存在: {clean}', { clean }) };
      }
      files = res.files;
      format = res.format ?? 'directory';
      resolvedPath = res.projectPath;
      discoveredAssets = res.discoveredAssets ?? [];
    } else if (/\.(json|zip|7z)$/i.test(clean)) {
      const loaded = await tauriInvoke<{
        baseJson: string;
        modId: string;
        assetCount: number;
        totalBytes: number;
      }>('load_portable_mod_from_path', { filePath: clean });
      if (loaded.assetCount > 0) {
        tauriStagedAssetCheckInflight.delete(loaded.modId);
        tauriStagedAssetModCache.set(loaded.modId, true);
      }
      // Support multi-file archive envelopes (`__jyx3ProjectFiles`) returned by ZIP/7z packages (#row355).
      let archiveEnvelope: {
        __jyx3ProjectFiles?: boolean;
        files?: Record<string, string>;
        assetPaths?: string[];
      } | null = null;
      const isArchive = /\.(zip|7z)$/i.test(clean);
      if (isArchive && loaded.baseJson.slice(0, 256).includes('"__jyx3ProjectFiles"')) {
        try {
          const parsedEnv = JSON.parse(loaded.baseJson);
          if (parsedEnv && parsedEnv.__jyx3ProjectFiles === true && parsedEnv.files) {
            archiveEnvelope = parsedEnv;
          }
        } catch {
          archiveEnvelope = null;
        }
      }
      if (archiveEnvelope?.files) {
        files = archiveEnvelope.files;
        format = 'single-file';
        resolvedPath = clean;
        discoveredAssets = (archiveEnvelope.assetPaths ?? []).map((p) => ({
          path: p,
          sizeBytes: 0,
        }));
      } else {
        const rawName = clean.split(/[\\/]/).pop() || 'mod.jyx3mod.json';
        const fileName = /\.json$/i.test(rawName)
          ? rawName
          : `${rawName.replace(/\.(zip|7z)$/i, '') || 'mod'}.jyx3mod.json`;
        files = { [fileName]: loaded.baseJson };
        format = 'single-file';
        resolvedPath = clean;
      }
    } else {
      files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
        projectPath: clean,
      });
      if (!files['mod.manifest.json']) {
        const firstTry = deserializeProjectFilesToMod(files, {
          allowProtectedForPlay: Boolean(opts.forPlay),
        });
        if (firstTry.ok) {
          alreadyParsed = firstTry;
        } else {
          // A file path cannot be listed: keep the original parse error for it.
          const inner = await findWrappedProjectTauri(clean).catch(() => undefined);
          if (inner) {
            resolvedPath = inner.path;
            files = await tauriInvoke<Record<string, string>>('read_mod_project_dir', {
              projectPath: resolvedPath,
            });
          } else {
            return { ok: false, error: firstTry.error };
          }
        }
      }
      format = files['mod.manifest.json'] ? 'directory' : 'single-file';
      if (format === 'directory') {
        discoveredAssets = await tauriInvoke<Array<{ path: string; size_bytes: number }>>(
          'list_mod_project_assets',
          { projectPath: resolvedPath }
        )
          .then((list) => list.map((a) => ({ path: a.path, sizeBytes: a.size_bytes })))
          .catch(() => []);
      }
    }
    const parsed =
      alreadyParsed ??
      deserializeProjectFilesToMod(files, {
        allowProtectedForPlay: Boolean(opts.forPlay),
      });
    if (!parsed.ok) return { ok: false, error: parsed.error };
    let modOut = parsed.mod;
    if (
      cap.runtimeKind !== 'tauri' &&
      format === 'single-file' &&
      modOut.bundledAssets &&
      Object.keys(modOut.bundledAssets).length > 0
    ) {
      const split = splitBundledAssets(modOut);
      if (split.files.length > 0) {
        await stageBundledModAssets(split.mod.meta.id, split.files);
      }
      modOut = split.mod;
    }
    const mergedAssets = mergeDiscoveredModelAssets(
      modOut.assets,
      discoveredAssets,
      modOut.ignoredAssetPaths
    );
    const modWithAssets =
      mergedAssets.length > 0 ? { ...modOut, assets: mergedAssets } : modOut;
    if (opts.recordRecent !== false) {
      recordRecentLocalProject(resolvedPath);
    }
    return {
      ok: true,
      mod: modWithAssets,
      binding: {
        backend: 'disk-path',
        projectPath: resolvedPath,
        modId: modWithAssets.meta.id,
        format,
        clonedFrom: parsed.marker?.clonedFrom,
      },
    };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('读取本地工程失败') };
  }
}

async function tryResolveDiskPathByName(
  dirName: string,
  childHints?: string[]
): Promise<string | null> {
  const clean = dirName.trim();
  if (!clean) return null;
  try {
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge || cap.runtimeKind !== 'vite-dev') return null;
    const res = await fetchFsBridge<{
      ok: boolean;
      dirPath?: string;
    }>('/resolve-dir-by-name', 'POST', {
      dirName: clean,
      ...(childHints !== undefined ? { childHints } : {}),
    });
    return res.ok && res.dirPath ? res.dirPath : null;
  } catch {
    return null;
  }
}

function extractLocalDirCandidateNames(config: ModSourceConfig): string[] {
  const out: string[] = [];
  const push = (v?: string) => {
    const clean = v?.trim();
    if (!clean) return;
    if (!out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
    }
  };
  const descMatch = /本地授权目录[:：]\s*(.+)$/.exec(config.description ?? '');
  if (descMatch?.[1]) {
    push(descMatch[1]);
  }
  push(config.name);
  return out;
}

async function listImmediateChildNames(dirHandle: FileSystemDirectoryHandle): Promise<string[]> {
  const names: string[] = [];
  try {
    const h = dirHandle as FsHandleExt;
    for await (const ent of h.values()) {
      names.push(ent.name);
      if (names.length >= 60) break;
    }
  } catch {
    // ignore
  }
  return names;
}

export async function pickLocalSourceDirectory(): Promise<{
  ok: boolean;
  handleKey?: string;
  localPath?: string;
  name?: string;
  error?: string;
}> {
  if (isTauriRuntime()) {
    const picked = await pickNativeDirectoryPath();
    if (!picked.ok || !picked.path) {
      return { ok: false, error: picked.error || t('已取消选择目录') };
    }
    const leaf = picked.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || picked.path;
    return { ok: true, localPath: picked.path, name: leaf };
  }
  try {
    const picker = (window as WindowWithPicker).showDirectoryPicker;
    if (!picker) {
      return { ok: false, error: t('当前浏览器不支持文件夹选择 API') };
    }
    const dirHandle = await picker({ mode: 'readwrite' });
    const granted = await ensureDirHandlePermission(dirHandle, 'readwrite', true);
    if (!granted) {
      return { ok: false, error: t('未获得目录访问权限') };
    }
    const childHints = await listImmediateChildNames(dirHandle);
    const resolvedDiskPath = await tryResolveDiskPathByName(dirHandle.name, childHints);
    if (resolvedDiskPath) {
      return { ok: true, localPath: resolvedDiskPath, name: dirHandle.name };
    }
    const handleKey = `src_dir_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    await saveDirectoryHandle(handleKey, dirHandle);
    return { ok: true, handleKey, name: dirHandle.name };
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      return { ok: false, error: t('已取消选择目录') };
    }
    return { ok: false, error: (err as Error).message || t('选择本地目录失败') };
  }
}

export async function scanLocalDirectorySource(
  config: ModSourceConfig,
  opts?: { requestPermission?: boolean; ignoreHidden?: boolean }
): Promise<{
  ok: boolean;
  status: 'ready' | 'needs-permission' | 'error';
  sourceName?: string;
  description?: string;
  mods: ModCatalogEntry[];
  resolvedLocalPath?: string;
  handleMissing?: boolean;
  error?: string;
}> {
  const hiddenKeys = opts?.ignoreHidden
    ? new Set<string>()
    : new Set(listHiddenLocalProjectPaths().map(normalizeProjectPathKey));

  if (config.localPath) {
    const cap = await detectLocalWorkspaceCapabilities();
    if (!cap.hasDiskBridge) {
      return {
        ok: false,
        status: 'error',
        mods: [],
        error: t('当前运行环境不支持扫描本地磁盘路径，请改用文件夹授权或导入 JSON'),
      };
    }
    if (cap.runtimeKind === 'vite-dev') {
      try {
        const res = await fetchFsBridge<{
          ok: boolean;
          sourceName: string;
          description: string;
          mods: ModCatalogEntry[];
          error?: string;
        }>('/scan-source', 'POST', { dirPath: config.localPath });
        if (!res.ok) {
          return { ok: false, status: 'error', mods: [], error: res.error || t('扫描失败') };
        }
        return {
          ok: true,
          status: 'ready',
          sourceName: res.sourceName,
          description: res.description,
          mods: res.mods.filter(
            (m) => !m.projectPath || !hiddenKeys.has(normalizeProjectPathKey(m.projectPath))
          ),
        };
      } catch (err) {
        return { ok: false, status: 'error', mods: [], error: (err as Error).message };
      }
    }
    const tauriScan = await scanDiskDirTauri(config.localPath);
    if (!tauriScan.ok) {
      return { ok: false, status: 'error', mods: [], error: tauriScan.error };
    }
    return {
      ok: true,
      status: 'ready',
      sourceName: tauriScan.sourceName,
      description: tauriScan.description,
      mods: tauriScan.mods.filter(
        (m) => !m.projectPath || !hiddenKeys.has(normalizeProjectPathKey(m.projectPath))
      ),
    };
  }

  if (config.fsHandleKey) {
    const rootHandle = await getDirectoryHandle(config.fsHandleKey);
    if (!rootHandle) {
      // Auto-recover missing browser IndexedDB handle via local disk bridge when the folder exists on disk
      for (const candidateName of extractLocalDirCandidateNames(config)) {
        const diskPath = await tryResolveDiskPathByName(candidateName);
        if (diskPath) {
          const diskScan = await scanLocalDirectorySource(
            { ...config, localPath: diskPath, fsHandleKey: undefined },
            opts
          );
          if (diskScan.ok) {
            return {
              ...diskScan,
              resolvedLocalPath: diskPath,
            };
          }
        }
      }
      return {
        ok: false,
        status: 'needs-permission',
        handleMissing: true,
        mods: [],
        error: t('本地目录句柄未找到或已失效，请点击“授权并刷新”重新选择该文件夹'),
      };
    }
    const granted = await ensureDirHandlePermission(
      rootHandle,
      'readwrite',
      Boolean(opts?.requestPermission)
    );
    if (!granted) {
      // Even when browser permission expired across reload, recover seamlessly via disk bridge if available
      const diskPath = await tryResolveDiskPathByName(rootHandle.name);
      if (diskPath) {
        const diskScan = await scanLocalDirectorySource(
          { ...config, localPath: diskPath, fsHandleKey: undefined },
          opts
        );
        if (diskScan.ok) {
          return {
            ...diskScan,
            resolvedLocalPath: diskPath,
          };
        }
      }
      return {
        ok: false,
        status: 'needs-permission',
        mods: [],
        error: t('需要重新点击授权以访问该本地文件夹'),
      };
    }

    const mods: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    let failed: { name: string; error: string } | undefined;
    let sourceName = rootHandle.name || config.name;
    let description = t('本地授权目录: {name}', { name: rootHandle.name });

    // 1. Root itself is a split MOD project
    const rootManifest = await tryGetFileText(rootHandle, 'mod.manifest.json');
    if (rootManifest !== null) {
      const files = await readFilesFromDirHandle(rootHandle);
      const res = deserializeProjectFilesToMod(files);
      if (res.ok) {
        sourceName = res.mod.meta.name;
        seen.add(res.mod.meta.id);
        mods.push(
          buildEntryFromModPackage(res.mod, {
            fsHandleKey: config.fsHandleKey,
            fsRelativePath: '',
            projectFormat: 'directory',
            writable: true,
            clonedFrom: res.marker?.clonedFrom,
          })
        );
      } else {
        failed = { name: rootHandle.name, error: res.error };
      }
    }

    // 2. Optional catalog.json inside root
    const catText = await tryGetFileText(rootHandle, 'catalog.json');
    if (catText) {
      try {
        const parsed = parseModSourcePayload(JSON.parse(catText), undefined, sourceName);
        if (parsed.ok) {
          sourceName = parsed.catalog.sourceName || sourceName;
          description = parsed.catalog.description || description;
          for (const entry of parsed.catalog.mods) {
            if (entry.inlinePackage && !seen.has(entry.id)) {
              seen.add(entry.id);
              mods.push({ ...entry, writable: true });
            }
          }
        }
      } catch {
        // ignore bad catalog
      }
    }

    // 3. Immediate subdirectories & single JSON files
    const h = rootHandle as FsHandleExt;
    for await (const ent of h.values()) {
      if (ent.kind === 'directory') {
        let sub = ent as FileSystemDirectoryHandle;
        let relPath = ent.name;
        let hasManifest = (await tryGetFileText(sub, 'mod.manifest.json')) !== null;
        if (!hasManifest && rootManifest === null) {
          const inner = await findWrappedProjectHandle(sub);
          if (inner) {
            sub = inner;
            relPath = `${ent.name}/${inner.name}`;
            hasManifest = true;
          }
        }
        if (hiddenKeys.has(normalizeProjectPathKey(makeFsHiddenProjectKey(config.fsHandleKey, relPath)))) {
          continue;
        }
        if (hasManifest) {
          const subFiles = await readFilesFromDirHandle(sub);
          const res = deserializeProjectFilesToMod(subFiles);
          if (!res.ok) {
            failed ??= { name: ent.name, error: res.error };
          } else if (!seen.has(res.mod.meta.id)) {
            seen.add(res.mod.meta.id);
            mods.push(
              buildEntryFromModPackage(res.mod, {
                fsHandleKey: config.fsHandleKey,
                fsRelativePath: relPath,
                projectFormat: 'directory',
                writable: true,
                clonedFrom: res.marker?.clonedFrom,
              })
            );
          }
        }
      } else if (
        ent.kind === 'file' &&
        ent.name.endsWith('.json') &&
        ent.name !== 'catalog.json' &&
        ent.name !== '.jyx3-project.json' &&
        ent.name !== 'mod.manifest.json'
      ) {
        try {
          const f = await (ent as FileSystemFileHandle).getFile();
          const rawObj = JSON.parse(await f.text()) as unknown;
          if (isProtectedModEnvelope(rawObj) && !seen.has(rawObj.meta.id)) {
            seen.add(rawObj.meta.id);
            mods.push({
              id: rawObj.meta.id,
              slug: rawObj.meta.id,
              name: rawObj.meta.name,
              subtitle: rawObj.meta.author || t('加密 MOD'),
              description: rawObj.meta.description || '',
              version: rawObj.meta.version || '1.0.0',
              author: rawObj.meta.author || t('群侠传创作者'),
              category: 'community',
              tags: rawObj.meta.tags ?? [],
              fsHandleKey: config.fsHandleKey,
              fsRelativePath: ent.name,
              projectFormat: 'single-file',
              protected: true,
              writable: false,
            });
            continue;
          }
          const pkgRes = ModPackageSchema.safeParse(rawObj);
          if (pkgRes.success && !seen.has(pkgRes.data.meta.id)) {
            seen.add(pkgRes.data.meta.id);
            mods.push(
              buildEntryFromModPackage(pkgRes.data, {
                inlinePackage: pkgRes.data,
                fsHandleKey: config.fsHandleKey,
                fsRelativePath: ent.name,
                projectFormat: 'single-file',
                writable: false,
              })
            );
          }
        } catch {
          // ignore
        }
      }
    }

    if (mods.length === 0 && failed) {
      return { ok: false, status: 'error', mods, error: unreadableModError(failed) };
    }
    return {
      ok: true,
      status: 'ready',
      sourceName,
      description,
      mods,
    };
  }

  return {
    ok: false,
    status: 'error',
    mods: [],
    error: t('本地目录源缺少 localPath 或 fsHandleKey'),
  };
}

export async function readModPackageFromLocalEntry(
  entry: ModCatalogEntry,
  opts: { forPlay?: boolean } = {}
): Promise<{
  mod: ModPackage;
  binding: LocalProjectBinding;
}> {
  if (entry.projectPath) {
    const res = await openLocalProjectFromPath(entry.projectPath, {
      forPlay: opts.forPlay,
      recordRecent: !entry.steamWorkshop && entry.writable !== false,
    });
    if (!res.ok || !res.mod || !res.binding) {
      throw new Error(res.error || t('无法读取本地工程: {projectPath}', { projectPath: entry.projectPath }));
    }
    return { mod: res.mod, binding: res.binding };
  }

  if (entry.fsHandleKey) {
    const rootHandle = await getDirectoryHandle(entry.fsHandleKey);
    if (!rootHandle) {
      throw new Error(t('找不到本地目录句柄，请重新授权该数据源'));
    }
    const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
    if (!granted) {
      throw new Error(t('未获得该本地目录的读写权限'));
    }
    if (entry.projectFormat === 'single-file' && entry.fsRelativePath) {
      const fh = await rootHandle.getFileHandle(entry.fsRelativePath);
      const file = await fh.getFile();
      const text = await file.text();
      const parsed = deserializeProjectFilesToMod(
        { [entry.fsRelativePath]: text },
        { allowProtectedForPlay: Boolean(opts.forPlay) }
      );
      if (!parsed.ok) throw new Error(parsed.error);
      let modOut = parsed.mod;
      if (modOut.bundledAssets && Object.keys(modOut.bundledAssets).length > 0) {
        const split = splitBundledAssets(modOut);
        if (split.files.length > 0) {
          await stageBundledModAssets(split.mod.meta.id, split.files);
        }
        modOut = split.mod;
      }
      return {
        mod: modOut,
        binding: {
          backend: 'fs-handle',
          handleKey: entry.fsHandleKey,
          dirName: rootHandle.name,
          relativePath: undefined,
          modId: modOut.meta.id,
          format: 'directory',
          clonedFrom: parsed.marker?.clonedFrom ?? entry.clonedFrom,
        },
      };
    }
    const targetHandle = entry.fsRelativePath
      ? await getSubDirHandle(rootHandle, entry.fsRelativePath, false)
      : rootHandle;
    const files = await readFilesFromDirHandle(targetHandle);
    const parsed = deserializeProjectFilesToMod(files, {
      allowProtectedForPlay: Boolean(opts.forPlay),
    });
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const disc = await listModelAssetsInDirHandle(targetHandle);
    const mergedAssets = mergeDiscoveredModelAssets(
      parsed.mod.assets,
      disc,
      parsed.mod.ignoredAssetPaths
    );
    const modWithAssets =
      mergedAssets.length > 0 ? { ...parsed.mod, assets: mergedAssets } : parsed.mod;
    return {
      mod: modWithAssets,
      binding: {
        backend: 'fs-handle',
        handleKey: entry.fsHandleKey,
        dirName: rootHandle.name,
        relativePath: entry.fsRelativePath || undefined,
        modId: modWithAssets.meta.id,
        format: 'directory',
        clonedFrom: parsed.marker?.clonedFrom ?? entry.clonedFrom,
      },
    };
  }

  if (entry.inlinePackage) {
    const meta = await getLocalProjectMeta(entry.id);
    const disc = await listModAssetKeys(entry.id);
    const mergedAssets = mergeDiscoveredModelAssets(
      entry.inlinePackage.assets,
      disc,
      entry.inlinePackage.ignoredAssetPaths
    );
    const modWithAssets =
      mergedAssets.length > 0 ? { ...entry.inlinePackage, assets: mergedAssets } : entry.inlinePackage;
    return {
      mod: modWithAssets,
      binding: {
        backend: 'browser-idb',
        modId: entry.id,
        format: 'storage',
        clonedFrom: meta?.clonedFrom ?? entry.clonedFrom,
      },
    };
  }

  throw new Error(t('本地 MOD【{name}】缺少可读工程路径或数据包', { name: entry.name }));
}

export async function deleteLocalProject(
  binding: LocalProjectBinding,
  opts?: { deleteDiskFiles?: boolean; skipHide?: boolean }
): Promise<{ ok: boolean; deletedDiskFiles?: boolean; error?: string }> {
  const deleteDiskFiles = Boolean(opts?.deleteDiskFiles);
  try {
    if (binding.backend === 'browser-idb') {
      await deleteStoredMod(binding.modId);
      await deleteModAssetBlobsByModId(binding.modId);
      return { ok: true, deletedDiskFiles: false };
    }

    if (binding.backend === 'disk-path') {
      if (!deleteDiskFiles) {
        removeRecentLocalProjectPath(binding.projectPath);
        if (!opts?.skipHide) {
          addHiddenLocalProjectPath(binding.projectPath);
        }
        await savePersistedWorkspaceState({
          recentProjectPaths: listRecentLocalProjectPaths(),
          hiddenProjectPaths: listHiddenLocalProjectPaths(),
        });
        return { ok: true, deletedDiskFiles: false };
      }

      const cap = await detectLocalWorkspaceCapabilities();
      if (!cap.hasDiskBridge) {
        return { ok: false, error: t('当前运行环境无磁盘桥接服务，无法删除本地文件') };
      }
      if (cap.runtimeKind === 'vite-dev') {
        await fetchFsBridge('/delete-project', 'POST', { projectPath: binding.projectPath });
      } else {
        await tauriInvoke<void>('delete_mod_project_dir', {
          projectPath: binding.projectPath,
        });
      }
      removeRecentLocalProjectPath(binding.projectPath);
      removeHiddenLocalProjectPath(binding.projectPath);
      await savePersistedWorkspaceState({
        recentProjectPaths: listRecentLocalProjectPaths(),
        hiddenProjectPaths: listHiddenLocalProjectPaths(),
      });
      return { ok: true, deletedDiskFiles: true };
    }

    if (binding.backend === 'fs-handle') {
      if (!deleteDiskFiles) {
        if (binding.relativePath) {
          addHiddenLocalProjectPath(makeFsHiddenProjectKey(binding.handleKey, binding.relativePath));
          await savePersistedWorkspaceState({
            hiddenProjectPaths: listHiddenLocalProjectPaths(),
          });
        }
        return { ok: true, deletedDiskFiles: false };
      }

      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, error: t('找不到授权文件夹句柄，无法删除本地磁盘文件') };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
      if (!granted) {
        return { ok: false, error: t('未获得该本地文件夹的写入/删除权限') };
      }

      if (binding.relativePath) {
        const subHandle = await getSubDirHandle(rootHandle, binding.relativePath, false);
        const hasMarker =
          (await tryGetFileText(subHandle, '.jyx3-project.json')) !== null ||
          (await tryGetFileText(subHandle, 'mod.manifest.json')) !== null;
        if (!hasMarker) {
          return {
            ok: false,
            error: t('安全保护：仅允许删除包含 .jyx3-project.json 或 mod.manifest.json 的 MOD 工程目录'),
          };
        }
        const parts = binding.relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
        const leaf = parts.pop();
        if (!leaf) {
          return { ok: false, error: t('无效的子目录路径') };
        }
        const parentHandle =
          parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), false) : rootHandle;
        await parentHandle.removeEntry(leaf, { recursive: true });
        removeHiddenLocalProjectPath(makeFsHiddenProjectKey(binding.handleKey, binding.relativePath));
        await savePersistedWorkspaceState({
          hiddenProjectPaths: listHiddenLocalProjectPaths(),
        });
        return { ok: true, deletedDiskFiles: true };
      }

      const hasRootMarker =
        (await tryGetFileText(rootHandle, '.jyx3-project.json')) !== null ||
        (await tryGetFileText(rootHandle, 'mod.manifest.json')) !== null;
      if (!hasRootMarker) {
        return {
          ok: false,
          error: t('安全保护：仅允许删除包含 .jyx3-project.json 或 mod.manifest.json 的 MOD 工程文件'),
        };
      }
      const managedEntries = [
        '.jyx3-project.json',
        'mod.manifest.json',
        'AGENTS.md',
        'ai',
        'data',
        'scenes',
        'events',
        'scripts',
        'assets',
      ];
      for (const entryName of managedEntries) {
        try {
          await rootHandle.removeEntry(entryName, { recursive: true });
        } catch {
          // ignore missing optional entries
        }
      }
      const stillReferencedBySource = listModSources().some(
        (src) => src.kind === 'local-dir' && src.fsHandleKey === binding.handleKey
      );
      if (!stillReferencedBySource) {
        await deleteDirectoryHandle(binding.handleKey);
      }
      return { ok: true, deletedDiskFiles: true };
    }

    return { ok: false, error: t('不支持的本地工程类型') };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('删除本地工程失败') };
  }
}

// ============================================================================
// External 3D Model Asset Storage, Serving & Resolution
// ============================================================================

let activeAssetContext: {
  binding: LocalProjectBinding | null;
  modId: string;
} = {
  binding: null,
  modId: '',
};

const activeBlobUrlCache = new Map<string, string>();
const pendingBlobUrlLoads = new Map<string, Promise<string>>();

export function encodeProjectPathToken(rawPath: string): string {
  const bytes = new TextEncoder().encode(rawPath);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function getTauriModAssetOrigin(): string {
  // Tauri serves custom protocols as http://<scheme>.localhost on Windows and Android.
  if (typeof navigator !== 'undefined' && /windows|android/i.test(navigator.userAgent)) {
    return 'http://jyx3mod.localhost';
  }
  return 'jyx3mod://localhost';
}

function appendLocalAssetRev(url: string): string {
  const rev = getRuntimeAssetContextVersion();
  if (!url || rev <= 0 || url.startsWith('blob:') || url.startsWith('data:')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}rev=${rev}`;
}

export function buildTauriModAssetUrl(
  projectPath: string,
  normRel: string,
  opts?: { cacheBust?: boolean }
): string {
  const token = encodeProjectPathToken(projectPath);
  const encodedRel = normRel
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  const base = `${getTauriModAssetOrigin()}/${token}/${encodedRel}`;
  return opts?.cacheBust ? appendLocalAssetRev(base) : base;
}

function sanitizeTauriStagedModId(modId: string): string {
  return modId.replace(/[^A-Za-z0-9_-]/g, '');
}

export function buildTauriStagedModAssetUrl(modId: string, normRel: string): string {
  const safeId = sanitizeTauriStagedModId(modId);
  const encodedRel = normRel
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/');
  return appendLocalAssetRev(`${getTauriModAssetOrigin()}/staged~${safeId}/${encodedRel}`);
}

const tauriStagedAssetModCache = new Map<string, boolean>();
const tauriStagedAssetCheckInflight = new Map<string, Promise<boolean>>();

export function invalidateTauriStagedAssetsCache(modId?: string): void {
  if (!modId) {
    tauriStagedAssetModCache.clear();
    tauriStagedAssetCheckInflight.clear();
    return;
  }
  tauriStagedAssetModCache.delete(modId);
  tauriStagedAssetCheckInflight.delete(modId);
}

onStoredModDeleted((modId) => {
  invalidateTauriStagedAssetsCache(modId);
});

async function hasTauriStagedAssets(modId: string): Promise<boolean> {
  if (!isTauriRuntime() || !sanitizeTauriStagedModId(modId)) return false;
  const cached = tauriStagedAssetModCache.get(modId);
  if (cached !== undefined) return cached;
  const inflight = tauriStagedAssetCheckInflight.get(modId);
  if (inflight) return inflight;
  const task = tauriInvoke<boolean>('has_staged_mod_assets', { modId })
    .then((ok) => {
      const val = Boolean(ok);
      tauriStagedAssetModCache.set(modId, val);
      return val;
    })
    .catch(() => {
      tauriStagedAssetModCache.set(modId, false);
      return false;
    })
    .finally(() => {
      tauriStagedAssetCheckInflight.delete(modId);
    });
  tauriStagedAssetCheckInflight.set(modId, task);
  return task;
}

const storeEntryCoverBlobCache = new Map<string, string>();
const pendingStoreEntryCoverLoads = new Map<string, Promise<string>>();

/**
 * Revokes cached store-card cover/logo blob URLs (either for one MOD on re-import/delete
 * or all entries). Kept completely separate from `activeBlobUrlCache` so launching or
 * switching to another MOD never revokes imported MOD covers displayed on the Store Hub.
 */
export function clearStoreEntryCoverCacheForMod(modId?: string): void {
  for (const [key, blobUrl] of Array.from(storeEntryCoverBlobCache.entries())) {
    if (!modId || key.includes(`::${modId}::`)) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
      storeEntryCoverBlobCache.delete(key);
    }
  }
  for (const key of Array.from(pendingStoreEntryCoverLoads.keys())) {
    if (!modId || key.includes(`::${modId}::`)) {
      pendingStoreEntryCoverLoads.delete(key);
    }
  }
}

/**
 * Resolves a store catalog card's cover or logo URL synchronously when possible.
 * MOD-relative `assets/...` paths on a disk-backed directory project (such as an installed
 * Workshop MOD or local workspace) are routed through `jyx3mod://` in Tauri or
 * `/__jyx3_fs__/asset/` in Vite dev. Imported Web/IDB or folder-handle MODs without a
 * disk `projectPath` return their isolated per-entry cover cache (or `''` while loading
 * asynchronously via `resolveStoreEntryAssetUrlAsync`) and NEVER fall through to the
 * global `activeAssetContext`.
 */
export function resolveStoreEntryAssetUrl(
  entry: Pick<ModCatalogEntry, 'projectPath' | 'projectFormat'> & { id?: string },
  rawUrl?: string,
  sourceId?: string
): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (isLocalModAssetPath(trimmed)) {
    const normRel = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
    if (entry.projectPath && entry.projectFormat !== 'single-file') {
      if (isTauriRuntime()) {
        return buildTauriModAssetUrl(entry.projectPath, normRel, { cacheBust: true });
      }
      const token = encodeProjectPathToken(entry.projectPath);
      const encodedRel = normRel
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
      return `/__jyx3_fs__/asset/${token}/${encodedRel}`;
    }
    if (entry.id) {
      if (sourceId) {
        const direct = storeEntryCoverBlobCache.get(`${sourceId}::${entry.id}::${normRel}`);
        if (direct) return direct;
      }
      const suffix = `::${entry.id}::${normRel}`;
      for (const [k, v] of storeEntryCoverBlobCache.entries()) {
        if (k.endsWith(suffix)) return v;
      }
    }
    return '';
  }
  return resolveImageAssetUrl(trimmed);
}

/**
 * Asynchronously resolves a store catalog card's cover/logo URL for imported Web (IDB),
 * authorized folder-handle, or Tauri-staged MODs that have no disk directory `projectPath`.
 * Results live in `storeEntryCoverBlobCache` so switching active MODs never revokes them.
 */
export async function resolveStoreEntryAssetUrlAsync(
  item: ResolvedStoreModItem,
  rawUrl?: string
): Promise<string> {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (!isLocalModAssetPath(trimmed)) {
    return resolveImageAssetUrl(trimmed);
  }
  const syncHit = resolveStoreEntryAssetUrl(item.entry, trimmed, item.sourceId);
  if (syncHit) return syncHit;

  const normRel = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const cacheKey = `${item.sourceId}::${item.entry.id}::${normRel}`;
  const existing = storeEntryCoverBlobCache.get(cacheKey);
  if (existing) return existing;

  const inflight = pendingStoreEntryCoverLoads.get(cacheKey);
  if (inflight) return inflight;

  const loadPromise = (async () => {
    try {
      const binding = buildStoreItemBinding(item, item.entry.id) ?? null;
      const raw = await readBinaryAssetRaw(binding, item.entry.id, normRel);
      if (!raw?.buffer) return '';
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
      const blobUrl = URL.createObjectURL(
        new Blob([raw.buffer], { type: raw.mimeType || guessAssetMimeType(normRel) })
      );
      storeEntryCoverBlobCache.set(cacheKey, blobUrl);
      return blobUrl;
    } catch {
      return '';
    } finally {
      pendingStoreEntryCoverLoads.delete(cacheKey);
    }
  })();

  pendingStoreEntryCoverLoads.set(cacheKey, loadPromise);
  return loadPromise;
}

/**
 * The local project binding behind a store catalog item (disk folder, granted folder handle or
 * browser storage), or `undefined` for remote / built-in packages. Every play entry point (hub
 * launch, URL route, "continue save" in the detail panel) must hand this to
 * `setActiveModAssetContext`, or the MOD's own `assets/...` files cannot be resolved.
 */
export function buildStoreItemBinding(
  item: ResolvedStoreModItem,
  modId: string
): LocalProjectBinding | undefined {
  if (item.entry.projectPath) {
    return {
      backend: 'disk-path',
      projectPath: item.entry.projectPath,
      modId,
      format: item.entry.projectFormat === 'single-file' ? 'single-file' : 'directory',
      clonedFrom: item.entry.clonedFrom,
    };
  }
  if (item.entry.fsHandleKey) {
    return {
      backend: 'fs-handle',
      handleKey: item.entry.fsHandleKey,
      dirName: item.sourceName,
      relativePath:
        item.entry.projectFormat === 'single-file'
          ? undefined
          : item.entry.fsRelativePath || undefined,
      modId,
      format: 'directory',
      clonedFrom: item.entry.clonedFrom,
    };
  }
  if (item.sourceKind === 'local') {
    return { backend: 'browser-idb', modId, format: 'storage', clonedFrom: item.entry.clonedFrom };
  }
  return undefined;
}

export function evictAssetBlobUrl(relPath: string): void {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const suffix = `::${norm}`;
  for (const [key, blobUrl] of Array.from(activeBlobUrlCache.entries())) {
    if (key.endsWith(suffix) || key.toLowerCase().endsWith('.gltf')) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        // ignore
      }
      activeBlobUrlCache.delete(key);
    }
  }
  for (const key of Array.from(pendingBlobUrlLoads.keys())) {
    if (key.endsWith(suffix) || key.toLowerCase().endsWith('.gltf')) {
      pendingBlobUrlLoads.delete(key);
    }
  }
}

export function clearAssetBlobUrlCache(): void {
  for (const blobUrl of activeBlobUrlCache.values()) {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }
  activeBlobUrlCache.clear();
  pendingBlobUrlLoads.clear();
}

export function notifyModAssetsReplaced(modId: string): void {
  clearAssetBlobUrlCache();
  clearStoreEntryCoverCacheForMod(modId);
  invalidateRegisteredAssetCaches();
  bumpMaterialProfileRevision();
  notifyRuntimeAssetContextChanged();
}

export function resolveLocalProjectAssetUrlSync(
  binding: LocalProjectBinding | null,
  modId: string,
  rawUrl: string
): string {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (
    /^(https?:|blob:|data:|\/)/i.test(trimmed) ||
    !trimmed.replace(/\\/g, '/').replace(/^\.\//, '').startsWith('assets/')
  ) {
    return trimmed;
  }
  if (!binding) {
    const remote = resolveRemoteModAsset(modId, trimmed);
    if (remote) return remote;
  }
  const normRel = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    if (isTauriRuntime()) {
      return buildTauriModAssetUrl(binding.projectPath, normRel, { cacheBust: true });
    }
    const token = encodeProjectPathToken(binding.projectPath);
    const encodedRel = normRel
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
    return appendLocalAssetRev(`/__jyx3_fs__/asset/${token}/${encodedRel}`);
  }
  const effectiveModId = modId || binding?.modId || 'default';
  const cacheKey = `${effectiveModId}::${
    binding?.backend === 'disk-path'
      ? binding.projectPath
      : binding?.backend === 'fs-handle'
        ? binding.handleKey
        : 'idb'
  }::${normRel}`;
  const cachedBlob = activeBlobUrlCache.get(cacheKey);
  if (cachedBlob) return cachedBlob;
  if (isTauriRuntime() && tauriStagedAssetModCache.get(effectiveModId) === true) {
    return buildTauriStagedModAssetUrl(effectiveModId, normRel);
  }
  return trimmed;
}

export function setActiveModAssetContext(
  binding: LocalProjectBinding | null,
  modId: string
): void {
  const prevKey = `${activeAssetContext.modId}::${activeAssetContext.binding?.backend ?? ''}::${
    activeAssetContext.binding?.backend === 'disk-path'
      ? activeAssetContext.binding.projectPath
      : activeAssetContext.binding?.backend === 'fs-handle'
        ? `${activeAssetContext.binding.handleKey}::${activeAssetContext.binding.relativePath ?? ''}`
        : ''
  }`;
  const nextKey = `${modId}::${binding?.backend ?? ''}::${
    binding?.backend === 'disk-path'
      ? binding.projectPath
      : binding?.backend === 'fs-handle'
        ? `${binding.handleKey}::${binding.relativePath ?? ''}`
        : ''
  }`;
  setActiveMediaPackModId(modId);
  if (prevKey !== nextKey) {
    clearAssetBlobUrlCache();
    invalidateRegisteredAssetCaches();
  } else if (hasRuntimeAssetResolvers()) {
    activeAssetContext = { binding, modId };
    return;
  }
  activeAssetContext = { binding, modId };
  if (isTauriRuntime() && modId && !(binding?.backend === 'disk-path' && binding.format === 'directory')) {
    void hasTauriStagedAssets(modId);
  }
  const asyncFn = (rawUrl: string) =>
    resolveLocalProjectAssetUrl(activeAssetContext.binding, activeAssetContext.modId, rawUrl);
  const syncFn = (rawUrl: string) =>
    resolveLocalProjectAssetUrlSync(activeAssetContext.binding, activeAssetContext.modId, rawUrl);
  setRegisteredModAssetUrlResolver(asyncFn);
  setRuntimeAssetResolvers(syncFn, asyncFn);
}

export function guessAssetMimeType(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  if (lower.endsWith('.gltf')) return 'model/gltf+json';
  if (lower.endsWith('.obj')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.mtl')) return 'text/plain; charset=utf-8';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.woff2')) return 'font/woff2';
  if (lower.endsWith('.woff')) return 'font/woff';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  return 'application/octet-stream';
}

async function listModelAssetsInDirHandle(
  rootHandle: FileSystemDirectoryHandle
): Promise<Array<{ path: string; sizeBytes: number }>> {
  const out: Array<{ path: string; sizeBytes: number }> = [];
  const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
    const h = dir as FsHandleExt;
    for await (const entry of h.values()) {
      const rel = `${prefix}/${entry.name}`;
      if (entry.kind === 'directory') {
        await walk(entry as FileSystemDirectoryHandle, rel);
      } else if (entry.kind === 'file') {
        const isModels = rel.toLowerCase().startsWith('assets/models/');
        const ok = isModels
          ? Boolean(inferModelFormatFromPath(entry.name))
          : Boolean(inferAssetFormatFromPath(entry.name));
        if (ok) {
          const file = await (entry as FileSystemFileHandle).getFile();
          out.push({ path: rel, sizeBytes: file.size });
        }
      }
    }
  };
  try {
    const assetsDir = await rootHandle.getDirectoryHandle('assets', { create: false });
    await walk(assetsDir, 'assets');
  } catch {
    // assets missing
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

async function readBinaryFromDirHandle(
  rootHandle: FileSystemDirectoryHandle,
  relPath: string
): Promise<{ buffer: ArrayBuffer; mimeType: string } | null> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = norm.split('/').filter(Boolean);
  const fileName = parts.pop();
  if (!fileName) return null;
  try {
    const dir = parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), false) : rootHandle;
    const fh = await dir.getFileHandle(fileName, { create: false });
    const file = await fh.getFile();
    return {
      buffer: await file.arrayBuffer(),
      mimeType: file.type || guessAssetMimeType(norm),
    };
  } catch {
    return null;
  }
}

async function writeBinaryToDirHandle(
  rootHandle: FileSystemDirectoryHandle,
  relPath: string,
  buffer: ArrayBuffer
): Promise<void> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = norm.split('/').filter(Boolean);
  const fileName = parts.pop();
  if (!fileName) throw new Error(t('无效的资源文件路径'));
  const dir = parts.length > 0 ? await getSubDirHandle(rootHandle, parts.join('/'), true) : rootHandle;
  const fh = await dir.getFileHandle(fileName, { create: true });
  const writable = await fh.createWritable();
  await writable.write(buffer);
  await writable.close();
}

async function writeBinaryAssetToTarget(
  binding: LocalProjectBinding | null,
  modId: string,
  relPath: string,
  buffer: ArrayBuffer,
  mimeType: string
): Promise<void> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm.startsWith('assets/')) {
    throw new Error(t('资源路径必须位于 assets/ 下: {relPath}', { relPath }));
  }

  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge && cap.runtimeKind === 'vite-dev') {
      const resp = await fetch('/__jyx3_fs__/write-asset', {
        method: 'POST',
        headers: {
          'X-JYX3-Bridge': '1',
          'x-jyx3-project-path': encodeURIComponent(binding.projectPath),
          'x-jyx3-asset-path': encodeURIComponent(norm),
        },
        body: buffer,
      });
      const json = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || t('写入本地资源失败 (HTTP {status})', { status: resp.status }));
      }
      return;
    }
    if (cap.hasDiskBridge && cap.runtimeKind === 'tauri') {
      await tauriInvoke<number>('write_mod_project_asset', {
        projectPath: binding.projectPath,
        relPath: norm,
        data: Array.from(new Uint8Array(buffer)),
      });
      return;
    }
  }

  if (binding?.backend === 'fs-handle') {
    const rootHandle = await getDirectoryHandle(binding.handleKey);
    if (!rootHandle) throw new Error(t('找不到本地文件夹句柄，请重新打开工程目录'));
    const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
    if (!granted) throw new Error(t('未获得文件夹写入权限'));
    const targetHandle = binding.relativePath
      ? await getSubDirHandle(rootHandle, binding.relativePath, true)
      : rootHandle;
    await writeBinaryToDirHandle(targetHandle, norm, buffer);
    return;
  }

  // Fallback for unbound editor sessions or browser-idb / single-file bindings
  const ok = await saveModAssetBlob(modId || binding?.modId || 'default', norm, buffer, mimeType);
  if (!ok) {
    throw new Error(t('保存本地模型资源到 IndexedDB 失败'));
  }
}

async function readBinaryAssetRaw(
  binding: LocalProjectBinding | null,
  modId: string,
  relPath: string
): Promise<{ buffer: ArrayBuffer; mimeType: string } | null> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');

  if (binding?.backend === 'fs-handle') {
    const rootHandle = await getDirectoryHandle(binding.handleKey);
    if (rootHandle) {
      const granted = await ensureDirHandlePermission(rootHandle, 'read', false);
      if (granted) {
        const targetHandle = binding.relativePath
          ? await getSubDirHandle(rootHandle, binding.relativePath, false)
          : rootHandle;
        const hit = await readBinaryFromDirHandle(targetHandle, norm);
        if (hit) return hit;
      }
    }
  }

  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge && cap.runtimeKind === 'tauri') {
      try {
        const bytes = await tauriInvoke<number[]>('read_mod_project_asset', {
          projectPath: binding.projectPath,
          relPath: norm,
        });
        return {
          buffer: new Uint8Array(bytes).buffer,
          mimeType: guessAssetMimeType(norm),
        };
      } catch {
        // fall through to IDB fallback
      }
    }
  }

  const effectiveModId = modId || binding?.modId || 'default';
  if (isTauriRuntime() && sanitizeTauriStagedModId(effectiveModId)) {
    try {
      const bytes = await tauriInvoke<number[] | null>('read_staged_mod_asset', {
        modId: effectiveModId,
        relPath: norm,
      });
      if (bytes && bytes.length > 0) {
        return {
          buffer: new Uint8Array(bytes).buffer,
          mimeType: guessAssetMimeType(norm),
        };
      }
    } catch {
      // fall through to IDB fallback
    }
  }
  const stored = await getModAssetBlob(effectiveModId, norm);
  if (stored?.buffer) {
    return { buffer: stored.buffer, mimeType: stored.mimeType || guessAssetMimeType(norm) };
  }
  return null;
}

/**
 * Raw bytes of one MOD-local `assets/...` file from whichever backend holds it (disk project,
 * authorized folder, Vite dev bridge or IndexedDB). Returns null when the file cannot be found.
 */
export async function readLocalProjectAssetBytes(
  binding: LocalProjectBinding | null,
  modId: string,
  relPath: string
): Promise<{ buffer: ArrayBuffer; mimeType: string } | null> {
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge && cap.runtimeKind === 'vite-dev') {
      const url = resolveLocalProjectAssetUrlSync(binding, modId, norm);
      try {
        const resp = await fetch(url);
        if (resp.ok) {
          return {
            buffer: await resp.arrayBuffer(),
            mimeType: resp.headers.get('content-type')?.split(';')[0] || guessAssetMimeType(norm),
          };
        }
      } catch {
        // fall through to IDB staging
      }
    }
  }
  const raw = await readBinaryAssetRaw(binding, modId, norm);
  if (raw) return raw;
  if (!binding) {
    // Remote / downloaded MODs opened without a local project.
    const remote = await resolveRemoteModAssetAsync(modId, norm);
    if (remote) {
      try {
        const resp = await fetch(remote);
        if (resp.ok) return { buffer: await resp.arrayBuffer(), mimeType: guessAssetMimeType(norm) };
      } catch {
        // missing
      }
    }
  }
  return null;
}

/**
 * Stores files unpacked from a bundled `.jyx3mod.json` in the MOD's browser asset storage, where
 * the runtime resolver finds them for MODs without a disk project. Disk / folder projects created
 * afterwards move them over with `migrateStagedAssetsToBinding`.
 */
export async function stageBundledModAssets(
  modId: string,
  files: Array<{ path: string; bytes: Uint8Array; mimeType: string }>
): Promise<number> {
  let saved = 0;
  for (const file of files) {
    const copy = file.bytes.slice().buffer as ArrayBuffer;
    if (await saveModAssetBlob(modId, file.path, copy, file.mimeType || guessAssetMimeType(file.path))) {
      saved++;
    }
  }
  if (saved > 0) {
    clearAssetBlobUrlCache();
    clearStoreEntryCoverCacheForMod(modId);
    invalidateRegisteredAssetCaches();
  }
  return saved;
}

async function rewriteGltfRelativeUrisToBlob(
  gltfText: string,
  gltfRelPath: string,
  binding: LocalProjectBinding | null,
  modId: string
): Promise<string> {
  try {
    const doc = JSON.parse(gltfText) as {
      buffers?: Array<{ uri?: string }>;
      images?: Array<{ uri?: string }>;
    };
    const baseParts = gltfRelPath.split('/');
    baseParts.pop();
    const resolveRel = async (uri?: string) => {
      if (!uri || /^([a-z]+:|data:|blob:|\/)/i.test(uri)) return uri;
      const cleanRel = [...baseParts, ...uri.replace(/\\/g, '/').split('/')]
        .filter((s) => s && s !== '.')
        .join('/');
      return resolveLocalProjectAssetUrl(binding, modId, cleanRel);
    };
    if (Array.isArray(doc.buffers)) {
      for (const b of doc.buffers) {
        if (b.uri) b.uri = await resolveRel(b.uri);
      }
    }
    if (Array.isArray(doc.images)) {
      for (const img of doc.images) {
        if (img.uri) img.uri = await resolveRel(img.uri);
      }
    }
    return JSON.stringify(doc);
  } catch {
    return gltfText;
  }
}

export async function resolveLocalProjectAssetUrl(
  binding: LocalProjectBinding | null,
  modId: string,
  rawUrl: string
): Promise<string> {
  if (!rawUrl) return rawUrl;
  const trimmed = rawUrl.trim();
  if (
    /^(https?:|blob:|data:|\/)/i.test(trimmed) ||
    !trimmed.replace(/\\/g, '/').replace(/^\.\//, '').startsWith('assets/')
  ) {
    return trimmed;
  }

  if (!binding) {
    const remote = await resolveRemoteModAssetAsync(modId, trimmed);
    if (remote) return remote;
  }

  const normRel = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');

  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    if (isTauriRuntime()) {
      return buildTauriModAssetUrl(binding.projectPath, normRel, { cacheBust: true });
    }
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge && cap.runtimeKind === 'vite-dev') {
      const token = encodeProjectPathToken(binding.projectPath);
      const encodedRel = normRel
        .split('/')
        .map((s) => encodeURIComponent(s))
        .join('/');
      const directDiskUrl = appendLocalAssetRev(`/__jyx3_fs__/asset/${token}/${encodedRel}`);
      // Verify whether file exists in disk project; if it was staged in IDB earlier, fall back cleanly
      const effectiveModId = modId || binding.modId || 'default';
      const staged = await getModAssetBlob(effectiveModId, normRel);
      if (!staged) {
        return directDiskUrl;
      }
      // If both exist or staged exists, prefer disk when reachable
      try {
        const probe = await fetch(directDiskUrl, { method: 'GET', cache: 'no-store' });
        if (probe.ok) return directDiskUrl;
      } catch {
        // fall through to IDB blob
      }
    }
  }

  const effectiveModIdForStaged = modId || binding?.modId || 'default';
  // Prefer freshly imported/updated IDB blob over older Tauri staged disk copy (#1553)
  const idbOverride = await getModAssetBlob(effectiveModIdForStaged, normRel).catch(() => null);
  if (!idbOverride && isTauriRuntime() && (await hasTauriStagedAssets(effectiveModIdForStaged))) {
    return buildTauriStagedModAssetUrl(effectiveModIdForStaged, normRel);
  }

  const cacheKey = `${modId || binding?.modId || 'default'}::${
    binding?.backend === 'disk-path'
      ? binding.projectPath
      : binding?.backend === 'fs-handle'
        ? binding.handleKey
        : 'idb'
  }::${normRel}`;
  const cachedUrl = activeBlobUrlCache.get(cacheKey);
  if (cachedUrl) return cachedUrl;
  const inflight = pendingBlobUrlLoads.get(cacheKey);
  if (inflight) return inflight;

  const loadPromise = (async () => {
    const raw = await readBinaryAssetRaw(binding, modId, normRel);
    if (!raw) return trimmed;

    let blob: Blob;
    if (normRel.toLowerCase().endsWith('.gltf')) {
      const txt = new TextDecoder().decode(raw.buffer);
      const rewritten = await rewriteGltfRelativeUrisToBlob(txt, normRel, binding, modId);
      blob = new Blob([rewritten], { type: 'model/gltf+json' });
    } else {
      const mime =
        raw.mimeType && raw.mimeType !== 'application/octet-stream'
          ? raw.mimeType
          : guessAssetMimeType(normRel);
      blob = new Blob([raw.buffer], { type: mime });
    }
    const objectUrl = URL.createObjectURL(blob);
    activeBlobUrlCache.set(cacheKey, objectUrl);
    return objectUrl;
  })();
  pendingBlobUrlLoads.set(cacheKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (pendingBlobUrlLoads.get(cacheKey) === loadPromise) {
      pendingBlobUrlLoads.delete(cacheKey);
    }
  }
}

export async function importExternalModelFiles(
  binding: LocalProjectBinding | null,
  modId: string,
  files: File[],
  category: ModAssetCategory = 'prop',
  collection: string = DEFAULT_LOCAL_COLLECTION
): Promise<{
  ok: boolean;
  entries: ModAssetEntry[];
  primaryEntry?: ModAssetEntry;
  error?: string;
}> {
  if (!files || files.length === 0) {
    return { ok: false, entries: [], error: t('未选择任何模型文件') };
  }

  const modelFiles = files.filter((f) => inferModelFormatFromPath(f.name) !== null);
  const companionFiles = files.filter((f) => inferModelFormatFromPath(f.name) === null);

  if (modelFiles.length === 0) {
    return {
      ok: false,
      entries: [],
      error: t('请选择支持的 3D 模型文件（.glb / .gltf / .fbx / .obj）'),
    };
  }

  try {
    const entries: ModAssetEntry[] = [];
    const multiBundle = companionFiles.length > 0 && modelFiles.length === 1;
    const bundleStem = multiBundle
      ? sanitizeProjectFileStem(modelFiles[0].name.replace(/\.[^.]+$/, ''))
      : '';

    const getRelTarget = (file: File): string => {
      const webkitRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
      if (multiBundle) {
        const cleanSub = webkitRel
          ? webkitRel
              .replace(/\\/g, '/')
              .split('/')
              .slice(1)
              .map((seg, i, arr) =>
                i === arr.length - 1 ? sanitizeAssetFileName(seg) : sanitizeProjectFileStem(seg)
              )
              .join('/')
          : sanitizeAssetFileName(file.name);
        return `assets/models/${bundleStem}/${cleanSub || sanitizeAssetFileName(file.name)}`;
      }
      return `assets/models/${sanitizeAssetFileName(file.name)}`;
    };

    for (const file of files) {
      const relPath = getRelTarget(file);
      const buffer = await file.arrayBuffer();
      const mimeType = file.type || guessAssetMimeType(relPath);
      await writeBinaryAssetToTarget(binding, modId, relPath, buffer, mimeType);
      invalidateRegisteredAssetCaches(relPath);
      evictAssetBlobUrl(relPath);

      const fmt = inferModelFormatFromPath(relPath);
      if (fmt) {
        const rawBase = file.name.replace(/\.[^.]+$/, '') || file.name;
        entries.push({
          id: `asset_${sanitizeProjectFileStem(rawBase)}_${Date.now().toString(36).slice(-4)}`,
          name: rawBase,
          path: relPath,
          category,
          format: fmt,
          collection: collection.trim() || DEFAULT_LOCAL_COLLECTION,
          sizeBytes: file.size,
          addedAt: new Date().toISOString(),
        });
      }
    }

    setActiveModAssetContext(binding, modId);
    notifyRuntimeAssetContextChanged();
    return {
      ok: true,
      entries,
      primaryEntry: entries[0],
    };
  } catch (err) {
    return {
      ok: false,
      entries: [],
      error: (err as Error).message || t('导入外部模型失败'),
    };
  }
}

export async function importModAssetFiles(
  binding: LocalProjectBinding | null,
  modId: string,
  files: File[],
  category: ModAssetCategory,
  collection: string = DEFAULT_LOCAL_COLLECTION
): Promise<{
  ok: boolean;
  entries: ModAssetEntry[];
  primaryEntry?: ModAssetEntry;
  error?: string;
}> {
  if (!files || files.length === 0) {
    return { ok: false, entries: [], error: t('未选择任何资源文件') };
  }
  if (category === 'prop' || category === 'character' || category === 'scene' || category === 'chest') {
    return importExternalModelFiles(binding, modId, files, category, collection);
  }

  const folderMap: Record<ModAssetCategory, string> = {
    prop: 'models',
    character: 'models',
    scene: 'models',
    chest: 'models',
    portrait: 'portraits',
    icon: 'icons',
    audio: 'audio',
    vfx: 'vfx',
    ui: 'ui',
    video: 'video',
    terrain: 'terrain',
    animation: 'animations',
    texture: 'textures',
  };
  const subFolder = folderMap[category] ?? 'ui';

  const validFiles = files.filter((f) => {
    const fmt = inferAssetFormatFromPath(f.name);
    if (!fmt) return false;
    if (category === 'audio') return isAudioAssetFormat(fmt);
    if (category === 'video') return isVideoAssetFormat(fmt);
    if (category === 'animation') return isModelAssetFormat(fmt);
    if (category === 'vfx') return isImageAssetFormat(fmt) || isModelAssetFormat(fmt);
    return isImageAssetFormat(fmt);
  });

  if (validFiles.length === 0) {
    const hint =
      category === 'audio'
        ? '.mp3 / .wav / .ogg'
        : category === 'video'
          ? '.mp4 / .webm'
          : category === 'animation'
            ? '.glb / .gltf / .fbx'
            : category === 'vfx'
              ? '.png / .jpg / .webp / .svg / .glb / .gltf / .fbx / .obj'
              : '.png / .jpg / .webp / .svg';
    return { ok: false, entries: [], error: t('请选择支持的资源文件（{hint}）', { hint }) };
  }

  try {
    const entries: ModAssetEntry[] = [];
    for (const file of validFiles) {
      const fmt = inferAssetFormatFromPath(file.name);
      if (!fmt) continue;
      const safeName = sanitizeAssetFileName(file.name);
      const relPath = `assets/${subFolder}/${safeName}`;
      const buffer = await file.arrayBuffer();
      const mimeType = file.type || guessAssetMimeType(relPath);
      await writeBinaryAssetToTarget(binding, modId, relPath, buffer, mimeType);
      invalidateRegisteredAssetCaches(relPath);
      evictAssetBlobUrl(relPath);
      // Pre-warm blob URL for non-disk backends so <img>/<audio> render synchronously right away
      await resolveLocalProjectAssetUrl(binding, modId, relPath);

      const rawBase = file.name.replace(/\.[^.]+$/, '') || file.name;
      entries.push({
        id: `asset_${sanitizeProjectFileStem(rawBase)}_${Date.now().toString(36).slice(-4)}`,
        name: rawBase,
        path: relPath,
        category,
        format: fmt,
        collection: collection.trim() || DEFAULT_LOCAL_COLLECTION,
        sizeBytes: file.size,
        addedAt: new Date().toISOString(),
      });
    }
    setActiveModAssetContext(binding, modId);
    if (category === 'texture' || category === 'terrain' || category === 'ui' || category === 'portrait' || category === 'icon') {
      bumpMaterialProfileRevision();
    }
    if (category === 'ui') {
      clearStoreEntryCoverCacheForMod(modId);
    }
    notifyRuntimeAssetContextChanged();
    return {
      ok: true,
      entries,
      primaryEntry: entries[0],
    };
  } catch (err) {
    return {
      ok: false,
      entries: [],
      error: (err as Error).message || t('导入资源失败'),
    };
  }
}

export async function replaceLocalProjectAssetFile(
  binding: LocalProjectBinding | null,
  modId: string,
  relPath: string,
  file: File
): Promise<{ ok: boolean; sizeBytes?: number; error?: string }> {
  try {
    const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
    const buffer = await file.arrayBuffer();
    const mimeType = file.type || guessAssetMimeType(norm);
    await writeBinaryAssetToTarget(binding, modId, norm, buffer, mimeType);
    invalidateRegisteredAssetCaches(norm);
    evictAssetBlobUrl(norm);
    await resolveLocalProjectAssetUrl(binding, modId, norm);
    setActiveModAssetContext(binding, modId);
    bumpMaterialProfileRevision();
    clearStoreEntryCoverCacheForMod(modId);
    notifyRuntimeAssetContextChanged();
    return { ok: true, sizeBytes: file.size };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('替换资源文件失败') };
  }
}

export async function cloneBuiltinAssetToLocal(
  binding: LocalProjectBinding | null,
  modId: string,
  sourceUrl: string,
  category: ModAssetCategory,
  suggestedName: string,
  collection: string = DEFAULT_LOCAL_COLLECTION
): Promise<{ ok: boolean; entry?: ModAssetEntry; error?: string }> {
  try {
    const cleanUrl = sourceUrl.split('#')[0];
    const res = await fetch(cleanUrl);
    if (!res.ok) {
      return { ok: false, error: t('下载内置资源失败 ({status})', { status: res.status }) };
    }
    const blob = await res.blob();
    const rawExt = cleanUrl.split('?')[0].split('.').pop()?.toLowerCase() || 'png';
    const fileName = `${sanitizeProjectFileStem(suggestedName)}.${rawExt}`;
    const file = new File([blob], fileName, { type: blob.type || guessAssetMimeType(fileName) });
    const imported = await importModAssetFiles(binding, modId, [file], category, collection);
    if (!imported.ok || !imported.primaryEntry) {
      return { ok: false, error: imported.error || t('克隆到本地集合失败') };
    }
    return { ok: true, entry: imported.primaryEntry };
  } catch (err) {
    return { ok: false, error: (err as Error).message || t('克隆内置资源失败') };
  }
}

export async function listLocalProjectModelAssets(
  binding: LocalProjectBinding | null,
  modId: string
): Promise<Array<{ path: string; sizeBytes: number }>> {
  if (binding?.backend === 'disk-path' && binding.format === 'directory') {
    const cap = await detectLocalWorkspaceCapabilities();
    if (cap.hasDiskBridge && cap.runtimeKind === 'vite-dev') {
      try {
        const res = await fetchFsBridge<{
          ok: boolean;
          assets?: Array<{ path: string; sizeBytes: number }>;
        }>('/list-assets', 'POST', { projectPath: binding.projectPath });
        return res.assets ?? [];
      } catch {
        return [];
      }
    }
    if (cap.hasDiskBridge && cap.runtimeKind === 'tauri') {
      try {
        const list = await tauriInvoke<Array<{ path: string; size_bytes: number }>>(
          'list_mod_project_assets',
          { projectPath: binding.projectPath }
        );
        return list.map((a) => ({ path: a.path, sizeBytes: a.size_bytes }));
      } catch {
        return [];
      }
    }
  }
  if (binding?.backend === 'fs-handle') {
    const rootHandle = await getDirectoryHandle(binding.handleKey);
    if (!rootHandle) return [];
    const granted = await ensureDirHandlePermission(rootHandle, 'read', false);
    if (!granted) return [];
    const targetHandle = binding.relativePath
      ? await getSubDirHandle(rootHandle, binding.relativePath, false)
      : rootHandle;
    return listModelAssetsInDirHandle(targetHandle);
  }
  return listModAssetKeys(modId || binding?.modId || 'default');
}

export async function deleteLocalProjectAsset(
  binding: LocalProjectBinding | null,
  modId: string,
  relPath: string,
  opts?: { deleteDiskFiles?: boolean }
): Promise<{ ok: boolean; deletedDiskFiles: boolean; error?: string }> {
  const deleteDiskFiles = Boolean(opts?.deleteDiskFiles);
  const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  invalidateRegisteredAssetCaches(norm);
  evictAssetBlobUrl(norm);
  notifyRuntimeAssetContextChanged();

  try {
    if (binding?.backend === 'disk-path' && binding.format === 'directory') {
      if (!deleteDiskFiles) {
        return { ok: true, deletedDiskFiles: false };
      }
      await deleteModAssetBlob(modId || binding.modId || 'default', norm);
      const cap = await detectLocalWorkspaceCapabilities();
      if (cap.hasDiskBridge && cap.runtimeKind === 'vite-dev') {
        await fetchFsBridge('/delete-asset', 'POST', {
          projectPath: binding.projectPath,
          relPath: norm,
        });
        return { ok: true, deletedDiskFiles: true };
      }
      if (cap.hasDiskBridge && cap.runtimeKind === 'tauri') {
        await tauriInvoke<void>('delete_mod_project_asset', {
          projectPath: binding.projectPath,
          relPath: norm,
        });
        return { ok: true, deletedDiskFiles: true };
      }
      return { ok: false, deletedDiskFiles: false, error: t('当前运行环境无磁盘桥接服务') };
    }

    if (binding?.backend === 'fs-handle') {
      if (!deleteDiskFiles) {
        return { ok: true, deletedDiskFiles: false };
      }
      await deleteModAssetBlob(modId || binding.modId || 'default', norm);
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) {
        return { ok: false, deletedDiskFiles: false, error: t('找不到本地目录句柄') };
      }
      const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
      if (!granted) {
        return { ok: false, deletedDiskFiles: false, error: t('未获得该本地文件夹的写入/删除权限') };
      }
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, false)
        : rootHandle;
      const parts = norm.split('/').filter(Boolean);
      const fname = parts.pop();
      if (fname) {
        const dir =
          parts.length > 0 ? await getSubDirHandle(targetHandle, parts.join('/'), false) : targetHandle;
        await dir.removeEntry(fname);
      }
      return { ok: true, deletedDiskFiles: true };
    }

    await deleteModAssetBlob(modId || binding?.modId || 'default', norm);
    return { ok: true, deletedDiskFiles: false };
  } catch (err) {
    return {
      ok: false,
      deletedDiskFiles: false,
      error: (err as Error).message || t('删除本地资产文件失败'),
    };
  }
}

export async function migrateStagedAssetsToBinding(
  modId: string,
  binding: LocalProjectBinding
): Promise<void> {
  if (binding.backend === 'browser-idb') return;
  let moved = 0;
  await iterateModAssetBlobs(modId, async (item) => {
    await writeBinaryAssetToTarget(
      binding,
      modId,
      item.relPath,
      item.buffer,
      item.mimeType || guessAssetMimeType(item.relPath)
    );
    await deleteModAssetBlob(modId, item.relPath);
    moved++;
  });
  if (moved === 0) return;
  clearAssetBlobUrlCache();
  invalidateRegisteredAssetCaches();
}

export function canOpenLocalProjectDirectory(binding: LocalProjectBinding | null): boolean {
  return binding?.backend === 'disk-path' && Boolean(binding.projectPath?.trim());
}

export async function openDiskPathInExplorer(
  projectPath: string,
  subPath?: string
): Promise<{ ok: boolean; path?: string; error?: string }> {
  const clean = projectPath.trim();
  if (!clean) {
    return { ok: false, error: t('工程目录路径为空') };
  }
  try {
    const caps = await detectLocalWorkspaceCapabilities();
    if (caps.runtimeKind === 'tauri') {
      const openedDir = await tauriInvoke<string>('open_project_dir_in_explorer', {
        projectPath: clean,
        ...(subPath ? { subPath } : {}),
      });
      return { ok: true, path: openedDir };
    }
    if (caps.runtimeKind === 'vite-dev') {
      const res = await fetchFsBridge<{ ok: boolean; openedDir?: string; error?: string }>(
        '/open-in-explorer',
        'POST',
        { projectPath: clean, ...(subPath ? { subPath } : {}) }
      );
      if (!res.ok) {
        return { ok: false, error: res.error || t('打开本地目录失败') };
      }
      return { ok: true, path: res.openedDir ?? clean };
    }
    return { ok: false, error: t('纯浏览器环境不支持直接拉起系统文件管理器，请使用桌面端或本地开发环境') };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message || t('打开本地工程目录失败'),
    };
  }
}

export async function openLocalProjectDirectory(
  binding: LocalProjectBinding | null,
  subPath?: string
): Promise<{ ok: boolean; path?: string; error?: string }> {
  if (!binding) {
    return { ok: false, error: t('当前工程尚未绑定本地磁盘目录，请先保存为本地工程') };
  }
  if (binding.backend === 'disk-path') {
    return openDiskPathInExplorer(binding.projectPath, subPath);
  }
  if (binding.backend === 'fs-handle') {
    return {
      ok: false,
      error: t('当前工程「{dirName}」使用浏览器目录句柄，受限于浏览器沙箱无法直接打开系统资源管理器', { dirName: binding.dirName }),
    };
  }
  return {
    ok: false,
    error: t('当前工程保存在浏览器本地数据库（IndexedDB）中，无本地磁盘目录'),
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function supportsProjectExcelDirectory(binding: LocalProjectBinding | null): boolean {
  return Boolean(binding && (binding.backend === 'disk-path' || binding.backend === 'fs-handle'));
}

export async function writeProjectExcelFiles(
  binding: LocalProjectBinding,
  files: ReadonlyArray<{ relPath: string; bytes: Uint8Array }>
): Promise<{ ok: boolean; writtenCount: number; targetDir?: string; error?: string }> {
  try {
    if (binding.backend === 'disk-path') {
      const caps = await detectLocalWorkspaceCapabilities();
      if (caps.runtimeKind === 'tauri') {
        for (const f of files) {
          await tauriInvoke<string>('write_mod_project_excel_file', {
            projectPath: binding.projectPath,
            relPath: f.relPath,
            data: Array.from(f.bytes),
          });
        }
        return { ok: true, writtenCount: files.length, targetDir: `${binding.projectPath}/excel` };
      }
      if (caps.runtimeKind === 'vite-dev') {
        for (const f of files) {
          const res = await fetchFsBridge<{ ok: boolean; error?: string }>(
            '/write-project-excel',
            'POST',
            {
              projectPath: binding.projectPath,
              relPath: f.relPath,
              base64: uint8ToBase64(f.bytes),
            }
          );
          if (!res.ok) throw new Error(res.error || t('写入 Excel 文件失败'));
        }
        return { ok: true, writtenCount: files.length, targetDir: `${binding.projectPath}/excel` };
      }
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) return { ok: false, writtenCount: 0, error: t('找不到本地目录句柄') };
      const granted = await ensureDirHandlePermission(rootHandle, 'readwrite', true);
      if (!granted) return { ok: false, writtenCount: 0, error: t('未获得该本地文件夹的写入权限') };
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, true)
        : rootHandle;
      for (const f of files) {
        const parts = f.relPath.replace(/\\/g, '/').split('/').filter(Boolean);
        const fname = parts.pop();
        if (!fname) continue;
        const dir = parts.length > 0 ? await getSubDirHandle(targetHandle, parts.join('/'), true) : targetHandle;
        const fh = await dir.getFileHandle(fname, { create: true });
        const writable = await fh.createWritable();
        await writable.write(f.bytes as unknown as BufferSource);
        await writable.close();
      }
      return { ok: true, writtenCount: files.length, targetDir: `${binding.dirName}/excel` };
    }

    return { ok: false, writtenCount: 0, error: t('当前工程未绑定本地目录') };
  } catch (err) {
    return {
      ok: false,
      writtenCount: 0,
      error: (err as Error).message || t('导出 Excel 文件失败'),
    };
  }
}

export async function readProjectExcelFiles(
  binding: LocalProjectBinding
): Promise<{
  ok: boolean;
  files: Array<{ name: string; bytes: Uint8Array }>;
  error?: string;
}> {
  try {
    if (binding.backend === 'disk-path') {
      const caps = await detectLocalWorkspaceCapabilities();
      if (caps.runtimeKind === 'tauri') {
        const relPaths = await tauriInvoke<string[]>('list_mod_project_excel_files', {
          projectPath: binding.projectPath,
        });
        const files: Array<{ name: string; bytes: Uint8Array }> = [];
        for (const relPath of relPaths) {
          const arr = await tauriInvoke<number[]>('read_mod_project_excel_file', {
            projectPath: binding.projectPath,
            relPath,
          });
          files.push({ name: relPath, bytes: new Uint8Array(arr) });
        }
        return { ok: true, files };
      }
      if (caps.runtimeKind === 'vite-dev') {
        const listed = await fetchFsBridge<{ ok: boolean; files?: string[]; error?: string }>(
          '/list-project-excel',
          'POST',
          { projectPath: binding.projectPath }
        );
        if (!listed.ok) throw new Error(listed.error || t('扫描 excel 目录失败'));
        const files: Array<{ name: string; bytes: Uint8Array }> = [];
        for (const relPath of listed.files ?? []) {
          const read = await fetchFsBridge<{ ok: boolean; base64?: string; error?: string }>(
            '/read-project-excel',
            'POST',
            { projectPath: binding.projectPath, relPath }
          );
          if (!read.ok || !read.base64) throw new Error(read.error || t('读取 Excel 文件失败'));
          files.push({ name: relPath, bytes: base64ToUint8(read.base64) });
        }
        return { ok: true, files };
      }
    }

    if (binding.backend === 'fs-handle') {
      const rootHandle = await getDirectoryHandle(binding.handleKey);
      if (!rootHandle) return { ok: false, files: [], error: t('找不到本地目录句柄') };
      const granted = await ensureDirHandlePermission(rootHandle, 'read', true);
      if (!granted) return { ok: false, files: [], error: t('未获得该本地文件夹的读取权限') };
      const targetHandle = binding.relativePath
        ? await getSubDirHandle(rootHandle, binding.relativePath, false)
        : rootHandle;
      let excelHandle: FileSystemDirectoryHandle;
      try {
        excelHandle = await targetHandle.getDirectoryHandle('excel');
      } catch {
        return { ok: true, files: [] };
      }
      const files: Array<{ name: string; bytes: Uint8Array }> = [];
      const walkHandle = async (dir: FileSystemDirectoryHandle, prefix: string) => {
        const h = dir as FsHandleExt;
        for await (const ent of h.values()) {
          if (ent.name.startsWith('~$') || ent.name.startsWith('.')) continue;
          const rel = `${prefix}/${ent.name}`;
          if (ent.kind === 'directory') {
            await walkHandle(ent as FileSystemDirectoryHandle, rel);
          } else if (ent.name.toLowerCase().endsWith('.xlsx')) {
            const file = await (ent as FileSystemFileHandle).getFile();
            files.push({ name: rel, bytes: new Uint8Array(await file.arrayBuffer()) });
          }
        }
      };
      await walkHandle(excelHandle, 'excel');
      files.sort((a, b) => a.name.localeCompare(b.name));
      return { ok: true, files };
    }

    return { ok: false, files: [], error: t('当前工程未绑定本地目录') };
  } catch (err) {
    return {
      ok: false,
      files: [],
      error: (err as Error).message || t('读取工程 Excel 文件失败'),
    };
  }
}
