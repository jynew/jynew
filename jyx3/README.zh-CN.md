[English](./README.md) · **简体中文** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md)

# 《群侠传，启动！》 · 武侠 RPG 内容平台与「侠启STUDIO」编辑器

**`jyx3/`** 是 `jynew` 项目的**唯一活跃工作空间**，承载带所见即所得编辑器的武侠 RPG 内容平台，在浏览器与 Rust 轻端（Tauri v2）中 **1:1 复刻已封存的 `jyx2`（金庸群侠传 3D 重制版 & 渡城残魂传 & 无限肉鸽武侠）** 的全部体验，同时面向人类开发者与 AI Agent 深度优化。

## 核心特性

- **1:1 复刻 `jyx2` 全部 3D 实景、角色动画、武器挂点、武学特效与剧情内容**
  - **离线实景与资源提取管线**：从只读归档 [`../jyx2/`](../docs/JYX2_ARCHIVE.md) 离线提取 `146+` 个 Unity 3D 场景与 NavMesh（`export:jyx2-3d`）、`98` 套粒子/网格 3D 武学特效（`export:vfx`）、角色武器挂点与 FBX 模型（`export:weapons`）以及立绘、道具图标、分 MOD 独立 MP3 音库、UI 与原版脚本（`import:jyx2`）。
  - **模块化 Three.js 3D 引擎（`src/engine/`）**：由 [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts) 编排，覆盖 [`NativeMaterialSystem.ts`](src/engine/pipeline/NativeMaterialSystem.ts)（15 种 JYX2 着色模式）、[`NativeTerrainSystem.ts`](src/engine/pipeline/NativeTerrainSystem.ts)（8 层 GPU 地形 Splatting 与可雕刻地形）、[`WeaponMountManager.ts`](src/engine/character/WeaponMountManager.ts)、[`Jyx2VfxPlayer.ts`](src/engine/battle/Jyx2VfxPlayer.ts) 与自适应 DRS 渲染。
  - **TypeScript 5 分层 MOD SDK + EventGraph**：内置 `defineMod` TypeScript SDK（50 项强类型 Hook、声明式自定义 UI 面板、`sdk.i18n`），并支持 21 种节点的可视化 `EventGraph` 剧情图与原版 JYX2 Lua 离线迁移。
- **全量多语言（i18n）架构**
  - 零外部依赖的纯核心多语言引擎（`src/core/i18n/`），完整支持**简体中文（`zh-CN`）、繁體中文（`zh-TW`）、English（`en`）、日本語（`ja`）、한국어（`ko`）**。
  - 启动时根据操作系统 / 浏览器 / Tauri 本地语言自动初始化切换，支持按语种动态分包加载、零刷新即时切换，并开放 MOD 级 `locales/` 目录与 `sdk.i18n`。
- **MOD 应用商城 & 停靠式所见即所得（WYSIWYG）MOD 工坊（侠启STUDIO）**
  - 支持内置数据源、远程 HTTP(S) `catalog.json` 订阅、PC 端 Steam 创意工坊、在线只读 MOD 一键克隆为本地多文件工作区（`local-mods/`）、可自由停靠分屏的多面板 IDE（3D 场景/地形雕刻/可行走区绘制/战场格网/资产中心/Monaco TS5 编辑器/AG Grid 游戏逻辑配置中心）、全模块 Undo/Redo 与一键 **▶ 实时试玩**。
- **AI 原生架构 + 渐进式文档 + 多端轻端（Tauri v2）**
  - 纯核心逻辑（`src/core/`）与渲染彻底解耦，提供 Zod 强类型校验、自动导出 [`schemas/mod.schema.json`](schemas/mod.schema.json)、64+ 组 Vitest 单元测试与本地 MOD 自动生成独立 `AGENTS.md` + `ai/ai-context.json`。
  - 支持按需裁剪内置 MOD、Plan-A Web 资产压缩（`optimize:dist`），并可通过 `src-tauri/` 打包 Windows / macOS / Linux / Android / iOS 原生轻端。

## 快速开始

```bash
cd jyx3
pnpm install
# 若首次拉取且需要完整内置 MOD 资产（从只读 ../jyx2 离线提取到 public/）：
# pnpm run export:jyx2-3d    # 需要本机安装 Unity 2022.3（重新导出 3D 场景时使用）
# pnpm run export:vfx        # 提取 3D 战斗特效
# pnpm run export:weapons    # 提取武器挂点与模型
pnpm run import:jyx2         # 同步立绘、分 MOD 音库、UI、脚本并生成 public/mods/*.json
pnpm dev                     # 启动开发服务器，访问 http://localhost:1420
```

## 常用构建与校验命令

**联机样例** [江湖棋局](docs/AUTOCHESS_VISUAL_DESIGN.md) 支持 2–8 人同局。首轮从同一组随机侠客中四选一，侠客和武功均从 1 级开始。之后用银两招人升星、买神兵秘籍，或存钱吃利息、升级商店。网页和 Steam 各用独立大厅，由亚服计算战斗与排名。[联机模块](docs/MULTIPLAYER_MOD_MODULE.md) 提供建房、加入、重连与服务器战报播放示例。

`pnpm run build:local` → Steam (`sample`, `roguelike`, `autochess`)

`pnpm run build:all` → Web (`sample`, `roguelike`, `jyx2`, `autochess`)

