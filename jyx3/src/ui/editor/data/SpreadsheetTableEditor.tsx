import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import type { SpreadsheetCoerceKind } from '../../../core/editor/spreadsheetClipboard';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

export type SpreadsheetCellKind = SpreadsheetCoerceKind;
export type SpreadsheetRowDensity = 'compact' | 'standard' | 'comfortable';

export interface SpreadsheetBatchUpdate {
  rowId: string;
  colKey: string;
  value: unknown;
}

export interface SpreadsheetGridActions {
  autoSizeColumns: () => void;
  exportNativeCsv: (fileName: string) => void;
  fillDownSelected: () => void;
}

export interface SpreadsheetColumn<Row extends { id: string }> {
  key: string;
  label: string;
  schemaKey?: string;
  kind: SpreadsheetCellKind;
  widthClass?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
  sortable?: boolean;
  defaultHidden?: boolean;
  sticky?: boolean;
  getValue: (row: Row) => unknown;
  setValue?: (row: Row, nextVal: unknown) => void;
  renderCustom?: (row: Row) => React.ReactNode;
}

export interface SpreadsheetTableEditorProps<Row extends { id: string }> {
  tableId: string;
  rows: Row[];
  columns: SpreadsheetColumn<Row>[];
  hiddenColumnKeys: Set<string>;
  selectedRowId: string;
  checkedRowIds: Set<string>;
  quickFilterText?: string;
  showFloatingFilter?: boolean;
  singleClickEdit?: boolean;
  rowDensity?: SpreadsheetRowDensity;
  onSelectRow: (rowId: string) => void;
  onInspectRow: (rowId: string) => void;
  onCheckedRowsChange: (nextChecked: Set<string>) => void;
  onDuplicateRow: (rowId: string) => void;
  onDeleteRow: (rowId: string) => void;
  onBatchUpdateCells?: (updates: SpreadsheetBatchUpdate[]) => void;
  canDeleteRow?: (row: Row) => boolean;
  onRegisterGridActions?: (actions: SpreadsheetGridActions) => void;
}

const LazyAgGridSpreadsheet = React.lazy(() => import('./AgGridSpreadsheet')) as unknown as <
  Row extends { id: string },
>(
  props: SpreadsheetTableEditorProps<Row>
) => React.ReactElement | null;

/**
 * Lazy-loaded open-source AG Grid Community (MIT) editable spreadsheet component.
 * Code-split into its own Vite chunk so game play mode downloads zero grid bytes.
 */
export function SpreadsheetTableEditor<Row extends { id: string }>(
  props: SpreadsheetTableEditorProps<Row>
) {
  useLocale();
  return (
    <Suspense
      fallback={
        <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2 bg-stone-950 text-xs text-stone-400">
          <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
          <span>{t('正在加载 AG Grid 开源表格引擎…')}</span>
        </div>
      }
    >
      <LazyAgGridSpreadsheet {...props} />
    </Suspense>
  );
}
