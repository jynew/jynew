import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  HardDriveDownload,
  Heart,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Play,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  BookOpen,
  History,
  Star,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { getJyx2UiUrl } from '../../assets/jyx2Assets';
import { resolveStoreEntryAssetUrl, resolveStoreEntryAssetUrlAsync } from '../../platform/localWorkspace';
import openSourceSealImg from '../../assets/ink/open-source-seal.webp';
import { APP_META, getAppReleaseInfo } from '../../core/meta/appMeta';
import { CHANGELOG } from '../../core/meta/changelog';
import { localizeModDisplayFields } from '../../core/store/builtinModsMeta';
import {
  getModSourceOriginBadge,
  type ModCategory,
  type ResolvedStoreModItem,
  entryRequestsEnginePermission,
} from '../../core/store/modSourceSchema';
import {
  collectStoreFacets,
  DEFAULT_MOD_STORE_FILTER,
  filterAndSortStoreMods,
  type ModStoreFilterState,
} from '../../core/store/modStoreFilter';
import {
  formatSteamCount,
  getSteamProtocolWorkshopItemUrl,
  getWorkshopItemStatusBadge,
  isPlayableWorkshopEntry,
  JYX3_STEAM_STORE_URL,
  JYX3_STEAM_WORKSHOP_URL,
} from '../../core/store/steamWorkshop';
import { deleteLocalProject } from '../../platform/localWorkspace';
import { openSteamExternalUrl } from '../../platform/steamWorkshop';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import type { CloneSourcePayload } from './LocalProjectModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { Confirm, GitHubLink, SteamIcon, SteamLink, sampleId } from '../game/Ink';
import { displayModeSupported, exitDesktopApp } from '../../platform/displayMode';
import { isTauriRuntime } from '../../platform/storage';
import { KeyHint, Back } from '../game/controls/Controls';
import { useCommands } from '../game/controls/navigation';
import { useStoreModLaunch } from './useStoreModLaunch';
import './library.css';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const LocalProjectModal = lazy(() => import('./LocalProjectModal').then((m) => ({ default: m.LocalProjectModal })));
const ModDetailModal = lazy(() => import('./ModDetailModal').then((m) => ({ default: m.ModDetailModal })));
const SaveManagerModal = lazy(() => import('./SaveManagerModal').then((m) => ({ default: m.SaveManagerModal })));
const SourceManagerModal = lazy(() => import('./SourceManagerModal').then((m) => ({ default: m.SourceManagerModal })));
const StudioShowcaseModal = lazy(() => import('./StudioShowcaseModal').then((m) => ({ default: m.StudioShowcaseModal })));
const HandbookModal = lazy(() => import('../common/HandbookModal').then((m) => ({ default: m.HandbookModal })));
const GameSettings = lazy(() => import('../game/GameSettings').then((m) => ({ default: m.GameSettings })));
const DonorWall = lazy(() => import('../common/DonorWall').then((m) => ({ default: m.DonorWall })));

const SHORT_CATEGORY_LABELS: Record<ModCategory, string> = {
  wuxia: '武侠',
  roguelike: '肉鸽',
  classic: '经典',
  sandbox: '示例',
  community: '社区',
};

const ALL_CATEGORIES: Array<{ id: 'all' | ModCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'wuxia', label: '武侠' },
  { id: 'roguelike', label: '肉鸽' },
  { id: 'classic', label: '经典' },
  { id: 'sandbox', label: '示例' },
  { id: 'community', label: '社区' },
];

