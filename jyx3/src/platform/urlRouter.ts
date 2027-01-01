import { setActiveModI18nContext, subscribeI18n, t, tMod } from '../core/i18n';
import {
  buildRouteBrowserUrl,
  formatAppRouteHash,
  isMajorRouteTransition,
  parseAppRoute,
  type AppRoute,
  type RouteEditorTab,
} from '../core/navigation/appRoute';
import { BACK_GESTURE_EVENT } from '../core/navigation/backGesture';
import type { ModPackage } from '../core/schema/modSchema';
import { BUILTIN_MOD_DESCRIPTORS, parseSelectedModKeys } from '../core/store/builtinModsMeta';
import { canEditStoreMod, type ResolvedStoreModItem } from '../core/store/modSourceSchema';
import { createBlankMod } from '../data/blankMod';
import { isTauriRuntime } from './storage';
import {
  buildStoreItemBinding,
  openLocalProjectFromPath,
  readModPackageFromLocalEntry,
  setActiveModAssetContext,
  type LocalProjectBinding,
} from './localWorkspace';
import { useEditorStore } from '../store/editorStore';
import {
  useGameStore,
  type ActiveModOrigin,
  type GameRuntimeState,
} from '../store/gameStore';
import { collectEnabledStoreMods, LOCAL_CUSTOM_SOURCE_ID, useModStore } from '../store/modStore';

const LIVE_PLAY_SESSION_KEY = 'jyx3_live_play_session_v1';
const APP_BASE_TITLE = '《群侠传，启动！》';

export interface LivePlaySessionSnapshot {
  version: 1;
  modId: string;
  projectPath?: string;
  sourceId?: string;
  fromEditor?: boolean;
  savedAt: string;
  playtimeSec: number;
  runtime: GameRuntimeState;
}

