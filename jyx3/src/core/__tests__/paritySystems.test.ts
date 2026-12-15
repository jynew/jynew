import { describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../../assets/audioEngine';
import { SAMPLE_MOD } from '../../data/sampleMod';
import type { ModPackage } from '../schema/modSchema';
import { useGameStore } from '../../store/gameStore';
import { runJyx2LuaScript, type Jyx2LuaBridgeHost } from '../events/luaEventRunner';

describe('paritySystems — Audio, Chest, Ownership, Castration, Shop & Lua APIs', () => {
  it('audioEngine.playWave resolves jyx2 path /assets/jyx2/sfx/e{id}.wav', () => {
    const urls: string[] = [];
    const origWindow = (globalThis as Record<string, unknown>).window;
    const origAudio = (globalThis as Record<string, unknown>).Audio;
    (globalThis as Record<string, unknown>).window = {};
    (globalThis as Record<string, unknown>).Audio = class {
      volume = 1;
      constructor(url: string) {
        urls.push(url);
      }
      play() {
        return Promise.resolve();
      }
    };
    try {
      audioEngine.playWave(5);
      audioEngine.playWave(12);
      expect(urls).toEqual(['/assets/jyx2/sfx/e05.wav', '/assets/jyx2/sfx/e12.wav']);
    } finally {
      if (origWindow === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = origWindow;
      if (origAudio === undefined) delete (globalThis as Record<string, unknown>).Audio;
      else (globalThis as Record<string, unknown>).Audio = origAudio;
    }
  });

  it('unlocks chest open animation only on iEv===-1 for unlocked chests and does NOT hide on canPass===0', async () => {
    const mod: ModPackage = structuredClone(SAMPLE_MOD);
    const s0 = mod.scenes.find((s) => s.id === mod.startSceneId)!;
    s0.chests = [
      {
        id: 'c_unlocked',
        name: '宝箱',
        position: { x: 1, y: 0, z: 1 },
        rotY: 0,
        items: [],
        silver: 0,
        eventId: 'lua:500',
        eventIndex: 2,
        chestId: 'uuid_box_1',
        displayType: 'setOpened',
        prefabKey: 'Box_1',
        isLocked: false,
      },
      {
        id: 'c_locked',
        name: '锁箱',
        position: { x: 2, y: 0, z: 2 },
        rotY: 0,
        items: [],
        silver: 0,
        eventId: 'lua:501',
        eventIndex: 3,
        chestId: 'uuid_box_2',
        displayType: 'setOpened',
        prefabKey: 'Box_2',
        isLocked: true,
      },
    ];
    mod.luaScripts = {
      '500': 'ModifyEvent(-2, -2, 0, -2, -1, -1, -1, -2, -2, -2, -2, -2, -2); AddItem(144, 1);',
      '501': 'ModifyEvent(-2, -2, 0, -2, -1, -1, -1, -2, -2, -2, -2, -2, -2);',
    };

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();

    await useGameStore.getState().interactWithTarget({ kind: 'chest', id: 'c_unlocked' });
    let st = useGameStore.getState();
    expect(st.runtime?.openedChests).toContain('c_unlocked');
    expect(st.runtime?.openedChestIds).toContain('uuid_box_1');
    expect(st.cutsceneQueue.some((c) => c.type === 'open_chest' && c.prefabKey === 'Box_1')).toBe(
      true
    );
    // canPass === 0 must not hide the chest entity
    expect(st.runtime?.hiddenEntities).not.toContain('c_unlocked');

    // Locked chest should NOT auto-enqueue open animation on iEv===-1 without explicit open
    await useGameStore.getState().interactWithTarget({ kind: 'chest', id: 'c_locked' });
    st = useGameStore.getState();
    expect(st.runtime?.openedChestIds).not.toContain('uuid_box_2');
  });

  it('verifies Fixed Lua APIs: JudgeScenePic, Add3EventNum/CheckEventCount/Judge14BooksPlaced, ReplaceSceneObject, FixMapObject, CheckBookAndRepute, Dead', async () => {
    const mod: ModPackage = structuredClone(SAMPLE_MOD);
    const extraItems = [];
    for (let id = 144; id <= 157; id++) {
      extraItems.push({
        ...mod.items[0],
        id: String(id),
        name: `天书${id}`,
        type: 'quest' as const,
      });
    }
    mod.items.push(...extraItems);
    mod.luaScripts = {
      '910': [
        'ModifyEvent(-2, 1, -2, -2, -2, -2, -2, 4664, -2, -2, -2, -2, -2);',
        'if JudgeScenePic(-2, 1, 4664) then SetFlag("pic_ok", "1") end;',
        'Add3EventNum(82, 999, 14, 0, 0);',
        'if Judge14BooksPlaced() then SetFlagInt("books_ok", 1) end;',
        'jyx2_ReplaceSceneObject("", "Dynamic/book144", "1");',
        'jyx2_FixMapObject("圣堂开门", "1");',
        'if jyx2_CheckBookAndRepute() then SetFlag("repute_and_books", "yes") end;',
        'Dead();',
      ].join('\n'),
    };

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();

    await useGameStore.getState().runEventById('lua:910', { eventIndex: 1 });
    const rt = useGameStore.getState().runtime!;
    expect(rt.flags.pic_ok).toBe('1');
    expect(rt.flags.books_ok).toBe(1);
    expect(rt.sceneObjectStates[`${rt.sceneId}:Dynamic/book144`]).toBe(true);
    expect(rt.fixObjectFlags['圣堂开门']).toBe('1');
    // Repute is 0 < 200 and player doesn't carry all 14 books in inventory, so CheckBookAndRepute is false
    expect(rt.flags.repute_and_books).toBeUndefined();
    expect(useGameStore.getState().gameOver).toBe(true);
  });

  it('handles ownership transfer prompt, castration confirmation + red flash, and shop stock clamp', () => {
    const mod: ModPackage = structuredClone(SAMPLE_MOD);
    mod.items.push({
      ...mod.items[2],
      id: 'kuihua_manual',
      name: '葵花宝典',
      type: 'manual',
      needCastration: true,
      needMpType: 'harmony',
      teachesSkillId: 'xuanming_palm',
      requiredStat: undefined,
      conditions: undefined,
    });
    const weaponItem = {
      ...mod.items[0],
      id: 'test_sword',
      name: '碧水剑',
      type: 'weapon' as const,
      attack: 12,
    };
    mod.items.push(weaponItem);
    const secChar = { ...mod.characters[1] };
    mod.startingPartyIds = [mod.protagonistId, secChar.id];
    mod.shops = [
      {
        id: 'limit_shop',
        name: '限购铺',
        keeperName: '韦小宝',
        items: [{ itemId: 'test_sword', price: 10, stock: 2 }],
      },
    ];
    mod.startingSilver = 500;
    mod.startingItems = [
      { itemId: 'test_sword', count: 1 },
      { itemId: 'kuihua_manual', count: 1 },
    ];

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();

    // Equip sword on role 0, then try to equip on role 1 -> pendingOwnerTransfer
    useGameStore.getState().useOrEquipInventoryItem('test_sword', 0);
    expect(useGameStore.getState().runtime?.itemOwners.test_sword).toBe(mod.protagonistId);

    useGameStore.getState().useOrEquipInventoryItem('test_sword', 1);
    expect(useGameStore.getState().pendingOwnerTransfer).not.toBeNull();
    useGameStore.getState().confirmOwnerTransfer();
    expect(useGameStore.getState().runtime?.party[0].weaponId).toBeUndefined();
    expect(useGameStore.getState().runtime?.party[1].weaponId).toBe('test_sword');
    expect(useGameStore.getState().runtime?.itemOwners.test_sword).toBe(secChar.id);

    // Castration check -> confirmation -> eunuch + screenRedFlash
    useGameStore.getState().useOrEquipInventoryItem('kuihua_manual', 0);
    expect(useGameStore.getState().pendingCastration).toEqual({
      itemId: 'kuihua_manual',
      roleIndex: 0,
    });
    vi.useFakeTimers();
    useGameStore.getState().confirmCastrateAndUse();
    expect(useGameStore.getState().runtime?.party[0].sex).toBe('eunuch');
    expect(useGameStore.getState().screenRedFlash).toBe(true);
    vi.advanceTimersByTime(2100);
    expect(useGameStore.getState().screenRedFlash).toBe(false);
    vi.useRealTimers();

    // Shop stock clamp (stock = 2, buying 5 clamps to 2 and deducts 20 silver)
    useGameStore.getState().buyShopItem('limit_shop', 'test_sword', 5);
    expect(useGameStore.getState().runtime?.silver).toBe(480);
    expect(useGameStore.getState().runtime?.shopBoughtCounts['limit_shop:test_sword']).toBe(2);
    // Further buy is blocked when stock exhausted
    useGameStore.getState().buyShopItem('limit_shop', 'test_sword', 1);
    expect(useGameStore.getState().runtime?.silver).toBe(480);
  });

  it('registers scene_api namespace & Wait async alias cleanly inside luaEventRunner', async () => {
    const called: string[] = [];
    const stubHost = {
      currentSceneId: '70',
      currentEventIndex: 1,
      talk: async () => {},
      askYesNo: async () => true,
      showSelectPanel: async () => 0,
      showMessage: async () => {},
      showToast: () => {},
      showEthics: async () => {},
      showRepute: async () => {},
      weiShop: async () => {},
      tryBattle: async () => true,
      darkScene: async () => {},
      lightScene: async () => {},
      screenVignette: () => {},
      openScene: async () => {},
      showEndScene: async () => {},
      backToMainMenu: () => {},
      playMusic: () => {},
      playWave: () => {},
      waitSeconds: async (s: number) => {
        called.push(`wait:${s}`);
      },
      addItem: () => {},
      haveItem: () => false,
      useItemMatch: () => false,
      join: () => {},
      leave: () => {},
      inTeam: () => false,
      teamIsFull: () => false,
      getTeamMembersCount: () => 1,
      getTeamTotalLevel: () => 1,
      getTeamMaxLevel: () => 1,
      judgeFemaleInTeam: () => false,
      allLeave: () => {},
      rest: () => {},
      restTeam: () => {},
      zeroAllMp: () => {},
      getMoneyCount: () => 0,
      judgeMoney: () => false,
      addEthics: () => {},
      addRepute: () => {},
      judgeEthics: () => true,
      judgeAttack: () => true,
      judgeIQ: () => true,
      judgeHeal: () => true,
      judgeQuanzhang: () => true,
      judgeYujian: () => true,
      judgeQimen: () => true,
      judgeDefence: () => true,
      judgeSexual: () => false,
      getRoleLevel: () => 1,
      addExp: () => {},
      addHp: () => {},
      addMp: () => {},
      addAttack: () => {},
      addDefence: () => {},
      addSpeed: () => {},
      addHeal: () => {},
      addQuanzhang: () => {},
      addYujian: () => {},
      addShuadao: () => {},
      addAnqi: () => {},
      addQimen: () => {},
      addWuchang: () => {},
      addAptitude: () => {},
      addAttackPoison: () => {},
      addAntiPoison: () => {},
      addAttr: () => {},
      learnMagic2: () => {},
      setOneMagic: () => {},
      setPersonMpPro: () => {},
      setSexual: () => {},
      setOneUsePoi: () => {},
      npcGetItem: () => {},
      roleUseItem: () => {},
      setFlag: () => {},
      getFlag: () => '',
      setFlagInt: () => {},
      getFlagInt: () => 0,
      modifyEvent: () => {},
      judgeEventNum: () => false,
      judgePointEventNum: () => false,
      add3EventNum: () => {},
      checkEventCount: () => 0,
      replaceSceneObject: () => {},
      openAllScene: () => {},
      judge14BooksPlaced: () => false,
      askSoftStar: async () => {},
      checkBookAndRepute: () => false,
      dead: () => {},
      cameraFollow: (p: string) => called.push(`cam:${p}`),
      cameraFollowPlayer: () => called.push('cam:player'),
    } satisfies Jyx2LuaBridgeHost;

    await runJyx2LuaScript(
      `jyx2_Wait(0.5); jyx2_CameraFollow("Dynamic/Target"); jyx2_CameraFollowPlayer();`,
      stubHost
    );
    expect(called).toEqual(['wait:0.5', 'cam:Dynamic/Target', 'cam:player']);
  });
});
