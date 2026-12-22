import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGameStore } from '../../store/gameStore';
import type { CoreHookInvoker } from '../extensions/coreHookTypes';
import {
  applyExpAndLevelUp,
  createRoleInstance,
  getEffectiveStats,
  learnMagicOnRole,
  limitRoleAttrs,
  restParty,
} from '../rpg/roleLogic';
import { resolveModRules, setModRulesSource } from '../rules/modRules';
import type { ModPackage, ModRules } from '../schema/modSchema';
import { GameSaveDataSchema, RoleInstanceSchema, type RoleInstance } from '../schema/saveSchema';
import { createStoryContext } from '../../sdk/story';
import type { StoryBridgeHost } from '../../sdk';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

/** Minimal hook invoker: one handler per hook, `next` = engine default. */
function invoker(handlers: Record<string, (ctx: any, next: (c: any) => any) => any>): CoreHookInvoker {
  return {
    hasHook: (name) => name in handlers,
    invokeHookSync: (name, ctx, def) => handlers[name](ctx, def as (c: any) => any),
    emitHookSync: () => {},
  };
}

function hero(overrides: Partial<RoleInstance> = {}): RoleInstance {
  return { ...createRoleInstance(TEST_MOD.characters[0]), skills: [], ...overrides };
}

function playMod(index: string, patch?: (mod: ModPackage) => void): ModPackage {
  const mod = structuredClone(TEST_MOD);
  for (const sc of mod.scenes) sc.triggers = [];
  mod.startingPartyIds = ['lin_qingyu'];
  mod.scripts = { index };
  patch?.(mod);
  return mod;
}

async function start(mod: ModPackage) {
  store().setActiveMod(mod);
  store().startNewGame();
  await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
}