```bash
pnpm run typecheck                                # TypeScript 严格检查
pnpm test                                         # 运行全部 Vitest 单元测试
pnpm run validate:mod                             # 校验默认或指定 MOD / 本地工程目录
pnpm run export:schema                            # 重新导出 schemas/mod.schema.json
pnpm run generate:sdk-dts                         # 重新生成 src/sdk/generatedSdkDts.ts
pnpm run build                                    # 默认打包（sample + autochess）
pnpm run build:roguelike                          # 打包：sample + roguelike
pnpm run build:all                                # 全量打包：sample + roguelike + jyx2 + autochess
pnpm run build:web -- --mods=sample,roguelike     # 自定义组合（支持 --interactive）
pnpm run optimize:dist                            # Plan-A Web 打包压缩（Meshopt + WebP + FFmpeg）
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

## 渐进式文档索引

- **Level 0（仓库总入口）**：[`../AGENTS.md`](../AGENTS.md)
- **Level 1（引擎概览）**：[`AGENTS.md`](AGENTS.md) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Level 2（专题深入）**：
  - [`docs/CORE_AND_EVENTS.md`](docs/CORE_AND_EVENTS.md) — 纯核心 RPG、战棋引擎、EventGraph、存档隔离与路由
  - [`docs/ENGINE_3D.md`](docs/ENGINE_3D.md) — 模块化 Three.js 3D 引擎、材质、地形、角色武器、VFX 与编辑器控制器
  - [`docs/EDITOR_AND_MOD_WORKFLOW.md`](docs/EDITOR_AND_MOD_WORKFLOW.md) — MOD 商城、停靠式 IDE 编辑器与本地 MOD 工作区
  - [`docs/MOD_SCHEMA.md`](docs/MOD_SCHEMA.md) — `.jyx3mod.json` 与多文件工程目录 Schema 规范
  - [`docs/ASSET_PIPELINE.md`](docs/ASSET_PIPELINE.md) — `jyx2/` 只读离线提取、资产组织、音库隔离与 Web 压缩管线
  - [`docs/TESTING_AND_INVARIANTS.md`](docs/TESTING_AND_INVARIANTS.md) — 测试清单、无头浏览器验证静音规范与关键架构不变量
  - [`docs/CROSS_PLATFORM.md`](docs/CROSS_PLATFORM.md) — Web / PC / Android / iOS（Tauri v2）打包与 Rust IPC

## 第三方开源组件与致谢

本工程由 **`jynew`** 维护，构建与运行依赖于以下第三方开源组件（同步展示于编辑器 **「帮助 → 编辑器信息」** 与标题屏 **「版本信息」**，由 [`src/core/meta/openSourceCredits.ts`](src/core/meta/openSourceCredits.ts) 统一管理并受单元测试校验）：

| 分类 | 组件 | 协议 | 用途 |
| :--- | :--- | :--- | :--- |
| 运行时/引擎 | **[Three.js](https://threejs.org/)** (`three`) | MIT | 3D 场景渲染、着色器材质、骨骼动画、粒子特效与 Gizmo |
| 运行时/UI | **[React](https://react.dev/)** (`react`, `react-dom`, `scheduler`) | MIT | 游戏界面、MOD 商城与创作工坊 UI 框架 |
| 编辑器表格 | **[AG Grid Community](https://www.ag-grid.com/)** (`ag-grid-community`, `ag-grid-react`) | MIT | 配置表开源可编辑电子表格系统（直编、列筛选、排序、虚拟滚动） |
| 脚本 IDE | **[Monaco Editor](https://github.com/microsoft/monaco-editor)** (`monaco-editor`) | MIT | 内置 VS Code 同款 TypeScript 脚本编辑器与语言服务 |
| 脚本运行时 | **[Sucrase](https://github.com/alangpierce/sucrase)** (`sucrase`) | MIT | 浏览器端 TypeScript MOD 脚本即时转译与执行 |
| 状态管理 | **[Zustand](https://github.com/pmndrs/zustand)** (`zustand`) | MIT | 游戏、编辑器、停靠布局与 MOD 商城状态管理 |
| 数据校验 | **[Zod](https://zod.dev/)** (`zod`) | MIT | MOD Schema 定义、跨表引用校验与 JSON Schema 导出 |
| 图标库 | **[Lucide Icons](https://lucide.dev/)** (`lucide-react`) | ISC | 编辑器与界面矢量图标库 |
| 跨端轻端 | **[Tauri v2 & Serde](https://v2.tauri.app/)** (`@tauri-apps/api`, `tauri`, `tauri-plugin-opener`, `serde`, `serde_json`) | Apache-2.0 OR MIT | 桌面与移动端原生壳及本地工作区 IPC |
| 本地网络 | **[reqwest](https://github.com/seanmonstar/reqwest)** (`reqwest`) | Apache-2.0 OR MIT | PC 本地端 Steam 创意工坊元数据查询与目录同步 HTTPS 客户端 |
| 工具链 | **[TypeScript](https://www.typescriptlang.org/)** (`Apache-2.0`) · **[Vite](https://vite.dev/)** (`MIT`) · **[Tailwind CSS](https://tailwindcss.com/)** (`MIT`) · **[Vitest](https://vitest.dev/)** (`MIT`) · **[tsx](https://tsx.hirok.io/)** (`MIT`) · **[Wasmoon](https://github.com/ceifa/wasmoon)** (`MIT`) · **[meshoptimizer](https://github.com/zeux/meshoptimizer)** (`MIT`) · **[sharp](https://sharp.pixelplumbing.com/)** (`Apache-2.0`) · **[ffmpeg-static](https://github.com/eugeneware/ffmpeg-static)** (`GPL-3.0-or-later`，仅离线构建转码使用) | 见左 | 类型检查、打包构建、样式、测试与离线资产压缩转码管线 |
