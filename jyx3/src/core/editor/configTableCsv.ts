import {
  BattleDefSchema,
  CharacterDefSchema,
  ItemDefSchema,
  ShopDefSchema,
  SkillDefSchema,
  legacySexToInt,
  type BattleDef,
  type CharacterDef,
  type CustomFieldDef,
  type CustomFieldType,
  type CustomTableDef,
  type CustomTableRow,
  type ItemDef,
  type ModPackage,
  type ShopDef,
  type SkillDef,
} from '../schema/modSchema';
import {
  createDefaultValueForField,
  isValidFieldKey,
  isValidTableId,
} from './customTables';
import {
  coerceSpreadsheetValue,
  type SpreadsheetCoerceKind,
} from './spreadsheetClipboard';
import { t as tr } from '../i18n';

export type BuiltinConfigTableKey = 'characters' | 'skills' | 'items' | 'battles' | 'shops';
export type ConfigImportMode = 'merge' | 'replace';

export interface CsvColumnSpec {
  key: string;
  label: string;
  kind: Exclude<SpreadsheetCoerceKind, 'summary' | 'avatar'>;
  optional?: boolean;
  min?: number;
  max?: number;
  integer?: boolean;
  options?: ReadonlyArray<{ value: string; label: string }>;
  aliases?: ReadonlyArray<string>;
}

export interface BuiltinTableCsvSpec<T extends { id: string }> {
  key: BuiltinConfigTableKey;
  label: string;
  columns: ReadonlyArray<CsvColumnSpec>;
  minRows: number;
  validateRow: (row: unknown) => { ok: true; data: T } | { ok: false; error: string };
  createDefaultRow: (id: string, mod: ModPackage) => T;
}

export interface CsvColumnMappingInfo {
  headerIndex: number;
  rawHeader: string;
  matchedKey: string | null;
  matchedLabel?: string;
  /** True when the header cell is blank or prefixed with `#` / `//` (developer comment column, ignored on JSON import). */
  isCommentColumn?: boolean;
}

export interface ParsedTableImportPreview<T extends { id: string } = { id: string }> {
  tableKey: BuiltinConfigTableKey | `custom:${string}`;
  tableId: string;
  tableLabel: string;
  sourceFileName: string;
  headers: string[];
  columnMappings: CsvColumnMappingInfo[];
  matchedColumnKeys: string[];
  unmatchedHeaders: string[];
  /** Number of developer comment columns (blank header or `#`/`//` prefix) silently skipped. */
  commentColumnCount?: number;
  totalSourceRows: number;
  validRows: T[];
  /** Rows keyed by ID with ONLY the columns explicitly present in CSV (used in merge mode). */
  partialUpdatesById: Record<string, Record<string, unknown>>;
  /** Extra keys extracted from `_extraJson` per row ID if present. */
  extraJsonById: Record<string, Record<string, unknown>>;
  addedCount: number;
  updatedCount: number;
  existingCount: number;
  removedCountInReplace: number;
  skippedCount: number;
  warnings: string[];
  errors: string[];
}

const EXTRA_JSON_COL_KEY = '_extraJson';

const MODEL_STYLE_CHOICES = [
  { value: 'hero', label: '侠客 (hero)' },
  { value: 'swordswoman', label: '女侠 (swordswoman)' },
  { value: 'elder', label: '长老 (elder)' },
  { value: 'monk', label: '高僧 (monk)' },
  { value: 'bandit', label: '贼寇 (bandit)' },
  { value: 'villain', label: '魔头 (villain)' },
  { value: 'scholar', label: '书生 (scholar)' },
  { value: 'merchant', label: '商贾 (merchant)' },
  { value: 'none', label: '空模型（不可见）' },
];


const MP_TYPE_CHOICES = [
  { value: 'yin', label: '阴' },
  { value: 'yang', label: '阳' },
  { value: 'harmony', label: '调和' },
];

const SKILL_CATEGORY_CHOICES = [
  { value: 'quanzhang', label: '拳掌' },
  { value: 'yujian', label: '御剑' },
  { value: 'shuadao', label: '耍刀' },
  { value: 'qimen', label: '奇门' },
  { value: 'anqi', label: '暗器' },
  { value: 'neigong', label: '内功' },
  { value: 'heal', label: '医疗' },
  { value: 'poison', label: '用毒' },
];

const SKILL_COVER_CHOICES = [
  { value: 'POINT', label: '单体 POINT' },
  { value: 'LINE', label: '直线 LINE' },
  { value: 'CROSS', label: '十字 CROSS' },
  { value: 'RECT', label: '矩形 RECT' },
  { value: 'RHOMBUS', label: '菱形 RHOMBUS' },
];

const SKILL_VFX_CHOICES = [
  { value: 'slash', label: '剑气斩 (slash)' },
  { value: 'palm', label: '掌风波 (palm)' },
  { value: 'flame', label: '烈焰焚 (flame)' },
  { value: 'beam', label: '气劲柱 (beam)' },
  { value: 'frost', label: '寒冰气 (frost)' },
  { value: 'sword_rain', label: '万剑雨 (sword_rain)' },
  { value: 'poison_mist', label: '剧毒瘴 (poison_mist)' },
  { value: 'golden_heal', label: '金光疗 (golden_heal)' },
];

const ITEM_TYPE_CHOICES = [
  { value: 'weapon', label: '武器' },
  { value: 'armor', label: '防具' },
  { value: 'consumable', label: '丹药/消耗' },
  { value: 'manual', label: '武学秘籍' },
  { value: 'hidden_weapon', label: '暗器' },
  { value: 'quest', label: '剧情物品' },
];

export const BUILTIN_TABLE_KEYS: readonly BuiltinConfigTableKey[] = [
  'characters',
  'skills',
  'items',
  'battles',
  'shops',
];

