import {
  CustomTableDefSchema,
  type CustomFieldDef,
  type CustomTableDef,
  type CustomTableRow,
  type ModPackage,
} from '../schema/modSchema';
import { isProtectedModLike } from '../mod/modProtection';
import {
  applyTableCsvPreviewToMod,
  BUILTIN_TABLE_CSV_SPECS,
  BUILTIN_TABLE_KEYS,
  exportBuiltinTableToCsv,
  exportCustomTableToCsv,
  inferCustomTableFromCsv,
  parseBuiltinTableCsvImport,
  parseCustomTableCsvImport,
  type BuiltinConfigTableKey,
  type ConfigImportMode,
  type ParsedTableImportPreview,
} from './configTableCsv';
import {
  createZipArchive,
  decodeTextBytes,
  isZipBytes,
  readZipArchive,
  type ZipEntryInput,
} from './zipArchive';
import { t as tr } from '../i18n';

export const PROJECT_TABLES_BUNDLE_FORMAT = 'jyx3-config-tables' as const;
export const PROJECT_TABLES_BUNDLE_VERSION = '1.0.0' as const;

export interface CustomTableSchemaManifestEntry {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  fields: CustomFieldDef[];
}

export interface ProjectTablesZipManifest {
  format: typeof PROJECT_TABLES_BUNDLE_FORMAT;
  formatVersion: typeof PROJECT_TABLES_BUNDLE_VERSION;
  exportedAt: string;
  modId: string;
  modName: string;
  modVersion: string;
  builtinTables: BuiltinConfigTableKey[];
  customTableSchemas: CustomTableSchemaManifestEntry[];
  files: Record<string, string>;
}

export interface ProjectConfigTablesJsonBundle {
  format: typeof PROJECT_TABLES_BUNDLE_FORMAT;
  formatVersion: typeof PROJECT_TABLES_BUNDLE_VERSION;
  exportedAt: string;
  modId: string;
  modName: string;
  modVersion: string;
  tables: {
    characters: ModPackage['characters'];
    skills: ModPackage['skills'];
    items: ModPackage['items'];
    battles: ModPackage['battles'];
    shops: ModPackage['shops'];
  };
  customTables: CustomTableDef[];
}

export interface ProjectTableImportItem {
  /** Unique item identifier in this import plan */
  itemId: string;
  /** File path or source label */
  sourceName: string;
  /** Raw CSV text if sourced from CSV (allows retargeting to another table) */
  rawCsvText?: string;
  /** Kind of table operation */
  kind: 'builtin' | 'existing-custom' | 'new-custom';
  /** Target table key (`characters`, `skills`, ..., `custom:<id>`) */
  targetKey: BuiltinConfigTableKey | `custom:${string}`;
  tableId: string;
  tableLabel: string;
  /** Number of rows in the incoming file */
  incomingRowCount: number;
  addedCount: number;
  updatedCount: number;
  existingCount: number;
  removedCountInReplace: number;
  skippedCount: number;
  warnings: string[];
  errors: string[];
  /** CSV parsed preview when source is CSV */
  csvPreview?: ParsedTableImportPreview;
  /** Schema definition when creating/updating a custom table from manifest or inference */
  customTableSchema?: CustomTableDef;
  /** Structured rows when source is JSON bundle */
  jsonRows?: Array<Record<string, unknown> & { id: string }>;
}

export interface ProjectConfigImportPlan {
  sourceKind: 'zip' | 'json' | 'csv-batch';
  sourceSummary: string;
  sourceModName?: string;
  items: ProjectTableImportItem[];
  globalWarnings: string[];
  globalErrors: string[];
}

export interface ProjectConfigImportApplyResult {
  ok: boolean;
  appliedTables: number;
  totalAdded: number;
  totalUpdated: number;
  createdCustomTables: string[];
  warnings: string[];
  errors: string[];
}

export function getProjectConfigTablesStats(mod: ModPackage): {
  builtinCount: number;
  customCount: number;
  totalTables: number;
  totalRows: number;
  tables: Array<{ key: string; label: string; rows: number; isCustom: boolean }>;
} {
  const tables: Array<{ key: string; label: string; rows: number; isCustom: boolean }> =
    BUILTIN_TABLE_KEYS.map((key) => ({
      key,
      label: BUILTIN_TABLE_CSV_SPECS[key].label,
      rows: mod[key].length,
      isCustom: false,
    }));
  const customTables = mod.customTables ?? [];
  for (const ct of customTables) {
    tables.push({
      key: `custom:${ct.id}`,
      label: ct.name,
      rows: ct.rows.length,
      isCustom: true,
    });
  }
  const totalRows = tables.reduce((acc, t) => acc + t.rows, 0);
  return {
    builtinCount: BUILTIN_TABLE_KEYS.length,
    customCount: customTables.length,
    totalTables: tables.length,
    totalRows,
    tables,
  };
}

