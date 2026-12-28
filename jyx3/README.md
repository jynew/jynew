**English** · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# Wuxia GO! · Wuxia RPG Content Platform & XiaStart STUDIO Editor

**`jyx3/`** is the **sole active workspace** of `jynew` — a Wuxia RPG content platform with a built-in WYSIWYG editor, built with **Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)**. It delivers a 1:1 recreation of the archived `jyx2` experience (*Heroes of Jin Yong 3D Remake*, *Echoes of Ducheng*, and *Endless Wuxia Roguelike DEMO*) in browsers and lightweight native clients, engineered for both human developers and AI agents.

## Core Highlights

- **1:1 Recreation of `jyx2` 3D Scenes, Animations, Weapon Mounts, Martial VFX & Storylines**
  - **Offline Extraction Pipeline**: Reads strictly from archived read-only [`../jyx2/`](../docs/JYX2_ARCHIVE.md) to extract `146+` Unity 3D scenes & NavMeshes (`export:jyx2-3d`), `98` particle/mesh 3D martial VFX (`export:vfx`), character weapon mounts & FBX models (`export:weapons`), plus portraits, item icons, per-MOD MP3 soundtracks, UI, and scripts (`import:jyx2`).
  - **Modular Three.js 3D Engine (`src/engine/`)**: Orchestrated by [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts), featuring [`NativeMaterialSystem.ts`](src/engine/pipeline/NativeMaterialSystem.ts) (15 JYX2 shader modes), [`NativeTerrainSystem.ts`](src/engine/pipeline/NativeTerrainSystem.ts) (8-layer GPU terrain splatting & sculpting), [`WeaponMountManager.ts`](src/engine/character/WeaponMountManager.ts), [`Jyx2VfxPlayer.ts`](src/engine/battle/Jyx2VfxPlayer.ts), and adaptive DRS rendering.
  - **TypeScript 5 Layered MOD SDK + EventGraph**: Clean `defineMod` TypeScript SDK with 50 strongly-typed hooks, declarative custom UI panels, `sdk.i18n`, plus 21-node visual `EventGraph` and offline JYX2 Lua migration.
- **Full Multi-Language (i18n) Architecture**
  - Zero-dependency headless core i18n engine (`src/core/i18n/`) covering **Simplified Chinese (`zh-CN`), Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`)**.
  - Automatic OS / browser / Tauri native locale detection on startup, per-locale code splitting, instant live switching without reload, and optional per-MOD `locales/` directories + `sdk.i18n`.
- **MOD Store Hub & Dockable WYSIWYG Workbench (XiaStart STUDIO)**
  - Supports built-in sources, remote HTTP(S) `catalog.json` feeds, PC Steam Workshop integration, one-click cloning of read-only MODs into multi-file local workspaces (`local-mods/`), a dockable multi-panel IDE (3D scene / terrain sculpting / walkable brush / battlefield grid / asset center / Monaco TS5 IDE / AG Grid Config Hub), full Undo/Redo, and one-click **▶ Playtest**.
- **AI-Native Architecture & Lightweight Cross-Platform Builds (Tauri v2)**
  - Pure headless core (`src/core/`) with zero rendering/DOM coupling, Zod validation, auto-exported [`schemas/mod.schema.json`](schemas/mod.schema.json), 64+ Vitest suites, and auto-generated per-MOD `AGENTS.md` + `ai/ai-context.json`.
  - Supports selective built-in MOD bundling, Plan-A Web compression (`optimize:dist`), and native Windows / macOS / Linux / Android / iOS builds via `src-tauri/`.

## Quick Start

```bash
cd jyx3
pnpm install
# For a full built-in MOD asset sync from read-only ../jyx2/ into public/:
# pnpm run export:jyx2-3d    # Requires local Unity 2022.3 (only when re-exporting 3D stages)
# pnpm run export:vfx        # Extract 3D battle VFX
# pnpm run export:weapons    # Extract weapon mounts & models
pnpm run import:jyx2         # Sync portraits, per-MOD audio, UI & generate public/mods/*.json
pnpm dev                     # Start dev server at http://localhost:1420
```

## Common Build & Verification Commands

[Jianghu Auto Chess](docs/AUTOCHESS_VISUAL_DESIGN.md) is the **2–8 player online sample**. Choose one of four random heroes. Heroes and skills start at level 1. Then recruit duplicates for stars, buy weapons and manuals, save for interest or upgrade the shop. Web and Steam use separate lobbies. The Asia server resolves battles and standings. See the [multiplayer guide](docs/MULTIPLAYER_MOD_MODULE.md) for room creation, joining, reconnection and battle playback.

`pnpm run build:local` → Steam (`sample`, `roguelike`, `autochess`)

`pnpm run build:all` → Web (`sample`, `roguelike`, `jyx2`, `autochess`)

```bash
pnpm run typecheck                                # Strict TypeScript type-checking
pnpm test                                         # Run all Vitest unit suites
pnpm run validate:mod                             # Validate default or target MOD / project dir
pnpm run export:schema                            # Re-export schemas/mod.schema.json
pnpm run generate:sdk-dts                         # Regenerate src/sdk/generatedSdkDts.ts
pnpm run build                                    # Default build (sample + autochess)
pnpm run build:roguelike                          # Web build: sample + roguelike
pnpm run build:all                                # Full build: sample + roguelike + jyx2 + autochess
pnpm run build:web -- --mods=sample,roguelike     # Custom MOD selection (supports --interactive)
pnpm run optimize:dist                            # Plan-A Web compression (Meshopt + WebP + FFmpeg)
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

