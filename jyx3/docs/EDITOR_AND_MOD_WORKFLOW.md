# JYX3 MOD Store, WYSIWYG Editor & Local Workspace (`jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md`)

> **Level 2 Topic Guide** — Load when working on the MOD Store Hub, Dockable MOD Studio IDE, local disk/browser MOD workspaces, AI MOD authoring/patching, or URL routing (`src/ui/`, `src/store/`, `src/platform/`, `scripts/localWorkspaceServer.ts`, `scripts/mod-project.ts`).

## 1. End-to-End User & Creator Flow

1. **MOD Store Hub (`src/ui/store/ModStoreHub.tsx` + `src/store/modStore.ts`)**:
   - Default landing route (`/`). Aggregates three source kinds:
     1. **Builtin Source (`jyx3-builtin`)**: Served from `/mods/catalog.json` (generated live by Vite dev middleware or written into `dist/mods/catalog.json` at build time).
     2. **Remote HTTP(S) Sources**: User-subscribed `catalog.json` or standalone `.jyx3mod.json` URLs (`SourceManagerModal.tsx`).
     3. **Local Custom Workspaces (`jyx3-local-custom`)**: Writable directory projects in `jyx3/local-mods/`, arbitrary local directories (Tauri or Vite dev), Browser File System Access handles, or IndexedDB packages.
   - **Clone-Only Online Policy**: Builtin and remote online MODs are read-only in the store. Clicking Edit clones them into a writable local workspace (recording `clonedFrom` provenance in `.jyx3-project.json` and `AGENTS.md`).
   - **Steam Workshop is its own page, not a hub source (PC Tauri only)**: `#/workshop` (AppMode `workshop`) renders `src/ui/store/SteamWorkshopPage.tsx` with `src/store/workshopStore.ts`. Tabs: recommended (hero plus shelves: popular this week, newest, top rated, friends' favorites), browse (Steam sort / trend window / tags / search, numbered pages from `totalResults`), my subscriptions, and my Workshop (favorited / published / voted, SDK only). Queries go through `steam_workshop_query`, which uses the native ISteamUGC query when the Steam client is running and falls back to the Steam Web API otherwise. By default only items tagged `群侠传2.0` (added by every publish) are listed; untagged items are labelled "likely legacy v1" and need a second click to subscribe.
   - **"全部" (All) only shows ready Workshop MODs**: `modStore.syncSteamWorkshopSource()` syncs the local library only (subscribed / installed items, never browse results). `collectEnabledStoreMods` drops any Workshop entry for which `isWorkshopEntryInLibrary()` is false: it must be subscribed, fully downloaded, not updating, and a playable 2.0 project. Downloads in progress and legacy JYX2 items stay on the Workshop page only. A watcher in `modStore` polls `steam_workshop_item_states` every 2 s while items download, then re-syncs and toasts when one joins "全部".
2. **Global Asset Center (`src/ui/editor/GlobalAssetCenterView.tsx`)**:
   - Accessible at `#/assets` (and embedded per-MOD as `ModAssetsOverviewPanel.tsx`). Lets creators browse, filter, preview thumbnails (`AssetThumbnailRenderer.ts`), inspect details (`AssetDetailModal.tsx`), and organize built-in & custom 3D scenes, sub-node prefabs, characters, VFX, audio, portraits, icons, and UI assets into collections.
3. **Dockable WYSIWYG MOD Studio (`src/ui/editor/EditorShell.tsx` + `DockWorkspace.tsx`)**:
   - Accessible at `#/editor/<modId>?tab=<tab>`.
   - **10 Editor Tabs** (`EditorTab` in `src/store/editorStore.ts`):
     - `scene` (`SceneEditorPanel.tsx`): 3D scene viewport with TransformControls gizmo, marquee multi-select, placement tool (props, sub-node prefabs, NPCs, chests, portals, triggers, spawn), `sceneNodeOverrides` editing, walkable area brush, and terrain height/splat sculpting brush.
     - `battlefield` (`BattlefieldEditorPanel.tsx`): Tactical battle grid editor (`walkable` / `blocked` / `player_spawn` / `enemy_spawn`) for both scene grids and dedicated battle arenas.
     - `assets` (`ModAssetsOverviewPanel.tsx` + `ModelAssetLibrary.tsx`): Per-MOD asset inventory, usage audit (`assetUsage.ts`), uploads into `assets/`, and collections.
     - `events` (`ScriptWorkspace` / Monaco TypeScript editor): Unified EventGraph + Monaco-powered TypeScript script workspace (`scripts/**/*.ts`) with `.jyx3/jyx3.d.ts` IntelliSense, live diagnostics, and dry-run validation.
     - `characters` / `skills` / `items` / `battles` / `shops` (`DataEditorsPanel.tsx`): Full typed editors with live previews (`AssetPreviewWidgets.tsx`) and 3D VFX selection.
     - `meta`: Project metadata, starting party/items/silver, `jyx2Meta` asset banks, validation diagnostics, `.jyx3mod.json` import/export.
   - **Dockable Layout (`dockLayoutStore.ts` + `src/core/editor/dockLayout.ts`)**: Drag-and-drop split/tab layout with maximize/restore and layout reset.
   - **Full-Module Undo/Redo**: `editorStore.ts` maintains history/future snapshots across every tab (`undoRedoAllModules.test.ts`).
   - **Live Play-in-Editor Round-Trip**: One-click **▶ 实时试玩** transitions into `#/play/<modId>?test=1` with live `ModPackage` and returns cleanly to the editor without losing draft state.

---

## 2. Local MOD Workspace Backends (`src/platform/localWorkspace.ts`)

JYX3 supports seamless local directory editing across all environments:

| Runtime | Backend | How Files & Binary `assets/` Are Accessed |
| :--- | :--- | :--- |
| **Tauri v2 Native App** | `disk-path` (Rust IPC) | `src-tauri/src/lib.rs` commands (`get_default_projects_dir`, `read_mod_project_dir`, `write_mod_project_dir`, `delete_mod_project_dir`, `read/write/list/delete_mod_project_asset`). |
| **Web Dev (`pnpm dev`)** | `disk-path` (Vite Middleware) | `scripts/localWorkspaceServer.ts` mounted at `/__jyx3_fs__` in `vite.config.ts`; defaults to `jyx3/local-mods/` (git-ignored) with strict path-traversal guards (`isSafeRelativePath`, `resolveInsideRoot`). |
| **Static Web (Chromium/Edge)** | `fs-handle` | Browser File System Access API (`showDirectoryPicker`), persisted handles in IndexedDB (`jyx3_workspace_db_v1`). |
| **Static Web (Fallback)** | `browser-idb` | IndexedDB stores (`custom_mods`, `project_meta`, `mod_assets`) in `src/platform/storage.ts`. |

---

## 3. Multi-File AI-Friendly MOD Directory Layout

Managed by `src/core/mod/modProjectFormat.ts` and `src/core/mod/modAgentsDocs.ts`:

```text
local-mods/<mod-slug>/
├── .jyx3-project.json          # Project marker (formatVersion, modId, modName, updatedAt, clonedFrom)
├── .jyx3/
│   └── jyx3.d.ts               # Auto-generated `declare module 'jyx3'` + customTables augmentation
├── tsconfig.json               # Strict TypeScript configuration for VS Code / Monaco
├── AGENTS.md                   # Auto-generated standalone AI authoring guide for THIS MOD
├── mod.manifest.json           # meta, jyx2Meta, start config, sceneOrder, eventOrder, entryScript, scriptKeyMap, assets
├── ai/
│   └── ai-context.json         # Compact entity/scene/enum snapshot for AI agents
├── data/
│   ├── characters.json
│   ├── skills.json
│   ├── items.json
│   ├── battles.json
│   ├── shops.json
│   └── custom-tables.json      # Optional CustomTableDef[] with unique string row IDs
├── scenes/
│   └── <sceneId>.scene.json    # One file per scene (auto-discovered on reload)
├── events/
│   └── <eventId>.event.json    # One file per EventGraph (auto-discovered on reload)
├── scripts/
│   ├── index.ts                # Entry point (`export default defineMod((sdk) => { ... })`)
│   ├── rules/*.ts              # Core RPG / battle / bridge hooks
│   ├── ui/*.ts                 # Declarative custom panels & HUD/Role/Title hooks
│   ├── shared/*.ts             # Shared state, custom-table helpers, runtime helpers
│   └── events/*.ts             # Async story event scripts (`export async function run(ctx)`)
└── assets/                     # Custom binary assets (models/, portraits/, icons/, audio/, vfx/, ui/)
```

- **Managed Prune Prefixes**: `scenes/`, `events/`, and `scripts/` are pruned cleanly on full save (`MANAGED_PRUNE_PREFIXES`) so deleted items do not leave stale files, while custom files under `assets/` are preserved.
- **Safe Deletion**: Deleting a local project requires explicit name confirmation (`DeleteLocalConfirmModal.tsx`, tested by `localDeleteConfirmation.test.ts`), and Rust `delete_mod_project_dir` refuses to delete any directory missing `.jyx3-project.json` or `mod.manifest.json`.

---

## 4. Export & Share, and the Creator Handbook

- **Export & Share dialog** (`src/ui/editor/ShareModDialog.tsx`), opened by `dispatchEditorCommand({ type: 'project.openShareDialog' })` from File menu, Project Settings sidebar and Diagnostics card. It blocks export while validation has errors (backup override), embeds every referenced `assets/...` file (`collectModAssetPaths` + `.gltf` sidecars) into `bundledAssets` via `downloadPortableMod()`, lists missing files, and explains how the receiver imports the file. The title screen's export uses the same builder.
- **Import side**: `gameStore.saveCustomMod` and `LocalProjectModal` call `unpackBundledModAssets()` (IDB staging, then `migrateStagedAssetsToBinding` for new disk/folder projects). Remote catalog packages are not unpacked: online sources should host `assets/` next to the package (`assetBaseUrl`).
- **Creator handbook**: `handbook/mod-developer-handbook.zh-CN.md` (beginner-facing, Chinese). Shown in-app by `src/ui/common/HandbookModal.tsx` (lazy `?raw` import, `MiniMarkdown` renderer, Help menu → MOD 开发者手册, the store home footer button `store-footer-handbook` (next to the `store-footer-changelog` button, which lists `src/core/meta/changelog.ts` release notes), `project.openHandbook` command with optional heading anchor) and copied as `MOD开发者手册.md` into the PC local package by `scripts/build-local-steam.ts`. Keep its menu / button names in sync when renaming editor UI.

## 4.1 In-Editor AI Assistant (API Key Chat Mode)

XiaStart STUDIO has a right-side chat drawer where the creator brings their own LLM API key and asks for changes in plain language.

- **Entry points**: toolbar button `toolbar-ai-assistant-btn`, Help menu → `AI 助手（API Key 对话）`, or `dispatchEditorCommand({ type: 'ai.toggleAssistant' })`. Rendered by `src/ui/editor/ai/AiAssistantPanel.tsx` next to `<main>` in `EditorShell.tsx`, so it stays open across every editor tab.
- **Providers** (`src/core/ai/aiChatProvider.ts`, pure, `fetch` injected): `openai` = Chat Completions with function tools (OpenAI, DeepSeek, DashScope compatible mode, OpenRouter, Ollama / LM Studio via a custom Base URL); `anthropic` = Messages API with tools and the `anthropic-dangerous-direct-browser-access` header. Presets live in `AI_PROVIDER_PRESETS`; `listAiModels()` backs the "fetch model list" button.
- **Agent loop** (`src/core/ai/aiEditorAgent.ts`): `runAiEditorTurn()` loops model ↔ tools (max 16 steps per user message). Tools: `get_mod_overview` (`buildAiContextSnapshot`), `get_entity`, `search_mod`, `get_schema` (`z.toJSONSchema` of the Zod schemas), `read_docs`, `validate_mod`, `apply_mod_patch`.
- **Documentation context** (`src/core/ai/aiEditorDocs.ts`): the system prompt is split into a stable `systemPrefix` (instructions + sections 3–5 of the project's own `AGENTS.md` from `generateProjectAgentsMarkdown`: scene rules, TypeScript SDK scripting, EventGraph reference, plus a file-layout → patch-op mapping) and a per-step part (open MOD, editor selection). Anthropic gets `cache_control` on the prefix; OpenAI caches identical prefixes automatically. `read_docs` serves the rest on demand: other `AGENTS.md` sections (`mod_guide`), `JYX3_SDK_DTS` declarations by name (`sdk_types`), and the creator handbook (`handbook`, lazily `?raw`-imported by the store host). Keep `AI_PROMPT_GUIDE_SECTIONS` in sync if the `AGENTS.md` section numbering changes. Writes only go through `applyAiModPatch()`; a patch that fails Zod parsing or adds new `validateMod()` errors is rejected unchanged and the error goes back to the model.
- **Store** (`src/store/aiAssistantStore.ts`): conversation, abort, token usage; the host applies a patch with `editorStore.applyModReplacement(next, true, focus)` so each AI change is one undo step, and logs to the editor Console. Settings (provider, Base URL, model, key) persist in `localStorage` key `jyx3.aiAssistant.settings.v1`; with "remember key" off the key stays in memory only.
- **Tests**: `src/core/__tests__/aiEditorAgent.test.ts` (wire formats, tool execution, rejection of invalid patches, loop with mocked `fetch`). UI text lives in `locales/*/aiAssistant.ts`; the system prompt and tool descriptions sent to the model are English and not localized.

## 5. `mod:project` CLI & AI Patch Workflow (`scripts/mod-project.ts`)

Run from `d:\jynew\jyx3`:

```bash
pnpm run mod:project init local-mods/my-mod "我的武侠MOD"
pnpm run mod:project unpack public/mods/sample.json local-mods/sample-work
pnpm run mod:project pack local-mods/sample-work dist/sample.jyx3mod.json [--bundle-assets]
pnpm run mod:project context local-mods/sample-work
pnpm run mod:project validate local-mods/sample-work
pnpm run mod:project apply-patch local-mods/sample-work patch.json
```

`apply-patch` validates and applies typed operations defined in `src/core/mod/aiModPatch.ts` (`updateMeta`, `updateStartConfig`, `upsertScene`, `patchScene`, `deleteScene`, `upsertProp`, `deleteProp`, `upsertNpc`, etc.) and immediately runs `validateMod` before writing back to disk.

For AI-assisted migration of legacy V1.x (Unity/xLua) MODs (AssetBundles, `Configs/Lua/*.lua`, structured `ka*.lua`, and `hotfix.lua`) into JYX3 V2.0 pure TypeScript, follow the repo skill at `.agents/skills/jyx2-hotfix-migration/` (`SKILL.md`, `REFERENCE.md`, `EXAMPLES.md`, and **`PITFALLS.md`** — lessons from the full 《群侠传·诗酒芳华录》 port: rebuilding missing V1 `base_assets`, exporting the MOD's own scenes, Lua → TS async colouring, hotfix double-application, story context in custom APIs, mini-game panel layout). The generic converter is `scripts/convert-v1-workshop.ts` (`--src --scenes --scripts --assets --models --displays --media --out`); the migrated MOD lives in git-ignored `local-mods/` and is never committed and the creator-facing prompt templates in `handbook/mod-developer-handbook.zh-CN.md` (Section `0.3`).

### Workshop V1.x conversion: maintainer notes

Lessons from porting the Workshop MOD 小虾米闯江湖 with `scripts/convert-roguelike-workshop.ts` (creator-facing pitfalls are in handbook Section `0.6`):

- **The converter rebuilds its output folder.** It `rmSync`s the target and keeps only scripts whose first line is `// @mod-owned`. Mark every hand-ported script that way, back up `scripts/` before re-running, and never run it while an agent is writing into the MOD. On Windows the delete fails with `EPERM` if any shell's current directory is inside the folder.
- **Scene NPCs baked into an exported GLB are static and untextured.** The converter gives each such NPC its character model (`npc.gltfUrl`, `embeddedInScene: false`) and keeps `targetNodePaths`; the engine then hides the baked nodes and routes `sceneApi.setActive` on them to the model. Match models by material name, not by mesh/group name (北丑's group is `Baiwanjian`, its material `BeiChouMat`).
- **`--scenes` / `--vfx`** copy exported battle maps and the MOD VFX catalog into the MOD (`assets/scenes/`, `assets/vfx/vfx-catalog.json`); the battle maps are large (hundreds of MB, uncompressed).
- **Verify balance against the V1 Lua before "fixing" it.** Run the original formula (e.g. through wasmoon) on the same inputs; a one-shot on floor 1 can be faithful.
- **Hooks fire for AI estimates.** Anything that records stats in `battle.calcSkillDamage` / `afterSkillHit` / `calcSupportEffect` must skip `ctx.isEstimate`.
- **Play-testing while other sessions edit the same checkout:** the shared Vite dev server keeps reloading (and restarts on `modSchema.ts` / `modAgentsDocs.ts` changes). Start a separate dev server with file watching off (`createServer({ server: { hmr: false, watch: { ignored: ['**/*'] } } })` on another port); restart it to pick up code changes.
- **Separate commits for interleaved work:** stage only your hunks (`git diff` → keep yours → `git apply --cached`), and regenerate `src/sdk/generatedSdkDts.ts` and `schemas/mod.schema.json` from a checkout of just your staged change; never `git add` a shared file whole.