/**
 * Exports ALL project configuration tables (5 built-in tables + all custom tables)
 * into a single portable JSON bundle.
 */
export function exportAllConfigTablesToJson(mod: ModPackage): ProjectConfigTablesJsonBundle {
  return {
    format: PROJECT_TABLES_BUNDLE_FORMAT,
    formatVersion: PROJECT_TABLES_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    modId: mod.meta.id,
    modName: mod.meta.name,
    modVersion: mod.meta.version,
    tables: {
      characters: structuredClone(mod.characters),
      skills: structuredClone(mod.skills),
      items: structuredClone(mod.items),
      battles: structuredClone(mod.battles),
      shops: structuredClone(mod.shops),
    },
    customTables: structuredClone(mod.customTables ?? []),
  };
}

/**
 * Exports ALL project configuration tables (5 built-in CSVs + every custom table CSV + manifest.json)
 * into an Excel-ready UTF-8 BOM ZIP archive.
 */
export function exportAllConfigTablesToZip(mod: ModPackage): Uint8Array {
  const customTables = mod.customTables ?? [];
  const filesMap: Record<string, string> = {};
  const zipEntries: ZipEntryInput[] = [];

  for (const key of BUILTIN_TABLE_KEYS) {
    const relPath = `${key}.csv`;
    filesMap[key] = relPath;
    zipEntries.push({
      name: relPath,
      data: exportBuiltinTableToCsv(key, mod),
    });
  }

  const customSchemas: CustomTableSchemaManifestEntry[] = [];
  for (const ct of customTables) {
    const relPath = `custom/${ct.id}.csv`;
    filesMap[`custom:${ct.id}`] = relPath;
    customSchemas.push({
      id: ct.id,
      name: ct.name,
      description: ct.description,
      icon: ct.icon,
      fields: structuredClone(ct.fields),
    });
    zipEntries.push({
      name: relPath,
      data: exportCustomTableToCsv(ct),
    });
  }

  const manifest: ProjectTablesZipManifest = {
    format: PROJECT_TABLES_BUNDLE_FORMAT,
    formatVersion: PROJECT_TABLES_BUNDLE_VERSION,
    exportedAt: new Date().toISOString(),
    modId: mod.meta.id,
    modName: mod.meta.name,
    modVersion: mod.meta.version,
    builtinTables: [...BUILTIN_TABLE_KEYS],
    customTableSchemas: customSchemas,
    files: filesMap,
  };

  const readmeLines = [
    tr('《群侠传，启动！》工程配置表导出包 — {name} ({id} v{version})', { name: mod.meta.name, id: mod.meta.id, version: mod.meta.version }),
    tr('导出时间：{exportedAt}', { exportedAt: manifest.exportedAt }),
    ``,
    tr('包含文件：'),
    tr('  - characters.csv      角色库 ({charactersCount} 行)', { charactersCount: mod.characters.length }),
    tr('  - skills.csv          武学库 ({skillsCount} 行)', { skillsCount: mod.skills.length }),
    tr('  - items.csv           道具秘籍 ({itemsCount} 行)', { itemsCount: mod.items.length }),
    tr('  - battles.csv         战斗配置 ({battlesCount} 行)', { battlesCount: mod.battles.length }),
    tr('  - shops.csv           商店货架 ({shopsCount} 行)', { shopsCount: mod.shops.length }),
    ...customTables.map(
      (ct) => tr('  - custom/{id}.csv  自定义表「{name}」({rowsCount} 行)', { id: ct.id, name: ct.name, rowsCount: ct.rows.length })
    ),
    tr('  - manifest.json       表结构清单（保留自定义表字段类型与元数据）'),
    ``,
    tr('使用说明：'),
    tr('  1. 解压后可直接用 Excel / WPS / LibreOffice 编辑任意 CSV 文件（已内置 UTF-8 BOM）。'),
    tr('  2. 请保留第一行表头与每行主键 ID 列；合并导入模式下仅保留需修改的列也会自动保留原表其他字段。'),
    tr('  3. 编辑完成后，可将整个文件夹重新打包为 .zip，或直接在 侠启Studio「文件 → 导入全部配置表」中多选修改后的 .csv 文件导入。'),
  ];

  zipEntries.unshift(
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { name: 'README.txt', data: `\uFEFF${readmeLines.join('\r\n')}` }
  );

  return createZipArchive(zipEntries);
}

const BUILTIN_FILENAME_ALIASES: Record<string, BuiltinConfigTableKey> = {
  characters: 'characters',
  character: 'characters',
  roles: 'characters',
  role: 'characters',
  角色: 'characters',
  角色库: 'characters',
  skills: 'skills',
  skill: 'skills',
  武学: 'skills',
  武学库: 'skills',
  items: 'items',
  item: 'items',
  道具: 'items',
  道具秘籍: 'items',
  battles: 'battles',
  battle: 'battles',
  战斗: 'battles',
  战斗配置: 'battles',
  shops: 'shops',
  shop: 'shops',
  商店: 'shops',
  商店货架: 'shops',
};

