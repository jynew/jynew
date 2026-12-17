import type { CustomTableDef, ModPackage } from '../core/schema/modSchema';

/**
 * Abstract user-defined custom data tables showcased in `xiastart-roguelike` (无限肉鸽武侠 DEMO).
 * Editable in the Editor's unified「数据配置 → 自定义数据结构」spreadsheet view and read dynamically
 * at runtime via `jyx3.data.table('rogue_relics')` / `jyx3.data.table('rogue_blessings')` / `jyx3.data.table('rogue_gacha_pool')`.
 */
export const ROGUELIKE_CUSTOM_TABLES: CustomTableDef[] = [
  {
    id: 'rogue_relics',
    name: '秘境秘宝图鉴',
    icon: 'sparkles',
    description: '无限肉鸽被动秘宝数据表：在表格中调整灵气消耗、效果数值或新增秘宝行后，局内气运阁与自动战棋立即生效。',
    fields: [
      { key: 'name', label: '秘宝名称', type: 'string', required: true, defaultValue: '新秘宝' },
      { key: 'subtitle', label: '定位副标题', type: 'string', defaultValue: '肉鸽构筑秘宝' },
      { key: 'rarity', label: '品质', type: 'enum', options: ['稀有', '史诗', '传说'], defaultValue: '史诗' },
      { key: 'cost', label: '灵气消耗', type: 'number', required: true, defaultValue: 60 },
      { key: 'buffId', label: '战斗Buff名', type: 'string', required: true, defaultValue: '秘宝' },
      {
        key: 'effectType',
        label: '效果类型',
        type: 'enum',
        options: ['crit', 'lifesteal', 'reflect', 'move', 'regen', 'extra_turn', 'attack_pct'],
        defaultValue: 'attack_pct',
      },
      { key: 'effectValue', label: '主数值', type: 'number', defaultValue: 20, description: '暴击%/吸血%/反伤%/移速格/回血%/再动/增伤%' },
      { key: 'secondaryValue', label: '副数值', type: 'number', defaultValue: 0, description: '暴击倍率或回合回内%' },
      { key: 'tags', label: '词条标签', type: 'stringList', defaultValue: ['构筑'] },
      { key: 'description', label: '效果说明', type: 'string', defaultValue: '' },
    ],
    rows: [
      {
        id: 'jianxin',
        name: '剑心通明',
        subtitle: '暴击流核心秘宝',
        rarity: '传说',
        cost: 60,
        buffId: '剑心',
        effectType: 'crit',
        effectValue: 22,
        secondaryValue: 1.65,
        tags: ['暴击+22%', '会心倍伤'],
        description: '全队暴击率额外提升 <color=#C93B2B>+22%</color>，触发会心时伤害飙升至 <color=#B5741E>1.65倍</color>。',
      },
      {
        id: 'xixue',
        name: '嗜血战意',
        subtitle: '续航反打秘宝',
        rarity: '史诗',
        cost: 70,
        buffId: '嗜血',
        effectType: 'lifesteal',
        effectValue: 22,
        secondaryValue: 0,
        tags: ['吸血22%', '高额回复'],
        description: '每次招式命中敌人时，将造成伤害的 <color=#2D7C5F>22%</color> 转化为自身生命回复。',
      },
      {
        id: 'jinzhong',
        name: '金钟反震',
        subtitle: '护体反伤秘宝',
        rarity: '史诗',
        cost: 65,
        buffId: '金钟',
        effectType: 'reflect',
        effectValue: 25,
        secondaryValue: 0,
        tags: ['反伤25%', '前排克星'],
        description: '受到敌方招式攻击时，将 <color=#C46522>25%</color> 的伤害以真气震荡反弹给攻击者。',
      },
      {
        id: 'shenxing',
        name: '神行无影',
        subtitle: '轻功机动秘宝',
        rarity: '稀有',
        cost: 55,
        buffId: '神行',
        effectType: 'move',
        effectValue: 2,
        secondaryValue: 0,
        tags: ['移动+2', '先手走位'],
        description: '全队战棋移动距离永久 <color=#256D85>+2 格</color>，抢占有利地形与集火先机。',
      },
      {
        id: 'bumie',
        name: '不灭剑体',
        subtitle: '回合回气秘宝',
        rarity: '史诗',
        cost: 80,
        buffId: '不灭',
        effectType: 'regen',
        effectValue: 8,
        secondaryValue: 6,
        tags: ['回合回血8%', '回合回内6%'],
        description: '我方每次行动结束时，自动调息回复 <color=#2D7C5F>8% 生命</color> 与 <color=#335F8C>6% 内力</color>。',
      },
      {
        id: 'guhong',
        name: '孤鸿连斩',
        subtitle: '击杀再动秘宝',
        rarity: '传说',
        cost: 95,
        buffId: '孤鸿',
        effectType: 'extra_turn',
        effectValue: 1,
        secondaryValue: 0,
        tags: ['击杀再动', '连战不休'],
        description: '在战棋中击倒任意敌人后，本回合结束自动获得一次 <color=#7A3E8C>额外行动回合</color>。',
      },
    ],
  },
  {
    id: 'rogue_blessings',
    name: '气运祈福配置',
    icon: 'flame',
    description: '气运阁成长祈福参数表：直接调整首级灵气消耗、递增量、上限与属性加成数值。',
    fields: [
      { key: 'name', label: '祈福名称', type: 'string', required: true, defaultValue: '新祈福' },
      { key: 'subtitle', label: '副标题', type: 'string', defaultValue: '' },
      { key: 'baseCost', label: '首级消耗', type: 'number', required: true, defaultValue: 40 },
      { key: 'stepCost', label: '每级递增', type: 'number', required: true, defaultValue: 25 },
      { key: 'maxLevel', label: '等级上限', type: 'number', required: true, defaultValue: 5 },
      { key: 'bonusValue', label: '主加成值', type: 'number', defaultValue: 10 },
      { key: 'secondaryBonus', label: '副加成值', type: 'number', defaultValue: 0 },
      { key: 'description', label: '说明', type: 'string', defaultValue: '' },
    ],
    rows: [
      {
        id: 'crit',
        name: '剑意祈福',
        subtitle: '永久提升本局会心暴击',
        baseCost: 40,
        stepCost: 25,
        maxLevel: 5,
        bonusValue: 8,
        secondaryBonus: 0,
        description: '每级提升全队 <color=#C93B2B>+8%</color> 暴击率（满级共 +40%，剑气破敌无往不利）。',
      },
      {
        id: 'vitality',
        name: '气海祈福',
        subtitle: '拓展全队气血与丹田上限',
        baseCost: 45,
        stepCost: 30,
        maxLevel: 5,
        bonusValue: 150,
        secondaryBonus: 120,
        description: '每级立即为全队增加 <color=#2D7C5F>+150 生命上限</color> 与 <color=#335F8C>+120 内力上限</color> 并回满。',
      },
      {
        id: 'might',
        name: '战意祈福',
        subtitle: '淬炼全队筋骨攻防',
        baseCost: 50,
        stepCost: 30,
        maxLevel: 5,
        bonusValue: 12,
        secondaryBonus: 10,
        description: '每级立即为全队增加 <color=#C46522>+12 攻击</color> 与 <color=#256D85>+10 防御</color>。',
      },
    ],
  },
  {
    id: 'rogue_gacha_pool',
    name: '天命抽签卡池',
    icon: 'scroll',
    description: '无限肉鸽三选一抽卡池：自由增删天命卡牌、调节稀有度权重、数值与江湖判词，局内天命祭坛实时生效。',
    fields: [
      { key: 'name', label: '卡牌名称', type: 'string', required: true, defaultValue: '新天命' },
      { key: 'subtitle', label: '副标题', type: 'string', defaultValue: '秘境奇缘' },
      {
        key: 'category',
        label: '类别',
        type: 'enum',
        options: ['武道顿悟', '秘宝奇缘', '神兵天降', '秘笈残卷', '江湖豪侠', '天地灵潮'],
        defaultValue: '武道顿悟',
      },
      {
        key: 'rarity',
        label: '品质',
        type: 'enum',
        options: ['稀有', '史诗', '传说', '绝世'],
        defaultValue: '史诗',
      },
      { key: 'weight', label: '权重', type: 'number', required: true, defaultValue: 20 },
      { key: 'glyph', label: '印纹单字', type: 'string', defaultValue: '运' },
      {
        key: 'effectType',
        label: '效果类型',
        type: 'enum',
        options: [
          'full_awaken',
          'relic_unlock',
          'random_weapon',
          'random_manual',
          'random_teammate',
          'attack_aura',
          'lifesteal_aura',
          'crit_mastery',
          'lingqi_jackpot',
          'team_vitality',
          'team_might',
          'team_speed',
        ],
        defaultValue: 'team_might',
      },
      { key: 'effectValue', label: '主数值', type: 'number', defaultValue: 18 },
      { key: 'secondaryValue', label: '副数值', type: 'number', defaultValue: 0 },
      { key: 'highlight', label: '高亮收益', type: 'string', defaultValue: '' },
      { key: 'flavor', label: '江湖判词', type: 'string', defaultValue: '' },
      { key: 'tags', label: '词条标签', type: 'stringList', defaultValue: ['天命'] },
      { key: 'description', label: '效果说明', type: 'string', defaultValue: '' },
    ],
    rows: [
      {
        id: 'fate_sword_heart',
        name: '剑意通天',
        subtitle: '绝世武道觉醒',
        category: '武道顿悟',
        rarity: '绝世',
        weight: 6,
        glyph: '绝',
        effectType: 'full_awaken',
        effectValue: 24,
        secondaryValue: 320,
        highlight: '全队攻防+24 · 血内+320 · 暴击+15%',
        flavor: '剑气纵横三万里，一剑光寒十九洲',
        tags: ['绝世顿悟', '全维飞跃'],
        description: '天道灌顶：全队攻防立即 <color=#FFD166>+24</color>、生命内力上限 <color=#4ADE80>+320</color> 并回满，本局永久暴击 <color=#FF7875>+15%</color>。',
      },
      {
        id: 'fate_relic_forge',
        name: '秘宝天成',
        subtitle: '无名谷奇珍择主',
        category: '秘宝奇缘',
        rarity: '传说',
        weight: 14,
        glyph: '宝',
        effectType: 'relic_unlock',
        effectValue: 140,
        secondaryValue: 15,
        highlight: '直获传说/史诗秘宝',
        flavor: '奇珍有灵，不求自至',
        tags: ['免费解锁', '自动装配'],
        description: '感应秘境奇珍，免费解锁一件尚未拥有的肉鸽秘宝；若秘宝槽有空余将自动装备。',
      },
      {
        id: 'fate_divine_weapon',
        name: '神兵天降',
        subtitle: '传世名刃出匣',
        category: '神兵天降',
        rarity: '传说',
        weight: 15,
        glyph: '兵',
        effectType: 'random_weapon',
        effectValue: 40,
        secondaryValue: 0,
        highlight: '神兵入囊 · 灵气 +40',
        flavor: '宝剑赠烈士，锋芒惊鬼神',
        tags: ['神兵利器', '灵气共鸣'],
        description: '自秘境剑冢唤出一柄江湖名刃入囊，并额外获赠 <color=#7DD3FC>+40 秘境灵气</color>。',
      },
      {
        id: 'fate_secret_manual',
        name: '孤本秘笈',
        subtitle: '失传绝学现世',
        category: '秘笈残卷',
        rarity: '传说',
        weight: 15,
        glyph: '卷',
        effectType: 'random_manual',
        effectValue: 40,
        secondaryValue: 0,
        highlight: '武学秘笈 · 灵气 +40',
        flavor: '得此残卷，足破天下万法',
        tags: ['绝世武学', '即刻修习'],
        description: '开启石壁暗格得见上古武学秘笈，并额外获赠 <color=#7DD3FC>+40 秘境灵气</color>。',
      },
      {
        id: 'fate_hero_ally',
        name: '群侠归心',
        subtitle: '江湖奇人仗义同行',
        category: '江湖豪侠',
        rarity: '传说',
        weight: 13,
        glyph: '侠',
        effectType: 'random_teammate',
        effectValue: 35,
        secondaryValue: 0,
        highlight: '立即招募江湖侠客入队',
        flavor: '海内存知己，天涯若比邻',
        tags: ['豪侠助阵', '扩充战阵'],
        description: '一位被困山谷的武林奇侠愿与你并肩破阵，立即加入队伍并赠予 <color=#7DD3FC>+35 灵气</color>。',
      },
      {
        id: 'fate_battle_fury',
        name: '破阵杀意',
        subtitle: '本局永久增伤气运',
        category: '武道顿悟',
        rarity: '史诗',
        weight: 22,
        glyph: '煞',
        effectType: 'attack_aura',
        effectValue: 18,
        secondaryValue: 0,
        highlight: '全队招式伤害永久 +18%',
        flavor: '狭路相逢，唯快唯狠者生',
        tags: ['永久增伤', '可叠加'],
        description: '凝杀意入招式：本局所有友方招式造成的最终伤害永久提升 <color=#FB923C>+18%</color>。',
      },
      {
        id: 'fate_blood_moon',
        name: '饮血归元',
        subtitle: '本局永久吸血气运',
        category: '武道顿悟',
        rarity: '史诗',
        weight: 20,
        glyph: '噬',
        effectType: 'lifesteal_aura',
        effectValue: 12,
        secondaryValue: 0,
        highlight: '全队攻击吸血永久 +12%',
        flavor: '以战养战，气血生生不息',
        tags: ['永久吸血', '越战越勇'],
        description: '悟得血气逆转之法：本局全队命中敌方时永久额外获得 <color=#4ADE80>12% 伤害吸血</color>。',
      },
      {
        id: 'fate_crit_surge',
        name: '破绽洞悉',
        subtitle: '会心暴击专精',
        category: '武道顿悟',
        rarity: '史诗',
        weight: 22,
        glyph: '破',
        effectType: 'crit_mastery',
        effectValue: 14,
        secondaryValue: 0.2,
        highlight: '暴击率 +14% · 倍伤 +0.2×',
        flavor: '一眸洞穿千招空门',
        tags: ['暴击成长', '会心倍伤'],
        description: '洞悉敌手破绽：本局永久暴击率 <color=#FF7875>+14%</color>，且暴击伤害倍率额外 <color=#FFD166>+0.2倍</color>。',
      },
      {
        id: 'fate_lingqi_tide',
        name: '灵脉喷涌',
        subtitle: '秘境天地灵潮',
        category: '天地灵潮',
        rarity: '史诗',
        weight: 22,
        glyph: '灵',
        effectType: 'lingqi_jackpot',
        effectValue: 160,
        secondaryValue: 600,
        highlight: '灵气 +160 · 银两 +600',
        flavor: '幽谷灵泉乍涌，俯拾皆是机缘',
        tags: ['海量灵气', '厚积薄发'],
        description: '引动山谷灵脉，立刻收获 <color=#7DD3FC>+160 秘境灵气</color> 与 <color=#FFD166>+600 银两</color>。',
      },
      {
        id: 'fate_iron_body',
        name: '易筋洗髓',
        subtitle: '淬炼全队气海筋脉',
        category: '武道顿悟',
        rarity: '稀有',
        weight: 28,
        glyph: '气',
        effectType: 'team_vitality',
        effectValue: 220,
        secondaryValue: 180,
        highlight: '全队生命 +220 · 内力 +180',
        flavor: '洗精伐髓，脱胎换骨',
        tags: ['气血大增', '状态回满'],
        description: '为当前全队打通任督二脉：生命上限 <color=#4ADE80>+220</color>、内力上限 <color=#7DD3FC>+180</color> 并立即回满。',
      },
      {
        id: 'fate_sharp_edge',
        name: '锋芒初露',
        subtitle: '全队攻防精进',
        category: '武道顿悟',
        rarity: '稀有',
        weight: 28,
        glyph: '锋',
        effectType: 'team_might',
        effectValue: 18,
        secondaryValue: 14,
        highlight: '全队攻击 +18 · 防御 +14',
        flavor: '十年磨一剑，霜刃未曾试',
        tags: ['稳健强化', '全队生效'],
        description: '切磋演武顿有所得：当前全队攻击立即 <color=#FB923C>+18</color>、防御立即 <color=#7DD3FC>+14</color>。',
      },
      {
        id: 'fate_wind_step',
        name: '踏雪凌波',
        subtitle: '轻功身法大成',
        category: '武道顿悟',
        rarity: '稀有',
        weight: 25,
        glyph: '风',
        effectType: 'team_speed',
        effectValue: 18,
        secondaryValue: 1,
        highlight: '全队轻功 +18 · 移动 +1 格',
        flavor: '罗袜生尘，凌波微步',
        tags: ['先手抢攻', '机动加成'],
        description: '身轻如燕：全队轻功 <color=#4ADE80>+18</color>，且本局战棋移动距离永久 <color=#7DD3FC>+1 格</color>。',
      },
    ],
  },
];

