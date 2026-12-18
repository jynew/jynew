# JYX3 Core Domain & Event Scripting (`jyx3/docs/CORE_AND_EVENTS.md`)

> **Level 2 Topic Guide** — Load when working on RPG formulas, tactical combat, EventGraph, Lua 5.4 scripting, save isolation, URL routing, or MOD validation (`src/core/`).

## 1. Strict Purity Contract
Every file under `src/core/` MUST run headlessly in Node.js / Vitest / CLI scripts:
- **Allowed imports**: TypeScript standard library, `zod`, and `sucrase` (strictly inside `src/core/runtime/tsModRuntime.ts` and `src/core/runtime/tsScriptValidator.ts`).
- **Forbidden imports**: `react`, `three`, `zustand`, `@tauri-apps/api`, or direct browser globals (`window`, `document`, `localStorage`).

---

## 2. Submodule Map (`src/core/`)

| Subdirectory | Key Files | Responsibility |
| :--- | :--- | :--- |
| `schema/` | `modSchema.ts`, `saveSchema.ts` | Zod schemas & inferred TS types for `ModPackage`, `SceneDef`, `CharacterDef`, `SkillDef`, `ItemDef`, `BattleDef`, `ShopDef`, `EventGraph`, `GameSaveData`, `RoleInstance`. Source of truth for `schemas/mod.schema.json`. |
| `presets/classicWuxia/` | `roleLogic.ts`, `battleEngine.ts`, `jyx2WeaponTypes.ts`, `index.ts` | Default Classic Wuxia gameplay rule preset (re-exported via `rpg/roleLogic.ts` & `battle/battleEngine.ts` for backwards compatibility): 30-level EXP table, tactical grid combat, BFS movement, 5 AoE shapes (`POINT`/`LINE`/`CROSS`/`RECT`/`RHOMBUS`), greedy AI, victory rewards, weapon mount math. |
| `events/` | `eventRunner.ts` | Visual 21-node `EventGraph` async interpreter (`runEventGraph`). |
| `runtime/` | `tsModRuntime.ts`, `tsScriptValidator.ts`, `triggerResolver.ts`, `index.ts` | Pure TypeScript MOD runtime (`sucrase` type stripping + virtual ESM `import/export` + hot reload + 50 typed hooks + native `async/await` story execution + backward-compatible `lua:*` / `events/*#fn` trigger resolution). |
| `extensions/` | `coreHookTypes.ts`, `coreHookRegistry.ts`, `index.ts` | Pure typed metadata & registry for all 50 official hooks (`rpg.*`, `battle.*`, `bridge.*`, `game.*`, `console.*`, `ui.*`, including `ui.renderCustomPanel`). |
| `mod/` | `validateMod.ts`, `modProjectFormat.ts`, `aiModPatch.ts`, `modAgentsDocs.ts`, `assetUsage.ts`, `normalizeBattleScenes.ts` | Schema + cross-reference validator; single-file `.jyx3mod.json` ↔ multi-file workspace serializer; typed AI patch applier (`AiModOperationSchema`); standalone MOD `AGENTS.md` generator; unused/used asset graph analyzer; battle scene normalizer. |
| `save/` | `saveIsolation.ts` | Deterministic, Tauri-safe (`[a-zA-Z0-9_-]`) save key scoping (`makeScopedSaveStorageKey(modId, slotId)` → `<modId>__<slotId>`), legacy flat-key migration (`normalizeScopedSavesRecord`), per-MOD slot lookup & formatting. |
| `navigation/` | `appRoute.ts` | Pure parser/serializer for canonical hash routes (`/`, `#/assets`, `#/title/<modId>`, `#/play/<modId>`, `#/editor/<modId>`) while preserving `location.search` (e.g. `?mute=1`). |
| `store/` | `builtinModsMeta.ts`, `modSourceSchema.ts`, `modStoreFilter.ts` | Builtin MOD descriptors (`sample`, `roguelike`, `jyx2`), remote catalog schema & relative asset URL rewriting, store filtering/sorting. |
| `editor/` | `dockLayout.ts`, `sceneAssetCatalog.ts`, `scriptWorkspace.ts`, `terrainBrush.ts` | Pure dockable split/tab tree ops, JYX2 scene asset classifier/labeler, unified EventGraph + Lua script workspace indexing, terrain height/splat brush math. |
| `vfx/` | `jyx2VfxTypes.ts` | Data types for exported JYX2 3D particle emitters, flipbooks, gradients, and mesh VFX prefabs. |

---

## 3. Tactical Battle Engine (`battleEngine.ts`) Key Facts

