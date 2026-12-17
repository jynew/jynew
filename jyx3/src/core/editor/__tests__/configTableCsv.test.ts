import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../../data/blankMod';
import type { ModPackage } from '../../schema/modSchema';
import {
  applyProjectConfigImportPlan,
  exportAllConfigTablesToJson,
  exportAllConfigTablesToZip,
  parseProjectConfigImportFiles,
  retargetProjectImportItem,
} from '../configTableBundle';
import {
  applyTableCsvPreviewToMod,
  BUILTIN_TABLE_KEYS,
  exportBuiltinTableToCsv,
  exportCustomTableToCsv,
  parseBuiltinTableCsvImport,
  parseCsvText,
  parseCustomTableCsvImport,
} from '../configTableCsv';
import { createZipArchive, readZipArchive } from '../zipArchive';

function buildRichTestMod(): ModPackage {
  const base = createBlankMod();
  base.meta.id = 'test-mod';
  base.meta.name = '测试武侠工程';
  base.meta.author = 'Tester';
  base.skills[0] = {
    ...base.skills[0],
    description: '第一行招式说明\n含逗号,与"双引号"',
    vfxConfig: { primaryColor: '#ffaa00', scale: 1.5 },
  };
  base.items.push({
    id: 'sword_01',
    name: '玄铁重剑',
    iconId: 'sword',
    type: 'weapon',
    price: 500,
    description: '重剑无锋，大巧不工',
    attack: 45,
    defence: 5,
    qinggong: -3,
    maxHp: 0,
    maxMp: 0,
    hpRestore: 0,
    mpRestore: 0,
    tiliRestore: 0,
    hurtRestore: 0,
    poisonRestore: 0,
    poisonAttack: 0,
    expNeeded: 120,
    consumable: false,
    requiredStat: { stat: 'attack', min: 30 },
  });
  base.battles.push({
    id: 'battle_01',
    name: '山门试剑',
    sceneId: base.scenes[0].id,
    bgmId: '5',
    canRetreat: true,
    maxPartySize: 4,
    enemies: [{ characterId: base.characters[0].id, levelOverride: 5 }],
    rewardExp: 300,
    rewardSilver: 200,
    rewardItems: [{ itemId: 'sword_01', count: 1 }],
    teamMates: [base.characters[0].id],
  });
  base.shops.push({
    id: 'shop_01',
    name: '客栈杂货铺',
    keeperName: '佟掌柜',
    items: [{ itemId: 'sword_01', price: 480, stock: 2 }],
  });
  base.customTables = [
    {
      id: 'rogue_relics',
      name: '肉鸽秘宝图鉴',
      icon: 'sparkles',
      description: '被动秘宝配置',
      fields: [
        { key: 'name', label: '秘宝名称', type: 'string', required: true },
        { key: 'rarity', label: '品质', type: 'enum', options: ['稀有', '史诗', '传说'] },
        { key: 'cost', label: '花费', type: 'number', defaultValue: 50 },
        { key: 'active', label: '启用', type: 'boolean', defaultValue: true },
        { key: 'tags', label: '标签', type: 'stringList', defaultValue: [] },
        { key: 'meta', label: '扩展参数', type: 'json', defaultValue: {} },
      ],
      rows: [
        {
          id: 'relic_1',
          name: '寒玉剑穗',
          rarity: '史诗',
          cost: 80,
          active: true,
          tags: ['剑术', '暴击'],
          meta: { critBonus: 0.15 },
        },
      ],
    },
  ];
  return base;
}

