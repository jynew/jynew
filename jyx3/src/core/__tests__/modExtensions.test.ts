import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { typecheckModScriptsStrict } from '../../../scripts/tsProgramValidator';
import { createBlankMod } from '../../data/blankMod';
import { applyRoguelikeTsScripts } from '../../data/roguelikeTsScripts';
import type { StoryBridgeHost } from '../../sdk';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  createBattleState,
  executeRest,
  executeSkill,
  getActiveUnit,
  getAffectedCells,
  getMovePoints,
  getUsableBattleSkills,
} from '../battle/battleEngine';
import type { CustomPanelSpec, CustomPanelTab, CustomPanelWidget } from '../extensions/coreHookTypes';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { validateMod } from '../mod/validateMod';
import {
  applyExpAndLevelUp,
  canUseItem,
  createRoleInstance,
  expNeededForLevel,
  getEffectiveStats,
  limitRoleAttrs,
  restParty,
  rollProtagonistStats,
  useItemOnRole,
} from '../rpg/roleLogic';
import {
  extractModCustomApisStaticTs,
  parseEventTriggerRef,
  TsModRuntime,
  validateModTsWorkspace,
} from '../runtime';
import type { ModPackage } from '../schema/modSchema';

function buildTestMod(scripts: Record<string, string>, entryScript?: string): ModPackage {
  const mod = createBlankMod();
  mod.scripts = { ...scripts };
  mod.entryScript = entryScript;
  mod.skills.push(
    {
      ...mod.skills[0],
      id: 'sk_aoe',
      name: '横扫千军',
      coverType: 'CROSS',
      castRange: 4,
      coverSize: 2,
      basePower: 80,
      mpCost: 0,
      tiliCost: 2,
    },
    {
      ...mod.skills[0],
      id: 'sk_passive',
      name: '易筋内功',
      damageType: 10,
      castRange: 1,
      basePower: 0,
    },
    {
      ...mod.skills[0],
      id: 'sk_swap',
      name: '化功大法',
      castRange: 5,
      basePower: 120,
      mpCost: 0,
      tiliCost: 2,
    }
  );
  mod.items.push(
    {
      ...mod.items[0],
      id: 'item_script_99',
      name: '扎营令',
      type: 'consumable',
      consumable: false,
      hpRestore: 0,
    },
    {
      ...mod.items[0],
      id: 'armor_2246',
      name: '踏雪无痕靴',
      type: 'armor',
      consumable: false,
      defence: 15,
    }
  );
  return mod;
}

function createStubBridgeHost(log: string[]): StoryBridgeHost {
  const flags = new Map<string, string>();
  return {
    currentSceneId: 'scene_start',
    currentEventIndex: 0,
    talk: async (roleId, content) => {
      log.push(`talk:${roleId}:${content}`);
    },
    askYesNo: async () => true,
    showSelectPanel: async () => 0,
    showMessage: async (msg) => {
      log.push(`msg:${msg}`);
    },
    showToast: (msg) => {
      log.push(`toast:${msg}`);
    },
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
    waitSeconds: async () => {},
    addItem: (id, cnt, hint) => {
      log.push(`addItem:${id}:${cnt}:${hint}`);
    },
    haveItem: () => false,
    useItemMatch: () => false,
    join: (id) => {
      log.push(`join:${id}`);
    },
    leave: (id) => {
      log.push(`leave:${id}`);
    },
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
    getMoneyCount: () => 500,
    judgeMoney: () => true,
    addEthics: (d) => {
      log.push(`ethics:${d}`);
    },
    addRepute: () => {},
    judgeEthics: () => true,
    judgeAttack: () => true,
    judgeIQ: () => true,
    judgeHeal: () => true,
    judgeQuanzhang: () => true,
    judgeYujian: () => true,
    judgeQimen: () => true,
    judgeDefence: () => true,
    judgeSexual: () => true,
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
    setFlag: (k, v) => {
      flags.set(k, v);
    },
    getFlag: (k) => flags.get(k) ?? '',
    setFlagInt: (k, v) => {
      flags.set(k, String(v));
    },
    getFlagInt: (k) => Number.parseInt(flags.get(k) ?? '0', 10) || 0,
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
  };
}