## Progressive Documentation Index

- **Level 0 (Repository Entry)**: [`../AGENTS.md`](../AGENTS.md)
- **Level 1 (Engine Overview)**: [`AGENTS.md`](AGENTS.md) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Level 2 (Deep Guides)**:
  - [`docs/CORE_AND_EVENTS.md`](docs/CORE_AND_EVENTS.md) — Pure RPG core, tactical engine, EventGraph, save isolation & routing
  - [`docs/ENGINE_3D.md`](docs/ENGINE_3D.md) — Modular Three.js 3D engine, shaders, terrain, weapons, VFX & editor gizmos
  - [`docs/EDITOR_AND_MOD_WORKFLOW.md`](docs/EDITOR_AND_MOD_WORKFLOW.md) — MOD Store, dockable IDE & local MOD workspaces
  - [`docs/MOD_SCHEMA.md`](docs/MOD_SCHEMA.md) — `.jyx3mod.json` & multi-file project schema reference
  - [`docs/ASSET_PIPELINE.md`](docs/ASSET_PIPELINE.md) — Read-only `jyx2/` offline extraction, audio isolation & Web compression
  - [`docs/TESTING_AND_INVARIANTS.md`](docs/TESTING_AND_INVARIANTS.md) — Test map, muted browser verification & critical invariants
  - [`docs/CROSS_PLATFORM.md`](docs/CROSS_PLATFORM.md) — Web / PC / Android / iOS (Tauri v2) packaging & Rust IPC

## Open-Source Components & Acknowledgments

Maintained by **`jynew`**, Wuxia GO! is built and powered by the following third-party open-source projects (also displayed in Studio **Help → About Studio** and Title Screen **Version Info**, centrally managed in [`src/core/meta/openSourceCredits.ts`](src/core/meta/openSourceCredits.ts) and verified by automated unit tests):

| Category | Component | License | Purpose |
| :--- | :--- | :--- | :--- |
| Runtime / 3D | **[Three.js](https://threejs.org/)** (`three`) | MIT | 3D scene rendering, shaders, skeletal animation, VFX particles & Gizmos |
| Runtime / UI | **[React](https://react.dev/)** (`react`, `react-dom`, `scheduler`) | MIT | Game UI, MOD Store & XiaStart STUDIO workbench UI framework |
| Editor Grid | **[AG Grid Community](https://www.ag-grid.com/)** (`ag-grid-community`, `ag-grid-react`) | MIT | Open-source editable spreadsheet engine for game config tables |
| Script IDE | **[Monaco Editor](https://github.com/microsoft/monaco-editor)** (`monaco-editor`) | MIT | Embedded VS Code-grade TypeScript script IDE & language services |
| Script Runtime | **[Sucrase](https://github.com/alangpierce/sucrase)** (`sucrase`) | MIT | In-browser lightweight TypeScript MOD script transpiler & runtime |
| State | **[Zustand](https://github.com/pmndrs/zustand)** (`zustand`) | MIT | Runtime gameplay, editor Undo/Redo, dock layout & store state management |
| Validation | **[Zod](https://zod.dev/)** (`zod`) | MIT | MOD Schema definitions, cross-table validation & JSON Schema export |
| Icons | **[Lucide Icons](https://lucide.dev/)** (`lucide-react`) | ISC | Vector icon library for toolbars & interface controls |
| Cross-Platform | **[Tauri v2 & Serde](https://v2.tauri.app/)** (`@tauri-apps/api`, `tauri`, `tauri-plugin-opener`, `serde`, `serde_json`) | Apache-2.0 OR MIT | Desktop & mobile native shell and local workspace IPC |
| Desktop HTTP | **[reqwest](https://github.com/seanmonstar/reqwest)** (`reqwest`) | Apache-2.0 OR MIT | Desktop Steam Workshop metadata query & catalog sync HTTPS client |
| Desktop Archive | **[zip (zip-rs)](https://github.com/zip-rs/zip2)** (`zip`) · **[sevenz-rust](https://github.com/dyz1990/sevenz-rust)** (`sevenz-rust`) | MIT / Apache-2.0 | Desktop streaming `.zip` & `.7z` MOD archive import |
| Toolchain | **[TypeScript](https://www.typescriptlang.org/)** (`Apache-2.0`) · **[Vite](https://vite.dev/)** (`MIT`) · **[Tailwind CSS](https://tailwindcss.com/)** (`MIT`) · **[Vitest](https://vitest.dev/)** (`MIT`) · **[tsx](https://tsx.hirok.io/)** (`MIT`) · **[Wasmoon](https://github.com/ceifa/wasmoon)** (`MIT`) · **[meshoptimizer](https://github.com/zeux/meshoptimizer)** (`MIT`) · **[sharp](https://sharp.pixelplumbing.com/)** (`Apache-2.0`) · **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** (`GPL-3.0-or-later`, build-time offline transcoding only) | See left | Type-checking, bundling, CSS, testing & offline asset compression/transcoding |
