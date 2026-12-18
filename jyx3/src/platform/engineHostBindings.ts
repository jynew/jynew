import * as THREE from 'three';
import type { EngineHostBindings } from '../core/runtime/engineHost';
import { addGameFrameListener, getActiveGameRenderer } from './activeGameRenderer';
import { createIndexedDbEngineFs } from './engineModFs';

interface ZustandLikeStore {
  getState: () => object;
  setState: (partial: Record<string, unknown>) => void;
  subscribe: (listener: (state: object, prev: object) => void) => () => void;
}

/**
 * App-layer implementation of `jyx3.engine` for engine-level MODs. Shared by every platform:
 * nothing here depends on Tauri or the OS. Native commands keep their own checks
 * (src-tauri/src/path_guard.rs), because page scripts can always reach them.
 */
export function createEngineHostBindings(gameStore: ZustandLikeStore): EngineHostBindings {
  return {
    gameStore: {
      getState: () => gameStore.getState() as Record<string, unknown>,
      setState: (partial) => {
        if (partial && typeof partial === 'object') gameStore.setState(partial);
      },
      subscribe: (listener) =>
        gameStore.subscribe((state, prev) =>
          listener(state as Record<string, unknown>, prev as Record<string, unknown>)
        ),
    },
    getRenderer: () => getActiveGameRenderer(),
    three: THREE,
    onFrame: (cb) => addGameFrameListener(cb),
    hostGlobals: () => {
      if (typeof window === 'undefined') return {};
      return {
        window,
        document,
        globalThis,
        navigator,
        performance,
        localStorage,
        sessionStorage,
        fetch: window.fetch.bind(window),
        WebSocket: window.WebSocket,
        XMLHttpRequest: window.XMLHttpRequest,
        requestAnimationFrame: window.requestAnimationFrame.bind(window),
        cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
      };
    },
    createFs: (modId) => createIndexedDbEngineFs(modId),
  };
}
