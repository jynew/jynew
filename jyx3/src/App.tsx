import React, { useEffect, useMemo } from 'react';
import {
  applyRouteToStores,
  getInitialAppRoute,
  startAppUrlSync,
} from './platform/urlRouter';
import { useGameStore } from './store/gameStore';
import { EditorShell } from './ui/editor/EditorShell';
import { GlobalAssetCenterView } from './ui/editor/GlobalAssetCenterView';
import { GameControls } from './ui/game/controls/Controls';
import './ui/game/ink.css';
import { GamePlayView } from './ui/game/GamePlayView';
import { ModScriptTrustModal } from './ui/game/ModScriptTrustModal';
import { TitleScreen } from './ui/game/TitleScreen';
import { ModStoreHub } from './ui/store/ModStoreHub';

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
  const { appMode, toasts, routeHydrated } = useGameStore();
  const initialRoute = useMemo(() => getInitialAppRoute(), []);

  useEffect(() => {
    void ensureAppBooted();
  }, []);

  if (!routeHydrated && initialRoute.mode !== 'store') {
    const label =
      initialRoute.mode === 'editor'
        ? '正在恢复 MOD 编辑器…'
        : initialRoute.mode === 'playing'
          ? '正在恢复游戏场景…'
          : initialRoute.mode === 'assets'
            ? '正在进入资产中心…'
            : '正在载入 MOD…';
    return (
      <>
        <GameControls />
        <div className="ink-boot" role="status"><span className="ink-seal">江湖</span>{label}</div>
        <ModScriptTrustModal />
      </>
    );
  }

  const toastOverlay =
    appMode === 'store' || appMode === 'title' ? (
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

  if (appMode === 'playing') {
    return (
      <>
        <GameControls />
        <GamePlayView />
        <ModScriptTrustModal />
      </>
    );
  }
  if (appMode === 'editor') {
    return (
      <>
        <EditorShell />
        {toastOverlay}
        <ModScriptTrustModal />
      </>
    );
  }
  if (appMode === 'assets') {
    return (
      <>
        <GlobalAssetCenterView />
        {toastOverlay}
        <ModScriptTrustModal />
      </>
    );
  }
  if (appMode === 'title') {
    return (
      <>
        <GameControls />
        <TitleScreen />
        {toastOverlay}
        <ModScriptTrustModal />
      </>
    );
  }
  return (
    <>
      <GameControls />
      <ModStoreHub />
      {toastOverlay}
      <ModScriptTrustModal />
    </>
  );
};

export default App;
