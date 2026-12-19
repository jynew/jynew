import { normalizeKeyName } from '../../../core/extensions/modUiInput';

export interface KeyInterceptContext {
  /** `data-game-scope` of the frontmost surface (`undefined` when none). */
  scope: string | undefined;
  phase: 'down' | 'up';
  /** Normalized key (`normalizeKeyName`). */
  key: string;
}

/** Returns `true` when it consumed the key (the controls driver then stops the event). */
export type KeyInterceptor = (event: KeyboardEvent, ctx: KeyInterceptContext) => boolean;

const interceptors: KeyInterceptor[] = [];

/**
 * Lets overlays and MOD features (video skip, custom panel key bindings, MOD hotkeys) see keys
 * before the engine's navigation. The most recently added interceptor runs first.
 */
export function addKeyInterceptor(fn: KeyInterceptor): () => void {
  interceptors.unshift(fn);
  return () => {
    const i = interceptors.indexOf(fn);
    if (i >= 0) interceptors.splice(i, 1);
  };
}

export function runKeyInterceptors(event: KeyboardEvent, scope: string | undefined, phase: 'down' | 'up'): boolean {
  if (interceptors.length === 0) return false;
  const ctx: KeyInterceptContext = { scope, phase, key: normalizeKeyName(event.key) };
  for (const fn of [...interceptors]) {
    try {
      if (fn(event, ctx)) return true;
    } catch {
      // a faulty interceptor must not break navigation
    }
  }
  return false;
}
