import { describe, expect, it } from 'vitest';
import {
  applyJyx2GameplayFixups,
  assignRoamingShopEvents,
  dedupeChestIds,
  deferShadowingSlotEvents,
  makeSlotTriggersRepeatable,
} from '../../../scripts/jyx2ImportFixups';
import { SceneDefSchema, ShopDefSchema, type SceneDef } from '../schema/modSchema';

const pos = { x: 0, y: 0, z: 0 };

function scene(id: string, extra: Record<string, unknown>): SceneDef {
  return SceneDefSchema.parse({ id, name: `场景${id}`, ...extra });
}

const chest = (id: string, eventIndex: number, chestId?: string) => ({
  id,
  name: '宝箱',
  position: pos,
  items: [],
  silver: 0,
  eventId: `lua:${50 + eventIndex}`,
  eventIndex,
  chestId,
});

describe('JYX2 import fixups', () => {
  it('gives chests that share a Unity MapChest GUID their own ids (闯王山洞 / 唐诗山洞)', () => {
    const scenes = [
      scene('5', {
        chests: [chest('a', 9, 'g1'), chest('b', 10, 'g1'), chest('c', 11, 'g1'), chest('d', 7, 'g2'), chest('e', 12, 'solo')],
      }),
      scene('65', { chests: [chest('f', 0, 'g2'), chest('g', 1)] }),
    ];
    expect(dedupeChestIds(scenes)).toBe(5);
    const ids = scenes.flatMap((s) => s.chests.map((c) => c.chestId));
    expect(ids).toEqual(['g1#5:9', 'g1#5:10', 'g1#5:11', 'g2#5:7', 'solo', 'g2#65:0', undefined]);
    // No copy keeps the bare GUID that older saves may have recorded as opened.
    expect(ids).not.toContain('g1');
    expect(ids).not.toContain('g2');
    // Stable across imports.
    expect(dedupeChestIds(scenes)).toBe(0);
  });

  it('never makes a scene event slot trigger fire only once (冰火岛 ka0 → ka67, 侠客岛 ka354 → ka359)', () => {
    const scenes = [
      scene('72', {
        triggers: [
          { id: 't3', name: '触发3', position: pos, radius: 3, eventId: 'lua:0', eventIndex: 3, once: true, autoTrigger: true },
          { id: 'intro', name: '开场', position: pos, radius: 3, eventId: 'lua:start', once: true, autoTrigger: true },
        ],
      }),
    ];
    expect(makeSlotTriggersRepeatable(scenes)).toBe(1);
    expect(scenes[0].triggers.map((t) => t.once)).toEqual([false, true]);
  });

  it('lets Wei Xiaobao sell at every inn of the shop table, not only 河洛客栈', () => {
    const wei = (sceneId: string, eventIndex: number, eventId?: string) =>
      scene(sceneId, {
        npcs: [
          {
            id: `wei_${sceneId}`,
            characterId: '0',
            position: pos,
            eventIndex,
            eventId,
            entityKind: 'object',
            hiddenByDefault: eventId === undefined,
            targetNodePaths: ['Level/Dynamic/韦小宝'],
          },
        ],
      });
    const scenes = [wei('1', 16, 'lua:937'), wei('3', 14), wei('40', 20)];
    const shops = [
      ShopDefSchema.parse({ id: '1', name: '河洛客栈', triggerEventId: '16', items: [] }),
      ShopDefSchema.parse({ id: '3', name: '有间客栈', triggerEventId: '14', items: [] }),
      ShopDefSchema.parse({ id: '40', name: '悦来客栈', triggerEventId: '20', items: [] }),
    ];
    const lua = {
      '937': 'Talk(111, "…");\nWeiShop();\nModifyEvent(-2, -2, -2, -2, 938, -1, -1, -2, -2, -2, -2, -2, -2);',
      '938': 'Talk(111, "…");\nWeiShop();\ndo return end;',
    };
    expect(assignRoamingShopEvents(scenes, shops, lua)).toBe(2);
    expect(scenes.map((s) => s.npcs[0].eventId)).toEqual(['lua:937', 'lua:938', 'lua:938']);
    // Without one unambiguous merchant script nothing is guessed.
    expect(assignRoamingShopEvents([wei('60', 12)], [{ ...shops[1], id: '60', triggerEventId: '12' }], {})).toBe(0);
  });

  it('defers a shadowing slot event when an overlapping sibling script assigns it (Row 216)', () => {
    const sc0 = scene('0', {
      triggers: [
        { id: 't0', name: '开场', position: pos, radius: 1.6, eventId: 'lua:0', eventIndex: 0, once: false, autoTrigger: true },
      ],
      npcs: [
        { id: 'corpse', characterId: '0', position: { x: -19.39, y: 5, z: -1.9 }, eventIndex: 1, hiddenByDefault: false },
        { id: 'bed', characterId: '0', position: { x: -19.47, y: 5.6, z: -1.635 }, eventIndex: 3, eventId: 'lua:4', hiddenByDefault: false },
        { id: 'far', characterId: '0', position: { x: -10, y: 5, z: -1.9 }, eventIndex: 9, eventId: 'lua:4', hiddenByDefault: false },
      ],
    });
    const lua = {
      '0': 'ModifyEvent(-2, 1, -2, -2, 1, -1, -1, -2, -2, -2, -2, -2, -2);',
      '1': 'ModifyEvent(-2, 3, -2, -2, 4, -1, -1, -2, -2, -2, -2, -2, -2);',
      '4': 'Talk(100, "奇怪");',
    };
    expect(deferShadowingSlotEvents([sc0], lua)).toBe(1);
    expect(sc0.npcs.find((n) => n.id === 'bed')?.eventId).toBeUndefined();
    expect(sc0.npcs.find((n) => n.id === 'far')?.eventId).toBe('lua:4');
  });

  it('applies targeted JYX2 gameplay fixups for Yanji, Binghuodao, Hudiegu, and Heimuya (Row 221)', () => {
    const scenes = [
      scene('72', {
        npcs: [
          {
            id: 'npc_72_4_1',
            characterId: '0',
            displayName: '床榻休息',
            position: pos,
            eventId: 'lua:68',
            eventIndex: 4,
            entityKind: 'chest',
            targetNodePaths: ['Level/Bake/Static/Others/Bed_2', 'Level/Dynamic/金毛'],
          },
        ],
      }),
      scene('26', {
        npcs: [
          {
            id: 'npc_26_55_30',
            characterId: '0',
            displayName: 'renwoxing',
            position: pos,
            eventIndex: 55,
            entityKind: 'object',
            targetNodePaths: ['Level/NPC/renwoxing'],
          },
        ],
        triggers: [
          { id: 'trig_26_1_0', name: '触发1', position: pos, radius: 4.2, eventId: 'lua:320', eventIndex: 1, once: false, autoTrigger: true },
        ],
      }),
    ];
    const scripts: Record<string, string> = {
      'events/24': 'await ctx.modifyEvent(-2, 1, -2, -2, 29, -2, -2, -2, -2, -2, -2, -2, -2);',
      'events/29': 'await ctx.modifyEvent(-2, -2, -2, -2, 21, -2, -2, -2, -2, -2, -2, -2, -2);',
      'events/21': 'export async function run(ctx) {}',
      'events/74': 'export async function run(ctx) {}',
      'events/92': 'export async function run(ctx) {}',
    };
    const fixes = applyJyx2GameplayFixups(scenes, scripts);
    expect(fixes).toBeGreaterThanOrEqual(7);
    expect(scripts['events/24']).toContain('judgeEventNum(1, 21)');
    expect(scripts['events/29']).toContain('ctx.inTeam(1) ? 28 : 21');
    expect(scripts['events/21']).toContain('runYanjiKill');
    expect(scripts['events/74']).toContain('runXieXunReunion');
    expect(scripts['events/92']).toContain('runHuQingniuReunion');
    expect(scenes[0].npcs[0].targetNodePaths).toEqual(['Level/Dynamic/金毛']);
    expect(scenes[0].npcs[0].displayName).toBe('一撮金毛');
    expect(scenes[1].npcs[0].displayName).toBe('任我行');
    expect(scenes[1].triggers[0].targetNodePaths).toEqual(['Level/NPC/renwoxing']);
  });
});
