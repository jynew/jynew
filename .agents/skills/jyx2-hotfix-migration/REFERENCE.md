# JYX2 Hotfix → JYX3 Core Hook & SDK Reference

Complete 1-to-1 lookup table covering legacy JYX2 `util.hotfix_ex(CS.*, ...)` hooks and their JYX3 equivalents.

## 1. RPG & Item Hooks (`rpg.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / Mechanism | `ctx` & Return Contract |
| :--- | :--- | :--- |
| `CS.Jyx2.RoleInstance.GetMoveAbility` | `rpg.getMovePoints` | `ctx = { unit, role, mod }` → return `number` (`>= 0`). Check buffs via `ctx.unit.buffs["..."]` or `jyx3.battle.getBuff(...)`. |
| `CS.Jyx2.RoleInstance.LevelUp` | `rpg.onLevelUp` | `ctx = { role, prevLevel, newLevel, mod }` → return `{ role, logs? }`. Mutate `ctx.role` growth (IQ scaling, weapon proficiency, full restore) and return it. |
| `CS.Jyx2.RoleInstance.CanLevelUp` | `rpg.getMaxLevel` / `rpg.canLevelUp` | `rpg.getMaxLevel`: `{ role }` → `number` (default `30`). `rpg.canLevelUp`: `{ role, expNeeded, maxLevel }` → `boolean`. |
| `CS.Jyx2.RoleInstance.GetLevelUpExp` / `CS.GameConst.GetUPNumber` | `rpg.getLevelUpExp` | `ctx = { level, role? }` → return `number` (EXP needed for `level`). |
| `CS.Jyx2.RoleInstance.LimitAllAttrs` | `rpg.limitAttrs` | `ctx = { role, inParty }` → return modified `role` with custom stat caps (e.g. `maxHp` > 999, passive stat floors/ceilings). |
| `CS.Jyx2.RoleInstance.GetEffectiveStats` (equipment bonuses) | `rpg.getEffectiveStats` | `ctx = { role, stats }` → return `{ attack, defence, qinggong, maxHp, maxMp, attackPoison }`. |
| `CS.Jyx2.RoleInstance.CanUseItem` | `rpg.canUseItem` | `ctx = { role, item }` → return `{ ok: boolean, reason?: string, needsCastration?: boolean }`. Supports custom skill count caps, mpType rules, passive bypasses. |
| `CS.Jyx2.RoleInstance.UseItem` / `MainUIPanel.OnUseItem` | `rpg.onUseItem` | `ctx = { role, item, mod }` → return `{ ok, role, consumed, message, afterScript? }`. Set `afterScript = "scriptKey"` or `"api:CustomApiName"` to trigger scripts on item use (e.g. `itemType == 99`). |
| `CS.Jyx2.RoleInstance.UnequipItem` | `rpg.onUnequipItem` (`jyx3.on`) | `ctx = { role, item, slot }` (`"weapon" \| "armor" \| "manual"`). Use for unequip side effects (e.g. dismissing summons / clearing flags). |
| `CS.Jyx2.RoleInstance.LianZhiItem` | `rpg.onCraftItem` | `ctx = { role, manual, mod, inventory? }` → return `{ role, craftedItems: { { itemId, count } }, logs? }`. Supports batch crafting while preserving leftover `expForItem`. |
| `CS.Jyx2.RoleInstance.LearnMagic` | `rpg.onLearnSkill` | `ctx = { role, skillId, level, mod }` → return `{ role, allow?: boolean, reason?: string }`. |
| `CS.Jyx2.RoleInstance.OnRest` (out of battle) | `rpg.onRestParty` | `ctx = { party, mod, kind }` (`"rest" \| "restFight" \| "restTeam"`) → return `RoleInstance[]`. |
| `CS.Jyx2.HealSkillCastInstance.GetCastSize` / `AnqiSkillCastInstance.GetCastSize` | `rpg.getActionRange` | `ctx = { ability, mode, unit? }` (`mode`: `"heal" \| "use_poison" \| "depoison" \| "anqi"`) → return `number` (e.g. `math.min(10, next(ctx))`). |
| `CS.GameMainMenu.DoGeneratePlayerRole` / `GenerateRamdomPro` / `RandomPropertyComponent` | `rpg.onRollProtagonist` | `ctx = { role, def, useJyx2Roller }` → return modified `role` (e.g. NG+ bonus initial stats). |

