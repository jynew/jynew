import type { ModPackage } from '../schema/modSchema';
import type { ModCloneOrigin } from '../store/modSourceSchema';
import type { AiModContextSnapshot } from './modProjectFormat';

export const JYX3_GITHUB_REPO_URL = 'https://github.com/jynew/jynew';
export const JYX3_GITHUB_TREE_URL = `${JYX3_GITHUB_REPO_URL}/tree/main/jyx3`;
export const JYX3_GITHUB_BLOB_BASE = `${JYX3_GITHUB_REPO_URL}/blob/main/jyx3`;

function formatLuaApiSection(): string {
  return `## 4. Lua 5.4 Scripting Reference (JYX2-Compatible)

JYX3 runs Lua scripts in a sandboxed **Lua 5.4 (wasmoon)** VM. Blocking UI/battle/cutscene functions (\`Talk\`, \`AskBattle\`, \`ShowSelectPanel\`, \`TryBattle\`, \`DarkScence\`, \`LightScence\`, \`jyx2_Wait\`, etc.) are automatically coroutine-awaited, so you write clean top-to-bottom synchronous Lua code (standard Lua 5.4 \`goto ::label::\` is also supported).

### 4.1 How Lua Scripts Are Stored & Triggered
1. Put each script in \`scripts/<stem>.lua\` (UTF-8, BOM stripped automatically). New \`.lua\` files are auto-discovered on reload.
2. If the logical script key differs from the safe filename stem, map it in \`mod.manifest.json\` under \`"luaKeyMap": { "<stem>": "<originalKey>" }\`.
3. Bind a Lua script to any NPC (\`eventId\` / \`useItemEventId\` / \`enterEventId\`), Chest (\`eventId\` / \`useItemEventId\`), or Trigger (\`eventId\`):
   - \`"lua:<scriptKey>"\` — executes top-level code in \`scripts/<scriptKey>.lua\`.
   - \`"lua:<scriptKey>:<fnName>"\` or \`"lua:<scriptKey>.<fnName>"\` — loads \`scripts/<scriptKey>.lua\` and invokes global function \`fnName()\`.
   - \`"-1"\` or \`"lua:-1"\` — disables interaction (no event fires).
4. **Numeric ID Rule for Lua APIs**: Most classic JYX2 Lua functions take numeric IDs (\`roleId\`, \`itemId\`, \`battleId\`, \`sceneId\`, \`magicId\`), which the engine converts via \`String(id)\` to look up entries in \`data/*.json\` and \`scenes/*.scene.json\`.
   - If you use classic Lua functions like \`Talk(101, ...)\`, \`AddItem(174, 200)\`, or \`TryBattle(5)\`, give those characters/items/battles/scenes numeric string IDs (\`"101"\`, \`"174"\`, \`"5"\`).
   - For arbitrary string IDs (e.g. \`"npc_elder_guide"\`, \`"sk_azure_sword"\`), either use **EventGraph JSON** (\`events/*.event.json\`) or keep numeric IDs for Lua-referenced entities.

### 4.2 Dialogue, Prompts, Choices & Shop UI
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`Talk(roleId, content, talkName?, talkType?)\` | — (awaits) | Shows portrait dialogue. Protagonist or \`roleId == 0\` renders on the right; NPCs on the left. \`talkType = 2\` or \`3\` renders a narration message box without portrait. |
| \`ShowMessage(msg)\` | — (awaits) | Blocking centered system narration box. |
| \`ShowToast(msg)\` | — | Non-blocking corner toast notification. |
| \`AskBattle()\` | \`boolean\` | Asks \`"是否与之过招？"\` (Yes/No). |
| \`AskJoin()\` | \`boolean\` | Asks \`"是否要求加入？"\` (Yes/No). |
| \`AskRest()\` | \`boolean\` | Asks \`"是否休息？"\` (Yes/No). |
| \`ShowYesOrNoSelectPanel(msg)\` | \`boolean\` | Custom Yes/No confirmation prompt. |
| \`ShowSelectPanel(roleId, prompt, optionsTable)\` | \`number\` (**0-based**) | Multi-choice menu (\`optionsTable = { "选项一", "选项二", ... }\`). **Important:** returns \`0\` for the 1st option, \`1\` for the 2nd, etc. |
| \`ShowMessageSelectPanel(msg, yesTxt?, noTxt?)\` | \`number\` (\`0\` or \`1\`) | 2-option selector with custom labels (defaults \`"是"\` / \`"否"\`). |
| \`ShowEthics()\` / \`ShowRepute()\` | — (awaits) | Displays protagonist's current moral ethics (\`pinde\`) or reputation (\`shengwang\`). |
| \`WeiShop()\` | — (awaits) | Opens the shop in \`data/shops.json\` whose \`id\` matches the current \`sceneId\`. |

### 4.3 Battle, Dynamic Battle & Endings
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`TryBattle(battleId)\` | \`boolean\` (awaits) | Starts tactical battle \`String(battleId)\` from \`data/battles.json\`. Returns \`true\` on victory, \`false\` on defeat/retreat. Automatically restores scene BGM afterward. |
| \`TryBattleWithConfig(cfg)\` | \`boolean\` (awaits) | Runs a dynamically constructed battle built with \`CS.Jyx2.CsBattleConfig()\` (see Example 4 below). |
| \`FightForTop()\` | — (awaits) | Runs the tournament/final gauntlet battle (defaults to battle \`103\` if no custom handler). |
| \`Dead()\` | — | Triggers party defeat / game-over handling. |
| \`jyx2_ShowEndScene()\` | — (awaits) | Plays victory ending overlay. |
| \`BackToMainMenu()\` | — | Returns immediately to title screen. |

### 4.4 Items, Equipment & Silver
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`AddItem(itemId, count?)\` | — | Adds \`count\` (default \`1\`) of item to party inventory with toast. **Pass a negative \`count\` (e.g. \`-1\`) to remove items.** |
| \`AddItemWithoutHint(itemId, count?)\` | — | Same as \`AddItem\`, silently without toast. |
| \`HaveItem(itemId)\` | \`boolean\` | \`true\` if party inventory has at least 1 of \`itemId\`. |
| \`UseItem(itemId)\` | \`boolean\` | Inside a \`useItemEventId\` script, returns \`true\` if the player used \`itemId\` on this NPC/chest. |
| \`GetMoneyCount()\` | \`number\` | Returns current silver / money count (controlled by \`jyx2Meta.moneyItemId\`, default \`"174"\`). |
| \`JudgeMoney(amount)\` | \`boolean\` | \`true\` if party silver \`>= amount\`. |
| \`NPCGetItem(roleId, itemId, count?)\` / \`NPCAddItem(...)\` | — | Adds item to a party member or stores it in NPC stash flag \`npc_items_<roleId>\`. |
| \`RoleUseItem(roleId, itemId)\` | — | Applies consumable/manual/equipment item directly to \`roleId\`. |
| \`RoleUnequipItem(roleId, itemId)\` | — | Unequips weapon/armor/manual from \`roleId\`. |

### 4.5 Party Management & Rest
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`Join(roleId)\` / \`JoinWithoutHint(roleId)\` | — | Recruits character \`String(roleId)\` into the party. |
| \`Leave(roleId)\` / \`LeaveWithoutHint(roleId)\` | — | Removes character from the party. |
| \`InTeam(roleId)\` | \`boolean\` | \`true\` if \`roleId\` is currently in the active party. |
| \`TeamIsFull()\` | \`boolean\` | \`true\` if party has reached max size (6). |
| \`GetTeamMembersCount()\` | \`number\` | Current number of party members. |
| \`GetTeamTotalLevel()\` / \`GetTeamMaxLevel()\` | \`number\` | Sum / maximum level across party members. |
| \`JudgeFemaleInTeam()\` | \`boolean\` | \`true\` if any party member has \`sex == "female"\`. |
| \`AllLeave()\` | — | Dismisses all teammates except protagonist. |
| \`Rest()\` / \`RestTeam()\` / \`RestFight()\` | — | Fully restores HP/MP/Tili for party. |
| \`ZeroAllMP()\` | — | Sets MP of all party members to \`0\`. |

### 4.6 Character Stats, Checks & Martial Arts
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`JudgeEthics(roleId, low, high)\` | \`boolean\` | Inclusive range check \`low <= value <= high\`. Also available: \`JudgeAttack\`, \`JudgeDefence\`, \`JudgeIQ\`, \`JudgeHeal\`, \`JudgeQuanzhang\`, \`JudgeYujian\`, \`JudgeQimen\`, \`JudgeWCH\` (武学常识), \`JudgeAttackPoison\`. |
| \`JudgeSexual(sex)\` | \`boolean\` | Checks protagonist gender (\`0\` = male, \`1\` = female). |
| \`GetRoleLevel(roleId)\` | \`number\` | Returns current level of \`roleId\`. |
| \`AddEthics(delta)\` / \`AddRepute(delta)\` | — | Adjusts protagonist's moral ethics (\`pinde\`) or reputation (\`shengwang\`). |
| \`AddExp(roleId, delta)\` / \`AddExpWithoutHint(roleId, delta)\` | — | Grants EXP (triggers level-up when threshold met). |
| \`AddLevelreturnUper(roleId, delta?)\` | \`number\` | Levels up \`roleId\` by \`delta\` (default \`1\`) and returns new level. |
| \`AddHp(roleId, delta)\` / \`AddHpWithoutHint(roleId, delta)\` | — | Modifies current/max HP. |
| \`AddMp(roleId, delta)\` / \`AddMpWithoutHint(roleId, delta)\` | — | Modifies current/max MP. |
| \`AddAttack(roleId, v)\` / \`AddDefence\` / \`AddSpeed\` / \`AddHeal\` | — | Permanently modifies combat stats (\`AddSpeed\` modifies \`qinggong\`). |
| \`AddQuanzhang\` / \`AddYujian\` / \`AddShuadao\` / \`AddAnqi\` / \`AddQimen\` / \`AddWuchang\` / \`AddAptitude\` / \`AddAttackPoison\` / \`AddAntiPoison\` | — | Permanently modifies martial proficiencies / aptitude (\`iq\`) / poison stats for \`roleId\`. |
| \`AddAttr(roleId, attrName, delta, dispName)\` | — | Generic attribute modifier with toast. Valid \`attrName\`: \`Attack\`, \`Defence\`, \`Qinggong\`/\`Speed\`, \`MaxHp\`, \`Hp\`, \`MaxMp\`, \`Mp\`, \`Heal\`, \`UsePoison\`, \`DePoison\`, \`AntiPoison\`, \`Quanzhang\`, \`Yujian\`, \`Shuadao\`, \`Qimen\`, \`Anqi\`, \`Wuxuechangshi\`, \`Pinde\`, \`Shengwang\`, \`Iq\`/\`IQ\`, \`AttackPoison\`, \`Tili\`. |
| \`LearnMagic2(roleId, magicId, showHint)\` | — | Teaches skill \`String(magicId)\` at level 1 (or levels it up by +1, max 10). Shows toast when \`showHint ~= 0\`. |
| \`SetOneMagic(roleId, slotIdx, magicId, level)\` | — | Sets skill slot \`slotIdx\` (0-based) to \`magicId\` at \`level\` (1–10). |
| \`SetPersonMPPro(roleId, mpType)\` | — | Sets MP affinity: \`0\` = \`"yin"\`, \`1\` = \`"yang"\`, \`2\` = \`"harmony"\`. |
| \`SetSexual(roleId, sex)\` / \`SetOneUsePoi(roleId, val)\` | — | Sets gender (\`0\`=male, \`1\`=female) or \`usePoison\` stat. |

### 4.7 Persistent Flags & State
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`SetFlag(key, val)\` / \`jyx2_SetFlag(key, val)\` | — | Saves string flag into runtime save state (shared with EventGraph \`checkFlag\`/\`setFlag\`). |
| \`GetFlag(key)\` / \`jyx2_GetFlag(key)\` | \`string\` | Reads string flag (\`""\` if unset). |
| \`SetFlagInt(key, n)\` / \`jyx2_SetFlagInt(key, n)\` | — | Saves integer flag into runtime save state. |
| \`GetFlagInt(key)\` / \`jyx2_GetFlagInt(key)\` | \`number\` | Reads integer flag (\`0\` if unset). |

### 4.8 Scene Control, Events, Cutscenes, Camera & Audio
| Function Signature | Returns | Description |
| :--- | :--- | :--- |
| \`DarkScence()\` / \`DarkScene()\` | — (awaits) | Fades screen to black (~0.75s). |
| \`LightScence()\` / \`LightScene()\` | — (awaits) | Fades screen back in (~0.75s). |
| \`ScreenVignette(on)\` | — | Toggles dramatic dark vignette overlay (\`true\` / \`false\`). |
| \`jyx2_Wait(seconds)\` | — (awaits) | Pauses script execution for \`seconds\` (scaled by timeline speed). |
| \`OpenScene(sceneId)\` | — (awaits) | Unlocks world-map/portal access to \`String(sceneId)\` (sets flag \`SceneEntraceCondition_<sceneId> = 0\`). |
| \`OpenAllScene()\` | — | Unlocks all scenes with \`enterCondition\`. |
| \`ModifyEvent(sc, evIdx, canPass, chg, iEv, uEv, eEv, p0, p1, p2, x, y, z)\` | — | Rebinds runtime events of entity \`evIdx\` in scene \`sc\`. **Pass \`-2\` to keep current value, \`-1\` to clear/disable.** \`sc = -2\` targets current scene; \`evIdx = -2\` targets current triggering entity. Setting a chest's \`iEv = -1\` (when unlocked) also plays its open animation & marks it opened. |
| \`JudgeEventNum(evIdx, value)\` | \`boolean\` | Checks if entity \`evIdx\` in current scene currently has interactive event \`lua:<value>\` (or \`-1\`). |
| \`JudgePointEventNum(evIdx, targetEv, value)\` | \`boolean\` | Checks interactive event match (when \`targetEv ~= -2\`) or event counter equality. |
| \`JudgeScenePic(sc, evIdx, pic)\` | \`boolean\` | Checks \`eventPics\` override or NPC \`mapPic\`. |
| \`Add3EventNum(sc, evIdx, v1, v2, v3)\` / \`jyx2_CheckEventCount(sc, evIdx, targetEv)\` | — / \`number\` | Increments / reads persistent per-entity numeric counter. |
| \`jyx2_ReplaceSceneObject(sceneId, objPath, state)\` | — | Shows (\`"1"\`) or hides (\`"0"\` / \`""\`) a GLB node by path AND toggles any NPC whose \`targetNodePaths\` matches \`objPath\`. Pass \`""\` as \`sceneId\` for current scene. |
| \`jyx2_FixMapObject(key, val)\` | — | Persists named map object state flag. |
| \`jyx2_MovePlayer(targetName, parentPath?, targetObj?)\` | — | Moves protagonist to a named scene marker/object. |
| \`jyx2_WalkFromTo(fromName, toName)\` | — (awaits) | Walks character smoothly from marker \`fromName\` to \`toName\`. |
| \`SetRoleFace(dir)\` | — | Rotates player facing direction. |
| \`jyx2_CameraFollow(objPath)\` / \`jyx2_CameraFollowPlayer()\` | — | Switches camera target to a scene object or back to player. |
| \`jyx2_SwitchRoleAnimation(rolePath, animPath, scene?)\` | — | Plays an animation override on a role node. |
| \`jyx2_PlayTimeline(name, mode, movePlayer, tagRole)\` / \`jyx2_PlayTimelineSimple(name, hp, tagRole)\` / \`jyx2_StopTimeline(name)\` / \`jyx2_SetTimelineSpeed(speed)\` | — | Controls named cutscene timelines & playback speed (\`0.25..10\`). |
| \`PlayMusic(id)\` / \`ChangeMMapMusic(id)\` | — | Plays built-in numeric BGM (\`0..23\`, maps to \`/assets/jyx2/musics/<id>.mp3\`). |
| \`PlayWave(id)\` | — | Plays built-in numeric SFX (\`0..200\`). |
| \`GetCurrentGameMapid()\` / \`GetCurrentEventID()\` | \`number\` | Returns current numeric scene ID / event index. |
| \`GetImbalancedRandomInt(lo, hi)\` | \`number\` | Low-biased random integer in \`[lo, hi]\`. |
| \`CS.LevelMaster.Instance:OnManuelSave()\` | — | Triggers an immediate autosave. |
| \`Judge14BooksPlaced()\` / \`jyx2_CheckBookAndRepute()\` / \`AskSoftStar()\` | \`boolean\` / — | Classic JYX2 main-story helpers. |

> **Legacy Compatibility No-Ops:** \`SetScenceMap\`, \`ChangeScencePic\`, \`PlayAnimation\`, \`WalkFromTo\`, \`ScenceFromTo\`, \`Play2Amination\`, \`EndAmination\`, \`SetScencePosition2\`, \`instruct_50\`, \`instruct_57\`, \`EnterPond\`, \`LeavePond\` are defined as safe no-op functions so legacy JYX2 scripts never crash.

### 4.9 \`scene_api\` & Dynamic Battle Shims (\`Jyx2.ConfigMgr\`, \`CS.Jyx2\`)
- \`scene_api.SetActive(objPath, visibleBool)\` — shorthand for \`jyx2_ReplaceSceneObject("", objPath, visible and "1" or "0")\`.
- \`scene_api.BindEvent(eventIndex, interactEvId, useItemEvId?, enterEvId?)\` — shorthand for \`ModifyEvent\` on current scene.
- \`scene_api.Dark()\` / \`scene_api.Light()\` — fade out / fade in.
- \`scene_api.CallOnce(key, fn)\` / \`scene_api.CallOnceWithFlag(flagKey, fn)\` — runs \`fn()\` only once per save.
- \`scene_api.GetInt(k)\` / \`SetInt(k, v)\` / \`GetString(k)\` / \`SetString(k, v)\` / \`GetBool(k)\` / \`SetBool(k, v)\` — typed flag helpers.
- \`Jyx2.ConfigMgr.Character[roleId]\` — returns a mutable role object (\`Key\`, \`Name\`, \`Level\`, \`MaxHp\`, \`MaxMp\`, \`Wugongs\`, \`:Clone()\`, \`:LevelUp()\`, \`:LearnMagic(skillId)\`, \`:Recover()\`).
- \`Jyx2.ConfigMgr.Item[itemId]\` — returns \`{ Id, Name }\`.
- \`CS.Jyx2.GameRuntimeData.Instance:GetRole(roleId)\` — returns a role handle.
- \`CS.Jyx2.CsBattleConfig()\` — constructs a dynamic battle config for \`TryBattleWithConfig(cfg)\`.

### 4.10 Runnable Lua Script Examples

#### Example 1: Branching NPC Quest with Persistent Flag, Multi-Choice & Reward (\`scripts/quest_elder.lua\`, bound via \`"eventId": "lua:quest_elder"\`)
\`\`\`lua
local stage = GetFlagInt("quest_qingyun_stage")

if stage == 0 then
  Talk(101, "少侠留步！近来山谷有恶贼出没，可愿助老朽一臂之力？")
  local choice = ShowSelectPanel(0, "如何回应青云老丈？", {
    "义不容辞，立刻前往！",
    "先给我些盘缠再说。",
    "容我再考虑一下。"
  })
  if choice == 0 then
    AddEthics(2)
    SetFlagInt("quest_qingyun_stage", 1)
    AddItem(1, 2) -- 赠金创药 x2
    Talk(101, "好志气！这两枚疗伤药请收下，东面山道便是贼窝。")
  elseif choice == 1 then
    AddEthics(-1)
    AddItem(174, 100) -- 银两 x100
    SetFlagInt("quest_qingyun_stage", 1)
    Talk(101, "也罢，这一百两银子先拿去备些干粮。")
  else
    Talk(101, "随时来找老朽便是。")
  end
elseif stage == 1 then
  Talk(101, "贼寇尚在东面山道，少侠多加小心。")
else
  Talk(101, "多亏少侠除暴安良，村里总算太平了！")
end
\`\`\`

#### Example 2: Boss Encounter with Battle, Recruitment, Skill Learning & Event Rebinding (\`scripts/boss_duel.lua\`, bound via \`"eventId": "lua:boss_duel:Challenge"\`)
\`\`\`lua
function Challenge()
  Talk(102, "阁下身手不凡，可敢与我切磋十招？")
  if not AskBattle() then
    Talk(102, "改日再战！")
    return
  end

  local won = TryBattle(10) -- references battle id "10" in data/battles.json
  if won then
    Talk(102, "痛快！阁下武艺精湛，我甘拜下风！")
    AddRepute(15)
    LearnMagic2(0, 12, 1) -- protagonist ("0") learns skill "12" with toast
    SetFlagInt("boss_102_defeated", 1)
    if not InTeam(102) and not TeamIsFull() and AskJoin() then
      Join(102)
      -- Disable this NPC's interactive event in current scene so they don't repeat duel
      ModifyEvent(-2, -2, -2, -2, -1, -2, -2, -2, -2, -2, -2, -2, -2)
      jyx2_ReplaceSceneObject("", "NPC/剑客", "0")
    end
  else
    Talk(102, "火候尚浅，回去再练几年吧。")
    RestTeam()
  end
end
\`\`\`

#### Example 3: Cutscene Fade, Reveal Hidden Object & Unlock New World Map Location (\`scripts/unlock_secret.lua\`)
\`\`\`lua
scene_api.CallOnceWithFlag("secret_gate_opened", function()
  if not HaveItem(25) then
    ShowMessage("石门紧闭，似乎需要一块玄铁令牌才能开启。")
    return
  end
  AddItem(25, -1) -- consume key item
  DarkScence()
  PlayWave(12)
  jyx2_ReplaceSceneObject("", "Level/Dynamic/SecretDoor", "0")
  jyx2_ReplaceSceneObject("", "NPC/隐世高人", "1")
  jyx2_Wait(0.5)
  LightScence()
  OpenScene(15) -- unlocks scene "15" on world map / portal with enterCondition
  Talk(105, "百年无人踏足此地，有缘人请进。")
end)
\`\`\`

#### Example 4: Dynamic Scaling Battle (\`TryBattleWithConfig\`, great for Roguelike / Arena MODs)
\`\`\`lua
local floor = GetFlagInt("tower_floor") + 1
local cfg = CS.Jyx2.CsBattleConfig()
cfg.MapScene = "Jyx2Battle_0"
cfg.Exp = 200 * floor
cfg.Music = 22

local enemy = Jyx2.ConfigMgr.Character[102]:Clone()
for i = 1, floor do
  enemy:LevelUp()
end
enemy:LearnMagic(12)
cfg.DynamicEnemies:Add(enemy)

if TryBattleWithConfig(cfg) then
  SetFlagInt("tower_floor", floor)
  ShowToast("突破第 " .. tostring(floor) .. " 层！")
  CS.LevelMaster.Instance:OnManuelSave()
end
\`\`\`

### 4.11 MOD Core Extensions & Custom Global Lua APIs (\`scripts/core/*.lua\`, \`jyx3.*\`)

JYX3 supports sandboxed, dynamic **Core Extensions** that can override or extend core RPG formulas, tactical battle rules, Lua bridge commands, game lifecycle events, console commands, and data-driven UI panels — and can register brand-new **global Lua APIs** callable from any story script.

- **Auto-boot Convention**: Any script under \`scripts/core/*.lua\` (excluding \`scripts/core/lib/*\`) or listed in \`mod.coreScripts\` (in \`mod.manifest.json\`) automatically boots inside the MOD's persistent Lua 5.4 sandbox VM when the MOD loads.
- **Shared Modules**: Place reusable helper modules under \`scripts/lib/*.lua\` or \`scripts/core/lib/*.lua\` and import them with \`require("lib/my_helper")\`.
- **No xLua \`util.hotfix_ex\`**: JYX3 replaces fragile C# reflection hotfixes with 49 official, typed hooks (\`rpg.*\`, \`battle.*\`, \`bridge.*\`, \`game.*\`, \`console.*\`, \`ui.*\`) and the \`jyx3.*\` SDK:
  - \`jyx3.hook(hookName, function(ctx, next) ... end, { priority = 0, id = "..." })\` — chainable override hook (call \`next(ctx)\` to invoke lower-priority hooks or the engine default).
  - \`jyx3.on(eventName, function(ctx) ... end)\` — event observer.
  - \`jyx3.api.register(apiName, fn, { signature, params, detail, doc })\` — exposes a new global Lua function (sync or coroutine-yielding async calling \`Talk\`, \`TryBattle\`, etc.) to ALL story scripts AND live Monaco IntelliSense!
  - \`jyx3.console.register(cmdName, handler, { usage, description })\` — adds custom debug console commands.
  - \`jyx3.ui.*\` — open/close/refresh declarative custom Wuxia UI modals (\`openPanel(panelId, params?)\`, \`closePanel()\`, \`refreshPanel()\`, \`getOpenPanelId()\`) rendered via the \`ui.renderCustomPanel\` hook.
  - \`jyx3.state.*\` — read/write runtime state (\`getParty\`, \`getRole\`, \`updateRole\`, \`getSilver\`, \`setSilver\`, \`getItemCount\`, \`addItem\`, \`getFlag\`, \`setFlag\`, \`getFlagInt\`, \`setFlagInt\`, \`getModData\`, \`setModData\`, \`appendLog\`, \`toast\`, \`autoSave\`, \`teleport\`).
  - \`jyx3.battle.*\` — live combat SDK (\`isActive\`, \`getUnits\`, \`getUnit\`, \`getUnitByRole\`, \`getBuff\`, \`setBuff\`, \`addBuff\`, \`removeBuff\`, \`clearBuffs\`, \`getBuffs\`, \`getTag\`, \`setTag\`, \`queueExtraTurn\`, \`spawnUnit\`, \`addPopup\`, \`addLog\`).
  - \`jyx3.data.*\` — lazy read-only MOD config lookup (\`characters\`, \`skills\`, \`items\`, \`scenes\`, \`battles\`, \`meta\`, \`listIds\`).
  - \`jyx3.storage.*\` — cross-save persistent storage isolated per \`modId\` (ideal for NG+ / 多周目 & global unlocks).
  - \`jyx3.shared\` — shared in-memory Lua table across core & story scripts for the current session.
- **Validation**: Edit and validate core scripts directly in the **"脚本" (VS Code / Monaco)** tab inside JYX3 MOD Editor — click **「校验 & 试运行」** to run real-time Lua 5.4 syntax, hook name, sandbox security, and dry-run boot checks.
`;
}

