import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProjectOnDisk, writeProjectToDisk } from '../../../scripts/localWorkspaceServer';
import { createLocalModProject } from '../../platform/localWorkspace';
import { isModScriptsTrusted, useGameStore } from '../../store/gameStore';
import { AiModOperationSchema } from '../mod/aiModPatch';
import { serializeModToProjectFiles } from '../mod/modProjectFormat';
import {
  applyExpAndLevelUp,
  canUseItem,
  createRoleInstance,
} from '../presets/classicWuxia/roleLogic';
import type { ItemDef, ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

const store = () => useGameStore.getState();

function makeManual(overrides: Partial<ItemDef>): ItemDef {
  return {
    ...TEST_MOD.items[2],
    id: 'test_manual',
    name: '测试秘籍',
    type: 'manual',
    needCastration: true,
    needMpType: 'harmony',
    teachesSkillId: 'xuanming_palm',
    onlySuitableRoleId: undefined,
    requiredStat: undefined,
    conditions: undefined,
    ...overrides,
  };
}

function startGame(mod: ModPackage): void {
  store().setActiveMod(mod);
  store().startNewGame();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  store().exitToStore();
});

describe('creating local projects', () => {
  let root = '';
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'jyx3-create-'));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('refuses a directory with content, accepts an empty or git-only one', () => {
    const files = serializeModToProjectFiles(structuredClone(TEST_MOD));
    const repo = path.join(root, 'repo');
    fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'scripts', 'build.ts'), 'mine');
    fs.writeFileSync(path.join(repo, 'AGENTS.md'), 'mine');
    expect(() => createProjectOnDisk(repo, files)).toThrow(/PROJECT_DIR_NOT_EMPTY/);
    expect(fs.readFileSync(path.join(repo, 'scripts', 'build.ts'), 'utf-8')).toBe('mine');
    expect(fs.readFileSync(path.join(repo, 'AGENTS.md'), 'utf-8')).toBe('mine');

    const gitOnly = path.join(root, 'git-only');
    fs.mkdirSync(path.join(gitOnly, '.git'), { recursive: true });
    createProjectOnDisk(gitOnly, files);
    expect(fs.existsSync(path.join(gitOnly, 'mod.manifest.json'))).toBe(true);
  });

  it('saves a second project with the same id into a numbered folder', async () => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const reply = (status: number, json: unknown) => ({
        ok: status < 400,
        status,
        json: async () => json,
      });
      if (!url.endsWith('/create-project')) {
        return reply(200, { available: true, defaultWorkspaceDir: root });
      }
      const body = JSON.parse(String(init?.body)) as {
        folderName: string;
        files: Record<string, string>;
      };
      try {
        return reply(200, {
          ok: true,
          ...createProjectOnDisk(path.join(root, body.folderName), body.files),
        });
      } catch (err) {
        return reply(500, { ok: false, error: (err as Error).message });
      }
    });
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });
    const create = (onConflict?: 'rename') =>
      createLocalModProject(structuredClone(TEST_MOD), {
        target: 'workspace-disk',
        parentDir: root,
        folderName: 'same',
        onConflict,
      });

    expect(await create('rename')).toMatchObject({ ok: true });
    expect(await create('rename')).toMatchObject({
      ok: true,
      binding: { projectPath: path.join(root, 'same_2') },
    });
    const refused = await create();
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain('已有内容');
  });

  it('keeps scenes whose ids differ only by case, and survives a case-only rename', () => {
    const mod = structuredClone(TEST_MOD);
    mod.scenes = [
      { ...mod.scenes[0], id: 'Inn' },
      { ...mod.scenes[0], id: 'inn' },
    ];
    const sceneFiles = Object.keys(serializeModToProjectFiles(mod)).filter((k) =>
      k.startsWith('scenes/')
    );
    expect(new Set(sceneFiles.map((k) => k.toLowerCase())).size).toBe(2);

    const dir = path.join(root, 'rename');
    writeProjectToDisk(dir, { 'scenes/Inn.scene.json': 'old' });
    writeProjectToDisk(dir, { 'scenes/inn.scene.json': 'new' });
    expect(fs.readFileSync(path.join(dir, 'scenes', 'inn.scene.json'), 'utf-8')).toBe('new');
    expect(fs.readdirSync(path.join(dir, 'scenes'))).toHaveLength(1);
  });
});

