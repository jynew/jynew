import { create } from 'zustand';

/**
 * Hand-off from `sdk.game.startNewGame({ params })` (MOD code) to the title screen, which runs
 * the usual new-game flow (`game.beforeNewGame` → naming → roll) with those params.
 */
interface TitleFlowState {
  /** Bumped per request so the same params can be requested twice. */
  newGameRequest: { seq: number; params: Record<string, unknown> } | null;
  /** True while `TitleScreen` is mounted (only then can a new game be requested). */
  titleMounted: boolean;
}

export const useTitleFlowStore = create<TitleFlowState>(() => ({
  newGameRequest: null,
  titleMounted: false,
}));

let seq = 0;

/** Queues a new-game request for the title screen; `false` when it is not showing. */
export function requestNewGameFromTitle(params?: Record<string, unknown>): boolean {
  if (!useTitleFlowStore.getState().titleMounted) return false;
  useTitleFlowStore.setState({
    newGameRequest: { seq: ++seq, params: params && typeof params === 'object' ? { ...params } : {} },
  });
  return true;
}

export function consumeNewGameRequest(): void {
  useTitleFlowStore.setState({ newGameRequest: null });
}

