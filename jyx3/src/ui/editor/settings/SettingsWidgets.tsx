import React, { useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { mergeModTags } from '../../../core/editor/projectSettingsSearch';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

export const SettingsCard: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}> = ({
  title,
  subtitle,
  icon,
  badge,
  action,
  children,
  className = '',
  bodyClassName = 'p-4 sm:p-5',
}) => { useLocale(); return (
  <section
    className={`overflow-hidden rounded-xl border border-stone-800/90 bg-stone-900/75 shadow-sm backdrop-blur-xs ${className}`}
  >
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800/80 bg-stone-950/45 px-4 py-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-2.5">
        {icon && (
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/25 bg-amber-500/10 text-amber-300">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13px] font-bold tracking-wide text-stone-100">{title}</h3>
            {badge}
          </div>
          {subtitle && <p className="mt-0.5 text-[11px] text-stone-400">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </header>
    <div className={bodyClassName}>{children}</div>
  </section>
); };

export const FieldLabel: React.FC<{
  label: string;
  schemaKey?: string;
  hint?: string;
  right?: React.ReactNode;
}> = ({ label, schemaKey, hint, right }) => { useLocale(); return (
  <div className="mb-1 flex flex-wrap items-center justify-between gap-1.5">
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium text-stone-300">{label}</span>
      {schemaKey && (
        <code className="rounded bg-stone-950/90 px-1.5 py-0.5 font-mono text-[10px] text-stone-500">
          {schemaKey}
        </code>
      )}
    </div>
    {right}
    {hint && !right && <span className="text-[10px] text-stone-500">{hint}</span>}
  </div>
); };

export const SettingsToggleRow: React.FC<{
  label: string;
  schemaKey?: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accent?: 'amber' | 'emerald';
}> = ({ label, schemaKey, description, checked, onChange, accent = 'amber' }) => {
  useLocale();
  const activeBg = accent === 'emerald' ? 'bg-emerald-500' : 'bg-amber-500';
  return (
    <div
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onChange(!checked);
        }
      }}
      className={`flex cursor-pointer items-center justify-between gap-4 rounded-xl border px-3.5 py-3 transition ${
        checked
          ? accent === 'emerald'
            ? 'border-emerald-500/40 bg-emerald-950/20'
            : 'border-amber-500/40 bg-amber-950/20'
          : 'border-stone-800 bg-stone-950/60 hover:border-stone-700'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-stone-100">{label}</span>
          {schemaKey && (
            <code className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] text-stone-500">
              {schemaKey}
            </code>
          )}
        </div>
        <p className="mt-0.5 text-[11px] leading-relaxed text-stone-400">{description}</p>
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? activeBg : 'bg-stone-700'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </span>
    </div>
  );
};

export const RECOMMENDED_MOD_TAGS = [
  'wuxia',
  'rpg',
  'roguelike',
  'auto-battle',
  '武侠',
  '开放世界',
  '经典复刻',
  '原创剧情',
  '肉鸽',
  '硬核',
] as const;

export const ChipTagInput: React.FC<{
  tags: string[];
  onChange: (next: string[]) => void;
}> = ({ tags, onChange }) => {
  useLocale();
  const [draft, setDraft] = useState('');

  const commitDraft = () => {
    if (!draft.trim()) return;
    onChange(mergeModTags(tags, draft));
    setDraft('');
  };

  const removeTag = (target: string) => {
    onChange(tags.filter((t) => t !== target));
  };

  const togglePreset = (preset: string) => {
    const exists = tags.some((t) => t.toLowerCase() === preset.toLowerCase());
    if (exists) {
      onChange(tags.filter((t) => t.toLowerCase() !== preset.toLowerCase()));
    } else {
      onChange([...tags, preset]);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-stone-700/90 bg-stone-950/90 px-2.5 py-2 focus-within:border-amber-500">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200"
          >
            {tag}
            <button
              type="button"
              onClick={() => removeTag(tag)}
              aria-label={tr('移除标签 {tag}', { tag })}
              className="rounded-sm text-amber-300/70 transition hover:bg-amber-500/20 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
              e.preventDefault();
              commitDraft();
            } else if (e.key === 'Backspace' && !draft && tags.length > 0) {
              onChange(tags.slice(0, -1));
            }
          }}
          onBlur={commitDraft}
          placeholder={tags.length === 0 ? tr('输入标签按回车添加（如 武侠、肉鸽）...') : tr('添加标签...')}
          className="min-w-[140px] flex-1 bg-transparent py-0.5 text-xs text-stone-100 placeholder:text-stone-600 focus:outline-none"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-[10px] text-stone-500">{tr('常用推荐:')}</span>
        {RECOMMENDED_MOD_TAGS.map((preset) => {
          const active = tags.some((t) => t.toLowerCase() === preset.toLowerCase());
          return (
            <button
              key={preset}
              type="button"
              onClick={() => togglePreset(preset)}
              className={`rounded-md border px-1.5 py-0.5 text-[10px] transition ${
                active
                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                  : 'border-stone-800 bg-stone-950/70 text-stone-400 hover:border-stone-700 hover:text-stone-200'
              }`}
            >
              {active ? '✓ ' : '+ '}
              {tr(preset)}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const QuantityStepper: React.FC<{
  value: number;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
}> = ({ value, min = 1, max = 9999, onChange }) => { useLocale(); return (
  <div className="inline-flex items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950">
    <button
      type="button"
      onClick={() => onChange(Math.max(min, value - 1))}
      className="flex h-7 w-7 items-center justify-center text-stone-400 transition hover:bg-stone-800 hover:text-white"
      aria-label={tr('减少数量')}
    >
      <Minus className="h-3 w-3" />
    </button>
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        onChange(Math.max(min, Math.min(max, Number.isFinite(parsed) ? Math.round(parsed) : min)));
      }}
      className="h-7 w-12 bg-transparent text-center font-mono text-xs text-stone-100 focus:outline-none"
    />
    <button
      type="button"
      onClick={() => onChange(Math.min(max, value + 1))}
      className="flex h-7 w-7 items-center justify-center text-stone-400 transition hover:bg-stone-800 hover:text-white"
      aria-label={tr('增加数量')}
    >
      <Plus className="h-3 w-3" />
    </button>
  </div>
); };