function formatSceneRulesSection(ctx: AiModContextSnapshot): string {
  const sampleCharId = ctx.characters[0]?.id ?? 'hero';
  const sampleItemId = ctx.items[0]?.id ?? 'jinchuang_pill';
  const sampleEventId = ctx.events[0]?.id ?? 'ev_welcome';
  const sampleTargetScene = ctx.scenes[1]?.id ?? ctx.scenes[0]?.id ?? 'scene_start';

  return `## 3. 3D Scene Organization & Level Authoring Rules

Every scene lives in its own file: \`scenes/<stem>.scene.json\` (order controlled by \`mod.manifest.json -> sceneOrder\`). New \`scenes/*.scene.json\` files are auto-discovered on reload.

### 3.1 Coordinate System & Spatial Rules
- **Right-handed Y-up, 1 unit = 1 meter**: \`+X\` = East, \`+Y\` = Up (ground is typically \`y = 0\` in procedural scenes, or terrain height in real 3D GLB scenes), \`+Z\` = South.
- **\`rotY\`**: yaw rotation in **radians** (\`0\` faces \`+Z\`, \`Math.PI / 2 ≈ 1.57\` faces \`+X\`, \`Math.PI ≈ 3.14\` faces \`-Z\`, \`-Math.PI / 2 ≈ -1.57\` faces \`-X\`).
- **\`spawnPoint\`**: \`{ x, y, z, rotY }\` — where the player spawns when entering the scene unless a portal specifies \`targetSpawn\`. Keep \`spawnPoint\` inside walkable space and away from walls/props!

### 3.2 Two Scene Rendering Modes
1. **Real 3D GLB Scene Mode (Recommended for rich architecture/terrain)**:
   - Set \`sceneGltfUrl\` (and matching \`sceneMetaUrl\` for NavMesh, baked colliders, skybox & lighting) to either:
     - A built-in JYX2 scene (147 bundled scenes available out of the box), e.g.:
       \`"sceneGltfUrl": "/assets/jyx2-3d/scenes/jyx2/01_heluokezhan.glb"\`
       \`"sceneMetaUrl": "/assets/jyx2-3d/scenes/jyx2/01_heluokezhan.meta.json"\`
     - Or a custom uploaded scene GLB in this MOD: \`"sceneGltfUrl": "assets/models/my_tavern.glb"\`.
   - Set \`isWorldMap: true\` ONLY for the overworld map scene (enables world-map camera/navigation behavior).
2. **Procedural Theme Scene Mode (Fast prototyping without GLB)**:
   - Omit \`sceneGltfUrl\`, set \`theme\` (\`village\` | \`bamboo\` | \`manor\` | \`world\` | \`altar\` | \`snow\` | \`night_inn\`) and \`groundSize\` (\`20..320\`, default \`64\`), then compose the layout using \`props[]\`, \`npcs[]\`, \`chests[]\`, \`portals[]\`, \`triggers[]\`.

### 3.3 Editing Baked Scene Meshes (\`sceneNodeOverrides\`)
In real 3D GLB scenes, you can move, rotate, scale, or hide any baked mesh/wall/prop without modifying the \`.glb\` binary:
\`\`\`json
"sceneNodeOverrides": {
  "Level/Bake/Wall/Wall_01": {
    "position": { "x": 12.5, "y": 0, "z": -4.0 },
    "rotation": { "x": 0, "y": 1.57, "z": 0 },
    "scale": { "x": 1, "y": 1, "z": 1 },
    "visible": true
  },
  "Level/Bake/Props/OldFence": { "visible": false }
}
\`\`\`
- **Real-time Collider & NavMesh Sync**: Moving or hiding a baked wall/obstacle automatically vacates its old NavMesh footprint and creates a dynamic collider at its new transform when \`walkableArea.autoUpdateFromObstacles\` is enabled (default \`true\`).

### 3.4 Walkable Area & Collision Overrides (\`walkableArea\`)
Fine-tune where the player can walk on top of NavMesh / procedural ground:
\`\`\`json
"walkableArea": {
  "cellSize": 1.0,
  "defaultY": 0,
  "autoUpdateFromObstacles": true,
  "cells": {
    "4,-3": "walkable",
    "5,-3": "walkable",
    "2,1": "blocked"
  }
}
\`\`\`
- Cell key formula: \`"\${Math.floor(x / cellSize)},\${Math.floor(z / cellSize)}"\`.
- Resolution precedence: manual \`"blocked"\` > manual \`"walkable"\` > NavMesh + dynamic obstacles from moved walls/props.

### 3.5 Scene Entity Layers
| Array | Key Fields & Rules |
| :--- | :--- |
| \`props[]\` | Decorative/architectural 3D objects: \`id\`, \`name\`, \`kind\` (any \`PropKind\`), \`position\`, \`rotation\`, \`scale\`, optional \`colorTint\`, and optional \`gltfUrl\`. When \`gltfUrl\` is provided, it renders that real 3D model instead of the procedural \`kind\` mesh — supports both local \`assets/models/xxx.glb\` and built-in scene sub-node prefabs \`/assets/jyx2-3d/scenes/.../xxx.glb#node=<URL-encoded nodePath>\`! |
| \`npcs[]\` | Interactive characters/objects: \`id\`, \`characterId\` (**must exist in \`data/characters.json\`**), \`displayName?\`, \`position\`, \`rotY\`, \`scale?\`, \`gltfUrl?\`, \`entityKind?\` (\`npc\` \| \`chest\` \| \`bed\` \| \`object\`), \`interactRadius\` (\`0.8..8\`, default \`2.8\`), \`hiddenByDefault\` (\`boolean\`), \`eventId?\` (EventGraph ID or \`lua:...\`), \`useItemEventId?\`, \`enterEventId?\`, \`eventIndex?\` (numeric ID for Lua \`ModifyEvent\`/\`JudgeEventNum\`), \`targetNodePaths?\` (links to GLB nodes controlled by \`jyx2_ReplaceSceneObject\`). |
| \`chests[]\` | Lootable containers: \`id\`, \`name\`, \`position\`, \`rotY\`, \`silver\` (\`>= 0\`), \`items: [{ itemId, count }]\` (**every \`itemId\` must exist in \`data/items.json\`**), \`requiredFlag?\`, \`eventId?\`, \`useItemEventId?\`, \`eventIndex?\`, \`isLocked?\`, \`gltfUrl?\`, \`displayType?\` (\`hide\` \| \`setOpened\`). |
| \`portals[]\` | Scene transitions: \`id\`, \`label\`, \`position\`, \`radius\` (\`0.8..8\`, default \`2.6\`), \`targetSceneId\` (**must exist in \`scenes/\`**), \`targetSpawn?: { x, y, z, rotY }\` (optional exact landing coordinates), \`requiredFlag?\`, \`enterCondition?\` (non-zero locks portal until unlocked via Lua \`OpenScene(targetSceneId)\`). |
| \`triggers[]\` | Proximity story zones: \`id\`, \`name\`, \`position\`, \`radius\` (\`1..16\`, default \`3\`), \`eventId\` (**required**, EventGraph ID or \`lua:...\`), \`once\` (default \`true\`), \`autoTrigger\` (default \`true\`). |
| \`battleGrid\` | Tactical combat grid for battles staged in this scene: \`cols\` (\`6..64\`), \`rows\` (\`6..64\`), \`cellSize\` (\`0.5..4\`), \`originX\`, \`originZ\`, \`cells: { "col,row": "walkable" \| "blocked" \| "player_spawn" \| "enemy_spawn" }\`. Place at least 3 \`player_spawn\` and 3 \`enemy_spawn\` cells if battles happen here. |

### 3.6 Complete Scene JSON Example (\`scenes/qingyun_inn.scene.json\`)
\`\`\`json
{
  "id": "qingyun_inn",
  "name": "青云客栈",
  "subtitle": "江湖消息灵通之地",
  "theme": "night_inn",
  "groundSize": 48,
  "bgmId": "19",
  "ambientColor": "#b8a890",
  "fogColor": "#1c1820",
  "isWorldMap": false,
  "spawnPoint": { "x": 0, "y": 0, "z": 8, "rotY": 3.14 },
  "props": [
    {
      "id": "prop_lantern_1",
      "name": "门口石灯",
      "kind": "lantern",
      "position": { "x": -3.2, "y": 0, "z": 5.5 },
      "rotation": { "x": 0, "y": 0, "z": 0 },
      "scale": { "x": 1, "y": 1, "z": 1 }
    }
  ],
  "npcs": [
    {
      "id": "npc_innkeeper",
      "characterId": "${sampleCharId}",
      "displayName": "客栈掌柜",
      "position": { "x": 0, "y": 0, "z": -2.5 },
      "rotY": 0,
      "interactRadius": 2.8,
      "hiddenByDefault": false,
      "eventId": "${sampleEventId}"
    }
  ],
  "chests": [
    {
      "id": "chest_corner_1",
      "name": "账房木箱",
      "position": { "x": 6.5, "y": 0, "z": -4.0 },
      "rotY": -0.6,
      "silver": 200,
      "items": [{ "itemId": "${sampleItemId}", "count": 2 }]
    }
  ],
  "portals": [
    {
      "id": "portal_exit",
      "label": "离开客栈",
      "position": { "x": 0, "y": 0, "z": 11.5 },
      "radius": 2.6,
      "targetSceneId": "${sampleTargetScene}",
      "targetSpawn": { "x": 0, "y": 0, "z": 4, "rotY": 0 }
    }
  ],
  "triggers": [
    {
      "id": "trig_welcome",
      "name": "踏入客栈剧情",
      "position": { "x": 0, "y": 0, "z": 5.5 },
      "radius": 3.0,
      "eventId": "${sampleEventId}",
      "once": true,
      "autoTrigger": true
    }
  ],
  "battleGrid": {
    "cols": 12,
    "rows": 10,
    "cellSize": 2.0,
    "originX": -12,
    "originZ": -10,
    "cells": {
      "2,5": "player_spawn",
      "3,5": "player_spawn",
      "8,5": "enemy_spawn",
      "9,5": "enemy_spawn",
      "5,4": "blocked"
    }
  }
}
\`\`\`
`;
}

