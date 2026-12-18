/**
 * App-layer bindings behind `jyx3.engine` (stores, renderer, host globals, per-MOD files).
 *
 * The core runtime stays free of React/DOM/Three.js imports; the app passes these in when it
 * boots a runtime with the `engine` permission. Every binding is optional: missing ones make
 * the matching `jyx3.engine` member a harmless no-op (as in CLI validation dry runs).
 */
import type { Jyx3EngineFs } from '../../sdk';

export interface EngineStoreBinding {
  getState: () => Record<string, unknown>;
  setState: (partial: Record<string, unknown>) => void;
  subscribe: (
    listener: (state: Record<string, unknown>, prev: Record<string, unknown>) => void
  ) => () => void;
}

export interface EngineHostBindings {
  gameStore?: EngineStoreBinding;
  /** Current in-game renderer instance, or null outside gameplay. */
  getRenderer?: () => unknown | null;
  /** The engine's `three` module namespace. */
  three?: unknown;
  /** Registers a per-frame callback (delta in ms); returns an unsubscribe function. */
  onFrame?: (cb: (deltaMs: number) => void) => () => void;
  /** Real host globals exposed as `jyx3.engine.host`. */
  hostGlobals?: () => Record<string, unknown>;
  /** Per-MOD private storage. */
  createFs?: (modId: string) => Jyx3EngineFs;
}

/** Frame callbacks slower than this are reported in the MOD log (mobile frame budget). */
export const ENGINE_FRAME_CALLBACK_WARN_MS = 4;

/** Normalizes a relative MOD file path; returns null when it is unsafe. Pure, shared by all fs backends. */
export function normalizeEngineFsPath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const norm = raw.replace(/\\/g, '/').replace(/^\.\/+/, '').trim();
  if (!norm || norm.startsWith('/') || /^[a-zA-Z]:/.test(norm) || norm.includes('\0')) return null;
  const parts = norm.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return parts.join('/');
}

/** Per-MOD storage quota for `jyx3.engine.fs`. */
export const ENGINE_FS_QUOTA_BYTES = 20 * 1024 * 1024;

/** In-memory `Jyx3EngineFs` (dry runs, tests, and fallback when IndexedDB is unavailable). */
export function createMemoryEngineFs(quotaBytes: number = ENGINE_FS_QUOTA_BYTES): Jyx3EngineFs {
  const files = new Map<string, string>();
  const size = () => [...files.values()].reduce((n, v) => n + v.length * 2, 0);
  const req = (p: string) => {
    const n = normalizeEngineFsPath(p);
    if (!n) throw new Error(`Invalid MOD file path: ${p}`);
    return n;
  };
  return {
    readText: async (p) => files.get(req(p)) ?? null,
    writeText: async (p, text) => {
      const key = req(p);
      const value = String(text);
      const next = size() - (files.get(key)?.length ?? 0) * 2 + value.length * 2;
      if (next > quotaBytes) throw new Error('MOD storage quota exceeded');
      files.set(key, value);
    },
    list: async (prefix = '') => [...files.keys()].filter((k) => k.startsWith(prefix)).sort(),
    remove: async (p) => files.delete(req(p)),
  };
}
