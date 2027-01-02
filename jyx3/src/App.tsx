import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyRouteToStores,
  getInitialAppRoute,
  startAppUrlSync,
} from './platform/urlRouter';
import { useEditorStore } from './store/editorStore';
import { useGameStore } from './store/gameStore';
import { StudioLoadingScreen, type StudioBootStage } from './ui/editor/StudioLoadingScreen';
import { GameControls } from './ui/game/controls/Controls';
import './ui/game/ink.css';
import { ModScriptTrustModal } from './ui/game/ModScriptTrustModal';
import { ModInstallStatus } from './ui/store/ModInstallStatus';
import { ModEnginePermissionModal } from './ui/game/ModEnginePermissionModal';
import { TitleScreen } from './ui/game/TitleScreen';
import { ModStoreHub } from './ui/store/ModStoreHub';
import { useT } from './ui/common/useI18n';
import { SoftwareCursorOverlay } from './ui/common/SoftwareCursorOverlay';
import { ChunkErrorBoundary, importWithRetry, lazyWithRetry } from './platform/lazyWithRetry';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  useRuntimeAssetVersion,
} from './assets/assetResolver';
import { withBasePath } from './platform/basePath';

const LazyEditorShell = lazyWithRetry(() => import('./ui/editor/EditorShell'));
type PlayModule = typeof import('./ui/game/GamePlayView');
let readyPlayModule: PlayModule | undefined;
async function loadPlayModule(): Promise<PlayModule> {
  readyPlayModule ??= await import('./ui/game/GamePlayView');
  return readyPlayModule;
}

// A ready title-screen preload must mount immediately. A newly suspended lazy
// boundary can keep even a cached import behind the fallback for another 300 ms.
function GamePlayEntry({ fallback }: { fallback: React.ReactNode }) {
  const [view, setView] = useState(readyPlayModule);
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (view) return;
    let active = true;
    void importWithRetry(loadPlayModule).then(
      module => { if (active) setView(module); },
      cause => { if (active) setError(cause); }
    );
    return () => { active = false; };
  }, [view]);
  if (error) throw error;
  return view ? <view.GamePlayView /> : fallback;
}
const LazyGlobalAssetCenterView = lazyWithRetry(() =>
  import('./ui/editor/GlobalAssetCenterView').then((m) => ({ default: m.GlobalAssetCenterView }))
);
const LazySteamWorkshopPage = lazyWithRetry(() =>
  import('./ui/store/SteamWorkshopPage').then((m) => ({ default: m.SteamWorkshopPage }))
);

const InkBootFallback: React.FC<{ label: string; zIndex?: number }> = ({ label, zIndex }) => {
  const t = useT();
  return (
    <div
      className="ink-boot"
      role="status"
      aria-live="polite"
      style={zIndex !== undefined ? { zIndex } : undefined}
    >
      <div className="ink-boot-card">
        <div className="ink-boot-brand">
          <span className="ink-seal">{t('江湖')}</span>
          <div className="ink-boot-text">
            <strong>{t('《群侠传，启动！》')}</strong>
            <span>{label}</span>
          </div>
        </div>
        <div className="ink-boot-track" aria-hidden="true">
          <div className="ink-boot-bar" />
        </div>
      </div>
    </div>
  );
};

const STUDIO_MIN_SPLASH_MS = 420;
const STUDIO_POST_MOUNT_FAILSAFE_MS = 6000;

/**
 * Hosts 侠启STUDIO with an immediate Frame-0 branded loading splash so clicking
 * "立即启动 侠启STUDIO！" responds instantaneously before Three.js / Monaco / DockLayout mount.
 */
