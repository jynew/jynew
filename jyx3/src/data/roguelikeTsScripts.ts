import type { CustomTableDef, ModPackage } from '../core/schema/modSchema';

/**
 * Abstract user-defined custom data table showcased in `xiastart-roguelike` (无限武侠 DEMO).
 * Editable in the Editor's unified「数据配置 → 自定义数据结构」spreadsheet view and read dynamically
 * at runtime via `jyx3.data.table('rogue_achievements')`.
 */
export const ROGUELIKE_CUSTOM_TABLES: CustomTableDef[] = [
  {
    id: 'rogue_achievements',
    name: '江湖成就图鉴',
    icon: 'trophy',
    description:
      '无限武侠成就定义表（纯 MOD 示例）：在表格中增删成就或调整达成阈值与追踪指标后，局内「气运阁」立即生效。',
    fields: [
      { key: 'name', label: '成就名称', type: 'string', required: true, defaultValue: '新成就' },
      { key: 'subtitle', label: '称号副标题', type: 'string', defaultValue: '无名谷见闻' },
      {
        key: 'category',
        label: '分类',
        type: 'enum',
        options: ['闯关', '战功', '收集'],
        defaultValue: '闯关',
      },
      {
        key: 'rarity',
        label: '品阶',
        type: 'enum',
        options: ['稀有', '史诗', '传说', '绝世'],
        defaultValue: '稀有',
      },
      { key: 'glyph', label: '印章字', type: 'string', defaultValue: '成' },
      {
        key: 'metric',
        label: '统计指标',
        type: 'enum',
        options: [
          'runsStarted',
          'bestFloor',
          'totalWins',
          'perfectWins',
          'totalKills',
          'totalDamageDealt',
          'maxSingleHit',
          'weaponsPicked',
          'booksPicked',
          'matesRecruited',
        ],
        defaultValue: 'bestFloor',
      },
      { key: 'target', label: '达成阈值', type: 'number', required: true, defaultValue: 1 },
      { key: 'unit', label: '单位', type: 'string', defaultValue: '次' },
      { key: 'description', label: '达成条件说明', type: 'string', defaultValue: '' },
    ],
    rows: [
      {
        id: 'first_step',
        name: '初入无名谷',
        subtitle: '江湖启程',
        category: '闯关',
        rarity: '稀有',
        glyph: '入',
        metric: 'runsStarted',
        target: 1,
        unit: '次',
        description: '首次踏入无名山谷，开启无限武侠无尽试炼。',
      },
      {
        id: 'floor_3',
        name: '破阵初成',
        subtitle: '崭露头角',
        category: '闯关',
        rarity: '稀有',
        glyph: '破',
        metric: 'bestFloor',
        target: 3,
        unit: '层',
        description: '在无名山谷中连战连捷，成功闯破第 <color=#A66A1F>3</color> 层。',
      },
      {
        id: 'floor_10',
        name: '名震山谷',
        subtitle: '一代侠客',
        category: '闯关',
        rarity: '史诗',
        glyph: '登',
        metric: 'bestFloor',
        target: 10,
        unit: '层',
        description: '傲视群雄，在无名山谷闯破第 <color=#7A3E8C>10</color> 层试炼。',
      },
      {
        id: 'floor_25',
        name: '无尽宗师',
        subtitle: '天下独尊',
        category: '闯关',
        rarity: '绝世',
        glyph: '尊',
        metric: 'bestFloor',
        target: 25,
        unit: '层',
        description: '登峰造极，成功闯破无名山谷第 <color=#B83328>25</color> 层。',
      },
      {
        id: 'kills_20',
        name: '剑下伏诛',
        subtitle: '百战猛士',
        category: '战功',
        rarity: '史诗',
        glyph: '斩',
        metric: 'totalKills',
        target: 20,
        unit: '人',
        description: '历代试炼中累计击败 <color=#C45B24>20</color> 名江湖强敌。',
      },
      {
        id: 'big_hit_500',
        name: '一击破岳',
        subtitle: '雷霆万钧',
        category: '战功',
        rarity: '传说',
        glyph: '岳',
        metric: 'maxSingleHit',
        target: 500,
        unit: '伤',
        description: '单次招式命中敌手，一举打出至少 <color=#B83328>500</color> 点伤害。',
      },
      {
        id: 'perfect_win',
        name: '毫发无伤',
        subtitle: '完美破阵',
        category: '战功',
        rarity: '传说',
        glyph: '完',
        metric: 'perfectWins',
        target: 1,
        unit: '场',
        description: '在全队全程未受任何伤害的情况下，赢下一场山谷试炼。',
      },
      {
        id: 'books_3',
        name: '博采众长',
        subtitle: '武学渊薮',
        category: '收集',
        rarity: '稀有',
        glyph: '卷',
        metric: 'booksPicked',
        target: 3,
        unit: '本',
        description: '在怪人战后三选一中累计择取 <color=#24718B>3</color> 本武学秘笈。',
      },
      {
        id: 'mates_3',
        name: '广结豪侠',
        subtitle: '义薄云天',
        category: '收集',
        rarity: '史诗',
        glyph: '侠',
        metric: 'matesRecruited',
        target: 3,
        unit: '位',
        description: '在怪人战后三选一中累计邀约 <color=#2A7A5B>3</color> 位江湖队友同行。',
      },
    ],
  },
];

/**
 * Pure MOD-layer Showcase for `xiastart-roguelike` (无限武侠 DEMO):
 * - `data/custom-tables.json`       — User-editable `rogue_achievements` custom table
 * - `assets/audio/*.wav`            — MOD-local Wuxia SFX clips (with automatic synth fallback)
 * - `scripts/index.ts`              — MOD entry point
 * - `scripts/shared/rogueData.ts`   — Achievement table reader, cross-save stats & run telemetry
 * - `scripts/shared/rogueAudio.ts`  — MOD audio cues (`assets/audio/*.wav` + pentatonic synth fallbacks)
 * - `scripts/apis/fortune.ts`       — Fortune Pavilion & Beichou 3-pick-1 Reward Draft APIs + `/fortune` command
 * - `scripts/rules/rogueRules.ts`   — Pure observation hooks for combat/victory telemetry & achievement unlocks
 * - `scripts/ui/fortunePavilion.ts` — Ink-Wash「无名谷 · 气运阁」（江湖成就 + 数据统计）& HUD/Role/Title hooks
 * - `scripts/ui/rewardDraft.ts`     — Ceremonial 3-pick-1 card-drafting UI for Beichou's post-battle reward (神兵 / 秘笈 / 队友)
 * - `scripts/events/init.ts`        — Opening intro
 * - `scripts/events/wumingshangu.ts`— 无名山谷 Nanxian / Beichou endless loop
 */

