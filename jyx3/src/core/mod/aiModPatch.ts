import { z } from 'zod';
import {
  BattleDefSchema,
  BattleGridConfigSchema,
  CharacterDefSchema,
  CharacterItemEntrySchema,
  EventGraphSchema,
  GridCellTypeSchema,
  ItemDefSchema,
  ModMetaSchema,
  ModPackageSchema,
  SceneChestSchema,
  SceneDefSchema,
  SceneNpcSchema,
  ScenePortalSchema,
  ScenePropSchema,
  SceneThemeSchema,
  SceneTriggerSchema,
  ShopDefSchema,
  SkillDefSchema,
  Vec3Schema,
  type ModPackage,
} from '../schema/modSchema';
import { buildAiContextSnapshot } from './modProjectFormat';
import { validateMod, type ModValidationResult } from './validateMod';
import { t as tr } from '../i18n';

export const AiScenePatchSchema = z.object({
  name: z.string().min(1).optional(),
  subtitle: z.string().optional(),
  theme: SceneThemeSchema.optional(),
  groundSize: z.number().min(20).max(320).optional(),
  bgmId: z.string().optional(),
  ambientColor: z.string().optional(),
  fogColor: z.string().optional(),
  isWorldMap: z.boolean().optional(),
  spawnPoint: Vec3Schema.extend({ rotY: z.number().default(0) }).optional(),
  sceneGltfUrl: z.string().optional(),
  sceneMetaUrl: z.string().optional(),
  battleGrid: BattleGridConfigSchema.optional(),
});

/**
 * Zod 4 applies `.default()` even inside `.partial()`, which would reset every field the patch
 * does not mention. Unwrap the defaults so that only the given fields come through.
 */
const ModMetaPatchSchema = z.object(
  Object.fromEntries(
    Object.entries(ModMetaSchema.shape).map(([key, field]) => [
      key,
      z.optional(field instanceof z.ZodDefault ? field.unwrap() : field),
    ])
  )
) as unknown as z.ZodType<Partial<ModPackage['meta']>>;

export const AiModOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('updateMeta'),
    meta: ModMetaPatchSchema,
  }),
  z.object({
    op: z.literal('updateStartConfig'),
    startSceneId: z.string().min(1).optional(),
    protagonistId: z.string().min(1).optional(),
    startingSilver: z.number().int().min(0).optional(),
    startingPartyIds: z.array(z.string()).optional(),
    startingItems: z.array(CharacterItemEntrySchema).optional(),
  }),
  z.object({
    op: z.literal('upsertScene'),
    scene: SceneDefSchema,
  }),
  z.object({
    op: z.literal('patchScene'),
    sceneId: z.string().min(1),
    patch: AiScenePatchSchema,
  }),
  z.object({
    op: z.literal('deleteScene'),
    sceneId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertProp'),
    sceneId: z.string().min(1),
    prop: ScenePropSchema,
  }),
  z.object({
    op: z.literal('deleteProp'),
    sceneId: z.string().min(1),
    propId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertNpc'),
    sceneId: z.string().min(1),
    npc: SceneNpcSchema,
  }),
  z.object({
    op: z.literal('deleteNpc'),
    sceneId: z.string().min(1),
    npcId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertChest'),
    sceneId: z.string().min(1),
    chest: SceneChestSchema,
  }),
  z.object({
    op: z.literal('deleteChest'),
    sceneId: z.string().min(1),
    chestId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertPortal'),
    sceneId: z.string().min(1),
    portal: ScenePortalSchema,
  }),
  z.object({
    op: z.literal('deletePortal'),
    sceneId: z.string().min(1),
    portalId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertTrigger'),
    sceneId: z.string().min(1),
    trigger: SceneTriggerSchema,
  }),
  z.object({
    op: z.literal('deleteTrigger'),
    sceneId: z.string().min(1),
    triggerId: z.string().min(1),
  }),
  z.object({
    op: z.literal('setBattleGridCells'),
    sceneId: z.string().min(1),
    cells: z.record(z.string(), GridCellTypeSchema),
    gridConfig: z
      .object({
        cols: z.number().int().min(6).max(64).optional(),
        rows: z.number().int().min(6).max(64).optional(),
        cellSize: z.number().min(0.5).max(4).optional(),
        originX: z.number().optional(),
        originZ: z.number().optional(),
      })
      .optional(),
    replace: z.boolean().optional(),
  }),
  z.object({
    op: z.literal('upsertCharacter'),
    character: CharacterDefSchema,
  }),
  z.object({
    op: z.literal('deleteCharacter'),
    characterId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertSkill'),
    skill: SkillDefSchema,
  }),
  z.object({
    op: z.literal('deleteSkill'),
    skillId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertItem'),
    item: ItemDefSchema,
  }),
  z.object({
    op: z.literal('deleteItem'),
    itemId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertBattle'),
    battle: BattleDefSchema,
  }),
  z.object({
    op: z.literal('deleteBattle'),
    battleId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertShop'),
    shop: ShopDefSchema,
  }),
  z.object({
    op: z.literal('deleteShop'),
    shopId: z.string().min(1),
  }),
  z.object({
    op: z.literal('upsertEvent'),
    event: EventGraphSchema,
  }),
  z.object({
    op: z.literal('deleteEvent'),
    eventId: z.string().min(1),
  }),
  z.object({
    op: z.literal('setScript'),
    key: z.string().min(1),
    code: z.string(),
  }),
  z.object({
    op: z.literal('deleteScript'),
    key: z.string().min(1),
  }),
  z.object({
    op: z.literal('setLuaScript'),
    key: z.string().min(1),
    code: z.string(),
  }),
  z.object({
    op: z.literal('deleteLuaScript'),
    key: z.string().min(1),
  }),
]);
export type AiModOperation = z.infer<typeof AiModOperationSchema>;

