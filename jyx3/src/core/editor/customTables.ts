import type {
  CustomFieldDef,
  CustomFieldType,
  CustomTableDef,
  CustomTableRow,
} from '../schema/modSchema';
import { t } from '../i18n';

export const CUSTOM_FIELD_TYPE_META: Record<
  CustomFieldType,
  { label: string; short: string; tsType: string; description: string }
> = {
  string: { label: '文本 (string)', short: '文本', tsType: 'string', description: '单行或多行字符串' },
  number: { label: '数值 (number)', short: '数值', tsType: 'number', description: '整数或小数数值' },
  boolean: { label: '布尔开关 (boolean)', short: '布尔', tsType: 'boolean', description: '是 / 否开关' },
  enum: { label: '枚举下拉 (enum)', short: '枚举', tsType: 'string', description: '从预定义候选值中选择' },
  ref: { label: '外键引用 (ref)', short: '引用', tsType: 'string', description: '关联内置表或其他自定义表的行 ID' },
  stringList: { label: '标签列表 (string[])', short: '列表', tsType: 'string[]', description: '逗号分隔的字符串数组' },
  json: { label: '嵌套 JSON (json)', short: 'JSON', tsType: 'unknown', description: '任意嵌套对象或数组' },
};

export const BUILTIN_REF_TARGETS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'characters', label: '角色库 (characters)' },
  { id: 'skills', label: '武学库 (skills)' },
  { id: 'items', label: '道具秘籍 (items)' },
  { id: 'scenes', label: '3D 场景 (scenes)' },
  { id: 'battles', label: '战斗配置 (battles)' },
  { id: 'shops', label: '商店货架 (shops)' },
];

export interface CustomTableTemplate {
  id: string;
  label: string;
  description: string;
  table: CustomTableDef;
}

