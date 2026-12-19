# JYX2 Hotfix → JYX3 Core Hook & SDK Reference

Complete 1-to-1 lookup table covering legacy JYX2 `util.hotfix_ex(CS.*, ...)` hooks and their JYX3 pure TypeScript equivalents, plus verified strict TypeScript contract pitfalls.

---

## 1. RPG & Item Hooks (`rpg.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / Mechanism | `ctx` & Return Contract |
| :--- | :--- | :--- |
| `CS.Jyx2.RoleInstance.GetMoveAbility` | `rpg.getMovePoints` | `{ unit, role, mod }` → `number` (`>= 0`). Check buffs via `ctx.unit.buffs["..."]` or `sdk.battle.getBuff(...)`. |
| `CS.Jyx2.RoleInstance.LevelUp` | `rpg.onLevelUp` | `{ role, prevLevel, newLevel, mod }` → `{ role, logs? }`. |
| `CS.Jyx2.RoleInstance.CanLevelUp` | `rpg.getMaxLevel` / `rpg.canLevelUp` | `rpg.getMaxLevel`: `{ role }` → `number` (default `30`). `rpg.canLevelUp`: `{ role, expNeeded, maxLevel }` → `boolean`. |
| `CS.Jyx2.RoleInstance.GetLevelUpExp` / `CS.GameConst.GetUPNumber` | `rpg.getLevelUpExp` | `{ level, role? }` → `number` (EXP needed for `level`). |
| `CS.Jyx2.RoleInstance.LimitAllAttrs` | `rpg.limitAttrs` | `{ role, inParty }` → modified `RoleInstance` with custom stat caps (capture raw pre-clamp values before calling `next(ctx)`). |
| `CS.Jyx2.RoleInstance.GetEffectiveStats` | `rpg.getEffectiveStats` | `{ role, stats }` → `{ attack, defence, qinggong, maxHp, maxMp, attackPoison }`. |
| `CS.Jyx2.RoleInstance.CanUseItem` | `rpg.canUseItem` | `{ role, item }` → `{ ok: boolean, reason?: string, needsCastration?: boolean }`. |
| `CS.Jyx2.RoleInstance.UseItem` / `MainUIPanel.OnUseItem` | `rpg.onUseItem` | `{ role, item, mod }` → `{ ok, role, consumed, message, afterScript? }`. Set `afterScript = "events/..."` or `"api:CustomApiName"`. |
| `CS.Jyx2.RoleInstance.UnequipItem` | `rpg.onUnequipItem` (`sdk.on`) | `{ role, item, slot }` (`'weapon' \| 'armor' \| 'manual'`). |
| `CS.Jyx2.RoleInstance.LianZhiItem` | `rpg.onCraftItem` | `{ role, manual, mod, inventory? }` → `{ role, craftedItems: Array<{ itemId, count }>, logs? }`. |
| `CS.Jyx2.RoleInstance.LearnMagic` | `rpg.onLearnSkill` | `{ role, skillId, level, mod }` → `{ role, allow?: boolean, reason?: string }`. |
| `CS.Jyx2.RoleInstance.OnRest` (out of battle) | `rpg.onRestParty` | `{ party, mod, kind }` (`'rest' \| 'restFight' \| 'restTeam'`) → `RoleInstance[]`. |
| `CS.Jyx2.HealSkillCastInstance.GetCastSize` / `AnqiSkillCastInstance.GetCastSize` | `rpg.getActionRange` | `{ ability, mode, unit? }` (`mode`: `'heal' \| 'use_poison' \| 'depoison' \| 'anqi'`) → `number` (e.g. `Math.min(10, next(ctx))`). |
| `CS.GameMainMenu.DoGeneratePlayerRole` / `GenerateRamdomPro` / `RandomPropertyComponent` | `rpg.onRollProtagonist` | `{ role, def, useJyx2Roller }` → modified `RoleInstance`. |

---

