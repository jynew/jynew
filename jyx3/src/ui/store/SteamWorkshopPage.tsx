import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Flame,
  Heart,
  HeartOff,
  Loader2,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  ThumbsUp,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  readModPackageFromLocalEntry,
  resolveStoreEntryAssetUrl,
} from '../../platform/localWorkspace';
import { t } from '../../core/i18n';
import type { ModCatalogEntry, ResolvedStoreModItem } from '../../core/store/modSourceSchema';
import {
  describeWorkshopActionFailure,
  describeWorkshopQueryError,
  formatSteamCount,
  getSteamProtocolWorkshopItemUrl,
  getSteamProtocolWorkshopUrl,
  getWorkshopDownloadPercent,
  getWorkshopItemStatusBadge,
  getWorkshopRatingPercent,
  getWorkshopVisibilityBadge,
  isLikelyLegacyWorkshopItem,
  isPlayableWorkshopEntry,
  JYX3_STEAM_WORKSHOP_URL,
  JYX3_WORKSHOP_COMPAT_TAG,
  STEAM_WORKSHOP_SORT_OPTIONS,
  STEAM_WORKSHOP_SOURCE_ID,
  STEAM_WORKSHOP_TREND_DAYS,
  type SteamPublishVisibility,
  type SteamWorkshopSort,
  type SteamWorkshopUserList,
} from '../../core/store/steamWorkshop';
import { openSteamExternalUrl } from '../../platform/steamWorkshop';
import { useGameStore } from '../../store/gameStore';
import { useModStore } from '../../store/modStore';
import {
  useWorkshopStore,
  WORKSHOP_HOME_SHELVES,
  type WorkshopListState,
} from '../../store/workshopStore';
import { LanguageSwitcher } from '../common/LanguageSwitcher';
import { useLocale } from '../common/useI18n';
import { KeyHint } from '../game/controls/Controls';
import { useCommands } from '../game/controls/navigation';
import { SteamIcon } from '../game/Ink';
import { LocalProjectModal } from './LocalProjectModal';
import { ModDetailModal } from './ModDetailModal';
import { SteamWorkshopManageModal } from './SteamWorkshopManageModal';
import { SteamWorkshopPublishModal } from '../editor/SteamWorkshopPublishModal';
import { useStoreModLaunch } from './useStoreModLaunch';
import './library.css';
import './workshop.css';

type WorkshopTab = 'home' | 'browse' | 'library' | 'user';

const USER_LISTS: ReadonlyArray<{ id: SteamWorkshopUserList; label: string }> = [
  { id: 'favorited', label: '我的收藏' },
  { id: 'published', label: '我发布的' },
  { id: 'voted', label: '我的好评' },
];

/**
 * Overlays the library's live subscription / download state onto a query result, since the
 * library (kept fresh by the download watcher) is newer than any page fetched earlier.
 */
function overlayLibraryState(
  entry: ModCatalogEntry,
  library: Map<string, ModCatalogEntry>,
  libraryReady: boolean
): ModCatalogEntry {
  const ws = entry.steamWorkshop;
  if (!ws) return entry;
  const local = library.get(ws.publishedFileId);
  if (local?.steamWorkshop) {
    const lw = local.steamWorkshop;
    const mergedTags = Array.from(new Set([...(local.tags ?? []), ...(entry.tags ?? [])]));
    const localAuthor =
      local.author && local.author !== t('Steam 创意工坊作者') ? local.author : undefined;
    return {
      ...entry,
      id: local.id,
      version: local.version && local.version !== 'Workshop' ? local.version : entry.version,
      author: localAuthor ?? entry.author,
      tags: mergedTags,
      category: local.category !== 'community' ? local.category : entry.category,
      coverUrl: entry.coverUrl || local.coverUrl,
      logoUrl: entry.logoUrl || local.logoUrl,
      protected: local.protected ?? entry.protected,
      projectPath: local.projectPath,
      projectFormat: local.projectFormat,
      featured: local.featured,
      steamWorkshop: {
        ...ws,
        subscribed: lw.subscribed,
        installed: lw.installed,
        downloading: lw.downloading,
        downloadPending: lw.downloadPending,
        needsUpdate: lw.needsUpdate,
        downloadBytes: lw.downloadBytes,
        downloadTotalBytes: lw.downloadTotalBytes,
        installDir: lw.installDir,
        compatibility: lw.compatibility,
        visibility: ws.visibility ?? lw.visibility,
        ownerSteamId: ws.ownerSteamId ?? lw.ownerSteamId,
      },
    };
  }
  if (libraryReady && (ws.subscribed || ws.installed)) {
    // Not in a fresh library: unsubscribed since this page was fetched.
    return {
      ...entry,
      projectPath: undefined,
      steamWorkshop: { ...ws, subscribed: false, installed: false, downloading: false, downloadPending: false },
    };
  }
  return entry;
}

