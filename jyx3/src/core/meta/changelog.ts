/**
 * Release notes shown from the store home footer (「更新日志」).
 *
 * Every release (Steam upload or Pages deployment that bumps the app version) adds an entry at the
 * top, whose `version` equals `package.json`'s. Notes cover the platform itself (engine, store
 * home, STUDIO editor, SDK, PC/Steam client) and the standard built-in MODs shipped with it
 * (`sample`, `roguelike`); never third-party or Workshop MODs.
 *
 * Each item is a zh-CN i18n key: add the same key to every catalog in
 * `src/core/i18n/locales/<locale>/changelog.ts`. `changelog.test.ts` enforces both rules.
 */
export interface ChangelogEntry {
  version: string;
  /** Release date, `YYYY-MM-DD`. */
  date: string;
  items: string[];
}

export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    version: '2.0.3',
    date: '2026-12-20',
    items: ['修复客栈商人对话无法打开、队友在队判定不准导致部分剧情无法触发的问题'],
  },
  {
    version: '2.0.2',
    date: '2026-12-20',
    items: ['首页底部新增「更新日志」，可查看每个版本的更新内容'],
  },
  {
    version: '2.0.1',
    date: '2026-12-20',
    items: [
      'MOD 设置页支持开关与选项类设置项，可在 STUDIO 中用表单定义，脚本可读取',
      '游戏内新增运行时日志与命令控制台，战棋镜头可选固定视角',
      '修复从作品详情读取存档后地形、模型与图标丢失的问题',
      '修复部分导入工程的 3D 模型贴图丢失（显示为白模）的问题',
      'STUDIO 事件触发字段改为可搜索输入，并提示引用目标是否存在',
      'MOD 扩展：新增主界面、角色面板与战斗界面的附加信息挂钩，以及受白名单限制的联网请求接口',
      '修复部分场景入口碰撞判定问题，补充经典武侠规则与存档背包的兼容性',
    ],
  },
  {
    version: '2.0.0',
    date: '2026-12-19',
    items: [
      '《群侠传，启动！》V2.0 首个 Steam 版本：带编辑器的武侠 RPG 内容平台',
      '内置标准 MOD：渡城残魂传（剧情样例）与无限肉鸽武侠 DEMO',
      '侠启STUDIO 所见即所得编辑器：场景、战场、事件脚本与数据编辑，一键实时试玩',
      'PC 版接入 Steam 创意工坊：独立工坊页面、订阅管理，可从编辑器直接发布与更新 MOD',
      '内置 MOD 开发者手册与 AI 助手，支持 V1.x 工坊 MOD 迁移',
      '支持简体中文、繁體中文、English、日本語、한국어 五种语言',
    ],
  },
];
