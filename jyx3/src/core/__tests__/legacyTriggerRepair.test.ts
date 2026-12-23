import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repairLegacyEventState, repairLegacyTriggerOverrides } from '../save/legacyTriggerRepair';
import type { ModPackage, SceneDef } from '../schema/modSchema';
import { useGameStore } from '../../store/gameStore';
import { TEST_MOD } from './fixtures/testModFixture';

const scene = {
  id: '74',
  npcs: [{ eventIndex: 7, eventId: 'lua:383' }],
  chests: [],
  triggers: [
    { id: 't4', eventIndex: 4, eventId: 'lua:354' },
    { id: 't5', eventIndex: 5, eventId: 'lua:354' },
  ],
} as unknown as SceneDef;
const mod = { scenes: [scene] };

function loadJyx2Mod(): ModPackage | null {
  const jyx2Path = path.resolve(process.cwd(), 'public/mods/jyx2.json');
  if (!fs.existsSync(jyx2Path)) return null;
  return JSON.parse(fs.readFileSync(jyx2Path, 'utf-8')) as ModPackage;
}

describe('repairLegacyTriggerOverrides (#1534 侠客岛 saves from before 2.0.7)', () => {
  it('re-bases a trigger enter counter that old engines counted up from -1', () => {
    // 4 of the 5 Add3EventNum(+1) calls happened: old engine stored enter = 3, should be 354 + 4.
    const ov = {
      '74:4': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:3' },
      '74:5': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:0' },
      '74:7': { interactiveEventId: 'lua:384', useItemEventId: '-1', enterEventId: '-1' },
    };
    const fixed = repairLegacyTriggerOverrides(mod, ov);
    expect(fixed['74:4']).toEqual({ interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' });
    expect(fixed['74:5'].enterEventId).toBe('lua:355');
    expect(fixed['74:7']).toBe(ov['74:7']);
  });

  it('leaves correct and explicitly modified overrides alone', () => {
    const ov = {
      '74:4': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:357' },
      '74:5': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' },
    };
    expect(repairLegacyTriggerOverrides(mod, ov)).toBe(ov);
    expect(repairLegacyTriggerOverrides(mod, undefined)).toEqual({});
  });
});

describe('repairLegacyEventState (generic script-graph reconciliation on real jyx2.json)', () => {
  it('repairs 侠客岛 (scene 74) triggers across pre-2.0.3, mixed-version, and in-progress saves', () => {
    const jyx2 = loadJyx2Mod();
    if (!jyx2) return;

    // 1. Pre-2.0.3 full completion: 74:4 and 74:5 missing completely while all 5 NPCs advanced.
    const pre203Overrides = {
      '74:2': { interactiveEventId: 'lua:381' },
      '74:3': { interactiveEventId: 'lua:382' },
      '74:7': { interactiveEventId: 'lua:384' },
      '74:8': { interactiveEventId: 'lua:385' },
      '74:9': { interactiveEventId: 'lua:386' },
      '74:10': { interactiveEventId: 'lua:387' },
      '74:11': { interactiveEventId: 'lua:387' },
    };
    const r1 = repairLegacyEventState(jyx2, pre203Overrides, {});
    expect(r1.eventOverrides['74:4']?.enterEventId).toBe('lua:359');
    expect(r1.eventOverrides['74:5']?.enterEventId).toBe('lua:359');

    // 2. Mixed-version save (353 ran pre-2.0.3, 4 elders ran in 2.0.3-2.0.7 -> 74:4 = lua:3)
    const mixed207 = {
      ...pre203Overrides,
      '74:4': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:3' },
      '74:5': { interactiveEventId: 'lua:354', useItemEventId: '-1', enterEventId: 'lua:3' },
    };
    const r2 = repairLegacyEventState(jyx2, mixed207, {});
    expect(r2.eventOverrides['74:4']).toEqual({
      interactiveEventId: '-1',
      useItemEventId: '-1',
      enterEventId: 'lua:359',
    });
    expect(r2.eventOverrides['74:5']).toEqual({
      interactiveEventId: '-1',
      useItemEventId: '-1',
      enterEventId: 'lua:359',
    });

    // 3. Mixed-version save already wrongly re-based to 358 by 2.0.8+
    const mixed208 = {
      ...pre203Overrides,
      '74:4': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' },
      '74:5': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' },
    };
    const r3 = repairLegacyEventState(jyx2, mixed208, {});
    expect(r3.eventOverrides['74:4']?.enterEventId).toBe('lua:359');
    expect(r3.eventOverrides['74:5']?.enterEventId).toBe('lua:359');

    // 4. In-progress save: 353 + 2 elders (74:7 and 74:8) done -> 354 + 3 = 357
    const partial = {
      '74:2': { interactiveEventId: 'lua:381' },
      '74:3': { interactiveEventId: 'lua:382' },
      '74:7': { interactiveEventId: 'lua:384' },
      '74:8': { interactiveEventId: 'lua:385' },
    };
    const r4 = repairLegacyEventState(jyx2, partial, {});
    expect(r4.eventOverrides['74:4']?.enterEventId).toBe('lua:357');
    expect(r4.eventOverrides['74:5']?.enterEventId).toBe('lua:357');

    // 5. Already consumed 359 (cleared to -1, 74:12 set to lua:363) -> untouched
    const consumed = {
      ...pre203Overrides,
      '74:4': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' },
      '74:5': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: '-1' },
      '74:12': { interactiveEventId: 'lua:363' },
      '74:13': { interactiveEventId: 'lua:363' },
    };
    const r5 = repairLegacyEventState(jyx2, consumed, {});
    expect(r5.eventOverrides).toBe(consumed);
  });

  it('repairs 灵蛇岛金花婆婆 (scene 73) eventCounters across all Hu Qingniu post-states', () => {
    const jyx2 = loadJyx2Mod();
    if (!jyx2) return;

    // Post-states of 44:0 after events/95: lua:96 (not joined), -1 (joined), lua:957 (left back to valley)
    for (const huState of ['lua:96', '-1', 'lua:957']) {
      const ov = {
        '44:0': { interactiveEventId: huState },
        '11:94': { interactiveEventId: 'lua:110' },
      };
      const fixedMissing = repairLegacyEventState(jyx2, ov, {});
      expect(fixedMissing.eventCounters['73:2:2']).toBe(2);

      const fixedOne = repairLegacyEventState(jyx2, ov, { '73:2:2': 1 });
      expect(fixedOne.eventCounters['73:2:2']).toBe(2);
    }

    // Only Xie Xun (11:94 -> 110) completed; Hu Qingniu still at 95 -> counter must only reach 1.
    const onlyXie = repairLegacyEventState(
      jyx2,
      { '44:0': { interactiveEventId: 'lua:95' }, '11:94': { interactiveEventId: 'lua:110' } },
      {}
    );
    expect(onlyXie.eventCounters['73:2:2']).toBe(1);

    // Trigger 73:2 already consumed by events/108 (enterEventId explicitly '-1') -> untouched.
    const origCounters = { '73:2:2': 0 };
    const alreadyDone = repairLegacyEventState(
      jyx2,
      {
        '44:0': { interactiveEventId: 'lua:96' },
        '11:94': { interactiveEventId: 'lua:110' },
        '73:2': { enterEventId: '-1' },
      },
      origCounters
    );
    expect(alreadyDone.eventCounters).toBe(origCounters);
  });

  it('repairs 嵩山派 (scene 27) remote counter and 鸳鸯山洞 (scene 79) local useItemEventId', () => {
    const jyx2 = loadJyx2Mod();
    if (!jyx2) return;

    // All 4 Songshan prerequisites done (including 58:14/15/16 explicitly '-1').
    const songshan = repairLegacyEventState(
      jyx2,
      {
        '31:0': { interactiveEventId: 'lua:171' },
        '29:1': { interactiveEventId: 'lua:177' },
        '57:1': { interactiveEventId: 'lua:196' },
        '58:14': { interactiveEventId: '-1' },
        '58:15': { interactiveEventId: '-1' },
        '58:16': { interactiveEventId: '-1' },
      },
      {}
    );
    expect(songshan.eventCounters['27:0:2']).toBe(4);

    // Multi-host 58:14/15/16 with only two cleared must NOT count as completed.
    const songshanPartial = repairLegacyEventState(
      jyx2,
      {
        '31:0': { interactiveEventId: 'lua:171' },
        '29:1': { interactiveEventId: 'lua:177' },
        '57:1': { interactiveEventId: 'lua:196' },
        '58:14': { interactiveEventId: '-1' },
        '58:15': { interactiveEventId: '-1' },
      },
      {}
    );
    expect(songshanPartial.eventCounters['27:0:2']).toBe(3);

    // Yuanyang Cave: 79:0 useItem cleared to '-1' (blade inserted), 79:1 still at 649 -> 650.
    const yuanyang = repairLegacyEventState(
      jyx2,
      { '79:0': { useItemEventId: '-1' } },
      {}
    );
    expect(yuanyang.eventOverrides['79:1']?.useItemEventId).toBe('lua:650');
  });

  it('does not treat undefined overrides as explicit -1 completions', () => {
    const jyx2 = loadJyx2Mod();
    if (!jyx2) return;

    const emptyOverrides = {};
    const emptyCounters = {};
    const result = repairLegacyEventState(jyx2, emptyOverrides, emptyCounters);
    expect(result.eventOverrides).toBe(emptyOverrides);
    expect(result.eventCounters).toBe(emptyCounters);
  });

  it('E2E loadFromSave repairs both stuck 侠客岛 and 灵蛇岛 states and allows both triggers to fire', async () => {
    const jyx2 = loadJyx2Mod();
    if (!jyx2) return;

    const scene73Def = jyx2.scenes.find((s) => s.id === '73')!;
    const scene74Def = jyx2.scenes.find((s) => s.id === '74')!;

    const miniMod = structuredClone(TEST_MOD);
    miniMod.meta.id = 'jyx2-e2e-repair';
    miniMod.scenes = [
      {
        ...miniMod.scenes[0],
        id: '73',
        name: '灵蛇岛',
        npcs: scene73Def.npcs.map((n) => ({ ...n, characterId: miniMod.protagonistId })),
        chests: [],
        triggers: scene73Def.triggers.map((t) => ({ ...t })),
      },
      {
        ...miniMod.scenes[0],
        id: '74',
        name: '侠客岛',
        npcs: scene74Def.npcs.map((n) => ({ ...n, characterId: miniMod.protagonistId })),
        chests: [],
        triggers: scene74Def.triggers.map((t) => ({ ...t })),
      },
      {
        ...miniMod.scenes[0],
        id: '44',
        name: '蝴蝶谷',
        npcs: jyx2.scenes.find((s) => s.id === '44')!.npcs.map((n) => ({
          ...n,
          characterId: miniMod.protagonistId,
        })),
        chests: [],
        triggers: [],
      },
      {
        ...miniMod.scenes[0],
        id: '11',
        name: '光明顶',
        npcs: jyx2.scenes.find((s) => s.id === '11')!.npcs.map((n) => ({
          ...n,
          characterId: miniMod.protagonistId,
        })),
        chests: [],
        triggers: [],
      },
    ];
    miniMod.startSceneId = '73';
    miniMod.characters = jyx2.characters;
    miniMod.scripts = {
      'events/67': jyx2.scripts!['events/67'],
      'events/92': jyx2.scripts!['events/92'],
      'events/93': jyx2.scripts!['events/93'],
      'events/95': jyx2.scripts!['events/95'],
      'events/96': jyx2.scripts!['events/96'],
      'events/103': jyx2.scripts!['events/103'],
      'events/104': jyx2.scripts!['events/104'],
      'events/108': jyx2.scripts!['events/108'],
      'events/109': jyx2.scripts!['events/109'],
      'events/105': jyx2.scripts!['events/105'],
      'events/353': jyx2.scripts!['events/353'],
      'events/354': jyx2.scripts!['events/354'],
      'events/359': jyx2.scripts!['events/359'],
      'events/360': jyx2.scripts!['events/360'],
      'events/361': jyx2.scripts!['events/361'],
      'events/362': jyx2.scripts!['events/362'],
      'events/363': jyx2.scripts!['events/363'],
      'events/381': jyx2.scripts!['events/381'],
      'events/382': jyx2.scripts!['events/382'],
      'events/383': jyx2.scripts!['events/383'],
      'events/384': jyx2.scripts!['events/384'],
      'events/385': jyx2.scripts!['events/385'],
      'events/386': jyx2.scripts!['events/386'],
      'events/387': jyx2.scripts!['events/387'],
      'events/956': jyx2.scripts!['events/956'],
      'events/957': jyx2.scripts!['events/957'],
    };

    const store = useGameStore.getState();
    store.setActiveMod(miniMod);
    store.startNewGame(undefined, false, '73');
    await store.saveToSlot('slot_legacy_test', 'Legacy Stuck Save');

    const loadedModId = useGameStore.getState().activeMod.meta.id;
    const baseParty = useGameStore.getState().runtime!.party;

    // Load a save stuck on BOTH 侠客岛 (74:4 = lua:358) and 灵蛇岛 (73:2:2 = 1).
    useGameStore.getState().loadFromSave({
      version: '1.0.0',
      slotId: 'slot_legacy_test',
      modId: loadedModId,
      modName: miniMod.meta.name,
      label: 'Stuck Save',
      savedAt: new Date().toISOString(),
      playtimeSec: 123,
      sceneId: '73',
      sceneName: '灵蛇岛',
      playerPos: { x: 20.14, y: 0, z: 19.02, rotY: 0 },
      silver: 100,
      party: baseParty,
      allRoles: {},
      inventory: [],
      flags: {},
      openedChests: [],
      openedChestIds: [],
      triggeredOnce: [],
      hiddenEntities: [],
      eventOverrides: {
        '74:2': { interactiveEventId: 'lua:381' },
        '74:3': { interactiveEventId: 'lua:382' },
        '74:7': { interactiveEventId: 'lua:384' },
        '74:8': { interactiveEventId: 'lua:385' },
        '74:9': { interactiveEventId: 'lua:386' },
        '74:10': { interactiveEventId: 'lua:387' },
        '74:11': { interactiveEventId: 'lua:387' },
        '74:4': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' },
        '74:5': { interactiveEventId: '-1', useItemEventId: '-1', enterEventId: 'lua:358' },
        '44:0': { interactiveEventId: 'lua:96' },
        '11:94': { interactiveEventId: 'lua:110' },
      },
      eventCounters: { '73:2:2': 1 },
      eventPics: {},
      fixObjectFlags: {},
      sceneObjectStates: {},
      shopBoughtCounts: {},
      itemOwners: {},
      leaveMusicOverride: {},
      questLog: [],
    });

    const rtAfterLoad = useGameStore.getState().runtime!;
    expect(rtAfterLoad.eventCounters['73:2:2']).toBe(2);
    expect(rtAfterLoad.eventOverrides['74:4']?.enterEventId).toBe('lua:359');
    expect(rtAfterLoad.eventOverrides['74:5']?.enterEventId).toBe('lua:359');

    // Trigger 73:2 (events/108) -> switches 金花婆婆 (73:0) to lua:105
    await useGameStore.getState().triggerSceneEventById('trig_73_2_0');
    expect(useGameStore.getState().runtime!.eventOverrides['73:0']?.interactiveEventId).toBe('lua:105');

    // Move to scene 74 and trigger 74:4 (events/359) -> sets 74:12/13 to lua:363 & moves island masters
    useGameStore.getState().teleportToScene('74', true);
    await useGameStore.getState().triggerSceneEventById('trig_74_4_0');
    const rtAfter74 = useGameStore.getState().runtime!;
    expect(rtAfter74.eventOverrides['74:12']?.interactiveEventId).toBe('lua:363');
    expect(rtAfter74.eventOverrides['74:13']?.interactiveEventId).toBe('lua:363');
    expect(rtAfter74.fixObjectFlags['侠客岛岛主移动到房间']).toBe('1');
  });
});