---

## 2. Tactical Battle Hooks (`battle.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / Mechanism | `ctx` & Return Contract |
| :--- | :--- | :--- |
| `CS.Jyx2.BattleFieldModel.InitBattleModel` | `battle.onInit` | `ctx = { battleDef, state }` → apply initial buffs via `jyx3.battle.setBuff`, summon units via `jyx3.battle.spawnUnit`, or return modified `state`. |
| Custom initiative / speed sort in `InitBattleModel` | `battle.sortTurnOrder` | `ctx = { units, round }` → return `string[]` (ordered `unitId` array). |
| `CS.Jyx2.RoleInstance.GetSkillsList` | `battle.getUsableSkills` | `ctx = { unit, skills, mod }` → return filtered `Array<{ skillId, level, exp }>` (e.g. hide passive neigong `damageType == 10`). |
| `CS.Jyx2.BattleFieldModel.GetNextActiveRole` | `battle.onTurnStart` | `ctx = { state, unit }` → return `{ state?, skipTurn?: boolean, skipText?: string, popups?, logs? }`. Handles 点穴/龟息 skip turn and turn-begin buff triggers. |
| `CS.Jyx2.BattleFieldModel.OnActioned` | `battle.onTurnEnd` | `ctx = { state, unit, wasWaiting }` → return `{ state?, extraTurnUnitId?: string, popups?, logs? }` (or call `jyx3.battle.queueExtraTurn(unitId)`). Engine automatically saves & restores original queue slot after extra turn! |
| `CS.Jyx2.RangeLogic.GetSkillCoverBlocks` | `battle.getSkillCoverCells` | `ctx = { casterPos, targetPos, skillId, skillLevel, coverType, cells }` → return `GridCoord[]` (`{ { col = ..., row = ... } }`). |
| `CS.BattleActionUIPanel.OnBlockConfirmed` (skill swap / pre-cast) | `battle.beforeSkillCast` | `ctx = { state, caster, skillId, targetPos }` → return `{ cancel?: boolean, reason?: string, skillId?: string, targetPos?: { col, row } }`. |
| `CS.Jyx2.SkillCastInstance.CastMP` | `battle.onCastMp` | `ctx = { caster, skill, skillLevel, needMp, expGot, skillExpGain }` → return `{ needMp?, expGot?, skillExpGain?, logs? }`. Set `skillExpGain = 0` to block mastery growth for special skills. |
| `CS.Jyx2.RoleInstance.GetExtraAttack` | `battle.getExtraAttack` | `ctx = { caster, skill, weapon, armor }` → return `number` (weapon + skill synergy bonus). |
| `CS.Jyx2.SkillCastResult.Run` / `CS.BattleRole.ShowDamage` | `battle.calcSkillDamage` | `ctx = { caster, target, skill, skillLevel, baseDamage, extraAtk, distance, isExtraCast, isEstimate, state }` → return `{ damage, popupText?, popupTone?, dodged?, immune?, reflectDamage?, lifestealHp?, extraPopups?, logs? }`. |
| `CS.Jyx2.SkillCastHelper.ExecuteBeHit` | `battle.afterSkillHit` | `ctx = { state, caster, target, skill, skillLevel, damage, killed, isExtraCast }` → apply/clear buffs via `jyx3.battle.*`, consume auto-trigger items via `jyx3.state.addItem`, return `{ state?, popups?, logs? }`. |
| Unit death / KO triggers | `battle.onUnitDeath` (`jyx3.on`) | `ctx = { state, unit, killer }`. Trigger on-kill passives, loot, or extra turns (`jyx3.battle.queueExtraTurn`). |
| `CS.Jyx2.Battle.BattleLoop.Zuoyouhubo` | `battle.canDoubleAttack` | `ctx = { caster, skill, state }` → return `boolean`. Supports weapon/buff/HP-threshold/probability/solo double-attack rules. |
| `CS.Jyx2.RoleInstance.OnRest` (in battle) | `battle.onRest` | `ctx = { state, unit }` → return `{ state?, popups?, logs? }`. Supports % HP/MP/Tili/Hurt recovery or passive full heal (以逸待劳). |
| Custom battle AI override | `battle.decideAI` | `ctx = { state, unit, mod }` → return `{ moveTo?, skillId?, targetPos?, actionKind? }` or `next(ctx)`. |
| `CS.Jyx2.BattleManager.CalExpGot` | `battle.onVictoryRewards` | `ctx = { battleDef, party, inventory, mod, unitExpBonus, battle }` → return `{ party, inventory, silverGain, logs }`. |

