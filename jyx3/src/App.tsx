import React, { useEffect } from 'react';
import { useGameStore } from './store/gameStore';
import { EditorShell } from './ui/editor/EditorShell';
import { GamePlayView } from './ui/game/GamePlayView';
import { TitleScreen } from './ui/game/TitleScreen';

export const App: React.FC = () => {
  const { appMode, initPersistence } = useGameStore();

  useEffect(() => {
    void initPersistence();
  }, [initPersistence]);

  if (appMode === 'playing') {
    return <GamePlayView />;
  }
  if (appMode === 'editor') {
    return <EditorShell />;
  }
  return <TitleScreen />;
};

export default App;
