import React, { useEffect, useState } from 'react';
import { Check, Code2, Copy, Database, Trash2, X } from 'lucide-react';
import { CUSTOM_FIELD_TYPE_META } from '../../../core/editor/customTables';
import type { CustomTableDef, CustomTableRow } from '../../../core/schema/modSchema';
import { useGameStore } from '../../../store/gameStore';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface CustomTableDetailInspectorProps {
  table: CustomTableDef;
  row: CustomTableRow | undefined;
  refOptionsByTarget: Record<string, Array<{ value: string; label: string }>>;
  onUpdateRowId: (oldId: string, nextId: string) => void;
  onUpdateField: (rowId: string, fieldKey: string, nextValue: unknown) => void;
  onDeleteRow: (rowId: string) => void;
  onClose?: () => void;
}

export const CustomTableDetailInspector: React.FC<CustomTableDetailInspectorProps> = ({
  table,
  row,
  refOptionsByTarget,
  onUpdateRowId,
  onUpdateField,
  onDeleteRow,
  onClose,
}) => {
  useLocale();
  const pushToast = useGameStore((s) => s.pushToast);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  if (!row) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-stone-500">
        <Database className="mb-2 h-7 w-7 opacity-40" />
        <div>{t('点击左侧表格任意行以查看或精修详情')}</div>
      </div>
    );
  }

  const lookupCode = `const row = sdk.data.table(${JSON.stringify(table.id)}).get(${JSON.stringify(row.id)});`;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-stone-900/80 text-xs">
      <header className="flex items-center justify-between gap-2 border-b border-stone-800 bg-stone-950/75 px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate font-bold text-amber-200">
            {String(row.name ?? row.title ?? row.id)}
          </div>
          <div className="truncate font-mono text-[10px] text-stone-500">
            {table.id} / {row.id}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onDeleteRow(row.id)}
            title={t('删除此行')}
            className="rounded p-1.5 text-stone-500 hover:bg-rose-950/60 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title={t('收起详情抽屉')}
              className="rounded p-1.5 text-stone-400 hover:bg-stone-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
        {/* Primary Key ID */}
        <div>
          <label className="mb-1 flex items-center justify-between text-[11px] text-stone-300">
            <span>{t('行唯一 ID（主键）')}</span>
            <code className="font-mono text-[10px] text-amber-300/80">id: string</code>
          </label>
          <input
            value={row.id}
            onChange={(e) => onUpdateRowId(row.id, e.target.value)}
            className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
          />
        </div>

        {/* Dynamic Schema Fields */}
        {table.fields.map((field) => {
          const val = row[field.key];
          const isLongText =
            field.type === 'string' &&
            (field.key.toLowerCase().includes('desc') ||
              field.key.toLowerCase().includes('summary') ||
              field.key.toLowerCase().includes('note') ||
              String(val ?? '').length > 48);

          return (
            <div key={field.key}>
              <label className="mb-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-stone-300">
                  {field.label}
                  {field.required && <span className="ml-0.5 text-rose-400">*</span>}
                </span>
                <code className="font-mono text-[10px] text-stone-500">
                  {field.key}: {t(CUSTOM_FIELD_TYPE_META[field.type].short)}
                </code>
              </label>

              {field.type === 'number' ? (
                <input
                  type="number"
                  step="any"
                  value={typeof val === 'number' && Number.isFinite(val) ? val : ''}
                  placeholder={val === null ? 'null' : undefined}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === '' && !field.required) {
                      onUpdateField(row.id, field.key, null);
                      return;
                    }
                    const n = Number(raw);
                    onUpdateField(row.id, field.key, Number.isFinite(n) ? n : field.required ? 0 : null);
                  }}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              ) : field.type === 'boolean' ? (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-stone-800 bg-stone-950/70 px-3 py-2 text-xs text-stone-200">
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => onUpdateField(row.id, field.key, e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                  <span>{Boolean(val) ? t('已开启 (true)') : t('未开启 (false)')}</span>
                </label>
              ) : field.type === 'enum' ? (
                <select
                  value={String(val ?? '')}
                  onChange={(e) => onUpdateField(row.id, field.key, e.target.value)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  {(field.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  {val !== undefined &&
                    val !== '' &&
                    !(field.options ?? []).includes(String(val)) && (
                      <option value={String(val)}>{String(val)}</option>
                    )}
                </select>
              ) : field.type === 'ref' ? (
                <select
                  value={String(val ?? '')}
                  onChange={(e) => onUpdateField(row.id, field.key, e.target.value)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="">{t('（无关联）')}</option>
                  {(refOptionsByTarget[field.refTarget ?? ''] ?? []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : field.type === 'stringList' ? (
                <StringListEditor
                  values={Array.isArray(val) ? val.map(String) : []}
                  onChange={(next) => onUpdateField(row.id, field.key, next)}
                />
              ) : field.type === 'json' ? (
                <JsonTextareaEditor
                  value={val}
                  onCommit={(next) => onUpdateField(row.id, field.key, next)}
                />
              ) : isLongText ? (
                <textarea
                  rows={3}
                  value={String(val ?? '')}
                  onChange={(e) => onUpdateField(row.id, field.key, e.target.value)}
                  className="w-full resize-y rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs leading-relaxed text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              ) : (
                <input
                  value={String(val ?? '')}
                  onChange={(e) => onUpdateField(row.id, field.key, e.target.value)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                />
              )}
              {field.description && (
                <p className="mt-0.5 text-[10px] text-stone-500">{field.description}</p>
              )}
            </div>
          );
        })}

        {/* Code Lookup Helper */}
        <div className="rounded-xl border border-sky-800/40 bg-sky-950/15 p-3">
          <div className="mb-1.5 flex items-center justify-between text-[10px] text-sky-200">
            <span className="flex items-center gap-1 font-semibold">
              <Code2 className="h-3 w-3" /> {t('脚本访问此行')}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(lookupCode).then(() => {
                  setCopiedSnippet(true);
                  pushToast(t('已复制单行查询代码'), 'success');
                  window.setTimeout(() => setCopiedSnippet(false), 1500);
                });
              }}
              className="flex items-center gap-1 rounded border border-sky-700/60 bg-sky-950/70 px-1.5 py-0.5 text-[10px] hover:bg-sky-900/60"
            >
              {copiedSnippet ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : <Copy className="h-2.5 w-2.5" />}
              {t('复制')}
            </button>
          </div>
          <code className="block break-all rounded bg-stone-950/90 px-2 py-1.5 font-mono text-[10px] text-stone-200">
            {lookupCode}
          </code>
        </div>
      </div>
    </div>
  );
};

const StringListEditor: React.FC<{
  values: string[];
  onChange: (next: string[]) => void;
}> = ({ values, onChange }) => {
  useLocale();
  const [draft, setDraft] = useState('');

  const add = () => {
    const parts = draft
      .split(/[,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    onChange([...values, ...parts]);
    setDraft('');
  };

  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 focus-within:border-amber-500">
      {values.map((tag, i) => (
        <span
          key={`${tag}_${i}`}
          className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-200"
        >
          {tag}
          <button
            type="button"
            onClick={() => onChange(values.filter((_, idx) => idx !== i))}
            className="text-sky-300/70 hover:text-white"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        placeholder={t('回车添加标签...')}
        className="min-w-[90px] flex-1 bg-transparent text-[11px] text-stone-100 placeholder:text-stone-600 focus:outline-none"
      />
    </div>
  );
};

const JsonTextareaEditor: React.FC<{
  value: unknown;
  onCommit: (next: unknown) => void;
}> = ({ value, onCommit }) => {
  useLocale();
  const formatted = React.useMemo(() => {
    if (value === undefined || value === null) return '';
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  }, [value]);
  const [draft, setDraft] = useState(formatted);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setDraft(formatted);
    setErr(null);
  }, [formatted]);

  return (
    <div className="space-y-1">
      <textarea
        rows={4}
        value={draft}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          if (!v.trim()) {
            setErr(null);
            onCommit(null);
            return;
          }
          try {
            onCommit(JSON.parse(v));
            setErr(null);
          } catch (ex) {
            setErr((ex as Error).message);
          }
        }}
        className={`w-full resize-y rounded-lg border bg-stone-950 p-2 font-mono text-[11px] focus:outline-none ${
          err ? 'border-rose-500 text-rose-200' : 'border-stone-700 text-emerald-200 focus:border-amber-500'
        }`}
      />
      {err && <div className="text-[10px] text-rose-400">{t('JSON 语法错误:')} {err}</div>}
    </div>
  );
};
