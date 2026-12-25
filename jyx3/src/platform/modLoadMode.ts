import type { ModSourceKind } from '../core/store/modSourceSchema';
import { isTauriRuntime } from './storage';

/**
 * How MODs from online sources are loaded:
 * - `stream`: fetch the package and each file when the game needs it (web only);
 * - `full`: download the whole MOD into local storage first, then run it from there.
 *
 * Packaged apps (Tauri desktop, Android, iOS) always use `full`. On the web, mobile/touch
 * browsers default to `full` so entering scenes does not stall or drop models/textures, while
 * desktop browsers default to `stream`. Web players can switch freely in data source settings.
 */
export type ModLoadMode = 'stream' | 'full';

export const MOD_LOAD_MODE_STORAGE_KEY = 'jyx3_mod_load_mode_v1';

const MOBILE_UA_RE = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|MQQBrowser/i;

export function isMobileWebEnvironment(): boolean {
  if (typeof navigator !== 'undefined' && MOBILE_UA_RE.test(navigator.userAgent || '')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      if (window.matchMedia('(pointer: coarse)').matches && window.innerWidth > 0 && window.innerWidth <= 1024) {
        return true;
      }
    } catch {
      // ignore matchMedia errors in partial environments
    }
  }
  return false;
}

export function canChooseModLoadMode(): boolean {
  return !isTauriRuntime();
}

export function getDefaultModLoadMode(): ModLoadMode {
  if (!canChooseModLoadMode()) return 'full';
  return isMobileWebEnvironment() ? 'full' : 'stream';
}

export function readModLoadMode(): ModLoadMode {
  if (!canChooseModLoadMode()) return 'full';
  try {
    const saved = localStorage.getItem(MOD_LOAD_MODE_STORAGE_KEY);
    if (saved === 'full' || saved === 'stream') return saved;
  } catch {
    // ignore
  }
  return getDefaultModLoadMode();
}

export function writeModLoadMode(mode: ModLoadMode): ModLoadMode {
  if (!canChooseModLoadMode()) return 'full';
  try {
    localStorage.setItem(MOD_LOAD_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  return mode;
}

/**
 * Sources whose MODs are downloaded in full mode. Built-in MODs ship with the game (inside the
 * app package, or as part of the website); local folders, local projects and the Steam Workshop
 * are already on disk.
 */
export function isDownloadableSourceKind(kind: ModSourceKind): boolean {
  return kind === 'remote' || kind === 'inline-json';
}
