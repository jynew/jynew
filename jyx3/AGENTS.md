# JYX3 AI Agent Developer Guide (`AGENTS.md`)

This repository (`jyx3/`) is engineered from the ground up to be **AI-native**, modular, strongly typed, and self-validating so coding agents can safely extend gameplay systems, author MODs, and refactor UI or 3D rendering without breaking core invariants.

## 1. Architecture Map

| Layer | Directory | Imports Allowed | Purpose |
| :--- | :--- | :--- | :--- |
| **Core Schema & Logic** | `src/core/` | TypeScript stdlib + `zod` ONLY | Pure headless RPG rules, tactical battle engine, event graph interpreter, MOD validator. **Never import `react` or `three` here.** |
| **Procedural Assets** | `src/assets/` | Browser DOM/SVG/WebAudio | Procedural SVG portraits/icons (`portraitGenerator.ts`), pentatonic Web Audio synth (`audioEngine.ts`). |
| **Sample Content** | `src/data/` | `src/core/schema` | Built-in original MOD `SAMPLE_MOD` (*Azure Cloud Chronicles*). |
| **Three.js 3D Engine** | `src/engine/` | `three`, `src/core/battle`, `src/core/schema` | Procedural 3D character rigs/props (`proceduralModels.ts`), `SceneRenderer.ts` (Explore, Battle, Editor modes). |
| **Platform Adapter** | `src/platform/` | `@tauri-apps/api` (guarded) | `storage.ts` transparently switches between Tauri v2 Rust IPC and browser `localStorage`. |
| **State Stores** | `src/store/` | `zustand`, `src/core`, `src/platform` | `gameStore.ts` (runtime play & event bridge), `editorStore.ts` (WYSIWYG editing + Undo/Redo). |
| **UI Layer** | `src/ui/` | React, Tailwind, Lucide, Stores | `ui/game/` (RPG HUD, BattleHUD, Modals) & `ui/editor/` (3D Scene, Event Node Graph, Data Editors). |
| **Rust Lightweight Shell** | `src-tauri/` | Rust + Tauri v2 | Cross-platform desktop (Win/macOS/Linux) & mobile (Android/iOS) native shell + file persistence IPC. |

## 2. Mandatory Verification Commands

Always run these from `d:\jynew\jyx3` after any code or MOD change:

```bash
pnpm run typecheck      # tsc --noEmit (must pass with 0 errors)
pnpm test               # vitest run (headless unit tests for RPG, battle, events, schema)
pnpm run validate:mod   # validates SAMPLE_MOD or a target .jyx3mod.json file
pnpm run export:schema  # regenerates schemas/mod.schema.json from Zod schemas
pnpm run build          # vite build production bundle
```

## 3. Common AI Agent Extension Recipes

### Add a New Event Node Type
1. Add the enum literal to `EventNodeTypeSchema` in `src/core/schema/modSchema.ts`.
2. Handle the case in `runEventGraph()` inside `src/core/events/eventRunner.ts` (and add a method to `EventRuntimeBridge` if needed).
3. Implement the runtime handler in `src/store/gameStore.ts` (`runEventById`).
4. Add UI metadata + property form in `src/ui/editor/EventGraphEditor.tsx` (`NODE_TYPES`).
5. Add a unit test in `src/core/__tests__/eventRunner.test.ts`.

### Add a New 3D Prop Kind
1. Add the literal to `PropKindSchema` in `src/core/schema/modSchema.ts`.
2. Implement the procedural mesh builder in `createPropMesh()` inside `src/engine/proceduralModels.ts`.
3. Register its Chinese label in `PROP_CATALOG` inside `src/ui/editor/SceneEditorPanel.tsx`.

### Author or Modify a MOD Programmatically
1. Generate JSON conforming to `schemas/mod.schema.json` (exported via `pnpm run export:schema`).
2. Validate it via `pnpm run validate:mod path/to/your.jyx3mod.json`.
3. Import directly in the JYX3 Title Screen or Editor (`导入 .jyx3mod.json`).

## 4. Critical Invariants
- **Zero `jyx2/` coupling**: Do not import files or assets from `../jyx2`.
- **Three.js `TransformControls`**: In Three.js `0.174+`, attach `transformControls.getHelper()` to the scene (not `transformControls` directly).
- **React 19 StrictMode**: Keep `SceneRenderer.dispose()` comprehensive (cancel RAF, remove listeners, dispose WebGLRenderer/controls, remove canvas DOM node).
- **Tauri Guards**: Never call `@tauri-apps/api` without `isTauriRuntime()` so pure browser execution always works.

### Automated Self-Testing Audio Policy (Mandatory)
- **Audio must stay muted by default during all AI/automated self-tests**:
  - Always pass `--mute-audio` when launching Edge/Chromium via Playwright or Puppeteer.
  - Navigate with `?mute=1` (and keep `navigator.webdriver` auto-muting active in `src/assets/audioEngine.ts`).
  - Do not unmute audio during automated verification unless the user explicitly asks to test sound.
