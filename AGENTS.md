# Repository AI Guide & Workspace Rules (`d:\jynew`)

> **Level 0 Entry Point (Progressive Disclosure)** — Read this file first, then load **only** the Layer 1 / Layer 2 docs matching your task.

## 1. Repository Layout & Workspace Boundaries

| Directory | Status | Role |
| :--- | :--- | :--- |
| **`jyx3/`** | **ACTIVE (Sole Workspace)** | Three.js + React 19 + TypeScript + Lua 5.4 (wasmoon) + Tauri v2 engine, WYSIWYG MOD Studio, CLI tools, tests, and local MOD workspaces (`jyx3/local-mods/`). |
| **`jyx2/`** | **ARCHIVED / READ-ONLY (封存只读)** | Completed legacy Unity 2022 project. Kept strictly as a frozen 1:1 gameplay/UI reference and offline asset extraction source for `jyx3/scripts/`. |
| **`docs/`** | **Repo-level Reference** | Repository-level archive reference ([`docs/JYX2_ARCHIVE.md`](docs/JYX2_ARCHIVE.md)). All JYX3 technical docs live under [`jyx3/docs/`](jyx3/docs/). |
| **`COMMUNITY_LICENSE_FOR_JYX2/`** | **Legal (Do Not Alter)** | Supplementary community license for some project directories and assets (the project itself uses the custom license in `LICENSE`, not MIT). |

### Hard Workspace Rules (Mandatory)
1. **All active work happens under `jyx3/`**: Run all `pnpm`, `vitest`, `tsc`, `vite`, and `tauri` commands with working directory `jyx3/` (never install packages or create workspaces at repo root).
2. **`jyx2/` is strictly READ-ONLY (封存)**:
   - **NEVER** create, edit, rename, or delete any file inside `jyx2/`.
   - **NEVER** import files or assets from `../jyx2` inside `jyx3/src/`. Only offline CLI pipelines under `jyx3/scripts/` read from `../jyx2` to generate git-ignored outputs in `jyx3/public/`.
   - Read-only enforcement is backed by `.vscode/settings.json` (`files.readonlyInclude`), `.gitattributes` (`linguist-vendored`), and `.githooks/pre-commit` (blocks commits touching `jyx2/`).
3. **Automated Browser Self-Testing Rule (No Obscura & Audio Muted, Mandatory)**:
   - **Do NOT use Obscura in this project (本项目禁用 Obscura)**: Never use the `obscura` CLI or `obscura` MCP (`jyx3` relies on Three.js WebGL, Service Worker, and Chromium/WebView2 behavior). Use Chromium/Edge (Playwright/Puppeteer) or the built-in browser for all web checks, visual inspection, and automated self-testing.
   - **Mute audio by default during all automated self-testing** (Playwright, Puppeteer, Edge/Chrome headless or headed verification scripts, built-in browser, Vitest/browser harnesses, etc.):
     - Always launch Chromium/Edge with `--mute-audio` in browser launch flags.
     - Open `jyx3` with `?mute=1` (e.g. `http://localhost:1420/?mute=1`), in addition to `navigator.webdriver` auto-muting inside `jyx3/src/assets/audioEngine.ts`.
     - Never unmute or play audible BGM/SFX during agent self-testing unless the user explicitly asks to verify audio output.
4. **Verification Gate**: After any code or schema change in `jyx3/`, run from `jyx3/`:
   ```bash
   pnpm run typecheck && pnpm test && pnpm run build
   ```
   (Also run `pnpm run export:schema` if `modSchema.ts` changed, and `pnpm run validate:mod` if MOD data changed.)
5. **Open-Source Component Attribution Rule (Mandatory / 第三方开源组件署名规范)**:
   - Every third-party open-source library or tool referenced in `jyx3/package.json` or `jyx3/src-tauri/Cargo.toml` **MUST** be explicitly credited (name, package name, SPDX license, official URL, and purpose) in **BOTH**:
     1. **In-app "About" dialogs** via the single source of truth [`jyx3/src/core/meta/openSourceCredits.ts`](jyx3/src/core/meta/openSourceCredits.ts) (automatically rendered in Editor `帮助 → 编辑器信息` [`EditorAboutModal.tsx`](jyx3/src/ui/editor/EditorAboutModal.tsx) and Game Title Screen `版本信息` [`TitleScreen.tsx`](jyx3/src/ui/game/TitleScreen.tsx));
     2. **Project homepages**: root [`README.md`](README.md) and [`jyx3/README.md`](jyx3/README.md) (`## 第三方开源组件与致谢`).
   - This rule is enforced automatically by [`jyx3/src/core/__tests__/openSourceCredits.test.ts`](jyx3/src/core/__tests__/openSourceCredits.test.ts) — whenever adding, replacing, or removing an open-source dependency, update all three files before running `pnpm test`.