function stripCommonTopFolder(entries: Array<{ name: string; data: Uint8Array }>): Array<{
  name: string;
  data: Uint8Array;
}> {
  if (entries.length === 0) return entries;
  const normalized = entries.map((e) => ({
    name: e.name.replace(/\\/g, '/').replace(/^\/+/, ''),
    data: e.data,
  }));
  const firstSlash = normalized[0].name.indexOf('/');
  if (firstSlash <= 0) return normalized;
  const prefix = normalized[0].name.slice(0, firstSlash + 1);
  // Don't strip if the prefix is our own `custom/` folder
  if (prefix.toLowerCase() === 'custom/') return normalized;
  if (normalized.every((e) => e.name.startsWith(prefix))) {
    return normalized.map((e) => ({
      name: e.name.slice(prefix.length),
      data: e.data,
    }));
  }
  return normalized;
}

function matchCsvFileToTarget(
  relPath: string,
  currentMod: ModPackage,
  manifest?: ProjectTablesZipManifest
):
  | { kind: 'builtin'; key: BuiltinConfigTableKey }
  | { kind: 'existing-custom'; table: CustomTableDef }
  | { kind: 'manifest-custom'; schema: CustomTableSchemaManifestEntry }
  | { kind: 'unknown' } {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const lowerNorm = norm.toLowerCase();

  // 1. Exact match via manifest.files
  if (manifest?.files) {
    for (const [targetKey, mappedPath] of Object.entries(manifest.files)) {
      const normMapped = mappedPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
      if (normMapped === lowerNorm) {
        if ((BUILTIN_TABLE_KEYS as readonly string[]).includes(targetKey)) {
          return { kind: 'builtin', key: targetKey as BuiltinConfigTableKey };
        }
        if (targetKey.startsWith('custom:')) {
          const cid = targetKey.slice('custom:'.length);
          const existing = (currentMod.customTables ?? []).find((t) => t.id === cid);
          if (existing) return { kind: 'existing-custom', table: existing };
          const fromManifest = manifest.customTableSchemas.find((s) => s.id === cid);
          if (fromManifest) return { kind: 'manifest-custom', schema: fromManifest };
        }
      }
    }
  }

  const fileName = norm.split('/').pop() ?? norm;
  const stem = fileName.replace(/\.csv$/i, '').trim();
  const lowerStem = stem.toLowerCase();
  const modPrefix = `${currentMod.meta.id.toLowerCase()}_`;
  const stemWithoutModPrefix = lowerStem.startsWith(modPrefix)
    ? stem.slice(modPrefix.length)
    : stem;
  const lowerCleanStem = stemWithoutModPrefix.toLowerCase();

  // 2. If located under `custom/<id>.csv`, match custom table first
  if (lowerNorm.startsWith('custom/')) {
    const existing = (currentMod.customTables ?? []).find(
      (t) => t.id.toLowerCase() === lowerStem || t.name.toLowerCase() === lowerStem
    );
    if (existing) return { kind: 'existing-custom', table: existing };
    const fromManifest = manifest?.customTableSchemas.find(
      (s) => s.id.toLowerCase() === lowerStem || s.name.toLowerCase() === lowerStem
    );
    if (fromManifest) return { kind: 'manifest-custom', schema: fromManifest };
    return { kind: 'unknown' };
  }

  // 3. Built-in table match (exact stem, stripped `<modId>_<tableId>`, or trailing `_<builtin>`)
  if (BUILTIN_FILENAME_ALIASES[lowerStem]) {
    return { kind: 'builtin', key: BUILTIN_FILENAME_ALIASES[lowerStem] };
  }
  if (BUILTIN_FILENAME_ALIASES[lowerCleanStem]) {
    return { kind: 'builtin', key: BUILTIN_FILENAME_ALIASES[lowerCleanStem] };
  }
  for (const key of BUILTIN_TABLE_KEYS) {
    if (lowerStem.endsWith(`_${key}`) || lowerStem.endsWith(`-${key}`)) {
      return { kind: 'builtin', key };
    }
  }

  // 4. Existing custom table match (by id, `<modId>_<id>`, or name)
  const existingCustom = (currentMod.customTables ?? []).find(
    (t) =>
      t.id.toLowerCase() === lowerStem ||
      t.id.toLowerCase() === lowerCleanStem ||
      lowerStem.endsWith(`_${t.id.toLowerCase()}`) ||
      t.name.toLowerCase() === lowerStem
  );
  if (existingCustom) {
    return { kind: 'existing-custom', table: existingCustom };
  }

  // 5. Manifest custom schema match
  const manifestCustom = manifest?.customTableSchemas.find(
    (s) =>
      s.id.toLowerCase() === lowerStem ||
      s.id.toLowerCase() === lowerCleanStem ||
      s.name.toLowerCase() === lowerStem
  );
  if (manifestCustom) {
    return { kind: 'manifest-custom', schema: manifestCustom };
  }

  return { kind: 'unknown' };
}

