/**
 * Bidirectional Excel (.xlsx) <-> JSON configuration table sync for MOD projects.
 *
 * - JSON -> Excel: exports all 5 built-in tables (`excel/characters.xlsx` .. `excel/shops.xlsx`)
 *   and every custom table (`excel/custom/<id>.xlsx`), or a single multi-sheet workbook.
 * - Excel -> JSON (Overwrite): reads project `excel/*.xlsx` (or user-selected `.xlsx` files),
 *   supports both one-table-per-file and multi-sheet workbooks, ignores developer comment columns
 *   (blank header cell or `#`/`//` prefix), and replaces matching tables in `ModPackage`.
 */

import type { CustomTableDef, ModPackage } from '../schema/modSchema';
import {
  applyTableCsvPreviewToMod,
  BUILTIN_TABLE_CSV_SPECS,
  BUILTIN_TABLE_KEYS,
  exportBuiltinTableToMatrix,
  exportCustomTableToMatrix,
  inferCustomTableFromMatrix,
  parseBuiltinTableMatrixImport,
  parseCustomTableMatrixImport,
  type BuiltinConfigTableKey,
  type ConfigImportMode,
  type ParsedTableImportPreview,
} from './configTableCsv';
import { createXlsxWorkbook, parseXlsxWorkbook, sanitizeExcelSheetName, type XlsxSheetInput } from './xlsxCodec';
import { t as tr } from '../i18n';

export interface ExportedExcelTableFile {
  /** Project-relative path under `excel/`, e.g. `excel/characters.xlsx` or `excel/custom/relics.xlsx`. */
  relPath: string;
  tableKey: BuiltinConfigTableKey | `custom:${string}`;
  tableLabel: string;
  rowCount: number;
  bytes: Uint8Array;
}

export interface ExcelSyncTableSummary {
  sourceName: string;
  tableKey: BuiltinConfigTableKey | `custom:${string}`;
  tableLabel: string;
  rowCount: number;
  commentColumnCount: number;
  createdCustomTable: boolean;
  warnings: string[];
}

export interface ExcelImportResult {
  ok: boolean;
  appliedTables: number;
  totalRows: number;
  totalCommentColumnsIgnored: number;
  summaries: ExcelSyncTableSummary[];
  warnings: string[];
  errors: string[];
}

const BUILTIN_ALIASES: Record<string, BuiltinConfigTableKey> = {
  characters: 'characters',
  character: 'characters',
  role: 'characters',
  roles: 'characters',
  角色: 'characters',
  角色库: 'characters',
  skills: 'skills',
  skill: 'skills',
  magic: 'skills',
  武学: 'skills',
  武学库: 'skills',
  items: 'items',
  item: 'items',
  道具: 'items',
  道具秘籍: 'items',
  物品: 'items',
  battles: 'battles',
  battle: 'battles',
  战斗: 'battles',
  战斗配置: 'battles',
  shops: 'shops',
  shop: 'shops',
  商店: 'shops',
  商店货架: 'shops',
};

function resolveBuiltinKey(stem: string): BuiltinConfigTableKey | null {
  const clean = stem.trim().toLowerCase();
  return BUILTIN_ALIASES[clean] ?? null;
}

export function exportSingleTableToXlsx(
  tableKey: BuiltinConfigTableKey | `custom:${string}`,
  mod: ModPackage
): { filename: string; bytes: Uint8Array; rowCount: number } {
  if (tableKey.startsWith('custom:')) {
    const tid = tableKey.slice('custom:'.length);
    const ct = (mod.customTables ?? []).find((x) => x.id === tid);
    if (!ct) {
      throw new Error(tr('未找到自定义表「{tid}」', { tid }));
    }
    const { headers, rows } = exportCustomTableToMatrix(ct);
    const bytes = createXlsxWorkbook([{ name: ct.id, rows: [headers, ...rows] }]);
    return { filename: `${ct.id}.xlsx`, bytes, rowCount: ct.rows.length };
  }
  const key = tableKey as BuiltinConfigTableKey;
  const { headers, rows } = exportBuiltinTableToMatrix(key, mod);
  const bytes = createXlsxWorkbook([{ name: key, rows: [headers, ...rows] }]);
  return { filename: `${key}.xlsx`, bytes, rowCount: mod[key].length };
}

/**
 * Exports all project config tables into per-table `.xlsx` binaries ready to be written
 * to `<project>/excel/*.xlsx` and `<project>/excel/custom/*.xlsx`.
 */
