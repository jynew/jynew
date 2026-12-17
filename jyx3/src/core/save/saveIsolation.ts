import { getLocale, t } from '../i18n';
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

export function formatSaveSlotTitle(slotId: string, fallbackIndex?: number): string {
  if (slotId === 'autosave') return t('自动档');
  const slotNumMatch = /(\d+)$/.exec(slotId);
  const slotNum = slotNumMatch
    ? Number(slotNumMatch[1])
    : fallbackIndex !== undefined
      ? fallbackIndex + 1
      : 1;
  const locale = getLocale();
  if (locale === 'zh-CN' || locale === 'zh-TW') {
    const cnNum = ['零', '一', '二', '三', '四', '五'][slotNum] ?? String(slotNum);
    return t('存档{num}', { num: cnNum });
  }
  return t('存档 {num}', { num: slotNum });
}
