# JYX3 System Architecture (`jyx3/docs/ARCHITECTURE.md`)

> **Level 1 Architecture Map** — Read after [`../AGENTS.md`](../AGENTS.md). For deep dives, follow the Layer 2 links at the bottom.

## 1. Workspace Directory Layout

```text
jyx3/
├── src/
│   ├── App.tsx                       # Root mode switcher + boot & hash route hydration
│   ├── core/                         # Pure TypeScript domain (ZERO React / Three.js / DOM)
│   │   ├── schema/                   #   modSchema.ts, saveSchema.ts (Zod single source of truth)
│   │   ├── rpg/                      #   roleLogic.ts (stats, equipment, cultivation, heal/detox)
│   │   ├── battle/                   #   battleEngine.ts (grid, BFS, 5 AoE shapes, AI), jyx2WeaponTypes.ts
│   │   ├── events/                   #   eventRunner.ts (EventGraph), luaEventRunner.ts (wasmoon), luaHighlight.ts
│   │   ├── mod/                      #   validateMod.ts, modProjectFormat.ts, aiModPatch.ts, modAgentsDocs.ts, assetUsage.ts, normalizeBattleScenes.ts
│   │   ├── save/                     #   saveIsolation.ts (<modId>__<slotId> scoped persistence)
│   │   ├── navigation/               #   appRoute.ts (pure hash/query route parser & serializer)
│   │   ├── store/                    #   builtinModsMeta.ts, modSourceSchema.ts, modStoreFilter.ts
│   │   ├── editor/                   #   dockLayout.ts, sceneAssetCatalog.ts, scriptWorkspace.ts, terrainBrush.ts
│   │   ├── vfx/                      #   jyx2VfxTypes.ts (VFX catalog & emitter schemas)
│   │   └── __tests__/                #   24 Vitest unit test suites + testModFixture.ts
│   ├── assets/                       # Audio engine (per-MOD OST + WebAudio), assetResolver, SVG portraits, builtinCatalog
│   ├── data/                         # blankMod.ts starter MOD factory
│   ├── engine/                       # Modular Three.js 0.174 engine
│   │   ├── WuxiaEngine.ts            #   Main orchestrator (re-exported as SceneRenderer.ts)
│   │   ├── core/                     #   EngineCore (DRS + 1080p cap), AssetCache (GLTF/Meshopt/FBX/OBJ/TGA), glbNodeIndex, PostProcessingPipeline, types
│   │   ├── pipeline/                 #   NativeSceneComposer, NativeMaterialSystem, NativeTerrainSystem, NativeWaterSystem, EnvironmentRig, WuxiaPrefabs
│   │   ├── character/                #   CharacterController, CharacterAnimator, NavMeshPathfinder, WeaponMountManager
│   │   ├── battle/                   #   BattleStageRenderer, Jyx2VfxPlayer, MartialArtsVfxEngine
│   │   ├── camera/                   #   CameraRig
│   │   ├── editor/                   #   SceneEditorController, AssetThumbnailRenderer
│   │   ├── wuxiaTextures.ts          #   Procedural terrain/paint atlas textures
│   │   └── __tests__/                #   11 Vitest engine unit test suites
│   ├── platform/                     # Environment adapters: storage.ts, localWorkspace.ts, urlRouter.ts
│   ├── store/                        # Zustand v5 stores: gameStore, editorStore, modStore, dockLayoutStore
│   └── ui/                           # React 19 + Tailwind v4 UI
│       ├── store/                    #   ModStoreHub, ModDetailModal, SourceManagerModal, LocalProjectModal
│       ├── game/                     #   TitleScreen, GamePlayView, BattleHUD, GameModals
│       ├── editor/                   #   EditorShell, DockWorkspace, SceneEditorPanel, BattlefieldEditorPanel, LuaScriptEditor, LuaCodeEditor, DataEditorsPanel, GlobalAssetCenterView, ModAssetsOverviewPanel, ModelAssetLibrary, AssetDetailModal, AssetPreviewWidgets, monacoLuaSetup
│       └── common/                   #   DeleteLocalConfirmModal
├── src-tauri/                        # Rust + Tauri v2 lightweight native shell (18 IPC commands)
├── scripts/                          # 16 CLI tools (jyx2 extraction, build-web, optimize-web-dist, mod-project, localWorkspaceServer, validate-mod, export-schema, catalogs)
├── tools/unity-exporter/             # Jyx3GltfSceneExporter.cs (copied transiently by export:jyx2-3d)
├── schemas/                          # Generated schemas/mod.schema.json
├── public/                           # Runtime web assets (git-ignored generated jyx2 assets & mods; committed basis/wasm)
└── local-mods/                       # Default local directory MOD workspaces (git-ignored)
```

---

## 2. High-Level Data Flow

