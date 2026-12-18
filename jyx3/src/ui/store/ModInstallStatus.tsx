import React, { useEffect, useRef } from 'react';
import { Download } from 'lucide-react';
import { useModStore } from '../../store/modStore';
import { useGameStore } from '../../store/gameStore';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Download progress for full load mode, and a toast when a MOD was downloaded, updated or is offline. */
export const ModInstallStatus: React.FC = () => {
  useLocale();
  const progress = useModStore((s) => s.installProgress);
  const notice = useModStore((s) => s.installNotice);
  const shownNotice = useRef(0);

  useEffect(() => {
    if (!notice || notice.id === shownNotice.current) return;
    shownNotice.current = notice.id;
    const { pushToast } = useGameStore.getState();
    if (notice.kind === 'installed') {
      pushToast(t('【{name}】已完整下载到本地', { name: notice.name }), 'success');
    } else if (notice.kind === 'updated') {
      pushToast(t('【{name}】已更新到最新版本', { name: notice.name }), 'success');
    } else if (notice.kind === 'stream-fallback') {
      pushToast(t('这个浏览器无法保存离线副本，【{name}】本次改为流式加载', { name: notice.name }), 'info');
    } else {
      pushToast(t('无法连接 MOD 源，正在运行【{name}】的本地副本', { name: notice.name }), 'info');
    }
  }, [notice]);

  const workshopReady = useModStore((s) => s.workshopReadyNotice);
  const shownWorkshopReady = useRef(0);
  useEffect(() => {
    if (!workshopReady || workshopReady.id === shownWorkshopReady.current) return;
    shownWorkshopReady.current = workshopReady.id;
    useGameStore
      .getState()
      .pushToast(t('【{name}】已下载完成，已加入「全部」作品', { name: workshopReady.name }), 'success');
  }, [workshopReady]);

  if (!progress) return null;
  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const label =
    progress.phase === 'checking' || progress.phase === 'package'
      ? t('正在检查更新…')
      : progress.phase === 'saving'
        ? t('正在保存…')
        : t('正在下载 {done}/{total} 个文件 · {size}', {
            done: progress.done,
            total: progress.total,
            size: formatByteSize(progress.bytes),
          });

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-6 z-[150] flex justify-center px-4"
      role="status"
      aria-live="polite"
      data-testid="mod-install-progress"
    >
      <div className="w-full max-w-md rounded-lg border border-amber-500/40 bg-stone-950/95 px-4 py-3 text-amber-100 shadow-2xl">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Download className="h-4 w-4 shrink-0 text-amber-300" />
          <span className="truncate">{t('下载 MOD：{name}', { name: progress.name })}</span>
        </div>
        <div className="mt-1.5 text-xs text-amber-200/80">{label}</div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-800">
          <div
            className="h-full rounded-full bg-amber-400 transition-[width] duration-200"
            style={{ width: `${progress.phase === 'assets' || progress.phase === 'saving' ? pct : 4}%` }}
          />
        </div>
      </div>
    </div>
  );
};