describe('JYX3 Pure TypeScript MOD Runtime, Core Extensions & Custom UI Panels', () => {
  it('chains hooks by priority, supports unhook, hot-reload, and isolates errors with fallback', async () => {
    const mod = buildTestMod({
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('rpg.getMovePoints', (ctx, next) => next(ctx) + 2, { id: 'low', priority: 10 });
          sdk.hook('rpg.getMovePoints', (ctx, next) => next(ctx) * 2, { id: 'high', priority: 50 });
          const badId = sdk.hook('rpg.getMovePoints', () => {
            throw new Error('intentional bug');
          }, { id: 'crasher', priority: 100 });
          sdk.shared.badId = badId;
        });
      `,
    });

    const rt = await TsModRuntime.create(mod);
    try {
      const hero = createRoleInstance(mod.characters[0]);
      hero.qinggong = 30; // base move = 3
      const stubUnit = {
        unitId: 'p0',
        team: 'player' as const,
        role: hero,
        col: 0,
        row: 0,
        hasMoved: false,
        hasActed: false,
        alive: true,
        facingRotY: 0,
      };
      // crasher isolated -> high runs -> low runs (base + 2) -> high doubles
      const baseMove = getMovePoints(stubUnit, mod);
      expect(getMovePoints(stubUnit, mod, rt)).toBe((baseMove + 2) * 2);
      expect(rt.getLogs().some((l) => l.level === 'error' && l.message.includes('intentional bug'))).toBe(true);

      // Hot reload replaces rules cleanly
      rt.reloadScripts({
        index: `
          import { defineMod } from 'jyx3';
          export default defineMod((sdk) => {
            sdk.hook('rpg.getMovePoints', (ctx, next) => next(ctx) + 7, { id: 'reloaded' });
          });
        `,
      });
      expect(getMovePoints(stubUnit, mod, rt)).toBe(baseMove + 7);
    } finally {
      rt.dispose();
    }
  });

  it('overrides RPG rules: level cap >30, custom growth, attr caps >999, item afterScript, protagonist roll & rest', async () => {
    const mod = buildTestMod({
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('rpg.getMaxLevel', () => 40);
          sdk.hook('rpg.getLevelUpExp', (ctx, next) => {
            if (ctx.level >= 30 && ctx.level < 40) return 1000;
            return next(ctx);
          });
          sdk.hook('rpg.limitAttrs', (ctx) => {
            const r = { ...ctx.role };
            r.maxHp = Math.min(9999, r.maxHp);
            r.hp = Math.min(r.maxHp, r.hp);
            return r;
          });
          sdk.hook('rpg.onLevelUp', (ctx, next) => {
            const res = next(ctx);
            res.role.attack += 5;
            res.role.maxHp += 300;
            res.role.hp = res.role.maxHp;
            return res;
          });
          sdk.hook('rpg.canUseItem', (ctx, next) => {
            if (ctx.item.id === 'item_script_99') return { ok: true };
            return next(ctx);
          });
          sdk.hook('rpg.onUseItem', (ctx, next) => {
            if (ctx.item.id === 'item_script_99') {
              return { ok: true, message: '扎营休整', role: ctx.role, consumed: false, afterScript: 'api:CampRestApi' };
            }
            return next(ctx);
          });
          sdk.hook('rpg.onRestParty', (ctx, next) => next(ctx).map((m) => ({ ...m, tili: 88 })));
          sdk.hook('rpg.onRollProtagonist', (ctx, next) => ({ ...next(ctx), iq: 100 }));
        });
      `,
    });

    const rt = await TsModRuntime.create(mod);
    try {
      const rolled = rollProtagonistStats(mod.characters[0], undefined, Math.random, false, rt);
      expect(rolled.iq).toBe(100);
      expect(expNeededForLevel(30, rolled, rt)).toBe(1000);

      const lv30 = createRoleInstance(mod.characters[0]);
      lv30.level = 30;
      lv30.maxHp = 800;
      lv30.hp = 800;
      const beforeAtk = lv30.attack;
      const lvlRes = applyExpAndLevelUp(lv30, 1200, mod, undefined, rt);
      expect(lvlRes.levelsGained).toBeGreaterThan(0);
      expect(lvlRes.role.level).toBe(31);
      expect(lvlRes.role.attack).toBeGreaterThanOrEqual(beforeAtk + 5);
      expect(lvlRes.role.maxHp).toBeGreaterThan(999);
      expect(limitRoleAttrs({ ...lvlRes.role, maxHp: 5000, hp: 5000 }, true, rt).maxHp).toBe(5000);

      const scriptItem = mod.items.find((i) => i.id === 'item_script_99')!;
      expect(canUseItem(lv30, scriptItem, rt).ok).toBe(true);
      const useRes = useItemOnRole(lv30, scriptItem, mod, rt);
      expect(useRes.ok).toBe(true);
      expect(useRes.consumed).toBe(false);
      expect(useRes.afterScript).toBe('api:CampRestApi');

      expect(restParty([lv30], mod, 'rest', rt)[0].tili).toBe(88);
      expect(getEffectiveStats(lv30, new Map(mod.items.map((i) => [i.id, i])), rt).attack).toBeGreaterThan(0);
    } finally {
      rt.dispose();
    }
  });

  it('overrides Battle engine: buffs via sdk.battle.*, skipTurn, 强制再动, custom damage/reflect/lifesteal & double attack', async () => {
    const mod = buildTestMod({
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.hook('battle.onInit', (ctx, next) => {
            for (const u of ctx.state.units) {
              if (u.team === 'player') {
                sdk.battle.setBuff(u.unitId, 'xixue', 1);
                sdk.battle.setBuff(u.unitId, 'guhongying', 1);
              } else {
                sdk.battle.setBuff(u.unitId, 'fanshang', 1);
                sdk.battle.setBuff(u.unitId, 'dianxue', 1);
              }
            }
            return next(ctx);
          });
          sdk.hook('rpg.getMovePoints', (ctx, next) => {
            if (ctx.unit && sdk.battle.getBuff(ctx.unit.unitId, 'duanjin') > 0) return 1;
            if (ctx.role.armorId === 'armor_2246') return next(ctx) + 10;
            return next(ctx);
          });
          sdk.hook('battle.getUsableSkills', (ctx, next) =>
            next(ctx).filter((sk) => sdk.data.skills[sk.skillId]?.damageType !== 10)
          );
          sdk.hook('battle.getSkillCoverCells', (ctx, next) => [
            ...next(ctx),
            { col: ctx.casterPos.col, row: ctx.casterPos.row },
          ]);
          sdk.hook('battle.beforeSkillCast', (ctx, next) =>
            ctx.skillId === 'sk_swap_trigger' ? { skillId: 'sk_swap' } : next(ctx)
          );
          sdk.hook('battle.calcSkillDamage', (ctx, next) => {
            const res = next(ctx);
            res.damage = 100;
            res.popupText = '会心 -100';
            res.popupTone = 'hurt';
            if (sdk.battle.getBuff(ctx.target.unitId, 'fanshang') > 0) res.reflectDamage = 20;
            if (sdk.battle.getBuff(ctx.caster.unitId, 'xixue') > 0) res.lifestealHp = 30;
            return res;
          });
          sdk.hook('battle.afterSkillHit', (ctx, next) => {
            sdk.battle.setBuff(ctx.target.unitId, 'duanjin', 2);
            return next(ctx);
          });
          sdk.hook('battle.canDoubleAttack', (ctx) => ctx.caster.team === 'player');
          sdk.hook('battle.onTurnStart', (ctx, next) => {
            const res = next(ctx);
            if (sdk.battle.getBuff(ctx.unit.unitId, 'dianxue') > 0) {
              sdk.battle.removeBuff(ctx.unit.unitId, 'dianxue');
              res.skipTurn = true;
              res.skipText = '被点穴!';
            }
            return res;
          });
          sdk.hook('battle.onTurnEnd', (ctx, next) => {
            const res = next(ctx);
            if (ctx.unit && sdk.battle.getBuff(ctx.unit.unitId, 'guhongying') > 0) {
              sdk.battle.removeBuff(ctx.unit.unitId, 'guhongying');
              res.extraTurnUnitId = ctx.unit.unitId;
            }
            return res;
          });
          sdk.hook('battle.onRest', (ctx, next) => {
            const res = next(ctx);
            for (const u of res.state.units) {
              if (u.unitId === ctx.unit.unitId) {
                u.role.hp = u.role.maxHp;
                u.role.tili = 100;
              }
            }
            return res;
          });
          sdk.hook('battle.onVictoryRewards', (ctx, next) => {
            const res = next(ctx);
            res.silverGain += 777;
            return res;
          });
        });
      `,
    });

    const rt = await TsModRuntime.create(mod);
    try {
      const hero = createRoleInstance(mod.characters[0]);
      hero.qinggong = 90;
      hero.hp = 200;
      hero.maxHp = 300;
      hero.mp = 200;
      hero.maxMp = 200;
      hero.tili = 100;
      hero.armorId = 'armor_2246';
      hero.skills = [
        { skillId: 'sk_aoe', level: 5, exp: 0 },
        { skillId: 'sk_passive', level: 5, exp: 0 },
        { skillId: 'sk_swap', level: 5, exp: 0 },
      ];

      let state = createBattleState(mod.battles[0], [hero], mod, null, rt);
      const pUnit = state.units.find((u) => u.team === 'player')!;
      const eUnit = state.units.find((u) => u.team === 'enemy')!;
      eUnit.role.maxHp = 500;
      eUnit.role.hp = 500;
      eUnit.col = pUnit.col + 1;
      eUnit.row = pUnit.row;

      expect(pUnit.buffs?.xixue).toBe(1);
      expect(eUnit.buffs?.fanshang).toBe(1);
      expect(getMovePoints(pUnit, mod, rt)).toBeGreaterThanOrEqual(13);
      expect(getUsableBattleSkills(pUnit, mod, rt).some((s) => s.skillId === 'sk_passive')).toBe(false);

      const aoeSkill = mod.skills.find((s) => s.id === 'sk_aoe')!;
      const cover = getAffectedCells(
        { col: pUnit.col, row: pUnit.row },
        { col: eUnit.col, row: eUnit.row },
        aoeSkill,
        state.grid,
        5,
        rt
      );
      expect(cover.some((c) => c.col === pUnit.col && c.row === pUnit.row)).toBe(true);

      // Execute skill -> first hit (100 dmg, +30 lifesteal, -20 reflect, duanjin) + extraCast double attack!
      const castRes = executeSkill(
        state,
        pUnit.unitId,
        'sk_aoe',
        { col: eUnit.col, row: eUnit.row },
        mod,
        Math.random,
        false,
        rt
      );
      expect(castRes.ok).toBe(true);
      expect(castRes.extraCast).toBeDefined();
      state = castRes.state;
      // Execute the double-attack follow-up strike
      const extraRes = executeSkill(
        state,
        pUnit.unitId,
        castRes.extraCast!.skillId,
        castRes.extraCast!.targetPos,
        mod,
        Math.random,
        true,
        rt
      );
      expect(extraRes.ok).toBe(true);
      state = extraRes.state;
      const eAfter = state.units.find((u) => u.unitId === eUnit.unitId)!;
      const pAfter = state.units.find((u) => u.unitId === pUnit.unitId)!;
      expect(eAfter.role.hp).toBe(300);
      expect(pAfter.role.hp).toBe(220); // 200 + (30-20)*2
      expect(eAfter.buffs?.duanjin).toBe(2);
      expect(getMovePoints(eAfter, mod, rt)).toBe(1);

      // Turn end triggers 孤鸿影 forced extra turn for player!
      state = advanceTurn(state, mod, rt);
      expect(getActiveUnit(state)?.unitId).toBe(pUnit.unitId);

      // On the extra turn (hasActed = false), rest hook restores full HP & tili=100
      const restRes = executeRest(state, pUnit.unitId, mod, Math.random, rt);
      expect(restRes.ok).toBe(true);
      state = restRes.state;
      expect(state.units.find((u) => u.unitId === pUnit.unitId)!.role.hp).toBe(300);

      // Victory rewards hook adds +777 silver
      const rewards = applyBattleVictoryRewards(mod.battles[0], [hero], [], mod, undefined, rt, state);
      expect(rewards.silverGain).toBe(mod.battles[0].rewardSilver + 777);
    } finally {
      rt.dispose();
    }
  });

  it('supports virtual ESM imports, custom APIs, bridge hooks, storage, console commands, and legacy trigger resolution', async () => {
    const mod = buildTestMod({
      'shared/mathHelper': `
        export function triple(n: number): number {
          return n * 3;
        }
      `,
      index: `
        import { defineMod } from 'jyx3';
        import { triple } from './shared/mathHelper';
        export default defineMod((sdk) => {
          sdk.hook('bridge.addItem', (ctx, next) => next({ ...ctx, count: ctx.count * 2 }));
          sdk.api.register('TripleVal', (n: number) => triple(n), {
            signature: 'TripleVal(n) -> number',
            detail: '三倍计算',
          });
          sdk.console.register('ping', (args) => \`pong:\${args.join(',')}\`, { description: 'Ping' });
        });
      `,
      'events/quest_01': `
        import type { StoryContext } from 'jyx3';
        export async function run(ctx: StoryContext): Promise<void> {
          await ctx.talk(0, '欢迎');
          ctx.addItem(174, 50);
          const v = await ctx.callApi<number>('TripleVal', 7);
          ctx.setFlagInt('triple_res', v);
        }
      `,
    });

    const rt = await TsModRuntime.create(mod);
    try {
      expect(parseEventTriggerRef('lua:quest_01', mod.scripts).scriptKey).toBe('events/quest_01');
      expect(parseEventTriggerRef('events/quest_01#run', mod.scripts).exportName).toBe('run');

      const log: string[] = [];
      const host = createStubBridgeHost(log);
      await rt.runEventScript('lua:quest_01', host);
      expect(log).toContain('talk:0:欢迎');
      expect(log).toContain('addItem:174:100:true'); // doubled by bridge.addItem hook!
      expect(host.getFlagInt('triple_res')).toBe(21);

      const cmdRes = await rt.runConsoleCommand('ping a b');
      expect(cmdRes.handled).toBe(true);
      expect(cmdRes.message).toBe('pong:a,b');
    } finally {
      rt.dispose();
    }
  });

  it('catches TS syntax errors, unknown hooks, missing imports, sandbox globals, and round-trips multi-file TS projects', async () => {
    const mod = buildTestMod({
      index: `
        import { defineMod } from 'jyx3';
        import { missing } from './shared/does_not_exist';
        export default defineMod((sdk) => {
          void missing;
          const x = window.location;
          void x;
          sdk.hook('rpg.getMovePointz' as any, (ctx, next) => next(ctx));
        });
      `,
      'events/broken': `export function bad( { return 123; }`,
    });

    const report = await validateModTsWorkspace(mod, { dryRunEntry: true });
    expect(report.valid).toBe(false);
    const codes = new Set(report.diagnostics.map((d) => d.code));
    expect(codes.has('TS_SYNTAX_ERROR')).toBe(true);
    expect(codes.has('JYX3_UNKNOWN_HOOK')).toBe(true);
    expect(codes.has('JYX3_MISSING_MODULE')).toBe(true);
    expect(codes.has('JYX3_SANDBOX_GLOBAL')).toBe(true);
    expect(report.diagnostics.find((d) => d.code === 'JYX3_UNKNOWN_HOOK')?.message).toContain(
      'rpg.getMovePoints'
    );
    expect(validateMod(mod).valid).toBe(false);

    // Static custom API extraction works synchronously
    const cleanMod = buildTestMod({
      index: `
        import { defineMod } from 'jyx3';
        export default defineMod((sdk) => {
          sdk.api.register('HeroBless', () => true, { signature: 'HeroBless()', detail: '赐福' });
        });
      `,
      'shared/util': 'export const ok = true;',
    });
    expect(extractModCustomApisStaticTs(cleanMod.scripts).some((a) => a.name === 'HeroBless')).toBe(true);

    const files = serializeModToProjectFiles(cleanMod);
    expect(files['tsconfig.json']).toBeDefined();
    expect(files['.jyx3/jyx3.d.ts']).toContain("declare module 'jyx3'");
    const reassembled = deserializeProjectFilesToMod(files);
    expect(reassembled.ok).toBe(true);
    if (reassembled.ok) {
      expect(reassembled.mod.scripts?.['index']).toContain('HeroBless');
      expect(reassembled.mod.scripts?.['shared/util']).toBe('export const ok = true;');
    }
  });

  it('powers the xiastart-roguelike TS Fortune Pavilion custom UI panel, 6 relics, blessings, and battle hooks cleanly', async () => {
    const roguelikePath = path.resolve(process.cwd(), 'public/mods/roguelike.json');
    const mod: ModPackage = fs.existsSync(roguelikePath)
      ? (JSON.parse(fs.readFileSync(roguelikePath, 'utf8')) as ModPackage)
      : applyRoguelikeTsScripts(createBlankMod());

    expect(validateMod(mod).valid).toBe(true);
    expect(typecheckModScriptsStrict(mod)).toEqual([]);

    const tsReport = await validateModTsWorkspace(mod, { dryRunEntry: true });
    expect(tsReport.valid).toBe(true);
    expect(tsReport.bootScriptKeys).toEqual(['index']);
    expect(tsReport.hooks.length).toBeGreaterThanOrEqual(13);
    const apiNames = new Set(tsReport.customApis.map((a) => a.name));
    for (const expectedApi of [
      'OpenFortunePavilion',
      'AddRoguelikeLingqi',
      'PrayRoguelikeBlessing',
      'ToggleRoguelikeRelic',
      'ClaimRoguelikeMilestone',
    ]) {
      expect(apiNames.has(expectedApi)).toBe(true);
    }

    const hero = createRoleInstance(mod.characters[0]);
    hero.hp = 500;
    hero.maxHp = 500;
    hero.mp = 400;
    hero.maxMp = 400;
    hero.tili = 100;
    hero.attack = 120;
    hero.qinggong = 80;
    const modData: Record<string, unknown> = {};
    const storage: Record<string, unknown> = {};
    const flags: Record<string, string> = { Level: '2' };
    let silver = 1000;
    let openPanelId: string | null = null;
    let openPanelParams: Record<string, unknown> | undefined;
    let panelRefreshCount = 0;
    const playedClips: string[] = [];

    const rt = await TsModRuntime.create(mod, {
      getMod: () => mod,
      getParty: () => [hero],
      getRole: (id) => (id === hero.characterId ? hero : undefined),
      updateRole: (id, patch) => {
        if (id !== hero.characterId) return false;
        Object.assign(hero, patch);
        return true;
      },
      getSilver: () => silver,
      setSilver: (v) => {
        silver = v;
      },
      getFlag: (k) => flags[k] ?? '',
      setFlag: (k, v) => {
        flags[k] = v;
      },
      getFlagInt: (k) => Number.parseInt(flags[k] ?? '0', 10) || 0,
      setFlagInt: (k, v) => {
        flags[k] = String(v);
      },
      getModData: (k) => modData[k],
      setModData: (k, v) => {
        modData[k] = v;
      },
      storageGet: (k) => storage[k],
      storageSet: (k, v) => {
        storage[k] = v;
      },
      openCustomPanel: (panelId, params) => {
        openPanelId = panelId;
        openPanelParams = params;
      },
      closeCustomPanel: () => {
        openPanelId = null;
      },
      refreshCustomPanel: () => {
        panelRefreshCount += 1;
      },
      getOpenCustomPanelId: () => openPanelId,
      playAudioClip: (clipPath) => {
        playedClips.push(clipPath);
      },
    });

    try {
      rt.emitHookSync('game.onNewGame', {});
      expect((storage.rogue_records as { runsStarted: number }).runsStarted).toBe(1);

      expect(await rt.callCustomApi('OpenFortunePavilion', ['relics'])).toBe(true);
      expect(openPanelId).toBe('roguelike_hub');
      expect(openPanelParams?.tab).toBe('relics');

      const specBefore = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_hub', activeTabId: 'relics', params: openPanelParams ?? {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      expect(specBefore?.title).toBe('无名谷 · 秘境气运阁');
      expect((specBefore?.tabs as CustomPanelTab[]).map((t) => t.id)).toEqual([
        'blessings',
        'relics',
        'records',
      ]);
      expect(specBefore?.headerBadges?.[0]?.value).toBe('120');

      expect(await rt.callCustomApi('ToggleRoguelikeRelic', ['jianxin'])).toBe(true);
      expect(await rt.callCustomApi('PrayRoguelikeBlessing', ['crit'])).toBe(true);
      expect(panelRefreshCount).toBeGreaterThanOrEqual(2);

      const specAfter = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_hub', activeTabId: 'blessings', params: {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      expect(specAfter?.headerBadges?.[0]?.value).toBe('20');
      expect(specAfter?.headerBadges?.[1]?.value).toBe('1/3');
      expect(
        (specAfter?.tabs?.[0]?.widgets as CustomPanelWidget[]).some((w) => w.kind === 'stats')
      ).toBe(true);

      expect(await rt.callCustomApi('ClaimRoguelikeMilestone', [])).toBe(true);
      expect(silver).toBe(1500);

      const cmdRes = await rt.runConsoleCommand('fortune lingqi 50');
      expect(cmdRes.handled).toBe(true);
      expect(cmdRes.message).toContain('灵气');

      const battleDef = mod.battles[0] ?? {
        id: 'test_arena',
        name: '无名试炼',
        sceneId: mod.scenes[0].id,
        canRetreat: false,
        maxPartySize: 6,
        enemies: [{ characterId: (mod.characters[1] ?? mod.characters[0]).id }],
        rewardExp: 400,
        rewardSilver: 0,
        rewardItems: [],
      };
      const bState = createBattleState(battleDef, [hero], mod, null, rt);
      expect(bState.units.find((u) => u.team === 'player')!.buffs?.['剑心']).toBe(1);

      const rewards = applyBattleVictoryRewards(battleDef, [hero], [], mod, undefined, rt, bState);
      expect(rewards.logs.some((l) => l.includes('秘境灵气'))).toBe(true);
      expect((storage.rogue_records as { totalWins: number }).totalWins).toBe(1);
      expect((storage.rogue_records as { bestFloor: number }).bestFloor).toBeGreaterThanOrEqual(3);

      // Verify customTables live reactivity: adding a new 7th relic row in mod.customTables
      // immediately surfaces in the Fortune Pavilion panel and unlocks/equips in-game!
      const relicTable = mod.customTables?.find((t) => t.id === 'rogue_relics');
      expect(relicTable).toBeDefined();
      expect(relicTable?.rows.length).toBe(6);
      relicTable?.rows.push({
        id: 'xuantie_heavy',
        name: '玄铁重剑意',
        subtitle: '自定义新增秘宝',
        rarity: '传说',
        cost: 15,
        buffId: '玄铁',
        effectType: 'attack_pct',
        effectValue: 35,
        secondaryValue: 0,
        tags: ['增伤+35%'],
        description: '测试自定义数据结构新增行实时生效。',
      });

      expect(await rt.callCustomApi('ToggleRoguelikeRelic', ['xuantie_heavy'])).toBe(true);
      const specCustom = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_hub', activeTabId: 'relics', params: {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      const relicCardsWidget = (specCustom?.tabs?.[1]?.widgets as CustomPanelWidget[]).find(
        (w) => w.kind === 'cards'
      );
      expect(relicCardsWidget && 'items' in relicCardsWidget ? relicCardsWidget.items.length : 0).toBe(7);
      expect(
        relicCardsWidget && 'items' in relicCardsWidget
          ? relicCardsWidget.items.some((it) => it.id === 'xuantie_heavy' && it.active)
          : false
      ).toBe(true);

      // Verify upgraded Ink-Wash theme + MOD-owned 3-pick-1 Gacha & Audio integration
      expect(specBefore?.theme).toBe('ink');
      expect(specBefore?.seal).toBe('气运');
      expect(playedClips.some((p) => p.includes('assets/audio/relic_equip.wav'))).toBe(true);
      expect(playedClips.some((p) => p.includes('assets/audio/blessing_pray.wav'))).toBe(true);

      expect(await rt.callCustomApi('OpenFortuneGacha', [])).toBe(true);
      expect(openPanelId).toBe('roguelike_gacha');
      const gachaSpec = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_gacha', params: {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      expect(gachaSpec?.theme).toBe('ritual');
      expect(gachaSpec?.seal).toBe('天命');
      const draftWidget = (gachaSpec?.widgets ?? []).find((w) => w.kind === 'cardDraft');
      expect(draftWidget && draftWidget.kind === 'cardDraft' ? draftWidget.cards.length : 0).toBe(3);
      expect(
        draftWidget && draftWidget.kind === 'cardDraft' && typeof draftWidget.sfx?.flip === 'object'
          ? draftWidget.sfx.flip.clip
          : ''
      ).toBe('assets/audio/gacha_flip.wav');

      const firstCardId =
        draftWidget && draftWidget.kind === 'cardDraft' ? draftWidget.cards[0].id : '';
      expect(await rt.callCustomApi('RerollFortuneCards', [])).toBe(true);
      expect(playedClips.some((p) => p.includes('assets/audio/gacha_reroll.wav'))).toBe(true);

      const gachaSpecAfterReroll = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_gacha', params: {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      const rerolledDraft = (gachaSpecAfterReroll?.widgets ?? []).find(
        (w) => w.kind === 'cardDraft'
      );
      expect(
        rerolledDraft && rerolledDraft.kind === 'cardDraft' ? rerolledDraft.draftId : ''
      ).not.toBe(draftWidget && draftWidget.kind === 'cardDraft' ? draftWidget.draftId : '');
      const pickCardId =
        rerolledDraft && rerolledDraft.kind === 'cardDraft'
          ? rerolledDraft.cards[0].id
          : firstCardId;
      expect(await rt.callCustomApi('PickFortuneCard', [pickCardId])).toBe(true);
      expect(playedClips.some((p) => p.includes('assets/audio/gacha_select.wav'))).toBe(true);

      const gachaCmdRes = await rt.runConsoleCommand('gacha');
      expect(gachaCmdRes.handled).toBe(true);
    } finally {
      rt.dispose();
    }
  }, 15_000);

  it('supports abstract customTables roundtrip, cross-table ref validation, and sdk.data.table() runtime access', async () => {
    const mod = buildTestMod({
      index: `
import { defineMod } from 'jyx3';

export default defineMod((sdk) => {
  sdk.api.register('ReadCustomSummary', () => {
    const tableIds = sdk.data.listTables();
    const quests = sdk.data.table('sect_quests');
    const first = quests.get('q_sword');
    const proxyHit = sdk.data.tables['sect_quests']?.['q_sword'];
    return {
      tableIds,
      exists: quests.exists,
      count: quests.all().length,
      title: first?.title,
      rewardSilver: proxyHit?.rewardSilver,
    };
  });
});
`,
    });

    mod.customTables = [
      {
        id: 'sect_quests',
        name: '门派奇遇表',
        icon: 'scroll',
        fields: [
          { key: 'title', label: '任务名', type: 'string', required: true },
          { key: 'rewardItemId', label: '奖励道具', type: 'ref', refTarget: 'items' },
          { key: 'rewardSilver', label: '银两', type: 'number', defaultValue: 100 },
        ],
        rows: [
          {
            id: 'q_sword',
            title: '寻剑问心',
            rewardItemId: mod.items[0].id,
            rewardSilver: 350,
          },
        ],
      },
    ];

    expect(validateMod(mod).valid).toBe(true);
    expect(typecheckModScriptsStrict(mod)).toEqual([]);

    // Multi-file serialization roundtrip
    const files = serializeModToProjectFiles(mod);
    expect(files['data/custom-tables.json']).toContain('sect_quests');
    expect(files['.jyx3/jyx3.d.ts']).toContain('"sect_quests"');
    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.mod.customTables).toEqual(mod.customTables);
    }

    // Runtime SDK access
    const rt = await TsModRuntime.create(mod);
    try {
      const summary = (await rt.callCustomApi('ReadCustomSummary', [])) as {
        tableIds: string[];
        exists: boolean;
        count: number;
        title: string;
        rewardSilver: number;
      };
      expect(summary).toEqual({
        tableIds: ['sect_quests'],
        exists: true,
        count: 1,
        title: '寻剑问心',
        rewardSilver: 350,
      });
    } finally {
      rt.dispose();
    }

    // Cross-table foreign key validation catches nonexistent item ref
    const broken = structuredClone(mod);
    broken.customTables![0].rows[0].rewardItemId = 'nonexistent_item_999';
    const brokenVal = validateMod(broken);
    expect(brokenVal.valid).toBe(false);
    expect(brokenVal.errors.some((e) => e.path.includes('customTables.sect_quests'))).toBe(true);
  });

  it(
    'strictly typechecks ALL 3 builtin official MODs (sample, roguelike, jyx2) with zero TS errors',
    () => {
      for (const file of ['sample.json', 'roguelike.json', 'jyx2.json']) {
        const abs = path.resolve(process.cwd(), 'public/mods', file);
        if (!fs.existsSync(abs)) continue;
        const mod = JSON.parse(fs.readFileSync(abs, 'utf8')) as ModPackage;
        expect(validateMod(mod).valid).toBe(true);
        expect(typecheckModScriptsStrict(mod)).toEqual([]);
      }
    },
    30_000
  );
});
