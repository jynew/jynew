# JYX3 · 新一代 Web / Three.js 完整复刻版《金庸群侠传 3D 重制版》

**JYX3** 是 `jynew` 项目的**唯一活跃工作空间**与下一代 Web-First 3D 武侠战棋 RPG 引擎 / 所见即所得 MOD 工坊，在浏览器与 Rust 轻端（Tauri v2）中 **1:1 复刻已封存的 `jyx2`（金庸群侠传 3D 重制版 & 渡城残魂传 & 无限肉鸽武侠）** 的全部体验，同时面向人类开发者与 AI Agent 深度优化。

## 核心特性

- **1:1 复刻 `jyx2` 全部 3D 实景、角色动画、武器挂点、武学特效与剧情内容**
  - **离线实景与资源提取管线**：从只读归档 [`../jyx2/`](../docs/JYX2_ARCHIVE.md) 离线提取 `146+` 个 Unity 3D 场景与 NavMesh（`export:jyx2-3d`）、`98` 套粒子/网格 3D 武学特效（`export:vfx`）、角色武器挂点与 FBX 模型（`export:weapons`）以及立绘、道具图标、分 MOD 独立 MP3 音库、UI 与原版脚本（`import:jyx2`）。
  - **模块化 Three.js 3D 引擎（`src/engine/`）**：由 [`WuxiaEngine.ts`](src/engine/WuxiaEngine.ts) 编排，覆盖 [`NativeMaterialSystem.ts`](src/engine/pipeline/NativeMaterialSystem.ts)（15 种 JYX2 着色模式）、[`NativeTerrainSystem.ts`](src/engine/pipeline/NativeTerrainSystem.ts)（8 层 GPU 地形 Splatting 与可雕刻地形）、[`WeaponMountManager.ts`](src/engine/character/WeaponMountManager.ts)、[`Jyx2VfxPlayer.ts`](src/engine/battle/Jyx2VfxPlayer.ts) 与自适应 DRS 渲染。
  - **内置 Lua 5.4 WASM 虚拟机（`wasmoon`）**：通过协程 `:await()` 桥接直接运行原版 1,020+ 段 `ka*.lua` 与 249 段 `SAMPLE/*.lua` 剧情脚本，同时支持 21 种节点的可视化 `EventGraph` 剧情图。
- **MOD 应用商城 & 停靠式所见即所得（WYSIWYG）MOD 工坊**
  - 支持内置数据源、远程 HTTP(S) `catalog.json` 订阅、在线只读 MOD 一键克隆为本地多文件工作区（`local-mods/`）、可自由停靠分屏的 10 标签 IDE（3D 场景/地形雕刻/可行走区绘制/战场格网/资产中心/Monaco Lua 编辑器/角色武学道具战斗商店全数据编辑）、全模块 Undo/Redo 与一键 **▶ 实时试玩**。
- **AI 原生架构 + 渐进式文档 + 多端轻端（Tauri v2）**
  - 纯核心逻辑（`src/core/`）与渲染彻底解耦，提供 Zod 强类型校验、自动导出 [`schemas/mod.schema.json`](schemas/mod.schema.json)、35 组 Vitest 单元测试与本地 MOD 自动生成独立 `AGENTS.md` + `ai/ai-context.json`。
  - 支持按需裁剪内置 MOD、Plan-A Web 资产压缩（`optimize:dist`），并可通过 `src-tauri/` 打包 Windows / macOS / Linux / Android / iOS 原生轻端。

## 快速开始

```bash
cd jyx3
pnpm install
# 若首次拉取且需要完整内置 MOD 资产（从只读 ../jyx2 离线提取到 public/）：
# pnpm run export:jyx2-3d    # 需要本机安装 Unity 2022.3（重新导出 3D 场景时使用）
# pnpm run export:vfx        # 提取 3D 战斗特效
# pnpm run export:weapons    # 提取武器挂点与模型
pnpm run import:jyx2         # 同步立绘、分 MOD 音库、UI、Lua 脚本并生成 public/mods/*.json
pnpm dev                     # 启动开发服务器，访问 http://localhost:1420
```

## 常用构建与校验命令

```bash
pnpm run typecheck                                # TypeScript 严格检查
pnpm test                                         # 运行 35 组 Vitest 单元测试
pnpm run validate:mod                             # 校验默认或指定 MOD / 本地工程目录
pnpm run export:schema                            # 重新导出 schemas/mod.schema.json
pnpm run build                                    # 默认打包（仅含 sample 渡城残魂传）
pnpm run build:roguelike                          # 打包：sample + roguelike
pnpm run build:all                                # 全量打包：sample + roguelike + jyx2
pnpm run build:web -- --mods=sample,roguelike     # 自定义组合（支持 --interactive）
pnpm run optimize:dist                            # Plan-A Web 打包压缩（Meshopt + WebP + FFmpeg）
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

## 渐进式文档索引

- **Level 0（仓库总入口）**：[`../AGENTS.md`](../AGENTS.md)
- **Level 1（JYX3 概览）**：[`AGENTS.md`](AGENTS.md) · [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Level 2（专题深入）**：
  - [`docs/CORE_AND_EVENTS.md`](docs/CORE_AND_EVENTS.md) — 纯核心 RPG、战棋引擎、EventGraph、Lua 5.4、存档隔离与路由
  - [`docs/ENGINE_3D.md`](docs/ENGINE_3D.md) — 模块化 Three.js 3D 引擎、材质、地形、角色武器、VFX 与编辑器控制器
  - [`docs/EDITOR_AND_MOD_WORKFLOW.md`](docs/EDITOR_AND_MOD_WORKFLOW.md) — MOD 商城、停靠式 IDE 编辑器与本地 MOD 工作区
  - [`docs/MOD_SCHEMA.md`](docs/MOD_SCHEMA.md) — `.jyx3mod.json` 与多文件工程目录 Schema 规范
  - [`docs/ASSET_PIPELINE.md`](docs/ASSET_PIPELINE.md) — `jyx2/` 只读离线提取、资产组织、音库隔离与 Web 压缩管线
  - [`docs/TESTING_AND_INVARIANTS.md`](docs/TESTING_AND_INVARIANTS.md) — 测试清单、无头浏览器验证静音规范与关键架构不变量
  - [`docs/CROSS_PLATFORM.md`](docs/CROSS_PLATFORM.md) — Web / PC / Android / iOS（Tauri v2）打包与 Rust IPC