const WorkshopCover: React.FC<{ entry: ModCatalogEntry; className?: string }> = ({ entry, className }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [entry.coverUrl]);
  if (entry.coverUrl && !failed) {
    return (
      <img
        src={resolveStoreEntryAssetUrl(entry, entry.coverUrl)}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }
  return (
    <div className={`workshop-cover-fallback ${className ?? ''}`}>
      <span className="jyx2-font-lishu">{entry.name}</span>
    </div>
  );
};

interface CardProps {
  item: ResolvedStoreModItem;
  busy: boolean;
  launching: boolean;
  sdkConnected: boolean;
  manageMode?: 'published' | 'favorited' | 'library';
  onOpen: (item: ResolvedStoreModItem) => void;
  onPlay: (item: ResolvedStoreModItem) => void;
  onSubscribe: (item: ResolvedStoreModItem) => void;
  onManage?: (item: ResolvedStoreModItem) => void;
  onUnfavorite?: (item: ResolvedStoreModItem) => void;
  onUpdateSubscribed?: (item: ResolvedStoreModItem) => void;
  onUnsubscribe?: (item: ResolvedStoreModItem) => void;
}

const WorkshopCard: React.FC<CardProps> = ({
  item,
  busy,
  launching,
  sdkConnected,
  manageMode,
  onOpen,
  onPlay,
  onSubscribe,
  onManage,
  onUnfavorite,
  onUpdateSubscribed,
  onUnsubscribe,
}) => {
  const { entry } = item;
  const ws = entry.steamWorkshop!;
  const badge = getWorkshopItemStatusBadge(ws);
  const visBadge = manageMode === 'published' ? getWorkshopVisibilityBadge(ws.visibility) : null;
  const pct = getWorkshopDownloadPercent(ws);
  const rating = getWorkshopRatingPercent(ws);
  const playable = isPlayableWorkshopEntry(entry);
  const legacy = isLikelyLegacyWorkshopItem(ws);

  return (
    <article className="library-card workshop-card" data-origin="steam" data-legacy={legacy ? 'true' : undefined}>
      <div className="library-card-cover">
        <button
          type="button"
          className="library-card-cover-btn"
          aria-label={t('查看 {name} 详情', { name: entry.name })}
          onClick={() => onOpen(item)}
        >
          <WorkshopCover entry={entry} className="library-card-cover-img h-full w-full object-cover" />
        </button>
        <span className={`library-cover-badge tone-${badge.tone}`}>
          <SteamIcon />
          {badge.label}
        </span>
        {visBadge && (
          <span className={`workshop-vis-pill workshop-card-vis vis-${visBadge.tone}`}>
            {visBadge.label}
          </span>
        )}
        {pct !== null && (
          <span className="workshop-progress" aria-hidden="true">
            <i style={{ width: `${Math.max(pct, 4)}%` }} />
          </span>
        )}
      </div>
      <div className="library-card-body">
        <div className="library-card-head">
          <h3 title={entry.name}>{entry.name}</h3>
        </div>
        <small className="library-card-meta workshop-card-stats">
          <span title={entry.author}>{entry.author}</span>
          {ws.subscriptions ? (
            <span title={t('订阅数')}>
              <Users aria-hidden="true" />
              {formatSteamCount(ws.subscriptions)}
            </span>
          ) : null}
          {rating !== null ? (
            <span title={t('好评率')}>
              <ThumbsUp aria-hidden="true" />
              {rating}%
            </span>
          ) : null}
        </small>
        <p className="library-card-desc">{entry.description}</p>
      </div>
      <div className="library-card-actions">
        <button type="button" className="ink-back library-card-detail-btn" onClick={() => onOpen(item)}>
          {t('详情')}
        </button>
        {manageMode === 'published' && onManage && (
          <button
            type="button"
            className="ink-btn"
            data-testid={`workshop-manage-btn-${ws.publishedFileId}`}
            onClick={() => onManage(item)}
          >
            <SlidersHorizontal />
            {t('管理')}
          </button>
        )}
        {manageMode === 'favorited' && onUnfavorite && (
          <button
            type="button"
            className="ink-back"
            disabled={busy}
            title={t('取消 Steam 收藏')}
            onClick={() => onUnfavorite(item)}
          >
            <HeartOff />
            {t('取消收藏')}
          </button>
        )}
        {manageMode === 'library' && ws.needsUpdate && onUpdateSubscribed && (
          <button
            type="button"
            className="ink-btn"
            disabled={busy || ws.downloading}
            onClick={() => onUpdateSubscribed(item)}
          >
            <RefreshCw />
            {t('更新')}
          </button>
        )}
        {manageMode === 'library' && ws.subscribed && onUnsubscribe && (
          <button
            type="button"
            className="ink-back"
            disabled={busy}
            title={t('取消订阅')}
            onClick={() => onUnsubscribe(item)}
          >
            {t('退订')}
          </button>
        )}
        {playable ? (
          <button type="button" className="ink-primary" disabled={launching} onClick={() => onPlay(item)}>
            {launching ? <Loader2 className="animate-spin" /> : <Play />}
            {t('进入游戏')}
          </button>
        ) : ws.downloading || ws.downloadPending ? (
          <button type="button" className="ink-primary" disabled>
            <Loader2 className="animate-spin" />
            {pct !== null && pct > 0 ? t('下载中 {wsPct}%', { wsPct: pct }) : t('等待下载')}
          </button>
        ) : !ws.subscribed && !ws.installed ? (
          <button
            type="button"
            className={legacy ? 'ink-btn' : 'ink-primary'}
            disabled={busy}
            onClick={() => (legacy ? onOpen(item) : onSubscribe(item))}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Download />}
            {sdkConnected ? t('订阅下载') : t('Steam 订阅')}
          </button>
        ) : (
          <button
            type="button"
            className="ink-btn"
            onClick={() =>
              void openSteamExternalUrl(
                sdkConnected ? ws.workshopUrl : getSteamProtocolWorkshopItemUrl(ws.publishedFileId),
                sdkConnected
              )
            }
          >
            <ExternalLink />
            {t('Steam 查看')}
          </button>
        )}
      </div>
    </article>
  );
};

