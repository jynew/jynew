import type { ModSourceKind } from '../core/store/modSourceSchema';
import { isTauriRuntime } from './storage';

/**
 * How MODs from online sources are loaded:
 * - `stream`: fetch the package and each file when the game needs it (web only);
 * - `full`: download the whole MOD into local storage first, then run it from there.
 *
 * Packaged apps (Tauri desktop, Android, iOS) always use `full`. The web build lets the player
 * choose in the data source settings and defaults to `stream`.
 */
export type ModLoadMode = 'stream' | 'full';

export const MOD_LOAD_MODE_STORAGE_KEY = 'jyx3_mod_load_mode_v1';

export function canChooseModLoadMode(): boolean {
  return !isTauriRuntime();
}

export function readModLoadMode(): ModLoadMode {
  if (!canChooseModLoadMode()) return 'full';
  try {
    return localStorage.getItem(MOD_LOAD_MODE_STORAGE_KEY) === 'full' ? 'full' : 'stream';
  } catch {
    return 'stream';
  }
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
