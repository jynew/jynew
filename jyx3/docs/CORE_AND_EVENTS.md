# JYX3 Core Domain & Event Scripting (`jyx3/docs/CORE_AND_EVENTS.md`)

> **Level 2 Topic Guide** — Load when working on RPG formulas, tactical combat, EventGraph, Lua 5.4 scripting, save isolation, URL routing, or MOD validation (`src/core/`).

## 1. Strict Purity Contract
Every file under `src/core/` MUST run headlessly in Node.js / Vitest / CLI scripts:
- **Allowed imports**: TypeScript standard library, `zod`, and `wasmoon` (strictly inside `src/core/events/luaEventRunner.ts`).
- **Forbidden imports**: `react`, `three`, `zustand`, `@tauri-apps/api`, or direct browser globals (`window`, `document`, `localStorage`).

---

## 2. Submodule Map (`src/core/`)

| Subdirectory | Key Files | Responsibility |
| :--- | :--- | :--- |
| `schema/` | `modSchema.ts`, `saveSchema.ts` | Zod schemas & inferred TS types for `ModPackage`, `SceneDef`, `CharacterDef`, `SkillDef`, `ItemDef`, `BattleDef`, `ShopDef`, `EventGraph`, `GameSaveData`, `RoleInstance`. Source of truth for `schemas/mod.schema.json`. |
| `rpg/` | `roleLogic.ts` | Classic JYX2 30-level EXP table (`JYX2_LEVEL_UP_EXP`), `createRoleInstance`, `getEffectiveStats`, equipment/consumable/manual item usage (`canUseItem`, `useItemOnRole`), `applyExpAndLevelUp`, out-of-battle `healAllyOutOfBattle`, `depoisonAllyOutOfBattle`, `restParty`, inventory helpers. |
| `battle/` | `battleEngine.ts`, `jyx2WeaponTypes.ts` | Tactical turn-based grid state machine (`createBattleState`, `advanceTurn`, `deferTurnWait`, `executeMove`, `revertMove`, `executeSkill`, `executeUsePoison`, `executeDepoisonAction`, `executeHealAction`, `executeItemInBattle`, `executeRest`, `retreatBattle`), BFS movement & 5 AoE shapes (`POINT`, `LINE`, `CROSS`, `RECT`, `RHOMBUS`), greedy AI (`computeBestAIAction`), victory EXP/item rewards, and Unity Euler → glTF quaternion weapon mount math (`unityEulerToGltfQuat`). |
| `events/` | `eventRunner.ts`, `luaEventRunner.ts`, `luaHighlight.ts` | Dual story runtimes: 21-node visual `EventGraph` async interpreter (`runEventGraph`) + sandboxed Lua 5.4 WASM VM (`runJyx2LuaScript`) with coroutine `:await()` bridge; Lua script key sorting & syntax token helper. |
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

### 4.2 Lua 5.4 VM (`luaEventRunner.ts`)
- Powered by `wasmoon` (WASM Lua 5.4; `public/wasm/glue.wasm` in browser).
- Blocking UI/battle/cutscene APIs (`Talk`, `AskBattle`, `AskJoin`, `AskRest`, `ShowSelectPanel`, `ShowYesOrNoSelectPanel`, `TryBattle`, `TryBattleWithConfig`, `WeiShop`, `DarkScence`, `LightScence`, `jyx2_Wait`, `jyx2_WalkFromTo`, `OpenScene`, `jyx2_ShowEndScene`, etc.) transparently yield via Lua coroutines (`:await()`), allowing synchronous top-to-bottom original JYX2 scripts.
- **Trigger Format**:
  - `"lua:<scriptKey>"` — executes script top-level.
  - `"lua:<scriptKey>:<fnName>"` or `"lua:<scriptKey>.<fnName>"` — invokes global function `fnName()`.
  - `"-1"` or `"lua:-1"` — disabled / no-op.
- **Critical Lua Gotchas**:
  - `ShowSelectPanel(roleId, prompt, options)` returns a **0-based** index (`0` = first option).
  - Classic Lua APIs take numeric IDs (`roleId`, `itemId`, `battleId`, `sceneId`, `magicId`) converted via `String(id)` to match `ModPackage` IDs.
  - `ModifyEvent(sc, evIdx, ...)` uses `-2` = keep current value, `-1` = clear/disable.
  - Includes compatibility shims for `scene_api.*`, `Jyx2.ConfigMgr.Character[id]`, `Jyx2.ConfigMgr.Item[id]`, `CS.Jyx2.CsBattleConfig()`, and `CS.LevelMaster.Instance:OnManuelSave()`.
  - Full Lua API table is maintained in `src/core/mod/modAgentsDocs.ts` (`formatLuaApiSection`).

---

## 5. Save Isolation (`saveIsolation.ts`)

- All saves are keyed by `makeScopedSaveStorageKey(modId, slotId)` → `<safeModId>__<safeSlotId>` (using FNV-1a hash fallback if `modId` contains non-ASCII characters).
- Legacy unscoped keys (`slot_1`, `autosave`) are automatically normalized on load via `normalizeScopedSavesRecord` so MODs can never overwrite or shadow each other's save slots.
- Related test: `src/core/__tests__/saveIsolation.test.ts`.