describe('store-level hooks (save / leave / bag / shop / teleport)', () => {
  afterEach(() => store().exitToStore());

  it('G1: game.canSave / game.canLoad veto saves, autosaves and loads', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('game.canSave', (ctx, next) =>
            ctx.isAuto ? { allow: false, reason: 'auto-off' } : ctx.slotId === 'slot_2' ? { allow: false, reason: 'no-2' } : next(ctx));
          sdk.hook('game.canLoad', (ctx) => ({ allow: ctx.slotId !== 'slot_3', reason: 'no-load' }));
          sdk.hook('game.formatSaveSummary', (ctx) => ctx.slotId + '|' + ctx.summary + '|' + (ctx.defaultSummary === ctx.summary));
          sdk.on('game.onSave', (ctx) => sdk.state.setFlag('savedLabel', ctx.slotId + '>' + ctx.label));
        });
      `)
    );
    expect(store().checkCanSave('slot_1')).toEqual({ allow: true });
    expect(store().checkCanSave('slot_2')).toEqual({ allow: false, reason: 'no-2' });
    expect(store().checkCanSave('autosave')).toEqual({ allow: false, reason: 'auto-off' });
    expect(store().checkCanLoad('slot_3')).toEqual({ allow: false, reason: 'no-load' });

    const saved: string[] = [];
    const spy = vi.spyOn(store(), 'pushToast');
    useGameStore.setState({ pushToast: (m: string) => saved.push(m) });
    await store().saveToSlot('slot_2');
    expect(saved).toContain('no-2');
    await store().saveToSlot('slot_1').catch(() => {});
    const label = String(store().runtime!.flags.savedLabel ?? '');
    expect(label.startsWith('slot_1>slot_1|')).toBe(true);
    expect(label.endsWith('|true')).toBe(true);
    const written = { slotId: 'slot_1', modId: TEST_MOD.meta.id, label: 'x' } as any;

    const before = store().runtime!.sceneId;
    store().loadFromSave({ ...written!, slotId: 'slot_3' });
    expect(saved).toContain('no-load');
    expect(store().runtime!.sceneId).toBe(before);
    spy.mockRestore();
  });

  it('G1: jyx2Meta.saveWorldMapOnly blocks manual saves off the world map only', async () => {
    await start(
      playMod(`export default { setup() {} };`, (mod) => {
        mod.jyx2Meta = { ...(mod.jyx2Meta ?? ({} as any)), saveWorldMapOnly: true };
      })
    );
    expect(store().checkCanSave('slot_1').allow).toBe(false);
    expect(store().checkCanSave('autosave').allow).toBe(true);
    useGameStore.setState((s) => ({ runtime: { ...s.runtime!, sceneId: 'world_map' } }));
    expect(store().checkCanSave('slot_1').allow).toBe(true);
  });

  it('G2: rpg.canLeaveParty hides, vetoes or hands the leave flow to a MOD API', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('myLeave', (id) => sdk.state.setFlag('left', String(id)));
          sdk.hook('rpg.canLeaveParty', (ctx, next) => {
            const mode = sdk.state.getFlag('mode');
            if (mode === 'hide') return { allow: false, hidden: true };
            if (mode === 'veto') return { allow: false, reason: 'stay' };
            if (mode === 'api') return { allow: true, runApi: 'myLeave' };
            return next(ctx);
          });
        });
      `)
    );
    expect(store().runtime!.party).toHaveLength(2);
    expect(store().getLeavePartyGate(0)).toMatchObject({ allow: false });
    expect(store().getLeavePartyGate(1)).toEqual({ allow: true });
    const setMode = (m: string) =>
      useGameStore.setState((s) => ({ runtime: { ...s.runtime!, flags: { ...s.runtime!.flags, mode: m } } }));
    setMode('hide');
    expect(store().getLeavePartyGate(1)).toEqual({ allow: false, hidden: true });
    setMode('veto');
    await store().leavePartyMember(1);
    expect(store().runtime!.party).toHaveLength(2);
    setMode('api');
    await store().leavePartyMember(1);
    expect(store().runtime!.flags.left).toBe('lin_qingyu');
    expect(store().runtime!.party).toHaveLength(2); // the MOD decides whether to remove
    setMode('');
    await store().leavePartyMember(1);
    expect(store().runtime!.party).toHaveLength(1);
  });

  it('G5: usableFromBag items run rpg.onUseItemNoTarget without picking a role', async () => {
    const itemId = TEST_MOD.items.find((i) => i.type === 'quest')!.id;
    await start(
      playMod(
        `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('afterUse', (id) => sdk.state.setFlag('after', String(id)));
          sdk.hook('rpg.onUseItemNoTarget', (ctx) => ({
            ok: true, consumed: true, message: 'used ' + ctx.item.id + ' x' + ctx.count, afterScript: 'api:afterUse',
          }));
        });
      `,
        (mod) => {
          mod.items = mod.items.map((i) => (i.id === itemId ? { ...i, usableFromBag: true } : i));
          mod.startingItems = [{ itemId, count: 2 }];
        }
      )
    );
    const toasts: string[] = [];
    useGameStore.setState({ pushToast: (m: string) => toasts.push(m) });
    store().useItemFromBag(itemId);
    expect(toasts).toContain(`used ${itemId} x2`);
    expect(store().runtime!.inventory.find((e) => e.itemId === itemId)?.count).toBe(1);
    await vi.waitFor(() => expect(store().runtime!.flags.after).toBe(itemId));
  });

  it('G5: without a hook the item useScript runs, or the use is refused', async () => {
    const itemId = TEST_MOD.items.find((i) => i.type === 'quest')!.id;
    await start(
      playMod(`export default { setup(sdk) { sdk.api.register('scr', (id) => sdk.state.setFlag('scr', String(id))); } };`, (mod) => {
        mod.items = mod.items.map((i) => (i.id === itemId ? { ...i, usableFromBag: true, useScript: 'api:scr' } : i));
        mod.startingItems = [{ itemId, count: 1 }];
      })
    );
    store().useItemFromBag(itemId);
    await vi.waitFor(() => expect(store().runtime!.flags.scr).toBe(itemId));
    expect(store().runtime!.inventory.find((e) => e.itemId === itemId)?.count).toBe(1);
  });

  it('G6/G7/G20: sdk.ui.openBag / openShop (virtual id) / copyText and bag hooks', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('bag', () => sdk.ui.openBag({ tab: 'quest', subTab: 'a' }));
          sdk.api.register('shop', async () => { await sdk.ui.openShop('virtual_1'); sdk.state.setFlag('shopClosed', '1'); });
          sdk.hook('ui.getShopConfig', (ctx) => ctx.shopId === 'virtual_1'
            ? { title: 'V', items: [{ itemId: '${TEST_MOD.items[0].id}', price: 3, stock: 1 }] } : undefined);
          sdk.hook('ui.getBagTabs', (ctx) => ({ subTabs: [{ id: 'a', label: 'A' }], activeSubTab: 'a' }));
          sdk.hook('ui.filterBagItem', (ctx) => ctx.subTab === 'a' ? ctx.item.type === 'quest' : ctx.defaultVisible);
        });
      `)
    );
    await store().invokeCustomLuaApi('bag', []);
    expect(store().bagRequest).toMatchObject({ tab: 'quest', subTab: 'a' });

    void store().invokeCustomLuaApi('shop', []);
    await vi.waitFor(() => expect(store().activeShopId).toBe('virtual_1'));
    const silver = store().runtime!.silver;
    store().buyShopItem('virtual_1', TEST_MOD.items[0].id, 5, { price: 3, stock: 1 });
    expect(store().runtime!.silver).toBe(silver - 3); // stock 1 caps the purchase
    store().closeShop();
    await vi.waitFor(() => expect(store().runtime!.flags.shopClosed).toBe('1'));

    const rt = store().modExtensionRuntime!;
    const item = TEST_MOD.items[0];
    expect(rt.invokeHookSync('ui.filterBagItem', { item, count: 1, tab: 'all', subTab: 'a', defaultVisible: true }, (c) => c.defaultVisible)).toBe(
      item.type === 'quest'
    );
    // Unknown shop ids without a config hook are refused instead of opening an empty sheet.
    useGameStore.setState({ modExtensionRuntime: null });
    await store().openShopById('nowhere');
    expect(store().activeShopId).toBeNull();
  });

  it('G17: sdk.state.teleport reports its source and honours spawn / pos', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('game.onBeforeTeleport', (ctx, next) => {
            sdk.state.setFlag('tp', ctx.source + ':' + String(ctx.isDebug));
            return next(ctx);
          });
          sdk.api.register('go', (mode) =>
            mode === 'pos'
              ? sdk.state.teleport('bamboo_path', { pos: { x: 7, z: 9 } })
              : sdk.state.teleport('qingyun_village', { spawn: 'portal_world_to_village' }));
        });
      `, (mod) => {
        const world = mod.scenes.find((s) => s.id === 'world_map')!;
        world.portals = [
          ...world.portals,
          {
            id: 'portal_world_to_village', label: 'gate', position: { x: 0, y: 0, z: 0 }, radius: 2,
            targetSceneId: 'qingyun_village', targetSpawn: { x: 11, y: 1, z: 12, rotY: 0.5 },
          },
        ];
      })
    );
    await store().invokeCustomLuaApi('go', ['pos']);
    expect(store().runtime!.sceneId).toBe('bamboo_path');
    expect(store().runtime!.playerPos).toMatchObject({ x: 7, z: 9 });
    expect(store().runtime!.flags.tp).toBe('mod:false');

    await store().invokeCustomLuaApi('go', ['spawn']);
    expect(store().runtime!.sceneId).toBe('qingyun_village');
    expect(store().runtime!.playerPos).toEqual({ x: 11, y: 1, z: 12, rotY: 0.5 });

    await store().runDebugCommand('tp bamboo_path');
    expect(store().runtime!.flags.tp).toBe('debug:true');

    // A teleport inside the current scene asks the view to warp the player (playerWarp).
    const seq = store().playerWarp?.seq ?? 0;
    await store().invokeCustomLuaApi('go', ['pos']);
    expect(store().playerWarp).toEqual({
      seq: seq + 1,
      sceneId: 'bamboo_path',
      pos: expect.objectContaining({ x: 7, z: 9 }),
    });

    // Returning to title clears runtime, playerWarp, and sceneWeather so nothing leaks into the next run.
    store().exitToTitle();
    expect(store().runtime).toBeNull();
    expect(store().playerWarp).toBeNull();
    expect(store().sceneWeather).toBeNull();
  });

  it('exposes sdk.game.getLaunchInfo() for editor, local and workshop origins (Row 142)', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('info', () => sdk.game.getLaunchInfo());
        });
      `)
    );
    store().setActiveModOrigin({ sourceKind: 'local-dir', sourceId: 'dir1', writable: true });
    expect(await store().invokeCustomLuaApi('info', [])).toEqual({
      fromEditor: false,
      sourceKind: 'local-dir',
      isLocal: true,
    });
    store().setActiveModOrigin({ sourceKind: 'steam-workshop', sourceId: 'ws1', writable: false });
    expect(await store().invokeCustomLuaApi('info', [])).toEqual({
      fromEditor: false,
      sourceKind: 'steam-workshop',
      isLocal: false,
    });
    useGameStore.setState({ returnToEditorAfterTest: true });
    expect(await store().invokeCustomLuaApi('info', [])).toEqual({
      fromEditor: true,
      sourceKind: 'steam-workshop',
      isLocal: true,
    });
  });

  it('G13: story learnMagic2 / setOneMagic go through rpg.onLearnMagic and rules caps', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('rpg.onLearnMagic', (ctx, next) => {
            sdk.state.setFlag('learn', ctx.source + ':' + ctx.skillId);
            return ctx.skillId === 'iron_palm' ? { ok: false, reason: 'no' } : next(ctx);
          });
        });
      `, (mod) => {
        mod.rules = { maxSkillLevel: 13 };
      })
    );
    const host = store()._createLuaBridgeHost();
    // Party ids in the fixture are strings; the bridge stringifies role ids.
    const pid = TEST_MOD.protagonistId;
    host.setOneMagic(pid as unknown as number, 0, 'basic_fist' as unknown as number, 40);
    expect(store().runtime!.flags.learn).toBe('setOneMagic:basic_fist');
    expect(store().runtime!.party[0].skills[0]).toEqual({ skillId: 'basic_fist', level: 13, exp: 0 });
    host.setOneMagic(pid as unknown as number, 99, 'iron_palm' as unknown as number, 40);
    expect(store().runtime!.party[0].skills).toHaveLength(2);
    host.addAttr(pid as unknown as number, 'Attack', 500, '攻击');
    expect(store().runtime!.party[0].attack).toBe(100);
    host.addAttr(pid as unknown as number, 'Attack', -500, '攻击');
    expect(store().runtime!.party[0].attack).toBe(1);
    host.learnMagic2(pid as unknown as number, 'iron_palm' as unknown as number, 0);
    expect(store().runtime!.flags.learn).toBe('story:iron_palm');
    expect(store().runtime!.party[0].skills.some((s) => s.skillId === 'iron_palm')).toBe(false);
  });

  it('exposes sdk.game.getSaveSlotIds() scoped to the active MOD', async () => {
    await start(
      playMod(`
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('slots', () => sdk.game.getSaveSlotIds());
        });
      `)
    );
    const activeId = store().activeMod.meta.id;
    useGameStore.setState({
      saves: [
        { slotId: 'slot_1', modId: activeId } as any,
        { slotId: 'autosave', modId: activeId } as any,
        { slotId: 'slot_2', modId: 'some-other-mod' } as any,
      ],
    });
    expect(await store().invokeCustomLuaApi('slots', [])).toEqual(['slot_1', 'autosave']);
  });
});