- **Turn Order & Actions**: Units act by `qinggong` (speed). Each turn tracks `hasMoved`, `hasActed`, `turnStartPos`, `turnStartFacingRotY` (enabling `revertMove` before acting), and `deferTurnWait` (Wait / 休息等待).
- **Start-of-Turn Effects**: `applyStartOfTurnPoisonHurt` applies poison damage ticks at turn start.
- **5 AoE Cover Types** (`SkillCoverTypeSchema`, **uppercase required**): `POINT`, `LINE`, `CROSS`, `RECT`, `RHOMBUS`.
- **Battle Grid Sources**: Can be populated either from `SceneDef.battleGrid` or from Unity-exported `meta.json` `battleCells` (`BattleMetaGridSource`).
- **Auto / Enemy AI**: `computeBestAIAction` scores reachable tiles × skills/targets greedily, supporting both enemy turns and player Auto-Battle (and Roguelike pure-auto mode).

---

## 4. Event Scripting: EventGraph vs Lua 5.4

### 4.1 EventGraph (`eventRunner.ts`)
- Executes `EventGraph` JSON (`events/*.event.json`) via injected `EventRuntimeBridge`.
- Supports **21 node types**: `start`, `talk`, `choice`, `askYesNo`, `showMessage`, `startBattle`, `addItem`, `removeItem`, `checkItem`, `joinTeam`, `leaveTeam`, `checkTeam`, `modifyStat`, `setFlag`, `checkFlag`, `rest`, `openShop`, `teleport`, `setEntityVisible`, `playAudio`, `endGame`.
- Hard loop guard: terminates after **500 steps** to prevent infinite cycles.

### 4.2 Pure TypeScript MOD Scripts & Core Extensions (`src/sdk/`, `src/core/runtime/`)
- **Zero-WASM Runtime**: All MOD scripts (`scripts/index.ts`, `rules/*.ts`, `ui/*.ts`, `apis/*.ts`, `events/*.ts`, `shared/*.ts`) compile on-demand via `sucrase` into a virtual CommonJS/ESM module loader (`TsModRuntime`). External/remote MODs require user trust confirmation (`ModScriptTrustModal.tsx`) keyed by `modId + contentHash`.
- **Single-Source Typed SDK (`src/sdk/`)**: `scripts/generate-sdk-dts.ts` emits `src/sdk/generatedSdkDts.ts` (`declare module 'jyx3'`), injected simultaneously into in-browser Monaco (`ts.worker`), every local MOD workspace (`.jyx3/jyx3.d.ts` + `tsconfig.json`), and CLI strict `tsc` validation (`scripts/tsProgramValidator.ts`).
- **Story Events & Legacy Trigger Parity**: `events/*.ts` export `async function run(ctx: StoryContext)` (or named functions like `TalkNanXian(ctx)`). `triggerResolver.ts` maps both `"events/<name>#<fn>"` and legacy `"lua:<key>"` / `"lua:<key>.<fn>"` cleanly, preserving 0-based `showSelectPanel`, `-2`/`-1` `modifyEvent`, inclusive `randomInt`, and `_once_*` flags 1:1.
- **Engine-Level MODs (`jyx3.engine`)**: MODs declaring `meta.permissions: ["engine"]` and granted by the player can replace whitelisted core functions through `src/core/runtime/engineOverrides.ts` (`overridable(name, impl)` wrappers in `battleEngine.ts`, `roleLogic.ts`, `eventRunner.ts` (`executeEventNode`), `triggerResolver.ts`, `save/saveTransforms.ts`). Call sites must use the exported wrapper, never the `*Impl` function. Who may grant it per platform lives in `enginePermissionPolicy.ts`. Full design: [ENGINE_MOD_PERMISSION_DESIGN.md](ENGINE_MOD_PERMISSION_DESIGN.md).
- **Live Hot Reload & Editor**: `ScriptEditor.tsx` runs Monaco's native TypeScript language service (`monacoTsSetup.ts`), surfaces real-time TS + JYX3 diagnostics, lists registered Hooks/APIs/Console commands, and hot-reloads active MOD scripts via `TsModRuntime.reloadScripts()`.

---

## 5. Save Isolation (`saveIsolation.ts`)

- All saves are keyed by `makeScopedSaveStorageKey(modId, slotId)` → `<safeModId>__<safeSlotId>` (using FNV-1a hash fallback if `modId` contains non-ASCII characters).
- Legacy unscoped keys (`slot_1`, `autosave`) are automatically normalized on load via `normalizeScopedSavesRecord` so MODs can never overwrite or shadow each other's save slots.
- Related test: `src/core/__tests__/saveIsolation.test.ts`.
