import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  FileUp,
  FolderPlus,
  Layers,
  Loader2,
  Play,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  BookOpen,
  ChevronRight,
  Star,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { getJyx2UiUrl, resolveImageAssetUrl } from '../../assets/jyx2Assets';
import { validateMod } from '../../core/mod/validateMod';
import type { ModPackage } from '../../core/schema/modSchema';
import {
  canEditStoreMod,
  type ModCategory,
  type ResolvedStoreModItem,
} from '../../core/store/modSourceSchema';
import {
  collectStoreFacets,
  DEFAULT_MOD_STORE_FILTER,
  filterAndSortStoreMods,
  type ModStoreFilterState,
} from '../../core/store/modStoreFilter';
import { deleteLocalProject, readModPackageFromLocalEntry } from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import { LocalProjectModal, type CloneSourcePayload } from './LocalProjectModal';
import { ModDetailModal } from './ModDetailModal';
import { SourceManagerModal } from './SourceManagerModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { GitHubLink, sampleId } from '../game/Ink';
import { KeyHint, Back } from '../game/controls/Controls';
import { useCommands } from '../game/controls/navigation';
import { GameSettings } from '../game/GameSettings';
import './library.css';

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
  const [imgFailed, setImgFailed] = useState(false);
  const { entry } = item;

  useEffect(() => {
    setImgFailed(false);
  }, [entry.coverUrl, entry.logoUrl]);

  if (entry.logoUrl && !imgFailed) {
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
          className="relative z-10 max-h-24 w-4/5 object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.95)]"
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
          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12141b] via-black/15 to-transparent" />
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br from-[#1b1510] via-[#101218] to-[#0a0b0e] p-4 text-center">
      <div className="jyx2-font-lishu text-2xl tracking-[0.2em] text-amber-300/90">{entry.name}</div>
    </div>
  );
};