export function exportModTablesToExcelFiles(mod: ModPackage): ExportedExcelTableFile[] {
  const files: ExportedExcelTableFile[] = [];

  for (const key of BUILTIN_TABLE_KEYS) {
    const spec = BUILTIN_TABLE_CSV_SPECS[key];
    const { headers, rows } = exportBuiltinTableToMatrix(key, mod);
    const bytes = createXlsxWorkbook([{ name: key, rows: [headers, ...rows] }]);
    files.push({
      relPath: `excel/${key}.xlsx`,
      tableKey: key,
      tableLabel: spec.label,
      rowCount: mod[key].length,
      bytes,
    });
  }

  for (const ct of mod.customTables ?? []) {
    const { headers, rows } = exportCustomTableToMatrix(ct);
    const bytes = createXlsxWorkbook([{ name: ct.id, rows: [headers, ...rows] }]);
    files.push({
      relPath: `excel/custom/${ct.id}.xlsx`,
      tableKey: `custom:${ct.id}`,
      tableLabel: ct.name,
      rowCount: ct.rows.length,
      bytes,
    });
  }

  return files;
}

/**
 * Exports all project config tables into a single multi-sheet `.xlsx` workbook
 * (ideal for browser download or sharing).
 */
export function exportAllModTablesToSingleXlsx(mod: ModPackage): Uint8Array {
  const sheets: XlsxSheetInput[] = [];
  for (const key of BUILTIN_TABLE_KEYS) {
    const { headers, rows } = exportBuiltinTableToMatrix(key, mod);
    sheets.push({ name: key, rows: [headers, ...rows] });
  }
  for (const ct of mod.customTables ?? []) {
    const { headers, rows } = exportCustomTableToMatrix(ct);
    sheets.push({ name: ct.id, rows: [headers, ...rows] });
  }
  return createXlsxWorkbook(sheets);
}

/**
 * Parses a single `.xlsx` file (first non-empty sheet) against one specific table for preview modal.
 */
export async function parseSingleTableExcelImport(
  tableKey: BuiltinConfigTableKey | `custom:${string}`,
  bytes: Uint8Array,
  mod: ModPackage,
  sourceFileName: string,
  customTable?: CustomTableDef
): Promise<ParsedTableImportPreview> {
  const sheets = await parseXlsxWorkbook(bytes);
  const nonEmpty = sheets.find((s) => s.rows.length > 0) ?? sheets[0];
  const matrix = nonEmpty?.rows ?? [];
  if (customTable) {
    return parseCustomTableMatrixImport(customTable, matrix, sourceFileName);
  }
  return parseBuiltinTableMatrixImport(
    tableKey as BuiltinConfigTableKey,
    matrix,
    mod,
    sourceFileName
  );
}

function resolveTargetForSheet(
  fileStem: string,
  sheetName: string,
  isMultiSheet: boolean,
  draft: ModPackage
): { kind: 'builtin'; key: BuiltinConfigTableKey } | { kind: 'existing-custom'; table: CustomTableDef } | { kind: 'new-custom'; inferredName: string } {
  const customTables = draft.customTables ?? [];
  const candidates = isMultiSheet ? [sheetName, fileStem] : [fileStem, sheetName];

  for (const cand of candidates) {
    const bKey = resolveBuiltinKey(cand);
    if (bKey) return { kind: 'builtin', key: bKey };
  }
  for (const cand of candidates) {
    const lower = cand.trim().toLowerCase();
    const matched = customTables.find(
      (ct) =>
        ct.id.toLowerCase() === lower ||
        ct.name.trim().toLowerCase() === lower ||
        sanitizeExcelSheetName(ct.id).toLowerCase() === lower
    );
    if (matched) return { kind: 'existing-custom', table: matched };
  }
  return { kind: 'new-custom', inferredName: isMultiSheet ? sheetName : fileStem };
}

/**
 * Reads one or more `.xlsx` files and converts them into the corresponding JSON tables in `draft`.
 * Defaults to overwrite (`replace`) mode per Row 233 requirements, ignoring blank-header comment columns.
 */
