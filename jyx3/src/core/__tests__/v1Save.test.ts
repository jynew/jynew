import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored: GameSaveData[] = [];
vi.mock('../../platform/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/storage')>()),
  saveGameSlot: vi.fn(async (save: GameSaveData) => void stored.push(save)),
  listSaveSlots: vi.fn(async () => [...stored]),
}));

import { useGameStore } from '../../store/gameStore';
import { convertV1Archive, parseEs3File, pickImportSlots, readV1Files, v1SaveIdsOf } from '../save/v1Save';
import { ModPackageSchema, type ModPackage } from '../schema/modSchema';
import type { GameSaveData } from '../schema/saveSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const hero = TEST_MOD.characters[0];
const skill = TEST_MOD.skills[0];
const item = TEST_MOD.items[0];
const scene = TEST_MOD.scenes[0];

/** Same data, with the numeric ids 1.x used. */
function v1Mod(): ModPackage {
  const mod = ModPackageSchema.parse(structuredClone(TEST_MOD));
  mod.characters = [{ ...mod.characters[0], id: '0' }, { ...mod.characters[0], id: '29', name: '队友' }, { ...mod.characters[0], id: '5', name: '路人' }];
  mod.protagonistId = '0';
  mod.skills = [{ ...skill, id: '1' }];
  mod.items = [{ ...item, id: '83' }, { ...item, id: '0' }];
  mod.shops = [];
  mod.scenes = [
    { ...scene, id: '10', npcs: scene.npcs.slice(0, 1).map((n) => ({ ...n, id: 'npc_a', targetNodePaths: ['Level/NPC/甲'] })) },
    { ...scene, id: '1000', npcs: [], chests: [] },
  ];
  mod.startSceneId = '10';
  mod.jyx2Meta = { ...mod.jyx2Meta!, moneyItemId: '174', worldMapSceneId: '1000', v1SaveIds: ['old_mod'] };
  return mod;
}

const role = (key: number, extra = '') =>
  `"Key" : ${key},"Name" : "侠${key}","Sex" : 1,"Level" : 3,"Exp" : 205,"Attack" : 30,"MpType" : 1,"MaxHp" : 77,"Hp" : 60,"IQ" : 78,"Zuoyouhubo" : 1,"HpInc" : 0,"Wugongs" : [{"Key" : 1,"Level" : 250},{"Key" : 999,"Level" : 0}],"Weapon" : -1,"Armor" : -1,"Xiulianwupin" : ${extra || -1}`;

const archive = (items: string) => `{
	"GameRuntimeData" : {
		"__type" : "Jyx2.GameRuntimeData,Assembly-CSharp",
		"value" : {
			"AllRoles" : {0:{${role(0)}},29:{${role(29, '83')}},5:{"Key" : 5,"Name" : "路人"},777:{"Key" : 777}},
			"TeamId" : [0,29],
			"SubMapData" : {"MapId" : 10,"CurrentPos" : {"x" : -1.5,"y" : 0.05,"z" : 4.7},"CurrentOri" : {"x" : 0,"y" : 0.7071068,"z" : 0,"w" : 0.7071068}},
			"WorldData" : {"WorldPosition" : {"x" : 16,"y" : 6.4,"z" : -67},"WorldRotation" : {"x" : 0,"y" : 0,"z" : 0,"w" : 1},"BoatWorldPos" : {"x" : 88,"y" : 5,"z" : NaN},"BoatRotate" : {"x" : 0,"y" : 0,"z" : 0,"w" : 1},"OnBoat" : 0,"areaMask" : 5},
			"KeyValues" : {"evt_10_3" : "692_-1_-1","chest.abc" : "1","CustomerFlag_Case" : "3","CustomerFlag_Id" : "007","SceneEntraceCondition_10" : "0","FixDoor" : "1","scene_10" : "{\\"NPC\\\\/甲\\":\\"\\",\\"NPC\\\\/乙\\":\\"controller:Assets\\\\/a.controller\\"}"},
			"Items" : ${items},
			"EventCounter" : {"82_999_0" : 4},
			"MapPic" : {"10_0" : -1},
			"_startDate" : {"ticks" : 638097462370843348}
		}
	},
	"ModArchiveVersion" : {"__type" : "int","value" : 12},
	"RuntimeVersion" : {"__type" : "int","value" : 2}
}`;
const NEW_ITEMS = '{"0":{"Item1" : 3,"Item2" : 1674120616},"174":{"Item1" : 1050,"Item2" : 1674120616},"83":{"Item1" : 1,"Item2" : 1674120616},"4000":{"Item1" : 1,"Item2" : 0}}';
const file = (name: string, text: string) => ({ name, text, modifiedAt: '2023-01-19T08:00:00.000Z' });