describe('configTableCsv single-table codec', () => {
  it('parses RFC-4180 CSV with BOM, quoted commas, doubled quotes, and multiline cells', () => {
    const csv = '\uFEFFid,name,desc\r\n1,"令狐,冲","第一行\n""剑意""纵横"\r\n2,任盈盈,琴箫合奏\r\n\r\n';
    const matrix = parseCsvText(csv);
    expect(matrix).toEqual([
      ['id', 'name', 'desc'],
      ['1', '令狐,冲', '第一行\n"剑意"纵横'],
      ['2', '任盈盈', '琴箫合奏'],
    ]);
  });

  it('losslessly roundtrips all 5 built-in tables including _extraJson optional fields', () => {
    const original = buildRichTestMod();

    for (const key of BUILTIN_TABLE_KEYS) {
      const csv = exportBuiltinTableToCsv(key, original);
      expect(csv.startsWith('\uFEFF')).toBe(true);

      const copy = structuredClone(original);
      const preview = parseBuiltinTableCsvImport(key, csv, copy);
      expect(preview.errors).toEqual([]);
      expect(preview.validRows.length).toBe(original[key].length);

      const applied = applyTableCsvPreviewToMod(copy, preview, 'replace');
      expect(applied.ok).toBe(true);
      expect(copy[key]).toEqual(original[key]);
    }
  });

  it('merges partial-column CSV updates without losing omitted fields and adds valid new rows', () => {
    const mod = buildRichTestMod();
    const initialCount = mod.characters.length;
    const originalHero = structuredClone(mod.characters[0]);
    const partialCsv = [
      'ID,姓名,攻击',
      `${originalHero.id},超级大侠,188`,
      'char_new_boss,东方不败,350',
    ].join('\r\n');

    const preview = parseBuiltinTableCsvImport('characters', partialCsv, mod);
    expect(preview.errors).toEqual([]);
    expect(preview.updatedCount).toBe(1);
    expect(preview.addedCount).toBe(1);

    const res = applyTableCsvPreviewToMod(mod, preview, 'merge');
    expect(res.ok).toBe(true);
    expect(mod.characters).toHaveLength(initialCount + 1);
    // Existing hero updated only name & attack; skills/portrait/bio preserved!
    expect(mod.characters[0].name).toBe('超级大侠');
    expect(mod.characters[0].attack).toBe(188);
    expect(mod.characters[0].skills).toEqual(originalHero.skills);
    expect(mod.characters[0].portraitId).toBe(originalHero.portraitId);
    // New row created with valid defaults
    const newBoss = mod.characters.find((c) => c.id === 'char_new_boss')!;
    expect(newBoss).toBeDefined();
    expect(newBoss.name).toBe('东方不败');
    expect(newBoss.attack).toBe(350);
    expect(newBoss.maxHp).toBeGreaterThanOrEqual(10);
  });

  it('roundtrips custom tables with enum, boolean, number, stringList, and json fields', () => {
    const mod = buildRichTestMod();
    const table = mod.customTables![0];
    const csv = exportCustomTableToCsv(table);

    const preview = parseCustomTableCsvImport(
      table,
      `${csv}\r\nrelic_2,乾坤袋,传说,150,否,"背包, 银两","{""goldRate"":1.5}"`
    );
    expect(preview.errors).toEqual([]);
    expect(preview.updatedCount).toBe(1);
    expect(preview.addedCount).toBe(1);

    const res = applyTableCsvPreviewToMod(mod, preview, 'merge');
    expect(res.ok).toBe(true);
    expect(mod.customTables![0].rows).toHaveLength(2);
    expect(mod.customTables![0].rows[1]).toMatchObject({
      id: 'relic_2',
      name: '乾坤袋',
      rarity: '传说',
      cost: 150,
      active: false,
      tags: ['背包', '银两'],
      meta: { goldRate: 1.5 },
    });
  });

  it('blocks empty replace on required built-in tables (characters / skills)', () => {
    const mod = buildRichTestMod();
    const emptyBodyCsv = 'ID (id),姓名 (name)\r\n';
    const preview = parseBuiltinTableCsvImport('characters', emptyBodyCsv, mod);
    const res = applyTableCsvPreviewToMod(mod, preview, 'replace');
    expect(res.ok).toBe(false);
  });
});

