[English](./README.md) · [简体中文](./README.zh-CN.md) · **繁體中文** · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# 《群俠傳，啟動！》 · 武俠 RPG 內容平台與「俠啟STUDIO」編輯器

**`jyx3/`** 是 `jynew` 專案的**唯一活躍工作空間**，承載附所見即所得編輯器的武俠 RPG 內容平台，在瀏覽器與 Rust 輕量端（Tauri v2）中 **1:1 復刻已封存的 `jyx2`（金庸群俠傳 3D 復刻版 & 渡城殘魂傳 & 無限肉鴿武俠）** 的全部體驗，同時面向人類開發者與 AI Agent 深度最佳化。

## 核心特性

- **1:1 復刻 `jyx2` 全部 3D 實景、角色動畫、武器掛點、武學特效與劇情內容**
  - **離線實景與資源擷取管線**：從唯讀歸檔 [`../jyx2/`](../docs/JYX2_ARCHIVE.md) 離線擷取 `146+` 個 Unity 3D 場景與 NavMesh（`export:jyx2-3d`）、`98` 套粒子/網格 3D 武學特效（`export:vfx`）、角色武器掛點與 FBX 模型（`export:weapons`）以及立繪、道具圖示、分 MOD 獨立 MP3 音庫、UI 與原版腳本（`import:jyx2`）。
  - **模組化 Three.js 3D 引擎（`src/engine/`）**：由 [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts) 編排，涵蓋 [`NativeMaterialSystem.ts`](src/engine/pipeline/NativeMaterialSystem.ts)（15 種 JYX2 著色模式）、[`NativeTerrainSystem.ts`](src/engine/pipeline/NativeTerrainSystem.ts)（8 層 GPU 地形 Splatting 與可雕刻地形）、[`WeaponMountManager.ts`](src/engine/character/WeaponMountManager.ts)、[`Jyx2VfxPlayer.ts`](src/engine/battle/Jyx2VfxPlayer.ts) 與自適應 DRS 渲染。
  - **TypeScript 5 分層 MOD SDK + EventGraph**：內建 `defineMod` TypeScript SDK（50 項強型別 Hook、宣告式自訂 UI 面板、`sdk.i18n`），並支援 21 種節點的視覺化 `EventGraph` 劇情圖與舊版 JYX2 Lua 離線遷移。
- **全量多語系（i18n）架構**
  - 零外部依賴的純核心多語系引擎（`src/core/i18n/`），完整支援 **简体中文（`zh-CN`）、繁體中文（`zh-TW`）、English（`en`）、日本語（`ja`）、한국어（`ko`）**。
  - 啟動時依作業系統 / 瀏覽器 / Tauri 語系自動初始化切換，支援依語系動態分包載入、免重新整理即時切換，並開放 MOD 層級 `locales/` 目錄與 `sdk.i18n`。
- **MOD 應用商城 & 停靠式所見即所得（WYSIWYG）MOD 工坊（俠啟STUDIO）**
  - 支援內建資料來源、遠端 HTTP(S) `catalog.json` 訂閱、PC 端 Steam 創意工坊、線上唯讀 MOD 一鍵複製為本地多檔案工作區（`local-mods/`）、可自由停靠分屏的多面板 IDE、全模組復原/重做與一鍵 **▶ 即時試玩**。
- **AI 原生架構 + 漸進式文件 + 多端輕量殼（Tauri v2）**
  - 純核心邏輯（`src/core/`）與渲染徹底解耦，提供 Zod 強型別驗證、自動匯出 [`schemas/mod.schema.json`](schemas/mod.schema.json)、64+ 組 Vitest 單元測試與本地 MOD 自動產生獨立 `AGENTS.md` + `ai/ai-context.json`。

## 快速開始

```bash
cd jyx3
pnpm install
pnpm run import:jyx2         # 同步立繪、分 MOD 音庫、UI、腳本並產生 public/mods/*.json
pnpm dev                     # 啟動開發伺服器，造訪 http://localhost:1420
```

## 常用建置與驗證指令

**連線範例** [江湖棋局](docs/AUTOCHESS_VISUAL_DESIGN.md) 支援 2–8 人對弈。首輪從同一組隨機俠客中四選一，俠客和武功均從 1 級開始。之後可以招人升星、買神兵祕笈，或存錢賺利息、升級商店。網頁與 Steam 各有獨立大廳，由亞服計算戰鬥與排名。[連線模組](docs/MULTIPLAYER_MOD_MODULE.md) 示範如何開房、加入、重新連線和播放戰報。

