# JYX3 · 新一代 Web / Three.js 完整复刻版《金庸群侠传 3D 重制版》

**JYX3** 是 `jynew` 项目的下一代 Web-First 3D 武侠战棋 RPG 引擎与所见即所得 MOD 工坊，在浏览器与 Rust 轻端（Tauri v2）中 **1:1 复刻 `jyx2`（金庸群侠传 3D 重制版 & 渡城残魂传）** 的全部体验，同时保持核心引擎彻底面向 AI 开发优化。

## 核心特性

- **1:1 复刻 `jyx2` 全部 3D 实景、角色动画、光照渲染与剧情内容**
  - **Unity 实景 1:1 导出管线（`pnpm run export:jyx2-3d`）**：通过 Unity 2022.3 LTS 无头批处理将原版 `146` 个 Unity 场景（85 个 JYX2 主线场景、战场及 21 个样例场景）、`116` 套带骨骼与动画的角色 `.glb` 模型、6 面天空盒及原版 NavMesh 1:1 导出至 Web端，零手工重建模。
  - **1:1 还原 Unity 光照、Shader 与多图层地形**：在 [jyx2Materials.ts](src/engine/jyx2Materials.ts) 与 [SceneRenderer.ts](src/engine/SceneRenderer.ts) 中复现原版 `StaticBakeObj`（Lambert + 自发光贴图）、`Character/SceneSuf`（Half-Lambert + Toon）、`Grass`（Unlit 无投影）、`Leaf/BillboardTree`、水波与 `ExitLight` 加法光晕，并实现 GPU 多图层地形 Splatting（原版 `splat0/1` 权重 + 平铺石板/草地纹理）。
  - **原版 UI 与视听完整还原**：一键同步 `jyx2` 真人立绘（124 + 76 张）、道具图标（203 张）、Remix MP3 背景音乐（25 首）、音效、战棋格网贴图（`block_{blue,red,green}`）、技能图标集、`隶书` 书法字体与 `image-kuangjy` 九宫格古风界面；1:1 按 `Assets/Prefabs/Jyx2UI/*.prefab` 重构主菜单、随机属性、江湖 HUD、交互按钮、侠客、6 标签背包、商店、系统存档与战斗面板。
  - **内置 Lua 5.4 WASM 虚拟机（`wasmoon`）**：通过协程 `:await()` 桥接直接运行原版 1,020+ 段 `ka*.lua` 与 249 段 `SAMPLE/*.lua` 剧情脚本（支持 `StoryIdNameFixes` 对话姓名/头像修正、`TryBattle`、`WeiShop`、`ModifyEvent` 等）。
- **所见即所得（WYSIWYG）MOD 编辑器**
  - 支持 3D 场景实体 Gizmo 拖拽、战棋格网绘制、可视化剧情节点图 / JSON DSL / 原版 Lua 脚本编辑器、320 角色与 98 武学范围预览，以及一键 **▶ 实时试玩** 与 `.jyx3mod.json` 导入导出。
- **AI 原生架构 + Rust 轻端多端发布（Tauri v2）**
  - 核心逻辑与渲染彻底解耦，提供 [AI 开发者指南](AGENTS.md)、Zod 强类型校验、[JSON Schema](schemas/mod.schema.json) 与 Vitest 自动化测试；浏览器直接游玩，也可通过 `src-tauri/` 打包 PC（Windows / macOS / Linux）、Android、iOS 原生版本。

## 快速开始

```bash
cd jyx3
pnpm install
pnpm run export:jyx2-3d   # 若需重新导出实景 .glb/.meta.json（需要本机安装 Unity 2022.3）
pnpm run import:jyx2      # 从 ../jyx2 同步立绘、音效、UI 与 Lua 配置脚本（jyx2/sample/roguelike）到 public/
pnpm dev                  # 启动开发服务器，访问 http://localhost:1420（默认进入 MOD 商城主页）
```

## MOD 应用商城入口 & 打包数据源选择

Web 端默认入口为 **JYX3 江湖工坊 · MOD 商城**（支持 `?mod=sample` / `?mod=roguelike` / `?mod=jyx2` 直达单个 MOD）：
- **多数据源订阅与过滤**：玩家可在前端商城中添加多个远程 HTTP(S) `catalog.json` / `.jyx3mod.json` URL 数据源、粘贴 JSON 清单或导入本地文件，支持按分类、关键词、数据源、标签、收藏与本地存档联合过滤。
- **打包时选择内置 MOD 数据源**（`pnpm build` 默认仅包含 `sample` 渡城残魂传并自动裁剪未选 MOD 的重资产以控制体积）：

```bash
pnpm run build                                   # 默认打包：仅含 渡城残魂传 (sample)
pnpm run build:roguelike                         # 打包：渡城残魂传 + 无限肉鸽武侠 DEMO
pnpm run build:all                               # 全量打包：sample + roguelike + 金庸群侠传3D (jyx2) + 青云残卷 (azure)
pnpm run build:web -- --mods=sample,roguelike    # 任意组合（支持 --interactive 交互勾选）
pnpm run generate:catalog -- --mods=jyx2,roguelike --base-url=https://cdn.example.com/jyx3/
```

更多文档请参阅 [AI 开发者指南](AGENTS.md)、[架构说明](docs/ARCHITECTURE.md) 与 [多端打包指南](docs/CROSS_PLATFORM.md)。
