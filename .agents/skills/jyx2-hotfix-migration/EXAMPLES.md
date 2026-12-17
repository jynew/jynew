# JYX2 Hotfix → JYX3 Concrete Migration Examples

Real-world before-and-after recipes adapted from JYX2 xLua `hotfix.lua` mods.

---

## Recipe 1: Movement Ability with Buffs & Armor Bonus

### Before (JYX2 xLua)
```lua
util.hotfix_ex(CS.Jyx2.RoleInstance, "GetMoveAbility", function(self)
  local base = self:GetMoveAbility()
  if self:HasBuff("duanjin") then return 1 end
  if self.Armor == 2246 then base = base + 10 end
  return base
end)
```

### After (JYX3 `scripts/core/rpg_rules.lua`)
```lua
jyx3.hook("rpg.getMovePoints", function(ctx, next)
  local base = next(ctx)
  local unit = ctx.unit
  local role = ctx.role
  if unit and jyx3.battle.getBuff(unit.unitId, "duanjin") > 0 then
    return 1
  end
  if role and tostring(role.armorId or "") == "2246" then
    base = base + 10
  end
  return base
end, { priority = 10, id = "mod_move_buffs" })
```

---

## Recipe 2: Dynamic Level Cap, EXP Table & IQ-Scaled Level-Up

### Before (JYX2 xLua)
```lua
util.hotfix_ex(CS.Jyx2.RoleInstance, "CanLevelUp", function(self)
  local cap = 30 + (GetFlagInt("ng_plus") * 10)
  return self.Level < cap and self.Exp >= self:GetLevelUpExp()
end)
util.hotfix_ex(CS.Jyx2.RoleInstance, "GetLevelUpExp", function(self)
  if self.Level >= 30 then return 60000 + (self.Level - 29) * 15000 end
  return self:GetLevelUpExp()
end)
util.hotfix_ex(CS.Jyx2.RoleInstance, "LevelUp", function(self) ... end)
```

### After (JYX3 `scripts/core/rpg_rules.lua`)
```lua
jyx3.hook("rpg.getMaxLevel", function(ctx, next)
  local ng = jyx3.state.getFlagInt("ng_plus")
  return next(ctx) + ng * 10
end)

jyx3.hook("rpg.getLevelUpExp", function(ctx, next)
  if ctx.level >= 30 then
    return 60000 + (ctx.level - 29) * 15000
  end
  return next(ctx)
end)

jyx3.hook("rpg.onLevelUp", function(ctx, next)
  local res = next(ctx)
  local r = res.role
  -- Extra IQ-scaled attack/defence growth above level 30
  if r.level > 30 then
    local bonus = math.max(1, math.floor((r.iq or 50) / 30))
    r.attack = r.attack + bonus
    r.defence = r.defence + bonus
    r.hp = r.maxHp
    r.mp = r.maxMp
  end
  return res
end)

jyx3.hook("rpg.limitAttrs", function(ctx, next)
  -- Capture pre-clamp values before calling default next(ctx) (which clamps to 999)
  local rawMaxHp, rawHp = ctx.role.maxHp, ctx.role.hp
  local rawMaxMp, rawMp = ctx.role.maxMp, ctx.role.mp
  local r = next(ctx)
  r.maxHp = math.min(9999, math.max(1, rawMaxHp))
  r.maxMp = math.min(9999, math.max(0, rawMaxMp))
  r.hp = math.min(r.maxHp, math.max(1, rawHp))
  r.mp = math.min(r.maxMp, math.max(0, rawMp))
  return r
end)
```

---

## Recipe 3: Turn-Start Skip (点穴) + Turn-End Regen & 强制再动 (Extra Turn)

### Before (JYX2 xLua)
```lua
-- Fragile GLOBAL_BATTLE_FORCE_ACTION_ROLE_ID & manual queue splice in GetNextActiveRole / OnActioned
util.hotfix_ex(CS.Jyx2.BattleFieldModel, "GetNextActiveRole", function(self) ... end)
util.hotfix_ex(CS.Jyx2.BattleFieldModel, "OnActioned", function(self, role) ... end)
```

