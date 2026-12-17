# `jyx2/` 封存归档说明与只读参考索引（Archived Unity Project）

> [!CAUTION]
> **`jyx2/` 已正式完结并封存为只读（ARCHIVED / READ-ONLY）**
> - **严禁**新建、编辑、重命名或删除 `jyx2/` 内的任何文件。
> - 本仓库的所有活跃开发、测试与打包工作空间均已迁移至 [`jyx3/`](../jyx3/README.md)。
> - `jyx2/` 仅保留以下两项只读用途：
>   1. **1:1 复刻行为对照**：供人类开发者与 AI Agent 查阅原版 C# 逻辑、战棋数值、Lua 剧情事件、UI 预制体与场景结构。
>   2. **离线资产提取源**：供 [`jyx3/scripts/`](../jyx3/docs/ASSET_PIPELINE.md) 下的离线转换管线读取，生成 `jyx3/public/` 下的 Web 资产。

---

## 1. AI 与开发者只读查阅索引（1:1 复刻对照地图）

当你在 `jyx3/` 中需要核对原版 `jyx2` 的行为、公式、动画、UI 或脚本约定，可按需只读查阅以下目录：

| 核对目标 | `jyx2/` 只读路径 | 说明 |
| :--- | :--- | :--- |
| **核心 C# 玩法逻辑** | `jyx2/Assets/Scripts/GameCore/` | 角色成长、道具、背包、全局运行时数据（`GameRuntimeData`） |
| **原版战棋战斗系统** | `jyx2/Assets/Scripts/GameBattle/` | 战斗流程、网格寻路、伤害/用毒/医疗公式、武器挂点（`BattleRole`）、贪心 AI |
| **地图与交互触发** | `jyx2/Assets/Scripts/GameMaps/` | 场景传送、宝箱/机关、事件触发器、大地图与船只逻辑 |
| **Lua 桥接接口定义** | `jyx2/Assets/Scripts/LuaCore/` | 原版 xLua 暴露的 `Jyx2LuaBridge` 全部 API 语义与边界行为 |
| **UGUI 界面逻辑与预制体** | `jyx2/Assets/Scripts/UI/` · `jyx2/Assets/Prefabs/Jyx2UI/` | 主菜单、随机属性、江湖 HUD、背包、侠客、商店、战斗面板布局与行为 |
| **存档结构** | `jyx2/Assets/Scripts/GameSave/` | 原版 EasySave3 存档字段对照 |
| **MOD 框架与加载** | `jyx2/Assets/Scripts/MOD/` | 原版 MOD 配置、热更与多 MOD 资源映射 |
| **金庸群侠传 3D 主线 MOD** | `jyx2/Assets/Mods/JYX2/` | 85 场景、320 角色、1,020+ 段 `ka*.lua`、配置表、立绘与音乐 |
| **样例 MOD：渡城残魂传** | `jyx2/Assets/Mods/SAMPLE/` | 3~4 小时原创主线剧情、249 段 Lua、独立立绘与音乐库 |
| **样例 MOD：无限肉鸽武侠** | `jyx2/Assets/Mods/xiastart_roguelike/` | 全自动肉鸽战斗与动态关卡 Lua 脚本（`TryBattleWithConfig`） |
| **3D 场景与角色/武器资源** | `jyx2/Assets/3DScene/` · `jyx2/Assets/3D/` · `jyx2/Assets/VFX/` | Unity 场景、角色骨骼/动作、武器 FBX、粒子/网格特效预制体 |
| **公共 Lua 库** | `jyx2/Assets/LuaScripts/` | 通用 Lua 辅助库（`scene_api` 等） |

> 离线资产提取脚本位置：`jyx3/scripts/export-jyx2-3d.ts`、`export-jyx2-vfx.ts`、`export-jyx2-weapons.ts`、`import-jyx2.ts`（详见 [`jyx3/docs/ASSET_PIPELINE.md`](../jyx3/docs/ASSET_PIPELINE.md)）。

---

## 2. 历史项目简介与完整原始 README

