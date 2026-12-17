import React from 'react';
import { ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

/**
 * Security consent modal displayed before executing TypeScript MOD scripts
 * from untrusted external/remote sources (builtin official MODs and user's own
 * local workspaces are trusted automatically).
 */
export const ModScriptTrustModal: React.FC = () => {
  useLocale();
  const { pendingScriptTrust, resolveScriptTrust } = useGameStore();
  useEscapeKey(() => resolveScriptTrust(false), Boolean(pendingScriptTrust));
  if (!pendingScriptTrust) return null;

  return (
    <div
      data-game-scope="trust" data-layer="140" className="ink-trust fixed inset-0 z-[95] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('外部 MOD 脚本运行信任确认')}
    >
      <div className="w-full max-w-lg rounded-2xl border border-amber-500/45 bg-stone-950/95 p-5 text-stone-100 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#FFDB00]">{t('外部 MOD 脚本安全确认')}</h2>
              <p className="text-xs text-stone-400">
                {pendingScriptTrust.modName}（{pendingScriptTrust.modId}）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => resolveScriptTrust(false)}
            className="rounded-lg border border-stone-700 p-1.5 text-stone-400 hover:border-stone-500 hover:text-stone-100"
            title={t('取消')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div data-scroll="" className="mt-4 space-y-2.5 rounded-xl border border-stone-800 bg-stone-900/75 p-3.5 text-xs leading-relaxed text-stone-300">
          <p>
            {t('该外部 MOD 包含')}{' '}
            <span className="font-semibold text-amber-300">
              {pendingScriptTrust.scriptCount} {t('个 TypeScript 脚本')}
            </span>
            {t('（指纹')} <code className="rounded bg-stone-950 px-1.5 py-0.5 text-[11px] text-sky-300">{pendingScriptTrust.scriptHash}</code>）。
          </p>
          <p>
            {t('《群侠传，启动！》使用本地 TypeScript 运行时执行 MOD 规则与自定义界面脚本，仅遮蔽常见宿主全局对象。请仅在确认来源可靠时允许执行；若脚本内容后续发生变化，系统会再次提示确认。')}
          </p>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            data-command="back" data-default onClick={() => resolveScriptTrust(false)}
            className="rounded-lg border border-stone-700 bg-stone-900 px-3.5 py-2 text-xs font-medium text-stone-300 hover:border-stone-500 hover:text-stone-100"
          >
            {t('暂不启用脚本')}
          </button>
          <button
            type="button"
            onClick={() => resolveScriptTrust(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/70 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-[#FFDB00] hover:bg-amber-500/35"
          >
            <ShieldCheck className="h-4 w-4" />
            {t('信任此来源并启用脚本')}
          </button>
        </div>
      </div>
    </div>
  );
};