export const AiModPatchSchema = z.object({
  summary: z.string().optional(),
  operations: z.array(AiModOperationSchema).min(1),
});
export type AiModPatch = z.infer<typeof AiModPatchSchema>;

export type ApplyAiPatchResult =
  | {
      ok: true;
      mod: ModPackage;
      operationsApplied: number;
      summary: string[];
      validation: ModValidationResult;
      touchedSceneId?: string;
      touchedEventId?: string;
    }
  | {
      ok: false;
      error: string;
    };

export function extractJsonPayload(
  rawText: string
): { ok: true; data: unknown } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: tr('输入内容为空') };
  }

  // 1. Try direct JSON parse first
  try {
    return { ok: true, data: JSON.parse(trimmed) as unknown };
  } catch {
    // continue to fenced/substring extraction
  }

  // 2. Try fenced code block ```json ... ``` or ``` ... ```
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenceMatch?.[1]) {
    try {
      return { ok: true, data: JSON.parse(fenceMatch[1].trim()) as unknown };
    } catch {
      // fall through
    }
  }

  // 3. Try outermost { ... }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const slice = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return { ok: true, data: JSON.parse(slice) as unknown };
    } catch (err) {
      return {
        ok: false,
        error: tr('JSON 解析失败: {message}', { message: (err as Error).message }),
      };
    }
  }

  return { ok: false, error: tr('未在内容中找到有效的 JSON 对象') };
}

function upsertById<T extends { id: string }>(list: T[], item: T): 'updated' | 'inserted' {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx >= 0) {
    list[idx] = item;
    return 'updated';
  }
  list.push(item);
  return 'inserted';
}