const Pagination: React.FC<{
  list: WorkshopListState;
  onPage: (page: number) => void;
}> = ({ list, onPage }) => {
  const { page, totalPages, hasMore, loading } = list;
  if (page <= 1 && !hasMore) return null;
  const last = totalPages ?? (hasMore ? page + 1 : page);
  const windowStart = Math.max(1, Math.min(page - 2, last - 4));
  const pages: number[] = [];
  for (let p = windowStart; p <= Math.min(last, windowStart + 4); p++) pages.push(p);
  return (
    <nav className="workshop-pagination" aria-label={t('分页')}>
      <button type="button" className="library-chip" disabled={loading || page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft />
        {t('上一页')}
      </button>
      {pages[0] > 1 && (
        <>
          <button type="button" className="library-chip" disabled={loading} onClick={() => onPage(1)}>
            1
          </button>
          {pages[0] > 2 && <span className="workshop-pagination-gap">…</span>}
        </>
      )}
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          className="library-chip"
          aria-pressed={p === page}
          aria-current={p === page ? 'page' : undefined}
          disabled={loading}
          onClick={() => p !== page && onPage(p)}
        >
          {p}
        </button>
      ))}
      {totalPages && pages[pages.length - 1] < totalPages && (
        <>
          {pages[pages.length - 1] < totalPages - 1 && <span className="workshop-pagination-gap">…</span>}
          <button type="button" className="library-chip" disabled={loading} onClick={() => onPage(totalPages)}>
            {totalPages}
          </button>
        </>
      )}
      <button
        type="button"
        className="library-chip"
        disabled={loading || !(totalPages ? page < totalPages : hasMore)}
        onClick={() => onPage(page + 1)}
      >
        {t('下一页')}
        <ChevronRight />
      </button>
    </nav>
  );
};

