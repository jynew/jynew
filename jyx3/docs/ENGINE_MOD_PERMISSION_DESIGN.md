# 方案 A：引擎级 MOD 权限设计（草案）

> 状态：已实现（含 §11 多端评估后的修订）。测试：`src/core/__tests__/enginePermission.test.ts`、`engineModTrust.test.ts`，Rust `path_guard` 单元测试。目标读者：引擎维护者。
> 相关文档：[CORE_AND_EVENTS.md](CORE_AND_EVENTS.md) §4.2、[MOD_SCHEMA.md](MOD_SCHEMA.md)、[EDITOR_AND_MOD_WORKFLOW.md](EDITOR_AND_MOD_WORKFLOW.md)。

## 1. 目标与非目标

**目标**
- MOD 作者能在钩子之外修改引擎行为：替换战斗、成长、事件等核心函数，访问状态仓库和 3D 渲染器。
- 这种能力必须由 MOD 显式申请，玩家明确同意后才生效，并且可以随时撤销。
- 普通 MOD（只用 50 个钩子的）体验不变。

**非目标**
- 不让 MOD 在运行时修改打包后的源码文本。运行时只能替换函数和对象，真要改源码请 fork `jyx3/` 自行构建。
- 不保证引擎内部 API 跨版本兼容（见 §7）。
- 不把操作系统级权限（任意读写文件、执行程序）交给 MOD（见 §3.2、§6.4）。

## 2. 现状

| 项 | 现状 | 位置 |
| --- | --- | --- |
| 脚本执行 | `sucrase` 编译后用 `new Function` 在主页面上下文执行 | `src/core/runtime/tsModRuntime.ts:683` |
| 隔离 | 只把 `window`、`document`、`fetch` 等 9 个名字作为参数遮蔽（`SHADOWED_GLOBALS`）。通过 `(() => {}).constructor('return globalThis')()` 即可拿到真全局对象 | `tsModRuntime.ts:58` |
| 静态检查 | 脚本里出现 `window`、`eval` 等只给 **warning**（`JYX3_SANDBOX_GLOBAL`） | `src/core/runtime/tsScriptValidator.ts:160` |
| 信任 | 内置 MOD 和本地工作区自动信任；外部 MOD 弹窗确认，按 `modId → 脚本内容哈希` 记在 localStorage | `src/store/gameStore.ts:564`、`ui/game/ModScriptTrustModal.tsx` |
| 弹窗措辞 | "仅遮蔽常见宿主全局对象"，没有说明实际能拿到全部权限 | 同上 |
| Tauri 命令 | `list_dir_entries`、`read_mod_project_dir`、`write_mod_project_dir`、`write_mod_project_asset` 等接受**任意绝对路径**，只校验相对子路径 | `src-tauri/src/lib.rs:184`、`:205`、`:322`、`:461` |

结论：**现在任何被信任的外部 MOD 实际已有引擎级权限，桌面版上还能写任意目录。** 方案 A 是把这件事变成显式、可控的能力，同时把操作系统层的口子堵上。

## 3. 权限模型

### 3.1 两个等级

| 等级 | 能做什么 | 申请方式 |
| --- | --- | --- |
| `standard`（默认） | 50 个钩子、`jyx3.*` 官方 SDK | 无需声明 |
| `engine` | 以上全部，加 `jyx3.engine`（§5） | `meta.permissions` 里声明 `"engine"` |

### 3.2 `engine` 也不包含的能力

- 调用 Tauri IPC（`__TAURI_INTERNALS__.invoke`）。文件访问只给 MOD 自己的数据目录（`engine.fs`，§5.6）。
- 读写其他 MOD 的存档。存档隔离（`makeScopedSaveStorageKey`）保持不变。

注意：在主页面同一上下文执行的 JS 技术上拦不住，所以 §6.4 的 Rust 侧路径收紧是**前置条件**，不是可选项。

### 3.3 Schema 改动

