/**
 * Release notes shown from the store home footer (「更新日志」).
 *
 * Every release (Steam upload or Pages deployment that bumps the app version) adds an entry at the
 * top, whose `version` equals `package.json`'s. Notes cover the platform itself (engine, store
 * home, STUDIO editor, SDK, PC/Steam client) and the standard built-in MODs shipped with it
 * (`sample`, `roguelike`, `autochess`); never third-party or Workshop MODs.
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
    version: '2.0.12',
    date: '2026-12-22',
    items: [
      '游戏内控制台新增常用调试指令（加物品、银两、属性、升级、学武功、回满、直接胜利、无敌），输入 help 查看全部，战斗中也能打开',
      '场景中的 NPC 有了身体碰撞，主角不会再穿过人物',
      '战斗中选择武功、医疗、用毒或物品目标时，鼠标指到目标附近会自动选中该角色',
      'MOD 可自定义性别并限制物品的使用性别，背包页签也可由 MOD 改名',
    ],
  },
  {
    version: '2.0.11',
    date: '2026-12-22',
    items: [
      '《江湖棋局》在房间、备战和战斗中显示实时 Ping，遇到高延迟或服务器繁忙时提醒玩家',
    ],
  },
  {
    version: '2.0.10',
    date: '2026-12-22',
    items: [
      '《江湖棋局》加强联机请求校验和对局服务隔离，Steam 验票服务中断后可自动恢复',
    ],
  },
  {
    version: '2.0.9',
    date: '2026-12-22',
    items: [
      '新增内置 MOD《江湖棋局·联机自走棋》，支持 2–8 人对战，网页和 Steam 各有独立大厅',
      '开局从四名侠客中选一名，侠客和武学均从 1 级起步。每轮可招募同名侠客升星、购买神兵和秘籍，也可存银收息或升级商店',
      '亚服统一计算战斗和排名。掉线可重连，备战超时自动出战，房主离开后对局继续',
      'MOD 开发者可复用联机会话模块，接入 Steam 大厅和战斗回放',
      '首页新增捐赠致谢，按项目阶段展示支持者名单',
    ],
  },
  {
    version: '2.0.8',
    date: '2026-12-21',
    items: [
      '战斗经验只发给出战的队员；升级时回满体力、清除内伤和中毒，医疗、用毒和兵器技能随机成长',
      '修复范围武功（如九阳神功、狮子吼）爆音、不受音量控制和严重卡顿；战斗背景音乐中断后会自动恢复',
      '金庸群侠传复刻版：修复十八泥偶无法调和内力、霹雳秘籍练不出霹雳弹、离开衡山不触发与嵩山派的战斗',
      '修复侠客岛带石破天无法触发《太玄经》剧情；旧存档读档后自动修正',
      'MOD 可设定战斗经验分配方式和升级成长公式，物品可在修炼完成后改变内力性质',
    ],
  },
  {
    version: '2.0.7',
    date: '2026-12-21',
    items: [
      '新增战斗 buff 系统：MOD 可定义 buff 的叠加、持续回合与效果，战斗中显示图标、层数和剩余回合',
      'MOD 可让战斗使用固定视角，并可按角色设定体力上限',
      '修复战斗外给自己医疗或解毒无效、角色离队后装备仍归其所有的问题',
      '修复安卓上用手柄选择对话选项时画面抖动；游戏中误触返回手势不再退出游戏',
      '修复从压缩包或创意工坊安装的 MOD 中换贴图的模型显示全黑的问题',
    ],
  },
  {
    version: '2.0.6',
    date: '2026-12-21',
    items: ['修复战斗中医疗、解毒、用毒的动作与吃药相同的问题，改为播放各自的原版动作与特效'],
  },
  {
    version: '2.0.5',
    date: '2026-12-21',
    items: ['修复剧情一次修改大量场景事件时报错中断并反复触发的问题，并大幅缩短此类剧情的黑屏等待'],
  },
  {
    version: '2.0.4',
    date: '2026-12-20',
    items: [
      '侠客面板与战斗查看敌人支持 MOD 自定义属性表、武功视图切换和分页',
      'MOD 可设置存档位数量与自动存档方式，存档列表显示存档时间',
      '战斗速度最高 8 倍并可由 MOD 自定义档位；出战选择支持主角非必选、最少人数和按勾选顺序排队',
      '优化战斗流畅度：头顶标签不再每帧刷新整个画面，AI 计算更快',
      '探索场景新增雨、冰雹天气效果，MOD 可在运行时设置天气，并可覆盖界面用词',
      '修复同场景传送后人物不移动、离开小场景后回到错误入口位置的问题',
    ],
  },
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
