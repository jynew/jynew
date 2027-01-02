import { create } from 'zustand';
import { validateMod } from '../core/mod/validateMod';
import type { ModPackage } from '../core/schema/modSchema';
import { isProtectedModEnvelope, unpackProtectedModEnvelope } from '../core/mod/modProtection';
import {
  BUILTIN_MOD_DESCRIPTORS,
  DEFAULT_BUILD_MOD_KEYS,
  type BuiltinModKey,
} from '../core/store/builtinModsMeta';
import {
  buildEntryFromModPackage,
  parseModSourcePayload,
  rewriteModAssetUrls,
  type ModCatalogEntry,
  type ModSourceConfig,
  type ModSourceState,
  type ModStorePrefs,
  type ResolvedStoreModItem,
} from '../core/store/modSourceSchema';
import {
  isPlayableWorkshopEntry,
  isWorkshopEntryInLibrary,
  STEAM_WORKSHOP_SOURCE_ID,
  type SteamWorkshopActionResult,
  type SteamWorkshopItemState,
  type SteamWorkshopStatus,
} from '../core/store/steamWorkshop';
import {
  clearAssetBlobUrlCache,
  clearStoreEntryCoverCacheForMod,
  listDefaultWorkspaceProjects,
  loadPersistedWorkspaceState,
  pickLocalSourceDirectory,
  readModPackageFromLocalEntry,
  regrantStoredDirHandles,
  savePersistedWorkspaceState,
  scanLocalDirectorySource,
  unhideLocalProjectPathOrDescendants,
} from '../platform/localWorkspace';
import {
  invalidateRegisteredAssetCaches,
  notifyRuntimeAssetContextChanged,
} from '../assets/assetResolver';
import {
  downloadSteamWorkshopItem,
  getSavedCustomSteamWorkshopDir,
  getWorkshopItemStates,
  isSteamWorkshopRuntimeAvailable,
  reconnectSteamWorkshop as reconnectSteamPlatform,
  saveCustomSteamWorkshopDir,
  subscribeSteamWorkshopItem,
  syncSteamWorkshop,
  unsubscribeSteamWorkshopItem,
} from '../platform/steamWorkshop';
import {
  deleteDirectoryHandle,
  listModSources,
  loadStorePrefs,
  saveModSources,
  saveStorePrefs,
} from '../platform/storage';
import { withBasePath } from '../platform/basePath';
import { fetchWithRetry } from '../platform/resilientFetch';
import { t as tr } from '../core/i18n';
import {
  installOrUpdateMod,
  installKeyFor,
  resolveEntryAssetBase,
  type InstalledModRecord,
  type ModInstallProgress,
} from '../core/store/modInstaller';
import {
  deleteInstalledMod,
  getModInstallStorage,
  listInstalledMods,
  requestPersistentModStorage,
} from '../platform/modInstallStore';
import { activateInstalledModAssets } from '../platform/installedModAssets';
import { clearRemoteModAssetRoute, setStreamModAssetRoute } from '../assets/remoteModAssets';
import {
  isDownloadableSourceKind,
  readModLoadMode,
  writeModLoadMode,
  type ModLoadMode,
} from '../platform/modLoadMode';
import type { OfflineCopyResult, OfflineCopySummary } from '../core/store/offlineCopy';
import {
  builtinOfflineManifestUrl,
  canUseWebOfflineCopies,
  deleteWebOfflineCopy,
  ensureWebOfflineUrlsCached,
  installWebOfflineCopy,
  listWebOfflineCopies,
  sharedOfflineManifestUrl,
  syncWebOfflineServing,
} from '../platform/webOfflineCopies';

function collectSiteAssetPathsFromMod(mod: ModPackage): string[] {
  const out = new Set<string>();
  const add = (raw?: string) => {
    if (!raw || typeof raw !== 'string') return;
    const clean = raw.trim().split('#')[0];
    if (!clean.startsWith('/assets/')) return;
    out.add(clean);
    if (/\/scenes\/.+\.glb(?:\?.*)?$/i.test(clean)) {
      const base = clean.split('?')[0].replace(/\.glb$/i, '');
      out.add(`${base}.meta.json`);
      out.add(`${base}.terrain-v1.bin`);
    }
  };
  for (const sc of mod.scenes ?? []) {
    add(sc.sceneGltfUrl);
    add(sc.sceneMetaUrl);
    if (sc.variants) {
      for (const v of Object.values(sc.variants)) {
        add(v?.sceneGltfUrl);
        add(v?.sceneMetaUrl);
      }
    }
  }
  for (const bt of mod.battles ?? []) {
    add(bt.battleSceneGltfUrl);
    add(bt.battleSceneMetaUrl);
  }
  for (const ch of mod.characters ?? []) {
    add(ch.gltfUrl);
  }
  return Array.from(out);
}

/** What the store UI shows about a MOD downloaded in full load mode. */
export interface InstalledModSummary {
  installKey: string;
  sourceId: string;
  modId: string;
  name: string;
  version: string;
  totalBytes: number;
  fileCount: number;
  missingCount: number;
  installedAt: string;
  checkedAt: string;
}

export type ModInstallNotice =
  | { kind: 'installed' | 'updated'; name: string; id: number }
  | { kind: 'offline'; name: string; error: string; id: number }
  | { kind: 'stream-fallback'; name: string; id: number };

function summarizeInstalled(r: InstalledModRecord): InstalledModSummary {
  return {
    installKey: r.installKey,
    sourceId: r.sourceId,
    modId: r.modId,
    name: r.name,
    version: r.version,
    totalBytes: r.totalBytes,
    fileCount: r.files.length,
    missingCount: r.missingFiles.length,
    installedAt: r.installedAt,
    checkedAt: r.checkedAt,
  };
}

let installNoticeSeq = 0;
/** One download per MOD at a time; a second launch waits for the first. */
const installsInFlight = new Map<string, Promise<InstalledModRecord>>();
const webCopiesInFlight = new Map<string, Promise<OfflineCopyResult>>();

export const BUILTIN_SOURCE_ID = 'jyx3-builtin';
export const LOCAL_CUSTOM_SOURCE_ID = 'jyx3-local-custom';
export { STEAM_WORKSHOP_SOURCE_ID };

function getBuildMeta(): {
  bundledMods: BuiltinModKey[];
  defaultSourceUrl: string;
  sourceName: string;
} {
  if (typeof __JYX3_BUILD_CONFIG__ !== 'undefined') {
    return {
      bundledMods: __JYX3_BUILD_CONFIG__.bundledMods,
      defaultSourceUrl: withBasePath(__JYX3_BUILD_CONFIG__.defaultSourceUrl),
      sourceName: __JYX3_BUILD_CONFIG__.sourceName,
    };
  }
  return {
    bundledMods: [...DEFAULT_BUILD_MOD_KEYS],
    defaultSourceUrl: withBasePath('/mods/catalog.json'),
    sourceName: tr('官方内置数据源'),
  };
}

function buildFallbackBuiltinEntries(): ModCatalogEntry[] {
  const { bundledMods } = getBuildMeta();
  const keys = bundledMods.length > 0 ? bundledMods : [...DEFAULT_BUILD_MOD_KEYS];
  return keys.map((key) => {
    const desc = BUILTIN_MOD_DESCRIPTORS[key];
    return {
      id: desc.id,
      slug: desc.slug,
      name: desc.name,
      subtitle: desc.subtitle,
      description: desc.description,
      version: desc.version,
      author: desc.author,
      category: desc.category,
      tags: desc.tags,
      coverUrl: desc.coverUrl ? withBasePath(desc.coverUrl) : undefined,
      logoUrl: desc.logoUrl ? withBasePath(desc.logoUrl) : undefined,
      packageUrl: desc.jsonFile ? withBasePath(`/mods/${desc.jsonFile}`) : undefined,
      featured: desc.featured,
    };
  });
}

function buildLocalEntries(
  customMods: ModPackage[],
  workspaceEntries: ModCatalogEntry[] = []
): ModCatalogEntry[] {
  const out: ModCatalogEntry[] = [];
  const seenIds = new Set<string>();
  for (const w of workspaceEntries) {
    seenIds.add(w.id);
    out.push({
      ...w,
      writable: w.writable ?? true,
      tags: w.tags?.length ? w.tags : [tr('本地工程'), tr('AI友好')],
    });
  }
  for (const mod of customMods) {
    // Allow imported protected test packages to appear alongside an editable local workspace
    // project that shares the same `meta.id`, so authors don't have to remove/hide their source project.
    if (seenIds.has(mod.meta.id) && !mod.protected) continue;
    seenIds.add(mod.meta.id);
    out.push(
      buildEntryFromModPackage(mod, {
        inlinePackage: mod,
        projectFormat: 'storage',
        writable: mod.protected ? false : true,
        protected: mod.protected ? true : undefined,
        category: 'community',
        tags: mod.meta.tags?.length ? mod.meta.tags : [tr('本地自制'), tr('编辑器工程')],
      })
    );
  }
  return out;
}

