<div align="center">

# 《群侠传，启动！》 · JYX3 (`jynew`)

**新一代 Web 优先 3D 武侠战棋 RPG 引擎、MOD 应用商城与所见即所得创作工坊**  
*Wuxia, Start! — Next-Generation Web-First 3D Wuxia Tactical RPG Engine, MOD Store & WYSIWYG Studio*

[![在线试玩](https://img.shields.io/badge/%F0%9F%8C%90_%E7%AB%8B%E5%8D%B3%E5%9C%A8%E7%BA%BF%E8%AF%95%E7%8E%A9-JYX3_Web_%E9%9B%B6%E5%AE%89%E8%A3%85%E4%BD%93%E9%AA%8C-f59e0b?style=for-the-badge)](https://jynew.github.io/jynew/)
[![活跃工程](https://img.shields.io/badge/%F0%9F%9A%80_%E6%B4%BB%E8%B7%83%E5%B7%A5%E7%A8%8B-jyx3%2F_(Three.js_%2B_Tauri_v2)-16a34a?style=for-the-badge)](./jyx3/README.md)
[![历史归档](https://img.shields.io/badge/%F0%9F%93%9C_%E5%8E%86%E5%8F%B2%E7%89%88%E6%9C%AC-jyx2%2F_(Unity_%E5%AE%8C%E7%BB%93%E5%B0%81%E5%AD%98)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%E9%87%91%E7%BE%A43D%E9%87%8D%E5%88%B6%E7%89%88%E7%A4%BE%E5%8C%BA%E5%8D%8F%E8%AE%AE-blue)](./LICENSE)
[![Tech Stack](https://img.shields.io/badge/stack-Three.js_%7C_React_19_%7C_TypeScript_%7C_Lua_5.4_WASM_%7C_Tauri_v2-indigo)](./jyx3/docs/ARCHITECTURE.md)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome_(jyx3)-brightgreen.svg)](./CONTRIBUTING.md)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

[🌐 在线试玩](https://jynew.github.io/jynew/) · [✨ JYX3 核心亮点](#jyx3-核心亮点) · [🎮 内置三大模组](#内置三大官方模组开箱即玩) · [🛠️ MOD 创作工坊](#所见即所得wysiwygmod-创作工坊) · [⚙️ 技术架构](#技术架构与-ai-原生工作流) · [🚀 快速开始](#快速开始所有活跃开发均在-jyx3-下执行) · [🙏 开源组件致谢](#第三方开源组件与致谢) · [📜 历史版本 (JYX2)](#历史介绍初代-unity-完结版-jyx2) · [📚 文档导航](#渐进式文档导航)

<br/>

<a href="https://jynew.github.io/jynew/">
  <img src="./docs/images/jyx3/mod-store-hub.webp" alt="JYX3 MOD 应用商城（《群侠传！启动》开源武侠社区）" width="100%" />
</a>

<sub>▲ <b>JYX3 MOD 应用商城</b>：浏览器零安装即点即玩，支持官方内置源、远程 HTTP(S) 社区源订阅与本地可写 MOD 工程工作区</sub>

</div>

---

## 项目简介

**《群侠传，启动！》· JYX3** 是一个开放源代码、纯粹用爱发电的新一代 **Web 优先 3D 武侠战棋 RPG 引擎与 MOD 创作平台**，旨在致敬经典 DOS 游戏《金庸群侠传》，并为所有武侠游戏爱好者、MOD 作者与 AI 协作开发提供现代化的创作与游玩生态。

基于 **Three.js 0.174 + React 19 + TypeScript + Lua 5.4 WASM (`wasmoon`) + Tauri v2 (Rust)** 全面重构，JYX3 不仅在浏览器与跨端轻应用中 **1:1 复刻了初代 Unity 完结版（`jyx2`）的全部 3D 实景、骨骼角色、武器挂点、粒子武学特效、原声音乐与原版 Lua 剧情**，更带来了开箱即用的 **MOD 应用商城、多停靠面板 IDE 级 3D MOD 工坊、全量资产中心与 AI 原生多文件 MOD 工程体系**。

> [!TIP]
> **想先体验一下？** 无需安装 Unity 或下载数 GB 客户端，直接在浏览器打开 **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** 即可畅玩全部内置 3D 武侠模组！

---

## JYX3 核心亮点

### 初代 `jyx2` vs 新一代 `jyx3` 演进对比

| 维度 | 初代 `jyx2`（历史封存版） | 新一代 `jyx3`（当前唯一活跃版本） |
| :--- | :--- | :--- |
| **底层技术栈** | Unity 2022.3 LTS (C# / UGUI / xLua / EasySave3) | **Three.js + React 19 + TypeScript + Lua 5.4 (WASM) + Tauri v2 (Rust)** |
| **游玩方式** | 需下载安装原生客户端（Steam / TapTap / App Store） | **浏览器零安装即点即玩** + **PC / Android / iOS 轻量原生壳** |
| **MOD 编辑工具** | 依赖 Unity Editor + 商业插件（Odin Inspector 等） | **内置浏览器停靠式 WYSIWYG 3D MOD 工坊**，零商业插件依赖 |
| **脚本与剧情** | xLua + ScriptableObject | **原生兼容原版 `ka*.lua` / `SAMPLE/*.lua`（Lua 5.4 协程）+ 21 节点可视化 `EventGraph`** |
| **资产复用与体量** | AssetBundle 整包分发 | **离线 1:1 提取复用全部 3D/VFX/立绘/音库 + Plan-A 压缩（Meshopt + WebP + FFmpeg）** |
| **AI 协作与工程化** | Unity 场景 YAML / 强引擎耦合 | **纯核心逻辑解耦 + Zod Schema + 35 组单元测试 + 本地多文件 MOD 自动生成 `AGENTS.md` 与 JSON Patch** |
| **当前维护状态** | 🔒 **已正式完结并封存只读**（详见 [`jyx2/README.md`](./jyx2/README.md)） | 🚀 **唯一活跃工作空间**（位于 [`jyx3/`](./jyx3/)） |

---

## 内置三大官方模组（开箱即玩）

JYX3 内置完整转换并 1:1 还原的三大官方模组，所有存档与音乐/立绘库均按 MOD 自动隔离，互不干扰。

### 1. 《金庸群侠传 3D 重制版》(`jyx2-remake`)

1:1 复刻经典开放世界武侠体验：涵盖 **85 处 3D 实景与大地图**、**320 位江湖侠客**、**98 门武功与 3D 粒子/网格武学特效**、**200 种道具秘籍**、**140 场战棋战斗**与 **1,020+ 段原版 Lua 剧情脚本**；完整支持开局 12 项经典属性随机、大地图行船探索、战棋用毒/解毒/医疗/暗器/五种范围覆盖（`POINT` / `LINE` / `CROSS` / `RECT` / `RHOMBUS`）与自动战斗。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="河洛客栈 3D 实景探索" width="100%" /><br/>
      <sub><b>河洛客栈 · 3D 实景探索</b>（Three.js 体积光束、植被着色器与经典江湖 HUD）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="武当派 3D 实景" width="100%" /><br/>
      <sub><b>武当派 · 实景还原</b>（石桥地形贴合、NavMesh 寻路与实时阴影）</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="雪原松林 3D 战棋战斗" width="100%" /><br/>
      <sub><b>3D 战棋实战（斗胡斐）</b>：按轻功排序的顶部行动条、角色立绘与状态面板、移动 / 用毒 / 解毒 / 医疗 / 物品 / 休息 / 自动战斗与 3D 武器挂点</sub>
    </td>
  </tr>
</table>

### 2. 《渡城残魂传》(`jyx2-sample-ducheng`)

官方默认剧情样例 MOD：约 3–4 小时原创悬疑武侠主线，扮演灵魂附身于小乞丐的莫桥山庄掌门 **“莫穿林”**，在七日之内穿梭 **21 处 3D 实景**、结交风格各异的可入队队友、习得十余门武学并解开死亡真相（含多结局、**249 段原版 Lua 剧情**与独立分 MOD 原声音乐库）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="渡城残魂传 主视觉海报" width="100%" /><br/>
      <sub><b>《渡城残魂传》官方主视觉</b>（莫桥遗恨 · 七日破局）</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="渡城残魂传 实景剧情与对话" width="100%" /><br/>
      <sub><b>莫穿林居 · 3D 实景剧情</b>（灵魂半透明着色器 + 原汁原味立绘对话窗）</sub>
    </td>
  </tr>
</table>

### 3. 《无限肉鸽武侠 DEMO》(`xiastart-roguelike`)

纯自动战棋 Roguelike 构筑挑战模组：困于无名山谷，向南贤开启逐层试炼，击败随机强敌后在北丑处抽取神兵、秘笈与江湖豪侠，体验高自由度 **Build 构筑、无 S/L 直面人生** 与自动战棋对决（含 **26 套战境**、**320 侠客池** 与 **98 门武学**）。

<div align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="无限肉鸽武侠 DEMO 官方海报" width="76%" /><br/>
  <sub>▲ <b>《无限肉鸽武侠 DEMO》</b>：百将构筑 · 无尽爬塔 · 纯自动战棋试炼</sub>
</div>

---

## 所见即所得（WYSIWYG）MOD 创作工坊

JYX3 内置面向创作者的 **10 标签可自由停靠分屏 IDE 编辑器**（`#/editor/<modId>`），无需安装 Unity，打开浏览器即可完成从 3D 场景搭建、战场棋盘涂刷、Lua 剧情编写到角色/武学/道具/商店数值配置的全流程制作，并支持 **全模块 Undo/Redo** 与一键 **▶ 实时试玩**。

- **在线只读、本地克隆**：官方内置源与远程订阅 MOD 保持只读安全，点击编辑可一键克隆为本地多文件可写工程（支持 Tauri 本地磁盘、Vite 开发目录 `jyx3/local-mods/`、浏览器 File System Access API 与 IndexedDB）。
- **模块化 3D 关卡编辑**：支持 `TransformControls` 移动/旋转/缩放、框选多选、3D 子节点预制体复用、场景原件无损覆写（`sceneNodeOverrides`）、可行走区笔刷与 8 层 GPU 实时地形雕刻。
- **双模式脚本与可视化剧情**：内置 **VS Code 同款 Monaco Lua 5.4 编辑器**（带 JYX2 API 自动补全与引用计数角标），并兼容 21 种节点的 `EventGraph` 剧情图。
- **全量资产中心（`#/assets`）**：一站式浏览、筛选、实时缩略图预览与集合管理 **933+ 项内置与本地导入资产**。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/editor-3d-scene.webp" alt="JYX3 停靠式 3D 场景编辑器" width="100%" /><br/>
      <sub><b>3D 场景编辑器</b>：TransformControls Gizmo、可行走区/地形雕刻刷、3D 子节点预制体库与 Three.js 实时氛围后处理</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/editor-battlefield-grid.webp" alt="JYX3 3D 战棋格网编辑器" width="100%" /><br/>
      <sub><b>3D 战场格网编辑器</b>：在实景中直接涂刷可走格 / 障碍格 / 双方出生点并实时对齐战棋棋盘</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/editor-lua-ide.webp" alt="JYX3 内置 Monaco Lua 5.4 脚本工作区" width="100%" /><br/>
      <sub><b>Monaco Lua 5.4 脚本工作区</b>：脚本目录树与引用统计、代码高亮、小地图与一键剧情模板插入</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/global-asset-center.webp" alt="JYX3 全量资产中心" width="100%" /><br/>
      <sub><b>全量资产中心（933+）</b>：统一预览与管理 3D 角色 / 场景模型 / 98 套战斗特效 / 立绘 / 图标 / 音库</sub>
    </td>
  </tr>
</table>

---

## 技术架构与 AI 原生工作流

### 模块化分层架构

```mermaid
flowchart TD
  Sources["MOD 数据源（内置官方源 / 远程 HTTP catalog.json / 本地磁盘 / IndexedDB）"] --> ModStore["Zustand 状态层（modStore / gameStore / editorStore / dockLayoutStore）"]
  ModStore --> UI["React 19 + Tailwind v4 UI（MOD 商城 / 实机游玩 / 停靠式 10 标签 IDE / 资产中心）"]
  ModStore --> Core["src/core 纯领域核心（零 DOM / React / Three.js 依赖）<br/>Zod Schema · RPG 成长 · 战棋引擎 · EventGraph · Lua 5.4 WASM · 存档隔离"]
  ModStore --> Engine["src/engine 模块化 Three.js 3D 引擎<br/>15 种 JYX2 材质 · 8 层 GPU 地形 · NavMesh · 武器挂点 · 98 套 VFX · DRS 自适应渲染"]
  ModStore --> Platform["src/platform 跨端适配层"]
  Platform --> Web["Web 静态部署（GitHub Pages / Cloudflare Pages）"]
  Platform --> Tauri["Tauri v2 Rust 轻端（Win / macOS / Linux / Android / iOS · 18 项 IPC）"]
```

### AI 原生 MOD 开发与工程质量保障

- **纯核心逻辑与强类型 Schema**：`jyx3/src/core/` 彻底无头化，以 Zod 作为唯一事实源自动导出 [`jyx3/schemas/mod.schema.json`](./jyx3/schemas/mod.schema.json)，并配备 **35 组 Vitest 自动化测试**（24 组核心逻辑 + 11 组 3D 引擎）。
- **多文件 AI 友好 MOD 目录结构**：任何本地 MOD 工程（`jyx3/local-mods/<slug>/`）都会自动拆分为 `mod.manifest.json`、`data/*.json`、`scenes/*.scene.json`、`events/*.event.json`、`scripts/*.lua` 与 `assets/`，并自动生成专属 **`AGENTS.md`** 与 **`ai/ai-context.json`**，供 AI Agent 直接读取并通过 `pnpm run mod:project apply-patch` 执行经校验的增量修改。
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
├── jyx3/                       # [唯一活跃工作空间] 新一代引擎、MOD 商城、WYSIWYG 工坊与 Tauri v2 轻端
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
