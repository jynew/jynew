import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, Download, X } from 'lucide-react';
import { t } from '../../core/i18n';
import { saveExportedBlob } from '../../platform/storage';
import { MiniMarkdown } from './MiniMarkdown';
import { useEscapeKey } from './useEscapeKey';
import { useLocale } from './useI18n';

/** File name of the handbook copy placed next to the game in release packages. */
export const HANDBOOK_FILE_NAME = 'MOD开发者手册.md';

let handbookCache: string | null = null;

async function loadHandbook(): Promise<string> {
  if (handbookCache) return handbookCache;
  const mod = await import('../../../handbook/mod-developer-handbook.zh-CN.md?raw');
  handbookCache = mod.default;
  return handbookCache;
}

/**
 * In-app reader for the bundled MOD developer handbook (`jyx3/handbook/`). `anchor` opens it at a
 * heading id, e.g. the sharing chapter from the export dialog.
 */
export const HandbookModal: React.FC<{ onClose: () => void; anchor?: string }> = ({
  onClose,
  anchor,
}) => {
  useLocale();
  useEscapeKey(onClose);
  const [source, setSource] = useState<string | null>(handbookCache);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadHandbook()
      .then((text) => alive && setSource(text))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const jumpTo = (id: string) => {
    const root = scrollRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(`[id="${CSS.escape(decodeURIComponent(id))}"]`);
    if (target) root.scrollTo({ top: target.offsetTop - 12, behavior: 'smooth' });
  };

  useEffect(() => {
    if (source && anchor) {
      const timer = window.setTimeout(() => jumpTo(anchor), 30);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [source, anchor]);

  const handleLink = (href: string) => {
    if (href.startsWith('#')) {
      jumpTo(href.slice(1));
    } else if (/^https?:/i.test(href)) {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('MOD 开发者手册')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-stone-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-100">
            <BookOpen className="h-4 w-4 text-amber-400" /> {t('MOD 开发者手册')}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!source}
              onClick={() => {
                if (!source) return;
                void saveExportedBlob(
                  HANDBOOK_FILE_NAME,
                  new Blob([source], { type: 'text/markdown;charset=utf-8' })
                ).catch((err) => {
                  setError((err as Error).message || String(err));
                });
              }}
              className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1 text-[11px] text-stone-300 hover:border-stone-500 hover:text-white disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> {t('下载手册')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('关闭')}
              className="rounded-lg p-1 text-stone-400 hover:bg-stone-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div ref={scrollRef} className="relative flex-1 overflow-y-auto px-5 py-4 text-[13px] sm:px-8">
          {error ? (
            <div className="text-rose-300">{t('手册加载失败：{message}', { message: error })}</div>
          ) : source ? (
            <MiniMarkdown source={source} onLink={handleLink} />
          ) : (
            <div className="text-stone-400">{t('正在加载手册…')}</div>
          )}
        </div>
      </div>
    </div>
  );
};