`pnpm run build:local` → Steam (`sample`, `roguelike`, `autochess`)

`pnpm run build:all` → Web (`sample`, `roguelike`, `jyx2`, `autochess`)

```bash
pnpm run typecheck                                # TypeScript 嚴格檢查
pnpm test                                         # 執行全部 Vitest 單元測試
pnpm run validate:mod                             # 驗證預設或指定 MOD / 本地專案目錄
pnpm run export:schema                            # 重新匯出 schemas/mod.schema.json
pnpm run generate:sdk-dts                         # 重新產生 src/sdk/generatedSdkDts.ts
pnpm run build                                    # 預設打包（sample + autochess）
pnpm run build:roguelike                          # 打包：sample + roguelike
pnpm run build:all                                # 全量打包：sample + roguelike + jyx2 + autochess
pnpm run optimize:dist                            # Plan-A Web 打包壓縮（Meshopt + WebP + FFmpeg）
```

## 第三方開源元件與致謝

本專案由 **`jynew`** 維護，建置與執行依賴以下第三方開源元件（同步展示於編輯器 **「說明 → 編輯器資訊」** 與標題畫面 **「版本資訊」**，由 [`src/core/meta/openSourceCredits.ts`](src/core/meta/openSourceCredits.ts) 統一管理）：

| 分類 | 元件 | 授權 | 用途 |
| :--- | :--- | :--- | :--- |
| 執行期/引擎 | **[Three.js](https://threejs.org/)** (`three`) | MIT | 3D 場景渲染、著色器材質、骨骼動畫、粒子特效與 Gizmo |
| 執行期/UI | **[React](https://react.dev/)** (`react`, `react-dom`, `scheduler`) | MIT | 遊戲介面、MOD 商城與創作工坊 UI 框架 |
| 編輯器表格 | **[AG Grid Community](https://www.ag-grid.com/)** (`ag-grid-community`, `ag-grid-react`) | MIT | 設定表開源可編輯試算表引擎 |
| 腳本 IDE | **[Monaco Editor](https://github.com/microsoft/monaco-editor)** (`monaco-editor`) | MIT | 內建 VS Code 同款 TypeScript 腳本編輯器與語言服務 |
| 腳本執行期 | **[Sucrase](https://github.com/alangpierce/sucrase)** (`sucrase`) | MIT | 瀏覽器端 TypeScript MOD 腳本即時轉譯與執行 |
| 狀態管理 | **[Zustand](https://github.com/pmndrs/zustand)** (`zustand`) | MIT | 遊戲、編輯器、停靠版面與 MOD 商城狀態管理 |
| 資料驗證 | **[Zod](https://zod.dev/)** (`zod`) | MIT | MOD Schema 定義、跨表參照驗證與 JSON Schema 匯出 |
| 圖示庫 | **[Lucide Icons](https://lucide.dev/)** (`lucide-react`) | ISC | 編輯器與介面向量圖示庫 |
| 跨端輕量殼 | **[Tauri v2 & Serde](https://v2.tauri.app/)** (`@tauri-apps/api`, `tauri`, `tauri-plugin-opener`, `serde`, `serde_json`) | Apache-2.0 OR MIT | 桌面與行動端原生殼及本地工作區 IPC |
| 本地網路 | **[reqwest](https://github.com/seanmonstar/reqwest)** (`reqwest`) | Apache-2.0 OR MIT | PC 本地端 Steam 創意工坊中繼資料查詢與目錄同步 HTTPS 客戶端 |
| 工具鏈 | **[TypeScript](https://www.typescriptlang.org/)** (`Apache-2.0`) · **[Vite](https://vite.dev/)** (`MIT`) · **[Tailwind CSS](https://tailwindcss.com/)** (`MIT`) · **[Vitest](https://vitest.dev/)** (`MIT`) · **[tsx](https://tsx.hirok.io/)** (`MIT`) · **[Wasmoon](https://github.com/ceifa/wasmoon)** (`MIT`) · **[meshoptimizer](https://github.com/zeux/meshoptimizer)** (`MIT`) · **[sharp](https://sharp.pixelplumbing.com/)** (`Apache-2.0`) · **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** (`GPL-3.0-or-later`，僅離線建置轉碼使用) | 見左 | 型別檢查、打包建置、樣式、測試與離線資產壓縮轉碼管線 |
