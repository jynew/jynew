import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AllCommunityModule,
  ModuleRegistry,
  colorSchemeDark,
  themeQuartz,
  type CellDoubleClickedEvent,
  type CellFocusedEvent,
  type CellKeyDownEvent,
  type ColDef,
  type GridApi,
  type GridReadyEvent,
  type ICellRendererParams,
  type RowClassParams,
  type RowClickedEvent,
  type RowSelectionOptions,
  type SelectionChangedEvent,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { Copy, PanelRightOpen, Trash2 } from 'lucide-react';
import {
  coerceSpreadsheetValue,
  formatTsvClipboard,
  parseTsvClipboard,
} from '../../../core/editor/spreadsheetClipboard';
import { useGameStore } from '../../../store/gameStore';
import { useI18n } from '../../common/useI18n';
import type {
  SpreadsheetBatchUpdate,
  SpreadsheetColumn,
  SpreadsheetTableEditorProps,
} from './SpreadsheetTableEditor';
import { t as tr } from '../../../core/i18n';

ModuleRegistry.registerModules([AllCommunityModule]);

const JYX3_DARK_GRID_THEME = themeQuartz.withPart(colorSchemeDark).withParams({
  backgroundColor: '#0c0a09',
  browserColorScheme: 'dark',
  chromeBackgroundColor: '#141210',
  headerBackgroundColor: '#171412',
  oddRowBackgroundColor: '#100e0c',
  rowHoverColor: '#221c16',
  selectedRowBackgroundColor: 'rgba(245, 158, 11, 0.14)',
  accentColor: '#f59e0b',
  borderColor: '#292524',
  columnBorder: true,
  rowBorder: true,
  wrapperBorder: false,
  foregroundColor: '#e7e5e4',
  headerTextColor: '#d6d3d1',
  subtleTextColor: '#a8a29e',
  fontSize: 12,
  headerFontSize: 11,
  spacing: 5,
  cellHorizontalPaddingScale: 0.8,
});

const AG_GRID_LOCALE_KEYS: Record<string, string> = {
  noRowsToShow: '暂无符合条件的数据行，点击右上角「+ 新增行」快速添加',
  filterOoo: '筛选...',
  equals: '等于',
  notEqual: '不等于',
  blank: '为空',
  notBlank: '非空',
  lessThan: '小于',
  greaterThan: '大于',
  lessThanOrEqual: '小于等于',
  greaterThanOrEqual: '大于等于',
  inRange: '介于',
  contains: '包含',
  notContains: '不包含',
  startsWith: '开头为',
  endsWith: '结尾为',
  andCondition: '且 (AND)',
  orCondition: '或 (OR)',
  applyFilter: '应用',
  resetFilter: '重置',
  clearFilter: '清除',
  pinColumn: '固定列',
  pinLeft: '固定在左侧',
  pinRight: '固定在右侧',
  noPin: '取消固定',
  autosizeThisColumn: '自适应此列宽',
  autosizeAllColumns: '自适应全部列宽',
  resetColumns: '重置列顺序',
  sortAscending: '升序排列',
  sortDescending: '降序排列',
  sortUnSort: '取消排序',
  selectAll: '全选',
  searchOoo: '搜索...',
  loadingOoo: '载入中...',
};

function parseWidthPx(widthClass?: string, kind?: string): number {
  if (widthClass) {
    const px = widthClass.match(/min-w-\[(\d+)px\]/);
    if (px) return Number(px[1]);
    if (widthClass.includes('w-12')) return 56;
    if (widthClass.includes('w-16')) return 74;
    if (widthClass.includes('w-20')) return 86;
    if (widthClass.includes('w-24')) return 102;
    if (widthClass.includes('w-28')) return 118;
    if (widthClass.includes('w-32')) return 134;
    if (widthClass.includes('w-36')) return 152;
    if (widthClass.includes('w-40')) return 168;
    if (widthClass.includes('w-44')) return 184;
  }
  if (kind === 'boolean') return 78;
  if (kind === 'number') return 96;
  if (kind === 'avatar') return 56;
  return 140;
}

