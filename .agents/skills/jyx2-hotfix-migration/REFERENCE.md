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
| `CS.Jyx2.RoleInstance.LearnMagic` / `Jyx2LuaBridge.LearnMagic2` / `SetOneMagic` | `rpg.onLearnMagic` | `{ role, skillId, source: 'manual'\|'story'\|'setOneMagic', currentLevel, maxLevel, maxSkills, setLevel?, slotIndex?, itemId? }` → `{ ok, role?, code?: 0\|-1\|-2\|-3\|-4, reason?, log? }`; `next(ctx)` = default (+1 level up to `rules.maxSkillLevel`, ≤ `rules.maxSkillCount` skills). Runs for manuals, story `learnMagic2` and `setOneMagic`. |
| `CS.Jyx2.RoleInstance` value ranges (`Pinde` < 0, huge `Poison`, skill level) | manifest `rules` | `rules.attrCaps` (upper), `rules.attrMins` (lower; only `pinde` may go negative), `rules.maxSkillLevel`, `rules.maxSkillCount`; per save via `sdk.state.setRules`. Default `limitAttrs` clamps to them. |
| `MainUIPanel.OnUseItem` for target-less items (V1 ItemType 99) | `ItemDef.usableFromBag` + `useScript` / `rpg.onUseItemNoTarget` | ctx `{ item, count, inBattle: false }` → `{ ok, consumed?, message?, afterScript? }` (`api:Name` gets `[itemId]`). No role picker. |
| `XiakeUIPanel` leave button / `EnableKickTeammateBigMapOnly` | `rpg.canLeaveParty` | `{ role, roleIndex, inBattle, sceneId, isWorldMap }` → `{ allow, hidden?, reason?, runApi? }`; `runApi` replaces the engine leave flow (API gets `[characterId]`). |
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
| `CS.Jyx2.SkillCastResult.Run` / `CS.BattleRole.ShowDamage` | `battle.calcSkillDamage` | `{ caster, target, skill, skillLevel, rawSkillLevel, skillExp, baseDamage, branch: 'damage' \| 'drainMp', casterPos, targetPos, aimPos, distance, extraAtk, isExtraCast, isEstimate, state }` → `{ damage, popupText?, popupTone?, dodged?, immune?, reflectDamage?, lifestealHp?, hurt?, poison?, targetMpDelta?, casterMpDelta?, casterMaxMpDelta?, redirect?, endUnitTurn?, extraPopups?, logs? }`. 吸内 (`damageType` 1) runs with `branch: 'drainMp'` (`next(ctx)` = default MP deltas). `isEstimate` ctx/state are copies. |
| DamageCaculator heal / buff skills (`damageType` 4) | `battle.calcSkillSupport` | `{ state, caster, target, skill, skillLevel, rawSkillLevel, isExtraCast, isEstimate, base: { hp, mp, hurt, poison } }` → deltas `{ hp?, mp?, hurt?, poison?, popupText?, popupTone?, extraPopups?, logs? }`. |
| `AnqiSkillCastInstance` / hidden-weapon damage | `battle.calcItemDamage` | `{ state, caster, target, item, baseDamage, basePoison, casterPos, targetPos, distance, isEstimate }` → `DamageHookResult` (`damage`, `dodged`/`immune`, `hurt`, `poison`, MP deltas, reflect/lifesteal, popups, logs). |
| `SelectRolePanel.*` (出战选人) | `battle.getPartySelectConfig` / `battle.onPartySelected` | Config: `{ battleId, battleDef, party, requiredIds, maxPartySize }` → `{ title?, preselect?, locked?: [{ characterId, reason? }], hideSelectAll?, cancelLabel?, cancelApi? }` (`cancelApi(battleId, selectedIds)` returns the new selection). Selected: `{ battleId, battleDef, selected, party }` → `{ selected?: string[], extraUnits?: BattleExtraUnitSpec[] }` (spawn options + `nearCharacterId`, `controlledBy: 'ai'`); extra units exist before `battle.onInit`. |
| AI 恐惧 / 魅惑 / `SetTeammate` | `engine.forceAI` tag + `sdk.battle.setUnitTeam(unitId, team)` | `sdk.battle.setTag(unitId, 'engine.forceAI', true)` lets the AI play a player-side unit; `setUnitTeam` switches sides. |
| Shadow clones / summons | `sdk.battle.spawnUnit(opts)` | `{ characterId?, cloneOfUnitId?, role?, attrScale?: number \| { field: factor }, team?, col?, row?, nearUnitId?, hpRatio?, unitId?, unitIdPrefix?, name?, tags?, buffs? }`. Number `attrScale` = maxHp/maxMp/attack/defence only. |
| `InitBattleSpeed` / battle time scale | `sdk.battle.setSpeed(scale)` / `getSpeed()` / `setSpeedSteps(steps \| null)` | 0.5–4, a player setting (not saved in `modData`); the HUD speed button cycles the steps (default 1× / 2× / 3×). |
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
| `GameMainMenu.OnNewGameClicked` | `game.onNewGame` (`sdk.on`) | `{ runtime, protagonist, params? }`. Apply NG+ inheritance from `sdk.storage`. |
| `StoryEngine.DoLoadGame` | `game.onLoad` (`sdk.on`) | `{ runtime, save?, slotId?, sceneId? }` (`save` only when loading a slot). Rebuild derived caches from `modData` / `sdk.storage`. |
| `GameRuntimeData.SaveToFile` | `game.onSave` (`sdk.on`) | `{ slotId, label, save }`. Flush cached state into `modData`. |
| `SavePanel` / `modsetting.EnableSaveBigMapOnly` / "no loading during events" | `game.canSave` / `game.canLoad` / `jyx2Meta.saveWorldMapOnly` | `canSave` ctx `{ slotId, sceneId, isWorldMap, inBattle, isEventRunning, isAuto }`, `canLoad` ctx `{ slotId, sceneId, inBattle, isEventRunning }` → `{ allow, reason? }`. The save screen greys the slot out and shows `reason`; autosaves are skipped silently. |
| `GameRuntimeData.GenerateSaveSummaryInfo` | `game.formatSaveSummary` | `{ save, defaultSummary, slotId, summary }` → custom summary string. |
| `MapTeleportor.DoTransport` / `JYX2DebugPanel.OnChangeScene` | `game.onBeforeTeleport` | `{ fromSceneId, toSceneId, source: 'portal'\|'story'\|'mod'\|'debug', fromIsWorldMap?, force?, isDebug? }` → `{ allow: false, reason }` to block, `targetSceneId` to redirect. Teleport from code: `sdk.state.teleport(sceneId, { spawn?, pos?: { x, z, y?, rotY? }, source? })` (`spawn` = id/label of a portal leading in with `targetSpawn`, or a trigger/NPC/prop id). |
| `MapTeleportor.DoTransport` (post-move autosave) | `game.onAfterTeleport` (`sdk.on`) | `{ fromSceneId, toSceneId, fromWorldMap, toWorldMap }`. Call `sdk.state.autoSave()` when `fromWorldMap` is true. |
| `Jyx2Console.RunConsoleCommand` / `JYX2ConsolePanel` | `console.onCommand` & `sdk.console.register(cmd, fn, meta)` | Return string or `{ handled, message, closeConsole }`. Note `CustomConsoleCommandMeta` identifies command by `name`. |
| `GameMainMenu` new-game / NG+ buttons, `GameMainMenu.OnNewGameClicked` confirm | `ui.getTitleButtons`, `sdk.game.startNewGame({ params })`, `game.beforeNewGame` | `ui.getTitleButtons` → `[{ id, label, actionApi?, newGameParams?, disabled?, hint? }]` (`newGameParams` starts naming → roll directly; `actionApi` gets `[id]` and may call `sdk.game.startNewGame`, title screen only). `game.beforeNewGame` ctx `{ params }` → `{ allow?, reason?, confirmText?, params? }`. `params` reach `rpg.onRollProtagonist`, `ui.getRollPanelExtra` and `game.onNewGame`. |
| `RandomPropertyComponent` / roll panel layout | `ui.getRollPanelExtra` | ctx `{ role, params }` → `{ title?, attrOrder?: string[] (RoleInstance keys), attrLabels?, attrMax?, extraLines?, hideReroll? }`. |
| `GameSettingsPanel` extra options (effects on/off, …) | `ui.getSettingsExtra` + `game.onSettingChange` | `→ [{ id, label, type: 'toggle'\|'select', options?: [{ value, label }], default?, hint? }]`; values saved per MOD as `settings.<id>` (`sdk.game.getSetting(id)` / `setSetting`); `sdk.on('game.onSettingChange', ({ id, value }) => …)`. Skill VFX off: `sdk.battle.setVfxEnabled(false)` (popups stay; session-only, re-apply on startup). |

