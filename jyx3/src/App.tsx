import React, { useEffect } from 'react';
import { useGameStore } from './store/gameStore';
import { EditorShell } from './ui/editor/EditorShell';
import { GlobalAssetCenterView } from './ui/editor/GlobalAssetCenterView';
import { GamePlayView } from './ui/game/GamePlayView';
import { TitleScreen } from './ui/game/TitleScreen';
import { ModStoreHub } from './ui/store/ModStoreHub';

export const App: React.FC = () => {
  const { appMode, toasts, initPersistence } = useGameStore();

  useEffect(() => {
    void initPersistence();
  }, [initPersistence]);

  const toastOverlay =
    (appMode === 'store' || appMode === 'title' || appMode === 'editor' || appMode === 'assets') &&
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
    return <GamePlayView />;
  }
  if (appMode === 'editor') {
    return (
      <>
        <EditorShell />
        {toastOverlay}
      </>
    );
  }
  if (appMode === 'assets') {
    return (
      <>
        <GlobalAssetCenterView />
        {toastOverlay}
      </>
    );
  }
  if (appMode === 'title') {
    return (
      <>
        <TitleScreen />
        {toastOverlay}
      </>
    );
  }
  return (
    <>
      <ModStoreHub />
      {toastOverlay}
    </>
  );
};

export default App;
