import type { TranslationCatalog } from '../../types';

/** Store home footer release notes (`src/core/meta/changelog.ts`). */
const messages: TranslationCatalog = {
  "更新日志": "Changelog",
  "最新": "Latest",
  "版本 {version}": "Version {version}",
  "新增战斗 buff 系统：MOD 可定义 buff 的叠加、持续回合与效果，战斗中显示图标、层数和剩余回合": "Added a battle buff system: MODs can define how buffs stack, how many turns they last and what they do; battles show their icons, stacks and turns left",
  "MOD 可让战斗使用固定视角，并可按角色设定体力上限": "MODs can give a battle a fixed camera and set a stamina cap per character",
  "修复战斗外给自己医疗或解毒无效、角色离队后装备仍归其所有的问题": "Fixed healing or detoxifying yourself outside battle having no effect, and items staying assigned to characters who left the party",
  "修复安卓上用手柄选择对话选项时画面抖动；游戏中误触返回手势不再退出游戏": "Fixed the screen shaking on Android when choosing dialogue options with a gamepad; an accidental back gesture no longer leaves the game",
  "修复从压缩包或创意工坊安装的 MOD 中换贴图的模型显示全黑的问题": "Fixed re-textured models rendering black in MODs installed from a zip or the Workshop",
  "修复战斗中医疗、解毒、用毒的动作与吃药相同的问题，改为播放各自的原版动作与特效": "Healing, detoxifying and poisoning in battle no longer look like drinking a potion; each plays its own original motion and effect",
  "修复剧情一次修改大量场景事件时报错中断并反复触发的问题，并大幅缩短此类剧情的黑屏等待": "Fixed story events that change many scene events at once stopping with an error and replaying, and greatly shortened the dark-screen wait in such events",
  "首页底部新增「更新日志」，可查看每个版本的更新内容": "Added a Changelog to the home page footer listing what changed in each version",
  "侠客面板与战斗查看敌人支持 MOD 自定义属性表、武功视图切换和分页": "The character panel and the battle enemy view now support MOD-defined attribute tables, switchable martial-art views and pages",
  "MOD 可设置存档位数量与自动存档方式，存档列表显示存档时间": "MODs can set the number of save slots and how autosave works; save lists show the save time",
  "战斗速度最高 8 倍并可由 MOD 自定义档位；出战选择支持主角非必选、最少人数和按勾选顺序排队": "Battle speed now goes up to 8x with MOD-defined steps; party selection supports an optional leader, a minimum count and ordering by selection",
  "优化战斗流畅度：头顶标签不再每帧刷新整个画面，AI 计算更快": "Smoother battles: overhead labels no longer redraw the whole screen every frame, and the AI thinks faster",
  "探索场景新增雨、冰雹天气效果，MOD 可在运行时设置天气，并可覆盖界面用词": "Exploration scenes gain rain and hail weather; MODs can set the weather at runtime and override UI wording",
  "修复同场景传送后人物不移动、离开小场景后回到错误入口位置的问题": "Fixed the player not moving after a same-scene teleport, and returning to the wrong entrance after leaving a small scene",
  "修复客栈商人对话无法打开、队友在队判定不准导致部分剧情无法触发的问题": "Fixed inn merchants whose dialogue would not open, and party-member checks that kept some story events from triggering",
  "MOD 设置页支持开关与选项类设置项，可在 STUDIO 中用表单定义，脚本可读取": "MOD settings pages support toggle and choice settings, defined with a form in STUDIO and readable from scripts",
  "游戏内新增运行时日志与命令控制台，战棋镜头可选固定视角": "Added an in-game runtime log and command console; the Tactical Battle camera can now use a fixed view",
  "修复从作品详情读取存档后地形、模型与图标丢失的问题": "Fixed terrain, models and icons disappearing after loading a save from the MOD details panel",
  "修复部分导入工程的 3D 模型贴图丢失（显示为白模）的问题": "Fixed missing 3D model textures (white models) in some imported projects",
  "STUDIO 事件触发字段改为可搜索输入，并提示引用目标是否存在": "The STUDIO event trigger field is now a searchable input that shows whether the referenced target exists",
  "MOD 扩展：新增主界面、角色面板与战斗界面的附加信息挂钩，以及受白名单限制的联网请求接口": "MOD extensions: new hooks for extra info on the main HUD, character panel and battle HUD, plus an allow-listed network request API",
  "修复部分场景入口碰撞判定问题，补充经典武侠规则与存档背包的兼容性": "Fixed collision on some scene entrances and improved compatibility of the classic Wuxia rules and save inventories",
  "《群侠传，启动！》V2.0 首个 Steam 版本：带编辑器的武侠 RPG 内容平台": "Wuxia GO! V2.0, the first Steam release: a Wuxia RPG content platform with a built-in editor",
  "内置标准 MOD：渡城残魂传（剧情样例）与无限肉鸽武侠 DEMO": "Built-in standard MODs: Echoes of Ducheng (story sample) and Endless Wuxia Roguelike DEMO",
  "侠启STUDIO 所见即所得编辑器：场景、战场、事件脚本与数据编辑，一键实时试玩": "XiaStart STUDIO WYSIWYG editor: scenes, battlefields, event scripts and data editing, with one-click live play testing",
  "PC 版接入 Steam 创意工坊：独立工坊页面、订阅管理，可从编辑器直接发布与更新 MOD": "PC version integrates the Steam Workshop: a dedicated Workshop page, subscription management, and publishing or updating MODs straight from the editor",
  "内置 MOD 开发者手册与 AI 助手，支持 V1.x 工坊 MOD 迁移": "Built-in MOD Developer Handbook and AI Assistant, with support for migrating V1.x Workshop MODs",
  "支持简体中文、繁體中文、English、日本語、한국어 五种语言": "Available in five languages: Simplified Chinese, Traditional Chinese, English, Japanese and Korean",
};

export default messages;