const resolvedPkgCache = new Map<string, ModPackage>();

export interface SourcePreviewResult {
  ok: boolean;
  sourceName?: string;
  description?: string;
  modsCount?: number;
  modsPreview?: ModCatalogEntry[];
  error?: string;
}

export interface ModInstallOverlayProgress extends ModInstallProgress {
  key: string;
  name: string;
  /** Which preload phase is running: shared engine assets (`core`) or the MOD itself (`mod`). */
  stage?: 'core' | 'mod';
  /** Resolved custom carousel images declared by the MOD (or fallback cover artwork). */
  loadingImages?: string[];
  /** Custom tips cycled on the preload screen. */
  loadingTips?: string[];
  subtitle?: string;
  author?: string;
}

export interface ModStoreState {
  sources: ModSourceState[];
  prefs: ModStorePrefs;
  syncingAll: boolean;
  launchingKey: string | null;

  steamStatus: SteamWorkshopStatus | null;
  steamOnlineAvailable: boolean;
  steamBusyItemId: string | null;
  /** Bumped when a watched Workshop download finishes and the MOD joins the "全部" shelf. */
  workshopReadyNotice: { name: string; id: number } | null;

  initSources: (customMods: ModPackage[]) => Promise<void>;
  syncLocalSource: (customMods: ModPackage[], workspaceEntries?: ModCatalogEntry[]) => void;
  syncLocalWorkspace: (customMods: ModPackage[], refreshLocalDirs?: boolean) => Promise<void>;
  refreshSource: (sourceId: string) => Promise<void>;
  refreshAllSources: (customMods?: ModPackage[]) => Promise<void>;

  /**
   * Refreshes the player's Workshop library (subscribed and installed items only). Browsing the
   * public Workshop lives on the standalone Workshop page (`workshopStore`).
   */
  syncSteamWorkshopSource: (opts?: { customWorkshopDir?: string }) => Promise<void>;
  reconnectSteamWorkshop: () => Promise<SteamWorkshopStatus | null>;
  setSteamCustomWorkshopDir: (dir?: string) => Promise<void>;
  /** Polls download progress of these items until they finish (or the watch times out). */
  watchWorkshopDownloads: (publishedFileIds: string[]) => void;
  subscribeSteamItem: (publishedFileId: string) => Promise<SteamWorkshopActionResult>;
  unsubscribeSteamItem: (publishedFileId: string) => Promise<SteamWorkshopActionResult>;
  downloadSteamItem: (publishedFileId: string) => Promise<SteamWorkshopActionResult>;

  previewRemoteSource: (url: string) => Promise<SourcePreviewResult>;
  previewJsonSource: (rawJson: string) => SourcePreviewResult;
  previewLocalDirSource: (input: {
    localPath?: string;
    fsHandleKey?: string;
    requestPermission?: boolean;
  }) => Promise<SourcePreviewResult>;
  addRemoteSource: (input: {
    name?: string;
    url: string;
    description?: string;
  }) => Promise<{ ok: boolean; error?: string; sourceId?: string }>;
  addInlineJsonSource: (input: {
    name?: string;
    rawJson: string;
    description?: string;
  }) => { ok: boolean; error?: string; sourceId?: string };
  addLocalDirSource: (input: {
    name?: string;
    localPath?: string;
    fsHandleKey?: string;
    description?: string;
  }) => Promise<{ ok: boolean; error?: string; sourceId?: string }>;
  ensureLocalDirSource: (input: {
    name?: string;
    localPath?: string;
    fsHandleKey?: string;
    description?: string;
  }) => Promise<void>;
  authorizeAndRefreshLocalDirSource: (sourceId: string) => Promise<{ ok: boolean; error?: string }>;

