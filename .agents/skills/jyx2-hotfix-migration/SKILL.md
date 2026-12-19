---
name: jyx2-hotfix-migration
description: Migrates legacy V1.x JYX2 (Unity/xLua) MODs — including Steam Workshop AssetBundles (*_mod/*_maps), Configs/Lua/*.lua data tables, structured ka*.lua story scripts, and util.hotfix_ex hotfix.lua patches — into JYX3 V2.0's pure TypeScript MOD architecture (scripts/index.ts, rules/*.ts, ui/*.ts, events/*.ts, shared/*.ts, data/custom-tables.json) using defineMod, typed sdk.hook/sdk.on, sdk.ui.panel / defineCustomPanel, and sdk.api.register.
---

# V1.x JYX2 (Unity/xLua) → JYX3 V2.0 Pure TypeScript Migration

JYX3 does **not** run legacy Unity/xLua C# reflection (`require('xlua.util')`, `util.hotfix_ex`, `CS.UnityEngine.*`, `xlua.private_accessible`) or Lua 5.4 at runtime. All MOD logic and events run as **pure TypeScript** (`ES2022`, `strict: true`) inside `TsModRuntime` backed by `declare module 'jyx3'` (`.jyx3/jyx3.d.ts`).

This workflow was validated end-to-end on Steam Workshop #1 non-remake V1.x MOD **《群侠传·诗酒芳华录》** (`2962729276` / `jy_ry` V040.02): **124 scenes exported from the MOD's own bundles**, **801 characters** (228 MOD-own models re-skinned onto built-in rigs), **489 skill displays**, **1,527 compiled Lua events** on a V1 compatibility runtime, **105 active `util.hotfix_ex` patches** (95 implemented + 10 justified drops; 4 more were commented out in the source), passing `pnpm run validate:mod` with `Errors: 0, Warnings: 0` plus in-browser play tests.

> **Read [PITFALLS.md](PITFALLS.md) first** — missing `base_assets`, UnityPy weight bug, static batching, async colouring, double-applied hotfixes, story context in custom APIs, mini-game panel layout, and test workflow. The generic converter is `jyx3/scripts/convert-v1-workshop.ts`.

---

## 5-Stage End-to-End Migration Pipeline

### Stage 0 — Asset & Bundle Extraction (Workshop / Unity Source)
When the source is a Steam Workshop AssetBundle folder (`<id>.xml`, `<id>_mod`, `<id>_maps`):
1. Create an isolated Python venv inside your scratch directory and install `UnityPy` (never modify `jyx3/package.json` or `jyx3/src-tauri/Cargo.toml`).
2. Extract `TextAsset`s (`ModSetting.json`, `Configs/Lua/*.lua`, `Lua/ka*.lua`, `hotfix.lua`, helper `.lua` files), `Texture2D` (`assets/cover.jpg`, `assets/head/*.png`, `assets/items/*.png`), `AudioClip` (`assets/musics/`, `assets/sound/`), and `.unity` scene `Transform` + `Jyx2EventObject` metadata.
3. **Verified Unity → Three.js GLTF coordinate mapping**: `three = (-unity_x, unity_y, unity_z)` (verified 1:1 against `70_xiaoxiamiju.meta.json`).
4. **Scene strategy**: export **every** scene of the MOD's `*_maps` bundle to `assets/scenes/<scene>.glb` + `.meta.json` (same fields as `tools/unity-exporter/Jyx3GltfSceneExporter.cs`). Do not rely on the built-in `jyx2` scenes: Steam builds prune them, and Workshop MODs often rework them. This needs the V1 `base_assets` references rebuilt — see [PITFALLS.md §1](PITFALLS.md#1-assets--assetbundles).
5. Store all extraction scripts and intermediate dumps in scratch; never touch `jyx2/` (strictly read-only).

### Stage 1 — Data Tables & `data/custom-tables.json`
1. Parse `Configs/Lua/*.lua` offline using `wasmoon` (from `jyx3/package.json`) and emit `data/{characters,skills,items,battles,shops}.json` matching `ModPackageSchema`.
2. Enforce strict Zod enums and shapes:
   - `SkillDef.coverType`: **UPPERCASE** (`POINT` | `LINE` | `CROSS` | `RECT` | `RHOMBUS`).
   - `CharacterDef.modelStyle`: `hero` | `swordswoman` | `elder` | `monk` | `bandit` | `villain` | `scholar` | `merchant` (map non-standard styles like `'maiden'` → `'swordswoman'`).
   - `SceneProp.scale`: `Vec3` (`{ x, y, z }`), never a bare number.
   - Prune dangling references (e.g. `item.onlySuitableRoleId` not in `validCharIds`).
3. Also keep **every** V1 table whole as `v1cfg_<table>` (all columns, row id = `Id`) so compiled V1 code reads original values (`convert-v1-workshop.ts` does this). Put V1.x-only extra columns and auxiliary tables (e.g. skill/item/map extras, buff defs, extra weapon synergies, challenge/NG+ tables) into **`data/custom-tables.json`** (`CustomTableDef[]`):
   - **Every row in a custom table MUST have a unique string `id`** (deduplicate composite-key tables before writing).
   - Sync `.jyx3/jyx3.d.ts` with `generateCustomTablesDtsAugmentation(mod.customTables)` and write `DEFAULT_MOD_TSCONFIG_JSON` to `tsconfig.json`.

### Stage 2 — Audit `hotfix.lua` & Design Modular TypeScript `scripts/`
Scan every `util.hotfix_ex(CS.Class, "Method", fn)` call and classify into 6 buckets using [REFERENCE.md](REFERENCE.md):
1. **RPG & Item Rules** (`RoleInstance.*`, `GameConst.GetUPNumber`) → `rpg.*` hooks
2. **Tactical Battle Rules** (`BattleFieldModel.*`, `BattleLoop.*`, `SkillCast*`, `RangeLogic`, `BattleManager`) → `battle.*` hooks + `sdk.battle.*`
3. **Lua Bridge Interception** (`Jyx2LuaBridge.*`) → `bridge.*` hooks
4. **Game Lifecycle & Console** (`StoryEngine`, `GameRuntimeData`, `MapTeleportor`, `Jyx2Console`, `JYX2DebugPanel`) → `game.*` / `console.*` hooks + `sdk.console.register`
5. **Data-Driven UI Overlays** (`XiakeUIPanel`, `MainUIPanel`, `BattleMainUIPanel`, `ShopUIPanel`, `BagUIPanel`, `UIHelper`, `Jyx2ItemUI`, `GameInfoPanel`, `GameMainMenu`) → `ui.*` hooks + `sdk.ui.panel` / `defineCustomPanel` + `sdk.api.register`
6. **Obsolete Unity Engine Hacks** (`ReleaseNotePanel` 65535-vertex split, `UnityEngine.GameObject.Find`, `InputCore.*` controller focus, `SetLanguage`, `Application.Quit`) → **Drop**

Recommended modular layout (never dump everything into one monolith):
- `scripts/index.ts` — explicit MOD entry (`export default defineMod((sdk) => { ... })`) wiring rules, panels, APIs, and console commands.
- `scripts/shared/<prefix>State.ts` — shared types, custom-table lookup helpers, save-scoped (`sdk.state.getModData`/`setModData`) and cross-save NG+ (`sdk.storage.get`/`set`) state, global mutable flags (`g`).
- `scripts/shared/<prefix>Runtime.ts` — migrated Lua helper functions callable from `scripts/events/*.ts`, plus `luaStr(v: unknown): string`.
- `scripts/rules/rpgRules.ts`, `scripts/rules/battleRules.ts`, `scripts/rules/bridgeRules.ts` — typed `sdk.hook` / `sdk.on` modules.
- `scripts/ui/customPanels.ts` — `sdk.ui.panel(...)` / `defineCustomPanel(...)` modals, `ui.*` extensions, and `sdk.api.register(...)` handlers.
- `scripts/events/*.ts` — async story scripts (`export async function run(ctx: StoryContext): Promise<void>`).

### Stage 3 — Bulk `ka*.lua` → Strict TypeScript Transpilation
> **Preferred for large MODs**: compile all Lua (events + helper modules + `hotfix.lua` bodies) with whole-program async colouring onto a small V1 compatibility runtime (`shared/v1/*`), then wire the hotfix registry to SDK hooks in hand-written `rules/*.ts`. See [PITFALLS.md §2](PITFALLS.md#2-lua--typescript).

> **Important pitfall**: `jyx3/scripts/luaToTsTranspiler.ts` is built for flat JYX2 `::label::`/`goto` scripts and splits on `;` inside `if ... then ... else ... end` blocks. For V1.x MODs that use structured Lua control flow (`if/elseif/else`, `for`, `for..in`, `while`, `local function`), **write an offline recursive-descent Lua lexer + parser + strict TypeScript emitter** instead.

Key emitter rules to hit `Errors: 0` on the first pass:
- **Avoid `TS2869` on `??`**: TypeScript strict flags `?? ''` on non-nullish expressions (and even `unknown`). Export `luaStr(v: unknown): string { return v === null || v === undefined ? '' : String(v); }` in runtime helpers and emit `ry.luaStr(expr)` for `..` concatenation, `tostring()`, and non-literal `talk`/`showSelectPanel` strings. Emit string literals directly.
- **Cap `StoryContext` argument counts**: Lua silently drops extra args; strict `tsc` fails with `TS2554`. Cap emitted calls to exact `StoryContext` arities (see [REFERENCE.md §7](REFERENCE.md#7-strict-typescript--sdk-contract-pitfalls)).
- **Handle common `CS.*` idioms cleanly**:
  - `CS.Jyx2.CsBattleConfig()` → plain object normalized via a helper into `DynamicBattleConfig`.
  - `CS.MessageBox.ConfirmOrCancel(msg, onOk, onCancel)` → `if (await ctx.showYesOrNoSelectPanel(String(msg))) { ... } else { ... }`.
  - `CS.Jyx2.GameRuntimeData.Instance.Player` → `ry.getRole(ctx, 0)` with PascalCase-to-camelCase property mapping (`Name`→`name`, `MaxHp`→`maxHp`, `Wugongs`→`skills`, etc.).
  - `CS.LevelMaster.IsInBattle` / `IsInWorldMap` / `CS.StoryEngine.DisplayPopInfo` → runtime helpers.
  - **Skip invalid assignment LHS** (`CS.* = ...`, e.g. `BattleTimeScale = speed`, or any `call`/`methodCall` node on LHS).
- **Scoping & reserved words**: Escape JS/TS reserved identifiers (`default`, `in`, `new`, `switch`, `case`, `ctx`, `ry`, etc.); track per-block `Set<string>` so re-declared `local x` emits `x = ...` instead of `TS2451`; hoist undeclared implicit Lua globals to `let x: any = undefined;` at top of `run()`.
- **Hand-authored TS overrides**: Override the tiny handful of ultra-complex scripts that directly inspect `Jyx2.ConfigMgr` or Unity UI (`ReleaseNotePanel`, dynamic boss-rush shop/trial selectors) in clean TypeScript so the final count has **0 fallback stubs**.
- **Runtime hygiene**: Never reference shadowed host globals (`window`, `document`, `localStorage`, `eval`, `fetch`, `__TAURI__`) inside `scripts/`.

### Stage 4 — Validation, Headless Smoke Test & PC Sync
1. Serialize project files via `serializeModToProjectFiles(mod)` and verify round-trip with `deserializeProjectFilesToMod(files)`.
2. Run strict validation from `d:\jynew\jyx3`:
   ```bash
   pnpm run validate:mod local-mods/<mod-slug>
   ```
   Iterate until **`Errors: 0, Warnings: 0`** and `✓ MOD validation passed.`.
3. Run a headless `TsModRuntime.createSync(mod, adapter)` smoke test (in scratch, executed via `tsx.cmd`) that verifies:
   - 0 boot errors, expected hook/API/console command counts.
   - Start event execution (e.g. `events/691#run`) with mock `StoryBridgeHost` mutates flags, silver, items, logs, and `modifyEvent` calls as expected.
   - `ui.getVersionBanner`, `ui.getMainHudExtra`, `ui.getRolePanelExtra`, and every `ui.renderCustomPanel` panel return non-empty specs with 0 exceptions.
   - Battle hooks (`battle.getUsableSkills`, `battle.calcSkillDamage` using `caster`/`target`/`unitId`) run with **0 runtime hook errors**.
4. For live Windows PC Tauri testing, mirror the validated folder to `%APPDATA%\org.jynew.jyx3\projects\<mod-slug>` (`robocopy ... /MIR`), confirm `mod.manifest.json` exists, and playtest inside the client.
5. Keep git working tree clean: `local-mods/` and `release/` are gitignored; keep one-off extraction/transpilation/smoke scripts in scratch; never include `jyx2` in Steam `build:local`.