`src/core/schema/modSchema.ts` 的 `ModMetaSchema` 增加两个可选字段：

```ts
permissions: z.array(z.enum(['engine'])).default([]),
engineApi: z.string().optional(), // 语义化版本范围，如 "^1"，声明 permissions 含 engine 时必填
```

- 用 `z.enum` 而不是任意字符串，以后加新权限（如 `network`）要改 schema，强制评审。
- `validateMod.ts` 新增规则：声明 `engine` 但没写 `engineApi` 报错。
- 目录工程里这两个字段放在 `mod.manifest.json` 的 `meta` 下，`modProjectFormat.ts` 无需特殊处理。
- 远程 `catalog.json` 条目（`src/core/store/modSourceSchema.ts`）同步增加 `permissions`，让商店在下载前就能显示标记。商店仍以包内声明为准，目录条目只作展示。

## 4. 同意与信任流程

### 4.1 何时需要确认

| 来源（`ActiveModOrigin.sourceKind`） | `standard` | `engine` |
| --- | --- | --- |
| `builtin` | 自动信任 | 自动信任 |
| `local`，无 `clonedFrom` | 自动信任 | 自动信任 |
| `local`，有 `clonedFrom`（从在线 MOD 克隆） | 自动信任（同现状） | **需确认**；脚本内容变化后再次确认（无法区分“作者本人修改”和“被替换”，按更安全的方式处理） |
| 远程、导入文件、本地目录源、Steam 创意工坊 | 现有弹窗 | 引擎权限弹窗（§4.2） |

### 4.2 引擎权限弹窗

新组件 `src/ui/game/ModEnginePermissionModal.tsx`，与现有弹窗明显区分：

- 红色主题，标题"此 MOD 申请引擎级权限"。
- 用列表写清楚后果：可以改写战斗、成长、剧情的任何规则；可以读写本游戏的所有内存状态（包括其他已加载数据）；可以访问网络；可以在本 MOD 的数据目录里读写文件。
- 显示 `meta.author`、来源 URL、脚本数量与指纹、`engineApi` 与当前引擎版本是否匹配。
- 三个按钮：**拒绝**（默认焦点，Esc 触发）、**以普通权限运行**、**授予引擎权限**。
- "授予"按钮需要先勾选"我了解此 MOD 可以完全控制游戏"，并有 3 秒倒计时，防止误点。

"以普通权限运行"：照常启动 runtime，但 `jyx3.engine` 为 `undefined`，并弹出提示。MOD 应写成 `sdk.engine?.override(...)`，在普通权限下自动降级。回答这个弹窗（授予或普通权限）同时视为同意运行脚本，不会再弹出旧的脚本信任框。

### 4.3 记录与撤销

- 新存储键 `jyx3_engine_trust_v1`，结构 `{ [modId]: { scriptHash, permissions, grantedAt } }`。与现有 `SCRIPT_TRUST_STORAGE_KEY` 分开，避免旧记录被当成引擎授权。
- 匹配条件：`modId`、`scriptHash`、`permissions` 三者都相同。任何一项变化都重新弹窗。
- MOD 详情页（`ModDetailModal.tsx`）显示授权时间和"撤销授权"按钮。撤销后下次启动该 MOD 时重新询问；已在运行的实例不会立即失去权限。

### 4.4 商店展示

- `ModStoreHub` 卡片和详情页对声明 `engine` 的 MOD 显示红色"引擎权限"徽标（`entryRequestsEnginePermission`）。
- 设置项位于"游戏设置 → 通用 → MOD 安全"。弹窗内也提供"允许在线 MOD 申请引擎权限"链接，打开后当前请求立即变为可授予。
- 新增全局设置"允许在线 MOD 申请引擎权限"，**默认关闭**。关闭时在线引擎 MOD 只能以普通权限运行，弹窗不出现"授予"按钮，并提示去设置里打开。
- 各平台能否授权由 `src/core/runtime/enginePermissionPolicy.ts` 一张表决定（§11.2），UI 只读这张表。