// Unit tests below swap the rules source; keep them after the store tests (which use the store's).
describe('G13 rpg.onLearnMagic + maxSkillLevel', () => {
  afterEach(() => setModRulesSource(() => undefined));

  it('learns, levels up to rules.maxSkillLevel and reports classic codes', () => {
    setModRulesSource(() => ({ maxSkillLevel: 12, maxSkillCount: 2 }));
    let r = hero();
    const first = learnMagicOnRole(r, 'basic_fist', { source: 'story' });
    expect(first).toMatchObject({ ok: true, code: 0 });
    expect(r.skills).toEqual([]); // never mutates
    r = first.role;
    r = { ...r, skills: [{ skillId: 'basic_fist', level: 11, exp: 0 }] };
    r = learnMagicOnRole(r, 'basic_fist', { source: 'story' }).role;
    expect(r.skills[0].level).toBe(12);
    expect(learnMagicOnRole(r, 'basic_fist', { source: 'story' }).code).toBe(-2);
    r = learnMagicOnRole(r, 'iron_palm', { source: 'story' }).role;
    expect(learnMagicOnRole(r, 'qingyun_sword', { source: 'story' }).code).toBe(-3);
    expect(learnMagicOnRole(r, 'nope', { source: 'story' }, () => false).code).toBe(-4);
    // setOneMagic: exact level, clamped to the rules cap.
    const set = learnMagicOnRole(hero(), 'iron_palm', { source: 'setOneMagic', slotIndex: 0, setLevel: 50 });
    expect(set.role.skills).toEqual([{ skillId: 'iron_palm', level: 12, exp: 0 }]);
  });

  it('lets a hook veto or rewrite learning and passes source / levels', () => {
    const seen: any[] = [];
    const hooks = invoker({
      'rpg.onLearnMagic': (ctx, next) => {
        seen.push({ source: ctx.source, currentLevel: ctx.currentLevel, maxLevel: ctx.maxLevel, maxSkills: ctx.maxSkills });
        if (ctx.skillId === 'iron_palm') return { ok: false, code: -3, reason: 'no' };
        const out = next(ctx);
        return { ...out, log: 'custom' };
      },
    });
    const vetoed = learnMagicOnRole(hero(), 'iron_palm', { source: 'story', hooks });
    expect(vetoed).toMatchObject({ ok: false, code: -3, reason: 'no' });
    expect(vetoed.role.skills).toEqual([]);
    const ok = learnMagicOnRole(hero(), 'basic_fist', { source: 'story', hooks });
    expect(ok).toMatchObject({ ok: true, log: 'custom' });
    expect(ok.role.skills[0].skillId).toBe('basic_fist');
    expect(seen[0]).toEqual({ source: 'story', currentLevel: 0, maxLevel: 10, maxSkills: 10 });
  });

  it('runs the hook for cultivation manuals and stops studying on a veto', () => {
    const manual = TEST_MOD.items.find((i) => i.type === 'manual' && i.teachesSkillId)!;
    const calls: string[] = [];
    const hooks = invoker({
      'rpg.onLearnMagic': (ctx) => {
        calls.push(`${ctx.source}:${ctx.skillId}:${ctx.itemId}`);
        return { ok: false, reason: 'blocked' };
      },
    });
    const role = hero({ xiulianItemId: manual.id, iq: 100 });
    const out = applyExpAndLevelUp(role, 999999, TEST_MOD, [], hooks);
    expect(calls[0]).toBe(`manual:${manual.teachesSkillId}:${manual.id}`);
    expect(out.role.skills.some((s) => s.skillId === manual.teachesSkillId)).toBe(false);
    expect(out.role.xiulianItemId).toBeUndefined();
    expect(out.logs).toContain('blocked');
  });
});

