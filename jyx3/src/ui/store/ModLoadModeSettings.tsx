import React, { useEffect, useState } from 'react';
import { HardDriveDownload, Radio, Trash2 } from 'lucide-react';
import { useModStore } from '../../store/modStore';
import { useGameStore } from '../../store/gameStore';
import { canChooseModLoadMode, type ModLoadMode } from '../../platform/modLoadMode';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';
import { formatByteSize } from './ModInstallStatus';
import { CORE_OFFLINE_COPY_KEY } from '../../core/store/offlineCopy';
import { builtinOfflineManifestUrl } from '../../platform/webOfflineCopies';

interface CopyRow {
  id: string;
  name: string;
  detail: string;
  remove: () => Promise<void>;
}

/**
 * Data source setting: how MODs from online sources load. The web build offers streaming
 * (default) and full download; packaged apps always download in full.
 */
export const ModLoadModeSettings: React.FC = () => {
  useLocale();
  const loadMode = useModStore((s) => s.loadMode);
  const setLoadMode = useModStore((s) => s.setLoadMode);
  const installed = useModStore((s) => s.installedMods);
  const refreshInstalledMods = useModStore((s) => s.refreshInstalledMods);
  const removeInstalledMod = useModStore((s) => s.removeInstalledMod);
  const webCopies = useModStore((s) => s.webCopies);
  const webCopiesBytes = useModStore((s) => s.webCopiesBytes);
  const removeWebCopy = useModStore((s) => s.removeWebCopy);
  const sources = useModStore((s) => s.sources);
  const selectable = canChooseModLoadMode();
  const [showInstalled, setShowInstalled] = useState(false);

  useEffect(() => {
    void refreshInstalledMods();
  }, [refreshInstalledMods]);

  const webCopyName = (manifestUrl: string, key: string): string => {
    if (key === CORE_OFFLINE_COPY_KEY) return t('游戏公共资源');
    for (const src of sources) {
      if (src.config.kind !== 'builtin') continue;
      const entry = src.mods.find(
        (e) => e.packageUrl && builtinOfflineManifestUrl(e.packageUrl) === manifestUrl
      );
      if (entry) return entry.name;
    }
    return key;
  };

  const rows: CopyRow[] = [
    ...webCopies.map((c) => ({
      id: c.manifestUrl,
      name: webCopyName(c.manifestUrl, c.key),
      detail: `${formatByteSize(c.totalBytes)} · ${t('{count} 个文件', { count: c.fileCount })}`,
      remove: () => removeWebCopy(c.manifestUrl),
    })),
    ...installed.map((m) => ({
      id: m.installKey,
      name: m.name,
      detail:
        `v${m.version} · ${formatByteSize(m.totalBytes)} · ${t('{count} 个文件', { count: m.fileCount })}` +
        (m.missingCount > 0 ? ` · ${t('{count} 个文件在源上缺失', { count: m.missingCount })}` : ''),
      remove: () => removeInstalledMod(m.installKey),
    })),
  ];
  // Web copies share most files with each other, so their space is counted once.
  const totalBytes = installed.reduce((sum, m) => sum + m.totalBytes, 0) + webCopiesBytes;

  const options: Array<{ mode: ModLoadMode; title: string; desc: string; Icon: typeof Radio }> = [
    {
      mode: 'stream',
      title: t('流式加载'),
      desc: t('进入游戏更快，资源按需联网读取，需要保持网络连接'),
      Icon: Radio,
    },
    {
      mode: 'full',
      title: t('全量下载'),
      desc: t('首次游玩先完整下载到本地，之后可离线运行，有新版本时自动更新'),
      Icon: HardDriveDownload,
    },
  ];

  const handleRemove = async (row: CopyRow) => {
    await row.remove();
    useGameStore.getState().pushToast(t('已删除【{name}】的本地副本', { name: row.name }), 'info');
  };

  return (
    <section
      className="border-b border-stone-800 bg-[#14151b] px-4 py-3"
      aria-label={t('MOD 加载方式')}
      data-testid="mod-load-mode"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-amber-200">{t('MOD 加载方式')}</h3>
          <p className="text-[11px] text-stone-400">
            {selectable
              ? t('全量下载在游玩某个 MOD 时才下载它，内置和远程 MOD 都适用；本地目录和 Steam 创意工坊的 MOD 本来就在本地')
              : t('客户端版本固定为全量下载：在线 MOD 会先完整下载到本地，再从本地运行')}
          </p>
        </div>
        {rows.length > 0 && (
          <button
            type="button"
            onClick={() => setShowInstalled((v) => !v)}
            className="rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-[11px] text-stone-300 hover:border-stone-500"
            aria-expanded={showInstalled}
          >
            {t('已下载 {count} 个 · {size}', { count: rows.length, size: formatByteSize(totalBytes) })}
          </button>
        )}
      </div>

      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('MOD 加载方式')}>
        {options
          .filter((o) => selectable || o.mode === 'full')
          .map(({ mode, title, desc, Icon }) => {
            const active = loadMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!selectable}
                onClick={() => setLoadMode(mode)}
                data-load-mode={mode}
                className={`flex min-h-11 items-start gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                  active
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-100'
                    : 'border-stone-700 bg-stone-900/60 text-stone-300 hover:border-stone-500'
                } disabled:cursor-default`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-amber-300' : 'text-stone-500'}`} />
                <span>
                  <span className="block text-xs font-semibold">
                    {title}
                    {selectable && mode === 'stream' ? t('（默认）') : ''}
                  </span>
                  <span className="block text-[11px] leading-snug text-stone-400">{desc}</span>
                </span>
              </button>
            );
          })}
      </div>

      {showInstalled && rows.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-[11px]" data-testid="installed-mod-list">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-2 rounded border border-stone-800 bg-stone-900/50 px-2.5 py-1.5 text-stone-300"
            >
              <span className="min-w-0 truncate">
                {row.name} · {row.detail}
              </span>
              <button
                type="button"
                onClick={() => void handleRemove(row)}
                className="flex shrink-0 items-center gap-1 rounded border border-stone-700 px-2 py-0.5 text-stone-300 hover:border-red-500/60 hover:text-red-300"
                aria-label={t('删除【{name}】的本地副本', { name: row.name })}
              >
                <Trash2 className="h-3 w-3" />
                {t('删除')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