> 📜 **完整原始 `jyx2` README（含全部历史截图、发行渠道按钮、开发计划清单与中英双语介绍）已归档至 [`jyx2/README.md`](../jyx2/README.md)**。以下保留精简摘要以便快速查阅：

### 《群侠传，启动！》（Unity 2022.3 LTS 版 · 已正式完结）

《群侠传，启动！》（*Wuxia, Start!*）是一个开放源代码的武侠 RPG 游戏框架，旨在致敬经典 DOS 游戏《金庸群侠传》，并为爱好者提供二次创作、MOD 制作与交流平台。

#### 历史内置样例 MOD
1. **渡城残魂传**（`jyx2/Assets/Mods/SAMPLE`）：约 3–4 小时原创主线体验，扮演魂穿小乞丐的莫桥山庄掌门“莫穿林”，含多结局、多名可入队队友、十余种武学与上百种道具。
2. **无限肉鸽武侠**（`jyx2/Assets/Mods/xiastart_roguelike`）：纯自动战棋 Roguelike DEMO，支持局间构筑与直面人生自动存档。
3. **金庸群侠传 3D 重制版**（`jyx2/Assets/Mods/JYX2`）：完整复刻经典《金庸群侠传》DOS 版流程，支持正常通关。

#### 原 Unity 版本技术架构摘要
- **引擎**：Unity `2022.3.62f3c1`，默认内置渲染管线 + 卡通渲染风格，UI 采用 UGUI。
- **脚本与数据**：核心流程由 xLua 与 xNode 可视化图双模式驱动；逻辑配置采用 ScriptableObject + Odin Inspector。
- **动作、异步与资源**：动画基于 Animancer + AnimatorController；异步流程基于 UniTask；存档采用 EasySave3；资源打包采用 AssetBundle。
- **已完结里程碑**：全部重绘角色立绘、Remix 音乐、角色模型、武功动作、RPG/战斗场景、结局原画、武功特效、剧情脚本与 MOD 启动器均已完结（道具图标重绘、开场动画重制、联机对战 DEMO 已历史放弃）。

#### 第三方商业插件特别说明
原 `jyx2` 工程中曾引用以下 Unity Asset Store 商业插件（仅供学习参考，若需在 Unity 中自行使用请另行购买导入）：
- [Odin Inspector](https://assetstore.unity.com/packages/tools/utilities/odin-inspector-and-serializer-89041)
- [GPU Instancer](https://assetstore.unity.com/packages/tools/utilities/gpu-instancer-117566)
- [Rewired](https://assetstore.unity.com/packages/tools/utilities/rewired-21676)

#### 历史参考与相关项目
- **引用项目**：[xLua](https://github.com/Tencent/xLua)、[xNode](https://github.com/Siccity/xNode)、[UniTask](https://github.com/Cysharp/UniTask)、[EasySave3](https://docs.moodkie.com/product/easy-save-3/)
- **参考项目**：[kys-cpp](https://github.com/scarsty/kys-cpp)
- **相关项目**：[Steam 创意工坊上传工具](https://github.com/0kk470/modtool_qt/)、[发码机器人](https://github.com/jynew/send-key-bot/)
- **历史文档**：[飞书开发者手册](https://xiastart.feishu.cn/wiki/wikcn2iOszRsrux9WlxEye0OVMc) | [视频操作教程](https://github.com/jynew/jynew/wiki/%E9%87%91%E5%BA%B8%E7%BE%A4%E4%BE%A0%E4%BC%A03d%E9%87%8D%E5%88%B6%E7%89%88%E8%A7%86%E9%A2%91%E6%93%8D%E4%BD%9C%E6%95%99%E7%A8%8B) | [捐助项目](https://github.com/jynew/jynew/wiki/%E6%8D%90%E5%8A%A9%E9%A1%B9%E7%9B%AE)
- **历史玩家 Q 群**：0群 `346751656`（满） / 1群 `480072818`（满） / 2群 `704370277`（满） / 3群 `704697875`（满） / 4群 `389536186`（满）