export const BUILTIN_TABLE_CSV_SPECS: {
  characters: BuiltinTableCsvSpec<CharacterDef>;
  skills: BuiltinTableCsvSpec<SkillDef>;
  items: BuiltinTableCsvSpec<ItemDef>;
  battles: BuiltinTableCsvSpec<BattleDef>;
  shops: BuiltinTableCsvSpec<ShopDef>;
} = {
  characters: {
    key: 'characters',
    label: '角色库',
    minRows: 1,
    columns: [
      { key: 'id', label: 'ID', kind: 'id', aliases: ['行 id', '角色id', '编号'] },
      { key: 'name', label: '姓名', kind: 'string', aliases: ['名称', '角色名'] },
      { key: 'title', label: '称号', kind: 'string' },
      { key: 'portraitId', label: '头像 ID', kind: 'string', aliases: ['头像'] },
      { key: 'modelStyle', label: '3D 体型', kind: 'enum', options: MODEL_STYLE_CHOICES },
      { key: 'sex', label: '性别', kind: 'number', min: 0, max: 99, integer: true },
      { key: 'level', label: '等级', kind: 'number', min: 1, integer: true },
      { key: 'exp', label: '经验', kind: 'number', min: 0, integer: true },
      { key: 'maxHp', label: '生命', kind: 'number', min: 10, integer: true },
      { key: 'maxMp', label: '内力', kind: 'number', min: 0, integer: true },
      { key: 'mpType', label: '内力属性', kind: 'enum', options: MP_TYPE_CHOICES },
      { key: 'attack', label: '攻击', kind: 'number', min: 1, integer: true },
      { key: 'defence', label: '防御', kind: 'number', min: 0, integer: true },
      { key: 'qinggong', label: '轻功', kind: 'number', min: 1, integer: true },
      { key: 'iq', label: '资质', kind: 'number', min: 1, integer: true },
      { key: 'heal', label: '医疗', kind: 'number', min: 0, integer: true },
      { key: 'usePoison', label: '用毒', kind: 'number', min: 0, integer: true },
      { key: 'dePoison', label: '解毒', kind: 'number', min: 0, integer: true },
      { key: 'antiPoison', label: '抗毒', kind: 'number', min: 0, integer: true },
      { key: 'quanzhang', label: '拳掌', kind: 'number', min: 0, integer: true },
      { key: 'yujian', label: '御剑', kind: 'number', min: 0, integer: true },
      { key: 'shuadao', label: '耍刀', kind: 'number', min: 0, integer: true },
      { key: 'qimen', label: '奇门', kind: 'number', min: 0, integer: true },
      { key: 'anqi', label: '暗器', kind: 'number', min: 0, integer: true },
      { key: 'wuxuechangshi', label: '武学常识', kind: 'number', min: 0, integer: true },
      { key: 'pinde', label: '品德', kind: 'number', integer: true },
      { key: 'shengwang', label: '声望', kind: 'number', min: 0, integer: true },
      { key: 'attackPoison', label: '攻击带毒', kind: 'number', min: 0, integer: true },
      { key: 'zuoyouhubo', label: '左右互搏', kind: 'boolean' },
      { key: 'hpInc', label: '生命成长', kind: 'number', min: 1, integer: true },
      { key: 'weaponId', label: '装备武器', kind: 'ref', optional: true },
      { key: 'armorId', label: '装备防具', kind: 'ref', optional: true },
      { key: 'skills', label: '已学武功 JSON', kind: 'json', aliases: ['已学武功', '武功'] },
      { key: 'items', label: '携带道具 JSON', kind: 'json', aliases: ['携带道具'] },
      { key: 'gltfUrl', label: '自定义模型', kind: 'string', optional: true },
      { key: 'leaveEventId', label: '离队事件', kind: 'string', optional: true },
      { key: 'bio', label: '人物小传', kind: 'string' },
      { key: 'defaultDialogue', label: '默认交互台词', kind: 'string', optional: true },
    ],
    validateRow: (row) => {
      const res = CharacterDefSchema.safeParse(row);
      if (res.success) return { ok: true, data: res.data };
      return {
        ok: false,
        error: res.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('；'),
      };
    },
    createDefaultRow: (id, mod) => ({
      id,
      name: id,
      title: tr('江湖侠士'),
      portraitId: '0',
      modelStyle: 'hero',
      sex: 0,
      level: 1,
      exp: 0,
      maxHp: 180,
      maxMp: 120,
      mpType: 'harmony',
      attack: 28,
      defence: 20,
      qinggong: 30,
      iq: 65,
      heal: 10,
      usePoison: 0,
      dePoison: 5,
      antiPoison: 15,
      quanzhang: 20,
      yujian: 20,
      shuadao: 15,
      qimen: 10,
      anqi: 10,
      wuxuechangshi: 20,
      pinde: 60,
      shengwang: 0,
      attackPoison: 0,
      zuoyouhubo: false,
      hpInc: 18,
      skills: mod.skills[0] ? [{ skillId: mod.skills[0].id, level: 1 }] : [],
      items: [],
      bio: '',
    }),
  },

  skills: {
    key: 'skills',
    label: '武学库',
    minRows: 1,
    columns: [
      { key: 'id', label: 'ID', kind: 'id', aliases: ['行 id', '武学id', '编号'] },
      { key: 'name', label: '武学名称', kind: 'string', aliases: ['名称'] },
      { key: 'category', label: '类别', kind: 'enum', options: SKILL_CATEGORY_CHOICES },
      { key: 'coverType', label: '范围形状', kind: 'enum', options: SKILL_COVER_CHOICES },
      { key: 'castRange', label: '施法距离', kind: 'number', min: 0, max: 15, integer: true },
      { key: 'coverSize', label: '溅射半径', kind: 'number', min: 1, max: 8, integer: true },
      { key: 'basePower', label: '基础威力', kind: 'number', min: 0, integer: true },
      { key: 'levelBonus', label: '每级成长', kind: 'number', min: 0, integer: true },
      { key: 'mpCost', label: '耗内', kind: 'number', min: 0, integer: true },
      { key: 'tiliCost', label: '耗体', kind: 'number', min: 0, integer: true },
      { key: 'vfxStyle', label: '招式特效', kind: 'enum', options: SKILL_VFX_CHOICES },
      { key: 'poisonPower', label: '施毒', kind: 'number', min: 0, integer: true },
      { key: 'healPower', label: '疗伤', kind: 'number', min: 0, integer: true },
      { key: 'detoxPower', label: '解毒', kind: 'number', min: 0, integer: true },
      { key: 'description', label: '招式说明', kind: 'string', aliases: ['说明'] },
      { key: 'damageType', label: '伤害类型', kind: 'number', integer: true, optional: true },
      { key: 'audio', label: '招式音效', kind: 'string', optional: true },
      { key: 'audio2', label: '命中音效', kind: 'string', optional: true },
      { key: 'weaponCode', label: '兵器代码', kind: 'number', integer: true, optional: true },
      { key: 'isGhostShadowOn', label: '残影开关', kind: 'boolean', optional: true },
      { key: 'ghostShadowColor', label: '残影颜色', kind: 'string', optional: true },
      { key: 'iconUrl', label: '武学图标', kind: 'string', optional: true },
    ],
    validateRow: (row) => {
      const res = SkillDefSchema.safeParse(row);
      if (res.success) return { ok: true, data: res.data };
      return {
        ok: false,
        error: res.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('；'),
      };
    },
    createDefaultRow: (id) => ({
      id,
      name: id,
      category: 'yujian',
      coverType: 'POINT',
      castRange: 2,
      coverSize: 1,
      mpCost: 15,
      tiliCost: 5,
      basePower: 180,
      levelBonus: 28,
      poisonPower: 0,
      healPower: 0,
      detoxPower: 0,
      vfxStyle: 'slash',
      description: '',
    }),
  },

  items: {
    key: 'items',
    label: '道具秘籍',
    minRows: 0,
    columns: [
      { key: 'id', label: 'ID', kind: 'id', aliases: ['行 id', '道具id', '编号'] },
      { key: 'name', label: '物品名称', kind: 'string', aliases: ['名称'] },
      { key: 'type', label: '类型', kind: 'enum', options: ITEM_TYPE_CHOICES },
      { key: 'iconId', label: '图标 ID', kind: 'string', aliases: ['图标'] },
      { key: 'price', label: '价格', kind: 'number', min: 0, integer: true },
      { key: 'consumable', label: '消耗品', kind: 'boolean' },
      { key: 'attack', label: '加攻', kind: 'number', integer: true },
      { key: 'defence', label: '加防', kind: 'number', integer: true },
      { key: 'qinggong', label: '加轻', kind: 'number', integer: true },
      { key: 'maxHp', label: '加生命', kind: 'number', integer: true },
      { key: 'maxMp', label: '加内力', kind: 'number', integer: true },
      { key: 'hpRestore', label: '回血', kind: 'number', integer: true },
      { key: 'mpRestore', label: '回内', kind: 'number', integer: true },
      { key: 'tiliRestore', label: '回体', kind: 'number', integer: true },
      { key: 'hurtRestore', label: '疗伤', kind: 'number', integer: true },
      { key: 'poisonRestore', label: '解毒', kind: 'number', integer: true },
      { key: 'poisonAttack', label: '攻击带毒', kind: 'number', integer: true },
      { key: 'teachesSkillId', label: '传授武功', kind: 'ref', optional: true },
      { key: 'needMpType', label: '内力属性要求', kind: 'enum', options: MP_TYPE_CHOICES, optional: true },
      { key: 'setsMpType', label: '修炼后内力属性', kind: 'enum', options: MP_TYPE_CHOICES, optional: true },
      { key: 'expNeeded', label: '修炼经验', kind: 'number', min: 1, integer: true },
      { key: 'description', label: '物品说明', kind: 'string', aliases: ['说明'] },
    ],
    validateRow: (row) => {
      const res = ItemDefSchema.safeParse(row);
      if (res.success) return { ok: true, data: res.data };
      return {
        ok: false,
        error: res.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('；'),
      };
    },
    createDefaultRow: (id) => ({
      id,
      name: id,
      iconId: 'scroll',
      type: 'consumable',
      price: 0,
      description: '',
      attack: 0,
      defence: 0,
      qinggong: 0,
      maxHp: 0,
      maxMp: 0,
      hpRestore: 0,
      mpRestore: 0,
      tiliRestore: 0,
      hurtRestore: 0,
      poisonRestore: 0,
      poisonAttack: 0,
      expNeeded: 120,
      consumable: true,
    }),
  },

  battles: {
    key: 'battles',
    label: '战斗配置',
    minRows: 0,
    columns: [
      { key: 'id', label: 'ID', kind: 'id', aliases: ['行 id', '战斗id', '编号'] },
      { key: 'name', label: '战斗名称', kind: 'string', aliases: ['名称'] },
      { key: 'sceneId', label: '战场场景', kind: 'ref' },
      { key: 'bgmId', label: '战斗 BGM', kind: 'string' },
      { key: 'canRetreat', label: '可撤退', kind: 'boolean' },
      { key: 'maxPartySize', label: '上阵上限', kind: 'number', min: 1, max: 30, integer: true },
      { key: 'rewardExp', label: '奖励经验', kind: 'number', min: 0, integer: true },
      { key: 'rewardSilver', label: '奖励银两', kind: 'number', min: 0, integer: true },
      { key: 'enemies', label: '敌方阵容 JSON', kind: 'json', aliases: ['敌方阵容', '敌人'] },
      { key: 'rewardItems', label: '奖励道具 JSON', kind: 'json', aliases: ['奖励道具'] },
      { key: 'teamMates', label: '固定队友', kind: 'stringList', optional: true },
      { key: 'autoTeamMates', label: '自动队友', kind: 'stringList', optional: true },
      { key: 'battleSceneGltfUrl', label: '独立战场模型', kind: 'string', optional: true },
      { key: 'battleSceneMetaUrl', label: '战场 Meta', kind: 'string', optional: true },
      { key: 'fixedCamera', label: '固定视角', kind: 'boolean', optional: true },
      { key: 'shadowOnlyNodePaths', label: '仅阴影节点 JSON', kind: 'json', optional: true },
      { key: 'battleGrid', label: '自定义战棋网格 JSON', kind: 'json', optional: true },
    ],
    validateRow: (row) => {
      const res = BattleDefSchema.safeParse(row);
      if (res.success) return { ok: true, data: res.data };
      return {
        ok: false,
        error: res.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('；'),
      };
    },
    createDefaultRow: (id, mod) => ({
      id,
      name: id,
      sceneId: mod.scenes[0]?.id ?? 'scene_0',
      bgmId: '5',
      canRetreat: true,
      maxPartySize: 6,
      enemies: mod.characters[0] ? [{ characterId: mod.characters[0].id }] : [{ characterId: 'hero' }],
      rewardExp: 120,
      rewardSilver: 0,
      rewardItems: [],
    }),
  },

  shops: {
    key: 'shops',
    label: '商店货架',
    minRows: 0,
    columns: [
      { key: 'id', label: 'ID', kind: 'id', aliases: ['行 id', '商店id', '编号'] },
      { key: 'name', label: '商店名称', kind: 'string', aliases: ['名称'] },
      { key: 'keeperName', label: '掌柜姓名', kind: 'string' },
      { key: 'triggerEventId', label: '触发事件', kind: 'string', optional: true },
      { key: 'items', label: '货架商品 JSON', kind: 'json', aliases: ['货架商品', '商品'] },
    ],
    validateRow: (row) => {
      const res = ShopDefSchema.safeParse(row);
      if (res.success) return { ok: true, data: res.data };
      return {
        ok: false,
        error: res.error.issues.map((i) => `${i.path.join('.') || 'row'}: ${i.message}`).join('；'),
      };
    },
    createDefaultRow: (id) => ({
      id,
      name: id,
      keeperName: tr('掌柜'),
      items: [],
    }),
  },
};

