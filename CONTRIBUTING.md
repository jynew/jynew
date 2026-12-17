# 社区贡献指南（Contributing Guide）

欢迎为《群侠传，启动！》新一代工程 **JYX3** 贡献代码、MOD 范例与文档！

> [!IMPORTANT]
> **`jyx2/` 已封存只读（Archived / Read-Only）**
> 本仓库的所有新功能、缺陷修复与工程改进均在 **`jyx3/`** 工作空间下进行。`jyx2/`（Unity 2022 完结版）已正式封存，原则上不再接受任何修改其目录下文件的 Pull Request。

---

## 1. 开发环境准备

在仓库根目录首次克隆后，请先启用本地 Git 只读保护钩子，再进入 `jyx3/` 安装依赖：

```bash
# 启用防误改 jyx2/ 的 pre-commit 守卫
git config core.hooksPath .githooks

# 进入唯一活跃工作空间
cd jyx3
pnpm install
```

如需在本机运行完整内置 MOD（`sample` / `roguelike` / `jyx2`），请按需执行离线提取脚本（详见 [`jyx3/docs/ASSET_PIPELINE.md`](jyx3/docs/ASSET_PIPELINE.md)）：

```bash
pnpm run import:jyx2
pnpm dev
```

---

## 2. 贡献准则与架构边界

1. **授权合规**：承诺遵守本项目开源原则，贡献的资源默认满足 [金庸群侠传3D重制版社区素材协议](./COMMUNITY_LICENSE_FOR_JYX2) 与 [LICENSE](./LICENSE)。
2. **严守工作空间边界**：
   - 所有源码、脚本、测试与文档变更仅提交至 `jyx3/`（或必要的根目录工程说明文件）。
   - 严禁修改 `jyx2/`；`jyx3/src/` 运行时代码严禁直接引用 `../jyx2`。
3. **遵守分层解耦**：
   - `jyx3/src/core/` 必须保持纯 TypeScript 无渲染依赖（严禁引入 `react`、`three` 或浏览器 DOM）。
   - 修改 `jyx3/src/core/schema/modSchema.ts` 后，务必重新执行 `pnpm run export:schema` 同步 `jyx3/schemas/mod.schema.json`。
4. **单一职责 PR**：每次 Pull Request 只聚焦解决一类问题或实现一个清晰功能，并在提交前自行解决与目标分支的冲突；如关联 Issue，请在 Commit 中注明 `#<问题ID>`。
5. **AI 协作与自动化测试**：
   - 阅读 [`AGENTS.md`](./AGENTS.md) 与 [`jyx3/AGENTS.md`](./jyx3/AGENTS.md) 了解渐进式文档入口。
   - 任何浏览器自动化验证必须遵循静音策略（`--mute-audio` 与 `?mute=1`）。

---

## 3. 提交前必检命令

在 `jyx3/` 目录下执行以下命令并确认全部通过：

```bash
pnpm run typecheck      # TypeScript 严格类型检查（0 错误）
pnpm test               # Vitest 单元测试全部通过
pnpm run validate:mod   # MOD Schema 与交叉引用校验通过
pnpm run build          # Vite 生产构建通过
```

---

## 4. 新手与历史参考

- Git 入门与工作流参考：[金群重制版 GitHub 使用教程](https://github.com/jynew/jynew/wiki/%E5%86%99%E7%BB%99%E6%96%B0%E6%89%8B%E7%9A%84%E9%87%91%E7%BE%A4%E9%87%8D%E5%88%B6%E7%89%88github%E4%BD%BF%E7%94%A8%E6%95%99%E7%A8%8B)
- 已封存 `jyx2/` Unity 归档说明与只读代码索引：[`docs/JYX2_ARCHIVE.md`](./docs/JYX2_ARCHIVE.md)
- 长期参与代码贡献的开发者可申请仓库 Write 权限。
