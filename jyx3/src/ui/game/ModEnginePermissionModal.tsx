import React, { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const GRANT_DELAY_SECONDS = 3;

/**
 * Consent dialog for MODs that declare `meta.permissions: ["engine"]`
 * (docs/ENGINE_MOD_PERMISSION_DESIGN.md §4.2). Refusing is the default action; granting needs
 * an explicit checkbox and a short countdown. Works with touch, mouse and keyboard.
 */
export const ModEnginePermissionModal: React.FC = () => {
  useLocale();
  const { pendingEnginePermission: req, resolveEnginePermission, setAllowOnlineEngineMods } =
    useGameStore();
  const [understood, setUnderstood] = useState(false);
  const [countdown, setCountdown] = useState(GRANT_DELAY_SECONDS);
  useEscapeKey(() => resolveEnginePermission('deny'), Boolean(req));

  const reqKey = req ? `${req.modId}:${req.scriptHash}:${req.decision}` : '';
  useEffect(() => {
    setUnderstood(false);
    setCountdown(GRANT_DELAY_SECONDS);
    if (!reqKey) return;
    const timer = setInterval(() => setCountdown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [reqKey]);

  if (!req) return null;
  const canGrant = req.decision === 'prompt';
  const grantReady = canGrant && understood && countdown === 0;

  const btn =
    'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-4 py-2 text-xs font-semibold';

  return (
    <div
      data-game-scope="trust"
      data-engine-permission=""
      data-layer="141"
      className="ink-trust fixed inset-0 z-[96] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('MOD 引擎权限申请')}
    >
      <div className="flex max-h-full w-full max-w-lg flex-col rounded-2xl border border-red-500/55 bg-stone-950/95 p-4 text-stone-100 shadow-2xl sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/50 bg-red-500/15 text-red-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-red-300">{t('此 MOD 申请引擎级权限')}</h2>
              <p className="text-xs text-stone-400">
                {req.modName}（{req.modId}） · {t('作者')} {req.author}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => resolveEnginePermission('deny')}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-stone-700 text-stone-400 hover:border-stone-500 hover:text-stone-100"
            title={t('拒绝')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div data-scroll="" className="mt-4 space-y-2.5 overflow-y-auto rounded-xl border border-stone-800 bg-stone-900/75 p-3.5 text-xs leading-relaxed text-stone-300">
          <p>{t('授予后，此 MOD 可以：')}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{t('改写战斗、成长、剧情和存档的任何规则')}</li>
            <li>{t('读取和修改游戏运行时的全部状态')}</li>
            <li>{t('访问网络，把数据发送到任意服务器')}</li>
            <li>{t('在属于它自己的存储空间里读写文件')}</li>
          </ul>
          <p className="text-stone-400">
            {req.sourceName ? <>{t('来源')}：{req.sourceName} · </> : null}
            {t('{count} 个脚本 · 指纹', { count: req.scriptCount })}{' '}
            <code className="rounded bg-stone-950 px-1.5 py-0.5 text-[11px] text-sky-300">{req.scriptHash}</code>
          </p>
          <p className={req.apiCompatible ? 'text-stone-400' : 'text-amber-300'}>
            {t('引擎接口')}：{req.engineApi || t('未声明')} · {t('当前版本')} {req.engineApiVersion}
            {req.apiCompatible ? '' : ` · ${t('可能不兼容')}`}
          </p>
          {req.decision === 'blocked-by-platform' && (
            <p className="text-amber-300">{t('当前平台不支持运行来自本机之外的引擎级 MOD，只能以普通权限运行。')}</p>
          )}
          {req.decision === 'disabled-by-setting' && (
            <p className="text-amber-300">
              {t('你尚未允许在线 MOD 申请引擎权限，只能以普通权限运行。')}{' '}
              <button
                type="button"
                className="engine-setting-link underline decoration-dotted underline-offset-2 hover:text-amber-200"
                onClick={() => setAllowOnlineEngineMods(true)}
              >
                {t('允许在线 MOD 申请引擎权限')}
              </button>
            </p>
          )}
          <p>{t('只有在你信任作者时才应授权。以后可以在 MOD 详情中撤销；脚本内容变化后会再次询问。')}</p>
        </div>

        {canGrant && (
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2.5 text-xs text-stone-200">
            <input
              type="checkbox"
              className="h-5 w-5 accent-red-500"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
            />
            {t('我了解此 MOD 可以完全控制游戏')}
          </label>
        )}

        <div className="engine-actions mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            data-command="back"
            data-default
            autoFocus
            onClick={() => resolveEnginePermission('deny')}
            className={`${btn} border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 hover:text-stone-100`}
          >
            {t('拒绝')}
          </button>
          <button
            type="button"
            onClick={() => resolveEnginePermission('standard')}
            className={`${btn} border-stone-600 bg-stone-800 text-stone-200 hover:border-stone-400`}
          >
            {t('以普通权限运行')}
          </button>
          {canGrant && (
            <button
              type="button"
              disabled={!grantReady}
              onClick={() => resolveEnginePermission('grant')}
              className={`${btn} border-red-400/70 bg-red-500/20 text-red-200 hover:bg-red-500/35 disabled:cursor-not-allowed disabled:opacity-45`}
            >
              {countdown > 0 ? t('授予引擎权限（{n}）', { n: countdown }) : t('授予引擎权限')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