/**
 * RFC-4180 compliant CSV parser supporting UTF-8 BOM, CRLF/LF/CR, quoted commas,
 * doubled quotes (`""`), and multiline quoted text.
 */
export function parseCsvText(raw: string): string[][] {
  if (!raw) return [];
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  // Trim trailing completely empty lines
  while (rows.length > 0 && rows[rows.length - 1].every((c) => c.trim() === '')) {
    rows.pop();
  }
  return rows;
}

function serializeCsvCellValue(val: unknown, kind?: CsvColumnSpec['kind']): string {
  if (val === undefined || val === null) return '';
  if (kind === 'stringList') {
    if (Array.isArray(val)) return val.map((x) => String(x)).join(', ');
    return String(val);
  }
  if (kind === 'json' || typeof val === 'object') {
    return JSON.stringify(val);
  }
  return String(val);
}

function escapeCsvCell(str: string): string {
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatCsvMatrix(
  columns: ReadonlyArray<{ key: string; label: string; kind?: CsvColumnSpec['kind'] }>,
  rows: ReadonlyArray<Record<string, unknown>>
): string {
  const headerLine = columns
    .map((c) => escapeCsvCell(`${c.label} (${c.key})`))
    .join(',');
  const bodyLines = rows.map((row) =>
    columns
      .map((c) => escapeCsvCell(serializeCsvCellValue(row[c.key], c.kind)))
      .join(',')
  );
  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

/**
 * Extracts a column key from common header formats:
 * - `姓名 (name)` or `姓名（name）` -> `name`
 * - exact schema key `name` / case-insensitive `NAME`
 * - Chinese label `姓名` or alias
 */
export function resolveHeaderColumnKey(
  rawHeader: string,
  columns: ReadonlyArray<CsvColumnSpec>
): CsvColumnSpec | { key: typeof EXTRA_JSON_COL_KEY; label: string; kind: 'json' } | null {
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;

  // Match trailing parenthesized key: `Label (key)` or `Label（key）`
  const parenMatch = trimmed.match(/[（(]\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*[）)]\s*$/);
  const extractedKey = parenMatch?.[1];

  if (
    extractedKey === EXTRA_JSON_COL_KEY ||
    trimmed === EXTRA_JSON_COL_KEY ||
    trimmed.toLowerCase() === '_extrajson'
  ) {
    return { key: EXTRA_JSON_COL_KEY, label: tr('扩展字段'), kind: 'json' };
  }

  if (extractedKey) {
    const exact = columns.find((c) => c.key === extractedKey);
    if (exact) return exact;
    const lower = extractedKey.toLowerCase();
    const ci = columns.find((c) => c.key.toLowerCase() === lower);
    if (ci) return ci;
  }

  const exactKey = columns.find((c) => c.key === trimmed);
  if (exactKey) return exactKey;

  const lowerTrimmed = trimmed.toLowerCase();
  const ciKey = columns.find((c) => c.key.toLowerCase() === lowerTrimmed);
  if (ciKey) return ciKey;

  const byLabel = columns.find((c) => c.label.trim().toLowerCase() === lowerTrimmed);
  if (byLabel) return byLabel;

  const byAlias = columns.find((c) =>
    c.aliases?.some((a) => a.trim().toLowerCase() === lowerTrimmed)
  );
  if (byAlias) return byAlias;

  return null;
}

function buildRowsWithOptionalExtraJson(
  columns: ReadonlyArray<CsvColumnSpec>,
  rows: ReadonlyArray<Record<string, unknown>>
): {
  exportCols: Array<{ key: string; label: string; kind?: CsvColumnSpec['kind'] }>;
  exportRows: Array<Record<string, unknown>>;
} {
  const knownKeys = new Set(columns.map((c) => c.key));
  let hasExtra = false;
  const exportRows = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const c of columns) {
      out[c.key] = row[c.key];
    }
    const extras: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      if (!knownKeys.has(k) && v !== undefined) {
        extras[k] = v;
      }
    }
    if (Object.keys(extras).length > 0) {
      hasExtra = true;
      out[EXTRA_JSON_COL_KEY] = extras;
    }
    return out;
  });

  const exportCols: Array<{ key: string; label: string; kind?: CsvColumnSpec['kind'] }> =
    columns.map((c) => ({ key: c.key, label: c.label, kind: c.kind }));
  if (hasExtra) {
    exportCols.push({ key: EXTRA_JSON_COL_KEY, label: tr('扩展字段'), kind: 'json' });
  }
  return { exportCols, exportRows };
}

