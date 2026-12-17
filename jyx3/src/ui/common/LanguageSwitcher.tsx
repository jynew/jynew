import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { LOCALE_META, SUPPORTED_LOCALES, type LocalePreference } from '../../core/i18n';
import { useEscapeKey } from './useEscapeKey';
import { useI18n } from './useI18n';

export interface LanguageSwitcherProps {
  /** `'ink'` matches rice-paper Store/Game headers; `'studio'` matches dark Studio toolbars. */
  variant?: 'ink' | 'studio';
  /** Compact button showing short label (e.g. EN / 简中 / 日本語). */
  compact?: boolean;
  className?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'studio',
  compact = false,
  className = '',
}) => {
  const { locale, preference, detectedSystemLocale, setPreference, t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEscapeKey(() => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const activeMeta = LOCALE_META[locale];
  const systemMeta = LOCALE_META[detectedSystemLocale];

  const handleSelect = (pref: LocalePreference) => {
    setPreference(pref);
    setOpen(false);
  };

  if (variant === 'ink') {
    return (
      <div ref={rootRef} className={`ink-lang-switcher ${className}`.trim()}>
        <button
          type="button"
          className="ink-btn ink-lang-trigger"
          aria-haspopup="menu"
          aria-expanded={open}
          title={t('切换语言')}
          onClick={() => setOpen((v) => !v)}
        >
          <Globe aria-hidden="true" />
          <span>{compact ? activeMeta.shortLabel : activeMeta.nativeName}</span>
          <ChevronDown aria-hidden="true" className="ink-lang-caret" />
        </button>
        {open && (
          <div className="ink-lang-menu" role="menu" aria-label={t('选择语言')}>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={preference === 'auto'}
              className={preference === 'auto' ? 'active' : undefined}
              onClick={() => handleSelect('auto')}
            >
              <span className="ink-lang-option-main">
                <span>{t('跟随系统')}</span>
                <small>{systemMeta.nativeName}</small>
              </span>
              {preference === 'auto' && <Check aria-hidden="true" />}
            </button>
            <div className="ink-lang-sep" role="separator" />
            {SUPPORTED_LOCALES.map((locId) => {
              const meta = LOCALE_META[locId];
              const selected = preference === locId;
              return (
                <button
                  key={locId}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={selected ? 'active' : undefined}
                  onClick={() => handleSelect(locId)}
                >
                  <span className="ink-lang-option-main">
                    <span>{meta.nativeName}</span>
                  </span>
                  {selected && <Check aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} className={`relative ${className}`.trim()}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('切换语言')}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 rounded border border-stone-700/80 bg-stone-900/80 px-2 py-1 text-[11px] font-medium text-stone-300 transition hover:border-amber-500/40 hover:bg-stone-800 hover:text-amber-200"
      >
        <Globe className="h-3.5 w-3.5 text-amber-400/90" />
        <span>{compact ? activeMeta.shortLabel : activeMeta.nativeName}</span>
        <ChevronDown className="h-3 w-3 opacity-70" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t('选择语言')}
          className="absolute right-0 top-full z-[130] mt-1 min-w-[188px] rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-xs text-stone-200 shadow-2xl backdrop-blur-md"
        >
          <button
            type="button"
            role="menuitemradio"
            aria-checked={preference === 'auto'}
            onClick={() => handleSelect('auto')}
            className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition hover:bg-stone-800 ${
              preference === 'auto' ? 'text-amber-300' : 'text-stone-200'
            }`}
          >
            <span className="flex flex-col">
              <span className="font-medium">{t('跟随系统')}</span>
              <span className="text-[10px] text-stone-400">{systemMeta.nativeName}</span>
            </span>
            {preference === 'auto' && <Check className="h-3.5 w-3.5 text-amber-400" />}
          </button>
          <div className="my-1 border-t border-stone-800" role="separator" />
          {SUPPORTED_LOCALES.map((locId) => {
            const meta = LOCALE_META[locId];
            const selected = preference === locId;
            return (
              <button
                key={locId}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => handleSelect(locId)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left transition hover:bg-stone-800 ${
                  selected ? 'font-medium text-amber-300' : 'text-stone-200'
                }`}
              >
                <span>{meta.nativeName}</span>
                {selected && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
