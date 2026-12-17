import type { CustomTableDef, ModPackage } from '../core/schema/modSchema';

/**
 * Abstract user-defined custom data tables showcased in `xiastart-roguelike` (无限肉鸽武侠 DEMO).
 * Editable in the Editor's unified「数据配置 → 自定义数据结构」spreadsheet view and read dynamically
 * at runtime via `jyx3.data.table('rogue_relics')` / `jyx3.data.table('rogue_blessings')`.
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
        description: '全队暴击率额外提升 <color=#FF7875>+22%</color>，触发暴击时伤害提升至 <color=#FFDB00>1.65倍</color>。',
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
        description: '每次招式命中敌人时，将造成伤害的 <color=#4ADE80>22%</color> 转化为自身生命回复。',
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
        description: '受到敌方招式攻击时，将 <color=#FB923C>25%</color> 的伤害以真气震荡反弹给攻击者。',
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
        description: '全队战棋移动距离永久 <color=#38BDF8>+2 格</color>，更容易抢占有利地形与集火位。',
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
        description: '我方每次行动结束时，自动调息回复 <color=#4ADE80>8% 生命</color> 与 <color=#60A5FA>6% 内力</color>。',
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
        tags: ['击杀再动', '不乱行动序'],
        description: '在战棋中击倒任意敌人后，本回合结束自动获得一次 <color=#E879F9>强制额外回合</color>（不打乱其他角色行动序）。',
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
        subtitle: '永久提升本局暴击率',
        baseCost: 40,
        stepCost: 25,
        maxLevel: 5,
        bonusValue: 8,
        secondaryBonus: 0,
        description: '每级提升全队 <color=#FF7875>+8%</color> 暴击率（最高 5 级，共 +40%）。',
      },
      {
        id: 'vitality',
        name: '气海祈福',
        subtitle: '立即提升全队生命与内力上限',
        baseCost: 45,
        stepCost: 30,
        maxLevel: 5,
        bonusValue: 150,
        secondaryBonus: 120,
        description: '每级立即为当前全队成员增加 <color=#4ADE80>+150 生命上限</color> 与 <color=#60A5FA>+120 内力上限</color> 并回满。',
      },
      {
        id: 'might',
        name: '战意祈福',
        subtitle: '立即强化全队攻击与防御',
        baseCost: 50,
        stepCost: 30,
        maxLevel: 5,
        bonusValue: 12,
        secondaryBonus: 10,
        description: '每级立即为当前全队成员增加 <color=#FB923C>+12 攻击</color> 与 <color=#38BDF8>+10 防御</color>。',
      },
    ],
  },
];

/**
 * Flagship TypeScript MOD Showcase for `xiastart-roguelike` (无限肉鸽武侠 DEMO).
 * Concise, idiomatic TypeScript with 100% gameplay & UI parity + live Custom Data Tables:
 * - `data/custom-tables.json`       — User-editable `rogue_relics` & `rogue_blessings` tables
 * - `scripts/index.ts`              — MOD entry point
 * - `scripts/shared/rogueData.ts`   — Reads custom tables via `jyx3.data.table(...)` + save/storage state
 * - `scripts/apis/fortune.ts`       — 5 custom APIs + `/fortune` console command
 * - `scripts/rules/rogueRules.ts`   — RPG & tactical battle hooks driven by custom table values
 * - `scripts/ui/fortunePavilion.ts` — 3-tab「无名谷 · 秘境气运阁」panel & HUD hooks
 * - `scripts/events/init.ts`        — Opening intro
 * - `scripts/events/wumingshangu.ts`— 无名山谷 Nanxian / Beichou endless loop
 */