## 2. Tactical Battle Hooks (`battle.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / Mechanism | `ctx` & Return Contract |
| :--- | :--- | :--- |
| `CS.Jyx2.BattleFieldModel.InitBattleModel` | `battle.onInit` | `{ battleDef, state }` → apply buffs via `sdk.battle.setBuff`, spawn units via `sdk.battle.spawnUnit`, return `{ state }`. |
| Custom initiative / speed sort in `InitBattleModel` | `battle.sortTurnOrder` | `{ units, round }` → `string[]` (ordered **`unitId`** array). |
| `CS.Jyx2.RoleInstance.GetSkillsList` | `battle.getUsableSkills` | `{ unit, skills, mod }` → filtered `Array<{ skillId, level, exp }>`. |
| `CS.Jyx2.BattleFieldModel.GetNextActiveRole` | `battle.onTurnStart` | `{ state, unit }` → `{ state?, skipTurn?: boolean, skipText?: string, popups?, logs? }`. |
| `CS.Jyx2.BattleFieldModel.OnActioned` | `battle.onTurnEnd` | `{ state, unit, wasWaiting }` → `{ state?, extraTurnUnitId?: string, popups?, logs? }` (or `sdk.battle.queueExtraTurn(unitId)`). |
| `CS.Jyx2.RangeLogic.GetSkillCoverBlocks` | `battle.getSkillCoverCells` | `{ casterPos, targetPos, skillId, skillLevel, coverType, cells }` → `GridCoord[]` (`Array<{ col, row }>`). |
| `CS.BattleActionUIPanel.OnBlockConfirmed` | `battle.beforeSkillCast` | `{ state, caster, skillId, targetPos }` → `{ cancel?: boolean, reason?: string, skillId?: string, targetPos?: GridCoord }`. |
| `CS.Jyx2.SkillCastInstance.CastMP` | `battle.onCastMp` | `{ caster, skill, skillLevel, needMp, expGot, skillExpGain }` → `{ needMp?, expGot?, skillExpGain?, logs? }`. |
| `CS.Jyx2.RoleInstance.GetExtraAttack` | `battle.getExtraAttack` | `{ caster, skill, weapon, armor }` → `number`. |
| `CS.Jyx2.SkillCastResult.Run` / `CS.BattleRole.ShowDamage` | `battle.calcSkillDamage` | `{ caster, target, skill, skillLevel, baseDamage, extraAtk, distance, isExtraCast, isEstimate, state }` → `{ damage, popupText?, popupTone?, dodged?, immune?, reflectDamage?, lifestealHp?, extraPopups?, logs? }`. |
| `CS.Jyx2.SkillCastHelper.ExecuteBeHit` | `battle.afterSkillHit` | `{ state, caster, target, skill, skillLevel, damage, killed, isExtraCast }` → mutate buffs via `sdk.battle.*`, return `{ state?, popups?, logs? }`. |
| Unit death / KO triggers | `battle.onUnitDeath` (`sdk.on`) | `{ state, unit, killer }`. Trigger on-kill passives, loot, or extra turns. |
| `CS.Jyx2.Battle.BattleLoop.Zuoyouhubo` | `battle.canDoubleAttack` | `{ caster, skill, state }` → `boolean`. |
| `CS.Jyx2.RoleInstance.OnRest` (in battle) | `battle.onRest` | `{ state, unit }` → `{ state?, popups?, logs? }`. |
| Custom battle AI override | `battle.decideAI` | `{ state, unit, mod }` → `{ moveTo?, skillId?, targetPos?, actionKind? }` or `next(ctx)`. |
| `CS.Jyx2.BattleManager.CalExpGot` | `battle.onVictoryRewards` | `{ battleDef, battleState, party, inventory, unitExpBonus }` → adjust `battleDef.rewardExp` (NOT `battleDef.exp`), return `next(...)`. |

---

## 3. Story Bridge Hooks (`bridge.*`)

Intercept any story/event script call without shadowing global functions:

| Legacy JYX2 Hotfix Target | JYX3 Hook | `ctx` Fields |
| :--- | :--- | :--- |
| `Jyx2LuaBridge.AddAttr` / `AddAttack` / `AddHp` / `AddMp` | `bridge.addAttr` | `{ roleId, attr, value, dispName }` |
| `Jyx2LuaBridge.AddEthics` | `bridge.addEthics` | `{ delta }` |
| `Jyx2LuaBridge.AddRepute` | `bridge.addRepute` | `{ delta }` |
| `Jyx2LuaBridge.AddItem` | `bridge.addItem` | `{ itemId, count, showHint }` |
| `Jyx2LuaBridge.Join` | `bridge.join` | `{ roleId, showHint }` |
| `Jyx2LuaBridge.Leave` | `bridge.leave` | `{ roleId, showHint }` |
| `Jyx2LuaBridge.Dead` | `bridge.dead` | `{}` |
| `Jyx2LuaBridge.jyx2_ShowEndScene` | `bridge.showEndScene` | `{}` (persist NG+ 周目 in `sdk.storage` here) |
| `ChatUIPanel.ShowCharacter` / `GetRoleName` | `bridge.talk` | `{ roleId, content, talkName, talkType }` |
| `Jyx2LuaBridge.TryBattle` | `bridge.tryBattle` | `{ battleId }` → `boolean` |
| `Jyx2LuaBridge.OpenScene` | `bridge.openScene` | `{ sceneId }` |