describe('script trust', () => {
  it('ignores a built-in id claimed by an external MOD', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: () => null });
    const mod = structuredClone(TEST_MOD);
    mod.meta.id = 'jyx2-remake';
    mod.scripts = { main: 'export default () => {}' };
    expect(isModScriptsTrusted(mod, { sourceKind: 'remote' })).toBe(false);
    expect(isModScriptsTrusted(mod, null)).toBe(false);
    expect(isModScriptsTrusted(mod, { sourceKind: 'builtin' })).toBe(true);
    expect(isModScriptsTrusted(mod, { sourceKind: 'local' })).toBe(true);
  });
});

describe('story sessions', () => {
  it('stops a waiting script from touching the next game', async () => {
    const mod = structuredClone(TEST_MOD);
    startGame(mod);
    const host = store()._createLuaBridgeHost();
    const waiting = (async () => {
      await host.waitSeconds(0.05);
      host.setFlagInt('leaked', 1);
    })();
    store().startNewGame();
    useGameStore.setState({ isEventRunning: true });
    await expect(waiting).rejects.toThrow('会话已结束');
    expect(() => host.addItem(1, 5, false)).toThrow('会话已结束');
    expect(store().runtime?.flags.leaked).toBeUndefined();
    expect(store().isEventRunning).toBe(true);
    // The new session's own host keeps working.
    store()._createLuaBridgeHost().setFlagInt('fresh', 1);
    expect(store().runtime?.flags.fresh).toBe(1);
  });

  it('unwinds runEventById quietly without resetting the next session', async () => {
    const mod = structuredClone(TEST_MOD);
    mod.events.push({
      id: 'shop_then_flag',
      name: '测试',
      nodes: [
        { id: 'a', type: 'openShop', position: { x: 0, y: 0 }, data: { shopId: 's' }, outputs: { next: 'b' } },
        { id: 'b', type: 'setFlag', position: { x: 0, y: 0 }, data: { key: 'leaked', value: true }, outputs: {} },
      ],
    } as unknown as ModPackage['events'][number]);
    startGame(mod);
    const running = store().runEventById('shop_then_flag');
    await vi.waitFor(() => expect(store().shopResolve).not.toBeNull());
    const closeOldShop = store().shopResolve!;
    store().startNewGame();
    useGameStore.setState({ isEventRunning: true });
    closeOldShop();
    await running;
    expect(store().runtime?.flags.leaked).toBeUndefined();
    expect(store().isEventRunning).toBe(true);
  });
});

describe('castration manuals', () => {
  it('asks only when every other requirement is met', () => {
    const role = { ...createRoleInstance(TEST_MOD.characters[0]), sex: 'male' as const, skills: [] };
    expect(canUseItem(role, makeManual({}))).toEqual({ ok: true, needsCastration: true });
    const blocked = canUseItem(role, makeManual({ requiredStat: { stat: 'attack', min: 9999 } }));
    expect(blocked.ok).toBe(false);
    expect(blocked.needsCastration).toBeUndefined();
  });

  it('still asks after an ownership transfer, and changes nothing if the item is refused', () => {
    const mod = structuredClone(TEST_MOD);
    mod.items.push(makeManual({}));
    mod.characters[0].sex = 'male';
    mod.characters[0].skills = [];
    mod.startingPartyIds = [mod.protagonistId, mod.characters[1].id];
    startGame(mod);
    const rt = store().runtime!;
    useGameStore.setState({
      runtime: { ...rt, itemOwners: { test_manual: mod.characters[1].id } },
    });

    store().useOrEquipInventoryItem('test_manual', 0);
    expect(store().pendingOwnerTransfer).not.toBeNull();
    store().confirmOwnerTransfer();
    expect(store().pendingCastration).toEqual({ itemId: 'test_manual', roleIndex: 0 });
    expect(store().runtime!.party[0].xiulianItemId).toBeUndefined();

    const strict = structuredClone(store().activeMod);
    strict.items.find((i) => i.id === 'test_manual')!.requiredStat = { stat: 'attack', min: 9999 };
    useGameStore.setState({ activeMod: strict });
    store().confirmCastrateAndUse();
    expect(store().runtime!.party[0].sex).toBe('male');
    expect(store().screenRedFlash).toBe(false);
  });
});