## 5. `jyx3.engine` API

只在授权后挂到 SDK 上。类型 `Jyx3EngineSdk` 写在 `src/sdk/index.ts`，作为 `Jyx3Sdk.engine?` 可选属性，由 `scripts/generate-sdk-dts.ts` 生成到 Monaco 和本地工作区的 `jyx3.d.ts`，所有成员标注 `@unstable`。是否允许使用由校验器（§6.2）和运行时双重把关。

### 5.1 函数覆写：`engine.override`

ES 模块的导出是只读绑定，直接 monkey-patch `battleEngine.ts` 的导出不可行。因此在核心里引入一层间接调用：

```ts
// src/core/runtime/engineOverrides.ts（新，纯 TS，可在 Node/Vitest 运行）
export function overridable<A extends unknown[], R>(
  name: EngineOverrideName,
  impl: (...args: A) => R
): (...args: A) => R;
```

核心模块把需要开放的函数包一层：

```ts
export const computeBestAIAction = overridable('battle.computeBestAIAction', computeBestAIActionImpl);
```

MOD 使用：

```ts
const restore = jyx3.engine.override('battle.computeBestAIAction', (args, next) => {
  const [state, unit] = args;
  if (unit.characterId !== 'boss_01') return next(...args); // 其他单位走默认
  return myBossAI(state, unit);
});
```

规则：
- `next` 是下一层实现（其他 MOD 的覆写或默认实现），形成调用链。
- 覆写抛异常时记录到 MOD 日志并回退到 `next`，单个 MOD 出错不至于让战斗卡死。连续失败 N 次（如 20 次）后自动卸载该覆写并提示。
- `TsModRuntime.dispose()` 和 `reloadScripts()` 时自动撤销本 MOD 的所有覆写，热重载不留残余。
- 可覆写名单是**显式白名单**（`EngineOverrideName` 联合类型），不是"任意内部函数"。白名单之外的需求通过加入白名单解决，这样每个开放点都有测试覆盖。

首批白名单（按价值排序，第一期做前两组）：

| 组 | 函数 | 文件 |
| --- | --- | --- |
| 战斗 | 行动决策、可移动格计算（BFS）、技能覆盖格、伤害计算、出手顺序、胜负判定、胜利奖励 | `core/presets/classicWuxia/battleEngine.ts` |
| 成长 | 经验表、升级判定与加点、属性上限、有效属性 | `core/presets/classicWuxia/roleLogic.ts` |
| 事件 | EventGraph 单个节点执行器（按节点类型）、触发器解析 | `core/events/eventRunner.ts`、`core/runtime/triggerResolver.ts` |
| 存档 | 存档序列化前/后的数据变换 | `core/save/` |

`overridable` 在没有任何覆写时只多一次 Map 查找。战斗热路径（BFS、伤害）要在 §8 的基准测试里确认开销可接受。

### 5.2 内部模块只读访问：`engine.modules`

把核心纯 TS 模块的命名空间以冻结对象形式提供，让 MOD 复用内置算法（如在自定义 AI 里调用默认的寻路）：

```ts
const { battle, rpg, schema, i18n } = jyx3.engine.modules;
```

只读。要改行为必须走 `override`，这样所有改动都可追踪、可撤销。

### 5.3 状态仓库：`engine.stores`

```ts
jyx3.engine.stores.game.getState();
jyx3.engine.stores.game.setState(partial);
jyx3.engine.stores.game.subscribe(listener); // 返回取消函数，dispose 时自动取消
```

只开放 `useGameStore`。编辑器相关的 store（`editorStore`、`dockLayoutStore`）不开放：MOD 在试玩时改编辑器草稿会造成数据损坏。

### 5.4 渲染器：`engine.renderer`