function formatEventGraphSection(ctx: AiModContextSnapshot): string {
  const sampleCharId = ctx.characters[0]?.id ?? 'hero';
  const sampleItemId = ctx.items[0]?.id ?? 'jinchuang_pill';
  const sampleBattleId = ctx.battles[0]?.id ?? 'battle_1';

  return `## 5. EventGraph Story JSON Reference (\`events/*.event.json\`)

Use EventGraphs for structured visual/JSON quests that work with arbitrary string IDs (and can be edited visually in the JYX3 Event Graph editor). Every EventGraph MUST have a \`"start"\` node (or starts at \`nodes[0]\`) and executes up to 500 steps max (guard against infinite loops).

### 5.1 All 21 \`EventNodeType\` Specifications
| \`type\` | Required / Optional \`data\` Fields | Routing (\`next\` / \`outputs\` / \`choices\`) |
| :--- | :--- | :--- |
| \`start\` | \`{}\` | \`next\` (or \`outputs.next\`) |
| \`talk\` | \`speakerId\` (char ID), \`speakerName?\`, \`text\` | \`next\` |
| \`choice\` | \`prompt\` + node-level \`choices: [{ label, nextNodeId }]\` | Routes to chosen option's \`nextNodeId\` (fallback \`outputs.option_<idx>\`) |
| \`askYesNo\` | \`prompt\` | \`outputs.yes\` / \`outputs.no\` |
| \`showMessage\` | \`message\` | \`next\` |
| \`startBattle\` | \`battleId\` (must exist in \`data/battles.json\`) | \`outputs.win\` / \`outputs.lose\` / optional \`outputs.retreat\` |
| \`addItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`next\` |
| \`removeItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`outputs.yes\` (removed) / \`outputs.no\` (insufficient), fallback \`next\` |
| \`checkItem\` | \`itemId\` (must exist), \`count\` (default \`1\`) | \`outputs.yes\` / \`outputs.no\` |
| \`joinTeam\` | \`characterId\` (must exist) | \`next\` |
| \`leaveTeam\` | \`characterId\` (must exist) | \`next\` |
| \`checkTeam\` | \`characterId\` (must exist) | \`outputs.yes\` / \`outputs.no\` |
| \`modifyStat\` | \`target\` (\`"protagonist"\` or char ID), \`stat\` (camelCase RoleInstance numeric field e.g. \`pinde\`, \`shengwang\`, \`attack\`, \`defence\`, \`qinggong\`, \`maxHp\`, \`maxMp\`, \`iq\`), \`delta\` (number) | \`next\` |
| \`setFlag\` | \`key\` (string), \`value\` (\`boolean \| number \| string\`, default \`true\`) | \`next\` |
| \`checkFlag\` | \`key\` (string), \`equals?\` (default \`true\` = truthy check) | \`outputs.yes\` / \`outputs.no\` |
| \`rest\` | \`{}\` (restores full party HP/MP/Tili) | \`next\` |
| \`openShop\` | \`shopId\` (must exist in \`data/shops.json\`) | \`next\` |
| \`teleport\` | \`sceneId\` (must exist), \`x\`, \`y\`, \`z\`, \`rotY?\` | \`next\` |
| \`setEntityVisible\` | \`entityId\` (NPC/chest ID), \`visible\` (\`boolean\`) | \`next\` |
| \`playAudio\` | \`kind\` (\`"bgm"\` \| \`"sfx"\`), \`id\` | \`next\` |
| \`endGame\` | \`title\`, \`summary\`, \`endingKind\` (\`"good"\` \| \`"neutral"\` \| \`"bad"\`) | Terminates event |

### 5.2 Branching EventGraph Example (\`events/ev_inn_brawl.event.json\`)
\`\`\`json
{
  "id": "ev_inn_brawl",
  "name": "客栈风波",
  "description": "检测标记 -> 询问是否出手 -> 战斗 -> 发放奖励",
  "nodes": [
    { "id": "n_start", "type": "start", "position": { "x": 60, "y": 140 }, "data": {}, "next": "n_chk", "outputs": {} },
    { "id": "n_chk", "type": "checkFlag", "position": { "x": 240, "y": 140 }, "data": { "key": "inn_brawl_done" }, "outputs": { "yes": "n_done", "no": "n_ask" } },
    { "id": "n_done", "type": "talk", "position": { "x": 460, "y": 40 }, "data": { "speakerId": "${sampleCharId}", "text": "多谢少侠日前出手相助！" }, "outputs": {} },
    { "id": "n_ask", "type": "askYesNo", "position": { "x": 460, "y": 200 }, "data": { "prompt": "恶霸正在欺压百姓，是否拔刀相助？" }, "outputs": { "yes": "n_battle", "no": "n_skip" } },
    { "id": "n_skip", "type": "talk", "position": { "x": 680, "y": 300 }, "data": { "speakerId": "${sampleCharId}", "text": "还是先避其锋芒吧……" }, "outputs": {} },
    { "id": "n_battle", "type": "startBattle", "position": { "x": 680, "y": 160 }, "data": { "battleId": "${sampleBattleId}" }, "outputs": { "win": "n_reward", "lose": "n_lose" } },
    { "id": "n_reward", "type": "addItem", "position": { "x": 920, "y": 120 }, "data": { "itemId": "${sampleItemId}", "count": 2 }, "next": "n_flag", "outputs": {} },
    { "id": "n_flag", "type": "setFlag", "position": { "x": 1120, "y": 120 }, "data": { "key": "inn_brawl_done", "value": true }, "outputs": {} },
    { "id": "n_lose", "type": "showMessage", "position": { "x": 920, "y": 260 }, "data": { "message": "不敌恶霸，暂且撤退重整旗鼓。" }, "outputs": {} }
  ]
}
\`\`\`
`;
}

