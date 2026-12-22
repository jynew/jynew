# 《群侠传，启动！》MOD 开发者手册

> 适合谁看：第一次做 MOD 的新手，也适合想查资料的老手。
> 不需要会编程。前 6 章只靠鼠标就能做出一个能玩、能分享的 MOD；第 8 章起才涉及写代码。
>
> 本手册随游戏一起发布：
> - 在游戏首页，点页面底部的 **MOD 开发者手册** 直接阅读；
> - 在 **侠启Studio**（MOD 编辑器）里，点菜单 **帮助 → MOD 开发者手册** 随时打开；
> - PC 本地版的游戏目录里有一份 `MOD开发者手册.md`，可以用任意文本编辑器或浏览器打开。
>
> **做过 V1.x（Unity 版）MOD 的老开发者**：请先读[第 0 章](#0-老开发者必读从-v1x-迁移)，旧 MOD 不能直接在 2.0 里运行。

---

## 目录

0. [老开发者必读：从 V1.x 迁移](#0-老开发者必读从-v1x-迁移)
1. [先搞懂几个词](#1-先搞懂几个词)
2. [五分钟做出第一个 MOD](#2-五分钟做出第一个-mod)
3. [认识侠启Studio 界面](#3-认识侠启studio-界面)
4. [你的工程存在哪里](#4-你的工程存在哪里)
5. [做内容：场景、角色、武学、道具、战斗、商店](#5-做内容场景角色武学道具战斗商店)
6. [写剧情：让 NPC 说话、给东西、打一架](#6-写剧情让-npc-说话给东西打一架)
7. [用自己的图片、模型和音乐](#7-用自己的图片模型和音乐)
8. [进阶：TypeScript 脚本](#8-进阶typescript-脚本)（含 [8.6 内核开发：引擎级权限](#86-内核开发引擎级权限非沙箱模式)）
9. [检查错误：诊断面板](#9-检查错误诊断面板)
10. [导出与分享：做好的 MOD 怎么给别人玩](#10-导出与分享做好的-mod-怎么给别人玩)
11. [让 AI 帮你写 MOD](#11-让-ai-帮你写-mod)
12. [常见问题](#12-常见问题)
13. [附录：速查表](#13-附录速查表)

---

## 0. 老开发者必读：从 V1.x 迁移

> 只在新版（2.0）里做过 MOD 的话，可以跳过本章。本章写给做过 **V1.x（Unity 版）MOD** 的作者。

### 0.1 先说结论

- **2.0 是从头重写的**，引擎换成了 Three.js + TypeScript，不再基于 Unity。V1.x 的 MOD **不能直接加载**，也**没有一键自动转换器**。
- **但强烈建议用 AI 编程助手帮你整包移植！** 用 Claude Code、Cursor、Codex、Antigravity 等工具打开你的 2.0 工程目录，把 V1.x 源目录路径和下面 [0.3 的提示词模板](#03-强烈推荐用-ai-辅助整包移植含提示词模板) 交给 AI，它能按 2.0 的 `AGENTS.md` 规范批量完成资源提取、配表迁移、规则重写、剧情转译和校验。我们已经实测用这套流程完整迁完了一个含 **1,527 个 Lua 剧情、100+ 处 xLua hotfix、自定义 UI 面板和 11 个新场景**的大型工坊 MOD（《群侠传·诗酒芳华录》V040.02 → 2.0 纯 TypeScript，0 校验错误、可正常启动游玩）。
- Steam 创意工坊里的 V1.x 作品在 2.0 里会被标成「疑似初代旧版」，默认隐藏，无法游玩。旧作品不会被删除，2.0 只是不加载它们。
- **V1.x 的存档不能导入 2.0。** 两个版本的存档都放在 `jynew` 目录下，但各用各的文件夹，互不覆盖。
- 能搬过来的是**内容**：数据表、Lua 剧情、模型、贴图、音乐。要重做或重写的是 **Unity 场景 / 预制体、Timeline 和 C# / xLua 代码**（AI 可以帮你将绝大多数 `hotfix.lua` 和自定义 UI 面板转为 2.0 的纯 TypeScript 钩子与声明式面板）。

### 0.2 概念对照表

| V1.x（Unity 版） | 2.0 | 说明 |
| --- | --- | --- |
| MOD 文件夹 `Assets/Mods/<ID>/` | 本地工程文件夹 | 见第 4 章 |
| `ModSetting.asset` | 工程设置（`mod.manifest.json`） | 名称、作者、开局场景、初始队伍等 |
| `Configs/*.xlsx`（人物、武功、物品、战斗、场景、商店） | 角色库、武学库、道具秘籍、战斗配置、场景、商店货架 | 见第 5 章；可整表导出 / 导入 CSV |
| 数字编号 ID | 文字 ID | 数字也能当 ID 用，例如 `"101"`，旧编号可以原样保留 |
| `Lua/ka<编号>.lua` 剧情脚本 | `scripts/events/*.ts` 剧情脚本 | 见 0.3（AI 移植）或 0.4 第 3 步（转换工具） |
| xLua hotfix、C# 代码 | 规则钩子 `sdk.hook`（第 8 章） | 钩子不够用时再用引擎级权限（8.6） |
| Unity 场景、预制体、地形 | 3D 场景编辑器 + GLB 模型 | 需要重新摆放 |
| AssetBundle（`_mod`、`_maps`）+ `.xml` | 单个 `.jyx3mod.json` 文件 | 见第 10 章 |
| modtool_qt 上传工坊 | 侠启Studio 里一键发布 | 见第 10 章 |

### 0.3 强烈推荐：用 AI 辅助整包移植（含提示词模板）

手工搬运几百上千条剧情脚本、数据表和 `hotfix.lua` 非常耗时。推荐用 AI 编程助手（如 Claude Code、Cursor、Codex、Antigravity 等）来执行整包迁移，作者只需负责指定路径、确认玩法细节和在游戏里试玩验收。

#### 准备工作

1. **找到 V1.x 源目录**：
   - 有 Unity 工程源码：`Assets/Mods/<你的ModId>/`（包含 `Configs/`、`Lua/`、`ModSetting.asset` 等）；
   - 或 Steam 创意工坊下载目录：`Steam/steamapps/workshop/content/2098790/<WorkshopId>/`（包含 `<id>.xml`、`<id>_mod`、`<id>_maps` 等 AssetBundle 文件）。
2. **新建一个 2.0 本地工程**：在侠启Studio 里新建空工程（PC 版会生成一个文件夹，并自动生成 `AGENTS.md` 和 `.jyx3/jyx3.d.ts` 类型定义，AI 会先读它们）。
3. **打开 AI 工具**：如果你有 `jyx3` 开源仓库，建议直接在仓库根目录打开（AI 还能参考 `.agents/skills/jyx2-hotfix-migration/` 迁移规范和运行校验命令）；如果只有单独的 MOD 工程文件夹，直接打开工程文件夹也能改。

#### 模板 1：整包 V1.x MOD 完整移植（推荐）

复制下面整段发给 AI，只需把 `<...>` 替换成你自己的路径或名称：

```text
请将这个 V1.x（Unity/xLua）MOD 完整移植为《群侠传，启动！》2.0 的纯 TypeScript MOD。

- V1.x 源目录：<例如 D:\Steam\steamapps\workshop\content\2098790\2962729276 或 Assets/Mods/my_mod>
- 目标 2.0 工程目录：<例如 d:\jynew\jyx3\local-mods\my-mod-v2>
- MOD 中文名与目标 ID：<例如 群侠传·诗酒芳华录（2.0 移植版） / jy_ry-v2>

请严格先阅读目标工程的 AGENTS.md（如在 jyx3 仓库中，同时阅读 .agents/skills/jyx2-hotfix-migration/SKILL.md、REFERENCE.md、EXAMPLES.md），然后按 5 个阶段执行：
1. 资源与场景提取：如果是 AssetBundle（*_mod / *_maps），用隔离的 Python venv + UnityPy 提取 TextAsset（配表/Lua/hotfix）、封面、立绘、道具图标、音频及 .unity 场景对象；注意 Unity→Three.js 坐标映射为 three = (-x, y, z)。已有对应 JYX2 3D 场景的直接克隆并叠加事件绑定，新增场景生成程序化场景（含合法 battleGrid 与 Vec3 scale）。
2. 配表与扩展表：把基础数据写入 data/{characters,skills,items,battles,shops}.json（枚举值严格匹配 schema，例如 coverType 必须大写），V1.x 独有的扩展列或附加表写入 data/custom-tables.json（确保每行 id 唯一字符串），并同步更新 .jyx3/jyx3.d.ts。
3. hotfix 与自定义 UI 迁移：将 hotfix.lua 和辅助 Lua 按 6 大类拆分迁移到 scripts/index.ts、scripts/shared/*、scripts/rules/{rpg,battle,bridge}Rules.ts、scripts/ui/customPanels.ts，丢弃 Unity 专属 hack（如 ReleaseNotePanel、GameObject.Find、旧手柄输入等），自定义界面用 sdk.ui.panel 声明式面板实现。
4. 剧情脚本批量转译：不要手工逐个改写几百上千个 ka*.lua。请编写离线结构化 Lua AST→TypeScript 转换脚本，处理 if/elseif/else、for、while、local function、CS.Jyx2.CsBattleConfig、CS.MessageBox.ConfirmOrCancel 等结构，使用 luaStr() 避免 TS2869，按 StoryContext 签名裁剪多余参数，极个别超复杂脚本单独手写 TS 覆盖，目标 0 兜底桩。
5. 严格校验与冒烟测试：运行 `pnpm run validate:mod <目标工程目录>` 修到 Errors: 0、Warnings: 0；写一个无头 TsModRuntime 冒烟脚本，验证入口启动、开局事件（如 events/691）、全部自定义面板及战斗 Hook 0 报错；如在 Windows 本地测试 PC 客户端，再同步到 %APPDATA%\org.jynew.jyx3\projects\<mod-id>。

不要修改仓库里的 jyx2/ 目录，也不要往 package.json/Cargo.toml 增加依赖；临时脚本和解压产物放 scratch 目录，保持 git 工作区干净。最后用中文汇报迁移统计、校验结果和需要我手动试玩确认的点。
```

#### 模板 2：只移植 `hotfix.lua` 规则和自定义 UI 面板

如果你已经用表格/CSV 搬好了内容，只想让 AI 把旧的 `hotfix.lua` 改成 2.0 脚本：

```text
请先阅读当前工程的 AGENTS.md 和 .jyx3/jyx3.d.ts（如在 jyx3 仓库中，请先读 .agents/skills/jyx2-hotfix-migration/SKILL.md 与 REFERENCE.md）。
帮我将下面的 V1.x hotfix.lua 迁移为当前 2.0 MOD 的纯 TypeScript 模块：
- 源文件路径：<hotfix.lua 路径>
- 按职责拆分到 scripts/index.ts、scripts/shared/modState.ts、scripts/rules/{rpg,battle,bridge}Rules.ts 和 scripts/ui/customPanels.ts
- 丢弃 Unity 专属 hack（GameObject.Find、Text 顶点分割、手柄导航等）
- 用 sdk.ui.panel / ui.getMainHudExtra / ui.getRolePanelExtra 替代旧的 Unity UI 修改
- 确保每条自定义面板满足 id、title、kind、items、lines 与 rarity 枚举约束，写完后完成严格 TypeScript 检查，保证 0 错误。
```

#### 模板 3：分步修复校验报错或补全单个剧情 / 战斗机制

```text
请检查 <scripts/events/xxx.ts 或某条战斗规则> 与原版 V1.x <kaXXX.lua / hotfix 片段> 的行为差异，结合 AGENTS.md 和 .jyx3/jyx3.d.ts 修复所有严格 TypeScript 报错并补全逻辑（不要用 // @ts-ignore 糊弄）。修完请验证对应事件或 Hook 在 TsModRuntime 中能无异常运行，并告诉我该去游戏里哪个场景触发测试。
```

#### 给 AI 提效的 4 条实用建议

1. **让 AI 先看 `AGENTS.md` 和 `.jyx3/jyx3.d.ts`**：这样它能直接拿到你当前工程的真实 ID、字段类型和 50 个钩子签名，大幅减少“凭记忆写错字段名”。
2. **大批脚本要求 AI 写转换脚本，不要逐文件硬改**：事件数超过 50 个时，让 AI 写一个离线批量转译器（结构化 Lua AST → TS），既快又统一，出错只需修转译器重跑即可。
3. **交付标准写死为“0 报错 + 冒烟测试通过”**：要求 AI 修完 `validate:mod` 的每一条 `TS*` 错误，并用无头 `TsModRuntime` 跑通开局事件、核心战斗 Hook 和自定义面板。
4. **改完后先重载再试玩**：回到侠启Studio 点 **「重载」** → 确认顶部无错误 → 点 **「试玩」**，按 AI 列出的关键节点逐项实机体验。

### 0.4 手动 / 半自动迁移步骤

**第 1 步：新建工程。** 在侠启Studio 里新建一个本地工程。PC 版会存成电脑上的一个文件夹，后面的转换工具要用到它。

**第 2 步：搬数据表。**

1. 在侠启Studio 里点 **文件 → 导出全部配置表**，得到 2.0 的 CSV 模板，表头就是 2.0 的字段名。
2. 用 Excel / WPS 同时打开 V1.x 的 `Configs/*.xlsx` 和导出的 CSV，按列对照把数据粘过去。V1.x 表格第 2～4 行是注释、类型、字段名，**不要复制**。
3. 点 **文件 → 导入全部配置表**，先看预览，确认改动后再导入。

字段名对不上时，以导出的 CSV 表头为准。不确定某一列是什么意思，在对应的库里点开一条数据，看编辑器里的字段说明。

**第 3 步：把 Lua 剧情转成 TypeScript。** 这一步要用命令行，需要先下载 jyx3 源码，并装好 Node.js 和 pnpm。

1. **先备份工程文件夹。** 转换工具会把 `.lua` 转成 `.ts`，然后**删除原来的 `.lua` 文件**。
2. 把 V1.x `Lua/` 里的 `ka*.lua` 复制到工程的 `scripts/` 文件夹。建议去掉 `ka` 前缀（`ka101.lua` 改成 `101.lua`），这样和 V1.x 的事件编号一致。
3. 在 jyx3 源码目录运行：`pnpm run migrate:lua-mod <你的工程文件夹路径>`
4. 转换后得到 `scripts/events/101.ts`，里面是一个 `run(ctx)` 函数，`Talk`、`AskBattle`、`AskJoin`、`ShowSelectPanel` 等常用指令都已经换成了对应的 `ctx.*` 写法。
5. 把 NPC、宝箱或触发区的 **「交互触发脚本 (eventId)」** 设成 `events/101#run`。旧写法 `lua:101` 也仍然能识别。

转换完一定要检查这两种情况：

- 代码里出现 `/* unmapped:函数名 */` 注释：说明这条指令没有自动对应，要对照第 6 章的指令表手动改写。
- 用了 xLua hotfix、`CS.` 开头的调用或事件派发的脚本：会被转成一个**什么都不做**的空函数，需要用钩子重写（第 8 章）。

旧剧情的规则会原样保留：选择面板从 0 开始计数、随机数包含两端、「只发生一次」标记照旧生效，转换后的剧情行为和 V1.x 一致。

**第 4 步：搬模型、贴图和音乐。** 用 Unity 的 glTF 导出插件把模型导出成 **GLB**（推荐），也可以用 FBX / OBJ；贴图用 png / jpg，音频用 mp3 / ogg / wav，然后按第 7 章导入。Unity 的预制体、场景文件、地形和 Timeline **不能导入**，要在 3D 场景编辑器里重新摆放。

**第 5 步：改规则。** 以前用 C# 或 hotfix 改的规则（伤害公式、升级曲线、AI），先查附录 13.1 有没有对应的钩子。钩子做不到的，再看 8.6 的引擎级权限。

**第 6 步：检查、试玩、发布。** 按第 9 章把诊断面板里的错误清零，试玩一遍，再按第 10 章导出或发布。从侠启Studio 发布到创意工坊时会自动带上 2.0 标签，2.0 的玩家才看得到你的作品。

### 0.5 常见问题

**网页版内置的「金庸群侠传 3D 复刻版」不就是从 V1.x 转过来的吗？我能用同一套工具吗？**
那是维护者用一套离线脚本从 V1.x 数据转出来的。这些脚本只认三个内置 MOD，还需要装特定版本的 Unity，不面向普通作者。你的 MOD 请按上面的步骤迁移。

**我的 V1.x MOD 改动不多，有没有更快的办法？**
有。如果你的 MOD 是在原版基础上改的，可以在首页找到和它相近的 MOD，在详情里点 **「克隆到本地修改」**，然后只把你改过的内容按上面的步骤搬过来。

### 0.6 迁移踩坑清单

下面是把创意工坊 MOD《小虾米闯江湖》迁到 2.0 时实际遇到的问题，迁移自己的 MOD 时可以逐条对照。

**场景里的 NPC 不动、颜色不对、帽子飘在空中。** 从 Unity 导出场景时，摆在场景里的 NPC 会被当成场景网格一起烘进 GLB：只有静止姿势，材质可能是占位色，帽子这类挂件会脱离身体。解决办法是让 NPC 用角色模型：在场景的 NPC 上填 `gltfUrl`（或者角色本身的模型），并保留 `targetNodePaths` 指向原来的节点。引擎会隐藏 GLB 里的旧网格，改用带动作的角色模型；剧情里 `sceneApi.setActive('NPC/某人', …)` 控制的就是这个角色模型。

**判断模型对不对，要看材质名，不要看网格名。** 原版模型内部的网格组名不一定是角色名，例如北丑模型里的组名叫 `Baiwanjian`，材质却是 `BeiChouMat`。按网格名去猜会套错模型。

**层数差 1。** 很多 V1.x 爬塔 MOD 用 `Level` 记**已通关**的层数，界面显示的是 `Level + 1`。按层数触发的逻辑（例如「偶数层出现货郎」）要照原版用 `Level` 判断，不要用显示的层数。

**体力、属性上限不是 100。** 2.0 的上限来自 `mod.manifest.json` 的 `rules.attrCaps` 和脚本里的 `sdk.state.setRules`（可以按难度设置）。原版改过上限的 MOD，要在 `rules` 里写上，界面的数值条会跟着变。

**AI 预估也会触发伤害钩子。** AI 选招时会调用 `battle.calcSkillDamage` 等钩子预估伤害，这时 `ctx.isEstimate` 为 `true`。在钩子里记录战绩、成就、加锁、掷随机数的，一律先判断 `if (ctx.isEstimate) return …;`，否则 AI 一思考就会误触发成就。

**动态开战用自己的战斗地图。** `ctx.tryBattleWithConfig` 的 `mapScene` 可以直接写 MOD 里的 GLB 路径（例如 `assets/scenes/Jyx2Battle_3.glb`，同名 `.meta.json` 放在旁边）。只写地图名时，找不到会退回到第一张战斗地图。

**原版难度要先对照再改。** 觉得某一场「太难」时，先用原版 Lua 算一遍。《小虾米闯江湖》第 1 层就可能刷出一击打掉主角大半血的敌人，这是原版的设计，不是迁移出错。

**文字里的颜色标签。** V1.x 常在对话、提示里写 `<color=red>…</color>`，2.0 的对话、提示、战报和结算面板都能直接显示，不用删掉。

---

## 1. 先搞懂几个词

| 词 | 意思 |
| --- | --- |
| **MOD** | 一个完整的小游戏：地图、人物、武功、道具、剧情都在里面。游戏首页（MOD 商店）里的每张卡片就是一个 MOD。 |
| **侠启Studio** | 游戏自带的 MOD 编辑器。首页点 **「制作工具」→「立即启动 侠启STUDIO！」** 进入。 |
| **本地工程** | 你正在编辑的 MOD。它是一个文件夹（或浏览器里的一份存档），可以反复打开、修改、保存。 |
| **`.jyx3mod.json`** | **把整个 MOD 打包成的一个文件**，专门用来发给别人。它不是「程序」，不能双击运行，要**导入到游戏里**才能玩（见第 10 章）。 |
| **ID** | 每个角色、道具、场景都有一个英文编号，例如 `npc_elder_guide`。剧情和配置都靠 ID 互相引用，**改了 ID 要同时改引用它的地方**。 |
| **事件** | 玩家和 NPC 说话、打开宝箱、走进某个区域时触发的一段剧情。可以是「剧情脚本」或「事件图」，见第 6 章。 |
| **校验** | 编辑器自动检查 MOD 有没有写错（例如引用了不存在的道具）。顶部显示「Schema 通过」就说明没有错误。 |

---

## 2. 五分钟做出第一个 MOD

### 第 1 步：新建工程

1. 打开游戏，在首页点 **「制作工具」**，再点 **「立即启动 侠启STUDIO！」**。
2. 在编辑器顶部点 **「新建」**（或菜单 **文件 → 新建本地 MOD 工程...**）。
3. 模板选 **「武侠起手模板 (推荐)」**。它自带一个村落场景、一位会说话的老人 NPC、一场切磋战斗和一个宝箱，开箱就能玩。
4. 填写 **MOD 名称**、**作者**；**工程 ID** 只能用小写英文、数字和连字符，例如 `my-first-mod`。
5. 点 **「创建并进入 侠启Studio」**。

> 提示：如果你用的是 PC 版，工程会存成电脑上的一个文件夹；用网页版时，按提示选择一个本地文件夹，或者存到浏览器里。区别见第 4 章。

### 第 2 步：随便改点什么

- 打开 **角色库**（在「游戏逻辑配置中心」里），选中「青云老丈」，把名字改成你喜欢的。
- 打开 **3D 场景编辑器**，拖动场景里的老人或宝箱，换个位置。

### 第 3 步：试玩

点顶部的 **「试玩」**（菜单 **文件 → 实时试玩当前 MOD**）。游戏会从当前场景开始运行，走到老人身边按交互键就能触发剧情。试玩结束后返回编辑器，你的修改都还在。

### 第 4 步：保存

点顶部 **「保存」** 或按 **Ctrl+S**。顶部显示「有未保存修改」时记得保存。

**恭喜，你的第一个 MOD 已经做好了。** 想给朋友玩，直接看[第 10 章](#10-导出与分享做好的-mod-怎么给别人玩)。

---

## 3. 认识侠启Studio 界面

### 顶部工具栏

| 按钮 | 作用 |
| --- | --- |
| **保存** | 把修改写回工程（Ctrl+S）。 |
| **重载** | 从磁盘重新读取工程。你在编辑器外面（用记事本、VS Code 或 AI）改了文件后，点它让编辑器看到最新内容。 |
| **新建 / 工程** | 新建工程；打开、切换、管理已有工程。 |
| **打开目录** | 在资源管理器里打开工程文件夹（仅磁盘工程可用）。 |
| **试玩** | 立刻进游戏试玩当前 MOD。 |
| **Schema 通过 / N 处错误** | 校验状态。点它跳到「工程设置 → 诊断」看详情。 |
| **发布工坊** | PC 本地版专属：发布到 Steam 创意工坊。 |
| **撤销 / 重做** | Ctrl+Z / Ctrl+Y，所有模块通用。 |
| **AI 助手** | 打开右侧 AI 对话栏（也在「帮助」菜单里）。见下面「在编辑器里和 AI 对话」。 |

### 在编辑器里和 AI 对话

不想切到别的 AI 工具？点工具栏右侧的 **AI 助手**，填入你自己的大模型 API Key，就能直接在编辑器里用中文说需求，比如「在当前场景放一个宝箱，里面放 100 两银子」「新建一个会教主角新武功的 NPC，并配上对话」。

1. 点齿轮按钮，选**服务商**（OpenAI、Anthropic Claude、DeepSeek、通义千问、OpenRouter，或任何「OpenAI 兼容」接口，包括本机的 Ollama / LM Studio），填 **API Key**，按需改**模型**（可点「获取模型列表」）。
2. 在下方输入框描述需求，Enter 发送。AI 会先读取工程、查阅数据格式，再修改工程。
3. 每次修改都会先过 Schema 校验，会引入新错误的修改会被拒绝并由 AI 自行修正；通过后作为**一步**写进撤销历史，对话里的「撤销」按钮或 Ctrl+Z 都能撤回。
4. AI 改的是编辑器里的工程，记得**保存**。

API Key 只保存在这台电脑上，只发给你填写的接口地址；调用费用由服务商按你的账号计费。不想留在本机就取消勾选「在本机记住 API Key」。

### 功能模块

从菜单 **窗口 → 功能模块切换** 或编辑器里的页签切换：

| 模块 | 用来做什么 |
| --- | --- |
| **3D 场景编辑器** | 摆放 NPC、宝箱、传送点、触发区、装饰物，画可行走区域和地形。 |
| **战场棋盘编辑** | 编辑战斗格子：哪里能走、敌我出生点。 |
| **资产中心** | 管理你导入的图片、模型、音乐。 |
| **TS 脚本编辑器**（下文简称「脚本」） | 写剧情脚本和 TypeScript 规则脚本，带自动补全和「校验 & 试运行」。 |
| **游戏逻辑配置中心**：角色库 / 武学库 / 道具秘籍 / 战斗配置 / 商店货架 | 填表式编辑各种数据，可预览头像、特效。 |
| **工程设置** | MOD 名称、版本、封面、开局设置、规则、诊断、导出分享。 |

**菜单 帮助 → 快捷键与 Unity 视口操作指南** 里有 3D 视口的全部操作方式（移动 / 旋转 / 缩放工具的快捷键、视角操作等）。

---

## 4. 你的工程存在哪里

编辑器支持四种存储方式，新建时会自动选可用的那种：

| 存储方式 | 什么时候出现 | 文件在哪 | 注意 |
| --- | --- | --- | --- |
| **本地磁盘工程** | PC 版 / 开发模式 | 一个普通文件夹（PC 版默认在 `%APPDATA%\org.jynew.jyx3\` 下） | 最推荐。可以用 Git 管理、用 AI 编辑。 |
| **浏览器本地授权目录** | 网页版（Chrome / Edge） | 你授权给浏览器的某个文件夹 | 换浏览器或清除网站权限后需要重新授权。 |
| **浏览器本地数据库** | 其他浏览器 | 浏览器内部（IndexedDB） | **清除浏览器数据会丢失！** 记得常导出备份。 |
| **临时内存工程** | 没有保存过的草稿 | 只在内存里 | 关掉页面就没了，先「保存」。 |

在 **工程设置 → 诊断 → 工作区绑定与导出** 里可以看到当前工程存在哪里。

### 工程文件夹里有什么

```text
my-first-mod/
├── .jyx3-project.json     工程标记，别删
├── mod.manifest.json      MOD 名称、版本、开局场景、主角等
├── AGENTS.md              给 AI 看的说明书（自动生成）
├── data/                  角色、武学、道具、战斗、商店（各一个 json）
├── scenes/                每个场景一个 .scene.json
├── events/                每个事件图一个 .event.json
├── scripts/               TypeScript 脚本（.ts）
└── assets/                你自己的图片、模型、音乐
```

这些文件都是普通文本，编辑器里改和直接改文件效果一样。直接改文件后，回到编辑器点 **「重载」**。

---

## 5. 做内容：场景、角色、武学、道具、战斗、商店

### 5.1 场景（3D 场景）

一个场景就是一张地图。场景有两种：

- **主题场景**：选一个主题（村落、竹林、庄园、祭坛、雪地、夜晚客栈等），游戏自动生成地形。最省事。
- **真实 3D 场景**：直接使用游戏内置的 147 个原版 3D 地图（客栈、少林寺、光明顶……），或导入你自己的 `.glb` 模型。

场景里可以放：

| 东西 | 作用 | 关键设置 |
| --- | --- | --- |
| **NPC** | 能对话的人 | 选「角色」（来自角色库），设置「事件」决定说话时发生什么 |
| **宝箱** | 打开得到银两和道具 | 银两数量、道具列表 |
| **传送点** | 走进去切换到另一个场景 | 目标场景、到达位置 |
| **触发区** | 玩家走进某块区域时触发事件 | 事件、只触发一次还是每次 |
| **装饰物** | 树、房子、灯笼、凉亭等 | 纯装饰，也可以使用内置 3D 场景里的零件 |
| **出生点** | 进入场景时主角站的位置 | — |

**常见坑**：NPC 走不过去、主角卡住？打开菜单 **工具 → 显示可行走区与寻路编辑**，用画笔刷出可以走的区域。

### 5.2 角色（角色库）

每个角色有：名字、称号、头像、3D 外形、等级、生命/内力、攻防轻功、各类武学资质、会的武功、装备。

- **头像**：填数字 `0`~`122` 使用原版头像，或填 `assets/portraits/xxx.png` 使用你自己的图片。
- **主角** 在 **工程设置 → 开局设置** 里指定。
- 至少要有 **1 个角色**。

### 5.3 武学（武学库）

- **攻击范围**：点（单体）、线、十字、方块、菱形。
- **施展距离 / 覆盖大小 / 内力消耗 / 威力 / 每级成长**。
- **特效**：可以直接从 98 个内置 3D 武功特效里挑（剑气、掌风、火焰、冰霜、闪电……），在面板里能实时预览。
- 至少要有 **1 门武学**。

### 5.4 道具（道具秘籍）

类型有：武器、防具、药品、秘籍、暗器、任务道具。秘籍可以设置「学会哪门武功」和修炼所需经验。

### 5.5 战斗（战斗配置）

一场战斗 = 在哪个场景打 + 敌人是谁 + 帮手是谁 + 打赢给什么奖励 + 能不能逃跑。

战斗格子在 **战场棋盘编辑** 模块里编辑。战斗不会自己发生，要在剧情里触发（第 6 章，事件图的 `startBattle` 节点）。

敌人列表里的每一项除了 `characterId`，还可以写：

| 字段 | 作用 |
| --- | --- |
| `levelOverride` | 把这名敌人提到指定等级（按成长加血、攻、防）。 |
| `role` | 只在这一战里替换他的属性和武功，例如 `{ "maxHp": 3000, "attack": 400, "skills": [{ "skillId": "12", "level": 15 }] }`。适合镜像对决、Boss 加强。没写 `hp`/`mp` 时按上限满血满内。 |
| `name` | 这一战里显示的名字。 |
| `tags` | 单位初始标签，脚本里用 `sdk.battle.getTag` 读。 |

剧情脚本里的 `ctx.tryBattleWithConfig(...)` / `ctx.tryBattleWithConfigEx(...)` 动态开战时，敌人同样可以带 `role` `name` `tags` `items`，配置还可以带 `maxPartySize` `teamMates` `canRetreat` `name`。`tryBattleWithConfigEx` 返回 `'victory'` / `'defeat'` / `'retreated'`。

战场用 `mapScene` 指定：可以写已有战斗用到的地图名（如 `Jyx2Battle_3`），也可以直接写 GLB 路径（如 MOD 自带的 `assets/scenes/MyArena.glb`，同目录下要有 `MyArena.meta.json`）。

`fixedCamera: true`（写在战斗配置里，或 `tryBattleWithConfigEx` 的配置里）把战斗镜头固定在整个战场的取景：不跟随行动角色，玩家也不能旋转、平移、缩放。适合棋盘一类需要看全局的战场。

#### 战斗 buff（`data/buffs.json`）

在 `data/buffs.json` 里声明 buff，引擎负责图标、层数、回合倒计时和常见效果：

```json
[
  { "id": "bleed", "name": "流血", "icon": "血", "kind": "debuff", "duration": 3, "maxStacks": 5,
    "description": "每回合结束损失生命", "perStack": { "hpPerTurn": -20 } },
  { "id": "might", "name": "神力", "icon": "assets/icons/might.png", "kind": "buff", "stacking": "max",
    "perStack": { "attack": 30, "damageDealtPct": 10 } }
]
```

| 字段 | 作用 |
| --- | --- |
| `icon` | 图片路径，或一两个字（不写就用名字的第一个字）。 |
| `kind` | `buff`（绿）/ `debuff`（红）/ `neutral`，也可以用 `color` 自定颜色。 |
| `maxStacks` | 层数上限，默认 99。 |
| `duration` | 持续回合，按持有者自己的回合计；不写就一直存在，直到脚本移除。 |
| `stacking` | 再次施加时：`add` 叠加层数（默认）、`max` 取较大值、`replace` 直接替换。三种都会重置持续回合。 |
| `tickOn` | 每回合效果和倒计时在持有者回合结束（`turnEnd`，默认）还是开始（`turnStart`）时结算。 |
| `expire` | 回合用完时：`all` 全部移除（默认），`oneStack` 只掉一层并重新计时。 |
| `hidden` | 不在界面上显示。 |
| `perStack` | 每层的效果：`attack` `defence` `qinggong` `movePoints`（加到攻、防、轻功、移动格数），`damageDealtPct` `damageTakenPct`（造成 / 受到的伤害百分比），`hpPerTurn` `mpPerTurn` `poisonPerTurn`（每回合结算；扣血不会致死，最少留 1 点，与中毒相同）。 |

战斗中的人物面板会列出 buff 的名称、层数、剩余回合和说明，血条上方显示图标和层数。

脚本里用 `sdk.battle.applyBuff(unitId, 'bleed', { stacks: 2 })` 按定义施加（遵守叠加规则和层数上限，重置持续回合；`turns` 可以单独指定回合数）。其他接口：`getBuffTurns` / `setBuffTurns` 读写剩余回合，`listBuffs(unitId)` 取界面上显示的列表，`getBuffDef` / `getBuffDefs` 读定义。原有的 `setBuff` / `addBuff` / `removeBuff` 只改层数，不动倒计时。没有在 `data/buffs.json` 里声明的 id 引擎不会结算，只以文字显示，由脚本自己管理。

需要定义写不出来的效果时，用两个钩子：

- `battle.onBuffTick`：每个 buff 每次结算前调用。`ctx.result` 是引擎算出的 `{ hp, mp, poison, stacks, turns, expired }`，返回修改后的版本就改变这次结算（例如按施法者的属性算伤害，或者阻止它到期）。
- `battle.getBuffStats`：返回单位最终的 buff 加成总和（`ctx.stats` 是按定义算出的值），可以按标签、站位等条件追加。

### 5.6 商店（商店货架）

设置卖哪些道具、价格。在剧情里让玩家进店（事件图的 `openShop` 节点）。

### 5.7 批量编辑：用 Excel 改数据

数据很多时，用菜单 **文件 → 导出全部配置表** 导出 CSV，用 Excel / WPS 改完再 **导入全部配置表**。导入前会让你预览改了哪些行。

---

## 6. 写剧情：让 NPC 说话、给东西、打一架

剧情在游戏里叫「事件」：和 NPC 说话、打开宝箱、走进触发区时运行。写剧情有两条路，任选一条：

| | 路线 A：剧情脚本 | 路线 B：事件图文件 |
| --- | --- | --- |
| 怎么写 | 在编辑器里一键生成，再改台词 | 用文本编辑器（或 AI）改 `events/*.event.json` |
| 要不要会编程 | 只需要照着模板改文字；复杂逻辑需要一点 TypeScript | 不用编程，按格式填 JSON |
| 适合 | 大多数情况，**新手推荐** | 喜欢「填表」、或让 AI 批量生成剧情 |

### 6.1 路线 A：一键给 NPC 生成剧情脚本

1. 打开 **3D 场景编辑器**，在场景里点选一个 NPC。
2. 右侧属性面板找到 **「Interaction Scripts (交互事件)」**，点 **「一键新建并绑定脚本」**。
3. 编辑器会自动跳到脚本页，打开一个新文件，例如 `scripts/events/npc_xxx.ts`，内容类似：

```ts
import type { StoryContext } from 'jyx3';

export async function run(ctx: StoryContext): Promise<void> {
  await ctx.talk(0, '少侠安好，此处乃青云村口，有何需要效劳的？', 'talkname0', 1);
}
```

4. 只改**引号里的文字**，就能换台词。点 **「试玩」** 和这个 NPC 交互就能看到。

想多做一点，就在 `run` 里一行一行往下加（每行前面的 `await` 表示「等这一步结束再往下走」）：

```ts
export async function run(ctx: StoryContext): Promise<void> {
  await ctx.showMessage('老丈抚须一笑。');
  const yes = await ctx.showYesOrNoSelectPanel('是否与老丈切磋武艺？');
  if (yes) {
    await ctx.showMessage('老丈：好！看招！');
  } else {
    await ctx.showMessage('老丈：也罢，日后再来。');
  }
  const pick = await ctx.showSelectPanel(0, '你想打听什么？', ['附近的路', '江湖传闻', '没事了']);
  if (pick === 0) await ctx.showMessage('往东走便是竹林。'); // 选项从 0 开始数
}
```

常用剧情指令（在脚本里输入 `ctx.` 会弹出全部指令和说明）：

| 指令 | 作用 |
| --- | --- |
| `await ctx.showMessage('文字')` | 弹出一段提示文字 |
| `await ctx.talk(角色编号, '台词')` | 以某个角色的身份说话（显示头像和名字） |
| `await ctx.showYesOrNoSelectPanel('问题')` | 是 / 否选择，返回 `true` / `false` |
| `await ctx.showSelectPanel(0, '问题', ['选项1', '选项2'])` | 多选一，返回选中的序号（从 0 开始） |
| `ctx.setFlagInt('名字', 1)` / `ctx.getFlagInt('名字')` | 记住 / 读取一个数字，存档会保存（做「只触发一次」很方便） |
| `await ctx.callApi('名字')` | 调用你在入口脚本注册的自定义功能（见第 8 章） |
| `await ctx.darkScene()` / `await ctx.lightScene()` | 黑屏 / 亮屏转场 |
| `await ctx.wait(1)` | 等待 1 秒 |

> **关于「角色编号」**：`talk`、`addItem`、`join`、`tryBattle` 等指令沿用原版《金庸群侠传》的数字编号。如果你的角色、道具 ID 是纯数字（例如克隆自内置 MOD），直接填数字即可。如果 ID 是英文（例如 `npc_elder_guide`），给东西、入队、开战建议用路线 B 的事件图，或在入口脚本里用 `sdk.state.addItem('jinchuang_pill', 2)` 这类支持英文 ID 的写法（见 8.3）。

### 6.2 路线 B：事件图文件（不用编程）

事件图是一种「方块连线」式的剧情：每一步是一个节点，节点之间用 ID 相连。起手模板里自带一个，文件是工程里的 `events/ev_welcome.event.json`，剧情结构是：

```text
[开始] → [老丈说话] → [是否切磋？]
                        ├─ 是 → [开始战斗] ─┬─ 赢 → [送 2 瓶金创药] → [提示获得道具]
                        │                    └─ 输 → [老丈：日后再来讨教]
                        └─ 否 → [送 2 瓶金创药] → [提示获得道具]
```

对应的 JSON 片段（每个节点写明 `type` 类型、`data` 内容和下一步去哪）：

```json
{
  "id": "ev_welcome",
  "name": "山谷奇遇·开场指点",
  "nodes": [
    { "id": "n_start", "type": "start", "position": { "x": 60, "y": 140 }, "data": {}, "next": "n_talk_1", "outputs": {} },
    { "id": "n_talk_1", "type": "talk", "position": { "x": 290, "y": 140 },
      "data": { "speakerId": "npc_elder_guide", "text": "少侠初临此谷……" }, "next": "n_ask", "outputs": {} },
    { "id": "n_ask", "type": "askYesNo", "position": { "x": 530, "y": 140 },
      "data": { "prompt": "是否与青云老丈切磋武艺？" }, "outputs": { "yes": "n_battle", "no": "n_gift" } },
    { "id": "n_battle", "type": "startBattle", "position": { "x": 780, "y": 80 },
      "data": { "battleId": "battle_demo" }, "outputs": { "win": "n_gift", "lose": "n_talk_lose" } }
  ]
}
```

怎么改：

1. 点 **「打开目录」** 找到工程文件夹，用记事本 / VS Code 打开 `events/` 里的文件，或复制一份改名做新剧情（文件名和里面的 `id` 保持一致）。
2. 改完保存，回编辑器点 **「重载」**。
3. 在 NPC 的 **「交互触发脚本 (eventId)」** 下拉框里，带 **[事件]** 标记的就是事件图，选中即可。

事件图的好处是**全部使用英文 ID**（`speakerId`、`itemId`、`battleId` 直接填角色库、道具库里的 ID），不用关心数字编号。全部 21 种节点见[附录 13.3](#133-事件图节点字段速查)。

> 网页版如果工程存在「浏览器本地数据库」里，没有文件夹可改，请用路线 A，或先换成授权本地文件夹的工程。

### 6.3 把剧情绑到 NPC、宝箱、触发区

剧情写好后**不会自己运行**，要绑定到场景里的东西上：

- **NPC**：属性面板 **「交互触发脚本 (eventId)」**——和 NPC 对话时运行；还有「使用物品触发事件」——对 NPC 使用道具时运行。
- **宝箱 / 触发区**：属性面板里同样有事件选择框。

绑定值的写法见[附录 13.4](#134-事件绑定写法)。

### 6.4 「只发生一次」怎么做？

用**标记**记住「做过没有」：

- 剧情脚本：开头 `if (ctx.getFlagInt('met_elder') > 0) { ...已见过...; return; }`，结尾 `ctx.setFlagInt('met_elder', 1)`。
- 事件图：开头放 **checkFlag** 节点检查 `met_elder`，结尾放 **setFlag** 节点设置它。

标记会跟着存档保存。

---

## 7. 用自己的图片、模型和音乐

### 7.1 导入

- 在 **资产中心** 模块里点导入，或菜单 **文件 → 导入外部 3D 模型 (.glb/.fbx/.obj)...**。
- 也可以直接把文件复制进工程的 `assets/` 文件夹，然后点 **「重载」**。

| 放在哪个文件夹 | 支持格式 | 用在哪里 |
| --- | --- | --- |
| `assets/models/` | `.glb` `.gltf` `.fbx` `.obj` | 场景、装饰物、NPC、角色外形、武功特效模型 |
| `assets/portraits/` | `.png` `.jpg` `.webp` `.svg` | 角色头像 |
| `assets/icons/` | 同上 | 道具图标 |
| `assets/audio/` | `.mp3` `.wav` `.ogg` | 场景 / 战斗音乐、剧情音效 |
| `assets/vfx/` | 图片 | 武功特效贴图 |
| `assets/ui/` | 图片 | 标题画面背景、Logo |

在各个面板里填路径时，写 **`assets/` 开头的相对路径**，例如 `assets/portraits/hero.png`。

### 7.2 不想自己找素材？直接用内置的

游戏自带完整的原版素材，**不用复制、直接引用**：

- 头像：数字 `0`~`122`；道具图标：数字 `0`~`199`；背景音乐：数字 `0`~`23`。
- 147 个 3D 场景、300 多个场景零件、98 个武功特效，都能在 **资产中心** 和菜单 **资产 → 打开 MOD 资产总览中心** 里浏览、预览、挑选。

### 7.3 关于模型的小建议

- 优先用 **`.glb`**（一个文件包含全部贴图）。`.gltf` 会带着 `.bin` 和贴图等附属文件，要放在同一个文件夹里。
- 单个模型尽量小于 20 MB，否则手机和网页版加载会很慢。

### 7.4 借用内置动作、给内置模型换贴图（`data/model-profiles.json`）

自己的角色模型如果骨骼和某个内置角色相同，可以直接借用内置的全套动作（站立、走路、各门武功的出招）；也可以只给内置模型换一张贴图，做出「精英弟子」之类的换色版。写在工程的 `data/model-profiles.json`，键是角色 `gltfUrl` 里写的模型路径：

```json
{
  "assets/models/Sulan.glb": { "motionRig": "Heyunduo" },
  "/assets/jyx2-3d/models/ShaolinDizi.glb#elite": {
    "materialTextures": { "lambert10": "assets/textures/shaolin_elite.png" }
  }
}
```

- `motionRig`：借用哪个内置角色的动作（填内置模型文件名，不带 `.glb`）。骨骼名要一致。
- `materialTextures`：按材质名换贴图，`"*"` 表示所有材质。
- `sceneSkins`：同一个角色在场景 GLB 里的蒙皮网格名（如 `["黄蓉_Skin"]`）。剧情切换这个角色的动作（打坐、倒地等）而场景里的骨骼不在动作库时，由这个模型代替它播放，需要同时写 `motionRig`。
- 路径后面加 `#名字` 可以让同一个模型有多套配置，角色的 `gltfUrl` 也写同样带 `#名字` 的路径。

武功配置里还可以写 `motion`：`{ "idle": 177, "attack": 178, "move": 179, "hurt": 180 }`，直接指定这门武功用动作库里的哪几个动作（-1 或不写表示用默认）。

---

### 7.5 自带粒子特效（`assets/vfx/vfx-catalog.json`）

内置特效不够用时，可以把自己的粒子预制体放进 `assets/vfx/vfx-catalog.json`。格式和内置的 `/assets/jyx2-3d/vfx/vfx-catalog.json` 一样，是 `{ "prefabs": [...] }`。贴图和网格写 MOD 内路径（如 `assets/vfx/textures/snow.png`）。MOD 启用时，这些 `id` 和内置特效一样可以用在技能的 `castVfx` / `blockVfx` 里；如果和内置的 `id` 重名，以 MOD 的为准。

战场天气这类一直循环的特效，在脚本里打开：

```ts
sdk.hook('battle.onInit', (ctx) => {
  sdk.battle.setAmbientVfx(['my_weather_snow']); // 传 [] 或 null 关闭
  return ctx.state;
});
```

特效以棋盘中心为原点循环播放，直到战斗结束或者下一次调用。

探索场景（大地图和小场景）的天气用 `sdk.game.setSceneWeather`。它叠加在每个场景自己的大气设置上，换场景后依然生效，直到下一次调用或传 `null` 清除：

```ts
sdk.game.setSceneWeather({
  particleMode: 'rain',   // none / motes / blossom / snow / firefly / embers / dust / rain / hail
  particleDensity: 1,     // 0–2
  windStrength: 1.5,      // 0–3
  fogDensity: 0.006,      // 0–0.05，0 为无雾
  exposure: 0.9,          // 0.5–2
  saturation: 0.82,       // 0–1.8
  tint: '#dfe6ee',        // 调色
});
sdk.on('game.onLoad', () => sdk.game.setSceneWeather(myWeather())); // 不随存档保存，读档后重新设置
```

- 室内区域由引擎自动遮挡，不会下雨下雪；战斗场景不受影响，战斗天气仍用 `sdk.battle.setAmbientVfx`。
- 只对设置它的 MOD 生效；`sdk.game.getSceneWeather()` 读回当前值。
- 场景定义的 `atmosphere.particleMode` 也可以直接写 `rain` / `hail`。

### 7.6 自带兵器（`data/weapon-catalog.json`）

战斗中手持的兵器可以用自己的模型。写在工程的 `data/weapon-catalog.json`，也可以放在 `assets/weapons/weapon-catalog.json`（两处都有时，`data/` 里的为准）。格式和内置的 `/assets/jyx2-3d/weapons/weapon-catalog.json` 一样，每一部分都可省略，只在本 MOD 启用时叠加在内置兵器表上：

```json
{
  "weapons": {
    "chengying_weapon": { "url": "assets/weapons/chengying_weapon.glb" }
  },
  "byCharacterId": {
    "chengying": {
      "1": {
        "weaponId": "chengying_weapon",
        "bindBone": "mixamorig:RightHand",
        "position": [-0.0128, 0.126, 0.028],
        "quaternion": [-0.543, -0.0992, -0.0698, 0.8309],
        "scale": 154.58
      }
    }
  }
}
```

- `weapons`：兵器 id → 模型。`url` 可以是 `.glb` / `.gltf` / `.fbx`，写 MOD 内路径。GLB 保留自带材质；写了 `textureUrl` 或 `colorHex` 时改用这张贴图或颜色。id 和内置兵器重名时，换成 MOD 的模型。
- 挂点表按优先级查：`byCharacterId`（角色 id）→ `byRoleName`（角色名）→ `byModel`（模型路径或文件名）。第二层的键是兵器类别：`"1"` 剑、`"2"` 刀、`"3"` 枪棍等。
- 挂点里的 `weaponId` 可以是自己的兵器，也可以是内置兵器（如 `ChanZhan`）。`bindBone` 是挂在哪根骨骼下，不写就自动找右手。`position` / `quaternion` / `scale` 是相对这根骨骼的局部变换（glTF 坐标），`scale` 可写一个数或 `[x, y, z]`。

### 7.7 改引擎界面用词（`uiTerms`）

想把引擎界面里的属性名、菜单字眼统一换掉（比如把「武力」显示成「攻击」、「奇门」显示成「指法」），在 `mod.manifest.json` 里写 `uiTerms`。键是引擎的简体中文原词，按语言分组；没写的语言保持引擎原来的译文：

```json
"uiTerms": {
  "zh-CN": { "武力": "攻击", "攻击力": "攻击", "奇门": "指法", "特殊兵器": "指法", "特殊": "指法" },
  "zh-TW": { "武力": "攻擊", "奇门": "指法" },
  "en": { "武力": "Attack", "奇门": "Finger Arts" }
}
```

只在本 MOD 启用时生效，切换或退出 MOD 后恢复。引擎同一个属性在不同界面可能用了不同的词（如攻击在掷骰界面叫「武力」、在属性面板叫「攻击」、在物品需求里叫「攻击力」），要全部改到就把这几个词都写上。MOD 自己的剧情、物品等文字不走这里，照常用 `locales/` 和 `sdk.i18n.t`。V1.x 用 `CS.GameConst.ProItemDic` 改属性名的写法，`convert-v1-workshop` 会自动转成 `uiTerms["zh-CN"]`。

剧情里只有编号、没有角色数据的说话人（`jyx2Meta.storyIdNameFixes`），默认用同编号的内置头像；MOD 自带头像时在 `jyx2Meta.storyIdHeadFixes` 里写 `"6001": "assets/head/6001.png"`。

## 8. 进阶：TypeScript 脚本

> 不写代码也能做完整 MOD。只有想**改游戏规则**（伤害公式、升级曲线、AI）、**做自定义界面**或**写复杂剧情**时才需要脚本。

脚本写在 **脚本** 模块里（内置 VS Code 同款编辑器，有自动补全和实时报错），保存在工程的 `scripts/` 文件夹。

### 8.1 文件分工

| 文件 | 写什么 |
| --- | --- |
| `scripts/index.ts` | **入口**：注册规则钩子、自定义 API、自定义界面。 |
| `scripts/events/*.ts` | 剧情脚本：被 NPC / 宝箱 / 触发区调用的函数。 |
| `scripts/rules/*.ts` | 改游戏规则的代码。 |
| `scripts/ui/*.ts` | 自定义界面面板。 |
| `scripts/apis/*.ts` | 可以被界面按钮、剧情、控制台调用的自定义功能。 |
| `scripts/shared/*.ts` | 公用的工具函数和数据，用 `import` 引用。 |

### 8.2 例子 1：所有武功伤害提高 10%

```ts
// scripts/index.ts
import { defineMod } from 'jyx3';

export default defineMod((sdk) => {
  sdk.hook('battle.calcSkillDamage', (ctx, next) => {
    const res = next(ctx); // 先算出原本的伤害
    const dmg = typeof res === 'number' ? res : res.damage;
    return { damage: Math.round(dmg * 1.1), popupText: '会心一击' };
  });
});
```

返回值里还可以写 `popupColor: '#FFC21A'` 和 `popupScale: 1.3`，单独改这次飘字的颜色和大小（0.5–2.5 倍），适合暴击。

`next(ctx)` 表示「先按游戏原本的规则算」，你在它的结果上修改。不调用 `next` 就是完全替换原规则。

### 8.3 例子 2：用脚本写一段剧情

```ts
// scripts/events/elder.ts
import type { StoryContext } from 'jyx3';

export async function talkToElder(ctx: StoryContext) {
  if (ctx.getFlagInt('elder_gift') > 0) {
    await ctx.showMessage('老丈笑道：盘缠省着点花。');
    return;
  }
  const yes = await ctx.showYesOrNoSelectPanel('老丈要赠你一些盘缠，收下吗？');
  if (yes) {
    await ctx.callApi('giveStarterGift'); // 调用下面注册的自定义 API
    ctx.setFlagInt('elder_gift', 1);
  }
}
```

```ts
// scripts/index.ts 里再注册一个自定义 API
sdk.api.register('giveStarterGift', () => {
  sdk.state.setSilver(sdk.state.getSilver() + 100);
  sdk.state.addItem('jinchuang_pill', 2);
});
```

然后在 3D 场景编辑器里把 NPC 的 **「交互触发脚本 (eventId)」** 设成：`events/elder#talkToElder`（格式是 `events/文件名#函数名`）。

### 8.4 常用功能一览

| 写法 | 作用 |
| --- | --- |
| `sdk.hook('钩子名', (ctx, next) => ...)` | 修改一条游戏规则（全部钩子见附录 13.1）。 |
| `sdk.on('game.onNewGame', (ctx) => ...)` | 在某个时刻执行代码（新游戏、读档等）。 |
| `sdk.api.register('名字', 函数)` | 注册自定义功能，剧情里用 `ctx.callApi('名字')` 调用。 |
| `sdk.state.*` | 银两、队伍、背包、标记、存档、传送、弹提示。 |
| `sdk.battle.*` | 战斗中读取和修改单位、Buff。 |
| `sdk.data.*` | 读取角色、道具、场景等配置，以及自定义数据表。 |
| `sdk.ui.openPanel('面板ID')` | 打开用 `defineCustomPanel` 做的自定义界面（支持卡片抽取、列表、按钮等）。 |
| `sdk.audio.playClip('assets/audio/x.mp3')` | 播放你自己的音效。 |
| `sdk.console.register('命令', 函数)` | 注册调试控制台命令。控制台也能直接运行原版剧情指令，如 `AddItem(10,1)`、`Join 36`。 |

剧情脚本里的 `ctx`（`StoryContext`）提供原版剧情的全部指令：对话、选择、战斗、加物品、入队、加属性、开商店、黑屏、等待……在编辑器里输入 `ctx.` 就能看到完整列表和说明。

### 8.5 改完脚本怎么生效

菜单 **资产 → 重新校验并热重载 TS 脚本**，或直接点 **「试玩」**。语法错误会在编辑器里标红，并显示在诊断面板中。

### 8.6 内核开发：引擎级权限（非沙箱模式）

> 高级内容，大部分 MOD 用不到。**能用钩子（8.4、附录 13.1）解决的，就不要申请这个权限**：玩家每次都要单独授权，引擎升级时你的代码也可能要跟着改。

#### 8.6.1 原理

**两个权限等级。** 普通 MOD 的脚本只能用钩子和 `sdk.*` 这些官方接口。在工程里声明 `engine` 权限并获得玩家授权后，脚本会多出一个 `sdk.engine`，可以直接替换引擎内部的核心函数、读写游戏状态、操作 3D 渲染器。

**函数覆写是怎么做到的。** 引擎把一批核心函数（战斗、成长、剧情、存档）各包了一层「可覆写」的外壳。每次调用时，外壳先看有没有 MOD 注册了覆写：

- 有：调用你的函数，并把原来的实现作为 `next` 传给你。你可以完全替换，也可以先调 `next(...args)` 再修改结果。
- 没有：直接走原来的实现。这层外壳每次调用只多花约 6.5 纳秒，对性能没有影响。

**出错了也不会卡死游戏。**

- 你的覆写抛出异常时，引擎会记一条日志，然后自动改用 `next` 的结果。
- 同一个覆写连续失败 20 次，会被自动移除，并给出提示。
- 热重载脚本或退出 MOD 时，你注册的覆写、状态订阅、每帧回调都会被自动撤销，不会残留。

**「非沙箱」意味着什么。** 引擎级脚本直接运行在游戏页面里，能读写全部游戏内存状态，也能访问网络。但它仍然**不能**：

- 调用原生命令随意读写电脑上的文件。PC 版访问默认工程目录以外的文件夹，都要经过系统原生的确认框，脚本无法伪造或代点。
- 读写其他 MOD 的存档。

**谁需要授权。**

| MOD 来源 | 网页版、PC、Android | iOS |
| --- | --- | --- |
| 内置 MOD、你自己新建的本地工程 | 自动授权 | 自动授权 |
| 从在线 MOD 克隆来的本地工程 | 弹窗确认 | 不授权 |
| 在线、导入文件、Steam 创意工坊 | 玩家先在 **游戏设置 → MOD 安全 → 在线引擎级 MOD** 里选「允许申请」，再弹窗确认 | 不授权 |

脚本内容一改，就需要重新授权。不授权时，MOD 会以普通权限运行，`sdk.engine` 是 `undefined`。

#### 8.6.2 开启

在侠启Studio 里打开 **工程设置 → MOD 权限**，勾选 **「申请引擎级权限」**。编辑器会自动填好引擎接口版本 `engineApi: "^1"`（当前引擎接口版本是 1.0.0），对应 `mod.manifest.json` 里的：

```json
{
  "meta": {
    "permissions": ["engine"],
    "engineApi": "^1"
  }
}
```

没声明权限却在脚本里用了 `sdk.engine`，诊断面板会直接报错。

#### 8.6.3 `sdk.engine` 能做什么

| 写法 | 作用 |
| --- | --- |
| `engine.override('名字', (args, next) => ...)` | 替换一个核心函数（白名单见 8.6.4），返回一个撤销函数。 |
| `engine.listOverridable()` | 列出所有可以覆写的名字。 |
| `engine.modules.battle` / `rpg` / `events` / `schema` / `i18n` | 引擎内置模块，**只读**。可以在自己的代码里复用内置算法，例如默认寻路。 |
| `engine.stores.game` | 游戏状态：`getState()`、`setState()`、`subscribe()`。编辑器的状态不开放。 |
| `engine.renderer` | 3D 渲染器：`current()`（不在游戏中时为 `null`）、`three`（引擎自己的 three.js）、`onFrame(回调)`。 |
| `engine.host` | 真正的 `window`、`document`、`fetch` 等浏览器对象。 |
| `engine.fs` | 本 MOD 专属的文件存储：`readText`、`writeText`、`list`、`remove`。每个 MOD 最多 20 MB，所有平台都能用。 |

#### 8.6.4 可覆写的函数（白名单）

| 分组 | 名字 |
| --- | --- |
| 战斗 | `battle.createBattleState`、`battle.buildTurnOrder`、`battle.advanceTurn`、`battle.getReachableCells`、`battle.findPath`、`battle.getAffectedCells`、`battle.estimateSkillDamage`、`battle.executeSkill`、`battle.evaluateBattleStatus`、`battle.computeBestAIAction`、`battle.applyBattleVictoryRewards` |
| 成长 | `rpg.expNeededForLevel`、`rpg.limitRoleAttrs`、`rpg.getEffectiveStats`、`rpg.applyExpAndLevelUp`、`rpg.canUseItem`、`rpg.useItemOnRole`、`rpg.restParty` |
| 剧情 | `events.executeNode`、`events.parseTriggerRef` |
| 存档 | `save.transformForWrite`、`save.transformOnLoad` |

名字写错了，诊断面板会报错，并提示相近的正确名字。白名单以外的函数不能覆写。确实需要的话，可以到 GitHub 提 issue 申请加入白名单，或者下载 jyx3 源码自己改。

#### 8.6.5 样例

**样例 1：首领专属 AI。** 只改一个角色的行为，其他单位照常走默认 AI。

```ts
// scripts/index.ts
import { defineMod } from 'jyx3';

export default defineMod((sdk) => {
  const engine = sdk.engine;
  if (!engine) {
    sdk.warn('未获得引擎权限，首领使用默认 AI');
    return; // 没授权时自动降级，MOD 照样能玩
  }

  // 原函数的参数：(战斗状态, 当前单位 ID, MOD 数据, 钩子)
  engine.override('battle.computeBestAIAction', (args, next) => {
    const [state, unitId] = args;
    const unit = state.units.find((u: any) => u.unitId === unitId);
    if (unit?.role.characterId !== 'boss_xuedao') return next(...args);

    // 血量不到三成时原地调息，否则照常进攻
    if (unit.role.hp < unit.role.maxHp * 0.3) {
      return { rest: true, actionKind: 'rest' };
    }
    return next(...args);
  });
});
```

样例 2、3 只写出核心部分，它们和样例 1 一样放在 `defineMod((sdk) => { ... })` 里，`engine` 就是 `sdk.engine`。

**样例 2：20 级以后升级所需经验翻倍。**

```ts
engine.override('rpg.expNeededForLevel', (args, next) => {
  const [level] = args;
  const base = next(...args); // 先按原规则算
  return level >= 20 ? base * 2 : base;
});
```

**样例 3：监听游戏状态，把统计数据存进 MOD 专属存储。**

```ts
let spent = 0;
engine.stores.game.subscribe((state: any, prev: any) => {
  const now = state.runtime?.silver ?? 0;
  const before = prev.runtime?.silver ?? 0;
  if (now < before) spent += before - now;
});

// 注册成自定义 API，剧情里 ctx.callApi('saveSpent') 即可调用
sdk.api.register('saveSpent', async () => {
  await engine.fs.writeText('stats.json', JSON.stringify({ spent }));
});
```

`subscribe` 返回取消函数；不手动取消也没关系，MOD 卸载时会自动清理。

#### 8.6.6 调试与兼容

- 在脚本里打印 `engine.listOverridable()`，可以确认当前引擎开放了哪些函数。
- 覆写的参数类型是 `any`。不确定参数结构时，先 `sdk.log(JSON.stringify(args[1]))` 打出来看看。
- 用 `sdk.engine?.` 或像样例 1 那样先判断 `if (!engine)`，没授权时 MOD 也能正常运行。
- 引擎内部接口**不保证跨版本兼容**。`engineApi: "^1"` 表示「兼容 1.x 版引擎接口」。引擎接口升到 2.0 时，玩家会看到「可能不兼容」的提示，默认只能以普通权限运行，你需要按更新说明修改代码。

---

### 8.7 联机样例《江湖棋局》

打开首页的「江湖棋局·联机自走棋」，点「进入游戏」→「联机大厅」。一人建房，其余玩家加入并准备。网页和 Steam 分别组局，Steam 玩家各用自己的账号。所有人从同一组随机侠客中四选一，侠客和武功均从 1 级开始。首战后每轮在同一批货品中自行招募侠客、购买神兵和秘籍。重复招募能升星，保留银两能获得利息，升级商店能增加上阵人数。每轮备战 55 秒，点击「锁定出战」后等待其他玩家。服务器按战棋规则计算交锋，客户端播放动作。掉线后回到大厅点「重回棋局」。

要研究代码，先在首页打开详情，点「克隆到本地修改」。建议按以下顺序阅读。

| 工程内文件 | 可以学到的内容 |
| --- | --- |
| `scripts/index.ts`、`scripts/ui/autoChessUi.ts` | 注册标题按钮，处理房间和对局的界面操作 |
| `scripts/shared/multiplayerSession.ts` | 发现房间、维护席位、重连并丢弃旧请求的回包 |
| `scripts/shared/market.ts` | 与服务端共享升星、属性、利息和商店等级的计算规则 |
| `scripts/ui/marketPanel.ts` | 用通用选牌和分页列表呈现首发、商店、装备目标和阵容 |
| `scripts/shared/authoritativeBattle.ts`、`scripts/events/round.ts` | 读取战报，用现有 3D 战棋场景播放战斗 |

复制联机模块时，要在自己的 MOD 清单中声明服务器地址和用途，并提供实现对应协议的服务端。抽取货品、核算银两、验证购买目标和保存队伍都由服务端负责。官方亚服只运行官方样例的赛制。桌面端通过受信任的原生接口验票，脚本不需要读取或保存 Steam 票据。

## 9. 检查错误：诊断面板

顶部的 **Schema 通过 / N 处错误** 是实时校验结果。点它进入 **工程设置 → 诊断**：

- 每条问题都写了**位置**（例如 `scenes.0.npcs.2.characterId`）和**原因**。
- 点 **「前往 xxx」** 直接跳到出错的模块。
- **有错误的 MOD 导出后别人导入不了**，一定要先改到「校验通过」。黄色的「警告」不影响运行，但最好也看一看。

### 常见错误对照表

| 报错大意 | 原因 | 怎么改 |
| --- | --- | --- |
| 引用的角色 / 道具 / 武学不存在 | 删除或改了 ID，别处还在用旧 ID | 按位置找到引用处，换成存在的 ID |
| 开局场景 / 主角不存在 | `startSceneId` / `protagonistId` 指向了被删除的东西 | 工程设置 → 开局设置 里重新选 |
| 事件节点指向不存在的节点 | 事件图里 `next` / `outputs` 写了不存在的节点 ID | 打开该事件图文件，改成正确的节点 ID |
| 事件 ID 不存在 | NPC / 宝箱 / 触发区绑定的事件或脚本被删了 | 重新选择事件，或填 `-1` 表示不触发 |
| `coverType` 无效 | 攻击范围写成了小写 | 只能是 `POINT` `LINE` `CROSS` `RECT` `RHOMBUS` |
| 至少需要 1 个角色 / 武学 / 场景 | 列表被删空了 | 至少保留一个 |
| 脚本语法错误 | TypeScript 写错了 | 在脚本模块里看红色波浪线 |

---

## 10. 导出与分享：做好的 MOD 怎么给别人玩

### 10.1 先弄清楚「导出的 json」是什么

**`.jyx3mod.json` 是 MOD 的「安装包」，不是可以双击运行的程序。** 它要被**导入到《群侠传，启动！》游戏里**才能玩，就像存档文件要在游戏里读取一样。

导出时，编辑器会：

1. 把场景、角色、剧情、脚本等**所有数据**写进这个文件；
2. 把你在 `assets/` 里用到的**图片、模型、音乐一起打包进去**（「内嵌资源」），对方拿到一个文件就够了；
3. 导出的是编辑器里的**当前内容**，包括还没保存的修改。

> 旧版本编辑器导出的文件**不带**自定义资源，发给别人后头像、模型、音乐会丢失。如果你以前这样分享过，请用新版本重新导出一次。

### 10.2 怎么导出

任选一个入口，都会打开同一个 **「导出与分享」** 窗口：

- 菜单 **文件 → 导出与分享 (.jyx3mod.json)...**
- **工程设置** 左下角 **「导出与分享」**
- **工程设置 → 诊断 → 工作区绑定与导出 →「导出与分享」**

窗口里会先帮你检查：校验有没有通过、用到了几个自定义资源、总共多大。没问题就点 **「导出分享文件」**，浏览器会下载一个 `你的MOD-v版本号.jyx3mod.json`。

### 10.3 对方怎么玩（把这段发给你的玩家）

> **收到 `.jyx3mod.json` 后的游玩方法：**
>
> **方法 A（推荐）：** 打开《群侠传，启动！》→ 首页 **「数据源设置」** →「添加数据源」→ 选 **「导入 MOD / 文件」** → 选择收到的 `.jyx3mod.json`。导入后它会出现在首页的本地工程里，点 **「进入游戏」** 即可。
>
> **方法 B：** 在游戏的 **标题画面** 点 **「导入作品」**，选择这个文件，会直接激活这个 MOD，点「开始游戏」即可。

不需要解压、不需要放到特定文件夹，也不要试图双击它。

### 10.4 对方想在你的基础上继续改

对方打开侠启Studio → **工程 → 打开 / 管理工程** →「导入 .jyx3mod.json 为本地工程」，会生成一个完整的工程文件夹（内嵌的资源会自动放回 `assets/`）。

### 10.5 其他分享方式

| 方式 | 适合 | 怎么做 |
| --- | --- | --- |
| **发 `.jyx3mod.json` 文件** | 发给朋友、群里分享、论坛附件 | 本章 10.2 |
| **Steam 创意工坊** | 想让所有 Steam 玩家订阅 | PC 本地版里 **文件 → 发布 / 更新到 Steam 创意工坊...**，玩家订阅后会自动下载，首页直接能玩 |
| **在线数据源（catalog.json）** | 有自己的网站，想持续更新多个 MOD | 见 10.6 |
| **整个工程文件夹打成 zip** | 合作开发、交给别人维护 | 点「打开目录」，压缩整个文件夹。对方解压后用「打开本地工程文件夹...」打开（选解压出来的外层文件夹也可以，会自动找到里面的工程） |

### 10.6 在线数据源（给有服务器的作者）

把 MOD 放到网上，玩家在 **数据源设置 → 添加数据源** 里填你的网址就能看到并游玩，更新后玩家自动拿到新版。

1. 用命令行把工程打包成单文件（见第 11 章「命令行工具」）：`pnpm run mod:project pack local-mods/my-mod dist/my-mod.jyx3mod.json`
2. 把 `my-mod.jyx3mod.json` 和工程的 `assets/` 文件夹一起上传到网站同一目录。
3. 写一个 `catalog.json`：

```json
{
  "sourceName": "我的武侠 MOD 站",
  "mods": [
    {
      "id": "my-first-mod",
      "name": "我的第一个 MOD",
      "version": "1.0.0",
      "author": "你的名字",
      "description": "一句话介绍",
      "packageUrl": "https://example.com/mods/my-mod.jyx3mod.json",
      "assetBaseUrl": "https://example.com/mods/",
      "coverUrl": "https://example.com/mods/assets/ui/cover.png"
    }
  ]
}
```

4. 玩家添加 `https://example.com/mods/catalog.json` 作为数据源即可。

在线数据源请上传**不内嵌资源**的版本（上面的命令默认就是），资源文件按 `assetBaseUrl` 在线读取，玩家可以选择「流式加载」或「全量下载」。

### 10.7 发布前检查清单

- [ ] 顶部显示「Schema 通过」
- [ ] **工程设置** 里填好名称、作者、版本号、简介、封面
- [ ] 从头到尾试玩过一遍，所有 NPC、宝箱、传送点都能正常触发
- [ ] 每次更新都**提高版本号**（工程设置里有一键 +1 按钮），玩家才知道有新版
- [ ] 用到的图片、音乐你有权使用

---

## 11. 让 AI 帮你写 MOD

磁盘工程的文件夹里有一份自动生成的 **`AGENTS.md`**，里面写清了这个 MOD 的结构、所有字段、所有 ID 和规则。用 Claude Code、Cursor、Copilot 等 AI 工具打开工程文件夹，它会先读这份说明再动手。

> **如果你是要把 V1.x（Unity/xLua）老 MOD 移植到 2.0**：请直接查看 [0.3 强烈推荐：用 AI 辅助整包移植（含提示词模板）](#03-强烈推荐用-ai-辅助整包移植含提示词模板)，那里有整包移植、`hotfix.lua` 迁移和排错三套可直接复制的提示词。

推荐流程：

1. 在编辑器里 **保存**，点 **「打开目录」** 找到工程文件夹。
2. 让 AI 在这个文件夹里改文件（可直接套用下面的日常创作提示词）。
3. 回到编辑器点 **「重载」**。编辑器会重新读取并校验，有错误会显示在顶部。
4. 点 **「试玩」** 验证。

#### 日常创作提示词示例

- **新增场景与支线剧情**：
  ```text
  请先阅读当前工程的 AGENTS.md 和 ai/ai-context.json。
  帮我新增一个叫 bamboo_forest 的竹林场景（theme 用 bamboo），放置 3 名山贼和 1 个上锁宝箱，
  并编写一段剧情事件：玩家触发后与山贼头目对话 → 询问是否迎战 → 战胜后获得一本秘籍并标记只触发一次。
  改完请自查所有 ID 引用、JSON 语法和事件绑定是否合法。
  ```
- **新增战斗规则与自定义面板**：
  ```text
  请先阅读 AGENTS.md 和 .jyx3/jyx3.d.ts。
  帮我在 scripts/rules/ 下新增一条战斗规则：当角色气血低于 30% 时伤害提高 25% 并飘字提示；
  再在 scripts/ui/customPanels.ts 中注册一个宣言式多页签面板，显示当前队伍状态和快捷休整按钮，
  在 HUD 快捷栏加上入口。确保遵循 strict TypeScript 规范且不报错。
  ```

> 别同时在编辑器里和外部改同一个工程：先在编辑器保存，外部改完再重载，避免互相覆盖。

### 命令行工具（可选，给开发者）

如果你下载了游戏源码，在 `jyx3/` 目录下可以用：

```bash
pnpm run mod:project init local-mods/my-mod "我的武侠MOD"     # 新建工程文件夹
pnpm run mod:project unpack my.jyx3mod.json local-mods/my-mod  # 单文件 → 工程文件夹（会还原内嵌资源）
pnpm run mod:project pack local-mods/my-mod out.jyx3mod.json   # 工程文件夹 → 单文件
pnpm run mod:project pack local-mods/my-mod out.jyx3mod.json --bundle-assets  # 同上，并内嵌 assets/ 资源
pnpm run mod:project validate local-mods/my-mod               # 校验
pnpm run validate:mod local-mods/my-mod                        # 同上
```

完整的数据格式定义见源码 `jyx3/schemas/mod.schema.json`（可以在 VS Code 里给 json 文件提供补全）。

---

## 12. 常见问题

**Q：导出的 json 双击打不开 / 不知道怎么运行？**
它不是程序，要在游戏里导入。见 [10.3](#103-对方怎么玩把这段发给你的玩家)。

**Q：朋友导入后头像、模型、音乐都没了。**
你用的是旧版本导出的文件，或者资源文件在导出时找不到（导出窗口会列出「找不到的资源」）。用新版本重新导出；导出前确认 `assets/` 里文件都在。

**Q：导入时提示「MOD 校验失败」。**
导出前 MOD 就有错误。回到编辑器，看顶部错误数，按第 9 章改完再导出。

**Q：文件太大，发不出去。**
内嵌资源会让文件变大（导出窗口会显示大小）。压缩一下音乐（用 `.mp3` 或 `.ogg`）、图片（用 `.webp`）、模型（减面、压缩贴图）；或改用 Steam 创意工坊 / 在线数据源发布。

**Q：我在外面改了文件，编辑器里没变化。**
点顶部 **「重载」**。

**Q：浏览器版的工程突然不见了。**
如果存的是「浏览器本地数据库」，清理浏览器数据会删掉它。请经常导出 `.jyx3mod.json` 备份，或改用 PC 版 / 授权本地文件夹。

**Q：能把官方内置 MOD 改一改吗？**
可以。在首页打开它的详情，点 **「克隆到本地修改」**，会复制出一份可编辑的工程，原版不受影响。

**Q：NPC 点不到 / 走不过去。**
检查 NPC 的「交互半径」，以及可行走区域有没有把 NPC 周围刷成可走。

**Q：剧情只想触发一次。**
用标记，见 [6.4](#64-只发生一次怎么做)。

**Q：试玩时报错，怎么看详细信息？**
打开编辑器下方的 **Console（日志）** 面板，或菜单 **资产 → 执行 Schema 校验并输出到日志**。

---

## 13. 附录：速查表

### 13.1 脚本钩子（`sdk.hook` 可用的名字）

| 分类 | 钩子 |
| --- | --- |
| 角色成长 `rpg.*` | `getLevelUpExp` `getMaxLevel` `getMaxTili` `canLevelUp` `onLevelUp` `limitAttrs` `getEffectiveStats` `canUseItem` `onUseItem` `onUnequipItem` `onLearnMagic` `onCraftItem` `onRollProtagonist` `getMovePoints` `getActionRange` `onRestParty` |
| 战斗 `battle.*` | `onInit` `sortTurnOrder` `onTurnStart` `onTurnEnd` `onBuffTick` `getBuffStats` `getUsableSkills` `getExtraAttack` `getSkillCoverCells` `beforeSkillCast` `calcSkillDamage` `calcSupportEffect` `afterSkillHit` `onCastMp` `canDoubleAttack` `onRest` `onUnitDeath` `onVictoryRewards` `checkStatus` `onBattleEnd` `decideAI` `aiCustomAction` |
| 剧情指令 `bridge.*` | `talk` `addItem` `addAttr` `addEthics` `addRepute` `join` `leave` `dead` `showEndScene` `tryBattle` `openScene` `modifyEvent` |
| 游戏流程 `game.*` | `onNewGame` `onSave` `onLoad` `formatSaveSummary` `onBeforeTeleport` `onAfterTeleport` |
| 界面 `ui.*` | `getRolePanelExtra` `getBattleHudExtra` `getBattleInspectExtra` `getMainHudExtra` `getShopConfig` `getItemDescription` `getItemNameColor` `getVersionBanner` `getLoadingScreen` `renderCustomPanel` |
| 控制台 | `console.onCommand` |

每个钩子的参数和返回值，在脚本编辑器里把鼠标停在钩子名上就能看到。

- `rpg.getMaxTili`：角色自己的体力上限（默认 `rules.attrCaps.tili`）。所有界面上的「体力 x / 上限」、吃药和休息回体力的上限都按它算。
- `battle.checkStatus`：每次行动、换回合后重新判定胜负。返回 `'defeat'` 等可以提前结束（例如超过 N 回合判负），返回 `'ongoing'` 让战斗继续。
- `battle.onBattleEnd`：任何结局（胜、败、撤退）结算之后、结果面板出现之前调用，可以改队伍、背包、银两和结果面板的文字（失败也给部分经验、还原战斗内临时属性等）。
- `battle.calcSkillDamage`：除了 `damage`、`dodged`、`reflectDamage`、`lifestealHp`，还可以返回：
  - `hurt` / `poison`：这一击给目标加的内伤、中毒（不写就用引擎公式）。
  - `targetMpDelta` / `casterMpDelta` / `casterMaxMpDelta`：吸内力、北冥一类改内力和内力上限的效果。
  - `redirect: [{ unitId, damage, popupText? }]`：把伤害打到别的单位身上（援护、挡刀、移花接木）。引擎负责扣血、飘字和阵亡。
  - `endUnitTurn: [unitId]`：这些单位跳过下一个回合（挡刀的人失去行动）。
- `battle.onCastMp`：出招前调用。除了 `needMp`，还可以返回 `tiliCost`（这招消耗的体力）和 `effectiveLevel`（这招实际按几级算范围和伤害，引擎默认在内力不足时降级）。
- `battle.calcSupportEffect`：医疗、解毒、用毒（战斗内外都调用）。`ctx.base` 是引擎算出的 `{ hp, hurt, poison, mp, tili }` 变化量，返回其中任意几项就替换它，另外可以给 `popupText` 和 `logs`。
- `battle.getSkillCoverCells`：AI 选招时，除直线（`LINE`）武功外，同一瞄准格只调用一次，结果供所有落点共用，所以不要让非直线武功的范围依赖 `casterPos`；真正出招时会重新计算。
- `battle.decideAI`：`actionKind` 除了 `skill` `heal` `depoison` `use_poison` `rest`，还可以是：
  - `item` 加 `itemId`：用物品。我方单位从队伍背包里扣，敌方不扣。
  - `wait`：等待，排到本轮最后。
  - `custom` 加 `customId`：交给 `battle.aiCustomAction` 执行。召唤、换位、逃跑之类的动作在这里用 `sdk.battle.*` 改战场。默认执行完结束回合；返回 `endTurn: false` 会让 AI 再决策一次（每回合最多 8 次）。

改战场上的单位用 `sdk.battle.updateUnit(unitId, { role, tags, items })`：`role` 改属性和武功，`tags` 合并（值为 `null` 删除），`items` 替换它随身带的物品。敌人随身物品可以在战斗的 `enemies[].items` 或动态开战的敌人配置里给（`[{ itemId, count }]`），它的 AI 用 `actionKind: 'item'` 时从自己身上扣。

AI 脚本常用的战场查询放在 `sdk.battle.query`，只读，返回的都是副本：

| 方法 | 作用 |
| --- | --- |
| `getState()` / `getGrid()` | 当前战斗的完整快照、棋盘大小 |
| `getUnitAt(cell)` / `isCellBlocked(cell)` | 格子上的单位、格子能不能站 |
| `getMovePoints(unitId)` / `getReachableCells(unitId)` | 移动力、能走到的格子 |
| `findPath(unitId, to, from?)` | 路径（含起点终点），走不到时是 `null` |
| `getCastableCells(unitId, skillId, from?)` | 站在当前格（或 `from`）时能瞄准的格子 |
| `getAffectedCells(unitId, skillId, targetPos, from?)` | 瞄准 `targetPos` 会打中的格子 |
| `estimateDamage(casterId, skillId, targetUnitId, from?)` | 预估伤害（会调用 `calcSkillDamage`，`isEstimate` 为 `true`） |
| `getActionTargetCells(unitId, mode, itemId?)` / `getActionRange(unitId, mode)` | 医疗、解毒、用毒、物品的可选格子和距离 |
| `estimateSupport(unitId, mode, targetUnitId, from?)` / `estimateItem(unitId, itemId, targetUnitId, from?)` | 医疗/解毒/用毒、用药/暗器会让目标 `hp` `hurt` `poison` `mp` 变化多少、施展者花多少 `tili`；做不到时是 `null`。钩子里 `ctx.isEstimate` 为 `true` |

```ts
sdk.hook('battle.decideAI', (ctx, next) => {
  const q = sdk.battle.query;
  const me = ctx.unit;
  if (me.team === 'player' && me.role.hp < me.role.maxHp / 4 && sdk.state.getItemCount('3') > 0) {
    return { actionKind: 'item', itemId: '3', rest: false };
  }
  if (q.getReachableCells(me.unitId).length === 0) return { actionKind: 'wait', rest: false };
  return next(ctx);
});
```

#### 界面钩子的扩展字段

几个界面钩子返回的对象里还可以写这些字段（文字都支持 `<color=#7c5>彩色</color>`）：

| 钩子 | 字段 | 作用 |
| --- | --- | --- |
| `ui.getMainHudExtra` | `lines` | 左上角多行文字，每行可以是字符串或 `{ text, color?, hint?, actionApi? }`（有 `actionApi` 时可以点） |
| | `partyCards` | 屏幕下方的队伍头像条：`[{ characterId, name?, nameColor?, lines?, actionApi? }]`，默认点击打开侠客界面 |
| | `leaderNameColor` | 左上角主角名字的颜色 |
| | `refreshMs` | 每隔多少毫秒重新调用一次钩子（最小 250），用来显示时钟、计时 |
| | `quickButtons` | 右侧快捷按钮 `[{ id, label, actionApi }]`；若有 `sdk.ui.registerHotkey` 的大地图（`world`）快捷键调用同一个 `actionApi`，按钮上会显示它的按键（含玩家改过的键） |
| `ui.getRolePanelExtra` | `title` / `nameColor` | 名字后面的称号、名字颜色 |
| | `tags` | 属性下方的小标签（如羁绊）：`[{ label, color?, hint?, actionApi?, id? }]`，有 `actionApi` 时点击传入 `[characterId, id]` |
| | `attrs` / `attrsTitle` / `attrColumns` | 换掉内置属性表，按给出的顺序排：`[{ label, value?, suffix?, color?, hint?, wide? }]`。`suffix` 是值后面的小字（如装备加成 `+ 120`），`wide` 占整行，`{ label: '', wide: true }` 是空行；`attrColumns` 是列数（1–8） |
| | `skillViews` | 武功列表可切换的一列：`[{ id, label, cells: { [skillId]: 文字 } }]`，排在等级后面；多于一个时列表旁出现切换按钮 |
| | `tabs` | 武功旁的分页 `[{ id, title, lines, disabled?, reason? }]`；`disabled` 时灰掉不能点，`reason` 是鼠标提示 |
| | `actions` | 按钮 `[{ id, label, actionApi, disabled?, hint? }]`，点击传入 `[characterId]` |
| `ui.getBattleInspectExtra` | 同 `attrs` / `attrsTitle` / `attrColumns`（默认 2 列）/ `skillViews` / `tabs` / `maxSkillCount` / `skillNotes` | 战斗中点单位打开的查看详情面板显示属性表和武功；有分页时出现「切换信息」按钮轮换（跳过 `disabled` 的页）。返回 `null` 保持简版面板 |
| | `showSkills` / `lines` / `actions` | `showSkills: false` 不显示武功页；`lines` 血条下方几行文字；`actions` 按钮点击传入 `[unitId]` |
| `ui.getBattleHudExtra` | `title` | 战斗界面左上角的标题（如战场名） |
| | `unitNameColors` | 按 `unitId` 给单位名字上色 |
| | `unitLines` | 按 `unitId` 在当前行动者、查看详情面板的血条下方加几行说明 |

`sdk.battle.inspectUnit(unitId)` 从脚本打开查看详情面板（如「查看敌人」「状态」按钮），`inspectUnit(null)` 关闭；不在战斗中或单位不存在时返回 `false`。

```ts
sdk.hook('ui.getBattleInspectExtra', (ctx) => ({
  attrs: [
    { label: '攻击', value: ctx.unit.role.attack, suffix: '+ 120' },
    { label: '防御', value: ctx.unit.role.defence },
  ],
  skillViews: [{ id: 'power', label: '威力', cells: { '1': '面 1400' } }],
  tabs: [{ id: 'passive', title: '被动', lines: ['<color=#FFDB00>太极拳</color>', '受到攻击时反震'] }],
}));
```

```ts
sdk.hook('ui.getMainHudExtra', (ctx, next) => {
  const base = next(ctx) ?? {};
  return {
    ...base,
    lines: [...(base.lines ?? []), `<color=orange>群侠</color> 复原 ${sdk.state.getFlagInt('Pair')}%`],
    partyCards: ctx.runtime.party.map((r) => ({ characterId: r.characterId, lines: [`生命 ${r.hp}/${r.maxHp}`] })),
    refreshMs: 1000,
  };
});
```

#### 出战选择：`battle.getPartySelectConfig`

战斗没有写 `teamMates` 时，引擎会弹出出战选择界面，主角默认必选。钩子返回的对象可以改规则：

| 字段 | 作用 |
| --- | --- |
| `title` / `preselect` / `locked` / `hideSelectAll` / `cancelLabel` + `cancelApi` | 标题、默认勾选、不能出战的成员（带原因）、隐藏全选、换掉取消按钮 |
| `leaderOptional` | 主角不再必选，玩家自由挑选 |
| `minSelected` | 至少选几人才能「确认出战」（默认 1） |
| `keepSelectionOrder` | 我方单位按勾选顺序排列（`battle.onPartySelected` 的 `selected` 也是这个顺序），卡片上显示序号 |
| `reorderParty` | 确认后把队伍重排：出战者按勾选顺序排在前面，其余成员保持原顺序（V1 `ReSortTeam`），跟存档一起保存 |

```ts
sdk.hook('battle.getPartySelectConfig', (ctx, next) => ({
  ...next(ctx), leaderOptional: true, minSelected: 1, keepSelectionOrder: true, reorderParty: true,
}));
```

脚本里也能直接重排：`sdk.state.setPartyOrder(['3', '0'])`（列出的在前，其余照旧，没有人加入或离开）。主角不在第一位时，大地图人物模型、左上角主角信息和剧情里的主角名字仍跟随 `protagonistId`。

#### 联网：`sdk.net.request`

脚本里没有 `fetch`。需要联网时先在 `mod.manifest.json` 声明允许访问的地址前缀（最多 16 个，只能是 `http://` / `https://`）：

```json
"network": { "allow": ["https://example.com/api/"], "reason": "上传队伍、获取排行榜" }
```

然后用 `sdk.net.request({ url, method?, query?, body?, headers?, timeoutMs? })`。只能访问声明过的前缀；结果是 `{ ok, status, text, error? }`，失败时不抛异常，`status` 为 `0`，`error` 是 `not-allowed`（地址没声明）、`timeout`、`network`（断网或服务器不允许跨域）或 `bad-request`。请求不带 Cookie，只转发 `content-type` 和 `accept` 两个请求头；`body` 传对象时按 JSON 发送。网页版要求服务器返回 CORS 头（`Access-Control-Allow-Origin`）。

### 13.2 引擎上限（`rules`）

默认上限：武功 10 级、队伍 6 人、上阵 6 人、等级 30（没有 `rpg.getMaxLevel` 钩子时）、属性 100（生命 / 内力 999）。MOD 可以在 `mod.manifest.json` 里改：

```json
"rules": {
  "maxSkillLevel": 15, "maxTeamSize": 12, "maxBattlePartySize": 8, "defaultMaxLevel": 99,
  "attrCaps": { "maxHp": 9999, "attack": 999, "tili": 200 },
  "battleSpeedSteps": [1, 2, 3, 5]
}
```

`battleSpeedSteps` 是战斗界面速度按钮（V 键）轮换的档位，每档 0.5–8 倍（默认 1 / 2 / 3）。脚本里 `sdk.battle.setSpeed(5)` 直接设定速度，`sdk.battle.setSpeedSteps([...])` 临时换档位（`null` 恢复成 `rules` 里的设置）。

战斗经验和升级成长（都可被 `battle.onVictoryRewards` / `rpg.onLevelUp` 钩子整体替换）：

- 战斗经验只发给上过场的队员；阵亡的只拿自己战斗中挣到的部分。`"battleExpSplit": true` 时，战斗的 `rewardExp` 由存活的出战者平分（原版金庸群侠传），默认每人拿全额。
- `"levelUpFormula"`：`"default"`（默认，生命 +成长值+等级/2、内力按资质、攻防轻各 +2）或 `"jyx2"`（原版公式：生命 (成长值+0~2)×3，内力和攻防轻按资质随机）。两种都会回满生命、内力、体力，清除内伤和中毒，医疗、用毒、解毒、拳掌、御剑、耍刀、暗器满 20 的再随机 +0~2。

要随难度、周目变化时，在脚本里调用 `sdk.state.setRules({ ... })`（只影响当前存档，跟存档一起保存；传 `null` 清除）。`sdk.state.getRules()` 读当前生效的值。

#### 存档位：`saveSlots`

默认有 3 个手动存档位；`sdk.game.autoSave()` 写到单独的「自动档」，读档时有了才显示在最后。想改布局，在 `mod.manifest.json` 写：

```json
"saveSlots": { "manual": 5, "autosave": "separate" }
```

- `manual`：手动存档位数量（1–10，默认 3）。
- `autosave: "separate"`（默认）：自动存档单独一格，读档界面固定列在最后。上例就是「5 个存档 + 第 6 个自动档」。
- `autosave: "shared"`：自动存档直接写进「存档一」，不再有单独的自动档。`{ "manual": 1, "autosave": "shared" }` 就是肉鸽常用的「只有一个存档，手动和自动共用」。

`game.canSave` 钩子收到的自动存档仍是 `slotId: 'autosave'`、`isAuto: true`。改布局前留下的旧存档仍会列在读档界面里，玩家可以读取或删除。

### 13.3 事件图节点字段速查

| 节点 `type` | 需要填写 | 出口 |
| --- | --- | --- |
| `start` | — | `next` |
| `talk` | `speakerId` 角色 ID、`text` | `next` |
| `showMessage` | `message` | `next` |
| `askYesNo` | `prompt` | `yes` / `no` |
| `choice` | `prompt`，每个选项 `label` | 每个选项的 `nextNodeId` |
| `startBattle` | `battleId` | `win` / `lose` / `retreat` |
| `addItem` | `itemId`、`count` | `next` |
| `removeItem` | `itemId`、`count` | `yes`（扣除成功）/ `no`（不够） |
| `checkItem` | `itemId`、`count` | `yes` / `no` |
| `joinTeam` / `leaveTeam` | `characterId` | `next` |
| `checkTeam` | `characterId` | `yes` / `no` |
| `modifyStat` | `target`（`protagonist` 或角色 ID）、`stat`、`delta` | `next` |
| `setFlag` | `key`、`value` | `next` |
| `checkFlag` | `key`、`equals`（可选） | `yes` / `no` |
| `rest` | — | `next` |
| `openShop` | `shopId` | `next` |
| `teleport` | `sceneId`、`x` `y` `z` | `next` |
| `setEntityVisible` | `entityId`、`visible` | `next` |
| `playAudio` | `kind`（`bgm` / `sfx`）、`id` | `next` |
| `endGame` | `title`、`summary`、`endingKind`（`good` / `neutral` / `bad`） | 结束 |

一个事件图最多执行 500 步，防止死循环。

### 13.4 事件绑定写法

| 写法 | 含义 |
| --- | --- |
| `ev_welcome` | 运行 ID 为 `ev_welcome` 的事件图 |
| `events/elder#talkToElder` | 运行 `scripts/events/elder.ts` 里的 `talkToElder` 函数 |
| `-1` | 不触发任何事件 |

### 13.5 术语中英对照

| 中文 | 文件里的字段 |
| --- | --- |
| 品德 / 声望 | `pinde` / `shengwang` |
| 拳掌 / 御剑 / 耍刀 / 奇门 / 暗器 | `quanzhang` / `yujian` / `shuadao` / `qimen` / `anqi` |
| 轻功 / 医疗 / 用毒 / 解毒 / 抗毒 | `qinggong` / `heal` / `usePoison` / `dePoison` / `antiPoison` |
| 武学常识 / 左右互搏 | `wuxuechangshi` / `zuoyouhubo` |
| 资质 | `iq` |
