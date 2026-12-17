<div align="center">

# 《群侠传，启动！》 · JYX3 (`jynew`)

**新一代 Web 优先 3D 武侠战棋 RPG 引擎、MOD 应用商城与「侠启STUDIO」创作工坊**  
*Wuxia, Start! — Next-Generation Web-First 3D Wuxia Tactical RPG Engine, MOD Store & Xiaqi STUDIO*

[![在线试玩](https://img.shields.io/badge/%F0%9F%8C%90_%E7%AB%8B%E5%8D%B3%E5%9C%A8%E7%BA%BF%E8%AF%95%E7%8E%A9-JYX3_Web_%E9%9B%B6%E5%AE%89%E8%A3%85%E4%BD%93%E9%AA%8C-f59e0b?style=for-the-badge)](https://jynew.github.io/jynew/)
[![活跃工程](https://img.shields.io/badge/%F0%9F%9A%80_%E6%B4%BB%E8%B7%83%E5%B7%A5%E7%A8%8B-jyx3%2F_(Three.js_%2B_Tauri_v2)-16a34a?style=for-the-badge)](./jyx3/README.md)
[![历史归档](https://img.shields.io/badge/%F0%9F%93%9C_%E5%8E%86%E5%8F%B2%E7%89%88%E6%9C%AC-jyx2%2F_(Unity_%E5%AE%8C%E7%BB%93%E5%B0%81%E5%AD%98)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%E9%87%91%E7%BE%A43D%E9%87%8D%E5%88%B6%E7%89%88%E7%A4%BE%E5%8C%BA%E5%8D%8F%E8%AE%AE-blue)](./LICENSE)
[![Tech Stack](https://img.shields.io/badge/stack-Three.js_%7C_React_19_%7C_TypeScript_5_%7C_Monaco_%7C_AG_Grid_%7C_Tauri_v2-indigo)](./jyx3/docs/ARCHITECTURE.md)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome_(jyx3)-brightgreen.svg)](./CONTRIBUTING.md)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

[🌐 在线试玩](https://jynew.github.io/jynew/) · [✨ JYX3 核心亮点](#jyx3-核心亮点) · [🎮 内置三大模组](#内置三大官方模组开箱即玩) · [🛠️ 侠启STUDIO](#侠启studio官方-3d-武侠创作套件) · [⚙️ 技术架构](#技术架构与-ai-原生工作流) · [🚀 快速开始](#快速开始所有活跃开发均在-jyx3-下执行) · [🙏 开源组件致谢](#第三方开源组件与致谢) · [📜 历史版本 (JYX2)](#历史介绍初代-unity-完结版-jyx2) · [📚 文档导航](#渐进式文档导航)

</div>

---

## 项目简介

**《群侠传，启动！》· JYX3** 是一个开放源代码、纯粹用爱发电的新一代 **Web 优先 3D 武侠战棋 RPG 引擎与 MOD 创作平台**，旨在致敬经典 DOS 游戏《金庸群侠传》，并为所有武侠游戏爱好者、MOD 作者与 AI 协作开发提供现代化的创作与游玩生态。

基于 **Three.js 0.174 + React 19 + TypeScript 5 + Tauri v2 (Rust)** 全面重构，JYX3 不仅在浏览器与跨端轻应用中 **1:1 复刻了初代 Unity 完结版（`jyx2`）的全部 3D 实景、骨骼角色、武器挂点、粒子武学特效、原声音乐与原版剧情**，更内置了官方 3D 武侠创作套件 **「侠启STUDIO」**——集 Unity 风格停靠式 3D 场景工作台、战棋沙盘编辑器、Monaco TypeScript 5 脚本 IDE、AG Grid 全量配表中心、933+ 资产中心与 AI 原生多文件 MOD 工程体系于一体。

> [!TIP]
> **想先体验一下？** 无需安装 Unity 或下载数 GB 客户端，直接在浏览器打开 **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** 即可畅玩全部内置 3D 武侠模组！

---

## JYX3 核心亮点

### 初代 `jyx2` vs 新一代 `jyx3` 演进对比

| 维度 | 初代 `jyx2`（历史封存版） | 新一代 `jyx3`（当前唯一活跃版本） |
| :--- | :--- | :--- |
| **底层技术栈** | Unity 2022.3 LTS (C# / UGUI / xLua / EasySave3) | **Three.js + React 19 + TypeScript 5 (Sucrase SDK) + Monaco / AG Grid + Tauri v2 (Rust)** |
| **游玩方式** | 需下载安装原生客户端（Steam / TapTap / App Store） | **浏览器零安装即点即玩** + **PC / Android / iOS 轻量原生壳** |
| **MOD 编辑工具** | 依赖 Unity Editor + 商业插件（Odin Inspector 等） | **内置「侠启STUDIO」官方 3D 武侠创作套件**（Unity 风格停靠工作台 / AG Grid 配表 / Monaco TS IDE / 零商业插件） |
| **脚本与剧情** | xLua + ScriptableObject | **纯 TypeScript 5 分层 MOD SDK（`defineMod` / 50 项强类型 Hook / 声明式 UI 面板）+ 原版 Lua 剧情离线迁移与 21 节点 `EventGraph`** |
| **资产复用与体量** | AssetBundle 整包分发 | **离线 1:1 提取复用全部 3D/VFX/立绘/音库 + Plan-A 压缩（Meshopt + WebP + FFmpeg）** |
| **AI 协作与工程化** | Unity 场景 YAML / 强引擎耦合 | **纯核心逻辑解耦 + Zod Schema + 35 组单元测试 + 本地多文件 MOD 自动生成 `AGENTS.md` 与 JSON Patch** |
| **当前维护状态** | 🔒 **已正式完结并封存只读**（详见 [`jyx2/README.md`](./jyx2/README.md)） | 🚀 **唯一活跃工作空间**（位于 [`jyx3/`](./jyx3/)） |

---

## 内置三大官方模组（开箱即玩）

JYX3 内置完整转换并 1:1 还原的三大官方模组，所有存档与音乐/立绘库均按 MOD 自动隔离，互不干扰。

### 1. 《金庸群侠传 3D 复刻版》(`jyx2-remake`)

原作：**河洛工作室**《金庸群侠传》。1:1 复刻经典开放世界武侠体验：涵盖 **85 处 3D 实景与大地图**、**320 位江湖侠客**、**98 门武功与 3D 粒子/网格武学特效**、**203 种道具秘籍**、**140 场战棋战斗**、**1,020+ 段原版剧情脚本**与经典 **14 本天书主线**；完整支持开局 12 项经典属性随机、大地图行船探索、战棋用毒/解毒/医疗/暗器/五种范围覆盖（`POINT` / `LINE` / `CROSS` / `RECT` / `RHOMBUS`）、敌方范围预览与自动战斗。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="金庸群侠传 3D 复刻版 官方主视觉" width="100%" /><br/>
      <sub><b>《金庸群侠传 3D 复刻版》官方主视觉</b>（原作者：河洛工作室 · 水墨群侠全新重绘）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D 江湖大地图（武当派地标）" width="100%" /><br/>
      <sub><b>3D 江湖大地图</b>（贴地门派地标、高清地形混合与水墨探索 HUD）</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="河洛客栈 3D 实景探索" width="100%" /><br/>
      <sub><b>河洛客栈 · 夜景 3D 实景</b>（暖光灯笼光源、萤火粒子氛围、卡通描边角色与水墨 HUD）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="武当派 3D 实景" width="100%" /><br/>
      <sub><b>武当派 · 实景还原</b>（石桥地形贴合、飘落花瓣氛围、NavMesh 寻路与实时阴影）</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="雪原松林 3D 战棋战斗（斗胡斐）" width="100%" /><br/>
      <sub><b>3D 战棋实战（斗胡斐）</b>：全新水墨战棋 HUD、雪松描边与飘雪氛围、轻功行动条、移动 / 用毒 / 解毒 / 医疗 / 物品 / 休息 / 敌方范围预览与自动战斗</sub>
    </td>
  </tr>
</table>

### 2. 《渡城残魂传》(`jyx2-sample-ducheng`)

官方默认剧情样例 MOD：约 3–4 小时原创悬疑武侠主线，扮演灵魂附身于小乞丐的莫桥山庄掌门 **“莫穿林”**，在七日之内穿梭 **21 处 3D 实景**、结交风格各异的可入队队友、习得十余门武学并解开死亡真相（含多结局、**249 段剧情脚本**与独立分 MOD 原声音乐库）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="渡城残魂传 主视觉海报" width="100%" /><br/>
      <sub><b>《渡城残魂传》官方主视觉</b>（莫桥遗恨 · 七日破局）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="渡城残魂传 实景剧情与对话" width="100%" /><br/>
      <sub><b>莫穿林居 · 3D 实景剧情</b>（灵魂半透明着色器、光影氛围粒子与全新宣纸水墨立绘对话窗）</sub>
    </td>
  </tr>
</table>

### 3. 《无限肉鸽武侠 DEMO》(`xiastart-roguelike`)

纯自动战棋 Roguelike 构筑挑战模组：困于无名山谷，向南贤开启逐层试炼，击败随机强敌后在北丑处进行**神兵 / 秘笈 / 豪侠三选一翻牌抽卡**，体验高自由度 **Build 构筑、无 S/L 直面人生** 与自动战棋对决；内置纯 TypeScript MOD 扩展驱动的 **「无名谷 · 气运阁」** 水墨成就统计面板（含 **26 套战境**、**320 侠客池** 与 **98 门武学**）。

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="./jyx3/assets/banners/roguelike-banner.png" alt="无限肉鸽武侠 DEMO 官方海报" width="84%" /><br/>
      <sub><b>《无限肉鸽武侠 DEMO》官方主视觉</b>（百将构筑 · 无尽爬塔 · 自动战棋试炼）</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="无限肉鸽武侠 怪人三选一抽卡" width="100%" /><br/>
      <sub><b>北丑战后三选一翻牌抽卡</b>（由 MOD 脚本声明式自定义 UI 驱动：神兵 / 秘笈 / 绝世豪侠三者择一）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="无限肉鸽武侠 气运阁水墨成就面板" width="100%" /><br/>
      <sub><b>无名谷 · 气运阁</b>（由 MOD 自定义数据表 <code>rogue_achievements</code> 驱动的宣纸水墨成就与统计画卷）</sub>
    </td>
  </tr>
</table>

---

## 侠启STUDIO（官方 3D 武侠创作套件）

**侠启STUDIO** 是内置于 JYX3 中的官方所见即所得（WYSIWYG）3D 武侠 MOD 创作工作台（在首页点击 **「制作工具」** 或进入任意本地工程 `#/editor/<modId>` 即可启动）。无需安装 Unity 或任何商业插件，在浏览器或桌面端即可完成从 **3D 实景搭建、实时光影调校、战棋沙盘刷涂、TypeScript 5 魔改脚本、AG Grid 全量配表、933+ 资产管理到封面视觉与 Steam 创意工坊发布** 的全流程创作，支持 **全模块 Undo/Redo、Zod Schema 实时校验与一键 ▶ 试玩往返调试**。

<div align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="侠启STUDIO 官方 3D 武侠创作套件总览" width="96%" /><br/>
  <sub>▲ <b>侠启STUDIO</b>：官方 3D 武侠创作套件——涵盖 AI 友好工程、3D 实景、战棋沙盘、强类型脚本、全量配表与海量资产六大核心能力</sub>
</div>

### 六大核心创作能力

- **🤖 01 · AI 友好，对话造江湖（规范工程 · 强类型 · 热重载）**：在线只读 MOD 支持一键克隆为本地多文件可写工程（支持 Tauri 本地磁盘、Vite 开发目录 `jyx3/local-mods/`、浏览器 File System Access API 与 IndexedDB）；自动生成专属 `AGENTS.md`、`ai/ai-context.json`、`.jyx3/jyx3.d.ts` 与 `tsconfig.json`，并支持从磁盘一键重载与全量 Schema 实时诊断，让人与 AI Agent 在同一强类型规范下协同创作。
- **🏔️ 02 · 3D 实景，所见即所得（拖拽布景 · 实时光影）**：采用 Unity 风格可自由停靠分屏工作台（`层级 Hierarchy` / `3D 场景 Scene` / `资产 Assets` / `日志 Console` / `属性 Inspector` / `地编 Terrain` 六大面板 + `开发默认` / `紧凑标签` / `全展开 2×3` / `地编专注` / `宽屏视口` 5 套布局预设）；支持 `TransformControls` 移动/旋转/缩放、实景原件无损拾取与覆写（`sceneNodeOverrides`）、3D 子节点预制体拖拽摆放、可行走区笔刷、8 层 GPU 实时地形雕刻，以及**光照与后处理/环境特效**实时调校（曝光、对比度、饱和度、暗角、清晰度、泛光、AO 与粒子氛围）。
- **♟️ 03 · 战棋沙盘，一笔成阵（格网刷涂 · 敌我布阵）**：直接在 3D 战斗实景中涂刷可走格、障碍格、我方出生位与敌方出生位，支持关联 3D 战斗场景、从原版 Meta 一键导入格网、棋盘原点与格宽空间对齐及一键 `6v6` 自动布阵。
- **🧩 04 · 强类型脚本，自由魔改（TS 补全 · 实时校验）**：内置 **VS Code 同款 Monaco TypeScript 5 IDE**，基于 `defineMod` 分层 SDK（`apis / events / rules / shared / ui / index.ts`）开放 **50 项强类型核心 Hook**（`rpg.*` / `battle.*` / `bridge.*` / `game.*` / `ui.*` / `console.*`）、声明式水墨 UI 面板（`defineCustomPanel`，含三选一抽卡等交互组件）、自定义 API 与调试控制台指令；支持静态语法 + 沙盒试运行双校验与 8 类快捷模板一键插入。
- **📊 05 · 全量配表，批量直编（角色武学 · CSV 同步）**：基于开源 **AG Grid Community** 构建「游戏逻辑配置中心」，统一管理 **角色库 / 武学库 / 道具秘籍 / 战斗配置 / 商店货架** 5 张内置核心表，并支持可视化新建**自定义数据结构**（脚本内可通过 `sdk.data.table()` 直接读取）；支持表格单击直编、详情精修、列筛选排序、与 Excel `Ctrl+C`/`Ctrl+V` 互通，以及单表 CSV / 整项目 `ZIP / CSV / JSON` 批量导入导出。
- **🎨 06 · 海量资产与发布工具链（933+ 素材 · 封面工作室）**：内置全量资产中心统一预览与按集合管理 **933+ 项** 3D 角色、场景模型、98 套战斗特效、角色立绘、道具图标、音库与贴图，支持随时导入本地素材；工程设置集成 **16:9 封面与标题屏视觉工作室**、一键打开本地工程目录、`.jyx3mod.json` 导出，并在 PC 本地端支持直接打包发布至 **Steam 创意工坊**。

### 侠启STUDIO 实机工作台截图

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="侠启STUDIO 3D 实景编辑器" width="100%" /><br/>
      <sub><b>3D 实景工作台</b>：Unity 风格多停靠面板（层级 / 视口 / 资产 / 日志 / 属性 / 地编）、实景拾取与光照后处理实时调校</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="侠启STUDIO 3D 战棋沙盘编辑器" width="100%" /><br/>
      <sub><b>3D 战棋沙盘编辑器</b>：实景格网刷涂可走格 / 障碍格 / 敌我出生点、原版格网导入与自动 6v6 布阵</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="侠启STUDIO Monaco TypeScript 5 脚本工作区" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 脚本工作区</b>：<code>defineMod</code> 分层 SDK、50 项核心 Hook、静态与沙盒试运行校验及快捷模板</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="侠启STUDIO 游戏逻辑配置中心（AG Grid）" width="100%" /><br/>
      <sub><b>游戏逻辑配置中心（AG Grid）</b>：5 张内置核心表 + 自定义数据表、表格直编、Excel 互通与 CSV/ZIP 批量同步</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="侠启STUDIO 全量资产中心" width="100%" /><br/>
      <sub><b>全量资产中心（933+）</b>：统一预览与按集合管理 3D 角色 / 场景模型 / 98 套战斗特效 / 立绘 / 图标 / 音库与本地导入素材</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="侠启STUDIO 工程设置与封面工作室" width="100%" /><br/>
      <sub><b>工程设置与封面工作室</b>：MOD 元信息、16:9 封面与标题屏视觉工作室、Schema 校验、本地目录快捷入口与整包导出</sub>
    </td>
  </tr>
</table>

---

## 技术架构与 AI 原生工作流

### 模块化分层架构

```mermaid
flowchart TD
  Sources["MOD 数据源（内置官方源 / 远程 HTTP catalog.json / 本地磁盘 / IndexedDB）"] --> ModStore["Zustand 状态层（modStore / gameStore / editorStore / dockLayoutStore）"]
  ModStore --> UI["React 19 + Tailwind v4 UI（MOD 商城 / 实机游玩 / 侠启STUDIO 停靠工作台 / AG Grid 配表 / 资产中心）"]
  ModStore --> Core["src/core 纯领域核心（零 DOM / React / Three.js 依赖）<br/>Zod Schema · RPG 成长 · 战棋引擎 · TypeScript 5 SDK (50 Hooks) · EventGraph · 存档隔离"]
  ModStore --> Engine["src/engine 模块化 Three.js 3D 引擎<br/>15 种 JYX2 材质 · 8 层 GPU 地形 · NavMesh · 武器挂点 · 98 套 VFX · DRS 自适应渲染"]
  ModStore --> Platform["src/platform 跨端适配层"]
  Platform --> Web["Web 静态部署（GitHub Pages / Cloudflare Pages）"]
  Platform --> Tauri["Tauri v2 Rust 轻端（Win / macOS / Linux / Android / iOS · 18 项 IPC）"]
```

### AI 原生 MOD 开发与工程质量保障

- **纯核心逻辑与强类型 Schema**：`jyx3/src/core/` 彻底无头化，以 Zod 作为唯一事实源自动导出 [`jyx3/schemas/mod.schema.json`](./jyx3/schemas/mod.schema.json)，并配备 **35 组 Vitest 自动化测试**（24 组核心逻辑 + 11 组 3D 引擎）。
- **多文件 AI 友好 MOD 目录结构**：任何由 **侠启STUDIO** 创建或克隆的本地 MOD 工程（`jyx3/local-mods/<slug>/`）都会自动拆分为 `mod.manifest.json`、`data/*.json`、`scenes/*.scene.json`、`events/*.event.json`、`scripts/**/*.ts`（含 `index.ts` / `events/` / `rules/` / `ui/` / `apis/` / `shared/`）与 `assets/`，并自动生成专属 **`AGENTS.md`**、**`ai/ai-context.json`** 与 **`.jyx3/jyx3.d.ts`**，供 AI Agent 直接读取并通过 `pnpm run mod:project apply-patch` 执行经校验的增量修改。
- **渐进式仓库文档体系**：仓库根目录提供 [`AGENTS.md`](./AGENTS.md)（Level 0）→ [`jyx3/AGENTS.md`](./jyx3/AGENTS.md)（Level 1）→ `jyx3/docs/*.md`（Level 2）三层按需文档，让人类开发者与 AI Agent 都能低噪音精准定位上下文。

---

## 快速开始（所有活跃开发均在 `jyx3/` 下执行）

```bash
# 1. 克隆仓库并启用 jyx2 只读提交守卫（推荐在仓库根目录执行一次）
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. 进入唯一活跃工作空间 jyx3/ 并安装依赖
cd jyx3
pnpm install

# 3. 首次拉取需从只读归档 ../jyx2/ 离线提取运行时资产到 git-ignored 的 public/
# pnpm run export:jyx2-3d    # 仅在需要重新导出 Unity 3D 实景时执行（需本机 Unity 2022.3）
# pnpm run export:vfx        # 提取 98 套 3D 粒子/网格武学特效
# pnpm run export:weapons    # 提取武器挂点与 FBX 模型
pnpm run import:jyx2         # 同步立绘、分 MOD 音库、UI、Lua 脚本并生成 public/mods/*.json

# 4. 启动本地开发服务器（默认访问 http://localhost:1420）
pnpm dev
```

### 常用校验、打包与多端发布命令（在 `jyx3/` 执行）

```bash
pnpm run typecheck                                # TypeScript 严格检查
pnpm test                                         # 运行全部 35 组 Vitest 单元测试
pnpm run validate:mod                             # 校验默认或指定 MOD / 本地工程目录
pnpm run build                                    # 生产打包（默认仅含 sample 渡城残魂传）
pnpm run build:all                                # 全量打包（sample + roguelike + jyx2 + Plan-A 压缩）
pnpm run deploy:pages                             # 一键发布 Web 成品至 GitHub Pages
pnpm run tauri:dev                                # 启动 Tauri v2 桌面原生轻端调试
pnpm run tauri:build                              # 打包 Windows / macOS / Linux 原生安装包
```

> 推荐使用 IDE 打开 [`jyx3.code-workspace`](./jyx3.code-workspace)；在仓库根目录打开时也会自动启用 [`.vscode/settings.json`](./.vscode/settings.json) 中的 `jyx2/**` 只读保护。更多跨端打包（Android / iOS）与 Web 部署流程请查阅 [`jyx3/docs/CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) 与 [`jyx3/docs/WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md)。

### 仓库目录结构

```text
jynew/
├── jyx3/                       # [唯一活跃工作空间] 新一代引擎、MOD 商城、侠启STUDIO 与 Tauri v2 轻端
│   ├── src/                    #   core (纯逻辑) / engine (Three.js) / store / platform / ui / assets
│   ├── scripts/                #   离线资产提取、MOD 校验、AI 工程 CLI、Web 裁剪与 Plan-A 压缩管线
│   ├── schemas/                #   自动导出的 JSON Schema (mod.schema.json)
│   ├── src-tauri/              #   Rust + Tauri v2 PC/移动端轻端壳与 18 项本地 IPC
│   ├── local-mods/             #   本地多文件 AI 友好 MOD 工作区（git-ignored）
│   ├── docs/                   #   JYX3 渐进式技术文档（架构、核心、3D 引擎、编辑器、资产管线、部署、测试）
│   └── AGENTS.md               #   Level 1：JYX3 工作空间 AI 开发者指南
├── jyx2/                       # [历史封存只读] 初代 Unity 2022.3 LTS 完结版（仅作对照参考与离线提取源）
│   └── README.md               #   原版 jyx2 完整历史 README（含原版截图、渠道入口、开发计划与 Q 群）
├── docs/
│   ├── JYX2_ARCHIVE.md         #   jyx2 封存说明与 1:1 代码/资产只读对照索引
│   └── images/jyx3/            #   JYX3 首页图文展示实机截图
├── AGENTS.md                   # Level 0：仓库级 AI 入口规则与渐进式文档导航
├── CLAUDE.md                   # AI 工具自动发现指针（指向 AGENTS.md）
├── jyx3.code-workspace         # 聚焦 jyx3/ 的 IDE 工作区配置
├── CONTRIBUTING.md             # 社区贡献指南
├── LICENSE                     # MIT 开源协议
└── COMMUNITY_LICENSE_FOR_JYX2/ # 社区素材授权协议（在素材条款上覆盖 MIT）
```

---

## 历史介绍：初代 Unity 完结版 `jyx2`

> [!NOTE]
> **致敬与传承**：在 JYX3 诞生之前，《群侠传，启动！》的初代版本 **`jyx2`**（基于 **Unity 2022.3 LTS**）凝聚了社区数年用爱发电的心血，已**正式完结并封存为只读归档**。

初代 `jyx2` 完成了经典《金庸群侠传》全流程 3D 重制与 MOD 框架搭建，产出并开源了全部重绘角色立绘、Remix 配乐、角色模型、武功动作、146+ 实景与战斗场景、结局原画及武功特效，先后推出了《渡城残魂传》《无限肉鸽武侠》《金庸群侠传 3D 重制版》三大样例模组，并免费上架 Steam、TapTap 与 App Store（非中国大陆区）。如今 `jyx2/` 目录作为项目的历史基石完整保留在仓库中，持续为 JYX3 提供 **1:1 玩法逻辑对照**与**离线资产提取源**。

### `jyx2` 历史文档与原始入口索引

| 入口 | 说明 |
| :--- | :--- |
| 📜 **[`jyx2/README.md`](./jyx2/README.md)** | **原版 `jyx2` 完整历史首页（中英双语）**：包含原版主宣传图、Steam / TapTap / App Store 下载入口、三大样例 MOD 历史截图与 GIF、已完结开发计划清单、Unity 技术实现简介、第三方商业插件说明与历史玩家 Q 群 |
| 🗂️ **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | **`jyx2/` 封存归档说明与只读对照索引**：面向人类开发者与 AI Agent 的 C# 玩法、战棋逻辑、xLua 桥接、UGUI、MOD 资源 1:1 目录对照表 |
| 🎮 **初代 `jyx2` 历史发行渠道** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store（非中国大陆区）](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [历史包体下载 Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| 📘 **初代 `jyx2` 历史教程与参考** | [飞书开发者手册](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [视频操作教程](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [美术原始文件 `jynew_art`](https://github.com/jynew/jynew_art) |

---

## 渐进式文档导航

| 层级 | 文档 | 适用场景 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | 仓库边界、`jyx2/` 只读封存规则、自动化测试静音规则、AI 任务路由表 |
| **Level 1** | [`jyx3/README.md`](./jyx3/README.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`jyx3/docs/ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | JYX3 工程上手、模块分层、依赖边界与常用扩展配方 |
| **Level 2** | [`jyx3/docs/CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) | 纯核心逻辑（RPG、战棋规则、EventGraph、Lua 5.4、存档隔离、路由） |
| **Level 2** | [`jyx3/docs/ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) | 模块化 Three.js 3D 引擎（材质、地形、水体、动画、武器挂点、VFX、编辑器 Gizmo） |
| **Level 2** | [`jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) | MOD 应用商城、停靠式 IDE 工坊、本地多文件工作区与 AI Patch 流程 |
| **Level 2** | [`jyx3/docs/MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | `.jyx3mod.json` 与多文件工程目录 Schema 规范 |
| **Level 2** | [`jyx3/docs/ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | `jyx2/` 离线资产提取、分 MOD 音库/立绘隔离与 Plan-A Web 压缩管线 |
| **Level 2** | [`jyx3/docs/TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | 35 组 Vitest 测试清单、无头浏览器静音验证规范与架构不变量 |
| **Level 2** | [`jyx3/docs/CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`jyx3/docs/WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | Web / GitHub Pages / Cloudflare Pages 部署与 PC / Android / iOS（Tauri v2）打包 |
| **历史归档** | [`jyx2/README.md`](./jyx2/README.md) · [`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md) | 初代 Unity 完结版完整历史 README 与 1:1 对照只读索引 |

---

## 第三方开源组件与致谢

JYX3（`jynew开源`）基于以下优秀开源项目构建，衷心感谢各位原作者与开源社区的贡献。全部引用组件均同步列明于编辑器 **「帮助 → 编辑器信息 → 第三方开源组件致谢」** 与游戏标题屏 **「版本信息」** 中（由 [`jyx3/src/core/meta/openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts) 统一维护并受单元测试自动校验）：

### 核心运行时与编辑器组件

| 组件 | 包名 | 开源协议 | 用途 |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3D 场景渲染、着色器材质、骨骼动画、粒子特效、战棋舞台与场景 Gizmo 引擎 |
| **[React](https://react.dev/)** | `react` / `react-dom` | MIT | 游戏实机 UI、MOD 应用商城与停靠式创作工坊前端界面框架 |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | 游戏逻辑配置中心开源可编辑电子表格引擎（列筛选、排序、虚拟滚动、表格直编） |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | 内置 VS Code 同款 TypeScript 脚本 IDE、语法高亮与 SDK 智能补全 |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | 浏览器端轻量化 TypeScript MOD 脚本即时转译与执行运行时 |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | 游戏运行时、编辑器撤销重做、停靠布局与 MOD 商城状态管理 |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD 数据结构 Schema 定义、跨表校验与 JSON Schema 导出 |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | 编辑器工具栏、菜单栏、数据配置与界面矢量图标库 |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | Windows / macOS / Linux / Android / iOS 原生轻端壳与本地工程 IPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | PC 本地端 Steam 创意工坊元数据查询与目录同步 HTTPS 客户端 |

### 构建、测试与离线资产工具链

| 组件 | 包名 | 开源协议 | 用途 |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | 全工程静态类型检查、SDK 类型定义生成与 MOD 脚本严格编译校验 |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | 本地开发服务器、HMR 热更新、本地工程中间件与生产分包构建 |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | 编辑器与界面原子化 CSS 样式系统 |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | 无头核心领域逻辑与 3D 引擎自动化单元测试框架 |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | 离线 CLI 工具、MOD 校验与资产提取管线 TypeScript 执行器 |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM 虚拟机（旧版 JYX2 Lua 剧情离线迁移与兼容对照） |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | 离线 Web 发布 Plan-A 3D GLB 模型网格压缩优化 |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | 离线纹理、立绘与封面图片 WebP 压缩转换 |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | 离线构建期 BGM/SFX 音频转码（仅开发构建脚本使用，不打入运行时产物） |

---

## 授权声明与社区

> **社区承诺**：本项目除了爱好者的自愿捐款以外，不会在任何渠道取得收入。最终的代码、资源、包体都仅供学习使用，请勿用于任何商业目的。未经允许，不允许在本项目及其 MOD 以外任何场景使用本项目任何素材、资源（包括商用/非商用），否则将记入 [耻辱榜](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C)。

- **开源协议**：代码遵循 [MIT 协议](./LICENSE)，项目素材受 [金庸群侠传 3D 重制版社区素材协议](./COMMUNITY_LICENSE_FOR_JYX2) 约束（在素材条款上覆盖 MIT 协议），使用前请务必仔细阅读。
- **社区与链接**：[社区贡献指南](./CONTRIBUTING.md) · [素材授权列表](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [捐助项目](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [美术原始文件 `jynew_art`](https://github.com/jynew/jynew_art) · [联系我们](mailto://jy_remastered@163.com)
- **玩家论坛**：https://tiexuedanxin.net/forum-38290-1.html （历史玩家 Q 群详见 [`jyx2/README.md`](./jyx2/README.md#%E7%A4%BE%E5%8C%BA)）