export function isCommentColumnHeader(rawHeader: string): boolean {
  const trimmed = rawHeader.trim();
  return trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('//');
}

export function isCommentDataRow(cells: ReadonlyArray<string>, idColIdx: number): boolean {
  const rawId = (cells[idColIdx] ?? '').trim();
  return rawId.startsWith('#') || rawId.startsWith('//');
}

/**
 * Builds header + row value matrices for any built-in config table (`characters`, `skills`,
 * `items`, `battles`, `shops`), preserving native numbers/booleans for Excel export.
 */
export function exportBuiltinTableToMatrix(
  tableKey: BuiltinConfigTableKey,
  mod: ModPackage
): {
  headers: string[];
  rows: Array<Array<string | number | boolean>>;
} {
  const spec = BUILTIN_TABLE_CSV_SPECS[tableKey];
  const rawRows = mod[tableKey] as unknown as Array<Record<string, unknown>>;
  const { exportCols, exportRows } = buildRowsWithOptionalExtraJson(spec.columns, rawRows);
  const headers = exportCols.map((c) => `${c.label} (${c.key})`);
  const rows = exportRows.map((row) =>
    exportCols.map((c) => {
      const val = row[c.key];
      if (val === undefined || val === null) return '';
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'boolean') return val;
      return serializeCsvCellValue(val, c.kind);
    })
  );
  return { headers, rows };
}

/**
 * Exports any built-in config table (`characters`, `skills`, `items`, `battles`, `shops`)
 * to lossless UTF-8 BOM CSV text.
 */
export function exportBuiltinTableToCsv(
  tableKey: BuiltinConfigTableKey,
  mod: ModPackage
): string {
  const spec = BUILTIN_TABLE_CSV_SPECS[tableKey];
  const rawRows = mod[tableKey] as unknown as Array<Record<string, unknown>>;
  const { exportCols, exportRows } = buildRowsWithOptionalExtraJson(spec.columns, rawRows);
  return formatCsvMatrix(exportCols, exportRows);
}

/**
 * Builds canonical CsvColumnSpec[] for a user-defined custom table.
 */
export function getCustomTableCsvColumns(table: CustomTableDef): CsvColumnSpec[] {
  const cols: CsvColumnSpec[] = [
    { key: 'id', label: tr('行 ID'), kind: 'id', aliases: ['id', tr('行id'), tr('编号')] },
  ];
  for (const field of table.fields) {
    cols.push({
      key: field.key,
      label: field.label,
      kind: field.type,
      optional: !field.required,
      options:
        field.type === 'enum' && field.options
          ? field.options.map((o) => ({ value: o, label: o }))
          : undefined,
    });
  }
  return cols;
}

/**
 * Builds header + row value matrices for a user-defined CustomTableDef (used by Excel export).
 */
export function exportCustomTableToMatrix(table: CustomTableDef): {
  headers: string[];
  rows: Array<Array<string | number | boolean>>;
} {
  const cols = getCustomTableCsvColumns(table);
  const { exportCols, exportRows } = buildRowsWithOptionalExtraJson(
    cols,
    table.rows as unknown as Array<Record<string, unknown>>
  );
  const headers = exportCols.map((c) => `${c.label} (${c.key})`);
  const rows = exportRows.map((row) =>
    exportCols.map((c) => {
      const val = row[c.key];
      if (val === undefined || val === null) return '';
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'boolean') return val;
      return serializeCsvCellValue(val, c.kind);
    })
  );
  return { headers, rows };
}

/**
 * Exports a user-defined CustomTableDef to lossless UTF-8 BOM CSV text.
 */
export function exportCustomTableToCsv(table: CustomTableDef): string {
  const cols = getCustomTableCsvColumns(table);
  const { exportCols, exportRows } = buildRowsWithOptionalExtraJson(
    cols,
    table.rows as unknown as Array<Record<string, unknown>>
  );
  return formatCsvMatrix(exportCols, exportRows);
}

function coerceCsvCellBySpec(col: CsvColumnSpec, rawCell: string): unknown {
  const trimmed = rawCell.trim();
  if (trimmed === '') {
    if (col.optional) return undefined;
    if (col.kind === 'stringList') return [];
    if (col.kind === 'json') return undefined;
    if (col.kind === 'string' || col.kind === 'ref' || col.kind === 'enum') return '';
    if (col.kind === 'boolean') return false;
    if (col.kind === 'number') {
      return col.min !== undefined ? col.min : 0;
    }
    return '';
  }

  const val = coerceSpreadsheetValue(col.kind, rawCell, {
    min: col.min,
    max: col.max,
    options: col.options,
  });

  if (col.kind === 'number' && typeof val === 'number') {
    let n = col.integer ? Math.round(val) : val;
    if (col.min !== undefined) n = Math.max(col.min, n);
    if (col.max !== undefined) n = Math.min(col.max, n);
    return n;
  }

  return val;
}