describe('1.x save transfer', () => {
  beforeEach(() => void (stored.length = 0));

  it('reads Easy Save files, their quirks and the summary', () => {
    expect(parseEs3File('\uFEFF{"T" : {"__type" : "string","value" : "他说\\“好\\”\\n[\\"a\\\\b\\"] 1: 2"},"N" : {"value" : {-1:2}}}')).toEqual({
      T: '他说“好”\n["a\\b"] 1: 2',
      N: { '-1': 2 },
    });
    const bundle = readV1Files([
      file('archive_0.dat', archive(NEW_ITEMS)),
      file('archive_summary_0.dat', '{"summary" : {"value" : "3级,蝴蝶谷"},"modId" : {"value" : "OLD_MOD"}}'),
      file('archive_1.dat', '\uFFFD\u0002\u0000junk'),
      file('archive_2.dat', '{"GameRuntimeData" : {'),
      file('zhoumu.dat', '{"GLOBAL_ZHOU_MU" : {"__type" : "int","value" : 4}}'),
    ]);
    expect(bundle.archives).toHaveLength(1);
    expect(bundle.archives[0]).toMatchObject({ index: 0, modId: 'OLD_MOD', summary: '3级,蝴蝶谷', modArchiveVersion: 12 });
    expect(bundle.files).toEqual({ 'zhoumu.dat': { GLOBAL_ZHOU_MU: 4 } });
    expect(bundle.unreadable).toEqual([
      { name: 'archive_1.dat', reason: 'encrypted' },
      { name: 'archive_2.dat', reason: 'broken' },
    ]);
    expect(v1SaveIdsOf(v1Mod())).toEqual(['old_mod']);
  });

  it('converts party, items, position and story state', () => {
    const [v1] = readV1Files([file('archive_0.dat', archive(NEW_ITEMS))]).archives;
    const save = convertV1Archive(v1Mod(), v1, 'slot_1')!;
    expect(save.party.map((p) => p.characterId)).toEqual(['0', '29']);
    expect(save.party[0]).toMatchObject({ name: '侠0', sex: 1, level: 3, exp: 205, hp: 60, maxHp: 77, mpType: 'yang', zuoyouhubo: true, hpInc: hero.hpInc });
    expect(save.party[0].skills).toEqual([{ skillId: '1', level: 3, exp: 50 }]);
    expect(save.itemOwners).toEqual({ '83': '29' });
    expect(Object.keys(save.allRoles)).toEqual(['0', '29']); // role 5 is unchanged, 777 unknown
    expect(save.silver).toBe(1050);
    expect(save.inventory).toEqual([{ itemId: '0', count: 3 }, { itemId: '83', count: 1 }]);
    expect(save.sceneId).toBe('10');
    expect(save.playerPos).toMatchObject({ x: 1.5, y: 0.05, z: 4.7 });
    expect(save.playerPos.rotY).toBeCloseTo(-Math.PI / 2, 4);
    expect(save.lastWorldPos).toMatchObject({ x: -16, z: -67 });
    expect(save.worldBoat).toMatchObject({ x: -88, z: 0, onBoat: false, areaMask: 5 });
    expect(save.flags).toEqual({ Case: 3, Id: '007', SceneEntraceCondition_10: 0 });
    expect(save.eventOverrides['10:3']).toEqual({ interactiveEventId: 'lua:692', useItemEventId: '-1', enterEventId: '-1' });
    expect(save.openedChestIds).toEqual(['abc']);
    expect(save.hiddenEntities).toEqual(TEST_MOD.scenes[0].npcs.length ? ['npc_a'] : []);
    expect(save.sceneObjectStates).toEqual({ '10:NPC/甲': false });
    expect(save.sceneRoleAnimations).toEqual({ '10:NPC/乙': 'Assets/a.controller' });
    expect(save.fixObjectFlags).toEqual({ FixDoor: '1' });
    expect(save.eventCounters).toEqual({ '82:999:0': 4, '82:999': 4 });
    expect(save.eventPics).toEqual({ '10:0': -1 });
    expect(save.startDateIso?.slice(0, 7)).toBe('2023-01');
  });

  it('accepts the plain item counts of early saves and refuses a party the MOD does not have', () => {
    const [v1] = readV1Files([file('archive_0.dat', archive('{"0":3,"174":700}'))]).archives;
    const save = convertV1Archive(v1Mod(), v1, 'slot_1')!;
    expect([save.silver, save.inventory]).toEqual([700, [{ itemId: '0', count: 3 }]]);
    // The world map was replaced after these saves: start at its entrance instead of nowhere.
    const early = archive(NEW_ITEMS).replace('"MapId" : 10', '"MapId" : 1000').replace(/,\s*"RuntimeVersion".*$/s, '}');
    const [old] = readV1Files([file('archive_0.dat', early)]).archives;
    const oldSave = convertV1Archive(v1Mod(), old, 'slot_1')!;
    expect(oldSave).toMatchObject({ sceneId: '1000', playerPos: v1Mod().scenes[1].spawnPoint });
    expect([oldSave.worldBoat, oldSave.lastWorldPos]).toEqual([undefined, undefined]);
    const other = v1Mod();
    other.characters = [{ ...hero, id: 'x' }];
    expect(convertV1Archive(other, v1, 'slot_1')).toBeNull();
  });

  it('only fills free slots, and the result can be loaded', async () => {
    expect(pickImportSlots({}, ['slot_1', 'slot_3', 'v1_slot_1'], 3)).toEqual(['slot_2', 'v1_slot_2', 'v1_slot_3']);
    const mod = v1Mod();
    useGameStore.getState().setActiveMod(mod);
    stored.push({ modId: mod.meta.id, slotId: 'slot_1', savedAt: '2026-01-01T00:00:00.000Z' } as GameSaveData);
    const bundle = readV1Files([file('archive_0.dat', archive(NEW_ITEMS))]);
    expect(await useGameStore.getState().importV1Saves(bundle)).toEqual({ imported: 1, failed: [], modData: false });
    expect(stored.map((s) => s.slotId)).toEqual(['slot_1', 'slot_2']);
    useGameStore.getState().loadFromSave(stored[1]);
    expect(useGameStore.getState().runtime).toMatchObject({ sceneId: '10', silver: 1050 });
  });

  it('converts archives containing high-HP test NPCs above 999,999 (Row 112)', () => {
    const highHpArchive = archive(NEW_ITEMS).replace(
      '5:{"Key" : 5,"Name" : "路人"}',
      '5:{"Key" : 5,"Name" : "测试","MaxHp" : 99999999,"Hp" : 99999999}'
    );
    const [v1] = readV1Files([file('archive_0.dat', highHpArchive)]).archives;
    const save = convertV1Archive(v1Mod(), v1, 'slot_1');
    expect(save).not.toBeNull();
    expect(save!.allRoles['5'].maxHp).toBe(99_999_999);
    expect(save!.allRoles['5'].hp).toBe(99_999_999);
  });
});