export const ROGUELIKE_TS_SCRIPTS: Record<string, string> = {
  'shared/rogueData': `import { jyx3, type CustomTableRow } from 'jyx3';

export type RelicEffectType =
  | 'crit'
  | 'lifesteal'
  | 'reflect'
  | 'move'
  | 'regen'
  | 'extra_turn'
  | 'attack_pct';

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

export interface RogueBuildState {
  lingqi: number;
  initialized: boolean;
  claimedMilestone: boolean;
  blessings: Record<string, number>;
  unlockedRelics: Record<string, boolean>;
  equippedRelics: string[];
}

export interface RogueRecords {
  bestFloor: number;
  totalWins: number;
  totalKills: number;
  totalCrits: number;
  runsStarted: number;
}

export const MAX_EQUIPPED_RELICS = 3;
export const STARTER_LINGQI = 120;

const DEFAULT_RELICS: RelicDef[] = [
  { id: 'jianxin', name: '剑心通明', subtitle: '暴击流核心秘宝', rarity: '传说', cost: 60, buffId: '剑心', effectType: 'crit', effectValue: 22, secondaryValue: 1.65, tags: ['暴击+22%', '会心倍伤'],
    description: '全队暴击率额外提升 <color=#FF7875>+22%</color>，触发暴击时伤害提升至 <color=#FFDB00>1.65倍</color>。' },
  { id: 'xixue', name: '嗜血战意', subtitle: '续航反打秘宝', rarity: '史诗', cost: 70, buffId: '嗜血', effectType: 'lifesteal', effectValue: 22, secondaryValue: 0, tags: ['吸血22%', '高额回复'],
    description: '每次招式命中敌人时，将造成伤害的 <color=#4ADE80>22%</color> 转化为自身生命回复。' },
  { id: 'jinzhong', name: '金钟反震', subtitle: '护体反伤秘宝', rarity: '史诗', cost: 65, buffId: '金钟', effectType: 'reflect', effectValue: 25, secondaryValue: 0, tags: ['反伤25%', '前排克星'],
    description: '受到敌方招式攻击时，将 <color=#FB923C>25%</color> 的伤害以真气震荡反弹给攻击者。' },
  { id: 'shenxing', name: '神行无影', subtitle: '轻功机动秘宝', rarity: '稀有', cost: 55, buffId: '神行', effectType: 'move', effectValue: 2, secondaryValue: 0, tags: ['移动+2', '先手走位'],
    description: '全队战棋移动距离永久 <color=#38BDF8>+2 格</color>，更容易抢占有利地形与集火位。' },
  { id: 'bumie', name: '不灭剑体', subtitle: '回合回气秘宝', rarity: '史诗', cost: 80, buffId: '不灭', effectType: 'regen', effectValue: 8, secondaryValue: 6, tags: ['回合回血8%', '回合回内6%'],
    description: '我方每次行动结束时，自动调息回复 <color=#4ADE80>8% 生命</color> 与 <color=#60A5FA>6% 内力</color>。' },
  { id: 'guhong', name: '孤鸿连斩', subtitle: '击杀再动秘宝', rarity: '传说', cost: 95, buffId: '孤鸿', effectType: 'extra_turn', effectValue: 1, secondaryValue: 0, tags: ['击杀再动', '不乱行动序'],
    description: '在战棋中击倒任意敌人后，本回合结束自动获得一次 <color=#E879F9>强制额外回合</color>（不打乱其他角色行动序）。' },
];

const DEFAULT_BLESSINGS: BlessingDef[] = [
  { id: 'crit', name: '剑意祈福', subtitle: '永久提升本局暴击率', baseCost: 40, stepCost: 25, maxLevel: 5, bonusValue: 8, secondaryBonus: 0,
    description: '每级提升全队 <color=#FF7875>+8%</color> 暴击率（最高 5 级，共 +40%）。' },
  { id: 'vitality', name: '气海祈福', subtitle: '立即提升全队生命与内力上限', baseCost: 45, stepCost: 30, maxLevel: 5, bonusValue: 150, secondaryBonus: 120,
    description: '每级立即为当前全队成员增加 <color=#4ADE80>+150 生命上限</color> 与 <color=#60A5FA>+120 内力上限</color> 并回满。' },
  { id: 'might', name: '战意祈福', subtitle: '立即强化全队攻击与防御', baseCost: 50, stepCost: 30, maxLevel: 5, bonusValue: 12, secondaryBonus: 10,
    description: '每级立即为当前全队成员增加 <color=#FB923C>+12 攻击</color> 与 <color=#38BDF8>+10 防御</color>。' },
];

function normalizeRelicRow(row: CustomTableRow): RelicDef {
  const tags = Array.isArray(row.tags)
    ? row.tags.map(String)
    : typeof row.tags === 'string'
      ? row.tags.split(/[,，]+/).map((s) => s.trim()).filter(Boolean)
      : [];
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
    tags,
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
  let lifestealPct = 0;
  let reflectPct = 0;
  let moveBonus = 0;
  let regenHpPct = 0;
  let regenMpPct = 0;
  let attackBonusPct = 0;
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

  const totalBlessLv = blessings.reduce((sum, b) => sum + (st.blessings[b.id] ?? 0), 0);
  const maxBlessLv = blessings.reduce((sum, b) => sum + b.maxLevel, 0);

  return {
    critPct: Math.min(95, 10 + critLv * critPerLv + relicCritPct),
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

export function registerFortuneApis(sdk: Jyx3Sdk) {
  const openFortunePavilion = (tabId?: string) => {
    sdk.ui.openPanel('roguelike_hub', tabId ? { tab: tabId } : {});
    return true;
  };

  const addRoguelikeLingqi = (amount: number, reason?: string) => {
    const delta = Math.floor(Number(amount) || 0);
    if (delta === 0) return getBuildState().lingqi;
    const st = updateBuild((s) => { s.lingqi = Math.max(0, s.lingqi + delta); });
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
    sdk.state.appendLog(\`领取秘境气运补给：灵气 +\${bonus}，银两 +500\`);
    sdk.state.toast(\`已领取秘境补给：灵气 +\${bonus}、银两 +500！\`, 'success');
    sdk.ui.refreshPanel();
    return true;
  };

  sdk.api.register('OpenFortunePavilion', openFortunePavilion, '打开自定义 UI 面板「无名谷 · 秘境气运阁」');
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
      openFortunePavilion(args[0]);
      return { handled: true, closeConsole: true, message: '已打开「无名谷 · 秘境气运阁」' };
    },
    { usage: 'fortune [blessings|relics|records | lingqi <数量>]', description: '打开秘境气运阁面板或发放测试灵气' }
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
  // 1. 轻功机动类秘宝（由自定义表 rogue_relics 的 effectType='move' 动态驱动）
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

  // 4. 伤害核心：增伤 + 暴击 + 吸血 + 反伤（全由自定义表 rogue_relics 实时驱动）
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

  // 7. 战棋胜利：按层数追加灵气并更新跨存档最高层
  sdk.hook('battle.onVictoryRewards', (ctx, next) => {
    const res = next(ctx);
    const nextFloor = sdk.state.getFlagInt('Level') + 1;
    const gain = 50 + nextFloor * 10;
    const st = updateBuild((s) => { s.lingqi += gain; });
    updateRecords((r) => { r.totalWins += 1; r.bestFloor = Math.max(r.bestFloor, nextFloor); });
    res.logs = [...(res.logs ?? []), \`【秘境气运阁】斩获秘境灵气 +\${gain}（当前共 \${st.lingqi}）\`];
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

  'ui/fortunePavilion': `import type { CustomPanelCardItem, Jyx3Sdk } from 'jyx3';
import {
  getBlessingCost,
  getBlessings,
  getBuildState,
  getBuildSummary,
  getEquippedRelics,
  getRecords,
  getRelics,
  hasRelic,
  MAX_EQUIPPED_RELICS,
} from '../shared/rogueData';

export function registerFortuneUi(sdk: Jyx3Sdk) {
  // 1. 声明式 3 标签页自定义 UI 面板「无名谷 · 秘境气运阁」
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
        badge: \`Lv.\${lv}/\${def.maxLevel}\`,
        active: lv > 0,
        tags: maxed ? ['已圆满'] : [\`消耗 \${cost} 灵气\`],
        meta: maxed ? '已达最高境界' : \`下级消耗：\${cost} 灵气\`,
        action: {
          id: \`pray_\${def.id}\`,
          label: maxed ? '已圆满' : inGame ? \`祈福 (\${cost}灵气)\` : '需进入游戏',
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
          ? ['装备秘宝', 'primary' as const, !inGame || slotsFull]
          : !inGame
            ? ['需进入游戏', 'gold' as const, true]
            : [\`解锁 (\${r.cost}灵气)\`, 'gold' as const, st.lingqi < r.cost || slotsFull];
      return {
        id: r.id,
        title: r.name,
        subtitle: \`[\${r.rarity}] \${r.subtitle}\`,
        description: r.description,
        badge: equipped ? '已装备' : unlocked ? '已解锁' : \`\${r.cost} 灵气\`,
        badgeColor: equipped ? '#4ADE80' : undefined,
        active: equipped,
        locked: !unlocked,
        tags: r.tags,
        meta: equipped ? '下场战棋自动生效' : unlocked ? '可随时装备' : '消耗灵气解锁',
        action: { id: \`toggle_relic_\${r.id}\`, label, actionApi: 'ToggleRoguelikeRelic', actionArgs: [r.id], tone, disabled },
      };
    });

    return {
      id: 'roguelike_hub',
      title: '无名谷 · 秘境气运阁',
      subtitle: '秘宝与祈福数据已接入自定义数据结构（数据配置 → rogue_relics / rogue_blessings），表格修改即时生效',
      size: 'xl',
      activeTabId: inGame ? 'blessings' : 'records',
      headerBadges: [
        { label: '秘境灵气', value: String(st.lingqi), color: '#38BDF8' },
        { label: '秘宝', value: \`\${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`, color: '#E879F9' },
      ],
      tabs: [
        {
          id: 'blessings',
          title: '气运祈福',
          badge: \`Lv.\${summary.totalBlessLv}\`,
          widgets: [
            { kind: 'banner', title: '无名山谷 · 武道气运加护',
              subtitle: "本面板由 scripts/ui/fortunePavilion.ts 读取自定义数据表 jyx3.data.table('rogue_blessings') 动态构建，可在编辑器表格中直接调整消耗与成长数值。",
              badge: inGame ? \`第 \${curFloor} 层试炼\` : '标题预览模式', tone: 'gold' },
            { kind: 'stats', columns: 4, items: [
              { label: '秘境灵气', value: String(st.lingqi), sub: '击杀+15 / 过关+50起', color: '#38BDF8' },
              { label: '暴击率', value: \`\${summary.critPct}%\`, sub: \`倍伤 \${summary.critMult}x\`, color: '#FF7875' },
              { label: '吸血 / 反伤', value: \`\${summary.lifestealPct}% / \${summary.reflectPct}%\`, sub: '由秘宝表驱动', color: '#4ADE80' },
              { label: '秘宝槽位', value: \`\${summary.equippedCount} / \${MAX_EQUIPPED_RELICS}\`, sub: \`移动+\${summary.moveBonus}\`, color: '#E879F9' },
            ] },
            { kind: 'progress', label: '本局气运修为进度', value: summary.totalBlessLv, max: summary.maxBlessLv, hint: \`总祈福等级 \${summary.totalBlessLv} / \${summary.maxBlessLv}\`, color: '#F59E0B' },
            { kind: 'divider', label: '气运祈福强化' },
            { kind: 'cards', columns: 3, items: blessingCards },
          ],
        },
        {
          id: 'relics',
          title: '秘宝构筑',
          badge: \`\${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`,
          widgets: [
            { kind: 'banner', title: \`肉鸽秘宝图鉴（共 \${relics.length} 件 · 最多同时装备 \${MAX_EQUIPPED_RELICS} 件）\`,
              subtitle: "秘宝条目与数值全部来自自定义数据表 jyx3.data.table('rogue_relics')，在编辑器中修改数值或新增行后立即生效。",
              badge: \`已装备 \${summary.equippedCount}/\${MAX_EQUIPPED_RELICS}\`, tone: 'violet' },
            { kind: 'cards', columns: 3, items: relicCards },
          ],
        },
        {
          id: 'records',
          title: '无尽战绩',
          badge: \`最高\${rec.bestFloor}层\`,
          widgets: [
            { kind: 'banner', title: '无尽试炼 · 跨存档英雄录',
              subtitle: '以下数据由 jyx3.storage 按 MOD 独立持久化保存，在所有存档与多周目之间永久继承。',
              badge: '跨存档同步', tone: 'jade' },
            { kind: 'stats', columns: 4, items: [
              { label: '历史最高层', value: \`第 \${rec.bestFloor} 层\`, color: '#FFDB00' },
              { label: '累计胜场', value: \`\${rec.totalWins} 场\`, color: '#4ADE80' },
              { label: '累计斩敌', value: \`\${rec.totalKills} 人\`, color: '#FB923C' },
              { label: '累计会心暴击', value: \`\${rec.totalCrits} 次\`, color: '#FF7875' },
            ] },
            { kind: 'divider', label: '跨周目传承补给' },
            { kind: 'list', items: [
              { id: 'milestone_gift', label: '领取本局秘境气运补给', badge: st.claimedMilestone ? '本局已领' : '可领取',
                description: \`按历史最高层数（第 \${rec.bestFloor} 层）折算，立即获赠 灵气 +\${bonusLingqi} 与 银两 +500。\`,
                value: \`+\${bonusLingqi} 灵气\`,
                action: { id: 'claim_milestone', label: st.claimedMilestone ? '已领取' : inGame ? '立即领取' : '需进入游戏',
                  actionApi: 'ClaimRoguelikeMilestone', tone: 'gold', disabled: !inGame || st.claimedMilestone } },
              { id: 'open_count', label: '累计踏入无名山谷次数', description: "记录自 jyx3.storage.get('rogue_records').runsStarted", value: \`\${rec.runsStarted} 次\` },
            ] },
          ],
        },
      ],
      footerActions: inGame
        ? [{ id: 'test_add_lingqi', label: '✦ 感应天地灵气 (+60)', actionApi: 'AddRoguelikeLingqi', actionArgs: [60, '感应天地灵气'], tone: 'primary' }]
        : [],
    };
  }, { id: 'rogue_custom_panel' });

  // 2. 探索主 HUD / 战棋 HUD / 侠客面板 / 标题界面扩展
  sdk.hook('ui.getMainHudExtra', () => {
    const st = getBuildState();
    const s = getBuildSummary(st);
    return {
      difficultyBadge: \`第\${sdk.state.getFlagInt('Level') + 1}层 · 气运Lv.\${s.totalBlessLv}\`,
      statusText: \`灵气：\${st.lingqi} · 秘宝：\${s.equippedCount}/\${MAX_EQUIPPED_RELICS}\`,
      quickButtons: [{ id: 'open_fortune_hub', label: '✦ 气运阁', actionApi: 'OpenFortunePavilion' }],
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
      \`秘境灵气：<color=#38BDF8>\${st.lingqi}</color>\`,
      \`暴击概率：<color=#FF7875>\${s.critPct}%</color>（倍率 \${s.critMult}x）\`,
      \`吸血 / 反伤：<color=#4ADE80>\${s.lifestealPct}%</color> / <color=#FB923C>\${s.reflectPct}%</color>\`,
      \`已装备秘宝（\${equipped.length}/\${MAX_EQUIPPED_RELICS}）：\`,
      ...(equipped.length === 0
        ? ['• 尚未装备秘宝，点击下方按钮前往「秘境气运阁」解锁！']
        : equipped.map((r) => \`• <color=#FFDB00>\${r.name}</color>：\${r.subtitle}\`)),
    ];
    return {
      extraLines: [\`秘境灵气：<color=#38BDF8>\${st.lingqi}</color> · 暴击 <color=#FF7875>\${s.critPct}%</color>\`],
      tabs: [{ id: 'rogue_build', title: '肉鸽构筑', lines }],
      actions: [{ id: 'open_hub_from_role', label: '✦ 打开秘境气运阁', actionApi: 'OpenFortunePavilion' }],
    };
  }, { id: 'rogue_role_panel' });

  sdk.hook('ui.getVersionBanner', () => ({
    text: \`JYX3 TypeScript 核心扩展样例 · 秘境气运阁（历史最高第 \${getRecords().bestFloor} 层）\`,
    extraButtons: [{ id: 'title_fortune_records', label: '秘境战绩榜', actionApi: 'OpenFortunePavilion' }],
  }), { id: 'rogue_title_banner' });
}
`,

  index: `import { defineMod } from 'jyx3';
import { registerFortuneApis } from './apis/fortune';
import { registerRogueRules } from './rules/rogueRules';
import { getBlessings, getRelics, STARTER_LINGQI, updateBuild, updateRecords } from './shared/rogueData';
import { registerFortuneUi } from './ui/fortunePavilion';

export default defineMod((sdk) => {
  const relicCount = getRelics().length;
  const blessingCount = getBlessings().length;
  sdk.log(\`[无限肉鸽核心扩展] 已加载：秘境气运阁（自定义表 rogue_relics \${relicCount} 件 / rogue_blessings \${blessingCount} 项）\`);

  sdk.on('game.onNewGame', () => {
    const st = updateBuild((s) => { s.lingqi = STARTER_LINGQI; });
    updateRecords((r) => { r.runsStarted += 1; });
    sdk.state.appendLog(\`踏入无名山谷，感应秘境气运：获赠初始灵气 \${st.lingqi} 点。\`);
    sdk.state.toast('秘境气运阁已开启！点击右上角「✦ 气运阁」构筑秘宝与祈福', 'success');
  });

  registerFortuneApis(sdk);
  registerRogueRules(sdk);
  registerFortuneUi(sdk);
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
  await ctx.talk(74, '噫唏嘘，来找吾领取汝之奖励！');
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
