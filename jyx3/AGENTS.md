# JYX3 AI Agent Developer Guide (`jyx3/AGENTS.md`)

> **Level 1 Workspace Guide** — Parent entry point: [`../AGENTS.md`](../AGENTS.md).  
> `jyx3/` is the **sole active workspace** of `jynew`. `../jyx2/` is archived & strictly read-only.

## 1. Architecture Layers & Import Boundaries

| Layer | Directory | Imports Allowed | Purpose |
| :--- | :--- | :--- | :--- |
| **Pure Core Domain & SDK** | `src/core/`, `src/sdk/` | TypeScript stdlib + `zod` + `sucrase` (in `core/runtime/` only) | Headless schemas (`schema/`), Classic Wuxia gameplay preset (`presets/classicWuxia/`), TypeScript MOD runtime (`runtime/tsModRuntime.ts` + `tsScriptValidator.ts` + `triggerResolver.ts`), typed SDK (`src/sdk/` + auto-generated `generatedSdkDts.ts`), EventGraph (`events/eventRunner.ts`), MOD validator/project format/AI patch/doc gen (`mod/`), save isolation (`save/`), URL routes (`navigation/`), store filters (`store/`), editor pure logic (`editor/`), VFX types (`vfx/`). **NEVER import `react`, `three`, or DOM globals here.** |
| **Runtime Assets & Audio** | `src/assets/` | Browser DOM/SVG/WebAudio, `src/core`, `src/platform` | Per-MOD MP3/SFX + pentatonic WebAudio engine (`audioEngine.ts`), asset URL resolver (`assetResolver.ts`), SVG procedural portraits/icons (`portraitGenerator.ts`), JYX2 asset helpers (`jyx2Assets.ts`, `builtinCatalog.ts`). |
| **Built-In Template** | `src/data/` | `src/core/schema` | Minimal starter MOD factory (`blankMod.ts`). Built-in playable MOD JSONs (`sample.json`, `roguelike.json`, `jyx2.json`, `autochess.json`) are generated into git-ignored `public/mods/`. |
| **Three.js 3D Engine** | `src/engine/` | `three`, `src/core`, `src/assets` | Facade `WuxiaEngine.ts` (aliased as `SceneRenderer.ts`) orchestrating `core/` (`EngineCore`, `AssetCache`, `PostProcessingPipeline`), `pipeline/` (`NativeSceneComposer`, `NativeMaterialSystem`, `NativeTerrainSystem`, `NativeWaterSystem`, `EnvironmentRig`, `WuxiaPrefabs`), `character/` (`CharacterController`, `CharacterAnimator`, `NavMeshPathfinder`, `WeaponMountManager`), `battle/` (`BattleStageRenderer`, `Jyx2VfxPlayer`, `MartialArtsVfxEngine`), `camera/` (`CameraRig`), `editor/` (`SceneEditorController`, `AssetThumbnailRenderer`). |
| **Platform & Routing** | `src/platform/` | `@tauri-apps/api` (guarded), `src/core`, `src/store` | `storage.ts` (Tauri IPC / IndexedDB / `localStorage`), `localWorkspace.ts` (Tauri / Vite `/__jyx3_fs__` / File System Access / IDB local MOD projects), `urlRouter.ts` (hash route ↔ Zustand sync + `sessionStorage` live-play recovery). |
| **State Stores** | `src/store/` | `zustand`, `src/core`, `src/assets`, `src/platform`, engine types/cache | `gameStore.ts` (runtime RPG/battle/event/cutscene state), `editorStore.ts` (10-tab WYSIWYG editing + Undo/Redo + brushes), `modStore.ts` (Store Hub sources & local workspaces), `dockLayoutStore.ts` (dockable IDE split/tab tree). |
| **React UI Layer** | `src/ui/` | React 19, Tailwind v4, Lucide, Monaco, Stores, Engine | `ui/store/` (MOD Store Hub & source/project modals), `ui/game/` (TitleScreen, GamePlayView, BattleHUD, GameModals), `ui/editor/` (DockWorkspace, EditorShell, 3D/Battlefield/Script/Asset/Data panels), `ui/common/`. |
| **Rust Native Shell** | `src-tauri/` | Rust + Tauri v2 | Cross-platform PC (Win/macOS/Linux) & mobile (Android/iOS) shell exposing 18 local storage & MOD workspace IPC commands. |
| **CLI & Asset Scripts** | `scripts/` | Node.js, `tsx`, `src/core`, `sharp`, `meshoptimizer`, `ffmpeg-static` | Offline read-only extraction from `../jyx2` (`export:jyx2-3d`, `export:vfx`, `export:weapons`, `import:jyx2`), prefab/catalog generators, `mod:project` CLI, schema export, MOD validation, Vite dev workspace middleware, and Plan-A Web compression. |