- `engine.renderer.current()`：当前游戏视图的 `SceneRenderer` 实例（`ui/game/GamePlayView.tsx:245` 创建），不在游戏中时为 `null`。
- `engine.renderer.three`：引擎使用的同一份 `three` 模块，避免 MOD 自带一份导致对象不兼容。
- `engine.renderer.onFrame(cb)`：每帧回调，dispose 时自动移除。
- 编辑器里的渲染器（`SceneEditorPanel`、`BattlefieldEditorPanel`）不开放。

### 5.5 宿主全局：`engine.host`

`engine.host.window`、`document`、`fetch` 等返回真实对象，即把现在"绕一下就能拿到"的东西正式化。SDK 不提供 Tauri IPC 接口，但拿到 `window` 的脚本在技术上仍能调用原生命令，所以原生侧必须自己把关（§6.4）。

### 5.6 文件：`engine.fs`（全平台同一实现）

- 纯 TypeScript，存在 IndexedDB 里，按 `modId` 分库：网页、Windows/macOS/Linux、Android、iOS 的 WebView 都支持 IndexedDB，不需要新增 Rust 命令（§11 修订）。
- `readText`、`writeText`、`list`、`remove`；路径必须是相对路径，不能含 `..`。
- 单个 MOD 配额 20 MB，超出时写入失败并报错。

## 6. 运行时与工具链改动

### 6.1 `TsModRuntime`

- 构造时接收 `grantedPermissions: ModPermission[]`，由 `ensureModExtensionRuntime`（`gameStore.ts:933`）在确认流程结束后传入。
- `createSdk()` 仅在包含 `engine` 时挂载 `engine`；否则访问 `jyx3.engine` 得到 `undefined`，并在 `getLoadErrors()` 里给出明确提示。
- 记录本 MOD 注册的覆写、订阅、帧回调，`dispose()` 时统一清理。

### 6.2 校验器

`tsScriptValidator.ts`：
- 未声明 `engine` 却使用 `jyx3.engine` → **error**。
- 已声明 `engine` 时不再对 `window`、`document` 报 `JYX3_SANDBOX_GLOBAL`，改为提示使用 `engine.host`。
- `engine.override` 的第一个参数不在白名单 → error，并给出相近名称建议（复用现有 Hook 名称建议逻辑）。

### 6.3 编辑器

- `meta` 页增加"权限"区块：勾选"引擎权限"、填写 `engineApi`，旁边说明后果与"商店默认不允许在线授权"。
- 脚本编辑器 Monaco 里，只有声明了权限的 MOD 才注入 `jyx3/engine` 类型。
- 本地工作区生成的 `AGENTS.md`（`modAgentsDocs.ts`）在声明 `engine` 时附上覆写白名单和不稳定警告。

### 6.4 前置安全修复（已实现：`src-tauri/src/path_guard.rs`）