function getRefOptionsForBuiltin(mod: ModPackage): Record<string, Array<{ value: string; label: string }>> {
  return {
    weaponId: mod.items.map((i) => ({ value: i.id, label: `${i.name} (${i.id})` })),
    armorId: mod.items.map((i) => ({ value: i.id, label: `${i.name} (${i.id})` })),
    teachesSkillId: mod.skills.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` })),
    sceneId: mod.scenes.map((sc) => ({ value: sc.id, label: `${sc.name} (${sc.id})` })),
  };
}

/**
 * Parses a 2D string matrix (from CSV or Excel .xlsx) against a built-in table (`characters`,
 * `skills`, `items`, `battles`, `shops`), automatically ignoring developer comment columns
 * (blank header cell or `#`/`//` prefix) and comment rows.
 */
export function parseBuiltinTableMatrixImport<K extends BuiltinConfigTableKey>(
  tableKey: K,
  matrix: ReadonlyArray<ReadonlyArray<string>>,
  mod: ModPackage,
  sourceFileName = `${tableKey}.csv`
): ParsedTableImportPreview<ModPackage[K][number]> {
  const spec = BUILTIN_TABLE_CSV_SPECS[tableKey] as unknown as BuiltinTableCsvSpec<
    ModPackage[K][number]
  >;
  const existingRows = mod[tableKey] as unknown as Array<ModPackage[K][number]>;
  const existingById = new Map<string, ModPackage[K][number]>(existingRows.map((r) => [r.id, r]));
  const refOpts = getRefOptionsForBuiltin(mod);

  const warnings: string[] = [];
  const errors: string[] = [];

  if (matrix.length === 0) {
    errors.push(tr('CSV 文件为空，未检测到表头和数据行'));
    return {
      tableKey,
      tableId: tableKey,
      tableLabel: spec.label,
      sourceFileName,
      headers: [],
      columnMappings: [],
      matchedColumnKeys: [],
      unmatchedHeaders: [],
      commentColumnCount: 0,
      totalSourceRows: 0,
      validRows: [],
      partialUpdatesById: {},
      extraJsonById: {},
      addedCount: 0,
      updatedCount: 0,
      existingCount: existingRows.length,
      removedCountInReplace: existingRows.length,
      skippedCount: 0,
      warnings,
      errors,
    };
  }

  const headers = [...matrix[0]];
  const columnMappings: CsvColumnMappingInfo[] = [];
  const matchedCols: Array<{
    idx: number;
    spec: CsvColumnSpec | { key: typeof EXTRA_JSON_COL_KEY; label: string; kind: 'json' };
  }> = [];
  const unmatchedHeaders: string[] = [];
  let commentColumnCount = 0;
  const seenKeys = new Set<string>();

  headers.forEach((rawHeader, idx) => {
    if (isCommentColumnHeader(rawHeader)) {
      commentColumnCount += 1;
      columnMappings.push({ headerIndex: idx, rawHeader, matchedKey: null, isCommentColumn: true });
      return;
    }
    const resolved = resolveHeaderColumnKey(rawHeader, spec.columns);
    if (!resolved) {
      columnMappings.push({ headerIndex: idx, rawHeader, matchedKey: null });
      if (rawHeader.trim()) unmatchedHeaders.push(rawHeader.trim());
      return;
    }
    if (seenKeys.has(resolved.key)) {
      warnings.push(tr('检测到重复列「{rawHeader}」({key})，已以后出现列为准', { rawHeader, key: resolved.key }));
    }
    seenKeys.add(resolved.key);
    columnMappings.push({
      headerIndex: idx,
      rawHeader,
      matchedKey: resolved.key,
      matchedLabel: resolved.label,
    });
    matchedCols.push({ idx, spec: resolved });
  });

  const idCol = matchedCols.find((m) => m.spec.key === 'id');
  if (!idCol) {
    errors.push(tr('CSV 表头缺少必需的主键列「ID (id)」'));
  }
  if (unmatchedHeaders.length > 0) {
    warnings.push(tr('以下未识别列将被忽略：{val}', { val: unmatchedHeaders.join('、') }));
  }

  const dataRows = matrix.slice(1);
  const validRows: Array<ModPackage[K][number]> = [];
  const partialUpdatesById: Record<string, Record<string, unknown>> = {};
  const extraJsonById: Record<string, Record<string, unknown>> = {};
  const seenImportIds = new Set<string>();
  let skippedCount = 0;

  if (idCol) {
    for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
      const cells = dataRows[rIdx];
      if (cells.every((c) => c.trim() === '')) continue;
      if (isCommentDataRow(cells, idCol.idx)) continue;
      const lineNum = rIdx + 2;
      const rawId = (cells[idCol.idx] ?? '').trim();
      if (!rawId) {
        // Ignore rows that only contain developer notes in comment columns
        const hasRealData = matchedCols.some((mc) => (cells[mc.idx] ?? '').trim() !== '');
        if (!hasRealData) continue;
        skippedCount += 1;
        warnings.push(tr('第 {lineNum} 行缺少 ID，已跳过', { lineNum }));
        continue;
      }
      if (seenImportIds.has(rawId)) {
        warnings.push(tr('第 {lineNum} 行存在重复 ID「{rawId}」，将覆盖前一行', { lineNum, rawId }));
      }

      const existing = existingById.get(rawId);
      const base: Record<string, unknown> = existing
        ? structuredClone(existing as unknown as Record<string, unknown>)
        : (spec.createDefaultRow(rawId, mod) as unknown as Record<string, unknown>);

      const partial: Record<string, unknown> = { id: rawId };
      let parsedExtras: Record<string, unknown> | undefined;

      // Apply _extraJson first so explicit CSV columns always take priority.
      // When the sheet includes _extraJson, clear stale unknown keys first so deletions in Excel take effect.
      const extraCol = matchedCols.find((m) => m.spec.key === EXTRA_JSON_COL_KEY);
      if (extraCol) {
        const knownColKeys = new Set(spec.columns.map((c) => c.key));
        const rawExtra = (cells[extraCol.idx] ?? '').trim();
        let extraParseFailed = false;
        if (rawExtra) {
          try {
            const obj = JSON.parse(rawExtra);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              parsedExtras = obj as Record<string, unknown>;
            } else {
              extraParseFailed = true;
              warnings.push(tr('第 {lineNum} 行 ({rawId}) 的 _extraJson 不是对象，已忽略扩展字段', { lineNum, rawId }));
            }
          } catch {
            extraParseFailed = true;
            warnings.push(tr('第 {lineNum} 行 ({rawId}) 的 _extraJson 解析失败，已忽略扩展字段', { lineNum, rawId }));
          }
        }
        if (!extraParseFailed) {
          for (const key of Object.keys(base)) {
            if (!knownColKeys.has(key)) delete base[key];
          }
          if (parsedExtras) Object.assign(base, parsedExtras);
        }
      }

      for (const mc of matchedCols) {
        if (mc.spec.key === 'id' || mc.spec.key === EXTRA_JSON_COL_KEY) continue;
        const colSpec = mc.spec as CsvColumnSpec;
        const rawCell = cells[mc.idx] ?? '';
        const effectiveSpec: CsvColumnSpec =
          colSpec.kind === 'ref' && refOpts[colSpec.key]
            ? { ...colSpec, options: refOpts[colSpec.key] }
            : colSpec;
        const coerced =
          tableKey === 'characters' && colSpec.key === 'sex' && rawCell.trim() !== ''
            ? legacySexToInt(rawCell.trim())
            : coerceCsvCellBySpec(effectiveSpec, rawCell);

        // Preserve valid existing/default JSON array if cell was blank on non-optional json column;
        // for optional JSON columns (e.g. battleGrid / shadowOnlyNodePaths), blank clears the field.
        if (colSpec.kind === 'json' && coerced === undefined) {
          if (colSpec.optional) {
            delete base[colSpec.key];
            partial[colSpec.key] = undefined;
          }
          continue;
        }
        // Preserve valid default non-empty string for required fields like name/sceneId if blank
        if ((colSpec.key === 'name' || colSpec.key === 'sceneId') && !String(coerced ?? '').trim()) {
          continue;
        }
        // For battles.enemies, ensure at least 1 enemy slot when importing blank/empty array
        if (
          tableKey === 'battles' &&
          colSpec.key === 'enemies' &&
          (!Array.isArray(coerced) || coerced.length === 0)
        ) {
          warnings.push(tr('第 {lineNum} 行 ({rawId}) 敌方阵容为空，已保留默认敌人配置', { lineNum, rawId }));
          continue;
        }
        // Preserve explicit empty arrays (e.g. autoTeamMates: []) on existing rows when cell is blank
        if (
          colSpec.optional &&
          colSpec.kind === 'stringList' &&
          coerced === undefined &&
          existing &&
          Array.isArray((existing as unknown as Record<string, unknown>)[colSpec.key]) &&
          ((existing as unknown as Record<string, unknown>)[colSpec.key] as unknown[]).length === 0
        ) {
          base[colSpec.key] = [];
          partial[colSpec.key] = [];
          continue;
        }

        if (coerced === undefined && colSpec.optional) {
          delete base[colSpec.key];
          partial[colSpec.key] = undefined;
        } else {
          base[colSpec.key] = coerced;
          partial[colSpec.key] = coerced;
        }
      }

      const validated = spec.validateRow(base);
      if (!validated.ok) {
        skippedCount += 1;
        warnings.push(tr('第 {lineNum} 行 ({rawId}) 校验未通过：{error}', { lineNum, rawId, error: validated.error }));
        continue;
      }

      // Deduplicate by ID keeping latest row
      if (seenImportIds.has(rawId)) {
        const prevIndex = validRows.findIndex((x) => x.id === rawId);
        if (prevIndex >= 0) validRows.splice(prevIndex, 1);
      }
      seenImportIds.add(rawId);
      validRows.push(validated.data);
      partialUpdatesById[rawId] = partial;
      if (parsedExtras) extraJsonById[rawId] = parsedExtras;
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const row of validRows) {
    if (existingById.has(row.id)) updatedCount += 1;
    else addedCount += 1;
  }

  return {
    tableKey,
    tableId: tableKey,
    tableLabel: spec.label,
    sourceFileName,
    headers,
    columnMappings,
    matchedColumnKeys: Array.from(seenKeys),
    unmatchedHeaders,
    commentColumnCount,
    totalSourceRows: dataRows.filter((r) => !r.every((c) => c.trim() === '')).length,
    validRows,
    partialUpdatesById,
    extraJsonById,
    addedCount,
    updatedCount,
    existingCount: existingRows.length,
    removedCountInReplace: Math.max(0, existingRows.length - updatedCount),
    skippedCount,
    warnings,
    errors,
  };
}

/**
 * Parses CSV text against a built-in table (`characters`, `skills`, `items`, `battles`, `shops`)
 * and produces a validated preview with exact added/updated/skipped metrics.
 */
export function parseBuiltinTableCsvImport<K extends BuiltinConfigTableKey>(
  tableKey: K,
  csvText: string,
  mod: ModPackage,
  sourceFileName = `${tableKey}.csv`
): ParsedTableImportPreview<ModPackage[K][number]> {
  return parseBuiltinTableMatrixImport(tableKey, parseCsvText(csvText), mod, sourceFileName);
}

/**
 * Parses a 2D string matrix (from CSV or Excel .xlsx) against an existing CustomTableDef,
 * ignoring blank-header or `#`/`//`-prefixed developer comment columns.
 */
export function parseCustomTableMatrixImport(
  table: CustomTableDef,
  matrix: ReadonlyArray<ReadonlyArray<string>>,
  sourceFileName = `${table.id}.csv`
): ParsedTableImportPreview<CustomTableRow> {
  const cols = getCustomTableCsvColumns(table);
  const existingById = new Map<string, CustomTableRow>(table.rows.map((r) => [r.id, r]));

  const warnings: string[] = [];
  const errors: string[] = [];

  if (matrix.length === 0) {
    errors.push(tr('CSV 文件为空，未检测到表头和数据行'));
    return {
      tableKey: `custom:${table.id}`,
      tableId: table.id,
      tableLabel: table.name,
      sourceFileName,
      headers: [],
      columnMappings: [],
      matchedColumnKeys: [],
      unmatchedHeaders: [],
      commentColumnCount: 0,
      totalSourceRows: 0,
      validRows: [],
      partialUpdatesById: {},
      extraJsonById: {},
      addedCount: 0,
      updatedCount: 0,
      existingCount: table.rows.length,
      removedCountInReplace: table.rows.length,
      skippedCount: 0,
      warnings,
      errors,
    };
  }

  const headers = [...matrix[0]];
  const columnMappings: CsvColumnMappingInfo[] = [];
  const matchedCols: Array<{
    idx: number;
    spec: CsvColumnSpec | { key: typeof EXTRA_JSON_COL_KEY; label: string; kind: 'json' };
  }> = [];
  const unmatchedHeaders: string[] = [];
  let commentColumnCount = 0;
  const seenKeys = new Set<string>();

  headers.forEach((rawHeader, idx) => {
    if (isCommentColumnHeader(rawHeader)) {
      commentColumnCount += 1;
      columnMappings.push({ headerIndex: idx, rawHeader, matchedKey: null, isCommentColumn: true });
      return;
    }
    const resolved = resolveHeaderColumnKey(rawHeader, cols);
    if (!resolved) {
      columnMappings.push({ headerIndex: idx, rawHeader, matchedKey: null });
      if (rawHeader.trim()) unmatchedHeaders.push(rawHeader.trim());
      return;
    }
    seenKeys.add(resolved.key);
    columnMappings.push({
      headerIndex: idx,
      rawHeader,
      matchedKey: resolved.key,
      matchedLabel: resolved.label,
    });
    matchedCols.push({ idx, spec: resolved });
  });

  const idCol = matchedCols.find((m) => m.spec.key === 'id');
  if (!idCol) {
    errors.push(tr('CSV 表头缺少必需的主键列「行 ID (id)」'));
  }
  if (unmatchedHeaders.length > 0) {
    warnings.push(tr('以下未定义字段列将被忽略：{val}', { val: unmatchedHeaders.join('、') }));
  }

  const dataRows = matrix.slice(1);
  const validRows: CustomTableRow[] = [];
  const partialUpdatesById: Record<string, Record<string, unknown>> = {};
  const extraJsonById: Record<string, Record<string, unknown>> = {};
  const seenImportIds = new Set<string>();
  let skippedCount = 0;

  if (idCol) {
    for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
      const cells = dataRows[rIdx];
      if (cells.every((c) => c.trim() === '')) continue;
      if (isCommentDataRow(cells, idCol.idx)) continue;
      const lineNum = rIdx + 2;
      const rawId = (cells[idCol.idx] ?? '').trim();
      if (!rawId) {
        const hasRealData = matchedCols.some((mc) => (cells[mc.idx] ?? '').trim() !== '');
        if (!hasRealData) continue;
        skippedCount += 1;
        warnings.push(tr('第 {lineNum} 行缺少行 ID，已跳过', { lineNum }));
        continue;
      }

      const existing = existingById.get(rawId);
      const base: CustomTableRow = existing
        ? structuredClone(existing)
        : (() => {
            const fresh: CustomTableRow = { id: rawId };
            for (const f of table.fields) {
              fresh[f.key] = createDefaultValueForField(f);
            }
            return fresh;
          })();

      const partial: Record<string, unknown> = { id: rawId };
      let parsedExtras: Record<string, unknown> | undefined;

      const extraCol = matchedCols.find((m) => m.spec.key === EXTRA_JSON_COL_KEY);
      if (extraCol) {
        const knownCustomKeys = new Set(['id', ...table.fields.map((f) => f.key)]);
        const rawExtra = (cells[extraCol.idx] ?? '').trim();
        let extraParseFailed = false;
        if (rawExtra) {
          try {
            const obj = JSON.parse(rawExtra);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
              parsedExtras = obj as Record<string, unknown>;
            } else {
              extraParseFailed = true;
              warnings.push(tr('第 {lineNum} 行 ({rawId}) 的 _extraJson 不是对象，已忽略', { lineNum, rawId }));
            }
          } catch {
            extraParseFailed = true;
            warnings.push(tr('第 {lineNum} 行 ({rawId}) 的 _extraJson 解析失败，已忽略', { lineNum, rawId }));
          }
        }
        if (!extraParseFailed) {
          for (const key of Object.keys(base)) {
            if (!knownCustomKeys.has(key)) delete base[key];
          }
          if (parsedExtras) Object.assign(base, parsedExtras);
        }
      }

      for (const mc of matchedCols) {
        if (mc.spec.key === 'id' || mc.spec.key === EXTRA_JSON_COL_KEY) continue;
        const colSpec = mc.spec as CsvColumnSpec;
        const fieldDef = table.fields.find((f) => f.key === colSpec.key);
        const rawCell = cells[mc.idx] ?? '';
        const trimmed = rawCell.trim();
        const hadKey = existing !== undefined && Object.prototype.hasOwnProperty.call(existing, colSpec.key);
        const prevVal = hadKey ? existing[colSpec.key] : undefined;

        if (trimmed === '') {
          // 1. Preserve omitted keys on existing rows
          if (existing !== undefined && !hadKey) {
            delete base[colSpec.key];
            partial[colSpec.key] = undefined;
            continue;
          }
          // 2. Preserve explicit null on existing rows across all field types
          if (existing !== undefined && prevVal === null) {
            base[colSpec.key] = null;
            partial[colSpec.key] = null;
            continue;
          }
          // 3. Number / boolean / json serialize 0 / false / {} / [] as non-empty cells,
          //    so an empty cell means null unless the field is required (or a new row has an explicit default).
          if (
            fieldDef &&
            (fieldDef.type === 'number' || fieldDef.type === 'boolean' || fieldDef.type === 'json')
          ) {
            const val =
              !fieldDef.required && (existing !== undefined || fieldDef.defaultValue === undefined)
                ? null
                : createDefaultValueForField(fieldDef);
            base[colSpec.key] = val;
            partial[colSpec.key] = val;
            continue;
          }
          // 4. stringList empty cell restores [] rather than overwriting with a non-empty defaultValue
          if (fieldDef && fieldDef.type === 'stringList') {
            base[colSpec.key] = [];
            partial[colSpec.key] = [];
            continue;
          }
          // 5. string / enum / ref: preserve '' on existing rows; apply defaultValue only for new rows
          if (fieldDef && (fieldDef.type === 'string' || fieldDef.type === 'enum' || fieldDef.type === 'ref')) {
            const val =
              existing !== undefined
                ? ''
                : fieldDef.required || fieldDef.defaultValue !== undefined
                  ? createDefaultValueForField(fieldDef)
                  : '';
            base[colSpec.key] = val;
            partial[colSpec.key] = val;
            continue;
          }
        }

        // Explicit literal "null" in Excel clears nullable number / boolean / json cells to null
        if (
          trimmed.toLowerCase() === 'null' &&
          fieldDef &&
          !fieldDef.required &&
          (fieldDef.type === 'number' || fieldDef.type === 'boolean' || fieldDef.type === 'json')
        ) {
          base[colSpec.key] = null;
          partial[colSpec.key] = null;
          continue;
        }

        const coerced = coerceCsvCellBySpec(colSpec, rawCell);
        base[colSpec.key] = coerced;
        partial[colSpec.key] = coerced;
      }

      if (seenImportIds.has(rawId)) {
        warnings.push(tr('第 {lineNum} 行存在重复 ID「{rawId}」，将覆盖前一行', { lineNum, rawId }));
        const prevIdx = validRows.findIndex((x) => x.id === rawId);
        if (prevIdx >= 0) validRows.splice(prevIdx, 1);
      }
      seenImportIds.add(rawId);
      validRows.push(base);
      partialUpdatesById[rawId] = partial;
      if (parsedExtras) extraJsonById[rawId] = parsedExtras;
    }
  }

  let addedCount = 0;
  let updatedCount = 0;
  for (const row of validRows) {
    if (existingById.has(row.id)) updatedCount += 1;
    else addedCount += 1;
  }

  return {
    tableKey: `custom:${table.id}`,
    tableId: table.id,
    tableLabel: table.name,
    sourceFileName,
    headers,
    columnMappings,
    matchedColumnKeys: Array.from(seenKeys),
    unmatchedHeaders,
    commentColumnCount,
    totalSourceRows: dataRows.filter((r) => !r.every((c) => c.trim() === '')).length,
    validRows,
    partialUpdatesById,
    extraJsonById,
    addedCount,
    updatedCount,
    existingCount: table.rows.length,
    removedCountInReplace: Math.max(0, table.rows.length - updatedCount),
    skippedCount,
    warnings,
    errors,
  };
}

