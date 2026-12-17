import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Database,
  Flame,
  Plus,
  ScrollText,
  Shield,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILTIN_REF_TARGETS,
  CUSTOM_FIELD_TYPE_META,
  CUSTOM_TABLE_TEMPLATES,
  createDefaultValueForField,
  generateCustomTableUsageSnippet,
  isValidFieldKey,
  isValidTableId,
} from '../../../core/editor/customTables';
import type {
  CustomFieldDef,
  CustomFieldType,
  CustomTableDef,
} from '../../../core/schema/modSchema';
import { useGameStore } from '../../../store/gameStore';
import { useEscapeKey } from '../../common/useEscapeKey';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface EditableFieldDraft {
  uid: string;
  originalKey?: string;
  key: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  defaultValueRaw: string;
  optionsRaw: string;
  refTarget: string;
  description: string;
}

const ICON_OPTIONS = [
  { id: 'sparkles', label: '星芒', icon: Sparkles },
  { id: 'scroll', label: '卷轴', icon: ScrollText },
  { id: 'flame', label: '炉火', icon: Flame },
  { id: 'shield', label: '盾徽', icon: Shield },
  { id: 'database', label: '数据', icon: Database },
] as const;

let fieldUidSeq = 1;
function toFieldDraft(f: CustomFieldDef): EditableFieldDraft {
  const defaultRaw =
    f.defaultValue === undefined || f.defaultValue === null
      ? ''
      : Array.isArray(f.defaultValue)
        ? f.defaultValue.join(', ')
        : typeof f.defaultValue === 'object'
          ? JSON.stringify(f.defaultValue)
          : String(f.defaultValue);
  return {
    uid: `fld_${fieldUidSeq++}`,
    originalKey: f.key,
    key: f.key,
    label: f.label,
    type: f.type,
    required: Boolean(f.required),
    defaultValueRaw: defaultRaw,
    optionsRaw: (f.options ?? []).join(', '),
    refTarget: f.refTarget ?? 'items',
    description: f.description ?? '',
  };
}