export const ModStoreHub: React.FC = () => {
  const {
    customMods,
    saves,
    audioMuted,
    toggleAudio,
    saveCustomMod,
    removeCustomMod,
    launchModFromStore,
    setAppMode,
    pushToast,
  } = useGameStore();
  const { activeProject, loadProjectIntoEditor, setActiveProjectBinding } = useEditorStore();

  const {
    sources,
    prefs,
    launchingKey,
    toggleFavorite,
    recordPlayed,
    resolveModPackage,
    syncLocalWorkspace,
    refreshSource,
    removeSource,
    setLaunchingKey,
  } = useModStore();

  const [filter, setFilter] = useState<ModStoreFilterState>(DEFAULT_MOD_STORE_FILTER);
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

  const facets = useMemo(() => collectStoreFacets(allItems), [allItems]);
  const visibleItems = useMemo(() => filterAndSortStoreMods(allItems, filter), [allItems, filter]);

  const isFiltered =
    Boolean(filter.query.trim()) ||
    filter.category !== 'all' ||
    filter.sourceIds.length > 0 ||
    filter.favoritesOnly ||
    filter.withSavesOnly;

  const activeSourceCount = sources.filter((s) => s.config.enabled).length;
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
        const pkg = await resolveModPackage(item);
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
        launchModFromStore(pkg, 'title', {
          sourceKind: item.sourceKind,
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          writable: item.entry.writable,
          binding: localBinding,
        });
      }
    } catch (err) {
      pushToast(`载入失败: ${(err as Error).message}`, 'warn');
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
          pushToast(res.error || '删除失败', 'warn');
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
            ? `已删除【${entry.name}】及本地磁盘文件`
            : `已从列表移除【${entry.name}】（本地磁盘文件已保留）`,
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
          pushToast(res.error || '删除失败', 'warn');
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
            ? `已删除【${entry.name}】及本地文件夹中的工程文件`
            : `已从列表移除【${entry.name}】（本地磁盘文件已保留）`,
          'info'
        );
      } else {
        await removeCustomMod(entry.id);
        clearMatchingActiveProject();
        pushToast(`已删除浏览器本地工程【${entry.name}】`, 'info');
      }
      setPendingDeleteItem(null);
    } finally {
      setDeletingLocal(false);
    }
  };

  const handleImportLocalMod = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as ModPackage;
      const report = validateMod(parsed);
      if (!report.valid) {
        pushToast(`MOD 校验失败：${report.errors[0]?.message ?? '格式无效'}`, 'warn');
        return;
      }
      await saveCustomMod(parsed);
      pushToast(`已导入【${parsed.meta.name}】到本地工程工作区`, 'success');
    } catch {
      pushToast('JSON 解析失败', 'warn');
    } finally {
      e.target.value = '';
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

  const resetFilters = () => setFilter(DEFAULT_MOD_STORE_FILTER);

  const [open, setOpen] = useState<'filters' | 'studio' | 'settings' | null>(null);
  const [currentKey, setCurrentKey] = useState('');
  const current = visibleItems.find((i) => i.key === currentKey) ?? visibleItems[0];
  const entry = current?.entry;
  const selectedRef = useRef<HTMLButtonElement>(null);
  const launchRef = useRef<HTMLButtonElement>(null);
  const githubRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current?.key]);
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
    const launchFocused =
      launchRef.current &&
      (document.activeElement === launchRef.current || document.activeElement === document.body);
    // Up/down cycles works. Bridge the right edge of the launch button to the header.
    if (launchFocused && cmd === 'right') {
      githubRef.current?.focus({ preventScroll: true });
      return true;
    }
    if (
      current &&
      (cmd === 'prev' || cmd === 'next' || (launchFocused && (cmd === 'up' || cmd === 'down')))
    ) {
      const d = cmd === 'prev' || cmd === 'up' ? -1 : 1;
      setCurrentKey(
        visibleItems[(visibleItems.indexOf(current) + visibleItems.length + d) % visibleItems.length].key
      );
      if (!launchFocused) launchRef.current?.focus({ preventScroll: true });
      return true;
    }
    return false;
  });

  return (
    <div data-game-scope="store" className="ink-paper library">
      <header className="ink-head">
        <span className="ink-seal">开源</span>
        <h1>群侠传！启动</h1>
        <span>武侠社区</span>
        <div className="ink-tools">
          <GitHubLink ref={githubRef} />
          <button data-command="view" className="ink-back" onClick={() => setOpen('studio')}>
            <Wrench />
            制作工具{hasSourceError && <i title="数据源异常或需要授权" />}
          </button>
          <button
            data-command="start"
            data-key="o"
            className="ink-back"
            onClick={() => setOpen('settings')}
          >
            <Settings />
            游戏设置
            <KeyHint keyName="O" action="start" />
          </button>
          <button
            onClick={toggleAudio}
            className="ink-back"
            aria-label={audioMuted ? '取消静音' : '静音'}
          >
            {audioMuted ? <VolumeX /> : <Volume2 />}
          </button>
        </div>
      </header>
      <main>
        <aside>
          <div className="ink-row">
            <h3>
              作品{' '}
              <small>
                {visibleItems.length} / {allItems.length}
              </small>
            </h3>
            <button
              className="ink-back"
              data-command="info"
              data-key="f"
              aria-pressed={isFiltered}
              onClick={() => setOpen('filters')}
            >
              <SlidersHorizontal />
              筛选
              <KeyHint keyName="F" action="info" />
            </button>
          </div>
          <label className="library-search">
            <Search />
            <input
              ref={searchInputRef}
              value={filter.query}
              placeholder="搜索 MOD"
              aria-label="搜索 MOD"
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) launchRef.current?.focus();
              }}
            />
            {filter.query ? (
              <button aria-label="清空搜索" onClick={() => setFilter((f) => ({ ...f, query: '' }))}>
                <X />
              </button>
            ) : (
              <KeyHint keyName="/" />
            )}
          </label>
          <nav className="ink-scroll" aria-label="选择作品" data-scroll="">
            {visibleItems.map((it) => (
              <button
                key={it.key}
                ref={it === current ? selectedRef : undefined}
                title={it.entry.name}
                aria-pressed={current === it}
                onClick={() => setCurrentKey(it.key)}
                onFocus={() => {
                  if (document.documentElement.dataset.nav === 'keys') setCurrentKey(it.key);
                }}
              >
                <span>
                  <ModBannerVisual item={it} />
                </span>
                <div>
                  <b>{it.entry.name}</b>
                  <small>
                    {it.entry.author} · {it.sourceName}
                  </small>
                </div>
                {it.isFavorite ? <Star className="favorite" /> : <ChevronRight />}
              </button>
            ))}
          </nav>
          <div className="library-status">
            <button
              aria-pressed={filter.favoritesOnly}
              onClick={() => setFilter((f) => ({ ...f, favoritesOnly: !f.favoritesOnly }))}
            >
              <Star />
              收藏
            </button>
            <button
              aria-pressed={filter.withSavesOnly}
              onClick={() => setFilter((f) => ({ ...f, withSavesOnly: !f.withSavesOnly }))}
            >
              <BookOpen />
              有存档
            </button>
            {isFiltered && <button onClick={resetFilters}>重置</button>}
          </div>
        </aside>
        {entry && current ? (
          <section className="library-spread">
            <div className="library-cover" key={current.key}>
              <button aria-label={'查看 ' + entry.name + ' 详情'} onClick={() => setDetailItem(current)}>
                {entry.id === sampleId && current.sourceKind === 'builtin' ? (
                  <>
                    <div className="title-company" />
                    <div className="title-calligraphy" />
                  </>
                ) : (
                  <ModBannerVisual item={current} />
                )}
              </button>
              <button
                className="library-star"
                aria-label={current.isFavorite ? '取消收藏' : '加入收藏'}
                aria-pressed={current.isFavorite}
                onClick={() => toggleFavorite(entry.id)}
              >
                <Star />
              </button>
            </div>
            <div className="library-caption">
              <div className="library-meta">
                <h2>{entry.name}</h2>
                <small>
                  {SHORT_CATEGORY_LABELS[entry.category]} · {entry.author} · {current.sourceName}
                  {current.saveCount > 0 ? ' · ' + current.saveCount + ' 存档' : ''}
                </small>
                <p>{entry.subtitle || entry.description}</p>
              </div>
              <div className="ink-actions">
                <button
                  data-command="alt"
                  data-key="i"
                  className="ink-back"
                  onClick={() => setDetailItem(current)}
                >
                  详情
                  <KeyHint keyName="I" action="alt" />
                </button>
                <button
                  ref={launchRef}
                  data-default
                  className="ink-primary"
                  disabled={!!launchingKey}
                  onClick={() => void handleLaunch(current, 'title')}
                >
                  {launchingKey ? <Loader2 className="animate-spin" /> : <Play />}进入游戏
                  <KeyHint keyName="Enter" action="accept" />
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="library-empty">
            <h3>{isFiltered ? '没有符合条件的作品' : '尚未载入作品'}</h3>
            {isFiltered ? (
              <button className="ink-btn" data-default onClick={resetFilters}>
                清除筛选
              </button>
            ) : (
              <button className="ink-btn" data-default onClick={() => setSourceModalMode('add')}>
                添加数据源
              </button>
            )}
          </section>
        )}
      </main>
      {open === 'settings' && <GameSettings onBack={() => setOpen(null)} />}
      {open === 'filters' && (
        <div className="ink-shade" data-game-scope="filters" data-layer="25">
          <section className="ink-paper ink-dialog library-filters" role="dialog" aria-label="筛选作品">
            <div className="ink-row">
              <h2>筛选作品</h2>
              <Back keys="f" onClick={() => setOpen(null)} />
            </div>
            <div className="ink-scroll" data-scroll="">
              <h3>分类</h3>
              <div>
                {ALL_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    className="ink-btn"
                    aria-pressed={filter.category === cat.id}
                    onClick={() => setFilter((f) => ({ ...f, category: cat.id }))}
                  >
                    {cat.label}
                    <small>
                      {cat.id === 'all'
                        ? facets.totalCount
                        : (facets.categories.find((c) => c.category === cat.id)?.count ?? 0)}
                    </small>
                  </button>
                ))}
              </div>
              <h3>排序方式</h3>
              <div>
                {(
                  [
                    ['featured', '推荐'],
                    ['recent', '最近'],
                    ['scenes', '规模'],
                    ['name', '名称'],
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
              <h3>数据源</h3>
              <div>
                <button
                  className="ink-btn"
                  aria-pressed={!filter.sourceIds.length}
                  onClick={() => setFilter((f) => ({ ...f, sourceIds: [] }))}
                >
                  全部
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
                <button
                  className="ink-back"
                  onClick={() => {
                    setOpen(null);
                    setSourceModalMode('add');
                  }}
                >
                  <Plus />
                  添加数据源
                </button>
              </div>
            </div>
            <div className="ink-actions">
              <button className="ink-btn" onClick={resetFilters}>
                重置
              </button>
              <button
                className="ink-primary"
                data-command="start"
                data-default
                onClick={() => setOpen(null)}
              >
                查看 {visibleItems.length} 部作品
              </button>
            </div>
          </section>
        </div>
      )}
      {open === 'studio' && (
        <div className="ink-shade" data-game-scope="studio-tools" data-layer="25">
          <section role="dialog" aria-label="制作工具" className="ink-dialog ink-paper">
            <div className="ink-row">
              <h2>制作工具</h2>
              <Back onClick={() => setOpen(null)} primary />
            </div>
            <div className="ink-scroll library-tools" data-scroll="">
              <button className="ink-btn" onClick={() => setAppMode('assets')}>
                <Layers />
                资产中心
              </button>
              <button
                className="ink-btn"
                onClick={() => {
                  setOpen(null);
                  setSourceModalMode('list');
                }}
              >
                <Database />
                数据源 ({activeSourceCount}){hasSourceError && ' · 异常'}
              </button>
              <button
                className="ink-btn"
                onClick={() => {
                  setOpen(null);
                  setProjectModalState({ open: true, mode: 'create' });
                }}
              >
                <FolderPlus />
                新建工程
              </button>
              <label tabIndex={0} role="button" className="ink-btn">
                <FileUp />
                导入 MOD
                <input type="file" accept=".json" onChange={handleImportLocalMod} className="hidden" />
              </label>
              <button
                className="ink-btn"
                onClick={() => {
                  setOpen(null);
                  if (activeProject) setAppMode('editor');
                  else setProjectModalState({ open: true, mode: 'open' });
                }}
              >
                <Wrench />
                编辑器
              </button>
              {current && canEditStoreMod(current) && (
                <button
                  className="ink-btn"
                  onClick={() => {
                    setOpen(null);
                    void handleLaunch(current, 'editor');
                  }}
                >
                  编辑当前作品
                </button>
              )}
              {current && (current.sourceKind === 'local' || current.sourceKind === 'local-dir') && (
                <button
                  className="ink-danger"
                  onClick={() => {
                    setOpen(null);
                    setPendingDeleteItem(current);
                  }}
                >
                  <Trash2 />
                  删除当前工程
                </button>
              )}
            </div>
          </section>
        </div>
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
        />
      )}

      {pendingDeleteItem && (
        <DeleteLocalConfirmModal
          title="删除本地 MOD 工程"
          targetName={pendingDeleteItem.entry.name}
          targetKindLabel={
            pendingDeleteItem.entry.projectPath
              ? '本地磁盘工程'
              : pendingDeleteItem.entry.fsHandleKey
                ? '本地授权目录工程'
                : '浏览器本地工程'
          }
          localPath={
            pendingDeleteItem.entry.projectPath ||
            (pendingDeleteItem.entry.fsHandleKey
              ? pendingDeleteItem.entry.fsRelativePath
                ? `${pendingDeleteItem.sourceName}/${pendingDeleteItem.entry.fsRelativePath}`
                : `${pendingDeleteItem.sourceName}（本地授权目录）`
              : undefined)
          }
          supportsDeleteLocalFiles={Boolean(
            pendingDeleteItem.entry.projectPath || pendingDeleteItem.entry.fsHandleKey
          )}
          nonDiskNotice="该工程仅保存在浏览器本地数据库（IndexedDB）中，无本地磁盘文件；删除后无法恢复。"
          busy={deletingLocal}
          onCancel={() => setPendingDeleteItem(null)}
          onConfirm={(opts) => handleConfirmDeleteLocalItem(pendingDeleteItem, opts)}
        />
      )}
    </div>
  );
};