/**
 * Parses CSV text against an existing user-defined CustomTableDef.
 */
export function parseCustomTableCsvImport(
  table: CustomTableDef,
  csvText: string,
  sourceFileName = `${table.id}.csv`
): ParsedTableImportPreview<CustomTableRow> {
  return parseCustomTableMatrixImport(table, parseCsvText(csvText), sourceFileName);
}

/**
 * Applies a parsed single-table CSV preview into a mutable ModPackage draft.
 */
export function applyTableCsvPreviewToMod(
  draft: ModPackage,
  preview: ParsedTableImportPreview,
  mode: ConfigImportMode
): { ok: true; added: number; updated: number; total: number } | { ok: false; error: string } {
  if (preview.errors.length > 0) {
    return { ok: false, error: preview.errors[0] };
  }

  if (preview.tableKey.startsWith('custom:')) {
    const tid = preview.tableKey.slice('custom:'.length);
    const tbl = (draft.customTables ?? []).find((t) => t.id === tid);
    if (!tbl) {
      return { ok: false, error: tr('未找到自定义表「{tid}」', { tid }) };
    }
    const incoming = preview.validRows as CustomTableRow[];
    if (mode === 'replace') {
      tbl.rows = structuredClone(incoming);
      return {
        ok: true,
        added: preview.addedCount,
        updated: preview.updatedCount,
        total: tbl.rows.length,
      };
    }

    const byId = new Map<string, CustomTableRow>(tbl.rows.map((r) => [r.id, r]));
    let added = 0;
    let updated = 0;
    for (const row of incoming) {
      const target = byId.get(row.id);
      if (target) {
        const extras = preview.extraJsonById[row.id];
        if (extras) Object.assign(target, structuredClone(extras));
        const partial = preview.partialUpdatesById[row.id] ?? row;
        for (const [k, v] of Object.entries(partial)) {
          if (k === 'id') continue;
          target[k] = v !== undefined && typeof v === 'object' ? structuredClone(v) : v;
        }
        updated += 1;
      } else {
        tbl.rows.push(structuredClone(row));
        added += 1;
      }
    }
    return { ok: true, added, updated, total: tbl.rows.length };
  }

  const key = preview.tableKey as BuiltinConfigTableKey;
  const spec = BUILTIN_TABLE_CSV_SPECS[key];
  if (mode === 'replace' && preview.validRows.length < spec.minRows) {
    return {
      ok: false,
      error: tr('「{label}」至少需保留 {minRows} 行记录，无法用空表覆盖', { label: spec.label, minRows: spec.minRows }),
    };
  }

  if (mode === 'replace') {
    (draft as unknown as Record<string, unknown>)[key] = structuredClone(preview.validRows);
    return {
      ok: true,
      added: preview.addedCount,
      updated: preview.updatedCount,
      total: preview.validRows.length,
    };
  }

  const list = draft[key] as unknown as Array<Record<string, unknown> & { id: string }>;
  const byId = new Map(list.map((r) => [r.id, r]));
  let added = 0;
  let updated = 0;
  for (const row of preview.validRows) {
    const target = byId.get(row.id);
    if (target) {
      const extras = preview.extraJsonById[row.id];
      if (extras) Object.assign(target, structuredClone(extras));
      const partial = preview.partialUpdatesById[row.id];
      if (partial) {
        for (const [k, v] of Object.entries(partial)) {
          if (k === 'id') continue;
          if (v === undefined) delete target[k];
          else target[k] = typeof v === 'object' ? structuredClone(v) : v;
        }
      } else {
        Object.assign(target, structuredClone(row));
      }
      updated += 1;
    } else {
      list.push(structuredClone(row as unknown as Record<string, unknown> & { id: string }));
      added += 1;
    }
  }
  return { ok: true, added, updated, total: list.length };
}