function buildCsvImportItem(
  itemId: string,
  sourceName: string,
  csvText: string,
  currentMod: ModPackage,
  manifest: ProjectTablesZipManifest | undefined,
  existingNewCustomIds: Set<string>
): ProjectTableImportItem {
  const matched = matchCsvFileToTarget(sourceName, currentMod, manifest);

  if (matched.kind === 'builtin') {
    const preview = parseBuiltinTableCsvImport(matched.key, csvText, currentMod, sourceName);
    return {
      itemId,
      sourceName,
      rawCsvText: csvText,
      kind: 'builtin',
      targetKey: matched.key,
      tableId: matched.key,
      tableLabel: preview.tableLabel,
      incomingRowCount: preview.totalSourceRows,
      addedCount: preview.addedCount,
      updatedCount: preview.updatedCount,
      existingCount: preview.existingCount,
      removedCountInReplace: preview.removedCountInReplace,
      skippedCount: preview.skippedCount,
      warnings: preview.warnings,
      errors: preview.errors,
      csvPreview: preview,
    };
  }

  if (matched.kind === 'existing-custom') {
    const preview = parseCustomTableCsvImport(matched.table, csvText, sourceName);
    return {
      itemId,
      sourceName,
      rawCsvText: csvText,
      kind: 'existing-custom',
      targetKey: `custom:${matched.table.id}`,
      tableId: matched.table.id,
      tableLabel: matched.table.name,
      incomingRowCount: preview.totalSourceRows,
      addedCount: preview.addedCount,
      updatedCount: preview.updatedCount,
      existingCount: preview.existingCount,
      removedCountInReplace: preview.removedCountInReplace,
      skippedCount: preview.skippedCount,
      warnings: preview.warnings,
      errors: preview.errors,
      csvPreview: preview,
    };
  }

  if (matched.kind === 'manifest-custom') {
    const schemaTable: CustomTableDef = {
      id: matched.schema.id,
      name: matched.schema.name,
      description: matched.schema.description,
      icon: matched.schema.icon,
      fields: structuredClone(matched.schema.fields),
      rows: [],
    };
    const preview = parseCustomTableCsvImport(schemaTable, csvText, sourceName);
    schemaTable.rows = preview.validRows as CustomTableRow[];
    existingNewCustomIds.add(schemaTable.id);
    return {
      itemId,
      sourceName,
      rawCsvText: csvText,
      kind: 'new-custom',
      targetKey: `custom:${schemaTable.id}`,
      tableId: schemaTable.id,
      tableLabel: schemaTable.name,
      incomingRowCount: preview.totalSourceRows,
      addedCount: preview.validRows.length,
      updatedCount: 0,
      existingCount: 0,
      removedCountInReplace: 0,
      skippedCount: preview.skippedCount,
      warnings: preview.warnings,
      errors: preview.errors,
      csvPreview: preview,
      customTableSchema: schemaTable,
    };
  }

  // Unknown CSV file -> auto-infer as a new custom table
  const allCustomIds = new Set<string>([
    ...(currentMod.customTables ?? []).map((t) => t.id),
    ...existingNewCustomIds,
  ]);
  const inferred = inferCustomTableFromCsv(sourceName, csvText, allCustomIds);
  existingNewCustomIds.add(inferred.table.id);
  return {
    itemId,
    sourceName,
    rawCsvText: csvText,
    kind: 'new-custom',
    targetKey: `custom:${inferred.table.id}`,
    tableId: inferred.table.id,
    tableLabel: inferred.table.name,
    incomingRowCount: inferred.table.rows.length,
    addedCount: inferred.table.rows.length,
    updatedCount: 0,
    existingCount: 0,
    removedCountInReplace: 0,
    skippedCount: 0,
    warnings: [
      tr('未匹配到现有表，导入后将自动新建自定义数据表「{name}」({id})', { name: inferred.table.name, id: inferred.table.id }),
      ...inferred.warnings,
    ],
    errors: inferred.errors,
    customTableSchema: inferred.table,
  };
}

/**
 * Re-parses a CSV import item after the user manually changes its target table in the UI.
 */