export const CUSTOM_TABLE_TEMPLATES: readonly CustomTableTemplate[] = [
  {
    id: 'relics',
    label: '肉鸽秘宝 / 遗物表',
    description: '适用于肉鸽构筑、圣物、被动天赋词条配置',
    table: {
      id: 'custom_relics',
      name: '秘宝图鉴',
      icon: 'sparkles',
      description: '可自由扩展的肉鸽被动秘宝与数值参数表',
      fields: [
        { key: 'name', label: '名称', type: 'string', required: true, defaultValue: '新秘宝' },
        { key: 'rarity', label: '品质', type: 'enum', options: ['普通', '稀有', '史诗', '传说'], defaultValue: '稀有' },
        { key: 'cost', label: '消耗', type: 'number', required: true, defaultValue: 60 },
        { key: 'effectValue', label: '主效果数值', type: 'number', defaultValue: 15 },
        { key: 'tags', label: '词条标签', type: 'stringList', defaultValue: ['输出'] },
        { key: 'description', label: '效果说明', type: 'string', defaultValue: '' },
      ],
      rows: [
        {
          id: 'relic_sample_1',
          name: '寒玉剑穗',
          rarity: '稀有',
          cost: 50,
          effectValue: 15,
          tags: ['剑术', '暴击+15%'],
          description: '剑法招式暴击率提升 15%。',
        },
      ],
    },
  },
  {
    id: 'quests',
    label: '任务 / 奇遇配置表',
    description: '管理主线/支线任务目标、关联 NPC、奖励道具与银两',
    table: {
      id: 'quests',
      name: '江湖任务表',
      icon: 'scroll',
      description: '配置任务发布人、目标场景、奖励道具与声望',
      fields: [
        { key: 'title', label: '任务名', type: 'string', required: true, defaultValue: '新任务' },
        { key: 'category', label: '类型', type: 'enum', options: ['主线', '支线', '奇遇', '悬赏'], defaultValue: '支线' },
        { key: 'giverId', label: '发布人', type: 'ref', refTarget: 'characters', defaultValue: '' },
        { key: 'rewardItemId', label: '奖励道具', type: 'ref', refTarget: 'items', defaultValue: '' },
        { key: 'rewardSilver', label: '奖励银两', type: 'number', defaultValue: 200 },
        { key: 'repeatable', label: '可重复', type: 'boolean', defaultValue: false },
        { key: 'summary', label: '简介', type: 'string', defaultValue: '' },
      ],
      rows: [
        {
          id: 'quest_01',
          title: '初探江湖',
          category: '支线',
          giverId: '',
          rewardItemId: '',
          rewardSilver: 200,
          repeatable: false,
          summary: '在村口向长老打听近况。',
        },
      ],
    },
  },
  {
    id: 'recipes',
    label: '锻造 / 炼丹配方表',
    description: '定义产物道具、所需材料、花费银两与成功率',
    table: {
      id: 'craft_recipes',
      name: '锻造炼丹配方',
      icon: 'flame',
      description: '支持在脚本中读取配方实现自定义合成面板',
      fields: [
        { key: 'name', label: '配方名称', type: 'string', required: true, defaultValue: '新配方' },
        { key: 'outputItemId', label: '产物道具', type: 'ref', refTarget: 'items', defaultValue: '' },
        { key: 'outputCount', label: '产出数量', type: 'number', defaultValue: 1 },
        { key: 'silverCost', label: '工费银两', type: 'number', defaultValue: 100 },
        { key: 'successRate', label: '成功率(%)', type: 'number', defaultValue: 100 },
        { key: 'materials', label: '材料 JSON', type: 'json', defaultValue: [] },
      ],
      rows: [],
    },
  },
  {
    id: 'factions',
    label: '门派 / 势力关系表',
    description: '配置门派名称、掌门角色、初始声望与阵营倾向',
    table: {
      id: 'factions',
      name: '江湖门派表',
      icon: 'shield',
      description: '定义门派阵营、代表掌门与声望门槛',
      fields: [
        { key: 'name', label: '门派名称', type: 'string', required: true, defaultValue: '新门派' },
        { key: 'alignment', label: '阵营', type: 'enum', options: ['正道', '中立', '邪派', '隐世'], defaultValue: '正道' },
        { key: 'leaderId', label: '掌门/首领', type: 'ref', refTarget: 'characters', defaultValue: '' },
        { key: 'baseRepute', label: '入门声望', type: 'number', defaultValue: 0 },
        { key: 'signatureSkillId', label: '镇派绝学', type: 'ref', refTarget: 'skills', defaultValue: '' },
      ],
      rows: [],
    },
  },
  {
    id: 'blank',
    label: '空白自定义表',
    description: '从零开始自由设计字段结构',
    table: {
      id: 'custom_table',
      name: '新建自定义表',
      icon: 'database',
      description: '',
      fields: [
        { key: 'name', label: '名称', type: 'string', required: true, defaultValue: '' },
        { key: 'value', label: '数值', type: 'number', defaultValue: 0 },
        { key: 'note', label: '备注', type: 'string', defaultValue: '' },
      ],
      rows: [],
    },
  },
];

export function isValidTableId(id: string): boolean {
  return /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(id);
}

export function isValidFieldKey(key: string): boolean {
  return key !== 'id' && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key);
}

export function createDefaultValueForField(field: CustomFieldDef): unknown {
  if (field.defaultValue !== undefined) {
    if (Array.isArray(field.defaultValue)) return [...field.defaultValue];
    if (field.defaultValue && typeof field.defaultValue === 'object') {
      return structuredClone(field.defaultValue);
    }
    return field.defaultValue;
  }
  switch (field.type) {
    case 'number':
      return 0;
    case 'boolean':
      return false;
    case 'enum':
      return field.options?.[0] ?? '';
    case 'stringList':
      return [];
    case 'json':
      return {};
    case 'ref':
    case 'string':
    default:
      return '';
  }
}

export function createDefaultRowForTable(table: CustomTableDef): CustomTableRow {
  const existing = new Set(table.rows.map((r) => r.id));
  const prefix = table.id.replace(/[^a-zA-Z0-9_]/g, '_') || 'row';
  let seq = table.rows.length + 1;
  let id = `${prefix}_${seq}`;
  while (existing.has(id)) {
    seq += 1;
    id = `${prefix}_${seq}`;
  }
  const row: CustomTableRow = { id };
  for (const field of table.fields) {
    row[field.key] = createDefaultValueForField(field);
  }
  return row;
}

