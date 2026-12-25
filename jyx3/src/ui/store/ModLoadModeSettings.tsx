import React, { useEffect, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import { useModStore } from '../../store/modStore';
import { useGameStore } from '../../store/gameStore';
import {
  canChooseModLoadMode,
  getDefaultModLoadMode,
  type ModLoadMode,
} from '../../platform/modLoadMode';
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

  const defaultMode = getDefaultModLoadMode();
  const options: Array<{ mode: ModLoadMode; title: string; desc: string }> = [
    {
      mode: 'stream',
      title: `${t('流式加载')}${defaultMode === 'stream' ? t('（默认）') : ''}`,
      desc: t('进入游戏更快，资源按需联网读取，需要保持网络连接'),
    },
    {
      mode: 'full',
      title: `${t('全量下载')}${defaultMode === 'full' ? t('（默认）') : ''}`,
      desc: t('首次游玩先完整下载到本地，之后可离线运行，有新版本时自动更新'),
    },
  ];
  const activeDesc = options.find((o) => o.mode === loadMode)?.desc ?? '';

  const handleRemove = async (row: CopyRow) => {
    await row.remove();
    useGameStore.getState().pushToast(t('已删除【{name}】的本地副本', { name: row.name }), 'info');
  };

  return (
    <section
      className="border-b border-stone-800 px-5 py-2.5"
      aria-label={t('MOD 加载方式')}
      data-testid="mod-load-mode"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
        <span className="text-stone-400">{t('MOD 加载方式')}</span>
        {selectable ? (
          <div
            className="flex rounded-lg border border-stone-700 bg-stone-900 p-0.5"
            role="radiogroup"
            aria-label={t('MOD 加载方式')}
          >
            {options.map(({ mode, title, desc }) => {
              const active = loadMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={desc}
                  onClick={() => setLoadMode(mode)}
                  data-load-mode={mode}
                  className={`smm-inline-btn whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                    active ? 'bg-amber-500/20 font-semibold text-amber-200' : 'text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {title}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="font-medium text-stone-200" title={activeDesc} data-load-mode="full">
            {t('全量下载')}
          </span>
        )}
        <span className="hidden min-w-0 flex-1 truncate text-[11px] text-stone-500 sm:block" title={activeDesc}>
          {activeDesc}
        </span>
        {rows.length > 0 && (
          <button
            type="button"
            onClick={() => setShowInstalled((v) => !v)}
            className="smm-inline-btn ml-auto flex items-center gap-1 text-[11px] text-stone-400 hover:text-stone-200"
            aria-expanded={showInstalled}
          >
            {t('已下载 {count} 个 · {size}', { count: rows.length, size: formatByteSize(totalBytes) })}
            <ChevronDown className={`h-3 w-3 transition-transform ${showInstalled ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {showInstalled && rows.length > 0 && (
        <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-[11px]" data-testid="installed-mod-list">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex items-center justify-between gap-2 rounded-md bg-stone-900/60 px-2.5 py-1.5 text-stone-300"
            >
              <span className="min-w-0 truncate">
                {row.name} <span className="text-stone-500">· {row.detail}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleRemove(row)}
                className="smm-inline-btn shrink-0 rounded p-1 text-stone-500 hover:text-red-300"
                aria-label={t('删除【{name}】的本地副本', { name: row.name })}
                title={t('删除本地副本')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
