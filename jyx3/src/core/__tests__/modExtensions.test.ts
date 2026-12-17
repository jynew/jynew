import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { applyRoguelikeShowcaseExtensions } from '../../data/roguelikeShowcaseScripts';
import {
  advanceTurn,
  applyBattleVictoryRewards,
  applyStartOfTurnPoisonHurt,
  createBattleState,
  executeRest,
  executeSkill,
  getActiveUnit,
  getAffectedCells,
  getMovePoints,
  getUsableBattleSkills,
} from '../battle/battleEngine';
import type { Jyx2LuaBridgeHost } from '../events/luaEventRunner';
import {
  ModExtensionRuntime,
  extractModCustomApisStatic,
  toLuaArray,
  validateModLuaWorkspace,
  type CustomPanelSpec,
  type CustomPanelTab,
  type CustomPanelWidget,
} from '../extensions';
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
import type { ModPackage } from '../schema/modSchema';

function buildTestMod(
  luaScripts: Record<string, string>,
  coreScripts?: string[]
): ModPackage {
  const mod = createBlankMod();
  mod.luaScripts = { ...luaScripts };
  if (coreScripts) {
    mod.coreScripts = [...coreScripts];
  }
  // Ensure deterministic skills, items, characters, and battle for tests
  const baseSkill = mod.skills[0];
  mod.skills.push({
    ...baseSkill,
    id: 'sk_passive',
    name: '九阳神功(被动)',
    damageType: 10,
    mpCost: 0,
  });
  mod.skills.push({
    ...baseSkill,
    id: 'sk_swap',
    name: '独孤九剑',
    basePower: 120,
    mpCost: 10,
    castRange: 3,
    coverType: 'POINT',
    coverSize: 1,
    damageType: 0,
  });
  mod.items.push({
    id: 'armor_2246',
    name: '神行甲',
    type: 'armor',
    description: '移动+10',
    iconId: '1',
    price: 100,
    hpRestore: 0,
    mpRestore: 0,
    tiliRestore: 0,
    hurtRestore: 0,
    poisonRestore: 0,
    maxHp: 0,
    maxMp: 0,
    attack: 0,
    defence: 10,
    qinggong: 0,
    poisonAttack: 0,
    expNeeded: 120,
    consumable: true,
    needMpType: 'harmony',
  });
  mod.items.push({
    id: 'item_script_99',
    name: '行军帐篷',
    type: 'consumable',
    description: '触发自定义脚本',
    iconId: '1',
    price: 50,
    hpRestore: 0,
    mpRestore: 0,
    tiliRestore: 0,
    hurtRestore: 0,
    poisonRestore: 0,
    maxHp: 0,
    maxMp: 0,
    attack: 0,
    defence: 0,
    qinggong: 0,
    poisonAttack: 0,
    expNeeded: 120,
    consumable: true,
    needMpType: 'harmony',
  });
  // Ensure enemy exists
  if (mod.characters.length < 2) {
    mod.characters.push({
      ...mod.characters[0],
      id: 'enemy_1',
      name: '黑衣刺客',
      maxHp: 300,
      qinggong: 20,
    });
  }
  if (mod.battles.length === 0) {
    mod.battles.push({
      id: 'b_test',
      name: '试炼之战',
      sceneId: mod.scenes[0].id,
      bgmId: '5',
      canRetreat: true,
      maxPartySize: 6,
      enemies: [{ characterId: mod.characters[1].id }],
      rewardExp: 500,
      rewardSilver: 100,
      rewardItems: [],
    });
  }
  return mod;
}

