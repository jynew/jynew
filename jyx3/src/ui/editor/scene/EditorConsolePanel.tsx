import React, { useEffect, useMemo, useRef } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Crosshair,
  Info,
  Layers,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  countConsoleLevels,
  filterAndCollapseConsoleEntries,
  formatLogTime,
  type EditorLogSource,
} from '../../../core/editor/editorConsole';
import type { SelectedEditorTarget } from '../../../engine/core/types';
import { useEditorConsoleStore } from '../../../store/editorConsoleStore';
import { useEditorStore } from '../../../store/editorStore';
import { useGameStore } from '../../../store/gameStore';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface EditorConsolePanelProps {
  onLocateTarget?: (target: SelectedEditorTarget) => void;
}

const LOG_SOURCES: Array<EditorLogSource | 'ALL'> = [
  'ALL',
  'Scene',
  'Editor',
  'Engine',
  'Assets',
  'Terrain',
  'NavMesh',
  'Validation',
  'Runtime',
];

export const EditorConsolePanel: React.FC<EditorConsolePanelProps> = ({
  onLocateTarget,
}) => {
  useLocale();
  const {
    entries,
    collapse,
    autoScroll,
    clearOnSceneChange,
    captureBrowserConsole,
    showInfo,
    showWarn,
    showError,
    query,
    sourceFilter,
    selectedEntryId,
    log,
    clear,
    setCollapse,
    setAutoScroll,
    setClearOnSceneChange,
    setCaptureBrowserConsole,
    setShowInfo,
    setShowWarn,
    setShowError,
    setQuery,
    setSourceFilter,
    setSelectedEntryId,
  } = useEditorConsoleStore();
  const validation = useEditorStore((s) => s.validation);
  const { pushToast } = useGameStore();
  const listRef = useRef<HTMLDivElement | null>(null);

  const counts = useMemo(() => countConsoleLevels(entries), [entries]);

  const rows = useMemo(
    () =>
      filterAndCollapseConsoleEntries(
        entries,
        { showInfo, showWarn, showError, query, source: sourceFilter },
        collapse
      ),
    [entries, showInfo, showWarn, showError, query, sourceFilter, collapse]
  );

  const selectedRow = useMemo(
    () => rows.find((r) => r.entry.id === selectedEntryId) ?? null,
    [rows, selectedEntryId]
  );

  useEffect(() => {
    if (!autoScroll || !listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [rows.length, autoScroll]);

  const dumpValidationToConsole = () => {
    if (validation.valid && validation.warnings.length === 0) {
      log({
        level: 'info',
        source: 'Validation',
        message: t('MOD Schema 校验全部通过（0 错误，0 警告）'),
      });
      return;
    }
    for (const err of validation.errors) {
      log({
        level: 'error',
        source: 'Validation',
        message: `[${err.path}] ${err.message}`,
        details: `Schema Path: ${err.path}\nMessage: ${err.message}`,
      });
    }
    for (const w of validation.warnings) {
      log({
        level: 'warn',
        source: 'Validation',
        message: `[${w.path}] ${w.message}`,
        details: `Schema Path: ${w.path}\nWarning: ${w.message}`,
      });
    }
  };

  return (
    <div
      data-testid="editor-console-panel"
      className="flex h-full w-full min-h-0 flex-col bg-stone-950 text-xs text-stone-200"
    >
      {/* Unity Console Top Bar */}
      <div className="flex shrink-0 flex-nowrap items-center justify-between gap-1.5 overflow-x-auto border-b border-stone-800 bg-stone-900/95 px-2 py-1 whitespace-nowrap select-none">
        <div className="flex shrink-0 flex-nowrap items-center gap-1">
          <button
            type="button"
            onClick={clear}
            className="flex shrink-0 items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] whitespace-nowrap text-stone-300 hover:border-amber-500 hover:text-amber-200"
            title={t('清空控制台日志')}
          >
            <Trash2 className="h-3 w-3" /> Clear
          </button>
          <button
            type="button"
            onClick={() => setCollapse(!collapse)}
            className={`flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[11px] whitespace-nowrap ${
              collapse
                ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
            title={t('折叠重复日志并统计出现次数')}
          >
            <Layers className="h-3 w-3" /> Collapse
          </button>
          <button
            type="button"
            onClick={() => setClearOnSceneChange(!clearOnSceneChange)}
            className={`shrink-0 rounded border px-2 py-0.5 text-[11px] whitespace-nowrap ${
              clearOnSceneChange
                ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
            title={t('切换 3D 场景时自动清空历史日志')}
          >
            {t('切场景清空')}
          </button>
          <button
            type="button"
            onClick={() => setAutoScroll(!autoScroll)}
            className={`shrink-0 rounded border px-2 py-0.5 text-[11px] whitespace-nowrap ${
              autoScroll
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
            title={t('新日志到来时自动滚动到底部')}
          >
            {t('自动滚屏')}
          </button>
          <button
            type="button"
            onClick={() => setCaptureBrowserConsole(!captureBrowserConsole)}
            className={`shrink-0 rounded border px-2 py-0.5 text-[11px] whitespace-nowrap ${
              captureBrowserConsole
                ? 'border-purple-500/50 bg-purple-500/15 text-purple-200'
                : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
            }`}
            title={t('捕获 Three.js / WebGL / 运行时的 console.warn 与 console.error')}
          >
            {t('捕获引擎日志')}
          </button>
          <button
            type="button"
            onClick={dumpValidationToConsole}
            className="flex shrink-0 items-center gap-1 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] whitespace-nowrap text-stone-300 hover:border-emerald-500 hover:text-emerald-200"
            title={t('将当前 MOD Schema 校验结果输出到日志')}
          >
            <ShieldCheck className="h-3 w-3" /> {t('校验输出')}
          </button>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as EditorLogSource | 'ALL')}
            className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-300"
            title={t('按模块来源筛选')}
          >
            {LOG_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src === 'ALL' ? t('全部来源') : src}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-1.5 h-3 w-3 -translate-y-1/2 text-stone-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('搜索日志...')}
              className="w-36 rounded border border-stone-700 bg-stone-950 py-0.5 pr-2 pl-5 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Severity Filter Toggles */}
          <div className="flex items-center gap-0.5 rounded-md border border-stone-800 bg-stone-950 p-0.5">
            <button
              type="button"
              onClick={() => setShowInfo(!showInfo)}
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                showInfo ? 'bg-stone-800 text-sky-300' : 'text-stone-600'
              }`}
              title={t('显示/隐藏普通日志 (Info)')}
            >
              <Info className="h-3 w-3" /> {counts.info}
            </button>
            <button
              type="button"
              onClick={() => setShowWarn(!showWarn)}
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                showWarn
                  ? counts.warn > 0
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-stone-800 text-amber-400/80'
                  : 'text-stone-600'
              }`}
              title={t('显示/隐藏警告日志 (Warning)')}
            >
              <AlertTriangle className="h-3 w-3" /> {counts.warn}
            </button>
            <button
              type="button"
              onClick={() => setShowError(!showError)}
              className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                showError
                  ? counts.error > 0
                    ? 'bg-rose-500/25 text-rose-300'
                    : 'bg-stone-800 text-rose-400/80'
                  : 'text-stone-600'
              }`}
              title={t('显示/隐藏错误日志 (Error)')}
            >
              <AlertCircle className="h-3 w-3" /> {counts.error}
            </button>
          </div>
        </div>
      </div>

      {/* Main Log Rows */}
      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto font-mono text-[11px]"
      >
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-4 text-stone-500">
            <Terminal className="h-5 w-5 text-stone-600" />
            <span>{t('暂无匹配的编辑器日志')}</span>
          </div>
        ) : (
          rows.map((row, idx) => {
            const { entry, count, lastTimestamp } = row;
            const isSel = selectedEntryId === entry.id;
            const stripe = idx % 2 === 0 ? 'bg-stone-950' : 'bg-stone-900/35';
            return (
              <div
                key={entry.id}
                onClick={() => setSelectedEntryId(isSel ? null : entry.id)}
                onDoubleClick={() => {
                  if (entry.target && onLocateTarget) {
                    onLocateTarget(entry.target);
                  }
                }}
                className={`flex cursor-pointer items-center gap-2 border-b border-stone-900/80 px-2.5 py-1 transition ${
                  isSel ? 'bg-sky-500/20 text-stone-100' : `${stripe} hover:bg-stone-800/70`
                }`}
              >
                {entry.level === 'error' ? (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                ) : entry.level === 'warn' ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sky-400/80" />
                )}
                <span className="shrink-0 text-[10px] text-stone-500">
                  [{formatLogTime(lastTimestamp)}]
                </span>
                <span
                  className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                    entry.level === 'error'
                      ? 'bg-rose-950 text-rose-300'
                      : entry.level === 'warn'
                        ? 'bg-amber-950 text-amber-300'
                        : 'bg-stone-800 text-stone-300'
                  }`}
                >
                  {entry.source}
                </span>
                <span
                  className={`min-w-0 flex-1 truncate ${
                    entry.level === 'error'
                      ? 'text-rose-200'
                      : entry.level === 'warn'
                        ? 'text-amber-200'
                        : 'text-stone-200'
                  }`}
                >
                  {entry.message}
                </span>
                {entry.target && onLocateTarget && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLocateTarget(entry.target!);
                    }}
                    title={t('选中并在 3D 视口聚焦此对象')}
                    className="flex shrink-0 items-center gap-0.5 rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 font-sans text-[10px] text-sky-200 hover:bg-sky-900"
                  >
                    <Crosshair className="h-2.5 w-2.5" /> {t('定位')}
                  </button>
                )}
                {count > 1 && (
                  <span className="shrink-0 rounded-full bg-stone-800 px-1.5 py-0.2 text-[10px] font-bold text-amber-300 tabular-nums">
                    {count}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Selected Log Detail / Stack Trace Pane */}
      {selectedRow && (
        <div className="flex max-h-32 shrink-0 flex-col border-t border-stone-700 bg-stone-900/95">
          <div className="flex items-center justify-between border-b border-stone-800 px-2.5 py-1 text-[10px] text-stone-400">
            <span>
              [{selectedRow.entry.source}] {formatLogTime(selectedRow.lastTimestamp)}
              {selectedRow.count > 1 ? t(' · 共出现 {count} 次', { count: selectedRow.count }) : ''}
            </span>
            <button
              type="button"
              onClick={() => {
                const txt = `${selectedRow.entry.message}${
                  selectedRow.entry.details ? `\n${selectedRow.entry.details}` : ''
                }`;
                void navigator.clipboard?.writeText(txt);
                pushToast(t('已复制日志内容到剪贴板'), 'info');
              }}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-300 hover:bg-stone-800 hover:text-amber-200"
            >
              <ClipboardCopy className="h-3 w-3" /> {t('复制')}
            </button>
          </div>
          <pre className="flex-1 overflow-auto p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-stone-300">
            {selectedRow.entry.details || selectedRow.entry.message}
          </pre>
        </div>
      )}
    </div>
  );
};
