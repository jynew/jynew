import { describe, expect, it } from 'vitest';
import type { CustomTableDef } from '../../schema/modSchema';
import {
  coerceCellValue,
  createDefaultRowForTable,
  exportRowsToCsv,
  generateCustomTableTsInterface,
  generateCustomTablesDtsAugmentation,
  generateCustomTableUsageSnippet,
  isValidFieldKey,
  isValidTableId,
} from '../customTables';

const SAMPLE_TABLE: CustomTableDef = {
  id: 'rogue_relics',
  name: '秘境秘宝图鉴',
  fields: [
    { key: 'name', label: '名称', type: 'string', required: true, defaultValue: '新秘宝' },
    { key: 'rarity', label: '品质', type: 'enum', options: ['稀有', '史诗', '传说'], defaultValue: '稀有' },
    { key: 'cost', label: '灵气消耗', type: 'number', required: true, defaultValue: 60 },
    { key: 'enabled', label: '启用', type: 'boolean', defaultValue: true },
    { key: 'tags', label: '词条', type: 'stringList', defaultValue: ['暴击'] },
  ],
  rows: [
    { id: 'jianxin', name: '剑心通明', rarity: '传说', cost: 60, enabled: true, tags: ['暴击+22%', '会心倍伤'] },
  ],
};

describe('customTables helpers', () => {
  it('validates table IDs and field keys strictly', () => {
    expect(isValidTableId('rogue_relics')).toBe(true);
    expect(isValidTableId('sect-quests')).toBe(true);
    expect(isValidTableId('123invalid')).toBe(false);
    expect(isValidTableId('')).toBe(false);

    expect(isValidFieldKey('cost')).toBe(true);
    expect(isValidFieldKey('_bonus2')).toBe(true);
    expect(isValidFieldKey('id')).toBe(false);
    expect(isValidFieldKey('bad-key')).toBe(false);
  });

  it('creates unique default rows honoring field defaults', () => {
    const row = createDefaultRowForTable(SAMPLE_TABLE);
    expect(row.id).toBe('rogue_relics_2');
    expect(row.name).toBe('新秘宝');
    expect(row.rarity).toBe('稀有');
    expect(row.cost).toBe(60);
    expect(row.enabled).toBe(true);
    expect(row.tags).toEqual(['暴击']);
  });

  it('coerces cell values across number, boolean, stringList, and json', () => {
    expect(coerceCellValue(SAMPLE_TABLE.fields[2], '85')).toBe(85);
    expect(coerceCellValue(SAMPLE_TABLE.fields[2], 'bad')).toBe(0);
    expect(coerceCellValue(SAMPLE_TABLE.fields[3], 'true')).toBe(true);
    expect(coerceCellValue(SAMPLE_TABLE.fields[3], 'false')).toBe(false);
    expect(coerceCellValue(SAMPLE_TABLE.fields[4], '吸血, 反伤，连斩')).toEqual(['吸血', '反伤', '连斩']);
    expect(coerceCellValue({ key: 'meta', label: 'Meta', type: 'json' }, '{"a":1}')).toEqual({ a: 1 });
  });

  it('generates clean TypeScript interfaces, SDK usage snippets, and d.ts augmentations', () => {
    const iface = generateCustomTableTsInterface(SAMPLE_TABLE);
    expect(iface).toContain('export interface RogueRelicsRow');
    expect(iface).toContain('cost: number;');
    expect(iface).toContain(`rarity?: "稀有" | "史诗" | "传说";`);

    const snippet = generateCustomTableUsageSnippet(SAMPLE_TABLE);
    expect(snippet).toContain(`jyx3.data.table<RogueRelicsRow>("rogue_relics").all()`);
    expect(snippet).toContain(`.get("jianxin")`);

    const dts = generateCustomTablesDtsAugmentation([SAMPLE_TABLE]);
    expect(dts).toContain(`declare module 'jyx3'`);
    expect(dts).toContain(`"rogue_relics"`);
  });

  it('exports CSV with UTF-8 BOM and RFC-4180 quoting', () => {
    const csv = exportRowsToCsv(
      [
        { key: 'id', label: 'ID' },
        { key: 'name', label: '名称' },
        { key: 'tags', label: '词条' },
      ],
      SAMPLE_TABLE.rows
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('jianxin,剑心通明,"暴击+22%, 会心倍伤"');
  });
});