describe('configTableBundle project-wide export & batch import', () => {
  it('exports all project tables to ZIP and imports cleanly into another project (rebuilding custom table schemas)', async () => {
    const sourceMod = buildRichTestMod();
    const zipBytes = exportAllConfigTablesToZip(sourceMod);
    const entries = await readZipArchive(zipBytes);
    const names = entries.map((e) => e.name);
    expect(names).toContain('manifest.json');
    expect(names).toContain('characters.csv');
    expect(names).toContain('skills.csv');
    expect(names).toContain('items.csv');
    expect(names).toContain('battles.csv');
    expect(names).toContain('shops.csv');
    expect(names).toContain('custom/rogue_relics.csv');

    // Simulate user unzipping and re-zipping inside a top-level folder on Windows/macOS
    const wrappedZip = createZipArchive(
      entries.map((e) => ({ name: `exported_tables/${e.name}`, data: e.data }))
    );

    // Import into a brand-new blank MOD that has NO customTables yet
    const targetMod = createBlankMod();
    targetMod.meta.id = 'target-mod';
    targetMod.meta.name = '目标新工程';
    const plan = await parseProjectConfigImportFiles(
      [{ name: 'exported_tables.zip', bytes: wrappedZip }],
      targetMod
    );
    expect(plan.globalErrors).toEqual([]);
    expect(plan.items).toHaveLength(6); // 5 built-in + 1 custom table

    const customItem = plan.items.find((it) => it.tableId === 'rogue_relics');
    expect(customItem?.kind).toBe('new-custom');

    const result = applyProjectConfigImportPlan(targetMod, plan, 'replace');
    expect(result.ok).toBe(true);
    expect(result.appliedTables).toBe(6);
    expect(result.createdCustomTables).toEqual(['rogue_relics']);
    expect(targetMod.items).toEqual(sourceMod.items);
    expect(targetMod.shops).toEqual(sourceMod.shops);
    expect(targetMod.customTables).toHaveLength(1);
    expect(targetMod.customTables![0].fields).toEqual(sourceMod.customTables![0].fields);
    expect(targetMod.customTables![0].rows).toEqual(sourceMod.customTables![0].rows);
  });

  it('exports & imports project-wide JSON config bundle and extracts tables from full .jyx3mod.json', async () => {
    const sourceMod = buildRichTestMod();
    const jsonBundle = exportAllConfigTablesToJson(sourceMod);
    const bytes = new TextEncoder().encode(JSON.stringify(jsonBundle));

    const targetMod = createBlankMod();
    targetMod.meta.id = 'target-json';
    targetMod.meta.name = 'JSON 目标工程';
    const plan = await parseProjectConfigImportFiles(
      [{ name: 'test-mod_tables.jyx3tables.json', bytes }],
      targetMod
    );
    expect(plan.globalErrors).toEqual([]);
    expect(plan.items).toHaveLength(6);

    const res = applyProjectConfigImportPlan(targetMod, plan, 'merge');
    expect(res.ok).toBe(true);
    expect(targetMod.items.some((i) => i.id === 'sword_01')).toBe(true);
    expect(targetMod.customTables?.[0]?.id).toBe('rogue_relics');

    // Also verify extracting config tables from a full ModPackage JSON
    const fullModBytes = new TextEncoder().encode(JSON.stringify(sourceMod));
    const targetFromFull = createBlankMod();
    targetFromFull.meta.id = 'target-full';
    targetFromFull.meta.name = '从整包提取';
    const fullPlan = await parseProjectConfigImportFiles(
      [{ name: 'source.jyx3mod.json', bytes: fullModBytes }],
      targetFromFull
    );
    expect(fullPlan.globalErrors).toEqual([]);
    expect(fullPlan.items.length).toBeGreaterThanOrEqual(6);
  });

  it('supports multi-select CSV batch import, auto-infers unknown CSV as custom table, and allows retargeting', async () => {
    const mod = buildRichTestMod();
    const enc = new TextEncoder();
    const plan = await parseProjectConfigImportFiles(
      [
        {
          name: 'test-mod_items.csv',
          bytes: enc.encode('id,name,type,price\r\nitem_pill_9,九花玉露丸,consumable,320'),
        },
        {
          name: 'secret_quests.csv',
          bytes: enc.encode('id,title,reward,repeatable\r\nq1,华山论剑,500,true'),
        },
        {
          name: 'renamed_merchants.csv',
          bytes: enc.encode('id,name,keeperName\r\nshop_9,同福客栈,白展堂'),
        },
      ],
      mod
    );

    expect(plan.items).toHaveLength(3);
    expect(plan.items[0].targetKey).toBe('items');
    expect(plan.items[1].kind).toBe('new-custom');
    expect(plan.items[1].tableId).toBe('secret_quests');

    // Retarget renamed_merchants.csv manually to `shops`
    plan.items[2] = retargetProjectImportItem(plan.items[2], 'shops', mod);
    expect(plan.items[2].kind).toBe('builtin');
    expect(plan.items[2].targetKey).toBe('shops');

    const applied = applyProjectConfigImportPlan(mod, plan, 'merge');
    expect(applied.ok).toBe(true);
    expect(mod.items.find((i) => i.id === 'item_pill_9')?.price).toBe(320);
    expect(mod.shops.find((s) => s.id === 'shop_9')?.keeperName).toBe('白展堂');
    const inferredTable = mod.customTables?.find((t) => t.id === 'secret_quests');
    expect(inferredTable).toBeDefined();
    expect(inferredTable?.fields.find((f) => f.key === 'reward')?.type).toBe('number');
    expect(inferredTable?.fields.find((f) => f.key === 'repeatable')?.type).toBe('boolean');
    expect(inferredTable?.rows[0]).toMatchObject({
      id: 'q1',
      title: '华山论剑',
      reward: 500,
      repeatable: true,
    });
  });
});