export const SteamWorkshopPage: React.FC = () => {
  useLocale();
  const setAppMode = useGameStore((s) => s.setAppMode);
  const pushToast = useGameStore((s) => s.pushToast);
  const saves = useGameStore((s) => s.saves);

  const sources = useModStore((s) => s.sources);
  const prefs = useModStore((s) => s.prefs);
  const steamStatus = useModStore((s) => s.steamStatus);
  const steamBusyItemId = useModStore((s) => s.steamBusyItemId);
  const syncLibrary = useModStore((s) => s.syncSteamWorkshopSource);
  const reconnect = useModStore((s) => s.reconnectSteamWorkshop);
  const subscribe = useModStore((s) => s.subscribeSteamItem);
  const unsubscribe = useModStore((s) => s.unsubscribeSteamItem);
  const downloadItem = useModStore((s) => s.downloadSteamItem);

  const ws = useWorkshopStore();

  const [tab, setTab] = useState<WorkshopTab>('home');
  const [searchText, setSearchText] = useState(ws.browseQuery.search);
  const [heroIndex, setHeroIndex] = useState(0);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [cloneItem, setCloneItem] = useState<ResolvedStoreModItem | null>(null);
  const [manageKey, setManageKey] = useState<string | null>(null);
  const [publishPickerOpen, setPublishPickerOpen] = useState(false);
  const [publishModalData, setPublishModalData] = useState<{
    mod: ModPackage;
    projectPath: string;
    publishedFileId?: string;
    visibility?: SteamPublishVisibility;
  } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { launch, launchingKey } = useStoreModLaunch((item) => setCloneItem(item));

  const librarySource = sources.find((s) => s.config.id === STEAM_WORKSHOP_SOURCE_ID);
  const libraryEntries = useMemo(() => librarySource?.mods ?? [], [librarySource]);
  const libraryReady = librarySource?.status === 'ready';
  const libraryById = useMemo(
    () => new Map(libraryEntries.map((e) => [e.steamWorkshop?.publishedFileId ?? e.id, e])),
    [libraryEntries]
  );
  const sdkConnected = Boolean(steamStatus?.sdkConnected || ws.sdkConnected);

  const saveCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const sv of saves) counts[sv.modId] = (counts[sv.modId] ?? 0) + 1;
    return counts;
  }, [saves]);

  const toItem = (raw: ModCatalogEntry): ResolvedStoreModItem => {
    const entry = overlayLibraryState(raw, libraryById, libraryReady);
    return {
      key: `${STEAM_WORKSHOP_SOURCE_ID}::${entry.steamWorkshop?.publishedFileId ?? entry.id}`,
      sourceId: STEAM_WORKSHOP_SOURCE_ID,
      sourceName: librarySource?.config.name ?? t('Steam 创意工坊'),
      sourceKind: 'steam-workshop',
      entry,
      isFavorite: prefs.favorites.includes(entry.id),
      saveCount: saveCounts[entry.id] ?? 0,
      lastPlayedAt: prefs.recentPlayed[entry.id],
    };
  };

  // Library first (so the detail modal always sees live state), then every loaded list.
  const allKnownItems = useMemo(() => {
    const map = new Map<string, ResolvedStoreModItem>();
    const lists = [
      libraryEntries,
      ...Object.values(ws.shelves).map((s) => s.entries),
      ws.browse.entries,
      ws.user.entries,
    ];
    for (const list of lists) {
      for (const entry of list) {
        const item = toItem(entry);
        if (!map.has(item.key)) map.set(item.key, item);
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryEntries, ws.shelves, ws.browse.entries, ws.user.entries, libraryReady, prefs, saveCounts]);
  const detailItem = detailKey ? allKnownItems.get(detailKey) ?? null : null;
  // The author's own list comes from Steam with the item's visibility; library entries
  // (Web API) do not have it, so prefer the former for the manage dialog.
  const manageItem = useMemo(() => {
    if (!manageKey) return null;
    const own = ws.user.entries.map(toItem).find((item) => item.key === manageKey);
    return own ?? allKnownItems.get(manageKey) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manageKey, ws.user.entries, allKnownItems]);

  const localPublishCandidates = useMemo(() => {
    const out: ModCatalogEntry[] = [];
    const seen = new Set<string>();
    for (const src of sources) {
      if (src.config.kind !== 'local' && src.config.kind !== 'local-dir') continue;
      for (const m of src.mods) {
        if (!m.projectPath) continue;
        const norm = m.projectPath.toLowerCase();
        if (seen.has(norm)) continue;
        seen.add(norm);
        out.push(m);
      }
    }
    return out;
  }, [sources]);

  useEffect(() => {
    void syncLibrary();
    void ws.loadHome();
    // Returning from the Steam overlay / browser after subscribing there: pick up the change.
    let last = 0;
    const onFocus = () => {
      if (Date.now() - last < 5000) return;
      last = Date.now();
      void syncLibrary();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const heroItems = useMemo(
    () => ws.shelves.trend.entries.filter((e) => e.coverUrl).slice(0, 5),
    [ws.shelves.trend.entries]
  );
  useEffect(() => {
    if (heroItems.length < 2 || tab !== 'home') return;
    const timer = setInterval(() => setHeroIndex((i) => (i + 1) % heroItems.length), 8000);
    return () => clearInterval(timer);
  }, [heroItems.length, tab]);
  const hero = heroItems.length ? toItem(heroItems[heroIndex % heroItems.length]) : null;

  const goBack = () => setAppMode('store');

  useCommands('workshop', (cmd, _device, key) => {
    if (key === '/') {
      searchRef.current?.focus();
      return true;
    }
    if (cmd === 'back' && !detailKey && !cloneItem && !manageKey && !publishModalData && !publishPickerOpen) {
      if (document.activeElement === searchRef.current) {
        searchRef.current?.blur();
      } else {
        goBack();
      }
      return true;
    }
    return false;
  });

  const openBrowse = (patch: { sort?: SteamWorkshopSort; trendDays?: number; search?: string; tags?: string[] }) => {
    setTab('browse');
    if (patch.search !== undefined) setSearchText(patch.search);
    void ws.setBrowseQuery(patch);
  };

  const submitSearch = () => {
    const search = searchText.trim();
    openBrowse({ search, sort: search ? 'relevance' : ws.browseQuery.sort === 'relevance' ? 'trend' : ws.browseQuery.sort });
  };

  const switchTab = (next: WorkshopTab) => {
    setTab(next);
    if (next === 'browse' && !ws.browse.loadedAt && !ws.browse.loading) void ws.loadBrowsePage(1);
    if (next === 'user' && !ws.user.loadedAt && !ws.user.loading) void ws.loadUserList(ws.userList);
    if (next === 'library') void syncLibrary();
  };

  const handleSubscribe = async (item: ResolvedStoreModItem) => {
    const id = item.entry.steamWorkshop?.publishedFileId;
    if (!id) return;
    const res = await subscribe(id);
    const failure = res.ok ? null : describeWorkshopActionFailure(res);
    if (res.ok) {
      pushToast(t('已向 Steam 发起订阅并开始下载，完成后会出现在「全部」作品中'), 'success');
    } else if (failure) {
      pushToast(failure, 'warn');
    } else if (res.openUrl) {
      pushToast(t('正在打开 Steam 创意工坊页面进行订阅'), 'info');
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(t('订阅失败'), 'warn');
    }
  };

  const handleReconnect = async () => {
    const st = await reconnect();
    pushToast(st?.sdkConnected ? t('已直连 Steam 客户端') : t('未检测到运行中的 Steam，已刷新工坊目录'), st?.sdkConnected ? 'success' : 'info');
    if (st?.sdkConnected) void ws.loadHome(true);
  };

  const handleUnfavorite = async (item: ResolvedStoreModItem) => {
    const id = item.entry.steamWorkshop?.publishedFileId;
    if (!id) return;
    const ok = await ws.favorite(id, false);
    pushToast(ok ? t('已取消 Steam 收藏') : t('操作失败，请检查 Steam 客户端连接'), ok ? 'info' : 'warn');
  };

  const handleUpdateSubscribed = async (item: ResolvedStoreModItem) => {
    const id = item.entry.steamWorkshop?.publishedFileId;
    if (!id) return;
    const res = await downloadItem(id);
    pushToast(res.ok ? t('已触发更新下载') : t('更新请求失败'), res.ok ? 'success' : 'warn');
  };

  const handleUnsubscribe = async (item: ResolvedStoreModItem) => {
    const id = item.entry.steamWorkshop?.publishedFileId;
    if (!id) return;
    const res = await unsubscribe(id);
    const failure = res.ok ? null : describeWorkshopActionFailure(res);
    if (res.ok) {
      pushToast(t('已取消订阅'), 'info');
    } else if (failure) {
      pushToast(failure, 'warn');
    } else if (res.openUrl) {
      void openSteamExternalUrl(res.openUrl, false);
    } else {
      pushToast(t('取消订阅失败'), 'warn');
    }
  };

  const openLocalProjectForPublish = async (entry: ModCatalogEntry) => {
    if (!entry.projectPath) return;
    try {
      const loaded = await readModPackageFromLocalEntry(entry);
      setPublishPickerOpen(false);
      setPublishModalData({
        mod: loaded.mod,
        projectPath: entry.projectPath,
      });
    } catch (err) {
      pushToast(t('读取本地工程失败: {message}', { message: (err as Error).message }), 'warn');
    }
  };

  const handlePublishLocalClick = () => {
    if (localPublishCandidates.length === 0) {
      pushToast(t('未检测到本地磁盘 MOD 工程，请先在侠启Studio 创建或保存本地工程'), 'info');
      setAppMode('editor');
      return;
    }
    if (localPublishCandidates.length === 1) {
      void openLocalProjectForPublish(localPublishCandidates[0]);
      return;
    }
    setPublishPickerOpen(true);
  };

  const renderGrid = (
    entries: ModCatalogEntry[],
    testId: string,
    manageMode?: 'published' | 'favorited' | 'library'
  ) => (
    <div className="library-grid workshop-grid" data-testid={testId}>
      {entries.map((raw) => {
        const item = toItem(raw);
        return (
          <WorkshopCard
            key={item.key}
            item={item}
            busy={steamBusyItemId === item.entry.steamWorkshop?.publishedFileId}
            launching={launchingKey === item.key}
            sdkConnected={sdkConnected}
            manageMode={manageMode}
            onOpen={(it) => setDetailKey(it.key)}
            onPlay={(it) => void launch(it, 'title')}
            onSubscribe={(it) => void handleSubscribe(it)}
            onManage={(it) => setManageKey(it.key)}
            onUnfavorite={(it) => void handleUnfavorite(it)}
            onUpdateSubscribed={(it) => void handleUpdateSubscribed(it)}
            onUnsubscribe={(it) => void handleUnsubscribe(it)}
          />
        );
      })}
    </div>
  );

  const renderListState = (list: WorkshopListState, emptyText: string, allowCompatHint = true) => {
    if (list.loading && list.entries.length === 0) {
      return (
        <div className="workshop-empty" role="status">
          <Loader2 className="animate-spin" />
          {t('正在读取 Steam 创意工坊…')}
        </div>
      );
    }
    if (list.errorCode && list.entries.length === 0) {
      return (
        <div className="workshop-empty" role="alert" title={list.errorDetail}>
          <p>{describeWorkshopQueryError(list.errorCode)}</p>
          {(list.errorCode === 'needs-steam-client' || list.errorCode === 'steam-offline') && (
            <button type="button" className="ink-btn" onClick={() => void handleReconnect()}>
              <RefreshCw />
              {t('重连 Steam')}
            </button>
          )}
        </div>
      );
    }
    if (list.entries.length === 0) {
      return (
        <div className="workshop-empty">
          <p>{emptyText}</p>
          {allowCompatHint && ws.compatOnly && (
            <button type="button" className="ink-btn" onClick={() => void ws.setCompatOnly(false)}>
              {t('同时显示初代旧作')}
            </button>
          )}
        </div>
      );
    }
    return null;
  };

  const statusLine = sdkConnected
    ? t('已直连 Steam · 已订阅 {count} 部', { count: steamStatus?.subscribedCount ?? libraryEntries.length })
    : t('未连接 Steam 客户端：可浏览作品，订阅与个人列表需要启动 Steam');

  const browseSortOptions = STEAM_WORKSHOP_SORT_OPTIONS.filter((o) => sdkConnected || !o.needsClient);
  const libraryCount = libraryEntries.filter((e) => e.steamWorkshop?.subscribed || e.steamWorkshop?.installed).length;

  return (
    <div data-game-scope="workshop" className="ink-paper library workshop" data-testid="steam-workshop-page">
      <header className="ink-head workshop-head">
        <button type="button" data-command="back" className="ink-back" onClick={goBack}>
          <ArrowLeft />
          {t('返回作品库')}
          <KeyHint keyName="Esc" action="back" />
        </button>
        <div className="library-brand">
          <h1 className="workshop-title">
            <SteamIcon />
            {t('Steam 创意工坊')}
          </h1>
          <p className="library-brand-tagline workshop-status" title={steamStatus?.workshopDirs?.join('\n')}>
            <span className={`library-steam-dot ${sdkConnected ? 'online' : ''}`} aria-hidden="true" />
            {statusLine}
          </p>
        </div>
        <div className="ink-tools">
          <button
            type="button"
            className="library-chip"
            aria-pressed={!ws.compatOnly}
            title={t('初代 Unity 版 MOD 无法在本作中游玩，默认隐藏')}
            onClick={() => void ws.setCompatOnly(!ws.compatOnly)}
            data-testid="workshop-show-legacy"
          >
            {t('显示初代旧作')}
          </button>
          {!sdkConnected && (
            <button type="button" className="ink-back" onClick={() => void handleReconnect()}>
              <RefreshCw />
              {t('重连')}
            </button>
          )}
          <button
            type="button"
            className="ink-back"
            title={t('在 Steam 中打开创意工坊主页')}
            onClick={() =>
              void openSteamExternalUrl(sdkConnected ? JYX3_STEAM_WORKSHOP_URL : getSteamProtocolWorkshopUrl(), sdkConnected)
            }
          >
            <ExternalLink />
            {t('Steam 中打开')}
          </button>
          <button
            type="button"
            className="ink-back"
            title={t('在 侠启Studio 中打开你的 MOD 工程，并从「发布到 Steam 工坊」上传')}
            onClick={() => setAppMode('editor')}
          >
            <Upload />
            {t('发布作品')}
          </button>
          <LanguageSwitcher variant="ink" compact />
        </div>
      </header>

      <main className="library-main">
        <div className="library-toolbar">
          <div className="library-toolbar-left">
            <div className="library-scope-tabs" role="tablist" aria-label={t('创意工坊栏目')}>
              <button type="button" role="tab" aria-selected={tab === 'home'} onClick={() => switchTab('home')}>
                <Flame />
                {t('推荐')}
              </button>
              <button type="button" role="tab" aria-selected={tab === 'browse'} onClick={() => switchTab('browse')}>
                {t('浏览全部')}
                {ws.browse.totalResults !== undefined && <small>{ws.browse.totalResults}</small>}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'library'}
                onClick={() => switchTab('library')}
                data-testid="workshop-tab-library"
              >
                {t('我的订阅')}
                <small>{libraryCount}</small>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'user'}
                disabled={!sdkConnected}
                title={sdkConnected ? undefined : t('需要启动并登录 Steam 客户端')}
                onClick={() => switchTab('user')}
              >
                <Heart />
                {t('我的工坊')}
              </button>
            </div>
          </div>
          <div className="library-toolbar-right">
            <form
              className="library-search"
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                submitSearch();
              }}
            >
              <Search />
              <input
                ref={searchRef}
                value={searchText}
                placeholder={t('搜索 Steam 创意工坊')}
                aria-label={t('搜索 Steam 创意工坊')}
                onChange={(e) => setSearchText(e.target.value)}
              />
              {searchText ? (
                <button
                  type="button"
                  aria-label={t('清空搜索')}
                  onClick={() => {
                    setSearchText('');
                    if (ws.browseQuery.search) openBrowse({ search: '', sort: 'trend' });
                  }}
                >
                  <X />
                </button>
              ) : (
                <KeyHint keyName="/" />
              )}
            </form>
          </div>
        </div>

        <section className="ink-scroll workshop-scroll" data-scroll="">
          {tab === 'home' && (
            <>
              {hero && hero.entry.steamWorkshop && (
                <section className="workshop-hero" aria-label={t('精选推荐')} data-testid="workshop-hero">
                  <button type="button" className="workshop-hero-cover" onClick={() => setDetailKey(hero.key)}>
                    <WorkshopCover entry={hero.entry} />
                  </button>
                  <div className="workshop-hero-body">
                    <small className="workshop-hero-kicker">
                      <Flame aria-hidden="true" />
                      {t('本周热门')}
                    </small>
                    <h2>{hero.entry.name}</h2>
                    <p className="workshop-hero-meta">
                      {hero.entry.author}
                      {hero.entry.steamWorkshop.subscriptions
                        ? t(' · {val} 订阅', { val: formatSteamCount(hero.entry.steamWorkshop.subscriptions) })
                        : ''}
                      {getWorkshopRatingPercent(hero.entry.steamWorkshop) !== null
                        ? t(' · 好评 {pct}%', { pct: getWorkshopRatingPercent(hero.entry.steamWorkshop)! })
                        : ''}
                    </p>
                    <p className="workshop-hero-desc">{hero.entry.description}</p>
                    <div className="workshop-hero-actions">
                      <button type="button" className="ink-primary" data-default onClick={() => setDetailKey(hero.key)}>
                        {t('查看详情')}
                      </button>
                      {heroItems.length > 1 && (
                        <div className="workshop-hero-dots" role="tablist" aria-label={t('精选推荐')}>
                          {heroItems.map((e, i) => (
                            <button
                              key={e.slug ?? e.id}
                              type="button"
                              role="tab"
                              aria-selected={i === heroIndex % heroItems.length}
                              aria-label={e.name}
                              onClick={() => setHeroIndex(i)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}
              {WORKSHOP_HOME_SHELVES.filter((shelf) => sdkConnected || !shelf.needsClient).map((shelf) => {
                const list = ws.shelves[shelf.id];
                return (
                  <section key={shelf.id} className="workshop-shelf" aria-label={t(shelf.label)} data-testid={`workshop-shelf-${shelf.id}`}>
                    <div className="workshop-shelf-head">
                      <h2>{t(shelf.label)}</h2>
                      <button
                        type="button"
                        className="ink-back"
                        onClick={() => openBrowse({ sort: shelf.sort, trendDays: shelf.trendDays ?? ws.browseQuery.trendDays, search: '' })}
                      >
                        {t('查看全部')}
                        <ChevronRight />
                      </button>
                    </div>
                    {renderListState(
                      list,
                      ws.compatOnly
                        ? t('还没有带「{tag}」标签的作品', { tag: JYX3_WORKSHOP_COMPAT_TAG })
                        : t('暂无作品'),
                      shelf.id !== 'friends-favorited'
                    ) ?? renderGrid(list.entries, `workshop-shelf-grid-${shelf.id}`)}
                  </section>
                );
              })}
            </>
          )}

          {tab === 'browse' && (
            <>
              <div className="workshop-filters" data-testid="workshop-browse-filters">
                <div className="library-quick-filters" role="group" aria-label={t('排序方式')}>
                  {browseSortOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="library-chip"
                      aria-pressed={ws.browseQuery.sort === opt.id}
                      disabled={opt.id === 'relevance' && !ws.browseQuery.search}
                      onClick={() => void ws.setBrowseQuery({ sort: opt.id })}
                    >
                      {t(opt.label)}
                    </button>
                  ))}
                </div>
                {ws.browseQuery.sort === 'trend' && (
                  <div className="library-quick-filters" role="group" aria-label={t('热门时段')}>
                    {STEAM_WORKSHOP_TREND_DAYS.map((opt) => (
                      <button
                        key={opt.days}
                        type="button"
                        className="library-chip"
                        aria-pressed={ws.browseQuery.trendDays === opt.days}
                        onClick={() => void ws.setBrowseQuery({ trendDays: opt.days })}
                      >
                        {t(opt.label)}
                      </button>
                    ))}
                  </div>
                )}
                {ws.knownTags.length > 0 && (
                  <div className="library-quick-filters workshop-tags" role="group" aria-label={t('标签')}>
                    {ws.knownTags.slice(0, 14).map((tag) => {
                      const on = ws.browseQuery.tags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          className="library-chip"
                          aria-pressed={on}
                          onClick={() =>
                            void ws.setBrowseQuery({
                              tags: on ? ws.browseQuery.tags.filter((x) => x !== tag) : [...ws.browseQuery.tags, tag],
                            })
                          }
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                )}
                <p className="library-count" aria-live="polite">
                  {ws.browse.loading && <Loader2 className="animate-spin" />}
                  {ws.browse.totalResults !== undefined
                    ? t('共 {total} 部作品 · 第 {page}/{pages} 页', {
                        total: ws.browse.totalResults,
                        page: ws.browse.page,
                        pages: Math.max(1, ws.browse.totalPages ?? 1),
                      })
                    : t('第 {page} 页', { page: ws.browse.page })}
                  {ws.browseQuery.search ? t(' · 搜索「{query}」', { query: ws.browseQuery.search }) : ''}
                  {ws.browse.backend === 'web' ? t(' · 网页浏览模式') : ''}
                </p>
              </div>
              {renderListState(ws.browse, t('没有符合条件的作品')) ?? renderGrid(ws.browse.entries, 'workshop-browse-grid')}
              <Pagination list={ws.browse} onPage={(p) => void ws.loadBrowsePage(p)} />
            </>
          )}

          {tab === 'library' && (
            <>
              <p className="workshop-note">
                {t('订阅并下载完成的 2.0 作品会自动出现在作品库「全部」中；初代旧作与下载中的作品只在这里显示。')}
              </p>
              {libraryEntries.length === 0 ? (
                <div className="workshop-empty">
                  <p>{t('还没有订阅任何创意工坊作品')}</p>
                  <button type="button" className="ink-btn" onClick={() => switchTab('home')}>
                    {t('去看看推荐')}
                  </button>
                </div>
              ) : (
                renderGrid(
                  libraryEntries.filter((e) => e.steamWorkshop?.subscribed || e.steamWorkshop?.installed),
                  'workshop-library-grid',
                  'library'
                )
              )}
            </>
          )}

          {tab === 'user' && (
            <>
              <div className="workshop-user-bar">
                <div className="library-quick-filters" role="group" aria-label={t('我的工坊')}>
                  {USER_LISTS.map((list) => (
                    <button
                      key={list.id}
                      type="button"
                      className="library-chip"
                      aria-pressed={ws.userList === list.id}
                      onClick={() => void ws.loadUserList(list.id)}
                    >
                      {t(list.label)}
                    </button>
                  ))}
                </div>
                <div className="workshop-user-actions">
                  <button
                    type="button"
                    className="ink-back"
                    disabled={ws.user.loading}
                    onClick={() => void ws.refreshUserList()}
                  >
                    <RefreshCw className={ws.user.loading ? 'animate-spin' : undefined} />
                    {t('刷新')}
                  </button>
                  <button
                    type="button"
                    className="ink-primary"
                    onClick={handlePublishLocalClick}
                  >
                    <Upload />
                    {t('发布本地工程')}
                  </button>
                </div>
              </div>
              {renderListState(ws.user, t('这里还是空的'), false) ??
                renderGrid(
                  ws.user.entries,
                  'workshop-user-grid',
                  ws.userList === 'published'
                    ? 'published'
                    : ws.userList === 'favorited'
                      ? 'favorited'
                      : undefined
                )}
              <Pagination list={ws.user} onPage={(p) => void ws.loadUserList(ws.userList, p)} />
            </>
          )}
        </section>
      </main>

      {detailItem && (
        <ModDetailModal
          item={detailItem}
          onClose={() => setDetailKey(null)}
          onLaunch={(it, target) => {
            setDetailKey(null);
            void launch(it, target);
          }}
          onCloneToLocal={(it) => {
            setDetailKey(null);
            setCloneItem(it);
          }}
          onManageWorkshop={(it) => {
            setDetailKey(null);
            setManageKey(it.key);
          }}
        />
      )}
      {manageItem?.entry.steamWorkshop && (
        <SteamWorkshopManageModal
          entry={manageItem.entry}
          onClose={() => setManageKey(null)}
          onChanged={() => {
            void ws.refreshUserList();
            void syncLibrary();
          }}
          onDeleted={() => {
            setManageKey(null);
            void syncLibrary();
          }}
          onOpenContentPublish={(projectPath, mod, publishedFileId, visibility) => {
            setManageKey(null);
            setPublishModalData({ mod, projectPath, publishedFileId, visibility });
          }}
        />
      )}
      {publishModalData && (
        <SteamWorkshopPublishModal
          mod={publishModalData.mod}
          projectPath={publishModalData.projectPath}
          initialPublishedFileId={publishModalData.publishedFileId}
          initialVisibility={publishModalData.visibility}
          onPublished={() => {
            void ws.refreshUserList();
            void syncLibrary();
          }}
          onClose={() => setPublishModalData(null)}
        />
      )}
      {publishPickerOpen && (
        <div
          className="ink-safe-modal fixed inset-0 z-[125] flex items-center justify-center bg-black/75"
          onClick={() => setPublishPickerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#14161e] text-xs text-stone-100 shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-stone-800 bg-[#191c27] px-5 py-3.5">
              <h2 className="text-sm font-bold text-amber-200">{t('选择要发布的本地工程')}</h2>
              <button
                type="button"
                aria-label={t('关闭')}
                onClick={() => setPublishPickerOpen(false)}
                className="rounded-lg border border-stone-700 bg-stone-900 p-1.5 text-stone-300 hover:border-amber-500"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {localPublishCandidates.map((c) => (
                <button
                  key={c.projectPath}
                  type="button"
                  onClick={() => void openLocalProjectForPublish(c)}
                  className="flex w-full flex-col gap-1 rounded-xl border border-stone-800 bg-stone-900/60 p-3 text-left transition hover:border-amber-400 hover:bg-amber-500/10"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-stone-100">{c.name}</span>
                    <span className="font-mono text-[11px] text-stone-400">v{c.version}</span>
                  </div>
                  <span className="truncate font-mono text-[11px] text-stone-400">{c.projectPath}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {cloneItem && (
        <LocalProjectModal mode="clone" cloneSource={{ item: cloneItem }} onClose={() => setCloneItem(null)} />
      )}
    </div>
  );
};