export async function importExcelFilesIntoModDraft(
  files: ReadonlyArray<{ name: string; bytes: Uint8Array }>,
  draft: ModPackage,
  mode: ConfigImportMode = 'replace'
): Promise<ExcelImportResult> {
  const summaries: ExcelSyncTableSummary[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  let totalRows = 0;
  let totalCommentColumnsIgnored = 0;

  for (const file of files) {
    const baseName = file.name.replace(/\\/g, '/').split('/').pop() ?? file.name;
    // Skip Excel temporary lock files like `~$characters.xlsx`
    if (baseName.startsWith('~$')) continue;
    const fileStem = baseName.replace(/\.xlsx$/i, '').trim();

    let sheets;
    try {
      sheets = await parseXlsxWorkbook(file.bytes);
    } catch (err) {
      errors.push(
        tr('解析 Excel 文件「{name}」失败：{message}', {
          name: file.name,
          message: (err as Error)?.message ?? String(err),
        })
      );
      continue;
    }

    const nonEmptySheets = sheets.filter((s) => s.rows.length > 0);
    if (nonEmptySheets.length === 0) {
      warnings.push(tr('Excel 文件「{name}」为空，已跳过', { name: file.name }));
      continue;
    }

    const isMultiSheet = nonEmptySheets.length > 1;
    for (const sheet of nonEmptySheets) {
      const sourceLabel = isMultiSheet ? `${file.name}#${sheet.name}` : file.name;
      const target = resolveTargetForSheet(fileStem, sheet.name, isMultiSheet, draft);

      if (target.kind === 'builtin') {
        const preview = parseBuiltinTableMatrixImport(target.key, sheet.rows, draft, sourceLabel);
        if (preview.errors.length > 0) {
          errors.push(`${sourceLabel}: ${preview.errors.join('；')}`);
          continue;
        }
        const applied = applyTableCsvPreviewToMod(draft, preview, mode);
        if (!applied.ok) {
          errors.push(`${sourceLabel}: ${applied.error}`);
          continue;
        }
        const cc = preview.commentColumnCount ?? 0;
        totalCommentColumnsIgnored += cc;
        totalRows += applied.total;
        warnings.push(...preview.warnings.map((w) => `${sourceLabel}: ${w}`));
        summaries.push({
          sourceName: sourceLabel,
          tableKey: target.key,
          tableLabel: preview.tableLabel,
          rowCount: applied.total,
          commentColumnCount: cc,
          createdCustomTable: false,
          warnings: preview.warnings,
        });
      } else if (target.kind === 'existing-custom') {
        const preview = parseCustomTableMatrixImport(target.table, sheet.rows, sourceLabel);
        if (preview.errors.length > 0) {
          errors.push(`${sourceLabel}: ${preview.errors.join('；')}`);
          continue;
        }
        const applied = applyTableCsvPreviewToMod(draft, preview, mode);
        if (!applied.ok) {
          errors.push(`${sourceLabel}: ${applied.error}`);
          continue;
        }
        const cc = preview.commentColumnCount ?? 0;
        totalCommentColumnsIgnored += cc;
        totalRows += applied.total;
        warnings.push(...preview.warnings.map((w) => `${sourceLabel}: ${w}`));
        summaries.push({
          sourceName: sourceLabel,
          tableKey: `custom:${target.table.id}`,
          tableLabel: target.table.name,
          rowCount: applied.total,
          commentColumnCount: cc,
          createdCustomTable: false,
          warnings: preview.warnings,
        });
      } else {
        const existingIds = new Set((draft.customTables ?? []).map((t) => t.id));
        const inferred = inferCustomTableFromMatrix(
          `${target.inferredName}.xlsx`,
          sheet.rows,
          existingIds
        );
        if (inferred.errors.length > 0) {
          errors.push(`${sourceLabel}: ${inferred.errors.join('；')}`);
          continue;
        }
        if (!draft.customTables) draft.customTables = [];
        draft.customTables.push(inferred.table);
        totalCommentColumnsIgnored += inferred.commentColumnCount;
        totalRows += inferred.table.rows.length;
        warnings.push(...inferred.warnings.map((w) => `${sourceLabel}: ${w}`));
        summaries.push({
          sourceName: sourceLabel,
          tableKey: `custom:${inferred.table.id}`,
          tableLabel: inferred.table.name,
          rowCount: inferred.table.rows.length,
          commentColumnCount: inferred.commentColumnCount,
          createdCustomTable: true,
          warnings: inferred.warnings,
        });
      }
    }
  }

  return {
    ok: summaries.length > 0 && errors.length === 0,
    appliedTables: summaries.length,
    totalRows,
    totalCommentColumnsIgnored,
    summaries,
    warnings,
    errors,
  };
}
