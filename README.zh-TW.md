<div align="center">

[English](./README.md) · [简体中文](./README.zh-CN.md) · **繁體中文** · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# 《群俠傳，啟動！》

**武俠 RPG 內容平台 · 內建「俠啟STUDIO」編輯器**

<br/>

<a href="https://jynew.github.io/jynew/"><img src="./docs/images/readme/play-zh-TW.svg" alt="線上遊玩" width="270" /></a>
<a href="https://jynew.github.io/jynew/#/editor/xiastart-roguelike"><img src="./docs/images/readme/studio-zh-TW.svg" alt="俠啟STUDIO 線上編輯" width="270" /></a>
<a href="https://store.steampowered.com/app/2098790/"><img src="./docs/images/readme/steam-zh-TW.svg" alt="Steam 下載" width="270" /></a>

[![活躍專案](https://img.shields.io/badge/%F0%9F%9A%80_%E6%B4%BB%E8%BA%8D%E5%B0%88%E6%A1%88-jyx3%2F-16a34a?style=for-the-badge)](./jyx3/README.zh-TW.md)
[![歷史歸檔](https://img.shields.io/badge/%F0%9F%93%9C_%E6%AD%B7%E5%8F%B2%E7%89%88%E6%9C%AC-jyx2%2F_(Unity_%E5%B0%81%E5%AD%98)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%E5%B0%88%E6%A1%88%E6%8E%88%E6%AC%8A%E5%8D%94%E8%AD%B0_%2B_%E7%A4%BE%E7%BE%A4%E7%B4%A0%E6%9D%90%E5%8D%94%E8%AD%B0-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub Sponsors](https://img.shields.io/badge/%E8%B4%8A%E5%8A%A9%E5%B0%88%E6%A1%88-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/chenggongchina)
[![愛發電](https://img.shields.io/badge/%E7%84%A1%E5%84%9F%E6%8D%90%E8%B4%88-%E6%84%9B%E7%99%BC%E9%9B%BB-b91c1c)](https://ifdian.net/a/jynew)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

<br/>

[內建模組](#內建四大官方模組) · [俠啟STUDIO](#俠啟studio) · [技術架構](#技術架構) · [快速開始](#快速開始) · [歷史版本](#歷史版本-jyx2) · [文件導覽](#文件導覽) · [開源致謝](#第三方開源元件與致謝)

</div>

---

**《群俠傳，啟動！》（`jynew`）** 是一款免費、純粹用愛發電的 **武俠 RPG 內容平台（附編輯器）**，致敬經典 DOS 遊戲《金庸群俠傳》。

專案基於 **Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** 全面重構，在瀏覽器與跨平台輕應用中 1:1 復刻初代 Unity 完結版（`jyx2`）的全部 3D 實景、角色武學與劇情，內建官方所見即所得創作套件 **「俠啟STUDIO」**，並完整支援 **简体中文、繁體中文、English、日本語、한국어** 多語系介面（依作業系統語言自動初始化切換），為全球玩家、MOD 作者與 AI 協作開發打造現代武俠生態。

> [!TIP]
> **零安裝線上試玩**：無需下載客戶端或安裝 Unity，直接開啟 **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** 即可暢玩全部內建 3D 武俠模組。

---

## 內建四大官方模組

網頁版提供下列四個模組。Steam 預設內建《渡城殘魂傳》《無限肉鴿武俠 DEMO》和《江湖棋局》。

### 1. 《金庸群俠傳 3D 復刻版》 `jyx2-remake`

原作 **河洛工作室**《金庸群俠傳》。1:1 復刻開放江湖體驗，涵蓋 **85 處 3D 實景與大地圖**、**320 位俠客**、**98 門武功特效**、**203 種道具秘笈**、**140 場戰棋**、**1,020+ 段劇情** 與經典 **14 本天書主線**。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="金庸群俠傳 3D 復刻版 官方主視覺" width="100%" /><br/>
      <sub><b>官方主視覺</b><br/>原作者：河洛工作室 · 水墨群俠重繪</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D 江湖大地圖（武當派地標）" width="100%" /><br/>
      <sub><b>3D 江湖大地圖</b><br/>貼地門派地標、高解析地形與水墨探索 HUD</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="河洛客棧 3D 實景探索" width="100%" /><br/>
      <sub><b>河洛客棧 · 夜景實景</b><br/>暖光燈籠光照、螢火粒子與卡通描邊角色</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="武當派 3D 實景" width="100%" /><br/>
      <sub><b>武當派 · 日景實景</b><br/>石橋地形貼合、飄落花瓣與即時陰影</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="雪原松林 3D 戰棋戰鬥（鬥胡斐）" width="100%" /><br/>
      <sub><b>雪原戰棋 · 鬥胡斐</b><br/>水墨戰棋 HUD、飄雪氛圍與敵方範圍預覽</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-liupai-vfx.webp" alt="光明頂 24 人大規模 3D 戰棋混戰與武學特效（決戰六派）" width="100%" /><br/>
      <sub><b>光明頂 24 人混戰 · 決戰六派</b><br/>六俠對陣六大門派、3D 武器掛點與即時武學特效</sub>
    </td>
  </tr>
</table>

### 2. 《渡城殘魂傳》 `jyx2-sample-ducheng`

官方預設原創懸疑武俠範例（3–4 小時主線）：扮演靈魂附身小乞丐的莫橋山莊掌門 **莫穿林**，於七日內穿梭 **21 處 3D 實景**、結交隊友、習得武學並揭開死亡真相（含多結局、**249 段劇情** 與獨立配樂庫）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="渡城殘魂傳 主視覺海報" width="100%" /><br/>
      <sub><b>官方主視覺</b><br/>莫橋遺恨 · 七日破局</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="渡城殘魂傳 實景劇情與對話" width="100%" /><br/>
      <sub><b>莫穿林居 · 實景劇情</b><br/>靈魂半透明著色器與宣紙水墨立繪對話視窗</sub>
    </td>
  </tr>
</table>

### 3. 《無限肉鴿武俠 DEMO》 `xiastart-roguelike`

無名山谷自動戰棋爬塔構築模組：含 **26 套戰境**、**320 俠客池** 與 **98 門武學**；內建由純 TypeScript MOD 擴充驅動的 **北丑三選一翻牌抽卡** 與 **「無名谷 · 氣運閣」** 跨周目水墨成就面板。

<p align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="無限肉鴿武俠 DEMO 官方海報" width="100%" /><br/>
  <sub><b>《無限肉鴿武俠 DEMO》官方主視覺</b> · 百將構築 · 無盡爬塔 · 自動戰棋試煉</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="無限肉鴿武俠 怪人三選一抽卡" width="100%" /><br/>
      <sub><b>北丑戰後三選一抽卡</b><br/>MOD 宣告式自訂 UI：神兵 / 秘笈 / 豪俠三擇一</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="無限肉鴿武俠 氣運閣水墨成就面板" width="100%" /><br/>
      <sub><b>無名谷 · 氣運閣</b><br/>自訂資料表驅動的宣紙水墨成就與統計畫卷</sub>
    </td>
  </tr>
</table>

### 4. 《江湖棋局·連線自走棋》 `jianghu-auto-chess`

**2–8 人線上對弈**。在首頁選擇「江湖棋局」→「進入遊戲」→「連線大廳」，開房或加入後準備。首輪從同一組隨機俠客中四選一，玩家可以選到同一人。每名俠客和自帶武功都從 1 級開始。

每輪有 **55 秒備戰**。從第 2 輪起，所有人看到相同的俠客、神兵和祕笈，各自購買，互不搶貨。再次招募同一名俠客就能升星。你可以存銀兩賺利息，或升級商店，最多派 4 人上陣。鎖定陣容後觀看 3D 戰棋交鋒。聲望歸零即淘汰，亞服最多在 10 輪內決定排名。

![Jianghu Auto Chess](./jyx3/public/assets/mods/autochess-banner.webp)

<table>
  <tr>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-draft.webp" alt="四選一決定首發俠客" width="100%" /><br/><sub>四選一決定首發俠客</sub></td>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-battle.webp" alt="3D 戰棋自動交鋒" width="100%" /><br/><sub>3D 戰棋自動交鋒</sub></td>
  </tr>
</table>

網頁與 Steam 使用獨立大廳。Steam 玩家須各自登入不同帳號。斷線後可從大廳選擇「重回棋局」。

[開啟網頁版](https://jynew.github.io/jynew/#/title/jianghu-auto-chess) · [玩法與實機截圖](./jyx3/docs/AUTOCHESS_VISUAL_DESIGN.md) · [模組原始碼](./jyx3/builtin-mods/jianghu-auto-chess) · [重用連線模組](./jyx3/docs/MULTIPLAYER_MOD_MODULE.md)

---

## 俠啟STUDIO

**俠啟STUDIO** 是內建於《群俠傳，啟動！》的官方所見即所得（WYSIWYG）3D 武俠創作套件——在首頁點擊 **「製作工具」** 或開啟任意本地專案即可啟動。零 Unity 與商業外掛依賴，支援全模組復原/重做（Undo/Redo）、Zod Schema 即時驗證與一鍵 **▶ 試玩** 往返除錯。

<p align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="俠啟STUDIO 官方 3D 武俠創作套件總覽" width="100%" /><br/>
  <sub><b>俠啟STUDIO</b> · 官方 3D 武俠 MOD 創作工作台</sub>
</p>

### 六大核心能力

| 模組 | 核心特性 |
| :--- | :--- |
| **01 · AI 友善專案** | 線上 MOD 一鍵複製為本地多檔案專案，自動產生 `AGENTS.md`、`ai-context.json` 與 `.jyx3/jyx3.d.ts`，支援磁碟重新載入 |
| **02 · 3D 實景編輯** | Unity 風格六面板停靠工作台與 5 套版面預設；支援原件無損覆寫、可行走區域筆刷、8 層 GPU 地形雕刻與即時光影後處理 |
| **03 · 戰棋沙盤編輯** | 於實景中直接塗刷可走格 / 障礙格 / 敵我出生點，支援原版格網匯入、空間對齊與一鍵 `6v6` 自動布陣 |
| **04 · TypeScript 5 IDE** | 內建 Monaco 編輯器與 `defineMod` 分層 SDK，開放 **50 項強型別 Hook**、宣告式 UI 面板與靜態/沙盒雙重驗證 |
| **05 · AG Grid 全量配表** | 整合角色/武學/道具/戰鬥/商店 5 張內建表與自訂資料表，支援表格直編、Excel 互通及 `CSV / ZIP` 批次同步 |
| **06 · 資產中心與發布** | 一站式管理 **933+ 項** 3D/特效/立繪/音庫資產；整合 16:9 封面視覺工作室與 PC 端 **Steam 創意工坊** 發布 |

### 實機工作台截圖

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="俠啟STUDIO 3D 實景編輯器" width="100%" /><br/>
      <sub><b>3D 實景工作台</b><br/>多停靠面板、實景拾取與即時光照後處理</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="俠啟STUDIO 3D 戰棋沙盤編輯器" width="100%" /><br/>
      <sub><b>3D 戰棋沙盤編輯器</b><br/>實景格網刷塗、原版格網匯入與自動 6v6 布陣</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="俠啟STUDIO Monaco TypeScript 5 腳本工作區" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 腳本工作區</b><br/><code>defineMod</code> 分層 SDK、50 項 Hook 與沙盒試跑驗證</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="俠啟STUDIO 遊戲邏輯設定中心（AG Grid）" width="100%" /><br/>
      <sub><b>遊戲邏輯設定中心（AG Grid）</b><br/>內建核心表 + 自訂資料表、Excel 互通與 CSV/ZIP 同步</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="俠啟STUDIO 全量資產中心" width="100%" /><br/>
      <sub><b>全量資產中心（933+）</b><br/>3D 模型 / 98 套戰鬥特效 / 立繪 / 音庫統一預覽與匯入</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="俠啟STUDIO 專案設定與封面工作室" width="100%" /><br/>
      <sub><b>專案設定與封面工作室</b><br/>MOD 中繼資料、16:9 封面視覺預覽與 Schema 即時診斷</sub>
    </td>
  </tr>
</table>

---

## 技術架構

```mermaid
flowchart LR
  Sources["MOD 資料來源<br/>內建 · Steam · 遠端 · 本地"] --> Store["Zustand 狀態層<br/>mod / game / editor"]
  Store --> UI["React 19 + Tailwind v4<br/>商城 · 實機 · 俠啟STUDIO"]
  Store --> Core["src/core 無頭核心<br/>Zod · 戰棋 · TS5 SDK · i18n"]
  Store --> Engine["src/engine 3D 引擎<br/>Three.js · 地形 · VFX"]
  Store --> Platform["src/platform 跨端層<br/>Web · Tauri v2 (Rust)"]
```

- **純核心邏輯解耦**：`jyx3/src/core/` 零渲染與 DOM 依賴，以 Zod 作為唯一事實來源自動匯出 [`mod.schema.json`](./jyx3/schemas/mod.schema.json)，覆蓋 **64+ 組 Vitest 自動化測試**。
- **全量多語系（i18n）架構**：零外部依賴的純核心多語系引擎，完整支援 **简体中文、繁體中文、English、日本語、한국어**，啟動時自動偵測作業系統/瀏覽器/Tauri 語系並按需分包載入，同步開放 MOD 層級 `locales/` 與 `sdk.i18n`。
- **AI 原生多檔案 MOD 規範**：本地專案自動拆分為 `mod.manifest.json`、`data/`、`scenes/`、`events/`、`scripts/**/*.ts`、`locales/` 與 `assets/`，搭配 `pnpm run mod:project apply-patch` 執行經 Schema 驗證的增量修改。
- **跨端輕量化發佈**：支援 GitHub Pages / Cloudflare Pages 靜態 Web 部署（Plan-A 壓縮）與 Tauri v2 原生輕量端（Win / macOS / Linux / Android / iOS）。

<details>
<summary><b>展開檢視：初代 <code>jyx2</code>（Unity 封存版）vs <code>jyx3</code> 演進對比</b></summary>
<br/>

| 維度 | 初代 `jyx2`（歷史封存版） | `jyx3`（目前唯一活躍版本） |
| :--- | :--- | :--- |
| **底層技術棧** | Unity 2022.3 LTS (C# / UGUI / xLua) | **Three.js + React 19 + TypeScript 5 + Monaco / AG Grid + Tauri v2** |
| **遊玩方式** | 下載安裝原生客戶端（Steam / TapTap / App Store） | **瀏覽器零安裝即點即玩** + **PC / 行動端輕量原生殼** |
| **MOD 創作工具** | Unity Editor + 商業外掛（Odin Inspector 等） | **內建「俠啟STUDIO」3D 創作套件**（零商業外掛依賴） |
| **腳本與擴充** | xLua + ScriptableObject | **TypeScript 5 分層 SDK（50 項 Hook / 宣告式 UI / 多語系）+ 原版 Lua 遷移** |
| **資產與包體** | AssetBundle 整包分發 | **離線 1:1 擷取復用 + Plan-A 壓縮（Meshopt + WebP + FFmpeg）** |
| **AI 協作與測試** | Unity 場景 YAML / 強引擎耦合 | **無頭核心 + Zod Schema + 64+ 組單元測試 + 自動產生 `AGENTS.md`** |
| **維護狀態** | 🔒 已完結並封存唯讀（[`jyx2/README.md`](./jyx2/README.md)） | 🚀 唯一活躍工作空間（[`jyx3/`](./jyx3/)） |

</details>

---

## 快速開始

所有活躍開發與指令均在 [`jyx3/`](./jyx3/) 目錄下執行：

```bash
# 1. 複製儲存庫並啟用 jyx2 唯讀提交守衛
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. 進入活躍工作空間並安裝依賴
cd jyx3
pnpm install

# 3. 從唯讀歸檔 ../jyx2/ 離線同步立繪、音庫、UI 與 MOD 資料至 public/
pnpm run import:jyx2

# 4. 啟動開發伺服器（造訪 http://localhost:1420）
pnpm dev
```

> 建議使用 IDE 開啟 [`jyx3.code-workspace`](./jyx3.code-workspace)，儲存庫根目錄亦已透過 [`.vscode/settings.json`](./.vscode/settings.json) 自動保護 `jyx2/**` 唯讀。

<details>
<summary><b>展開檢視：常用驗證、資產擷取與多端打包指令</b></summary>
<br/>

```bash
# 於 jyx3/ 下執行
pnpm run typecheck             # TypeScript 嚴格型別檢查
pnpm test                      # 執行全部 Vitest 單元測試
pnpm run validate:mod          # 驗證預設或指定 MOD / 本地專案
pnpm run build                 # 預設打包（sample + autochess）
pnpm run build:all             # 全量打包（sample + roguelike + jyx2 + autochess + Plan-A 壓縮）
pnpm run deploy:pages          # 一鍵發布 Web 成品至 GitHub Pages
pnpm run tauri:dev             # 啟動 Tauri v2 桌面輕端除錯
pnpm run tauri:build           # 打包 Windows / macOS / Linux 原生安裝包

# 如需重新從 ../jyx2/ 離線擷取 3D 實景 / 特效 / 武器模型：
# pnpm run export:jyx2-3d      # 需本機安裝 Unity 2022.3
# pnpm run export:vfx          # 擷取 98 套 3D 粒子/網格武學特效
# pnpm run export:weapons      # 擷取武器掛點與 FBX 模型
```

跨端打包（Android / iOS）與 Web 部署細節請參閱 [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) 與 [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md)。

</details>

<details>
<summary><b>展開檢視：儲存庫目錄結構</b></summary>
<br/>

```text
jynew/
├── jyx3/                       # [唯一活躍工作空間] 引擎、MOD 商城、俠啟STUDIO 與 Tauri v2 輕端
│   ├── src/                    #   core (無頭核心/多語系) / engine (Three.js) / store / platform / ui / assets
│   ├── scripts/                #   離線資產擷取、MOD 驗證、AI 專案 CLI 與 Plan-A 壓縮管線
│   ├── schemas/                #   自動匯出的 JSON Schema (mod.schema.json)
│   ├── src-tauri/              #   Rust + Tauri v2 多端輕端殼與本地專案 IPC
│   ├── local-mods/             #   本地多檔案 AI 友善 MOD 工作區（git-ignored）
│   ├── docs/                   #   專題技術文件
│   └── AGENTS.md               #   Level 1：工作空間 AI 開發者指南
├── jyx2/                       # [歷史封存唯讀] 初代 Unity 2022.3 LTS 完結版（對照參考與離線擷取來源）
├── docs/
│   ├── JYX2_ARCHIVE.md         #   jyx2 封存說明與 1:1 唯讀對照索引
│   └── images/jyx3/            #   首頁實機展示截圖
├── AGENTS.md                   # Level 0：儲存庫級 AI 入口規則與漸進式文件導覽
├── jyx3.code-workspace         # 聚焦 jyx3/ 的 IDE 工作區設定
├── LICENSE                     # 專案授權協議（需授權使用）
└── COMMUNITY_LICENSE_FOR_JYX2/ # 補充的社群素材協議
```

</details>

---

## 歷史版本 (jyx2)

> [!NOTE]
> 在《群俠傳，啟動！》誕生之前，基於 **Unity 2022.3 LTS** 的初代版本 **`jyx2`** 凝聚了社群數年心血，現已**正式完結並封存為唯讀歸檔**，作為專案的歷史基石持續為《群俠傳，啟動！》提供 1:1 玩法對照與離線資產擷取來源。

| 歷史入口 | 說明 |
| :--- | :--- |
| **[`jyx2/README.md`](./jyx2/README.md)** | 原版 `jyx2` 完整歷史首頁（中英雙語），含原版截圖、已完結清單與歷史玩家社群 |
| **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | `jyx2/` 封存說明及 C# 玩法 / 戰棋 / xLua / UGUI / MOD 資產 1:1 唯讀對照表 |
| **初代歷史發行管道** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store（非中國大陸區）](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [歷史包體 Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| **初代歷史參考與美術原始檔** | [飛書開發者手冊](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [影片教學](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [美術原始檔 `jynew_art`](https://github.com/jynew/jynew_art) |

---

## 文件導覽

儲存庫採用 **Level 0 → Level 1 → Level 2** 漸進式文件結構，方便人類開發者與 AI Agent 依需求查閱：

| 層級 | 文件 | 適用情境 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | 儲存庫邊界、`jyx2/` 唯讀封存規則與 AI 任務路由 |
| **Level 1** | [`jyx3/README.zh-TW.md`](./jyx3/README.zh-TW.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | 《群俠傳，啟動！》上手指南、模組分層與擴充配方 |
| **Level 2** | [`CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) · [`MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | RPG / 戰棋核心、腳本事件、存檔隔離與 MOD Schema |
| **Level 2** | [`ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) · [`ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | Three.js 材質/地形/VFX 與離線資產擷取壓縮管線 |
| **Level 2** | [`EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) · [`TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | MOD 商城、俠啟STUDIO、本地專案與自動化測試規範 |
| **Level 2** | [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | Web 靜態部署與 PC / Android / iOS（Tauri v2）打包 |

---

## 第三方開源元件與致謝

《群俠傳，啟動！》（`jynew`）基於以下優秀開源專案建構，衷心感謝各位原作者與社群貢獻者。全部署名由 [`openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts) 統一維護，並同步展示於編輯器 **「說明 → 編輯器資訊」** 與遊戲標題畫面 **「版本資訊」**。

### 核心執行期與編輯器

| 元件 | 套件名稱 | 授權 | 用途 |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3D 場景渲染、著色器、骨骼動畫、粒子特效與 Gizmo |
| **[React](https://react.dev/)** | `react` / `react-dom` | MIT | 遊戲實機 UI、MOD 應用商城與俠啟STUDIO 介面框架 |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | 遊戲邏輯設定中心可編輯試算表引擎 |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | 內建 VS Code 同款 TypeScript 腳本 IDE 與智慧自動補全 |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | 瀏覽器端輕量化 TypeScript MOD 腳本即時轉譯執行期 |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | 遊戲執行期、編輯器復原/重做、停靠版面與商城狀態管理 |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD Schema 定義、跨表參照驗證與 JSON Schema 匯出 |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | 編輯器工具列、選單列與介面向量圖示庫 |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | 桌面與行動端原生輕端殼及本地專案 IPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | PC 本地端 Steam 創意工坊中繼資料查詢與目錄同步 |

### 建置、測試與離線資產工具鏈

| 元件 | 套件名稱 | 授權 | 用途 |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | 全專案靜態型別檢查、SDK 型別產生與腳本編譯驗證 |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | 本地開發伺服器、HMR 熱更新與正式分包建置 |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | 編輯器與介面原子化 CSS 樣式系統 |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | 無頭核心領域邏輯與 3D 引擎自動化單元測試框架 |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | 離線 CLI 工具、MOD 驗證與資產擷取管線執行器 |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM 虛擬機（舊版 JYX2 Lua 離線遷移對照） |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | 離線 Web 發佈 Plan-A 3D GLB 模型網格壓縮最佳化 |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | 離線貼圖、立繪與封面圖片 WebP 壓縮轉換 |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | 離線建置期 BGM/SFX 音訊轉碼（不打包進執行期產物） |

---

## 捐贈與支持者名單

本專案核心功能、內建作品與 **俠啟STUDIO** 編輯器永久免費。所有自願無償捐贈均用於專案開發與必要基礎設施維護，支持者名單自動同步展示於此及應用內「關於」頁面。

<!-- DONORS:START -->
<p align="center">
  <a href="https://github.com/sponsors/chenggongchina"><img src="https://img.shields.io/badge/GitHub_Sponsors-GitHub%20Sponsors%EF%BC%88%E6%B5%B7%E5%A4%96%E6%94%AF%E6%8C%81%EF%BC%89-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>
  <a href="https://ifdian.net/a/jynew"><img src="https://img.shields.io/badge/Afdian-%E6%84%9B%E7%99%BC%E9%9B%BB%EF%BC%88%E5%BE%AE%E4%BF%A1%20%2F%20%E6%94%AF%E4%BB%98%E5%AF%B6%EF%BC%89-b91c1c?style=for-the-badge" alt="Afdian" /></a>
</p>

<p align="center"><sub>愛發電與 GitHub Sponsors 新捐贈將透過 GitHub Actions 每 6 小時自動同步展示於此。</sub></p>

<details>
<summary><b>JYX2 開發期間捐款名單（2022-03 ~ 2023-02，共 331 位支持者） — 點擊展開</b></summary>

<p><sub>以下支持者於 JYX2 開發期間（2022-03-24 至 2023-02-02）透過微信 / 支付寶自願捐贈（僅統計捐款者，不含支出）。</sub></p>

#### 特別鳴謝 · Tier 5（￥298+） (1)

<p><code>w&#42;i</code></p>

#### 核心支持 · Tier 4（￥98+） (50)

<p><code>&#42;生</code> <code>S&#42;e ×2</code> <code>&#42;&#42;梁</code> <code>&#42;宇 ×4</code> <code>&#42;超 ×2</code> <code>&#42;&#42;昊</code> <code>&#42;学</code> <code>&#42;浩 ×2</code> <code>&#42;六</code> <code>&#42;龙 ×2</code> <code>A&#42;l</code> <code>s&#42;r</code> <code>&#42;羊</code> <code>&#42;重</code> <code>A&#42;e</code> <code>&#42;） ×2</code> <code>&#42;&#42;晨</code> <code>&#42;鸟</code> <code>&#42;一</code> <code>a&#42;t</code> <code>&#42;員</code> <code>赵壬</code> <code>&#42;星</code> <code>&#42;H</code> <code>&#42;&#42;搏</code> <code>&#42;克 ×2</code> <code>&#42;洛</code> <code>匿名支持者 ×2</code> <code>匿名支持者</code> <code>&#42;&#42;琛</code> <code>&#42;&#42;天</code> <code>&#42;健</code> <code>&#42;畔</code> <code>&#42;晨</code> <code>&#42;鑫</code> <code>H&#42;O</code> <code>&#42;岚</code> <code>&#42;欣</code> <code>&#42;搓</code> <code>k&#42;e</code> <code>&#42;雷</code> <code>&#42;&#42;清</code> <code>&#42;东</code> <code>&#42;哲</code> <code>&#42;誉</code> <code>&#42;&#42;纳</code> <code>&#42;&#42;洋</code> <code>G&#42;o ×2</code> <code>峻秀</code> <code>&#42;快</code></p>

#### 熱心支持 · Tier 3（￥48+） (54)

<p><code>&#42;果</code> <code>&#42;湛</code> <code>&#42;师 ×2</code> <code>&#42;雅 ×2</code> <code>&#42;彪</code> <code>&#42;帆</code> <code>&#42;酱</code> <code>&#42;鱼</code> <code>旭明 ×3</code> <code>&#42;。 ×3</code> <code>&#42;昊</code> <code>&#42;哥 ×2</code> <code>&#42;气</code> <code>0&#42;0</code> <code>&#42;子 ×2</code> <code>&#42;舒</code> <code>&#42;琪</code> <code>&#42;圈</code> <code>匿名支持者</code> <code>&#42;剑</code> <code>c&#42;c</code> <code>V&#42;c</code> <code>&#42;乐 ×2</code> <code>&#42;&#42;宽</code> <code>&#42;月 ×2</code> <code>&#42;车</code> <code>&#42;源 ×3</code> <code>&#42;迪</code> <code>&#42;极</code> <code>&#42;&#39;</code> <code>&#42;奇</code> <code>&#42;胖</code> <code>&#42;少 ×2</code> <code>&#42;蛛</code> <code>O&#42;i</code> <code>&#42;岩</code> <code>&#42;冬</code> <code>&#42;啡</code> <code>V&#42;p</code> <code>&#42;羡</code> <code>&#42;春</code> <code>H&#42;n</code> <code>&#42;爹</code> <code>&#42;强</code> <code>&#42;云</code> <code>&#42;&#42;宇 ×2</code> <code>&#42;&#42;粱</code> <code>&#42;锴</code> <code>&#42;夜</code> <code>F&#42;n</code> <code>&#42;泰</code> <code>&#42;&#42;尘</code> <code>D&#42;R</code> <code>张友遵</code></p>

#### 清茶支持 · Tier 2（￥18+） (76)

<p><code>&#42;聖</code> <code>&#42;蛟</code> <code>2&#42;5</code> <code>&#42;刚</code> <code>&#42;、</code> <code>&#42;剑</code> <code>&#42;科</code> <code>&#42;流</code> <code>&#42;虎</code> <code>&#42;&#42;臻</code> <code>&#42;鸣</code> <code>&#42;尧 ×2</code> <code>Z&#42;F</code> <code>&#42;伞</code> <code>&#42;念 ×2</code> <code>^&#42;^</code> <code>&#42;炳</code> <code>&#42;波</code> <code>&#42;凯</code> <code>&#42;手</code> <code>&#42;. ×2</code> <code>&#42;弦</code> <code>&#42;姆</code> <code>&#42;儿</code> <code>&#42;根</code> <code>&#42;盖 ×2</code> <code>&#42;🐍</code> <code>&#42;🐯</code> <code>&#42;良</code> <code>&#42; ×2</code> <code>&#42;虾</code> <code>&#42;人 ×2</code> <code>&#42;毅</code> <code>&#42;稳</code> <code>&#42;任</code> <code>&#42;西</code> <code>甄宇晨</code> <code>&#42;&#42;波</code> <code>&#42;醜</code> <code>&#42;&#42;群</code> <code>&#42;伟</code> <code>F&#42;o</code> <code>&#42;我</code> <code>&#42;限</code> <code>&#42;楼</code> <code>&#42;了 ×2</code> <code>&#42;&#42;举</code> <code>&#42;&#42;坚</code> <code>&#42;&#42;聪</code> <code>B&#42;u</code> <code>b&#42;a</code> <code>p&#42;l</code> <code>&#42;翔</code> <code>&#42;笑</code> <code>&#42;&#42;元</code> <code>&#42;鸭</code> <code>&#42;嵩</code> <code>&#42;瑞</code> <code>&#42;心</code> <code>&#42;蝉</code> <code>&#42;城</code> <code>&#42;君 ×2</code> <code>&#42;坤</code> <code>&#42;&#42;伟</code> <code>c&#42;</code> <code>&#42;鸿</code> <code>&#42;德</code> <code>&#42;Q</code> <code>&#42;菜</code> <code>&#42;格</code> <code>&#42;枫</code> <code>&#42;信</code> <code>&#42;栋</code> <code>&#42;&#42;越</code> <code>&#42;日</code> <code>&#42;&#42;彬</code></p>

#### 心意支持 · Tier 1（￥6+） (150)

<p><code>O&#42;g</code> <code>摆&#42;5</code> <code>F&#42;h</code> <code>&#42;士</code> <code>&#42;朋</code> <code>y&#42;h</code> <code>S&#42;u</code> <code>&#42;&#42;益</code> <code>Q&#42;o</code> <code>&#42;&#42;言</code> <code>&#42;历</code> <code>&#42;照</code> <code>德&#42;7</code> <code>&#42;灼</code> <code>&#42;闹</code> <code>&#42;杰</code> <code>&#42;富</code> <code>&#42;响</code> <code>&#42;U</code> <code>&#42;头 ×2</code> <code>&#42;&#42;泉</code> <code>&#42;牛</code> <code>&#42;锁</code> <code>B&#42;. ×2</code> <code>&#42;违</code> <code>y&#42;l</code> <code>&#42;卜</code> <code>&#42;二</code> <code>&#42;文</code> <code>&#42;😎</code> <code>&#42;&#42;强</code> <code>李&#42;u</code> <code>h&#42;l</code> <code>S&#42;F</code> <code>&#42;庄</code> <code>&#42;辰</code> <code>&#42;辛</code> <code>&#42;洋</code> <code>&#42;y</code> <code>&#42;海</code> <code>&#42;佳</code> <code>&#42;磊</code> <code>S&#42;h</code> <code>&#42;瘋</code> <code>&#42;鸿</code> <code>&#42;&#42;明</code> <code>&#42;馍</code> <code>&#42;睡</code> <code>&#42;翼</code> <code>&#42;邢</code> <code>K&#42;n</code> <code>&#42;&#42;博</code> <code>&#42;&#42;农</code> <code>&#42;🍋</code> <code>&#42;呆</code> <code>&#42;默</code> <code>&#42;维</code> <code>&#42;羽</code> <code>匿名支持者</code> <code>&#42;蒙</code> <code>&#42;豆</code> <code>&#42;江</code> <code>&#42;&#42;静</code> <code>T&#42;w</code> <code>&#42;🍊</code> <code>匿名支持者</code> <code>中&#42;9</code> <code>&#42;曹</code> <code>能&#42;5</code> <code>王小宝</code> <code>&#42;成</code> <code>&#42;冯</code> <code>&#42;见</code> <code>&#42;&#42;巍</code> <code>&#42;&#42;欢</code> <code>&#42;&#42;玮</code> <code>&#42;尘</code> <code>&#42;呼</code> <code>&#42;&#42;文</code> <code>&#42;&#42;毅</code> <code>X&#42;.</code> <code>&#42;&#42;超</code> <code>&#42;贾</code> <code>&#42;杨</code> <code>l&#42;n</code> <code>&#42;勳</code> <code>&#42;&#42;泽</code> <code>&#42;🐵</code> <code>&#42;铁</code> <code>&#42;仁</code> <code>&#42;痕</code> <code>L&#42;M</code> <code>&#42;法</code> <code>M&#42;e</code> <code>&#42;&#42;林</code> <code>H&#42;g</code> <code>&#42;基 ×2</code> <code>&#42;妄</code> <code>&#42;白</code> <code>T&#42;a</code> <code>&#42;🚀</code> <code>&#42;&#42;军</code> <code>t&#42;o</code> <code>&#42;高 ×4</code> <code>&#42;&#42;庆 ×2</code> <code>N&#42;h</code> <code>R&#42;e</code> <code>&#42;铖</code> <code>&#42;&#42;杨</code> <code>&#42;台</code> <code>&#42;尔</code> <code>&#42;南</code> <code>H&#42;H</code> <code>{&#42;}</code> <code>&#42;&#42;飞</code> <code>&#42;钢</code> <code>&#42;宁</code> <code>&#42;波</code> <code>&#42;夫</code> <code>&#42;开</code> <code>&#42;郡</code> <code>&#42;&#42;儒</code> <code>A&#42;</code> <code>&#42;丽</code> <code>&#42;T</code> <code>&#42;黄</code> <code>v&#42;r</code> <code>&#42;風</code> <code>&#42;&#42;在</code> <code>&#42;&#42;柱</code> <code>m&#42;c</code> <code>&#42;糜</code> <code>&#42;研</code> <code>&#42;森</code> <code>&#42;舟</code> <code>F&#42;H</code> <code>&#42;晨</code> <code>I&#42;g</code> <code>&#42;&#42;涛</code> <code>&#42;&#36;</code> <code>&#42;分</code> <code>&#42;戌</code> <code>&#42;柯</code> <code>&#42;&#42;捷</code> <code>I&#42;&#42;G</code> <code>&#42;&#42;龙</code> <code>&#42;落</code> <code>F&#42;a</code> <code>I&#42;G</code> <code>M&#42;k</code></p>

</details>

<p align="center"><sub>共 331 位支持者（含 JYX2 開發期間捐款 331 位） · 最近同步：2026-12-21 · <a href="./DONORS.md">查看完整捐贈者名單</a></sub></p>
<!-- DONORS:END -->

---

## 授權聲明與社群

> [!IMPORTANT]
> **社群承諾**：本專案除愛好者自願贊助外，不在任何管道獲取收入。全部程式碼、資源與安裝包僅供學習交流，嚴禁用於任何商業用途；未經允許禁止在本專案及其 MOD 以外的任何情境使用本專案素材（含非商用），違者記入 [恥辱榜](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C)。

- **授權協議**：本專案程式碼與資源受[專案授權協議](./LICENSE)約束：未經本專案公開聲明授權，不得使用本工程任何資源和程式碼，嚴禁任何未經授權的商業使用。部分目錄和素材另受 [金庸群俠傳 3D 重製版社群素材協議](./COMMUNITY_LICENSE_FOR_JYX2) 補充約束。
- **社群與交流**：[貢獻指南](./CONTRIBUTING.md) · [素材授權列表](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [GitHub Sponsors](https://github.com/sponsors/chenggongchina) · [愛發電](https://ifdian.net/a/jynew) · [捐贈者名單](./DONORS.md) · [贊助專案](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [美術原始檔 `jynew_art`](https://github.com/jynew/jynew_art) · [玩家論壇](https://tiexuedanxin.net/forum-38290-1.html) · [聯絡我們](mailto:jy_remastered@163.com)
