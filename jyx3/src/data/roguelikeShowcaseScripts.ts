import type { ModPackage } from '../core/schema/modSchema';

/**
 * Official JYX3 Core Extension + Custom Lua API + Declarative Custom UI Panel showcase
 * bundled into `xiastart-roguelike` (无限肉鸽武侠 DEMO).
 *
 * Demonstrates:
 * - Modular `scripts/lib/rogue_data.lua` loaded via virtual `require("lib/rogue_data")`
 * - Auto-boot `scripts/core/init.lua`, `core/rogue_rules.lua`, `core/rogue_ui.lua`
 * - Brand-new interactive 3-tab Custom UI Panel:「无名谷 · 秘境气运阁」(`jyx3.ui.openPanel` + `ui.renderCustomPanel`)
 * - 5 custom global Lua APIs (`jyx3.api.register`) + custom console command (`fortune`)
 * - Live RPG/Battle/Bridge/UI hooks (`rpg.getMovePoints`, `rpg.limitAttrs`, `battle.onInit`,
 *   `battle.calcSkillDamage`, `battle.onUnitDeath`, `battle.onTurnEnd`, `battle.onVictoryRewards`,
 *   `bridge.addItem`, `ui.getMainHudExtra`, `ui.getBattleHudExtra`, `ui.getRolePanelExtra`, `ui.getVersionBanner`)
 * - Save-scoped `jyx3.state.getModData`/`setModData` + cross-save `jyx3.storage` records
 */

export const ROGUELIKE_CORE_SCRIPT_ORDER = [
  'core/init',
  'core/rogue_rules',
  'core/rogue_ui',
] as const;

