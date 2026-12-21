import { describe, expect, it } from 'vitest';
import {
  assignRoamingShopEvents,
  dedupeChestIds,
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
});