---

## 3. Lua Bridge Hooks (`bridge.*`)

Intercept any story/event script call without shadowing global functions:

| Legacy JYX2 Hotfix Target | JYX3 Hook | `ctx` Fields |
| :--- | :--- | :--- |
| `Jyx2LuaBridge.AddAttr` / `AddAttack` / `AddQimen` / `AddShuadao` / `AddHp` / `AddMp` | `bridge.addAttr` | `{ roleId, attr, value, dispName }` (normalize/clamp/log stat mutations) |
| `Jyx2LuaBridge.AddEthics` | `bridge.addEthics` | `{ delta }` (e.g. allow negative ethics on evil route by mutating via `jyx3.state.updateRole`) |
| `Jyx2LuaBridge.AddRepute` | `bridge.addRepute` | `{ delta }` |
| `Jyx2LuaBridge.AddItem` | `bridge.addItem` | `{ itemId, count, showHint }` (append adventure log, bonus drops) |
| `Jyx2LuaBridge.Join` | `bridge.join` | `{ roleId, showHint }` |
| `Jyx2LuaBridge.Leave` | `bridge.leave` | `{ roleId, showHint }` |
| `Jyx2LuaBridge.Dead` | `bridge.dead` | `{}` (prevent game-over on story fights or trigger custom revival) |
| `Jyx2LuaBridge.jyx2_ShowEndScene` | `bridge.showEndScene` | `{}` (increment NG+ 周目 in `jyx3.storage` before/after `next(ctx)`) |
| `ChatUIPanel.ShowCharacter` / `GetRoleName` | `bridge.talk` | `{ roleId, content, talkName, talkType }` |
| `Jyx2LuaBridge.TryBattle` | `bridge.tryBattle` | `{ battleId }` → returns `boolean` |
| `Jyx2LuaBridge.OpenScene` | `bridge.openScene` | `{ sceneId }` |

---

## 4. Game Lifecycle & Console Hooks (`game.*`, `console.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / SDK | Notes |
| :--- | :--- | :--- |
| `GameMainMenu.OnNewGameClicked` | `game.onNewGame` (`jyx3.on`) | `ctx = { runtime, protagonist }`. Apply NG+ inheritance from `jyx3.storage`. |
| `StoryEngine.DoLoadGame` | `game.onLoad` (`jyx3.on`) | `ctx = { save?, runtime }`. Rebuild derived caches from `save.modData`. |
| `GameRuntimeData.SaveToFile` | `game.onSave` (`jyx3.on`) | `ctx = { slotId, save }`. Flush any cached state into `modData`. |
| `GameRuntimeData.GenerateSaveSummaryInfo` | `game.formatSaveSummary` | `ctx = { save, defaultSummary }` → return custom summary string (e.g. `周目2 · 困难 · 30级`). |
| `MapTeleportor.DoTransport` / `JYX2DebugPanel.OnChangeScene` | `game.onBeforeTeleport` | `ctx = { fromSceneId, toSceneId, isDebug }` → return `{ allow = false, reason = "..." }` to block debug teleport on hard mode, or `{ allow = true, targetSceneId = ... }`. |
| `MapTeleportor.DoTransport` (post-move autosave) | `game.onAfterTeleport` (`jyx3.on`) | `ctx = { fromSceneId, toSceneId, fromWorldMap, toWorldMap }`. Call `jyx3.state.autoSave()` when `ctx.fromWorldMap` is true. |
| `Jyx2Console.RunConsoleCommand` / `JYX2ConsolePanel` | `console.onCommand` & `jyx3.console.register(cmd, fn, meta)` | Return `{ handled = true, message = "...", closeConsole = false }` to disable built-in cheats or add codes like `DALL` / `LOG`. |