const ROW_HEIGHT_MAP = {
  compact: 32,
  standard: 38,
  comfortable: 44,
} as const;

export default function AgGridSpreadsheet<Row extends { id: string }>({
  tableId,
  rows,
  columns,
  hiddenColumnKeys,
  selectedRowId,
  checkedRowIds,
  quickFilterText,
  showFloatingFilter = false,
  singleClickEdit = false,
  rowDensity = 'standard',
  onSelectRow,
  onInspectRow,
  onCheckedRowsChange,
  onDuplicateRow,
  onDeleteRow,
  onBatchUpdateCells,
  canDeleteRow,
  onRegisterGridActions,
}: SpreadsheetTableEditorProps<Row>) {
  const { locale, t } = useI18n();
  const pushToast = useGameStore((s) => s.pushToast);
  const agLocaleText = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(AG_GRID_LOCALE_KEYS)) {
      out[k] = t(v);
    }
    return out;
  }, [t]);
  const gridApiRef = useRef<GridApi<Row> | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const syncingSelectionRef = useRef(false);
  const [focusedInfo, setFocusedInfo] = useState<{
    rowIndex: number;
    colKey: string;
    colLabel: string;
  } | null>(null);
  const [displayedCount, setDisplayedCount] = useState(rows.length);

  const columnsByKey = useMemo(() => {
    const map = new Map<string, SpreadsheetColumn<Row>>();
    for (const c of columns) map.set(c.key, c);
    return map;
  }, [columns]);

  // Keep refs fresh for callbacks passed into AG Grid ColDefs
  const callbacksRef = useRef({
    onInspectRow,
    onDuplicateRow,
    onDeleteRow,
    canDeleteRow,
    onBatchUpdateCells,
  });
  callbacksRef.current = {
    onInspectRow,
    onDuplicateRow,
    onDeleteRow,
    canDeleteRow,
    onBatchUpdateCells,
  };

  const getLiveApi = useCallback((): GridApi<Row> | null => {
    const api = gridApiRef.current;
    if (!api || api.isDestroyed()) return null;
    return api;
  }, []);

  // Expose imperative spreadsheet actions (Fill Down, Auto-Size, Native CSV Export) up to toolbar
  const fillDownFocusedColumn = useCallback(() => {
    const api = getLiveApi();
    if (!api) return;
    const focused = api.getFocusedCell();
    if (!focused) {
      pushToast(tr('请先单击一个参考单元格，再执行「向下填充」'), 'warn');
      return;
    }
    const colKey = focused.column.getColId();
    const colSpec = columnsByKey.get(colKey);
    if (!colSpec || !colSpec.setValue || colSpec.kind === 'id') {
      pushToast(tr('当前列不支持批量填充（主键 ID 或只读列不可填充）'), 'warn');
      return;
    }
    const sourceNode = api.getDisplayedRowAtIndex(focused.rowIndex);
    if (!sourceNode?.data) return;
    const sourceVal = colSpec.getValue(sourceNode.data);

    const selectedNodes = api.getSelectedNodes();
    const targetRows: Row[] =
      selectedNodes.length > 0
        ? selectedNodes.map((n) => n.data).filter((d): d is Row => Boolean(d))
        : (() => {
            const nextNode = api.getDisplayedRowAtIndex(focused.rowIndex + 1);
            return nextNode?.data ? [nextNode.data] : [];
          })();

    if (targetRows.length === 0) {
      pushToast(tr('请先勾选目标行，或确保下方存在数据行'), 'warn');
      return;
    }

    const updates: SpreadsheetBatchUpdate[] = targetRows.map((r) => ({
      rowId: r.id,
      colKey,
      value: Array.isArray(sourceVal)
        ? [...sourceVal]
        : sourceVal && typeof sourceVal === 'object'
          ? structuredClone(sourceVal)
          : sourceVal,
    }));

    if (callbacksRef.current.onBatchUpdateCells) {
      callbacksRef.current.onBatchUpdateCells(updates);
    } else {
      for (const u of updates) {
        const target = targetRows.find((r) => r.id === u.rowId);
        if (target) colSpec.setValue(target, u.value);
      }
    }
    pushToast(tr('已将「{label}」向下填充至 {updatesCount} 行', { label: colSpec.label, updatesCount: updates.length }), 'success');
  }, [columnsByKey, pushToast]);

  useEffect(() => {
    onRegisterGridActions?.({
      autoSizeColumns: () => {
        getLiveApi()?.autoSizeAllColumns(false);
      },
      exportNativeCsv: (fileName: string) => {
        getLiveApi()?.exportDataAsCsv({
          fileName,
          columnKeys: columns
            .filter(
              (c) =>
                !hiddenColumnKeys.has(c.key) && c.kind !== 'avatar' && c.kind !== 'summary'
            )
            .map((c) => c.key),
        });
      },
      fillDownSelected: fillDownFocusedColumn,
    });
  }, [columns, hiddenColumnKeys, fillDownFocusedColumn, getLiveApi, onRegisterGridActions]);

  // Build AG Grid ColDefs cleanly from our schema-driven columns
  const colDefs = useMemo<ColDef<Row>[]>(() => {
    const defs: ColDef<Row>[] = [
      {
        colId: '__row_num__',
        headerName: '#',
        pinned: 'left',
        width: 48,
        maxWidth: 58,
        sortable: false,
        filter: false,
        floatingFilter: false,
        resizable: false,
        editable: false,
        suppressMovable: true,
        valueGetter: (p) => (p.node?.rowIndex ?? 0) + 1,
        cellClass: 'font-mono text-[10px] text-stone-500 text-center',
      },
    ];

    for (const col of columns) {
      const hidden = hiddenColumnKeys.has(col.key);
      const isLongText =
        col.kind === 'string' &&
        (col.key.toLowerCase().includes('desc') ||
          col.key.toLowerCase().includes('summary') ||
          col.key.toLowerCase().includes('bio') ||
          col.key.toLowerCase().includes('note'));

      const def: ColDef<Row> = {
        colId: col.key,
        headerName: col.label,
        headerTooltip: col.schemaKey ? `${col.label} (${col.schemaKey})` : col.label,
        hide: hidden,
        width: parseWidthPx(col.widthClass, col.kind),
        minWidth: col.kind === 'avatar' ? 52 : 68,
        pinned: col.sticky || col.kind === 'avatar' ? 'left' : undefined,
        sortable: col.sortable !== false && col.kind !== 'avatar',
        resizable: col.kind !== 'avatar',
        editable: Boolean(col.setValue),
        valueGetter: (p) => {
          if (!p.data) return '';
          const v = col.getValue(p.data);
          if (col.kind === 'stringList') {
            return Array.isArray(v) ? v.join(', ') : String(v ?? '');
          }
          if (col.kind === 'json') {
            if (v === undefined || v === null) return '';
            return typeof v === 'string' ? v : JSON.stringify(v);
          }
          return v;
        },
        valueSetter: (p) => {
          if (!p.data || !col.setValue) return false;
          const next = coerceSpreadsheetValue(col.kind, p.newValue, {
            min: col.min,
            max: col.max,
            options: col.options,
          });
          col.setValue(p.data, next);
          return true;
        },
      };

      if (col.renderCustom) {
        const renderer = col.renderCustom;
        const clickToInspect = col.kind === 'summary' || col.kind === 'avatar';
        def.cellRenderer = (p: ICellRendererParams<Row>) =>
          p.data ? (
            <div
              className={`flex h-full items-center ${clickToInspect ? 'cursor-pointer' : ''}`}
              title={clickToInspect ? tr('点击展开详情精修') : undefined}
              onMouseDown={
                clickToInspect
                  ? (e) => {
                      e.stopPropagation();
                    }
                  : undefined
              }
              onClick={
                clickToInspect
                  ? (e) => {
                      e.stopPropagation();
                      if (p.data) callbacksRef.current.onInspectRow(p.data.id);
                    }
                  : undefined
              }
            >
              {renderer(p.data)}
            </div>
          ) : null;
        def.filter = col.kind === 'summary' ? 'agNumberColumnFilter' : false;
        def.floatingFilter = false;
      } else if (col.kind === 'id') {
        def.filter = 'agTextColumnFilter';
        def.cellEditor = 'agTextCellEditor';
        def.cellClass = 'font-mono text-[11px] text-amber-300';
      } else if (col.kind === 'number') {
        def.filter = 'agNumberColumnFilter';
        def.cellDataType = 'number';
        def.cellEditor = 'agNumberCellEditor';
        def.cellEditorParams = {
          ...(col.min !== undefined ? { min: col.min } : {}),
          ...(col.max !== undefined ? { max: col.max } : {}),
          ...(col.step !== undefined ? { step: col.step } : {}),
        };
        def.cellClass = 'font-mono text-[11px] text-right text-stone-100';
      } else if (col.kind === 'boolean') {
        def.filter = false;
        def.floatingFilter = false;
        def.cellDataType = 'boolean';
        def.cellRenderer = 'agCheckboxCellRenderer';
        def.cellEditor = 'agCheckboxCellEditor';
        def.cellClass = 'flex items-center justify-center';
      } else if (col.kind === 'enum' || col.kind === 'ref') {
        const optionMap = new Map((col.options ?? []).map((o) => [o.value, o.label]));
        const values =
          col.kind === 'ref'
            ? ['', ...(col.options ?? []).map((o) => o.value)]
            : (col.options ?? []).map((o) => o.value);
        def.filter = 'agTextColumnFilter';
        def.cellEditor = 'agSelectCellEditor';
        def.cellEditorParams = { values };
        def.valueFormatter = (p) => {
          const raw = String(p.value ?? '');
          if (!raw) return col.kind === 'ref' ? tr('（无）') : '';
          return optionMap.get(raw) ?? raw;
        };
      } else if (col.kind === 'stringList') {
        def.filter = 'agTextColumnFilter';
        def.cellEditor = 'agTextCellEditor';
        def.cellRenderer = (p: ICellRendererParams<Row>) => {
          const rawVal = p.data ? col.getValue(p.data) : [];
          const list = Array.isArray(rawVal)
            ? rawVal.map(String)
            : String(rawVal ?? '')
                .split(/[,，]+/)
                .map((s) => s.trim())
                .filter(Boolean);
          if (list.length === 0) return <span className="text-[10px] text-stone-600">—</span>;
          return (
            <div className="flex h-full items-center gap-1 overflow-hidden">
              {list.slice(0, 3).map((tag, idx) => (
                <span
                  key={`${tag}_${idx}`}
                  className="shrink-0 rounded border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] leading-none text-sky-200"
                >
                  {tag}
                </span>
              ))}
              {list.length > 3 && (
                <span className="text-[10px] text-stone-500">+{list.length - 3}</span>
              )}
            </div>
          );
        };
      } else if (col.kind === 'json') {
        def.filter = 'agTextColumnFilter';
        def.cellEditor = 'agLargeTextCellEditor';
        def.cellEditorPopup = true;
        def.cellEditorParams = { maxLength: 8000, rows: 6, cols: 44 };
        def.cellClass = 'font-mono text-[11px] text-emerald-200';
      } else {
        def.filter = 'agTextColumnFilter';
        if (isLongText) {
          def.cellEditor = 'agLargeTextCellEditor';
          def.cellEditorPopup = true;
          def.cellEditorParams = { maxLength: 4000, rows: 5, cols: 48 };
        } else {
          def.cellEditor = 'agTextCellEditor';
        }
      }

      defs.push(def);
    }

    // Sticky right row actions column
    defs.push({
      colId: '__actions__',
      headerName: tr('操作'),
      pinned: 'right',
      width: 116,
      maxWidth: 128,
      sortable: false,
      filter: false,
      floatingFilter: false,
      resizable: false,
      editable: false,
      suppressMovable: true,
      cellRenderer: (p: ICellRendererParams<Row>) => {
        if (!p.data) return null;
        const rowData = p.data;
        const allowDelete = callbacksRef.current.canDeleteRow
          ? callbacksRef.current.canDeleteRow(rowData)
          : true;
        return (
          <div className="flex h-full items-center justify-center gap-0.5">
            <button
              type="button"
              data-testid={`row-inspect-${rowData.id}`}
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                callbacksRef.current.onInspectRow(rowData.id);
              }}
              title={tr('展开详情精修')}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-amber-300 transition hover:bg-amber-500/20 hover:text-amber-100"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span>{tr('精修')}</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                callbacksRef.current.onDuplicateRow(rowData.id);
              }}
              title={tr('复制此行')}
              className="rounded p-1 text-stone-400 transition hover:bg-stone-800 hover:text-stone-100"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={!allowDelete}
              onMouseDown={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                callbacksRef.current.onDeleteRow(rowData.id);
              }}
              title={allowDelete ? tr('删除此行') : tr('至少需保留 1 条记录')}
              className="rounded p-1 text-stone-500 transition hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-25"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      },
    });

    return defs;
  }, [columns, hiddenColumnKeys]);

  const defaultColDef = useMemo<ColDef<Row>>(
    () => ({
      sortable: true,
      resizable: true,
      floatingFilter: showFloatingFilter,
      filter: 'agTextColumnFilter',
      suppressHeaderMenuButton: false,
    }),
    [showFloatingFilter]
  );

  const rowSelection = useMemo<RowSelectionOptions<Row>>(
    () => ({
      mode: 'multiRow',
      checkboxes: true,
      headerCheckbox: true,
      enableClickSelection: false,
    }),
    []
  );

  const selectionColumnDef = useMemo(
    () => ({
      pinned: 'left' as const,
      width: 44,
      maxWidth: 44,
      resizable: false,
      suppressMovable: true,
    }),
    []
  );

  // Sync external checkedRowIds reset (e.g., after batch delete or table switch)
  useEffect(() => {
    const api = getLiveApi();
    if (!api) return;
    const selected = api.getSelectedNodes();
    if (checkedRowIds.size === 0 && selected && selected.length > 0) {
      syncingSelectionRef.current = true;
      api.deselectAll();
      syncingSelectionRef.current = false;
    }
  }, [checkedRowIds, getLiveApi]);

  useEffect(() => {
    setDisplayedCount(rows.length);
  }, [rows.length, tableId]);

  const handleGridReady = (ev: GridReadyEvent<Row>) => {
    gridApiRef.current = ev.api;
    setDisplayedCount(ev.api.getDisplayedRowCount());
  };

  const handleSelectionChanged = (ev: SelectionChangedEvent<Row>) => {
    if (syncingSelectionRef.current) return;
    const ids = new Set<string>();
    for (const node of ev.api.getSelectedNodes()) {
      if (node.data?.id) ids.add(node.data.id);
    }
    onCheckedRowsChange(ids);
  };

  const selectedRowIdRef = useRef(selectedRowId);
  selectedRowIdRef.current = selectedRowId;

  // Toggle selected-row highlight directly on rendered AG Grid row elements instead of calling
  // api.redrawRows(), which tears down React cell renderer buttons mid-click (mousedown -> focusin
  // -> onCellFocused -> selectedRowId change -> redrawRows destroys button before mouseup/click!).
  useEffect(() => {
    const container = gridContainerRef.current;
    if (!container) return;
    const cls = ['ring-1', 'ring-inset', 'ring-amber-500/40'] as const;
    const rowEls = container.querySelectorAll<HTMLElement>('.ag-row[row-id]');
    rowEls.forEach((el) => {
      if (el.getAttribute('row-id') === selectedRowId) {
        el.classList.add(...cls);
      } else {
        el.classList.remove(...cls);
      }
    });
  }, [selectedRowId, rows]);

  const getRowClass = useCallback(
    (p: RowClassParams<Row>) =>
      p.data?.id === selectedRowIdRef.current ? 'ring-1 ring-inset ring-amber-500/40' : '',
    []
  );

  const handleRowClicked = (ev: RowClickedEvent<Row>) => {
    if (ev.data?.id && ev.data.id !== selectedRowIdRef.current) {
      onSelectRow(ev.data.id);
    }
  };

  const handleCellDoubleClicked = (ev: CellDoubleClickedEvent<Row>) => {
    if (!ev.data?.id) return;
    const colId = ev.column?.getColId() ?? '';
    const colDef = ev.colDef;
    // Double-clicking any read-only column (ID, row number, avatar, summary, actions) opens Detail Inspector
    if (!colDef?.editable || colId === 'id' || colId === '__row_num__' || colId === '__actions__') {
      callbacksRef.current.onInspectRow(ev.data.id);
    }
  };

  const handleCellFocused = (ev: CellFocusedEvent<Row>) => {
    if (ev.rowIndex === null || ev.rowIndex === undefined) return;
    const node = ev.api.getDisplayedRowAtIndex(ev.rowIndex);
    if (node?.data?.id && node.data.id !== selectedRowIdRef.current) {
      onSelectRow(node.data.id);
    }
    const colId = typeof ev.column === 'string' ? ev.column : ev.column?.getColId() ?? '';
    const spec = columnsByKey.get(colId);
    setFocusedInfo({
      rowIndex: ev.rowIndex,
      colKey: colId,
      colLabel: spec?.label ?? colId,
    });
  };

  const handleCellKeyDown = (ev: CellKeyDownEvent<Row>) => {
    const ke = ev.event as KeyboardEvent | undefined;
    if (!ke) return;
    // Skip shortcuts if actively editing inside an input/textarea/select
    const targetTag = (ke.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;

    if ((ke.ctrlKey || ke.metaKey) && ke.shiftKey && ke.key.toLowerCase() === 'd') {
      ke.preventDefault();
      fillDownFocusedColumn();
      return;
    }
    if (ke.key === 'Delete' || ke.key === 'Backspace') {
      const colId = ev.column.getColId();
      const spec = columnsByKey.get(colId);
      if (spec && spec.setValue && spec.kind !== 'id' && ev.data) {
        ke.preventDefault();
        const emptyVal =
          spec.kind === 'number'
            ? 0
            : spec.kind === 'boolean'
              ? false
              : spec.kind === 'stringList'
                ? []
                : '';
        spec.setValue(ev.data, emptyVal);
      }
    }
  };

  // Excel / WPS TSV Copy handler on grid container
  const handleContainerCopy = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;
    const api = getLiveApi();
    if (!api) return;

    const displayedCols = api
      .getAllDisplayedColumns()
      .map((c) => c.getColId())
      .filter((id) => columnsByKey.has(id) && columnsByKey.get(id)?.kind !== 'avatar');

    const selectedNodes = api.getSelectedNodes();
    if (selectedNodes.length > 0) {
      const matrix = selectedNodes
        .map((n) => n.data)
        .filter((d): d is Row => Boolean(d))
        .map((row) => displayedCols.map((key) => columnsByKey.get(key)!.getValue(row)));
      const tsv = formatTsvClipboard(matrix);
      e.clipboardData.setData('text/plain', tsv);
      e.preventDefault();
      pushToast(tr('已复制 {matrixCount} 行数据（可直接粘贴至 Excel / WPS）', { matrixCount: matrix.length }), 'info');
      return;
    }

    const focused = api.getFocusedCell();
    if (!focused) return;
    const colKey = focused.column.getColId();
    const spec = columnsByKey.get(colKey);
    const node = api.getDisplayedRowAtIndex(focused.rowIndex);
    if (!spec || !node?.data) return;
    const val = spec.getValue(node.data);
    e.clipboardData.setData('text/plain', formatTsvClipboard([[val]]));
    e.preventDefault();
    pushToast(tr('已复制单元格「{label}」', { label: spec.label }), 'info');
  };

  // Excel / WPS TSV Multi-Cell Paste handler on grid container
  const handleContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return;
    const api = getLiveApi();
    if (!api) return;
    const focused = api.getFocusedCell();
    if (!focused) return;

    const rawText = e.clipboardData.getData('text/plain');
    const matrix = parseTsvClipboard(rawText);
    if (matrix.length === 0) return;

    const displayedColIds = api.getAllDisplayedColumns().map((c) => c.getColId());
    const startColIdx = displayedColIds.indexOf(focused.column.getColId());
    if (startColIdx < 0) return;

    const updates: SpreadsheetBatchUpdate[] = [];
    for (let rOff = 0; rOff < matrix.length; rOff++) {
      const node = api.getDisplayedRowAtIndex(focused.rowIndex + rOff);
      if (!node?.data) break;
      const rowValues = matrix[rOff];
      for (let cOff = 0; cOff < rowValues.length; cOff++) {
        const colKey = displayedColIds[startColIdx + cOff];
        if (!colKey) break;
        const spec = columnsByKey.get(colKey);
        if (!spec || !spec.setValue || spec.kind === 'id') continue;
        const coerced = coerceSpreadsheetValue(spec.kind, rowValues[cOff], {
          min: spec.min,
          max: spec.max,
          options: spec.options,
        });
        updates.push({ rowId: node.data.id, colKey, value: coerced });
      }
    }

    if (updates.length === 0) return;
    e.preventDefault();

    if (callbacksRef.current.onBatchUpdateCells) {
      callbacksRef.current.onBatchUpdateCells(updates);
    } else {
      for (const u of updates) {
        const spec = columnsByKey.get(u.colKey);
        const row = rows.find((r) => r.id === u.rowId);
        if (spec?.setValue && row) spec.setValue(row, u.value);
      }
    }
    pushToast(tr('已从剪贴板批量粘贴 {updatesCount} 个单元格（支持 Ctrl+Z 撤销）', { updatesCount: updates.length }), 'success');
  };

  return (
    <div
      ref={gridContainerRef}
      data-testid="spreadsheet-table-editor"
      onCopy={handleContainerCopy}
      onPaste={handleContainerPaste}
      className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-stone-950"
    >
      <div className="min-h-0 flex-1">
        <AgGridReact<Row>
          key={`${tableId}:${locale}`}
          theme={JYX3_DARK_GRID_THEME}
          rowData={rows}
          columnDefs={colDefs}
          defaultColDef={defaultColDef}
          getRowId={(p) => p.data.id}
          rowHeight={ROW_HEIGHT_MAP[rowDensity]}
          headerHeight={36}
          floatingFiltersHeight={32}
          rowSelection={rowSelection}
          selectionColumnDef={selectionColumnDef}
          quickFilterText={quickFilterText}
          singleClickEdit={singleClickEdit}
          stopEditingWhenCellsLoseFocus={true}
          enterNavigatesVertically={true}
          enterNavigatesVerticallyAfterEdit={true}
          undoRedoCellEditing={true}
          undoRedoCellEditingLimit={40}
          animateRows={false}
          localeText={agLocaleText}
          getRowClass={getRowClass}
          onGridReady={handleGridReady}
          onGridPreDestroyed={() => {
            gridApiRef.current = null;
          }}
          onModelUpdated={(ev) => setDisplayedCount(ev.api.getDisplayedRowCount())}
          onSelectionChanged={handleSelectionChanged}
          onRowClicked={handleRowClicked}
          onCellDoubleClicked={handleCellDoubleClicked}
          onCellFocused={handleCellFocused}
          onCellKeyDown={handleCellKeyDown}
        />
      </div>

      {/* Bottom Open-Source Grid Status Bar */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-stone-800/90 bg-[#12100e] px-3 py-1 text-[10px] text-stone-400 select-none">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
            AG Grid Community (MIT)
          </span>
          <span className="font-mono">
            {tr('显示')} <strong className="text-stone-200">{displayedCount}</strong> / {rows.length} {tr('行')}
          </span>
          {focusedInfo && (
            <span className="hidden text-stone-500 sm:inline">
              {tr('· 焦点：第')} {focusedInfo.rowIndex + 1} {tr('行 ·')}{' '}
              <span className="text-stone-300">{focusedInfo.colLabel}</span>
            </span>
          )}
        </div>
        <div className="hidden items-center gap-2 text-stone-500 lg:flex">
          <span>{tr('双击或直接键入编辑')}</span>
          <span>·</span>
          <span>{tr('Enter 纵向换行')}</span>
          <span>·</span>
          <span>{tr('Ctrl+C / Ctrl+V 互通 Excel')}</span>
          <span>·</span>
          <span>{tr('拖拽表头调宽/换序')}</span>
        </div>
      </footer>
    </div>
  );
}
