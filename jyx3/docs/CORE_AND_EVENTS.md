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
- **Auto / Enemy AI**: `computeBestAIAction` scores reachable tiles × skills/targets greedily, supporting both enemy turns and player Auto-Battle (and Roguelike pure-auto mode). `isUnitAIControlled` also hands player units tagged `engine.forceAI` to the AI.
- **MOD battle extension points**: `battle.calcSkillDamage` (both `damage` and `drainMp` branches; estimates run on copies; results and `extraPopups` can style the number with `popupColor` / `popupScale`, `color` / `scale`, 0.5–2.5), `battle.calcSkillSupport` (support martial arts), `battle.calcItemDamage` (hidden weapons), `battle.getPartySelectConfig` / `battle.onPartySelected` (deployment screen + `extraUnits` passed to `createBattleState`; config `leaderOptional` / `minSelected` / `keepSelectionOrder` / `reorderParty`, tests `battlePartySelect.test.ts`), `spawnBattleUnitInState` / `setBattleUnitTeam` (behind `sdk.battle.spawnUnit` / `setUnitTeam`), action gating via `ui.getBattleHudExtra` `hiddenActions`/`disabledActions` (`getBlockedBattleActions`, checked in every `execute*` entry), battle speed 0.5–8 (`clampBattleSpeed`, `battleSpeedFactor`, `nextBattleSpeed`; HUD presets `rules.battleSpeedSteps` → `sdk.battle.setSpeedSteps` override). AI scoring (`estimateSkillDamage`) copies only caster + target for `battle.calcSkillDamage` estimates unless a sandbox `state` is passed, and caches the item map. Tests: `battleExtensionPoints.test.ts`.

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

---

## 6. RPG / Save / Bag / Shop Extension Points