### After (JYX3 `scripts/core/battle_rules.lua`)
```lua
-- Skip turn if unit has "dianxue" buff (consumes 1 stack)
jyx3.hook("battle.onTurnStart", function(ctx, next)
  local res = next(ctx)
  local uid = ctx.unit.unitId
  local dx = jyx3.battle.getBuff(uid, "dianxue")
  if dx > 0 then
    jyx3.battle.addBuff(uid, "dianxue", -1)
    res.skipTurn = true
    res.skipText = "穴道受制，无法行动！"
    res.logs = { ctx.unit.role.name .. " 被点穴封脉，跳过本回合！" }
  end
  return res
end)

-- Passive regen + extra turn ("guhongying" buff); JYX3 preserves original queue order automatically!
jyx3.hook("battle.onTurnEnd", function(ctx, next)
  local res = next(ctx)
  local u = ctx.unit
  if u and u.alive then
    -- Heal 5% HP if unit carries passive buff "auto_regen"
    if jyx3.battle.getBuff(u.unitId, "auto_regen") > 0 then
      local heal = math.max(10, math.floor(u.role.maxHp * 0.05))
      u.role.hp = math.min(u.role.maxHp, u.role.hp + heal)
      jyx3.battle.addPopup(u.col, u.row, "回气+" .. tostring(heal), "heal")
    end
    -- Grant one forced extra turn without disturbing other units' turn order
    if jyx3.battle.getBuff(u.unitId, "guhongying") > 0 then
      jyx3.battle.removeBuff(u.unitId, "guhongying")
      res.extraTurnUnitId = u.unitId
    end
  end
  return res
end)
```

---

## Recipe 4: Custom Crit, Dodge, Reflect (反伤) & Lifesteal (吸血)

### Before (JYX2 xLua)
```lua
util.hotfix_ex(CS.Jyx2.SkillCastResult, "Run", function(self) ... end)
util.hotfix_ex(CS.BattleRole, "ShowDamage", function(self) ... end)
```

### After (JYX3 `scripts/core/battle_rules.lua`)
```lua
jyx3.hook("battle.calcSkillDamage", function(ctx, next)
  local res = next(ctx)
  if ctx.isEstimate then return res end

  local atk = ctx.caster
  local def = ctx.target

  -- 1. Evasion buff ("shanbi")
  if jyx3.battle.getBuff(def.unitId, "shanbi") > 0 and math.random() < 0.35 then
    return { damage = 0, dodged = true, popupText = "闪避", popupTone = "info" }
  end

  -- 2. Critical hit scaling with attacker IQ
  local critRate = 0.15 + (atk.role.iq or 50) * 0.002
  if math.random() < critRate then
    res.damage = math.floor(res.damage * 1.6)
    res.popupText = "暴击 -" .. tostring(res.damage)
    res.popupTone = "hurt"
  end

  -- 3. Reflect buff ("fanshang") & lifesteal buff ("xixue")
  if jyx3.battle.getBuff(def.unitId, "fanshang") > 0 then
    res.reflectDamage = math.floor(res.damage * 0.25)
  end
  if jyx3.battle.getBuff(atk.unitId, "xixue") > 0 then
    res.lifestealHp = math.floor(res.damage * 0.2)
  end
  return res
end)
```

---

## Recipe 5: Registering New Global Lua APIs (Sync & Coroutine-Yielding Async)

### Before (JYX2 xLua)
Story scripts couldn't easily call new global helpers unless injected into `_G` with manual `util.coroutine_call` wrappers.