describe('party, crafting and battle turns', () => {
  it('restores a teammate with the progress they left with', async () => {
    const mod = structuredClone(TEST_MOD);
    const mate = mod.characters[1].id;
    mod.startingPartyIds = [mod.protagonistId, mate];
    const node = (id: string, type: string) => ({
      id,
      name: id,
      nodes: [{ id: 'n', type, position: { x: 0, y: 0 }, data: { characterId: mate }, outputs: {} }],
    });
    mod.events.push(
      ...([node('ev_leave', 'leaveTeam'), node('ev_join', 'joinTeam')] as unknown as ModPackage['events'])
    );
    startGame(mod);
    const rt = store().runtime!;
    useGameStore.setState({
      runtime: {
        ...rt,
        party: rt.party.map((p) => (p.characterId === mate ? { ...p, level: 17, exp: 5 } : p)),
      },
    });
    await store().runEventById('ev_leave');
    expect(store().runtime!.party.some((p) => p.characterId === mate)).toBe(false);
    await store().runEventById('ev_join');
    expect(store().runtime!.party.find((p) => p.characterId === mate)).toMatchObject({
      level: 17,
      exp: 5,
    });
  });

  it('does not craft without enough material', () => {
    const mod = structuredClone(TEST_MOD);
    mod.items.push(
      makeManual({
        needCastration: false,
        needMaterialId: 'ore',
        expForMakeItem: 1,
        makeItems: [{ itemId: mod.items[0].id, count: 3 }],
      })
    );
    const role = {
      ...createRoleInstance(mod.characters[0]),
      xiulianItemId: 'test_manual',
      expForMakeItem: 999_999,
    };
    const craftWith = (count: number) =>
      applyExpAndLevelUp(role, 1, mod, [{ itemId: 'ore', count }]).craftedItems;
    expect(craftWith(2)).toHaveLength(0);
    expect(craftWith(3)).toMatchObject([{ costItemId: 'ore', costCount: 3 }]);
  });

  it('passes the turn on when a hook kills the active unit at turn start', async () => {
    const mod = structuredClone(TEST_MOD);
    mod.startingPartyIds = [mod.protagonistId, mod.characters[1].id];
    mod.scripts = {
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          let killed = false;
          sdk.hook('battle.onTurnStart', (ctx, next) => {
            const res = next(ctx);
            if (!killed) {
              killed = true;
              for (const u of res.state.units) {
                if (u.unitId === ctx.unit.unitId) { u.alive = false; u.role.hp = 0; }
              }
            }
            return res;
          });
        });`,
    };
    // Two units per side, so the battle goes on whoever dies first.
    const battle = mod.battles[0];
    battle.enemies = [battle.enemies[0], { ...battle.enemies[0] }];
    battle.autoTeamMates = [];
    startGame(mod);
    await vi.waitFor(() => expect(store().modExtensionRuntime).not.toBeNull());
    void store().runDebugCommand(`battle ${battle.id}`);
    await vi.waitFor(() => expect(store().battle).not.toBeNull());
    const firstTurn = store().battle!.turnSeq ?? 1;
    await vi.waitFor(() => expect(store().battle!.turnSeq ?? 1).toBeGreaterThan(firstTurn), {
      timeout: 3000,
    });
    expect(store().battle!.units.filter((u) => !u.alive)).toHaveLength(1);
  });
});

describe('dependency upgrades', () => {
  it('does not fill schema defaults into a partial AI meta patch', () => {
    expect(AiModOperationSchema.parse({ op: 'updateMeta', meta: { name: '新名字' } })).toEqual({
      op: 'updateMeta',
      meta: { name: '新名字' },
    });
  });

  it('makes monaco use the patched dompurify instead of its vulnerable bundled copy', () => {
    const sanitizer = fs.readFileSync(
      path.resolve('node_modules/monaco-editor/esm/vs/base/browser/domSanitize.js'),
      'utf-8'
    );
    expect(sanitizer).toContain("from 'dompurify'");
    expect(sanitizer).not.toContain('./dompurify/dompurify.js');
  });
});

describe('item holders follow equipment slots', () => {
  it('clears the holder when an item is unequipped or replaced', () => {
    const mod = structuredClone(TEST_MOD);
    for (const it of mod.items) {
      if (it.type === 'weapon') {
        it.requiredStat = undefined;
        it.conditions = undefined;
        it.onlySuitableRoleId = undefined;
      }
    }
    startGame(mod);
    const rt = store().runtime!;
    useGameStore.setState({
      runtime: {
        ...rt,
        party: rt.party.map((m, i) => (i === 0 ? { ...m, weaponId: undefined } : m)),
        itemOwners: {},
        inventory: [
          { itemId: 'qingfeng_sword', count: 1 },
          { itemId: 'cangjian_blade', count: 1 },
        ],
      },
    });
    const hero = store().runtime!.party[0].characterId;

    store().useOrEquipInventoryItem('qingfeng_sword', 0);
    expect(store().runtime!.party[0].weaponId).toBe('qingfeng_sword');
    expect(store().runtime!.itemOwners.qingfeng_sword).toBe(hero);

    store().useOrEquipInventoryItem('cangjian_blade', 0);
    expect(store().runtime!.party[0].weaponId).toBe('cangjian_blade');
    expect(store().runtime!.itemOwners.cangjian_blade).toBe(hero);
    expect(store().runtime!.itemOwners.qingfeng_sword).toBeUndefined();

    store().useOrEquipInventoryItem('cangjian_blade', 0);
    expect(store().runtime!.party[0].weaponId).toBeUndefined();
    expect(store().runtime!.itemOwners.cangjian_blade).toBeUndefined();
  });
});

describe('self treatment out of battle', () => {
  it('keeps the cure when a member detoxes or heals themself', () => {
    startGame(structuredClone(TEST_MOD));
    const rt = store().runtime!;
    useGameStore.setState({
      runtime: {
        ...rt,
        party: rt.party.map((m, i) =>
          i === 0 ? { ...m, poison: 60, dePoison: 80, heal: 80, tili: 100, hp: 10 } : m
        ),
      },
    });

    store().depoisonPartyMemberOutOfBattle(0, 0);
    expect(store().runtime!.party[0].poison).toBe(0);
    expect(store().runtime!.party[0].tili).toBe(98);

    store().healPartyMemberOutOfBattle(0, 0);
    expect(store().runtime!.party[0].hp).toBeGreaterThan(10);
    expect(store().runtime!.party[0].tili).toBeLessThan(98);
  });
});

describe('battle detox', () => {
  it('cures the caster and an adjacent ally', async () => {
    const { createBattleState, executeDepoisonAction } = await import('../presets/classicWuxia/battleEngine');
    const mod = structuredClone(TEST_MOD);
    const hero = mod.characters.find((c) => c.id === mod.protagonistId)!;
    const base = mod.battles[0];
    const state = createBattleState(
      { ...base, teamMates: [] },
      [createRoleInstance(hero), createRoleInstance(mod.characters.find((c) => c.id !== hero.id)!)],
      mod
    );
    const players = state.units.filter((u) => u.team === 'player');
    const caster = state.units.find((u) => u.unitId === state.turnOrder[state.activeUnitIndex]) ?? players[0];
    state.turnOrder = [caster.unitId, ...state.turnOrder.filter((id) => id !== caster.unitId)];
    state.activeUnitIndex = 0;
    const ally = players.find((u) => u.unitId !== caster.unitId)!;
    Object.assign(caster.role, { poison: 60, dePoison: 80, tili: 100 });
    ally.col = caster.col + 1;
    ally.row = caster.row;
    ally.role.poison = 50;

    const self = executeDepoisonAction(state, caster.unitId, { col: caster.col, row: caster.row }, () => 0.5);
    expect(self.ok).toBe(true);
    expect(self.state.units.find((u) => u.unitId === caster.unitId)!.role.poison).toBeLessThan(60);

    const other = executeDepoisonAction(state, caster.unitId, { col: ally.col, row: ally.row }, () => 0.5);
    expect(other.ok).toBe(true);
    expect(other.state.units.find((u) => u.unitId === ally.unitId)!.role.poison).toBeLessThan(50);
  });
});

describe('leaving the party', () => {
  it('takes off what the member wears and frees it for others', async () => {
    startGame(structuredClone(TEST_MOD));
    const rt = store().runtime!;
    const extra = createRoleInstance(TEST_MOD.characters.find((c) => c.id !== TEST_MOD.protagonistId)!);
    useGameStore.setState({
      runtime: {
        ...rt,
        party: [...rt.party, { ...extra, weaponId: 'cangjian_blade' }],
        itemOwners: { cangjian_blade: extra.characterId },
      },
    });
    await store().leavePartyMember(1);
    const after = store().runtime!;
    expect(after.party.some((p) => p.characterId === extra.characterId)).toBe(false);
    expect(after.itemOwners.cangjian_blade).toBeUndefined();
    expect(after.allRoles[extra.characterId].weaponId).toBeUndefined();
  });
});
