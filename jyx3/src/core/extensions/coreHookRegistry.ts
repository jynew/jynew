import type { CoreHookSpec } from './coreHookTypes';

/**
 * Single Source of Truth for ALL official JYX3 MOD Core Hooks & Events.
 * Used by:
 * - `modExtensionRuntime.ts` (runtime registration validation)
 * - `luaValidator.ts` (static hook name checking & typo suggestions)
 * - `monacoLuaSetup.ts` (VS Code IntelliSense autocomplete & hover docs)
 * - `modAgentsDocs.ts` (auto-generated MOD `AGENTS.md` docs)
 */
export const CORE_HOOK_SPECS: readonly CoreHookSpec[] = [
  // ======================== RPG Core Hooks ========================
  {
    name: 'rpg.getLevelUpExp',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.getLevelUpExp", function(ctx, next) ... end)',
    ctxDescription: '{ level: number, role?: RoleInstance }',
    returnDescription: 'number（升到下一级所需经验）',
    description: '覆写角色升级所需经验曲线（例如突破 30 级后的自定义经验公式）。',
    example: `jyx3.hook("rpg.getLevelUpExp", function(ctx, next)
  if ctx.level <= 30 then
    return next(ctx)
  end
  return 60000 + 10000 * (ctx.level - 30)
end)`,
    jyx2Equivalent: 'RoleInstance.GetLevelUpExp',
  },
  {
    name: 'rpg.getMaxLevel',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.getMaxLevel", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance }',
    returnDescription: 'number（默认 30，可按被动武学/周目动态提升）',
    description: '覆写角色最高等级上限。',
    example: `jyx3.hook("rpg.getMaxLevel", function(ctx, next)
  local cap = next(ctx)
  if ctx.role.characterId == "0" then cap = cap + 10 end
  return cap
end)`,
    jyx2Equivalent: 'RoleInstance.CanLevelUp (max level)',
  },
  {
    name: 'rpg.canLevelUp',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.canLevelUp", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, maxLevel: number, expNeeded: number }',
    returnDescription: 'boolean',
    description: '覆写角色是否满足升级条件的判定逻辑。',
    example: `jyx3.hook("rpg.canLevelUp", function(ctx, next)
  return ctx.role.level < ctx.maxLevel and ctx.role.exp >= ctx.expNeeded
end)`,
    jyx2Equivalent: 'RoleInstance.CanLevelUp',
  },
  {
    name: 'rpg.onLevelUp',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onLevelUp", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, expNeeded: number }',
    returnDescription: '{ role: RoleInstance, logs?: string[] }',
    description: '覆写角色升级时的属性成长公式（生命/内力/攻防轻/兵器值/满状态回复等）。',
    example: `jyx3.hook("rpg.onLevelUp", function(ctx, next)
  local res = next(ctx)
  if res.role.level > 40 then
    res.role.attack = res.role.attack + 4
    res.role.defence = res.role.defence + 4
  end
  return res
end)`,
    jyx2Equivalent: 'RoleInstance.LevelUp',
  },
  {
    name: 'rpg.limitAttrs',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.limitAttrs", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, inParty: boolean }',
    returnDescription: 'RoleInstance（裁剪属性上限后的角色对象）',
    description: '覆写角色各项属性上限限制（如突破 999 血内、特殊天赋双倍御剑等）。',
    example: `jyx3.hook("rpg.limitAttrs", function(ctx, next)
  local r = ctx.role
  r.maxHp = math.max(1, math.min(9999, r.maxHp))
  r.hp = math.max(0, math.min(r.maxHp, r.hp))
  return r
end)`,
    jyx2Equivalent: 'RoleInstance.LimitAllAttrs',
  },
  {
    name: 'rpg.getEffectiveStats',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.getEffectiveStats", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, weapon?: ItemDef, armor?: ItemDef }',
    returnDescription: '{ attack, defence, qinggong, maxHp, maxMp, attackPoison }',
    description: '覆写角色装备与被动叠加后的有效战斗属性。',
    example: `jyx3.hook("rpg.getEffectiveStats", function(ctx, next)
  local eff = next(ctx)
  if ctx.role.armorId == "2246" then
    eff.qinggong = eff.qinggong + 30
  end
  return eff
end)`,
    jyx2Equivalent: 'RoleInstance effective attrs / GetRoleSpeed',
  },
  {
    name: 'rpg.canUseItem',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.canUseItem", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, item: ItemDef }',
    returnDescription: '{ ok: boolean, needsCastration?: boolean, reason?: string }',
    description: '覆写装备/秘籍/药品的使用与修炼前置条件判定。',
    example: `jyx3.hook("rpg.canUseItem", function(ctx, next)
  if ctx.item.type == "manual" and #ctx.role.skills >= 12 then
    return { ok = false, reason = "已学武功已达上限（12种）" }
  end
  return next(ctx)
end)`,
    jyx2Equivalent: 'RoleInstance.CanUseItem',
  },
  {
    name: 'rpg.onUseItem',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onUseItem", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, item: ItemDef, inBattle?: boolean }',
    returnDescription: '{ ok: boolean, role: RoleInstance, consumed: boolean, message: string, afterScript?: string }',
    description: '覆写物品使用/装备效果（如中毒减半回血、使用后触发自定义脚本 afterScript 等）。',
    example: `jyx3.hook("rpg.onUseItem", function(ctx, next)
  local res = next(ctx)
  if res.ok and ctx.item.type == "consumable" and ctx.role.poison > 50 then
    res.message = res.message .. "（中毒状态下药效减半）"
  end
  return res
end)`,
    jyx2Equivalent: 'RoleInstance.UseItem / MainUIPanel.OnUseItem',
  },
  {
    name: 'rpg.onUnequipItem',
    category: 'rpg',
    kind: 'event',
    signature: 'jyx3.on("rpg.onUnequipItem", function(ctx) ... end)',
    ctxDescription: '{ role: RoleInstance, item: ItemDef }',
    returnDescription: 'void',
    description: '当角色卸下武器、防具或秘籍时触发（可用于解除召唤兽绑定等）。',
    example: `jyx3.on("rpg.onUnequipItem", function(ctx)
  jyx3.log(ctx.role.name .. " 卸下了 " .. ctx.item.name)
end)`,
    jyx2Equivalent: 'RoleInstance.UnequipItem',
  },
  {
    name: 'rpg.onLearnMagic',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onLearnMagic", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, skillId: string, maxSkills: number }',
    returnDescription: '{ ok: boolean, role: RoleInstance, reason?: string, log?: string }',
    description: '覆写角色学习或升级武功时的逻辑与武功槽位上限。',
    example: `jyx3.hook("rpg.onLearnMagic", function(ctx, next)
  ctx.maxSkills = 12
  return next(ctx)
end)`,
    jyx2Equivalent: 'RoleInstance.LearnMagic',
  },
  {
    name: 'rpg.onCraftItem',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onCraftItem", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, manual: ItemDef, inventory: InventoryEntry[] }',
    returnDescription: '{ role: RoleInstance, craftedItems: table[], logs: string[] }',
    description: '覆写修炼秘籍附带的炼制/制造物品循环逻辑（如单次批量炼制多次且保留剩余经验）。',
    example: `jyx3.hook("rpg.onCraftItem", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'RoleInstance.LianZhiItem',
  },
  {
    name: 'rpg.onRollProtagonist',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onRollProtagonist", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, charDef: CharacterDef, customName?: string, useJyx2Bounds: boolean }',
    returnDescription: 'RoleInstance',
    description: '覆写新游戏开局随机属性生成规则（如多周目先天加成、内力属性随机等）。',
    example: `jyx3.hook("rpg.onRollProtagonist", function(ctx, next)
  local role = next(ctx)
  if (jyx3.storage.get("zhoumu", 0) or 0) > 0 then
    role.iq = math.max(role.iq, 80)
  end
  return role
end)`,
    jyx2Equivalent: 'GameMainMenu.DoGeneratePlayerRole / GenerateRamdomPro',
  },
  {
    name: 'rpg.getMovePoints',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.getMovePoints", function(ctx, next) ... end)',
    ctxDescription: '{ unit: BattleUnit, role: RoleInstance }',
    returnDescription: 'number（本回合可移动格数）',
    description: '覆写战斗单位的移动力计算（如断筋/力竭归零、神行鞋+10、被动锁20格等）。',
    example: `jyx3.hook("rpg.getMovePoints", function(ctx, next)
  if jyx3.battle.hasBuff(ctx.unit.unitId, "DUAN_JIN") then
    return 0
  end
  local mv = next(ctx)
  if ctx.role.armorId == "2246" then mv = mv + 10 end
  return mv
end)`,
    jyx2Equivalent: 'RoleInstance.GetMoveAbility',
  },
  {
    name: 'rpg.getActionRange',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.getActionRange", function(ctx, next) ... end)',
    ctxDescription: '{ mode: "heal"|"depoison"|"use_poison"|"anqi", ability: number, unit?: BattleUnit }',
    returnDescription: 'number（施放格数上限）',
    description: '覆写医疗、解毒、用毒、暗器的施展范围公式（如限制最大 10 格）。',
    example: `jyx3.hook("rpg.getActionRange", function(ctx, next)
  return math.min(10, next(ctx))
end)`,
    jyx2Equivalent: 'HealSkillCastInstance.GetCastSize / AnqiSkillCastInstance.GetCastSize',
  },
  {
    name: 'rpg.onRestParty',
    category: 'rpg',
    kind: 'override',
    signature: 'jyx3.hook("rpg.onRestParty", function(ctx, next) ... end)',
    ctxDescription: '{ party: RoleInstance[], mode: "rest"|"restFight"|"restTeam" }',
    returnDescription: 'RoleInstance[]',
    description: '覆写场景/客栈/软体之星休息时的全队恢复逻辑。',
    example: `jyx3.hook("rpg.onRestParty", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.Rest / RestTeam',
  },

  // ======================== Battle Core Hooks ========================
  {
    name: 'battle.onInit',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onInit", function(ctx, next) ... end)',
    ctxDescription: '{ battleDef: BattleDef, state: BattleState }',
    returnDescription: 'BattleState（可追加召唤单位、初始 Buff 或改写行动队列）',
    description: '战场初始化完成时触发，可为角色附加首回合 Buff、增强召唤兽属性或调整队列。',
    example: `jyx3.hook("battle.onInit", function(ctx, next)
  local st = next(ctx)
  for _, u in ipairs(st.units) do
    u.buffs = u.buffs or {}
    if u.team == "player" then
      u.buffs.SHOU_HUI_HE = 1
    end
  end
  return st
end)`,
    jyx2Equivalent: 'BattleFieldModel.InitBattleModel',
  },
  {
    name: 'battle.sortTurnOrder',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.sortTurnOrder", function(ctx, next) ... end)',
    ctxDescription: '{ units: BattleUnit[], round: number }',
    returnDescription: 'string[]（按先后顺序排列的 unitId 列表）',
    description: '覆写每回合的集气/轻功行动顺序排序逻辑。',
    example: `jyx3.hook("battle.sortTurnOrder", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'SortBattleRoles',
  },
  {
    name: 'battle.onTurnStart',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onTurnStart", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit }',
    returnDescription: '{ state?: BattleState, skipTurn?: boolean, skipText?: string, popups?: CombatPopup[], logs?: string[] }',
    description: '单位回合开始时触发：可实现点穴/龟息跳过回合、清理回合前 Buff、覆写内伤/中毒扣血。',
    example: `jyx3.hook("battle.onTurnStart", function(ctx, next)
  local res = next(ctx)
  local buffs = ctx.unit.buffs or {}
  if (buffs.DIANXUE or 0) > 0 then
    buffs.DIANXUE = nil
    res.skipTurn = true
    res.skipText = "点穴跳过回合"
  end
  return res
end)`,
    jyx2Equivalent: 'BattleFieldModel.GetNextActiveRole / StartOfTurn',
  },
  {
    name: 'battle.onTurnEnd',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onTurnEnd", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit, wasWaiting: boolean }',
    returnDescription: '{ state?: BattleState, extraTurnUnitId?: string, popups?: CombatPopup[], logs?: string[] }',
    description: '单位行动结束时触发：可实现回合末自动回血回内、灼烧掉血、清临时 Buff 以及强制再动（额外回合不乱序）。',
    example: `jyx3.hook("battle.onTurnEnd", function(ctx, next)
  local res = next(ctx)
  if not ctx.wasWaiting and ctx.unit.alive then
    local buffs = ctx.unit.buffs or {}
    if (buffs.ZHUO_SHAO or 0) > 0 then
      local dmg = math.max(1, math.floor(ctx.unit.role.maxHp / 10))
      ctx.unit.role.hp = math.max(1, ctx.unit.role.hp - dmg)
      res.popups = res.popups or {}
      table.insert(res.popups, { col = ctx.unit.col, row = ctx.unit.row, text = "灼烧-" .. dmg, tone = "poison" })
    end
  end
  return res
end)`,
    jyx2Equivalent: 'BattleFieldModel.OnActioned',
  },
  {
    name: 'battle.getUsableSkills',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.getUsableSkills", function(ctx, next) ... end)',
    ctxDescription: '{ unit: BattleUnit, skills: RoleSkillInstance[] }',
    returnDescription: 'RoleSkillInstance[]（过滤/改造后的可施展武学列表）',
    description: '过滤战斗菜单与 AI 可选武功列表（例如隐藏被动内功 damageType == 10 或分身禁招）。',
    example: `jyx3.hook("battle.getUsableSkills", function(ctx, next)
  local list = next(ctx)
  local out = {}
  for _, sk in ipairs(list) do
    local def = jyx3.data.skills[sk.skillId]
    if not def or def.damageType ~= 10 then
      table.insert(out, sk)
    end
  end
  return out
end)`,
    jyx2Equivalent: 'RoleInstance.GetSkillsList',
  },
  {
    name: 'battle.getExtraAttack',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.getExtraAttack", function(ctx, next) ... end)',
    ctxDescription: '{ caster: BattleUnit, skill: SkillDef, weapon?: ItemDef, armor?: ItemDef }',
    returnDescription: 'number（额外攻击加成）',
    description: '覆写武器与特定武学之间的羁绊/套装额外攻击加成。',
    example: `jyx3.hook("battle.getExtraAttack", function(ctx, next)
  if ctx.weapon and ctx.weapon.id == "2282" and ctx.skill.id == "1019" then
    return 1500
  end
  return next(ctx)
end)`,
    jyx2Equivalent: 'RoleInstance.GetExtraAttack',
  },
  {
    name: 'battle.getSkillCoverCells',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.getSkillCoverCells", function(ctx, next) ... end)',
    ctxDescription: '{ casterPos: GridCoord, targetPos: GridCoord, skill: SkillDef, skillLevel: number, cells: GridCoord[] }',
    returnDescription: 'GridCoord[]',
    description: '覆写武学覆盖格子集合（如修正线型/十字覆盖中心点，或被动扩大范围）。',
    example: `jyx3.hook("battle.getSkillCoverCells", function(ctx, next)
  local cells = next(ctx)
  if ctx.skill.coverType == "CROSS" then
    table.insert(cells, { col = ctx.targetPos.col, row = ctx.targetPos.row })
  end
  return cells
end)`,
    jyx2Equivalent: 'RangeLogic.GetSkillCoverBlocks',
  },
  {
    name: 'battle.beforeSkillCast',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.beforeSkillCast", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit, skillId: string, targetPos: GridCoord, isExtraCast: boolean }',
    returnDescription: '{ cancel?: boolean, reason?: string, skillId?: string, targetPos?: GridCoord }',
    description: '武学施放前拦截：可动态替换施放武学（如无相神功随机替招）或阻止施放。',
    example: `jyx3.hook("battle.beforeSkillCast", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'BattleActionUIPanel.OnBlockConfirmed',
  },
  {
    name: 'battle.calcSkillDamage',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.calcSkillDamage", function(ctx, next) ... end)',
    ctxDescription: '{ caster: BattleUnit, target: BattleUnit, skill: SkillDef, skillLevel: number, baseDamage: number, isEstimate: boolean }',
    returnDescription: 'number | { damage, popupText?, popupTone?, dodged?, immune?, reflectDamage?, lifestealHp?, extraPopups?, logs? }',
    description: '覆写伤害公式与暴击/闪避/免疫/真伤/反伤/吸血/抵挡表现与自定义飘字。',
    example: `jyx3.hook("battle.calcSkillDamage", function(ctx, next)
  local base = next(ctx)
  local dmg = type(base) == "table" and base.damage or base
  if not ctx.isEstimate and math.random(1, 100) <= 25 then
    local crit = math.floor(dmg * 1.5)
    return { damage = crit, popupText = "暴击-" .. crit, popupTone = "damage" }
  end
  return dmg
end)`,
    jyx2Equivalent: 'SkillCastResult / BattleRole.ShowDamage',
  },
  {
    name: 'battle.afterSkillHit',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.afterSkillHit", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, caster: BattleUnit, target: BattleUnit, skill: SkillDef, skillLevel: number, damage: number, killed: boolean, isExtraCast: boolean }',
    returnDescription: '{ state?: BattleState, popups?: CombatPopup[], logs?: string[] }',
    description: '武学命中结算后触发：处理追击 Buff、受伤清 Buff、反伤/吸血后续、自动吃药等。',
    example: `jyx3.hook("battle.afterSkillHit", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'SkillCastResult.Run / SkillCastHelper.ExecuteBeHit',
  },
  {
    name: 'battle.onCastMp',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onCastMp", function(ctx, next) ... end)',
    ctxDescription: '{ caster: BattleUnit, skill: SkillDef, skillLevel: number, needMp: number, expGot: number, skillExpGain: number }',
    returnDescription: '{ needMp?: number, expGot?: number, skillExpGain?: number, logs?: string[] }',
    description: '覆写出招耗内、出招获得经验与武功熟练度增长（如禁止特定武功空挥升级）。',
    example: `jyx3.hook("battle.onCastMp", function(ctx, next)
  local res = next(ctx)
  if ctx.skill.id == "1351" then res.skillExpGain = 0 end
  return res
end)`,
    jyx2Equivalent: 'SkillCastInstance.CastMP',
  },
  {
    name: 'battle.canDoubleAttack',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.canDoubleAttack", function(ctx, next) ... end)',
    ctxDescription: '{ caster: BattleUnit, skill: SkillDef, state: BattleState }',
    returnDescription: 'boolean（是否触发左右互搏二连击）',
    description: '覆写左右互搏 / 双击触发条件（支持武器、Buff、满血被动、概率等）。',
    example: `jyx3.hook("battle.canDoubleAttack", function(ctx, next)
  if next(ctx) then return true end
  if ctx.caster.role.weaponId == "2219" then return true end
  return false
end)`,
    jyx2Equivalent: 'BattleLoop.Zuoyouhubo',
  },
  {
    name: 'battle.onRest',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onRest", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit }',
    returnDescription: '{ state?: BattleState, popups?: CombatPopup[], logs?: string[] }',
    description: '覆写战斗中「休息」动作的体力/生命/内力/内伤恢复逻辑（如以逸待劳全满）。',
    example: `jyx3.hook("battle.onRest", function(ctx, next)
  local res = next(ctx)
  return res
end)`,
    jyx2Equivalent: 'RoleInstance.OnRest',
  },
  {
    name: 'battle.onUnitDeath',
    category: 'battle',
    kind: 'event',
    signature: 'jyx3.on("battle.onUnitDeath", function(ctx) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit, killer?: BattleUnit }',
    returnDescription: 'void',
    description: '战场单位阵亡时触发（清理状态、触发亡语或记录击杀）。',
    example: `jyx3.on("battle.onUnitDeath", function(ctx)
  jyx3.log(ctx.unit.role.name .. " 已阵亡")
end)`,
    jyx2Equivalent: 'BattleFieldModel dead cleanup',
  },
  {
    name: 'battle.onVictoryRewards',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.onVictoryRewards", function(ctx, next) ... end)',
    ctxDescription: '{ battleDef: BattleDef, party: RoleInstance[], inventory: InventoryEntry[], unitExpBonus: table }',
    returnDescription: '{ party: RoleInstance[], inventory: InventoryEntry[], silverGain: number, logs: string[] }',
    description: '覆写战后经验分配、升级循环、秘籍修炼与炼制结算逻辑。',
    example: `jyx3.hook("battle.onVictoryRewards", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'BattleManager.CalExpGot',
  },
  {
    name: 'battle.decideAI',
    category: 'battle',
    kind: 'override',
    signature: 'jyx3.hook("battle.decideAI", function(ctx, next) ... end)',
    ctxDescription: '{ state: BattleState, unit: BattleUnit }',
    returnDescription: '{ moveTo?: GridCoord, skillId?: string, targetPos?: GridCoord, actionKind?: string, rest: boolean }',
    description: '覆写敌方或自动战斗 AI 决策逻辑。',
    example: `jyx3.hook("battle.decideAI", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'AIManager',
  },

  // ======================== Lua Bridge Hooks ========================
  {
    name: 'bridge.addItem',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.addItem", function(ctx, next) ... end)',
    ctxDescription: '{ itemId: number, count: number, showHint: boolean }',
    returnDescription: 'void',
    description: '拦截剧情脚本的 AddItem / AddItemWithoutHint（如记录冒险日志或转换货币）。',
    example: `jyx3.hook("bridge.addItem", function(ctx, next)
  next(ctx)
  local it = jyx3.data.items[tostring(ctx.itemId)]
  jyx3.state.appendLog("物品变更：" .. (it and it.name or ctx.itemId) .. " x" .. ctx.count)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.AddItem',
  },
  {
    name: 'bridge.addAttr',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.addAttr", function(ctx, next) ... end)',
    ctxDescription: '{ roleId: number, attrName: string, delta: number, dispName: string }',
    returnDescription: 'void',
    description: '拦截剧情属性修改 AddAttr（如自定义提示文案、记录日志或套用上限）。',
    example: `jyx3.hook("bridge.addAttr", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.AddAttr',
  },
  {
    name: 'bridge.addEthics',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.addEthics", function(ctx, next) ... end)',
    ctxDescription: '{ delta: number }',
    returnDescription: 'void',
    description: '拦截 AddEthics（例如邪线允许负品德下限）。',
    example: `jyx3.hook("bridge.addEthics", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.AddEthics',
  },
  {
    name: 'bridge.addRepute',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.addRepute", function(ctx, next) ... end)',
    ctxDescription: '{ delta: number }',
    returnDescription: 'void',
    description: '拦截 AddRepute 声望变动。',
    example: `jyx3.hook("bridge.addRepute", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.AddRepute',
  },
  {
    name: 'bridge.join',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.join", function(ctx, next) ... end)',
    ctxDescription: '{ roleId: number, showHint: boolean }',
    returnDescription: 'void',
    description: '拦截角色入队 Join / JoinWithoutHint。',
    example: `jyx3.hook("bridge.join", function(ctx, next)
  next(ctx)
  local ch = jyx3.data.characters[tostring(ctx.roleId)]
  if ch then jyx3.state.appendLog(ch.name .. "加入队伍") end
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.Join',
  },
  {
    name: 'bridge.leave',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.leave", function(ctx, next) ... end)',
    ctxDescription: '{ roleId: number, showHint: boolean }',
    returnDescription: 'void',
    description: '拦截角色离队 Leave / LeaveWithoutHint。',
    example: `jyx3.hook("bridge.leave", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.Leave',
  },
  {
    name: 'bridge.dead',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.dead", function(ctx, next) ... end)',
    ctxDescription: '{}',
    returnDescription: 'void',
    description: '拦截主角阵亡 / GameOver 触发逻辑。',
    example: `jyx3.hook("bridge.dead", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.Dead',
  },
  {
    name: 'bridge.showEndScene',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.showEndScene", function(ctx, next) ... end)',
    ctxDescription: '{}',
    returnDescription: 'void',
    description: '拦截通关结局演出（例如通关自动写入多周目继承数据）。',
    example: `jyx3.hook("bridge.showEndScene", function(ctx, next)
  local zm = jyx3.storage.get("zhoumu", 0) or 0
  jyx3.storage.set("zhoumu", zm + 1)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.jyx2_ShowEndScene',
  },
  {
    name: 'bridge.talk',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.talk", function(ctx, next) ... end)',
    ctxDescription: '{ roleId: number, content: string, talkName?: string, talkType?: number }',
    returnDescription: 'void',
    description: '拦截剧情对话 Talk（如动态替换角色名字/头像或文本占位符）。',
    example: `jyx3.hook("bridge.talk", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'ChatUIPanel.ShowCharacter / GetRoleName',
  },
  {
    name: 'bridge.tryBattle',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.tryBattle", function(ctx, next) ... end)',
    ctxDescription: '{ battleId: number }',
    returnDescription: 'boolean（是否胜利）',
    description: '拦截剧情触发的 TryBattle 战斗调用。',
    example: `jyx3.hook("bridge.tryBattle", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.TryBattle',
  },
  {
    name: 'bridge.openScene',
    category: 'bridge',
    kind: 'override',
    signature: 'jyx3.hook("bridge.openScene", function(ctx, next) ... end)',
    ctxDescription: '{ sceneId: number }',
    returnDescription: 'void',
    description: '拦截大地图解锁场景 OpenScene。',
    example: `jyx3.hook("bridge.openScene", function(ctx, next)
  next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2LuaBridge.OpenScene',
  },

  // ======================== Game Lifecycle & Console ========================
  {
    name: 'game.onNewGame',
    category: 'game',
    kind: 'event',
    signature: 'jyx3.on("game.onNewGame", function(ctx) ... end)',
    ctxDescription: '{ sceneId: string, partySize: number }',
    returnDescription: 'void',
    description: '新游戏开局初始化完成后触发（可用于应用多周目继承或初始化自定义 modData）。',
    example: `jyx3.on("game.onNewGame", function(ctx)
  jyx3.state.setModData("battleCount", 0)
end)`,
    jyx2Equivalent: 'GameMainMenu.OnNewGame',
  },
  {
    name: 'game.onSave',
    category: 'game',
    kind: 'override',
    signature: 'jyx3.hook("game.onSave", function(ctx, next) ... end)',
    ctxDescription: '{ slotId: string, label: string }',
    returnDescription: '{ label?: string }',
    description: '存档写入前触发，可附加或同步自定义存档数据。',
    example: `jyx3.hook("game.onSave", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'GameRuntimeData.SaveToFile',
  },
  {
    name: 'game.onLoad',
    category: 'game',
    kind: 'event',
    signature: 'jyx3.on("game.onLoad", function(ctx) ... end)',
    ctxDescription: '{ slotId: string, sceneId: string }',
    returnDescription: 'void',
    description: '读档完成后触发（可恢复全局常量、刷新战斗速度、清理临时状态）。',
    example: `jyx3.on("game.onLoad", function(ctx)
  jyx3.log("已载入存档：" .. ctx.slotId)
end)`,
    jyx2Equivalent: 'StoryEngine.DoLoadGame',
  },
  {
    name: 'game.formatSaveSummary',
    category: 'game',
    kind: 'override',
    signature: 'jyx3.hook("game.formatSaveSummary", function(ctx, next) ... end)',
    ctxDescription: '{ slotId: string, summary: string }',
    returnDescription: 'string（存档槽位显示标题）',
    description: '自定义存档槽位摘要信息（如追加难度、周目数）。',
    example: `jyx3.hook("game.formatSaveSummary", function(ctx, next)
  local s = next(ctx)
  local zm = jyx3.storage.get("zhoumu", 0) or 0
  return zm > 0 and (s .. " · 周目" .. (zm + 1)) or s
end)`,
    jyx2Equivalent: 'GameRuntimeData.GenerateSaveSummaryInfo',
  },
  {
    name: 'game.onBeforeTeleport',
    category: 'game',
    kind: 'override',
    signature: 'jyx3.hook("game.onBeforeTeleport", function(ctx, next) ... end)',
    ctxDescription: '{ fromSceneId: string, toSceneId: string, fromIsWorldMap: boolean, force: boolean }',
    returnDescription: '{ allow: boolean, reason?: string }',
    description: '场景传送前拦截（如高难度禁用小地图传送，或离大地图前自动存档）。',
    example: `jyx3.hook("game.onBeforeTeleport", function(ctx, next)
  if ctx.fromIsWorldMap then
    jyx3.state.autoSave()
  end
  return next(ctx)
end)`,
    jyx2Equivalent: 'MapTeleportor.DoTransport / JYX2DebugPanel.OnChangeScene',
  },
  {
    name: 'game.onAfterTeleport',
    category: 'game',
    kind: 'event',
    signature: 'jyx3.on("game.onAfterTeleport", function(ctx) ... end)',
    ctxDescription: '{ fromSceneId: string, toSceneId: string }',
    returnDescription: 'void',
    description: '场景传送完成后触发。',
    example: `jyx3.on("game.onAfterTeleport", function(ctx)
  jyx3.log("进入场景 " .. ctx.toSceneId)
end)`,
  },
  {
    name: 'console.onCommand',
    category: 'console',
    kind: 'override',
    signature: 'jyx3.hook("console.onCommand", function(ctx, next) ... end)',
    ctxDescription: '{ raw: string, cmd: string, args: string[] }',
    returnDescription: '{ handled: boolean, closeConsole?: boolean, message?: string }',
    description: '拦截或禁用控制台指令（如高难度禁用控制台、解锁作弊口令等）。',
    example: `jyx3.hook("console.onCommand", function(ctx, next)
  if ctx.raw == "DALL" then
    jyx3.state.setFlagInt("console_unlocked", 1)
    return { handled = true, message = "已解锁调试模式" }
  end
  return next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2Console.RunConsoleCommand',
  },

  // ======================== Data-Driven UI Hooks ========================
  {
    name: 'ui.getRolePanelExtra',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getRolePanelExtra", function(ctx, next) ... end)',
    ctxDescription: '{ role: RoleInstance, inBattle: boolean }',
    returnDescription: '{ extraLines?: string[], tabs?: { id, title, lines }[], actions?: { id, label, actionApi, disabled? }[], maxSkillCount?: number, skillNotes?: table }',
    description: '为侠客属性面板扩展额外词条、被动/周目分栏页签以及自定义快捷按钮（如一键传功）。',
    example: `jyx3.hook("ui.getRolePanelExtra", function(ctx, next)
  return {
    extraLines = { "体质 " .. tostring(ctx.role.hpInc) },
    tabs = {
      { id = "passive", title = "被动天赋", lines = { "剑心通明：御剑伤害 +20%" } }
    }
  }
end)`,
    jyx2Equivalent: 'XiakeUIPanel.GetInfoText / GetSkillText / OnCreate',
  },
  {
    name: 'ui.getItemDescription',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getItemDescription", function(ctx, next) ... end)',
    ctxDescription: '{ item: ItemDef, role?: RoleInstance }',
    returnDescription: 'string（支持 <color=#hex> 富文本）',
    description: '自定义物品详情/说明格式化文本。',
    example: `jyx3.hook("ui.getItemDescription", function(ctx, next)
  local base = next(ctx)
  return base
end)`,
    jyx2Equivalent: 'UIHelper.GetItemDesText',
  },
  {
    name: 'ui.getItemNameColor',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getItemNameColor", function(ctx, next) ... end)',
    ctxDescription: '{ item: ItemDef }',
    returnDescription: 'string（CSS 颜色值，如 "#A564DB" / "#FFA700"）',
    description: '自定义背包中物品/秘籍的名称颜色（如按阴阳内力属性区分）。',
    example: `jyx3.hook("ui.getItemNameColor", function(ctx, next)
  if ctx.item.type == "manual" then
    if ctx.item.needMpType == "yin" then return "#A564DB" end
    if ctx.item.needMpType == "yang" then return "#FFA700" end
  end
  return next(ctx)
end)`,
    jyx2Equivalent: 'Jyx2ItemUI.GetItemNameColorStr',
  },
  {
    name: 'ui.getBattleHudExtra',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getBattleHudExtra", function(ctx, next) ... end)',
    ctxDescription: '{ battle: BattleState, activeUnit?: BattleUnit }',
    returnDescription: '{ badges?: { label, value, color? }[], unitBadges?: table<unitId, string[]>, activeHurtText?: string, hpColor?: string }',
    description: '为战棋 HUD 扩展战场信息徽章（如敌我武常总计、单位 Buff 标签、自定义受伤血色）。',
    example: `jyx3.hook("ui.getBattleHudExtra", function(ctx, next)
  return {
    badges = { { label = "回合", value = tostring(ctx.battle.round), color = "#FFDB00" } }
  }
end)`,
    jyx2Equivalent: 'BattleMainUIPanel.ShowRole / HUDItem.UpdateHpColor / RoleInstance.GetHPColor1',
  },
  {
    name: 'ui.getMainHudExtra',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getMainHudExtra", function(ctx, next) ... end)',
    ctxDescription: '{ sceneId: string, sceneName: string, pinde: number, shengwang: number }',
    returnDescription: '{ statusText?: string, difficultyBadge?: string, quickButtons?: { id, label, actionApi }[] }',
    description: '为探索主界面 HUD 扩展品德/声望/难度/周目显示及快捷按钮（如快捷马车、帐篷）。',
    example: `jyx3.hook("ui.getMainHudExtra", function(ctx, next)
  return {
    statusText = "品德 " .. ctx.pinde .. " · 声望 " .. ctx.shengwang,
    difficultyBadge = "普通",
  }
end)`,
    jyx2Equivalent: 'MainUIPanel.RefreshDynamic / OnCreate',
  },
  {
    name: 'ui.getShopConfig',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getShopConfig", function(ctx, next) ... end)',
    ctxDescription: '{ shopId: string, shopName: string, silver: number }',
    returnDescription: '{ title?: string, currencyLabel?: string, currencyAmount?: number, items?: { itemId, price, stock }[], customBuyApi?: string }',
    description: '自定义特殊商店（如灵气/积分商店的货币显示、动态货架与购买回调 API）。',
    example: `jyx3.hook("ui.getShopConfig", function(ctx, next)
  return next(ctx)
end)`,
    jyx2Equivalent: 'ShopUIPanel.LoadShopItems / RefreshMoney / OnConfirmClick',
  },
  {
    name: 'ui.getVersionBanner',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.getVersionBanner", function(ctx, next) ... end)',
    ctxDescription: '{ modId: string, modName: string, version: string }',
    returnDescription: '{ text?: string, extraButtons?: { id, label, actionApi }[] }',
    description: '自定义标题界面版本号文案与扩展按钮（如「开始周目N」）。',
    example: `jyx3.hook("ui.getVersionBanner", function(ctx, next)
  return { text = ctx.modName .. " v" .. ctx.version }
end)`,
    jyx2Equivalent: 'GameInfoPanel.OnShowPanel / GameMainMenu.OnShowPanel',
  },
  {
    name: 'ui.renderCustomPanel',
    category: 'ui',
    kind: 'override',
    signature: 'jyx3.hook("ui.renderCustomPanel", function(ctx, next) ... end)',
    ctxDescription: '{ panelId: string, activeTabId?: string, params?: table, runtime?: GameRuntimeState, battle?: BattleState }',
    returnDescription: 'CustomPanelSpec ({ id, title, subtitle?, size?, headerBadges?, tabs?: { id, title, badge?, widgets }[], widgets?, footerActions? }) | nil',
    description: '声明式渲染 MOD 自定义 UI 面板（配合 jyx3.ui.openPanel(panelId, params) 打开，按钮点击自动调用自定义 Lua API 并实时刷新面板）。',
    example: `jyx3.hook("ui.renderCustomPanel", function(ctx, next)
  if ctx.panelId == "my_panel" then
    return {
      id = "my_panel",
      title = "江湖秘阁",
      widgets = {
        { kind = "banner", title = "欢迎光临", subtitle = "通过 Lua 声明式构建全新 UI 面板" },
      },
    }
  end
  return next(ctx)
end)`,
    jyx2Equivalent: '自定义 Unity Prefab / UIPanel + GameObject.Find 动态装配',
  },
] as const;

export const CORE_HOOK_MAP: ReadonlyMap<string, CoreHookSpec> = new Map(
  CORE_HOOK_SPECS.map((spec) => [spec.name, spec])
);

export const CORE_HOOK_NAMES: readonly string[] = CORE_HOOK_SPECS.map((s) => s.name);

export function isKnownCoreHook(name: string): boolean {
  return CORE_HOOK_MAP.has(name);
}

/**
 * Computes Levenshtein distance to offer helpful "Did you mean?" hints in editor diagnostics.
 */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j];
  }
  return prev[n];
}

export function suggestClosestHookName(unknownName: string): string | null {
  let best: string | null = null;
  let bestDist = Infinity;
  const lower = unknownName.toLowerCase();
  for (const name of CORE_HOOK_NAMES) {
    const d = levenshtein(lower, name.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = name;
    }
  }
  return best && bestDist <= Math.max(4, Math.floor(unknownName.length * 0.45)) ? best : null;
}

/**
 * Classifies a Lua script key into its architectural role inside a JYX3 MOD.
 */
export type LuaScriptRole = 'core' | 'lib' | 'event';

export function isAutoCoreScriptKey(scriptKey: string): boolean {
  const norm = scriptKey.replace(/\\/g, '/').replace(/^\/+/, '');
  return norm.startsWith('core/') && !norm.startsWith('core/lib/');
}

export function isLibScriptKey(scriptKey: string): boolean {
  const norm = scriptKey.replace(/\\/g, '/').replace(/^\/+/, '');
  return norm.startsWith('lib/') || norm.startsWith('core/lib/');
}

export function classifyLuaScriptRole(
  scriptKey: string,
  coreScripts?: readonly string[]
): LuaScriptRole {
  if (coreScripts && coreScripts.includes(scriptKey)) return 'core';
  if (isAutoCoreScriptKey(scriptKey)) return 'core';
  if (isLibScriptKey(scriptKey)) return 'lib';
  return 'event';
}

/**
 * Resolves the deterministic boot load order for MOD Core Extension scripts:
 * 1. Explicit `mod.coreScripts` entries (in exact manifest order, if present in `luaScripts`).
 * 2. Auto-discovered `core/*.lua` scripts (excluding `core/lib/*`), placing `core/init`, `core/main`, `core/index` first.
 */
export function resolveBootCoreScriptKeys(
  luaScripts: Record<string, string> | undefined,
  coreScripts?: readonly string[]
): string[] {
  if (!luaScripts) return [];
  const existing = new Set(Object.keys(luaScripts));
  const result: string[] = [];
  const seen = new Set<string>();

  for (const key of coreScripts ?? []) {
    if (existing.has(key) && !seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }

  const autoKeys = Object.keys(luaScripts)
    .filter((k) => !seen.has(k) && isAutoCoreScriptKey(k))
    .sort((a, b) => {
      const rank = (k: string) => {
        if (k === 'core/init' || k === 'core/index' || k === 'core/main') return 0;
        if (k === 'core/api' || k === 'core/apis') return 1;
        return 2;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    });

  for (const k of autoKeys) {
    seen.add(k);
    result.push(k);
  }

  return result;
}