export function retargetProjectImportItem(
  item: ProjectTableImportItem,
  newTargetKey: BuiltinConfigTableKey | `custom:${string}` | '__new_custom__',
  currentMod: ModPackage
): ProjectTableImportItem {
  if (!item.rawCsvText) return item;

  if (newTargetKey === '__new_custom__') {
    const existingIds = new Set((currentMod.customTables ?? []).map((t) => t.id));
    const inferred = inferCustomTableFromCsv(item.sourceName, item.rawCsvText, existingIds);
    return {
      ...item,
      kind: 'new-custom',
      targetKey: `custom:${inferred.table.id}`,
      tableId: inferred.table.id,
      tableLabel: inferred.table.name,
      incomingRowCount: inferred.table.rows.length,
      addedCount: inferred.table.rows.length,
      updatedCount: 0,
      existingCount: 0,
      removedCountInReplace: 0,
      skippedCount: 0,
      warnings: inferred.warnings,
      errors: inferred.errors,
      csvPreview: undefined,
      customTableSchema: inferred.table,
    };
  }

  if (newTargetKey.startsWith('custom:')) {
    const tid = newTargetKey.slice('custom:'.length);
    const existing = (currentMod.customTables ?? []).find((t) => t.id === tid);
    if (!existing) return item;
    const preview = parseCustomTableCsvImport(existing, item.rawCsvText, item.sourceName);
    return {
      ...item,
      kind: 'existing-custom',
      targetKey: newTargetKey,
      tableId: existing.id,
      tableLabel: existing.name,
      incomingRowCount: preview.totalSourceRows,
      addedCount: preview.addedCount,
      updatedCount: preview.updatedCount,
      existingCount: preview.existingCount,
      removedCountInReplace: preview.removedCountInReplace,
      skippedCount: preview.skippedCount,
      warnings: preview.warnings,
      errors: preview.errors,
      csvPreview: preview,
      customTableSchema: undefined,
    };
  }

  const builtinKey = newTargetKey as BuiltinConfigTableKey;
  const preview = parseBuiltinTableCsvImport(builtinKey, item.rawCsvText, currentMod, item.sourceName);
  return {
    ...item,
    kind: 'builtin',
    targetKey: builtinKey,
    tableId: builtinKey,
    tableLabel: preview.tableLabel,
    incomingRowCount: preview.totalSourceRows,
    addedCount: preview.addedCount,
    updatedCount: preview.updatedCount,
    existingCount: preview.existingCount,
    removedCountInReplace: preview.removedCountInReplace,
    skippedCount: preview.skippedCount,
    warnings: preview.warnings,
    errors: preview.errors,
    csvPreview: preview,
    customTableSchema: undefined,
  };
}