6. **Steam Package Content Rule (Mandatory / Steam 包内容规范)**: The Steam build (`pnpm run build:local`, uploaded to AppID 2098790 / depot 2098791) **MUST NOT** include the JYX2 remake (`jyx2` built-in MOD, 金庸群侠传复刻版). It ships `sample`, `roguelike` and `autochess` by default. [`jyx3/scripts/build-local-steam.ts`](jyx3/scripts/build-local-steam.ts) refuses `--mods=jyx2` / `all`.
7. **Release Version Bump Rule (Mandatory / 发布版本递增规范)**: Before every release deployment or Steam upload, automatically increment the patch component by one unless the user specifies an explicit version. Keep the version identical in `jyx3/package.json`, `jyx3/src-tauri/Cargo.toml`, and `jyx3/src-tauri/tauri.conf.json`. For example, `2.0.0` becomes `2.0.1`. Testing-only builds do not require a version bump.
8. **Release Changelog Rule (Mandatory / 发布更新日志规范)**: Every release that bumps the version adds an entry at the top of [`jyx3/src/core/meta/changelog.ts`](jyx3/src/core/meta/changelog.ts) (shown from the store home footer, 「更新日志」) with the new version, the date, and a short summary of what changed since the previous release. Cover only the platform itself (engine, store home, STUDIO editor, SDK, PC/Steam client) and the standard built-in MODs shipped with it (`sample`, `roguelike`, `autochess`); never third-party, Workshop or JYX2-remake MOD changes. Items are zh-CN keys: add each to `jyx3/src/core/i18n/locales/<locale>/changelog.ts` for `en`, `ja`, `ko`, `zh-TW`. `changelog.test.ts` fails when the top entry does not match `package.json`'s version.

---

## 2. Progressive Documentation Map (Read Only What You Need)

Follow **Level 0 → Level 1 → Level 2** to avoid overloading context:

### Level 1 — Workspace Overview (Read Before Coding in `jyx3/`)
- **[`jyx3/AGENTS.md`](jyx3/AGENTS.md)** — JYX3 architecture layers, dependency rules, extension recipes, and CLI verification commands.
- **[`jyx3/docs/ARCHITECTURE.md`](jyx3/docs/ARCHITECTURE.md)** — Full module map, app modes, URL routing, Zustand stores, and data flow.

### Level 2 — Task-Scoped Deep Guides (Load On Demand)
| If your task involves… | Read this doc |
| :--- | :--- |
| RPG stats, tactical battle rules, EventGraph, Lua 5.4 VM, save isolation, routing, MOD validation | [`jyx3/docs/CORE_AND_EVENTS.md`](jyx3/docs/CORE_AND_EVENTS.md) |
| Three.js scene/battle/character rendering, shaders, terrain, water, NavMesh, weapon mounts, VFX, gizmos | [`jyx3/docs/ENGINE_3D.md`](jyx3/docs/ENGINE_3D.md) |
| MOD Store Hub, Dockable WYSIWYG Editor, local MOD workspaces (`local-mods/`), AI MOD patch/docs | [`jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md`](jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) |
| `.jyx3mod.json` / multi-file MOD format, Zod schemas, `schemas/mod.schema.json` | [`jyx3/docs/MOD_SCHEMA.md`](jyx3/docs/MOD_SCHEMA.md) |
| Offline extraction from read-only `jyx2/`, `public/` asset layout, audio/head banks, Web bundle & Plan-A compression | [`jyx3/docs/ASSET_PIPELINE.md`](jyx3/docs/ASSET_PIPELINE.md) |
| Translations, i18n catalogs, brand names & game-term glossary (Wuxia, Jianghu, XiaStart STUDIO…) | [`jyx3/docs/I18N_GLOSSARY.md`](jyx3/docs/I18N_GLOSSARY.md) |
| Running tests, 35-suite Vitest map, headless browser verification, critical invariants & pitfalls | [`jyx3/docs/TESTING_AND_INVARIANTS.md`](jyx3/docs/TESTING_AND_INVARIANTS.md) |
| Web / Tauri v2 native desktop & mobile (Win/macOS/Linux/Android/iOS) builds & Rust IPC | [`jyx3/docs/CROSS_PLATFORM.md`](jyx3/docs/CROSS_PLATFORM.md) |
| Looking up original Unity C# scripts, Lua events, prefabs, or scenes for 1:1 parity (read-only!) | [`docs/JYX2_ARCHIVE.md`](docs/JYX2_ARCHIVE.md) |