所有接受绝对路径的命令（工作区读写、资源读写、删除、在文件管理器中打开、创意工坊发布）先经过 `PathGuard::check`：
- 默认工程目录 `<app_data>/projects` 始终允许；Steam 创意工坊内容目录只读允许。
- 其他目录第一次使用时，由 Rust 弹出**操作系统原生确认框**（Windows `MessageBoxW`、macOS `osascript`、Linux `zenity`/`kdialog`），显示完整路径、用途和读/写方式，默认按钮为"否"。页面脚本无法伪造或自动点击这个对话框。对话框按系统语言显示简体、繁体、英文、日文或韩文。
- 同意后把该目录记入 `<app_data>/authorized-roots.json`；本次运行中被拒绝的目录不再询问；60 秒内最多弹 3 次，防止脚本刷屏诱导。
- 永不允许：文件系统根目录、用户主目录本身、系统和程序目录、自启动目录、`.ssh`、应用安装目录、应用数据目录（工程子目录除外）。加载持久化列表时重新检查，手工改文件也无法扩大范围。
- 路径中出现 `..` 一律拒绝（Windows `\\?\` 前缀下 `..` 不会被解析成父目录，因此同时按字符串检查）；不存在的路径沿最近的已存在祖先规范化，防止符号链接逃逸。
- 创意工坊上传每次都弹原生确认框。
- Android、iOS 应用本身在沙盒中，只允许默认工程目录。

Vite 开发服务器的 `/__jyx3_fs__` 桥（仅 `pnpm dev`）仍接受绝对路径，未纳入本次范围。

## 7. 兼容性约定

- 新增常量 `ENGINE_API_VERSION`（如 `1.0.0`），放在 `src/core/runtime/engineOverrides.ts`。
- 白名单增加函数 → 次版本号 +1；覆写函数的参数、返回值、语义变化，或模块结构变化 → 主版本号 +1。
- MOD 的 `engineApi` 范围不满足当前版本时：弹窗里显示"可能不兼容"，默认只允许以普通权限运行；本地工作区仍允许授予并在日志中警告。
- `docs/` 中维护一份覆写白名单变更记录，每次主版本升级写明迁移方式。

## 8. 测试

Vitest（`src/core/__tests__/`）：
- `enginePermission.test.ts`：覆写调用链顺序、`next` 回退、同步异常和异步拒绝回退、连续失败自动卸载、热重载和 `dispose` 后恢复默认；未声明或未授权时无 `jyx3.engine`；平台策略表；SDK 类型与白名单一致；校验器规则；干跑不污染全局；事件节点和存档覆写；`engine.fs` 路径与配额。
- `engineModTrust.test.ts`：授权记录在脚本或权限变化后失效、撤销、在线开关默认关闭、来源分类。
- `modSchema` 用例：`engine` 无 `engineApi` 校验失败。
- `tsScriptValidator` 用例：越权使用、白名单外名称。
- 基准（已测）：没有覆写时，每次调用包装层额外开销约 6.5 纳秒（500 万次调用实测）。对战斗中毫秒级的 AI、寻路计算可以忽略；测试夹具里的战斗太小，算百分比没有意义，因此用绝对值衡量。

浏览器端（按项目规则 `--mute-audio` 且 `?mute=1`）：
- 远程引擎 MOD：设置关闭时无"授予"按钮；打开后授予、撤销、哈希变化重新弹窗。
- 示例 MOD：覆写首领 AI，确认战斗中生效、热重载后旧覆写消失。

Rust：`cargo test` 覆盖 §6.4 的路径白名单（拒绝未授权根目录、拒绝 `..`、拒绝符号链接逃逸）。

## 9. 分期

| 期 | 内容 | 主要文件 |
| --- | --- | --- |
| 0 | §6.4 Tauri 路径收紧；修正现有信任弹窗措辞，如实说明风险 | `src-tauri/src/lib.rs`、`ModScriptTrustModal.tsx` |
| 1 | Schema 字段、信任存储、引擎权限弹窗、商店徽标与全局开关 | `modSchema.ts`、`modSourceSchema.ts`、`gameStore.ts`、新弹窗、`ModStoreHub.tsx`、`ModDetailModal.tsx` |
| 2 | `engineOverrides.ts`，战斗与成长白名单，`engine.override` / `modules` | `engineOverrides.ts`、`classicWuxia/*.ts`、`tsModRuntime.ts`、SDK 类型生成 |
| 3 | `stores`、`renderer`、`host`、`fs` | `tsModRuntime.ts`、`GamePlayView.tsx`、`lib.rs` |
| 4 | 事件与存档白名单；编辑器权限区块；`AGENTS.md` 生成 | `eventRunner.ts`、`save/`、编辑器 `meta` 页、`modAgentsDocs.ts` |

每期都可以单独合并：第 0 期是独立的安全修复；第 1 期合并后，声明了 `engine` 的 MOD 只是多了确认流程，还没有新能力。

## 10. 待决问题

1. **商店开关的默认值**：建议默认关闭。如果希望在线生态里有大型玩法 MOD，可以改成"官方审核过的源默认开启"，但这需要一个审核流程。
2. **`engine.host` 是否开放 `fetch`**：开放便于联机或排行榜类 MOD，但等于允许 MOD 把游戏内数据发到任意服务器。可以考虑单独拆成 `network` 权限。
3. **多个引擎 MOD 同时加载**：目前一次只运行一个 MOD 的 runtime，覆写链只有一层。如果未来支持叠加 MOD，需要定义加载顺序。
4. **普通 MOD 的隔离是否升级为真沙箱（方案 B）**：方案 A 只解决"高权限要显式申请"。普通 MOD 现在仍能绕过遮蔽拿到全局对象，`standard` 和 `engine` 的区别在恶意脚本面前只是约定。要让等级划分真正有约束力，普通 MOD 需要移到 Worker 或 iframe 里运行，这是独立的大改动。

## 11. 多端评估（Web / Windows / macOS / Linux / Android / iOS）

### 11.1 结论

JYX3 所有平台共用同一份 Vite + React + Three.js 前端，原生端用 Tauri v2 外壳加载。方案 A 的主体（权限声明、确认弹窗、`engine.override`、`modules`、`stores`、`renderer`、`host`）全是前端 TypeScript，**一次开发即可在全部平台运行**，不需要分平台实现。

需要按平台区别对待的只有三处：

| 关注点 | 原方案 | 问题 | 修订 |
| --- | --- | --- | --- |
| `engine.fs` | 新增 Rust 命令写 `<app_data>/mod-data` | 要为桌面、Android、iOS 各自验证文件权限；网页版还得另写一套 | 改为全平台统一的 IndexedDB 实现，零 Rust 代码 |
| Tauri 路径收紧（§6.4） | 用户在弹窗中确认新目录 | 授权必须由页面脚本无法伪造的原生对话框发出 | 桌面用原生对话框（Windows `MessageBoxW`、macOS `osascript`、Linux `zenity`/`kdialog`）。Android/iOS 应用本身在沙盒里，只允许默认工程目录，原生对话框直接拒绝。代码同一份，按 `cfg` 编译 |
| 在线引擎 MOD | 全平台由设置开关控制 | **应用商店政策**：Apple 审核指南 2.5.2 禁止 App 下载并执行会改变应用功能的代码；Google Play 允许 WebView 内运行的 JavaScript，前提是不能间接获得未声明的 Android 权限 | 加入平台策略表（11.2）：iOS 禁止对在线和导入的 MOD 授予引擎权限；Android 与桌面、网页一致 |

上架前请以 Apple、Google 当时的最新政策原文为准；这里的结论是对条款的工程解读，不是法律意见。

### 11.2 平台策略表（`enginePermissionPolicy.ts`）

| 来源 \ 平台 | Web | 桌面 | Android | iOS |
| --- | --- | --- | --- | --- |
| 内置 MOD | 自动授予 | 自动授予 | 自动授予 | 自动授予 |
| 本机创作的本地工程 | 自动授予 | 自动授予 | 自动授予 | 自动授予 |
| 从在线克隆的本地工程 | 弹窗确认 | 弹窗确认 | 弹窗确认 | 禁止 |
| 在线、导入文件、Steam 创意工坊 | 设置开启后弹窗确认 | 同左 | 同左 | 禁止（设置项隐藏） |

"禁止"时 MOD 以普通权限运行，并提示"当前平台不支持引擎级 MOD"。

### 11.3 移动端体验

- 确认弹窗在窄屏下按钮纵向排列，勾选框和按钮的触控区域不小于 44×44 像素。
- 覆写包装在没有覆写时只多一次 Map 查找，对移动端 CPU 的影响可忽略；§8 的基准测试同样适用。
- `engine.renderer.onFrame` 回调在移动端更容易拖慢帧率，回调超过 4 ms 时在 MOD 日志中警告。