  toggleSourceEnabled: (sourceId: string) => void;
  removeSource: (sourceId: string) => void;
  updateSourceMeta: (
    sourceId: string,
    patch: {
      name?: string;
      url?: string;
      description?: string;
      localPath?: string;
      rawJson?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  exportSourcesJson: () => string;
  importSourcesJson: (rawJson: string) => Promise<{ ok: boolean; added: number; error?: string }>;

  toggleFavorite: (modId: string) => void;
  recordPlayed: (modId: string) => void;
  /**
   * Package for a store item. With `forPlay`, also prepares its files for the game: in full load
   * mode a MOD from an online source is downloaded (or updated) first and runs from the local copy.
   */
  resolveModPackage: (item: ResolvedStoreModItem, opts?: { forPlay?: boolean }) => Promise<ModPackage>;

  loadMode: ModLoadMode;
  setLoadMode: (mode: ModLoadMode) => void;
  installProgress: ModInstallOverlayProgress | null;
  installNotice: ModInstallNotice | null;
  installedMods: InstalledModSummary[];
  /** Web only: complete copies of built-in MODs, and of the shared files remote MODs run on. */
  webCopies: OfflineCopySummary[];
  /** Space the web copies take together. */
  webCopiesBytes: number;
  refreshInstalledMods: () => Promise<void>;
  removeInstalledMod: (installKey: string) => Promise<void>;
  removeWebCopy: (manifestUrl: string) => Promise<void>;
  invalidateModCache: (modId?: string) => void;
  setLaunchingKey: (key: string | null) => void;
}

function createBuiltinInitialState(): ModSourceState {
  const buildMeta = getBuildMeta();
  return {
    config: {
      id: BUILTIN_SOURCE_ID,
      name: buildMeta.sourceName,
      kind: 'builtin',
      enabled: true,
      url: buildMeta.defaultSourceUrl,
      description: tr('随包构建包含: {val}', { val: buildMeta.bundledMods
        .map((k) => BUILTIN_MOD_DESCRIPTORS[k]?.name ?? k)
        .join('、') }),
      addedAt: '2026-12-16T00:00:00.000Z',
    },
    status: 'idle',
    mods: buildFallbackBuiltinEntries(),
  };
}

function createLocalSourceState(
  customMods: ModPackage[],
  workspaceEntries: ModCatalogEntry[] = []
): ModSourceState {
  return {
    config: {
      id: LOCAL_CUSTOM_SOURCE_ID,
      name: tr('本地工程工作区'),
      kind: 'local',
      enabled: true,
      description: tr('本地创建的 AI 友好分片 MOD 工程与导入工程'),
      addedAt: '2026-12-16T00:00:00.000Z',
    },
    status: 'ready',
    lastSyncedAt: new Date().toISOString(),
    mods: buildLocalEntries(customMods, workspaceEntries),
  };
}

function createSteamWorkshopInitialState(): ModSourceState {
  const customDir = getSavedCustomSteamWorkshopDir();
  return {
    config: {
      id: STEAM_WORKSHOP_SOURCE_ID,
      name: tr('Steam 创意工坊'),
      kind: 'steam-workshop',
      enabled: true,
      readOnly: true,
      localPath: customDir,
      description: tr('连接 Steam 创意工坊（AppID 2098790），自动整合已订阅、本地已安装与热门工坊作品'),
      addedAt: '2026-12-17T00:00:00.000Z',
    },
    status: 'idle',
    mods: [],
  };
}

function persistUserSources(sources: ModSourceState[]): void {
  const userConfigs = sources
    .map((s) => s.config)
    .filter(
      (c) => c.kind === 'remote' || c.kind === 'inline-json' || c.kind === 'local-dir'
    );
  saveModSources(userConfigs);
  void savePersistedWorkspaceState({ userSources: userConfigs });
}

const WORKSHOP_WATCH_INTERVAL_MS = 2000;
/** Keep polling this long after the last subscribe / download request, even with no progress. */
const WORKSHOP_WATCH_IDLE_MS = 60_000;
const workshopWatch: {
  ids: Set<string>;
  deadline: number;
  timer: ReturnType<typeof setTimeout> | null;
  ticking: boolean;
  lastFullSync: number;
} = { ids: new Set(), deadline: 0, timer: null, ticking: false, lastFullSync: 0 };
let workshopReadySeq = 0;

type ModStoreSet = (
  partial: Partial<ModStoreState> | ((s: ModStoreState) => Partial<ModStoreState>)
) => void;

function patchWorkshopLibraryStates(
  sources: ModSourceState[],
  states: Map<string, SteamWorkshopItemState>
): ModSourceState[] {
  return sources.map((st) => {
    if (st.config.id !== STEAM_WORKSHOP_SOURCE_ID) return st;
    let changed = false;
    const mods = st.mods.map((entry) => {
      const ws = entry.steamWorkshop;
      const next = ws ? states.get(ws.publishedFileId) : undefined;
      if (!ws || !next) return entry;
      changed = true;
      return {
        ...entry,
        steamWorkshop: {
          ...ws,
          subscribed: next.subscribed,
          downloading: next.downloading,
          downloadPending: next.downloadPending,
          needsUpdate: next.needsUpdate,
          downloadBytes: next.downloadBytes ?? undefined,
          downloadTotalBytes: next.downloadTotalBytes ?? undefined,
        },
      };
    });
    return changed ? { ...st, mods } : st;
  });
}

function scheduleWorkshopWatchTick(get: () => ModStoreState, set: ModStoreSet): void {
  workshopWatch.timer = setTimeout(async () => {
    workshopWatch.timer = null;
    const ids = [...workshopWatch.ids];
    if (ids.length === 0) return;
    workshopWatch.ticking = true;
    try {
      await runWorkshopWatchTick(ids, get, set);
    } finally {
      workshopWatch.ticking = false;
    }
  }, WORKSHOP_WATCH_INTERVAL_MS);
}

/**
 * One poll of watched Workshop downloads: patch progress in place, and run a full library sync
 * (which re-inspects the install folder) when an item finishes or newly shows up.
 */
const autoUpdateInFlight = new Set<string>();

function clearWorkshopPkgCache(publishedFileId?: string): void {
  for (const key of resolvedPkgCache.keys()) {
    if (key.startsWith('steam-workshop::')) {
      if (!publishedFileId || key.includes(publishedFileId)) {
        resolvedPkgCache.delete(key);
      }
    }
  }
}

async function runWorkshopWatchTick(
  ids: string[],
  get: () => ModStoreState,
  set: ModStoreSet
): Promise<void> {
  const states = await getWorkshopItemStates(ids);
  if (states.length === 0) {
    // No live Steam session: nothing to poll.
    workshopWatch.ids.clear();
    return;
  }
  const library = get().sources.find((st) => st.config.id === STEAM_WORKSHOP_SOURCE_ID)?.mods ?? [];
  const byId = new Map(library.map((m) => [m.steamWorkshop?.publishedFileId ?? '', m]));
  const stateMap = new Map(states.map((st) => [st.publishedFileId, st]));

  const finished: string[] = [];
  const settled: string[] = [];
  let needsFullSync = false;
  for (const st of states) {
    const known = byId.get(st.publishedFileId)?.steamWorkshop;
    const done = st.installed && !st.downloading && !st.downloadPending && !st.needsUpdate;
    if (!known && st.subscribed) needsFullSync = true;
    if (
      done &&
      (!known || !known.installed || known.downloading || known.downloadPending || known.needsUpdate)
    ) {
      finished.push(st.publishedFileId);
      autoUpdateInFlight.delete(st.publishedFileId);
      clearWorkshopPkgCache(st.publishedFileId);
      needsFullSync = true;
    }
    if (done || !st.subscribed) settled.push(st.publishedFileId);
  }

  set((s) => ({ sources: patchWorkshopLibraryStates(s.sources, stateMap) }));

  // A throttled full sync keeps the settled items watched so the next tick picks them up.
  const runFullSync = needsFullSync && Date.now() - workshopWatch.lastFullSync > 3000;
  if (!needsFullSync || runFullSync) {
    for (const id of settled) workshopWatch.ids.delete(id);
  }
  if (runFullSync) {
    workshopWatch.lastFullSync = Date.now();
    await get().syncSteamWorkshopSource();
    const refreshed = get().sources.find((st) => st.config.id === STEAM_WORKSHOP_SOURCE_ID)?.mods ?? [];
    for (const id of finished) {
      const entry = refreshed.find((m) => m.steamWorkshop?.publishedFileId === id);
      if (entry && isWorkshopEntryInLibrary(entry)) {
        set({ workshopReadyNotice: { name: entry.name, id: ++workshopReadySeq } });
      }
    }
  }

  const busy = states.some((st) => st.downloading || st.downloadPending);
  if (workshopWatch.ids.size > 0 && (busy || Date.now() < workshopWatch.deadline)) {
    scheduleWorkshopWatchTick(get, set);
  } else {
    workshopWatch.ids.clear();
  }
}

/**
 * Browsers drop folder grants when every tab of the site closes, so after reopening the web
 * build (typically right after an update) local-dir sources come back as needs-permission.
 * Re-requesting needs a user gesture: use the first click / key press on the page, once per
 * page load, so Chrome can show its restore prompt with "Allow on every visit" instead of the
 * user having to find the 授权 button in the source manager each time.
 */
let localDirRegrantArmed = false;
function armLocalDirRegrantOnGesture(get: () => ModStoreState): void {
  if (localDirRegrantArmed || typeof window === 'undefined') return;
  localDirRegrantArmed = true;
  const events = ['pointerdown', 'keydown'] as const;
  const onGesture = () => {
    for (const ev of events) window.removeEventListener(ev, onGesture, true);
    const pending = get().sources.filter(
      (st) =>
        st.config.kind === 'local-dir' &&
        st.config.enabled &&
        st.status === 'needs-permission' &&
        Boolean(st.config.fsHandleKey)
    );
    if (pending.length === 0) return;
    void regrantStoredDirHandles(pending.map((st) => st.config.fsHandleKey!)).then((granted) => {
      const grantedKeys = new Set(granted);
      for (const st of pending) {
        if (grantedKeys.has(st.config.fsHandleKey!)) void get().refreshSource(st.config.id);
      }
    });
  };
  for (const ev of events) window.addEventListener(ev, onGesture, true);
}

export const useModStore = create<ModStoreState>((set, get) => ({
  sources: isSteamWorkshopRuntimeAvailable()
    ? [
        createBuiltinInitialState(),
        createSteamWorkshopInitialState(),
        createLocalSourceState([]),
      ]
    : [createBuiltinInitialState(), createLocalSourceState([])],
  prefs: loadStorePrefs(),
  syncingAll: false,
  launchingKey: null,

  steamStatus: null,
  steamOnlineAvailable: false,
  steamBusyItemId: null,
  workshopReadyNotice: null,

  loadMode: readModLoadMode(),
  setLoadMode: (mode) => {
    const next = writeModLoadMode(mode);
    if (next === 'full') void requestPersistentModStorage();
    void syncWebOfflineServing(next);
    set({ loadMode: next });
  },
  installProgress: null,
  installNotice: null,
  installedMods: [],
  webCopies: [],
  webCopiesBytes: 0,
  refreshInstalledMods: async () => {
    const [records, web] = await Promise.all([listInstalledMods(), listWebOfflineCopies()]);
    set({
      installedMods: records
        .map(summarizeInstalled)
        .sort((a, b) => a.name.localeCompare(b.name)),
      webCopies: web.copies,
      webCopiesBytes: web.storedBytes,
    });
  },
  removeInstalledMod: async (installKey) => {
    await deleteInstalledMod(installKey);
    await get().refreshInstalledMods();
  },
  removeWebCopy: async (manifestUrl) => {
    await deleteWebOfflineCopy(manifestUrl);
    await get().refreshInstalledMods();
  },

  initSources: async (customMods) => {
    const initialMode = get().loadMode;
    await syncWebOfflineServing(initialMode).catch(() => {});
    if (initialMode === 'full') {
      void requestPersistentModStorage();
    }
    const persisted = await loadPersistedWorkspaceState();
    const rawSavedConfigs =
      persisted.userSources.length > 0 ? persisted.userSources : listModSources();
    const isDemoPlaceholderSource = (cfg: ModSourceConfig): boolean =>
      cfg.kind === 'inline-json' &&
      Boolean(
        cfg.rawJson?.includes('"sourceId": "community-demo-source"') ||
          cfg.rawJson?.includes('https://example.com/mods/feihu/')
      );
    const savedUserConfigs = rawSavedConfigs.filter((cfg) => !isDemoPlaceholderSource(cfg));
    if (savedUserConfigs.length !== rawSavedConfigs.length || persisted.userSources.length > 0) {
      saveModSources(savedUserConfigs);
      if (savedUserConfigs.length !== rawSavedConfigs.length) {
        void savePersistedWorkspaceState({ userSources: savedUserConfigs });
      }
    }
    const userStates: ModSourceState[] = savedUserConfigs.map((cfg) => {
      if (cfg.kind === 'inline-json' && cfg.rawJson) {
        try {
          const parsed = parseModSourcePayload(JSON.parse(cfg.rawJson), undefined, cfg.name);
          if (parsed.ok) {
            return {
              config: cfg,
              status: 'ready',
              lastSyncedAt: new Date().toISOString(),
              mods: parsed.catalog.mods,
            };
          }
        } catch {
          // handled below
        }
      }
      return {
        config: cfg,
        status: cfg.enabled ? 'idle' : 'idle',
        mods: [],
      };
    });

    const steamSource = isSteamWorkshopRuntimeAvailable()
      ? [createSteamWorkshopInitialState()]
      : [];

    set({
      sources: [
        createBuiltinInitialState(),
        ...steamSource,
        ...userStates,
        createLocalSourceState(customMods),
      ],
      prefs: loadStorePrefs(),
    });

    await get().refreshAllSources(customMods);
  },

  syncLocalSource: (customMods, workspaceEntries = []) => {
    set((s) => {
      const idx = s.sources.findIndex((st) => st.config.id === LOCAL_CUSTOM_SOURCE_ID);
      const nextLocal = createLocalSourceState(customMods, workspaceEntries);
      if (idx < 0) {
        return { sources: [...s.sources, nextLocal] };
      }
      const next = [...s.sources];
      next[idx] = {
        ...nextLocal,
        config: {
          ...nextLocal.config,
          enabled: s.sources[idx].config.enabled,
        },
      };
      return { sources: next };
    });
  },

  syncLocalWorkspace: async (customMods, refreshLocalDirs = true) => {
    const workspaceEntries = await listDefaultWorkspaceProjects();
    get().syncLocalSource(customMods, workspaceEntries);
    if (refreshLocalDirs) {
      const localDirs = get().sources.filter(
        (s) => s.config.kind === 'local-dir' && s.config.enabled
      );
      await Promise.all(localDirs.map((s) => get().refreshSource(s.config.id)));
    }
  },

  refreshSource: async (sourceId) => {
    const target = get().sources.find((s) => s.config.id === sourceId);
    if (!target) return;
    const { config } = target;

    if (config.kind === 'local') {
      return;
    }

    if (config.kind === 'steam-workshop') {
      await get().syncSteamWorkshopSource();
      return;
    }

    if (config.kind === 'local-dir') {
      set((s) => ({
        sources: s.sources.map((st) =>
          st.config.id === sourceId ? { ...st, status: 'loading', error: undefined } : st
        ),
      }));
      const scan = await scanLocalDirectorySource(config, { requestPermission: false });
      const upgradedDiskPath = scan.resolvedLocalPath;
      if (upgradedDiskPath && config.fsHandleKey) {
        void deleteDirectoryHandle(config.fsHandleKey);
      }
      set((s) => {
        const next = s.sources.map((st) =>
          st.config.id === sourceId
            ? {
                ...st,
                config: upgradedDiskPath
                  ? {
                      ...st.config,
                      localPath: upgradedDiskPath,
                      fsHandleKey: undefined,
                      description: scan.description || upgradedDiskPath,
                    }
                  : st.config,
                status: scan.status,
                error: scan.error,
                lastSyncedAt: new Date().toISOString(),
                mods: scan.mods,
              }
            : st
        );
        if (upgradedDiskPath) {
          persistUserSources(next);
        }
        return { sources: next };
      });
      if (scan.status === 'needs-permission' && !scan.handleMissing) {
        armLocalDirRegrantOnGesture(get);
      }
      clearAssetBlobUrlCache();
      invalidateRegisteredAssetCaches();
      for (const m of scan.mods) {
        clearStoreEntryCoverCacheForMod(m.id);
        get().invalidateModCache(m.id);
      }
      notifyRuntimeAssetContextChanged();
      return;
    }

    if (config.kind === 'inline-json') {
      try {
        const raw = JSON.parse(config.rawJson ?? '{}');
        const res = parseModSourcePayload(raw, undefined, config.name);
        set((s) => ({
          sources: s.sources.map((st) =>
            st.config.id === sourceId
              ? {
                  ...st,
                  status: res.ok ? 'ready' : 'error',
                  error: res.ok ? undefined : res.error,
                  lastSyncedAt: new Date().toISOString(),
                  mods: res.ok ? res.catalog.mods : [],
                }
              : st
          ),
        }));
      } catch (err) {
        set((s) => ({
          sources: s.sources.map((st) =>
            st.config.id === sourceId
              ? {
                  ...st,
                  status: 'error',
                  error: tr('JSON 解析失败: {message}', { message: (err as Error).message }),
                }
              : st
          ),
        }));
      }
      return;
    }

    const url = config.url?.trim();
    if (!url || typeof fetch === 'undefined') return;

    set((s) => ({
      sources: s.sources.map((st) =>
        st.config.id === sourceId ? { ...st, status: 'loading', error: undefined } : st
      ),
    }));

    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const resp = await fetchWithRetry(url, { cache: 'no-cache' }, { retries: 3, timeoutMs: 20_000 });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} ${resp.statusText}`);
      }
      const json = (await resp.json()) as unknown;
      const parsed = parseModSourcePayload(json, url, config.name);
      if (!parsed.ok) {
        throw new Error(parsed.error);
      }
      const latencyMs = Math.round(
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
      );
      if (parsed.singleModPackage) {
        resolvedPkgCache.set(`${sourceId}::${parsed.singleModPackage.meta.id}`, parsed.singleModPackage);
      }
      set((s) => ({
        sources: s.sources.map((st) =>
          st.config.id === sourceId
            ? {
                ...st,
                config:
                  config.kind === 'builtin'
                    ? {
                        ...st.config,
                        name: parsed.catalog.sourceName || st.config.name,
                        description: parsed.catalog.description || st.config.description,
                      }
                    : st.config,
                status: 'ready',
                error: undefined,
                latencyMs,
                lastSyncedAt: new Date().toISOString(),
                mods: parsed.catalog.mods,
              }
            : st
        ),
      }));
    } catch (err) {
      const msg = (err as Error).message || tr('拉取失败');
      set((s) => ({
        sources: s.sources.map((st) => {
          if (st.config.id !== sourceId) return st;
          // Builtin source keeps fallback list even when catalog fetch isn't available (e.g. unit tests)
          if (config.kind === 'builtin') {
            return {
              ...st,
              status: 'ready',
              error: undefined,
              mods:
                st.mods.length > 0 ? st.mods : buildFallbackBuiltinEntries(),
            };
          }
          return {
            ...st,
            status: 'error',
            error: msg,
          };
        }),
      }));
      // Full load mode: MODs already downloaded from this source stay listed and playable offline.
      if (get().loadMode === 'full' && isDownloadableSourceKind(config.kind)) {
        const offlineEntries = (await listInstalledMods())
          .filter((r) => r.sourceId === sourceId)
          .map((r) => r.entry);
        if (offlineEntries.length > 0) {
          set((s) => ({
            sources: s.sources.map((st) =>
              st.config.id === sourceId && st.mods.length === 0 ? { ...st, mods: offlineEntries } : st
            ),
          }));
        }
      }
    }
  },

  refreshAllSources: async (customMods) => {
    set({ syncingAll: true });
    try {
      const targets = get().sources.filter(
        (s) => s.config.kind === 'builtin' || (s.config.enabled && s.config.kind !== 'local')
      );
      const tasks: Array<Promise<unknown>> = targets.map((t) => get().refreshSource(t.config.id));
      if (customMods) {
        tasks.push(get().syncLocalWorkspace(customMods, false));
      }
      await Promise.all(tasks);
    } finally {
      set({ syncingAll: false });
    }
  },

  syncSteamWorkshopSource: async (opts) => {
    if (!isSteamWorkshopRuntimeAvailable()) return;
    const customWorkshopDir =
      opts?.customWorkshopDir !== undefined
        ? opts.customWorkshopDir
        : getSavedCustomSteamWorkshopDir();

    set((s) => ({
      sources: s.sources.map((st) =>
        st.config.id === STEAM_WORKSHOP_SOURCE_ID
          ? { ...st, status: 'loading', error: undefined }
          : st
      ),
    }));

    const applySyncResult = (
      response: NonNullable<Awaited<ReturnType<typeof syncSteamWorkshop>>>['response'],
      entries: ModCatalogEntry[],
      allowAutoDownload: boolean
    ) => {
      clearWorkshopPkgCache();
      set((s) => ({
        steamStatus: response.status,
        steamOnlineAvailable: response.onlineAvailable || s.steamOnlineAvailable,
        sources: s.sources.map((st) =>
          st.config.id === STEAM_WORKSHOP_SOURCE_ID
            ? {
                ...st,
                config: {
                  ...st.config,
                  localPath: response.status.customWorkshopDir ?? response.status.workshopDirs[0],
                },
                status: 'ready',
                error: undefined,
                lastSyncedAt: new Date().toISOString(),
                mods: entries,
              }
            : st
        ),
      }));
      const watchIds = new Set<string>();
      for (const e of entries) {
        const ws = e.steamWorkshop;
        if (!ws || !ws.subscribed) continue;
        if (ws.downloading || ws.downloadPending) {
          watchIds.add(ws.publishedFileId);
        } else if (
          allowAutoDownload &&
          response.onlineAvailable &&
          ws.installed &&
          ws.needsUpdate &&
          (ws.compatibility === 'jyx3-directory' || ws.compatibility === 'jyx3-single-file') &&
          !autoUpdateInFlight.has(ws.publishedFileId)
        ) {
          autoUpdateInFlight.add(ws.publishedFileId);
          watchIds.add(ws.publishedFileId);
          void downloadSteamWorkshopItem(ws.publishedFileId)
            .catch(() => {
              autoUpdateInFlight.delete(ws.publishedFileId);
            });
        }
      }
      if (watchIds.size > 0) get().watchWorkshopDownloads(Array.from(watchIds));
    };

    try {
      // Phase 1 (#row353): show locally subscribed/downloaded Workshop MODs immediately (<100ms)
      // without waiting for Steam Web API (which can stall 8-12s on slow/blocked networks).
      const localFast = await syncSteamWorkshop({
        includeBrowse: false,
        customWorkshopDir,
        localOnly: true,
      });
      if (localFast) {
        applySyncResult(localFast.response, localFast.entries, false);
      }

      // Phase 2: hydrate online metadata (preview URLs, tags, updates) in the background.
      const onlinePromise = syncSteamWorkshop({
        includeBrowse: false,
        customWorkshopDir,
        localOnly: false,
      })
        .then((synced) => {
          if (synced) applySyncResult(synced.response, synced.entries, true);
        })
        .catch(() => {
          // Keep the local snapshot already displayed in the Store Hub.
        });
      if (!localFast) {
        await onlinePromise;
      }
    } catch (err) {
      const msg = (err as Error).message || tr('同步 Steam 创意工坊失败');
      set((s) => ({
        sources: s.sources.map((st) =>
          st.config.id === STEAM_WORKSHOP_SOURCE_ID
            ? { ...st, status: 'error', error: msg }
            : st
        ),
      }));
    }
  },

  reconnectSteamWorkshop: async () => {
    if (!isSteamWorkshopRuntimeAvailable()) return null;
    const status = await reconnectSteamPlatform();
    if (status) {
      set({ steamStatus: status });
      await get().syncSteamWorkshopSource();
    }
    return status;
  },

  setSteamCustomWorkshopDir: async (dir) => {
    saveCustomSteamWorkshopDir(dir);
    await get().syncSteamWorkshopSource({ customWorkshopDir: dir?.trim() || undefined });
  },

  watchWorkshopDownloads: (publishedFileIds) => {
    if (!isSteamWorkshopRuntimeAvailable()) return;
    for (const id of publishedFileIds) workshopWatch.ids.add(id);
    workshopWatch.deadline = Math.max(workshopWatch.deadline, Date.now() + WORKSHOP_WATCH_IDLE_MS);
    // A running tick reschedules itself when it is done.
    if (workshopWatch.timer === null && !workshopWatch.ticking) scheduleWorkshopWatchTick(get, set);
  },

  subscribeSteamItem: async (publishedFileId) => {
    set({ steamBusyItemId: publishedFileId });
    try {
      const res = await subscribeSteamWorkshopItem(publishedFileId);
      if (res.ok) {
        get().watchWorkshopDownloads([publishedFileId]);
        await get().syncSteamWorkshopSource();
      }
      return res;
    } finally {
      set({ steamBusyItemId: null });
    }
  },

  unsubscribeSteamItem: async (publishedFileId) => {
    set({ steamBusyItemId: publishedFileId });
    try {
      const res = await unsubscribeSteamWorkshopItem(publishedFileId);
      if (res.ok) {
        workshopWatch.ids.delete(publishedFileId);
        // Steam applies the unsubscribe asynchronously; drop it from the library right away.
        set((s) => ({
          sources: s.sources.map((st) =>
            st.config.id === STEAM_WORKSHOP_SOURCE_ID
              ? {
                  ...st,
                  mods: st.mods.filter((m) => m.steamWorkshop?.publishedFileId !== publishedFileId),
                }
              : st
          ),
        }));
      }
      return res;
    } finally {
      set({ steamBusyItemId: null });
    }
  },

  downloadSteamItem: async (publishedFileId) => {
    set({ steamBusyItemId: publishedFileId });
    try {
      const res = await downloadSteamWorkshopItem(publishedFileId);
      if (res.ok) {
        get().watchWorkshopDownloads([publishedFileId]);
        await get().syncSteamWorkshopSource();
      }
      return res;
    } finally {
      set({ steamBusyItemId: null });
    }
  },

  previewRemoteSource: async (url) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return { ok: false, error: tr('请输入数据源 URL 地址') };
    try {
      const parsedUrl = new URL(
        cleanUrl,
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
      );
      const resp = await fetchWithRetry(parsedUrl.href, { cache: 'no-cache' }, { retries: 2, timeoutMs: 20_000 });
      if (!resp.ok) {
        return { ok: false, error: tr('请求失败: HTTP {status}', { status: resp.status }) };
      }
      const json = (await resp.json()) as unknown;
      const res = parseModSourcePayload(json, parsedUrl.href);
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        sourceName: res.catalog.sourceName,
        description: res.catalog.description,
        modsCount: res.catalog.mods.length,
        modsPreview: res.catalog.mods,
      };
    } catch (err) {
      return {
        ok: false,
        error: tr('无法读取远程源（请检查地址及 CORS 设置）: {message}', { message: (err as Error).message }),
      };
    }
  },

  previewJsonSource: (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      const res = parseModSourcePayload(parsed);
      if (!res.ok) return { ok: false, error: res.error };
      return {
        ok: true,
        sourceName: res.catalog.sourceName,
        description: res.catalog.description,
        modsCount: res.catalog.mods.length,
        modsPreview: res.catalog.mods,
      };
    } catch (err) {
      return { ok: false, error: tr('JSON 语法错误: {message}', { message: (err as Error).message }) };
    }
  },

  previewLocalDirSource: async ({ localPath, fsHandleKey, requestPermission }) => {
    const tempCfg: ModSourceConfig = {
      id: 'preview',
      name: tr('本地目录'),
      kind: 'local-dir',
      enabled: true,
      localPath: localPath?.trim() || undefined,
      fsHandleKey,
      addedAt: new Date().toISOString(),
    };
    const scan = await scanLocalDirectorySource(tempCfg, {
      requestPermission,
      ignoreHidden: true,
    });
    if (!scan.ok) {
      return { ok: false, error: scan.error || tr('无法读取本地目录') };
    }
    return {
      ok: true,
      sourceName: scan.sourceName,
      description: scan.description,
      modsCount: scan.mods.length,
      modsPreview: scan.mods,
    };
  },

  addRemoteSource: async ({ name, url, description }) => {
    const cleanUrl = url.trim();
    if (!cleanUrl) return { ok: false, error: tr('请输入有效 URL') };
    const prev = await get().previewRemoteSource(cleanUrl);
    if (!prev.ok) return { ok: false, error: prev.error };

    const id = `src_remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg: ModSourceConfig = {
      id,
      name: name?.trim() || prev.sourceName || tr('远程 MOD 数据源'),
      kind: 'remote',
      enabled: true,
      url: cleanUrl,
      description: description?.trim() || prev.description || '',
      addedAt: new Date().toISOString(),
    };
    const nextState: ModSourceState = {
      config: cfg,
      status: 'ready',
      lastSyncedAt: new Date().toISOString(),
      mods: prev.modsPreview ?? [],
    };
    set((s) => {
      const next = [...s.sources, nextState];
      persistUserSources(next);
      return { sources: next };
    });
    return { ok: true, sourceId: id };
  },

  addInlineJsonSource: ({ name, rawJson, description }) => {
    const prev = get().previewJsonSource(rawJson);
    if (!prev.ok) return { ok: false, error: prev.error };
    const id = `src_json_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg: ModSourceConfig = {
      id,
      name: name?.trim() || prev.sourceName || tr('自定义 JSON 源'),
      kind: 'inline-json',
      enabled: true,
      rawJson,
      description: description?.trim() || prev.description || '',
      addedAt: new Date().toISOString(),
    };
    const nextState: ModSourceState = {
      config: cfg,
      status: 'ready',
      lastSyncedAt: new Date().toISOString(),
      mods: prev.modsPreview ?? [],
    };
    set((s) => {
      const next = [...s.sources, nextState];
      persistUserSources(next);
      return { sources: next };
    });
    return { ok: true, sourceId: id };
  },

  addLocalDirSource: async ({ name, localPath, fsHandleKey, description }) => {
    const cleanPath = localPath?.trim() || undefined;
    if (!cleanPath && !fsHandleKey) {
      return { ok: false, error: tr('请指定本地目录路径或授权本地文件夹') };
    }
    if (cleanPath) {
      unhideLocalProjectPathOrDescendants(cleanPath);
    }
    const prev = await get().previewLocalDirSource({
      localPath: cleanPath,
      fsHandleKey,
      requestPermission: true,
    });
    if (!prev.ok) return { ok: false, error: prev.error };

    const id = `src_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg: ModSourceConfig = {
      id,
      name: name?.trim() || prev.sourceName || tr('本地 MOD 目录源'),
      kind: 'local-dir',
      enabled: true,
      localPath: cleanPath,
      fsHandleKey,
      description: description?.trim() || prev.description || '',
      addedAt: new Date().toISOString(),
    };
    const nextState: ModSourceState = {
      config: cfg,
      status: 'ready',
      lastSyncedAt: new Date().toISOString(),
      mods: prev.modsPreview ?? [],
    };
    set((s) => {
      const next = [...s.sources, nextState];
      persistUserSources(next);
      return { sources: next };
    });
    return { ok: true, sourceId: id };
  },

  ensureLocalDirSource: async ({ name, localPath, fsHandleKey, description }) => {
    const cleanPath = localPath?.trim() || undefined;
    if (!cleanPath && !fsHandleKey) return;
    if (cleanPath) {
      unhideLocalProjectPathOrDescendants(cleanPath);
    }
    const existing = get().sources.find(
      (s) =>
        s.config.kind === 'local-dir' &&
        ((cleanPath && s.config.localPath?.toLowerCase() === cleanPath.toLowerCase()) ||
          (fsHandleKey && s.config.fsHandleKey === fsHandleKey))
    );
    if (existing) {
      await get().refreshSource(existing.config.id);
      return;
    }
    await get().addLocalDirSource({ name, localPath: cleanPath, fsHandleKey, description });
  },

  authorizeAndRefreshLocalDirSource: async (sourceId) => {
    const target = get().sources.find((s) => s.config.id === sourceId);
    if (!target || target.config.kind !== 'local-dir') {
      return { ok: false, error: tr('数据源不是本地目录源') };
    }
    let nextConfig: ModSourceConfig = target.config;
    let configChanged = false;
    let scan = await scanLocalDirectorySource(target.config, { requestPermission: true });

    if (scan.resolvedLocalPath) {
      if (target.config.fsHandleKey) {
        void deleteDirectoryHandle(target.config.fsHandleKey);
      }
      nextConfig = {
        ...target.config,
        localPath: scan.resolvedLocalPath,
        fsHandleKey: undefined,
        description: scan.description || scan.resolvedLocalPath,
      };
      configChanged = true;
    } else if (!scan.ok && (scan.handleMissing || scan.status === 'needs-permission')) {
      // Handle missing/expired in IndexedDB -> open directory picker so user can actually re-bind the folder!
      const picked = await pickLocalSourceDirectory();
      if (!picked.ok || (!picked.handleKey && !picked.localPath)) {
        return { ok: false, error: picked.error || scan.error || tr('重新授权已取消') };
      }
      if (target.config.fsHandleKey && target.config.fsHandleKey !== picked.handleKey) {
        void deleteDirectoryHandle(target.config.fsHandleKey);
      }
      nextConfig = picked.localPath
        ? {
            ...target.config,
            name: target.config.name || picked.name || tr('本地目录'),
            localPath: picked.localPath,
            fsHandleKey: undefined,
            description: picked.localPath,
          }
        : {
            ...target.config,
            name: target.config.name || picked.name || tr('本地目录'),
            localPath: undefined,
            fsHandleKey: picked.handleKey,
            description: tr('本地授权目录: {name}', { name: picked.name || target.config.name }),
          };
      configChanged = true;
      scan = await scanLocalDirectorySource(nextConfig, { requestPermission: true });
    }

    set((s) => {
      const next = s.sources.map((st) =>
        st.config.id === sourceId
          ? {
              ...st,
              config: nextConfig,
              status: scan.status,
              error: scan.error,
              lastSyncedAt: new Date().toISOString(),
              mods: scan.mods,
            }
          : st
      );
      if (configChanged) {
        persistUserSources(next);
      }
      return { sources: next };
    });
    if (scan.ok) {
      clearAssetBlobUrlCache();
      invalidateRegisteredAssetCaches();
      for (const m of scan.mods) {
        clearStoreEntryCoverCacheForMod(m.id);
        get().invalidateModCache(m.id);
      }
      notifyRuntimeAssetContextChanged();
    }
    return scan.ok ? { ok: true } : { ok: false, error: scan.error };
  },

  toggleSourceEnabled: (sourceId) => {
    set((s) => {
      const next = s.sources.map((st) =>
        st.config.id === sourceId
          ? { ...st, config: { ...st.config, enabled: !st.config.enabled } }
          : st
      );
      persistUserSources(next);
      return { sources: next };
    });
  },

  removeSource: (sourceId) => {
    set((s) => {
      const target = s.sources.find((st) => st.config.id === sourceId);
      if (
        !target ||
        target.config.kind === 'builtin' ||
        target.config.kind === 'local' ||
        target.config.kind === 'steam-workshop'
      ) {
        return s;
      }
      if (target.config.fsHandleKey) {
        void deleteDirectoryHandle(target.config.fsHandleKey);
      }
      const next = s.sources.filter((st) => st.config.id !== sourceId);
      persistUserSources(next);
      return { sources: next };
    });
    // MODs downloaded from a removed source are no longer reachable from the store: free the space.
    void listInstalledMods().then(async (records) => {
      const own = records.filter((r) => r.sourceId === sourceId);
      for (const r of own) await deleteInstalledMod(r.installKey);
      if (own.length > 0) await get().refreshInstalledMods();
    });
  },

  updateSourceMeta: async (sourceId, patch) => {
    const target = get().sources.find((s) => s.config.id === sourceId);
    if (!target) return { ok: false, error: tr('数据源不存在') };

    let parsedInlineMods: ModCatalogEntry[] | undefined;
    if (patch.rawJson !== undefined && target.config.kind === 'inline-json') {
      const trimmedJson = patch.rawJson.trim();
      if (!trimmedJson) return { ok: false, error: tr('JSON 内容不能为空') };
      try {
        const parsed = parseModSourcePayload(
          JSON.parse(trimmedJson) as unknown,
          undefined,
          patch.name?.trim() || target.config.name
        );
        if (!parsed.ok) return { ok: false, error: parsed.error };
        parsedInlineMods = parsed.catalog.mods;
      } catch {
        return { ok: false, error: tr('JSON 解析失败，请检查语法') };
      }
    }

    if (patch.url !== undefined && target.config.kind === 'remote') {
      const cleanUrl = patch.url.trim();
      if (!cleanUrl) return { ok: false, error: tr('请输入有效 URL') };
    }

    set((s) => {
      const next = s.sources.map((st) =>
        st.config.id === sourceId
          ? {
              ...st,
              ...(parsedInlineMods
                ? {
                    mods: parsedInlineMods,
                    status: 'ready' as const,
                    error: undefined,
                    lastSyncedAt: new Date().toISOString(),
                  }
                : {}),
              config: {
                ...st.config,
                ...(patch.name !== undefined ? { name: patch.name.trim() || st.config.name } : {}),
                ...(patch.url !== undefined ? { url: patch.url.trim() } : {}),
                ...(patch.localPath !== undefined
                  ? { localPath: patch.localPath.trim() || undefined }
                  : {}),
                ...(patch.rawJson !== undefined ? { rawJson: patch.rawJson.trim() } : {}),
                ...(patch.description !== undefined
                  ? { description: patch.description.trim() }
                  : {}),
              },
            }
          : st
      );
      persistUserSources(next);
      return { sources: next };
    });
    if (patch.url !== undefined && target.config.kind === 'remote') {
      await get().refreshSource(sourceId);
    } else if (patch.localPath !== undefined && target.config.kind === 'local-dir') {
      const nextLocalPath = patch.localPath.trim();
      if (nextLocalPath) {
        unhideLocalProjectPathOrDescendants(nextLocalPath);
      }
      await get().refreshSource(sourceId);
    }
    return { ok: true };
  },

  exportSourcesJson: () => {
    const userSources = get()
      .sources.map((s) => s.config)
      .filter(
        (c) => c.kind === 'remote' || c.kind === 'inline-json' || c.kind === 'local-dir'
      );
    return JSON.stringify(
      {
        schemaVersion: '1.0.0',
        exportedAt: new Date().toISOString(),
        sources: userSources,
      },
      null,
      2
    );
  },

  importSourcesJson: async (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson) as { sources?: unknown } | unknown[];
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray((parsed as { sources?: unknown }).sources)
          ? ((parsed as { sources: unknown[] }).sources)
          : null;
      if (!list) {
        return { ok: false, added: 0, error: tr('订阅表 JSON 格式无效，需包含 sources 数组') };
      }

      const existingUrls = new Set(
        get()
          .sources.map((s) => s.config.url)
          .filter(Boolean)
      );
      let added = 0;
      const toRefresh: string[] = [];

      set((s) => {
        const next = [...s.sources];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const rec = item as Partial<ModSourceConfig>;
          if (rec.kind === 'remote' && rec.url && !existingUrls.has(rec.url)) {
            const id = `src_remote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            next.push({
              config: {
                id,
                name: rec.name || tr('导入的远程数据源'),
                kind: 'remote',
                enabled: rec.enabled !== false,
                url: rec.url,
                description: rec.description || '',
                addedAt: rec.addedAt || new Date().toISOString(),
              },
              status: 'idle',
              mods: [],
            });
            existingUrls.add(rec.url);
            toRefresh.push(id);
            added++;
          } else if (rec.kind === 'inline-json' && rec.rawJson) {
            const prev = get().previewJsonSource(rec.rawJson);
            if (prev.ok) {
              const id = `src_json_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
              next.push({
                config: {
                  id,
                  name: rec.name || prev.sourceName || tr('导入的 JSON 数据源'),
                  kind: 'inline-json',
                  enabled: rec.enabled !== false,
                  rawJson: rec.rawJson,
                  description: rec.description || prev.description || '',
                  addedAt: rec.addedAt || new Date().toISOString(),
                },
                status: 'ready',
                lastSyncedAt: new Date().toISOString(),
                mods: prev.modsPreview ?? [],
              });
              added++;
            }
          } else if (rec.kind === 'local-dir' && (rec.localPath || rec.fsHandleKey)) {
            const existsLocal = next.some(
              (s) =>
                s.config.kind === 'local-dir' &&
                ((rec.localPath &&
                  s.config.localPath?.toLowerCase() === rec.localPath.toLowerCase()) ||
                  (rec.fsHandleKey && s.config.fsHandleKey === rec.fsHandleKey))
            );
            if (existsLocal) continue;
            const id = `src_local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            next.push({
              config: {
                id,
                name: rec.name || tr('导入的本地目录源'),
                kind: 'local-dir',
                enabled: rec.enabled !== false,
                localPath: rec.localPath,
                fsHandleKey: rec.fsHandleKey,
                description: rec.description || '',
                addedAt: rec.addedAt || new Date().toISOString(),
              },
              status: 'idle',
              mods: [],
            });
            toRefresh.push(id);
            added++;
          }
        }
        persistUserSources(next);
        return { sources: next };
      });

      await Promise.all(toRefresh.map((id) => get().refreshSource(id)));
      return { ok: true, added };
    } catch (err) {
      return { ok: false, added: 0, error: tr('解析失败: {message}', { message: (err as Error).message }) };
    }
  },

  toggleFavorite: (modId) => {
    set((s) => {
      const exists = s.prefs.favorites.includes(modId);
      const favorites = exists
        ? s.prefs.favorites.filter((id) => id !== modId)
        : [...s.prefs.favorites, modId];
      const prefs = { ...s.prefs, favorites };
      saveStorePrefs(prefs);
      return { prefs };
    });
  },

  recordPlayed: (modId) => {
    set((s) => {
      const prefs: ModStorePrefs = {
        ...s.prefs,
        recentPlayed: {
          ...s.prefs.recentPlayed,
          [modId]: new Date().toISOString(),
        },
      };
      saveStorePrefs(prefs);
      return { prefs };
    });
  },

  resolveModPackage: async (item, opts) => {
    const cacheKey = `${item.sourceId}::${item.entry.id}`;
    const forPlay = Boolean(opts?.forPlay);
    const downloadable = isDownloadableSourceKind(item.sourceKind);
    if (forPlay && !downloadable) clearRemoteModAssetRoute(item.entry.id);

    const sourceUrl = downloadable
      ? get().sources.find((st) => st.config.id === item.sourceId)?.config.url
      : undefined;
    const resolveOverlayImageUrl = (raw?: string): string | null => {
      const trimmed = raw?.trim();
      if (!trimmed) return null;
      if (/^(https?:|blob:|data:)/i.test(trimmed)) return trimmed;
      if (trimmed.startsWith('/')) return withBasePath(trimmed);
      if (downloadable) {
        try {
          return new URL(trimmed, resolveEntryAssetBase(item.entry, sourceUrl)).href;
        } catch {
          return null;
        }
      }
      return withBasePath(trimmed);
    };
    const rawLoadingImages =
      item.entry.loadingImages?.length
        ? item.entry.loadingImages
        : item.entry.inlinePackage?.meta.loadingImages?.length
          ? item.entry.inlinePackage.meta.loadingImages
          : undefined;
    const overlayLoadingImages = rawLoadingImages
      ? Array.from(
          new Set(
            rawLoadingImages
              .map(resolveOverlayImageUrl)
              .filter((u): u is string => Boolean(u))
          )
        )
      : undefined;
    const fallbackCover = resolveOverlayImageUrl(
      item.entry.coverUrl ?? item.entry.inlinePackage?.jyx2Meta?.titleBgUrl
    );
    const overlayMeta = {
      key: item.key,
      name: item.entry.name,
      subtitle: item.entry.subtitle || undefined,
      author: item.entry.author || undefined,
      loadingImages:
        overlayLoadingImages && overlayLoadingImages.length > 0
          ? overlayLoadingImages
          : fallbackCover
            ? [fallbackCover]
            : undefined,
      loadingTips:
        item.entry.loadingTips?.length
          ? item.entry.loadingTips
          : item.entry.inlinePackage?.meta.loadingTips?.length
            ? item.entry.inlinePackage.meta.loadingTips
            : undefined,
    };

    const willDownloadRemote = forPlay && downloadable && get().loadMode === 'full';

    // Web, full mode: download the built-in MOD whole (or, for a remote MOD, the page and shared
    // engine assets it runs on) before playing; the service worker then serves it from there.
    if (forPlay && get().loadMode === 'full' && canUseWebOfflineCopies()) {
      const builtinManifest =
        item.sourceKind === 'builtin' && item.entry.packageUrl
          ? builtinOfflineManifestUrl(item.entry.packageUrl)
          : null;
      // Also preload shared engine assets (motion.bin, head/*, models/*, vfx/*, weapons/*) for
      // locally imported `.zip`/`.jyx3mod.json` MODs in full mode (Row 351 mobile web preload).
      const manifestUrl = builtinManifest ?? sharedOfflineManifestUrl();
      if (manifestUrl) {
        const noticeName = builtinManifest ? item.entry.name : tr('游戏公共资源');
        const stage: 'core' | 'mod' = builtinManifest ? 'mod' : 'core';
        let pending = webCopiesInFlight.get(manifestUrl);
        if (!pending) {
          pending = (async () => {
            try {
              const result = await installWebOfflineCopy({
                manifestUrl,
                name: noticeName,
                onProgress: (p) => set({ installProgress: { ...p, ...overlayMeta, stage } }),
              });
              if (result.status === 'installed' || result.status === 'updated') {
                set({ installNotice: { kind: result.status, name: noticeName, id: ++installNoticeSeq } });
              } else if (result.status === 'offline') {
                set({ installNotice: { kind: 'offline', name: noticeName, error: result.error, id: ++installNoticeSeq } });
              } else if (result.status === 'unsupported') {
                set({ installNotice: { kind: 'stream-fallback', name: noticeName, id: ++installNoticeSeq } });
              }
              return result;
            } finally {
              if (!willDownloadRemote) set({ installProgress: null });
              webCopiesInFlight.delete(manifestUrl);
            }
          })();
          webCopiesInFlight.set(manifestUrl, pending);
        }
        try {
          const result = await pending;
          if (result.status === 'updated') resolvedPkgCache.delete(cacheKey);
        } catch (err) {
          // A built-in MOD that cannot be downloaded cannot be played offline either: say why.
          // Remote MODs only lose their offline engine assets, so they still start.
          if (builtinManifest) {
            set({ installProgress: null });
            throw err;
          }
          console.warn('[JYX3] shared assets download failed', err);
        }
        void get().refreshInstalledMods();
      }
    }

    const prefetchExtraSiteAssets = async (pkg: ModPackage): Promise<ModPackage> => {
      if (forPlay && item.sourceKind !== 'builtin' && get().loadMode === 'full' && canUseWebOfflineCopies()) {
        const extraPaths = collectSiteAssetPathsFromMod(pkg);
        if (extraPaths.length > 0) {
          await ensureWebOfflineUrlsCached(extraPaths);
        }
      }
      return pkg;
    };

    if (willDownloadRemote) {
      const installKey = installKeyFor(item.sourceId, item.entry.id);
      let pending = installsInFlight.get(installKey);
      if (!pending) {
        pending = (async () => {
          try {
            const result = await installOrUpdateMod({
              sourceId: item.sourceId,
              entry: item.entry,
              sourceUrl,
              storage: getModInstallStorage(),
              onProgress: (p) => set({ installProgress: { ...p, ...overlayMeta, stage: 'mod' } }),
            });
            if (result.status === 'installed' || result.status === 'updated') {
              set({ installNotice: { kind: result.status, name: result.record.name, id: ++installNoticeSeq } });
            } else if (result.status === 'offline') {
              set({
                installNotice: {
                  kind: 'offline',
                  name: result.record.name,
                  error: result.error,
                  id: ++installNoticeSeq,
                },
              });
            }
            return result.record;
          } finally {
            set({ installProgress: null });
            installsInFlight.delete(installKey);
          }
        })();
        installsInFlight.set(installKey, pending);
      }
      const record = await pending;
      void get().refreshInstalledMods();
      await activateInstalledModAssets(record);
      return prefetchExtraSiteAssets(record.package);
    }
    if (item.sourceKind === 'steam-workshop') {
      if (item.entry.projectPath && isPlayableWorkshopEntry(item.entry)) {
        const loaded = await readModPackageFromLocalEntry(item.entry, { forPlay });
        const rw = rewriteModAssetUrls(loaded.mod, item.entry.assetBaseUrl);
        resolvedPkgCache.set(cacheKey, rw);
        return prefetchExtraSiteAssets(rw);
      }
      if (item.entry.steamWorkshop?.compatibility === 'legacy-jyx2') {
        throw new Error(
          tr('【{name}】为初代 Unity 版工坊模组，暂不支持在《群侠传，启动！》中直接运行', { name: item.entry.name })
        );
      }
      throw new Error(
        tr('【{name}】尚未在本地完成下载安装，请先在 Steam 订阅并等待下载完成', { name: item.entry.name })
      );
    }
    if (
      (item.sourceKind === 'local' || item.sourceKind === 'local-dir') &&
      (item.entry.projectPath || item.entry.fsHandleKey)
    ) {
      const loaded = await readModPackageFromLocalEntry(item.entry, { forPlay });
      const rw = rewriteModAssetUrls(loaded.mod, item.entry.assetBaseUrl);
      resolvedPkgCache.set(cacheKey, rw);
      return prefetchExtraSiteAssets(rw);
    }
    const streamSourceUrl = downloadable
      ? get().sources.find((st) => st.config.id === item.sourceId)?.config.url
      : undefined;
    const withStreamRoute = async (pkg: ModPackage): Promise<ModPackage> => {
      if (forPlay && downloadable) {
        setStreamModAssetRoute(pkg.meta.id, resolveEntryAssetBase(item.entry, streamSourceUrl));
      }
      return prefetchExtraSiteAssets(pkg);
    };
    if (item.entry.inlinePackage) {
      const rw = rewriteModAssetUrls(item.entry.inlinePackage, item.entry.assetBaseUrl);
      resolvedPkgCache.set(cacheKey, rw);
      return withStreamRoute(rw);
    }
    const cached = resolvedPkgCache.get(cacheKey);
    if (cached) return withStreamRoute(cached);

    if (!item.entry.packageUrl) {
      throw new Error(tr('MOD【{name}】缺少 packageUrl 或内嵌数据包', { name: item.entry.name }));
    }
    let resp: Response;
    try {
      resp = await fetchWithRetry(withBasePath(item.entry.packageUrl), undefined, {
        retries: 3,
        timeoutMs: 45_000,
      });
    } catch (err) {
      // Offline: a MOD downloaded in full load mode can still be inspected, exported or cloned.
      if (downloadable) {
        const record = await getModInstallStorage().getRecord(installKeyFor(item.sourceId, item.entry.id));
        if (record) {
          if (forPlay) await activateInstalledModAssets(record);
          return record.package;
        }
      }
      throw err;
    }
    if (!resp.ok) {
      throw new Error(tr('下载 MOD 包失败: HTTP {status}', { status: resp.status }));
    }
    const rawJson = await resp.json();
    let rawPkg: ModPackage;
    if (isProtectedModEnvelope(rawJson)) {
      const unpacked = unpackProtectedModEnvelope(rawJson, { forEdit: false });
      if (!unpacked.ok) throw new Error(unpacked.error);
      rawPkg = unpacked.mod;
    } else {
      rawPkg = rawJson as ModPackage;
    }
    const report = validateMod(rawPkg);
    if (!report.valid) {
      throw new Error(tr('MOD 校验失败: {message}', { message: report.errors[0]?.message ?? tr('格式无效') }));
    }
    const rewritten = rewriteModAssetUrls(rawPkg, item.entry.assetBaseUrl);
    resolvedPkgCache.set(cacheKey, rewritten);
    return withStreamRoute(rewritten);
  },

  invalidateModCache: (modId) => {
    if (!modId) {
      resolvedPkgCache.clear();
      return;
    }
    for (const key of resolvedPkgCache.keys()) {
      if (key.endsWith(`::${modId}`)) {
        resolvedPkgCache.delete(key);
      }
    }
  },

  setLaunchingKey: (key) => set({ launchingKey: key }),
}));

export function collectEnabledStoreMods(
  sources: ModSourceState[],
  prefs: ModStorePrefs,
  saveCountsByModId: Record<string, number>
): ResolvedStoreModItem[] {
  const favSet = new Set(prefs.favorites);
  const out: ResolvedStoreModItem[] = [];
  const seenKeys = new Map<string, number>();
  for (const src of sources) {
    if (!src.config.enabled) continue;
    for (const entry of src.mods) {
      // Workshop items reach the shelf only once subscribed and fully downloaded.
      if (src.config.kind === 'steam-workshop' && !isWorkshopEntryInLibrary(entry)) continue;
      const baseKey = entry.projectPath
        ? `${src.config.id}::${entry.id}::${entry.projectPath}`
        : `${src.config.id}::${entry.id}`;
      const dup = seenKeys.get(baseKey) ?? 0;
      seenKeys.set(baseKey, dup + 1);
      out.push({
        key: dup === 0 ? baseKey : `${baseKey}#${dup}`,
        sourceId: src.config.id,
        sourceName: src.config.name,
        sourceKind: src.config.kind,
        entry,
        isFavorite: favSet.has(entry.id),
        saveCount: saveCountsByModId[entry.id] ?? 0,
        lastPlayedAt: prefs.recentPlayed[entry.id],
      });
    }
  }
  return out;
}