Generic hooks (types in `src/sdk/hooks.ts`, tests in `src/core/__tests__/rpgSaveBagExtensions.test.ts`):
- **Learning skills**: `learnMagicOnRole()` (`roleLogic.ts`) is the only learn path (manuals, story `learnMagic2` / `setOneMagic`) and runs `rpg.onLearnMagic` (`source`, classic `code` 0/-1/-2/-3/-4). Caps: `rules.maxSkillLevel`, `rules.maxSkillCount`.
- **Attribute ranges**: default `limitRoleAttrs` clamps to `rules.attrMins` / `rules.attrCaps` and skill level to `maxSkillLevel`; only `pinde` may go negative.
- **Save / load veto**: `gameStore.checkCanSave` / `checkCanLoad` → `game.canSave` (incl. autosave, `isAuto`) / `game.canLoad`; default applies `jyx2Meta.saveWorldMapOnly`. `SaveSheet` disables the slot and shows the reason.
- **Debug console**: `gameStore.runDebugCommand` runs MOD commands first (`sdk.console.register`, then `console.onCommand`), then engine built-ins after JYX2 `Jyx2Console`: `tp|scene|map`, `event`, `battle`, `item`, `silver`, `attr` (+ `set_attack`), `levelup`, `exp`, `learn`, `heal`, `win`, `whosyourdad`, `quickbattle [0|1]` (battles are won without being fought), `zuoyouhubo [0|1]`, `transportwei` (韦小宝, once talked to, moves to another inn), `openall`, `help` (`debugConsoleHelp()`; `help` also lists MOD commands). Anything else is tried as a classic story instruction, `AddItem(10,1)` or `Join 36` (`src/core/runtime/storyConsole.ts`: literals only, any case, `jyx2_` prefix optional, runs the `StoryContext` method). `gameStore.checkCanOpenConsole(source)` → `console.canOpen` (`false` or `{ allow: false, reason }`) gates the backtick hotkey and the system-menu button.
- **Party leave**: `gameStore.getLeavePartyGate` → `rpg.canLeaveParty` (`hidden`, `reason`, `runApi` replaces the engine flow).
- **Bag**: `ItemDef.usableFromBag` / `useScript` → `gameStore.useItemFromBag` → `rpg.onUseItemNoTarget`; `ui.getBagTabs` / `ui.filterBagItem`; `sdk.ui.openBag` sets `gameStore.bagRequest`; `ui.getBagTabs` may return `tabLabels` (rename top-level tabs, e.g. `{ quest: '收集品' }`) and `selectItemId` (pre-selection when the player has picked nothing).
- **World-map boat**: `sdk.state.getWorldBoat()` / `setWorldBoat(patch | null)` read / merge `runtime.worldBoat` (saved; `null` = scene default spawn); applied when the world map next loads.
- **Story from non-story code**: `sdk.ui.runEvent(eventId, { useItemId? })` runs a trigger ref (`lua:<id>`, `events/<key>`, trigger id) with a full story context. Inside a custom API call (e.g. `rpg.canLeaveParty` → `runApi`) it runs within the API's event lock; it returns `false` without starting anything while a story event is running.
- **Shops**: `ctx.openShop(id)` / `sdk.ui.openShop(id)` → `gameStore.openShopById`; ids missing from `mod.shops` are stocked by `ui.getShopConfig` (ctx `shopId`).
- **Teleport**: `game.onBeforeTeleport` ctx `source` (`portal` / `story` / `mod` / `debug`; `isDebug` kept); `sdk.state.teleport(id, { spawn, pos, source })`. A teleport that keeps the current scene sets store `playerWarp` (`{ seq, pos }`) and `GamePlayView` moves the player in place (the view only re-reads `playerPos` on a scene change).
- **Party order**: `sdk.state.setPartyOrder(ids)` / party-select `reorderParty` (`core/rpg/partyOrder.ts`). The protagonist may stand anywhere; world-map model, HUD leader, protagonist name in dialogue, ethics/repute/sex checks use `getPartyLeader(party, protagonistId)`.
- **Clipboard**: `sdk.ui.copyText` (`src/platform/clipboard.ts`).
- **Network**: `sdk.net.request` / `sdk.net.allowed` (`src/core/runtime/modNet.ts`): fetch limited to the manifest `network.allow` prefixes, no credentials, only `content-type` / `accept` headers, never throws (`status: 0` + `error`). Adapter `netFetch` lets tests inject a fake. Tests: `modNet.test.ts`.
- **HUD extras**: `ui.getMainHudExtra` `lines` / `partyCards` / `leaderNameColor` / `refreshMs` (`GamePlayView.tsx`, `.world-party`), `ui.getRolePanelExtra` `title` / `nameColor` / `tags` (`Inventory.tsx`), `ui.getBattleHudExtra` `title` / `unitNameColors` / `unitLines` (`BattleHUD.tsx`).
- **Role sheet extras** (`RoleSheetExtra`, shared by the party sheet and the battle inspect panel; `ui/game/RoleSheet.tsx`, pure helpers in `roleSheetLogic.ts`, test `roleSheet.test.ts`): `attrs` (`[{ label, value?, suffix?, color?, hint?, wide? }]`, replaces the built-in attribute grid) / `attrsTitle` / `attrColumns`, `skillViews` (`[{ id, label, cells: { [skillId]: richText } }]`, a switchable column after the skill level), `tabs` gain `disabled` / `reason`, actions gain `hint`. `ui.getBattleInspectExtra` (`{ battle, unit }` → `BattleInspectExtraData` = `RoleSheetExtra` + `showSkills` / `lines` / `actions` with `[unitId]`) fills the inspect panel (compact 切换信息 button cycles enabled pages). `sdk.battle.inspectUnit(unitId | null)` → adapter `inspectBattleUnit` → store `battleInspectRequest` (seq) → `useTactics` opens / closes the panel.
- **MOD asset context**: every play entry point (hub launch, URL route, detail-panel "continue save") builds the binding with `buildStoreItemBinding` and calls `setActiveModAssetContext`; otherwise MOD `assets/...` resolve to nothing. GLBs whose URL resolves to `blob:`/`data:` get their relative texture/buffer URIs resolved as MOD asset paths (`parseGlbWithModRelativeUris` in `AssetCache.ts`, tests `glbExternalUris.test.ts`).

---

## 7. UI / Media Extension Points (video, realtime panels, title, settings, hotkeys)