export const ROGUELIKE_SHOWCASE_SCRIPTS: Record<string, string> = {
  'lib/rogue_data': `-- JYX3 无限肉鸽核心扩展：共享数据与 Build 计算模块
-- 其他核心脚本与剧情脚本均可通过 require("lib/rogue_data") 复用

local M = {}

M.MAX_EQUIPPED_RELICS = 3
M.STARTER_LINGQI = 120

-- 六大武道肉鸽秘宝（最多同时装备 3 件，影响真实战棋计算与 UI 展示）
M.RELICS = {
  {
    id = "jianxin",
    name = "剑心通明",
    subtitle = "暴击流核心秘宝",
    cost = 60,
    buffName = "剑心",
    tags = { "暴击+22%", "会心倍伤" },
    desc = "全队暴击率额外提升 <color=#FFDB00>+22%</color>，触发暴击时伤害提升至 <color=#FF7875>1.65倍</color>。",
  },
  {
    id = "xixue",
    name = "嗜血战意",
    subtitle = "续航反打秘宝",
    cost = 70,
    buffName = "嗜血",
    tags = { "吸血22%", "高额回复" },
    desc = "每次招式命中敌人时，将造成伤害的 <color=#4ADE80>22%</color> 转化为自身生命回复。",
  },
  {
    id = "fanshang",
    name = "金钟反震",
    subtitle = "护体反伤秘宝",
    cost = 65,
    buffName = "反震",
    tags = { "反伤25%", "前排克星" },
    desc = "受到敌方招式攻击时，将 <color=#FB923C>25%</color> 的伤害以真气震荡反弹给攻击者。",
  },
  {
    id = "shenxing",
    name = "神行无影",
    subtitle = "轻功机动秘宝",
    cost = 55,
    buffName = "神行",
    tags = { "移动+2", "先手走位" },
    desc = "全队战棋移动距离永久 <color=#38BDF8>+2 格</color>，更容易抢占有利地形与集火位。",
  },
  {
    id = "bumie",
    name = "不灭剑体",
    subtitle = "回合回气秘宝",
    cost = 80,
    buffName = "不灭",
    tags = { "回合回血8%", "回合回内6%" },
    desc = "我方每次行动结束时，自动调息回复 <color=#4ADE80>8% 生命</color> 与 <color=#60A5FA>6% 内力</color>。",
  },
  {
    id = "lianzhan",
    name = "孤鸿连斩",
    subtitle = "击杀再动秘宝",
    cost = 95,
    buffName = "连斩",
    tags = { "击杀再动", "不乱行动序" },
    desc = "在战棋中击倒任意敌人后，本回合结束自动获得一次 <color=#E879F9>强制额外回合</color>（不打乱其他角色行动序）。",
  },
}

M.BLESSINGS = {
  {
    id = "crit",
    name = "剑意祈福",
    subtitle = "永久提升本局暴击率",
    baseCost = 40,
    stepCost = 25,
    maxLevel = 5,
    desc = "每级提升全队 <color=#FFDB00>+8% 暴击率</color>（最高 5 级，共 +40%）。",
  },
  {
    id = "vitality",
    name = "气海祈福",
    subtitle = "立即提升全队生命与内力上限",
    baseCost = 45,
    stepCost = 30,
    maxLevel = 5,
    desc = "每级立即为当前全队成员增加 <color=#4ADE80>+150 生命上限</color> 与 <color=#60A5FA>+120 内力上限</color> 并回满。",
  },
  {
    id = "might",
    name = "战意祈福",
    subtitle = "立即强化全队攻击与防御",
    baseCost = 50,
    stepCost = 35,
    maxLevel = 5,
    desc = "每级立即为当前全队成员增加 <color=#FB923C>+12 攻击</color> 与 <color=#38BDF8>+10 防御</color>。",
  },
}

function M.findRelic(relicId)
  for _, r in ipairs(M.RELICS) do
    if r.id == relicId then return r end
  end
  return nil
end

function M.findBlessing(kind)
  for _, b in ipairs(M.BLESSINGS) do
    if b.id == kind then return b end
  end
  return nil
end

function M.getBlessingCost(kind, currentLevel)
  local def = M.findBlessing(kind)
  if not def then return 999 end
  return def.baseCost + (currentLevel or 0) * def.stepCost
end

-- 读取当前存档的肉鸽 Build 数据（未进入局内时返回安全默认表）
function M.getBuildState()
  local raw = jyx3.state.getModData("rogue_build")
  if type(raw) ~= "table" then
    return {
      initialized = false,
      lingqi = M.STARTER_LINGQI,
      unlocked = {},
      equipped = {},
      blessings = { crit = 0, vitality = 0, might = 0 },
      runKills = 0,
      runWins = 0,
      claimedMilestone = false,
    }
  end
  raw.lingqi = tonumber(raw.lingqi) or 0
  raw.unlocked = type(raw.unlocked) == "table" and raw.unlocked or {}
  raw.equipped = type(raw.equipped) == "table" and raw.equipped or {}
  raw.blessings = type(raw.blessings) == "table" and raw.blessings or { crit = 0, vitality = 0, might = 0 }
  raw.blessings.crit = tonumber(raw.blessings.crit) or 0
  raw.blessings.vitality = tonumber(raw.blessings.vitality) or 0
  raw.blessings.might = tonumber(raw.blessings.might) or 0
  raw.runKills = tonumber(raw.runKills) or 0
  raw.runWins = tonumber(raw.runWins) or 0
  return raw
end

function M.saveBuildState(st)
  st.initialized = true
  jyx3.state.setModData("rogue_build", st)
  return st
end

function M.ensureInitialized()
  local st = M.getBuildState()
  if not st.initialized then
    st.initialized = true
    if st.lingqi <= 0 then
      st.lingqi = M.STARTER_LINGQI
    end
    jyx3.state.setModData("rogue_build", st)
  end
  return st
end

function M.isRelicUnlocked(st, relicId)
  return st.unlocked and st.unlocked[relicId] == true
end

function M.isRelicEquipped(st, relicId)
  return st.equipped and st.equipped[relicId] == true
end

function M.getEquippedRelicList(st)
  local list = {}
  for _, r in ipairs(M.RELICS) do
    if M.isRelicEquipped(st, r.id) then
      table.insert(list, r)
    end
  end
  return list
end

function M.countEquipped(st)
  return #M.getEquippedRelicList(st)
end

-- 计算综合战斗构筑面板数据
function M.getBuildSummary(st)
  local critPct = 10 + (st.blessings.crit or 0) * 8 + (M.isRelicEquipped(st, "jianxin") and 22 or 0)
  local critMult = M.isRelicEquipped(st, "jianxin") and 1.65 or 1.45
  local lifestealPct = M.isRelicEquipped(st, "xixue") and 22 or 0
  local reflectPct = M.isRelicEquipped(st, "fanshang") and 25 or 0
  local moveBonus = M.isRelicEquipped(st, "shenxing") and 2 or 0
  local regenHpPct = M.isRelicEquipped(st, "bumie") and 8 or 0
  local extraTurnOnKill = M.isRelicEquipped(st, "lianzhan")
  local totalBlessLv = (st.blessings.crit or 0) + (st.blessings.vitality or 0) + (st.blessings.might or 0)
  return {
    critPct = math.min(95, critPct),
    critMult = critMult,
    lifestealPct = lifestealPct,
    reflectPct = reflectPct,
    moveBonus = moveBonus,
    regenHpPct = regenHpPct,
    extraTurnOnKill = extraTurnOnKill,
    totalBlessLv = totalBlessLv,
    equippedCount = M.countEquipped(st),
  }
end

-- 读取跨存档持久化战绩（存储于 jyx3.storage，多周目/多存档共享）
function M.getRecords()
  local rec = jyx3.storage.get("rogue_records")
  if type(rec) ~= "table" then
    return {
      bestFloor = 0,
      totalWins = 0,
      totalKills = 0,
      totalCrits = 0,
      runsStarted = 0,
    }
  end
  return {
    bestFloor = tonumber(rec.bestFloor) or 0,
    totalWins = tonumber(rec.totalWins) or 0,
    totalKills = tonumber(rec.totalKills) or 0,
    totalCrits = tonumber(rec.totalCrits) or 0,
    runsStarted = tonumber(rec.runsStarted) or 0,
  }
end

function M.saveRecords(rec)
  jyx3.storage.set("rogue_records", rec)
  return rec
end

return M
`,

  'core/init': `-- JYX3 无限肉鸽核心扩展入口：初始化、自定义全局 Lua API 与控制台指令
-- 启动顺序：core/init -> core/rogue_rules -> core/rogue_ui

local rogue = require("lib/rogue_data")

jyx3.log("[无限肉鸽核心扩展] 已加载：秘境气运阁自定义 UI 面板 & 6 大肉鸽秘宝系统")

-- 开局自动发放初始 120 灵气，并累加跨存档开局次数
jyx3.on("game.onNewGame", function()
  local st = rogue.ensureInitialized()
  st.lingqi = rogue.STARTER_LINGQI
  rogue.saveBuildState(st)

  local rec = rogue.getRecords()
  rec.runsStarted = rec.runsStarted + 1
  rogue.saveRecords(rec)

  jyx3.state.appendLog("踏入无名山谷，感应秘境气运：获赠初始灵气 " .. tostring(st.lingqi) .. " 点。")
  jyx3.state.toast("秘境气运阁已开启！点击右上角「✦ 气运阁」构筑秘宝与祈福", "success")
end)

-- =====================================================================
-- 注册 5 个全新的全局 Lua API（所有剧情脚本可直接调用，编辑器自动补全）
-- =====================================================================

jyx3.api.register("OpenFortunePavilion", function(tabId)
  local params = {}
  if type(tabId) == "string" and #tabId > 0 then
    params.tab = tabId
  end
  jyx3.ui.openPanel("roguelike_hub", params)
  return true
end, {
  signature = "OpenFortunePavilion(tabId?) -> boolean",
  params = { 'tabId?: "blessings" | "relics" | "records"' },
  detail = "打开自定义 UI 面板「无名谷 · 秘境气运阁」",
  doc = "打开全新声明式自定义 UI 面板，可选传入初始标签页 blessings / relics / records。",
})

jyx3.api.register("AddRoguelikeLingqi", function(amount, reason)
  local delta = math.floor(tonumber(amount) or 0)
  if delta == 0 then return rogue.getBuildState().lingqi end
  local st = rogue.ensureInitialized()
  st.lingqi = math.max(0, st.lingqi + delta)
  rogue.saveBuildState(st)
  if reason and #tostring(reason) > 0 then
    local sign = delta > 0 and "+" or ""
    jyx3.state.toast(tostring(reason) .. "（灵气 " .. sign .. tostring(delta) .. "）", delta > 0 and "success" or "info")
  end
  jyx3.ui.refreshPanel()
  return st.lingqi
end, {
  signature = "AddRoguelikeLingqi(amount, reason?) -> number",
  params = { "amount: number", "reason?: string" },
  detail = "增减当前局内的秘境灵气并返回最新余额",
})

jyx3.api.register("PrayRoguelikeBlessing", function(kind)
  local party = jyx3.state.getParty()
  if #party == 0 then
    jyx3.state.toast("请先进入游戏后再进行气运祈福", "warn")
    return false
  end
  local def = rogue.findBlessing(tostring(kind or ""))
  if not def then
    jyx3.state.toast("未知祈福类型：" .. tostring(kind), "warn")
    return false
  end
  local st = rogue.ensureInitialized()
  local curLv = st.blessings[def.id] or 0
  if curLv >= def.maxLevel then
    jyx3.state.toast("【" .. def.name .. "】已臻圆满！", "info")
    return false
  end
  local cost = rogue.getBlessingCost(def.id, curLv)
  if st.lingqi < cost then
    jyx3.state.toast("秘境灵气不足（需要 " .. tostring(cost) .. " 灵气）", "warn")
    return false
  end

  st.lingqi = st.lingqi - cost
  st.blessings[def.id] = curLv + 1
  rogue.saveBuildState(st)

  -- 即时属性生效（气海/战意祈福直接强化全队）
  if def.id == "vitality" then
    for _, member in ipairs(party) do
      local nextMaxHp = math.min(9999, (member.maxHp or 100) + 150)
      local nextMaxMp = math.min(9999, (member.maxMp or 100) + 120)
      jyx3.state.updateRole(member.characterId, {
        maxHp = nextMaxHp,
        hp = nextMaxHp,
        maxMp = nextMaxMp,
        mp = nextMaxMp,
      })
    end
  elseif def.id == "might" then
    for _, member in ipairs(party) do
      jyx3.state.updateRole(member.characterId, {
        attack = (member.attack or 20) + 12,
        defence = (member.defence or 20) + 10,
      })
    end
  end

  jyx3.state.appendLog("气运祈福：【" .. def.name .. "】晋升至 Lv." .. tostring(curLv + 1))
  jyx3.state.toast("【" .. def.name .. "】晋升至 Lv." .. tostring(curLv + 1) .. "！", "success")
  jyx3.ui.refreshPanel()
  return true
end, {
  signature = "PrayRoguelikeBlessing(kind) -> boolean",
  params = { 'kind: "crit" | "vitality" | "might"' },
  detail = "消耗秘境灵气进行一次气运祈福强化",
})

jyx3.api.register("ToggleRoguelikeRelic", function(relicId)
  local party = jyx3.state.getParty()
  if #party == 0 then
    jyx3.state.toast("请先进入游戏后再解锁或装备秘宝", "warn")
    return false
  end
  local relic = rogue.findRelic(tostring(relicId or ""))
  if not relic then
    jyx3.state.toast("未找到秘宝：" .. tostring(relicId), "warn")
    return false
  end

  local st = rogue.ensureInitialized()
  if not rogue.isRelicUnlocked(st, relic.id) then
    if st.lingqi < relic.cost then
      jyx3.state.toast("秘境灵气不足（解锁【" .. relic.name .. "】需要 " .. tostring(relic.cost) .. " 灵气）", "warn")
      return false
    end
    st.lingqi = st.lingqi - relic.cost
    st.unlocked[relic.id] = true
    -- 若槽位未满则自动装备
    if rogue.countEquipped(st) < rogue.MAX_EQUIPPED_RELICS then
      st.equipped[relic.id] = true
      jyx3.state.toast("已解锁并装备秘宝【" .. relic.name .. "】！", "success")
    else
      jyx3.state.toast("已解锁秘宝【" .. relic.name .. "】（当前槽位已满，可卸下其他秘宝后装备）", "success")
    end
    jyx3.state.appendLog("解锁肉鸽秘宝：【" .. relic.name .. "】")
    rogue.saveBuildState(st)
    jyx3.ui.refreshPanel()
    return true
  end

  if rogue.isRelicEquipped(st, relic.id) then
    st.equipped[relic.id] = nil
    rogue.saveBuildState(st)
    jyx3.state.toast("已卸下秘宝【" .. relic.name .. "】", "info")
    jyx3.ui.refreshPanel()
    return true
  end

  if rogue.countEquipped(st) >= rogue.MAX_EQUIPPED_RELICS then
    jyx3.state.toast("最多同时装备 " .. tostring(rogue.MAX_EQUIPPED_RELICS) .. " 件秘宝，请先卸下一件", "warn")
    return false
  end

  st.equipped[relic.id] = true
  rogue.saveBuildState(st)
  jyx3.state.toast("已装备秘宝【" .. relic.name .. "】，下场战斗立即生效！", "success")
  jyx3.ui.refreshPanel()
  return true
end, {
  signature = "ToggleRoguelikeRelic(relicId) -> boolean",
  params = { "relicId: string" },
  detail = "解锁、装备或卸下指定肉鸽秘宝（最多同时装备 3 件）",
})

jyx3.api.register("ClaimRoguelikeMilestone", function()
  local party = jyx3.state.getParty()
  if #party == 0 then
    jyx3.state.toast("请先进入游戏后再领取秘境补给", "warn")
    return false
  end
  local st = rogue.ensureInitialized()
  if st.claimedMilestone then
    jyx3.state.toast("本局已领取过江湖秘境补给", "info")
    return false
  end
  local rec = rogue.getRecords()
  local bonusLingqi = 80 + rec.bestFloor * 15
  st.lingqi = st.lingqi + bonusLingqi
  st.claimedMilestone = true
  rogue.saveBuildState(st)
  jyx3.state.setSilver(jyx3.state.getSilver() + 500)
  jyx3.state.appendLog("领取秘境气运补给：灵气 +" .. tostring(bonusLingqi) .. "、银两 +500")
  jyx3.state.toast("领取秘境补给成功：灵气 +" .. tostring(bonusLingqi) .. "，银两 +500！", "success")
  jyx3.ui.refreshPanel()
  return true
end, {
  signature = "ClaimRoguelikeMilestone() -> boolean",
  params = {},
  detail = "按跨存档历史最高层数领取本局秘境灵气与银两补给（每局一次）",
})

-- =====================================================================
-- 注册自定义控制台指令：fortune / fortune lingqi 200
-- =====================================================================
jyx3.console.register("fortune", function(args)
  local sub = string.lower(tostring(args[1] or ""))
  if sub == "lingqi" then
    local add = math.floor(tonumber(args[2]) or 100)
    local total = AddRoguelikeLingqi(add, "控制台赐予灵气")
    return { handled = true, message = "秘境灵气已更新为 " .. tostring(total) }
  end
  OpenFortunePavilion(sub ~= "" and sub or "blessings")
  return { handled = true, closeConsole = true, message = "已打开秘境气运阁" }
end, {
  usage = "fortune [blessings|relics|records|lingqi <数量>]",
  description = "打开秘境气运阁自定义 UI 面板或发放测试灵气",
})
`,

  'core/rogue_rules': `-- JYX3 无限肉鸽核心扩展：RPG 与战棋战斗规则覆写
-- 将「秘境气运阁」中解锁/装备的秘宝与祈福真实接入战棋引擎

local rogue = require("lib/rogue_data")

-- 1. 允许生命与内力上限突破原版 999（配合气海祈福）
jyx3.hook("rpg.limitAttrs", function(ctx, next)
  local rawMaxHp, rawHp = ctx.role.maxHp, ctx.role.hp
  local rawMaxMp, rawMp = ctx.role.maxMp, ctx.role.mp
  local r = next(ctx)
  r.maxHp = math.min(9999, math.max(1, rawMaxHp))
  r.maxMp = math.min(9999, math.max(0, rawMaxMp))
  r.hp = math.min(r.maxHp, math.max(1, rawHp))
  r.mp = math.min(r.maxMp, math.max(0, rawMp))
  return r
end, { id = "rogue_limit_attrs" })

-- 2. 「神行无影」秘宝：全队战棋移动力 +2
jyx3.hook("rpg.getMovePoints", function(ctx, next)
  local base = next(ctx)
  if ctx.unit and ctx.unit.team == "player" then
    local st = rogue.getBuildState()
    if rogue.isRelicEquipped(st, "shenxing") then
      return base + 2
    end
  end
  return base
end, { id = "rogue_move_bonus" })

-- 3. 开战初始化：自动将当前装备的秘宝同步为我方单位实战 Buff
jyx3.hook("battle.onInit", function(ctx, next)
  local st = rogue.ensureInitialized()
  local equipped = rogue.getEquippedRelicList(st)
  if #equipped > 0 then
    local names = {}
    for _, r in ipairs(equipped) do
      table.insert(names, r.name)
    end
    for _, u in ipairs(ctx.state.units) do
      if u.team == "player" then
        for _, r in ipairs(equipped) do
          jyx3.battle.setBuff(u.unitId, r.buffName, 1)
        end
      end
    end
    jyx3.battle.addLog("✦ 秘境气运生效：" .. table.concat(names, " · "))
  end
  return next(ctx)
end, { id = "rogue_battle_init" })

-- 4. 伤害计算：暴击（剑意祈福 + 剑心通明）、嗜血吸血、金钟反震
jyx3.hook("battle.calcSkillDamage", function(ctx, next)
  local res = next(ctx)
  if ctx.isEstimate then return res end

  local st = rogue.getBuildState()
  local summary = rogue.getBuildSummary(st)

  -- 我方进攻：暴击 + 吸血
  if ctx.caster and ctx.caster.team == "player" then
    local dmg = tonumber(res.damage) or 0
    if math.random(1, 100) <= summary.critPct then
      dmg = math.max(1, math.floor(dmg * summary.critMult))
      res.damage = dmg
      res.popupText = "会心 -" .. tostring(dmg)
      res.popupTone = "hurt"
      local rec = rogue.getRecords()
      rec.totalCrits = rec.totalCrits + 1
      rogue.saveRecords(rec)
    end
    if summary.lifestealPct > 0 and dmg > 0 then
      res.lifestealHp = math.max(1, math.floor(dmg * summary.lifestealPct / 100))
    end
  end

  -- 我方受击：金钟反震
  if ctx.target and ctx.target.team == "player" and summary.reflectPct > 0 then
    local dmg = tonumber(res.damage) or 0
    if dmg > 0 then
      res.reflectDamage = math.max(1, math.floor(dmg * summary.reflectPct / 100))
    end
  end

  return res
end, { id = "rogue_damage_calc" })

-- 5. 击杀敌方：获得秘境灵气 +15，更新战绩，装备「孤鸿连斩」时触发再动标记
jyx3.on("battle.onUnitDeath", function(ctx)
  if not ctx.unit or ctx.unit.team ~= "enemy" then return end
  local st = rogue.ensureInitialized()
  st.lingqi = st.lingqi + 15
  st.runKills = st.runKills + 1
  rogue.saveBuildState(st)

  local rec = rogue.getRecords()
  rec.totalKills = rec.totalKills + 1
  rogue.saveRecords(rec)

  if ctx.killer and ctx.killer.team == "player" then
    jyx3.battle.addPopup(ctx.unit.col, ctx.unit.row, "灵气+15", "mp")
    if rogue.isRelicEquipped(st, "lianzhan") and jyx3.battle.getBuff(ctx.killer.unitId, "连斩就绪") == 0 then
      jyx3.battle.setBuff(ctx.killer.unitId, "连斩就绪", 1)
      jyx3.battle.addLog("✦ " .. ctx.killer.role.name .. " 触发【孤鸿连斩】，回合结束可额外行动！")
    end
  end
end, { id = "rogue_on_kill" })

-- 6. 回合结束：「不灭剑体」自动调息回复 + 「孤鸿连斩」强制再动
jyx3.hook("battle.onTurnEnd", function(ctx, next)
  local res = next(ctx)
  local u = ctx.unit
  if not u or not u.alive or u.team ~= "player" then
    return res
  end

  local st = rogue.getBuildState()
  if rogue.isRelicEquipped(st, "bumie") then
    local healHp = math.max(12, math.floor((u.role.maxHp or 100) * 0.08))
    local healMp = math.max(8, math.floor((u.role.maxMp or 100) * 0.06))
    u.role.hp = math.min(u.role.maxHp, u.role.hp + healHp)
    u.role.mp = math.min(u.role.maxMp, u.role.mp + healMp)
    jyx3.battle.addPopup(u.col, u.row, "不灭+" .. tostring(healHp), "heal")
  end

  if jyx3.battle.getBuff(u.unitId, "连斩就绪") > 0 then
    jyx3.battle.removeBuff(u.unitId, "连斩就绪")
    res.extraTurnUnitId = u.unitId
    jyx3.battle.addPopup(u.col, u.row, "孤鸿再动!", "info")
  end

  return res
end, { id = "rogue_turn_end" })

-- 7. 战斗胜利结算：按当前层数发放秘境灵气并刷新历史最高层数纪录
jyx3.hook("battle.onVictoryRewards", function(ctx, next)
  local res = next(ctx)
  local st = rogue.ensureInitialized()
  local curFloor = jyx3.state.getFlagInt("Level") + 1
  local rewardLingqi = 40 + curFloor * 10
  st.lingqi = st.lingqi + rewardLingqi
  st.runWins = st.runWins + 1
  rogue.saveBuildState(st)

  local rec = rogue.getRecords()
  rec.totalWins = rec.totalWins + 1
  if curFloor > rec.bestFloor then
    rec.bestFloor = curFloor
  end
  rogue.saveRecords(rec)

  res.logs = res.logs or {}
  table.insert(res.logs, "✦ 秘境试炼胜利：获得秘境灵气 +" .. tostring(rewardLingqi) .. "（当前共 " .. tostring(st.lingqi) .. "）")
  return res
end, { id = "rogue_victory_rewards" })

-- 8. 拦截 AddItem 记录战利品日志
jyx3.hook("bridge.addItem", function(ctx, next)
  local item = jyx3.data.items[tostring(ctx.itemId)]
  if item and (tonumber(ctx.count) or 0) > 0 then
    jyx3.state.appendLog("秘境收获：【" .. item.name .. "】×" .. tostring(ctx.count))
  end
  return next(ctx)
end, { id = "rogue_loot_log" })
`,

  'core/rogue_ui': `-- JYX3 无限肉鸽核心扩展：全新声明式自定义 UI 面板「无名谷 · 秘境气运阁」与全场景 HUD 扩展

local rogue = require("lib/rogue_data")

-- =====================================================================
-- 1. 全新自定义 UI 面板：ui.renderCustomPanel ("roguelike_hub")
-- =====================================================================
jyx3.hook("ui.renderCustomPanel", function(ctx, next)
  if ctx.panelId ~= "roguelike_hub" then
    return next(ctx)
  end

  local st = rogue.getBuildState()
  local summary = rogue.getBuildSummary(st)
  local rec = rogue.getRecords()
  local inGame = #(jyx3.state.getParty()) > 0
  local curFloor = inGame and (jyx3.state.getFlagInt("Level") + 1) or 0

  -- Tab 1：气运祈福（状态总览 + 祈福强化卡片）
  local blessingCards = {}
  for _, def in ipairs(rogue.BLESSINGS) do
    local lv = st.blessings[def.id] or 0
    local maxed = lv >= def.maxLevel
    local cost = rogue.getBlessingCost(def.id, lv)
    local canAfford = inGame and (not maxed) and st.lingqi >= cost
    table.insert(blessingCards, {
      id = "bless_" .. def.id,
      title = def.name,
      subtitle = def.subtitle,
      description = def.desc,
      badge = "Lv." .. tostring(lv) .. "/" .. tostring(def.maxLevel),
      badgeColor = maxed and "#4ADE80" or "#FFDB00",
      active = lv > 0,
      tags = maxed and { "已圆满" } or { "消耗 " .. tostring(cost) .. " 灵气" },
      meta = maxed and "已达本局上限" or ("下级消耗：" .. tostring(cost) .. " 灵气"),
      action = {
        id = "pray_" .. def.id,
        label = maxed and "已圆满" or (inGame and ("祈福 (" .. tostring(cost) .. "灵气)") or "需进入游戏"),
        actionApi = "PrayRoguelikeBlessing",
        actionArgs = { def.id },
        tone = maxed and "secondary" or "gold",
        disabled = not canAfford,
      },
    })
  end

  local blessingsWidgets = {
    {
      kind = "banner",
      title = "无名山谷 · 武道气运加护",
      subtitle = "本面板完全由 scripts/core/rogue_ui.lua 通过 jyx3.hook('ui.renderCustomPanel') 声明式动态构建，点击按钮调用自定义 Lua API 并实时刷新。",
      badge = inGame and ("第 " .. tostring(curFloor) .. " 层试炼") or "标题预览模式",
      tone = "gold",
    },
    {
      kind = "stats",
      columns = 4,
      items = {
        { label = "秘境灵气", value = tostring(st.lingqi), sub = "击杀+15 / 过关+50起", color = "#38BDF8" },
        { label = "暴击率", value = tostring(summary.critPct) .. "%", sub = "倍伤 " .. tostring(summary.critMult) .. "x", color = "#FF7875" },
        { label = "吸血 / 反伤", value = tostring(summary.lifestealPct) .. "% / " .. tostring(summary.reflectPct) .. "%", sub = "由秘宝提供", color = "#4ADE80" },
        { label = "秘宝槽位", value = tostring(summary.equippedCount) .. " / " .. tostring(rogue.MAX_EQUIPPED_RELICS), sub = "移动+" .. tostring(summary.moveBonus), color = "#E879F9" },
      },
    },
    {
      kind = "progress",
      label = "本局气运修为进度",
      value = summary.totalBlessLv,
      max = 15,
      hint = "总祈福等级 " .. tostring(summary.totalBlessLv) .. " / 15",
      color = "#F59E0B",
    },
    { kind = "divider", label = "气运祈福强化" },
    { kind = "cards", columns = 3, items = blessingCards },
  }

  -- Tab 2：秘宝构筑（6 大秘宝解锁/装卸）
  local relicCards = {}
  for _, r in ipairs(rogue.RELICS) do
    local unlocked = rogue.isRelicUnlocked(st, r.id)
    local equipped = rogue.isRelicEquipped(st, r.id)
    local btnLabel = "解锁 (" .. tostring(r.cost) .. "灵气)"
    local btnTone = "gold"
    local btnDisabled = false

    if not inGame then
      btnLabel = "需进入游戏"
      btnTone = "secondary"
      btnDisabled = true
    elseif equipped then
      btnLabel = "卸下秘宝"
      btnTone = "danger"
    elseif unlocked then
      btnLabel = "装备生效"
      btnTone = "primary"
      btnDisabled = summary.equippedCount >= rogue.MAX_EQUIPPED_RELICS
    else
      btnDisabled = st.lingqi < r.cost
    end

    table.insert(relicCards, {
      id = "relic_" .. r.id,
      title = r.name,
      subtitle = r.subtitle,
      description = r.desc,
      badge = equipped and "已装备" or (unlocked and "已拥有" or (tostring(r.cost) .. " 灵气")),
      badgeColor = equipped and "#4ADE80" or (unlocked and "#38BDF8" or "#FFDB00"),
      active = equipped,
      locked = not unlocked,
      tags = r.tags,
      meta = equipped and "下场战棋自动生效" or (unlocked and "可随时装备" or "消耗灵气解锁"),
      action = {
        id = "toggle_relic_" .. r.id,
        label = btnLabel,
        actionApi = "ToggleRoguelikeRelic",
        actionArgs = { r.id },
        tone = btnTone,
        disabled = btnDisabled,
      },
    })
  end

  local relicsWidgets = {
    {
      kind = "banner",
      title = "肉鸽秘宝图鉴（最多同时装备 " .. tostring(rogue.MAX_EQUIPPED_RELICS) .. " 件）",
      subtitle = "解锁并装备秘宝后，进入自动战棋将自动注入对应战斗 Buff，实时改写移动力、暴击、吸血、反伤、回合回血与击杀再动逻辑。",
      badge = "已装备 " .. tostring(summary.equippedCount) .. "/" .. tostring(rogue.MAX_EQUIPPED_RELICS),
      tone = "violet",
    },
    { kind = "cards", columns = 3, items = relicCards },
  }

  -- Tab 3：无尽战绩与跨存档补给
  local bonusLingqi = 80 + rec.bestFloor * 15
  local recordsWidgets = {
    {
      kind = "banner",
      title = "无尽试炼 · 跨存档英雄录",
      subtitle = "以下数据由 jyx3.storage 按 MOD 独立持久化保存，在所有存档与多周目之间永久继承。",
      badge = "跨存档同步",
      tone = "jade",
    },
    {
      kind = "stats",
      columns = 4,
      items = {
        { label = "历史最高层", value = "第 " .. tostring(rec.bestFloor) .. " 层", color = "#FFDB00" },
        { label = "累计胜场", value = tostring(rec.totalWins) .. " 场", color = "#4ADE80" },
        { label = "累计斩敌", value = tostring(rec.totalKills) .. " 人", color = "#FB923C" },
        { label = "累计会心暴击", value = tostring(rec.totalCrits) .. " 次", color = "#FF7875" },
      },
    },
    { kind = "divider", label = "跨周目传承补给" },
    {
      kind = "list",
      items = {
        {
          id = "milestone_gift",
          label = "领取本局秘境气运补给",
          badge = st.claimedMilestone and "本局已领" or "可领取",
          description = "按历史最高层数（第 " .. tostring(rec.bestFloor) .. " 层）折算，立即获赠 灵气 +" .. tostring(bonusLingqi) .. " 与 银两 +500。",
          value = "+" .. tostring(bonusLingqi) .. " 灵气",
          action = {
            id = "claim_milestone",
            label = st.claimedMilestone and "已领取" or (inGame and "立即领取" or "需进入游戏"),
            actionApi = "ClaimRoguelikeMilestone",
            tone = "gold",
            disabled = (not inGame) or st.claimedMilestone,
          },
        },
        {
          id = "open_count",
          label = "累计踏入无名山谷次数",
          description = "记录自 jyx3.storage['rogue_records'].runsStarted",
          value = tostring(rec.runsStarted) .. " 次",
        },
      },
    },
  }

  return {
    id = "roguelike_hub",
    title = "无名谷 · 秘境气运阁",
    subtitle = "JYX3 MOD 核心扩展与自定义 UI 面板样例（可在编辑器「脚本」中实时编辑与校验）",
    size = "xl",
    activeTabId = inGame and "blessings" or "records",
    headerBadges = {
      { label = "秘境灵气", value = tostring(st.lingqi), color = "#38BDF8" },
      { label = "秘宝", value = tostring(summary.equippedCount) .. "/" .. tostring(rogue.MAX_EQUIPPED_RELICS), color = "#E879F9" },
    },
    tabs = {
      { id = "blessings", title = "气运祈福", badge = "Lv." .. tostring(summary.totalBlessLv), widgets = blessingsWidgets },
      { id = "relics", title = "秘宝构筑", badge = tostring(summary.equippedCount) .. "/" .. tostring(rogue.MAX_EQUIPPED_RELICS), widgets = relicsWidgets },
      { id = "records", title = "无尽战绩", badge = "最高" .. tostring(rec.bestFloor) .. "层", widgets = recordsWidgets },
    },
    footerActions = inGame and {
      {
        id = "test_add_lingqi",
        label = "✦ 感应天地灵气 (+60)",
        actionApi = "AddRoguelikeLingqi",
        actionArgs = { 60, "感应天地灵气" },
        tone = "primary",
      },
    } or {},
  }
end, { id = "rogue_custom_panel" })

-- =====================================================================
-- 2. 主探索 HUD 扩展：灵气/气运徽章 + 「✦ 气运阁」快捷按钮
-- =====================================================================
jyx3.hook("ui.getMainHudExtra", function()
  local st = rogue.getBuildState()
  local summary = rogue.getBuildSummary(st)
  local floor = jyx3.state.getFlagInt("Level") + 1
  return {
    difficultyBadge = "第" .. tostring(floor) .. "层 · 气运Lv." .. tostring(summary.totalBlessLv),
    statusText = "灵气：" .. tostring(st.lingqi) .. " · 秘宝：" .. tostring(summary.equippedCount) .. "/" .. tostring(rogue.MAX_EQUIPPED_RELICS),
    quickButtons = {
      { id = "open_fortune_hub", label = "✦ 气运阁", actionApi = "OpenFortunePavilion" },
    },
  }
end, { id = "rogue_main_hud" })

-- =====================================================================
-- 3. 战棋 HUD 扩展：顶部实时显示暴击率、秘宝数与灵气
-- =====================================================================
jyx3.hook("ui.getBattleHudExtra", function()
  local st = rogue.getBuildState()
  local summary = rogue.getBuildSummary(st)
  return {
    badges = {
      { label = "灵气", value = tostring(st.lingqi), color = "#38BDF8" },
      { label = "秘宝", value = tostring(summary.equippedCount) .. "件", color = "#E879F9" },
      { label = "暴击", value = tostring(summary.critPct) .. "%", color = "#FF7875" },
    },
  }
end, { id = "rogue_battle_hud" })

-- =====================================================================
-- 4. 侠客面板扩展：新增「肉鸽构筑」标签页与直达按钮
-- =====================================================================
jyx3.hook("ui.getRolePanelExtra", function()
  local st = rogue.getBuildState()
  local summary = rogue.getBuildSummary(st)
  local equipped = rogue.getEquippedRelicList(st)
  local lines = {
    "秘境灵气：<color=#38BDF8>" .. tostring(st.lingqi) .. "</color>",
    "暴击概率：<color=#FF7875>" .. tostring(summary.critPct) .. "%</color>（倍率 " .. tostring(summary.critMult) .. "x）",
    "吸血 / 反伤：<color=#4ADE80>" .. tostring(summary.lifestealPct) .. "%</color> / <color=#FB923C>" .. tostring(summary.reflectPct) .. "%</color>",
    "已装备秘宝（" .. tostring(#equipped) .. "/" .. tostring(rogue.MAX_EQUIPPED_RELICS) .. "）：",
  }
  if #equipped == 0 then
    table.insert(lines, "• 尚未装备秘宝，点击下方按钮前往「秘境气运阁」解锁！")
  else
    for _, r in ipairs(equipped) do
      table.insert(lines, "• <color=#FFDB00>" .. r.name .. "</color>：" .. r.subtitle)
    end
  end

  return {
    extraLines = {
      "秘境灵气：<color=#38BDF8>" .. tostring(st.lingqi) .. "</color> · 暴击 <color=#FF7875>" .. tostring(summary.critPct) .. "%</color>",
    },
    tabs = {
      { id = "rogue_build", title = "肉鸽构筑", lines = lines },
    },
    actions = {
      { id = "open_hub_from_role", label = "✦ 打开秘境气运阁", actionApi = "OpenFortunePavilion" },
    },
  }
end, { id = "rogue_role_panel" })

-- =====================================================================
-- 5. 标题界面扩展：版本标识 + 主菜单直接预览「秘境战绩榜」自定义面板
-- =====================================================================
jyx3.hook("ui.getVersionBanner", function()
  local rec = rogue.getRecords()
  return {
    text = "JYX3 核心扩展样例 · 秘境气运阁（历史最高第 " .. tostring(rec.bestFloor) .. " 层）",
    extraButtons = {
      { id = "title_fortune_records", label = "秘境战绩榜", actionApi = "OpenFortunePavilion" },
    },
  }
end, { id = "rogue_title_banner" })
`,
};

export function applyRoguelikeShowcaseExtensions(mod: ModPackage): ModPackage {
  const existingScripts = mod.luaScripts ?? {};
  const existingCore = mod.coreScripts ?? [];
  const nextCore = Array.from(new Set([...ROGUELIKE_CORE_SCRIPT_ORDER, ...existingCore]));
  return {
    ...mod,
    coreScripts: nextCore,
    luaScripts: {
      ...existingScripts,
      ...ROGUELIKE_SHOWCASE_SCRIPTS,
    },
  };
}
