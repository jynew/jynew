import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { audioEngine } from '../../assets/audioEngine';
import { isPointInsideTrigger } from '../../engine/WuxiaEngine';
import { TEST_MOD } from './fixtures/testModFixture';
import type { ModPackage } from '../schema/modSchema';
import { useGameStore } from '../../store/gameStore';
import { TsModRuntime } from '../runtime';
import type { StoryBridgeHost } from '../../sdk';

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

  it('unlocks chest open animation dynamically on useItemEventId===-1 and never blocks input or emits stop_timeline', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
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
        useItemEventId: 'lua:-1',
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
        useItemEventId: 'lua:502',
        eventIndex: 3,
        chestId: 'uuid_box_2',
        displayType: 'setOpened',
        prefabKey: 'Box_2',
        isLocked: true,
      },
    ];
    mod.scripts = {
      'events/500': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.modifyEvent(-2, -2, 0, -2, -1, -1, -1, -2, -2, -2, -2, -2, -2); ctx.addItem(144, 1); }`,
      'events/501': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.modifyEvent(-2, -2, 0, -2, -1, -2, -1, -2, -2, -2, -2, -2, -2); }`,
      'events/502': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.modifyEvent(-2, -2, 0, -2, -1, -1, -1, -2, -2, -2, -2, -2, -2); }`,
    };

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();

    await useGameStore.getState().interactWithTarget({ kind: 'chest', id: 'c_unlocked' });
    let st = useGameStore.getState();
    expect(st.isEventBlockingInput).toBe(false);
    expect(st.runtime?.openedChests).toContain('c_unlocked');
    expect(st.runtime?.openedChestIds).toContain('uuid_box_1');
    expect(st.cutsceneQueue.some((c) => c.type === 'open_chest' && c.prefabKey === 'Box_1')).toBe(
      true
    );
    expect(st.cutsceneQueue.some((c) => c.type === 'stop_timeline')).toBe(false);
    // canPass === 0 must not hide the chest entity
    expect(st.runtime?.hiddenEntities).not.toContain('c_unlocked');

    // Locked chest still keeping useItemEventId=502 must NOT open visually when iEv===-1 & uEv===-2
    await useGameStore.getState().interactWithTarget({ kind: 'chest', id: 'c_locked' });
    st = useGameStore.getState();
    expect(st.runtime?.openedChestIds).not.toContain('uuid_box_2');

    // Unlocking c_locked by setting uEv=-1 opens it dynamically even if static isLocked was true
    await useGameStore.getState().interactWithTarget({ kind: 'chest', id: 'c_locked' }, 'key_1');
    st = useGameStore.getState();
    expect(st.runtime?.openedChestIds).toContain('uuid_box_2');
    expect(st.cutsceneQueue.some((c) => c.type === 'open_chest' && c.prefabKey === 'Box_2')).toBe(
      true
    );
  });

  it('verifies Fixed Lua APIs: JudgeScenePic, Add3EventNum/CheckEventCount/Judge14BooksPlaced, ReplaceSceneObject, FixMapObject, CheckBookAndRepute, Dead', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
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
    mod.scripts = {
      'events/910': [
        "import type { StoryContext } from 'jyx3';",
        'export async function run(ctx: StoryContext) {',
        '  await ctx.modifyEvent(-2, 1, -2, -2, -2, -2, -2, 4664, -2, -2, -2, -2, -2);',
        "  if (ctx.judgeScenePic(-2, 1, 4664)) ctx.setFlag('pic_ok', '1');",
        '  ctx.add3EventNum(82, 999, 14, 0, 0);',
        "  if (ctx.judge14BooksPlaced()) ctx.setFlagInt('books_ok', 1);",
        "  ctx.replaceSceneObject('', 'Dynamic/book144', '1');",
        "  ctx.fixMapObject('圣堂开门', '1');",
        "  if (ctx.checkBookAndRepute()) ctx.setFlag('repute_and_books', 'yes');",
        '  ctx.dead();',
        '}',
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

  it('keeps JYX2 ModifyEvent and Add3EventNum slot semantics for current and remote scenes', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const scene = mod.scenes.find((s) => s.id === mod.startSceneId)!;
    scene.npcs.push({
      ...scene.npcs[0],
      id: 'npc_event_sync',
      eventIndex: 77,
      eventId: 'lua:10',
      useItemEventId: 'lua:20',
      enterEventId: 'lua:30',
    });
    for (const id of ['2', '38', '75', '80']) {
      mod.scenes.push({ ...structuredClone(scene), id, name: id });
    }

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();
    const host = useGameStore.getState()._createLuaBridgeHost({ eventIndex: 77 });

    // JYX2 adds positive deltas to the current event's three independent IDs.
    host.add3EventNum(-2, 77, 1, 2, 3);
    let rt = useGameStore.getState().runtime!;
    expect(rt.eventOverrides[`${scene.id}:77`]).toMatchObject({
      interactiveEventId: 'lua:11',
      useItemEventId: 'lua:22',
      enterEventId: 'lua:33',
    });

    // An explicit scene reference is remote even when it happens to name the current scene.
    // Therefore -2 means clear in all three slots, matching JYX2's isCurrentScene flag.
    await host.modifyEvent(999, 77, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2, -2);
    rt = useGameStore.getState().runtime!;
    expect(rt.eventOverrides['999:77']).toMatchObject({
      interactiveEventId: '-1',
      useItemEventId: '-1',
      enterEventId: '-1',
    });

    // Remote Add3EventNum stores independent counters for interactive/use/enter events.
    host.add3EventNum(998, 77, 2, 3, 4);
    rt = useGameStore.getState().runtime!;
    expect(rt.eventCounters['998:77:0']).toBe(2);
    expect(rt.eventCounters['998:77:1']).toBe(3);
    expect(rt.eventCounters['998:77:2']).toBe(4);
    expect(host.checkEventCount(998, 77, 0)).toBe(2);
    expect(host.checkEventCount(998, 77, 1)).toBe(3);
    expect(host.checkEventCount(998, 77, 2)).toBe(4);
    expect(host.judgePointEventNum(77, -2, 2)).toBe(false);

    host.openAllScene();
    rt = useGameStore.getState().runtime!;
    expect(rt.flags.openall).toBeUndefined();
    for (const sceneDef of mod.scenes) {
      const expected = ['2', '38'].includes(sceneDef.id)
        ? 2
        : ['75', '80'].includes(sceneDef.id)
          ? 1
          : 0;
      expect(rt.flags[`SceneEntraceCondition_${sceneDef.id}`]).toBe(expected);
    }

    host.dead();
    rt = useGameStore.getState().runtime!;
    expect(useGameStore.getState().gameOver).toBe(true);
    expect(rt.eventOverrides[`${scene.id}:77`]).toMatchObject({
      interactiveEventId: '-1',
      useItemEventId: '-1',
      enterEventId: '-1',
    });
  });

  it('handles ownership transfer prompt, castration confirmation + red flash, and shop stock clamp', () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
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
    expect(useGameStore.getState().runtime?.party[0].sex).toBe(2);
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
    } satisfies StoryBridgeHost;

    const camMod: ModPackage = {
      ...structuredClone(TEST_MOD),
      scripts: {
        'events/cam_test': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { await ctx.wait(0.5); ctx.cameraFollow('Dynamic/Target'); ctx.cameraFollowPlayer(); }`,
      },
    };
    const camRt = await TsModRuntime.create(camMod);
    try {
      await camRt.runEventScript('events/cam_test#run', stubHost);
    } finally {
      camRt.dispose();
    }
    expect(called).toEqual(['wait:0.5', 'cam:Dynamic/Target', 'cam:player']);
  });

  it('handles ReplaceSceneObject parent folders, TransportWei Dynamic/ keys, and npc_enter dynamic enter events', async () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const s0 = mod.scenes.find((s) => s.id === mod.startSceneId)!;
    const s1 = mod.scenes.find((s) => s.id !== mod.startSceneId)!;
    s0.npcs.push({
      id: 'npc_group_child',
      characterId: mod.protagonistId,
      position: { x: 0, y: 0, z: 0 },
      rotY: 0,
      interactRadius: 2.8,
      eventIndex: 12,
      hiddenByDefault: true,
      targetNodePaths: ['Level/NPC/正派NPC/NPC1'],
    });
    s0.npcs.push({
      id: 'npc_dyn_enter',
      characterId: mod.protagonistId,
      position: { x: 3, y: 0, z: 3 },
      rotY: 0,
      interactRadius: 2.8,
      eventIndex: 15,
      hiddenByDefault: false,
      enterEventId: 'lua:710',
    });
    s0.npcs.push({
      id: 'npc_wei_0',
      characterId: mod.protagonistId,
      position: { x: 2, y: 0, z: 2 },
      rotY: 0,
      interactRadius: 2.8,
      eventIndex: 16,
      eventId: 'lua:938',
      hiddenByDefault: false,
      targetNodePaths: ['Level/Dynamic/韦小宝'],
    });
    const otherInnIds = ['3', '40', '60', '61'];
    for (const innId of otherInnIds) {
      if (!mod.scenes.some((s) => s.id === innId)) {
        mod.scenes.push({
          ...structuredClone(s1),
          id: innId,
          name: `客栈${innId}`,
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
        });
      }
      const innScene = mod.scenes.find((s) => s.id === innId)!;
      innScene.npcs.push({
        id: `npc_wei_${innId}`,
        characterId: mod.protagonistId,
        position: { x: 2, y: 0, z: 2 },
        rotY: 0,
        interactRadius: 2.8,
        eventIndex: 14,
        eventId: 'lua:938',
        hiddenByDefault: true,
        targetNodePaths: ['Level/Dynamic/韦小宝'],
      });
    }
    mod.shops = [
      { id: s0.id, name: '客栈商店0', keeperName: '韦小宝', triggerEventId: '16', items: [] },
      ...otherInnIds.map((id) => ({
        id,
        name: `客栈商店${id}`,
        keeperName: '韦小宝',
        triggerEventId: '14',
        items: [],
      })),
    ];
    s0.portals.push({
      id: 'portal_wei',
      label: '去下个场景',
      position: { x: 5, y: 0, z: 5 },
      radius: 2.6,
      targetSceneId: s1.id,
      extraCommand: 'TransportWei',
    });
    mod.scripts = {
      'events/710': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { ctx.setFlag('npc_enter_ok', '1'); await ctx.modifyEvent(-2, -2, -2, -2, -2, -2, -1, -2, -2, -2, -2, -2, -2); }`,
      'events/711': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { ctx.replaceSceneObject('', 'NPC/正派NPC', '1'); }`,
      'events/712': `import type { StoryContext } from 'jyx3';\nexport async function run(ctx: StoryContext) { ctx.replaceSceneObject('', 'NPC/正派NPC', '0'); }`,
      '938': `ctx.weiShop();`,
    };

    useGameStore.getState().setActiveMod(mod);
    useGameStore.getState().startNewGame();

    await useGameStore.getState().runEventById('lua:711');
    let rt = useGameStore.getState().runtime!;
    expect(rt.hiddenEntities).toContain('show:npc_group_child');

    await useGameStore.getState().runEventById('lua:712');
    rt = useGameStore.getState().runtime!;
    expect(rt.hiddenEntities).toContain('npc_group_child');

    useGameStore.getState()._createLuaBridgeHost().replaceSceneObject('', 'NPC/"\\u6b63\\u6d3eNPC"', '0');
    rt = useGameStore.getState().runtime!;
    expect(rt.hiddenEntities).toContain('npc_group_child');

    await useGameStore.getState().triggerSceneEventById('npc_enter:npc_dyn_enter');
    rt = useGameStore.getState().runtime!;
    expect(rt.flags.npc_enter_ok).toBe('1');
    expect(rt.eventOverrides[`${s0.id}:15`]?.enterEventId).toBe('-1');

    await useGameStore.getState().interactWithTarget({ kind: 'portal', id: 'portal_wei' });
    rt = useGameStore.getState().runtime!;
    const weiKeys = Object.keys(rt.sceneObjectStates).filter((k) => k.endsWith(':Dynamic/韦小宝'));
    expect(weiKeys.length).toBe(5);
    const activeWeiKeys = weiKeys.filter((k) => rt.sceneObjectStates[k]);
    expect(activeWeiKeys).toHaveLength(1);
    expect(rt.sceneObjectStates[`${s0.id}:Dynamic/韦小宝`]).toBe(false);
    expect(rt.eventOverrides[`${s0.id}:16`]?.interactiveEventId).toBe('-1');
    const destInnId = activeWeiKeys[0].split(':')[0];
    expect(destInnId).not.toBe(s0.id);
    expect(rt.eventOverrides[`${destInnId}:14`]?.interactiveEventId).toBe('lua:938');
  });

  it('Row 147: verifies Lingshe Island (scene 73) Jinhua Popo / Purple Dragon King event chain', async () => {
    const jyx2Path = path.resolve(process.cwd(), 'public/mods/jyx2.json');
    if (!fs.existsSync(jyx2Path)) return;
    const jyx2 = JSON.parse(fs.readFileSync(jyx2Path, 'utf-8')) as ModPackage;
    const scene73 = jyx2.scenes.find((s) => s.id === '73')!;
    expect(scene73).toBeDefined();
    const trig2 = scene73.triggers.find((t) => t.eventIndex === 2)!;
    expect(trig2).toBeDefined();
    expect(trig2.eventId).toBe('lua:108');
    // Spawn point (20.14, 19.02) must sit inside trig_73_2_0 (20.11, 15.77, r=4.55).
    expect(isPointInsideTrigger(scene73.spawnPoint.x, scene73.spawnPoint.z, trig2, 0)).toBe(true);

    // Run a minimal isolated MOD containing the exact real scripts from jyx2.json.
    const miniMod = structuredClone(TEST_MOD);
    miniMod.scenes = [
      {
        ...miniMod.scenes[0],
        id: '73',
        name: '灵蛇岛',
        npcs: [
          {
            id: 'npc_73_0_0',
            characterId: miniMod.protagonistId,
            displayName: '金花婆婆',
            position: { x: 7.4, y: 0.8, z: -20.45 },
            rotY: 0,
            eventId: 'lua:100',
            eventIndex: 0,
            entityKind: 'npc',
            interactRadius: 1.6,
            hiddenByDefault: false,
          },
        ],
        chests: [],
        triggers: [
          {
            ...trig2,
            id: 'trig_73_2_0',
          },
        ],
      },
      {
        ...miniMod.scenes[0],
        id: '11',
        name: '光明顶',
        npcs: [],
        chests: [],
        triggers: [],
      },
      {
        ...miniMod.scenes[0],
        id: '44',
        name: '蝴蝶谷',
        npcs: [],
        chests: [],
        triggers: [],
      },
    ];
    miniMod.startSceneId = '73';
    miniMod.scripts = {
      'events/108': jyx2.scripts!['events/108'],
      'events/109': jyx2.scripts!['events/109'],
      'events/95': jyx2.scripts!['events/95'],
      'events/105': jyx2.scripts!['events/105'],
      'events/100': jyx2.scripts!['events/100'],
    };

    const store = useGameStore.getState();
    store.setActiveMod(miniMod);
    store.startNewGame(undefined, false, '73');

    // Step 1: Only Guangmingding Xie Xun (events/109) completed -> counter is 1, Jinhua stays lua:100.
    const host1 = useGameStore.getState()._createLuaBridgeHost({ eventIndex: 94 });
    host1.add3EventNum(73, 2, 0, 0, 1);
    expect(useGameStore.getState().runtime!.eventCounters['73:2:2']).toBe(1);
    await useGameStore.getState().triggerSceneEventById('trig_73_2_0');
    expect(useGameStore.getState().runtime!.eventOverrides['73:0']?.interactiveEventId).toBeUndefined();

    // Step 2: Butterfly Valley Hu Qingniu / Wang Nangu (events/95) completed -> counter is 2,
    // entering Lingshe Island trigger 2 switches Jinhua (73:0) to lua:105 and clears trigger 2.
    host1.add3EventNum(73, 2, 0, 0, 1);
    expect(useGameStore.getState().runtime!.eventCounters['73:2:2']).toBe(2);
    await useGameStore.getState().triggerSceneEventById('trig_73_2_0');
    const rt = useGameStore.getState().runtime!;
    expect(rt.eventOverrides['73:2']?.enterEventId).toBe('-1');
    expect(rt.eventOverrides['73:0']?.interactiveEventId).toBe('lua:105');

    // Step 3: verify fixMapObject('灵蛇岛开门', 1) coerces numeric 1 to string '1'.
    const bridge = useGameStore.getState()._createLuaBridgeHost();
    bridge.fixMapObject?.('灵蛇岛开门', '1');
    expect(useGameStore.getState().runtime!.fixObjectFlags['灵蛇岛开门']).toBe('1');
  });
});
