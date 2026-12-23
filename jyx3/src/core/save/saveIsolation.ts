import { getLocale, t } from '../i18n';
import type { ModSaveSlots } from '../schema/modSchema';
import type { GameSaveData } from '../schema/saveSchema';

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Produces a deterministic, Tauri-safe (`[a-zA-Z0-9_-]`) storage key scoped to `(modId, slotId)`,
 * guaranteeing that saves from different MODs can never overwrite or shadow each other.
 */
export function makeScopedSaveStorageKey(modId: string, slotId: string): string {
  const rawMod = String(modId ?? '').trim() || 'default';
  const rawSlot = String(slotId ?? '').trim() || 'slot_1';
  const safeSlot = rawSlot.replace(/[^a-zA-Z0-9_-]/g, '_') || 'slot_1';
  const safeMod = rawMod.replace(/[^a-zA-Z0-9_-]/g, '');
  const modPart =
    safeMod === rawMod && safeMod.length > 0
      ? safeMod
      : `${safeMod || 'mod'}_${fnv1aHex(rawMod)}`;
  return `${modPart}__${safeSlot}`;
}

/**
 * Normalizes a localStorage save record by migrating legacy global flat keys (`slot_1`, `autosave`)
 * into per-MOD scoped keys (`<modId>__<slotId>`). Returns `{ map, migrated }`.
 */
export function normalizeScopedSavesRecord(
  rawMap: Record<string, GameSaveData>
): { map: Record<string, GameSaveData>; migrated: boolean } {
  const normalized: Record<string, GameSaveData> = {};
  let migrated = false;

  for (const [key, save] of Object.entries(rawMap)) {
    if (!save || typeof save !== 'object' || !save.modId || !save.slotId) {
      migrated = true;
      continue;
    }
    const scopedKey = makeScopedSaveStorageKey(save.modId, save.slotId);
    if (key !== scopedKey) {
      migrated = true;
    }
    const existing = normalized[scopedKey];
    if (!existing || (save.savedAt ?? '') >= (existing.savedAt ?? '')) {
      normalized[scopedKey] = save;
    }
  }

  return { map: normalized, migrated };
}

export function filterSavesForMod(
  saves: readonly GameSaveData[],
  modId: string | undefined | null
): GameSaveData[] {
  const target = String(modId ?? '').trim();
  if (!target) return [];
  return saves.filter((sv) => sv.modId === target);
}

export function findModSaveSlot(
  saves: readonly GameSaveData[],
  modId: string | undefined | null,
  slotId: string
): GameSaveData | undefined {
  const target = String(modId ?? '').trim();
  if (!target) return undefined;
  return saves.find((sv) => sv.modId === target && sv.slotId === slotId);
}

export const DEBUG_SAVE_SLOT_ID = 'debug_temp';

export function formatSaveSlotTitle(slotId: string, fallbackIndex?: number): string {
  if (slotId === 'autosave') return t('自动档');
  if (slotId === DEBUG_SAVE_SLOT_ID) return t('临时调试档');
  const slotNumMatch = /(\d+)$/.exec(slotId);
  const slotNum = slotNumMatch
    ? Number(slotNumMatch[1])
    : fallbackIndex !== undefined
      ? fallbackIndex + 1
      : 1;
  if (slotId.startsWith('v1_')) return t('旧版存档 {num}', { num: slotNum });
  const locale = getLocale();
  if (locale === 'zh-CN' || locale === 'zh-TW') {
    const cnNum = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][slotNum] ?? String(slotNum);
    return t('存档{num}', { num: cnNum });
  }
  return t('存档 {num}', { num: slotNum });
}

/** Slot id the engine's autosave (`sdk.game.autoSave()`) is requested with. */
export const AUTOSAVE_SLOT_ID = 'autosave';
const DEFAULT_MANUAL_SLOTS = 3;

/** Manual slot ids (`slot_1` … `slot_N`) for a MOD's `saveSlots` layout (default 3). */
export function getManualSaveSlotIds(layout?: ModSaveSlots | null): string[] {
  const n = Math.max(1, Math.min(10, Math.trunc(layout?.manual ?? DEFAULT_MANUAL_SLOTS) || DEFAULT_MANUAL_SLOTS));
  return Array.from({ length: n }, (_, i) => `slot_${i + 1}`);
}

/** Where an autosave is written: `slot_1` when `saveSlots.autosave` is `shared`, else `autosave`. */
export function resolveAutosaveSlotId(layout?: ModSaveSlots | null): string {
  return layout?.autosave === 'shared' ? getManualSaveSlotIds(layout)[0] : AUTOSAVE_SLOT_ID;
}

/**
 * Rows shown by the save / load sheet. Saving lists only the manual slots. Loading lists the manual
 * slots, then the autosave slot (always when the MOD declares `saveSlots` with a separate autosave,
 * otherwise only when one exists), then any other stored save of this MOD (e.g. from an older layout)
 * so no progress becomes unreachable.
 */
export function listSaveSheetSlots(
  layout: ModSaveSlots | null | undefined,
  mode: 'load' | 'save',
  modSaves: readonly GameSaveData[]
): string[] {
  const slots = getManualSaveSlotIds(layout);
  if (mode === 'save') return slots;
  if (layout && layout.autosave !== 'shared') slots.push(AUTOSAVE_SLOT_ID);
  for (const save of modSaves) if (!slots.includes(save.slotId)) slots.push(save.slotId);
  return slots;
}

/** Localized save timestamp (`savedAt`), or `''` when missing / invalid. */
export function formatSaveTime(savedAt: string | undefined | null): string {
  if (!savedAt) return '';
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString(getLocale(), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString();
  }
}