Generic hooks and SDK (types in `src/sdk/hooks.ts`, `src/sdk/index.ts`, `src/core/extensions/coreHookTypes.ts`; pure helpers in `src/core/extensions/modUiInput.ts`, `src/core/runtime/panelResultBroker.ts`; tests in `src/core/__tests__/modUiExtensions.test.ts`):
- **Video**: `ctx.playVideo(path, opts)` / `sdk.media.playVideo(path, opts)` → `Promise<'ended' | 'skipped' | 'error'>`. MOD files live in `assets/video/*.mp4|webm` (asset format `mp4` / `webm`, category `video`; served by `localWorkspace.ts`, `scripts/localWorkspaceServer.ts`, Tauri `jyx3mod://`). `src/store/mediaStore.ts` + `ui/game/VideoOverlay.tsx` (mounted in `GamePlayView` and `TitleScreen`; with no overlay mounted a video fails fast with `'error'`). Esc / Space / Enter / click skip (`skippable: false` disables), BGM pauses via `audioEngine.pauseBgmForMedia()` (`muteBgm: false` keeps it), muted when `?mute=1` / `navigator.webdriver` (`isForcedAudioMute`). Session resets end videos with `'skipped'`.
- **Awaitable panels**: `sdk.ui.openPanel(id, params)` and `ctx.openPanel(id, params)` return a promise settled with `sdk.ui.closePanel(id, result)` (`undefined` when the player dismisses it, another panel replaces it or the session resets; `gameStore` subscribes to `activeCustomPanel`).
- **Realtime / declarative panels** (`CustomPanelSpec`): `tickMs` + `onTickApi` (`[panelId, elapsedMs]`, min 50 ms, no overlap, panel redrawn after each tick), `keyBindings` (`{ key, actionApi, on?: 'down' | 'up', actionArgs? }`, default args `[panelId, key, phase]`), `closeOnEsc` (default = `closable`), `background { image, fit, opacity }`, existing `onCloseApi`. Widgets `grid { rows, cols, cells, cellApi }` (click → `[panelId, row, col]`) and `layer { items: { x, y, w, h (%), image?, text?, actionApi? } }`; `progress.animateMs`; hold buttons `CustomPanelAction.holdApi` (`[id, 'down' | 'up']`). Ticks, keys and hold buttons call the API directly (not through the story wrapper).
- **Key interception**: `ui/game/controls/keyIntercept.ts` lets overlays see keys before navigation (`controls/runtime.ts`); never while typing in a text field. Order: newest interceptor first (video > panel > MOD hotkeys).
- **Title / new game**: `ui.getTitleButtons` (`{ id, label, actionApi?, newGameParams? }`), `sdk.game.startNewGame({ params })` (title screen only, via `store/titleFlowStore.ts`), `game.beforeNewGame` (`allow`, `reason`, `confirmText`, replacement `params`), `params` in `rpg.onRollProtagonist` / `game.onNewGame` (`gameStore.startNewGame(role, fromEditor, scene, { params })`), `ui.getRollPanelExtra` (`title`, `attrOrder`, `attrLabels`, `attrMax`, `extraLines`, `hideReroll`).
- **Scene weather**: `sdk.game.setSceneWeather({ particleMode, particleDensity, fogDensity, windStrength, exposure, saturation, tint } | null)` → adapter → `gameStore.sceneWeather` (`{ modId, weather }`, not saved; MODs re-apply in `game.onLoad`) → `GamePlayView` → `WuxiaEngine.setSceneWeather`, merged in `atmosphereFor()` for exploration scenes only (battle stage / editor skip it; `AtmosphereParticles` shelter keeps indoors dry). Fields are sanitized by `sanitizeSceneWeather` in `tsModRuntime.ts`; particle modes include `rain` / `hail`.
- **1.x save transfer**: `src/core/save/v1Save.ts` parses Easy Save 3 files (`archive_<n>.dat`, `archive_summary_<n>.dat`, the MOD's own `.dat`) and converts archives to `GameSaveData`; `src/platform/v1Saves.ts` scans `LocalLow/jynew` (Tauri `list_v1_saves` / `read_v1_save`, read-only); `ui/game/V1ImportSheet.tsx` asks once per MOD on the title screen and stays reachable from the load sheet (with a file picker on web). `gameStore.importV1Saves` only fills free slots. MODs declare `jyx2Meta.v1SaveIds` and finish their own data in `game.onImportV1` (`{ saves: [{ save, v1 }], files }`).
- **MOD settings**: `ui.getSettingsExtra` (`toggle` / `select` entries) adds a "MOD settings" tab to `GameSettings`; values live in MOD storage under `settings.<id>` (`sdk.game.getSetting` / `setSetting`, `TsModRuntime.applySettingChange`) and fire `game.onSettingChange`.
- **Battle VFX switch**: `sdk.battle.setVfxEnabled(bool)` → `engine/battle/battleVfxSwitch.ts` (per MOD, session-only) → `BattleVfxRequest.effects = false` skips skill / hit-cell VFX in `BattleStageRenderer.playSkillVfx`; attack animation, hit reactions and popups stay.
- **Hotkeys**: `sdk.ui.registerHotkey({ id, key, context: 'world' | 'battle' | 'rolePanel' | 'bag' | 'any', actionApi, actionArgs?, label? })` (stored on `TsModRuntime.getHotkeys()`), dispatched by `ui/game/useModHotkeys.ts` (skipped while an event runs). Players rebind them in Settings → MOD settings (`jyx3.modHotkeys.v1.<modId>` in localStorage). Gamepad mapping is not provided.