export function coerceCellValue(field: CustomFieldDef, raw: unknown): unknown {
  switch (field.type) {
    case 'number': {
      if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
      const num = Number(String(raw ?? '').trim());
      return Number.isFinite(num) ? num : 0;
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return raw;
      const s = String(raw ?? '').trim().toLowerCase();
      return s === 'true' || s === '1' || s === 'yes' || s === '是';
    }
    case 'stringList': {
      if (Array.isArray(raw)) return raw.map((x) => String(x).trim()).filter(Boolean);
      return String(raw ?? '')
        .split(/[,，;；\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    case 'json': {
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        try {
          return JSON.parse(trimmed);
        } catch {
          return raw;
        }
      }
      return raw;
    }
    case 'enum':
    case 'ref':
    case 'string':
    default:
      return raw === undefined || raw === null ? '' : String(raw);
  }
}

export function toPascalCase(raw: string): string {
  const parts = raw
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CustomRow';
  const joined = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
  return /^[0-9]/.test(joined) ? `T${joined}` : joined;
}

function fieldTsType(field: CustomFieldDef): string {
  switch (field.type) {
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'stringList':
      return 'string[]';
    case 'json':
      return 'unknown';
    case 'enum':
      if (field.options && field.options.length > 0) {
        return field.options.map((o) => JSON.stringify(o)).join(' | ');
      }
      return 'string';
    case 'ref':
    case 'string':
    default:
      return 'string';
  }
}

export function generateCustomTableTsInterface(table: CustomTableDef): string {
  const ifaceName = `${toPascalCase(table.id)}Row`;
  const lines = [`export interface ${ifaceName} {`, `  id: string;`];
  for (const field of table.fields) {
    const opt = field.required ? '' : '?';
    const comment = field.label ? ` /** ${field.label}${field.description ? ` — ${field.description}` : ''} */` : '';
    if (comment) lines.push(` ${comment}`);
    lines.push(`  ${field.key}${opt}: ${fieldTsType(field)};`);
  }
  lines.push('}');
  return lines.join('\n');
}

export function generateCustomTableUsageSnippet(table: CustomTableDef): string {
  const ifaceName = `${toPascalCase(table.id)}Row`;
  const firstId = table.rows[0]?.id ?? 'row_1';
  return [
    `import { jyx3 } from 'jyx3';`,
    ``,
    generateCustomTableTsInterface(table),
    ``,
    t('// 读取自定义表「{name}」全部行', { name: table.name }),
    `const allRows = jyx3.data.table<${ifaceName}>(${JSON.stringify(table.id)}).all();`,
    t('// 按 ID 精确查询单行'),
    `const row = jyx3.data.table<${ifaceName}>(${JSON.stringify(table.id)}).get(${JSON.stringify(firstId)});`,
  ].join('\n');
}

/**
 * Generates an optional `declare module 'jyx3'` augmentation block for the active MOD's
 * custom tables so Monaco Editor and external IDEs get typed autocomplete on every column.
 */
export function generateCustomTablesDtsAugmentation(
  tables: readonly CustomTableDef[] | undefined
): string {
  if (!tables || tables.length === 0) return '';
  const bodyLines: string[] = [
    `// Auto-generated from this MOD's customTables definitions`,
    `declare module 'jyx3' {`,
    `  export interface ModCustomTableRowMap {`,
  ];
  for (const table of tables) {
    bodyLines.push(`    ${JSON.stringify(table.id)}: {`);
    bodyLines.push(`      id: string;`);
    for (const field of table.fields) {
      const opt = field.required ? '' : '?';
      bodyLines.push(`      ${field.key}${opt}: ${fieldTsType(field)};`);
    }
    bodyLines.push(`      [key: string]: unknown;`);
    bodyLines.push(`    };`);
  }
  bodyLines.push(`  }`);
  bodyLines.push(`}`);
  return bodyLines.join('\n');
}

function escapeCsvCell(val: unknown): string {
  let str = '';
  if (val === undefined || val === null) {
    str = '';
  } else if (Array.isArray(val)) {
    str = val.join(', ');
  } else if (typeof val === 'object') {
    str = JSON.stringify(val);
  } else {
    str = String(val);
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRowsToCsv(
  columns: ReadonlyArray<{ key: string; label: string }>,
  rows: ReadonlyArray<Record<string, unknown>>
): string {
  const header = columns.map((c) => escapeCsvCell(`${c.label} (${c.key})`)).join(',');
  const body = rows.map((row) => columns.map((c) => escapeCsvCell(row[c.key])).join(','));
  // Prefix UTF-8 BOM so Excel opens Chinese characters cleanly
  return `\uFEFF${[header, ...body].join('\r\n')}`;
}
