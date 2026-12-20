import type { TranslationCatalog } from '../../types';

/** Store home footer release notes (`src/core/meta/changelog.ts`). */
const messages: TranslationCatalog = {
  "更新日志": "Changelog",
  "最新": "Latest",
  "版本 {version}": "Version {version}",
  "首页底部新增「更新日志」，可查看每个版本的更新内容": "Added a Changelog to the home page footer listing what changed in each version",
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
