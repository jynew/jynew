<div align="center">

[English](./README.md) · **简体中文** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# 《群侠传，启动！》

**武侠 RPG 内容平台 · 内置「侠启STUDIO」编辑器**

<br/>

<a href="https://jynew.github.io/jynew/"><img src="./docs/images/readme/play-zh-CN.svg" alt="在线游玩" width="270" /></a>
<a href="https://jynew.github.io/jynew/#/editor/xiastart-roguelike"><img src="./docs/images/readme/studio-zh-CN.svg" alt="侠启STUDIO 在线编辑" width="270" /></a>
<a href="https://store.steampowered.com/app/2098790/"><img src="./docs/images/readme/steam-zh-CN.svg" alt="Steam 下载" width="270" /></a>

[![活跃工程](https://img.shields.io/badge/%F0%9F%9A%80_%E6%B4%BB%E8%B7%83%E5%B7%A5%E7%A8%8B-jyx3%2F-16a34a?style=for-the-badge)](./jyx3/README.zh-CN.md)
[![历史归档](https://img.shields.io/badge/%F0%9F%93%9C_%E5%8E%86%E5%8F%B2%E7%89%88%E6%9C%AC-jyx2%2F_(Unity_%E5%B0%81%E5%AD%98)-64748b?style=for-the-badge)](./jyx2/README.md)

[![License](https://img.shields.io/badge/license-%E9%A1%B9%E7%9B%AE%E6%8E%88%E6%9D%83%E5%8D%8F%E8%AE%AE_%2B_%E7%A4%BE%E5%8C%BA%E7%B4%A0%E6%9D%90%E5%8D%8F%E8%AE%AE-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub Sponsors](https://img.shields.io/badge/%E8%B5%9E%E5%8A%A9%E9%A1%B9%E7%9B%AE-GitHub_Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/chenggongchina)
[![爱发电](https://img.shields.io/badge/%E6%97%A0%E5%81%BF%E6%8D%90%E8%B5%A0-%E7%88%B1%E5%8F%91%E7%94%B5-b91c1c)](https://ifdian.net/a/jynew)
![Last Commit](https://img.shields.io/github/last-commit/jynew/jynew)
![Stars](https://img.shields.io/github/stars/jynew/jynew?style=social)
![Forks](https://img.shields.io/github/forks/jynew/jynew?style=social)

<br/>

[内置模组](#内置四大官方模组) · [侠启STUDIO](#侠启studio) · [技术架构](#技术架构) · [快速开始](#快速开始) · [历史版本](#历史版本-jyx2) · [文档导航](#文档导航) · [开源致谢](#第三方开源组件与致谢)

</div>

---

**《群侠传，启动！》（`jynew`）** 是一款免费、纯粹用爱发电的 **武侠 RPG 内容平台（带编辑器）**，致敬经典 DOS 游戏《金庸群侠传》。

项目基于 **Three.js + React 19 + TypeScript 5 + Tauri v2 (Rust)** 全面重构，在浏览器与跨端轻应用中 1:1 复刻了初代 Unity 完结版（`jyx2`）的全部 3D 实景、角色武学与剧情，内置官方所见即所得创作套件 **「侠启STUDIO」**，并全量支持**简体中文、繁體中文、English、日本語、한국어**多语言（支持根据操作系统语言自动初始化切换），面向全球玩家、MOD 作者与 AI 协作开发打造现代武侠生态。

> [!TIP]
> **零安装在线试玩**：无需下载客户端或安装 Unity，直接打开 **[https://jynew.github.io/jynew/](https://jynew.github.io/jynew/)** 即可畅玩全部内置 3D 武侠模组。

---

## 内置四大官方模组

网页版提供下列四个模组。Steam 默认内置《渡城残魂传》《无限肉鸽武侠 DEMO》和《江湖棋局》。

### 1. 《金庸群侠传 3D 复刻版》 `jyx2-remake`

原作 **河洛工作室**《金庸群侠传》。1:1 复刻开放江湖体验，涵盖 **85 处 3D 实景与大地图**、**320 位侠客**、**98 门武功特效**、**203 种道具秘籍**、**140 场战棋**、**1,020+ 段剧情** 与经典 **14 本天书主线**。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/jyx2-banner.png" alt="金庸群侠传 3D 复刻版 官方主视觉" width="100%" /><br/>
      <sub><b>官方主视觉</b><br/>原作者：河洛工作室 · 水墨群侠重绘</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-world-map.webp" alt="3D 江湖大地图（武当派地标）" width="100%" /><br/>
      <sub><b>3D 江湖大地图</b><br/>贴地门派地标、高清地形与水墨探索 HUD</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-heluo-inn.webp" alt="河洛客栈 3D 实景探索" width="100%" /><br/>
      <sub><b>河洛客栈 · 夜景实景</b><br/>暖光灯笼光照、萤火粒子与卡通描边角色</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/explore-wudang.webp" alt="武当派 3D 实景" width="100%" /><br/>
      <sub><b>武当派 · 日景实景</b><br/>石桥地形贴合、飘落花瓣与实时阴影</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-snow.webp" alt="雪原松林 3D 战棋战斗（斗胡斐）" width="100%" /><br/>
      <sub><b>雪原战棋 · 斗胡斐</b><br/>水墨战棋 HUD、飘雪氛围与敌方范围预览</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/tactical-battle-liupai-vfx.webp" alt="光明顶 24 人大规模 3D 战棋混战与武学特效（决战六派）" width="100%" /><br/>
      <sub><b>光明顶 24 人混战 · 决战六派</b><br/>六侠对阵六大门派、3D 武器挂点与实时武学特效</sub>
    </td>
  </tr>
</table>

### 2. 《渡城残魂传》 `jyx2-sample-ducheng`

官方默认原创悬疑武侠样例（3–4 小时主线）：扮演灵魂附身小乞丐的莫桥山庄掌门 **莫穿林**，在七日内穿梭 **21 处 3D 实景**、结交队友、习得武学并揭开死亡真相（含多结局、**249 段剧情** 与独立配乐库）。

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./jyx3/assets/banners/sample-banner.png" alt="渡城残魂传 主视觉海报" width="100%" /><br/>
      <sub><b>官方主视觉</b><br/>莫桥遗恨 · 七日破局</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/story-dialogue-ducheng.webp" alt="渡城残魂传 实景剧情与对话" width="100%" /><br/>
      <sub><b>莫穿林居 · 实景剧情</b><br/>灵魂半透明着色器与宣纸水墨立绘对话窗</sub>
    </td>
  </tr>
</table>

### 3. 《无限肉鸽武侠 DEMO》 `xiastart-roguelike`

无名山谷自动战棋爬塔构筑模组：含 **26 套战境**、**320 侠客池** 与 **98 门武学**；内置由纯 TypeScript MOD 扩展驱动的 **北丑三选一翻牌抽卡** 与 **「无名谷 · 气运阁」** 跨周目水墨成就面板。

<p align="center">
  <img src="./jyx3/assets/banners/roguelike-banner.png" alt="无限肉鸽武侠 DEMO 官方海报" width="100%" /><br/>
  <sub><b>《无限肉鸽武侠 DEMO》官方主视觉</b> · 百将构筑 · 无尽爬塔 · 自动战棋试炼</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-reward-draft.webp" alt="无限肉鸽武侠 怪人三选一抽卡" width="100%" /><br/>
      <sub><b>北丑战后三选一抽卡</b><br/>MOD 声明式自定义 UI：神兵 / 秘笈 / 豪侠三择一</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/roguelike-fortune.webp" alt="无限肉鸽武侠 气运阁水墨成就面板" width="100%" /><br/>
      <sub><b>无名谷 · 气运阁</b><br/>自定义数据表驱动的宣纸水墨成就与统计画卷</sub>
    </td>
  </tr>
</table>

### 4. 《江湖棋局·联机自走棋》 `jianghu-auto-chess`

**2–8 人在线对弈**。从首页进入「江湖棋局」→「进入游戏」→「联机大厅」，创建房间或加入后准备。首轮从同一组随机侠客中四选一，可以同选。每名侠客和自带武功都从 1 级开始。

每轮有 **55 秒备战**。从第 2 轮起，所有人看到相同的侠客、神兵和秘籍，各自购买，互不抢货。再招同一名侠客就能升星。你可以存银两吃利息，也可以升级商店，最多派 4 人出战。锁定阵容后观看 3D 战棋交锋。声望归零即淘汰，亚服最多在 10 轮内决出排名。

![Jianghu Auto Chess](./jyx3/public/assets/mods/autochess-banner.webp)

<table>
  <tr>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-draft.webp" alt="四选一确定首发侠客" width="100%" /><br/><sub>四选一确定首发侠客</sub></td>
    <td width="50%" align="center"><img src="./jyx3/docs/visuals/autochess-battle.webp" alt="3D 战棋自动交锋" width="100%" /><br/><sub>3D 战棋自动交锋</sub></td>
  </tr>
</table>

网页和 Steam 使用独立大厅。Steam 玩家须各自登录不同账号。掉线后可从大厅选择「重回棋局」。

[打开网页版](https://jynew.github.io/jynew/#/title/jianghu-auto-chess) · [玩法与实机截图](./jyx3/docs/AUTOCHESS_VISUAL_DESIGN.md) · [MOD 源码](./jyx3/builtin-mods/jianghu-auto-chess) · [复用联机模块](./jyx3/docs/MULTIPLAYER_MOD_MODULE.md)

---

## 侠启STUDIO

**侠启STUDIO** 是内置于《群侠传，启动！》的官方所见即所得（WYSIWYG）3D 武侠创作套件——在首页点击 **「制作工具」** 或打开任意本地工程即可启动。零 Unity 与商业插件依赖，支持全模块 Undo/Redo、Zod Schema 实时校验与一键 **▶ 试玩** 往返调试。

<p align="center">
  <img src="./docs/images/jyx3/studio-showcase.webp" alt="侠启STUDIO 官方 3D 武侠创作套件总览" width="100%" /><br/>
  <sub><b>侠启STUDIO</b> · 官方 3D 武侠 MOD 创作工作台</sub>
</p>

### 六大核心能力

| 模块 | 核心特性 |
| :--- | :--- |
| **01 · AI 友好工程** | 在线 MOD 一键克隆为本地多文件工程，自动生成 `AGENTS.md`、`ai-context.json` 与 `.jyx3/jyx3.d.ts`，支持磁盘重载 |
| **02 · 3D 实景编辑** | Unity 风格六面板停靠工作台与 5 套布局预设；支持原件无损覆写、可行走区笔刷、8 层 GPU 地形雕刻与实时光影后处理 |
| **03 · 战棋沙盘编辑** | 实景中直接涂刷可走格 / 障碍格 / 敌我出生点，支持原版格网导入、空间对齐与一键 `6v6` 自动布阵 |
| **04 · TypeScript 5 IDE** | 内置 Monaco 编辑器与 `defineMod` 分层 SDK，开放 **50 项强类型 Hook**、声明式 UI 面板与静态/沙盒双校验 |
| **05 · AG Grid 全量配表** | 统合角色/武学/道具/战斗/商店 5 张内置表与自定义数据表，支持表格直编、Excel 互通及 `CSV / ZIP` 批量同步 |
| **06 · 资产中心与发布** | 一站式管理 **933+ 项** 3D/特效/立绘/音库资产；集成 16:9 封面视觉工作室与 PC 端 **Steam 创意工坊** 发布 |

### 实机工作台截图

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-3d-scene.webp" alt="侠启STUDIO 3D 实景编辑器" width="100%" /><br/>
      <sub><b>3D 实景工作台</b><br/>多停靠面板、实景拾取与实时光照后处理</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-battlefield.webp" alt="侠启STUDIO 3D 战棋沙盘编辑器" width="100%" /><br/>
      <sub><b>3D 战棋沙盘编辑器</b><br/>实景格网刷涂、原版格网导入与自动 6v6 布阵</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-ts-ide.webp" alt="侠启STUDIO Monaco TypeScript 5 脚本工作区" width="100%" /><br/>
      <sub><b>Monaco TypeScript 5 脚本工作区</b><br/><code>defineMod</code> 分层 SDK、50 项 Hook 与沙盒试运行校验</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-data-grid.webp" alt="侠启STUDIO 游戏逻辑配置中心（AG Grid）" width="100%" /><br/>
      <sub><b>游戏逻辑配置中心（AG Grid）</b><br/>内置核心表 + 自定义数据表、Excel 互通与 CSV/ZIP 同步</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-asset-center.webp" alt="侠启STUDIO 全量资产中心" width="100%" /><br/>
      <sub><b>全量资产中心（933+）</b><br/>3D 模型 / 98 套战斗特效 / 立绘 / 音库统一预览与导入</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/jyx3/studio-project-settings.webp" alt="侠启STUDIO 工程设置与封面工作室" width="100%" /><br/>
      <sub><b>工程设置与封面工作室</b><br/>MOD 元信息、16:9 封面视觉预览与 Schema 实时诊断</sub>
    </td>
  </tr>
</table>

---

## 技术架构

```mermaid
flowchart LR
  Sources["MOD 数据源<br/>内置 · Steam · 远程 · 本地"] --> Store["Zustand 状态层<br/>mod / game / editor"]
  Store --> UI["React 19 + Tailwind v4<br/>商城 · 实机 · 侠启STUDIO"]
  Store --> Core["src/core 无头核心<br/>Zod · 战棋 · TS5 SDK · i18n"]
  Store --> Engine["src/engine 3D 引擎<br/>Three.js · 地形 · VFX"]
  Store --> Platform["src/platform 跨端层<br/>Web · Tauri v2 (Rust)"]
```

- **纯核心逻辑解耦**：`jyx3/src/core/` 零渲染与 DOM 依赖，以 Zod 作为唯一事实源自动导出 [`mod.schema.json`](./jyx3/schemas/mod.schema.json)，覆盖 **64+ 组 Vitest 自动化测试**。
- **全量多语言（i18n）引擎**：零外部依赖的纯核心多语言架构，完整覆盖**简体中文、繁體中文、English、日本語、한국어**，支持根据操作系统/浏览器/Tauri 本地语言自动初始化、按语种动态分包加载，并开放 MOD 级 `locales/` 与 `sdk.i18n`。
- **AI 原生多文件 MOD 规范**：本地工程自动拆分为 `mod.manifest.json`、`data/`、`scenes/`、`events/`、`scripts/**/*.ts`、`locales/` 与 `assets/`，配合 `pnpm run mod:project apply-patch` 执行经校验的增量修改。
- **跨端轻量化分发**：支持 GitHub Pages / Cloudflare Pages 静态 Web 部署（Plan-A 压缩）与 Tauri v2 原生轻端（Win / macOS / Linux / Android / iOS）。

<details>
<summary><b>展开查看：初代 <code>jyx2</code>（Unity 封存版）vs <code>jyx3</code> 演进对比</b></summary>
<br/>

| 维度 | 初代 `jyx2`（历史封存版） | `jyx3`（当前唯一活跃版本） |
| :--- | :--- | :--- |
| **底层技术栈** | Unity 2022.3 LTS (C# / UGUI / xLua) | **Three.js + React 19 + TypeScript 5 + Monaco / AG Grid + Tauri v2** |
| **游玩方式** | 下载安装原生客户端（Steam / TapTap / App Store） | **浏览器零安装即点即玩** + **PC / 移动轻量原生壳** |
| **MOD 创作工具** | Unity Editor + 商业插件（Odin Inspector 等） | **内置「侠启STUDIO」3D 创作套件**（零商业插件依赖） |
| **脚本与扩展** | xLua + ScriptableObject | **TypeScript 5 分层 SDK（50 项 Hook / 声明式 UI / 多语言）+ 原版 Lua 迁移** |
| **资产与包体** | AssetBundle 整包分发 | **离线 1:1 提取复用 + Plan-A 压缩（Meshopt + WebP + FFmpeg）** |
| **AI 协作与测试** | Unity 场景 YAML / 强引擎耦合 | **无头核心 + Zod Schema + 64+ 组单元测试 + 自动生成 `AGENTS.md`** |
| **维护状态** | 🔒 已完结并封存只读（[`jyx2/README.md`](./jyx2/README.md)） | 🚀 唯一活跃工作空间（[`jyx3/`](./jyx3/)） |

</details>

---

## 快速开始

所有活跃开发与命令均在 [`jyx3/`](./jyx3/) 目录下执行：

```bash
# 1. 克隆仓库并启用 jyx2 只读提交守卫
git clone https://github.com/jynew/jynew.git
cd jynew
git config core.hooksPath .githooks

# 2. 进入活跃工作空间并安装依赖
cd jyx3
pnpm install

# 3. 从只读归档 ../jyx2/ 离线同步立绘、音库、UI 与 MOD 数据到 public/
pnpm run import:jyx2

# 4. 启动开发服务器（访问 http://localhost:1420）
pnpm dev
```

> 推荐使用 IDE 打开 [`jyx3.code-workspace`](./jyx3.code-workspace)，仓库根目录亦已通过 [`.vscode/settings.json`](./.vscode/settings.json) 自动保护 `jyx2/**` 只读。

<details>
<summary><b>展开查看：常用校验、资产提取与多端打包命令</b></summary>
<br/>

```bash
# 在 jyx3/ 下执行
pnpm run typecheck             # TypeScript 严格类型检查
pnpm test                      # 运行全部 Vitest 单元测试
pnpm run validate:mod          # 校验默认或指定 MOD / 本地工程
pnpm run build                 # 默认打包（sample + autochess）
pnpm run build:all             # 全量打包（sample + roguelike + jyx2 + autochess + Plan-A 压缩）
pnpm run deploy:pages          # 一键发布 Web 成品至 GitHub Pages
pnpm run tauri:dev             # 启动 Tauri v2 桌面轻端调试
pnpm run tauri:build           # 打包 Windows / macOS / Linux 原生安装包

# 如需重新从 ../jyx2/ 离线提取 3D 实景 / 特效 / 武器模型：
# pnpm run export:jyx2-3d      # 需本机 Unity 2022.3
# pnpm run export:vfx          # 提取 98 套 3D 粒子/网格武学特效
# pnpm run export:weapons      # 提取武器挂点与 FBX 模型
```

跨端打包（Android / iOS）与 Web 部署细则请见 [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) 与 [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md)。

</details>

<details>
<summary><b>展开查看：仓库目录结构</b></summary>
<br/>

```text
jynew/
├── jyx3/                       # [唯一活跃工作空间] 引擎、MOD 商城、侠启STUDIO 与 Tauri v2 轻端
│   ├── src/                    #   core (无头核心/多语言) / engine (Three.js) / store / platform / ui / assets
│   ├── scripts/                #   离线资产提取、MOD 校验、AI 工程 CLI 与 Plan-A 压缩管线
│   ├── schemas/                #   自动导出的 JSON Schema (mod.schema.json)
│   ├── src-tauri/              #   Rust + Tauri v2 多端轻端壳与本地工程 IPC
│   ├── local-mods/             #   本地多文件 AI 友好 MOD 工作区（git-ignored）
│   ├── docs/                   #   专题技术文档
│   └── AGENTS.md               #   Level 1：工作空间 AI 开发者指南
├── jyx2/                       # [历史封存只读] 初代 Unity 2022.3 LTS 完结版（对照参考与离线提取源）
├── docs/
│   ├── JYX2_ARCHIVE.md         #   jyx2 封存说明与 1:1 只读对照索引
│   └── images/jyx3/            #   首页实机展示截图
├── AGENTS.md                   # Level 0：仓库级 AI 入口规则与渐进式文档导航
├── jyx3.code-workspace         # 聚焦 jyx3/ 的 IDE 工作区配置
├── LICENSE                     # 项目授权协议（需授权使用）
└── COMMUNITY_LICENSE_FOR_JYX2/ # 补充的社区素材协议
```

</details>

---

## 历史版本 (jyx2)

> [!NOTE]
> 在《群侠传，启动！》诞生之前，基于 **Unity 2022.3 LTS** 的初代版本 **`jyx2`** 凝聚了社区数年心血，现已**正式完结并封存为只读归档**，作为项目的历史基石持续为《群侠传，启动！》提供 1:1 玩法对照与离线资产提取源。

| 历史入口 | 说明 |
| :--- | :--- |
| **[`jyx2/README.md`](./jyx2/README.md)** | 原版 `jyx2` 完整历史首页（中英双语），含原版截图、已完结清单与历史玩家 Q 群 |
| **[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)** | `jyx2/` 封存说明及 C# 玩法 / 战棋 / xLua / UGUI / MOD 资产 1:1 只读对照表 |
| **初代历史发行渠道** | [Steam](https://store.steampowered.com/app/2098790/) · [TapTap](https://www.taptap.cn/app/246004) · [App Store（非中国大陆区）](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116) · [历史包体 Wiki](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) |
| **初代历史参考与美术源** | [飞书开发者手册](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) · [视频教程](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) · [美术源文件 `jynew_art`](https://github.com/jynew/jynew_art) |

---

## 文档导航

仓库采用 **Level 0 → Level 1 → Level 2** 渐进式文档结构，方便人类开发者与 AI Agent 按需查阅：

| 层级 | 文档 | 适用场景 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | 仓库边界、`jyx2/` 只读封存规则与 AI 任务路由 |
| **Level 1** | [`jyx3/README.zh-CN.md`](./jyx3/README.zh-CN.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | 《群侠传，启动！》上手指南、模块分层与扩展配方 |
| **Level 2** | [`CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) · [`MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | RPG / 战棋核心、脚本事件、存档隔离与 MOD Schema |
| **Level 2** | [`ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) · [`ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | Three.js 材质/地形/VFX 与离线资产提取压缩管线 |
| **Level 2** | [`EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) · [`TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | MOD 商城、侠启STUDIO、本地工程与自动化测试规范 |
| **Level 2** | [`CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) · [`WEB_DEPLOYMENT.md`](./jyx3/docs/WEB_DEPLOYMENT.md) | Web 静态部署与 PC / Android / iOS（Tauri v2）打包 |

---

## 第三方开源组件与致谢

《群侠传，启动！》（`jynew`）基于以下优秀开源项目构建，衷心感谢各位原作者与社区贡献者。全部署名由 [`openSourceCredits.ts`](./jyx3/src/core/meta/openSourceCredits.ts) 统一维护，并同步展示于编辑器 **「帮助 → 编辑器信息」** 与游戏标题屏 **「版本信息」**。

### 核心运行时与编辑器

| 组件 | 包名 | 协议 | 用途 |
| :--- | :--- | :--- | :--- |
| **[Three.js](https://threejs.org/)** | `three` | MIT | 3D 场景渲染、着色器、骨骼动画、粒子特效与 Gizmo |
| **[React](https://react.dev/)** | `react` / `react-dom` | MIT | 游戏实机 UI、MOD 应用商城与侠启STUDIO 界面框架 |
| **[AG Grid Community](https://www.ag-grid.com/)** | `ag-grid-community` / `ag-grid-react` | MIT | 游戏逻辑配置中心可编辑电子表格引擎 |
| **[Monaco Editor](https://github.com/microsoft/monaco-editor)** | `monaco-editor` | MIT | 内置 VS Code 同款 TypeScript 脚本 IDE 与智能补全 |
| **[Sucrase](https://github.com/alangpierce/sucrase)** | `sucrase` | MIT | 浏览器端轻量化 TypeScript MOD 脚本即时转译运行时 |
| **[Zustand](https://github.com/pmndrs/zustand)** | `zustand` | MIT | 游戏运行时、编辑器撤销重做、停靠布局与商城状态管理 |
| **[Zod](https://zod.dev/)** | `zod` | MIT | MOD Schema 定义、跨表引用校验与 JSON Schema 导出 |
| **[Lucide Icons](https://lucide.dev/)** | `lucide-react` | ISC | 编辑器工具栏、菜单栏与界面矢量图标库 |
| **[Tauri v2 & Serde](https://v2.tauri.app/)** | `@tauri-apps/api` / `tauri` / `tauri-plugin-opener` / `serde` / `serde_json` | Apache-2.0 OR MIT | 桌面与移动端原生轻端壳及本地工程 IPC |
| **[reqwest](https://github.com/seanmonstar/reqwest)** | `reqwest` | Apache-2.0 OR MIT | PC 本地端 Steam 创意工坊元数据查询与目录同步 |

### 构建、测试与离线资产工具链

| 组件 | 包名 | 协议 | 用途 |
| :--- | :--- | :--- | :--- |
| **[TypeScript](https://www.typescriptlang.org/)** | `typescript` | Apache-2.0 | 全工程静态类型检查、SDK 类型生成与脚本编译校验 |
| **[Vite](https://vite.dev/)** | `vite` / `@vitejs/plugin-react` | MIT | 本地开发服务器、HMR 热更新与生产分包构建 |
| **[Tailwind CSS](https://tailwindcss.com/)** | `tailwindcss` / `@tailwindcss/vite` | MIT | 编辑器与界面原子化 CSS 样式系统 |
| **[Vitest](https://vitest.dev/)** | `vitest` | MIT | 无头核心领域逻辑与 3D 引擎自动化单元测试框架 |
| **[tsx](https://tsx.hirok.io/)** | `tsx` | MIT | 离线 CLI 工具、MOD 校验与资产提取管线执行器 |
| **[Wasmoon](https://github.com/ceifa/wasmoon)** | `wasmoon` | MIT | Lua 5.4 WASM 虚拟机（旧版 JYX2 Lua 离线迁移对照） |
| **[meshoptimizer](https://github.com/zeux/meshoptimizer)** | `meshoptimizer` | MIT | 离线 Web 发布 Plan-A 3D GLB 模型网格压缩优化 |
| **[sharp](https://sharp.pixelplumbing.com/)** | `sharp` | Apache-2.0 | 离线纹理、立绘与封面图片 WebP 压缩转换 |
| **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** | `ffmpeg-static` | GPL-3.0-or-later | 离线构建期 BGM/SFX 音频转码（不打入运行时产物） |

---

## 捐赠与支持者名单

本项目核心功能、内置作品与 **侠启STUDIO** 编辑器永久免费。所有自愿无偿捐赠均用于项目开发与必要基础设施维护，支持者名单自动同步展示于此及应用内「关于」页面。

<!-- DONORS:START -->
<p align="center">
  <a href="https://github.com/sponsors/chenggongchina"><img src="https://img.shields.io/badge/GitHub_Sponsors-GitHub%20Sponsors%EF%BC%88%E6%B5%B7%E5%A4%96%E6%94%AF%E6%8C%81%EF%BC%89-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="GitHub Sponsors" /></a>
  <a href="https://ifdian.net/a/jynew"><img src="https://img.shields.io/badge/Afdian-%E7%88%B1%E5%8F%91%E7%94%B5%EF%BC%88%E5%BE%AE%E4%BF%A1%20%2F%20%E6%94%AF%E4%BB%98%E5%AE%9D%EF%BC%89-b91c1c?style=for-the-badge" alt="Afdian" /></a>
</p>

<p align="center"><sub>爱发电与 GitHub Sponsors 新捐赠将通过 GitHub Actions 每 6 小时自动同步展示于此。</sub></p>

<details>
<summary><b>JYX2 开发期间捐款名单（2022-03 ~ 2023-02，共 331 位支持者） — 点击展开</b></summary>

<p><sub>以下支持者于 JYX2 开发期间（2022-03-24 至 2023-02-02）通过微信 / 支付宝自愿捐赠（仅统计捐款者，不含支出）。</sub></p>

#### 特别鸣谢 · Tier 5（￥298+） (1)

<p><code>w&#42;i</code></p>

#### 核心支持 · Tier 4（￥98+） (50)

<p><code>&#42;生</code> <code>S&#42;e ×2</code> <code>&#42;&#42;梁</code> <code>&#42;宇 ×4</code> <code>&#42;超 ×2</code> <code>&#42;&#42;昊</code> <code>&#42;学</code> <code>&#42;浩 ×2</code> <code>&#42;六</code> <code>&#42;龙 ×2</code> <code>A&#42;l</code> <code>s&#42;r</code> <code>&#42;羊</code> <code>&#42;重</code> <code>A&#42;e</code> <code>&#42;） ×2</code> <code>&#42;&#42;晨</code> <code>&#42;鸟</code> <code>&#42;一</code> <code>a&#42;t</code> <code>&#42;員</code> <code>赵壬</code> <code>&#42;星</code> <code>&#42;H</code> <code>&#42;&#42;搏</code> <code>&#42;克 ×2</code> <code>&#42;洛</code> <code>匿名支持者 ×2</code> <code>匿名支持者</code> <code>&#42;&#42;琛</code> <code>&#42;&#42;天</code> <code>&#42;健</code> <code>&#42;畔</code> <code>&#42;晨</code> <code>&#42;鑫</code> <code>H&#42;O</code> <code>&#42;岚</code> <code>&#42;欣</code> <code>&#42;搓</code> <code>k&#42;e</code> <code>&#42;雷</code> <code>&#42;&#42;清</code> <code>&#42;东</code> <code>&#42;哲</code> <code>&#42;誉</code> <code>&#42;&#42;纳</code> <code>&#42;&#42;洋</code> <code>G&#42;o ×2</code> <code>峻秀</code> <code>&#42;快</code></p>

#### 热心支持 · Tier 3（￥48+） (54)

<p><code>&#42;果</code> <code>&#42;湛</code> <code>&#42;师 ×2</code> <code>&#42;雅 ×2</code> <code>&#42;彪</code> <code>&#42;帆</code> <code>&#42;酱</code> <code>&#42;鱼</code> <code>旭明 ×3</code> <code>&#42;。 ×3</code> <code>&#42;昊</code> <code>&#42;哥 ×2</code> <code>&#42;气</code> <code>0&#42;0</code> <code>&#42;子 ×2</code> <code>&#42;舒</code> <code>&#42;琪</code> <code>&#42;圈</code> <code>匿名支持者</code> <code>&#42;剑</code> <code>c&#42;c</code> <code>V&#42;c</code> <code>&#42;乐 ×2</code> <code>&#42;&#42;宽</code> <code>&#42;月 ×2</code> <code>&#42;车</code> <code>&#42;源 ×3</code> <code>&#42;迪</code> <code>&#42;极</code> <code>&#42;&#39;</code> <code>&#42;奇</code> <code>&#42;胖</code> <code>&#42;少 ×2</code> <code>&#42;蛛</code> <code>O&#42;i</code> <code>&#42;岩</code> <code>&#42;冬</code> <code>&#42;啡</code> <code>V&#42;p</code> <code>&#42;羡</code> <code>&#42;春</code> <code>H&#42;n</code> <code>&#42;爹</code> <code>&#42;强</code> <code>&#42;云</code> <code>&#42;&#42;宇 ×2</code> <code>&#42;&#42;粱</code> <code>&#42;锴</code> <code>&#42;夜</code> <code>F&#42;n</code> <code>&#42;泰</code> <code>&#42;&#42;尘</code> <code>D&#42;R</code> <code>张友遵</code></p>

#### 清茶支持 · Tier 2（￥18+） (76)

<p><code>&#42;聖</code> <code>&#42;蛟</code> <code>2&#42;5</code> <code>&#42;刚</code> <code>&#42;、</code> <code>&#42;剑</code> <code>&#42;科</code> <code>&#42;流</code> <code>&#42;虎</code> <code>&#42;&#42;臻</code> <code>&#42;鸣</code> <code>&#42;尧 ×2</code> <code>Z&#42;F</code> <code>&#42;伞</code> <code>&#42;念 ×2</code> <code>^&#42;^</code> <code>&#42;炳</code> <code>&#42;波</code> <code>&#42;凯</code> <code>&#42;手</code> <code>&#42;. ×2</code> <code>&#42;弦</code> <code>&#42;姆</code> <code>&#42;儿</code> <code>&#42;根</code> <code>&#42;盖 ×2</code> <code>&#42;🐍</code> <code>&#42;🐯</code> <code>&#42;良</code> <code>&#42; ×2</code> <code>&#42;虾</code> <code>&#42;人 ×2</code> <code>&#42;毅</code> <code>&#42;稳</code> <code>&#42;任</code> <code>&#42;西</code> <code>甄宇晨</code> <code>&#42;&#42;波</code> <code>&#42;醜</code> <code>&#42;&#42;群</code> <code>&#42;伟</code> <code>F&#42;o</code> <code>&#42;我</code> <code>&#42;限</code> <code>&#42;楼</code> <code>&#42;了 ×2</code> <code>&#42;&#42;举</code> <code>&#42;&#42;坚</code> <code>&#42;&#42;聪</code> <code>B&#42;u</code> <code>b&#42;a</code> <code>p&#42;l</code> <code>&#42;翔</code> <code>&#42;笑</code> <code>&#42;&#42;元</code> <code>&#42;鸭</code> <code>&#42;嵩</code> <code>&#42;瑞</code> <code>&#42;心</code> <code>&#42;蝉</code> <code>&#42;城</code> <code>&#42;君 ×2</code> <code>&#42;坤</code> <code>&#42;&#42;伟</code> <code>c&#42;</code> <code>&#42;鸿</code> <code>&#42;德</code> <code>&#42;Q</code> <code>&#42;菜</code> <code>&#42;格</code> <code>&#42;枫</code> <code>&#42;信</code> <code>&#42;栋</code> <code>&#42;&#42;越</code> <code>&#42;日</code> <code>&#42;&#42;彬</code></p>

#### 心意支持 · Tier 1（￥6+） (150)

<p><code>O&#42;g</code> <code>摆&#42;5</code> <code>F&#42;h</code> <code>&#42;士</code> <code>&#42;朋</code> <code>y&#42;h</code> <code>S&#42;u</code> <code>&#42;&#42;益</code> <code>Q&#42;o</code> <code>&#42;&#42;言</code> <code>&#42;历</code> <code>&#42;照</code> <code>德&#42;7</code> <code>&#42;灼</code> <code>&#42;闹</code> <code>&#42;杰</code> <code>&#42;富</code> <code>&#42;响</code> <code>&#42;U</code> <code>&#42;头 ×2</code> <code>&#42;&#42;泉</code> <code>&#42;牛</code> <code>&#42;锁</code> <code>B&#42;. ×2</code> <code>&#42;违</code> <code>y&#42;l</code> <code>&#42;卜</code> <code>&#42;二</code> <code>&#42;文</code> <code>&#42;😎</code> <code>&#42;&#42;强</code> <code>李&#42;u</code> <code>h&#42;l</code> <code>S&#42;F</code> <code>&#42;庄</code> <code>&#42;辰</code> <code>&#42;辛</code> <code>&#42;洋</code> <code>&#42;y</code> <code>&#42;海</code> <code>&#42;佳</code> <code>&#42;磊</code> <code>S&#42;h</code> <code>&#42;瘋</code> <code>&#42;鸿</code> <code>&#42;&#42;明</code> <code>&#42;馍</code> <code>&#42;睡</code> <code>&#42;翼</code> <code>&#42;邢</code> <code>K&#42;n</code> <code>&#42;&#42;博</code> <code>&#42;&#42;农</code> <code>&#42;🍋</code> <code>&#42;呆</code> <code>&#42;默</code> <code>&#42;维</code> <code>&#42;羽</code> <code>匿名支持者</code> <code>&#42;蒙</code> <code>&#42;豆</code> <code>&#42;江</code> <code>&#42;&#42;静</code> <code>T&#42;w</code> <code>&#42;🍊</code> <code>匿名支持者</code> <code>中&#42;9</code> <code>&#42;曹</code> <code>能&#42;5</code> <code>王小宝</code> <code>&#42;成</code> <code>&#42;冯</code> <code>&#42;见</code> <code>&#42;&#42;巍</code> <code>&#42;&#42;欢</code> <code>&#42;&#42;玮</code> <code>&#42;尘</code> <code>&#42;呼</code> <code>&#42;&#42;文</code> <code>&#42;&#42;毅</code> <code>X&#42;.</code> <code>&#42;&#42;超</code> <code>&#42;贾</code> <code>&#42;杨</code> <code>l&#42;n</code> <code>&#42;勳</code> <code>&#42;&#42;泽</code> <code>&#42;🐵</code> <code>&#42;铁</code> <code>&#42;仁</code> <code>&#42;痕</code> <code>L&#42;M</code> <code>&#42;法</code> <code>M&#42;e</code> <code>&#42;&#42;林</code> <code>H&#42;g</code> <code>&#42;基 ×2</code> <code>&#42;妄</code> <code>&#42;白</code> <code>T&#42;a</code> <code>&#42;🚀</code> <code>&#42;&#42;军</code> <code>t&#42;o</code> <code>&#42;高 ×4</code> <code>&#42;&#42;庆 ×2</code> <code>N&#42;h</code> <code>R&#42;e</code> <code>&#42;铖</code> <code>&#42;&#42;杨</code> <code>&#42;台</code> <code>&#42;尔</code> <code>&#42;南</code> <code>H&#42;H</code> <code>{&#42;}</code> <code>&#42;&#42;飞</code> <code>&#42;钢</code> <code>&#42;宁</code> <code>&#42;波</code> <code>&#42;夫</code> <code>&#42;开</code> <code>&#42;郡</code> <code>&#42;&#42;儒</code> <code>A&#42;</code> <code>&#42;丽</code> <code>&#42;T</code> <code>&#42;黄</code> <code>v&#42;r</code> <code>&#42;風</code> <code>&#42;&#42;在</code> <code>&#42;&#42;柱</code> <code>m&#42;c</code> <code>&#42;糜</code> <code>&#42;研</code> <code>&#42;森</code> <code>&#42;舟</code> <code>F&#42;H</code> <code>&#42;晨</code> <code>I&#42;g</code> <code>&#42;&#42;涛</code> <code>&#42;&#36;</code> <code>&#42;分</code> <code>&#42;戌</code> <code>&#42;柯</code> <code>&#42;&#42;捷</code> <code>I&#42;&#42;G</code> <code>&#42;&#42;龙</code> <code>&#42;落</code> <code>F&#42;a</code> <code>I&#42;G</code> <code>M&#42;k</code></p>

</details>

<p align="center"><sub>共 331 位支持者（含 JYX2 开发期间捐款 331 位） · 最近同步：2026-12-21 · <a href="./DONORS.md">查看完整捐赠者名单</a></sub></p>
<!-- DONORS:END -->

---

## 授权声明与社区

> [!IMPORTANT]
> **社区承诺**：本项目除爱好者自愿捐款外，不在任何渠道获取收入。全部代码、资源与包体仅供学习交流，严禁用于任何商业用途；未经允许禁止在本项目及其 MOD 以外的任何场景使用本项目素材（含非商用），违者记入 [耻辱榜](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C)。

- **授权协议**：本项目代码与资源受[项目授权协议](./LICENSE)约束：未经本项目公开声明授权，不得使用本工程任何资源和代码，严禁任何未授权的商业使用。部分目录和素材另受 [金庸群侠传 3D 重制版社区素材协议](./COMMUNITY_LICENSE_FOR_JYX2) 补充约束。
- **社区与交流**：[贡献指南](./CONTRIBUTING.md) · [素材授权列表](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) · [GitHub Sponsors](https://github.com/sponsors/chenggongchina) · [爱发电](https://ifdian.net/a/jynew) · [捐赠者名单](./DONORS.md) · [捐助项目](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE) · [美术源文件 `jynew_art`](https://github.com/jynew/jynew_art) · [玩家论坛](https://tiexuedanxin.net/forum-38290-1.html) · [联系我们](mailto:jy_remastered@163.com)
