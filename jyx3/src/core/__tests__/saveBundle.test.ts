import { describe, expect, it } from 'vitest';
import {
  buildSaveBundleFileName,
  createSaveBundle,
  groupSavesByMod,
  parseSaveImportText,
  planSaveImport,
  SAVE_BUNDLE_FORMAT,
} from '../save/saveBundle';
import { GameSaveDataSchema, type GameSaveData } from '../schema/saveSchema';

function makeSave(over: Partial<GameSaveData> = {}): GameSaveData {
  return GameSaveDataSchema.parse({
    version: '1.0.0',
    slotId: 'slot_1',
    label: '测试存档',
    modId: 'mod-a',
    modName: '作品甲',
    savedAt: '2026-12-23T04:00:00.000Z',
    sceneId: 'scene_1',
    sceneName: '南贤居',
    playerPos: { x: 0, y: 0, z: 0, rotY: 0 },
    silver: 100,
    party: [
      {
        characterId: 'hero',
        name: '小虾米',
        sex: 0,
        level: 5,
        hp: 100,
        maxHp: 100,
        mp: 50,
        maxMp: 50,
        attack: 30,
        defence: 20,
        qinggong: 25,
        iq: 60,
        heal: 10,
        usePoison: 0,
        dePoison: 0,
        antiPoison: 0,
        quanzhang: 20,
        yujian: 0,
        shuadao: 0,
        qimen: 0,
        anqi: 0,
        wuxuechangshi: 10,
        pinde: 50,
        shengwang: 0,
        attackPoison: 0,
      },
    ],
    ...over,
  });
}

describe('saveBundle', () => {
  it('round-trips single, per-MOD, and all-MOD bundles with scoped modStorage', () => {
    const a1 = makeSave({ modId: 'mod-a', modName: '作品甲', slotId: 'slot_1', savedAt: '2026-12-23T01:00:00.000Z' });
    const a1New = makeSave({ modId: 'mod-a', modName: '作品甲', slotId: 'slot_1', savedAt: '2026-12-23T02:00:00.000Z', silver: 500 });
    const b1 = makeSave({ modId: 'mod-b', modName: '作品乙', slotId: 'slot_1', savedAt: '2026-12-23T03:00:00.000Z' });

    const modBundle = createSaveBundle({
      saves: [a1, a1New],
      scope: 'mod',
      modId: 'mod-a',
      modName: '作品甲',
      modStorage: {
        'mod-a': { runs: 3 },
        'mod-b': { runs: 99 }, // must be stripped
        'mod-c': {}, // empty must be stripped
      },
      now: new Date('2026-12-23T05:00:00.000Z'),
    });
    expect(modBundle.format).toBe(SAVE_BUNDLE_FORMAT);
    expect(modBundle.saves).toHaveLength(1);
    expect(modBundle.saves[0].silver).toBe(500);
    expect(modBundle.modStorage).toEqual({ 'mod-a': { runs: 3 } });

    const parsedMod = parseSaveImportText(JSON.stringify(modBundle));
    expect(parsedMod.ok).toBe(true);
    if (parsedMod.ok) {
      expect(parsedMod.sourceKind).toBe('bundle');
      expect(parsedMod.saves).toHaveLength(1);
      expect(parsedMod.modStorage).toEqual({ 'mod-a': { runs: 3 } });
    }

    const allBundle = createSaveBundle({
      saves: [a1New, b1],
      scope: 'all',
      modStorage: { 'mod-a': { runs: 3 }, 'mod-b': { wins: 2 } },
    });
    expect(allBundle.modId).toBeUndefined();
    expect(allBundle.saves).toHaveLength(2);
    expect(allBundle.modStorage).toEqual({ 'mod-a': { runs: 3 }, 'mod-b': { wins: 2 } });
  });

  it('accepts raw single .save.json and save arrays, and rejects invalid inputs', () => {
    const sv = makeSave({ slotId: 'slot_2' });
    const parsedSingle = parseSaveImportText('\uFEFF' + JSON.stringify(sv));
    expect(parsedSingle.ok).toBe(true);
    if (parsedSingle.ok) {
      expect(parsedSingle.sourceKind).toBe('single-save');
      expect(parsedSingle.saves[0].slotId).toBe('slot_2');
    }

    const parsedArr = parseSaveImportText(JSON.stringify([sv, makeSave({ slotId: 'slot_3' })]));
    expect(parsedArr.ok).toBe(true);
    if (parsedArr.ok) {
      expect(parsedArr.sourceKind).toBe('save-array');
      expect(parsedArr.saves).toHaveLength(2);
    }

    expect(parseSaveImportText('').ok).toBe(false);
    expect(parseSaveImportText('{not json').ok).toBe(false);
    expect(parseSaveImportText(JSON.stringify({ hello: 'world' })).ok).toBe(false);
    expect(parseSaveImportText(JSON.stringify({ format: SAVE_BUNDLE_FORMAT, version: '9.9.9', saves: [] })).ok).toBe(false);
  });

  it('plans import with targetModId filtering, overwrite counting, and modStorage scoping', () => {
    const existingA1 = makeSave({ modId: 'mod-a', slotId: 'slot_1' });
    const incomingA1 = makeSave({ modId: 'mod-a', slotId: 'slot_1', silver: 999 });
    const incomingA2 = makeSave({ modId: 'mod-a', slotId: 'slot_2' });
    const incomingB1 = makeSave({ modId: 'mod-b', modName: '作品乙', slotId: 'slot_1' });

    const plan = planSaveImport({
      incomingSaves: [incomingA1, incomingA2, incomingB1],
      incomingModStorage: { 'mod-a': { k: 1 }, 'mod-b': { k: 2 } },
      existingSaves: [existingA1],
      targetModId: 'mod-a',
    });
    expect(plan.saves).toHaveLength(2);
    expect(plan.newCount).toBe(1);
    expect(plan.overwriteCount).toBe(1);
    expect(plan.skippedOtherMods).toBe(1);
    expect(plan.otherModIds).toEqual(['mod-b']);
    expect(plan.otherModNames).toEqual(['作品乙']);
    expect(plan.modStorage).toEqual({ 'mod-a': { k: 1 } });
    expect(plan.conflictingSlots).toEqual([{ modId: 'mod-a', modName: '作品甲', slotId: 'slot_1' }]);
  });

  it('groups saves by MOD sorted newest first and builds safe filenames', () => {
    const groups = groupSavesByMod([
      makeSave({ modId: 'mod-a', modName: '作品甲', slotId: 'slot_1', savedAt: '2026-12-20T01:00:00.000Z' }),
      makeSave({ modId: 'mod-b', modName: '作品乙', slotId: 'slot_1', savedAt: '2026-12-23T01:00:00.000Z' }),
      makeSave({ modId: 'mod-a', modName: '作品甲', slotId: 'slot_2', savedAt: '2026-12-22T01:00:00.000Z' }),
    ]);
    expect(groups.map((g) => g.modId)).toEqual(['mod-b', 'mod-a']);
    expect(groups[1].saves.map((s) => s.slotId)).toEqual(['slot_2', 'slot_1']);

    const now = new Date(2026, 11, 23);
    expect(buildSaveBundleFileName({ scope: 'all', now })).toBe('jyx3-all-saves-20261223.jyx3save.json');
    expect(buildSaveBundleFileName({ scope: 'mod', modId: 'my/mod:1', now })).toBe('my_mod_1-saves-20261223.jyx3save.json');
    expect(buildSaveBundleFileName({ scope: 'single', modId: 'sample', slotId: 'slot_2', now })).toBe('sample-slot_2-20261223.jyx3save.json');
  });
});
