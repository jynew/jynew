# JYX3 Testing, Verification & Critical Invariants (`jyx3/docs/TESTING_AND_INVARIANTS.md`)

> **Level 2 Topic Guide** — Load before running tests, browser self-verification, or modifying high-risk boundaries.

## 1. Standard Verification Commands

Run all commands inside `d:\jynew\jyx3`:

```bash
pnpm run typecheck                                # TypeScript strict check (src + scripts, 0 errors required)
pnpm test                                         # Full Vitest suite (35 test files)
pnpm exec vitest run src/core/__tests__/battleEngine.test.ts  # Targeted single-suite run
pnpm run validate:mod                             # Validate default public/mods/sample.json (or pass file/dir arg)
pnpm run export:schema                            # Sync schemas/mod.schema.json after editing modSchema.ts
pnpm run build                                    # Production Vite build + catalog + asset pruning
```

---

## 2. Vitest Suite Inventory (35 Suites)

Vitest runs in `node` environment (`vitest.config.ts`) across `src/**/*.test.ts`:

### Core Domain (`src/core/__tests__/`, 24 suites)
| Area | Test Files |
| :--- | :--- |
| **RPG & Combat** | `roleLogic.test.ts`, `battleEngine.test.ts`, `paritySystems.test.ts` |
| **Events & Lua 5.4** | `eventRunner.test.ts`, `luaEventRunner.test.ts`, `luaHighlight.test.ts`, `scriptWorkspace.test.ts` |
| **MOD Schema, Validation & AI Patch** | `sampleMod.test.ts`, `modProjectFormat.test.ts`, `aiModPatch.test.ts`, `assetCollectionsAndVfx.test.ts` |
| **MOD Store & Routing** | `modStore.test.ts`, `appRoute.test.ts`, `portalSpawns.test.ts`, `localDirRecovery.test.ts` |
| **Isolation (Save & Audio)** | `saveIsolation.test.ts`, `audioModIsolation.test.ts` |
| **Editor Pure Logic & Store** | `editorStore.test.ts`, `dockLayout.test.ts`, `battlefieldEditor.test.ts`, `multiSelectAndWalkable.test.ts`, `terrainBrush.test.ts`, `undoRedoAllModules.test.ts`, `localDeleteConfirmation.test.ts` |

*(Shared fixture: `src/core/__tests__/fixtures/testModFixture.ts`.)*

### 3D Engine (`src/engine/__tests__/`, 11 suites)
| Area | Test Files |
| :--- | :--- |
| **Core & Camera** | `drsController.test.ts`, `cameraRig.test.ts` |
| **Materials & Batching** | `billboardMaterial.test.ts`, `ghostAndLighting.test.ts`, `highlightIsolation.test.ts`, `staticBatching.test.ts` |
| **Navigation, Triggers & Physics** | `navMeshPathfinder.test.ts`, `bridgeSurfaceSnap.test.ts`, `triggerEntry.test.ts` |
| **Characters & Weapons** | `npcIdleAnimations.test.ts`, `weaponMount.test.ts` |

---

## 3. Mandatory Automated Browser Testing Policy (No Obscura & Audio Mute)

Whenever running Playwright, Puppeteer, or any automated browser verification against JYX3:
1. **Do NOT use Obscura (`obscura` CLI or `obscura` MCP) in this project.** JYX3 relies on Three.js WebGL, Service Worker, and Chromium/WebView2 behavior — always use Chromium/Edge (Playwright/Puppeteer) or the built-in browser for web inspection, visual checks, and automated tests.
2. **Always pass `--mute-audio`** in browser launch arguments.
3. **Always include `?mute=1`** in the target URL (e.g. `http://localhost:1420/?mute=1` or `http://localhost:1420/?mute=1#/play/jyx2-sample-ducheng`).
4. **Keep `navigator.webdriver === true` auto-muting** intact inside `detectDefaultMuted()` in `src/assets/audioEngine.ts`.
5. **Never unmute audio** during automated self-testing unless the user explicitly asks to test sound output.

---

## 4. Consolidated Critical Invariants & Pitfalls

| # | Invariant | Why It Matters |
| :--- | :--- | :--- |
| 1 | **`jyx2/` is strictly read-only** | Never create, edit, or delete files under `../jyx2/`. Runtime `src/` must never import `../jyx2`. Protected by `.vscode/settings.json` + `.githooks/pre-commit`. |
| 2 | **`src/core/` stays headless** | No `react`, `three`, `zustand`, `@tauri-apps/api`, or DOM globals so CLI tools (`validate-mod`, `mod-project`, `import-jyx2`) and Node Vitest suites keep working. |
| 3 | **Three.js `0.174+` `TransformControls`** | Attach `transformControls.getHelper()` to the scene, never `transformControls` directly. |
| 4 | **React 19 StrictMode `dispose()`** | `WuxiaEngine.dispose()` must cancel RAF, unbind every listener, dispose renderer/post/controls/subtrees, and detach the `<canvas>` DOM element. |
| 5 | **Guard every `@tauri-apps/api` call** | Always gate native invokes behind `isTauriRuntime()` (`src/platform/storage.ts` / `localWorkspace.ts`) so pure Web mode never throws. |
| 6 | **Per-MOD Save & Audio Isolation** | Never store saves under bare `slot_1` keys — always scope via `makeScopedSaveStorageKey(modId, slotId)`. Always update `audioEngine` music prefix via `resolveModMusicPrefix(mod)` on MOD switches. |
| 7 | **Lua 5.4 Conventions** | `ShowSelectPanel` returns **0-based** indices; `ModifyEvent` uses `-2` (keep) and `-1` (clear); classic Lua numeric APIs look up `String(id)` in `ModPackage`. |
| 8 | **Schema Sync & Uppercase Enums** | `SkillDef.coverType` must be uppercase (`POINT` \| `LINE` \| `CROSS` \| `RECT` \| `RHOMBUS`). After changing `src/core/schema/modSchema.ts`, always run `pnpm run export:schema` to refresh `schemas/mod.schema.json`. |
| 9 | **Zero Loading Flicker** | Use sequence tokens (`loadSeq`, `entitySyncSeq`) and await textures + animation frames before revealing scenes/battles (`AssetCache.ts`). |
| 10 | **Destructive Local Delete Safety** | Local MOD directory deletion must go through name-confirmation UI (`DeleteLocalConfirmModal.tsx`) and marker verification (`.jyx3-project.json` or `mod.manifest.json`). |