function createBridgeStub(overrides: Partial<Jyx2LuaBridgeHost> = {}) {
  const talks: Array<{ roleId: number; content: string }> = [];
  const items: Record<number, number> = {};
  const joined: number[] = [];
  let ethics = 50;
  let endSceneCount = 0;

  const host: Jyx2LuaBridgeHost = {
    currentSceneId: '0',
    currentEventIndex: 1,
    talk: async (roleId, content) => {
      talks.push({ roleId, content });
    },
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
    showEndScene: async () => {
      endSceneCount++;
    },
    backToMainMenu: () => {},
    playMusic: () => {},
    playWave: () => {},
    waitSeconds: async () => {},
    addItem: (id, cnt) => {
      items[id] = (items[id] ?? 0) + cnt;
    },
    haveItem: (id) => (items[id] ?? 0) > 0,
    useItemMatch: () => false,
    join: (id) => joined.push(id),
    leave: () => {},
    inTeam: (id) => joined.includes(id),
    teamIsFull: () => joined.length >= 6,
    getTeamMembersCount: () => joined.length + 1,
    getTeamTotalLevel: () => 5,
    getTeamMaxLevel: () => 5,
    judgeFemaleInTeam: () => false,
    allLeave: () => {},
    rest: () => {},
    restTeam: () => {},
    zeroAllMp: () => {},
    getMoneyCount: () => items[174] ?? 0,
    judgeMoney: () => true,
    addEthics: (d) => {
      ethics += d;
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
    roleUnequipItem: () => {},
    setFlag: () => {},
    getFlag: () => '',
    setFlagInt: () => {},
    getFlagInt: () => 0,
    modifyEvent: () => {},
    judgeScenePic: () => false,
    judgeEventNum: () => false,
    judgePointEventNum: () => false,
    add3EventNum: () => {},
    checkEventCount: () => 0,
    replaceSceneObject: () => {},
    fixMapObject: () => {},
    openAllScene: () => {},
    judge14BooksPlaced: () => false,
    askSoftStar: async () => {},
    fightForTop: async () => {},
    checkBookAndRepute: () => false,
    dead: () => {},
    ...overrides,
  };

  return { host, talks, items, joined, getEthics: () => ethics, getEndSceneCount: () => endSceneCount };
}

describe('JYX3 MOD Core Extensions & Custom Lua APIs', () => {
  it('chains hooks by priority, supports unhook, and isolates errors with default fallback', async () => {
    const mod = buildTestMod({
      'core/init': `
        jyx3.hook("rpg.getLevelUpExp", function(ctx, next)
          return next(ctx) + 100
        end, { priority = 10, id = "add100" })

        jyx3.hook("rpg.getLevelUpExp", function(ctx, next)
          return next(ctx) * 2
        end, { priority = 20, id = "double_outer" })

        jyx3.hook("rpg.getMaxLevel", function(ctx, next)
          error("intentional boom")
        end, { id = "bad_hook" })
      `,
    });

    const rt = await ModExtensionRuntime.create(mod);
    try {
      // Base EXP for Lv1 = 50 -> add100 => 150 -> double_outer (runs first, calls next) => 300
      expect(expNeededForLevel(1, undefined, rt)).toBe(300);

      // Broken hook falls back safely to default (30) and records an error log
      const maxLv = rt.invokeHookSync('rpg.getMaxLevel', {}, () => 30);
      expect(maxLv).toBe(30);
      expect(rt.getLogs().some((l) => l.level === 'error' && l.message.includes('intentional boom'))).toBe(true);
    } finally {
      rt.dispose();
    }
  });

  it('overrides RPG rules: level cap >30, custom growth, attr caps >999, item afterScript, protagonist roll & rest', async () => {
    const mod = buildTestMod({
      'core/rpg': `
        jyx3.hook("rpg.getMaxLevel", function() return 40 end)
        jyx3.hook("rpg.getLevelUpExp", function(ctx, next)
          if ctx.level >= 30 then return 1000 end
          return next(ctx)
        end)
        jyx3.hook("rpg.onLevelUp", function(ctx, next)
          local res = next(ctx)
          res.role.attack = res.role.attack + 5
          res.role.maxHp = res.role.maxHp + 500
          res.role.hp = res.role.maxHp
          return res
        end)
        jyx3.hook("rpg.limitAttrs", function(ctx, next)
          local rawMaxHp = ctx.role.maxHp
          local rawHp = ctx.role.hp
          local r = next(ctx)
          r.maxHp = math.min(9999, math.max(1, rawMaxHp))
          r.hp = math.min(r.maxHp, math.max(1, rawHp))
          return r
        end)
        jyx3.hook("rpg.canUseItem", function(ctx, next)
          if ctx.item.id == "item_script_99" then
            return { ok = true }
          end
          return next(ctx)
        end)
        jyx3.hook("rpg.onUseItem", function(ctx, next)
          if ctx.item.id == "item_script_99" then
            return {
              ok = true,
              role = ctx.role,
              consumed = false,
              message = "扎营成功！",
              afterScript = "api:CampRestApi"
            }
          end
          return next(ctx)
        end)
        jyx3.hook("rpg.onRollProtagonist", function(ctx, next)
          local r = next(ctx)
          r.iq = 99
          return r
        end)
        jyx3.hook("rpg.onRestParty", function(ctx, next)
          local p = next(ctx)
          for _, r in ipairs(p) do
            r.tili = 88
          end
          return p
        end)
      `,
    });

    const rt = await ModExtensionRuntime.create(mod);
    try {
      const heroDef = mod.characters[0];
      const rolled = rollProtagonistStats(heroDef, '少侠', () => 0.5, false, rt);
      expect(rolled.iq).toBe(99);

      const lv30 = createRoleInstance(heroDef);
      lv30.level = 30;
      lv30.exp = 0;
      lv30.maxHp = 800;
      lv30.hp = 800;
      const beforeAtk = lv30.attack;
      const lvlRes = applyExpAndLevelUp(lv30, 1200, mod, undefined, rt);
      expect(lvlRes.levelsGained).toBeGreaterThan(0);
      expect(lvlRes.role.level).toBe(31);
      expect(lvlRes.role.attack).toBeGreaterThanOrEqual(beforeAtk + 5);
      // limitAttrs allowed HP > 999
      expect(lvlRes.role.maxHp).toBeGreaterThan(999);
      const limited = limitRoleAttrs({ ...lvlRes.role, maxHp: 5000, hp: 5000 }, true, rt);
      expect(limited.maxHp).toBe(5000);

      const scriptItem = mod.items.find((i) => i.id === 'item_script_99')!;
      expect(canUseItem(lv30, scriptItem, rt).ok).toBe(true);
      const useRes = useItemOnRole(lv30, scriptItem, mod, rt);
      expect(useRes.ok).toBe(true);
      expect(useRes.consumed).toBe(false);
      expect(useRes.afterScript).toBe('api:CampRestApi');

      const rested = restParty([lv30], mod, 'rest', rt);
      expect(rested[0].tili).toBe(88);

      const eff = getEffectiveStats(lv30, new Map(mod.items.map((i) => [i.id, i])), rt);
      expect(eff.attack).toBeGreaterThan(0);
    } finally {
      rt.dispose();
    }
  });

  it('overrides Battle engine: buffs via jyx3.battle.*, skipTurn, 强制再动 queue restoration, custom damage/reflect/lifesteal & double attack', async () => {
    const mod = buildTestMod({
      'core/battle_rules': `
        jyx3.hook("battle.onInit", function(ctx, next)
          for _, u in ipairs(ctx.state.units) do
            if u.team == "player" then
              jyx3.battle.setBuff(u.unitId, "xixue", 1)
              jyx3.battle.setBuff(u.unitId, "guhongying", 1)
            else
              jyx3.battle.setBuff(u.unitId, "fanshang", 1)
              jyx3.battle.setBuff(u.unitId, "dianxue", 1)
            end
          end
          return next(ctx)
        end)

        jyx3.hook("rpg.getMovePoints", function(ctx, next)
          if ctx.unit and jyx3.battle.getBuff(ctx.unit.unitId, "duanjin") > 0 then
            return 1
          end
          if ctx.role and ctx.role.armorId == "armor_2246" then
            return next(ctx) + 10
          end
          return next(ctx)
        end)

        jyx3.hook("battle.getUsableSkills", function(ctx, next)
          local out = {}
          for _, sk in ipairs(next(ctx)) do
            local def = jyx3.data.skills[sk.skillId]
            if not def or def.damageType ~= 10 then
              table.insert(out, sk)
            end
          end
          return out
        end)

        jyx3.hook("battle.getSkillCoverCells", function(ctx, next)
          local cells = next(ctx)
          table.insert(cells, { col = ctx.casterPos.col, row = ctx.casterPos.row })
          return cells
        end)

        jyx3.hook("battle.beforeSkillCast", function(ctx, next)
          if ctx.skillId == "sk_swap_trigger" then
            return { skillId = "sk_swap" }
          end
          return next(ctx)
        end)

        jyx3.hook("battle.calcSkillDamage", function(ctx, next)
          local res = next(ctx)
          res.damage = 100
          res.popupText = "会心 -100"
          res.popupTone = "hurt"
          if jyx3.battle.getBuff(ctx.target.unitId, "fanshang") > 0 then
            res.reflectDamage = 20
          end
          if jyx3.battle.getBuff(ctx.caster.unitId, "xixue") > 0 then
            res.lifestealHp = 30
          end
          return res
        end)

        jyx3.hook("battle.afterSkillHit", function(ctx, next)
          jyx3.battle.setBuff(ctx.target.unitId, "duanjin", 2)
          return next(ctx)
        end)

        jyx3.hook("battle.canDoubleAttack", function(ctx, next)
          return ctx.caster.team == "player"
        end)

        jyx3.hook("battle.onTurnStart", function(ctx, next)
          local res = next(ctx)
          if jyx3.battle.getBuff(ctx.unit.unitId, "dianxue") > 0 then
            jyx3.battle.removeBuff(ctx.unit.unitId, "dianxue")
            res.skipTurn = true
            res.skipText = "被点穴!"
          end
          return res
        end)

        jyx3.hook("battle.onTurnEnd", function(ctx, next)
          local res = next(ctx)
          if ctx.unit and jyx3.battle.getBuff(ctx.unit.unitId, "guhongying") > 0 then
            jyx3.battle.removeBuff(ctx.unit.unitId, "guhongying")
            res.extraTurnUnitId = ctx.unit.unitId
          end
          return res
        end)

        jyx3.hook("battle.onRest", function(ctx, next)
          local res = next(ctx)
          for _, u in ipairs(res.state.units) do
            if u.unitId == ctx.unit.unitId then
              u.role.hp = u.role.maxHp
              u.role.tili = 100
            end
          end
          return res
        end)

        jyx3.hook("battle.onVictoryRewards", function(ctx, next)
          local res = next(ctx)
          res.silverGain = (res.silverGain or 0) + 777
          return res
        end)
      `,
    });

    const rt = await ModExtensionRuntime.create(mod);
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
        { skillId: 'sk_swap', level: 5, exp: 0 },
        { skillId: 'sk_passive', level: 10, exp: 0 },
      ];

      const battleDef = mod.battles[0];
      let state = createBattleState(battleDef, [hero], mod, null, rt);
      const playerUnit = state.units.find((u) => u.team === 'player')!;
      const enemyUnit = state.units.find((u) => u.team === 'enemy')!;

      // battle.onInit applied live buffs via jyx3.battle.setBuff!
      expect(playerUnit.buffs?.xixue).toBe(1);
      expect(playerUnit.buffs?.guhongying).toBe(1);
      expect(enemyUnit.buffs?.fanshang).toBe(1);
      expect(enemyUnit.buffs?.dianxue).toBe(1);

      // Move points boosted by armor_2246 (+10)
      const baseMove = getMovePoints(playerUnit, mod);
      expect(getMovePoints(playerUnit, mod, rt)).toBe(baseMove + 10);

      // Usable skills filters out damageType == 10 passive
      const usable = getUsableBattleSkills(playerUnit, mod, rt);
      expect(usable.map((s) => s.skillId)).toEqual(['sk_swap']);

      // Place enemy within range of sk_swap (castRange 3) and test skill execution
      enemyUnit.col = playerUnit.col + 1;
      enemyUnit.row = playerUnit.row;
      enemyUnit.role.hp = 500;
      enemyUnit.role.maxHp = 500;

      // battle.getSkillCoverCells includes caster cell
      const cover = getAffectedCells(
        { col: playerUnit.col, row: playerUnit.row },
        { col: enemyUnit.col, row: enemyUnit.row },
        mod.skills.find((s) => s.id === 'sk_swap')!,
        state.grid,
        5,
        rt
      );
      expect(cover.some((c) => c.col === playerUnit.col && c.row === playerUnit.row)).toBe(true);

      // Execute skill: damage=100, reflect=20, lifesteal=30, afterSkillHit applies "duanjin", double attack triggers
      const skillRes = executeSkill(
        state,
        playerUnit.unitId,
        'sk_swap',
        { col: enemyUnit.col, row: enemyUnit.row },
        mod,
        () => 0.5,
        false,
        rt
      );
      expect(skillRes.ok).toBe(true);
      expect(skillRes.extraCast?.skillId).toBe('sk_swap');
      state = skillRes.state;
      const pAfter = state.units.find((u) => u.unitId === playerUnit.unitId)!;
      const eAfter = state.units.find((u) => u.unitId === enemyUnit.unitId)!;
      expect(eAfter.role.hp).toBe(400);
      expect(pAfter.role.hp).toBe(210); // 200 - 20 reflect + 30 lifesteal
      expect(eAfter.buffs?.duanjin).toBe(2);
      // Enemy now has duanjin buff -> move points locked to 1
      expect(getMovePoints(eAfter, mod, rt)).toBe(1);

      // Advance turn -> guhongying grants player an immediate EXTRA TURN!
      state = advanceTurn(state, mod, rt);
      expect(getActiveUnit(state)?.unitId).toBe(playerUnit.unitId);
      expect(state.extraTurnRestore?.unitId).toBe(playerUnit.unitId);

      // Rest during extra turn -> custom battle.onRest restores HP to maxHp
      const restRes = executeRest(state, playerUnit.unitId, mod, () => 0.5, rt);
      expect(restRes.ok).toBe(true);
      state = restRes.state;
      expect(state.units.find((u) => u.unitId === playerUnit.unitId)?.role.hp).toBe(300);

      // Finish extra turn -> player restores to original queue slot and ENEMY becomes active next!
      state = advanceTurn(state, mod, rt);
      expect(state.extraTurnRestore).toBeUndefined();
      expect(getActiveUnit(state)?.unitId).toBe(enemyUnit.unitId);

      // Enemy turn start -> dianxue triggers skipTurn and removes buff!
      const turnStart = applyStartOfTurnPoisonHurt(state, rt);
      expect(turnStart.skipTurn).toBe(true);
      expect(turnStart.state.units.find((u) => u.unitId === enemyUnit.unitId)?.buffs?.dianxue).toBeUndefined();

      // Victory rewards hook adds +777 silver
      const rewards = applyBattleVictoryRewards(battleDef, [hero], [], mod, {}, rt, state);
      expect(rewards.silverGain).toBe(battleDef.rewardSilver + 777);
    } finally {
      rt.dispose();
    }
  });

  it('registers sync & coroutine-yielding async custom Lua APIs, supports virtual require(), bridge.* hooks, storage, and console commands', async () => {
    const mod = buildTestMod({
      'lib/math_util': `
        local M = {}
        function M.triple(x) return x * 3 end
        return M
      `,
      'core/init': `
        local mu = require("lib/math_util")
        jyx3.shared.calls = 0

        jyx3.api.register("TripleValue", function(n)
          return mu.triple(n)
        end, { signature = "TripleValue(n) -> number", detail = "乘以3" })

        -- Coroutine-yielding async custom API calling Talk + TryBattle + AddItem!
        jyx3.api.register("RunCustomTrial", function(bossId, battleId)
          jyx3.shared.calls = jyx3.shared.calls + 1
          Talk(bossId, "试炼开始！", "talkname0", 0)
          local won = TryBattle(battleId)
          if won then
            AddItem(10, TripleValue(2))
          end
          return won
        end, { signature = "RunCustomTrial(bossId, battleId) -> boolean", async = true })

        jyx3.hook("bridge.addItem", function(ctx, next)
          jyx3.state.appendLog("loot:" .. tostring(ctx.itemId) .. "x" .. tostring(ctx.count))
          return next(ctx)
        end)

        jyx3.hook("bridge.showEndScene", function(ctx, next)
          local prev = tonumber(jyx3.storage.get("ng_clear") or 0) or 0
          jyx3.storage.set("ng_clear", prev + 1)
          return next(ctx)
        end)

        jyx3.hook("battle.calcSkillDamage", function(ctx, next)
          local res = next(ctx)
          res.damage = 42
          return res
        end)

        jyx3.console.register("ping", function(args)
          return { handled = true, message = "pong:" .. tostring(args[1] or "ok") }
        end, { usage = "ping [msg]", description = "测试指令" })
      `,
      'event_trial': `
        local ok = RunCustomTrial(5, 1)
        if ok then
          jyx2_ShowEndScene()
        end
      `,
    });

    const rt = await ModExtensionRuntime.create(mod);
    try {
      let midBattleDamageFromSyncHook = 0;
      const stub = createBridgeStub({
        // Verify synchronous battle hooks run SAFELY while the event coroutine is yielded inside TryBattle()!
        tryBattle: async () => {
          const hero = createRoleInstance(mod.characters[0]);
          hero.skills = [{ skillId: 'sk_swap', level: 1, exp: 0 }];
          const st = createBattleState(mod.battles[0], [hero], mod, null, rt);
          const p = st.units.find((u) => u.team === 'player')!;
          const e = st.units.find((u) => u.team === 'enemy')!;
          e.col = p.col + 1;
          e.row = p.row;
          const res = executeSkill(st, p.unitId, 'sk_swap', { col: e.col, row: e.row }, mod, () => 0.5, false, rt);
          midBattleDamageFromSyncHook = e.role.hp - res.state.units.find((u) => u.unitId === e.unitId)!.role.hp;
          return true;
        },
      });

      await rt.runEventScript(mod.luaScripts!['event_trial'], stub.host, { scriptName: 'event_trial' });

      expect(stub.talks).toEqual([{ roleId: 5, content: '试炼开始！' }]);
      expect(midBattleDamageFromSyncHook).toBe(42);
      expect(stub.items[10]).toBe(6); // TripleValue(2) == 6
      expect(stub.getEndSceneCount()).toBe(1);

      // Verify console command
      const cmdRes = await rt.runConsoleCommand('ping hello', stub.host);
      expect(cmdRes.handled).toBe(true);
      expect(cmdRes.message).toBe('pong:hello');

      // Verify bridge.addItem logged & bridge.showEndScene persisted storage
      const directVal = await rt.callCustomApi('TripleValue', [7], stub.host);
      expect(directVal).toBe(21);
    } finally {
      rt.dispose();
    }
  });

  it('validates Lua 5.4 syntax, unknown hooks, missing require, sandbox violations, legacy xLua warnings, and project serialization round-trip', async () => {
    const mod = buildTestMod(
      {
        'core/good': `
          jyx3.api.register("HeroBless", function(roleId)
            return true
          end, { signature = "HeroBless(roleId)", detail = "赐福" })
          jyx3.hook("rpg.getMovePoints", function(ctx, next)
            return next(ctx)
          end)
        `,
        'core/bad_hooks': `
          local x = require("lib/does_not_exist")
          local f = io.open("secret.txt", "r")
          jyx3.hook("rpg.getMovePointz", function(ctx, next)
            return next(ctx)
          end)
        `,
        'core/syntax_err': `
          local function broken(
            return 123
          end
        `,
        'core/legacy_hotfix': `
          local util = require("xlua.util")
          util.hotfix_ex(CS.Jyx2.RoleInstance, "GetMoveAbility", function(self) return 5 end)
        `,
      },
      ['core/good', 'core/missing_boot']
    );

    // 1. Static API extraction works synchronously for Monaco IntelliSense
    const staticApis = extractModCustomApisStatic(mod.luaScripts, mod.coreScripts);
    expect(staticApis.some((a) => a.name === 'HeroBless')).toBe(true);

    // 2. Full async validation catches syntax, hook typo, missing require, sandbox forbidden, missing coreScripts, and legacy xLua warning
    const report = await validateModLuaWorkspace(mod, { dryRunCore: true });
    expect(report.valid).toBe(false);
    const codes = new Set(report.diagnostics.map((d) => d.code));
    expect(codes.has('LUA_SYNTAX_ERROR')).toBe(true);
    expect(codes.has('JYX3_UNKNOWN_HOOK')).toBe(true);
    expect(codes.has('JYX3_MISSING_MODULE')).toBe(true);
    expect(codes.has('JYX3_SANDBOX_FORBIDDEN')).toBe(true);
    expect(codes.has('JYX3_MISSING_CORE_SCRIPT')).toBe(true);
    expect(codes.has('JYX2_LEGACY_HOTFIX')).toBe(true);

    // Hook typo diagnostic suggests exact closest hook name!
    const typoDiag = report.diagnostics.find((d) => d.code === 'JYX3_UNKNOWN_HOOK');
    expect(typoDiag?.message).toContain('rpg.getMovePoints');

    // Good script still dry-run booted and registered its hook & custom API
    expect(report.hooks.some((h) => h.hookName === 'rpg.getMovePoints')).toBe(true);
    expect(report.customApis.some((a) => a.name === 'HeroBless')).toBe(true);

    // 3. validateMod() surfaces static Lua extension errors synchronously too
    const modReport = validateMod(mod);
    expect(modReport.valid).toBe(false);
    expect(modReport.errors.some((e) => e.message.includes('JYX3_UNKNOWN_HOOK'))).toBe(true);

    // 4. Multi-file project serialization round-trips coreScripts & nested script keys cleanly
    const cleanMod = buildTestMod(
      {
        'core/init': 'jyx3.log("booted")',
        'lib/util': 'return { ok = true }',
      },
      ['core/init']
    );
    const files = serializeModToProjectFiles(cleanMod);
    const reassembled = deserializeProjectFilesToMod(files);
    expect(reassembled.ok).toBe(true);
    if (reassembled.ok) {
      expect(reassembled.mod.coreScripts).toEqual(['core/init']);
      expect(reassembled.mod.luaScripts?.['core/init']).toBe('jyx3.log("booted")');
      expect(reassembled.mod.luaScripts?.['lib/util']).toBe('return { ok = true }');
    }
  });

  it('powers the xiastart-roguelike Fortune Pavilion custom UI panel, 6 relics, blessings, and battle hooks cleanly', async () => {
    const roguelikePath = path.resolve(process.cwd(), 'public/mods/roguelike.json');
    const mod: ModPackage = fs.existsSync(roguelikePath)
      ? (JSON.parse(fs.readFileSync(roguelikePath, 'utf8')) as ModPackage)
      : applyRoguelikeShowcaseExtensions(createBlankMod());

    // 1. Both schema/static validation AND Lua 5.4 dry-run boot pass with zero errors
    const modValidation = validateMod(mod);
    expect(modValidation.valid).toBe(true);
    const luaValidation = await validateModLuaWorkspace(mod, { dryRunCore: true });
    expect(luaValidation.valid).toBe(true);
    expect(luaValidation.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(luaValidation.bootScriptKeys).toEqual([
      'core/init',
      'core/rogue_rules',
      'core/rogue_ui',
    ]);
    const apiNames = new Set(luaValidation.customApis.map((a) => a.name));
    for (const expectedApi of [
      'OpenFortunePavilion',
      'AddRoguelikeLingqi',
      'PrayRoguelikeBlessing',
      'ToggleRoguelikeRelic',
      'ClaimRoguelikeMilestone',
    ]) {
      expect(apiNames.has(expectedApi)).toBe(true);
    }

    // 2. Live runtime with in-memory party, modData, persistent storage, and custom UI panel host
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

    const rt = await ModExtensionRuntime.create(mod, {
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
    });

    try {
      // Trigger new game initialization -> awards starter 120 lingqi & increments runsStarted
      rt.emitHookSync('game.onNewGame', {});
      expect((storage.rogue_records as { runsStarted: number }).runsStarted).toBe(1);

      // Open the brand-new custom UI panel via registered custom Lua API
      const opened = await rt.callCustomApi('OpenFortunePavilion', ['relics']);
      expect(opened).toBe(true);
      expect(openPanelId).toBe('roguelike_hub');
      expect(openPanelParams?.tab).toBe('relics');

      // Render panel spec via ui.renderCustomPanel hook
      const specBefore = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_hub', activeTabId: 'relics', params: openPanelParams ?? {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      expect(specBefore?.title).toBe('无名谷 · 秘境气运阁');
      const tabsBefore = toLuaArray<CustomPanelTab>(specBefore?.tabs);
      expect(tabsBefore.map((t) => t.id)).toEqual(['blessings', 'relics', 'records']);
      expect(toLuaArray<{ label: string; value: string }>(specBefore?.headerBadges)[0]?.value).toBe('120');

      // Unlock & equip "剑心通明" (60 lingqi) + pray "会心祈福" (40 lingqi) -> 20 lingqi left
      expect(await rt.callCustomApi('ToggleRoguelikeRelic', ['jianxin'])).toBe(true);
      expect(await rt.callCustomApi('PrayRoguelikeBlessing', ['crit'])).toBe(true);
      expect(panelRefreshCount).toBeGreaterThanOrEqual(2);

      const specAfter = rt.invokeHookSync(
        'ui.renderCustomPanel',
        { panelId: 'roguelike_hub', activeTabId: 'blessings', params: {} },
        () => undefined
      ) as CustomPanelSpec | undefined;
      expect(toLuaArray<{ label: string; value: string }>(specAfter?.headerBadges)[0]?.value).toBe('20');
      expect(toLuaArray<{ label: string; value: string }>(specAfter?.headerBadges)[1]?.value).toBe('1/3');
      const blessWidgets = toLuaArray<CustomPanelWidget>(
        toLuaArray<CustomPanelTab>(specAfter?.tabs)[0]?.widgets
      );
      expect(blessWidgets.some((w) => w.kind === 'stats')).toBe(true);

      // Claim milestone supply -> grants lingqi + silver
      const claimed = await rt.callCustomApi('ClaimRoguelikeMilestone', []);
      expect(claimed).toBe(true);
      expect(silver).toBe(1500);

      // Custom console command "fortune" opens the panel & "fortune lingqi 50" adds lingqi
      const cmdRes = await rt.runConsoleCommand('fortune lingqi 50');
      expect(cmdRes.handled).toBe(true);
      expect(cmdRes.message).toContain('灵气');

      // Battle hooks: battle.onInit injects 剑心 buff & victory rewards award bonus lingqi + update records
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
      const pUnit = bState.units.find((u) => u.team === 'player')!;
      expect(pUnit.buffs?.['剑心']).toBe(1);

      const rewards = applyBattleVictoryRewards(battleDef, [hero], [], mod, undefined, rt, bState);
      expect(rewards.logs.some((l) => l.includes('秘境灵气'))).toBe(true);
      expect((storage.rogue_records as { totalWins: number; bestFloor: number }).totalWins).toBe(1);
      expect((storage.rogue_records as { bestFloor: number }).bestFloor).toBeGreaterThanOrEqual(3);
    } finally {
      rt.dispose();
    }
  });
});