---

## 4. Game Lifecycle & Console Hooks (`game.*`, `console.*`)

| Legacy JYX2 Hotfix Target | JYX3 Hook / SDK | Notes |
| :--- | :--- | :--- |
| `GameMainMenu.OnNewGameClicked` | `game.onNewGame` (`sdk.on`) | `{ runtime, protagonist }`. Apply NG+ inheritance from `sdk.storage`. |
| `StoryEngine.DoLoadGame` | `game.onLoad` (`sdk.on`) | `{ save?, runtime }`. Rebuild derived caches from `modData` / `sdk.storage`. |
| `GameRuntimeData.SaveToFile` | `game.onSave` (`sdk.on`) | `{ slotId, save }`. Flush cached state into `modData`. |
| `GameRuntimeData.GenerateSaveSummaryInfo` | `game.formatSaveSummary` | `{ slotId, summary }` → custom summary string. |
| `MapTeleportor.DoTransport` / `JYX2DebugPanel.OnChangeScene` | `game.onBeforeTeleport` | `{ fromSceneId, toSceneId, force?, isDebug? }` → `{ allow: false, reason }` to block. |
| `MapTeleportor.DoTransport` (post-move autosave) | `game.onAfterTeleport` (`sdk.on`) | `{ fromSceneId, toSceneId, fromWorldMap, toWorldMap }`. Call `sdk.state.autoSave()` when `fromWorldMap` is true. |
| `Jyx2Console.RunConsoleCommand` / `JYX2ConsolePanel` | `console.onCommand` & `sdk.console.register(cmd, fn, meta)` | Return string or `{ handled, message, closeConsole }`. Note `CustomConsoleCommandMeta` identifies command by `name`. |

---

## 5. Data-Driven UI Extension Hooks (`ui.*`)

Replace Unity `GameObject.Find` / `Text.text` / `Button.onClick` patches with clean TypeScript data contracts:

| Legacy JYX2 Hotfix Target | JYX3 Hook | Return Shape |
| :--- | :--- | :--- |
| `XiakeUIPanel.*` | `ui.getRolePanelExtra` | `{ extraLines?: string[], tabs?: Array<{ id, title, lines: string[] }>, actions?: Array<{ id, label, actionApi, disabled? }>, maxSkillCount?: number, skillNotes?: Record<string, string> }` |
| `BattleMainUIPanel.ShowRole` / `GetHPColor1` | `ui.getBattleHudExtra` | `{ badges?: Array<{ label, value, color? }>, unitBadges?: Record<string, string[]>, activeHurtText?: string, hpColor?: string }` |
| `MainUIPanel.RefreshDynamic` / `OnCreate` | `ui.getMainHudExtra` | `{ statusText?: string, difficultyBadge?: string, quickButtons?: Array<{ id, label, actionApi }> }` |
| `ShopUIPanel.*` | `ui.getShopConfig` | `{ title?, currencyLabel?, currencyAmount?, items?: Array<{ itemId, price, stock }>, customBuyApi?: string }` |
| `UIHelper.GetItemDesText` | `ui.getItemDescription` | `{ item, defaultText }` → rich string (`<color=#hex>...</color>` supported). |
| `Jyx2ItemUI.GetItemNameColorStr` | `ui.getItemNameColor` | `{ item }` → CSS color string (e.g. `'#FACC15'`) or `undefined`. |
| `GameInfoPanel` / `GameMainMenu` | `ui.getVersionBanner` | `{ text?: string, extraButtons?: Array<{ id, label, actionApi }> }` |
| Custom Unity UI Prefabs / New Mod Modal Panels | `sdk.ui.panel(panelId, render)` / `defineCustomPanel` + `sdk.ui.openPanel(panelId, params?)` | Multi-tab `CustomPanelSpec` (see exact contract in §7 below). Buttons trigger custom APIs via `action: { id, label, actionApi, actionArgs, closeAfter? }` and refresh via `sdk.ui.refreshPanel()`. |

---

## 6. Obsolete Legacy Unity Hacks (Drop Safely)

