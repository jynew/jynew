<div align="center">

**English** · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# Wuxia GO!

**Wuxia RPG Content Platform — with the Built-in XiaStart STUDIO Editor**

<br/>

<a href="https://jynew.github.io/jynew/"><img src="./docs/images/readme/play-en.svg" alt="Play Online" width="270" /></a>
<a href="https://jynew.github.io/jynew/#/editor/xiastart-roguelike"><img src="./docs/images/readme/studio-en.svg" alt="XiaStart STUDIO online editor" width="270" /></a>
<a href="https://store.steampowered.com/app/2098790/"><img src="./docs/images/readme/steam-en.svg" alt="Get on Steam" width="270" /></a>

[![Active Workspace](https://img.shields.io/badge/%F0%9F%9A%80_Active_Workspace-jyx3%2F-16a34a?style=for-the-badge)](./jyx3/README.md)
[![Archived Legacy](https://img.shields.io/badge/%F0%9F%93%9C_Legacy_Archive-jyx2%2F_(Unity_Frozen)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-Project_License_%2B_Community_Asset_License-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/chenggongchina)
[![Afdian](https://img.shields.io/badge/Donate-Afdian-b91c1c)](https://ifdian.net/a/jynew)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

<br/>

[Official Built-in MODs](#official-built-in-mods) · [XiaStart STUDIO](#xiastart-studio) · [Architecture](#architecture) · [Quick Start](#quick-start) · [Legacy Archive (jyx2)](#legacy-archive-jyx2) · [Documentation](#documentation) · [Open-Source Credits](#open-source-components--acknowledgments)

</div>

---

**Wuxia GO! (`jynew`)** is a free, community-driven **Wuxia RPG content platform with a built-in editor**, paying tribute to the classic DOS martial arts RPG *Heroes of Jin Yong* (*金庸群侠传*).

Completely rebuilt from the ground up with **Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)**, Wuxia GO! recreates 1:1 every 3D scene, character, martial art, and storyline from the archived Unity edition (`jyx2`) in browsers and lightweight native apps. It ships with the built-in WYSIWYG authoring suite **XiaStart STUDIO** and full **multi-language support** (Simplified Chinese, Traditional Chinese, English, Japanese, and Korean with automatic OS locale detection), empowering players, MOD creators, and AI-assisted workflows alike.

> [!TIP]
> **Zero-Install Online Demo**: No client download or Unity installation required — open **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** in your browser to play all built-in 3D Wuxia MODs immediately.

---

## Official Built-in MODs

The web release includes all four MODs below. Steam includes Echoes of Ducheng, Endless Wuxia Roguelike DEMO and Jianghu Auto Chess by default.

### 1. *Heroes of Jin Yong 3D Remake* `jyx2-remake`

Originally created by **Heluo Studio**. A 1:1 3D recreation of the open-world Jianghu adventure featuring **85 playable 3D scenes & world map**, **320 heroes**, **98 martial arts with 3D VFX**, **203 items & manuals**, **140 tactical battles**, **1,020+ story scripts**, and the classic **14 Heavenly Books** main questline.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="Heroes of Jin Yong 3D Remake Key Art" width="100%" /><br/>
      <sub><b>Official Key Art</b><br/>Original by Heluo Studio · Ink-wash Wuxia Illustration</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D Jianghu Overworld Map (Wudang Landmark)" width="100%" /><br/>
      <sub><b>3D Jianghu Overworld</b><br/>Ground-snapped sect landmarks, HD terrain & ink-wash HUD</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="Heluo Inn 3D Night Scene Exploration" width="100%" /><br/>
      <sub><b>Heluo Inn · Night Scene</b><br/>Warm lantern lighting, firefly particles & cel-shaded characters</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="Wudang Sect 3D Day Scene" width="100%" /><br/>
      <sub><b>Wudang Sect · Day Scene</b><br/>Stone bridge terrain conformance, drifting petals & real-time shadows</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="Snowy Pine Forest 3D Tactical Battle" width="100%" /><br/>
      <sub><b>Snowfield Tactics · Duel with Hu Fei</b><br/>Ink-wash tactical HUD, snowfall atmosphere & enemy range preview</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-liupai-vfx.webp" alt="Bright Peak 24-Unit 3D Tactical Battle and VFX" width="100%" /><br/>
      <sub><b>Bright Peak 24-Unit Melee · Six Sects Showdown</b><br/>6 heroes vs. 6 major sects, 3D weapon mounts & real-time martial VFX</sub>
    </td>
  </tr>
</table>

### 2. *Echoes of Ducheng* `jyx2-sample-ducheng`

Official original mystery Wuxia sample campaign (3–4 hours): play as **Mo Chuanlin**, master of Moqiao Manor whose soul awakens inside a young beggar. Explore **21 3D scenes** over seven days, recruit allies, master over a dozen martial arts, and uncover the truth behind your murder (multiple endings, **249 story scripts**, and a dedicated soundtrack).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="Echoes of Ducheng Official Key Art" width="100%" /><br/>
      <sub><b>Official Key Art</b><br/>Mystery of Moqiao · Seven Days to Uncover the Truth</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="Echoes of Ducheng 3D Story Dialogue" width="100%" /><br/>
      <sub><b>Mo Chuanlin's Residence · Story Dialogue</b><br/>Translucent spirit shader & rice-paper portrait dialogue sheet</sub>
    </td>
  </tr>
</table>

### 3. *Endless Wuxia Roguelike DEMO* `xiastart-roguelike`

An auto-battler tactical tower-climbing Roguelike MOD set in Nameless Valley: **26 battle arenas**, a **320-hero pool**, and **98 martial arts**. Showcases Wuxia GO!'s pure TypeScript MOD SDK via **Beichou's 3-Pick-1 Card Draft** and the cross-run **Fortune Pavilion** ink-wash achievement gallery.

<p align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="Endless Wuxia Roguelike DEMO Official Banner" width="100%" /><br/>
  <sub><b>Endless Wuxia Roguelike DEMO</b> · Roster Building · Endless Tower · Auto-Tactics Trials</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="Beichou 3-Pick-1 Draft UI" width="100%" /><br/>
      <sub><b>Post-Battle 3-Pick-1 Draft</b><br/>Declarative MOD custom UI: Legendary Weapons / Manuals / Heroes</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="Nameless Valley Fortune Pavilion Achievements" width="100%" /><br/>
      <sub><b>Nameless Valley · Fortune Pavilion</b><br/>Custom-table-driven ink-wash achievements & career stats scroll</sub>
    </td>
  </tr>
</table>

### 4. *Jianghu Auto Chess* `jianghu-auto-chess`

**2–8 players online.** Open Jianghu Auto Chess, choose **Play** and enter the multiplayer lobby. Create a room or join one and ready up. Everyone picks one of the same four randomly drawn heroes. Multiple players can pick the same hero. Heroes and their starting skills begin at level 1.

You have **55 seconds to prepare** each round. From round two, everyone sees the same heroes, weapons and manuals, with a separate stock for each player. Recruit a duplicate to gain a star. Save silver for interest or upgrade the shop to field up to four heroes. Lock in your lineup and watch the 3D tactical battle. At zero reputation you're out. The Asia server determines the standings within ten rounds.

![Jianghu Auto Chess](./jyx3/public/assets/mods/autochess-banner.webp)

<table>
  <tr>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-draft.webp" alt="Pick one of four starting heroes" width="100%" /><br/><sub>Pick one of four starting heroes</sub></td>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-battle.webp" alt="Automatic 3D tactical battle" width="100%" /><br/><sub>Automatic 3D tactical battle</sub></td>
  </tr>
</table>

Web and Steam have separate lobbies. Each Steam player needs a distinct account. Rejoin a disconnected match from the lobby.

[Play on the web](https://jynew.github.io/jynew/#/title/jianghu-auto-chess) · [How to play & screenshots (中文)](./jyx3/docs/AUTOCHESS_VISUAL_DESIGN.md) · [MOD source](./jyx3/builtin-mods/jianghu-auto-chess) · [Multiplayer SDK guide (中文)](./jyx3/docs/MULTIPLAYER_MOD_MODULE.md)

---

## XiaStart STUDIO

**XiaStart STUDIO** is Wuxia GO!'s built-in WYSIWYG 3D Wuxia creation suite — click **Creation Tools** on the homepage or open any local project to launch it. Zero Unity or paid plugin dependencies, full-module Undo/Redo, live Zod schema diagnostics, and one-click **▶ Playtest** round-tripping.

<p align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="XiaStart STUDIO 3D Wuxia Authoring Workbench Overview" width="100%" /><br/>
  <sub><b>XiaStart STUDIO</b> · Official 3D Wuxia MOD Authoring Workbench</sub>
</p>

### Six Core Capabilities

| Module | Key Highlights |
| :--- | :--- |
| **01 · AI-Friendly Projects** | One-click clone of online MODs into multi-file local workspaces with auto-generated `AGENTS.md`, `ai-context.json`, `.jyx3/jyx3.d.ts`, and disk hot-reload |
| **02 · 3D Scene Workbench** | Unity-style 6-panel dockable IDE with 5 layout presets, non-destructive prefab overrides, walkable brush, 8-layer GPU terrain sculpting, and real-time post-processing |
| **03 · Tactical Battlefield Editor** | Paint walkable tiles, obstacles, and ally/enemy spawns directly on 3D stages, with legacy grid import, spatial alignment, and one-click `6v6` auto-placement |
| **04 · TypeScript 5 IDE** | Embedded Monaco Editor with layered `defineMod` SDK, **50 strongly-typed hooks**, declarative custom UI panels, and static + sandbox validation |
| **05 · AG Grid Config Hub** | Unified spreadsheet editing across 5 built-in tables (Characters / Skills / Items / Battles / Shops) plus user-defined custom schemas, Excel clipboard & `CSV / ZIP` sync |
| **06 · Asset Center & Publishing** | Unified browser for **933+** 3D models, VFX, portraits, and audio assets, integrated 16:9 Cover Visual Studio, and desktop **Steam Workshop** publishing |

### Workbench Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="XiaStart STUDIO 3D Scene Editor" width="100%" /><br/>
      <sub><b>3D Scene Workbench</b><br/>Dockable panels, raycast selection & live lighting post-processing</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="XiaStart STUDIO 3D Tactical Battlefield Editor" width="100%" /><br/>
      <sub><b>3D Tactical Battlefield Editor</b><br/>Stage grid painting, legacy grid import & one-click 6v6 setup</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="XiaStart STUDIO Monaco TypeScript 5 Script IDE" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 Script IDE</b><br/><code>defineMod</code> SDK, 50 typed hooks & sandbox dry-run verification</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="XiaStart STUDIO Game Logic Config Hub (AG Grid)" width="100%" /><br/>
      <sub><b>Game Logic Config Hub (AG Grid)</b><br/>Built-in + custom data tables, Excel interop & CSV/ZIP sync</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="XiaStart STUDIO Full Asset Center" width="100%" /><br/>
      <sub><b>Full Asset Center (933+)</b><br/>Unified preview & import for 3D models, 98 battle VFX, portraits & audio</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="XiaStart STUDIO Project Settings & Banner Studio" width="100%" /><br/>
      <sub><b>Project Settings & Banner Studio</b><br/>MOD metadata, 16:9 cover visual studio & live schema diagnostics</sub>
    </td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  Sources["MOD Sources<br/>Built-in · Steam · Remote · Local"] --> Store["Zustand State Layer<br/>mod / game / editor"]
  Store --> UI["React 19 + Tailwind v4<br/>Store · Gameplay · XiaStart STUDIO"]
  Store --> Core["src/core Headless Domain<br/>Zod · Tactics · TS5 SDK · i18n"]
  Store --> Engine["src/engine 3D Engine<br/>Three.js · Terrain · VFX"]
  Store --> Platform["src/platform Cross-Platform<br/>Web · Tauri v2 (Rust)"]
```

- **Decoupled Headless Core**: `jyx3/src/core/` has zero rendering or DOM dependencies, exports [`mod.schema.json`](./jyx3/schemas/mod.schema.json) directly from Zod, and is verified by **64+ Vitest suites**.
- **Full Internationalization (i18n)**: Zero-dependency pure-core i18n engine supporting **Simplified Chinese (`zh-CN`), Traditional Chinese (`zh-TW`), English (`en`), Japanese (`ja`), and Korean (`ko`)** with automatic OS/browser/Tauri locale detection, dynamic locale chunk splitting, and optional per-MOD `locales/` + `sdk.i18n`.
- **AI-Native Multi-File MOD Format**: Local projects unpack cleanly into `mod.manifest.json`, `data/`, `scenes/`, `events/`, `scripts/**/*.ts`, `locales/`, and `assets/`, with validated incremental patching via `pnpm run mod:project apply-patch`.
- **Lightweight Cross-Platform Delivery**: Static Web deployment (GitHub Pages / Cloudflare Pages with Plan-A compression) plus Tauri v2 native shells (Windows / macOS / Linux / Android / iOS).

<details>
<summary><b>Compare: Archived Legacy <code>jyx2</code> (Unity) vs. <code>jyx3</code></b></summary>
<br/>

| Dimension | Legacy `jyx2` (Archived) | `jyx3` (Sole Active Workspace) |
| :--- | :--- | :--- |
| **Tech Stack** | Unity 2022.3 LTS (C# / UGUI / xLua) | **Three.js + React 19 + TypeScript 5 + Monaco / AG Grid + Tauri v2** |
| **Play Experience** | Native client download (Steam / TapTap / App Store) | **Zero-install instant Web play** + **lightweight PC / Mobile native shells** |
| **MOD Authoring** | Unity Editor + commercial plugins (Odin Inspector, etc.) | **Built-in XiaStart STUDIO 3D workbench** (zero commercial plugin dependencies) |
| **Scripting & Extensions** | xLua + ScriptableObject | **TypeScript 5 layered SDK (50 typed hooks / declarative UI / i18n) + Lua migration** |
| **Assets & Bundle Size** | Full AssetBundle redistribution | **Offline 1:1 extraction + Plan-A compression (Meshopt + WebP + FFmpeg)** |
| **AI Collaboration & QA** | Unity scene YAML / tight engine coupling | **Headless core + Zod Schema + 64+ unit suites + auto-generated `AGENTS.md`** |
| **Maintenance Status** | 🔒 Completed & frozen read-only ([`jyx2/README.md`](./jyx2/README.md)) | 🚀 Sole active workspace ([`jyx3/`](./jyx3/)) |

</details>

---

## Quick Start

All active development and CLI commands run inside [`jyx3/`](./jyx3/):

```bash
# 1. Clone the repository and enable the read-only guard for jyx2/
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. Enter the active workspace and install dependencies
cd jyx3
pnpm install

# 3. Sync portraits, audio banks, UI & built-in MOD data from read-only ../jyx2/ into public/
pnpm run import:jyx2

# 4. Start the dev server (visit http://localhost:1420)
pnpm dev
```

> Open [`jyx3.code-workspace`](./jyx3.code-workspace) in your IDE for the cleanest setup; [`.vscode/settings.json`](./.vscode/settings.json) automatically marks `jyx2/**` read-only.

<details>
<summary><b>Common Verification, Asset Extraction & Cross-Platform Build Commands</b></summary>
<br/>

```bash
# Run inside jyx3/
pnpm run typecheck             # Strict TypeScript type-checking
pnpm test                      # Run all Vitest headless & engine suites
pnpm run validate:mod          # Validate default or target MOD / local project
pnpm run build                 # Default build (sample + autochess)
pnpm run build:all             # Full build (sample + roguelike + jyx2 + autochess + Plan-A compression)
pnpm run deploy:pages          # Deploy Web build to GitHub Pages
pnpm run tauri:dev             # Launch Tauri v2 desktop shell in dev mode
pnpm run tauri:build           # Package native Windows / macOS / Linux installers

# Optional: re-extract 3D stages / VFX / weapon mounts from read-only ../jyx2/:
# pnpm run export:jyx2-3d      # Requires local Unity 2022.3
# pnpm run export:vfx          # Extract 98 3D particle/mesh martial VFX
# pnpm run export:weapons      # Extract weapon mount offsets & FBX models
```

See [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) and [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) for mobile (Android / iOS) and Web deployment details.

</details>

<details>
<summary><b>Repository Directory Layout</b></summary>
<br/>

```text
jynew/
├── jyx3/                       # [Sole Active Workspace] Engine, MOD Store, XiaStart STUDIO & Tauri v2
│   ├── src/                    #   core (headless + i18n) / engine (Three.js) / store / platform / ui / assets
│   ├── scripts/                #   Offline asset extraction, MOD validation, AI CLI & Plan-A compression
│   ├── schemas/                #   Auto-exported JSON Schema (mod.schema.json)
│   ├── src-tauri/              #   Rust + Tauri v2 cross-platform shell & local project IPC
│   ├── local-mods/             #   Local multi-file AI-friendly MOD workspaces (git-ignored)
│   ├── docs/                   #   technical deep-dive guides
│   └── AGENTS.md               #   Level 1: workspace AI developer guide
├── jyx2/                       # [Frozen Read-Only Archive] Legacy Unity 2022.3 LTS completed edition
├── docs/
│   ├── JYX2_ARCHIVE.md         #   jyx2 archive reference & 1:1 read-only parity index
│   └── images/jyx3/            #   Homepage live screenshots
├── AGENTS.md                   # Level 0: Repository AI boundaries & progressive doc map
├── jyx3.code-workspace         # Focused IDE workspace config for jyx3/
├── LICENSE                     # Project License (authorization required)
└── COMMUNITY_LICENSE_FOR_JYX2/ # Supplementary Community Asset License
```

</details>

---

## Legacy Archive (jyx2)

> [!NOTE]
> Before Wuxia GO!, the **Unity 2022.3 LTS** edition **`jyx2`** represented years of community effort. It is now **officially completed and frozen as a read-only archive**, serving as the 1:1 gameplay parity reference and offline asset source for Wuxia GO!.

| Archive Resource | Description |
| :--- | :--- |
| **[`jyx2/README.md`](./jyx2/README.md)** | Complete legacy `jyx2` homepage (bilingual), original screenshots, completed roadmap & community links |
| **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | `jyx2/` archive notes & 1:1 read-only map of C# gameplay, tactical combat, xLua, UGUI & MOD assets |
| **Legacy Distribution Channels** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store (Outside Mainland China)](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [Legacy Downloads Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| **Legacy Docs & Art Source** | [Feishu Developer Wiki](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [Video Tutorials](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [Art Source `jynew_art`](https://github.com/jynew/jynew_art) |

---

## Documentation

The repository follows a **Level 0 → Level 1 → Level 2** progressive documentation structure for both human developers and AI agents:

| Level | Documents | When to Read |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | Repo boundaries, `jyx2/` read-only rules & task routing |
| **Level 1** | [`jyx3/README.md`](./jyx3/README.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | Wuxia GO! onboarding, architecture layers & extension recipes |
| **Level 2** | [`CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) · [`MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | RPG / tactical core, script events, save isolation & MOD Schema |
| **Level 2** | [`ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) · [`ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | Three.js shaders/terrain/VFX & offline extraction/compression pipeline |
| **Level 2** | [`EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) · [`TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | MOD Store, XiaStart STUDIO, local workspaces & testing invariants |
| **Level 2** | [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | Static Web deployment & PC / Android / iOS (Tauri v2) packaging |

---

## Open-Source Components & Acknowledgments

Wuxia GO! (`jynew`) is built upon the following outstanding open-source projects — our heartfelt thanks to every author and contributor. All attributions are centrally maintained in [`openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts) and displayed in-app under **Help → About Studio** and the Title Screen **Version Info** sheet.

### Core Runtime & Editor

| Component | Package(s) | License | Purpose |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3D scene rendering, shaders, skeletal animation, VFX particles & Gizmos |
| **[React](https://react.dev/)** | `react` / `react-dom` / `scheduler` | MIT | Live game UI, MOD Store & XiaStart STUDIO workbench UI framework |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | Editable spreadsheet engine for the Game Logic Config Hub |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | Embedded VS Code-grade TypeScript script IDE & IntelliSense |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | Lightweight in-browser TypeScript MOD script transpiler & runtime |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | State management for runtime gameplay, Undo/Redo, dock layouts & MOD Store |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD schema definition, cross-table validation & JSON Schema export |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | Vector icon library for toolbars, menus & interface controls |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | Cross-platform desktop/mobile native shell & local workspace IPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | Desktop Steam Workshop metadata queries & catalog sync over HTTPS |
| **[zip (zip-rs)](https://github.com/zip-rs/zip2)** | `zip` | MIT | Desktop streaming `.zip` MOD archive extraction |
| **[sevenz-rust](https://github.com/dyz1990/sevenz-rust)** | `sevenz-rust` | Apache-2.0 | Desktop streaming `.7z` MOD archive extraction |

### Build, Testing & Offline Asset Toolchain

| Component | Package(s) | License | Purpose |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | Full-project static type-checking, SDK `.d.ts` generation & script checks |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | Dev server, HMR, local workspace middleware & production chunking |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | Atomic utility CSS styling for the editor & interface |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | Automated unit testing framework for headless core logic & 3D engine |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | TypeScript runner for offline CLI tools, MOD validation & asset pipelines |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM VM (legacy JYX2 Lua offline migration & parity testing) |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | Offline Plan-A 3D GLB mesh compression for Web deployment |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | Offline WebP texture, portrait & banner compression pipeline |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | Build-time offline BGM/SFX audio transcoding (not bundled into runtime) |

---

## Supporters & Donors

All core features, built-in MODs, and **XiaStart STUDIO** are permanently free. Voluntary donations help fund ongoing development and infrastructure, and every supporter is automatically credited on our donor wall.

<!-- DONORS:START -->
<p align="center">
  <a href="https://github.com/sponsors/chenggongchina"><img src="https://img.shields.io/badge/GitHub_Sponsors-Support%20Globally-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>
  <a href="https://ifdian.net/a/jynew"><img src="https://img.shields.io/badge/Afdian-WeChat%20Pay%20%2F%20Alipay-b91c1c?style=for-the-badge" alt="Afdian" /></a>
</p>

<p align="center"><sub>New GitHub Sponsors and Afdian donations are automatically synced here every 6 hours via GitHub Actions.</sub></p>

<details>
<summary><b>JYX2 Development Era Donors (2022-03 ~ 2023-02, 331 supporters) — Click to expand</b></summary>

<p><sub>The supporters below donated voluntarily during the JYX2 development period (2022-03-24 to 2023-02-02 via WeChat Pay / Alipay; donors only).</sub></p>

#### Special Thanks · Tier 5 ($50+) (1)

<p><code>w&#42;i</code></p>

#### Core Supporters · Tier 4 ($18+) (50)

<p><code>&#42;生</code> <code>S&#42;e ×2</code> <code>&#42;&#42;梁</code> <code>&#42;宇 ×4</code> <code>&#42;超 ×2</code> <code>&#42;&#42;昊</code> <code>&#42;学</code> <code>&#42;浩 ×2</code> <code>&#42;六</code> <code>&#42;龙 ×2</code> <code>A&#42;l</code> <code>s&#42;r</code> <code>&#42;羊</code> <code>&#42;重</code> <code>A&#42;e</code> <code>&#42;） ×2</code> <code>&#42;&#42;晨</code> <code>&#42;鸟</code> <code>&#42;一</code> <code>a&#42;t</code> <code>&#42;員</code> <code>赵壬</code> <code>&#42;星</code> <code>&#42;H</code> <code>&#42;&#42;搏</code> <code>&#42;克 ×2</code> <code>&#42;洛</code> <code>Anonymous ×2</code> <code>Anonymous</code> <code>&#42;&#42;琛</code> <code>&#42;&#42;天</code> <code>&#42;健</code> <code>&#42;畔</code> <code>&#42;晨</code> <code>&#42;鑫</code> <code>H&#42;O</code> <code>&#42;岚</code> <code>&#42;欣</code> <code>&#42;搓</code> <code>k&#42;e</code> <code>&#42;雷</code> <code>&#42;&#42;清</code> <code>&#42;东</code> <code>&#42;哲</code> <code>&#42;誉</code> <code>&#42;&#42;纳</code> <code>&#42;&#42;洋</code> <code>G&#42;o ×2</code> <code>峻秀</code> <code>&#42;快</code></p>

#### Enthusiast Supporters · Tier 3 ($10+) (54)

<p><code>&#42;果</code> <code>&#42;湛</code> <code>&#42;师 ×2</code> <code>&#42;雅 ×2</code> <code>&#42;彪</code> <code>&#42;帆</code> <code>&#42;酱</code> <code>&#42;鱼</code> <code>旭明 ×3</code> <code>&#42;。 ×3</code> <code>&#42;昊</code> <code>&#42;哥 ×2</code> <code>&#42;气</code> <code>0&#42;0</code> <code>&#42;子 ×2</code> <code>&#42;舒</code> <code>&#42;琪</code> <code>&#42;圈</code> <code>Anonymous</code> <code>&#42;剑</code> <code>c&#42;c</code> <code>V&#42;c</code> <code>&#42;乐 ×2</code> <code>&#42;&#42;宽</code> <code>&#42;月 ×2</code> <code>&#42;车</code> <code>&#42;源 ×3</code> <code>&#42;迪</code> <code>&#42;极</code> <code>&#42;&#39;</code> <code>&#42;奇</code> <code>&#42;胖</code> <code>&#42;少 ×2</code> <code>&#42;蛛</code> <code>O&#42;i</code> <code>&#42;岩</code> <code>&#42;冬</code> <code>&#42;啡</code> <code>V&#42;p</code> <code>&#42;羡</code> <code>&#42;春</code> <code>H&#42;n</code> <code>&#42;爹</code> <code>&#42;强</code> <code>&#42;云</code> <code>&#42;&#42;宇 ×2</code> <code>&#42;&#42;粱</code> <code>&#42;锴</code> <code>&#42;夜</code> <code>F&#42;n</code> <code>&#42;泰</code> <code>&#42;&#42;尘</code> <code>D&#42;R</code> <code>张友遵</code></p>

#### Tea Supporters · Tier 2 ($6+) (76)

<p><code>&#42;聖</code> <code>&#42;蛟</code> <code>2&#42;5</code> <code>&#42;刚</code> <code>&#42;、</code> <code>&#42;剑</code> <code>&#42;科</code> <code>&#42;流</code> <code>&#42;虎</code> <code>&#42;&#42;臻</code> <code>&#42;鸣</code> <code>&#42;尧 ×2</code> <code>Z&#42;F</code> <code>&#42;伞</code> <code>&#42;念 ×2</code> <code>^&#42;^</code> <code>&#42;炳</code> <code>&#42;波</code> <code>&#42;凯</code> <code>&#42;手</code> <code>&#42;. ×2</code> <code>&#42;弦</code> <code>&#42;姆</code> <code>&#42;儿</code> <code>&#42;根</code> <code>&#42;盖 ×2</code> <code>&#42;🐍</code> <code>&#42;🐯</code> <code>&#42;良</code> <code>&#42; ×2</code> <code>&#42;虾</code> <code>&#42;人 ×2</code> <code>&#42;毅</code> <code>&#42;稳</code> <code>&#42;任</code> <code>&#42;西</code> <code>甄宇晨</code> <code>&#42;&#42;波</code> <code>&#42;醜</code> <code>&#42;&#42;群</code> <code>&#42;伟</code> <code>F&#42;o</code> <code>&#42;我</code> <code>&#42;限</code> <code>&#42;楼</code> <code>&#42;了 ×2</code> <code>&#42;&#42;举</code> <code>&#42;&#42;坚</code> <code>&#42;&#42;聪</code> <code>B&#42;u</code> <code>b&#42;a</code> <code>p&#42;l</code> <code>&#42;翔</code> <code>&#42;笑</code> <code>&#42;&#42;元</code> <code>&#42;鸭</code> <code>&#42;嵩</code> <code>&#42;瑞</code> <code>&#42;心</code> <code>&#42;蝉</code> <code>&#42;城</code> <code>&#42;君 ×2</code> <code>&#42;坤</code> <code>&#42;&#42;伟</code> <code>c&#42;</code> <code>&#42;鸿</code> <code>&#42;德</code> <code>&#42;Q</code> <code>&#42;菜</code> <code>&#42;格</code> <code>&#42;枫</code> <code>&#42;信</code> <code>&#42;栋</code> <code>&#42;&#42;越</code> <code>&#42;日</code> <code>&#42;&#42;彬</code></p>

#### Kind Supporters · Tier 1 ($1+) (150)

<p><code>O&#42;g</code> <code>摆&#42;5</code> <code>F&#42;h</code> <code>&#42;士</code> <code>&#42;朋</code> <code>y&#42;h</code> <code>S&#42;u</code> <code>&#42;&#42;益</code> <code>Q&#42;o</code> <code>&#42;&#42;言</code> <code>&#42;历</code> <code>&#42;照</code> <code>德&#42;7</code> <code>&#42;灼</code> <code>&#42;闹</code> <code>&#42;杰</code> <code>&#42;富</code> <code>&#42;响</code> <code>&#42;U</code> <code>&#42;头 ×2</code> <code>&#42;&#42;泉</code> <code>&#42;牛</code> <code>&#42;锁</code> <code>B&#42;. ×2</code> <code>&#42;违</code> <code>y&#42;l</code> <code>&#42;卜</code> <code>&#42;二</code> <code>&#42;文</code> <code>&#42;😎</code> <code>&#42;&#42;强</code> <code>李&#42;u</code> <code>h&#42;l</code> <code>S&#42;F</code> <code>&#42;庄</code> <code>&#42;辰</code> <code>&#42;辛</code> <code>&#42;洋</code> <code>&#42;y</code> <code>&#42;海</code> <code>&#42;佳</code> <code>&#42;磊</code> <code>S&#42;h</code> <code>&#42;瘋</code> <code>&#42;鸿</code> <code>&#42;&#42;明</code> <code>&#42;馍</code> <code>&#42;睡</code> <code>&#42;翼</code> <code>&#42;邢</code> <code>K&#42;n</code> <code>&#42;&#42;博</code> <code>&#42;&#42;农</code> <code>&#42;🍋</code> <code>&#42;呆</code> <code>&#42;默</code> <code>&#42;维</code> <code>&#42;羽</code> <code>Anonymous</code> <code>&#42;蒙</code> <code>&#42;豆</code> <code>&#42;江</code> <code>&#42;&#42;静</code> <code>T&#42;w</code> <code>&#42;🍊</code> <code>Anonymous</code> <code>中&#42;9</code> <code>&#42;曹</code> <code>能&#42;5</code> <code>王小宝</code> <code>&#42;成</code> <code>&#42;冯</code> <code>&#42;见</code> <code>&#42;&#42;巍</code> <code>&#42;&#42;欢</code> <code>&#42;&#42;玮</code> <code>&#42;尘</code> <code>&#42;呼</code> <code>&#42;&#42;文</code> <code>&#42;&#42;毅</code> <code>X&#42;.</code> <code>&#42;&#42;超</code> <code>&#42;贾</code> <code>&#42;杨</code> <code>l&#42;n</code> <code>&#42;勳</code> <code>&#42;&#42;泽</code> <code>&#42;🐵</code> <code>&#42;铁</code> <code>&#42;仁</code> <code>&#42;痕</code> <code>L&#42;M</code> <code>&#42;法</code> <code>M&#42;e</code> <code>&#42;&#42;林</code> <code>H&#42;g</code> <code>&#42;基 ×2</code> <code>&#42;妄</code> <code>&#42;白</code> <code>T&#42;a</code> <code>&#42;🚀</code> <code>&#42;&#42;军</code> <code>t&#42;o</code> <code>&#42;高 ×4</code> <code>&#42;&#42;庆 ×2</code> <code>N&#42;h</code> <code>R&#42;e</code> <code>&#42;铖</code> <code>&#42;&#42;杨</code> <code>&#42;台</code> <code>&#42;尔</code> <code>&#42;南</code> <code>H&#42;H</code> <code>{&#42;}</code> <code>&#42;&#42;飞</code> <code>&#42;钢</code> <code>&#42;宁</code> <code>&#42;波</code> <code>&#42;夫</code> <code>&#42;开</code> <code>&#42;郡</code> <code>&#42;&#42;儒</code> <code>A&#42;</code> <code>&#42;丽</code> <code>&#42;T</code> <code>&#42;黄</code> <code>v&#42;r</code> <code>&#42;風</code> <code>&#42;&#42;在</code> <code>&#42;&#42;柱</code> <code>m&#42;c</code> <code>&#42;糜</code> <code>&#42;研</code> <code>&#42;森</code> <code>&#42;舟</code> <code>F&#42;H</code> <code>&#42;晨</code> <code>I&#42;g</code> <code>&#42;&#42;涛</code> <code>&#42;&#36;</code> <code>&#42;分</code> <code>&#42;戌</code> <code>&#42;柯</code> <code>&#42;&#42;捷</code> <code>I&#42;&#42;G</code> <code>&#42;&#42;龙</code> <code>&#42;落</code> <code>F&#42;a</code> <code>I&#42;G</code> <code>M&#42;k</code></p>

</details>

<p align="center"><sub>331 supporters (including 331 from the JYX2 development era) · Last synced: 2026-12-21 · <a href="./DONORS.md">View full donor wall</a></sub></p>
<!-- DONORS:END -->

---

## Licensing & Community

> [!IMPORTANT]
> **Community Pledge**: Apart from voluntary enthusiast donations, this project generates zero commercial revenue through any channel. All source code, assets, and builds are strictly for non-commercial learning and community exchange. Using project art/assets outside this project and its MODs without permission (even non-commercially) is strictly prohibited; violators are listed on the [Hall of Shame](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C).

- **Licenses**: The code and resources of this project are governed by the [project license](./LICENSE): they may not be used without this project's public authorization, and any unauthorized commercial use is strictly prohibited. Some directories and assets are additionally covered by the [Community Asset License for JYX2](./COMMUNITY_LICENSE_FOR_JYX2).
- **Community & Links**: [Contributing Guide](./CONTRIBUTING.md) · [Asset Authorization List](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [GitHub Sponsors](https://github.com/sponsors/chenggongchina) · [Afdian](https://ifdian.net/a/jynew) · [Donors Wall](./DONORS.md) · [Donate](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [Art Source `jynew_art`](https://github.com/jynew/jynew_art) · [Player Forum](https://tiexuedanxin.net/forum-38290-1.html) · [Contact Us](mailto:jy_remastered@163.com)