---

## 2. Mandatory Verification Commands

Run all commands from `d:\jynew\jyx3`:

```bash
pnpm run typecheck      # tsc --noEmit (must pass with 0 errors)
pnpm test               # vitest run (35 headless suites across src/core & src/engine)
pnpm run validate:mod   # validates public/mods/sample.json or a target .jyx3mod.json / project dir
pnpm run generate:sdk-dts # regenerates src/sdk/generatedSdkDts.ts whenever src/sdk/ changes
pnpm run export:schema  # regenerates schemas/mod.schema.json whenever modSchema.ts changes
pnpm run build          # vite build production bundle (+ catalog generation & asset pruning)
```

---

## 3. Progressive Layer 2 Docs (Read Only What Your Task Needs)

| Domain | Document |
| :--- | :--- |
| Full architecture, directory tree, routing & store data flow | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Core RPG, battle engine, EventGraph, Lua 5.4 VM, save isolation, routes | [`docs/CORE_AND_EVENTS.md`](docs/CORE_AND_EVENTS.md) |
| Modular Three.js 3D engine, shaders, terrain, weapons, VFX, editor gizmos | [`docs/ENGINE_3D.md`](docs/ENGINE_3D.md) |
| MOD Store Hub, Dockable IDE editor, local MOD workspaces, AI MOD authoring | [`docs/EDITOR_AND_MOD_WORKFLOW.md`](docs/EDITOR_AND_MOD_WORKFLOW.md) |
| `.jyx3mod.json` & multi-file project Zod schema reference | [`docs/MOD_SCHEMA.md`](docs/MOD_SCHEMA.md) |
| Beginner-facing MOD creator handbook (Chinese, shipped in-app and in the PC package) | [`handbook/mod-developer-handbook.zh-CN.md`](handbook/mod-developer-handbook.zh-CN.md) |
| Engine-level MOD permission (`jyx3.engine`, overrides, consent, platform policy, native path guard) | [`docs/ENGINE_MOD_PERMISSION_DESIGN.md`](docs/ENGINE_MOD_PERMISSION_DESIGN.md) |
| Read-only `jyx2/` offline extraction, `public/` layout, audio banks & Web compression | [`docs/ASSET_PIPELINE.md`](docs/ASSET_PIPELINE.md) |
| i18n glossary: brand names, game terms & banned wording for all locales | [`docs/I18N_GLOSSARY.md`](docs/I18N_GLOSSARY.md) |
| Vitest suite inventory, muted headless browser rules & critical invariants | [`docs/TESTING_AND_INVARIANTS.md`](docs/TESTING_AND_INVARIANTS.md) |
| Web / Tauri v2 (PC, Android, iOS) packaging & Rust IPC bridge | [`docs/CROSS_PLATFORM.md`](docs/CROSS_PLATFORM.md) |
| Archived `jyx2/` Unity 1:1 read-only reference map | [`../docs/JYX2_ARCHIVE.md`](../docs/JYX2_ARCHIVE.md) |

---

## 4. Common AI Agent Extension Recipes

### Add a New EventGraph Node Type
1. Add the enum literal to `EventNodeTypeSchema` in `src/core/schema/modSchema.ts` and regenerate `schemas/mod.schema.json` via `pnpm run export:schema`.
2. Handle execution in `runEventGraph()` in `src/core/events/eventRunner.ts` (extend `EventRuntimeBridge` if needed).
3. Implement the runtime bridge handler in `src/store/gameStore.ts`.
4. Update visual/data authoring UI in `src/ui/editor/LuaScriptEditor.tsx` and document the node in `src/core/mod/modAgentsDocs.ts`.
5. Add unit tests in `src/core/__tests__/eventRunner.test.ts`.

