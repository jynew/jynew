import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderArchive,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  BUILTIN_TABLE_CSV_SPECS,
  BUILTIN_TABLE_KEYS,
  exportBuiltinTableToCsv,
  exportCustomTableToCsv,
  parseBuiltinTableCsvImport,
  parseCustomTableCsvImport,
  type BuiltinConfigTableKey,
  type ConfigImportMode,
  type ParsedTableImportPreview,
} from '../../../core/editor/configTableCsv';
import {
  exportAllConfigTablesToJson,
  exportAllConfigTablesToZip,
  getProjectConfigTablesStats,
  parseProjectConfigImportFiles,
  retargetProjectImportItem,
  type ProjectConfigImportPlan,
  type ProjectTableImportItem,
} from '../../../core/editor/configTableBundle';
import {
  exportSingleTableToXlsx,
  parseSingleTableExcelImport,
} from '../../../core/editor/configTableExcel';
import { decodeTextBytes } from '../../../core/editor/zipArchive';
import type { CustomTableDef, ModPackage } from '../../../core/schema/modSchema';
import { saveExportedBlob, saveExportedJson } from '../../../platform/storage';
import { useEscapeKey } from '../../common/useEscapeKey';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

// ============================================================================
// Single-Table CSV Import Modal
// ============================================================================

interface SingleTableCsvImportModalProps {
  tableKey: BuiltinConfigTableKey | `custom:${string}`;
  tableLabel: string;
  customTable?: CustomTableDef;
  mod: ModPackage;
  onClose: () => void;
  onApply: (preview: ParsedTableImportPreview, mode: ConfigImportMode) => void;
}