export function parseJsonConfigBundle(
  sourceName: string,
  jsonText: string,
  currentMod: ModPackage
): ProjectConfigImportPlan {
  const globalWarnings: string[] = [];
  const globalErrors: string[] = [];
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText) as Record<string, unknown>;
  } catch (err) {
    return {
      sourceKind: 'json',
      sourceSummary: sourceName,
      items: [],
      globalWarnings,
      globalErrors: [tr('JSON 解析失败：{message}', { message: (err as Error).message })],
    };
  }

  if (isProtectedModLike(parsed)) {
    globalErrors.push(tr('该文件为加密 MOD 发行包，不允许提取配置表'));
    return {
      sourceKind: 'json',
      sourceSummary: sourceName,
      sourceModName:
        typeof (parsed.meta as Record<string, unknown> | undefined)?.name === 'string'
          ? String((parsed.meta as Record<string, unknown>).name)
          : undefined,
      items: [],
      globalWarnings,
      globalErrors,
    };
  }

  const isBundle = parsed.format === PROJECT_TABLES_BUNDLE_FORMAT && parsed.tables && typeof parsed.tables === 'object';
  const tablesObj = isBundle
    ? (parsed.tables as Record<string, unknown>)
    : parsed;
  const rawCustomTables = Array.isArray(parsed.customTables) ? parsed.customTables : [];
  const sourceModName =
    typeof parsed.modName === 'string'
      ? parsed.modName
      : typeof (parsed.meta as Record<string, unknown> | undefined)?.name === 'string'
        ? String((parsed.meta as Record<string, unknown>).name)
        : undefined;

  if (!isBundle && !Array.isArray(tablesObj.characters) && !Array.isArray(tablesObj.skills) && rawCustomTables.length === 0) {
    globalErrors.push(tr('JSON 文件中未检测到有效的配置表数据（需为 .jyx3tables.json 或 .jyx3mod.json 格式）'));
    return {
      sourceKind: 'json',
      sourceSummary: sourceName,
      sourceModName,
      items: [],
      globalWarnings,
      globalErrors,
    };
  }

  const items: ProjectTableImportItem[] = [];

  for (const key of BUILTIN_TABLE_KEYS) {
    const rawArr = tablesObj[key];
    if (!Array.isArray(rawArr)) continue;
    const spec = BUILTIN_TABLE_CSV_SPECS[key];
    const existingList = currentMod[key] as Array<{ id: string }>;
    const existingIds = new Set(existingList.map((r) => r.id));

    const validRows: Array<Record<string, unknown> & { id: string }> = [];
    const warnings: string[] = [];
    let skipped = 0;

    rawArr.forEach((entry, idx) => {
      const check = spec.validateRow(entry);
      if (check.ok) {
        validRows.push(check.data as unknown as Record<string, unknown> & { id: string });
      } else {
        skipped += 1;
        warnings.push(tr('第 {val} 条记录校验失败：{error}', { val: idx + 1, error: check.error }));
      }
    });

    let added = 0;
    let updated = 0;
    for (const r of validRows) {
      if (existingIds.has(r.id)) updated += 1;
      else added += 1;
    }

    items.push({
      itemId: `json:${key}`,
      sourceName: `${sourceName} → ${key}`,
      kind: 'builtin',
      targetKey: key,
      tableId: key,
      tableLabel: spec.label,
      incomingRowCount: rawArr.length,
      addedCount: added,
      updatedCount: updated,
      existingCount: existingList.length,
      removedCountInReplace: Math.max(0, existingList.length - updated),
      skippedCount: skipped,
      warnings,
      errors: [],
      jsonRows: validRows,
    });
  }

  for (let idx = 0; idx < rawCustomTables.length; idx++) {
    const parsedCt = CustomTableDefSchema.safeParse(rawCustomTables[idx]);
    if (!parsedCt.success) {
      globalWarnings.push(
        tr('自定义表 #{val} 校验失败已跳过：{message}', { val: idx + 1, message: parsedCt.error.issues[0]?.message ?? tr('格式无效') })
      );
      continue;
    }
    const ct = parsedCt.data;
    const existing = (currentMod.customTables ?? []).find((t) => t.id === ct.id);
    const existingIds = new Set((existing?.rows ?? []).map((r) => r.id));
    let added = 0;
    let updated = 0;
    for (const r of ct.rows) {
      if (existingIds.has(r.id)) updated += 1;
      else added += 1;
    }

    items.push({
      itemId: `json:custom:${ct.id}`,
      sourceName: `${sourceName} → customTables[${ct.id}]`,
      kind: existing ? 'existing-custom' : 'new-custom',
      targetKey: `custom:${ct.id}`,
      tableId: ct.id,
      tableLabel: ct.name,
      incomingRowCount: ct.rows.length,
      addedCount: added,
      updatedCount: updated,
      existingCount: existing?.rows.length ?? 0,
      removedCountInReplace: Math.max(0, (existing?.rows.length ?? 0) - updated),
      skippedCount: 0,
      warnings: existing ? [] : [tr('将新建自定义数据表「{name}」({id})', { name: ct.name, id: ct.id })],
      errors: [],
      customTableSchema: ct,
      jsonRows: ct.rows as Array<Record<string, unknown> & { id: string }>,
    });
  }

  return {
    sourceKind: 'json',
    sourceSummary: sourceName,
    sourceModName,
    items,
    globalWarnings,
    globalErrors,
  };
}

/**
 * Parses one or more uploaded files (`.zip`, `.jyx3tables.json`, `.jyx3mod.json`, or multiple `.csv` files)
 * into an interactive ProjectConfigImportPlan preview.
 */