Do **not** port these — JYX3 handles them natively or they are Unity-specific artifacts:
- `ReleaseNotePanel.ShowReleaseNote*` (Unity UGUI 65,535-vertex `Text` mesh overflow workaround — HTML/CSS has no vertex limit).
- `XiakeUIInputContext.OnUpdate`, `BagUIInputContext.OnUpdate`, `BattleActionInputContext.OnUpdate`, `Jyx2_PlayerInput.UpdateUIInput` (Unity old InputSystem gamepad navigation hacks).
- `SavePanel.GetArchiveIndexList` / `GameOver.GetArchiveIndexList` (JYX3 already provides scoped multi-slot saves per MOD).
- `GameMainMenu.OnQuitGameClicked`, `GameSettingManager.SetDebugMode`, `GameSettingManager.SetLanguage`, `GeneralSettingsPanel.InitLanguageSetting`.
- `BigMapLocationNameDrawer.JudgeIfIgnoreLocationNameDisplay`, `Jyx2SkillDisplayAsset.Get`, `SkillCastHelper.DisplayBlockEft` / `DisplayCastEft` (configure VFX directly in `data/skills.json` `vfxConfig` / `castVfx` / `blockVfx` instead).
- `SelectRolePanel.*` (JYX3 `BattleSelectRoleModal` handles battle party selection natively).

---

## 7. Strict TypeScript & SDK Contract Pitfalls

Exact gotchas verified against `jyx3/src/sdk/story.ts`, `jyx3/src/core/schema/modSchema.ts`, and `jyx3/src/core/extensions/coreHookTypes.ts`:

| Area | Wrong Assumption | Exact JYX3 Contract |
| :--- | :--- | :--- |
| `StoryContext` arities | Passing `StoryBridgeHost`'s extra `showHint: boolean` (`ctx.addHp(0, 10, true)`, `ctx.leave(1, false)`, `ctx.haveItem(2075, 1)`) | `ctx.addHp(roleId, delta)` (**2 args**), `ctx.addMp(roleId, delta)` (**2 args**), `ctx.addExp(roleId, delta)` (**2 args**), `ctx.leave(roleId)` (**1 arg**), `ctx.join(roleId)` (**1 arg**), `ctx.haveItem(itemId)` (**1 arg**), `ctx.tryBattle(battleId)` (**1 arg**), `ctx.darkScene()` / `ctx.lightScene()` (**0 args**). |
| `BattleDef` EXP field | `battleDef.exp` | **`battleDef.rewardExp`** (whereas `DynamicBattleConfig` uses `exp`). |
| `DynamicBattleConfig` | `{ mapScene, exp, music, teamMates, autoTeamMates, enemies }` | Only **`{ mapScene?: string; exp?: number; music?: number; enemies: DynamicBattleEnemySpec[] }`** (no `teamMates` or `autoTeamMates`). |
| `battle.calcSkillDamage` & `BattleUnit` | `{ attacker, defender, ... }` and `unit.id` | Context fields are **`caster`** and **`target`** (plus `skill`, `skillLevel`, `baseDamage`, `isEstimate`); `BattleUnit` ID field is **`unitId`**. |
| `CustomPanelSpec` | `{ title, tabs: [{ id, label, widgets: [{ type: 'cards', cards: [...] }] }] }` | **`id`** is **required** on `CustomPanelSpec`. `CustomPanelTab` uses **`title`** (not `label`). `headerBadges` items use **`{ label, value, color? }`** (not `tone`). |
| `CustomPanelWidget` | `type: 'cards' \| 'text' \| 'stats' \| 'divider'` | Discriminant is **`kind:`**. `cards` uses **`items: CustomPanelCardItem[]`** (with `id` and `action: { id, label, actionApi, actionArgs?, closeAfter? }`); `text` uses **`lines: string[]`**; `stats` uses `{ kind: 'stats', columns?, items }`; `divider` uses `{ kind: 'divider', label? }`. |
| `CustomPanelRarity` | `'uncommon'` | Strictly **`'common' \| 'rare' \| 'epic' \| 'legendary' \| 'mythic'`**. |
| `ui.getMainHudExtra` | `buttons: [...]` | **`quickButtons: [...]`**. |
| Lua `..` / `tostring` in strict TS | `String(expr ?? '')` or `String((expr as unknown) ?? '')` → triggers **`TS2869`** | Export `luaStr(v: unknown): string { return v === null || v === undefined ? '' : String(v); }` and emit `ry.luaStr(expr)`. |
| `data/custom-tables.json` | Duplicate `id` rows across composite keys | Every row in `CustomTableDef.rows` **must** have a unique string `id`. |
| `TsModRuntime` test inspection | `runtime.listHooks()` / `cmd.command` | Use `runtime.getRegisteredHooks()`, `runtime.getCustomApis()`, `runtime.getConsoleCommands()` (command key is `name`). |
| `AGENTS.md` generator test | Mentioning `pnpm run validate:mod` inside `modAgentsDocs.ts` | Forbidden by `src/core/__tests__/modProjectFormat.test.ts` (standalone MOD folders do not ship engine CLI). |