/**
 * Flagship TypeScript MOD Showcase for `xiastart-roguelike` (无限肉鸽武侠 DEMO).
 * Pure MOD-layer implementation with zero engine hardcoding:
 * - `data/custom-tables.json`       — User-editable `rogue_relics`, `rogue_blessings`, `rogue_gacha_pool`
 * - `assets/audio/*.wav`            — 12 MOD-local Wuxia SFX clips (with automatic synth fallback)
 * - `scripts/index.ts`              — MOD entry point
 * - `scripts/shared/rogueData.ts`   — Custom table readers, save/storage state & live build summary
 * - `scripts/shared/rogueAudio.ts`  — MOD audio cues (`assets/audio/*.wav` + pentatonic synth fallbacks)
 * - `scripts/shared/rogueGacha.ts`  — 3-pick-1 Fate Card drafting, rarity pity, reroll & reward execution
 * - `scripts/apis/fortune.ts`       — Fortune Pavilion & Gacha custom APIs + `/fortune` & `/gacha` commands
 * - `scripts/rules/rogueRules.ts`   — RPG & tactical battle hooks driven by relics, blessings & fate cards
 * - `scripts/ui/fortunePavilion.ts` — Ink-Wash「无名谷 · 秘境气运阁」panel & HUD/Role/Title hooks
 * - `scripts/ui/gachaAltar.ts`      — Ceremonial「无名谷 · 天命三选一」3-pick-1 card-drafting panel
 * - `scripts/events/init.ts`        — Opening intro
 * - `scripts/events/wumingshangu.ts`— 无名山谷 Nanxian / Beichou endless loop
 */