---

## 5. Data-Driven UI Extension Hooks (`ui.*`)

Replace Unity `GameObject.Find` / `Text.text` / `Button.onClick` patches with clean data contracts:

| Legacy JYX2 Hotfix Target | JYX3 Hook | Return Shape |
| :--- | :--- | :--- |
| `XiakeUIPanel.GetInfoText` / `GetSkillText` / `OnCreate` / `RefreshCurrentRole` | `ui.getRolePanelExtra` | `{ extraLines?: string[], tabs?: { { id, title, lines: string[] } }, actions?: { { id, label, actionApi, disabled? } }, maxSkillCount?: number, skillNotes?: { [skillId] = "..." } }` |
| `BattleMainUIPanel.ShowRole` / `RoleInstance.GetHPColor1` / `HUDItem.UpdateHpColor` | `ui.getBattleHudExtra` | `{ badges?: { { label, value, color? } }, unitBadges?: { [unitId] = { "断筋", ... } }, activeHurtText?: string, hpColor?: string }` |
| `MainUIPanel.RefreshDynamic` / `MainUIPanel.OnCreate` (马车/帐篷快捷按钮) | `ui.getMainHudExtra` | `{ statusText?: string, difficultyBadge?: string, quickButtons?: { { id, label, actionApi } } }` |
| `ShopUIPanel.LoadShopItems` / `RefreshMoney` / `OnConfirmClick` (灵气商店) | `ui.getShopConfig` | `{ title?, currencyLabel?, currencyAmount?, items?: { { itemId, price, stock } }, customBuyApi?: string }` |
| `UIHelper.GetItemDesText` | `ui.getItemDescription` | `ctx = { item, defaultText }` → return rich string (supports `<color=#hex>...</color>`). |
| `Jyx2ItemUI.GetItemNameColorStr` | `ui.getItemNameColor` | `ctx = { item }` → return CSS color string (e.g. `"#FACC15"`, `"#C084FC"`) or `nil`. |
| `GameInfoPanel.OnShowPanel` / `GameMainMenu.OnShowPanel` (版本/开始周目N按钮) | `ui.getVersionBanner` | `{ text?: string, extraButtons?: { { id, label, actionApi } } }` |
| Custom Unity UI Prefabs / New Mod Modal Panels | `ui.renderCustomPanel` + `jyx3.ui.openPanel(panelId, params?)` | Declarative multi-tab Wuxia modal panel (`title`, `subtitle`, `size`, `headerBadges`, `tabs` with `banner`/`stats`/`progress`/`text`/`cards`/`list`/`actions`/`divider` widgets, `footerActions`). Buttons invoke registered custom Lua APIs via `actionApi` / `actionArgs` and auto-refresh via `jyx3.ui.refreshPanel()`. |

---

## 6. Obsolete Legacy Unity Hacks (Drop Safely)

Do **not** port these — JYX3 handles them natively or they are Unity-specific artifacts:
- `ReleaseNotePanel.ShowReleaseNote*` (Unity UGUI 65,535-vertex `Text` mesh overflow workaround — HTML/CSS has no vertex limit).
- `XiakeUIInputContext.OnUpdate`, `BagUIInputContext.OnUpdate`, `BattleActionInputContext.OnUpdate`, `Jyx2_PlayerInput.UpdateUIInput` (Unity old InputSystem gamepad navigation hacks).
- `SavePanel.GetArchiveIndexList` / `GameOver.GetArchiveIndexList` (JYX3 already provides scoped multi-slot saves per MOD).
- `GameMainMenu.OnQuitGameClicked`, `GameSettingManager.SetDebugMode`, `GameSettingManager.SetLanguage`, `GeneralSettingsPanel.InitLanguageSetting`.
- `BigMapLocationNameDrawer.JudgeIfIgnoreLocationNameDisplay`, `Jyx2SkillDisplayAsset.Get`, `SkillCastHelper.DisplayBlockEft` / `DisplayCastEft` (configure VFX directly in `data/skills.json` `vfxConfig` instead).
- `SelectRolePanel.*` (JYX3 `BattleSelectRoleModal` already handles battle party selection cleanly).
