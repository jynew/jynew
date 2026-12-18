import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Lock,
  Mail,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  BookOpen,
  Star,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { getJyx2UiUrl, resolveImageAssetUrl } from '../../assets/jyx2Assets';
import openSourceSealImg from '../../assets/ink/open-source-seal.webp';
import { APP_META, getAppReleaseInfo } from '../../core/meta/appMeta';
import { setActiveModI18nContext } from '../../core/i18n';
import { localizeModDisplayFields } from '../../core/store/builtinModsMeta';
import {
  canEditStoreMod,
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
  getSteamProtocolWorkshopUrl,
  getWorkshopDownloadPercent,
  getWorkshopItemStatusBadge,
  isPlayableWorkshopEntry,
  JYX3_STEAM_STORE_URL,
  JYX3_STEAM_WORKSHOP_URL,
  STEAM_WORKSHOP_SORT_OPTIONS,
  STEAM_WORKSHOP_SOURCE_ID,
} from '../../core/store/steamWorkshop';
import {
  deleteLocalProject,
  readModPackageFromLocalEntry,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { openSteamExternalUrl } from '../../platform/steamWorkshop';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import { LocalProjectModal, type CloneSourcePayload } from './LocalProjectModal';
import { ModDetailModal } from './ModDetailModal';
import { SourceManagerModal } from './SourceManagerModal';
import { StudioShowcaseModal } from './StudioShowcaseModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { GitHubLink, SteamIcon, SteamLink, sampleId } from '../game/Ink';
import { isTauriRuntime } from '../../platform/storage';
import { KeyHint, Back } from '../game/controls/Controls';
import { useCommands } from '../game/controls/navigation';
import { GameSettings } from '../game/GameSettings';
import './library.css';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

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

const ModBannerVisual: React.FC<{ item: ResolvedStoreModItem }> = ({ item }) => {
  useLocale();
  const [imgFailed, setImgFailed] = useState(false);
  const { entry } = item;

  useEffect(() => {
    setImgFailed(false);
  }, [entry.coverUrl, entry.logoUrl]);

  const useLegacyLogoBackdrop =
    Boolean(entry.logoUrl) &&
    (!entry.coverUrl || entry.coverUrl.includes('Login/imagelogin1.png'));

  if (useLegacyLogoBackdrop && entry.logoUrl && !imgFailed) {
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
          src={resolveImageAssetUrl(entry.logoUrl)}
          alt={entry.name}
          onError={() => setImgFailed(true)}
          className="relative z-10 max-h-[62%] w-4/5 object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.95)]"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/25" />
      </div>
    );
  }

  if (entry.coverUrl && !imgFailed) {
    return (
      <div className="relative h-full w-full overflow-hidden bg-stone-950">
        <img
          src={resolveImageAssetUrl(entry.coverUrl)}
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
    launchModFromStore,
    setAppMode,
    pushToast,
  } = useGameStore();
  const {
    mod: editorMod,
    activeProject,
    loadProjectIntoEditor,
    setActiveProjectBinding,
  } = useEditorStore();

  const {
    sources,
    prefs,
    launchingKey,
    steamStatus,
    steamSort,
    steamHasMore,
    steamBusyItemId,
    toggleFavorite,
    recordPlayed,
    resolveModPackage,
    syncLocalWorkspace,
    refreshSource,
    removeSource,
    setLaunchingKey,
    syncSteamWorkshopSource,
    reconnectSteamWorkshop,
    setSteamSort,
    setSteamSearch,
    loadMoreSteamWorkshop,
    subscribeSteamItem,
  } = useModStore();

  const [filter, setFilter] = useState<ModStoreFilterState>(DEFAULT_MOD_STORE_FILTER);
  const [scopeTab, setScopeTab] = useState<'all' | 'local' | 'workshop'>('all');
  const [workshopSubscribedOnly, setWorkshopSubscribedOnly] = useState(false);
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

  const steamWorkshopSource = useMemo(
    () => sources.find((s) => s.config.id === STEAM_WORKSHOP_SOURCE_ID),
    [sources]
  );
  const workshopItems = useMemo(
    () => allItems.filter((it) => it.sourceKind === 'steam-workshop'),
    [allItems]
  );
  const nonWorkshopItems = useMemo(
    () => allItems.filter((it) => it.sourceKind !== 'steam-workshop'),
    [allItems]
  );

  const scopedItems = useMemo(() => {
    if (scopeTab === 'workshop') {
      return workshopSubscribedOnly
        ? workshopItems.filter((it) => Boolean(it.entry.steamWorkshop?.subscribed || it.entry.steamWorkshop?.installed))
        : workshopItems;
    }
    if (scopeTab === 'local') {
      return nonWorkshopItems;
    }
    return allItems;
  }, [scopeTab, workshopSubscribedOnly, workshopItems, nonWorkshopItems, allItems]);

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
    filter.withSavesOnly ||
    (scopeTab === 'workshop' && workshopSubscribedOnly);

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

  const handleLaunch = async (item: ResolvedStoreModItem, target: 'title' | 'editor' = 'title') => {
    if (launchingKey) return;

    if (target === 'editor' && !canEditStoreMod(item)) {
      openCloneModal(item);
      return;
    }

    setLaunchingKey(item.key);
    try {
      if (target === 'editor') {
        const loaded = await readModPackageFromLocalEntry(item.entry);
        recordPlayed(item.entry.id);
        loadProjectIntoEditor(loaded.mod, loaded.binding);
        launchModFromStore(loaded.mod, 'editor', {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          writable: true,
          binding: loaded.binding,
        });
      } else {
        const pkg = await resolveModPackage(item, { forPlay: true });
        recordPlayed(item.entry.id);
        const localBinding = item.entry.projectPath
          ? {
              backend: 'disk-path' as const,
              projectPath: item.entry.projectPath,
              modId: pkg.meta.id,
              format:
                item.entry.projectFormat === 'single-file'
                  ? ('single-file' as const)
                  : ('directory' as const),
              clonedFrom: item.entry.clonedFrom,
            }
          : item.entry.fsHandleKey
            ? {
                backend: 'fs-handle' as const,
                handleKey: item.entry.fsHandleKey,
                dirName: item.sourceName,
                relativePath: item.entry.fsRelativePath || undefined,
                modId: pkg.meta.id,
                format: 'directory' as const,
                clonedFrom: item.entry.clonedFrom,
              }
            : item.sourceKind === 'local'
              ? {
                  backend: 'browser-idb' as const,
                  modId: pkg.meta.id,
                  format: 'storage' as const,
                  clonedFrom: item.entry.clonedFrom,
                }
              : undefined;
        setActiveModAssetContext(localBinding ?? null, pkg.meta.id);
        await setActiveModI18nContext(pkg.meta.id, pkg.locales);
        launchModFromStore(pkg, 'title', {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          writable: item.entry.writable,
          binding: localBinding,
        });
      }
    } catch (err) {
      pushToast(t('载入失败: {message}', { message: (err as Error).message }), 'warn');
    } finally {
      setLaunchingKey(null);
    }
  };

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
        const res = await deleteLocalProject(
          {
            backend: 'disk-path',
            projectPath: entry.projectPath,
            modId: entry.id,
            format: entry.projectFormat === 'single-file' ? 'single-file' : 'directory',
          },
          { deleteDiskFiles }
        );
        if (!res.ok) {
          pushToast(res.error || t('删除失败'), 'warn');
          return;
        }
        clearMatchingActiveProject();
        if (item.sourceKind === 'local-dir') {
          const srcState = sources.find((s) => s.config.id === item.sourceId);
          const isSingleRootDir =
            srcState?.config.localPath?.toLowerCase() === entry.projectPath.toLowerCase();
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
    setWorkshopSubscribedOnly(false);
  };

  const handleWorkshopSubscribeQuick = async (item: ResolvedStoreModItem) => {
    const ws = item.entry.steamWorkshop;
    if (!ws) return;
    const res = await subscribeSteamItem(ws.publishedFileId);
    if (res.ok) {
      pushToast(res.message || t('已向 Steam 发起订阅与下载'), 'success');
    } else if (res.openUrl) {
      pushToast(res.message || t('正在打开 Steam 创意工坊页面'), 'info');
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(res.message || t('订阅失败'), 'warn');
    }
  };

  const handleOpenWorkshopHome = () => {
    void openSteamExternalUrl(
      steamStatus?.sdkConnected ? JYX3_STEAM_WORKSHOP_URL : getSteamProtocolWorkshopUrl(),
      Boolean(steamStatus?.sdkConnected)
    );
  };

  const [open, setOpen] = useState<'filters' | 'studio' | 'settings' | null>(null);
  const [currentKey, setCurrentKey] = useState('');
  const current = visibleItems.find((i) => i.key === currentKey) ?? visibleItems[0];
  const workshopLoading = steamWorkshopSource?.status === 'loading';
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
          <GitHubLink />
          {!isDesktopRuntime ? (
            <SteamLink />
          ) : (
            <button
              type="button"
              data-testid="header-steam-workshop-btn"
              className="ink-back library-steam-header-btn"
              aria-pressed={scopeTab === 'workshop'}
              title={
                steamStatus?.message ||
                t('Steam 创意工坊数据源（点击切换至创意工坊视图）')
              }
              onClick={() => setScopeTab((prev) => (prev === 'workshop' ? 'all' : 'workshop'))}
            >
              <SteamIcon />
              {t('创意工坊')}
              <span
                className={`library-steam-dot ${steamStatus?.sdkConnected ? 'online' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}
          <button data-command="view" className="ink-back" onClick={() => setOpen('studio')}>
            <Wrench />
            {t('制作工具')}
          </button>
          <button
            type="button"
            data-testid="header-source-settings-btn"
            className="ink-back"
            onClick={() => setSourceModalMode('list')}
          >
            <Database />
            {t('数据源设置')}{hasSourceError && <i title={t('数据源异常或需要授权')} />}
          </button>
          <button
            data-command="start"
            data-key="o"
            className="ink-back"
            onClick={() => setOpen('settings')}
          >
            <Settings />
            {t('游戏设置')}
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
        </div>
      </header>
      <main className="library-main">
        <div className="library-toolbar">
          <div className="library-toolbar-left">
            {(!isDesktopRuntime || steamWorkshopSource?.config.enabled) && (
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
                      ? t('查看 Steam 创意工坊作品')
                      : t('网页版不可用，需要 Steam 版本；点击查看并跳转 Steam 创意工坊')
                  }
                  onClick={() => setScopeTab('workshop')}
                >
                  <SteamIcon />
                  {isDesktopRuntime ? (
                    <>
                      {t('创意工坊')} <small>{workshopItems.length}</small>
                    </>
                  ) : (
                    <>
                      {t('Steam 创意工坊')}
                      <span className="library-tab-unavail">{t('不可用')}</span>
                    </>
                  )}
                </button>
              </div>
            )}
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
            <span className="library-count" aria-live="polite">
              {visibleItems.length} / {allItems.length} {t('部作品')}
            </span>
            <label className="library-search">
              <Search />
              <input
                ref={searchInputRef}
                value={filter.query}
                placeholder={scopeTab === 'workshop' ? t('搜索 Steam 创意工坊') : t('搜索 MOD')}
                aria-label={t('搜索 MOD')}
                onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    if (isDesktopRuntime && scopeTab === 'workshop') {
                      void setSteamSearch(filter.query);
                    }
                    launchRef.current?.focus();
                  }
                }}
              />
              {filter.query ? (
                <button
                  type="button"
                  aria-label={t('清空搜索')}
                  onClick={() => {
                    setFilter((f) => ({ ...f, query: '' }));
                    if (isDesktopRuntime && scopeTab === 'workshop') {
                      void setSteamSearch('');
                    }
                  }}
                >
                  <X />
                </button>
              ) : (
                <KeyHint keyName="/" />
              )}
            </label>
          </div>
        </div>

        {isDesktopRuntime && scopeTab === 'workshop' && (
          <div className="library-steam-bar" data-testid="steam-workshop-bar">
            <div className="library-steam-bar-left">
              <span className="library-steam-state" title={steamStatus?.message}>
                <span
                  className={`library-steam-dot ${steamStatus?.sdkConnected ? 'online' : ''}`}
                  aria-hidden="true"
                />
                {steamStatus?.sdkConnected
                  ? t('Steam 已直连 · 订阅 {subscribedCount}', { subscribedCount: steamStatus.subscribedCount })
                  : t('未连接 Steam 客户端')}
              </span>
              <div className="library-steam-bar-actions">
                {!steamStatus?.sdkConnected && (
                  <button
                    type="button"
                    disabled={workshopLoading}
                    onClick={async () => {
                      const st = await reconnectSteamWorkshop();
                      pushToast(
                        st?.sdkConnected
                          ? t('已直连 Steam 客户端')
                          : t('未检测到运行中的 Steam，已刷新工坊目录'),
                        st?.sdkConnected ? 'success' : 'info'
                      );
                    }}
                  >
                    {t('重连')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={workshopLoading}
                  title={t('同步 Steam 创意工坊')}
                  onClick={() => void syncSteamWorkshopSource({ page: 1, append: false })}
                >
                  <RefreshCw className={workshopLoading ? 'animate-spin' : ''} />
                  {t('同步')}
                </button>
                <button
                  type="button"
                  title={t('在 Steam 中打开创意工坊主页')}
                  onClick={handleOpenWorkshopHome}
                >
                  <ExternalLink />
                  {t('工坊')}
                </button>
              </div>
            </div>
            <div className="library-steam-chips">
              {STEAM_WORKSHOP_SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={steamSort === opt.id}
                  disabled={workshopLoading}
                  onClick={() => void setSteamSort(opt.id)}
                >
                  {t(opt.label)}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={workshopSubscribedOnly}
                onClick={() => setWorkshopSubscribedOnly((v) => !v)}
              >
                {t('仅已订阅')}
              </button>
            </div>
          </div>
        )}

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
              const wsPct = getWorkshopDownloadPercent(ws);
              const wsBusy = Boolean(ws && steamBusyItemId === ws.publishedFileId);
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
                    <span
                      className={`library-origin-badge origin-${originBadge.tone}`}
                      data-testid="mod-origin-badge"
                      title={t('数据来源：{label}（{sourceName}）', { label: originBadge.label, sourceName: it.sourceName })}
                    >
                      {it.sourceKind === 'steam-workshop' ? (
                        <SteamIcon />
                      ) : it.sourceKind === 'remote' ? (
                        <Globe aria-hidden="true" />
                      ) : it.sourceKind === 'builtin' ? (
                        <Layers aria-hidden="true" />
                      ) : it.sourceKind === 'local-dir' ? (
                        <FolderOpen aria-hidden="true" />
                      ) : (
                        <HardDrive aria-hidden="true" />
                      )}
                      <b>{originBadge.originLabel}</b>
                      <i aria-hidden="true">·</i>
                      <span>{originBadge.detailLabel}</span>
                    </span>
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
                      {itemEntry.author} · {t(it.sourceName)}
                    </small>
                    <p className="library-card-desc">
                      {itemEntry.stats &&
                      (!itemEntry.subtitle || /^\d+\s*场景\s*·\s*\d+\s*人物\s*·\s*\d+\s*武学$/.test(itemEntry.subtitle))
                        ? t('{scenes} 场景 · {characters} 人物 · {skills} 武学', itemEntry.stats)
                        : itemEntry.subtitle || itemEntry.description}
                    </p>
                  </div>

                  <div className="library-card-actions">
                    <button
                      type="button"
                      data-command={isCurrent ? 'alt' : undefined}
                      data-key={isCurrent ? 'i' : undefined}
                      className="ink-back library-card-detail-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCurrentKey(it.key);
                        setDetailItem(it);
                      }}
                      onFocus={() => setCurrentKey(it.key)}
                    >
                      {t('详情')}
                    </button>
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
                    ) : ws && (ws.downloading || ws.downloadPending) ? (
                      <button
                        ref={bindPrimaryRef}
                        type="button"
                        data-default={idx === 0 ? '' : undefined}
                        className="ink-primary"
                        disabled={workshopLoading}
                        onClick={(e) => {
                          e.stopPropagation();
                          setCurrentKey(it.key);
                          void syncSteamWorkshopSource({ page: 1, append: false });
                        }}
                        onFocus={() => setCurrentKey(it.key)}
                      >
                        <Loader2 className="animate-spin" />
                        {wsPct !== null && wsPct > 0 ? t('下载中 {wsPct}%', { wsPct }) : t('刷新进度')}
                      </button>
                    ) : ws && !ws.installed ? (
                      <button
                        ref={bindPrimaryRef}
                        type="button"
                        data-default={idx === 0 ? '' : undefined}
                        className="ink-primary"
                        disabled={wsBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setCurrentKey(it.key);
                          void handleWorkshopSubscribeQuick(it);
                        }}
                        onFocus={() => setCurrentKey(it.key)}
                      >
                        {wsBusy ? <Loader2 className="animate-spin" /> : <Download />}
                        {steamStatus?.sdkConnected ? t('订阅下载') : t('Steam 订阅')}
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

            {isDesktopRuntime && scopeTab === 'workshop' && steamHasMore && !workshopSubscribedOnly && (
              <div className="library-grid-more">
                <button
                  type="button"
                  className="ink-btn library-ws-loadmore"
                  disabled={workshopLoading}
                  onClick={() => void loadMoreSteamWorkshop()}
                >
                  {workshopLoading ? <Loader2 className="animate-spin" /> : <Plus />}
                  {t('加载更多 Steam 创意工坊作品')}
                </button>
              </div>
            )}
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
          <a
            href={APP_META.contactMailto}
            className="library-footer-contact"
            title={t('发送邮件联系我们：{contactEmail}', { contactEmail: APP_META.contactEmail })}
          >
            <Mail aria-hidden="true" />
            <span>{t('联系我们：')}{APP_META.contactEmail}</span>
          </a>
          <i aria-hidden="true">·</i>
          <a href={APP_META.issuesUrl} target="_blank" rel="noopener noreferrer">
            {t('问题反馈')}
          </a>
        </div>
      </footer>
      {open === 'settings' && <GameSettings onBack={() => setOpen(null)} />}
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