const StudioWorkspaceHost: React.FC = () => {
  const activeProject = useEditorStore((s) => s.activeProject);
  const modName = useEditorStore((s) => s.mod.meta.name);
  const [mountWorkbench, setMountWorkbench] = useState(false);
  const [bootVisible, setBootVisible] = useState(true);
  const [bootStage, setBootStage] = useState<StudioBootStage>('launching');
  const [bootDetail, setBootDetail] = useState<string | undefined>(undefined);
  const mountedAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const readyDoneRef = useRef(false);
  const dismissTimerRef = useRef<number | null>(null);
  const failsafeTimerRef = useRef<number | null>(null);

  const finishBoot = useCallback(() => {
    if (readyDoneRef.current) return;
    readyDoneRef.current = true;
    if (failsafeTimerRef.current !== null) {
      window.clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
    setBootStage('ready');
    setBootDetail(undefined);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - mountedAtRef.current;
    const waitMs = Math.max(80, STUDIO_MIN_SPLASH_MS - elapsed);
    dismissTimerRef.current = window.setTimeout(() => {
      setBootVisible(false);
    }, waitMs);
  }, []);

  const handleStage = useCallback(
    (stage: StudioBootStage, detail?: string) => {
      if (readyDoneRef.current) return;
      setBootStage(stage);
      setBootDetail(detail);
      // Start the safety failsafe only once EditorShell's chunk has actually loaded and mounted.
      if (failsafeTimerRef.current === null && (stage === 'engine' || stage === 'scene')) {
        failsafeTimerRef.current = window.setTimeout(() => {
          finishBoot();
        }, STUDIO_POST_MOUNT_FAILSAFE_MS);
      }
    },
    [finishBoot]
  );

  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setMountWorkbench(true);
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
      if (failsafeTimerRef.current !== null) {
        window.clearTimeout(failsafeTimerRef.current);
      }
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  return (
    <>
      {mountWorkbench && (
        <Suspense fallback={null}>
          <LazyEditorShell onBootStage={handleStage} onBootReady={finishBoot} />
        </Suspense>
      )}
      <StudioLoadingScreen
        visible={bootVisible}
        stage={bootStage}
        detail={bootDetail}
        projectName={activeProject ? modName : null}
      />
    </>
  );
};

let appBootPromise: Promise<void> | null = null;

function ensureAppBooted(): Promise<void> {
  if (!appBootPromise) {
    appBootPromise = (async () => {
      const gs = useGameStore.getState();
      await gs.initPersistence();
      const initialRoute = getInitialAppRoute();
      if (initialRoute.mode !== 'store') {
        await applyRouteToStores(initialRoute);
      }
      useGameStore.getState().setRouteHydrated(true);
      startAppUrlSync();
    })();
  }
  return appBootPromise;
}

export const App: React.FC = () => {
  const appMode = useGameStore((s) => s.appMode);
  const toasts = useGameStore((s) => s.toasts);
  const routeHydrated = useGameStore((s) => s.routeHydrated);
  const activeMod = useGameStore((s) => s.activeMod);
  const pendingSaveLoadLabel = useGameStore((s) => s.pendingSaveLoadLabel);
  const t = useT();
  const initialRoute = useMemo(() => getInitialAppRoute(), []);

  useEffect(() => {
    void ensureAppBooted();
  }, []);

  // Pre-warm the GamePlayView JS chunk while sitting on the Title Screen so entering gameplay
  // never flashes "正在载入游戏引擎…" after resources are already cached.
  useEffect(() => {
    if (appMode === 'title') {
      void loadPlayModule().catch(() => {});
    }
  }, [appMode]);

  // Apply optional per-MOD custom UI font (`mod.meta.uiFontUrl`) only while on Title / Playing screens.
  const activeUiFontUrl =
    appMode === 'title' || appMode === 'playing' ? activeMod?.meta?.uiFontUrl?.trim() || '' : '';
  const activeModId = activeMod?.meta?.id || '';
  const runtimeAssetVersion = useRuntimeAssetVersion();
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const rootStyle = document.documentElement.style;
    if (!activeUiFontUrl) {
      rootStyle.removeProperty('--app-font-sans');
      rootStyle.removeProperty('--song');
      return;
    }
    let cancelled = false;
    let loadedFace: FontFace | null = null;
    const safeId = activeModId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'mod';
    const family = `jyx3-mod-font-${safeId}`;
    void (async () => {
      try {
        const raw = isLocalModAssetPath(activeUiFontUrl)
          ? await resolveModAssetUrlAsync(activeUiFontUrl)
          : activeUiFontUrl;
        if (cancelled || !raw || isLocalModAssetPath(raw)) return;
        const finalUrl = withBasePath(raw);
        if (typeof FontFace === 'undefined' || !document.fonts) return;
        const face = new FontFace(family, `url("${finalUrl}")`);
        await face.load();
        if (cancelled) return;
        document.fonts.add(face);
        loadedFace = face;
        rootStyle.setProperty(
          '--app-font-sans',
          `"${family}", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", system-ui, -apple-system, sans-serif`
        );
        rootStyle.setProperty(
          '--song',
          `"${family}", "Source Han Serif SC", "Noto Serif SC", "STSong", "SimSun", serif`
        );
      } catch {
        // Ignore broken/missing MOD font gracefully
      }
    })();
    return () => {
      cancelled = true;
      rootStyle.removeProperty('--app-font-sans');
      rootStyle.removeProperty('--song');
      if (loadedFace && document.fonts) {
        try {
          document.fonts.delete(loadedFace);
        } catch {
          // ignore
        }
      }
    };
  }, [activeUiFontUrl, activeModId, runtimeAssetVersion]);

  if (!routeHydrated && initialRoute.mode !== 'store') {
    if (initialRoute.mode === 'editor') {
      return (
        <>
          <StudioLoadingScreen
            visible
            stage="hydrating"
            detail={t('正在恢复本地工程与工作区…')}
          />
          <ModScriptTrustModal />
          <ModEnginePermissionModal />
          <ModInstallStatus />
        </>
      );
    }
    const label =
      initialRoute.mode === 'playing'
        ? t('正在恢复游戏场景…')
        : initialRoute.mode === 'assets'
          ? t('正在进入资产中心…')
          : initialRoute.mode === 'workshop'
            ? t('正在打开 Steam 创意工坊…')
          : t('正在载入 MOD…');
    return (
      <>
        <GameControls />
        <InkBootFallback label={label} />
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
      </>
    );
  }

  const toastOverlay =
    appMode === 'store' || appMode === 'title' || appMode === 'workshop' ? (
      <div className="ink-toasts" role="status">
        {toasts.map(t=><div className={t.tone} key={t.id}>{t.text}</div>)}
      </div>
    ) : (appMode === 'editor' || appMode === 'assets') &&
    toasts.length > 0 ? (
      <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-xl border px-3.5 py-2 text-xs font-medium shadow-xl backdrop-blur-md ${
              t.tone === 'success'
                ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-200'
                : t.tone === 'warn'
                  ? 'border-red-500/50 bg-red-950/90 text-red-200'
                  : 'border-amber-500/40 bg-stone-900/95 text-amber-200'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    ) : null;

  const pendingLoadOverlay = pendingSaveLoadLabel ? (
    <InkBootFallback label={pendingSaveLoadLabel} zIndex={95} />
  ) : null;

  if (appMode === 'playing') {
    return (
      <>
        <GameControls />
        <ChunkErrorBoundary resetKey={appMode} onBack={() => useGameStore.getState().exitToStore()}>
          <GamePlayEntry fallback={<InkBootFallback label={t('正在载入游戏引擎…')} />} />
        </ChunkErrorBoundary>
        {pendingLoadOverlay}
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
        <SoftwareCursorOverlay />
      </>
    );
  }
  if (appMode === 'editor') {
    return (
      <>
        <ChunkErrorBoundary resetKey={appMode} onBack={() => useGameStore.getState().exitToStore()}>
          <StudioWorkspaceHost />
        </ChunkErrorBoundary>
        {toastOverlay}
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
        <SoftwareCursorOverlay />
      </>
    );
  }
  if (appMode === 'assets') {
    return (
      <>
        <ChunkErrorBoundary resetKey={appMode} onBack={() => useGameStore.getState().exitToStore()}>
          <Suspense fallback={<InkBootFallback label={t('正在进入资产中心…')} />}>
            <LazyGlobalAssetCenterView />
          </Suspense>
        </ChunkErrorBoundary>
        {toastOverlay}
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
        <SoftwareCursorOverlay />
      </>
    );
  }
  if (appMode === 'workshop') {
    return (
      <>
        <GameControls />
        <ChunkErrorBoundary resetKey={appMode} onBack={() => useGameStore.getState().exitToStore()}>
          <Suspense fallback={<InkBootFallback label={t('正在打开 Steam 创意工坊…')} />}>
            <LazySteamWorkshopPage />
          </Suspense>
        </ChunkErrorBoundary>
        {toastOverlay}
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
        <SoftwareCursorOverlay />
      </>
    );
  }
  if (appMode === 'title') {
    return (
      <>
        <GameControls />
        <TitleScreen />
        {pendingLoadOverlay}
        {toastOverlay}
        <ModScriptTrustModal />
        <ModEnginePermissionModal />
        <ModInstallStatus />
        <SoftwareCursorOverlay />
      </>
    );
  }
  return (
    <>
      <GameControls />
      <ModStoreHub />
      {pendingLoadOverlay}
      {toastOverlay}
      <ModScriptTrustModal />
      <ModEnginePermissionModal />
      <ModInstallStatus />
      <SoftwareCursorOverlay />
    </>
  );
};

export default App;