### Add a New Story Context API Method
1. Add the host callback signature to `StoryBridgeHost` (`src/sdk/types.ts`) and expose the method on `StoryContext` / `createStoryContext` (`src/sdk/story.ts`).
2. Sync the ambient declaration in `scripts/generate-sdk-dts.ts` and run `pnpm run generate:sdk-dts`.
3. Implement the host callback in `src/store/gameStore.ts` (`_createLuaBridgeHost`).
4. Add coverage in `src/core/__tests__/modExtensions.test.ts`.

### Add a New Procedural 3D Prop Kind
1. Add the enum literal to `PropKindSchema` in `src/core/schema/modSchema.ts` and run `pnpm run export:schema`.
2. Implement the procedural mesh builder in `createPropMesh()` inside `src/engine/pipeline/WuxiaPrefabs.ts`.
3. Register its label/metadata in `src/ui/editor/SceneEditorPanel.tsx` / `src/ui/editor/ModelAssetLibrary.tsx`.

### Author, Validate, or Patch a Local MOD Project Programmatically
1. Initialize or unpack a directory workspace under `local-mods/`:
   `pnpm run mod:project init local-mods/my-mod "我的武侠MOD"` or `pnpm run mod:project unpack public/mods/sample.json local-mods/my-mod`
2. Inspect generated `local-mods/my-mod/AGENTS.md` and `ai/ai-context.json`, or run `pnpm run mod:project context local-mods/my-mod`.
3. Apply validated incremental changes via `pnpm run mod:project apply-patch local-mods/my-mod patch.json` or direct JSON/Lua edits, then run `pnpm run validate:mod local-mods/my-mod`.

---

## 5. Non-Negotiable Invariants (Summary)

- **Multilingual by default**: Every new feature's user-facing text goes through `t()` / `tr()` with entries in all 4 target locale catalogs (`en`, `ja`, `ko`, `zh-TW`), identical keys and placeholders, terminology from [`docs/I18N_GLOSSARY.md`](docs/I18N_GLOSSARY.md); enforced by `src/core/__tests__/i18n.test.ts`.
- **No JYX2 remake in the Steam package**: `pnpm run build:local` (Steam AppID 2098790 / depot 2098791) ships `sample`, `roguelike` and `autochess` by default, never `jyx2` (金庸群侠传复刻版); `scripts/build-local-steam.ts` refuses it.
- **Zero `jyx2/` writes & zero runtime coupling**: Never modify `../jyx2/` and never import `../jyx2` inside `src/`.
- **No Obscura & audio muted during automated browser tests**: Never use `obscura` CLI/MCP in this project; use Chromium/Edge (Playwright/Puppeteer) or the built-in browser, and always pass `--mute-audio` and `?mute=1` (keep `navigator.webdriver` auto-muting in `src/assets/audioEngine.ts`).
- **React 19 StrictMode**: Keep `WuxiaEngine.dispose()` complete (cancel RAF, remove listeners, dispose renderer/post/controls/scene, remove canvas DOM node).
- **Three.js 0.174 `TransformControls`**: Always add `transformControls.getHelper()` to the scene, never `transformControls` directly.
- **Tauri Runtime Guards**: Never call `@tauri-apps/api` without checking `isTauriRuntime()` so pure browser mode always works.
- **Per-MOD Isolation**: Keep saves scoped via `makeScopedSaveStorageKey(modId, slotId)` (`src/core/save/saveIsolation.ts`) and BGM banks scoped via `resolveModMusicPrefix(mod)` (`src/assets/audioEngine.ts`).
- **Open-Source Attribution Mandatory**: Any third-party open-source package added to `package.json` or `src-tauri/Cargo.toml` MUST be listed in `src/core/meta/openSourceCredits.ts` (shown in `EditorAboutModal.tsx` & `TitleScreen.tsx` About dialogs) AND credited in both `../README.md` and `README.md` (`## 第三方开源组件与致谢`), enforced by `src/core/__tests__/openSourceCredits.test.ts`.

For the full list of invariants and common pitfalls, see [`docs/TESTING_AND_INVARIANTS.md`](docs/TESTING_AND_INVARIANTS.md).
