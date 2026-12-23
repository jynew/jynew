import { z } from 'zod';
import { t } from '../i18n';
import { GameSaveDataSchema, type GameSaveData } from '../schema/saveSchema';
import { makeScopedSaveStorageKey } from './saveIsolation';

export const SAVE_BUNDLE_FORMAT = 'jyx3-save-bundle' as const;
export const SAVE_BUNDLE_VERSION = '1.0.0' as const;
export const SAVE_BUNDLE_EXTENSION = '.jyx3save.json' as const;

export const SaveBundleScopeSchema = z.enum(['single', 'mod', 'all']);
export type SaveBundleScope = z.infer<typeof SaveBundleScopeSchema>;

export const SaveBundleSchema = z.object({
  format: z.literal(SAVE_BUNDLE_FORMAT),
  version: z.literal(SAVE_BUNDLE_VERSION),
  exportedAt: z.string(),
  scope: SaveBundleScopeSchema,
  modId: z.string().optional(),
  modName: z.string().optional(),
  saves: z.array(GameSaveDataSchema).min(1),
  modStorage: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});
export type SaveBundle = z.infer<typeof SaveBundleSchema>;

export interface SaveGroup {
  modId: string;
  modName: string;
  latestSavedAt: string;
  saves: GameSaveData[];
}

export interface SaveImportPlan {
  saves: GameSaveData[];
  modStorage: Record<string, Record<string, unknown>>;
  newCount: number;
  overwriteCount: number;
  conflictingSlots: Array<{ modId: string; modName: string; slotId: string }>;
  skippedOtherMods: number;
  otherModIds: string[];
  otherModNames: string[];
  byMod: Array<{ modId: string; modName: string; count: number; overwriteCount: number }>;
}

export type ParseSaveImportResult =
  | {
      ok: true;
      saves: GameSaveData[];
      modStorage: Record<string, Record<string, unknown>>;
      sourceKind: 'bundle' | 'single-save' | 'save-array';
    }
  | { ok: false; error: string };

function sanitizeFileSegment(raw: string | undefined, fallback: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function formatDateStamp(now: Date): string {
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function deduplicateSavesNewestFirst(saves: readonly GameSaveData[]): GameSaveData[] {
  const dedup = new Map<string, GameSaveData>();
  for (const sv of saves) {
    if (!sv?.modId || !sv?.slotId) continue;
    const key = makeScopedSaveStorageKey(sv.modId, sv.slotId);
    const prev = dedup.get(key);
    if (!prev || String(sv.savedAt ?? '') >= String(prev.savedAt ?? '')) {
      dedup.set(key, sv);
    }
  }
  return Array.from(dedup.values()).sort((a, b) =>
    String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? ''))
  );
}

export function createSaveBundle(opts: {
  saves: readonly GameSaveData[];
  scope: SaveBundleScope;
  modId?: string;
  modName?: string;
  modStorage?: Record<string, Record<string, unknown>>;
  now?: Date;
}): SaveBundle {
  const saves = deduplicateSavesNewestFirst(opts.saves);
  if (saves.length === 0) {
    throw new Error(t('没有可导出的存档'));
  }
  const modIds = new Set(saves.map((sv) => sv.modId));
  const filteredStorage: Record<string, Record<string, unknown>> = {};
  if (opts.modStorage) {
    for (const [id, data] of Object.entries(opts.modStorage)) {
      if (!modIds.has(id) || !data || typeof data !== 'object' || Array.isArray(data)) continue;
      if (Object.keys(data).length === 0) continue;
      filteredStorage[id] = data;
    }
  }
  const resolvedModId = opts.scope === 'all' ? undefined : opts.modId ?? saves[0].modId;
  const resolvedModName =
    opts.scope === 'all' ? undefined : opts.modName ?? (saves[0].modName || resolvedModId);

  return {
    format: SAVE_BUNDLE_FORMAT,
    version: SAVE_BUNDLE_VERSION,
    exportedAt: (opts.now ?? new Date()).toISOString(),
    scope: opts.scope,
    ...(resolvedModId ? { modId: resolvedModId } : {}),
    ...(resolvedModName ? { modName: resolvedModName } : {}),
    saves,
    ...(Object.keys(filteredStorage).length > 0 ? { modStorage: filteredStorage } : {}),
  };
}

export function buildSaveBundleFileName(opts: {
  scope: SaveBundleScope;
  modId?: string;
  slotId?: string;
  now?: Date;
}): string {
  const stamp = formatDateStamp(opts.now ?? new Date());
  if (opts.scope === 'all') {
    return `jyx3-all-saves-${stamp}${SAVE_BUNDLE_EXTENSION}`;
  }
  const modSeg = sanitizeFileSegment(opts.modId, 'mod');
  if (opts.scope === 'single') {
    const slotSeg = sanitizeFileSegment(opts.slotId, 'slot');
    return `${modSeg}-${slotSeg}-${stamp}${SAVE_BUNDLE_EXTENSION}`;
  }
  return `${modSeg}-saves-${stamp}${SAVE_BUNDLE_EXTENSION}`;
}