function formatDataSchemasAndAssetsSection(ctx: AiModContextSnapshot): string {
  return `## 6. Data File Schemas (\`data/*.json\` & \`mod.manifest.json\`)

### 6.1 \`mod.manifest.json\`
Controls \`meta\` (\`id\`, \`name\`, \`version\`, \`author\`, \`description\`, \`tags\`), \`startSceneId\`, \`protagonistId\`, \`startingPartyIds\`, \`startingSilver\`, \`startingItems\`, \`sceneOrder\`, \`eventOrder\`, optional \`jyx2Meta\` (\`assetHeadPrefix\`, \`assetMusicPrefix\`, \`moneyItemId\`, \`worldMapSceneId\`, \`titleMusicId\`, \`defaultRoleName\`, \`useJyx2Roller\`, \`assetBaseUrl\`), \`luaKeyMap\`, \`assets[]\`, \`assetCollections[]\`, \`builtinAssetCollections\`, and \`ignoredAssetPaths[]\`.

### 6.2 \`data/characters.json\` (\`CharacterDef[]\`, min 1)
Key fields:
- Identity & Visuals: \`id\`, \`name\`, \`title\`, \`portraitId\` (numeric JYX2 head ID like \`"0"\`..\`"122"\`, custom \`"assets/portraits/hero.png"\`, or procedural key), \`modelStyle\` (\`hero\` | \`swordswoman\` | \`elder\` | \`monk\` | \`bandit\` | \`villain\` | \`scholar\` | \`merchant\`), optional \`gltfUrl\` (3D character model path), \`sex\` (\`male\` | \`female\`), \`bio\`.
- Combat & Growth: \`level\` (\`1..60\`), \`exp\`, \`maxHp\` (\`>=10\`), \`maxMp\` (\`>=0\`), \`mpType\` (\`yin\` | \`yang\` | \`harmony\`), \`attack\`, \`defence\`, \`qinggong\`, \`iq\` (\`1..100\`), \`hpInc\`, \`zuoyouhubo\` (\`boolean\`).
- Proficiencies (\`0..100\`): \`heal\`, \`usePoison\`, \`dePoison\`, \`antiPoison\`, \`quanzhang\`, \`yujian\`, \`shuadao\`, \`qimen\`, \`anqi\`, \`wuxuechangshi\`, \`pinde\`, \`attackPoison\`, plus \`shengwang\` (\`0..999\`).
- Loadout: \`skills: [{ skillId, level }]\` (\`level\` \`1..10\`), optional \`weaponId\`, \`armorId\`, \`items: [{ itemId, count }]\`, \`leaveEventId?\`.

### 6.3 \`data/skills.json\` (\`SkillDef[]\`, min 1)
Key fields:
- Core: \`id\`, \`name\`, \`description\`, \`category\` (\`quanzhang\` | \`yujian\` | \`shuadao\` | \`qimen\` | \`anqi\` | \`neigong\` | \`heal\` | \`poison\`), \`coverType\` (\`POINT\` | \`LINE\` | \`CROSS\` | \`RECT\` | \`RHOMBUS\` — **uppercase required!**), \`castRange\` (\`0..15\`), \`coverSize\` (\`1..8\`), \`mpCost\`, \`tiliCost\`, \`basePower\`, \`levelBonus\`, \`poisonPower\`, \`healPower\`, \`detoxPower\`.
- 3D Battle VFX (1:1 JYX2 Particle & Mesh VFX):
  - Fallback style: \`vfxStyle\` (\`slash\` | \`palm\` | \`beam\` | \`sword_rain\` | \`poison_mist\` | \`golden_heal\` | \`frost\` | \`flame\`).
  - **Recommended — Real JYX2 3D VFX Layers**: set \`castVfx\` (played on caster), \`blockVfx\` (played on every targeted tile), and/or \`blockVfxAdd\` (secondary hit layer):
    \`\`\`json
    "castVfx": { "prefabId": "sword_slash_3", "delay": 0, "offset": { "x": 0, "y": 1.0, "z": 0 }, "scale": 1.5, "duration": 1.6 },
    "blockVfx": { "prefabId": "explode01", "delay": 0.45, "offset": { "x": 0, "y": 0.3, "z": 0 }, "scale": 1.8 }
    \`\`\`
  - Optional per-level table \`levels: [{ power, castRange, coverSize, addMp, killMp }]\`, \`audio\`, \`audioDelay\`, \`behitDelay\`, \`duration\`, \`isGhostShadowOn\`, \`ghostShadowColor\`.

### 6.4 \`data/items.json\` (\`ItemDef[]\`)
Key fields: \`id\`, \`name\`, \`iconId\` (numeric \`"0"\`..\`"199"\`, custom \`"assets/icons/foo.png"\`, or semantic key like \`"scroll"\`), \`type\` (\`weapon\` | \`armor\` | \`consumable\` | \`manual\` | \`hidden_weapon\` | \`quest\`), \`price\`, \`description\`, \`consumable\`, stat deltas (\`attack\`, \`defence\`, \`qinggong\`, \`maxHp\`, \`maxMp\`, \`hpRestore\`, \`mpRestore\`, \`tiliRestore\`, \`poisonCure\`, \`learnPoison\`), \`teachesSkillId?\` (must exist in \`data/skills.json\`), \`expNeeded\`, \`requireAttr?\`.

### 6.5 \`data/battles.json\` (\`BattleDef[]\`)
Key fields: \`id\`, \`name\`, \`sceneId\` (**must exist in \`scenes/\`**), optional \`battleSceneGltfUrl\` + \`battleSceneMetaUrl\` (dedicated 3D battle arena GLB, e.g. \`/assets/jyx2-3d/scenes/xiastart_roguelike/Jyx2Battle_0.glb\`), \`bgmId\` (default \`"5"\`), \`canRetreat\` (default \`true\`), \`maxPartySize\` (\`1..6\`), \`enemies: [{ characterId, levelOverride? }]\` (min 1, **every \`characterId\` must exist**), \`teamMates?\`, \`autoTeamMates?\`, \`rewardExp\`, \`rewardSilver\`, \`rewardItems: [{ itemId, count }]\`.

### 6.6 \`data/shops.json\` (\`ShopDef[]\`)
Key fields: \`id\` (to work with Lua \`WeiShop()\`, set \`id\` equal to the shop's \`sceneId\`), \`name\`, \`keeperName\`, \`items: [{ itemId, price, stock }]\` (\`stock: -1\` means unlimited).

---

## 7. Assets Organization & Built-In JYX2 Resource Catalog

### 7.1 Custom Local Assets (Stored Inside This MOD Folder)
Drop files directly into \`assets/\` and reference them by relative path (\`assets/...\`) — JYX3 auto-discovers and serves them with zero external hosting:
| Directory | Supported Formats | Used By |
| :--- | :--- | :--- |
| \`assets/models/\` | \`.glb\`, \`.gltf\`, \`.fbx\`, \`.obj\` | \`SceneDef.sceneGltfUrl\`, \`SceneProp.gltfUrl\`, \`SceneNpc.gltfUrl\`, \`SceneChest.gltfUrl\`, \`CharacterDef.gltfUrl\`, \`SkillDef.vfxConfig.modelUrl\` |
| \`assets/portraits/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`CharacterDef.portraitId\` |
| \`assets/icons/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`ItemDef.iconId\` |
| \`assets/audio/\` | \`.mp3\`, \`.wav\`, \`.ogg\` | \`SceneDef.bgmId\`, \`BattleDef.bgmId\`, EventGraph \`playAudio\` |
| \`assets/vfx/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`SkillDef.vfxConfig.textureUrl\` |
| \`assets/ui/\` | \`.png\`, \`.jpg\`, \`.webp\`, \`.svg\` | \`jyx2Meta.titleBgUrl\`, \`jyx2Meta.titleLogoUrl\` |

### 7.2 Built-In JYX2 Resources (Ready to Reference Directly, No Copying Required)
Every JYX3 host bundles the full JYX2 asset library under \`/assets/\`:
- **147 Real 3D Scenes**:
  - Classic JYX2 (\`/assets/jyx2-3d/scenes/jyx2/<name>.glb\` + \`.meta.json\`): e.g. \`00_hufeiju\`, \`01_heluokezhan\`, \`03_youjiankezhan\`, \`11_guangmingding\`, \`18_gumu\`, \`19_chongyanggong\`, \`20_baihuagu\`, \`28_shaolinsi\`, \`40_yuelaikezhan\`, \`43_wudangpai\`, \`44_hudiegu\`, \`1000_daditu\` (world map).
  - Sample Wuxia (\`/assets/jyx2-3d/scenes/sample/<name>.glb\` + \`.meta.json\`): e.g. \`00_mochuanlinju\`, \`03_chaensi\`, \`05_yilinlou\`, \`06_jiangjunfu\`, \`1000_daditu\`, \`03_Battle\`..\`09_Battle\`.
  - Roguelike Arenas (\`/assets/jyx2-3d/scenes/xiastart_roguelike/<name>.glb\` + \`.meta.json\`): \`0_wumingshangu\`, \`Jyx2Battle_0\`..\`Jyx2Battle_25\`.
- **300+ Sub-Node 3D Prefabs**: Any node inside a scene GLB can be reused as a standalone prop via \`<sceneGltfUrl>#node=<URL-encoded nodePath>\`, e.g. \`/assets/jyx2-3d/scenes/sample/00_mochuanlinju.glb#node=Level%2FBake%2FStatic%2FGrass_01\`.
- **98 Built-In 3D Battle VFX Prefabs** (\`castVfx.prefabId\` / \`blockVfx.prefabId\` / \`blockVfxAdd.prefabId\`):
  - *Sword / Blade Slashes*: \`sword_slash_2\`, \`sword_slash_3\`, \`sword_slash_5\`, \`sword_slash_7\`, \`sword_slash_11\`, \`sword_slash_combo_1\`, \`sword_crater\`, \`skill_brandish_red\`, \`skill_brandish_red2\`, \`skill_direct_red\`, \`skill_direct_violet\`, \`prick_1\`, \`yellow_flash\`
  - *Dragon / Palm / Impact*: \`long2\` (golden dragon mesh), \`dragon_punch\`, \`zhangfeng_cyan_white\`, \`hit_1\`, \`hit_11\`, \`hit_21\`, \`hit_25\`, \`cfx2_groundrockhit\`, \`cfx2_sparkshit\`, \`front_spikes_attack\`, \`spikes_attack\`
  - *Fire / Explosion*: \`explode01\`, \`smoke01\`, \`meteor_hit_2\`, \`cfx3_hit_fire_a_air\`, \`cfx3_hit_fire_a_ground\`
  - *Ice / Lightning / Wind*: \`cfx3_iceball_a\`, \`cfx3_hit_ice_a_air\`, \`cfx3_hit_ice_b_ground\`, \`ground_ice_blue1\`, \`cfx3_hit_electric_a_air_purple\`, \`skill_up_lightning\`, \`spell_electric_cyan\`, \`absorb_wind_blue_01\`
  - *Poison / Leaves / Dark*: \`cfx3_hit_leaves_a_ground_brown\`, \`cfx3_hit_leaves_a_air_greenblue\`, \`ground_leaf_green\`, \`spell_dark_green\`, \`cfx2_skullrotate\`, \`cfx3_hit_smokepuff\`
  - *Neigong / Buff / Heal*: \`ki_aura_heroic\`, \`ki_aura_epic\`, \`ki_aura_grand\`, \`ki_aura_arcane\`, \`buff_4\`, \`buff_6\`, \`soft_blue_buff\`, \`cfx3_resurrectionlight_circle\`, \`cfx3_magicaura_c_blue\`, \`cfx2_pickupheart\`
- **Portraits, Icons & Audio**:
  - Portraits: numeric \`"0"\`..\`"122"\` -> \`/assets/jyx2/head/<id>.png\` (or \`head_sample\` when \`jyx2Meta.assetHeadPrefix\` is \`"head_sample"\`).
  - Item Icons: numeric \`"0"\`..\`"199"\` -> \`/assets/jyx2/items/<id>.png\`.
  - BGM: numeric \`"0"\`..\`"23"\` -> \`/assets/jyx2/<assetMusicPrefix>/<id>.mp3\` (\`musics\` default, \`sample-musics\`, \`roguelike-musics\`, with fallback to \`musics/<id>.mp3\`; or semantic fallback names \`title\`, \`world\`, \`village\`, \`bamboo\`, \`manor\`, \`altar\`, \`battle\`, \`boss\`).
  - SFX: numeric \`0..200\` via Lua \`PlayWave(id)\`, or semantic \`click\` | \`slash\` | \`palm\` | \`heal\` | \`poison\` | \`chest\` | \`levelup\` | \`victory\` | \`defeat\`.

### 7.3 Valid Enum Quick Reference
- **SceneTheme**: ${ctx.enums.sceneThemes.map((v) => `\`${v}\``).join(', ')}
- **PropKind**: ${ctx.enums.propKinds.map((v) => `\`${v}\``).join(', ')}
- **ModelStyle**: ${ctx.enums.modelStyles.map((v) => `\`${v}\``).join(', ')}
- **SkillCategory**: ${ctx.enums.skillCategories.map((v) => `\`${v}\``).join(', ')}
- **SkillCoverType**: ${ctx.enums.skillCoverTypes.map((v) => `\`${v}\``).join(', ')}
- **SkillVfxStyle**: ${ctx.enums.skillVfxStyles.map((v) => `\`${v}\``).join(', ')}
- **ItemType**: ${ctx.enums.itemTypes.map((v) => `\`${v}\``).join(', ')}
- **EventNodeType**: ${ctx.enums.eventNodeTypes.map((v) => `\`${v}\``).join(', ')}
- **GridCellType**: ${ctx.enums.gridCellTypes.map((v) => `\`${v}\``).join(', ')}
`;
}

export function generateProjectAgentsMarkdown(
  mod: ModPackage,
  ctx: AiModContextSnapshot,
  clonedFrom?: ModCloneOrigin
): string {
  const cloneLine = clonedFrom
    ? `- **Cloned From**: ${clonedFrom.originalName} (\`${clonedFrom.originalModId}\`, v${clonedFrom.originalVersion}) from ${clonedFrom.sourceName}\n`
    : '';

  const sceneRows = ctx.scenes
    .map(
      (s) =>
        `| \`${s.id}\` | ${s.name} | \`${s.theme}\` | ${s.hasRealGlb ? 'Yes' : 'No'} | ${s.npcs.length} | ${s.chests.length} | ${s.portals.length} | ${s.triggers.length} | ${s.propCount} |`
    )
    .join('\n');

  const charSample = ctx.characters
    .slice(0, 40)
    .map((c) => `\`${c.id}\`(${c.name})`)
    .join(', ');
  const itemSample = ctx.items
    .slice(0, 40)
    .map((i) => `\`${i.id}\`(${i.name})`)
    .join(', ');
  const skillSample = ctx.skills
    .slice(0, 40)
    .map((s) => `\`${s.id}\`(${s.name})`)
    .join(', ');
  const battleSample = ctx.battles
    .slice(0, 30)
    .map((b) => `\`${b.id}\`(${b.name})`)
    .join(', ');
  const shopSample = ctx.shops
    .slice(0, 20)
    .map((sh) => `\`${sh.id}\`(${sh.name})`)
    .join(', ');
  const eventSample = ctx.events
    .slice(0, 40)
    .map((e) => `\`${e.id}\`(${e.name})`)
    .join(', ');
  const luaSample = ctx.luaScriptKeys
    .slice(0, 40)
    .map((k) => `\`lua:${k}\``)
    .join(', ');

  return `# ${mod.meta.name} (\`${mod.meta.id}\`) — JYX3 Standalone MOD Authoring Guide

> **Note for AI Agents:** This folder is a **standalone JYX3 MOD project** — it does **not** contain the JYX3 engine source code. Everything you need to author scenes, stories, Lua 5.4 scripts, characters, martial arts, battles, shops, and 3D assets is documented in this file and indexed in \`ai/ai-context.json\`.
>
> **Official Open-Source Engine Repository:** [${JYX3_GITHUB_REPO_URL}](${JYX3_GITHUB_REPO_URL})
> - Engine root: [${JYX3_GITHUB_TREE_URL}](${JYX3_GITHUB_TREE_URL})
> - Full Zod Schemas (\`modSchema.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/schema/modSchema.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/schema/modSchema.ts)
> - Lua 5.4 Runtime Bridge (\`luaEventRunner.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/events/luaEventRunner.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/events/luaEventRunner.ts)
> - EventGraph Runner (\`eventRunner.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/events/eventRunner.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/events/eventRunner.ts)
> - MOD Validator (\`validateMod.ts\`): [${JYX3_GITHUB_BLOB_BASE}/src/core/mod/validateMod.ts](${JYX3_GITHUB_BLOB_BASE}/src/core/mod/validateMod.ts)

## 1. Project Metadata
- **MOD Name / ID**: ${mod.meta.name} (\`${mod.meta.id}\`)
- **Version**: ${mod.meta.version} | **Author**: ${mod.meta.author}
- **Start Scene**: \`${mod.startSceneId}\` | **Protagonist**: \`${mod.protagonistId}\`
- **Starting Silver**: ${mod.startingSilver} | **Starting Party**: ${mod.startingPartyIds.length > 0 ? mod.startingPartyIds.map((id) => `\`${id}\``).join(', ') : '(protagonist only)'}
${cloneLine}
## 2. Directory Layout & File Rules