export const SingleTableCsvImportModal: React.FC<SingleTableCsvImportModalProps> = ({
  tableKey,
  tableLabel,
  customTable,
  mod,
  onClose,
  onApply,
}) => {
  useLocale();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mode, setMode] = useState<ConfigImportMode>('merge');
  const [preview, setPreview] = useState<ParsedTableImportPreview | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  useEscapeKey(onClose);

  const parseFile = async (file: File) => {
    setReadError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isXlsx = file.name.toLowerCase().endsWith('.xlsx');
      const parsed: ParsedTableImportPreview = isXlsx
        ? await parseSingleTableExcelImport(tableKey, bytes, mod, file.name, customTable)
        : (() => {
            const csvText = decodeTextBytes(bytes);
            return customTable
              ? parseCustomTableCsvImport(customTable, csvText, file.name)
              : parseBuiltinTableCsvImport(tableKey as BuiltinConfigTableKey, csvText, mod, file.name);
          })();
      setPreview(parsed);
    } catch (err) {
      setReadError(tr('读取表格文件失败：{message}', { message: (err as Error).message }));
      setPreview(null);
    }
  };

  const handleDownloadTemplate = async () => {
    const csv = customTable
      ? exportCustomTableToCsv(customTable)
      : exportBuiltinTableToCsv(tableKey as BuiltinConfigTableKey, mod);
    const id = customTable ? customTable.id : tableKey;
    try {
      await saveExportedBlob(
        `${mod.meta.id}_${id}.csv`,
        new Blob([csv], { type: 'text/csv;charset=utf-8;' })
      );
    } catch (err) {
      setReadError(tr('导出失败：{message}', { message: (err as Error).message || String(err) }));
    }
  };

  const handleDownloadXlsxTemplate = async () => {
    try {
      const { filename, bytes } = exportSingleTableToXlsx(tableKey, mod);
      await saveExportedBlob(
        `${mod.meta.id}_${filename}`,
        new Blob([bytes as unknown as BlobPart], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        })
      );
    } catch (err) {
      setReadError(tr('导出失败：{message}', { message: (err as Error).message || String(err) }));
    }
  };

  const minRowsRequired = customTable
    ? 0
    : BUILTIN_TABLE_CSV_SPECS[tableKey as BuiltinConfigTableKey].minRows;
  const replaceBlocked =
    mode === 'replace' && preview !== null && preview.validRows.length < minRowsRequired;
  const canConfirm =
    preview !== null &&
    preview.errors.length === 0 &&
    preview.validRows.length > 0 &&
    !replaceBlocked;

  const sampleCols = useMemo(() => {
    if (!preview) return [];
    return preview.columnMappings
      .filter((m) => m.matchedKey && m.matchedKey !== '_extraJson')
      .slice(0, 6);
  }, [preview]);

  return (
    <div
      data-testid="single-csv-import-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-stone-700/90 bg-stone-900 text-stone-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 bg-stone-950/75 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-100">{tr('导入 CSV / Excel 到「')}{tableLabel}」</h3>
              <p className="text-[11px] text-stone-400">
                {tr('支持 Excel (.xlsx) 与 UTF-8 / GBK CSV；表头为空或 # 开头的备注列自动忽略，支持 Ctrl+Z 撤销')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <input
            ref={fileInputRef}
            data-testid="single-csv-file-input"
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void parseFile(f);
              e.target.value = '';
            }}
          />

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void parseFile(f);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition ${
              dragging
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-stone-700 bg-stone-950/50 hover:border-stone-600'
            }`}
          >
            <Upload className="mb-2 h-6 w-6 text-amber-400/90" />
            <div className="text-xs font-semibold text-stone-200">
              {preview ? tr('已载入：{sourceFileName}', { sourceFileName: preview.sourceFileName }) : tr('拖拽 .xlsx / .csv 文件到此，或点击选择文件')}
            </div>
            <p className="mt-1 text-[11px] text-stone-500">
              {tr('表头支持「中文名 (字段key)」、纯字段 key（如 id / name / attack）或中文列名自动匹配；表头为空的备注列不导入 JSON')}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-stone-950 hover:bg-amber-400"
              >
                <Upload className="h-3.5 w-3.5" />
                {preview ? tr('重新选择文件') : tr('选择 Excel / CSV 文件')}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadXlsxTemplate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-3 py-1.5 text-[11px] text-emerald-200 hover:border-emerald-500"
              >
                <Download className="h-3.5 w-3.5" /> {tr('导出 Excel (.xlsx)')}
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadTemplate()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] text-stone-300 hover:border-stone-500 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" /> {tr('下载当前表 CSV 作为模板')}
              </button>
            </div>
          </div>

          {readError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-700/60 bg-rose-950/40 p-3 text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{readError}</span>
            </div>
          )}

          {preview && (
            <>
              {/* Errors */}
              {preview.errors.length > 0 && (
                <div className="space-y-1 rounded-xl border border-rose-700/60 bg-rose-950/40 p-3 text-rose-200">
                  {preview.errors.map((err, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span>{err}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Import Mode Switcher */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="csv-mode-merge"
                  onClick={() => setMode('merge')}
                  className={`rounded-xl border p-3 text-left transition ${
                    mode === 'merge'
                      ? 'border-amber-500/70 bg-amber-500/10'
                      : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-100">{tr('按 ID 合并更新（推荐）')}</span>
                    {mode === 'merge' && <Check className="h-4 w-4 text-amber-400" />}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-400">
                    {tr('已有 ID 仅更新 CSV 包含的列，未导出列完整保留；新 ID 自动新增记录')}
                  </p>
                </button>
                <button
                  type="button"
                  data-testid="csv-mode-replace"
                  onClick={() => setMode('replace')}
                  className={`rounded-xl border p-3 text-left transition ${
                    mode === 'replace'
                      ? 'border-rose-500/70 bg-rose-950/35'
                      : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-100">{tr('完全覆盖替换')}</span>
                    {mode === 'replace' && <Check className="h-4 w-4 text-rose-400" />}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-400">
                    {tr('用此 CSV 替换整张表（原有未出现的')} {preview.removedCountInReplace} {tr('行将被移除）')}
                  </p>
                </button>
              </div>

              {/* KPI Stats */}
              <div className="grid grid-cols-4 gap-2">
                <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-2.5 text-center">
                  <div className="font-mono text-base font-bold text-emerald-300">
                    +{preview.addedCount}
                  </div>
                  <div className="text-[10px] text-stone-400">{tr('新增行')}</div>
                </div>
                <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-2.5 text-center">
                  <div className="font-mono text-base font-bold text-amber-300">
                    ~{preview.updatedCount}
                  </div>
                  <div className="text-[10px] text-stone-400">{tr('更新已有行')}</div>
                </div>
                <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-2.5 text-center">
                  <div className="font-mono text-base font-bold text-stone-200">
                    {mode === 'replace'
                      ? preview.validRows.length
                      : preview.existingCount + preview.addedCount}
                  </div>
                  <div className="text-[10px] text-stone-400">{tr('导入后总行数')}</div>
                </div>
                <div className="rounded-xl border border-stone-800 bg-stone-950/70 p-2.5 text-center">
                  <div
                    className={`font-mono text-base font-bold ${
                      preview.skippedCount > 0 ? 'text-rose-300' : 'text-stone-400'
                    }`}
                  >
                    {preview.skippedCount}
                  </div>
                  <div className="text-[10px] text-stone-400">{tr('校验跳过')}</div>
                </div>
              </div>

              {replaceBlocked && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-700/60 bg-rose-950/40 p-2.5 text-rose-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>
                    「{tableLabel}{tr('」至少需保留')} {minRowsRequired} {tr('行合法记录，当前 CSV 无有效行，无法执行覆盖替换。')}
                  </span>
                </div>
              )}

              {/* Column Mapping Summary */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-stone-300">
                  <span>{tr('列映射识别（已匹配')} {preview.matchedColumnKeys.length} {tr('列）')}</span>
                  <span className="flex items-center gap-2">
                    {(preview.commentColumnCount ?? 0) > 0 && (
                      <span className="text-sky-300">
                        {tr('跳过 {count} 个备注列', { count: preview.commentColumnCount ?? 0 })}
                      </span>
                    )}
                    {preview.unmatchedHeaders.length > 0 && (
                      <span className="text-amber-300">
                        {tr('忽略')} {preview.unmatchedHeaders.length} {tr('个未识别列')}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {preview.columnMappings.map((m) => (
                    <span
                      key={`${m.headerIndex}_${m.rawHeader}`}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                        m.matchedKey
                          ? 'border-emerald-700/45 bg-emerald-950/40 text-emerald-200'
                          : m.isCommentColumn
                            ? 'border-sky-800/50 bg-sky-950/35 text-sky-300/80'
                            : 'border-stone-700 bg-stone-900 text-stone-500 line-through'
                      }`}
                    >
                      {m.matchedKey
                        ? `${m.matchedLabel ?? m.matchedKey} (${m.matchedKey})`
                        : m.isCommentColumn
                          ? tr('备注列 #{idx}', { idx: m.headerIndex + 1 })
                          : m.rawHeader}
                    </span>
                  ))}
                </div>
              </div>

              {/* Warnings */}
              {preview.warnings.length > 0 && (
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-amber-700/45 bg-amber-950/25 p-3 text-[11px] text-amber-200">
                  {preview.warnings.slice(0, 12).map((w, idx) => (
                    <div key={idx}>• {w}</div>
                  ))}
                  {preview.warnings.length > 12 && (
                    <div className="text-stone-400">
                      {tr('… 另有')} {preview.warnings.length - 12} {tr('条提示')}
                    </div>
                  )}
                </div>
              )}

              {/* Sample Data Preview */}
              {preview.validRows.length > 0 && sampleCols.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-stone-800">
                  <div className="border-b border-stone-800 bg-stone-950 px-3 py-1.5 text-[10px] font-semibold text-stone-400">
                    {tr('解析数据预览（前')} {Math.min(5, preview.validRows.length)} {tr('行）')}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-stone-950/80 text-stone-400">
                        <tr>
                          {sampleCols.map((c) => (
                            <th key={c.matchedKey} className="px-2.5 py-1.5 font-medium">
                              {c.matchedLabel ?? c.matchedKey}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-800/80 bg-stone-900/60">
                        {preview.validRows.slice(0, 5).map((row) => {
                          const rec = row as Record<string, unknown>;
                          return (
                            <tr key={row.id}>
                              {sampleCols.map((c) => {
                                const val = rec[c.matchedKey!];
                                const str =
                                  val === undefined || val === null
                                    ? ''
                                    : typeof val === 'object'
                                      ? JSON.stringify(val)
                                      : String(val);
                                return (
                                  <td
                                    key={c.matchedKey}
                                    className="max-w-[160px] truncate px-2.5 py-1 font-mono text-stone-200"
                                  >
                                    {str}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-stone-800 bg-stone-950/75 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-300 hover:bg-stone-800 hover:text-white"
          >
            {tr('取消')}
          </button>
          <button
            type="button"
            data-testid="confirm-single-csv-import-btn"
            disabled={!canConfirm}
            onClick={() => {
              if (preview && canConfirm) onApply(preview, mode);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {tr('确认导入')}{preview ? tr(' ({validRowsCount} 行)', { validRowsCount: preview.validRows.length }) : ''}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Project-Wide All Config Tables Export / Batch Import Modal
// ============================================================================

interface ProjectTablesBundleModalProps {
  initialTab: 'export' | 'import';
  mod: ModPackage;
  onClose: () => void;
  onExportedToast: (message: string) => void;
  onApplyPlan: (
    plan: ProjectConfigImportPlan,
    mode: ConfigImportMode,
    selectedItemIds: Set<string>
  ) => void;
}

export const ProjectTablesBundleModal: React.FC<ProjectTablesBundleModalProps> = ({
  initialTab,
  mod,
  onClose,
  onExportedToast,
  onApplyPlan,
}) => {
  useLocale();
  const [tab, setTab] = useState<'export' | 'import'>(initialTab);
  const [mode, setMode] = useState<ConfigImportMode>('merge');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState<ProjectConfigImportPlan | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => getProjectConfigTablesStats(mod), [mod]);
  const customTables = mod.customTables ?? [];

  useEscapeKey(onClose);

  const handleExportZip = async () => {
    const zipBytes = exportAllConfigTablesToZip(mod);
    const filename = `${mod.meta.id || 'jyx3'}_tables.zip`;
    try {
      const res = await saveExportedBlob(
        filename,
        new Blob([zipBytes as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
      );
      if (!res.saved) return;
      onExportedToast(
        res.savedPath
          ? tr('已保存到 {path}', { path: res.savedPath })
          : tr('已导出全部配置表 CSV 压缩包 {filename}（{totalTables} 张表 · {totalRows} 行）', {
              filename,
              totalTables: stats.totalTables,
              totalRows: stats.totalRows,
            })
      );
    } catch (err) {
      onExportedToast(tr('导出失败：{message}', { message: (err as Error).message || String(err) }));
    }
  };

  const handleExportJson = async () => {
    const bundle = exportAllConfigTablesToJson(mod);
    const filename = `${mod.meta.id || 'jyx3'}_tables.jyx3tables.json`;
    try {
      const res = await saveExportedJson(filename, bundle);
      if (!res.saved) return;
      onExportedToast(
        res.savedPath
          ? tr('已保存到 {path}', { path: res.savedPath })
          : tr('已导出全表 JSON 包 {filename}（{totalTables} 张表 · {totalRows} 行）', {
              filename,
              totalTables: stats.totalTables,
              totalRows: stats.totalRows,
            })
      );
    } catch (err) {
      onExportedToast(tr('导出失败：{message}', { message: (err as Error).message || String(err) }));
    }
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;
    setBusy(true);
    try {
      const loaded = await Promise.all(
        arr.map(async (f) => ({
          name: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        }))
      );
      const nextPlan = await parseProjectConfigImportFiles(loaded, mod);
      setPlan(nextPlan);
      setSelectedIds(
        new Set(nextPlan.items.filter((it) => it.errors.length === 0).map((it) => it.itemId))
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleItem = (itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const handleRetarget = (
    item: ProjectTableImportItem,
    newTarget: BuiltinConfigTableKey | `custom:${string}` | '__new_custom__'
  ) => {
    if (!plan) return;
    const updatedItem = retargetProjectImportItem(item, newTarget, mod);
    const nextItems = plan.items.map((it) => (it.itemId === item.itemId ? updatedItem : it));
    setPlan({ ...plan, items: nextItems });
    if (updatedItem.errors.length === 0) {
      setSelectedIds((prev) => new Set([...prev, updatedItem.itemId]));
    }
  };

  const selectedValidItems = useMemo(() => {
    if (!plan) return [];
    return plan.items.filter((it) => selectedIds.has(it.itemId) && it.errors.length === 0);
  }, [plan, selectedIds]);

  const totalSelectedAdded = selectedValidItems.reduce((acc, it) => acc + it.addedCount, 0);
  const totalSelectedUpdated = selectedValidItems.reduce((acc, it) => acc + it.updatedCount, 0);

  return (
    <div
      data-testid="project-tables-bundle-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-stone-700/90 bg-stone-900 text-stone-100 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-800 bg-stone-950/75 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <FolderArchive className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-100">
                {tr('整项目配置表导入 / 导出 ·')} {mod.meta.name}
              </h3>
              <p className="text-[11px] text-stone-400">
                {tr('一键打包导出或批量导入全部内置表与自定义数据结构（')}{stats.builtinCount} {tr('张内置表 +')}{' '}
                {stats.customCount} {tr('张自定义表 · 共')} {stats.totalRows} {tr('行）')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex items-center gap-2 border-b border-stone-800 bg-stone-950/40 px-5 py-2">
          <button
            type="button"
            data-testid="project-tables-export-tab"
            onClick={() => setTab('export')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'export'
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
            }`}
          >
            <Download className="h-3.5 w-3.5" /> {tr('导出全部配置表')}
          </button>
          <button
            type="button"
            data-testid="project-tables-import-tab"
            onClick={() => setTab('import')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              tab === 'import'
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
            }`}
          >
            <Upload className="h-3.5 w-3.5" /> {tr('导入全部配置表')}
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {tab === 'export' ? (
            <>
              {/* Two Export Format Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col justify-between rounded-2xl border border-amber-500/40 bg-amber-950/15 p-4">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-200">
                        <Archive className="h-4 w-4 text-amber-400" />
                        {tr('CSV 压缩包 (.zip)')}
                      </span>
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        {tr('推荐 · Excel / WPS')}
                      </span>
                    </div>
                    <p className="mt-2 leading-relaxed text-[11px] text-stone-300">
                      {tr('将全部内置表与自定义表分别导出为带 UTF-8 BOM 的独立')} <code className="text-amber-200">.csv</code>{' '}
                      {tr('文件，附带')} <code className="text-amber-200">manifest.json</code> {tr('表结构定义与使用说明。解压后可直接用 Excel / WPS 批量调数值，改完再打包或直接多选 CSV 导回。')}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="export-all-tables-zip-btn"
                    onClick={() => void handleExportZip()}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-stone-950 transition hover:bg-amber-400"
                  >
                    <Download className="h-4 w-4" /> {tr('导出全部配置表 (.zip)')}
                  </button>
                </div>

                <div className="flex flex-col justify-between rounded-2xl border border-stone-700/80 bg-stone-950/60 p-4">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold text-stone-100">
                        <FileJson className="h-4 w-4 text-sky-400" />
                        {tr('全表 JSON 包 (.jyx3tables.json)')}
                      </span>
                      <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-400">
                        {tr('Git / 脚本')}
                      </span>
                    </div>
                    <p className="mt-2 leading-relaxed text-[11px] text-stone-400">
                      {tr('单文件结构化 JSON，完整保存全部 5 张内置表、自定义表 Schema 与嵌套字段，适合跨 MOD 工程迁移数值、版本比对或交给 AI / 脚本批量生成。')}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="export-all-tables-json-btn"
                    onClick={() => void handleExportJson()}
                    className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-600 bg-stone-800 px-3.5 py-2 text-xs font-semibold text-stone-100 transition hover:border-sky-500/60 hover:bg-stone-700"
                  >
                    <Download className="h-4 w-4" /> {tr('导出全表 JSON 包')}
                  </button>
                </div>
              </div>

              {/* Included Tables Overview */}
              <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-stone-200">{tr('本次将包含的配置表清单')}</span>
                  <span className="font-mono text-[11px] text-stone-400">
                    {tr('共')} {stats.totalTables} {tr('张表 ·')} {stats.totalRows} {tr('行记录')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {stats.tables.map((t) => (
                    <div
                      key={t.key}
                      className="flex items-center justify-between rounded-lg border border-stone-800 bg-stone-900/80 px-2.5 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        {t.isCustom ? (
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                        ) : (
                          <Database className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-[11px] font-semibold text-stone-200">
                            {t.label}
                          </div>
                          <div className="truncate font-mono text-[10px] text-stone-500">
                            {t.isCustom ? `custom/${t.key.slice('custom:'.length)}.csv` : `${t.key}.csv`}
                          </div>
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 rounded bg-stone-950 px-1.5 py-0.5 font-mono text-[10px] text-stone-300">
                        {t.rows} {tr('行')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                data-testid="project-tables-file-input"
                type="file"
                multiple
                accept=".zip,.json,.csv,text/csv,application/zip,application/json"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />

              {/* Multi-format Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (e.dataTransfer.files) void handleFilesSelected(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition ${
                  dragging
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-stone-700 bg-stone-950/50 hover:border-stone-600'
                }`}
              >
                <Upload className="mb-2 h-6 w-6 text-amber-400/90" />
                <div className="text-xs font-semibold text-stone-200">
                  {busy
                    ? tr('正在解析配置表文件...')
                    : plan
                      ? tr('已载入：{sourceSummary}{val}', { sourceSummary: plan.sourceSummary, val: plan.sourceModName ? tr('（来源：{sourceModName}）', { sourceModName: plan.sourceModName }) : '' })
                      : tr('拖拽配置表包到此，或点击选择文件')}
                </div>
                <p className="mt-1 text-[11px] text-stone-500">
                  {tr('支持')} <code className="text-amber-300">.zip</code> {tr('CSV 压缩包、一次性多选多个')}{' '}
                  <code className="text-amber-300">.csv</code> {tr('文件、')}<code className="text-sky-300">.jyx3tables.json</code>{' '}
                  {tr('或从其他')} <code className="text-sky-300">.jyx3mod.json</code> {tr('提取全部配置表')}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {plan ? tr('重新选择文件') : tr('选择 .zip / .json / 多选 .csv')}
                </button>
              </div>

              {plan && (
                <>
                  {plan.globalErrors.length > 0 && (
                    <div className="space-y-1 rounded-xl border border-rose-700/60 bg-rose-950/40 p-3 text-rose-200">
                      {plan.globalErrors.map((err, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                          <span>{err}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {plan.globalWarnings.length > 0 && (
                    <div className="space-y-1 rounded-xl border border-amber-700/50 bg-amber-950/25 p-3 text-[11px] text-amber-200">
                      {plan.globalWarnings.map((w, i) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}

                  {plan.items.length > 0 && (
                    <>
                      {/* Import Mode Switcher */}
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          data-testid="bundle-mode-merge"
                          onClick={() => setMode('merge')}
                          className={`rounded-xl border p-3 text-left transition ${
                            mode === 'merge'
                              ? 'border-amber-500/70 bg-amber-500/10'
                              : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-stone-100">{tr('按 ID 合并更新（推荐）')}</span>
                            {mode === 'merge' && <Check className="h-4 w-4 text-amber-400" />}
                          </div>
                          <p className="mt-1 text-[11px] text-stone-400">
                            {tr('同 ID 更新对应字段并保留原表其余数据，新 ID 自动追加；未勾选的表保持不变')}
                          </p>
                        </button>
                        <button
                          type="button"
                          data-testid="bundle-mode-replace"
                          onClick={() => setMode('replace')}
                          className={`rounded-xl border p-3 text-left transition ${
                            mode === 'replace'
                              ? 'border-rose-500/70 bg-rose-950/35'
                              : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-stone-100">{tr('完全覆盖选中表')}</span>
                            {mode === 'replace' && <Check className="h-4 w-4 text-rose-400" />}
                          </div>
                          <p className="mt-1 text-[11px] text-stone-400">
                            {tr('用导入的数据完全替换已勾选的每张配置表（导入后仍可用 Ctrl+Z 撤销）')}
                          </p>
                        </button>
                      </div>

                      {/* Detected Tables List */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-stone-200">
                            {tr('识别到')} {plan.items.length} {tr('张配置表（已勾选')} {selectedValidItems.length} {tr('张）')}
                          </span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedIds(
                                  new Set(
                                    plan.items
                                      .filter((it) => it.errors.length === 0)
                                      .map((it) => it.itemId)
                                  )
                                )
                              }
                              className="text-amber-300 hover:underline"
                            >
                              {tr('全选有效表')}
                            </button>
                            <span className="text-stone-700">|</span>
                            <button
                              type="button"
                              onClick={() => setSelectedIds(new Set())}
                              className="text-stone-400 hover:text-stone-200 hover:underline"
                            >
                              {tr('全不选')}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          {plan.items.map((item) => {
                            const hasErr = item.errors.length > 0;
                            const checked = selectedIds.has(item.itemId) && !hasErr;
                            return (
                              <div
                                key={item.itemId}
                                className={`rounded-xl border p-3 transition ${
                                  hasErr
                                    ? 'border-rose-800/70 bg-rose-950/25'
                                    : checked
                                      ? 'border-stone-700 bg-stone-950/80'
                                      : 'border-stone-800/80 bg-stone-950/35 opacity-60'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <label className="flex min-w-0 cursor-pointer items-center gap-2">
                                    <input
                                      type="checkbox"
                                      disabled={hasErr}
                                      checked={checked}
                                      onChange={() => toggleItem(item.itemId)}
                                      className="accent-amber-500"
                                    />
                                    <span className="truncate font-semibold text-stone-100">
                                      {item.tableLabel}
                                    </span>
                                    <span
                                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                        item.kind === 'builtin'
                                          ? 'bg-amber-500/15 text-amber-300'
                                          : item.kind === 'new-custom'
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : 'bg-sky-500/15 text-sky-300'
                                      }`}
                                    >
                                      {item.kind === 'builtin'
                                        ? tr('内置表')
                                        : item.kind === 'new-custom'
                                          ? tr('新建自定义表')
                                          : tr('自定义表')}
                                    </span>
                                    <span className="truncate font-mono text-[10px] text-stone-500">
                                      {item.sourceName}
                                    </span>
                                  </label>

                                  <div className="flex items-center gap-2">
                                    {/* Target Table Override for CSV files */}
                                    {item.rawCsvText !== undefined && (
                                      <select
                                        value={
                                          item.kind === 'new-custom' && !item.csvPreview
                                            ? '__new_custom__'
                                            : item.targetKey
                                        }
                                        onChange={(e) =>
                                          handleRetarget(
                                            item,
                                            e.target.value as
                                              | BuiltinConfigTableKey
                                              | `custom:${string}`
                                              | '__new_custom__'
                                          )
                                        }
                                        title={tr('手动调整此 CSV 导入的目标表')}
                                        className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-200 focus:border-amber-500 focus:outline-none"
                                      >
                                        <optgroup label={tr('内置配置表')}>
                                          {BUILTIN_TABLE_KEYS.map((k) => (
                                            <option key={k} value={k}>
                                              → {BUILTIN_TABLE_CSV_SPECS[k].label} ({k})
                                            </option>
                                          ))}
                                        </optgroup>
                                        {customTables.length > 0 && (
                                          <optgroup label={tr('已有自定义表')}>
                                            {customTables.map((ct) => (
                                              <option key={ct.id} value={`custom:${ct.id}`}>
                                                → {ct.name} ({ct.id})
                                              </option>
                                            ))}
                                          </optgroup>
                                        )}
                                        <optgroup label={tr('新建')}>
                                          <option value="__new_custom__">
                                            {tr('✨ 作为新建自定义表导入')}
                                          </option>
                                        </optgroup>
                                      </select>
                                    )}

                                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                                      <span className="rounded bg-emerald-950/60 px-1.5 py-0.5 text-emerald-300">
                                        +{item.addedCount}
                                      </span>
                                      <span className="rounded bg-amber-950/60 px-1.5 py-0.5 text-amber-300">
                                        ~{item.updatedCount}
                                      </span>
                                      {mode === 'replace' && item.removedCountInReplace > 0 && (
                                        <span className="rounded bg-rose-950/60 px-1.5 py-0.5 text-rose-300">
                                          -{item.removedCountInReplace}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {(item.errors.length > 0 || item.warnings.length > 0) && (
                                  <div className="mt-2 space-y-0.5 border-t border-stone-800/80 pt-1.5 text-[10px]">
                                    {item.errors.map((e, i) => (
                                      <div key={`e_${i}`} className="text-rose-300">
                                        ✕ {e}
                                      </div>
                                    ))}
                                    {item.warnings.slice(0, 3).map((w, i) => (
                                      <div key={`w_${i}`} className="text-amber-300/90">
                                        ! {w}
                                      </div>
                                    ))}
                                    {item.warnings.length > 3 && (
                                      <div className="text-stone-500">
                                        {tr('… 另有')} {item.warnings.length - 3} {tr('条提示')}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-stone-800 bg-stone-950/75 px-5 py-3">
          <div className="text-[11px] text-stone-500">
            {tab === 'export'
              ? tr('导出内容包含全部 5 张内置表及所有自定义数据结构')
              : tr('批量导入为单步原子操作，导入后可随时使用 Ctrl+Z 撤销')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-300 hover:bg-stone-800 hover:text-white"
            >
              {tr('关闭')}
            </button>
            {tab === 'import' && (
              <button
                type="button"
                data-testid="confirm-project-tables-import-btn"
                disabled={!plan || selectedValidItems.length === 0}
                onClick={() => {
                  if (plan && selectedValidItems.length > 0) {
                    onApplyPlan(plan, mode, new Set(selectedValidItems.map((x) => x.itemId)));
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {tr('确认导入 (')}{selectedValidItems.length} {tr('表 · +')}{totalSelectedAdded} / ~
                {totalSelectedUpdated})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
