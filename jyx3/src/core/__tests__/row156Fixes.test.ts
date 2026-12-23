import { describe, expect, it } from 'vitest';
import { setSceneObjectVisible } from '../rpg/sceneObjects';
import {
  pruneSlotTriggeredOnce,
  repairRoamingShopKeepers,
  resolveRoamingMerchantEventId,
} from '../save/legacyTriggerRepair';
import {
  applyCraftedItemsToInventory,
  applyExpAndLevelUp,
  createRoleInstance,
  getManualMakeExpNeeded,
  getManualStepExpNeeded,
} from '../rpg/roleLogic';
import { computeTransportWeiPatch } from '../../store/gameStore';
import { ItemDefSchema, SceneDefSchema, SceneTriggerSchema, type ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function makeMinimalMod(): ModPackage {
  const mod: ModPackage = structuredClone(TEST_MOD);
  mod.items = [
    ItemDefSchema.parse({ id: '171', name: '药材', description: '药材', type: 'quest', price: 10 }),
    ItemDefSchema.parse({ id: '25', name: '九转熊蛇丸', description: '丸药', type: 'consumable', hp: 100, price: 100 }),
    ItemDefSchema.parse({ id: '17', name: '天王保命丹', description: '神丹', type: 'consumable', hp: 500, price: 500 }),
    ItemDefSchema.parse({
      id: '50',
      name: '胡青牛医书',
      description: '医书',
      type: 'manual',
      expNeeded: 100,
      needMaterialId: '171',
      expForMakeItem: 50,
      makeItems: [
        { itemId: '25', count: 11 },
        { itemId: '17', count: 15 },
      ],
    }),
    ItemDefSchema.parse({
      id: '41',
      name: '十八泥偶',
      description: '调和内力',
      type: 'manual',
      expNeeded: 50,
      setsMpType: 'harmony',
    }),
  ];
  mod.scenes = [
    SceneDefSchema.parse({
      id: '72',
      name: '冰火岛',
      bgmId: '',
      groundSize: 32,
      spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
      npcs: [
        {
          id: 'npc_72_4_1',
          characterId: mod.protagonistId,
          displayName: '床榻休息',
          position: { x: 0, y: 0, z: 0 },
          rotY: 0,
          interactRadius: 2,
          hiddenByDefault: false,
          eventIndex: 4,
          eventId: 'lua:68',
          targetNodePaths: ['Level/Bake/Static/Others/Bed_2', 'Level/Dynamic/金毛'],
        },
        {
          id: 'npc_72_single',
          characterId: mod.protagonistId,
          displayName: '单独物体',
          position: { x: 1, y: 0, z: 0 },
          rotY: 0,
          interactRadius: 2,
          hiddenByDefault: false,
          eventIndex: 5,
          eventId: 'lua:69',
          targetNodePaths: ['Level/Dynamic/单品'],
        },
      ],
      chests: [],
      portals: [],
      triggers: [
        {
          id: 'trig_72_3_1',
          name: '触发3',
          position: { x: 0, y: 0, z: 0 },
          radius: 3,
          eventId: 'lua:0',
          eventIndex: 3,
          once: true,
          autoTrigger: true,
        },
        {
          id: 'trig_wumingshangu_intro',
          name: '初入',
          position: { x: 0, y: 0, z: 0 },
          radius: 3,
          eventId: 'lua:intro',
          once: true,
          autoTrigger: true,
        },
      ],
      props: [],
    }),
    SceneDefSchema.parse({
      id: '1',
      name: '河洛客栈',
      bgmId: '',
      groundSize: 32,
      spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
      npcs: [
        {
          id: 'npc_1_16',
          characterId: mod.protagonistId,
          displayName: '韦小宝',
          position: { x: 0, y: 0, z: 0 },
          rotY: 0,
          interactRadius: 2,
          eventIndex: 16,
          eventId: 'lua:937',
          hiddenByDefault: false,
          targetNodePaths: ['Level/Dynamic/韦小宝'],
        },
      ],
      chests: [],
      portals: [],
      triggers: [],
      props: [],
    }),
    SceneDefSchema.parse({
      id: '3',
      name: '有间客栈',
      bgmId: '',
      groundSize: 32,
      spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
      npcs: [
        {
          id: 'npc_3_14',
          characterId: mod.protagonistId,
          displayName: '韦小宝',
          position: { x: 0, y: 0, z: 0 },
          rotY: 0,
          interactRadius: 2,
          eventIndex: 14,
          eventId: 'lua:938',
          hiddenByDefault: true,
          targetNodePaths: ['Level/Dynamic/韦小宝'],
        },
      ],
      chests: [],
      portals: [],
      triggers: [],
      props: [],
    }),
  ];
  mod.shops = [
    { id: '1', name: '河洛商店', keeperName: '韦小宝', triggerEventId: '16', items: [] },
    { id: '3', name: '有间商店', keeperName: '韦小宝', triggerEventId: '14', items: [] },
  ];
  mod.scripts = {
    '937': 'await ctx.modifyEvent(-2, -2, -2, -2, 938, -1, -1); ctx.weiShop();',
    '938': 'ctx.weiShop();',
  };
  return mod;
}

describe('Row 156 regression fixes', () => {
  it('hiding one targetNodePath on a multi-path NPC does not hide the whole entity until all paths are hidden', () => {
    const mod = makeMinimalMod();
    const afterHideHair = setSceneObjectVisible(
      mod,
      { hiddenEntities: [], sceneObjectStates: {} },
      '72',
      'Dynamic/金毛',
      false
    );
    expect(afterHideHair.sceneObjectStates['72:Dynamic/金毛']).toBe(false);
    expect(afterHideHair.hiddenEntities).not.toContain('npc_72_4_1');

    const afterHideBed = setSceneObjectVisible(mod, afterHideHair, '72', 'Bake/Static/Others/Bed_2', false);
    expect(afterHideBed.hiddenEntities).toContain('npc_72_4_1');

    const afterShowBed = setSceneObjectVisible(mod, afterHideBed, '72', 'Bake/Static/Others/Bed_2', true);
    expect(afterShowBed.hiddenEntities).not.toContain('npc_72_4_1');

    // Single-path NPC still toggles hiddenEntities immediately.
    const singleHide = setSceneObjectVisible(
      mod,
      { hiddenEntities: [], sceneObjectStates: {} },
      '72',
      'Dynamic/单品',
      false
    );
    expect(singleHide.hiddenEntities).toContain('npc_72_single');
  });

  it('prunes event-slot trigger IDs from triggeredOnce while keeping non-slot once triggers', () => {
    const mod = makeMinimalMod();
    const pruned = pruneSlotTriggeredOnce(mod, ['trig_72_3_1', 'trig_wumingshangu_intro']);
    expect(pruned).toEqual(['trig_wumingshangu_intro']);
  });

  it('resolves roaming merchant event, blocks relocation before first talk, relocates to another inn with overrides, and repairs stale saves', () => {
    const mod = makeMinimalMod();
    expect(resolveRoamingMerchantEventId(mod)).toBe('lua:938');

    // Before first talk (`lua:937`), Wei must NOT relocate.
    expect(
      computeTransportWeiPatch(mod, {
        sceneId: '1',
        sceneObjectStates: {},
        eventOverrides: {},
        hiddenEntities: [],
      })
    ).toBeNull();

    // After first talk (`lua:938`), Wei moves strictly to a different inn and updates eventOverrides + visibility.
    const moved = computeTransportWeiPatch(
      mod,
      {
        sceneId: '1',
        sceneObjectStates: {},
        eventOverrides: { '1:16': { interactiveEventId: 'lua:938', useItemEventId: '-1', enterEventId: '-1' } },
        hiddenEntities: [],
      },
      () => 0
    );
    expect(moved).not.toBeNull();
    expect(moved!.nextInnId).toBe('3');
    expect(moved!.sceneObjectStates['1:Dynamic/韦小宝']).toBe(false);
    expect(moved!.sceneObjectStates['3:Dynamic/韦小宝']).toBe(true);
    expect(moved!.eventOverrides['1:16']?.interactiveEventId).toBe('-1');
    expect(moved!.eventOverrides['3:14']?.interactiveEventId).toBe('lua:938');

    // Legacy save repair restores `lua:938` when a shopkeeper is visible with stale `-1`.
    const repaired = repairRoamingShopKeepers(
      mod,
      { '3:Dynamic/韦小宝': true },
      { '3:14': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' } },
      ['npc_3_14']
    );
    expect(repaired.eventOverrides['3:14']?.interactiveEventId).toBe('lua:938');
    expect(repaired.hiddenEntities).not.toContain('npc_3_14');
  });

  it('filters affordable crafting recipes, avoids duplicate crafting logs, sets harmony mpType, and exposes scaled manual EXP helpers', () => {
    const mod = makeMinimalMod();
    const baseRole = createRoleInstance({
      ...mod.characters[0],
      iq: 90,
      skills: [],
    });
    const craftRole = {
      ...baseRole,
      xiulianItemId: '50',
      expForMakeItem: getManualMakeExpNeeded(baseRole, mod.items[3]),
    };
    const inv = [{ itemId: '171', count: 12 }]; // Enough for 11-herb recipe, NOT 15-herb recipe.
    for (let i = 0; i < 20; i++) {
      const res = applyExpAndLevelUp(craftRole, 10, mod, inv);
      expect(res.craftedItems).toHaveLength(1);
      expect(res.craftedItems[0].itemId).toBe('25');
      expect(res.craftedItems[0].costCount).toBe(11);
      // defaultCraft emits no duplicate log; applyCraftedItemsToInventory emits exactly one log.
      expect(res.logs.filter((l) => l.includes('炼制出'))).toHaveLength(0);
      const applied = applyCraftedItemsToInventory(inv, res.craftedItems, craftRole.name, mod);
      expect(applied.logs).toHaveLength(1);
      expect(applied.inventory.find((e) => e.itemId === '171')?.count).toBe(1);
      expect(applied.inventory.find((e) => e.itemId === '25')?.count).toBeGreaterThanOrEqual(1);
    }

    // Cannot pay material -> no item gained and no log emitted.
    const unpaid = applyCraftedItemsToInventory(
      [{ itemId: '171', count: 2 }],
      [{ itemId: '25', count: 1, costItemId: '171', costCount: 11 }],
      craftRole.name,
      mod
    );
    expect(unpaid.logs).toHaveLength(0);
    expect(unpaid.inventory.find((e) => e.itemId === '25')).toBeUndefined();

    // setsMpType harmony updates role mpType and scaled helper matches engine step threshold.
    const harmonyManual = mod.items[4];
    const stepNeed = getManualStepExpNeeded(baseRole, harmonyManual);
    const harmonyRole = { ...baseRole, mpType: 'yin' as const, xiulianItemId: '41', expForItem: 0 };
    const harmonyRes = applyExpAndLevelUp(harmonyRole, Math.ceil(stepNeed / 0.8) + 2, mod, []);
    expect(harmonyRes.role.mpType).toBe('harmony');
  });

  it('allows optional targetNodePaths in SceneTriggerSchema', () => {
    const parsed = SceneTriggerSchema.parse({
      id: 'trig_26_1_0',
      name: '触发1',
      position: { x: -13.11, y: 0.5, z: -2.04 },
      radius: 4.2,
      eventId: 'lua:320',
      eventIndex: 1,
      once: false,
      autoTrigger: true,
      targetNodePaths: ['Level/NPC/renwoxing'],
    });
    expect(parsed.targetNodePaths).toEqual(['Level/NPC/renwoxing']);
  });
});
