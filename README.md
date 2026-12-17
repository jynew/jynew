# 《群侠传，启动！》 / JYX3 (`jynew`)

*Wuxia, Start! — Next-Generation Web-First 3D Wuxia Tactical RPG Engine & WYSIWYG MOD Studio*

> [!IMPORTANT]
> **仓库工作空间与封存声明（Repository Layout & Archive Notice）**
> - 🚀 **唯一活跃工作空间：`jyx3/`** — 新一代基于 **Three.js + React 19 + TypeScript + Lua 5.4 (wasmoon) + Tauri v2 (Rust)** 的武侠战棋 RPG 引擎、MOD 应用商城与所见即所得 MOD 工坊。所有开发、依赖管理、测试、打包与本地 MOD 工作区均位于 [`jyx3/`](./jyx3/) 目录下。
> - 🔒 **已封存只读归档：`jyx2/`** — 已正式完结的 Unity 2022.3 LTS 版本现已**封存为只读（Read-Only / Archived）**，不再接受代码或资产修改，仅作为 1:1 逻辑对照参考与离线资产提取源保留。详见 [`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)。

[![license](https://img.shields.io/badge/license-%E9%87%91%E7%BE%A43D%E9%87%8D%E5%88%B6%E7%89%88%E7%A4%BE%E5%8C%BA%E5%8D%8F%E8%AE%AE-blue)](https://github.com/jynew/jynew/blob/main/LICENSE)
[![active-workspace](https://img.shields.io/badge/workspace-jyx3%20(Three.js%20%2B%20Tauri%20v2)-amber)](./jyx3/README.md)
[![legacy-archive](https://img.shields.io/badge/jyx2-archived%20%2F%20read--only-lightgrey)](./docs/JYX2_ARCHIVE.md)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome%20(jyx3)-blue.svg)](./CONTRIBUTING.md)

---

## 仓库目录结构

```text
jynew/
├── jyx3/                       # [活跃工作空间] 新一代引擎、MOD 工坊、本地 MOD 工作区与 Tauri v2 轻端
│   ├── src/                    #   core (纯逻辑) / engine (Three.js) / store / platform / ui / assets
│   ├── scripts/                #   离线提取、MOD 校验、打包裁剪与 Plan-A 压缩管线
│   ├── schemas/                #   自动导出的 JSON Schema (mod.schema.json)
│   ├── src-tauri/              #   Rust + Tauri v2 桌面/移动端轻端壳与本地文件 IPC
│   ├── local-mods/             #   本地多文件 AI 友好 MOD 工作区（git-ignored）
│   ├── docs/                   #   JYX3 渐进式技术文档（架构、核心、3D 引擎、编辑器、资产管线、测试）
│   └── AGENTS.md               #   Level 1：JYX3 工作空间 AI 开发者指南
├── jyx2/                       # [封存只读] Unity 2022.3 LTS 完结版（禁止写入；仅作参考与离线提取源）
├── docs/
│   └── JYX2_ARCHIVE.md         # jyx2 封存说明、历史特性文档与 1:1 对照只读索引
├── AGENTS.md                   # Level 0：仓库级 AI 入口规则与渐进式文档导航
├── CLAUDE.md                   # AI 工具自动发现指针（指向 AGENTS.md）
├── jyx3.code-workspace         # 聚焦 jyx3/ 的 IDE 工作区配置
├── .vscode/settings.json       # 根目录 IDE 配置（强制 jyx2/** 只读）
├── .githooks/pre-commit        # Git 提交守卫（阻止误改 jyx2/）
├── CONTRIBUTING.md             # JYX3 社区贡献指南
├── LICENSE                     # MIT 开源协议
└── COMMUNITY_LICENSE_FOR_JYX2/ # 社区素材授权协议（覆盖 MIT 的素材条款）
```

---

## JYX3 核心能力概览

- 🌐 **浏览器 & 多端原生 1:1 复刻 `jyx2` 全量体验**：支持离线提取复用 `jyx2` 真实 3D 实景（146+ 场景）、骨骼角色与武器挂点、98 套粒子/网格武学特效、立绘/图标/分 MOD 独立音库与 UI，并内置 **Lua 5.4 WASM (`wasmoon`)** 虚拟机直接运行原版 `ka*.lua` / `SAMPLE/*.lua` / `roguelike` 脚本。
- 🏪 **MOD 应用商城 & 本地多文件 MOD 工坊**：支持内置数据源、远程 HTTP(S) `catalog.json` 订阅、只读在线源克隆为本地可写工程、多停靠面板（Dockable IDE）3D 场景/地形雕刻/战棋网格/Lua 脚本/全数据所见即所得编辑，以及一键 **▶ 实时试玩**。
- 🤖 **AI 原生与渐进式文档体系**：核心规则 (`src/core/`) 与渲染彻底解耦，提供 Zod 强类型校验、JSON Schema 自动导出、35 组 Vitest 单元测试、本地 MOD 独立 `AGENTS.md` + `ai/ai-context.json` 自动生成与增量 JSON Patch 工具链。
- 📱 **Web / PC / Android / iOS 全平台发布**：支持按需裁剪内置 MOD 与 Plan-A 资产压缩（Meshopt + WebP + FFmpeg），并通过 `jyx3/src-tauri/` 打包轻量原生应用。

---

## 快速开始（所有操作均在 `jyx3/` 下执行）

```bash
# 1. 启用本地 jyx2 只读提交保护钩子（推荐在仓库根目录执行一次）
git config core.hooksPath .githooks

# 2. 进入唯一活跃工作空间 jyx3/
cd jyx3
pnpm install

# 3. （首次拉取需从只读 jyx2/ 离线提取运行时资产到 git-ignored 的 public/）
# pnpm run export:jyx2-3d    # 若需重新导出 3D 实景（需本机安装 Unity 2022.3）
# pnpm run export:vfx        # 提取 3D 武学特效目录与贴图/网格
# pnpm run export:weapons    # 提取武器挂点与模型
pnpm run import:jyx2         # 同步立绘、音频、UI、Lua 脚本并生成 public/mods/*.json

# 4. 启动开发服务器（默认访问 http://localhost:1420）
pnpm dev

# 5. 运行核心校验（提交前必过）
pnpm run typecheck
pnpm test
pnpm run validate:mod
pnpm run build
```

IDE 推荐直接打开 [`jyx3.code-workspace`](./jyx3.code-workspace)，或在根目录打开时自动生效 [`.vscode/settings.json`](./.vscode/settings.json) 中的 `jyx2/**` 只读保护。

---

## 文档导航（人类开发者 & AI Agent 渐进式查阅）

| 层级 | 文档 | 适用场景 |
| :--- | :--- | :--- |
| **Level 0** | [`AGENTS.md`](./AGENTS.md) | 仓库边界、`jyx2/` 只读封存规则、测试静音规则、AI 任务路由表 |
| **Level 1** | [`jyx3/README.md`](./jyx3/README.md) · [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) · [`jyx3/docs/ARCHITECTURE.md`](./jyx3/docs/ARCHITECTURE.md) | JYX3 工程上手、分层架构、依赖红线与常用扩展配方 |
| **Level 2** | [`jyx3/docs/CORE_AND_EVENTS.md`](./jyx3/docs/CORE_AND_EVENTS.md) | 纯核心逻辑（RPG、战棋、EventGraph、Lua 5.4、存档隔离、路由） |
| **Level 2** | [`jyx3/docs/ENGINE_3D.md`](./jyx3/docs/ENGINE_3D.md) | Three.js 模块化引擎（材质、地形、水体、动画、武器挂点、VFX、编辑器控制器） |
| **Level 2** | [`jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md`](./jyx3/docs/EDITOR_AND_MOD_WORKFLOW.md) | MOD 商城、停靠式 IDE 编辑器、本地 MOD 工作区与 AI 协作流程 |
| **Level 2** | [`jyx3/docs/MOD_SCHEMA.md`](./jyx3/docs/MOD_SCHEMA.md) | `.jyx3mod.json` 与多文件工程目录 Schema 规范 |
| **Level 2** | [`jyx3/docs/ASSET_PIPELINE.md`](./jyx3/docs/ASSET_PIPELINE.md) | `jyx2/` 离线资产提取、分 MOD 音库/立绘隔离与 Plan-A Web 打包压缩 |
| **Level 2** | [`jyx3/docs/TESTING_AND_INVARIANTS.md`](./jyx3/docs/TESTING_AND_INVARIANTS.md) | Vitest 测试清单、无头浏览器验证规范与关键架构不变量 |
| **Level 2** | [`jyx3/docs/CROSS_PLATFORM.md`](./jyx3/docs/CROSS_PLATFORM.md) | Web / PC / Android / iOS（Tauri v2）打包与 Rust IPC 说明 |
| **归档参考** | [`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md) | 已封存 `jyx2/` Unity 历史介绍、样例 MOD、1:1 对照索引与第三方插件说明 |

---

## 授权声明与社区

> 我们承诺：本项目除了爱好者的自愿捐款以外，不会在任何渠道取得收入。最终的代码、资源、包体都仅供学习使用，请勿用于任何商业目的。未经允许，不允许在本项目及其 MOD 以外任何场景使用本项目任何素材、资源（包括商用/非商用），否则将记入[耻辱榜](https://github.com/jynew/jynew/wiki/%E8%80%BB%E8%BE%B1%E6%A6%9C)。

- **开源协议**：代码遵循 [MIT 协议](./LICENSE)，但项目素材受 [金庸群侠传3D重制版社区素材协议](./COMMUNITY_LICENSE_FOR_JYX2) 约束（在素材条款上覆盖 MIT 协议），请务必仔细阅读。
- **原版发行渠道（已完结的 `jyx2` 成品）**：[Steam](https://store.steampowered.com/app/2098790/) | [TapTap](https://www.taptap.cn/app/246004) | [App Store（非中国大陆区）](https://apps.apple.com/cn/app/%E7%BE%A4%E4%BE%A0%E4%BC%A0%E5%90%AF%E5%8A%A8/id1659977116)
- **项目链接**：[社区贡献指南](./CONTRIBUTING.md) | [包体下载](https://github.com/jynew/jynew/wiki/%E6%B8%B8%E6%88%8F%E4%B8%8B%E8%BD%BD) | [授权列表](https://github.com/jynew/jynew/wiki/%E9%A1%B9%E7%9B%AE%E7%B4%A0%E6%9D%90%E6%8E%88%E6%9D%83%E4%BD%BF%E7%94%A8%E5%88%97%E8%A1%A8) | [美术原始文件 jynew_art](https://github.com/jynew/jynew_art) | [联系我们](mailto://jy_remastered@163.com)
- **玩家社区**：讨论论坛 https://tiexuedanxin.net/forum-38290-1.html （历史玩家 Q 群与 `jyx2` 完整归档信息见 [`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)）