function parseDraftDefault(draft: EditableFieldDraft): unknown {
  const raw = draft.defaultValueRaw.trim();
  if (!raw) return undefined;
  if (draft.type === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  if (draft.type === 'boolean') {
    return raw === 'true' || raw === '1' || raw === '是';
  }
  if (draft.type === 'stringList') {
    return raw
      .split(/[,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (draft.type === 'json') {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export const CustomSchemaDesignerModal: React.FC<{
  mode: 'create' | 'edit';
  initialTable?: CustomTableDef;
  existingTables: CustomTableDef[];
  onSave: (nextTable: CustomTableDef, fieldRenames: Array<{ from: string; to: string }>) => void;
  onClose: () => void;
}> = ({ mode, initialTable, existingTables, onSave, onClose }) => {
  useLocale();
  const pushToast = useGameStore((s) => s.pushToast);
  useEscapeKey(onClose);

  const seed = initialTable ?? CUSTOM_TABLE_TEMPLATES[0].table;
  const [tableId, setTableId] = useState(
    mode === 'edit' ? seed.id : makeUniqueTableId(seed.id, existingTables)
  );
  const [tableName, setTableName] = useState(seed.name);
  const [icon, setIcon] = useState(seed.icon ?? 'sparkles');
  const [description, setDescription] = useState(seed.description ?? '');
  const [fields, setFields] = useState<EditableFieldDraft[]>(() => seed.fields.map(toFieldDraft));
  const [seedRows, setSeedRows] = useState(mode === 'create' ? seed.rows : initialTable?.rows ?? []);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const availableRefTargets = useMemo(() => {
    const list = [...BUILTIN_REF_TARGETS];
    for (const t of existingTables) {
      if (t.id !== initialTable?.id) {
        list.push({ id: t.id, label: tr('[自定义] {name} ({id})', { name: t.name, id: t.id }) });
      }
    }
    return list;
  }, [existingTables, initialTable?.id]);

  const applyTemplate = (tplId: string) => {
    const tpl = CUSTOM_TABLE_TEMPLATES.find((t) => t.id === tplId);
    if (!tpl) return;
    setTableId(makeUniqueTableId(tpl.table.id, existingTables));
    setTableName(tpl.table.name);
    setIcon(tpl.table.icon ?? 'database');
    setDescription(tpl.table.description ?? '');
    setFields(tpl.table.fields.map(toFieldDraft));
    setSeedRows(structuredClone(tpl.table.rows));
    setErrorMsg(null);
  };

  const builtPreviewTable = useMemo<CustomTableDef>(() => {
    const compiledFields: CustomFieldDef[] = fields
      .filter((f) => f.key.trim() && f.label.trim())
      .map((f) => {
        const opts =
          f.type === 'enum'
            ? f.optionsRaw
                .split(/[,，;；]+/)
                .map((s) => s.trim())
                .filter(Boolean)
            : undefined;
        return {
          key: f.key.trim(),
          label: f.label.trim(),
          type: f.type,
          ...(f.required ? { required: true } : {}),
          ...(parseDraftDefault(f) !== undefined ? { defaultValue: parseDraftDefault(f) } : {}),
          ...(opts && opts.length > 0 ? { options: opts } : {}),
          ...(f.type === 'ref' && f.refTarget ? { refTarget: f.refTarget } : {}),
          ...(f.description.trim() ? { description: f.description.trim() } : {}),
        };
      });
    return {
      id: tableId.trim() || 'custom_table',
      name: tableName.trim() || tr('自定义表'),
      icon,
      description: description.trim() || undefined,
      fields: compiledFields,
      rows: seedRows,
    };
  }, [tableId, tableName, icon, description, fields, seedRows]);

  const tsSnippet = useMemo(
    () => generateCustomTableUsageSnippet(builtPreviewTable),
    [builtPreviewTable]
  );

  const addField = () => {
    const used = new Set(fields.map((f) => f.key));
    let n = fields.length + 1;
    let key = `field_${n}`;
    while (used.has(key)) {
      n += 1;
      key = `field_${n}`;
    }
    setFields((prev) => [
      ...prev,
      {
        uid: `fld_${fieldUidSeq++}`,
        key,
        label: tr('字段 {n}', { n }),
        type: 'string',
        required: false,
        defaultValueRaw: '',
        optionsRaw: '',
        refTarget: 'items',
        description: '',
      },
    ]);
  };

  const updateField = (uid: string, patch: Partial<EditableFieldDraft>) => {
    setFields((prev) => prev.map((f) => (f.uid === uid ? { ...f, ...patch } : f)));
  };

  const moveField = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleConfirm = () => {
    const cleanId = tableId.trim();
    const cleanName = tableName.trim();
    if (!isValidTableId(cleanId)) {
      setErrorMsg(tr('表 ID 必须以英文字母或下划线开头，且仅包含字母、数字、下划线或连字符。'));
      return;
    }
    if (!cleanName) {
      setErrorMsg(tr('请填写表名称。'));
      return;
    }
    const conflict = existingTables.some(
      (t) => t.id === cleanId && t.id !== initialTable?.id
    );
    if (conflict) {
      setErrorMsg(tr('表 ID "{cleanId}" 已存在，请更换一个唯一标识。', { cleanId }));
      return;
    }

    const seenKeys = new Set<string>();
    const compiledFields: CustomFieldDef[] = [];
    const renames: Array<{ from: string; to: string }> = [];

    for (const f of fields) {
      const key = f.key.trim();
      const label = f.label.trim();
      if (!isValidFieldKey(key)) {
        setErrorMsg(tr('字段键名 "{val}" 不合法（不能为保留主键 id，且需为合法 TS 标识符）。', { val: key || tr('(空)') }));
        return;
      }
      if (!label) {
        setErrorMsg(tr('字段 "{key}" 缺少列标题。', { key }));
        return;
      }
      if (seenKeys.has(key)) {
        setErrorMsg(tr('存在重复字段键名 "{key}"。', { key }));
        return;
      }
      seenKeys.add(key);
      if (f.originalKey && f.originalKey !== key) {
        renames.push({ from: f.originalKey, to: key });
      }
      const opts =
        f.type === 'enum'
          ? f.optionsRaw
              .split(/[,，;；]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      compiledFields.push({
        key,
        label,
        type: f.type,
        ...(f.required ? { required: true } : {}),
        ...(parseDraftDefault(f) !== undefined ? { defaultValue: parseDraftDefault(f) } : {}),
        ...(opts && opts.length > 0 ? { options: opts } : {}),
        ...(f.type === 'ref' && f.refTarget ? { refTarget: f.refTarget } : {}),
        ...(f.description.trim() ? { description: f.description.trim() } : {}),
      });
    }

    // Migrate existing rows cleanly on rename or new field addition
    const migratedRows = (mode === 'edit' ? initialTable?.rows ?? [] : seedRows).map((row) => {
      const nextRow: CustomTableDef['rows'][number] = { ...row };
      for (const rn of renames) {
        if (Object.prototype.hasOwnProperty.call(nextRow, rn.from)) {
          nextRow[rn.to] = nextRow[rn.from];
          delete nextRow[rn.from];
        }
      }
      for (const cf of compiledFields) {
        if (nextRow[cf.key] === undefined) {
          nextRow[cf.key] = createDefaultValueForField(cf);
        }
      }
      return nextRow;
    });

    onSave(
      {
        id: cleanId,
        name: cleanName,
        icon,
        description: description.trim() || undefined,
        fields: compiledFields,
        rows: migratedRows,
      },
      renames
    );
  };

  return (
    <div
      data-testid="custom-schema-designer-modal"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 text-xs text-stone-100 shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-stone-800 bg-stone-950/80 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/35 bg-amber-500/15 text-amber-300">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-amber-100">
                {mode === 'create' ? tr('新建自定义数据结构 (Custom Data Table)') : tr('编辑数据结构 · {name}', { name: initialTable?.name })}
              </h2>
              <p className="text-[11px] text-stone-400">
                {tr('自由定义字段类型、枚举与跨表外键引用，保存后可表格式编辑并在 TS 脚本中通过')}{' '}
                <code className="text-amber-300">sdk.data.table(id)</code> {tr('访问')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Starter Templates (Create mode only) */}
          {mode === 'create' && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-stone-300">{tr('快速选用结构模板')}</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {CUSTOM_TABLE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className="rounded-xl border border-stone-800 bg-stone-950/75 p-2.5 text-left transition hover:border-amber-500/50 hover:bg-stone-900"
                  >
                    <div className="text-[11px] font-bold text-amber-200">{tr(tpl.label)}</div>
                    <div className="mt-0.5 line-clamp-2 text-[10px] text-stone-400">
                      {tr(tpl.description)}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Table Basic Info */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-stone-800 bg-stone-950/60 p-3.5 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label className="mb-1 block text-[11px] text-stone-400">
                {tr('表唯一 ID')} <code className="text-stone-500">{tr('(代码访问键)')}</code>
              </label>
              <input
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                placeholder={tr('如 rogue_relics')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 font-mono text-xs text-amber-200 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="mb-1 block text-[11px] text-stone-400">{tr('表显示名称')}</label>
              <input
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder={tr('如 秘境秘宝图鉴')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="mb-1 block text-[11px] text-stone-400">{tr('图标')}</label>
              <div className="flex flex-wrap gap-1">
                {ICON_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = icon === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setIcon(opt.id)}
                      className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition ${
                        active
                          ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                          : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      <Icon className="h-3 w-3" /> {tr(opt.label)}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="sm:col-span-12">
              <label className="mb-1 block text-[11px] text-stone-400">{tr('用途说明（可选）')}</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tr('描述该数据结构的业务含义与脚本使用方式...')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Fields Schema Builder */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-stone-200">
                  {tr('字段结构定义（每行默认自带唯一主键')} <code className="text-amber-300">id: string</code>）
                </span>
                <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                  {fields.length} {tr('列')}
                </span>
              </div>
              <button
                type="button"
                onClick={addField}
                className="flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              >
                <Plus className="h-3.5 w-3.5" /> {tr('添加字段')}
              </button>
            </div>

            <div className="space-y-2">
              {fields.map((f, idx) => (
                <div
                  key={f.uid}
                  className="rounded-xl border border-stone-800 bg-stone-950/75 p-2.5"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-2">
                      <label className="mb-0.5 block text-[10px] text-stone-500">{tr('字段键名 (key)')}</label>
                      <input
                        value={f.key}
                        onChange={(e) => updateField(f.uid, { key: e.target.value })}
                        placeholder="cost"
                        className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 font-mono text-[11px] text-amber-200 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-0.5 block text-[10px] text-stone-500">{tr('列标题')}</label>
                      <input
                        value={f.label}
                        onChange={(e) => updateField(f.uid, { label: e.target.value })}
                        placeholder={tr('灵气消耗')}
                        className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="mb-0.5 block text-[10px] text-stone-500">{tr('数据类型')}</label>
                      <select
                        value={f.type}
                        onChange={(e) =>
                          updateField(f.uid, { type: e.target.value as CustomFieldType })
                        }
                        className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
                      >
                        {(Object.keys(CUSTOM_FIELD_TYPE_META) as CustomFieldType[]).map((t) => (
                          <option key={t} value={t}>
                            {tr(CUSTOM_FIELD_TYPE_META[t].label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      {f.type === 'enum' ? (
                        <>
                          <label className="mb-0.5 block text-[10px] text-stone-500">
                            {tr('枚举选项（逗号分隔）')}
                          </label>
                          <input
                            value={f.optionsRaw}
                            onChange={(e) => updateField(f.uid, { optionsRaw: e.target.value })}
                            placeholder={tr('普通, 稀有, 史诗, 传说')}
                            className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
                          />
                        </>
                      ) : f.type === 'ref' ? (
                        <>
                          <label className="mb-0.5 block text-[10px] text-stone-500">{tr('关联目标表')}</label>
                          <select
                            value={f.refTarget}
                            onChange={(e) => updateField(f.uid, { refTarget: e.target.value })}
                            className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
                          >
                            {availableRefTargets.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </>
                      ) : (
                        <>
                          <label className="mb-0.5 block text-[10px] text-stone-500">{tr('默认值')}</label>
                          <input
                            value={f.defaultValueRaw}
                            onChange={(e) => updateField(f.uid, { defaultValueRaw: e.target.value })}
                            placeholder={f.type === 'number' ? '0' : f.type === 'boolean' ? 'false' : tr('留空')}
                            className="w-full rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100"
                          />
                        </>
                      )}
                    </div>
                    <div className="flex items-end justify-between gap-1 sm:col-span-2">
                      <label className="flex cursor-pointer items-center gap-1 pb-1 text-[10px] text-stone-300">
                        <input
                          type="checkbox"
                          checked={f.required}
                          onChange={(e) => updateField(f.uid, { required: e.target.checked })}
                          className="accent-amber-500"
                        />
                        {tr('必填')}
                      </label>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveField(idx, -1)}
                          className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-white disabled:opacity-30"
                          title={tr('上移')}
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === fields.length - 1}
                          onClick={() => moveField(idx, 1)}
                          className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-white disabled:opacity-30"
                          title={tr('下移')}
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setFields((prev) => prev.filter((x) => x.uid !== f.uid))}
                          className="rounded p-1 text-stone-500 hover:bg-rose-950/60 hover:text-rose-300"
                          title={tr('删除字段')}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Live TS SDK Usage Preview */}
          <div className="rounded-xl border border-sky-800/40 bg-sky-950/15 p-3">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-200">
                <Code2 className="h-3.5 w-3.5" /> {tr('TypeScript 代码访问预览（实时生成）')}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(tsSnippet).then(() => {
                    setCopiedCode(true);
                    pushToast(tr('已复制 TypeScript 访问代码'), 'success');
                    window.setTimeout(() => setCopiedCode(false), 1500);
                  });
                }}
                className="flex items-center gap-1 rounded border border-sky-700/60 bg-sky-950/60 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/60"
              >
                {copiedCode ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {tr('复制代码')}
              </button>
            </div>
            <pre className="max-h-40 overflow-auto rounded-lg border border-stone-800/90 bg-stone-950/90 p-2.5 font-mono text-[11px] leading-relaxed text-stone-200">
              {tsSnippet}
            </pre>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-700/70 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="flex items-center justify-end gap-2 border-t border-stone-800 bg-stone-950/80 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-300 hover:bg-stone-800"
          >
            {tr('取消')}
          </button>
          <button
            type="button"
            data-testid="custom-schema-save-btn"
            onClick={handleConfirm}
            className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400"
          >
            {mode === 'create' ? tr('创建自定义表') : tr('保存结构变更')}
          </button>
        </footer>
      </div>
    </div>
  );
};

function makeUniqueTableId(base: string, existing: CustomTableDef[]): string {
  const used = new Set(existing.map((t) => t.id));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}_${i}`)) i += 1;
  return `${base}_${i}`;
}
