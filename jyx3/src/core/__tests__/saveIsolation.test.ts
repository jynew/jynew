import { afterEach, describe, expect, it } from 'vitest';
import {
  filterSavesForMod,
  findModSaveSlot,
  formatSaveSlotTitle,
  makeScopedSaveStorageKey,
  normalizeScopedSavesRecord,
} from '../save/saveIsolation';
import type { GameSaveData } from '../schema/saveSchema';
import { createBlankMod } from '../../data/blankMod';
import { deleteSaveSlot, listSaveSlots, saveGameSlot } from '../../platform/storage';
import { useGameStore } from '../../store/gameStore';

function makeSave(overrides: Partial<GameSaveData> & { modId: string; slotId: string }): GameSaveData {
  return {
    version: '1.0.0',
    label: `${overrides.modId} · ${overrides.slotId}`,
    modName: overrides.modName ?? overrides.modId,
    savedAt: overrides.savedAt ?? '2026-12-17T01:00:00.000Z',
    playtimeSec: 42,
    sceneId: overrides.sceneId ?? '0',
    sceneName: overrides.sceneName ?? '测试场景',
    playerPos: { x: 0, y: 0, z: 0, rotY: 0 },
    silver: 100,
    party: [
      {
        characterId: '0',
        name: '测试主角',
        title: '',
        portraitId: '0',
        modelStyle: 'hero',
        sex: 'male',
        level: 1,
        exp: 0,
        hp: 50,
        maxHp: 50,
        mp: 20,
        maxMp: 20,
        mpType: 'harmony',
        tili: 100,
        hurt: 0,
        poison: 0,
        attack: 20,
        defence: 10,
        qinggong: 20,
        iq: 50,
        heal: 0,
        usePoison: 0,
        dePoison: 0,
        antiPoison: 0,
        quanzhang: 20,
        yujian: 20,
        shuadao: 20,
        qimen: 20,
        anqi: 20,
        wuxuechangshi: 0,
        pinde: 50,
        shengwang: 0,
        attackPoison: 0,
        zuoyouhubo: false,
        hpInc: 10,
        skills: [],
        expForItem: 0,
        expForMakeItem: 0,
      },
    ],
    allRoles: {},
    inventory: [],
    flags: {},
    openedChests: [],
    openedChestIds: [],
    triggeredOnce: [],
    hiddenEntities: [],
    eventOverrides: {},
    eventCounters: {},
    eventPics: {},
    fixObjectFlags: {},
    sceneObjectStates: {},
    shopBoughtCounts: {},
    itemOwners: {},
    leaveMusicOverride: {},
    questLog: [],
    ...overrides,
  };
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Per-MOD save slot isolation', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('builds distinct Tauri-safe scoped keys per (modId, slotId) including Unicode modIds', () => {
    const kJyx2 = makeScopedSaveStorageKey('jyx2-remake', 'slot_1');
    const kRogue = makeScopedSaveStorageKey('xiastart-roguelike', 'slot_1');
    const kCnA = makeScopedSaveStorageKey('自制武侠甲', 'slot_1');
    const kCnB = makeScopedSaveStorageKey('自制武侠乙', 'slot_1');

    expect(kJyx2).toBe('jyx2-remake__slot_1');
    expect(kRogue).toBe('xiastart-roguelike__slot_1');
    expect(kJyx2).not.toBe(kRogue);
    expect(kCnA).not.toBe(kCnB);
    for (const k of [kJyx2, kRogue, kCnA, kCnB]) {
      expect(k).toMatch(/^[a-zA-Z0-9_-]+$/);
    }
    expect(formatSaveSlotTitle('autosave')).toBe('自动档');
    expect(formatSaveSlotTitle('slot_2')).toBe('存档二');
  });

  it('migrates legacy flat localStorage save keys and isolates saves across MODs', async () => {
    const ls = createMemoryStorage();
    (globalThis as Record<string, unknown>).window = { localStorage: ls };

    // Simulate legacy flat-key roguelike save previously stored in localStorage
    const legacyRogue = makeSave({
      modId: 'xiastart-roguelike',
      modName: '无限肉鸽武侠 DEMO',
      slotId: 'slot_1',
      sceneName: '无名山谷',
      savedAt: '2026-12-17T00:10:00.000Z',
    });
    const legacyAuto = makeSave({
      modId: 'xiastart-roguelike',
      modName: '无限肉鸽武侠 DEMO',
      slotId: 'autosave',
      sceneName: '无名山谷',
      savedAt: '2026-12-17T00:12:00.000Z',
    });
    ls.setItem(
      'jyx3_game_saves_v1',
      JSON.stringify({ slot_1: legacyRogue, autosave: legacyAuto })
    );

    const migrated = normalizeScopedSavesRecord(JSON.parse(ls.getItem('jyx3_game_saves_v1')!));
    expect(migrated.migrated).toBe(true);
    expect(Object.keys(migrated.map).sort()).toEqual([
      'xiastart-roguelike__autosave',
      'xiastart-roguelike__slot_1',
    ]);

    // Saving slot_1 in 金庸群侠传 must NOT overwrite 无限肉鸽's slot_1!
    const jyx2Save = makeSave({
      modId: 'jyx2-remake',
      modName: '金庸群侠传 3D 重制版',
      slotId: 'slot_1',
      sceneId: '70',
      sceneName: '小虾米居',
      savedAt: '2026-12-17T00:20:00.000Z',
    });
    await saveGameSlot(jyx2Save);

    const allSaves = await listSaveSlots();
    expect(allSaves).toHaveLength(3);
    expect(filterSavesForMod(allSaves, 'jyx2-remake').map((s) => s.slotId)).toEqual(['slot_1']);
    expect(filterSavesForMod(allSaves, 'xiastart-roguelike').map((s) => s.slotId).sort()).toEqual([
      'autosave',
      'slot_1',
    ]);
    expect(findModSaveSlot(allSaves, 'jyx2-remake', 'autosave')).toBeUndefined();
    expect(findModSaveSlot(allSaves, 'jyx2-remake', 'slot_1')?.sceneName).toBe('小虾米居');
    expect(findModSaveSlot(allSaves, 'xiastart-roguelike', 'slot_1')?.sceneName).toBe('无名山谷');

    // Deleting slot_1 in jyx2-remake leaves xiastart-roguelike's slot_1 intact
    await deleteSaveSlot('slot_1', 'jyx2-remake');
    const afterDelete = await listSaveSlots();
    expect(filterSavesForMod(afterDelete, 'jyx2-remake')).toHaveLength(0);
    expect(filterSavesForMod(afterDelete, 'xiastart-roguelike')).toHaveLength(2);
  });

  it('rejects loading a save from another MOD inside gameStore.loadFromSave', () => {
    const jyx2Mod = createBlankMod();
    jyx2Mod.meta.id = 'jyx2-remake';
    jyx2Mod.meta.name = '金庸群侠传 3D 重制版';

    useGameStore.setState({
      appMode: 'title',
      activeMod: jyx2Mod,
      runtime: null,
      toasts: [],
    });

    const rogueSave = makeSave({
      modId: 'xiastart-roguelike',
      modName: '无限肉鸽武侠 DEMO',
      slotId: 'slot_1',
      sceneName: '无名山谷',
    });

    useGameStore.getState().loadFromSave(rogueSave);

    // Must remain on title screen without entering playing mode or mutating activeMod
    const afterReject = useGameStore.getState();
    expect(afterReject.appMode).toBe('title');
    expect(afterReject.runtime).toBeNull();
    expect(afterReject.activeMod.meta.id).toBe('jyx2-remake');
    expect(afterReject.toasts.some((t) => t.tone === 'warn' && t.text.includes('隔离'))).toBe(true);

    // Loading a matching MOD save succeeds cleanly
    const matchingSave = makeSave({
      modId: 'jyx2-remake',
      modName: '金庸群侠传 3D 重制版',
      slotId: 'slot_1',
      sceneId: jyx2Mod.scenes[0].id,
      sceneName: jyx2Mod.scenes[0].name,
    });
    useGameStore.getState().loadFromSave(matchingSave);
    const afterLoad = useGameStore.getState();
    expect(afterLoad.appMode).toBe('playing');
    expect(afterLoad.runtime?.sceneId).toBe(jyx2Mod.scenes[0].id);
  });
});
