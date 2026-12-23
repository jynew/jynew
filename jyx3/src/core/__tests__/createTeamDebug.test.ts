import { describe, expect, it } from 'vitest';
import { buildDebugSaveFromConfig } from '../save/createTeamDebug';
import { DEBUG_SAVE_SLOT_ID, formatSaveSlotTitle } from '../save/saveIsolation';
import { CharacterDefSchema, ItemDefSchema, type ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

function makeMod(): ModPackage {
  const mod: ModPackage = structuredClone(TEST_MOD);
  mod.jyx2Meta = {
    assetHeadPrefix: '',
    worldMapSceneId: '',
    titleMusicId: '',
    defaultRoleName: '小虾米',
    useJyx2Roller: false,
    ...(mod.jyx2Meta ?? {}),
    moneyItemId: '174',
  };
  mod.characters = [
    CharacterDefSchema.parse({ ...mod.characters[0], id: '0', name: '小虾米', skills: [] }),
    CharacterDefSchema.parse({
      ...mod.characters[0],
      id: '76',
      name: '虚竹',
      items: [{ itemId: '20', count: 2 }],
      skills: [],
    }),
  ];
  mod.protagonistId = '0';
  mod.startingPartyIds = [];
  mod.startingSilver = 0;
  mod.startingItems = [];
  mod.items = [
    ItemDefSchema.parse({ id: '174', name: '银两', description: '银两', type: 'quest', jyx2ItemType: 0 }),
    ItemDefSchema.parse({ id: '20', name: '天王保命丹', description: '丹药', type: 'consumable', jyx2ItemType: 3 }),
    ItemDefSchema.parse({ id: '117', name: '屠龙刀', description: '神兵', type: 'weapon', jyx2ItemType: 1 }),
    ItemDefSchema.parse({ id: '125', name: '软猬甲', description: '防具', type: 'armor', jyx2ItemType: 1 }),
    ItemDefSchema.parse({ id: '41', name: '十八泥偶', description: '秘籍', type: 'manual', jyx2ItemType: 2 }),
  ];
  mod.skills = [
    { ...mod.skills[0], id: '61', name: '独孤九剑' },
    { ...mod.skills[0], id: '64', name: '狂风刀法' },
  ];
  return mod;
}

describe('CreateTeamDebug.txt parser and temp save builder', () => {
  it('returns null when file contains only comments / blanks', () => {
    const mod = makeMod();
    const res = buildDebugSaveFromConfig(
      mod,
      `//这里放用于测试的玩家数据
//skills=61,900
//teammates=76
`
    );
    expect(res.hasEntries).toBe(false);
    expect(res.save).toBeNull();
  });

  it('supports V1 5-directive syntax (skills, teammates, items, allItem, props)', () => {
    const mod = makeMod();
    const res = buildDebugSaveFromConfig(
      mod,
      `
// V1 classic syntax
skills=61,900|64,200
teammates=76
items=174,5000|20,3
allItem: 1,2
props=Hp,999|MaxHp,1200|Zuoyouhubo,1|Attack,150|Defence,98|Qinggong,110|MpType,2
`
    );
    expect(res.hasEntries).toBe(true);
    expect(res.save).not.toBeNull();
    const sv = res.save!;
    expect(sv.slotId).toBe(DEBUG_SAVE_SLOT_ID);
    expect(sv.silver).toBe(5000);
    expect(sv.inventory.find((e) => e.itemId === '174')).toBeUndefined();
    expect(sv.inventory.find((e) => e.itemId === '20')?.count).toBe(5); // 3 from items + 2 from teammate 76
    expect(sv.inventory.find((e) => e.itemId === '117')?.count).toBe(99);
    expect(sv.inventory.find((e) => e.itemId === '125')?.count).toBe(99);
    expect(sv.inventory.find((e) => e.itemId === '41')?.count).toBe(99);
    expect(sv.flags['joined_items_76']).toBe(true);

    const hero = sv.party[0];
    expect(hero.maxHp).toBe(1200);
    expect(hero.hp).toBe(999);
    expect(hero.attack).toBe(150);
    expect(hero.defence).toBe(98);
    expect(hero.qinggong).toBe(110);
    expect(hero.zuoyouhubo).toBe(true);
    expect(hero.mpType).toBe('harmony');
    expect(hero.skills.find((s) => s.skillId === '61')).toEqual({ skillId: '61', level: 10, exp: 0 });
    expect(hero.skills.find((s) => s.skillId === '64')).toEqual({ skillId: '64', level: 3, exp: 0 });
  });

  it('supports V2 teammate sections, direct skill levels, equip/itemOwners, silver, scene, pos, flags', () => {
    const mod = makeMod();
    const targetScene = mod.scenes[0];
    const res = buildDebugSaveFromConfig(
      mod,
      `
[hero]
equip=117,125,41
props=MaxHp,2000
skills=61,10

[teammate:76]
props=Attack,180|MpType,yin
skills=64,8

role.76.props=Defence,140
silver=12345
scene=${targetScene.id}
pos=1,2,3,0.5
flags=debug_ok,true|stage,4
label=Boss测试档
`
    );
    expect(res.warnings).toEqual([]);
    const sv = res.save!;
    expect(sv.label).toBe('Boss测试档');
    expect(sv.silver).toBe(12345);
    expect(sv.sceneId).toBe(targetScene.id);
    expect(sv.playerPos).toEqual({ x: 1, y: 2, z: 3, rotY: 0.5 });
    expect(sv.flags.debug_ok).toBe(true);
    expect(sv.flags.stage).toBe(4);

    const hero = sv.party[0];
    expect(hero.hp).toBe(2000);
    expect(hero.maxHp).toBe(2000);
    expect(hero.weaponId).toBe('117');
    expect(hero.armorId).toBe('125');
    expect(hero.xiulianItemId).toBe('41');
    expect(sv.itemOwners['117']).toBe('0');
    expect(hero.skills.find((s) => s.skillId === '61')?.level).toBe(10);

    const mate = sv.party.find((r) => r.characterId === '76')!;
    expect(mate).toBeDefined();
    expect(mate.attack).toBe(180);
    expect(mate.defence).toBe(140);
    expect(mate.mpType).toBe('yin');
    expect(mate.skills.find((s) => s.skillId === '64')?.level).toBe(8);
    expect(sv.allRoles['76'].attack).toBe(180);
  });

  it('formats DEBUG_SAVE_SLOT_ID title cleanly', () => {
    expect(formatSaveSlotTitle(DEBUG_SAVE_SLOT_ID)).toBeTruthy();
    expect(formatSaveSlotTitle(DEBUG_SAVE_SLOT_ID)).not.toContain('存档一');
  });
});