```mermaid
flowchart TD
  Sources["MOD Sources (Builtin / Remote catalog.json / Local Disk / IDB)"] --> ModStore["modStore (Zustand)"]
  ModStore --> StoreUI["ModStoreHub / GlobalAssetCenterView"]
  StoreUI -->|Play| GameStore["gameStore (Zustand)"]
  StoreUI -->|Clone or Edit| EditorStore["editorStore + dockLayoutStore"]
  EditorStore <-->|Live Playtest Round-Trip| GameStore

  GameStore --> Core["src/core (RPG / Battle / EventGraph / Lua 5.4 / SaveIsolation)"]
  EditorStore --> Core

  GameStore --> Engine["WuxiaEngine (src/engine Three.js)"]
  EditorStore --> Engine

  GameStore --> Platform["src/platform (storage / localWorkspace / urlRouter)"]
  EditorStore --> Platform
  Platform --> Tauri["Tauri v2 Rust IPC"]
  Platform --> ViteFS["Vite /__jyx3_fs__ Dev Server"]
  Platform --> Browser["Browser FS Access / IndexedDB / localStorage"]
```

---

## 3. Application Modes & Hash URL Routing

`App.tsx` renders five top-level modes managed by `useGameStore().appMode` and synchronized bi-directionally with browser URLs via `src/core/navigation/appRoute.ts` + `src/platform/urlRouter.ts` (while preserving query parameters such as `?mute=1` in `location.search`):

| `appMode` | Root Component | Canonical URL Hash | Purpose |
| :--- | :--- | :--- | :--- |
| `store` | `ModStoreHub` | `/` (empty hash) | Default entry: browse builtin, subscribed remote, and local MODs; clone online MODs to local workspaces. |
| `assets` | `GlobalAssetCenterView` | `#/assets` | Global 3D scene/prefab/model/VFX/audio/UI asset browser across JYX3 built-ins. |
| `title` | `TitleScreen` | `#/title/<modId>[?src=...&path=...]` | MOD title screen, new game (including classic JYX2 stat roller), load MOD-scoped save slots. |
| `playing` | `GamePlayView` | `#/play/<modId>[?scene=...&test=1]` | Live 3D exploration, world map, dialogue/Lua cutscenes, tactical battle (`BattleHUD`), modals (`GameModals`). Persists reload recovery snapshot in `sessionStorage`. |
| `editor` | `EditorShell` | `#/editor/<modId>[?tab=...&scene=...&script=...]` | Dockable 10-tab WYSIWYG MOD Studio with real-time 3D editing, battlefield painting, Monaco Lua IDE, asset center, and play-in-editor. |

---

## 4. State Store Ownership

| Store | File | Responsibilities |
| :--- | :--- | :--- |
| **`useGameStore`** | `src/store/gameStore.ts` | Active `ModPackage`, `ActiveModOrigin`, `appMode`, runtime party/inventory/flags/scene/battle state, EventGraph & Lua 5.4 host bridges, cutscene queue, MOD-scoped save/load, toasts. |
| **`useEditorStore`** | `src/store/editorStore.ts` | Editable `ModPackage` draft, `activeProject` (`LocalProjectBinding`), Undo/Redo stacks across all modules, 10 editor tabs, multi-selection, placement/gizmo/walkable/terrain/battlefield brushes, live Zod validation report. |
| **`useModStore`** | `src/store/modStore.ts` | Builtin catalog (`/mods/catalog.json`), user-subscribed remote HTTP(S) catalog sources, local disk/browser project discovery, store filters/tags/favorites. |
| **`useDockLayoutStore`** | `src/store/dockLayoutStore.ts` | Persisted dockable split/tab tree per workspace (`scene`, `battlefield`, `scripts`, etc.) backed by pure tree ops in `src/core/editor/dockLayout.ts`. |

---

## 5. Strict Dependency & Architectural Rules

1. **`src/core/` purity**: Must run headlessly in Node/Vitest/CLI without `window`, `document`, `react`, or `three`.
2. **Data-driven `ModPackage`**: Every playable or editable game is represented by a Zod-validated `ModPackage` (single `.jyx3mod.json` or unpacked multi-file workspace via `modProjectFormat.ts`).
3. **Clone-only remote sources**: Remote HTTP(S) and builtin MODs are read-only in the Store Hub; editing clones them into a writable local workspace (disk directory, FS handle, or IndexedDB).
4. **Offline-only `jyx2/` access**: `src/` never references `../jyx2`. Only CLI tools in `scripts/` read `../jyx2` to emit assets under `public/`.
5. **Cross-platform storage abstraction**: All persistence passes through `src/platform/storage.ts` and `src/platform/localWorkspace.ts`, with Tauri calls strictly guarded by `isTauriRuntime()`.

---

## 6. Next-Level Documentation (Layer 2)

- Core logic & scripting: [`CORE_AND_EVENTS.md`](CORE_AND_EVENTS.md)
- 3D rendering & shaders: [`ENGINE_3D.md`](ENGINE_3D.md)
- Editor IDE & local MOD workflow: [`EDITOR_AND_MOD_WORKFLOW.md`](EDITOR_AND_MOD_WORKFLOW.md)
- MOD Schema reference: [`MOD_SCHEMA.md`](MOD_SCHEMA.md)
- Asset extraction & Web compression: [`ASSET_PIPELINE.md`](ASSET_PIPELINE.md)
- Testing & critical invariants: [`TESTING_AND_INVARIANTS.md`](TESTING_AND_INVARIANTS.md)
- Multi-platform Tauri packaging: [`CROSS_PLATFORM.md`](CROSS_PLATFORM.md)
