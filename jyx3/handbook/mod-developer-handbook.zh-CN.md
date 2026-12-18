# 《群侠传，启动！》MOD 开发者手册

> 适合谁看：第一次做 MOD 的新手，也适合想查资料的老手。
> 不需要会编程。前 6 章只靠鼠标就能做出一个能玩、能分享的 MOD；第 8 章起才涉及写代码。
>
> 本手册随游戏一起发布：
> - 在 **侠启Studio**（MOD 编辑器）里，点菜单 **帮助 → MOD 开发者手册** 随时打开；
> - PC 本地版的游戏目录里有一份 `MOD开发者手册.md`，可以用任意文本编辑器或浏览器打开。

---

## 目录

1. [先搞懂几个词](#1-先搞懂几个词)
2. [五分钟做出第一个 MOD](#2-五分钟做出第一个-mod)
3. [认识侠启Studio 界面](#3-认识侠启studio-界面)
4. [你的工程存在哪里](#4-你的工程存在哪里)
5. [做内容：场景、角色、武学、道具、战斗、商店](#5-做内容场景角色武学道具战斗商店)
6. [写剧情：让 NPC 说话、给东西、打一架](#6-写剧情让-npc-说话给东西打一架)
7. [用自己的图片、模型和音乐](#7-用自己的图片模型和音乐)
8. [进阶：TypeScript 脚本](#8-进阶typescript-脚本)
9. [检查错误：诊断面板](#9-检查错误诊断面板)
10. [导出与分享：做好的 MOD 怎么给别人玩](#10-导出与分享做好的-mod-怎么给别人玩)
11. [让 AI 帮你写 MOD](#11-让-ai-帮你写-mod)
12. [常见问题](#12-常见问题)
13. [附录：速查表](#13-附录速查表)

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

事件图的好处是**全部使用英文 ID**（`speakerId`、`itemId`、`battleId` 直接填角色库、道具库里的 ID），不用关心数字编号。全部 21 种节点见[附录 13.2](#132-事件图节点字段速查)。

> 网页版如果工程存在「浏览器本地数据库」里，没有文件夹可改，请用路线 A，或先换成授权本地文件夹的工程。

### 6.3 把剧情绑到 NPC、宝箱、触发区

剧情写好后**不会自己运行**，要绑定到场景里的东西上：

- **NPC**：属性面板 **「交互触发脚本 (eventId)」**——和 NPC 对话时运行；还有「使用物品触发事件」——对 NPC 使用道具时运行。
- **宝箱 / 触发区**：属性面板里同样有事件选择框。

绑定值的写法见[附录 13.3](#133-事件绑定写法)。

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

---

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
| `sdk.console.register('命令', 函数)` | 注册调试控制台命令。 |

剧情脚本里的 `ctx`（`StoryContext`）提供原版剧情的全部指令：对话、选择、战斗、加物品、入队、加属性、开商店、黑屏、等待……在编辑器里输入 `ctx.` 就能看到完整列表和说明。

### 8.5 改完脚本怎么生效

菜单 **资产 → 重新校验并热重载 TS 脚本**，或直接点 **「试玩」**。语法错误会在编辑器里标红，并显示在诊断面板中。

### 8.6 引擎级权限（高级，一般用不到）

在 MOD 信息里声明 `permissions: ["engine"]` 后，脚本能直接替换引擎内部函数、访问 3D 渲染器和网络。玩家第一次运行这种 MOD 时**会弹窗要求授权**，iOS 版不会给外部 MOD 授权。普通 MOD 请用上面的钩子，不要申请这个权限。

---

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
| **整个工程文件夹打成 zip** | 合作开发、交给别人维护 | 点「打开目录」，压缩整个文件夹。对方解压后用「打开本地工程文件夹...」打开 |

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

推荐流程：

1. 在编辑器里 **保存**，点 **「打开目录」** 找到工程文件夹。
2. 让 AI 在这个文件夹里改文件，例如：「新增一个叫 `bamboo_forest` 的竹林场景，放三个山贼，打赢后获得一本秘籍」。
3. 回到编辑器点 **「重载」**。编辑器会重新读取并校验，有错误会显示在顶部。
4. 点 **「试玩」** 验证。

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
| 角色成长 `rpg.*` | `getLevelUpExp` `getMaxLevel` `canLevelUp` `onLevelUp` `limitAttrs` `getEffectiveStats` `canUseItem` `onUseItem` `onUnequipItem` `onLearnMagic` `onCraftItem` `onRollProtagonist` `getMovePoints` `getActionRange` `onRestParty` |
| 战斗 `battle.*` | `onInit` `sortTurnOrder` `onTurnStart` `onTurnEnd` `getUsableSkills` `getExtraAttack` `getSkillCoverCells` `beforeSkillCast` `calcSkillDamage` `afterSkillHit` `onCastMp` `canDoubleAttack` `onRest` `onUnitDeath` `onVictoryRewards` `decideAI` |
| 剧情指令 `bridge.*` | `talk` `addItem` `addAttr` `addEthics` `addRepute` `join` `leave` `dead` `showEndScene` `tryBattle` `openScene` `modifyEvent` |
| 游戏流程 `game.*` | `onNewGame` `onSave` `onLoad` `formatSaveSummary` `onBeforeTeleport` `onAfterTeleport` |
| 界面 `ui.*` | `getRolePanelExtra` `getBattleHudExtra` `getMainHudExtra` `getShopConfig` `getItemDescription` `getItemNameColor` `getVersionBanner` `getLoadingScreen` `renderCustomPanel` |
| 控制台 | `console.onCommand` |

每个钩子的参数和返回值，在脚本编辑器里把鼠标停在钩子名上就能看到。

### 13.2 事件图节点字段速查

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

### 13.3 事件绑定写法

| 写法 | 含义 |
| --- | --- |
| `ev_welcome` | 运行 ID 为 `ev_welcome` 的事件图 |
| `events/elder#talkToElder` | 运行 `scripts/events/elder.ts` 里的 `talkToElder` 函数 |
| `-1` | 不触发任何事件 |

### 13.4 术语中英对照

| 中文 | 文件里的字段 |
| --- | --- |
| 品德 / 声望 | `pinde` / `shengwang` |
| 拳掌 / 御剑 / 耍刀 / 奇门 / 暗器 | `quanzhang` / `yujian` / `shuadao` / `qimen` / `anqi` |
| 轻功 / 医疗 / 用毒 / 解毒 / 抗毒 | `qinggong` / `heal` / `usePoison` / `dePoison` / `antiPoison` |
| 武学常识 / 左右互搏 | `wuxuechangshi` / `zuoyouhubo` |
| 资质 | `iq` |