function sanitizeInferredId(raw: string, fallback: string): string {
  const stem = raw
    .replace(/\.csv$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!stem) return fallback;
  const candidate = /^[a-zA-Z_]/.test(stem) ? stem : `t_${stem}`;
  return isValidTableId(candidate) ? candidate : fallback;
}

function inferFieldTypeFromValues(values: string[]): CustomFieldType {
  const nonEmpty = values.map((v) => v.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return 'string';
  if (nonEmpty.every((v) => /^-?\d+(\.\d+)?$/.test(v))) return 'number';
  if (
    nonEmpty.every((v) => {
      const l = v.toLowerCase();
      return l === 'true' || l === 'false' || l === '是' || l === '否';
    })
  ) {
    return 'boolean';
  }
  if (
    nonEmpty.every(
      (v) =>
        (v.startsWith('{') && v.endsWith('}')) ||
        (v.startsWith('[') && v.endsWith(']'))
    )
  ) {
    try {
      for (const v of nonEmpty) JSON.parse(v);
      return 'json';
    } catch {
      return 'string';
    }
  }
  return 'string';
}

/**
 * Infers a brand-new CustomTableDef from an arbitrary 2D matrix (CSV or Excel .xlsx),
 * skipping blank-header or `#`/`//`-prefixed developer comment columns.
 */
export function inferCustomTableFromMatrix(
  fileName: string,
  matrix: ReadonlyArray<ReadonlyArray<string>>,
  existingCustomIds: ReadonlySet<string>
): { table: CustomTableDef; commentColumnCount: number; warnings: string[]; errors: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];
  const baseName =
    fileName.replace(/^.*\//, '').replace(/\.(csv|xlsx)$/i, '').trim() || 'custom_table';
  let tableId = sanitizeInferredId(baseName, 'custom_table');
  let seq = 2;
  while (existingCustomIds.has(tableId)) {
    tableId = `${sanitizeInferredId(baseName, 'custom_table')}_${seq++}`;
  }

  if (matrix.length === 0) {
    errors.push(tr('文件「{fileName}」为空', { fileName }));
    return {
      table: { id: tableId, name: baseName, icon: 'database', fields: [], rows: [] },
      commentColumnCount: 0,
      warnings,
      errors,
    };
  }

  const headers = matrix[0];
  const dataRows = matrix.slice(1).filter((r) => !r.every((c) => c.trim() === ''));

  let idColIdx = -1;
  let commentColumnCount = 0;
  const colDefs: Array<{ idx: number; key: string; label: string }> = [];
  const usedKeys = new Set<string>();

  headers.forEach((raw, idx) => {
    if (isCommentColumnHeader(raw)) {
      commentColumnCount += 1;
      return;
    }
    const trimmed = raw.trim();
    const paren = trimmed.match(/^(.*?)\s*[（(]\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*[）)]\s*$/);
    const label = paren ? paren[1].trim() || paren[2] : trimmed;
    const rawKey = paren ? paren[2] : trimmed;
    const lowerKey = rawKey.toLowerCase();

    if (
      idColIdx < 0 &&
      (lowerKey === 'id' || lowerKey === '行id' || lowerKey === '行 id' || lowerKey === '编号')
    ) {
      idColIdx = idx;
      return;
    }

    let key = rawKey.replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!key || !isValidFieldKey(key)) {
      key = `col_${idx + 1}`;
    }
    let suffix = 2;
    const baseKey = key;
    while (usedKeys.has(key) || key === 'id') {
      key = `${baseKey}_${suffix++}`;
    }
    usedKeys.add(key);
    colDefs.push({ idx, key, label });
  });

  if (idColIdx < 0) {
    warnings.push(tr('未检测到 ID 列，已自动按行号生成行 ID（{tableId}_1, ...）', { tableId }));
  }

  const activeRows =
    idColIdx >= 0 ? dataRows.filter((r) => !isCommentDataRow(r, idColIdx)) : dataRows;

  const fields: CustomFieldDef[] = colDefs.map((cd) => {
    const sampleVals = activeRows.map((r) => r[cd.idx] ?? '');
    const inferredType = inferFieldTypeFromValues(sampleVals);
    const hasBlanks = sampleVals.some((v) => v.trim() === '');
    return {
      key: cd.key,
      label: cd.label,
      type: inferredType,
      ...(hasBlanks && (inferredType === 'number' || inferredType === 'boolean' || inferredType === 'json')
        ? {}
        : {
            defaultValue:
              inferredType === 'number'
                ? 0
                : inferredType === 'boolean'
                  ? false
                  : inferredType === 'stringList'
                    ? []
                    : inferredType === 'json'
                      ? {}
                      : '',
          }),
    };
  });

  const rows: CustomTableRow[] = [];
  const usedRowIds = new Set<string>();
  activeRows.forEach((cells, rIdx) => {
    let id = idColIdx >= 0 ? (cells[idColIdx] ?? '').trim() : '';
    if (!id) {
      const hasData = colDefs.some((cd) => (cells[cd.idx] ?? '').trim() !== '');
      if (!hasData) return;
      id = `${tableId}_${rIdx + 1}`;
    }
    while (usedRowIds.has(id)) {
      id = `${id}_${rIdx + 1}`;
    }
    usedRowIds.add(id);

    const row: CustomTableRow = { id };
    for (let i = 0; i < colDefs.length; i++) {
      const cd = colDefs[i];
      const field = fields[i];
      const rawCell = cells[cd.idx] ?? '';
      const trimmed = rawCell.trim();
      if (
        (trimmed === '' || trimmed.toLowerCase() === 'null') &&
        (field.type === 'number' || field.type === 'boolean' || field.type === 'json')
      ) {
        row[field.key] = null;
      } else {
        row[field.key] = coerceCsvCellBySpec(
          { key: field.key, label: field.label, kind: field.type },
          rawCell
        );
      }
    }
    rows.push(row);
  });

  return {
    table: {
      id: tableId,
      name: baseName,
      icon: 'database',
      description: tr('从表格文件「{fileName}」导入生成的自定义数据表', { fileName }),
      fields,
      rows,
    },
    commentColumnCount,
    warnings,
    errors,
  };
}

/**
 * Infers a brand-new CustomTableDef from an arbitrary CSV file when importing
 * an unknown CSV table into a project.
 */
export function inferCustomTableFromCsv(
  fileName: string,
  csvText: string,
  existingCustomIds: ReadonlySet<string>
): { table: CustomTableDef; warnings: string[]; errors: string[] } {
  const res = inferCustomTableFromMatrix(fileName, parseCsvText(csvText), existingCustomIds);
  return { table: res.table, warnings: res.warnings, errors: res.errors };
}