describe('G14 rule-driven attribute ranges', () => {
  afterEach(() => setModRulesSource(() => undefined));

  it('clamps to attrMins / attrCaps (negative pinde, large poison) and skill level to maxSkillLevel', () => {
    const rules: ModRules = { maxSkillLevel: 3, attrCaps: { poison: 99999 }, attrMins: { pinde: -100, attack: -5 } };
    setModRulesSource(() => rules);
    const out = limitRoleAttrs(
      hero({ pinde: -500, poison: 50000, attack: -9, skills: [{ skillId: 'basic_fist', level: 9, exp: 0 }] })
    );
    expect(out.pinde).toBe(-100);
    expect(out.poison).toBe(50000);
    expect(out.attack).toBe(1); // only pinde may go below the classic floor
    expect(out.skills[0].level).toBe(3);
    expect(resolveModRules(rules).attrMins.pinde).toBe(-100);
  });

  it('accepts negative pinde and large values in role / save schemas', () => {
    const role = { ...hero(), pinde: -40, poison: 99999, attack: 50000 };
    expect(RoleInstanceSchema.safeParse(role).success).toBe(true);
    expect(RoleInstanceSchema.safeParse({ ...role, maxHp: 0 }).success).toBe(false);
    expect(
      GameSaveDataSchema.safeParse({
        slotId: 's', modId: 'm', savedAt: 'x', sceneId: 'a', playerPos: { x: 0, y: 0, z: 0 }, party: [role],
      }).success
    ).toBe(true);
  });
});

describe('JYX2 rest semantics', () => {
  it('does not partially recover blocked roles and clears hurt/poison on recovery', () => {
    const blocked = hero({ hp: 12, mp: 3, tili: 7, hurt: 33, poison: 0 });
    expect(restParty([blocked], TEST_MOD, 'rest')[0]).toEqual(blocked);

    const recovered = hero({ hp: 12, mp: 3, tili: 7, hurt: 10, poison: 0 });
    const effective = getEffectiveStats(recovered, new Map(TEST_MOD.items.map((item) => [item.id, item])));
    expect(restParty([recovered], TEST_MOD, 'rest')[0]).toMatchObject({
      hp: effective.maxHp,
      mp: effective.maxMp,
      tili: 100,
      hurt: 0,
      poison: 0,
    });
  });
});

describe('G7 StoryContext.openShop', () => {
  it('forwards the shop id to the host', async () => {
    const opened: string[] = [];
    const host = { openShop: async (id: string) => void opened.push(id) } as unknown as StoryBridgeHost;
    const ctx = createStoryContext(host);
    await ctx.openShop(42);
    expect(opened).toEqual(['42']);
  });
});