---

## 5. Data-Driven UI Extension Hooks (`ui.*`)

Replace Unity `GameObject.Find` / `Text.text` / `Button.onClick` patches with clean TypeScript data contracts:

| Legacy JYX2 Hotfix Target | JYX3 Hook | Return Shape |
| :--- | :--- | :--- |
| `XiakeUIPanel.*` | `ui.getRolePanelExtra` | `{ extraLines?: string[], tabs?: Array<{ id, title, lines: string[] }>, actions?: Array<{ id, label, actionApi, disabled? }>, maxSkillCount?: number, skillNotes?: Record<string, string> }` |
| `BattleMainUIPanel.ShowRole` / `GetHPColor1` / `BattleActionUIPanel.*` | `ui.getBattleHudExtra` | ctx `{ battle, activeUnit }` → `{ badges?: Array<{ label, value, color? }>, unitBadges?: Record<string, string[]>, activeHurtText?: string, hpColor?: string, actions?: Array<{ id, label, actionApi, disabled?, hint? }> (API gets [activeUnitId]), hiddenActions?, disabledActions? }` (`'move' \| 'attack' \| 'item' \| 'anqi' \| 'heal' \| 'depoison' \| 'use_poison' \| 'rest' \| 'wait'`; the engine refuses them too, AI included). |
| `MainUIPanel.RefreshDynamic` / `OnCreate` | `ui.getMainHudExtra` | `{ statusText?: string, difficultyBadge?: string, quickButtons?: Array<{ id, label, actionApi }> }` |
| `ShopUIPanel.*` | `ui.getShopConfig` | ctx `{ shopId, shop?, runtime }` → `{ title?, currencyLabel?, currencyAmount?, items?: Array<{ itemId, price, stock }>, customBuyApi?: string }`. Open any id (also virtual ones fully stocked by this hook) with `ctx.openShop(shopId)` / `sdk.ui.openShop(shopId)` (awaits close). |
| `BagUIPanel` tabs / sub-filters | `ui.getBagTabs` / `ui.filterBagItem` / `sdk.ui.openBag` | `getBagTabs` ctx `{ tab, subTab?, runtime }` → `{ subTabs?: [{ id, label }], activeSubTab?, selectItemId? }`; `filterBagItem` ctx `{ item, count, tab, subTab?, defaultVisible }` → `boolean`; `sdk.ui.openBag({ tab?, subTab?, itemId? })`. |
| `GUIUtility.systemCopyBuffer` | `sdk.ui.copyText(text)` | `Promise<boolean>`. |
| `ryvideoplayer` / `VideoPlayer` | `await ctx.playVideo(path, opts?)` / `sdk.media.playVideo` | `assets/video/*.mp4\|webm` → `'ended' \| 'skipped' \| 'error'`; opts `{ skippable?, muteBgm?, volume?, fit? }`. Esc / Space / Enter / click skip; music pauses meanwhile. |
| Mini-game panels (chess, rhythm, 双修) | `CustomPanelSpec` realtime fields + `await ctx.openPanel(id, params)` | `tickMs` + `onTickApi` (`[panelId, elapsedMs]`), `keyBindings: [{ key, actionApi, on? }]`, `closeOnEsc`, `background`, widgets `grid { rows, cols, cells, cellApi }` (`[panelId, row, col]`) and `layer { items: [{ x, y, w, h (%), image?, text?, actionApi? }] }`, `progress.animateMs`, hold buttons `holdApi` (`[id, 'down'\|'up']`). Finish with `sdk.ui.closePanel(id, result)`; the story's `await ctx.openPanel` returns `result`. |
| `Input.GetKeyDown` hotkeys (quick use, toggles) | `sdk.ui.registerHotkey({ id, key, context, actionApi, label? })` | `context: 'world'\|'battle'\|'rolePanel'\|'bag'\|'any'`; API gets `actionArgs` or `[id]`; players rebind under Settings → MOD settings. |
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