export async function parseProjectConfigImportFiles(
  files: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
  currentMod: ModPackage
): Promise<ProjectConfigImportPlan> {
  if (files.length === 0) {
    return {
      sourceKind: 'csv-batch',
      sourceSummary: tr('未选择文件'),
      items: [],
      globalWarnings: [],
      globalErrors: [tr('请选择 .zip 配置表包、.json 配置包或一个或多个 .csv 文件')],
    };
  }

  // Case 1: Single ZIP archive
  if (
    files.length === 1 &&
    (files[0].name.toLowerCase().endsWith('.zip') || isZipBytes(files[0].bytes))
  ) {
    const zipFile = files[0];
    const globalWarnings: string[] = [];
    const globalErrors: string[] = [];
    try {
      const rawEntries = await readZipArchive(zipFile.bytes);
      const entries = stripCommonTopFolder(rawEntries);
      let manifest: ProjectTablesZipManifest | undefined;

      const manifestEntry = entries.find(
        (e) => e.name.toLowerCase() === 'manifest.json'
      );
      if (manifestEntry) {
        try {
          const parsed = JSON.parse(decodeTextBytes(manifestEntry.data)) as ProjectTablesZipManifest;
          if (parsed && parsed.format === PROJECT_TABLES_BUNDLE_FORMAT) {
            manifest = parsed;
          }
        } catch {
          globalWarnings.push(tr('压缩包内的 manifest.json 解析失败，将按文件名自动匹配配置表'));
        }
      }

      const csvEntries = entries.filter((e) => e.name.toLowerCase().endsWith('.csv'));
      if (csvEntries.length === 0) {
        // Fallback: check if ZIP contains a JSON bundle
        const jsonEntry = entries.find((e) => e.name.toLowerCase().endsWith('.json') && e.name.toLowerCase() !== 'manifest.json');
        if (jsonEntry) {
          return parseJsonConfigBundle(
            `${zipFile.name}/${jsonEntry.name}`,
            decodeTextBytes(jsonEntry.data),
            currentMod
          );
        }
        globalErrors.push(tr('ZIP 压缩包内未找到任何 .csv 配置表文件'));
        return {
          sourceKind: 'zip',
          sourceSummary: zipFile.name,
          sourceModName: manifest?.modName,
          items: [],
          globalWarnings,
          globalErrors,
        };
      }

      const existingNewCustomIds = new Set<string>();
      const items = csvEntries.map((entry, idx) =>
        buildCsvImportItem(
          `zip:${idx}:${entry.name}`,
          entry.name,
          decodeTextBytes(entry.data),
          currentMod,
          manifest,
          existingNewCustomIds
        )
      );

      return {
        sourceKind: 'zip',
        sourceSummary: tr('{name} ({csvEntriesCount} 个 CSV 文件)', { name: zipFile.name, csvEntriesCount: csvEntries.length }),
        sourceModName: manifest?.modName,
        items,
        globalWarnings,
        globalErrors,
      };
    } catch (err) {
      return {
        sourceKind: 'zip',
        sourceSummary: zipFile.name,
        items: [],
        globalWarnings,
        globalErrors: [tr('读取 ZIP 压缩包失败：{message}', { message: (err as Error).message })],
      };
    }
  }

  // Case 2: Single JSON bundle
  if (files.length === 1 && files[0].name.toLowerCase().endsWith('.json')) {
    return parseJsonConfigBundle(files[0].name, decodeTextBytes(files[0].bytes), currentMod);
  }

  // Case 3: Multi-file CSV batch (also allows optional manifest.json alongside CSVs)
  const globalWarnings: string[] = [];
  const globalErrors: string[] = [];
  let manifest: ProjectTablesZipManifest | undefined;

  const manifestFile = files.find((f) => f.name.toLowerCase().endsWith('manifest.json'));
  if (manifestFile) {
    try {
      const parsed = JSON.parse(decodeTextBytes(manifestFile.bytes)) as ProjectTablesZipManifest;
      if (parsed && parsed.format === PROJECT_TABLES_BUNDLE_FORMAT) {
        manifest = parsed;
      }
    } catch {
      globalWarnings.push(tr('manifest.json 解析失败，将按文件名自动匹配 CSV'));
    }
  }

  const csvFiles = files.filter((f) => f.name.toLowerCase().endsWith('.csv'));
  if (csvFiles.length === 0) {
    globalErrors.push(tr('未检测到可导入的 .csv、.zip 或 .json 配置表文件'));
    return {
      sourceKind: 'csv-batch',
      sourceSummary: files.map((f) => f.name).join(', '),
      items: [],
      globalWarnings,
      globalErrors,
    };
  }

  const existingNewCustomIds = new Set<string>();
  const items = csvFiles.map((f, idx) =>
    buildCsvImportItem(
      `csv:${idx}:${f.name}`,
      f.name,
      decodeTextBytes(f.bytes),
      currentMod,
      manifest,
      existingNewCustomIds
    )
  );

  return {
    sourceKind: 'csv-batch',
    sourceSummary: tr('{csvFilesCount} 个 CSV 文件', { csvFilesCount: csvFiles.length }),
    sourceModName: manifest?.modName,
    items,
    globalWarnings,
    globalErrors,
  };
}

/**
 * Atomically applies all selected items in a ProjectConfigImportPlan into a mutable ModPackage draft.
 */
