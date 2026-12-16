import type { ModPackage } from '../core/schema/modSchema';
import type { GameSaveData } from '../core/schema/saveSchema';
import type { ModSourceConfig, ModStorePrefs } from '../core/store/modSourceSchema';

const LS_MODS_KEY = 'jyx3_custom_mods_v1';
const LS_SAVES_KEY = 'jyx3_game_saves_v1';
const LS_SOURCES_KEY = 'jyx3_mod_sources_v1';
const LS_STORE_PREFS_KEY = 'jyx3_store_prefs_v1';

export interface ModSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  updatedAt: string;
}

export interface SaveSlotSummary {
  slotId: string;
  label: string;
  modId: string;
  modName: string;
  sceneName: string;
  savedAt: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

function readLocalRecord<T>(key: string): Record<string, T> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, T>;
  } catch {
    return {};
  }
}

function writeLocalRecord<T>(key: string, data: Record<string, T>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(key, JSON.stringify(data));
}

export async function getPlatformRuntimeLabel(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const info = await tauriInvoke<{ os: string; arch: string }>('get_platform_info');
      return `Tauri v2 (${info.os} / ${info.arch})`;
    } catch {
      return 'Tauri v2 Native';
    }
  }
  return 'Web Browser';
}

export async function listStoredMods(): Promise<ModPackage[]> {
  if (isTauriRuntime()) {
    const rawList = await tauriInvoke<string[]>('list_mods');
    const out: ModPackage[] = [];
    for (const raw of rawList) {
      try {
        out.push(JSON.parse(raw) as ModPackage);
      } catch {
        // ignore corrupted mod file
      }
    }
    return out;
  }
  const map = readLocalRecord<ModPackage>(LS_MODS_KEY);
  return Object.values(map);
}

export async function saveStoredMod(mod: ModPackage): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('save_mod', {
      modId: mod.meta.id,
      payload: JSON.stringify(mod, null, 2),
    });
    return;
  }
  const map = readLocalRecord<ModPackage>(LS_MODS_KEY);
  map[mod.meta.id] = mod;
  writeLocalRecord(LS_MODS_KEY, map);
}

export async function deleteStoredMod(modId: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('delete_mod', { modId });
    return;
  }
  const map = readLocalRecord<ModPackage>(LS_MODS_KEY);
  delete map[modId];
  writeLocalRecord(LS_MODS_KEY, map);
}

export async function listSaveSlots(): Promise<GameSaveData[]> {
  if (isTauriRuntime()) {
    const rawList = await tauriInvoke<string[]>('list_saves');
    const out: GameSaveData[] = [];
    for (const raw of rawList) {
      try {
        out.push(JSON.parse(raw) as GameSaveData);
      } catch {
        // ignore corrupted save
      }
    }
    return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }
  const map = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  return Object.values(map).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function saveGameSlot(save: GameSaveData): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('save_game_slot', {
      slotId: save.slotId,
      payload: JSON.stringify(save, null, 2),
    });
    return;
  }
  const map = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  map[save.slotId] = save;
  writeLocalRecord(LS_SAVES_KEY, map);
}

export async function deleteSaveSlot(slotId: string): Promise<void> {
  if (isTauriRuntime()) {
    await tauriInvoke<void>('delete_save_slot', { slotId });
    return;
  }
  const map = readLocalRecord<GameSaveData>(LS_SAVES_KEY);
  delete map[slotId];
  writeLocalRecord(LS_SAVES_KEY, map);
}

export function listModSources(): ModSourceConfig[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(LS_SOURCES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ModSourceConfig[]) : [];
  } catch {
    return [];
  }
}

export function saveModSources(sources: ModSourceConfig[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LS_SOURCES_KEY, JSON.stringify(sources));
}

export function loadStorePrefs(): ModStorePrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { favorites: [], recentPlayed: {} };
  }
  try {
    const raw = window.localStorage.getItem(LS_STORE_PREFS_KEY);
    if (!raw) return { favorites: [], recentPlayed: {} };
    const parsed = JSON.parse(raw) as Partial<ModStorePrefs>;
    return {
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      recentPlayed:
        parsed.recentPlayed && typeof parsed.recentPlayed === 'object'
          ? parsed.recentPlayed
          : {},
    };
  } catch {
    return { favorites: [], recentPlayed: {} };
  }
}

export function saveStorePrefs(prefs: ModStorePrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(LS_STORE_PREFS_KEY, JSON.stringify(prefs));
}

export function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