export function saveLivePlaySession(snapshot: LivePlaySessionSnapshot): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(LIVE_PLAY_SESSION_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

export function loadLivePlaySession(
  modId: string,
  projectPath?: string
): LivePlaySessionSnapshot | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(LIVE_PLAY_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LivePlaySessionSnapshot;
    if (!parsed || parsed.version !== 1 || !parsed.runtime) return null;
    if (parsed.modId !== modId) return null;
    if (
      projectPath &&
      parsed.projectPath &&
      parsed.projectPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() !==
        projectPath.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearLivePlaySession(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(LIVE_PLAY_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function getInitialAppRoute(): AppRoute {
  if (typeof window === 'undefined') return { mode: 'store' };
  return parseAppRoute(window.location.hash, window.location.search);
}

/**
 * Derives the current canonical `AppRoute` from live Zustand store states.
 */
export function deriveAppRouteFromStores(): AppRoute {
  const gs = useGameStore.getState();
  const es = useEditorStore.getState();

  if (gs.appMode === 'assets') {
    return { mode: 'assets' };
  }

  if (gs.appMode === 'workshop') {
    return { mode: 'workshop' };
  }

  if (gs.appMode === 'editor') {
    const binding = es.activeProject ?? gs.activeModOrigin?.binding ?? null;
    return {
      mode: 'editor',
      modId: es.mod.meta.id,
      tab: es.activeTab as RouteEditorTab,
      sceneId:
        es.activeTab === 'scene' || (es.activeTab === 'battlefield' && es.battlefieldTargetMode === 'scene')
          ? es.selectedSceneId || undefined
          : undefined,
      battleId:
        (es.activeTab === 'battlefield' && es.battlefieldTargetMode === 'battle') ||
        es.activeTab === 'battles'
          ? es.selectedBattleId || undefined
          : undefined,
      scriptKey: es.activeTab === 'events' ? es.selectedLuaScriptKey || undefined : undefined,
      sourceId: gs.activeModOrigin?.sourceId,
      projectPath: binding?.backend === 'disk-path' ? binding.projectPath : undefined,
      fsHandleKey: binding?.backend === 'fs-handle' ? binding.handleKey : undefined,
      fsRelativePath: binding?.backend === 'fs-handle' ? binding.relativePath : undefined,
      backend: binding?.backend,
    };
  }

  if (gs.appMode === 'title') {
    const binding = gs.activeModOrigin?.binding;
    return {
      mode: 'title',
      modId: gs.activeMod.meta.id,
      sourceId: gs.activeModOrigin?.sourceId,
      projectPath: binding?.backend === 'disk-path' ? binding.projectPath : undefined,
    };
  }

  if (gs.appMode === 'playing') {
    const binding = gs.returnToEditorAfterTest
      ? (es.activeProject ?? gs.activeModOrigin?.binding)
      : gs.activeModOrigin?.binding;
    return {
      mode: 'playing',
      modId: gs.activeMod.meta.id,
      sceneId: gs.runtime?.sceneId || undefined,
      sourceId: gs.activeModOrigin?.sourceId,
      projectPath: binding?.backend === 'disk-path' ? binding.projectPath : undefined,
      fromEditor: gs.returnToEditorAfterTest ? true : undefined,
    };
  }

  return { mode: 'store' };
}

function updateDocumentTitle(route: AppRoute): void {
  if (typeof document === 'undefined') return;
  const gs = useGameStore.getState();
  const es = useEditorStore.getState();
  const baseTitle = t(APP_BASE_TITLE);

  if (route.mode === 'assets') {
    document.title = `${t('资产中心')} · ${baseTitle}`;
    return;
  }
  if (route.mode === 'workshop') {
    document.title = `${t('Steam 创意工坊')} · ${baseTitle}`;
    return;
  }
  if (route.mode === 'editor') {
    const name = tMod(es.mod.meta.name) || route.modId;
    document.title = `${t('编辑')} · ${name} · ${baseTitle}`;
    return;
  }
  if (route.mode === 'title') {
    const name = tMod(gs.activeMod.meta.name) || route.modId;
    document.title = `${name} · ${baseTitle}`;
    return;
  }
  if (route.mode === 'playing') {
    const name = tMod(gs.activeMod.meta.name) || route.modId;
    const sc = gs.getCurrentScene();
    document.title = sc ? `${name} - ${tMod(sc.name)} · ${baseTitle}` : `${name} · ${baseTitle}`;
    return;
  }
  document.title = baseTitle;
}

function findMatchingStoreItem(opts: {
  modId: string;
  sourceId?: string;
  projectPath?: string;
  fsHandleKey?: string;
  fsRelativePath?: string;
  localOnly?: boolean;
}): ResolvedStoreModItem | null {
  const modSt = useModStore.getState();
  const allItems = collectEnabledStoreMods(modSt.sources, modSt.prefs, {});
  const pool = opts.localOnly
    ? allItems.filter(
        (it) => it.sourceKind === 'local' || it.sourceKind === 'local-dir' || it.entry.writable
      )
    : allItems;

  if (opts.projectPath) {
    const targetPath = opts.projectPath.toLowerCase();
    const byPath = pool.find((it) => it.entry.projectPath?.toLowerCase() === targetPath);
    if (byPath) return byPath;
  }

  if (opts.fsHandleKey) {
    const byFs = pool.find(
      (it) =>
        it.entry.fsHandleKey === opts.fsHandleKey &&
        (it.entry.fsRelativePath || '') === (opts.fsRelativePath || '')
    );
    if (byFs) return byFs;
  }

  let normalizedId = opts.modId.toLowerCase();
  try {
    const [resolvedKey] = parseSelectedModKeys(opts.modId, []);
    if (resolvedKey) {
      normalizedId = BUILTIN_MOD_DESCRIPTORS[resolvedKey].id.toLowerCase();
    }
  } catch {
    // keep raw modId
  }

  if (opts.sourceId) {
    const bySourceAndId = pool.find(
      (it) =>
        it.sourceId === opts.sourceId &&
        (it.entry.id.toLowerCase() === normalizedId ||
          it.entry.slug?.toLowerCase() === normalizedId)
    );
    if (bySourceAndId) return bySourceAndId;
  }

  const byId = pool.find(
    (it) =>
      it.entry.id.toLowerCase() === normalizedId ||
      it.entry.slug?.toLowerCase() === normalizedId ||
      it.entry.name.toLowerCase() === normalizedId
  );
  return byId ?? null;
}

async function resolvePlayableModForRoute(opts: {
  modId: string;
  sourceId?: string;
  projectPath?: string;
}): Promise<{ mod: ModPackage; origin: ActiveModOrigin; binding?: LocalProjectBinding } | null> {
  // 1. Direct disk path first (works even for directories outside default workspace)
  if (opts.projectPath) {
    const diskRes = await openLocalProjectFromPath(opts.projectPath, {
      recordRecent: false,
      optional: true,
    });
    if (diskRes.ok && diskRes.mod && diskRes.binding) {
      const matched = findMatchingStoreItem({
        modId: diskRes.mod.meta.id,
        projectPath: diskRes.binding.backend === 'disk-path' ? diskRes.binding.projectPath : opts.projectPath,
        sourceId: opts.sourceId,
      });
      return {
        mod: diskRes.mod,
        binding: diskRes.binding,
        origin: {
          sourceKind: matched?.sourceKind ?? 'local',
          sourceId: matched?.sourceId ?? opts.sourceId ?? LOCAL_CUSTOM_SOURCE_ID,
          sourceName: matched?.sourceName ?? t('本地工程工作区'),
          writable: true,
          binding: diskRes.binding,
        },
      };
    }
  }

  // 2. Store catalog match (built-in, remote, local-dir, local browser-idb)
  const matched = findMatchingStoreItem({
    modId: opts.modId,
    sourceId: opts.sourceId,
    projectPath: opts.projectPath,
  });
  if (matched) {
    const pkg = await useModStore.getState().resolveModPackage(matched, { forPlay: true });
    const binding = buildStoreItemBinding(matched, pkg.meta.id);
    return {
      mod: pkg,
      binding,
      origin: {
        sourceKind: matched.sourceKind,
        sourceId: matched.sourceId,
        sourceName: matched.sourceName,
        writable: matched.entry.writable,
        binding,
      },
    };
  }

  // 3. Fallback: customMods stored in IndexedDB
  const customMatch = useGameStore
    .getState()
    .customMods.find((m) => m.meta.id.toLowerCase() === opts.modId.toLowerCase());
  if (customMatch) {
    const binding: LocalProjectBinding = {
      backend: 'browser-idb',
      modId: customMatch.meta.id,
      format: 'storage',
    };
    return {
      mod: customMatch,
      binding,
      origin: {
        sourceKind: 'local',
        sourceId: LOCAL_CUSTOM_SOURCE_ID,
        sourceName: t('本地工程工作区'),
        writable: true,
        binding,
      },
    };
  }

  return null;
}

/**
 * Read-only catalog MOD (built-in / remote) opened straight from an editor link: load it as a
 * preview with no project binding and a non-writable origin. The editor shows a preview banner
 * and routes Save to "clone to local" instead of writing anywhere.
 */
async function resolveReadOnlyPreviewForRoute(
  route: Extract<AppRoute, { mode: 'editor' }>
): Promise<{ mod: ModPackage; binding: null; origin: ActiveModOrigin } | null> {
  if (route.projectPath || route.fsHandleKey) {
    return null;
  }
  const item = findMatchingStoreItem({ modId: route.modId, sourceId: route.sourceId });
  if (!item || canEditStoreMod(item)) {
    return null;
  }
  const mod = await useModStore.getState().resolveModPackage(item, { forPlay: true });
  return {
    mod,
    binding: null,
    origin: {
      sourceKind: item.sourceKind,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      writable: false,
    },
  };
}

async function resolveEditorProjectForRoute(
  route: Extract<AppRoute, { mode: 'editor' }>
): Promise<{ mod: ModPackage; binding: LocalProjectBinding | null; origin: ActiveModOrigin } | null> {
  // 1. Direct disk path
  if (route.projectPath) {
    const diskRes = await openLocalProjectFromPath(route.projectPath, {
      recordRecent: false,
      optional: true,
    });
    if (diskRes.ok && diskRes.mod && diskRes.binding) {
      const matched = findMatchingStoreItem({
        modId: diskRes.mod.meta.id,
        projectPath: route.projectPath,
        sourceId: route.sourceId,
        localOnly: true,
      });
      return {
        mod: diskRes.mod,
        binding: diskRes.binding,
        origin: {
          sourceKind: matched?.sourceKind ?? 'local',
          sourceId: matched?.sourceId ?? route.sourceId ?? LOCAL_CUSTOM_SOURCE_ID,
          sourceName: matched?.sourceName ?? t('本地工程工作区'),
          writable: true,
          binding: diskRes.binding,
        },
      };
    }
  }

  // 2. Local entry in store (workspace disk, local-dir, fs-handle, or browser-idb)
  const localItem = findMatchingStoreItem({
    modId: route.modId,
    sourceId: route.sourceId,
    projectPath: route.projectPath,
    fsHandleKey: route.fsHandleKey,
    fsRelativePath: route.fsRelativePath,
    localOnly: true,
  });
  if (localItem) {
    const loaded = await readModPackageFromLocalEntry(localItem.entry);
    return {
      mod: loaded.mod,
      binding: loaded.binding,
      origin: {
        sourceKind: localItem.sourceKind,
        sourceId: localItem.sourceId,
        sourceName: localItem.sourceName,
        writable: true,
        binding: loaded.binding,
      },
    };
  }

  // 3. Stored browser-idb custom mod
  const customMatch = useGameStore
    .getState()
    .customMods.find((m) => m.meta.id.toLowerCase() === route.modId.toLowerCase());
  if (customMatch) {
    const binding: LocalProjectBinding = {
      backend: 'browser-idb',
      modId: customMatch.meta.id,
      format: 'storage',
    };
    return {
      mod: customMatch,
      binding,
      origin: {
        sourceKind: 'local',
        sourceId: LOCAL_CUSTOM_SOURCE_ID,
        sourceName: t('本地工程工作区'),
        writable: true,
        binding,
      },
    };
  }

  // 4. Read-only catalog MOD (built-in / remote): open it as a read-only preview, so a shared
  // link such as `#/editor/xiastart-roguelike` lands in the editor.
  const preview = await resolveReadOnlyPreviewForRoute(route);
  if (preview) {
    return preview;
  }

  // 5. Blank in-memory editor template
  if (/^custom-blank-mod(-[a-z0-9]+)?$/.test(route.modId)) {
    const blank = createBlankMod(route.modId);
    return {
      mod: blank,
      binding: null,
      origin: {
        sourceKind: 'local',
        sourceId: LOCAL_CUSTOM_SOURCE_ID,
        sourceName: t('本地工程工作区'),
        writable: true,
      },
    };
  }

  return null;
}

let isApplyingUrlRoute = false;
let lastSyncedRoute: AppRoute | null = null;
let lastSyncedHash = '';
let urlSyncStarted = false;

function applyEditorSubState(route: Extract<AppRoute, { mode: 'editor' }>, mod: ModPackage): void {
  const es = useEditorStore.getState();
  if (route.tab) {
    es.setActiveTab(route.tab);
  }
  if (route.battleId && mod.battles.some((b) => b.id === route.battleId)) {
    es.setSelectedBattleId(route.battleId);
    if (route.tab === 'battlefield') {
      es.setBattlefieldTargetMode('battle');
    }
  } else if (route.tab === 'battlefield' && route.sceneId) {
    es.setBattlefieldTargetMode('scene');
  }
  if (route.sceneId && mod.scenes.some((sc) => sc.id === route.sceneId)) {
    es.setSelectedSceneId(route.sceneId);
  }
  if (
    route.scriptKey &&
    mod.scripts &&
    Object.prototype.hasOwnProperty.call(mod.scripts, route.scriptKey)
  ) {
    es.setSelectedLuaScriptKey(route.scriptKey);
  }
}

/**
 * Restores app state to match `route`. Safe to run on initial boot (reload)
 * as well as on browser Back/Forward (`popstate` / `hashchange`).
 */
export async function applyRouteToStores(route: AppRoute): Promise<void> {
  isApplyingUrlRoute = true;
  const gs = useGameStore.getState();
  try {
    if (route.mode === 'store') {
      if (gs.appMode !== 'store') {
        gs.exitToStore();
      }
      return;
    }

    if (route.mode === 'assets') {
      gs.setAppMode('assets');
      return;
    }

    if (route.mode === 'workshop') {
      // The Workshop needs the desktop Steam bridge; the web build stays on the hub.
      if (isTauriRuntime()) {
        gs.setAppMode('workshop');
      } else if (gs.appMode !== 'store') {
        gs.exitToStore();
      }
      return;
    }

    if (route.mode === 'title') {
      // Fast-path if already loaded on this exact MOD
      const sameMod =
        gs.activeMod.meta.id === route.modId &&
        (!route.projectPath ||
          (gs.activeModOrigin?.binding?.backend === 'disk-path' &&
            gs.activeModOrigin.binding.projectPath.toLowerCase() ===
              route.projectPath.toLowerCase()));
      if (sameMod && (gs.appMode === 'title' || gs.appMode === 'playing')) {
        if (gs.appMode !== 'title') {
          gs.exitToTitle();
        }
        return;
      }

      useGameStore.setState({ loadingMod: true });
      const resolved = await resolvePlayableModForRoute(route);
      if (!resolved) {
        gs.exitToStore();
        gs.pushToast(t('未找到 MOD「{modId}」，已返回 MOD 广场', { modId: route.modId }), 'warn');
        return;
      }
      setActiveModAssetContext(resolved.binding ?? null, resolved.mod.meta.id);
      await setActiveModI18nContext(resolved.mod.meta.id, resolved.mod.locales, resolved.mod.uiTerms);
      gs.launchModFromStore(resolved.mod, 'title', resolved.origin);
      useModStore.getState().recordPlayed(resolved.mod.meta.id);
      return;
    }

    if (route.mode === 'playing') {
      // Fast-path: never tear down an active playing session for this MOD even if route.sceneId lags.
      if (
        gs.appMode === 'playing' &&
        gs.activeMod.meta.id === route.modId &&
        gs.runtime
      ) {
        return;
      }

      useGameStore.setState({ loadingMod: true });
      const resolved = await resolvePlayableModForRoute(route);
      if (!resolved) {
        gs.exitToStore();
        gs.pushToast(t('未找到可游玩的 MOD「{modId}」，已返回 MOD 广场', { modId: route.modId }), 'warn');
        return;
      }

      if (route.fromEditor) {
        useEditorStore.getState().loadProjectIntoEditor(resolved.mod, resolved.binding ?? null);
      }

      setActiveModAssetContext(resolved.binding ?? null, resolved.mod.meta.id);
      await setActiveModI18nContext(resolved.mod.meta.id, resolved.mod.locales, resolved.mod.uiTerms);
      useModStore.getState().recordPlayed(resolved.mod.meta.id);

      const snapshot = loadLivePlaySession(resolved.mod.meta.id, route.projectPath);
      if (snapshot) {
        gs.restoreRuntimeSession(resolved.mod, snapshot.runtime, {
          origin: resolved.origin,
          fromEditor: Boolean(route.fromEditor || snapshot.fromEditor),
          playtimeSec: snapshot.playtimeSec,
        });
      } else if (route.fromEditor) {
        gs.launchModFromStore(resolved.mod, 'title', resolved.origin);
        gs.startNewGame(undefined, true, route.sceneId);
      } else {
        // Never silently start a Level-1 new game on a stale/reloaded #/play URL without a snapshot.
        gs.launchModFromStore(resolved.mod, 'title', resolved.origin);
      }
      return;
    }

    if (route.mode === 'editor') {
      const es = useEditorStore.getState();
      const sameProject =
        gs.appMode === 'editor' &&
        es.mod.meta.id === route.modId &&
        (!route.projectPath ||
          (es.activeProject?.backend === 'disk-path' &&
            es.activeProject.projectPath.toLowerCase() === route.projectPath.toLowerCase()));
      if (sameProject) {
        applyEditorSubState(route, es.mod);
        return;
      }

      useGameStore.setState({ loadingMod: true });
      const resolved = await resolveEditorProjectForRoute(route);
      if (!resolved) {
        gs.exitToStore();
        gs.pushToast(t('未找到可编辑的本地工程「{modId}」，已返回 MOD 广场', { modId: route.modId }), 'warn');
        return;
      }
      setActiveModAssetContext(resolved.binding, resolved.mod.meta.id);
      await setActiveModI18nContext(resolved.mod.meta.id, resolved.mod.locales, resolved.mod.uiTerms);
      useEditorStore.getState().loadProjectIntoEditor(resolved.mod, resolved.binding);
      gs.launchModFromStore(resolved.mod, 'editor', resolved.origin);
      applyEditorSubState(route, resolved.mod);
      useModStore.getState().recordPlayed(resolved.mod.meta.id);
    }
  } finally {
    useGameStore.setState({ loadingMod: false });
    isApplyingUrlRoute = false;
    // Canonicalize URL immediately after restoring
    const canonical = deriveAppRouteFromStores();
    syncUrlNow(canonical, 'replace');
  }
}

function syncUrlNow(route: AppRoute, mode: 'auto' | 'replace' = 'auto'): void {
  if (typeof window === 'undefined') return;
  const nextHash = formatAppRouteHash(route);
  const nextUrl = buildRouteBrowserUrl(window.location.pathname, window.location.search, route);
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;

  updateDocumentTitle(route);

  if (nextUrl === currentUrl && nextHash === lastSyncedHash) {
    lastSyncedRoute = route;
    return;
  }

  const shouldPush = mode === 'auto' && isMajorRouteTransition(lastSyncedRoute, route);
  lastSyncedRoute = route;
  lastSyncedHash = nextHash;

  try {
    if (shouldPush) {
      window.history.pushState(null, '', nextUrl);
    } else {
      const state = route.mode === 'playing' && playBackGuardArmed ? { jyx3PlayGuard: true } : null;
      window.history.replaceState(state, '', nextUrl);
    }
  } catch {
    // Ignore restricted history API contexts
  }
}

/**
 * Starts reactive store -> URL hash sync, live play session snapshotting,
 * and browser Back/Forward (`popstate` / `hashchange`) navigation.
 * Idempotent: safe to call once after initial persistence hydration completes.
 */
let playBackGuardArmed = false;

/**
 * While a game runs, keep one extra history entry on top of it so Back pops that entry (a
 * `popstate` the game can answer) instead of leaving the game or the site.
 */
function armPlayBackGuard(force: boolean): void {
  if (playBackGuardArmed && !force) return;
  playBackGuardArmed = true;
  try {
    window.history.pushState({ jyx3PlayGuard: true }, '', lastSyncedHash || window.location.href);
  } catch {
    // Ignore restricted history API contexts
  }
}

export function startAppUrlSync(): void {
  if (typeof window === 'undefined' || urlSyncStarted) return;
  urlSyncStarted = true;

  let playSnapshotTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSavedSceneId = '';

  const flushPlaySnapshot = () => {
    if (playSnapshotTimer) {
      clearTimeout(playSnapshotTimer);
      playSnapshotTimer = null;
    }
    const gs = useGameStore.getState();
    const es = useEditorStore.getState();
    if (gs.appMode !== 'playing' || !gs.runtime) return;
    const binding = gs.returnToEditorAfterTest
      ? (es.activeProject ?? gs.activeModOrigin?.binding)
      : gs.activeModOrigin?.binding;
    saveLivePlaySession({
      version: 1,
      modId: gs.activeMod.meta.id,
      projectPath: binding?.backend === 'disk-path' ? binding.projectPath : undefined,
      sourceId: gs.activeModOrigin?.sourceId,
      fromEditor: gs.returnToEditorAfterTest || undefined,
      savedAt: new Date().toISOString(),
      playtimeSec: Math.max(0, Math.round((Date.now() - gs.runtime.startedAtMs) / 1000)),
      runtime: gs.runtime,
    });
  };

  const onStoreUpdate = () => {
    const gs = useGameStore.getState();
    if (!gs.routeHydrated || isApplyingUrlRoute) return;

    const nextRoute = deriveAppRouteFromStores();
    syncUrlNow(nextRoute, 'auto');

    if (gs.appMode === 'playing' && gs.runtime) {
      armPlayBackGuard(false);
      if (gs.runtime.sceneId !== lastSavedSceneId) {
        lastSavedSceneId = gs.runtime.sceneId;
        flushPlaySnapshot();
      } else if (!playSnapshotTimer) {
        playSnapshotTimer = setTimeout(flushPlaySnapshot, 400);
      }
    } else {
      playBackGuardArmed = false;
      lastSavedSceneId = '';
      if (playSnapshotTimer) {
        clearTimeout(playSnapshotTimer);
        playSnapshotTimer = null;
      }
      if (
        gs.appMode === 'store' ||
        gs.appMode === 'workshop' ||
        gs.appMode === 'title' ||
        gs.appMode === 'editor'
      ) {
        clearLivePlaySession();
      }
    }
  };

  useGameStore.subscribe(onStoreUpdate);
  useEditorStore.subscribe(onStoreUpdate);
  subscribeI18n(() => {
    updateDocumentTitle(deriveAppRouteFromStores());
  });

  const onHistoryChange = (e: Event) => {
    const gs = useGameStore.getState();
    if (!gs.routeHydrated || isApplyingUrlRoute) return;
    const currentHash = window.location.hash;
    const playing = gs.appMode === 'playing' && Boolean(gs.runtime);
    const parsed = parseAppRoute(window.location.hash, window.location.search);
    // Back/forward must NEVER drop or reset a running game (including stale same-MOD ?scene= entries).
    if (e.type === 'popstate' && playing && lastSyncedHash) {
      armPlayBackGuard(true);
      window.dispatchEvent(new Event(BACK_GESTURE_EVENT));
      return;
    }
    if (
      e.type === 'hashchange' &&
      playing &&
      lastSyncedHash &&
      parsed.mode === 'playing' &&
      parsed.modId === gs.activeMod.meta.id &&
      currentHash !== lastSyncedHash
    ) {
      try {
        window.history.replaceState(playBackGuardArmed ? { jyx3PlayGuard: true } : null, '', lastSyncedHash);
      } catch {
        // Ignore restricted history API contexts
      }
      return;
    }
    if (currentHash === lastSyncedHash) return;
    void applyRouteToStores(parsed);
  };

  window.addEventListener('popstate', onHistoryChange);
  window.addEventListener('hashchange', onHistoryChange);
  window.addEventListener('pagehide', flushPlaySnapshot);
  window.addEventListener('beforeunload', flushPlaySnapshot);

  // Sync canonical URL & title for the hydrated initial state
  onStoreUpdate();
}