### After (JYX3 `scripts/core/init.lua`)
```lua
-- Async custom API: can freely call Talk / ShowSelectPanel / TryBattle!
jyx3.api.register("StartBossTrial", function(bossRoleId, battleId, rewardItemId)
  Talk(bossRoleId, "阁下可敢接受宗师试炼？", "talkname0", 0)
  local choice = ShowSelectPanel(0, "是否接受试炼？", { "欣然迎战", "容后再议" })
  if choice ~= 0 then
    Talk(bossRoleId, "随时恭候大驾。", "talkname0", 0)
    return false
  end
  local won = TryBattle(battleId)
  if won then
    Talk(bossRoleId, "英雄出少年，此物赠予阁下！", "talkname0", 0)
    AddItem(rewardItemId, 1)
    jyx3.state.appendLog("通过宗师试炼，获得奖励物品 #" .. tostring(rewardItemId))
  end
  return won
end, {
  signature = "StartBossTrial(bossRoleId, battleId, rewardItemId) -> boolean",
  params = { "bossRoleId: number", "battleId: number", "rewardItemId: number" },
  detail = "发起宗师试炼（对话 + 选项 + 战斗 + 奖励 + 江湖日志）",
})
```
Any story script (`scripts/101.lua`) can now simply write:
```lua
StartBossTrial(55, 12, 100)
```
And JYX3's VS Code (Monaco) script editor automatically provides autocomplete, hover docs, and parameter hints for `StartBossTrial`!

---

## Recipe 6: Bridge Interception + Auto-Save on Leaving World Map + NG+ Storage

```lua
-- scripts/core/bridge_and_lifecycle.lua
jyx3.hook("bridge.addItem", function(ctx, next)
  local item = jyx3.data.items[tostring(ctx.itemId)]
  if item and ctx.count > 0 then
    jyx3.state.appendLog("获得【" .. item.name .. "】×" .. tostring(ctx.count))
  end
  return next(ctx)
end)

jyx3.on("game.onAfterTeleport", function(ctx)
  if ctx.fromWorldMap and not ctx.toWorldMap then
    jyx3.state.autoSave()
  end
end)

jyx3.hook("bridge.showEndScene", function(ctx, next)
  local cleared = tonumber(jyx3.storage.get("ng_plus_unlocked") or 0) or 0
  jyx3.storage.set("ng_plus_unlocked", cleared + 1)
  return next(ctx)
end)

jyx3.hook("game.formatSaveSummary", function(ctx, next)
  local ng = jyx3.state.getFlagInt("ng_plus") + 1
  return "周目" .. tostring(ng) .. " · " .. next(ctx)
end)
```

---

## Recipe 7: Custom Role Panel Tabs, Quick HUD Buttons & Special Currency Shop

```lua
-- scripts/core/ui_extensions.lua
jyx3.api.register("OpenCampRest", function()
  if ShowYesOrNoSelectPanel("是否原地扎营休整？") then
    Rest()
    ShowToast("全队体力与气血已恢复！")
  end
end, { detail = "扎营休整快捷按钮回调" })

jyx3.hook("ui.getMainHudExtra", function(ctx, next)
  local ng = jyx3.state.getFlagInt("ng_plus") + 1
  return {
    difficultyBadge = "第" .. tostring(ng) .. "周目",
    statusText = "灵气：" .. tostring(jyx3.state.getFlagInt("lingqi")),
    quickButtons = {
      { id = "camp_rest", label = "帐篷休整", actionApi = "OpenCampRest" },
    },
  }
end)

jyx3.hook("ui.getRolePanelExtra", function(ctx, next)
  return {
    extraLines = { "境界：<color=#FFDB00>大宗师</color>" },
    maxSkillCount = 12,
    tabs = {
      {
        id = "passives",
        title = "天赋被动",
        lines = { "• 剑仙之体：生命上限突破 9999", "• 孤鸿影：回合结束触发再动" },
      },
    },
  }
end)

jyx3.api.register("BuyLingqiShopItem", function(shopId, itemId, qty, totalCost)
  local cur = jyx3.state.getFlagInt("lingqi")
  if cur < totalCost then
    jyx3.state.toast("灵气不足！", "warn")
    return false
  end
  jyx3.state.setFlagInt("lingqi", cur - totalCost)
  jyx3.state.addItem(itemId, qty, true)
  return true
end, { detail = "灵气商店扣费与发货接口" })

jyx3.hook("ui.getShopConfig", function(ctx, next)
  if ctx.shopId == "lingqi_shop" then
    return {
      title = "灵气秘阁",
      currencyLabel = "灵气",
      currencyAmount = jyx3.state.getFlagInt("lingqi"),
      customBuyApi = "BuyLingqiShopItem",
    }
  end
  return next(ctx)
end)
```
