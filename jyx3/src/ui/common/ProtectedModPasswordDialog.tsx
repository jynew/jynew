import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { t } from '../../core/i18n';
import { useEscapeKey } from './useEscapeKey';

/**
 * Password prompt used when opening a password-protected `.jyx3mod.json` envelope for editing.
 */
export const ProtectedModPasswordDialog: React.FC<{
  modName: string;
  error?: string | null;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}> = ({ modName, error, busy, onCancel, onSubmit }) => {
  const [password, setPassword] = useState('');
  useEscapeKey(onCancel);

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('输入编辑解锁密码')}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <form
        className="w-full max-w-sm rounded-2xl border border-amber-500/35 bg-stone-900 p-5 shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (password.trim()) onSubmit(password);
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-100">
            <Lock className="h-4 w-4 text-amber-400" />
            {t('输入编辑解锁密码')}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={t('关闭')}
            className="rounded p-1 text-stone-400 hover:bg-stone-800 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-stone-300">
          {t('MOD【{name}】已启用加密保护。请输入作者设置的编辑解锁密码以继续导入编辑。', {
            name: modName,
          })}
        </p>
        <input
          type="password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('编辑解锁密码')}
          className="mt-3 w-full rounded-lg border border-stone-700 bg-stone-950 px-3 py-2 text-xs text-stone-100 outline-none focus:border-amber-400"
        />
        {error && <div className="mt-2 text-xs text-rose-300">{error}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-stone-700 px-3 py-1.5 text-xs text-stone-300 hover:bg-stone-800 disabled:opacity-40"
          >
            {t('取消')}
          </button>
          <button
            type="submit"
            disabled={busy || !password.trim()}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-40"
          >
            {t('解锁并导入')}
          </button>
        </div>
      </form>
    </div>
  );
};