Edit any JSON/Lua file directly (UTF-8, valid JSON with no trailing commas/comments):

| Path | Content & Auto-Discovery Rules |
| :--- | :--- |
| \`mod.manifest.json\` | Metadata, start scene, protagonist, starting party/items, \`sceneOrder\`, \`eventOrder\`, \`luaKeyMap\`, asset registry & collections, optional \`jyx2Meta\`. |
| \`.jyx3-project.json\` | JYX3 project marker (identifies this directory as a valid MOD project — **do not delete**). |
| \`data/characters.json\` | Array of \`CharacterDef\` (at least 1 required). |
| \`data/skills.json\` | Array of \`SkillDef\` (at least 1 required). |
| \`data/items.json\` | Array of \`ItemDef\`. |
| \`data/battles.json\` | Array of \`BattleDef\`. |
| \`data/shops.json\` | Array of \`ShopDef\`. |
| \`scenes/*.scene.json\` | One standalone JSON file per \`SceneDef\`. Dropping a new \`scenes/<id>.scene.json\` file is auto-discovered on reload without editing \`mod.manifest.json\`. |
| \`events/*.event.json\` | One standalone JSON file per \`EventGraph\`. Dropping a new \`events/<id>.event.json\` file is auto-discovered on reload. |
| \`scripts/*.lua\` | JYX2-compatible Lua 5.4 scripts referenced via \`lua:<key>\` or \`lua:<key>:<fnName>\`. Auto-discovered on reload. |
| \`assets/*\` | Local 3D models (\`assets/models/\`), portraits (\`assets/portraits/\`), icons (\`assets/icons/\`), audio (\`assets/audio/\`), VFX (\`assets/vfx/\`), UI (\`assets/ui/\`). |
| \`ai/ai-context.json\` | Machine-readable compact index of all existing IDs, entity coordinates, scene details, and valid enums. Read this first before making bulk edits. |

${formatSceneRulesSection(ctx)}
${formatLuaApiSection()}
${formatEventGraphSection(ctx)}
${formatDataSchemasAndAssetsSection(ctx)}
## 8. Self-Validation Checklist & Hot-Reload Workflow

Because this folder does not include the JYX3 engine CLI, **always verify these invariants before finishing your edits** (every rule below is enforced by JYX3's \`validateMod\` on reload):

1. **Valid UTF-8 JSON**: Every modified \`.json\` file parses cleanly (no comments or trailing commas).
2. **Non-empty Core Arrays**: \`data/characters.json\`, \`data/skills.json\`, and \`scenes/*.scene.json\` each contain at least 1 valid entry.
3. **Start & Party References**: \`mod.manifest.json\` -> \`startSceneId\` exists in \`scenes/\`, \`protagonistId\` and all \`startingPartyIds\` exist in \`data/characters.json\`, and all \`startingItems[].itemId\` exist in \`data/items.json\`.
4. **Character / Item / Shop References**: Every \`character.skills[].skillId\` and \`item.teachesSkillId\` exists in \`data/skills.json\`; every \`weaponId\`, \`armorId\`, \`chest.items[].itemId\`, \`battle.rewardItems[].itemId\`, and \`shop.items[].itemId\` exists in \`data/items.json\`.
5. **Scene & Portal References**: Every \`npc.characterId\` exists in \`data/characters.json\`; every \`portal.targetSceneId\` and \`battle.sceneId\` exists in \`scenes/\`; every \`battle.enemies[].characterId\` exists in \`data/characters.json\`.
6. **Event & Lua Bindings**: Every \`eventId\` on NPCs, chests, and triggers is either an existing \`EventGraph.id\` in \`events/*.event.json\` OR \`lua:<key>\` / \`lua:<key>:<fn>\` where \`<key>\` exists in \`scripts/*.lua\` (or \`luaKeyMap\`).
7. **EventGraph Integrity**: Every \`node.next\`, \`node.outputs[*]\`, and \`node.choices[].nextNodeId\` points to a real \`node.id\` inside the same EventGraph; \`startBattle\`, \`openShop\`, \`teleport\`, \`addItem\`/\`removeItem\`/\`checkItem\`, and \`joinTeam\`/\`leaveTeam\`/\`checkTeam\` reference valid IDs.
8. **Enum Exactness**: \`SkillDef.coverType\` is UPPERCASE (\`POINT\`, \`LINE\`, \`CROSS\`, \`RECT\`, \`RHOMBUS\`); \`SceneDef.theme\`, \`PropKind\`, \`ModelStyle\`, \`SkillCategory\`, \`ItemType\`, and \`EventNodeType\` match Section 7.3 exactly.

### Previewing Your Changes in JYX3
1. Save all edited files directly to this MOD folder.
2. Ask the user to click **「从磁盘重载」** in the JYX3 MOD Editor top toolbar.
3. JYX3 automatically re-reads all JSON/Lua/assets, runs full schema + cross-reference validation (surfacing any exact error path in the editor header), and lets the user preview in 3D or playtest immediately.

## 9. Current Project Index (Live Snapshot)

> For exact NPC/chest/portal/trigger world coordinates, battle grids, and asset metadata, inspect \`ai/ai-context.json\`.

### Scenes (${ctx.scenes.length})
| ID | Name | Theme | 3D GLB | NPCs | Chests | Portals | Triggers | Props |
| :--- | :--- | :--- | :---: | ---: | ---: | ---: | ---: | ---: |
${sceneRows}

- **Characters (${ctx.characters.length})**: ${charSample}${ctx.characters.length > 40 ? ' ...' : ''}
- **Skills (${ctx.skills.length})**: ${skillSample}${ctx.skills.length > 40 ? ' ...' : ''}
- **Items (${ctx.items.length})**: ${itemSample || '(none)'}${ctx.items.length > 40 ? ' ...' : ''}
- **Battles (${ctx.battles.length})**: ${battleSample || '(none)'}${ctx.battles.length > 30 ? ' ...' : ''}
- **Shops (${ctx.shops.length})**: ${shopSample || '(none)'}${ctx.shops.length > 20 ? ' ...' : ''}
- **EventGraphs (${ctx.events.length})**: ${eventSample || '(none)'}${ctx.events.length > 40 ? ' ...' : ''}
- **Lua Scripts (${ctx.luaScriptKeys.length})**: ${luaSample || '(none)'}${ctx.luaScriptKeys.length > 40 ? ' ...' : ''}
- **Local Assets (${ctx.assets.length})**: ${ctx.assets.length > 0 ? `${ctx.assets.slice(0, 30).map((a) => `\`${a.path}\`(${a.name})`).join(', ')}${ctx.assets.length > 30 ? ' ...' : ''}` : '(none)'}
`;
}