export function applyAiModPatch(
  baseMod: ModPackage,
  rawInput: unknown
): ApplyAiPatchResult {
  const draft = JSON.parse(JSON.stringify(baseMod)) as ModPackage;
  let operations: AiModOperation[] | null = null;
  const summary: string[] = [];
  let touchedSceneId: string | undefined;
  let touchedEventId: string | undefined;

  if (
    rawInput !== null &&
    typeof rawInput === 'object' &&
    'operations' in (rawInput as Record<string, unknown>)
  ) {
    const patchRes = AiModPatchSchema.safeParse(rawInput);
    if (!patchRes.success) {
      const iss = patchRes.error.issues[0];
      return {
        ok: false,
        error: tr('AI 补丁格式校验失败 ({val}: {message})', { val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('格式错误') }),
      };
    }
    operations = patchRes.data.operations;
    if (patchRes.data.summary?.trim()) {
      summary.push(patchRes.data.summary.trim());
    }
  } else {
    // Support full ModPackage replacement
    const fullPkg = ModPackageSchema.safeParse(rawInput);
    if (fullPkg.success) {
      const nextMod = fullPkg.data;
      const validation = validateMod(nextMod);
      return {
        ok: true,
        mod: nextMod,
        operationsApplied: 1,
        summary: [tr('替换整个 MOD 工程为【{name}】({scenesCount} 场景)', { name: nextMod.meta.name, scenesCount: nextMod.scenes.length })],
        validation,
        touchedSceneId: nextMod.scenes[0]?.id,
        touchedEventId: nextMod.events[0]?.id,
      };
    }

    const obj =
      rawInput !== null && typeof rawInput === 'object'
        ? (rawInput as Record<string, unknown>)
        : null;

    const looksLikeEventGraph = Boolean(obj && Array.isArray(obj.nodes));
    const singleEvent = looksLikeEventGraph ? EventGraphSchema.safeParse(rawInput) : null;
    if (singleEvent?.success) {
      operations = [{ op: 'upsertEvent', event: singleEvent.data }];
    } else {
      const looksLikeScene = Boolean(
        obj &&
          !Array.isArray(obj.nodes) &&
          ('theme' in obj ||
            'spawnPoint' in obj ||
            'props' in obj ||
            'npcs' in obj ||
            'chests' in obj ||
            'portals' in obj ||
            'triggers' in obj ||
            'battleGrid' in obj ||
            'groundSize' in obj ||
            'sceneGltfUrl' in obj)
      );
      const singleScene = looksLikeScene ? SceneDefSchema.safeParse(rawInput) : null;
      if (singleScene?.success) {
        operations = [{ op: 'upsertScene', scene: singleScene.data }];
      } else {
        const patchAttempt = AiModPatchSchema.safeParse(rawInput);
        const iss = !patchAttempt.success ? patchAttempt.error.issues[0] : undefined;
        return {
          ok: false,
          error: tr('无法识别的 JSON 结构 ({val}: {message})', { val: iss?.path.join('.') || 'root', message: iss?.message ?? tr('需为 AiModPatch / SceneDef / EventGraph / ModPackage') }),
        };
      }
    }
  }

  for (const op of operations) {
    switch (op.op) {
      case 'updateMeta': {
        draft.meta = { ...draft.meta, ...op.meta };
        summary.push(tr('更新 MOD 元信息「{name}」', { name: draft.meta.name }));
        break;
      }
      case 'updateStartConfig': {
        if (op.startSceneId !== undefined) draft.startSceneId = op.startSceneId;
        if (op.protagonistId !== undefined) draft.protagonistId = op.protagonistId;
        if (op.startingSilver !== undefined) draft.startingSilver = op.startingSilver;
        if (op.startingPartyIds !== undefined) draft.startingPartyIds = op.startingPartyIds;
        if (op.startingItems !== undefined) draft.startingItems = op.startingItems;
        summary.push(tr('更新初始出生场景 / 队伍 / 银两配置'));
        break;
      }
      case 'upsertScene': {
        const action = upsertById(draft.scenes, op.scene);
        touchedSceneId = op.scene.id;
        summary.push(tr('{val}场景「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.scene.name, id: op.scene.id }));
        break;
      }
      case 'patchScene': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) {
          return { ok: false, error: tr('patchScene 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        }
        Object.assign(sc, op.patch);
        touchedSceneId = sc.id;
        summary.push(tr('调整场景「{name}」({id}) 属性', { name: sc.name, id: sc.id }));
        break;
      }
      case 'deleteScene': {
        if (draft.scenes.length <= 1) {
          return { ok: false, error: tr('deleteScene 失败：至少保留 1 个场景') };
        }
        const before = draft.scenes.length;
        draft.scenes = draft.scenes.filter((s) => s.id !== op.sceneId);
        if (draft.scenes.length === before) {
          return { ok: false, error: tr('deleteScene 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        }
        if (draft.startSceneId === op.sceneId) {
          draft.startSceneId = draft.scenes[0].id;
        }
        summary.push(tr('删除场景 {sceneId}', { sceneId: op.sceneId }));
        break;
      }
      case 'upsertProp': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('upsertProp 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        const action = upsertById(sc.props, op.prop);
        touchedSceneId = sc.id;
        summary.push(
          tr('场景[{id}] {val}摆件「{name}」({kind}) @ ({x}, {y}, {z})', { id: sc.id, val: action === 'inserted' ? tr('放置') : tr('更新'), name: op.prop.name, kind: op.prop.kind, x: op.prop.position.x, y: op.prop.position.y, z: op.prop.position.z })
        );
        break;
      }
      case 'deleteProp': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('deleteProp 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        sc.props = sc.props.filter((p) => p.id !== op.propId);
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 移除摆件 {propId}', { id: sc.id, propId: op.propId }));
        break;
      }
      case 'upsertNpc': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('upsertNpc 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        const action = upsertById(sc.npcs, op.npc);
        touchedSceneId = sc.id;
        summary.push(
          tr('场景[{id}] {val} NPC「{characterId}」@ ({x}, {y}, {z})', { id: sc.id, val: action === 'inserted' ? tr('放置') : tr('更新'), characterId: op.npc.displayName || op.npc.characterId, x: op.npc.position.x, y: op.npc.position.y, z: op.npc.position.z })
        );
        break;
      }
      case 'deleteNpc': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('deleteNpc 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        sc.npcs = sc.npcs.filter((n) => n.id !== op.npcId);
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 移除 NPC {npcId}', { id: sc.id, npcId: op.npcId }));
        break;
      }
      case 'upsertChest': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('upsertChest 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        const action = upsertById(sc.chests, op.chest);
        touchedSceneId = sc.id;
        summary.push(
          tr('场景[{id}] {val}宝箱「{name}」({x}, {y}, {z})', { id: sc.id, val: action === 'inserted' ? tr('放置') : tr('更新'), name: op.chest.name, x: op.chest.position.x, y: op.chest.position.y, z: op.chest.position.z })
        );
        break;
      }
      case 'deleteChest': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('deleteChest 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        sc.chests = sc.chests.filter((c) => c.id !== op.chestId);
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 移除宝箱 {chestId}', { id: sc.id, chestId: op.chestId }));
        break;
      }
      case 'upsertPortal': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('upsertPortal 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        const action = upsertById(sc.portals, op.portal);
        touchedSceneId = sc.id;
        summary.push(
          tr('场景[{id}] {val}传送点「{label}」-> {targetSceneId}', { id: sc.id, val: action === 'inserted' ? tr('放置') : tr('更新'), label: op.portal.label, targetSceneId: op.portal.targetSceneId })
        );
        break;
      }
      case 'deletePortal': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('deletePortal 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        sc.portals = sc.portals.filter((p) => p.id !== op.portalId);
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 移除传送点 {portalId}', { id: sc.id, portalId: op.portalId }));
        break;
      }
      case 'upsertTrigger': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('upsertTrigger 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        const action = upsertById(sc.triggers, op.trigger);
        touchedSceneId = sc.id;
        summary.push(
          tr('场景[{id}] {val}触发器「{name}」({eventId})', { id: sc.id, val: action === 'inserted' ? tr('放置') : tr('更新'), name: op.trigger.name, eventId: op.trigger.eventId })
        );
        break;
      }
      case 'deleteTrigger': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) return { ok: false, error: tr('deleteTrigger 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        sc.triggers = sc.triggers.filter((t) => t.id !== op.triggerId);
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 移除触发器 {triggerId}', { id: sc.id, triggerId: op.triggerId }));
        break;
      }
      case 'setBattleGridCells': {
        const sc = draft.scenes.find((s) => s.id === op.sceneId);
        if (!sc) {
          return { ok: false, error: tr('setBattleGridCells 失败：找不到场景 "{sceneId}"', { sceneId: op.sceneId }) };
        }
        if (op.gridConfig) {
          sc.battleGrid = { ...sc.battleGrid, ...op.gridConfig };
        }
        const nextCells = op.replace ? {} : { ...sc.battleGrid.cells };
        for (const [k, v] of Object.entries(op.cells)) {
          if (v === 'walkable') delete nextCells[k];
          else nextCells[k] = v;
        }
        sc.battleGrid.cells = nextCells;
        touchedSceneId = sc.id;
        summary.push(tr('场景[{id}] 更新战棋格网 ({count} 格)', { id: sc.id, count: Object.keys(op.cells).length }));
        break;
      }
      case 'upsertCharacter': {
        const action = upsertById(draft.characters, op.character);
        summary.push(tr('{val}角色「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.character.name, id: op.character.id }));
        break;
      }
      case 'deleteCharacter': {
        if (draft.characters.length <= 1) {
          return { ok: false, error: tr('deleteCharacter 失败：至少保留 1 名角色') };
        }
        draft.characters = draft.characters.filter((c) => c.id !== op.characterId);
        summary.push(tr('删除角色 {characterId}', { characterId: op.characterId }));
        break;
      }
      case 'upsertSkill': {
        const action = upsertById(draft.skills, op.skill);
        summary.push(tr('{val}武学「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.skill.name, id: op.skill.id }));
        break;
      }
      case 'deleteSkill': {
        if (draft.skills.length <= 1) {
          return { ok: false, error: tr('deleteSkill 失败：至少保留 1 门武学') };
        }
        draft.skills = draft.skills.filter((s) => s.id !== op.skillId);
        summary.push(tr('删除武学 {skillId}', { skillId: op.skillId }));
        break;
      }
      case 'upsertItem': {
        const action = upsertById(draft.items, op.item);
        summary.push(tr('{val}物品「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.item.name, id: op.item.id }));
        break;
      }
      case 'deleteItem': {
        draft.items = draft.items.filter((i) => i.id !== op.itemId);
        summary.push(tr('删除物品 {itemId}', { itemId: op.itemId }));
        break;
      }
      case 'upsertBattle': {
        const action = upsertById(draft.battles, op.battle);
        summary.push(tr('{val}战斗「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.battle.name, id: op.battle.id }));
        break;
      }
      case 'deleteBattle': {
        draft.battles = draft.battles.filter((b) => b.id !== op.battleId);
        summary.push(tr('删除战斗 {battleId}', { battleId: op.battleId }));
        break;
      }
      case 'upsertShop': {
        const action = upsertById(draft.shops, op.shop);
        summary.push(tr('{val}商店「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.shop.name, id: op.shop.id }));
        break;
      }
      case 'deleteShop': {
        draft.shops = draft.shops.filter((s) => s.id !== op.shopId);
        summary.push(tr('删除商店 {shopId}', { shopId: op.shopId }));
        break;
      }
      case 'upsertEvent': {
        const action = upsertById(draft.events, op.event);
        touchedEventId = op.event.id;
        summary.push(tr('{val}剧情事件「{name}」({id})', { val: action === 'inserted' ? tr('新增') : tr('更新'), name: op.event.name, id: op.event.id }));
        break;
      }
      case 'deleteEvent': {
        draft.events = draft.events.filter((e) => e.id !== op.eventId);
        summary.push(tr('删除剧情事件 {eventId}', { eventId: op.eventId }));
        break;
      }
      case 'setScript':
      case 'setLuaScript': {
        draft.scripts = { ...(draft.scripts ?? {}), [op.key]: op.code };
        summary.push(tr('写入 TS 脚本 {key}', { key: op.key }));
        break;
      }
      case 'deleteScript':
      case 'deleteLuaScript': {
        if (draft.scripts) {
          const next = { ...draft.scripts };
          delete next[op.key];
          draft.scripts = next;
        }
        summary.push(tr('删除 TS 脚本 {key}', { key: op.key }));
        break;
      }
    }
  }

  const validation = validateMod(draft);
  return {
    ok: true,
    mod: draft,
    operationsApplied: operations.length,
    summary,
    validation,
    touchedSceneId,
    touchedEventId,
  };
}

export function buildAiPromptPackage(
  mod: ModPackage,
  opts: {
    userRequest: string;
    focusSceneId?: string;
    focusScope: 'scene' | 'story' | 'data' | 'full';
  }
): {
  systemPrompt: string;
  userPrompt: string;
  fullPrompt: string;
} {
  const ctx = buildAiContextSnapshot(mod);
  const focusScene = opts.focusSceneId
    ? mod.scenes.find((s) => s.id === opts.focusSceneId) ?? mod.scenes[0]
    : mod.scenes[0];

  const systemPrompt = [
    tr('你是 JYX3 3D 武侠战棋 RPG 引擎的专业 MOD 策划与关卡工程师。'),
    tr('请严格输出合法 JSON（不要输出多余解释，可用 ```json ... ``` 包裹），格式必须符合 AiModPatch 协议：'),
    tr('{ "summary": "简短中文摘要", "operations": [ ... ] }'),
    '',
    tr('支持的 op 操作类型：'),
    '- updateMeta, updateStartConfig',
    '- upsertScene, patchScene, deleteScene',
    '- upsertProp (sceneId, prop), deleteProp',
    '- upsertNpc (sceneId, npc), deleteNpc',
    '- upsertChest (sceneId, chest), deleteChest',
    '- upsertPortal (sceneId, portal), deletePortal',
    '- upsertTrigger (sceneId, trigger), deleteTrigger',
    '- setBattleGridCells (sceneId, cells, gridConfig?, replace?)',
    '- upsertCharacter, deleteCharacter, upsertSkill, deleteSkill, upsertItem, deleteItem',
    '- upsertBattle, deleteBattle, upsertShop, deleteShop',
    '- upsertEvent, deleteEvent, setScript, deleteScript',
    '',
    tr('关键约束：'),
    tr('1. 所有引用 ID（characterId, itemId, teachesSkillId, battleId, shopId, eventId, targetSceneId）必须在本补丁内新增或已存在于上下文索引中。'),
    tr('2. EventGraph 必须包含至少 1 个 type="start" 节点，且所有 next / outputs / choices[].nextNodeId 指向同一事件内的有效节点 ID；也可以通过 setScript 编写 TypeScript 脚本（scripts/events/*.ts 或 scripts/index.ts）并用 events/<key>#<fn> 绑定。'),
    tr('3. 3D 坐标为右手系 Y-up（单位：米，地面通常为 y = 0）；场景主题、摆件 kind、SkillDef.coverType（必须大写）必须使用枚举列表中的合法值。'),
    tr('4. 完整引擎文档与 TypeScript SDK 类型定义已随工程生成至 AGENTS.md 与 .jyx3/jyx3.d.ts。'),
  ].join('\n');

  const scopeExtra =
    opts.focusScope === 'scene' && focusScene
      ? tr('\n当前聚焦场景完整定义 ({id}):\n{val}', { id: focusScene.id, val: JSON.stringify(focusScene, null, 2) })
      : opts.focusScope === 'story'
        ? tr('\n当前剧情事件列表:\n{val}', { val: JSON.stringify(mod.events, null, 2) })
        : '';

  const patchExample = JSON.stringify(
    {
      summary: tr('在当前场景放置秘宝木箱并新增引路 NPC 与对话事件'),
      operations: [
        {
          op: 'upsertEvent',
          event: {
            id: 'ev_ai_guide',
            name: tr('侠客指点'),
            description: tr('AI 生成对话事件'),
            nodes: [
              {
                id: 'n_start',
                type: 'start',
                position: { x: 80, y: 140 },
                data: {},
                next: 'n_talk',
                outputs: {},
              },
              {
                id: 'n_talk',
                type: 'talk',
                position: { x: 320, y: 140 },
                data: { speakerId: mod.protagonistId, text: tr('前方凉亭旁藏着一只木箱，不妨前去一探。') },
                outputs: {},
              },
            ],
          },
        },
        {
          op: 'upsertChest',
          sceneId: focusScene?.id ?? mod.startSceneId,
          chest: {
            id: 'chest_ai_1',
            name: tr('玄铁秘匣'),
            position: { x: 4, y: 0, z: -2 },
            rotY: 0,
            silver: 180,
            items: mod.items[0] ? [{ itemId: mod.items[0].id, count: 2 }] : [],
          },
        },
      ],
    },
    null,
    2
  );

  const userPrompt = [
    tr('## 编辑范围: {focusScope}{val}', { focusScope: opts.focusScope, val: focusScene ? tr(' (当前场景: {name} [{id}])', { name: focusScene.name, id: focusScene.id }) : '' }),
    tr('## 用户需求:\n{val}', { val: opts.userRequest.trim() || tr('请基于当前场景补充合理的建筑摆件、NPC、宝箱与剧情事件。') }),
    '',
    tr('## 当前 MOD 上下文索引 (ai-context.json):'),
    JSON.stringify(ctx, null, 2),
    scopeExtra,
    '',
    tr('## AiModPatch JSON 示例:'),
    patchExample,
  ].join('\n');

  return {
    systemPrompt,
    userPrompt,
    fullPrompt: `${systemPrompt}\n\n${userPrompt}`,
  };
}
