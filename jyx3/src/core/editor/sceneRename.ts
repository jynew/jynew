import type { ModPackage } from '../schema/modSchema';
import { t as tr } from '../i18n';

export const SCENE_ID_MAX_LENGTH = 64;
const SCENE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

export interface SceneIdRenameResult {
  ok: boolean;
  error?: string;
  oldId: string;
  newId: string;
  updatedRefs: number;
  breakdown: {
    startScene: boolean;
    worldMap: boolean;
    portals: number;
    battles: number;
    teleports: number;
    customTableRefs: number;
  };
  scriptWarnings: string[];
  matchingShopIds: string[];
}

export function validateSceneId(
  raw: string,
  existingIds: Iterable<string>,
  ignoreId?: string
): { ok: true; id: string } | { ok: false; error: string } {
  const id = raw.trim();
  if (!id) {
    return { ok: false, error: tr('场景 ID 不能为空') };
  }
  if (id.length > SCENE_ID_MAX_LENGTH) {
    return { ok: false, error: tr('场景 ID 长度不能超过 {max} 个字符', { max: SCENE_ID_MAX_LENGTH }) };
  }
  if (!SCENE_ID_PATTERN.test(id)) {
    return { ok: false, error: tr('场景 ID 仅支持字母、数字、下划线 (_) 与短横线 (-)') };
  }
  for (const existing of existingIds) {
    if (ignoreId !== undefined && existing === ignoreId) continue;
    if (existing === id) {
      return { ok: false, error: tr('场景 ID「{id}」已存在，请更换', { id }) };
    }
  }
  return { ok: true, id };
}

export function nextReadableSceneId(existingIds: Iterable<string>, prefix = 'scene'): string {
  const used = new Set(existingIds);
  let i = 1;
  while (used.has(`${prefix}_${i}`)) {
    i++;
  }
  return `${prefix}_${i}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scans MOD scripts for exact string-literal references (`'id'`, `"id"`, `` `id` ``)
 * so the editor can warn authors to review hardcoded scene IDs without blindly rewriting code.
 */
export function findSceneIdScriptRefs(
  scripts: Record<string, string> | undefined,
  sceneId: string
): string[] {
  if (!scripts || !sceneId) return [];
  const esc = escapeRegExp(sceneId);
  const re = new RegExp(`(['"\`])${esc}\\1`);
  const matches: string[] = [];
  for (const [key, src] of Object.entries(scripts)) {
    if (typeof src === 'string' && re.test(src)) {
      matches.push(key);
    }
  }
  return matches.sort();
}

/**
 * Validates and renames `oldId` -> `newId` across ALL 7 ModPackage sceneId reference sites:
 * 1. `draft.scenes[i].id`
 * 2. `draft.startSceneId`
 * 3. `draft.jyx2Meta.worldMapSceneId`
 * 4. `draft.scenes[*].portals[*].targetSceneId`
 * 5. `draft.battles[*].sceneId`
 * 6. `draft.events[*].nodes[*].data.sceneId` (for `type === 'teleport'`)
 * 7. `draft.customTables[*]` fields with `type === 'ref' && refTarget === 'scenes'`
 */
export function renameSceneIdInMod(
  draft: ModPackage,
  oldId: string,
  rawNewId: string
): SceneIdRenameResult {
  const emptyBreakdown = {
    startScene: false,
    worldMap: false,
    portals: 0,
    battles: 0,
    teleports: 0,
    customTableRefs: 0,
  };
  const target = draft.scenes.find((s) => s.id === oldId);
  if (!target) {
    return {
      ok: false,
      error: tr('未找到要重命名的场景：{id}', { id: oldId }),
      oldId,
      newId: rawNewId.trim(),
      updatedRefs: 0,
      breakdown: emptyBreakdown,
      scriptWarnings: [],
      matchingShopIds: [],
    };
  }
  const checked = validateSceneId(
    rawNewId,
    draft.scenes.map((s) => s.id),
    oldId
  );
  if (!checked.ok) {
    return {
      ok: false,
      error: checked.error,
      oldId,
      newId: rawNewId.trim(),
      updatedRefs: 0,
      breakdown: emptyBreakdown,
      scriptWarnings: [],
      matchingShopIds: [],
    };
  }
  const newId = checked.id;
  if (newId === oldId) {
    return {
      ok: true,
      oldId,
      newId,
      updatedRefs: 0,
      breakdown: emptyBreakdown,
      scriptWarnings: [],
      matchingShopIds: [],
    };
  }

  target.id = newId;
  const breakdown = { ...emptyBreakdown };
  let updatedRefs = 0;

  if (draft.startSceneId === oldId) {
    draft.startSceneId = newId;
    breakdown.startScene = true;
    updatedRefs++;
  }
  if (draft.jyx2Meta?.worldMapSceneId === oldId) {
    draft.jyx2Meta.worldMapSceneId = newId;
    breakdown.worldMap = true;
    updatedRefs++;
  }
  for (const sc of draft.scenes) {
    for (const portal of sc.portals ?? []) {
      if (portal.targetSceneId === oldId) {
        portal.targetSceneId = newId;
        breakdown.portals++;
        updatedRefs++;
      }
    }
  }
  for (const battle of draft.battles ?? []) {
    if (battle.sceneId === oldId) {
      battle.sceneId = newId;
      breakdown.battles++;
      updatedRefs++;
    }
  }
  for (const ev of draft.events ?? []) {
    for (const node of ev.nodes ?? []) {
      if (node.type === 'teleport' && node.data?.sceneId === oldId) {
        node.data.sceneId = newId;
        breakdown.teleports++;
        updatedRefs++;
      }
    }
  }
  for (const tbl of draft.customTables ?? []) {
    const sceneRefFields = (tbl.fields ?? []).filter(
      (f) => f.type === 'ref' && f.refTarget === 'scenes'
    );
    if (sceneRefFields.length === 0) continue;
    for (const f of sceneRefFields) {
      if (f.defaultValue === oldId) {
        f.defaultValue = newId;
        breakdown.customTableRefs++;
        updatedRefs++;
      }
    }
    for (const row of tbl.rows ?? []) {
      for (const f of sceneRefFields) {
        if (row[f.key] === oldId) {
          row[f.key] = newId;
          breakdown.customTableRefs++;
          updatedRefs++;
        }
      }
    }
  }

  const scriptWarnings = findSceneIdScriptRefs(draft.scripts, oldId);
  const matchingShopIds = (draft.shops ?? [])
    .filter((sh) => sh.id === oldId)
    .map((sh) => sh.id);

  return {
    ok: true,
    oldId,
    newId,
    updatedRefs,
    breakdown,
    scriptWarnings,
    matchingShopIds,
  };
}