export const ROGUELIKE_TS_SCRIPTS: Record<string, string> = {
  'shared/rogueData': `import { jyx3, type CustomPanelRarity, type CustomTableRow } from 'jyx3';

export type RelicEffectType =
  | 'crit'
  | 'lifesteal'
  | 'reflect'
  | 'move'
  | 'regen'
  | 'extra_turn'
  | 'attack_pct';

export type GachaEffectType =
  | 'full_awaken'
  | 'relic_unlock'
  | 'random_weapon'
  | 'random_manual'
  | 'random_teammate'
  | 'attack_aura'
  | 'lifesteal_aura'
  | 'crit_mastery'
  | 'lingqi_jackpot'
  | 'team_vitality'
  | 'team_might'
  | 'team_speed';

export interface RelicDef {
  id: string;
  name: string;
  subtitle: string;
  rarity: string;
  cost: number;
  buffId: string;
  effectType: RelicEffectType;
  effectValue: number;
  secondaryValue: number;
  tags: string[];
  description: string;
}

export interface BlessingDef {
  id: string;
  name: string;
  subtitle: string;
  baseCost: number;
  stepCost: number;
  maxLevel: number;
  bonusValue: number;
  secondaryBonus: number;
  description: string;
}

export interface GachaPoolEntry {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  rarity: string;
  weight: number;
  glyph: string;
  effectType: GachaEffectType;
  effectValue: number;
  secondaryValue: number;
  highlight: string;
  flavor: string;
  tags: string[];
  description: string;
}

export interface RolledGachaCard {
  id: string;
  poolId: string;
  title: string;
  subtitle: string;
  category: string;
  rarity: CustomPanelRarity;
  rarityLabel: string;
  glyph: string;
  itemIconId?: string;
  portraitId?: string;
  highlight: string;
  description: string;
  flavor: string;
  tags: string[];
  effectType: GachaEffectType;
  effectValue: number;
  secondaryValue: number;
  resolvedTargetId?: string;
  resolvedTargetName?: string;
}

export interface ActiveGachaDraft {
  draftId: string;
  cards: RolledGachaCard[];
  rerollCount: number;
  isPreview: boolean;
  pickedCardId?: string;
}

export interface RogueBuildState {
  lingqi: number;
  initialized: boolean;
  claimedMilestone: boolean;
  blessings: Record<string, number>;
  unlockedRelics: Record<string, boolean>;
  equippedRelics: string[];
  freeDraws: number;
  totalDraws: number;
  pityCounter: number;
  bonusCritPct: number;
  bonusCritMult: number;
  bonusAttackPct: number;
  bonusLifestealPct: number;
  bonusMove: number;
  activeDraft: ActiveGachaDraft | null;
  lastPicked?: { title: string; rarityLabel: string; detail: string };
}

export interface RogueRecords {
  bestFloor: number;
  totalWins: number;
  totalKills: number;
  totalCrits: number;
  runsStarted: number;
  totalDraws: number;
}

export const MAX_EQUIPPED_RELICS = 3;
export const STARTER_LINGQI = 120;
export const STARTER_FREE_DRAWS = 1;

const DEFAULT_RELICS: RelicDef[] = [
  { id: 'jianxin', name: '剑心通明', subtitle: '暴击流核心秘宝', rarity: '传说', cost: 60, buffId: '剑心', effectType: 'crit', effectValue: 22, secondaryValue: 1.65, tags: ['暴击+22%', '会心倍伤'],
    description: '全队暴击率额外提升 <color=#C93B2B>+22%</color>，触发会心时伤害飙升至 <color=#B5741E>1.65倍</color>。' },
  { id: 'xixue', name: '嗜血战意', subtitle: '续航反打秘宝', rarity: '史诗', cost: 70, buffId: '嗜血', effectType: 'lifesteal', effectValue: 22, secondaryValue: 0, tags: ['吸血22%', '高额回复'],
    description: '每次招式命中敌人时，将造成伤害的 <color=#2D7C5F>22%</color> 转化为自身生命回复。' },
  { id: 'jinzhong', name: '金钟反震', subtitle: '护体反伤秘宝', rarity: '史诗', cost: 65, buffId: '金钟', effectType: 'reflect', effectValue: 25, secondaryValue: 0, tags: ['反伤25%', '前排克星'],
    description: '受到敌方招式攻击时，将 <color=#C46522>25%</color> 的伤害以真气震荡反弹给攻击者。' },
  { id: 'shenxing', name: '神行无影', subtitle: '轻功机动秘宝', rarity: '稀有', cost: 55, buffId: '神行', effectType: 'move', effectValue: 2, secondaryValue: 0, tags: ['移动+2', '先手走位'],
    description: '全队战棋移动距离永久 <color=#256D85>+2 格</color>，抢占有利地形与集火先机。' },
  { id: 'bumie', name: '不灭剑体', subtitle: '回合回气秘宝', rarity: '史诗', cost: 80, buffId: '不灭', effectType: 'regen', effectValue: 8, secondaryValue: 6, tags: ['回合回血8%', '回合回内6%'],
    description: '我方每次行动结束时，自动调息回复 <color=#2D7C5F>8% 生命</color> 与 <color=#335F8C>6% 内力</color>。' },
  { id: 'guhong', name: '孤鸿连斩', subtitle: '击杀再动秘宝', rarity: '传说', cost: 95, buffId: '孤鸿', effectType: 'extra_turn', effectValue: 1, secondaryValue: 0, tags: ['击杀再动', '连战不休'],
    description: '在战棋中击倒任意敌人后，本回合结束自动获得一次 <color=#7A3E8C>额外行动回合</color>。' },
];

const DEFAULT_BLESSINGS: BlessingDef[] = [
  { id: 'crit', name: '剑意祈福', subtitle: '永久提升本局会心暴击', baseCost: 40, stepCost: 25, maxLevel: 5, bonusValue: 8, secondaryBonus: 0,
    description: '每级提升全队 <color=#C93B2B>+8%</color> 暴击率（满级共 +40%，剑气破敌无往不利）。' },
  { id: 'vitality', name: '气海祈福', subtitle: '拓展全队气血与丹田上限', baseCost: 45, stepCost: 30, maxLevel: 5, bonusValue: 150, secondaryBonus: 120,
    description: '每级立即为全队增加 <color=#2D7C5F>+150 生命上限</color> 与 <color=#335F8C>+120 内力上限</color> 并回满。' },
  { id: 'might', name: '战意祈福', subtitle: '淬炼全队筋骨攻防', baseCost: 50, stepCost: 30, maxLevel: 5, bonusValue: 12, secondaryBonus: 10,
    description: '每级立即为全队增加 <color=#C46522>+12 攻击</color> 与 <color=#256D85>+10 防御</color>。' },
];

const DEFAULT_GACHA_POOL: GachaPoolEntry[] = [
  { id: 'fate_sword_heart', name: '剑意通天', subtitle: '绝世武道觉醒', category: '武道顿悟', rarity: '绝世', weight: 6, glyph: '绝', effectType: 'full_awaken', effectValue: 24, secondaryValue: 320,
    highlight: '全队攻防+24 · 血内+320 · 暴击+15%', flavor: '剑气纵横三万里，一剑光寒十九洲', tags: ['绝世顿悟', '全维飞跃'],
    description: '天道灌顶：全队攻防立即 <color=#FFD166>+24</color>、生命内力上限 <color=#4ADE80>+320</color> 并回满，本局永久暴击 <color=#FF7875>+15%</color>。' },
  { id: 'fate_relic_forge', name: '秘宝天成', subtitle: '无名谷奇珍择主', category: '秘宝奇缘', rarity: '传说', weight: 14, glyph: '宝', effectType: 'relic_unlock', effectValue: 140, secondaryValue: 15,
    highlight: '直获传说/史诗秘宝', flavor: '奇珍有灵，不求自至', tags: ['免费解锁', '自动装配'],
    description: '感应秘境奇珍，免费解锁一件尚未拥有的肉鸽秘宝；若秘宝槽有空余将自动装备。' },
  { id: 'fate_divine_weapon', name: '神兵天降', subtitle: '传世名刃出匣', category: '神兵天降', rarity: '传说', weight: 15, glyph: '兵', effectType: 'random_weapon', effectValue: 40, secondaryValue: 0,
    highlight: '神兵入囊 · 灵气 +40', flavor: '宝剑赠烈士，锋芒惊鬼神', tags: ['神兵利器', '灵气共鸣'],
    description: '自秘境剑冢唤出一柄江湖名刃入囊，并额外获赠 <color=#7DD3FC>+40 秘境灵气</color>。' },
  { id: 'fate_secret_manual', name: '孤本秘笈', subtitle: '失传绝学现世', category: '秘笈残卷', rarity: '传说', weight: 15, glyph: '卷', effectType: 'random_manual', effectValue: 40, secondaryValue: 0,
    highlight: '武学秘笈 · 灵气 +40', flavor: '得此残卷，足破天下万法', tags: ['绝世武学', '即刻修习'],
    description: '开启石壁暗格得见上古武学秘笈，并额外获赠 <color=#7DD3FC>+40 秘境灵气</color>。' },
  { id: 'fate_hero_ally', name: '群侠归心', subtitle: '江湖奇人仗义同行', category: '江湖豪侠', rarity: '传说', weight: 13, glyph: '侠', effectType: 'random_teammate', effectValue: 35, secondaryValue: 0,
    highlight: '立即招募江湖侠客入队', flavor: '海内存知己，天涯若比邻', tags: ['豪侠助阵', '扩充战阵'],
    description: '一位被困山谷的武林奇侠愿与你并肩破阵，立即加入队伍并赠予 <color=#7DD3FC>+35 灵气</color>。' },
  { id: 'fate_battle_fury', name: '破阵杀意', subtitle: '本局永久增伤气运', category: '武道顿悟', rarity: '史诗', weight: 22, glyph: '煞', effectType: 'attack_aura', effectValue: 18, secondaryValue: 0,
    highlight: '全队招式伤害永久 +18%', flavor: '狭路相逢，唯快唯狠者生', tags: ['永久增伤', '可叠加'],
    description: '凝杀意入招式：本局所有友方招式造成的最终伤害永久提升 <color=#FB923C>+18%</color>。' },
  { id: 'fate_blood_moon', name: '饮血归元', subtitle: '本局永久吸血气运', category: '武道顿悟', rarity: '史诗', weight: 20, glyph: '噬', effectType: 'lifesteal_aura', effectValue: 12, secondaryValue: 0,
    highlight: '全队攻击吸血永久 +12%', flavor: '以战养战，气血生生不息', tags: ['永久吸血', '越战越勇'],
    description: '悟得血气逆转之法：本局全队命中敌方时永久额外获得 <color=#4ADE80>12% 伤害吸血</color>。' },
  { id: 'fate_crit_surge', name: '破绽洞悉', subtitle: '会心暴击专精', category: '武道顿悟', rarity: '史诗', weight: 22, glyph: '破', effectType: 'crit_mastery', effectValue: 14, secondaryValue: 0.2,
    highlight: '暴击率 +14% · 倍伤 +0.2×', flavor: '一眸洞穿千招空门', tags: ['暴击成长', '会心倍伤'],
    description: '洞悉敌手破绽：本局永久暴击率 <color=#FF7875>+14%</color>，且暴击伤害倍率额外 <color=#FFD166>+0.2倍</color>。' },
  { id: 'fate_lingqi_tide', name: '灵脉喷涌', subtitle: '秘境天地灵潮', category: '天地灵潮', rarity: '史诗', weight: 22, glyph: '灵', effectType: 'lingqi_jackpot', effectValue: 160, secondaryValue: 600,
    highlight: '灵气 +160 · 银两 +600', flavor: '幽谷灵泉乍涌，俯拾皆是机缘', tags: ['海量灵气', '厚积薄发'],
    description: '引动山谷灵脉，立刻收获 <color=#7DD3FC>+160 秘境灵气</color> 与 <color=#FFD166>+600 银两</color>。' },
  { id: 'fate_iron_body', name: '易筋洗髓', subtitle: '淬炼全队气海筋脉', category: '武道顿悟', rarity: '稀有', weight: 28, glyph: '气', effectType: 'team_vitality', effectValue: 220, secondaryValue: 180,
    highlight: '全队生命 +220 · 内力 +180', flavor: '洗精伐髓，脱胎换骨', tags: ['气血大增', '状态回满'],
    description: '为当前全队打通任督二脉：生命上限 <color=#4ADE80>+220</color>、内力上限 <color=#7DD3FC>+180</color> 并立即回满。' },
  { id: 'fate_sharp_edge', name: '锋芒初露', subtitle: '全队攻防精进', category: '武道顿悟', rarity: '稀有', weight: 28, glyph: '锋', effectType: 'team_might', effectValue: 18, secondaryValue: 14,
    highlight: '全队攻击 +18 · 防御 +14', flavor: '十年磨一剑，霜刃未曾试', tags: ['稳健强化', '全队生效'],
    description: '切磋演武顿有所得：当前全队攻击立即 <color=#FB923C>+18</color>、防御立即 <color=#7DD3FC>+14</color>。' },
  { id: 'fate_wind_step', name: '踏雪凌波', subtitle: '轻功身法大成', category: '武道顿悟', rarity: '稀有', weight: 25, glyph: '风', effectType: 'team_speed', effectValue: 18, secondaryValue: 1,
    highlight: '全队轻功 +18 · 移动 +1 格', flavor: '罗袜生尘，凌波微步', tags: ['先手抢攻', '机动加成'],
    description: '身轻如燕：全队轻功 <color=#4ADE80>+18</color>，且本局战棋移动距离永久 <color=#7DD3FC>+1 格</color>。' },
];

export function mapRarityKey(raw?: string): CustomPanelRarity {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '绝世' || s === 'mythic') return 'mythic';
  if (s === '传说' || s === 'legendary') return 'legendary';
  if (s === '史诗' || s === 'epic') return 'epic';
  if (s === '稀有' || s === 'rare') return 'rare';
  return 'common';
}

export function getRelicGlyph(relic: RelicDef): string {
  const map: Record<string, string> = {
    crit: '剑',
    lifesteal: '噬',
    reflect: '钟',
    move: '影',
    regen: '灭',
    extra_turn: '鸿',
    attack_pct: '罡',
  };
  return map[relic.effectType] ?? (relic.name.slice(0, 1) || '宝');
}

export function getBlessingGlyph(def: BlessingDef): string {
  if (def.id === 'crit') return '锋';
  if (def.id === 'vitality') return '气';
  if (def.id === 'might') return '战';
  return def.name.slice(0, 1) || '福';
}

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') return raw.split(/[,，]+/).map((s) => s.trim()).filter(Boolean);
  return [];
}

function normalizeRelicRow(row: CustomTableRow): RelicDef {
  const effectType = String(row.effectType ?? 'attack_pct') as RelicEffectType;
  return {
    id: String(row.id),
    name: String(row.name ?? row.id),
    subtitle: String(row.subtitle ?? ''),
    rarity: String(row.rarity ?? '史诗'),
    cost: Math.max(0, Number(row.cost ?? 60) || 0),
    buffId: String(row.buffId ?? row.name ?? row.id),
    effectType,
    effectValue: Number(row.effectValue ?? 0) || 0,
    secondaryValue: Number(row.secondaryValue ?? 0) || 0,
    tags: parseTags(row.tags),
    description: String(row.description ?? ''),
  };
}

function normalizeBlessingRow(row: CustomTableRow): BlessingDef {
  return {
    id: String(row.id),
    name: String(row.name ?? row.id),
    subtitle: String(row.subtitle ?? ''),
    baseCost: Math.max(0, Number(row.baseCost ?? 40) || 0),
    stepCost: Math.max(0, Number(row.stepCost ?? 25) || 0),
    maxLevel: Math.max(1, Number(row.maxLevel ?? 5) || 1),
    bonusValue: Number(row.bonusValue ?? 0) || 0,
    secondaryBonus: Number(row.secondaryBonus ?? 0) || 0,
    description: String(row.description ?? ''),
  };
}

function normalizeGachaRow(row: CustomTableRow): GachaPoolEntry {
  return {
    id: String(row.id),
    name: String(row.name ?? row.id),
    subtitle: String(row.subtitle ?? '秘境奇缘'),
    category: String(row.category ?? '武道顿悟'),
    rarity: String(row.rarity ?? '史诗'),
    weight: Math.max(1, Number(row.weight ?? 20) || 20),
    glyph: String(row.glyph ?? String(row.name ?? '运').slice(0, 1)),
    effectType: String(row.effectType ?? 'team_might') as GachaEffectType,
    effectValue: Number(row.effectValue ?? 15) || 0,
    secondaryValue: Number(row.secondaryValue ?? 0) || 0,
    highlight: String(row.highlight ?? ''),
    flavor: String(row.flavor ?? ''),
    tags: parseTags(row.tags),
    description: String(row.description ?? ''),
  };
}

/** 动态读取玩家在「数据配置 → 自定义数据结构 → rogue_relics」中编辑的秘宝表。 */
export function getRelics(): RelicDef[] {
  const customRows = jyx3.data.table('rogue_relics').all();
  return customRows.length > 0 ? customRows.map(normalizeRelicRow) : DEFAULT_RELICS;
}

/** 动态读取玩家在「数据配置 → 自定义数据结构 → rogue_blessings」中编辑的祈福表。 */
export function getBlessings(): BlessingDef[] {
  const customRows = jyx3.data.table('rogue_blessings').all();
  return customRows.length > 0 ? customRows.map(normalizeBlessingRow) : DEFAULT_BLESSINGS;
}

/** 动态读取玩家在「数据配置 → 自定义数据结构 → rogue_gacha_pool」中编辑的天命抽签卡池。 */
export function getGachaPool(): GachaPoolEntry[] {
  const customRows = jyx3.data.table('rogue_gacha_pool').all();
  return customRows.length > 0 ? customRows.map(normalizeGachaRow) : DEFAULT_GACHA_POOL;
}

export const getBlessingCost = (def: BlessingDef, curLv: number) => def.baseCost + curLv * def.stepCost;
export const hasRelic = (st: RogueBuildState, id: string) => st.equippedRelics.includes(id);
export const getEquippedRelics = (st: RogueBuildState): RelicDef[] => {
  const relics = getRelics();
  return st.equippedRelics
    .map((id) => relics.find((r) => r.id === id))
    .filter((r): r is RelicDef => Boolean(r));
};

export function getBuildState(): RogueBuildState {
  const raw = jyx3.state.getModData<Partial<RogueBuildState>>('rogue_build');
  return {
    lingqi: Number(raw?.lingqi ?? STARTER_LINGQI),
    initialized: Boolean(raw?.initialized),
    claimedMilestone: Boolean(raw?.claimedMilestone),
    blessings: { crit: 0, vitality: 0, might: 0, ...raw?.blessings },
    unlockedRelics: { ...raw?.unlockedRelics },
    equippedRelics: Array.isArray(raw?.equippedRelics) ? [...raw.equippedRelics] : [],
    freeDraws: Number(raw?.freeDraws ?? STARTER_FREE_DRAWS),
    totalDraws: Number(raw?.totalDraws ?? 0),
    pityCounter: Number(raw?.pityCounter ?? 0),
    bonusCritPct: Number(raw?.bonusCritPct ?? 0),
    bonusCritMult: Number(raw?.bonusCritMult ?? 0),
    bonusAttackPct: Number(raw?.bonusAttackPct ?? 0),
    bonusLifestealPct: Number(raw?.bonusLifestealPct ?? 0),
    bonusMove: Number(raw?.bonusMove ?? 0),
    activeDraft: raw?.activeDraft ? { ...raw.activeDraft, cards: [...raw.activeDraft.cards] } : null,
    lastPicked: raw?.lastPicked ? { ...raw.lastPicked } : undefined,
  };
}

export function updateBuild(mutate: (st: RogueBuildState) => void): RogueBuildState {
  const st = getBuildState();
  st.initialized = true;
  mutate(st);
  jyx3.state.setModData('rogue_build', st);
  return st;
}

export function getRecords(): RogueRecords {
  const raw = jyx3.storage.get<Partial<RogueRecords>>('rogue_records');
  return {
    bestFloor: Number(raw?.bestFloor ?? 0),
    totalWins: Number(raw?.totalWins ?? 0),
    totalKills: Number(raw?.totalKills ?? 0),
    totalCrits: Number(raw?.totalCrits ?? 0),
    runsStarted: Number(raw?.runsStarted ?? 0),
    totalDraws: Number(raw?.totalDraws ?? 0),
  };
}

export function updateRecords(mutate: (rec: RogueRecords) => void): RogueRecords {
  const rec = getRecords();
  mutate(rec);
  jyx3.storage.set('rogue_records', rec);
  return rec;
}

export function getBuildSummary(st: RogueBuildState) {
  const blessings = getBlessings();
  const equipped = getEquippedRelics(st);
  const critBlessing = blessings.find((b) => b.id === 'crit');
  const critLv = st.blessings.crit ?? 0;
  const critPerLv = critBlessing ? critBlessing.bonusValue : 8;

  let relicCritPct = 0;
  let critMult = 1.45;
  let lifestealPct = st.bonusLifestealPct;
  let reflectPct = 0;
  let moveBonus = st.bonusMove;
  let regenHpPct = 0;
  let regenMpPct = 0;
  let attackBonusPct = st.bonusAttackPct;
  let hasExtraTurn = false;

  for (const r of equipped) {
    if (r.effectType === 'crit') {
      relicCritPct += r.effectValue;
      if (r.secondaryValue > critMult) critMult = r.secondaryValue;
    } else if (r.effectType === 'lifesteal') {
      lifestealPct += r.effectValue;
    } else if (r.effectType === 'reflect') {
      reflectPct += r.effectValue;
    } else if (r.effectType === 'move') {
      moveBonus += Math.round(r.effectValue);
    } else if (r.effectType === 'regen') {
      regenHpPct += r.effectValue;
      regenMpPct += r.secondaryValue;
    } else if (r.effectType === 'attack_pct') {
      attackBonusPct += r.effectValue;
    } else if (r.effectType === 'extra_turn' && r.effectValue > 0) {
      hasExtraTurn = true;
    }
  }

  critMult = Number((critMult + st.bonusCritMult).toFixed(2));
  const totalBlessLv = blessings.reduce((sum, b) => sum + (st.blessings[b.id] ?? 0), 0);
  const maxBlessLv = blessings.reduce((sum, b) => sum + b.maxLevel, 0);

  return {
    critPct: Math.min(95, 10 + critLv * critPerLv + relicCritPct + st.bonusCritPct),
    critMult,
    lifestealPct,
    reflectPct,
    moveBonus,
    regenHpPct,
    regenMpPct,
    attackBonusPct,
    hasExtraTurn,
    equippedCount: equipped.length,
    totalBlessLv,
    maxBlessLv: Math.max(1, maxBlessLv),
  };
}
`,

  'shared/rogueAudio': `import type { CustomPanelAudioCue, CustomPanelDraftSfx, Jyx3Sdk } from 'jyx3';

/**
 * MOD-owned Wuxia SFX catalog pointing to local \`assets/audio/*.wav\` files inside the MOD project,
 * paired with declarative pentatonic WebAudio synth fallbacks so audio works seamlessly even when
 * packed as a standalone single-file JSON MOD.
 */
export const ROGUE_SFX = {
  open: {
    clip: 'assets/audio/gacha_open.wav',
    volume: 0.9,
    synth: [
      { freq: 420, freqEnd: 2000, duration: 0.32, gain: 0.14, wave: 'noise' as const },
      { freq: 293.66, delay: 0.04, duration: 0.55, gain: 0.2, wave: 'triangle' as const },
      { freq: 440, delay: 0.12, duration: 0.5, gain: 0.18, wave: 'sine' as const },
      { freq: 587.33, delay: 0.2, duration: 0.65, gain: 0.2, wave: 'sine' as const },
    ],
  },
  deal: {
    clip: 'assets/audio/gacha_deal.wav',
    volume: 0.8,
    synth: [
      { freq: 2400, freqEnd: 780, duration: 0.14, gain: 0.22, wave: 'noise' as const },
      { freq: 260, freqEnd: 110, delay: 0.02, duration: 0.1, gain: 0.2, wave: 'triangle' as const },
    ],
  },
  hover: {
    clip: 'assets/audio/gacha_hover.wav',
    volume: 0.55,
    synth: [{ freq: 1760, duration: 0.07, gain: 0.1, wave: 'sine' as const }],
  },
  flip: {
    clip: 'assets/audio/gacha_flip.wav',
    volume: 0.85,
    synth: [
      { freq: 580, freqEnd: 3100, duration: 0.18, gain: 0.24, wave: 'noise' as const },
      { freq: 587.33, delay: 0.05, duration: 0.2, gain: 0.14, wave: 'triangle' as const },
    ],
  },
  revealRare: {
    clip: 'assets/audio/gacha_reveal_rare.wav',
    volume: 0.9,
    synth: [
      { freq: 587.33, delay: 0, duration: 0.42, gain: 0.22, wave: 'sine' as const },
      { freq: 880, delay: 0.07, duration: 0.46, gain: 0.22, wave: 'sine' as const },
      { freq: 1174.66, delay: 0.14, duration: 0.52, gain: 0.2, wave: 'sine' as const },
    ],
  },
  revealEpic: {
    clip: 'assets/audio/gacha_reveal_epic.wav',
    volume: 0.95,
    synth: [
      { freq: 720, freqEnd: 2900, duration: 0.24, gain: 0.16, wave: 'noise' as const },
      { freq: 440, delay: 0.02, duration: 0.42, gain: 0.2, wave: 'triangle' as const },
      { freq: 587.33, delay: 0.08, duration: 0.48, gain: 0.22, wave: 'triangle' as const },
      { freq: 880, delay: 0.15, duration: 0.62, gain: 0.24, wave: 'sine' as const },
      { freq: 1318.51, delay: 0.22, duration: 0.72, gain: 0.2, wave: 'sine' as const },
    ],
  },
  revealLegendary: {
    clip: 'assets/audio/gacha_reveal_legendary.wav',
    volume: 1.0,
    synth: [
      { freq: 146.83, freqEnd: 73.4, duration: 0.42, gain: 0.34, wave: 'triangle' as const },
      { freq: 460, freqEnd: 4200, duration: 0.38, gain: 0.2, wave: 'noise' as const },
      { freq: 440, delay: 0.06, duration: 0.55, gain: 0.22, wave: 'triangle' as const },
      { freq: 587.33, delay: 0.12, duration: 0.65, gain: 0.24, wave: 'sine' as const },
      { freq: 880, delay: 0.19, duration: 0.78, gain: 0.26, wave: 'sine' as const },
      { freq: 1174.66, delay: 0.27, duration: 0.95, gain: 0.25, wave: 'sine' as const },
      { freq: 1760, delay: 0.35, duration: 1.05, gain: 0.18, wave: 'sine' as const },
    ],
  },
  revealMythic: {
    clip: 'assets/audio/gacha_reveal_mythic.wav',
    volume: 1.05,
    synth: [
      { freq: 110, freqEnd: 55, duration: 0.55, gain: 0.38, wave: 'triangle' as const },
      { freq: 293.66, delay: 0.04, duration: 0.9, gain: 0.24, wave: 'sawtooth' as const },
      { freq: 380, freqEnd: 4800, duration: 0.46, gain: 0.22, wave: 'noise' as const },
      { freq: 587.33, delay: 0.12, duration: 0.75, gain: 0.24, wave: 'sine' as const },
      { freq: 880, delay: 0.2, duration: 0.85, gain: 0.26, wave: 'sine' as const },
      { freq: 1174.66, delay: 0.28, duration: 1.0, gain: 0.26, wave: 'sine' as const },
      { freq: 1760, delay: 0.36, duration: 1.2, gain: 0.22, wave: 'sine' as const },
    ],
  },
  select: {
    clip: 'assets/audio/gacha_select.wav',
    volume: 0.95,
    synth: [
      { freq: 180, freqEnd: 58, duration: 0.2, gain: 0.34, wave: 'triangle' as const },
      { freq: 440, delay: 0.05, duration: 0.45, gain: 0.22, wave: 'triangle' as const },
      { freq: 587.33, delay: 0.1, duration: 0.52, gain: 0.24, wave: 'sine' as const },
      { freq: 880, delay: 0.16, duration: 0.65, gain: 0.24, wave: 'sine' as const },
    ],
  },
  reroll: {
    clip: 'assets/audio/gacha_reroll.wav',
    volume: 0.9,
    synth: [
      { freq: 520, freqEnd: 3100, duration: 0.28, gain: 0.22, wave: 'noise' as const },
      { freq: 2800, freqEnd: 650, delay: 0.22, duration: 0.26, gain: 0.18, wave: 'noise' as const },
      { freq: 440, freqEnd: 659.25, delay: 0.1, duration: 0.36, gain: 0.18, wave: 'triangle' as const },
    ],
  },
  pray: {
    clip: 'assets/audio/blessing_pray.wav',
    volume: 0.9,
    synth: [
      { freq: 528, duration: 0.65, gain: 0.24, wave: 'sine' as const },
      { freq: 792, delay: 0.1, duration: 0.6, gain: 0.2, wave: 'sine' as const },
      { freq: 1056, delay: 0.2, duration: 0.65, gain: 0.16, wave: 'sine' as const },
    ],
  },
  equip: {
    clip: 'assets/audio/relic_equip.wav',
    volume: 0.85,
    synth: [
      { freq: 1800, freqEnd: 4600, duration: 0.18, gain: 0.18, wave: 'noise' as const },
      { freq: 1318.51, delay: 0.02, duration: 0.36, gain: 0.2, wave: 'triangle' as const },
      { freq: 1975.53, delay: 0.08, duration: 0.32, gain: 0.14, wave: 'sine' as const },
    ],
  },
} satisfies Record<string, CustomPanelAudioCue>;

export const DRAFT_SFX_CONFIG: CustomPanelDraftSfx = {
  open: ROGUE_SFX.open,
  deal: ROGUE_SFX.deal,
  hover: ROGUE_SFX.hover,
  flip: ROGUE_SFX.flip,
  select: ROGUE_SFX.select,
  revealByRarity: {
    common: ROGUE_SFX.revealRare,
    rare: ROGUE_SFX.revealRare,
    epic: ROGUE_SFX.revealEpic,
    legendary: ROGUE_SFX.revealLegendary,
    mythic: ROGUE_SFX.revealMythic,
  },
};

export function playModCue(sdk: Jyx3Sdk, cue: CustomPanelAudioCue): void {
  if (cue.clip) {
    sdk.audio.playClip(cue.clip, {
      volume: cue.volume,
      pitch: cue.pitch,
      fallbackSynth: cue.synth,
    });
  } else if (cue.synth && cue.synth.length > 0) {
    sdk.audio.playSynth(cue.synth, cue.volume ?? 1);
  }
}
`,

  'shared/rogueGacha': `import type { CustomPanelRarity, Jyx3Sdk } from 'jyx3';
import {
  getBuildState,
  getGachaPool,
  getRelics,
  mapRarityKey,
  MAX_EQUIPPED_RELICS,
  updateBuild,
  updateRecords,
  type ActiveGachaDraft,
  type GachaPoolEntry,
  type RogueBuildState,
  type RolledGachaCard,
} from './rogueData';
import { playModCue, ROGUE_SFX } from './rogueAudio';

export const GACHA_DRAW_COST = 60;
export const GACHA_REROLL_BASE_COST = 30;
export const GACHA_REROLL_STEP = 15;
export const PITY_THRESHOLD = 3;

let draftCounter = 0;

function pickWeighted<T extends { weight: number }>(pool: T[]): T {
  const total = pool.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
  let r = Math.random() * total;
  for (const item of pool) {
    r -= Math.max(1, item.weight);
    if (r <= 0) return item;
  }
  return pool[pool.length - 1];
}

function isHighRarity(r: CustomPanelRarity): boolean {
  return r === 'legendary' || r === 'mythic';
}

function randomIntInclusive(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function resolveCandidateCard(
  sdk: Jyx3Sdk,
  entry: GachaPoolEntry,
  st: RogueBuildState,
  slotIdx: number
): RolledGachaCard {
  const rarity = mapRarityKey(entry.rarity);
  const base: RolledGachaCard = {
    id: \`\${entry.id}_\${slotIdx}\`,
    poolId: entry.id,
    title: entry.name,
    subtitle: entry.subtitle,
    category: entry.category,
    rarity,
    rarityLabel: entry.rarity,
    glyph: entry.glyph || entry.name.slice(0, 1),
    highlight: entry.highlight,
    description: entry.description,
    flavor: entry.flavor,
    tags: [...entry.tags],
    effectType: entry.effectType,
    effectValue: entry.effectValue,
    secondaryValue: entry.secondaryValue,
  };

  if (entry.effectType === 'relic_unlock') {
    const locked = getRelics().filter((r) => !st.unlockedRelics[r.id]);
    if (locked.length > 0) {
      const legendaryLocked = locked.filter((r) => mapRarityKey(r.rarity) === 'legendary');
      const poolRelics = legendaryLocked.length > 0 ? legendaryLocked : locked;
      const target = poolRelics[Math.floor(Math.random() * poolRelics.length)];
      return {
        ...base,
        title: \`秘宝 · \${target.name}\`,
        subtitle: \`[\${target.rarity}] \${target.subtitle}\`,
        rarity: mapRarityKey(target.rarity) === 'legendary' ? 'legendary' : rarity,
        rarityLabel: mapRarityKey(target.rarity) === 'legendary' ? target.rarity : entry.rarity,
        highlight: \`免费解锁秘宝 · 省 \${target.cost} 灵气\`,
        description: target.description,
        tags: [...target.tags, '秘宝奇缘'],
        resolvedTargetId: target.id,
        resolvedTargetName: target.name,
      };
    }
    return {
      ...base,
      title: '万宝归宗',
      subtitle: '秘宝全集共鸣',
      highlight: \`灵气 +\${entry.effectValue} · 全队攻击 +\${entry.secondaryValue || 15}\`,
      description: \`所有秘宝已收归囊中，灵气反哺 <color=#7DD3FC>+\${entry.effectValue}</color>，全队攻击 <color=#FB923C>+\${entry.secondaryValue || 15}</color>。\`,
    };
  }

  if (entry.effectType === 'random_weapon') {
    const weapons = sdk.data
      .listIds('items')
      .map((id) => sdk.data.items[id])
      .filter((it): it is NonNullable<typeof it> => Boolean(it && it.type === 'weapon'));
    const chosen =
      weapons.length > 0
        ? weapons[Math.floor(Math.random() * weapons.length)]
        : sdk.data.items[String(randomIntInclusive(96, 123))];
    if (chosen) {
      const statNotes: string[] = [];
      if (chosen.attack) statNotes.push(\`攻击+\${chosen.attack}\`);
      if (chosen.defence) statNotes.push(\`防御+\${chosen.defence}\`);
      if (chosen.qinggong) statNotes.push(\`轻功+\${chosen.qinggong}\`);
      return {
        ...base,
        title: chosen.name,
        subtitle: '神兵天降 · 即刻入囊',
        itemIconId: chosen.iconId,
        highlight: \`\${statNotes.length > 0 ? statNotes.join(' · ') : '传世神兵'} · 灵气 +\${entry.effectValue}\`,
        description: chosen.description
          ? \`\${chosen.description} 并额外获赠 <color=#7DD3FC>+\${entry.effectValue} 灵气</color>。\`
          : \`立即获赠神兵 <color=#FFD166>【\${chosen.name}】</color> 与 <color=#7DD3FC>+\${entry.effectValue} 秘境灵气</color>。\`,
        tags: [...statNotes.slice(0, 2), '神兵利器'],
        resolvedTargetId: chosen.id,
        resolvedTargetName: chosen.name,
      };
    }
  }

  if (entry.effectType === 'random_manual') {
    const manuals = sdk.data
      .listIds('items')
      .map((id) => sdk.data.items[id])
      .filter((it): it is NonNullable<typeof it> => Boolean(it && it.type === 'manual'));
    const chosen =
      manuals.length > 0
        ? manuals[Math.floor(Math.random() * manuals.length)]
        : sdk.data.items[String(randomIntInclusive(39, 95))];
    if (chosen) {
      const skill = chosen.teachesSkillId ? sdk.data.skills[chosen.teachesSkillId] : undefined;
      return {
        ...base,
        title: chosen.name,
        subtitle: skill ? \`可习得绝学：\${skill.name}\` : '失传秘笈 · 即刻入囊',
        itemIconId: chosen.iconId,
        highlight: \`秘笈入囊 · 灵气 +\${entry.effectValue}\`,
        description: chosen.description
          ? \`\${chosen.description} 并额外获赠 <color=#7DD3FC>+\${entry.effectValue} 灵气</color>。\`
          : \`立即获赠武学秘笈 <color=#FFD166>【\${chosen.name}】</color> 与 <color=#7DD3FC>+\${entry.effectValue} 秘境灵气</color>。\`,
        tags: [skill ? skill.name : '武学秘笈', '孤本传承'],
        resolvedTargetId: chosen.id,
        resolvedTargetName: chosen.name,
      };
    }
  }

  if (entry.effectType === 'random_teammate') {
    const partyIds = new Set(sdk.state.getParty().map((m) => m.characterId));
    const candidates = sdk.data
      .listIds('characters')
      .map((id) => sdk.data.characters[id])
      .filter((c): c is NonNullable<typeof c> => {
        if (!c) return false;
        const num = Number(c.id);
        return Number.isInteger(num) && num >= 1 && num <= 71 && !partyIds.has(c.id);
      });
    const chosen = candidates.length > 0 ? candidates[Math.floor(Math.random() * candidates.length)] : undefined;
    if (chosen) {
      return {
        ...base,
        title: \`侠客 · \${chosen.name}\`,
        subtitle: chosen.title || \`Lv.\${chosen.level} 江湖奇侠\`,
        portraitId: chosen.portraitId,
        highlight: \`强化助阵 · 攻\${chosen.attack} 血\${chosen.maxHp} · 灵气+\${entry.effectValue}\`,
        description: \`<color=#FFD166>\${chosen.name}</color> 倾力相助！若队伍尚余空位将由北丑引荐入队，或为你全队灌注内功 <color=#4ADE80>血+180 攻+16</color>。\`,
        tags: [\`Lv.\${chosen.level}\`, '群侠助阵'],
        resolvedTargetId: chosen.id,
        resolvedTargetName: chosen.name,
      };
    }
  }

  return base;
}

export function getRerollCost(draft: ActiveGachaDraft | null): number {
  if (!draft || draft.isPreview) return 0;
  return GACHA_REROLL_BASE_COST + draft.rerollCount * GACHA_REROLL_STEP;
}

export function rollThreeFateCards(
  sdk: Jyx3Sdk,
  st: RogueBuildState,
  opts?: { forceHighRarity?: boolean; rerollCount?: number; isPreview?: boolean }
): ActiveGachaDraft {
  const pool = getGachaPool();
  const curFloor = sdk.state.getFlagInt('Level') + 1;
  const floorBoost = Math.min(18, Math.floor(curFloor * 1.5));

  const weighted = pool.map((entry) => {
    const r = mapRarityKey(entry.rarity);
    const boost = r === 'mythic' ? floorBoost * 0.45 : r === 'legendary' ? floorBoost * 0.7 : 0;
    return { entry, weight: Math.max(1, entry.weight + boost) };
  });

  const pickedEntries: GachaPoolEntry[] = [];
  const usedIds = new Set<string>();
  const guaranteeHigh =
    Boolean(opts?.forceHighRarity) ||
    st.pityCounter >= PITY_THRESHOLD - 1 ||
    st.totalDraws === 0;

  if (guaranteeHigh) {
    const highPool = weighted.filter((w) => isHighRarity(mapRarityKey(w.entry.rarity)));
    if (highPool.length > 0) {
      const firstHigh = pickWeighted(highPool).entry;
      pickedEntries.push(firstHigh);
      usedIds.add(firstHigh.id);
    }
  }

  while (pickedEntries.length < 3 && usedIds.size < weighted.length) {
    const remain = weighted.filter((w) => !usedIds.has(w.entry.id));
    if (remain.length === 0) break;
    const chosen = pickWeighted(remain).entry;
    pickedEntries.push(chosen);
    usedIds.add(chosen.id);
  }

  // Shuffle display order so guaranteed high-rarity card lands in a surprising slot
  for (let i = pickedEntries.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = pickedEntries[i];
    pickedEntries[i] = pickedEntries[j];
    pickedEntries[j] = tmp;
  }

  draftCounter += 1;
  const cards = pickedEntries.map((entry, idx) => resolveCandidateCard(sdk, entry, st, idx));
  return {
    draftId: \`draft_\${Date.now()}_\${draftCounter}\`,
    cards,
    rerollCount: opts?.rerollCount ?? 0,
    isPreview: Boolean(opts?.isPreview),
  };
}

export function applyPickedDraftCard(sdk: Jyx3Sdk, card: RolledGachaCard): string {
  const party = sdk.state.getParty();
  let detail = card.highlight || card.subtitle;

  switch (card.effectType) {
    case 'full_awaken': {
      const statAdd = card.effectValue || 24;
      const vitAdd = card.secondaryValue || 320;
      for (const m of party) {
        const maxHp = Math.min(9999, (m.maxHp || 100) + vitAdd);
        const maxMp = Math.min(9999, (m.maxMp || 100) + vitAdd);
        sdk.state.updateRole(m.characterId, {
          maxHp,
          hp: maxHp,
          maxMp,
          mp: maxMp,
          attack: Math.min(9999, (m.attack || 30) + statAdd),
          defence: Math.min(9999, (m.defence || 20) + statAdd),
        });
      }
      updateBuild((s) => {
        s.bonusCritPct += 15;
      });
      detail = \`全队攻防+\${statAdd}、血内+\${vitAdd}、永久暴击+15%\`;
      break;
    }

    case 'relic_unlock': {
      const targetId = card.resolvedTargetId;
      if (targetId) {
        const relic = getRelics().find((r) => r.id === targetId);
        let autoEquipped = false;
        updateBuild((s) => {
          s.unlockedRelics[targetId] = true;
          if (!s.equippedRelics.includes(targetId) && s.equippedRelics.length < MAX_EQUIPPED_RELICS) {
            s.equippedRelics.push(targetId);
            autoEquipped = true;
          }
        });
        detail = relic
          ? \`解锁秘宝【\${relic.name}】\${autoEquipped ? '（已自动装备）' : '（可在气运阁装配）'}\`
          : '已解锁秘境秘宝';
      } else {
        const lq = card.effectValue || 140;
        const atk = card.secondaryValue || 15;
        updateBuild((s) => { s.lingqi += lq; });
        for (const m of party) {
          sdk.state.updateRole(m.characterId, { attack: Math.min(9999, (m.attack || 30) + atk) });
        }
        detail = \`秘宝共鸣：灵气 +\${lq}、全队攻击 +\${atk}\`;
      }
      break;
    }

    case 'random_weapon':
    case 'random_manual': {
      if (card.resolvedTargetId) {
        sdk.state.addItem(card.resolvedTargetId, 1, false);
      }
      const bonusLq = card.effectValue || 40;
      if (bonusLq > 0) {
        updateBuild((s) => { s.lingqi += bonusLq; });
      }
      detail = \`获得【\${card.resolvedTargetName || card.title}】、灵气 +\${bonusLq}\`;
      break;
    }

    case 'random_teammate': {
      const bonusLq = card.effectValue || 35;
      updateBuild((s) => { s.lingqi += bonusLq; });
      for (const m of party) {
        const maxHp = Math.min(9999, (m.maxHp || 100) + 180);
        sdk.state.updateRole(m.characterId, {
          maxHp,
          hp: maxHp,
          attack: Math.min(9999, (m.attack || 30) + 16),
          defence: Math.min(9999, (m.defence || 20) + 12),
        });
      }
      detail = \`【\${card.resolvedTargetName || '侠客'}】传功助阵：全队生命+180、攻击+16、防御+12、灵气+\${bonusLq}\`;
      break;
    }

    case 'attack_aura': {
      const pct = card.effectValue || 18;
      updateBuild((s) => { s.bonusAttackPct += pct; });
      detail = \`本局全队招式增伤永久 +\${pct}%\`;
      break;
    }

    case 'lifesteal_aura': {
      const pct = card.effectValue || 12;
      updateBuild((s) => { s.bonusLifestealPct += pct; });
      detail = \`本局全队吸血永久 +\${pct}%\`;
      break;
    }

    case 'crit_mastery': {
      const cPct = card.effectValue || 14;
      const cMult = card.secondaryValue || 0.2;
      updateBuild((s) => {
        s.bonusCritPct += cPct;
        s.bonusCritMult = Number((s.bonusCritMult + cMult).toFixed(2));
      });
      detail = \`永久暴击 +\${cPct}%、暴击倍率 +\${cMult}×\`;
      break;
    }

    case 'lingqi_jackpot': {
      const lq = card.effectValue || 160;
      const silver = card.secondaryValue || 600;
      updateBuild((s) => { s.lingqi += lq; });
      sdk.state.setSilver(sdk.state.getSilver() + silver);
      detail = \`秘境灵气 +\${lq}、银两 +\${silver}\`;
      break;
    }

    case 'team_vitality': {
      const hpAdd = card.effectValue || 220;
      const mpAdd = card.secondaryValue || 180;
      for (const m of party) {
        const maxHp = Math.min(9999, (m.maxHp || 100) + hpAdd);
        const maxMp = Math.min(9999, (m.maxMp || 100) + mpAdd);
        sdk.state.updateRole(m.characterId, { maxHp, hp: maxHp, maxMp, mp: maxMp });
      }
      detail = \`全队生命上限 +\${hpAdd}、内力上限 +\${mpAdd} 并回满\`;
      break;
    }

    case 'team_might': {
      const atkAdd = card.effectValue || 18;
      const defAdd = card.secondaryValue || 14;
      for (const m of party) {
        sdk.state.updateRole(m.characterId, {
          attack: Math.min(9999, (m.attack || 30) + atkAdd),
          defence: Math.min(9999, (m.defence || 20) + defAdd),
        });
      }
      detail = \`全队攻击 +\${atkAdd}、防御 +\${defAdd}\`;
      break;
    }

    case 'team_speed': {
      const qgAdd = card.effectValue || 18;
      const mvAdd = Math.max(0, Math.round(card.secondaryValue || 1));
      for (const m of party) {
        sdk.state.updateRole(m.characterId, {
          qinggong: Math.min(999, (m.qinggong || 30) + qgAdd),
        });
      }
      if (mvAdd > 0) {
        updateBuild((s) => { s.bonusMove += mvAdd; });
      }
      detail = \`全队轻功 +\${qgAdd}\${mvAdd > 0 ? \`、移动距离 +\${mvAdd} 格\` : ''}\`;
      break;
    }
  }

  playModCue(sdk, ROGUE_SFX.select);
  sdk.state.appendLog(\`【天命三选一】择定「\${card.title}」：\${detail}\`);
  sdk.state.toast(\`天命已定【\${card.title}】：\${detail}\`, 'success');
  updateRecords((r) => { r.totalDraws += 1; });
  return detail;
}

export function updatePityAfterRoll(cards: RolledGachaCard[]): void {
  const hitHigh = cards.some((c) => isHighRarity(c.rarity));
  updateBuild((s) => {
    s.totalDraws += 1;
    s.pityCounter = hitHigh ? 0 : s.pityCounter + 1;
  });
}
`,

  'apis/fortune': `import type { Jyx3Sdk } from 'jyx3';
import {
  getBlessingCost,
  getBlessings,
  getBuildState,
  getRecords,
  getRelics,
  MAX_EQUIPPED_RELICS,
  updateBuild,
} from '../shared/rogueData';
import { playModCue, ROGUE_SFX } from '../shared/rogueAudio';
import {
  applyPickedDraftCard,
  GACHA_DRAW_COST,
  getRerollCost,
  rollThreeFateCards,
  updatePityAfterRoll,
} from '../shared/rogueGacha';

export function registerFortuneApis(sdk: Jyx3Sdk) {
  const openFortunePavilion = (tabId?: string) => {
    sdk.ui.openPanel('roguelike_hub', tabId ? { tab: tabId } : {});
    return true;
  };

  const drawFortuneCards = () => {
    const inGame = sdk.state.getParty().length > 0;
    const st = getBuildState();

    if (!inGame) {
      const draft = rollThreeFateCards(sdk, st, { isPreview: true, forceHighRarity: true });
      updateBuild((s) => { s.activeDraft = draft; });
      sdk.ui.refreshPanel();
      return true;
    }

    if (st.freeDraws > 0) {
      const draft = rollThreeFateCards(sdk, st, { isPreview: false });
      updateBuild((s) => {
        s.freeDraws = Math.max(0, s.freeDraws - 1);
        s.activeDraft = draft;
      });
      updatePityAfterRoll(draft.cards);
      sdk.ui.refreshPanel();
      return true;
    }

    if (st.lingqi < GACHA_DRAW_COST) {
      sdk.state.toast(\`秘境灵气不足（启签需消耗 \${GACHA_DRAW_COST} 灵气）\`, 'warn');
      return false;
    }

    const draft = rollThreeFateCards(sdk, st, { isPreview: false });
    updateBuild((s) => {
      s.lingqi -= GACHA_DRAW_COST;
      s.activeDraft = draft;
    });
    updatePityAfterRoll(draft.cards);
    sdk.ui.refreshPanel();
    return true;
  };

  const openFortuneGacha = () => {
    const inGame = sdk.state.getParty().length > 0;
    const st = getBuildState();
    const hasPending = Boolean(st.activeDraft && !st.activeDraft.pickedCardId && st.activeDraft.isPreview === !inGame);

    if (!hasPending) {
      if (!inGame) {
        const draft = rollThreeFateCards(sdk, st, { isPreview: true, forceHighRarity: true });
        updateBuild((s) => { s.activeDraft = draft; });
      } else if (st.freeDraws > 0 || st.lingqi >= GACHA_DRAW_COST) {
        drawFortuneCards();
      } else {
        updateBuild((s) => { s.activeDraft = null; });
      }
    }

    sdk.ui.openPanel('roguelike_gacha', {});
    return true;
  };

  const pickFortuneCard = (cardId: string) => {
    const st = getBuildState();
    const draft = st.activeDraft;
    if (!draft) return false;
    const card = draft.cards.find((c) => c.id === cardId);
    if (!card) return false;

    const inGame = sdk.state.getParty().length > 0;
    if (!inGame || draft.isPreview) {
      playModCue(sdk, ROGUE_SFX.select);
      updateBuild((s) => {
        s.activeDraft = null;
        s.lastPicked = {
          title: card.title,
          rarityLabel: card.rarityLabel,
          detail: \`[标题试抽演练] \${card.highlight || card.subtitle}（进入无名山谷后即刻生效）\`,
        };
      });
      sdk.state.toast(\`试抽择定【\${card.title}】！进入无名山谷后可正式领取天命\`, 'info');
      sdk.ui.refreshPanel();
      return true;
    }

    const detail = applyPickedDraftCard(sdk, card);
    updateBuild((s) => {
      s.activeDraft = null;
      s.lastPicked = { title: card.title, rarityLabel: card.rarityLabel, detail };
    });
    sdk.ui.refreshPanel();
    return true;
  };

  const rerollFortuneCards = () => {
    const inGame = sdk.state.getParty().length > 0;
    const st = getBuildState();
    const cur = st.activeDraft;
    const cost = getRerollCost(cur);

    if (inGame && cost > 0 && st.lingqi < cost) {
      sdk.state.toast(\`灵气不足，逆天改命需消耗 \${cost} 灵气\`, 'warn');
      return false;
    }

    const nextDraft = rollThreeFateCards(sdk, st, {
      rerollCount: (cur?.rerollCount ?? 0) + 1,
      isPreview: !inGame,
      forceHighRarity: !inGame,
    });
    updateBuild((s) => {
      if (inGame && cost > 0) s.lingqi -= cost;
      s.activeDraft = nextDraft;
    });
    playModCue(sdk, ROGUE_SFX.reroll);
    sdk.state.toast(inGame ? \`逆天改命！消耗 \${cost} 灵气重演三道天命\` : '重演三道天命（试抽演练）', 'info');
    sdk.ui.refreshPanel();
    return true;
  };

  const addRoguelikeLingqi = (amount: number, reason?: string) => {
    const delta = Math.floor(Number(amount) || 0);
    if (delta === 0) return getBuildState().lingqi;
    const st = updateBuild((s) => { s.lingqi = Math.max(0, s.lingqi + delta); });
    if (delta > 0) playModCue(sdk, ROGUE_SFX.pray);
    if (reason) {
      sdk.state.toast(\`\${reason}（灵气 \${delta > 0 ? '+' : ''}\${delta}）\`, delta > 0 ? 'success' : 'info');
    }
    sdk.ui.refreshPanel();
    return st.lingqi;
  };

  const prayRoguelikeBlessing = (kind: string) => {
    const party = sdk.state.getParty();
    if (party.length === 0) return sdk.state.toast('请先进入游戏后再进行气运祈福', 'warn'), false;
    const def = getBlessings().find((b) => b.id === kind);
    if (!def) return sdk.state.toast(\`未知祈福类型：\${kind}\`, 'warn'), false;

    const st = getBuildState();
    const curLv = st.blessings[def.id] ?? 0;
    if (curLv >= def.maxLevel) return sdk.state.toast(\`【\${def.name}】已臻圆满！\`, 'info'), false;
    const cost = getBlessingCost(def, curLv);
    if (st.lingqi < cost) return sdk.state.toast(\`秘境灵气不足（需要 \${cost} 灵气）\`, 'warn'), false;

    updateBuild((s) => {
      s.lingqi -= cost;
      s.blessings[def.id] = curLv + 1;
    });

    if (def.id === 'vitality') {
      const hpAdd = def.bonusValue || 150;
      const mpAdd = def.secondaryBonus || 120;
      for (const m of party) {
        const maxHp = Math.min(9999, (m.maxHp || 100) + hpAdd);
        const maxMp = Math.min(9999, (m.maxMp || 100) + mpAdd);
        sdk.state.updateRole(m.characterId, { maxHp, hp: maxHp, maxMp, mp: maxMp });
      }
    } else if (def.id === 'might') {
      const atkAdd = def.bonusValue || 12;
      const defAdd = def.secondaryBonus || 10;
      for (const m of party) {
        sdk.state.updateRole(m.characterId, {
          attack: Math.min(9999, (m.attack || 30) + atkAdd),
          defence: Math.min(9999, (m.defence || 20) + defAdd),
        });
      }
    }

    playModCue(sdk, ROGUE_SFX.pray);
    sdk.state.appendLog(\`气运祈福：【\${def.name}】提升至 Lv.\${curLv + 1}\`);
    sdk.state.toast(\`祈福成功：【\${def.name}】Lv.\${curLv + 1}\`, 'success');
    sdk.ui.refreshPanel();
    return true;
  };

  const toggleRoguelikeRelic = (relicId: string) => {
    if (sdk.state.getParty().length === 0) return sdk.state.toast('请先进入游戏后再配置秘宝', 'warn'), false;
    const relic = getRelics().find((r) => r.id === relicId);
    if (!relic) return sdk.state.toast(\`未知秘宝：\${relicId}\`, 'warn'), false;

    const st = getBuildState();
    const eqIdx = st.equippedRelics.indexOf(relic.id);
    if (eqIdx >= 0) {
      updateBuild((s) => s.equippedRelics.splice(eqIdx, 1));
      playModCue(sdk, ROGUE_SFX.hover);
      sdk.state.toast(\`已卸下秘宝【\${relic.name}】\`, 'info');
      sdk.ui.refreshPanel();
      return true;
    }
    if (st.equippedRelics.length >= MAX_EQUIPPED_RELICS) {
      sdk.state.toast(\`最多同时装备 \${MAX_EQUIPPED_RELICS} 件秘宝，请先卸下一件\`, 'warn');
      return false;
    }
    if (!st.unlockedRelics[relic.id] && st.lingqi < relic.cost) {
      sdk.state.toast(\`秘境灵气不足（解锁需要 \${relic.cost} 灵气）\`, 'warn');
      return false;
    }

    updateBuild((s) => {
      if (!s.unlockedRelics[relic.id]) {
        s.lingqi -= relic.cost;
        s.unlockedRelics[relic.id] = true;
        sdk.state.appendLog(\`解锁肉鸽秘宝：【\${relic.name}】\`);
      }
      s.equippedRelics.push(relic.id);
    });
    playModCue(sdk, ROGUE_SFX.equip);
    sdk.state.toast(\`已装备秘宝【\${relic.name}】！将在下场战斗生效\`, 'success');
    sdk.ui.refreshPanel();
    return true;
  };

  const claimRoguelikeMilestone = () => {
    if (sdk.state.getParty().length === 0) return sdk.state.toast('请先进入游戏后再领取秘境补给', 'warn'), false;
    if (getBuildState().claimedMilestone) return sdk.state.toast('本局已领取过跨周目秘境补给', 'info'), false;
    const bonus = 80 + getRecords().bestFloor * 15;
    updateBuild((s) => { s.lingqi += bonus; s.claimedMilestone = true; });
    sdk.state.setSilver(sdk.state.getSilver() + 500);
    playModCue(sdk, ROGUE_SFX.select);
    sdk.state.appendLog(\`领取秘境气运补给：灵气 +\${bonus}，银两 +500\`);
    sdk.state.toast(\`已领取秘境补给：灵气 +\${bonus}、银两 +500！\`, 'success');
    sdk.ui.refreshPanel();
    return true;
  };

  sdk.api.register('OpenFortunePavilion', openFortunePavilion, '打开自定义 UI 面板「无名谷 · 秘境气运阁」');
  sdk.api.register('OpenFortuneGacha', openFortuneGacha, '开启三选一抽卡祭坛「无名谷 · 天命三选一」');
  sdk.api.register('DrawFortuneCards', drawFortuneCards, '消耗免费次数或灵气抽取一组三选一天命卡牌');
  sdk.api.register('PickFortuneCard', pickFortuneCard, '从当前三选一抽卡结果中择定并领取指定卡牌奖励');
  sdk.api.register('RerollFortuneCards', rerollFortuneCards, '消耗灵气逆天改命，重抽当前三张天命卡牌');
  sdk.api.register('AddRoguelikeLingqi', addRoguelikeLingqi, '增减当前局内的秘境灵气并返回余额');
  sdk.api.register('PrayRoguelikeBlessing', prayRoguelikeBlessing, '消耗秘境灵气执行一次气运祈福强化全队');
  sdk.api.register('ToggleRoguelikeRelic', toggleRoguelikeRelic, '解锁、装备或卸下指定肉鸽秘宝（最多 3 件）');
  sdk.api.register('ClaimRoguelikeMilestone', claimRoguelikeMilestone, '按跨存档最高层数领取本局秘境补给');

  sdk.console.register(
    'fortune',
    (args) => {
      if (args[0] === 'lingqi') {
        const amt = Number(args[1]) || 100;
        return \`已发放秘境灵气 +\${amt}，当前余额：\${addRoguelikeLingqi(amt, '控制台赐福')}\`;
      }
      if (args[0] === 'gacha' || args[0] === 'draw') {
        openFortuneGacha();
        return { handled: true, closeConsole: true, message: '已开启「无名谷 · 天命三选一」抽卡祭坛' };
      }
      openFortunePavilion(args[0]);
      return { handled: true, closeConsole: true, message: '已打开「无名谷 · 秘境气运阁」' };
    },
    { usage: 'fortune [blessings|relics|records|gacha | lingqi <数量>]', description: '打开秘境气运阁、天命抽卡或发放测试灵气' }
  );

  sdk.console.register(
    'gacha',
    () => {
      openFortuneGacha();
      return { handled: true, closeConsole: true, message: '已开启「无名谷 · 天命三选一」' };
    },
    { usage: 'gacha', description: '立即开启三选一抽卡祭坛' }
  );
}
`,

  'rules/rogueRules': `import type { Jyx3Sdk } from 'jyx3';
import {
  getBuildState,
  getBuildSummary,
  getEquippedRelics,
  updateBuild,
  updateRecords,
} from '../shared/rogueData';

export function registerRogueRules(sdk: Jyx3Sdk) {
  // 1. 轻功机动类秘宝与天命加速
  sdk.hook('rpg.getMovePoints', (ctx, next) => {
    const base = next(ctx);
    if (ctx.unit?.team !== 'player') return base;
    const bonus = getBuildSummary(getBuildState()).moveBonus;
    return base + bonus;
  }, { id: 'rogue_move_bonus', priority: 10 });

  // 2. 突破经典 999 属性上限，支持肉鸽高层成长至 9999
  sdk.hook('rpg.limitAttrs', ({ role }) => {
    const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v || min));
    const maxHp = clamp(role.maxHp, 1, 9999);
    const maxMp = clamp(role.maxMp, 0, 9999);
    return {
      ...role,
      maxHp,
      maxMp,
      hp: Math.min(maxHp, Math.max(0, role.hp || 0)),
      mp: Math.min(maxMp, Math.max(0, role.mp || 0)),
      attack: clamp(role.attack, 1, 9999),
      defence: clamp(role.defence, 0, 9999),
    };
  }, { id: 'rogue_uncap_attrs', priority: 5 });

  // 3. 战棋开局注入已装备秘宝 Buff
  sdk.hook('battle.onInit', (ctx, next) => {
    const equipped = getEquippedRelics(getBuildState());
    if (equipped.length > 0) {
      for (const u of ctx.state.units) {
        if (u.team === 'player') {
          for (const relic of equipped) sdk.battle.setBuff(u.unitId, relic.buffId, 1);
        }
      }
      sdk.battle.addLog(\`【秘境气运阁】秘宝生效：\${equipped.map((r) => r.name).join('、')}\`);
    }
    return next(ctx);
  }, { id: 'rogue_battle_init', priority: 10 });

  // 4. 伤害核心：增伤 + 暴击 + 吸血 + 反伤（秘宝表 + 天命抽卡永久加成共同驱动）
  sdk.hook('battle.calcSkillDamage', (ctx, next) => {
    const res = next(ctx);
    if (!res || res.dodged || res.immune || (res.damage || 0) <= 0) return res;
    const summary = getBuildSummary(getBuildState());

    if (ctx.caster?.team === 'player') {
      if (summary.attackBonusPct > 0) {
        res.damage = Math.max(1, Math.floor((res.damage * (100 + summary.attackBonusPct)) / 100));
      }
      if (Math.floor(Math.random() * 100) + 1 <= summary.critPct) {
        res.damage = Math.max(1, Math.floor(res.damage * summary.critMult));
        res.popupText = \`会心 -\${res.damage}\`;
        res.popupTone = 'hurt';
        updateRecords((r) => { r.totalCrits += 1; });
      }
      if (summary.lifestealPct > 0) {
        res.lifestealHp = (res.lifestealHp ?? 0) + Math.max(1, Math.floor((res.damage * summary.lifestealPct) / 100));
      }
    }
    if (ctx.target?.team === 'player' && summary.reflectPct > 0) {
      res.reflectDamage = (res.reflectDamage ?? 0) + Math.max(1, Math.floor((res.damage * summary.reflectPct) / 100));
    }
    return res;
  }, { id: 'rogue_battle_damage', priority: 10 });

  // 5. 击杀敌方：灵气 +15，装备「extra_turn」类型秘宝时标记强制再动
  sdk.hook('battle.onUnitDeath', (ctx, next) => {
    if (ctx.unit?.team === 'enemy') {
      const st = updateBuild((s) => { s.lingqi += 15; });
      updateRecords((r) => { r.totalKills += 1; });
      if (ctx.killer?.team === 'player') {
        sdk.battle.addPopup(ctx.unit.col, ctx.unit.row, '灵气 +15', 'info');
        if (getBuildSummary(st).hasExtraTurn) {
          sdk.battle.setTag(ctx.killer.unitId, 'guhong_extra_turn', true);
        }
      }
    }
    return next(ctx);
  }, { id: 'rogue_on_kill', priority: 10 });

  // 6. 回合结束：「regen」类秘宝回血回内 + 「extra_turn」类秘宝触发额外回合
  sdk.hook('battle.onTurnEnd', (ctx, next) => {
    const res = next(ctx);
    if (!ctx.unit || ctx.unit.team !== 'player' || !ctx.unit.alive) return res;
    const summary = getBuildSummary(getBuildState());

    if (summary.regenHpPct > 0 || summary.regenMpPct > 0) {
      const target = (res.state?.units ?? ctx.state.units).find((u) => u.unitId === ctx.unit.unitId && u.alive);
      if (target) {
        const hpGain = summary.regenHpPct > 0 ? Math.max(1, Math.floor((target.role.maxHp * summary.regenHpPct) / 100)) : 0;
        const mpGain = summary.regenMpPct > 0 ? Math.max(1, Math.floor((target.role.maxMp * summary.regenMpPct) / 100)) : 0;
        target.role.hp = Math.min(target.role.maxHp, target.role.hp + hpGain);
        target.role.mp = Math.min(target.role.maxMp, target.role.mp + mpGain);
        if (hpGain > 0) sdk.battle.addPopup(target.col, target.row, \`不灭 +\${hpGain}\`, 'heal');
      }
    }
    if (sdk.battle.getTag(ctx.unit.unitId, 'guhong_extra_turn')) {
      sdk.battle.setTag(ctx.unit.unitId, 'guhong_extra_turn', null);
      res.extraTurnUnitId = ctx.unit.unitId;
      sdk.battle.addPopup(ctx.unit.col, ctx.unit.row, '孤鸿连斩·再动!', 'info');
      sdk.battle.addLog(\`\${ctx.unit.role.name} 触发【孤鸿连斩】，获得额外行动回合！\`);
    }
    return res;
  }, { id: 'rogue_turn_end', priority: 10 });

  // 7. 战棋胜利：按层数追加灵气 + 获赠 1 次免费「天命三选一」启签机缘
  sdk.hook('battle.onVictoryRewards', (ctx, next) => {
    const res = next(ctx);
    const nextFloor = sdk.state.getFlagInt('Level') + 1;
    const gain = 50 + nextFloor * 10;
    const st = updateBuild((s) => {
      s.lingqi += gain;
      s.freeDraws += 1;
    });
    updateRecords((r) => { r.totalWins += 1; r.bestFloor = Math.max(r.bestFloor, nextFloor); });
    res.logs = [
      ...(res.logs ?? []),
      \`【秘境气运阁】斩获秘境灵气 +\${gain}（当前共 \${st.lingqi}），并获赠 1 次免费「天命三选一」启签机缘！\`,
    ];
    return res;
  }, { id: 'rogue_victory_lingqi', priority: 10 });

  // 8. 北丑发放神兵/秘笈时追加共鸣灵气
  sdk.hook('bridge.addItem', (ctx, next) => {
    if (ctx.itemId >= 39 && ctx.itemId <= 123 && ctx.count > 0) {
      updateBuild((s) => { s.lingqi += 20; });
      sdk.state.appendLog('获得神兵/秘笈共鸣，秘境灵气 +20');
    }
    return next(ctx);
  }, { id: 'rogue_loot_resonance', priority: 5 });
}
`,

  'ui/gachaAltar': `import type { CustomPanelAction, CustomPanelDraftCard, CustomPanelWidget, Jyx3Sdk } from 'jyx3';
import { getBuildState } from '../shared/rogueData';
import { DRAFT_SFX_CONFIG, ROGUE_SFX } from '../shared/rogueAudio';
import { GACHA_DRAW_COST, getRerollCost, PITY_THRESHOLD } from '../shared/rogueGacha';

export function registerGachaAltarUi(sdk: Jyx3Sdk) {
  sdk.ui.panel('roguelike_gacha', () => {
    const inGame = sdk.state.getParty().length > 0;
    const st = getBuildState();
    const curFloor = sdk.state.getFlagInt('Level') + 1;
    const draft = st.activeDraft;
    const remainPity = Math.max(1, PITY_THRESHOLD - st.pityCounter);
    const rerollCost = getRerollCost(draft);
    const canDrawAgain = !inGame || st.freeDraws > 0 || st.lingqi >= GACHA_DRAW_COST;

    const widgets: CustomPanelWidget[] = [];

    if (draft && draft.cards.length > 0) {
      const draftCards: CustomPanelDraftCard[] = draft.cards.map((c) => ({
        id: c.id,
        title: c.title,
        subtitle: c.subtitle,
        category: c.category,
        rarity: c.rarity,
        rarityLabel: c.rarityLabel,
        glyph: c.glyph,
        itemIconId: c.itemIconId,
        portraitId: c.portraitId,
        highlight: c.highlight,
        description: c.description,
        flavor: c.flavor,
        tags: c.tags,
        cardBackTitle: '天命',
        action: {
          id: \`pick_\${c.id}\`,
          label: draft.isPreview ? '✦ 试择此签' : '✦ 择此天命',
          actionApi: 'PickFortuneCard',
          actionArgs: [c.id],
          tone: 'gold',
          sfx: ROGUE_SFX.select,
        },
      }));

      widgets.push({
        kind: 'cardDraft',
        draftId: draft.draftId,
        prompt: draft.isPreview
          ? '天命祭坛试演 · 轻点卡背翻阅机缘'
          : \`第 \${curFloor} 层天命降临 · 三道机缘择一而行\`,
        hint: draft.isPreview
          ? '当前处于标题试抽演练，点击卡背可体验翻牌特效与古风音效；进入无名山谷后即享正式加成。'
          : '每张天命皆藏奇缘，可逐张轻点揭封或一键全揭；择定后即刻铭刻于本局战阵。',
        revealMode: 'flip',
        revealAllLabel: '一键全揭',
        cardBackTitle: '天命',
        selectedCardId: draft.pickedCardId,
        sfx: DRAFT_SFX_CONFIG,
        cards: draftCards,
      });
    } else {
      if (st.lastPicked) {
        widgets.push({
          kind: 'banner',
          title: \`天命已定 · 【\${st.lastPicked.rarityLabel}】\${st.lastPicked.title}\`,
          subtitle: st.lastPicked.detail,
          badge: '已收入囊中',
          tone: 'gold',
        });
      }
      widgets.push({
        kind: 'banner',
        title: canDrawAgain ? '天命祭坛蓄势待发' : '秘境灵气暂未充盈',
        subtitle: !inGame
          ? '可随时再次启坛试抽，体验三选一翻牌特效与古风器乐音效。'
          : st.freeDraws > 0
            ? \`当前尚余 \${st.freeDraws} 次免费启签机缘，立即再启三道天命！\`
            : st.lingqi >= GACHA_DRAW_COST
              ? \`可消耗 \${GACHA_DRAW_COST} 秘境灵气再启天命（距传说/绝世保底尚余 \${remainPity} 抽）。\`
              : \`每次启签需消耗 \${GACHA_DRAW_COST} 灵气，击杀强敌或通关层数即可充盈灵气并获赠免费抽签。\`,
        badge: st.freeDraws > 0 ? \`免费×\${st.freeDraws}\` : \`灵气 \${st.lingqi}\`,
        tone: canDrawAgain ? 'crimson' : 'violet',
        action: {
          id: 'draw_next_cards',
          label: !inGame
            ? '✦ 再试一抽'
            : st.freeDraws > 0
              ? \`✦ 免费启签 (余\${st.freeDraws})\`
              : \`✦ 消耗 \${GACHA_DRAW_COST} 灵气启签\`,
          actionApi: 'DrawFortuneCards',
          tone: 'gold',
          disabled: !canDrawAgain,
        },
      });
    }

    const footerActions: CustomPanelAction[] = [];
    if (draft && !draft.pickedCardId) {
      footerActions.push({
        id: 'reroll_fate_cards',
        label: draft.isPreview
          ? '↻ 重演三签（免费试抽）'
          : \`↻ 逆天改命（消耗 \${rerollCost} 灵气）\`,
        actionApi: 'RerollFortuneCards',
        tone: 'secondary',
        disabled: !draft.isPreview && st.lingqi < rerollCost,
      });
    } else if (canDrawAgain) {
      footerActions.push({
        id: 'footer_draw_again',
        label: !inGame
          ? '✦ 再启天命试抽'
          : st.freeDraws > 0
            ? \`✦ 再启一签（免费×\${st.freeDraws}）\`
            : \`✦ 再启一签（\${GACHA_DRAW_COST}灵气）\`,
        actionApi: 'DrawFortuneCards',
        tone: 'gold',
      });
    }

    footerActions.push({
      id: 'back_to_pavilion',
      label: '返回气运阁',
      actionApi: 'OpenFortunePavilion',
      tone: 'secondary',
    });

    return {
      id: 'roguelike_gacha',
      title: '无名谷 · 天命三选一',
      subtitle: draft?.isPreview
        ? '玄墨鎏金祭坛 · 标题试抽演练模式（音效与卡池均由本 MOD 工程独立驱动）'
        : \`玄墨鎏金祭坛 · 每满 \${PITY_THRESHOLD} 抽必现传说或绝世机缘（当前距保底 \${remainPity} 抽）\`,
      theme: 'ritual',
      seal: '天命',
      size: 'xl',
      headerBadges: [
        { label: '秘境灵气', value: String(st.lingqi), color: '#7DD3FC' },
        {
          label: '启签机缘',
          value: !inGame ? '试抽演练' : st.freeDraws > 0 ? \`免费×\${st.freeDraws}\` : \`\${GACHA_DRAW_COST}灵气\`,
          color: '#F5C451',
        },
        { label: '天命保底', value: \`\${st.pityCounter}/\${PITY_THRESHOLD}\`, color: '#FF8575' },
      ],
      widgets,
      footerHint: draft
        ? '提示：关闭祭坛不会丢失当前三张天命签，可随时先查看侠客或背包后再回来抉择。'
        : '提示：可在编辑器「数据配置 → 天命抽签卡池」自由增改卡牌，或在 assets/audio/ 替换专属音效。',
      footerActions,
    };
  }, { id: 'rogue_gacha_panel' });
}
`,

  'ui/fortunePavilion': `import type { CustomPanelCardItem, Jyx3Sdk } from 'jyx3';
import {
  getBlessingCost,
  getBlessingGlyph,
  getBlessings,
  getBuildState,
  getBuildSummary,
  getEquippedRelics,
  getRecords,
  getRelicGlyph,
  getRelics,
  hasRelic,
  mapRarityKey,
  MAX_EQUIPPED_RELICS,
} from '../shared/rogueData';
import { ROGUE_SFX } from '../shared/rogueAudio';
import { GACHA_DRAW_COST } from '../shared/rogueGacha';

export function registerFortuneUi(sdk: Jyx3Sdk) {
  // 1. 宣纸水墨画卷 3 标签页自定义面板「无名谷 · 秘境气运阁」
  sdk.ui.panel('roguelike_hub', () => {
    const inGame = sdk.state.getParty().length > 0;
    const st = getBuildState();
    const summary = getBuildSummary(st);
    const rec = getRecords();
    const curFloor = sdk.state.getFlagInt('Level') + 1;
    const bonusLingqi = 80 + rec.bestFloor * 15;
    const blessings = getBlessings();
    const relics = getRelics();

    const blessingCards: CustomPanelCardItem[] = blessings.map((def) => {
      const lv = st.blessings[def.id] ?? 0;
      const maxed = lv >= def.maxLevel;
      const cost = getBlessingCost(def, lv);
      return {
        id: def.id,
        title: def.name,
        subtitle: def.subtitle,
        description: def.description,
        glyph: getBlessingGlyph(def),
        rarity: lv >= def.maxLevel ? 'legendary' : lv >= 3 ? 'epic' : lv >= 1 ? 'rare' : 'common',
        level: lv,
        maxLevel: def.maxLevel,
        badge: maxed ? '已臻圆满' : \`Lv.\${lv}/\${def.maxLevel}\`,
        active: lv > 0,
        tags: maxed ? ['境界圆满'] : [\`消耗 \${cost} 灵气\`, '全队即时生效'],
        meta: maxed ? '气运已达绝巅' : \`下境需 \${cost} 灵气\`,
        action: {
          id: \`pray_\${def.id}\`,
          label: maxed ? '已圆满' : inGame ? \`祈福 · \${cost}灵气\` : '入谷后开启',
          actionApi: 'PrayRoguelikeBlessing',
          actionArgs: [def.id],
          tone: maxed ? 'secondary' : 'gold',
          disabled: !inGame || maxed || st.lingqi < cost,
        },
      };
    });

    const relicCards: CustomPanelCardItem[] = relics.map((r) => {
      const unlocked = Boolean(st.unlockedRelics[r.id]);
      const equipped = hasRelic(st, r.id);
      const slotsFull = summary.equippedCount >= MAX_EQUIPPED_RELICS;
      const [label, tone, disabled] = equipped
        ? ['卸下秘宝', 'danger' as const, !inGame]
        : unlocked
          ? ['铭刻装配', 'primary' as const, !inGame || slotsFull]
          : !inGame
            ? ['入谷后解锁', 'secondary' as const, true]
            : [\`解锁 · \${r.cost}灵气\`, 'gold' as const, st.lingqi < r.cost || slotsFull];
      return {
        id: r.id,
        title: r.name,
        subtitle: \`[\${r.rarity}] \${r.subtitle}\`,
        description: r.description,
        glyph: getRelicGlyph(r),
        rarity: mapRarityKey(r.rarity),
        rarityLabel: r.rarity,
        badge: equipped ? '已装配' : unlocked ? '已收录' : \`\${r.cost} 灵气\`,
        active: equipped,
        locked: !unlocked,
        tags: r.tags,
        meta: equipped ? '战棋开局自动生效' : unlocked ? '可随时切换装配' : '启封并装配至秘宝槽',
        action: {
          id: \`toggle_relic_\${r.id}\`,
          label,
          actionApi: 'ToggleRoguelikeRelic',
          actionArgs: [r.id],
          tone,
          disabled,
        },
      };
    });

    const gachaBtnLabel = !inGame
      ? '✦ 天命试抽 · 三选一'
      : st.activeDraft && !st.activeDraft.pickedCardId && !st.activeDraft.isPreview
        ? '✦ 继续抉择天命'
        : st.freeDraws > 0
          ? \`✦ 启坛抽签（免费×\${st.freeDraws}）\`
          : \`✦ 天命三选一（\${GACHA_DRAW_COST}灵气）\`;

    return {
      id: 'roguelike_hub',
      title: '无名谷 · 秘境气运阁',
      subtitle: '吐纳无名山谷灵气，祈福问道、铭刻秘宝，以千般构筑破尽江湖劫数。',
      theme: 'ink',
      seal: '气运',
      size: 'xl',
      openSfx: ROGUE_SFX.hover,
      activeTabId: inGame ? 'blessings' : 'records',
      headerBadges: [
        { label: '秘境灵气', value: String(st.lingqi), color: '#24718B' },
        { label: '秘宝', value: \`\${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`, color: '#7D3E8A' },
        {
          label: '天命签',
          value: st.freeDraws > 0 ? \`免费×\${st.freeDraws}\` : \`\${GACHA_DRAW_COST}灵气\`,
          color: '#A32E24',
        },
      ],
      tabs: [
        {
          id: 'blessings',
          title: '气运祈福',
          badge: \`Lv.\${summary.totalBlessLv}\`,
          widgets: [
            {
              kind: 'banner',
              title: inGame ? \`第 \${curFloor} 层试炼 · 武道气运加护\` : '无名山谷 · 秘境气运览胜',
              subtitle:
                st.freeDraws > 0 && inGame
                  ? \`谷中灵光乍现，尚有 \${st.freeDraws} 次免费「天命三选一」启签机缘，可择绝世顿悟、神兵或秘宝！\`
                  : '击杀强敌与破层皆可汇聚秘境灵气；除稳步祈福外，亦可启坛行「天命三选一」搏取奇缘。',
              badge: inGame ? \`第 \${curFloor} 层\` : '标题预览',
              tone: 'crimson',
              action: {
                id: 'banner_open_gacha',
                label: gachaBtnLabel,
                actionApi: 'OpenFortuneGacha',
                tone: 'gold',
              },
            },
            {
              kind: 'stats',
              columns: 4,
              items: [
                { label: '秘境灵气', value: String(st.lingqi), sub: '击杀+15 · 过关+50起', color: '#1F6F8B' },
                { label: '会心暴击', value: \`\${summary.critPct}%\`, sub: \`会心倍伤 \${summary.critMult}×\`, color: '#B83328' },
                {
                  label: '吸血 / 反伤',
                  value: \`\${summary.lifestealPct}% / \${summary.reflectPct}%\`,
                  sub: summary.attackBonusPct > 0 ? \`招式增伤 +\${summary.attackBonusPct}%\` : '攻守兼备构筑',
                  color: '#2A7A5B',
                },
                {
                  label: '秘宝槽位',
                  value: \`\${summary.equippedCount} / \${MAX_EQUIPPED_RELICS}\`,
                  sub: \`战棋移动 +\${summary.moveBonus} 格\`,
                  color: '#7A3E8C',
                },
              ],
            },
            {
              kind: 'progress',
              label: '本局气运修为',
              value: summary.totalBlessLv,
              max: summary.maxBlessLv,
              hint: \`祈福总境 \${summary.totalBlessLv} / \${summary.maxBlessLv}\`,
            },
            { kind: 'divider', label: '武道祈福' },
            { kind: 'cards', columns: 3, items: blessingCards },
          ],
        },
        {
          id: 'relics',
          title: '秘宝构筑',
          badge: \`\${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`,
          widgets: [
            {
              kind: 'banner',
              title: \`山谷奇珍秘宝（共收录 \${relics.length} 件 · 同时铭刻上限 \${MAX_EQUIPPED_RELICS} 件）\`,
              subtitle: '自由组合暴击、吸血、反伤、轻功、回气与孤鸿再动流派，亦可借「天命三选一」免费偶得秘宝。',
              badge: \`已铭刻 \${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`,
              tone: 'violet',
              action: {
                id: 'relics_open_gacha',
                label: '✦ 启坛寻宝',
                actionApi: 'OpenFortuneGacha',
                tone: 'primary',
              },
            },
            { kind: 'cards', columns: 3, items: relicCards },
          ],
        },
        {
          id: 'records',
          title: '无尽战绩',
          badge: \`最高\${rec.bestFloor}层\`,
          widgets: [
            {
              kind: 'banner',
              title: '无名谷 · 跨周目英雄录',
              subtitle: '历次闯谷战绩与天命机缘皆铭于青史，跨存档永久留存，并按最高层数赐予开局补给。',
              badge: '青史留名',
              tone: 'jade',
            },
            {
              kind: 'stats',
              columns: 4,
              items: [
                { label: '历史最高层', value: \`第 \${rec.bestFloor} 层\`, sub: '闯谷巅峰纪录', color: '#A66A1F' },
                { label: '累计胜场', value: \`\${rec.totalWins} 场\`, sub: '百战不殆', color: '#2A7A5B' },
                { label: '累计斩敌', value: \`\${rec.totalKills} 人\`, sub: '剑下伏诛', color: '#C45B24' },
                { label: '累计会心', value: \`\${rec.totalCrits} 次\`, sub: \`累计启签 \${rec.totalDraws} 次\`, color: '#B83328' },
              ],
            },
            { kind: 'divider', label: '周目传承补给' },
            {
              kind: 'list',
              items: [
                {
                  id: 'milestone_gift',
                  label: '领取本局秘境气运补给',
                  badge: st.claimedMilestone ? '本局已领' : '可领取',
                  description: \`按历史最高纪录（第 \${rec.bestFloor} 层）折算，即刻获赠 灵气 +\${bonusLingqi} 与 银两 +500。\`,
                  value: \`+\${bonusLingqi} 灵气\`,
                  action: {
                    id: 'claim_milestone',
                    label: st.claimedMilestone ? '已领取' : inGame ? '立即领取' : '入谷后领取',
                    actionApi: 'ClaimRoguelikeMilestone',
                    tone: 'gold',
                    disabled: !inGame || st.claimedMilestone,
                  },
                },
                {
                  id: 'open_count',
                  label: '累计踏入无名山谷',
                  description: '每一次重整旗鼓，皆为破境之始。',
                  value: \`\${rec.runsStarted} 次\`,
                },
              ],
            },
          ],
        },
      ],
      footerHint: inGame
        ? '每战克敌过层皆赠 1 次免费「天命三选一」启签机缘，秘宝与天命加成实时联动。'
        : '点击「天命试抽」可抢先体验三选一抽卡特效与古风音效。',
      footerActions: inGame
        ? [
            { id: 'footer_open_gacha', label: gachaBtnLabel, actionApi: 'OpenFortuneGacha', tone: 'gold' },
            {
              id: 'test_add_lingqi',
              label: '✦ 感应天地灵气 (+60)',
              actionApi: 'AddRoguelikeLingqi',
              actionArgs: [60, '感应天地灵气'],
              tone: 'secondary',
            },
          ]
        : [
            { id: 'title_preview_gacha', label: '✦ 天命试抽 · 三选一', actionApi: 'OpenFortuneGacha', tone: 'gold' },
          ],
    };
  }, { id: 'rogue_custom_panel' });

  // 2. 探索主 HUD / 战棋 HUD / 侠客面板 / 标题界面扩展
  sdk.hook('ui.getMainHudExtra', () => {
    const st = getBuildState();
    const s = getBuildSummary(st);
    const gachaLabel =
      st.activeDraft && !st.activeDraft.pickedCardId && !st.activeDraft.isPreview
        ? '✦ 天命三选一 · 待抉择'
        : st.freeDraws > 0
          ? \`✦ 天命三选一 (免费×\${st.freeDraws})\`
          : '✦ 天命三选一';
    return {
      difficultyBadge: \`第\${sdk.state.getFlagInt('Level') + 1}层 · 气运Lv.\${s.totalBlessLv}\`,
      statusText: \`灵气：\${st.lingqi} · 秘宝：\${s.equippedCount}/\${MAX_EQUIPPED_RELICS}\`,
      quickButtons: [
        { id: 'open_fortune_hub', label: '✦ 气运阁', actionApi: 'OpenFortunePavilion' },
        { id: 'open_fortune_gacha', label: gachaLabel, actionApi: 'OpenFortuneGacha' },
      ],
    };
  }, { id: 'rogue_main_hud' });

  sdk.hook('ui.getBattleHudExtra', () => {
    const st = getBuildState();
    const s = getBuildSummary(st);
    return {
      badges: [
        { label: '灵气', value: String(st.lingqi), color: '#38BDF8' },
        { label: '秘宝', value: \`\${s.equippedCount}件\`, color: '#E879F9' },
        { label: '暴击', value: \`\${s.critPct}%\`, color: '#FF7875' },
      ],
    };
  }, { id: 'rogue_battle_hud' });

  sdk.hook('ui.getRolePanelExtra', () => {
    const st = getBuildState();
    const s = getBuildSummary(st);
    const equipped = getEquippedRelics(st);
    const lines = [
      \`秘境灵气：<color=#24718B>\${st.lingqi}</color>（免费天命签：\${st.freeDraws} 次）\`,
      \`会心暴击：<color=#B83328>\${s.critPct}%</color>（倍率 \${s.critMult}×）\`,
      \`吸血 / 反伤：<color=#2A7A5B>\${s.lifestealPct}%</color> / <color=#C45B24>\${s.reflectPct}%</color>\`,
      ...(s.attackBonusPct > 0 ? [\`天命增伤：<color=#A66A1F>+\${s.attackBonusPct}%</color>\`] : []),
      \`已铭刻秘宝（\${equipped.length}/\${MAX_EQUIPPED_RELICS}）：\`,
      ...(equipped.length === 0
        ? ['• 尚未装配秘宝，前往「秘境气运阁」或「天命三选一」获取！']
        : equipped.map((r) => \`• <color=#A66A1F>\${r.name}</color>：\${r.subtitle}\`)),
    ];
    return {
      extraLines: [\`秘境灵气：<color=#24718B>\${st.lingqi}</color> · 暴击 <color=#B83328>\${s.critPct}%</color>\`],
      tabs: [{ id: 'rogue_build', title: '肉鸽构筑', lines }],
      actions: [
        { id: 'open_hub_from_role', label: '✦ 打开秘境气运阁', actionApi: 'OpenFortunePavilion' },
        { id: 'open_gacha_from_role', label: '✦ 天命三选一', actionApi: 'OpenFortuneGacha' },
      ],
    };
  }, { id: 'rogue_role_panel' });

  sdk.hook('ui.getVersionBanner', () => ({
    text: \`无名谷无限肉鸽 · 秘境气运阁（历史最高第 \${getRecords().bestFloor} 层）\`,
    extraButtons: [
      { id: 'title_fortune_records', label: '秘境气运阁', actionApi: 'OpenFortunePavilion' },
    ],
  }), { id: 'rogue_title_banner' });
}
`,

  index: `import { defineMod } from 'jyx3';
import { registerFortuneApis } from './apis/fortune';
import { registerRogueRules } from './rules/rogueRules';
import {
  getBlessings,
  getGachaPool,
  getRelics,
  STARTER_FREE_DRAWS,
  STARTER_LINGQI,
  updateBuild,
  updateRecords,
} from './shared/rogueData';
import { registerFortuneUi } from './ui/fortunePavilion';
import { registerGachaAltarUi } from './ui/gachaAltar';

export default defineMod((sdk) => {
  const relicCount = getRelics().length;
  const blessingCount = getBlessings().length;
  const gachaCount = getGachaPool().length;
  sdk.log(
    \`[无限肉鸽核心扩展] 已加载：秘境气运阁 & 天命三选一（秘宝 \${relicCount} 件 / 祈福 \${blessingCount} 项 / 天命卡池 \${gachaCount} 张）\`
  );

  sdk.on('game.onNewGame', () => {
    const st = updateBuild((s) => {
      s.lingqi = STARTER_LINGQI;
      s.freeDraws = STARTER_FREE_DRAWS;
      s.activeDraft = null;
      s.lastPicked = undefined;
    });
    updateRecords((r) => { r.runsStarted += 1; });
    sdk.state.appendLog(
      \`踏入无名山谷，感应秘境气运：获赠初始灵气 \${st.lingqi} 点与 \${st.freeDraws} 次免费「天命三选一」启签机缘。\`
    );
    sdk.state.toast('气运阁与「天命三选一」已开启！点击左侧按钮启坛抽签（赠送免费×1）', 'success');
  });

  registerFortuneApis(sdk);
  registerRogueRules(sdk);
  registerFortuneUi(sdk);
  registerGachaAltarUi(sdk);
});
`,

  'events/init': `import type { StoryContext } from 'jyx3';

export async function run(ctx: StoryContext) {
  await ctx.talk(0, '唔。。。好困。。。。咦，这里是什么地方？');
}
`,

  'events/wumingshangu': `import type { DynamicBattleEnemySpec, StoryContext } from 'jyx3';

export async function Start(ctx: StoryContext) {
  await ctx.sceneApi.callOnce('FirstTimeAccessScene', async () => {
    await ctx.talk(0, '唔。。。好困。。。。咦，这里是什么地方？');
    await ctx.talk(0, '前面好像有人的样子，去问问看吧。。。');
    ctx.addHpWithoutHint(0, 300);
    ctx.sceneApi.setActive('NPC/Beichou', false);
  });
}

export async function Exit(_ctx: StoryContext) {}

function generateEnemy(ctx: StoryContext, level: number): DynamicBattleEnemySpec {
  let roleId = ctx.randomInt(1, 76);
  let cfg = ctx.getRoleConfig?.(roleId);
  for (let guard = 0; cfg && cfg.level > level + 3 && guard < 120; guard++) {
    roleId = ctx.randomInt(1, 76);
    cfg = ctx.getRoleConfig?.(roleId);
  }

  let curLv = cfg?.level ?? 1;
  let maxHp = cfg?.maxHp ?? 120;
  let maxMp = cfg?.maxMp ?? 80;
  const skills = (cfg?.skills ?? []).map((s) => ({ ...s }));

  for (const targetLv = Math.min(level, 30); curLv < targetLv; curLv++) {
    maxHp = Math.min(999, maxHp + 30);
    maxMp = Math.min(999, maxMp + 20);
  }

  for (let i = 0; i < Math.floor(level / 10) && skills.length < 10; i++) {
    const skillId = ctx.randomInt(0, 92);
    if (skillId !== 75 && skillId !== 76 && !skills.some((s) => s.skillId === String(skillId))) {
      skills.push({ skillId: String(skillId), level: 1 });
    }
  }

  const targetSkillLv = Math.min(10, Math.max(1, Math.floor((level * 25) / 100) + 1));
  for (const sk of skills) {
    if (sk.level < targetSkillLv) sk.level = ctx.randomInt(sk.level, targetSkillLv);
  }
  return { characterId: String(roleId), level: curLv, maxHp, maxMp, skills };
}

function pickRandomTeammate(ctx: StoryContext, level: number): number {
  for (let i = 0; i < 100; i++) {
    const id = ctx.randomInt(1, 71);
    const cfg = ctx.getRoleConfig?.(id);
    if (!ctx.inTeam(id) && cfg && cfg.level < level && cfg.level >= level - 10) return id;
  }
  return ctx.randomInt(1, 71);
}

const autoSave = (ctx: StoryContext) => {
  ctx.autoSave();
  ctx.showToast('已自动存档..');
};

export async function NextBattle(ctx: StoryContext) {
  const level = ctx.sceneApi.getInt('Level');
  const enemyCount = Math.min(Math.floor(level / 4), 8) + 1;
  const enemies = Array.from({ length: enemyCount }, () => generateEnemy(ctx, level));

  const won = await ctx.tryBattleWithConfig({
    mapScene: \`Jyx2Battle_\${ctx.randomInt(0, 25)}\`,
    exp: 400 * (level + 1),
    music: 22,
    enemies,
  });
  if (!won) return ctx.dead();

  ctx.sceneApi.setInt('Level', level + 1);
  await ctx.talk(74, '噫唏嘘，来找吾领取汝之奖励！另赐天命一签，别忘启坛抽卡！');
  ctx.restTeam();
  ctx.sceneApi.setInt('Beichou', 2);
  ctx.sceneApi.setInt('Nanxian', 2);
  ctx.sceneApi.setInt('rndItem', ctx.randomInt(96, 123));
  ctx.sceneApi.setInt('rndBook', ctx.randomInt(39, 95));
  ctx.sceneApi.setInt('rndTeamMate', pickRandomTeammate(ctx, level));

  const potionCount = Math.min(Math.floor(level / 10), 2) + 1;
  for (let i = 0; i < potionCount; i++) ctx.addItem(ctx.randomInt(0, 36), 1);
  autoSave(ctx);
}

export async function TalkNanXian(ctx: StoryContext) {
  const flag = ctx.sceneApi.getInt('Nanxian');
  const roleId = 73;
  if (flag === 0) {
    await ctx.talk(roleId, '年轻人，你来了。');
    await ctx.talk(0, '这里是什么情况？');
    await ctx.talk(roleId, '这里是无名谷，这里的人都是被困在这里的，我们都是被困在这里的。');
    await ctx.talk(0, '那我们要怎么办？');
    await ctx.talk(roleId, '只有战斗胜利，才能获得出去的机会。');
    await ctx.talk(0, '额，为什么要战斗，我们的敌人是谁？');
    await ctx.talk(roleId, '一言难尽，你准备好了就来找我吧。旁边那个怪人也是跟我一起被困在这里的，不过一直嘟嘟囔囔不知道在说什么。。。');
    await ctx.talk(roleId, '或许他跟这个困境有什么关系也说不定…… ');
    await ctx.sceneApi.dark();
    ctx.sceneApi.setActive('NPC/Beichou', true);
    await ctx.sceneApi.light();
    ctx.sceneApi.setInt('Nanxian', 1);
  } else if (flag === 1) {
    const level = ctx.sceneApi.getInt('Level') + 1;
    await ctx.talk(roleId, \`当前是第 <color=red>\${level}</color> 层，你准备好了吗？\\n记住：每次挑战胜利将<color=red>自动存档</color>，不容反悔。\`);
    if (await ctx.showYesOrNoSelectPanel('开始下一场挑战？')) await NextBattle(ctx);
  } else if (flag === 2) {
    await ctx.talk(roleId, '先去找怪人领奖励吧!');
  }
}

export async function TalkBeichou(ctx: StoryContext) {
  const flag = ctx.sceneApi.getInt('Beichou');
  const roleId = 74;
  if (flag === 0) {
    await ctx.talk(roleId, '噫唏嘘！');
    await ctx.talk(0, '什么鬼……');
    await ctx.talk(roleId, '汝可在吾之前，不知道吾是谁？');
    await ctx.talk(0, '这个神经病看起来有点问题，我还是尽量少惹他吧。。。');
    await ctx.talk(roleId, '此间战斗仅可<color=red>自动进行</color>，最多上阵<color=red>6</color>名队友，好好规划汝之队伍！');
    await ctx.talk(roleId, '每完成一次战斗和奖励选择都会<color=red>自动存档</color>！所有来此大侠须直面人生，无法反悔！');
    await ctx.talk(0, '行吧，我试试看.. 还有什么么？');
    await ctx.talk(roleId, '噫唏嘘，危乎高哉！此间秘密不可语...');
    await ctx.talk(0, '看来还是先不要理这个怪人了……');
    ctx.sceneApi.setInt('Beichou', 1);
  } else if (flag === 1) {
    await ctx.talk(roleId, '噫唏嘘，危乎高哉！此间秘密不可语...');
    await ctx.talk(0, '还是先不要理这个怪人了……');
  } else if (flag === 2) {
    const rndItem = ctx.sceneApi.getInt('rndItem');
    const rndBook = ctx.sceneApi.getInt('rndBook');
    const rndTeamMate = ctx.sceneApi.getInt('rndTeamMate');
    const itemName = ctx.getItemName(rndItem);
    const bookName = ctx.getItemName(rndBook);
    const mateName = ctx.getRoleConfig?.(rndTeamMate)?.name ?? \`侠客\${rndTeamMate}\`;
    const level = ctx.sceneApi.getInt('Level');

    let ret = 3;
    if (level % 2 === 1) {
      ret = await ctx.showSelectPanel(roleId, '汝欲神兵、秘笈，还是队友？\\n选择后将<color=red>自动存档</color>，不容反悔。', [itemName, bookName, mateName, '再想想']);
    } else {
      do {
        ret = await ctx.showSelectPanel(roleId, '汝欲神兵、秘笈？\\n选择后将<color=red>自动存档</color>，不容反悔。', [itemName, bookName, '<color=grey>(暂不可选队友)</color>', '再想想']);
      } while (ret === 2);
    }

    if (ret === 0) ctx.addItem(rndItem, 1);
    else if (ret === 1) ctx.addItem(rndBook, 1);
    else if (ret === 2) ctx.join(rndTeamMate);
    else return;

    ctx.sceneApi.setInt('Beichou', 3);
    ctx.sceneApi.setInt('Nanxian', 1);
    autoSave(ctx);
    await ctx.callApi('OpenFortuneGacha');
  } else if (flag === 3) {
    await ctx.talk(roleId, '噫唏嘘，危乎高哉！此间秘密不可语...');
    await ctx.talk(0, '……');
  }
}
`,
};

export function applyRoguelikeTsScripts(mod: ModPackage): ModPackage {
  const next = {
    ...mod,
    preset: 'classic-wuxia' as const,
    entryScript: 'index',
    scripts: { ...ROGUELIKE_TS_SCRIPTS },
    customTables: structuredClone(ROGUELIKE_CUSTOM_TABLES),
  } as ModPackage & { luaScripts?: unknown; coreScripts?: unknown };
  delete next.luaScripts;
  delete next.coreScripts;
  return next;
}