function useStoreEntryAssetUrl(item: ResolvedStoreModItem, rawUrl?: string): string {
  const { entry, sourceId } = item;
  const syncUrl = resolveStoreEntryAssetUrl(entry, rawUrl, sourceId);
  const [asyncUrl, setAsyncUrl] = useState<string>('');

  useEffect(() => {
    const trimmed = String(rawUrl ?? '').trim();
    if (!trimmed || syncUrl) {
      setAsyncUrl('');
      return;
    }
    let cancelled = false;
    void resolveStoreEntryAssetUrlAsync(item, trimmed).then((resolved) => {
      if (!cancelled) setAsyncUrl(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [item, rawUrl, syncUrl]);

  return syncUrl || asyncUrl;
}

const ModBannerVisual: React.FC<{ item: ResolvedStoreModItem }> = ({ item }) => {
  useLocale();
  const [imgFailed, setImgFailed] = useState(false);
  const { entry } = item;
  const resolvedLogoUrl = useStoreEntryAssetUrl(item, entry.logoUrl);
  const resolvedCoverUrl = useStoreEntryAssetUrl(item, entry.coverUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [entry.coverUrl, entry.logoUrl, resolvedLogoUrl, resolvedCoverUrl]);

  const useLegacyLogoBackdrop =
    Boolean(entry.logoUrl) &&
    (!entry.coverUrl || entry.coverUrl.includes('Login/imagelogin1.png'));

  if (useLegacyLogoBackdrop && resolvedLogoUrl && !imgFailed) {
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black">
        <img
          src={getJyx2UiUrl('Login/imagelogin2.png')}
          alt=""
          className="pointer-events-none absolute top-0 left-0 h-full w-1/3 object-contain opacity-90"
        />
        <img
          src={getJyx2UiUrl('Login/imagelogin1.png')}
          alt=""
          className="pointer-events-none absolute top-0 right-0 h-full w-1/3 object-contain opacity-90"
        />
        <img
          src={resolvedLogoUrl}
          alt={entry.name}
          onError={() => setImgFailed(true)}
          className="relative z-10 max-h-[62%] w-4/5 object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.95)]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25" />
      </div>
    );
  }

  if (resolvedCoverUrl && !imgFailed) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-stone-950">
        <img
          src={resolvedCoverUrl}
          alt={entry.name}
          onError={() => setImgFailed(true)}
          className="library-card-cover-img h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12141b]/80 via-black/10 to-transparent" />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#1b1510] via-[#101218] to-[#0a0b0e] p-3 text-center">
      <div className="jyx2-font-lishu text-lg tracking-[0.16em] text-amber-300/90 line-clamp-2">{entry.name}</div>
    </div>
  );
};

export const ModStoreHub: React.FC = () => {
  useLocale();
  const {
    customMods,
    saves,
    audioMuted,
    toggleAudio,
    removeCustomMod,
    setAppMode,
    pushToast,
  } = useGameStore();
  const { mod: editorMod, activeProject, setActiveProjectBinding } = useEditorStore();

  const {
    sources,
    prefs,
    steamStatus,
    toggleFavorite,
    syncLocalWorkspace,
    refreshSource,
    removeSource,
  } = useModStore();

  const [filter, setFilter] = useState<ModStoreFilterState>(DEFAULT_MOD_STORE_FILTER);
  // 'workshop' is only used by the web build, to explain why the Workshop is unavailable there;
  // the desktop build opens the standalone Workshop page instead.
  const [scopeTab, setScopeTab] = useState<'all' | 'local' | 'workshop'>('all');
  const [sourceModalMode, setSourceModalMode] = useState<'closed' | 'list' | 'add'>('closed');
  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    mode: 'create' | 'open' | 'clone';
    cloneSource?: CloneSourcePayload;
  }>({ open: false, mode: 'open' });
  const [detailItem, setDetailItem] = useState<ResolvedStoreModItem | null>(null);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<ResolvedStoreModItem | null>(null);
  const [deletingLocal, setDeletingLocal] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const saveCountsByModId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sv of saves) {
      counts[sv.modId] = (counts[sv.modId] ?? 0) + 1;
    }
    return counts;
  }, [saves]);

  const allItems = useMemo(
    () => collectEnabledStoreMods(sources, prefs, saveCountsByModId),
    [sources, prefs, saveCountsByModId]
  );

  // Only subscribed, fully downloaded Workshop MODs reach this list (see collectEnabledStoreMods).
  const workshopItems = useMemo(
    () => allItems.filter((it) => it.sourceKind === 'steam-workshop'),
    [allItems]
  );
  const nonWorkshopItems = useMemo(
    () => allItems.filter((it) => it.sourceKind !== 'steam-workshop'),
    [allItems]
  );

  const scopedItems = useMemo(
    () => (scopeTab === 'local' ? nonWorkshopItems : allItems),
    [scopeTab, nonWorkshopItems, allItems]
  );

  const facets = useMemo(() => collectStoreFacets(allItems), [allItems]);
  const visibleItems = useMemo(
    () => filterAndSortStoreMods(scopedItems, filter),
    [scopedItems, filter]
  );

  const isFiltered =
    Boolean(filter.query.trim()) ||
    filter.category !== 'all' ||
    filter.sourceIds.length > 0 ||
    filter.favoritesOnly ||
    filter.withSavesOnly;

  const hasSourceError = sources.some(
    (s) => s.config.enabled && (s.status === 'error' || s.status === 'needs-permission')
  );

  const openCloneModal = (item: ResolvedStoreModItem) => {
    setProjectModalState({
      open: true,
      mode: 'clone',
      cloneSource: { item },
    });
  };

  const { launch: handleLaunch, launchingKey } = useStoreModLaunch(openCloneModal);

  const handleConfirmDeleteLocalItem = async (
    item: ResolvedStoreModItem,
    { deleteDiskFiles }: { deleteDiskFiles: boolean }
  ) => {
    const { entry } = item;
    setDeletingLocal(true);
    try {
      const clearMatchingActiveProject = () => {
        if (!activeProject) return;
        const matchesDisk =
          activeProject.backend === 'disk-path' &&
          entry.projectPath &&
          activeProject.projectPath.toLowerCase() === entry.projectPath.toLowerCase();
        const matchesFs =
          activeProject.backend === 'fs-handle' &&
          entry.fsHandleKey &&
          activeProject.handleKey === entry.fsHandleKey &&
          (activeProject.relativePath || '') === (entry.fsRelativePath || '');
        const matchesIdb =
          activeProject.backend === 'browser-idb' &&
          !entry.projectPath &&
          !entry.fsHandleKey &&
          activeProject.modId === entry.id;
        if (matchesDisk || matchesFs || matchesIdb) {
          setActiveProjectBinding(null);
        }
      };

      if (entry.projectPath) {
        const srcState =
          item.sourceKind === 'local-dir'
            ? sources.find((s) => s.config.id === item.sourceId)
            : undefined;
        const isSingleRootDir =
          item.sourceKind === 'local-dir' &&
          srcState?.config.localPath?.toLowerCase() === entry.projectPath.toLowerCase();
        const res = await deleteLocalProject(
          {
            backend: 'disk-path',
            projectPath: entry.projectPath,
            modId: entry.id,
            format: entry.projectFormat === 'single-file' ? 'single-file' : 'directory',
          },
          { deleteDiskFiles, skipHide: !deleteDiskFiles && isSingleRootDir }
        );
        if (!res.ok) {
          pushToast(res.error || t('删除失败'), 'warn');
          return;
        }
        clearMatchingActiveProject();
        if (item.sourceKind === 'local-dir') {
          if (isSingleRootDir) {
            removeSource(item.sourceId);
          } else {
            await refreshSource(item.sourceId);
          }
        } else if (deleteDiskFiles) {
          for (const st of sources) {
            if (
              st.config.kind === 'local-dir' &&
              st.config.localPath?.toLowerCase() === entry.projectPath.toLowerCase()
            ) {
              removeSource(st.config.id);
            }
          }
        }
        await syncLocalWorkspace(customMods);
        pushToast(
          deleteDiskFiles
            ? t('已删除【{name}】及本地磁盘文件', { name: entry.name })
            : t('已从列表移除【{name}】（本地磁盘文件已保留）', { name: entry.name }),
          'info'
        );
      } else if (entry.fsHandleKey) {
        const res = await deleteLocalProject(
          {
            backend: 'fs-handle',
            handleKey: entry.fsHandleKey,
            dirName: item.sourceName,
            relativePath: entry.fsRelativePath || undefined,
            modId: entry.id,
            format: 'directory',
          },
          { deleteDiskFiles }
        );
        if (!res.ok) {
          pushToast(res.error || t('删除失败'), 'warn');
          return;
        }
        clearMatchingActiveProject();
        if (item.sourceKind === 'local-dir') {
          if (!entry.fsRelativePath) {
            removeSource(item.sourceId);
          } else {
            await refreshSource(item.sourceId);
          }
        }
        await syncLocalWorkspace(customMods);
        pushToast(
          deleteDiskFiles
            ? t('已删除【{name}】及本地文件夹中的工程文件', { name: entry.name })
            : t('已从列表移除【{name}】（本地磁盘文件已保留）', { name: entry.name }),
          'info'
        );
      } else {
        await removeCustomMod(entry.id);
        clearMatchingActiveProject();
        pushToast(t('已删除浏览器本地工程【{name}】', { name: entry.name }), 'info');
      }
      setPendingDeleteItem(null);
      setDetailItem((prev) => (prev?.key === item.key ? null : prev));
    } finally {
      setDeletingLocal(false);
    }
  };

  const toggleSourceChip = (sourceId: string) => {
    setFilter((f) => ({
      ...f,
      sourceIds: f.sourceIds.includes(sourceId)
        ? f.sourceIds.filter((id) => id !== sourceId)
        : [...f.sourceIds, sourceId],
    }));
  };

  const resetFilters = () => {
    setFilter(DEFAULT_MOD_STORE_FILTER);
  };

  const openWorkshopPage = () => setAppMode('workshop');

  const [open, setOpen] = useState<'filters' | 'studio' | 'settings' | 'handbook' | 'changelog' | 'donors' | 'saves' | null>(null);
  const [confirmQuitApp, setConfirmQuitApp] = useState(false);
  const modNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const it of allItems) {
      const display = it.sourceKind === 'builtin' ? localizeModDisplayFields(it.entry) : it.entry;
      map[it.entry.id] = display.name;
    }
    return map;
  }, [allItems]);
  const [currentKey, setCurrentKey] = useState('');
  const current = visibleItems.find((i) => i.key === currentKey) ?? visibleItems[0];
  const cardActionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const launchRef = useRef<HTMLButtonElement>(null);
  const isDesktopRuntime = isTauriRuntime();

  useCommands('store', (cmd, _device, key) => {
    if (key === '/') {
      searchInputRef.current?.focus();
      return true;
    }
    if (cmd === 'back') {
      if (isFiltered) resetFilters();
      searchInputRef.current?.blur();
      requestAnimationFrame(() => launchRef.current?.focus({ preventScroll: true }));
      return true;
    }
    if (current && (cmd === 'prev' || cmd === 'next')) {
      const d = cmd === 'prev' ? -1 : 1;
      const nextItem =
        visibleItems[(visibleItems.indexOf(current) + visibleItems.length + d) % visibleItems.length];
      setCurrentKey(nextItem.key);
      requestAnimationFrame(() => {
        const targetBtn = cardActionRefs.current.get(nextItem.key);
        targetBtn?.focus({ preventScroll: true });
        targetBtn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      return true;
    }
    return false;
  });

  const activeCategoryLabel =
    filter.category !== 'all' ? t(SHORT_CATEGORY_LABELS[filter.category]) : null;
  const releaseInfo = useMemo(() => getAppReleaseInfo(), []);

  return (
    <div data-game-scope="store" className="ink-paper library">
      <header className="ink-head">
        <img
          src={openSourceSealImg}
          alt={t('开源')}
          title={t('开源项目')}
          draggable={false}
          className="library-open-seal"
        />
        <div className="library-brand">
          <h1>{t('《群侠传，启动！》')}</h1>
          <p className="library-brand-tagline">{t('自由社区，一切均免费')}</p>
        </div>
        <div className="ink-tools">
          {!isDesktopRuntime && <SteamLink />}
          <button data-command="view" className="ink-back" title={t('制作工具')} aria-label={t('制作工具')} onClick={() => setOpen('studio')}>
            <Wrench />
            <span className="library-tool-label">{t('制作工具')}</span>
          </button>
          <button
            type="button"
            data-testid="header-save-manager-btn"
            className="ink-back"
            aria-label={t('存档管理')}
            title={t('管理、打开目录、打包分享与导入存档')}
            onClick={() => setOpen('saves')}
          >
            <HardDriveDownload />
            <span className="library-tool-label">{t('存档管理')}</span>
          </button>
          <button
            type="button"
            data-testid="header-source-settings-btn"
            className="ink-back"
            aria-label={t('数据源设置')}
            title={hasSourceError ? t('数据源异常或需要授权') : t('数据源设置')}
            onClick={() => setSourceModalMode('list')}
          >
            <Database />
            <span className="library-tool-label">{t('数据源设置')}</span>
            {hasSourceError && <i />}
          </button>
          <button
            data-command="start"
            data-key="o"
            className="ink-back"
            title={t('游戏设置')}
            aria-label={t('游戏设置')}
            onClick={() => setOpen('settings')}
          >
            <Settings />
            <span className="library-tool-label">{t('游戏设置')}</span>
            <KeyHint keyName="O" action="start" />
          </button>
          <LanguageSwitcher variant="ink" compact />
          <button
            onClick={toggleAudio}
            className="ink-back"
            aria-label={audioMuted ? t('取消静音') : t('静音')}
          >
            {audioMuted ? <VolumeX /> : <Volume2 />}
          </button>
          {displayModeSupported() && (
            <button
              type="button"
              data-testid="store-exit-app-btn"
              className="ink-back"
              aria-label={t('退出程序')}
              title={t('退出程序')}
              onClick={() => setConfirmQuitApp(true)}
            >
              <LogOut />
              <span className="library-tool-label">{t('退出')}</span>
            </button>
          )}
        </div>
      </header>
      <main className="library-main">
        <div className="library-toolbar">
          <div className="library-toolbar-left">
            {
              <div className="library-scope-tabs" role="tablist" aria-label={t('作品范围')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeTab === 'all'}
                  onClick={() => setScopeTab('all')}
                >
                  {t('全部')} <small>{allItems.length}</small>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeTab === 'local'}
                  onClick={() => setScopeTab('local')}
                >
                  {t('内置/本地')} <small>{nonWorkshopItems.length}</small>
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="scope-tab-workshop"
                  data-unavailable={!isDesktopRuntime ? 'true' : undefined}
                  aria-selected={scopeTab === 'workshop'}
                  title={
                    isDesktopRuntime
                      ? t('打开 Steam 创意工坊页面（已下载 {count} 部）', { count: workshopItems.length })
                      : t('网页版不可用，需要 Steam 版本；点击查看并跳转 Steam 创意工坊')
                  }
                  onClick={() => (isDesktopRuntime ? openWorkshopPage() : setScopeTab('workshop'))}
                >
                  <SteamIcon />
                  {isDesktopRuntime ? (
                    <>
                      {t('创意工坊')}
                      <span
                        className={`library-steam-dot ${steamStatus?.sdkConnected ? 'online' : ''}`}
                        aria-hidden="true"
                      />
                    </>
                  ) : (
                    <>
                      {t('Steam 创意工坊')}
                      <span className="library-tab-unavail">{t('不可用')}</span>
                    </>
                  )}
                </button>
              </div>
            }
            <div className="library-quick-filters">
              <button
                type="button"
                className="library-chip"
                aria-pressed={filter.favoritesOnly}
                onClick={() => setFilter((f) => ({ ...f, favoritesOnly: !f.favoritesOnly }))}
              >
                <Star />
                {t('收藏')}
              </button>
              <button
                type="button"
                className="library-chip"
                aria-pressed={filter.withSavesOnly}
                onClick={() => setFilter((f) => ({ ...f, withSavesOnly: !f.withSavesOnly }))}
              >
                <BookOpen />
                {t('有存档')}
              </button>
              <button
                type="button"
                className="library-chip"
                data-command="info"
                data-key="f"
                aria-pressed={isFiltered}
                onClick={() => setOpen('filters')}
              >
                <SlidersHorizontal />
                {activeCategoryLabel ? t('筛选 · {activeCategoryLabel}', { activeCategoryLabel }) : t('筛选')}
                <KeyHint keyName="F" action="info" />
              </button>
              {isFiltered && (
                <button type="button" className="library-chip library-chip-reset" onClick={resetFilters}>
                  {t('重置')}
                </button>
              )}
            </div>
          </div>

          <div className="library-toolbar-right">
            {isFiltered && (
              <span className="library-count" aria-live="polite">
                {visibleItems.length} / {allItems.length} {t('部作品')}
              </span>
            )}
            <label className="library-search">
              <Search />
              <input
                ref={searchInputRef}
                value={filter.query}
                placeholder={t('搜索 MOD')}
                aria-label={t('搜索 MOD')}
                onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    launchRef.current?.focus();
                  }
                }}
              />
              {filter.query ? (
                <button
                  type="button"
                  aria-label={t('清空搜索')}
                  onClick={() => setFilter((f) => ({ ...f, query: '' }))}
                >
                  <X />
                </button>
              ) : (
                <KeyHint keyName="/" />
              )}
            </label>
          </div>
        </div>

        {!isDesktopRuntime && scopeTab === 'workshop' ? (
          <section
            className="library-steam-web-unavail"
            data-testid="web-steam-workshop-panel"
            aria-label={t('Steam 创意工坊（网页版不可用）')}
          >
            <div className="library-steam-web-card">
              <div className="library-steam-web-badge">
                <Lock aria-hidden="true" />
                {t('网页版不可用 · 需要 Steam 版本')}
              </div>
              <h2 className="library-steam-web-title">
                <SteamIcon />
                {t('Steam 创意工坊')}
              </h2>
              <p className="library-steam-web-desc">
                {t('当前为网页版，无法直连本地 Steam 客户端与创意工坊订阅目录。使用 Steam PC 桌面版可直接在游戏内浏览、一键订阅下载并游玩创意工坊 MOD；你也可以直接点击下方链接访问 Steam 创意工坊或前往 Steam 商店。')}
              </p>
              <a
                href={JYX3_STEAM_WORKSHOP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="library-steam-web-url"
              >
                <span>{JYX3_STEAM_WORKSHOP_URL}</span>
                <ExternalLink aria-hidden="true" />
              </a>
              <div className="library-steam-web-actions">
                <a
                  href={JYX3_STEAM_WORKSHOP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ink-primary"
                >
                  <ExternalLink aria-hidden="true" />
                  {t('前往 Steam 创意工坊')}
                </a>
                <a
                  href={JYX3_STEAM_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ink-btn"
                >
                  <SteamIcon />
                  {t('前往 Steam 商店（获取桌面版）')}
                </a>
                <button
                  type="button"
                  className="ink-back"
                  onClick={() => setScopeTab('all')}
                >
                  {t('返回全部作品')}
                </button>
              </div>
            </div>
          </section>
        ) : visibleItems.length > 0 ? (
          <section
            className="library-grid ink-scroll"
            data-scroll=""
            data-testid="mod-grid"
            aria-label={t('作品列表')}
          >
            {visibleItems.map((it, idx) => {
              const itemEntry = it.sourceKind === 'builtin' ? localizeModDisplayFields(it.entry) : it.entry;
              const ws = itemEntry.steamWorkshop;
              const playable = isPlayableWorkshopEntry(itemEntry);
              const wsBadge = ws ? getWorkshopItemStatusBadge(ws) : null;
              const isCurrent = current === it;
              const isSampleCover = itemEntry.id === sampleId && it.sourceKind === 'builtin';
              const isLaunchingThis = launchingKey === it.key;
              const originBadge = getModSourceOriginBadge(it.sourceKind);

              const bindPrimaryRef = (el: HTMLButtonElement | null) => {
                if (el) cardActionRefs.current.set(it.key, el);
                else cardActionRefs.current.delete(it.key);
                if (idx === 0) launchRef.current = el;
              };

              return (
                <article
                  key={it.key}
                  className="library-card"
                  data-origin={originBadge.tone}
                  data-selected={isCurrent ? 'true' : undefined}
                  onClick={() => setCurrentKey(it.key)}
                >
                  <div
                    className={
                      isSampleCover ? 'library-card-cover library-cover' : 'library-card-cover'
                    }
                  >
                    <button
                      type="button"
                      className="library-card-cover-btn"
                      data-command={isCurrent ? 'alt' : undefined}
                      data-key={isCurrent ? 'i' : undefined}
                      aria-label={t('查看 ') + itemEntry.name + t(' 详情')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCurrentKey(it.key);
                        setDetailItem(it);
                      }}
                      onFocus={() => setCurrentKey(it.key)}
                    >
                      {isSampleCover ? (
                        <>
                          <div className="title-company" />
                          <div className="title-calligraphy" />
                        </>
                      ) : (
                        <ModBannerVisual item={it} />
                      )}
                    </button>
                    <button
                      type="button"
                      className="library-star"
                      aria-label={it.isFavorite ? t('取消收藏') : t('加入收藏')}
                      aria-pressed={it.isFavorite}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCurrentKey(it.key);
                        toggleFavorite(itemEntry.id);
                      }}
                    >
                      <Star />
                    </button>
                    {wsBadge && (
                      <span className={`library-cover-badge tone-${wsBadge.tone}`}>
                        <SteamIcon />
                        {wsBadge.label}
                      </span>
                    )}
                    {entryRequestsEnginePermission(itemEntry) && (
                      <span
                        className={`library-cover-badge tone-engine${wsBadge ? ' is-stacked' : ''}`}
                        data-testid="mod-engine-badge"
                        title={t('此 MOD 申请引擎级权限，可改写任何游戏规则')}
                      >
                        <ShieldAlert aria-hidden="true" />
                        {t('引擎权限')}
                      </span>
                    )}
                    {it.sourceKind !== 'builtin' && (
                    <span
                      className={`library-origin-badge origin-${originBadge.tone}`}
                      data-testid="mod-origin-badge"
                      title={t('数据来源：{label}（{sourceName}）', { label: originBadge.label, sourceName: it.sourceName })}
                    >
                      {it.sourceKind === 'steam-workshop' ? (
                        <SteamIcon />
                      ) : it.sourceKind === 'remote' ? (
                        <Globe aria-hidden="true" />
                      ) : it.sourceKind === 'local-dir' ? (
                        <FolderOpen aria-hidden="true" />
                      ) : (
                        <HardDrive aria-hidden="true" />
                      )}
                      <b>{originBadge.originLabel}</b>
                      <i aria-hidden="true">·</i>
                      <span>{originBadge.detailLabel}</span>
                    </span>
                    )}
                    {it.saveCount > 0 && (
                      <span className="library-save-pill">
                        <BookOpen aria-hidden="true" />
                        {it.saveCount} {t('存档')}
                      </span>
                    )}
                  </div>

                  <div className="library-card-body">
                    <div className="library-card-head">
                      <h3 title={itemEntry.name}>{itemEntry.name}</h3>
                      <span className="library-card-cat">
                        {t(SHORT_CATEGORY_LABELS[itemEntry.category])}
                      </span>
                    </div>
                    <small
                      className="library-card-meta"
                      title={`${itemEntry.author} · ${t(it.sourceName)}`}
                    >
                      {ws?.subscriptions ? t('{val} 订阅 · ', { val: formatSteamCount(ws.subscriptions) }) : ''}
                      {itemEntry.author}
                    </small>
                    <p className="library-card-desc">
                      {itemEntry.stats &&
                      (!itemEntry.subtitle || /^\d+\s*场景\s*·\s*\d+\s*人物\s*·\s*\d+\s*武学$/.test(itemEntry.subtitle))
                        ? t('{scenes} 场景 · {characters} 人物 · {skills} 武学', itemEntry.stats)
                        : itemEntry.subtitle || itemEntry.description}
                    </p>
                  </div>

                  <div className="library-card-actions">
                    {playable ? (
                      <button
                        ref={bindPrimaryRef}
                        type="button"
                        data-default={idx === 0 ? '' : undefined}
                        className="ink-primary"
                        disabled={!!launchingKey}
                        onClick={(e) => {
                          e.stopPropagation();
                          setCurrentKey(it.key);
                          void handleLaunch(it, 'title');
                        }}
                        onFocus={() => setCurrentKey(it.key)}
                      >
                        {isLaunchingThis ? <Loader2 className="animate-spin" /> : <Play />}
                        {t('进入游戏')}
                      </button>
                    ) : ws ? (
                      <button
                        ref={bindPrimaryRef}
                        type="button"
                        data-default={idx === 0 ? '' : undefined}
                        className="ink-primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCurrentKey(it.key);
                          void openSteamExternalUrl(
                            steamStatus?.sdkConnected
                              ? ws.workshopUrl
                              : getSteamProtocolWorkshopItemUrl(ws.publishedFileId),
                            Boolean(steamStatus?.sdkConnected)
                          );
                        }}
                        onFocus={() => setCurrentKey(it.key)}
                      >
                        <ExternalLink />
                        {t('Steam 查看')}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}

          </section>
        ) : (
          <section className="library-empty">
            <h3>{isFiltered ? t('没有符合条件的作品') : t('尚未载入作品')}</h3>
            {isFiltered ? (
              <button type="button" className="ink-btn" data-default onClick={resetFilters}>
                {t('清除筛选')}
              </button>
            ) : (
              <button
                type="button"
                className="ink-btn"
                data-default
                onClick={() => setSourceModalMode('add')}
              >
                {t('添加数据源')}
              </button>
            )}
          </section>
        )}
      </main>
      <footer className="library-footer" data-testid="store-footer" aria-label={t('版本与联系信息')}>
        <div className="library-footer-left">
          <span
            className="library-footer-ver"
            title={
              releaseInfo.builtAt
                ? t('发布版本 {displayVersion} · 构建日期 {builtAt}', { displayVersion: releaseInfo.displayVersion, builtAt: releaseInfo.builtAt })
                : t('发布版本 {displayVersion}', { displayVersion: releaseInfo.displayVersion })
            }
          >
            {t('发布版本：')}{releaseInfo.displayVersion}
            {releaseInfo.builtAt ? ` (${releaseInfo.builtAt})` : ''}
          </span>
          <i aria-hidden="true">·</i>
          <a href={APP_META.licenseUrl} target="_blank" rel="noopener noreferrer">
            {t('项目授权协议')}
          </a>
          <a href={APP_META.communityLicenseUrl} target="_blank" rel="noopener noreferrer">
            {t('社区素材协议')}
          </a>
        </div>
        <div className="library-footer-right">
          <button
            type="button"
            className="library-footer-handbook"
            data-testid="store-footer-changelog"
            onClick={() => setOpen('changelog')}
          >
            <History aria-hidden="true" />
            <span>{t('更新日志')}</span>
          </button>
          <i aria-hidden="true">·</i>
          <button
            type="button"
            className="library-footer-handbook"
            data-testid="store-footer-handbook"
            onClick={() => setOpen('handbook')}
          >
            <BookOpen aria-hidden="true" />
            <span>{t('MOD 开发者手册')}</span>
          </button>
          <i aria-hidden="true">·</i>
          <a
            href={APP_META.contactMailto}
            className="library-footer-contact"
            title={t('发送邮件联系我们：{contactEmail}', { contactEmail: APP_META.contactEmail })}
          >
            <Mail aria-hidden="true" />
            <span>{t('联系我们')}</span>
          </a>
          <i aria-hidden="true">·</i>
          <a href={APP_META.issuesUrl} target="_blank" rel="noopener noreferrer">
            {t('问题反馈')}
          </a>
          <i aria-hidden="true">·</i>
          <button
            type="button"
            className="library-footer-handbook"
            data-testid="store-footer-donors"
            onClick={() => setOpen('donors')}
          >
            <Heart aria-hidden="true" />
            <span>{t('捐赠致谢')}</span>
          </button>
          <i aria-hidden="true">·</i>
          <GitHubLink />
        </div>
      </footer>
      <Suspense fallback={null}>
        {open === 'settings' && <GameSettings onBack={() => setOpen(null)} />}
        {open === 'donors' && (
          <div className="ink-shade" data-game-scope="donors" data-layer="25">
            <section
              className="ink-paper ink-dialog library-changelog"
              role="dialog"
              aria-label={t('捐赠与支持者名单')}
              data-testid="store-donors-dialog"
            >
              <div className="ink-row">
                <h2>{t('捐赠致谢')}</h2>
                <Back onClick={() => setOpen(null)} />
              </div>
              <div className="ink-scroll" data-scroll="">
                <DonorWall variant="ink" showDonateCta={!isDesktopRuntime} />
              </div>
            </section>
          </div>
        )}
      </Suspense>
      {open === 'changelog' && (
        <div className="ink-shade" data-game-scope="changelog" data-layer="25">
          <section
            className="ink-paper ink-dialog library-changelog"
            role="dialog"
            aria-label={t('更新日志')}
            data-testid="store-changelog"
          >
            <div className="ink-row">
              <h2>{t('更新日志')}</h2>
              <Back onClick={() => setOpen(null)} />
            </div>
            <div className="ink-scroll" data-scroll="">
              {CHANGELOG.map((entry, index) => (
                <article key={entry.version}>
                  <h3>
                    <span>{t('版本 {version}', { version: entry.version })}</span>
                    <time dateTime={entry.date}>{entry.date}</time>
                    {index === 0 && <em>{t('最新')}</em>}
                  </h3>
                  <ul>
                    {entry.items.map((item) => (
                      <li key={item}>{t(item)}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </section>
        </div>
      )}
      {open === 'filters' && (
        <div className="ink-shade" data-game-scope="filters" data-layer="25">
          <section className="ink-paper ink-dialog library-filters" role="dialog" aria-label={t('筛选作品')}>
            <div className="ink-row">
              <h2>{t('筛选作品')}</h2>
              <Back keys="f" onClick={() => setOpen(null)} />
            </div>
            <div className="ink-scroll" data-scroll="">
              <h3>{t('分类')}</h3>
              <div>
                {ALL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    className="ink-btn"
                    aria-pressed={filter.category === cat.id}
                    onClick={() => setFilter((f) => ({ ...f, category: cat.id }))}
                  >
                    {t(cat.label)}
                    <small>
                      {cat.id === 'all'
                        ? facets.totalCount
                        : (facets.categories.find((c) => c.category === cat.id)?.count ?? 0)}
                    </small>
                  </button>
                ))}
              </div>
              <h3>{t('排序方式')}</h3>
              <div>
                {(
                  [
                    ['featured', t('推荐')],
                    ['recent', t('最近')],
                    ['scenes', t('规模')],
                    ['name', t('名称')],
                  ] as const
                ).map(([id, name]) => (
                  <button
                    className="ink-btn"
                    key={id}
                    aria-pressed={filter.sortBy === id}
                    onClick={() => setFilter((f) => ({ ...f, sortBy: id }))}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <h3>{t('数据源')}</h3>
              <div>
                <button
                  className="ink-btn"
                  aria-pressed={!filter.sourceIds.length}
                  onClick={() => setFilter((f) => ({ ...f, sourceIds: [] }))}
                >
                  {t('全部')}
                </button>
                {sources
                  .filter((s) => s.config.enabled)
                  .map((s) => (
                    <button
                      className="ink-btn"
                      key={s.config.id}
                      aria-pressed={filter.sourceIds.includes(s.config.id)}
                      onClick={() => toggleSourceChip(s.config.id)}
                    >
                      {s.config.name}
                      <small>{s.mods.length}</small>
                    </button>
                  ))}
                {!isDesktopRuntime && (
                  <a
                    href={JYX3_STEAM_WORKSHOP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ink-btn library-filter-steam-unavail"
                    title={t('网页版不可用，需要 Steam 版本；点击前往 Steam 创意工坊')}
                  >
                    <SteamIcon />
                    {t('Steam 创意工坊')}
                    <small>{t('不可用 · 需 Steam 版')}</small>
                    <ExternalLink aria-hidden="true" />
                  </a>
                )}
                <button
                  className="ink-back"
                  onClick={() => {
                    setOpen(null);
                    setSourceModalMode('add');
                  }}
                >
                  <Plus />
                  {t('添加数据源')}
                </button>
              </div>
            </div>
            <div className="ink-actions">
              <button className="ink-btn" onClick={resetFilters}>
                {t('重置')}
              </button>
              <button
                className="ink-primary"
                data-command="start"
                data-default
                onClick={() => setOpen(null)}
              >
                {t('查看')} {visibleItems.length} {t('部作品')}
              </button>
            </div>
          </section>
        </div>
      )}
      <Suspense fallback={null}>
      {open === 'handbook' && <HandbookModal onClose={() => setOpen(null)} />}
      {open === 'studio' && (
        <StudioShowcaseModal
          activeProjectName={activeProject ? editorMod.meta.name : null}
          onClose={() => setOpen(null)}
          onLaunchStudio={() => {
            setOpen(null);
            setAppMode('editor');
          }}
        />
      )}

      {sourceModalMode !== 'closed' && (
        <SourceManagerModal
          initialTab={sourceModalMode === 'add' ? 'add' : 'list'}
          onClose={() => setSourceModalMode('closed')}
        />
      )}

      {projectModalState.open && (
        <LocalProjectModal
          mode={projectModalState.mode}
          cloneSource={projectModalState.cloneSource}
          onClose={() => setProjectModalState({ open: false, mode: 'open' })}
        />
      )}

      {detailItem && (
        <ModDetailModal
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onLaunch={(it, target) => {
            setDetailItem(null);
            void handleLaunch(it, target);
          }}
          onCloneToLocal={(it) => {
            setDetailItem(null);
            openCloneModal(it);
          }}
          onDeleteLocal={(it) => {
            setPendingDeleteItem(it);
          }}
        />
      )}

      {open === 'saves' && (
        <SaveManagerModal modNameById={modNameById} onClose={() => setOpen(null)} />
      )}
      </Suspense>

      {confirmQuitApp && (
        <Confirm
          title={t('退出程序？')}
          risk
          yes={t('确认退出')}
          confirm={() => {
            setConfirmQuitApp(false);
            void exitDesktopApp();
          }}
          cancel={() => setConfirmQuitApp(false)}
        >
          {t('确定要退出《群侠传，启动！》吗？')}
        </Confirm>
      )}

      {pendingDeleteItem && (
        <DeleteLocalConfirmModal
          title={t('删除本地 MOD 工程')}
          targetName={pendingDeleteItem.entry.name}
          targetKindLabel={
            pendingDeleteItem.entry.projectPath
              ? t('本地磁盘工程')
              : pendingDeleteItem.entry.fsHandleKey
                ? t('本地授权目录工程')
                : t('浏览器本地工程')
          }
          localPath={
            pendingDeleteItem.entry.projectPath ||
            (pendingDeleteItem.entry.fsHandleKey
              ? pendingDeleteItem.entry.fsRelativePath
                ? `${pendingDeleteItem.sourceName}/${pendingDeleteItem.entry.fsRelativePath}`
                : t('{sourceName}（本地授权目录）', { sourceName: pendingDeleteItem.sourceName })
              : undefined)
          }
          supportsDeleteLocalFiles={Boolean(
            pendingDeleteItem.entry.projectPath || pendingDeleteItem.entry.fsHandleKey
          )}
          nonDiskNotice={t('该工程仅保存在浏览器本地数据库（IndexedDB）中，无本地磁盘文件；删除后无法恢复。')}
          busy={deletingLocal}
          onCancel={() => setPendingDeleteItem(null)}
          onConfirm={(opts) => handleConfirmDeleteLocalItem(pendingDeleteItem, opts)}
        />
      )}
    </div>
  );
};
