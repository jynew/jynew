---
name: jyx2-hotfix-migration
description: Migrates legacy JYX2 (Unity/xLua) util.hotfix_ex Lua patches into JYX3's sandboxed Core Extension Hooks (jyx3.hook / jyx3.on), Custom Global Lua APIs (jyx3.api.register), and modular scripts/core/*.lua architecture. Use when the user provides a JYX2 hotfix.lua file or asks to port/migrate xLua hotfixes, CS.Jyx2.* patches, or legacy Unity UI hacks into JYX3.
---

# JYX2 `hotfix.lua` → JYX3 Core Extensions Migration

JYX3 does **not** run legacy Unity/xLua C# reflection (`require('xlua.util')`, `util.hotfix_ex`, `CS.UnityEngine.*`, `xlua.private_accessible`). Instead, MODs dynamically override engine rules, battle mechanics, Lua bridges, and UI overlays via sandboxed **Lua 5.4 Core Extension scripts** (`scripts/core/*.lua` + `mod.coreScripts`) and register brand-new global Lua APIs via `jyx3.api.register(...)`.

## Migration Workflow

### 1. Audit Every `util.hotfix_ex` Block
Scan the legacy `hotfix.lua` (and any required helper files) and list every `util.hotfix_ex(CS.Class, "Method", fn)` call. Classify each entry into one of 6 buckets using [REFERENCE.md](REFERENCE.md):
1. **RPG & Item Rules** (`RoleInstance.*`, `GameConst.GetUPNumber`) → `rpg.*` hooks
2. **Tactical Battle Rules** (`BattleFieldModel.*`, `BattleLoop.*`, `SkillCast*`, `RangeLogic`, `BattleManager`) → `battle.*` hooks + `jyx3.battle.*` SDK
3. **Lua Bridge Interception** (`Jyx2LuaBridge.*`) → `bridge.*` hooks
4. **Game Lifecycle & Console** (`StoryEngine`, `GameRuntimeData`, `MapTeleportor`, `Jyx2Console`, `JYX2DebugPanel`) → `game.*` / `console.*` hooks + `jyx3.console.register`
5. **Data-Driven UI Overlays** (`XiakeUIPanel`, `MainUIPanel`, `BattleMainUIPanel`, `ShopUIPanel`, `BagUIPanel`, `UIHelper`, `Jyx2ItemUI`, `GameInfoPanel`, `GameMainMenu`) → `ui.*` hooks + `jyx3.api.register` action callbacks
6. **Obsolete Unity Engine Hacks** (`ReleaseNotePanel` 65535-vertex split, `UnityEngine.GameObject.Find`, `InputCore.*` controller focus, `SetLanguage`, `Application.Quit`) → **Drop** (no longer needed in JYX3's Web/HTML/Three.js UI)

### 2. Design Modular `scripts/core/` & `scripts/lib/` Layout
Never dump 2,000+ lines into a single monolith. Split by domain:
- `scripts/lib/mod_state.lua` — shared helper functions, passive/buff ID tables, save-scoped helpers (`jyx3.state.getModData`/`setModData`) and cross-save NG+ storage (`jyx3.storage.get`/`set`). Loaded via `require("lib/mod_state")`.
- `scripts/core/init.lua` — boots first automatically (`core/init` → `core/index` → `core/main` → alphabetical `core/*.lua`). Initializes `jyx3.shared`, loads config tables, registers shared `jyx3.api.register(...)` custom Lua APIs.
- `scripts/core/rpg_rules.lua` — `rpg.*` hooks (movement, level-up, attr caps, item use/craft, rest).
- `scripts/core/battle_rules.lua` — `battle.*` hooks (battle init buffs, turn start/end, extra turns, custom damage/crit/reflect/lifesteal, double attack, victory EXP).
- `scripts/core/bridge_and_lifecycle.lua` — `bridge.*`, `game.*`, `console.*` hooks (adventure log, evil-route ethics, auto-save on teleport, NG+ completion, console commands).
- `scripts/core/ui_extensions.lua` — `ui.*` hooks (extra role panel lines/tabs/buttons, battle HUD buffs/badges, custom currency shop, item colors/descriptions, main HUD quick buttons, title version banner).

> If boot order matters beyond `core/init` first, declare an explicit ordered list in `mod.coreScripts` (`mod.manifest.json`).

### 3. Convert Legacy Patterns to JYX3 Idioms
- **C# `self` mutation → Hook `ctx` + `next(ctx)`**: Call `local base = next(ctx)` to compose cleanly with default logic or other hooks instead of duplicating 200 lines of decompiled C#.
- **Global mutable variables (`GLOBAL_*`)**:
  - Ephemeral per-session state → `jyx3.shared`
  - Per-save persistent state (difficulty, 周目 of current save, adventure logs, custom currencies like 灵气) → `jyx3.state.getModData(key)` / `jyx3.state.setModData(key, val)`
  - Cross-save global unlocks (unlocked NG+ 周目 count) → `jyx3.storage.get(key)` / `jyx3.storage.set(key, val)`
- **Per-unit battle buffs / tags / 强制再动**: Replace ad-hoc `role:HasBuff(...)` / `GLOBAL_BATTLE_FORCE_ACTION_ROLE_ID` hacks with first-class `jyx3.battle.getBuff` / `setBuff` / `addBuff` / `removeBuff` / `clearBuffs`, `jyx3.battle.setTag`, `jyx3.battle.queueExtraTurn(unitId)` (or `extraTurnUnitId` returned from `battle.onTurnEnd`), and `jyx3.battle.spawnUnit(...)`.
- **`util.coroutine_call` & custom story helpers**: Register directly via `jyx3.api.register("MyApi", fn, meta)`. Registered functions run in story coroutines and can freely call blocking `Talk`, `ShowSelectPanel`, `TryBattle`, etc. — AND immediately appear in JYX3's Monaco editor IntelliSense!
- **Unity `GameObject.Find` / `Button.onClick` UI patching**: Replace with declarative data returned by `ui.*` hooks (`extraLines`, `tabs`, `actions`, `quickButtons`, `badges`, `unitBadges`, `currencyLabel`, `customBuyApi`). Wire button clicks to `actionApi` registered via `jyx3.api.register`.

See [EXAMPLES.md](EXAMPLES.md) for concrete before-and-after conversions.

### 4. Respect Sandbox Rules
JYX3 executes MOD Lua in a strict WASM Lua 5.4 sandbox:
- **Forbidden** (stripped & flagged by validator): `io`, `debug`, `dofile`, `loadfile`, `os.execute`, `os.exit`, `os.remove`, `os.rename`, `os.getenv`, `package.loadlib`, `require("xlua.util")`, `CS.UnityEngine.*`.
- **Allowed**: Full Lua 5.4 standard libs (`math`, `string`, `table`, `utf8`, `coroutine`, safe `os.time`/`os.date`/`os.clock`/`os.difftime`), virtual `require("lib/...")`, all JYX2/JYX3 story bridge APIs, and the complete `jyx3.*` SDK.
- **ID Types**: JYX3 entity IDs (`characterId`, `skillId`, `itemId`, `sceneId`, `battleId`) are strings (e.g. `"2246"`). Always compare with `tostring(...)` when migrating numeric JYX2 IDs.

### 5. Validate Every Migrated Script
1. Open the MOD in JYX3's **"脚本" (VS Code / Monaco)** editor tab and click **"校验 & 试运行"**:
   - Confirm **0 Errors** in the **问题 (Problems)** drawer (Lua 5.4 syntax, unknown hook names, missing `require`, sandbox checks, dry-run boot).
   - Verify every expected Hook, Custom Lua API, and Console Command appears in the **已注册扩展** drawer.
2. From `d:\jynew\jyx3`, run the CLI verification gate on the target MOD project:
   ```bash
   pnpm run validate:mod <path-to-mod-dir-or-json>
   ```
3. Verify no legacy `util.hotfix_ex` or `xlua.util` warnings remain.
