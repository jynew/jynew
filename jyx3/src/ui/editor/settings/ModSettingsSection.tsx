import React from 'react';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import { useEditorStore } from '../../../store/editorStore';
import type { ModSettingEntry, ModSettingOption, ModSettingValue } from '../../../core/schema/modSchema';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';
import { FieldLabel, SettingsCard } from './SettingsWidgets';

function parseSettingValue(raw: string): ModSettingValue {
  const value = raw.trim();
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value !== '' && Number.isFinite(Number(value))) return Number(value);
  return raw;
}

function newSetting(index: number): ModSettingEntry {
  return {
    id: `setting_${index + 1}`,
    label: t('新的设置项'),
    type: 'toggle',
    default: false,
  };
}

function newOption(index: number): ModSettingOption {
  return { value: `option_${index + 1}`, label: t('选项 {index}', { index: index + 1 }) };
}

export const ModSettingsSection: React.FC = () => {
  useLocale();
  const { mod, mutateMod } = useEditorStore();
  const entries = mod.settings ?? [];

  const updateEntry = (index: number, patch: Partial<ModSettingEntry>) => {
    mutateMod((draft) => {
      const next = [...(draft.settings ?? [])];
      next[index] = { ...next[index], ...patch } as ModSettingEntry;
      draft.settings = next;
    });
  };

  const updateOptions = (index: number, options: ModSettingOption[]) => {
    updateEntry(index, { options });
  };

  const addEntry = () => {
    mutateMod((draft) => {
      const next = [...(draft.settings ?? [])];
      let candidate = newSetting(next.length);
      let suffix = next.length + 1;
      while (next.some((entry) => entry.id === candidate.id)) {
        suffix += 1;
        candidate = { ...candidate, id: `setting_${suffix}` };
      }
      next.push(candidate);
      draft.settings = next;
    });
  };

  const removeEntry = (index: number) => {
    mutateMod((draft) => {
      const next = (draft.settings ?? []).filter((_, i) => i !== index);
      if (next.length > 0) draft.settings = next;
      else delete draft.settings;
    });
  };

  const changeType = (index: number, type: ModSettingEntry['type']) => {
    const entry = entries[index];
    if (type === 'toggle') {
      updateEntry(index, { type, options: undefined, default: typeof entry.default === 'boolean' ? entry.default : false });
      return;
    }
    const options = entry.options?.length ? entry.options : [newOption(0), newOption(1)];
    const defaultValue = options.some((option) => option.value === entry.default)
      ? entry.default
      : options[0].value;
    updateEntry(index, { type, options, default: defaultValue });
  };

  return (
    <SettingsCard
      title={t('MOD 游戏设置项')}
      subtitle={t('通过表单定义设置页中的开关和选项，脚本可用 sdk.game.getSetting 读取')}
      icon={<Settings2 className="h-4 w-4" />}
      action={
        <button
          type="button"
          onClick={addEntry}
          className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20"
        >
          <Plus className="h-3 w-3" /> {t('新增设置项')}
        </button>
      }
    >
      <div className="space-y-3">
        {entries.length === 0 && (
          <div className="rounded-lg border border-dashed border-stone-700 bg-stone-950/60 px-3 py-5 text-center text-[11px] text-stone-500">
            {t('暂无 MOD 设置项，点击右上角新增。')}
          </div>
        )}
        {entries.map((entry, index) => (
          <div key={`${entry.id}-${index}`} className="rounded-xl border border-stone-800 bg-stone-950/55 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-amber-200">
                {t('设置项')} #{index + 1}
              </span>
              <button
                type="button"
                onClick={() => removeEntry(index)}
                className="flex items-center gap-1 rounded border border-rose-500/30 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3 w-3" /> {t('删除设置项')}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div>
                <FieldLabel label={t('设置项 ID')} schemaKey="settings[].id" />
                <input
                  value={entry.id}
                  onChange={(e) => updateEntry(index, { id: e.target.value })}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 font-mono text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  placeholder="save_slots"
                />
              </div>
              <div>
                <FieldLabel label={t('显示名称')} schemaKey="settings[].label" />
                <input
                  value={entry.label}
                  onChange={(e) => updateEntry(index, { label: e.target.value })}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  placeholder={t('例如：存档数量')}
                />
              </div>
              <div>
                <FieldLabel label={t('设置类型')} schemaKey="settings[].type" />
                <select
                  value={entry.type}
                  onChange={(e) => changeType(index, e.target.value as ModSettingEntry['type'])}
                  className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                >
                  <option value="toggle">{t('开关')}</option>
                  <option value="select">{t('选项列表')}</option>
                </select>
              </div>
            </div>

            <div className="mt-3">
              <FieldLabel label={t('设置提示')} schemaKey="settings[].hint" />
              <input
                value={entry.hint ?? ''}
                onChange={(e) => updateEntry(index, { hint: e.target.value || undefined })}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                placeholder={t('可选的说明文字')}
              />
            </div>

            {entry.type === 'toggle' ? (
              <div className="mt-3">
                <FieldLabel label={t('默认值')} schemaKey="settings[].default" />
                <div className="flex gap-1.5">
                  {[true, false].map((value) => (
                    <button
                      key={String(value)}
                      type="button"
                      aria-pressed={entry.default === value}
                      onClick={() => updateEntry(index, { default: value })}
                      className={`rounded-lg border px-3 py-1 text-[11px] ${
                        entry.default === value
                          ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                          : 'border-stone-700 bg-stone-900 text-stone-400'
                      }`}
                    >
                      {value ? t('开启') : t('关闭')}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <FieldLabel
                  label={t('选项列表')}
                  schemaKey="settings[].options"
                  right={
                    <button
                      type="button"
                      onClick={() => updateOptions(index, [...(entry.options ?? []), newOption(entry.options?.length ?? 0)])}
                      className="text-[10px] text-amber-300 hover:underline"
                    >
                      + {t('添加选项')}
                    </button>
                  }
                />
                {(entry.options ?? []).map((option, optionIndex) => (
                  <div key={`${optionIndex}-${String(option.value)}`} className="flex flex-wrap items-center gap-1.5">
                    <input
                      value={String(option.value)}
                      onChange={(e) => {
                        const next = [...(entry.options ?? [])];
                        next[optionIndex] = { ...option, value: parseSettingValue(e.target.value) };
                        updateOptions(index, next);
                      }}
                      className="min-w-[100px] flex-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1.5 font-mono text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                      placeholder={t('值')}
                    />
                    <input
                      value={option.label}
                      onChange={(e) => {
                        const next = [...(entry.options ?? [])];
                        next[optionIndex] = { ...option, label: e.target.value };
                        updateOptions(index, next);
                      }}
                      className="min-w-[140px] flex-[2] rounded-lg border border-stone-700 bg-stone-900 px-2 py-1.5 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                      placeholder={t('显示文本')}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = (entry.options ?? []).filter((_, i) => i !== optionIndex);
                        updateOptions(index, next.length > 0 ? next : [newOption(0)]);
                      }}
                      className="rounded p-1.5 text-stone-500 hover:bg-rose-500/10 hover:text-rose-300"
                      aria-label={t('删除选项')}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <div>
                  <FieldLabel label={t('默认值')} />
                  <select
                    value={String(entry.default ?? entry.options?.[0]?.value ?? '')}
                    onChange={(e) => updateEntry(index, { default: parseSettingValue(e.target.value) })}
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  >
                    {(entry.options ?? []).map((option) => (
                      <option key={String(option.value)} value={String(option.value)}>
                        {option.label} ({String(option.value)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </SettingsCard>
  );
};