export function applyProjectConfigImportPlan(
  draft: ModPackage,
  plan: ProjectConfigImportPlan,
  mode: ConfigImportMode,
  selectedItemIds?: ReadonlySet<string>
): ProjectConfigImportApplyResult {
  const warnings: string[] = [...plan.globalWarnings];
  const errors: string[] = [...plan.globalErrors];
  const createdCustomTables: string[] = [];
  let appliedTables = 0;
  let totalAdded = 0;
  let totalUpdated = 0;

  const activeItems = plan.items.filter(
    (it) => (!selectedItemIds || selectedItemIds.has(it.itemId)) && it.errors.length === 0
  );

  if (activeItems.length === 0) {
    return {
      ok: false,
      appliedTables: 0,
      totalAdded: 0,
      totalUpdated: 0,
      createdCustomTables,
      warnings,
      errors: errors.length > 0 ? errors : [tr('没有可导入的有效配置表')],
    };
  }

  for (const item of activeItems) {
    // Handle CSV-backed items
    if (item.csvPreview) {
      if (item.kind === 'new-custom' && item.customTableSchema) {
        if (!draft.customTables) draft.customTables = [];
        const existingIdx = draft.customTables.findIndex((t) => t.id === item.customTableSchema!.id);
        if (existingIdx < 0) {
          draft.customTables.push({
            ...structuredClone(item.customTableSchema),
            rows: [],
          });
          createdCustomTables.push(item.customTableSchema.id);
        }
      }
      const res = applyTableCsvPreviewToMod(draft, item.csvPreview, mode);
      if (!res.ok) {
        errors.push(tr('「{tableLabel}」导入失败：{error}', { tableLabel: item.tableLabel, error: res.error }));
        continue;
      }
      appliedTables += 1;
      totalAdded += res.added;
      totalUpdated += res.updated;
      continue;
    }

    // Handle auto-inferred new custom table (no csvPreview)
    if (item.kind === 'new-custom' && item.customTableSchema && !item.jsonRows) {
      if (!draft.customTables) draft.customTables = [];
      const existingIdx = draft.customTables.findIndex((t) => t.id === item.customTableSchema!.id);
      if (existingIdx >= 0) {
        if (mode === 'replace') {
          draft.customTables[existingIdx] = structuredClone(item.customTableSchema);
        } else {
          const target = draft.customTables[existingIdx];
          const byId = new Map(target.rows.map((r) => [r.id, r]));
          for (const r of item.customTableSchema.rows) {
            const ex = byId.get(r.id);
            if (ex) {
              Object.assign(ex, structuredClone(r));
              totalUpdated += 1;
            } else {
              target.rows.push(structuredClone(r));
              totalAdded += 1;
            }
          }
          appliedTables += 1;
          continue;
        }
      } else {
        draft.customTables.push(structuredClone(item.customTableSchema));
        createdCustomTables.push(item.customTableSchema.id);
      }
      appliedTables += 1;
      totalAdded += item.customTableSchema.rows.length;
      continue;
    }

    // Handle JSON bundle items
    if (item.jsonRows) {
      if (item.kind === 'builtin') {
        const key = item.targetKey as BuiltinConfigTableKey;
        const spec = BUILTIN_TABLE_CSV_SPECS[key];
        if (mode === 'replace') {
          if (item.jsonRows.length < spec.minRows) {
            errors.push(tr('「{label}」至少需保留 {minRows} 行记录，已跳过覆盖', { label: spec.label, minRows: spec.minRows }));
            continue;
          }
          (draft as unknown as Record<string, unknown>)[key] = structuredClone(item.jsonRows);
          appliedTables += 1;
          totalAdded += item.addedCount;
          totalUpdated += item.updatedCount;
        } else {
          const list = draft[key] as unknown as Array<Record<string, unknown> & { id: string }>;
          const byId = new Map(list.map((r) => [r.id, r]));
          for (const row of item.jsonRows) {
            const ex = byId.get(row.id);
            if (ex) {
              Object.assign(ex, structuredClone(row));
              totalUpdated += 1;
            } else {
              list.push(structuredClone(row));
              totalAdded += 1;
            }
          }
          appliedTables += 1;
        }
      } else if (item.customTableSchema) {
        if (!draft.customTables) draft.customTables = [];
        const existingIdx = draft.customTables.findIndex((t) => t.id === item.customTableSchema!.id);
        if (existingIdx < 0) {
          draft.customTables.push(structuredClone(item.customTableSchema));
          createdCustomTables.push(item.customTableSchema.id);
          appliedTables += 1;
          totalAdded += item.customTableSchema.rows.length;
        } else if (mode === 'replace') {
          draft.customTables[existingIdx] = structuredClone(item.customTableSchema);
          appliedTables += 1;
          totalAdded += item.addedCount;
          totalUpdated += item.updatedCount;
        } else {
          const target = draft.customTables[existingIdx];
          // Merge any new fields declared in incoming schema
          const existingFieldKeys = new Set(target.fields.map((f) => f.key));
          for (const f of item.customTableSchema.fields) {
            if (!existingFieldKeys.has(f.key)) {
              target.fields.push(structuredClone(f));
            }
          }
          const byId = new Map(target.rows.map((r) => [r.id, r]));
          for (const row of item.jsonRows as CustomTableRow[]) {
            const ex = byId.get(row.id);
            if (ex) {
              Object.assign(ex, structuredClone(row));
              totalUpdated += 1;
            } else {
              target.rows.push(structuredClone(row));
              totalAdded += 1;
            }
          }
          appliedTables += 1;
        }
      }
    }
  }

  return {
    ok: appliedTables > 0 && errors.length === 0,
    appliedTables,
    totalAdded,
    totalUpdated,
    createdCustomTables,
    warnings,
    errors,
  };
}