export function parseSaveImportText(rawText: string): ParseSaveImportResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { ok: false, error: t('存档文件内容为空') };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: t('无法解析存档文件（不是有效的 JSON）') };
  }

  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    if (record.format === SAVE_BUNDLE_FORMAT) {
      const res = SaveBundleSchema.safeParse(parsed);
      if (!res.success) {
        return { ok: false, error: t('存档包格式无效或版本不兼容') };
      }
      return {
        ok: true,
        saves: deduplicateSavesNewestFirst(res.data.saves),
        modStorage: res.data.modStorage ?? {},
        sourceKind: 'bundle',
      };
    }

    const single = GameSaveDataSchema.safeParse(parsed);
    if (single.success) {
      return {
        ok: true,
        saves: [single.data],
        modStorage: {},
        sourceKind: 'single-save',
      };
    }
    return { ok: false, error: t('不支持的存档文件格式') };
  }

  if (Array.isArray(parsed) && parsed.length > 0) {
    const arr = z.array(GameSaveDataSchema).min(1).safeParse(parsed);
    if (arr.success) {
      return {
        ok: true,
        saves: deduplicateSavesNewestFirst(arr.data),
        modStorage: {},
        sourceKind: 'save-array',
      };
    }
  }

  return { ok: false, error: t('不支持的存档文件格式') };
}

export function planSaveImport(opts: {
  incomingSaves: readonly GameSaveData[];
  incomingModStorage?: Record<string, Record<string, unknown>>;
  existingSaves: readonly GameSaveData[];
  targetModId?: string;
}): SaveImportPlan {
  const deduped = deduplicateSavesNewestFirst(opts.incomingSaves);
  const existingKeys = new Set(
    opts.existingSaves.map((sv) => makeScopedSaveStorageKey(sv.modId, sv.slotId))
  );

  const matched: GameSaveData[] = [];
  const otherModsMap = new Map<string, string>();
  let skippedOtherMods = 0;

  for (const sv of deduped) {
    if (opts.targetModId && sv.modId !== opts.targetModId) {
      skippedOtherMods += 1;
      if (!otherModsMap.has(sv.modId)) {
        otherModsMap.set(sv.modId, sv.modName || sv.modId);
      }
      continue;
    }
    matched.push(sv);
  }

  const matchedModIds = new Set(matched.map((sv) => sv.modId));
  const modStorage: Record<string, Record<string, unknown>> = {};
  if (opts.incomingModStorage) {
    for (const [id, data] of Object.entries(opts.incomingModStorage)) {
      if (!matchedModIds.has(id) || !data || typeof data !== 'object' || Array.isArray(data)) continue;
      if (Object.keys(data).length === 0) continue;
      modStorage[id] = data;
    }
  }

  const conflictingSlots: Array<{ modId: string; modName: string; slotId: string }> = [];
  const byModMap = new Map<string, { modId: string; modName: string; count: number; overwriteCount: number }>();
  let newCount = 0;
  let overwriteCount = 0;

  for (const sv of matched) {
    const key = makeScopedSaveStorageKey(sv.modId, sv.slotId);
    const isOverwrite = existingKeys.has(key);
    if (isOverwrite) {
      overwriteCount += 1;
      conflictingSlots.push({
        modId: sv.modId,
        modName: sv.modName || sv.modId,
        slotId: sv.slotId,
      });
    } else {
      newCount += 1;
    }
    const existingGroup = byModMap.get(sv.modId);
    if (existingGroup) {
      existingGroup.count += 1;
      if (isOverwrite) existingGroup.overwriteCount += 1;
    } else {
      byModMap.set(sv.modId, {
        modId: sv.modId,
        modName: sv.modName || sv.modId,
        count: 1,
        overwriteCount: isOverwrite ? 1 : 0,
      });
    }
  }

  return {
    saves: matched,
    modStorage,
    newCount,
    overwriteCount,
    conflictingSlots,
    skippedOtherMods,
    otherModIds: Array.from(otherModsMap.keys()),
    otherModNames: Array.from(otherModsMap.values()),
    byMod: Array.from(byModMap.values()),
  };
}

export function groupSavesByMod(saves: readonly GameSaveData[]): SaveGroup[] {
  const groups = new Map<string, SaveGroup>();
  for (const sv of deduplicateSavesNewestFirst(saves)) {
    const existing = groups.get(sv.modId);
    if (existing) {
      existing.saves.push(sv);
      if (String(sv.savedAt ?? '') > existing.latestSavedAt) {
        existing.latestSavedAt = String(sv.savedAt ?? '');
      }
      if (!existing.modName && sv.modName) {
        existing.modName = sv.modName;
      }
    } else {
      groups.set(sv.modId, {
        modId: sv.modId,
        modName: sv.modName || sv.modId,
        latestSavedAt: String(sv.savedAt ?? ''),
        saves: [sv],
      });
    }
  }
  return Array.from(groups.values()).sort((a, b) =>
    b.latestSavedAt.localeCompare(a.latestSavedAt)
  );
}