export const ROGUELIKE_TS_SCRIPTS: Record<string, string> = {
  'shared/rogueData': `import { jyx3, type CustomPanelRarity, type CustomTableRow, type Jyx3Sdk } from 'jyx3';
import { playModCue, ROGUE_SFX } from './rogueAudio';

export type AchievementMetric =
  | 'runsStarted'
  | 'bestFloor'
  | 'totalWins'
  | 'perfectWins'
  | 'totalKills'
  | 'totalDamageDealt'
  | 'maxSingleHit'
  | 'weaponsPicked'
  | 'booksPicked'
  | 'matesRecruited';

export interface AchievementDef {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  rarity: string;
  glyph: string;
  metric: AchievementMetric;
  target: number;
  unit: string;
  description: string;
}

export interface AchievementUnlockInfo {
  floor: number;
  unlockedAt: string;
}

export interface RogueRunStats {
  wins: number;
  perfectWins: number;
  kills: number;
  damageDealt: number;
  damageTaken: number;
  maxSingleHit: number;
  weaponsPicked: number;
  booksPicked: number;
  matesRecruited: number;
}

export interface RogueRecords {
  runsStarted: number;
  bestFloor: number;
  totalWins: number;
  perfectWins: number;
  totalKills: number;
  totalDamageDealt: number;
  totalDamageTaken: number;
  maxSingleHit: number;
  weaponsPicked: number;
  booksPicked: number;
  matesRecruited: number;
  unlockedAchievements: Record<string, AchievementUnlockInfo>;
}

export interface BeichouRewardDraftSession {
  draftId: string;
  level: number;
  rndItem: number;
  rndBook: number;
  rndTeamMate: number;
  canPickMate: boolean;
}

const DEFAULT_ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_step', name: '初入无名谷', subtitle: '江湖启程', category: '闯关', rarity: '稀有', glyph: '入', metric: 'runsStarted', target: 1, unit: '次',
    description: '首次踏入无名山谷，开启无限武侠无尽试炼。' },
  { id: 'floor_3', name: '破阵初成', subtitle: '崭露头角', category: '闯关', rarity: '稀有', glyph: '破', metric: 'bestFloor', target: 3, unit: '层',
    description: '在无名山谷中连战连捷，成功闯破第 <color=#A66A1F>3</color> 层。' },
  { id: 'floor_10', name: '名震山谷', subtitle: '一代侠客', category: '闯关', rarity: '史诗', glyph: '登', metric: 'bestFloor', target: 10, unit: '层',
    description: '傲视群雄，在无名山谷闯破第 <color=#7A3E8C>10</color> 层试炼。' },
  { id: 'floor_25', name: '无尽宗师', subtitle: '天下独尊', category: '闯关', rarity: '绝世', glyph: '尊', metric: 'bestFloor', target: 25, unit: '层',
    description: '登峰造极，成功闯破无名山谷第 <color=#B83328>25</color> 层。' },
  { id: 'kills_20', name: '剑下伏诛', subtitle: '百战猛士', category: '战功', rarity: '史诗', glyph: '斩', metric: 'totalKills', target: 20, unit: '人',
    description: '历代试炼中累计击败 <color=#C45B24>20</color> 名江湖强敌。' },
  { id: 'big_hit_500', name: '一击破岳', subtitle: '雷霆万钧', category: '战功', rarity: '传说', glyph: '岳', metric: 'maxSingleHit', target: 500, unit: '伤',
    description: '单次招式命中敌手，一举打出至少 <color=#B83328>500</color> 点伤害。' },
  { id: 'perfect_win', name: '毫发无伤', subtitle: '完美破阵', category: '战功', rarity: '传说', glyph: '完', metric: 'perfectWins', target: 1, unit: '场',
    description: '在全队全程未受任何伤害的情况下，赢下一场山谷试炼。' },
  { id: 'books_3', name: '博采众长', subtitle: '武学渊薮', category: '收集', rarity: '稀有', glyph: '卷', metric: 'booksPicked', target: 3, unit: '本',
    description: '在怪人战后三选一中累计择取 <color=#24718B>3</color> 本武学秘笈。' },
  { id: 'mates_3', name: '广结豪侠', subtitle: '义薄云天', category: '收集', rarity: '史诗', glyph: '侠', metric: 'matesRecruited', target: 3, unit: '位',
    description: '在怪人战后三选一中累计邀约 <color=#2A7A5B>3</color> 位江湖队友同行。' },
];

export function mapRarityKey(raw?: string): CustomPanelRarity {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === '绝世' || s === 'mythic') return 'mythic';
  if (s === '传说' || s === 'legendary') return 'legendary';
  if (s === '史诗' || s === 'epic') return 'epic';
  if (s === '稀有' || s === 'rare') return 'rare';
  return 'common';
}

function normalizeAchievementRow(row: CustomTableRow): AchievementDef {
  const name = String(row.name ?? row.id);
  return {
    id: String(row.id),
    name,
    subtitle: String(row.subtitle ?? '无名谷见闻'),
    category: String(row.category ?? '闯关'),
    rarity: String(row.rarity ?? '稀有'),
    glyph: String(row.glyph ?? name.slice(0, 1)) || '成',
    metric: String(row.metric ?? 'bestFloor') as AchievementMetric,
    target: Math.max(1, Number(row.target ?? 1) || 1),
    unit: String(row.unit ?? '次'),
    description: String(row.description ?? ''),
  };
}

/** 动态读取玩家在「数据配置 → 自定义数据结构 → rogue_achievements」中编辑的成就表。 */
export function getAchievements(): AchievementDef[] {
  const customRows = jyx3.data.table('rogue_achievements').all();
  return customRows.length > 0 ? customRows.map(normalizeAchievementRow) : DEFAULT_ACHIEVEMENTS;
}

export function getRunStats(): RogueRunStats {
  const raw = jyx3.state.getModData<Partial<RogueRunStats>>('rogue_run_stats');
  return {
    wins: Number(raw?.wins ?? 0),
    perfectWins: Number(raw?.perfectWins ?? 0),
    kills: Number(raw?.kills ?? 0),
    damageDealt: Number(raw?.damageDealt ?? 0),
    damageTaken: Number(raw?.damageTaken ?? 0),
    maxSingleHit: Number(raw?.maxSingleHit ?? 0),
    weaponsPicked: Number(raw?.weaponsPicked ?? 0),
    booksPicked: Number(raw?.booksPicked ?? 0),
    matesRecruited: Number(raw?.matesRecruited ?? 0),
  };
}

export function updateRunStats(mutate: (st: RogueRunStats) => void): RogueRunStats {
  const st = getRunStats();
  mutate(st);
  jyx3.state.setModData('rogue_run_stats', st);
  return st;
}

export function resetRunStats(): RogueRunStats {
  const fresh: RogueRunStats = {
    wins: 0,
    perfectWins: 0,
    kills: 0,
    damageDealt: 0,
    damageTaken: 0,
    maxSingleHit: 0,
    weaponsPicked: 0,
    booksPicked: 0,
    matesRecruited: 0,
  };
  jyx3.state.setModData('rogue_run_stats', fresh);
  return fresh;
}

export function getRecords(): RogueRecords {
  const raw = jyx3.storage.get<Partial<RogueRecords>>('rogue_records');
  return {
    runsStarted: Number(raw?.runsStarted ?? 0),
    bestFloor: Number(raw?.bestFloor ?? 0),
    totalWins: Number(raw?.totalWins ?? 0),
    perfectWins: Number(raw?.perfectWins ?? 0),
    totalKills: Number(raw?.totalKills ?? 0),
    totalDamageDealt: Number(raw?.totalDamageDealt ?? 0),
    totalDamageTaken: Number(raw?.totalDamageTaken ?? 0),
    maxSingleHit: Number(raw?.maxSingleHit ?? 0),
    weaponsPicked: Number(raw?.weaponsPicked ?? 0),
    booksPicked: Number(raw?.booksPicked ?? 0),
    matesRecruited: Number(raw?.matesRecruited ?? 0),
    unlockedAchievements:
      raw?.unlockedAchievements && typeof raw.unlockedAchievements === 'object'
        ? { ...raw.unlockedAchievements }
        : {},
  };
}

export function updateRecords(mutate: (rec: RogueRecords) => void): RogueRecords {
  const rec = getRecords();
  mutate(rec);
  jyx3.storage.set('rogue_records', rec);
  return rec;
}

export function getMetricValue(rec: RogueRecords, metric: AchievementMetric): number {
  switch (metric) {
    case 'runsStarted':
      return rec.runsStarted;
    case 'bestFloor':
      return rec.bestFloor;
    case 'totalWins':
      return rec.totalWins;
    case 'perfectWins':
      return rec.perfectWins;
    case 'totalKills':
      return rec.totalKills;
    case 'totalDamageDealt':
      return rec.totalDamageDealt;
    case 'maxSingleHit':
      return rec.maxSingleHit;
    case 'weaponsPicked':
      return rec.weaponsPicked;
    case 'booksPicked':
      return rec.booksPicked;
    case 'matesRecruited':
      return rec.matesRecruited;
    default:
      return 0;
  }
}

export function getAchievementSummary(rec: RogueRecords = getRecords()) {
  const defs = getAchievements();
  const entries = defs.map((def) => {
    const current = getMetricValue(rec, def.metric);
    const saved = rec.unlockedAchievements[def.id];
    const unlocked = Boolean(saved) || current >= def.target;
    return {
      def,
      current,
      unlocked,
      unlockInfo: saved,
    };
  });
  const unlockedCount = entries.filter((e) => e.unlocked).length;
  return {
    entries,
    unlockedCount,
    totalCount: Math.max(1, entries.length),
  };
}

/** 评估并持久化新达成的成就，触发成就提示与 MOD 音效。 */
export function evaluateAchievements(sdk: Jyx3Sdk, opts?: { silent?: boolean }): AchievementDef[] {
  const defs = getAchievements();
  const rec = getRecords();
  const newlyUnlocked: AchievementDef[] = [];
  const floor = Math.max(1, sdk.state.getFlagInt('Level') || 1);
  const nowStr = new Date().toISOString().slice(0, 10);

  for (const def of defs) {
    if (rec.unlockedAchievements[def.id]) continue;
    if (getMetricValue(rec, def.metric) >= def.target) {
      rec.unlockedAchievements[def.id] = { floor, unlockedAt: nowStr };
      newlyUnlocked.push(def);
    }
  }

  if (newlyUnlocked.length > 0) {
    jyx3.storage.set('rogue_records', rec);
    if (!opts?.silent) {
      playModCue(sdk, ROGUE_SFX.achievementUnlock);
      for (const ach of newlyUnlocked) {
        const achName = sdk.i18n.t(ach.name);
        const achSub = sdk.i18n.t(ach.subtitle);
        sdk.state.appendLog(
          sdk.i18n.t('【江湖成就】达成成就「{name}」——{subtitle}', {
            name: achName,
            subtitle: achSub,
          })
        );
        sdk.state.toast(sdk.i18n.t('达成江湖成就：【{name}】！', { name: achName }), 'success');
      }
    }
  }
  return newlyUnlocked;
}
`,

  'shared/rogueAudio': `import type { CustomPanelAudioCue, CustomPanelDraftSfx, Jyx3Sdk } from 'jyx3';

/**
 * MOD-owned Wuxia SFX catalog referencing \`assets/audio/*.wav\` inside the MOD project,
 * paired with declarative pentatonic WebAudio synth fallbacks so audio works seamlessly even
 * when packaged as a single-file JSON MOD.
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
  achievementUnlock: {
    clip: 'assets/audio/achievement_unlock.wav',
    volume: 0.9,
    synth: [
      { freq: 528, duration: 0.55, gain: 0.22, wave: 'sine' as const },
      { freq: 792, delay: 0.09, duration: 0.55, gain: 0.2, wave: 'sine' as const },
      { freq: 1056, delay: 0.18, duration: 0.65, gain: 0.18, wave: 'sine' as const },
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

  'apis/fortune': `import type { Jyx3Sdk } from 'jyx3';
import {
  evaluateAchievements,
  updateRecords,
  updateRunStats,
  type BeichouRewardDraftSession,
} from '../shared/rogueData';

export function registerFortuneApis(sdk: Jyx3Sdk) {
  let rewardDraftSeq = 0;
  let pendingRewardResolver: ((choice: number) => void) | null = null;

  const resolvePendingReward = (choice: number) => {
    const fn = pendingRewardResolver;
    pendingRewardResolver = null;
    sdk.shared.beichouRewardDraft = null;
    if (fn) fn(choice);
  };

  sdk.on('game.onNewGame', () => resolvePendingReward(3), { id: 'rogue_clear_draft_new' });
  sdk.on('game.onLoad', () => resolvePendingReward(3), { id: 'rogue_clear_draft_load' });

  const openBeichouRewardDraft = (
    rndItem: number,
    rndBook: number,
    rndTeamMate: number,
    level: number
  ): Promise<number> => {
    resolvePendingReward(3);
    const lv = Math.max(1, Math.trunc(Number(level) || 1));
    const item = Math.trunc(Number(rndItem) || 96);
    const book = Math.trunc(Number(rndBook) || 39);
    const mate = Math.trunc(Number(rndTeamMate) || 1);
    rewardDraftSeq += 1;

    const session: BeichouRewardDraftSession = {
      draftId: \`beichou_L\${lv}_\${item}_\${book}_\${mate}_\${rewardDraftSeq}\`,
      level: lv,
      rndItem: item,
      rndBook: book,
      rndTeamMate: mate,
      canPickMate: lv % 2 === 1,
    };
    sdk.shared.beichouRewardDraft = session;

    return new Promise<number>((resolve) => {
      pendingRewardResolver = resolve;
      sdk.ui.openPanel('roguelike_reward_draft', {});
    });
  };

  const pickBeichouReward = (choiceIdx: number) => {
    const idx = Math.trunc(Number(choiceIdx));
    const session = sdk.shared.beichouRewardDraft as BeichouRewardDraftSession | null | undefined;
    if (idx === 2 && session && !session.canPickMate) {
      sdk.state.toast(sdk.i18n.t('偶数层暂不可选择队友，请从神兵与秘笈中择一'), 'warn');
      return false;
    }
    const validChoice = idx === 0 || idx === 1 || idx === 2 ? idx : 3;

    if (validChoice === 0) {
      updateRunStats((s) => { s.weaponsPicked += 1; });
      updateRecords((r) => { r.weaponsPicked += 1; });
      evaluateAchievements(sdk);
    } else if (validChoice === 1) {
      updateRunStats((s) => { s.booksPicked += 1; });
      updateRecords((r) => { r.booksPicked += 1; });
      evaluateAchievements(sdk);
    } else if (validChoice === 2) {
      updateRunStats((s) => { s.matesRecruited += 1; });
      updateRecords((r) => { r.matesRecruited += 1; });
      evaluateAchievements(sdk);
    }

    sdk.ui.closePanel('roguelike_reward_draft');
    resolvePendingReward(validChoice);
    return true;
  };

  const cancelBeichouReward = () => {
    sdk.ui.closePanel('roguelike_reward_draft');
    resolvePendingReward(3);
    return true;
  };

  const openFortunePavilion = (tabId?: string) => {
    evaluateAchievements(sdk, { silent: true });
    const normalized = tabId === 'stats' || tabId === 'records' ? 'stats' : 'achievements';
    sdk.ui.openPanel('roguelike_hub', tabId ? { tab: normalized } : {});
    return true;
  };

  sdk.api.register('OpenBeichouRewardDraft', openBeichouRewardDraft, {
    detail: '开启怪人战后三选一抽卡祭坛（神兵 / 秘笈 / 队友），返回玩家抉择索引（0/1/2/3）',
    async: true,
  });
  sdk.api.register('PickBeichouReward', pickBeichouReward, '择定怪人战后三选一中的指定奖励项并记入统计');
  sdk.api.register('CancelBeichouReward', cancelBeichouReward, '暂且收起怪人战后三选一祭坛（再想想）');
  sdk.api.register('OpenFortunePavilion', openFortunePavilion, '打开自定义 UI 面板「无名谷 · 气运阁」（成就与数据统计）');

  sdk.console.register(
    'fortune',
    (args) => {
      if (args[0] === 'reward') {
        const lv = Math.max(1, Number(args[1]) || sdk.state.getFlagInt('Level') || 1);
        const item = 96 + Math.floor(Math.random() * 28);
        const book = 39 + Math.floor(Math.random() * 57);
        const mate = 1 + Math.floor(Math.random() * 71);
        void openBeichouRewardDraft(item, book, mate, lv);
        return {
          handled: true,
          closeConsole: true,
          message: sdk.i18n.t('已开启第 {lv} 层怪人三选一预览', { lv }),
        };
      }
      openFortunePavilion(args[0]);
      return { handled: true, closeConsole: true, message: sdk.i18n.t('已打开「无名谷 · 气运阁」') };
    },
    { usage: 'fortune [achievements|stats | reward [层数]]', description: '打开气运阁（成就与统计）或预览怪人三选一' }
  );
}
`,

  'rules/rogueRules': `import type { Jyx3Sdk } from 'jyx3';
import { evaluateAchievements, updateRecords, updateRunStats } from '../shared/rogueData';

/**
 * 纯观测型数据统计与成就追踪规则：
 * 不干预原版战棋伤害/移动/掉落平衡，仅采集本局与跨存档统计并触发成就解锁。
 */
export function registerRogueRules(sdk: Jyx3Sdk) {
  // 1. 突破经典 999 属性上限，支持无限模式高层自然成长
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

  // 2. 战棋开局：重置本场承伤计数（用于判定「毫发无伤」成就）
  sdk.hook('battle.onInit', (ctx, next) => {
    sdk.shared.battleDamageTaken = 0;
    return next(ctx);
  }, { id: 'rogue_battle_stats_init', priority: 5 });

  // 3. 伤害观测：仅记录输出、承伤与最高单击，不改写原伤害结果
  sdk.hook('battle.calcSkillDamage', (ctx, next) => {
    const res = next(ctx);
    if (!res || res.dodged || res.immune || (res.damage || 0) <= 0) return res;
    const dmg = Math.floor(res.damage);

    if (ctx.caster?.team === 'player') {
      updateRunStats((s) => {
        s.damageDealt += dmg;
        if (dmg > s.maxSingleHit) s.maxSingleHit = dmg;
      });
      updateRecords((r) => {
        r.totalDamageDealt += dmg;
        if (dmg > r.maxSingleHit) r.maxSingleHit = dmg;
      });
      evaluateAchievements(sdk);
    } else if (ctx.target?.team === 'player') {
      sdk.shared.battleDamageTaken = Number(sdk.shared.battleDamageTaken ?? 0) + dmg;
      updateRunStats((s) => {
        s.damageTaken += dmg;
      });
      updateRecords((r) => {
        r.totalDamageTaken += dmg;
      });
    }
    return res;
  }, { id: 'rogue_battle_damage_stats', priority: 5 });

  // 4. 击杀观测：累计本局与历代斩敌数
  sdk.hook('battle.onUnitDeath', (ctx, next) => {
    if (ctx.unit?.team === 'enemy') {
      updateRunStats((s) => { s.kills += 1; });
      updateRecords((r) => { r.totalKills += 1; });
      evaluateAchievements(sdk);
    }
    return next(ctx);
  }, { id: 'rogue_kill_stats', priority: 5 });

  // 5. 战棋胜利观测：记录胜场、最高层数与无伤破阵
  sdk.hook('battle.onVictoryRewards', (ctx, next) => {
    const res = next(ctx);
    const nextFloor = sdk.state.getFlagInt('Level') + 1;
    const isPerfect = Number(sdk.shared.battleDamageTaken ?? 0) === 0;

    updateRunStats((s) => {
      s.wins += 1;
      if (isPerfect) s.perfectWins += 1;
    });
    updateRecords((r) => {
      r.totalWins += 1;
      if (isPerfect) r.perfectWins += 1;
      if (nextFloor > r.bestFloor) r.bestFloor = nextFloor;
    });
    const unlocked = evaluateAchievements(sdk);
    if (unlocked.length > 0) {
      res.logs = [
        ...(res.logs ?? []),
        ...unlocked.map((a) =>
          sdk.i18n.t('【江湖成就】达成「{name}」（{subtitle}）', {
            name: sdk.i18n.t(a.name),
            subtitle: sdk.i18n.t(a.subtitle),
          })
        ),
      ];
    }
    return res;
  }, { id: 'rogue_victory_stats', priority: 5 });
}
`,

  'ui/rewardDraft': `import type {
  CharacterDef,
  CustomPanelDraftCard,
  CustomPanelRarity,
  ItemDef,
  Jyx3Sdk,
  SkillDef,
} from 'jyx3';
import { getAchievementSummary, type BeichouRewardDraftSession } from '../shared/rogueData';
import { DRAFT_SFX_CONFIG, ROGUE_SFX } from '../shared/rogueAudio';

const RARITY_CN: Record<CustomPanelRarity, string> = {
  common: '凡品',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
  mythic: '绝世',
};

const SKILL_CAT_CN: Record<string, string> = {
  quanzhang: '拳掌',
  yujian: '御剑',
  shuadao: '耍刀',
  qimen: '奇门',
  anqi: '暗器',
  neigong: '内功',
  heal: '医道',
  poison: '用毒',
};

function gradeWeaponRarity(item?: ItemDef): CustomPanelRarity {
  if (!item) return 'rare';
  const score =
    Math.abs(item.attack || 0) * 2 +
    Math.abs(item.defence || 0) * 2 +
    Math.abs(item.qinggong || 0) * 1.5 +
    Math.floor((item.maxHp || 0) / 8) +
    Math.floor((item.maxMp || 0) / 8);
  if (score >= 70) return 'mythic';
  if (score >= 40) return 'legendary';
  if (score >= 20) return 'epic';
  return 'rare';
}

function gradeBookRarity(book?: ItemDef, skill?: SkillDef): CustomPanelRarity {
  if (!book) return 'rare';
  if (book.grantsZuoyouhubo) return 'mythic';
  const power = skill?.basePower ?? 0;
  const exp = book.expNeeded ?? 0;
  if (power >= 750 || exp >= 300) return 'mythic';
  if (power >= 420 || exp >= 180) return 'legendary';
  if (power >= 200 || exp >= 100) return 'epic';
  return 'rare';
}

function gradeMateRarity(mate?: CharacterDef): CustomPanelRarity {
  if (!mate) return 'rare';
  const power = (mate.level || 1) * 3 + (mate.attack || 0) + Math.floor((mate.maxHp || 0) / 8);
  if (power >= 210) return 'mythic';
  if (power >= 145) return 'legendary';
  if (power >= 90) return 'epic';
  return 'rare';
}

function formatWeaponStats(sdk: Jyx3Sdk, item?: ItemDef): { highlight: string; tags: string[] } {
  const tr = sdk.i18n.t;
  if (!item) return { highlight: tr('江湖名器 · 收入行囊'), tags: [tr('神兵利器')] };
  const parts: string[] = [];
  if (item.attack) parts.push(tr('攻击 {val}', { val: \`\${item.attack > 0 ? '+' : ''}\${item.attack}\` }));
  if (item.defence) parts.push(tr('防御 {val}', { val: \`\${item.defence > 0 ? '+' : ''}\${item.defence}\` }));
  if (item.qinggong) parts.push(tr('轻功 {val}', { val: \`\${item.qinggong > 0 ? '+' : ''}\${item.qinggong}\` }));
  if (item.maxHp) parts.push(tr('生命 +{val}', { val: item.maxHp }));
  if (item.maxMp) parts.push(tr('内力 +{val}', { val: item.maxMp }));
  if (item.type === 'hidden_weapon') {
    const reqAnqi = item.conditions?.anqi;
    return {
      highlight: reqAnqi
        ? tr('暗器需求 {reqAnqi} · 远程破敌', { reqAnqi })
        : tr('江湖暗器 · 远程破敌'),
      tags: reqAnqi ? [tr('暗器 {reqAnqi}', { reqAnqi }), tr('远程暗器')] : [tr('远程暗器')],
    };
  }
  const typeTag = item.type === 'armor' ? tr('护体宝甲') : tr('神兵利器');
  return {
    highlight:
      parts.length > 0 ? parts.slice(0, 3).join(' · ') : tr('{typeTag} · 即刻佩戴', { typeTag }),
    tags: parts.length > 0 ? parts.slice(0, 3) : [typeTag],
  };
}

function formatBookDetails(sdk: Jyx3Sdk, book?: ItemDef, skill?: SkillDef): { subtitle: string; highlight: string; tags: string[] } {
  const tr = sdk.i18n.t;
  if (!book) {
    return { subtitle: tr('失传武学秘笈'), highlight: tr('武学秘笈 · 即刻研习'), tags: [tr('武学秘笈')] };
  }
  const statParts: string[] = [];
  if (book.attack) statParts.push(tr('攻击+{val}', { val: book.attack }));
  if (book.defence) statParts.push(tr('防御+{val}', { val: book.defence }));
  if (book.qinggong) statParts.push(tr('轻功+{val}', { val: book.qinggong }));
  if (book.maxHp) statParts.push(tr('生命+{val}', { val: book.maxHp }));
  if (book.maxMp) statParts.push(tr('内力+{val}', { val: book.maxMp }));
  if (book.grantsZuoyouhubo) statParts.push(tr('左右互搏'));

  if (skill) {
    const cat = tr(SKILL_CAT_CN[skill.category] ?? '武学');
    const skillName = tr(skill.name);
    const powerPart =
      skill.basePower > 0
        ? tr('基础威力 {power}', { power: skill.basePower })
        : tr('{cat}心法', { cat });
    return {
      subtitle: tr('可习得{cat}绝学：{name}', { cat, name: skillName }),
      highlight: \`\${skillName} · \${powerPart}\`,
      tags: [cat, ...(statParts.length > 0 ? [statParts[0]] : [tr('武学秘笈')])],
    };
  }
  return {
    subtitle: tr('江湖绝学残卷'),
    highlight: statParts.length > 0 ? statParts.slice(0, 3).join(' · ') : tr('研习精进 · 内外兼修'),
    tags: statParts.length > 0 ? statParts.slice(0, 3) : [tr('武学秘笈')],
  };
}

export function registerBeichouRewardDraftUi(sdk: Jyx3Sdk) {
  sdk.ui.panel('roguelike_reward_draft', () => {
    const tr = sdk.i18n.t;
    const session = sdk.shared.beichouRewardDraft as BeichouRewardDraftSession | null | undefined;
    if (!session) return undefined;

    const ach = getAchievementSummary();
    const party = sdk.state.getParty();
    const weapon = sdk.data.items[String(session.rndItem)];
    const book = sdk.data.items[String(session.rndBook)];
    const bookSkill = book?.teachesSkillId ? sdk.data.skills[book.teachesSkillId] : undefined;
    const mate = sdk.data.characters[String(session.rndTeamMate)];

    // 1. 神兵 / 宝甲 / 暗器卡
    const weaponRarity = gradeWeaponRarity(weapon);
    const weaponInfo = formatWeaponStats(sdk, weapon);
    const isArmor = weapon?.type === 'armor';
    const isHidden = weapon?.type === 'hidden_weapon';
    const weaponCat = tr(isArmor ? '宝甲' : isHidden ? '暗器' : '神兵');
    const weaponCard: CustomPanelDraftCard = {
      id: \`reward_weapon_\${session.rndItem}\`,
      title: weapon?.name ? tr(weapon.name) : tr('神兵 #{id}', { id: session.rndItem }),
      subtitle: tr(
        isArmor
          ? '传世宝甲 · 护体金刚'
          : isHidden
            ? '江湖暗器 · 见血封喉'
            : '传世神兵 · 锋芒出匣'
      ),
      category: weaponCat,
      rarity: weaponRarity,
      rarityLabel: tr(RARITY_CN[weaponRarity]),
      itemIconId: weapon?.iconId ?? String(session.rndItem),
      glyph: tr(isArmor ? '甲' : isHidden ? '针' : '兵'),
      highlight: weaponInfo.highlight,
      description: weapon?.description
        ? tr(weapon.description)
        : tr('自无名谷秘藏唤出的江湖名器，择定后立即收入囊中。'),
      flavor: tr(
        isArmor
          ? '铁衣护忠魂，百战不穿心'
          : isHidden
            ? '百步穿杨，暗箭难防'
            : '宝剑赠烈士，锋芒惊鬼神'
      ),
      tags: weaponInfo.tags,
      cardBackTitle: weaponCat,
      cardBackSubtitle: tr(
        weaponRarity === 'legendary' || weaponRarity === 'mythic'
          ? isArmor
            ? '✦ 金丝流光 · 护体神甲 ✦'
            : '✦ 剑气冲霄 · 绝世名器 ✦'
          : isArmor
            ? '玄甲深藏 · 静待启匣'
            : isHidden
              ? '寒芒潜藏 · 静待启匣'
              : '玄铁藏锋 · 静待启匣'
      ),
      action: {
        id: 'pick_beichou_weapon',
        label: tr('✦ 择此{weaponCat}', { weaponCat }),
        actionApi: 'PickBeichouReward',
        actionArgs: [0],
        tone: 'gold',
        closeAfter: true,
        sfx: ROGUE_SFX.select,
      },
    };

    // 2. 秘笈卡
    const bookRarity = gradeBookRarity(book, bookSkill);
    const bookInfo = formatBookDetails(sdk, book, bookSkill);
    const bookDescRaw = book?.description || bookSkill?.description;
    const bookCard: CustomPanelDraftCard = {
      id: \`reward_book_\${session.rndBook}\`,
      title: book?.name ? tr(book.name) : tr('秘笈 #{id}', { id: session.rndBook }),
      subtitle: bookInfo.subtitle,
      category: tr('秘笈'),
      rarity: bookRarity,
      rarityLabel: tr(RARITY_CN[bookRarity]),
      itemIconId: book?.iconId ?? String(session.rndBook),
      glyph: tr('卷'),
      highlight: bookInfo.highlight,
      description: bookDescRaw
        ? tr(bookDescRaw)
        : tr('珍藏武林孤本秘笈，择定后即刻收入行囊以供研习。'),
      flavor: tr('得此残卷，足破天下万法'),
      tags: bookInfo.tags,
      cardBackTitle: tr('秘笈'),
      cardBackSubtitle: tr(
        bookRarity === 'legendary' || bookRarity === 'mythic'
          ? '✦ 墨韵生辉 · 镇派绝学 ✦'
          : '古卷深藏 · 静待展阅'
      ),
      action: {
        id: 'pick_beichou_book',
        label: tr('✦ 择此秘笈'),
        actionApi: 'PickBeichouReward',
        actionArgs: [1],
        tone: 'gold',
        closeAfter: true,
        sfx: ROGUE_SFX.select,
      },
    };

    // 3. 江湖队友卡（奇数层可选，偶数层封印）
    const mateRarity: CustomPanelRarity = session.canPickMate ? gradeMateRarity(mate) : 'common';
    const mateSkillNames = (mate?.skills ?? [])
      .map((s) => sdk.data.skills[s.skillId]?.name)
      .filter((n): n is string => Boolean(n))
      .slice(0, 3)
      .map((n) => tr(n));
    const mateCard: CustomPanelDraftCard = {
      id: \`reward_mate_\${session.rndTeamMate}\`,
      title: mate?.name ? tr(mate.name) : tr('侠客 #{id}', { id: session.rndTeamMate }),
      subtitle: session.canPickMate
        ? tr('{title} · Lv.{level}', {
            title: mate?.title ? tr(mate.title) : tr('江湖豪侠'),
            level: mate?.level ?? 1,
          })
        : tr('偶数层暂不可选队友'),
      category: tr('队友'),
      rarity: mateRarity,
      rarityLabel: session.canPickMate ? tr(RARITY_CN[mateRarity]) : tr('暂不可选'),
      portraitId: mate?.portraitId ?? String(session.rndTeamMate),
      glyph: tr('侠'),
      highlight: mate
        ? tr('生命 {maxHp} · 攻击 {attack} · 防御 {defence}', {
            maxHp: mate.maxHp,
            attack: mate.attack,
            defence: mate.defence,
          })
        : tr('江湖奇侠 · 并肩破阵'),
      description: session.canPickMate
        ? mateSkillNames.length > 0
          ? tr('精通武学：<color=#FFD166>{skills}</color>。择定后即刻加入战阵，与你共闯无名山谷。', {
              skills: mateSkillNames.join(sdk.i18n.getLocale() === 'en' ? ', ' : '、'),
            })
          : mate?.bio
            ? tr(mate.bio)
            : tr('身怀绝技的江湖奇侠，择定后即刻并肩作战！')
        : tr('怪人立约：仅<color=#FFD166>奇数层</color>可招募江湖队友入队，本层请自神兵或秘笈中择一。'),
      flavor: tr(
        session.canPickMate ? '海内存知己，仗剑共破无名谷' : '机缘未至，下层奇数劫再逢英豪'
      ),
      tags: session.canPickMate
        ? [...mateSkillNames.slice(0, 2), tr('轻功{val}', { val: mate?.qinggong ?? 30 })]
        : [tr('偶数层封印'), tr('奇数层解锁')],
      cardBackTitle: tr(session.canPickMate ? '豪侠' : '封印'),
      cardBackSubtitle: tr(
        !session.canPickMate
          ? '偶数层暂不可选队友'
          : mateRarity === 'legendary' || mateRarity === 'mythic'
            ? '✦ 名震江湖 · 宗师来投 ✦'
            : '奇侠待召 · 静待启封'
      ),
      disabled: !session.canPickMate,
      disabledReason: tr('暂不可选队友'),
      action: {
        id: 'pick_beichou_mate',
        label: tr(session.canPickMate ? '✦ 邀其入队' : '暂不可选队友'),
        actionApi: 'PickBeichouReward',
        actionArgs: [2],
        tone: 'gold',
        disabled: !session.canPickMate,
        closeAfter: true,
        sfx: ROGUE_SFX.select,
      },
    };

    return {
      id: 'roguelike_reward_draft',
      title: tr('怪人赏赐 · 第 {level} 层三选一', { level: session.level }),
      subtitle: tr(
        session.canPickMate
          ? '「噫唏嘘！汝欲神兵、秘笈，还是队友？择定后将自动存档，不容反悔。」'
          : '「噫唏嘘！汝欲神兵，还是秘笈？偶数层暂不可选队友，择定后自动存档。」'
      ),
      theme: 'ritual',
      seal: tr('赏赐'),
      size: 'xl',
      onCloseApi: 'CancelBeichouReward',
      headerBadges: [
        { label: tr('已破层数'), value: tr('第 {level} 层', { level: session.level }), color: '#F5C451' },
        { label: tr('当前队伍'), value: tr('{count}/6 人', { count: party.length }), color: '#7DD3FC' },
        { label: tr('江湖成就'), value: \`\${ach.unlockedCount}/\${ach.totalCount}\`, color: '#6EE7B7' },
      ],
      widgets: [
        {
          kind: 'cardDraft',
          draftId: session.draftId,
          prompt: tr(
            session.canPickMate
              ? '神兵 · 秘笈 · 豪侠 —— 轻点翻牌揭晓，三者择一'
              : '神兵 · 秘笈 —— 轻点翻牌揭晓（偶数层队友封印）'
          ),
          hint: tr('择定后立即落印并自动存档，无法反悔；亦可点击右下角「再想想」稍后再择。'),
          revealMode: 'flip',
          revealAllLabel: tr('一键全揭'),
          cardBackTitle: tr('天命'),
          sfx: DRAFT_SFX_CONFIG,
          cards: [weaponCard, bookCard, mateCard],
        },
      ],
      footerHint: tr('提示：点击「再想想」或关闭窗口不会丢失本层奖励，随时可再找怪人领取。'),
      footerActions: [
        {
          id: 'beichou_think_again',
          label: tr('再想想'),
          actionApi: 'CancelBeichouReward',
          tone: 'secondary',
          closeAfter: true,
        },
      ],
    };
  }, { id: 'rogue_reward_draft_panel' });
}
`,

  'ui/fortunePavilion': `import type { CustomPanelCardItem, CustomPanelListItem, Jyx3Sdk } from 'jyx3';
import {
  getAchievementSummary,
  getRecords,
  getRunStats,
  mapRarityKey,
} from '../shared/rogueData';
import { ROGUE_SFX } from '../shared/rogueAudio';

export function registerFortuneUi(sdk: Jyx3Sdk) {
  // 1. 宣纸水墨画卷 2 标签页自定义面板「无名谷 · 气运阁」（纯成就与数据统计展示样例）
  sdk.ui.panel('roguelike_hub', () => {
    const tr = sdk.i18n.t;
    const inGame = sdk.state.getParty().length > 0;
    const rec = getRecords();
    const run = getRunStats();
    const ach = getAchievementSummary(rec);
    const clearedFloors = sdk.state.getFlagInt('Level');
    const curFloor = clearedFloors + 1;
    const pct = Math.round((ach.unlockedCount / ach.totalCount) * 100);

    const achievementCards: CustomPanelCardItem[] = ach.entries.map(({ def, current, unlocked, unlockInfo }) => {
      const shown = Math.min(current, def.target);
      const unitLabel = tr(def.unit);
      const catLabel = tr(def.category);
      const rarityLabel = tr(def.rarity);
      return {
        id: def.id,
        title: tr(def.name),
        subtitle: \`[\${catLabel}] \${tr(def.subtitle)}\`,
        description: tr(def.description),
        glyph: tr(def.glyph),
        rarity: mapRarityKey(def.rarity),
        rarityLabel,
        badge: unlocked ? tr('已达成') : \`\${shown}/\${def.target}\${unitLabel}\`,
        active: unlocked,
        locked: !unlocked,
        tags: [catLabel, rarityLabel, tr(unlocked ? '已铭刻' : '进行中')],
        meta: unlocked
          ? unlockInfo
            ? tr('第 {floor} 层达成 · {date}', { floor: unlockInfo.floor, date: unlockInfo.unlockedAt })
            : tr('已铭刻于英雄录')
          : tr('当前进度：{shown} / {target} {unit}', { shown, target: def.target, unit: unitLabel }),
      };
    });

    const runListItems: CustomPanelListItem[] = [
      {
        id: 'run_floor',
        label: tr('当前试炼进度'),
        badge: tr('第 {floor} 层', { floor: curFloor }),
        description: tr('本局已破 {cleared} 层，队伍当前同行 {partyCount} / 6 人。', {
          cleared: clearedFloors,
          partyCount: sdk.state.getParty().length,
        }),
        value: tr('已破 {cleared} 层', { cleared: clearedFloors }),
      },
      {
        id: 'run_combat',
        label: tr('本局战功统计'),
        description: tr('胜场 {wins} 场（无伤 {perfectWins} 场） · 击倒强敌 {kills} 人。', {
          wins: run.wins,
          perfectWins: run.perfectWins,
          kills: run.kills,
        }),
        value: tr('{kills} 斩敌', { kills: run.kills }),
      },
      {
        id: 'run_damage',
        label: tr('本局攻防输出'),
        description: tr('累计造成伤害 {dealt} 点 · 承受伤害 {taken} 点。', {
          dealt: run.damageDealt,
          taken: run.damageTaken,
        }),
        value: tr('最高单击 {max}', { max: run.maxSingleHit }),
      },
      {
        id: 'run_rewards',
        label: tr('本局怪人赏赐择取'),
        description: tr('神兵/宝甲 {weapons} 件 · 武学秘笈 {books} 本 · 江湖队友 {mates} 位。', {
          weapons: run.weaponsPicked,
          books: run.booksPicked,
          mates: run.matesRecruited,
        }),
        value: tr('共 {total} 次', { total: run.weaponsPicked + run.booksPicked + run.matesRecruited }),
      },
    ];

    const lifetimeListItems: CustomPanelListItem[] = [
      {
        id: 'life_runs',
        label: tr('累计踏入无名山谷'),
        description: tr('每一次重整旗鼓，皆铭于青史（跨存档永久留存）。'),
        value: tr('{runs} 次', { runs: rec.runsStarted }),
      },
      {
        id: 'life_damage',
        label: tr('历代累计攻防伤害'),
        description: tr('历代累计造成伤害 {dealt} 点 · 累计承受伤害 {taken} 点。', {
          dealt: rec.totalDamageDealt,
          taken: rec.totalDamageTaken,
        }),
        value: tr('最高单击 {max}', { max: rec.maxSingleHit }),
      },
      {
        id: 'life_rewards',
        label: tr('历代怪人赏赐偏好'),
        description: tr('择取神兵/宝甲 {weapons} 件 · 武学秘笈 {books} 本 · 邀约队友 {mates} 位。', {
          weapons: rec.weaponsPicked,
          books: rec.booksPicked,
          mates: rec.matesRecruited,
        }),
        value: tr('共 {total} 次', { total: rec.weaponsPicked + rec.booksPicked + rec.matesRecruited }),
      },
    ];

    return {
      id: 'roguelike_hub',
      title: tr('无名谷 · 气运阁'),
      subtitle: tr('记无名山谷历代闯关战绩、江湖成就与攻防统计，见证每一次破境成名。'),
      theme: 'ink',
      seal: tr('气运'),
      size: 'xl',
      openSfx: ROGUE_SFX.hover,
      activeTabId: 'achievements',
      headerBadges: [
        { label: tr('江湖成就'), value: \`\${ach.unlockedCount}/\${ach.totalCount}\`, color: '#2A7A5B' },
        { label: tr('历史最高'), value: tr('第 {floor} 层', { floor: rec.bestFloor }), color: '#A66A1F' },
      ],
      tabs: [
        {
          id: 'achievements',
          title: tr('江湖成就'),
          badge: \`\${ach.unlockedCount}/\${ach.totalCount}\`,
          widgets: [
            {
              kind: 'banner',
              title: inGame
                ? tr('第 {floor} 层试炼 · 江湖成就录', { floor: curFloor })
                : tr('无名山谷 · 跨周目江湖成就录'),
              subtitle: tr(
                '成就名录由 MOD 自定义数据表（rogue_achievements）动态驱动，达成后自动跨存档永久留存。'
              ),
              badge: tr('已达成 {pct}%', { pct }),
              tone: 'crimson',
            },
            {
              kind: 'progress',
              label: tr('江湖成就达成度'),
              value: ach.unlockedCount,
              max: ach.totalCount,
              hint: tr('已达成 {unlocked} / {total} 项（{pct}%）', {
                unlocked: ach.unlockedCount,
                total: ach.totalCount,
                pct,
              }),
            },
            { kind: 'divider', label: tr('成就名录') },
            { kind: 'cards', columns: 3, items: achievementCards },
          ],
        },
        {
          id: 'stats',
          title: tr('数据统计'),
          badge: tr('最高{floor}层', { floor: rec.bestFloor }),
          widgets: [
            {
              kind: 'banner',
              title: tr('无名谷 · 历代与本局数据统计'),
              subtitle: tr('实时汇总本局试炼与跨存档历代闯关数据，纯观测记录，不干预战棋数值平衡。'),
              badge: inGame ? tr('当前第 {floor} 层', { floor: curFloor }) : tr('青史总览'),
              tone: 'jade',
            },
            {
              kind: 'stats',
              columns: 4,
              items: [
                {
                  label: tr('历史最高层'),
                  value: tr('第 {floor} 层', { floor: rec.bestFloor }),
                  sub: tr('闯谷巅峰纪录'),
                  color: '#A66A1F',
                },
                {
                  label: tr('累计胜场'),
                  value: tr('{wins} 场', { wins: rec.totalWins }),
                  sub: tr('无伤破阵 {perfectWins} 场', { perfectWins: rec.perfectWins }),
                  color: '#2A7A5B',
                },
                {
                  label: tr('累计斩敌'),
                  value: tr('{kills} 人', { kills: rec.totalKills }),
                  sub: tr('踏谷 {runs} 次', { runs: rec.runsStarted }),
                  color: '#C45B24',
                },
                {
                  label: tr('最高单击'),
                  value: String(rec.maxSingleHit),
                  sub: tr('总输出 {total}', { total: rec.totalDamageDealt }),
                  color: '#B83328',
                },
              ],
            },
            ...(inGame
              ? [
                  { kind: 'divider' as const, label: tr('本局实时数据') },
                  { kind: 'list' as const, items: runListItems },
                ]
              : []),
            { kind: 'divider', label: tr('历代总览统计') },
            { kind: 'list', items: lifetimeListItems },
          ],
        },
      ],
      footerHint: tr(
        '气运阁由纯 MOD 脚本与自定义数据表（rogue_achievements）构建，仅用于展示成就与数据统计。'
      ),
      footerActions: [],
    };
  }, { id: 'rogue_custom_panel' });

  // 2. 探索主 HUD / 战棋 HUD / 侠客面板 / 标题界面扩展（仅展示进度与统计入口）
  sdk.hook('ui.getMainHudExtra', () => {
    const tr = sdk.i18n.t;
    const rec = getRecords();
    const run = getRunStats();
    const ach = getAchievementSummary(rec);
    return {
      difficultyBadge: tr('第{floor}层 · 最高{best}层', {
        floor: sdk.state.getFlagInt('Level') + 1,
        best: rec.bestFloor,
      }),
      statusText: tr('成就：{unlocked}/{total} · 斩敌：{kills}', {
        unlocked: ach.unlockedCount,
        total: ach.totalCount,
        kills: run.kills,
      }),
      quickButtons: [{ id: 'open_fortune_hub', label: tr('✦ 气运阁'), actionApi: 'OpenFortunePavilion' }],
    };
  }, { id: 'rogue_main_hud' });

  sdk.hook('ui.getBattleHudExtra', () => {
    const tr = sdk.i18n.t;
    const rec = getRecords();
    const run = getRunStats();
    const ach = getAchievementSummary(rec);
    return {
      badges: [
        { label: tr('层数'), value: tr('第{floor}层', { floor: sdk.state.getFlagInt('Level') + 1 }), color: '#F5C451' },
        { label: tr('斩敌'), value: tr('{kills}人', { kills: run.kills }), color: '#FF7875' },
        { label: tr('成就'), value: \`\${ach.unlockedCount}/\${ach.totalCount}\`, color: '#6EE7B7' },
      ],
    };
  }, { id: 'rogue_battle_hud' });

  sdk.hook('ui.getRolePanelExtra', () => {
    const tr = sdk.i18n.t;
    const rec = getRecords();
    const run = getRunStats();
    const ach = getAchievementSummary(rec);
    const unlockedNames = ach.entries.filter((e) => e.unlocked).map((e) => tr(e.def.name));
    const lines = [
      tr('历史最高层：<color=#A66A1F>第 {best} 层</color> · 累计胜场：<color=#2A7A5B>{wins} 场</color>', {
        best: rec.bestFloor,
        wins: rec.totalWins,
      }),
      tr('本局战绩：斩敌 <color=#C45B24>{kills} 人</color> · 最高单击 <color=#B83328>{max}</color>', {
        kills: run.kills,
        max: run.maxSingleHit,
      }),
      tr('本局赏赐：神兵 {weapons} · 秘笈 {books} · 队友 {mates}', {
        weapons: run.weaponsPicked,
        books: run.booksPicked,
        mates: run.matesRecruited,
      }),
      tr('已达成江湖成就（{unlocked}/{total}）：', {
        unlocked: ach.unlockedCount,
        total: ach.totalCount,
      }),
      ...(unlockedNames.length === 0
        ? [tr('• 尚未达成成就，开启无名谷试炼即可解锁。')]
        : unlockedNames.map((n) => \`• <color=#2A7A5B>\${n}</color>\`)),
    ];
    return {
      extraLines: [
        tr('江湖成就：<color=#2A7A5B>{unlocked}/{total}</color> · 最高 <color=#A66A1F>第 {best} 层</color>', {
          unlocked: ach.unlockedCount,
          total: ach.totalCount,
          best: rec.bestFloor,
        }),
      ],
      tabs: [{ id: 'rogue_stats', title: tr('无名谷战绩'), lines }],
      actions: [{ id: 'open_hub_from_role', label: tr('✦ 打开气运阁'), actionApi: 'OpenFortunePavilion' }],
    };
  }, { id: 'rogue_role_panel' });

  sdk.hook('ui.getVersionBanner', () => {
    const tr = sdk.i18n.t;
    const rec = getRecords();
    const ach = getAchievementSummary(rec);
    return {
      text: tr('无名谷无限武侠 · 成就 {unlocked}/{total}（最高第 {best} 层）', {
        unlocked: ach.unlockedCount,
        total: ach.totalCount,
        best: rec.bestFloor,
      }),
      extraButtons: [{ id: 'title_fortune_records', label: tr('气运阁'), actionApi: 'OpenFortunePavilion' }],
    };
  }, { id: 'rogue_title_banner' });
}
`,

  index: `import { defineMod } from 'jyx3';
import { registerFortuneApis } from './apis/fortune';
import { registerRogueRules } from './rules/rogueRules';
import {
  evaluateAchievements,
  getAchievements,
  resetRunStats,
  updateRecords,
} from './shared/rogueData';
import { registerFortuneUi } from './ui/fortunePavilion';
import { registerBeichouRewardDraftUi } from './ui/rewardDraft';

export default defineMod((sdk) => {
  const achCount = getAchievements().length;
  sdk.log(\`[无限武侠 MOD 示例] 已加载：气运阁（\${achCount} 项成就与数据统计）及怪人战后三选一抽卡\`);

  sdk.on('game.onNewGame', () => {
    resetRunStats();
    updateRecords((r) => { r.runsStarted += 1; });
    evaluateAchievements(sdk);
    sdk.state.appendLog(sdk.i18n.t('踏入无名山谷，已于「气运阁」开启本局战绩与江湖成就记录。'));
  });

  registerFortuneApis(sdk);
  registerRogueRules(sdk);
  registerFortuneUi(sdk);
  registerBeichouRewardDraftUi(sdk);
});
`,

  'events/init': `import type { StoryContext } from 'jyx3';

export async function run(ctx: StoryContext) {
  await ctx.talk(0, '唔。。。好困。。。。咦，这里是什么地方？');
}
`,

  'events/wumingshangu': `import { jyx3, type DynamicBattleEnemySpec, type StoryContext } from 'jyx3';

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
    await ctx.talk(
      roleId,
      jyx3.i18n.t(
        '当前是第 <color=red>{level}</color> 层，你准备好了吗？\\n记住：每次挑战胜利将<color=red>自动存档</color>，不容反悔。',
        { level }
      )
    );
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
    const level = ctx.sceneApi.getInt('Level');

    const ret = await ctx.callApi<number>('OpenBeichouRewardDraft', rndItem, rndBook, rndTeamMate, level);

    if (ret === 0) ctx.addItem(rndItem, 1);
    else if (ret === 1) ctx.addItem(rndBook, 1);
    else if (ret === 2 && level % 2 === 1) ctx.join(rndTeamMate);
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
