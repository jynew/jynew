---
name: jyx2-hotfix-migration
description: Migrates legacy JYX2 (Unity/xLua) util.hotfix_ex Lua patches into JYX3's pure TypeScript MOD architecture (scripts/index.ts, rules/*.ts, ui/*.ts, apis/*.ts, shared/*.ts) using defineMod, typed sdk.hook/sdk.on, defineCustomPanel, and sdk.api.register. Use when the user provides a JYX2 hotfix.lua file or asks to port/migrate xLua hotfixes, CS.Jyx2.* patches, or legacy Unity UI hacks into JYX3.
---

# JYX2 `hotfix.lua` → JYX3 TypeScript Core Extensions Migration

JYX3 does **not** run legacy Unity/xLua C# reflection (`require('xlua.util')`, `util.hotfix_ex`, `CS.UnityEngine.*`, `xlua.private_accessible`) or Lua 5.4 at runtime. Instead, MODs are authored in **pure TypeScript** (`scripts/index.ts`, `rules/*.ts`, `ui/*.ts`, `apis/*.ts`, `events/*.ts`, `shared/*.ts`) backed by `declare module 'jyx3'` (`.jyx3/jyx3.d.ts`) with 50 strictly-typed hooks, declarative custom UI panels (`defineCustomPanel`), and custom APIs (`sdk.api.register`).

## Migration Workflow

### 1. Audit Every `util.hotfix_ex` Block
Scan the legacy `hotfix.lua` (and any required helper files) and list every `util.hotfix_ex(CS.Class, "Method", fn)` call. Classify each entry into one of 6 buckets using [REFERENCE.md](REFERENCE.md):
1. **RPG & Item Rules** (`RoleInstance.*`, `GameConst.GetUPNumber`) → `rpg.*` hooks
2. **Tactical Battle Rules** (`BattleFieldModel.*`, `BattleLoop.*`, `SkillCast*`, `RangeLogic`, `BattleManager`) → `battle.*` hooks + `jyx3.battle.*` SDK
3. **Lua Bridge Interception** (`Jyx2LuaBridge.*`) → `bridge.*` hooks
4. **Game Lifecycle & Console** (`StoryEngine`, `GameRuntimeData`, `MapTeleportor`, `Jyx2Console`, `JYX2DebugPanel`) → `game.*` / `console.*` hooks + `jyx3.console.register`
5. **Data-Driven UI Overlays** (`XiakeUIPanel`, `MainUIPanel`, `BattleMainUIPanel`, `ShopUIPanel`, `BagUIPanel`, `UIHelper`, `Jyx2ItemUI`, `GameInfoPanel`, `GameMainMenu`) → `ui.*` hooks + `jyx3.api.register` action callbacks
6. **Obsolete Unity Engine Hacks** (`ReleaseNotePanel` 65535-vertex split, `UnityEngine.GameObject.Find`, `InputCore.*` controller focus, `SetLanguage`, `Application.Quit`) → **Drop** (no longer needed in JYX3's Web/HTML/Three.js UI)

### 2. Design Modular TypeScript `scripts/` Layout
Never dump 2,000+ lines into a single monolith. Split by domain:
- `scripts/index.ts` — explicit MOD entry point (`export default defineMod((sdk) => { ... })`) importing and registering rules, APIs, UI, and console commands in clear order.
- `scripts/shared/modState.ts` — shared TypeScript types, passive/buff ID tables, save-scoped helpers (`jyx3.state.getModData`/`setModData`) and cross-save NG+ storage (`jyx3.storage.get`/`set`).
- `scripts/rules/rpgRules.ts` — `rpg.*` hooks (movement, level-up, attr caps, item use/craft, rest).
- `scripts/rules/battleRules.ts` — `battle.*` hooks (battle init buffs, turn start/end, extra turns, custom damage/crit/reflect/lifesteal, double attack, victory EXP).
- `scripts/apis/modApis.ts` — `sdk.api.register(...)` & `sdk.console.register(...)` (callable from UI buttons, console, and directly importable from `scripts/events/*.ts`).
- `scripts/ui/customPanels.ts` — `defineCustomPanel(...)` multi-tab modals and `ui.*` HUD/role/title extensions.
- `scripts/events/*.ts` — async story scripts (`export async function run(ctx: StoryContext)`).

### 3. Convert Legacy Patterns to JYX3 TypeScript Idioms
- **C# `self` mutation → Typed `sdk.hook(name, (ctx, next) => ...)`**: `ctx` and `next(ctx)` are strictly typed by `.jyx3/jyx3.d.ts`.
- **Global mutable variables (`GLOBAL_*`)**:
  - Ephemeral per-session state → `sdk.shared`
  - Per-save persistent state → `sdk.state.getModData<T>(key)` / `sdk.state.setModData(key, val)`
  - Cross-save global unlocks → `sdk.storage.get<T>(key)` / `sdk.storage.set(key, val)`
- **Per-unit battle buffs / tags / 强制再动**: Use `sdk.battle.getBuff`/`setBuff`/`addBuff`/`removeBuff`/`clearBuffs`, `sdk.battle.setTag`, `sdk.battle.queueExtraTurn(unitId)` (or `res.extraTurnUnitId` in `battle.onTurnEnd`), and `sdk.battle.spawnUnit(...)`.
- **Unity `GameObject.Find` / custom prefabs**: Replace with `defineCustomPanel(panelId, (ctx, sdk) => CustomPanelSpec)` + `sdk.ui.openPanel(panelId, params?)` and `ui.*` hooks.

### 4. Respect Runtime Hygiene
- Avoid direct host globals (`window`, `document`, `localStorage`, `eval`, `fetch`, `__TAURI__`), which are shadowed in `TsModRuntime` and flagged by the validator.
- JYX3 entity IDs (`characterId`, `skillId`, `itemId`, `sceneId`, `battleId`) are strings (e.g. `"2246"`).

### 5. Validate Every Migrated Script
1. Open the MOD in JYX3's **"脚本" (VS Code / Monaco TypeScript)** editor tab and click **"校验 & 试运行"**:
   - Confirm **0 Errors** in both Monaco's native TypeScript diagnostics and the **问题 (Problems)** drawer.
   - Verify every expected Hook, Custom API, and Console Command appears in the **已注册扩展** drawer.
2. From `d:\jynew\jyx3`, run the CLI verification gate (runs full strict `tsc` + dry-run boot):
   ```bash
   pnpm run validate:mod <path-to-mod-dir-or-json>
   ```
