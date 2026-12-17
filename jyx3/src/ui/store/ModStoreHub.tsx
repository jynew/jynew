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
  Sparkles,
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
  type ModStoreSortBy,
} from '../../core/store/modStoreFilter';
import {
  deleteLocalProject,
  readModPackageFromLocalEntry,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { collectEnabledStoreMods, useModStore } from '../../store/modStore';
import { LocalProjectModal, type CloneSourcePayload } from './LocalProjectModal';
import { ModDetailModal } from './ModDetailModal';
import { SourceManagerModal } from './SourceManagerModal';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';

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
      <div className="jyx2-font-lishu text-2xl tracking-[0.2em] text-amber-300/90">
        {entry.name}
      </div>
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (
        e.key === '/' &&
        !inInput &&
        sourceModalMode === 'closed' &&
        !projectModalState.open &&
        !detailItem &&
        !pendingDeleteItem
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sourceModalMode, projectModalState.open, detailItem, pendingDeleteItem]);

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
  const visibleItems = useMemo(
    () => filterAndSortStoreMods(allItems, filter),
    [allItems, filter]
  );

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

  const handleLaunch = async (
    item: ResolvedStoreModItem,
    target: 'title' | 'editor' = 'title'
  ) => {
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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#0a0b0e] text-stone-100 select-none">
      {/* Compact Header */}
      <header className="z-20 border-b border-stone-800/80 bg-[#0d0e13]/95 px-4 py-3 backdrop-blur-md md:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15">
              <Sparkles className="h-4 w-4 text-amber-400" />
            </div>
            <h1 className="jyx2-font text-lg font-bold tracking-wider text-amber-300 md:text-xl">
              《群侠传！启动》开源武侠社区
            </h1>
          </div>

          <div className="relative order-3 w-full md:order-2 md:max-w-sm md:flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-500" />
            <input
              ref={searchInputRef}
              value={filter.query}
              onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
              placeholder="搜索 MOD..."
              className="w-full rounded-xl border border-stone-800 bg-stone-900/90 py-1.5 pr-8 pl-9 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-500/70 focus:outline-none"
            />
            {filter.query && (
              <button
                onClick={() => setFilter((f) => ({ ...f, query: '' }))}
                aria-label="清空搜索"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-stone-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="order-2 flex items-center gap-2 md:order-3">
            <button
              onClick={() => setAppMode('assets')}
              className="flex items-center gap-1.5 rounded-xl border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
            >
              <Layers className="h-3.5 w-3.5" />
              <span>资产中心</span>
            </button>

            <button
              onClick={() => setSourceModalMode('list')}
              className="relative flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <Database className="h-3.5 w-3.5" />
              <span>数据源 ({activeSourceCount})</span>
              {hasSourceError && (
                <span className="h-2 w-2 rounded-full bg-red-400" title="数据源同步异常或需授权" />
              )}
            </button>

            <button
              onClick={() => setProjectModalState({ open: true, mode: 'create' })}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              <span>新建工程</span>
            </button>

            <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-800 bg-stone-900 px-3 py-1.5 text-xs text-stone-200 hover:border-stone-600">
              <FileUp className="h-3.5 w-3.5" />
              <span>导入</span>
              <input
                type="file"
                accept=".json"
                onChange={handleImportLocalMod}
                className="hidden"
              />
            </label>

            <button
              onClick={() => {
                if (activeProject) {
                  setAppMode('editor');
                } else {
                  setProjectModalState({ open: true, mode: 'open' });
                }
              }}
              className="flex items-center gap-1.5 rounded-xl border border-stone-800 bg-stone-900 px-3 py-1.5 text-xs text-stone-200 hover:border-stone-600"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">编辑器</span>
            </button>

            <button
              onClick={toggleAudio}
              aria-label={audioMuted ? '取消静音' : '静音'}
              className="rounded-xl border border-stone-800 bg-stone-900 p-1.5 text-stone-300 hover:border-stone-600"
            >
              {audioMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto px-4 py-5 md:px-6">
        <div className="mx-auto max-w-7xl space-y-5">
          {/* Compact Single-Zone Filter Bar */}
          <section className="space-y-2.5 rounded-2xl border border-stone-800/80 bg-[#12141b] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {ALL_CATEGORIES.map((cat) => {
                  const count =
                    cat.id === 'all'
                      ? facets.totalCount
                      : facets.categories.find((c) => c.category === cat.id)?.count ?? 0;
                  const active = filter.category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => setFilter((f) => ({ ...f, category: cat.id }))}
                      className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                        active
                          ? 'border-amber-500/70 bg-amber-500/20 font-medium text-amber-200'
                          : 'border-stone-800 bg-stone-900/70 text-stone-300 hover:border-stone-600'
                      }`}
                    >
                      {cat.label}
                      {count > 0 && <span className="ml-1 opacity-70">{count}</span>}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    setFilter((f) => ({ ...f, favoritesOnly: !f.favoritesOnly }))
                  }
                  className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition ${
                    filter.favoritesOnly
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-stone-800 bg-stone-900/70 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  <Star
                    className={`h-3 w-3 ${
                      filter.favoritesOnly ? 'fill-amber-400 text-amber-400' : ''
                    }`}
                  />
                  收藏
                </button>

                <select
                  aria-label="排序方式"
                  value={filter.sortBy}
                  onChange={(e) =>
                    setFilter((f) => ({ ...f, sortBy: e.target.value as ModStoreSortBy }))
                  }
                  className="rounded-lg border border-stone-800 bg-stone-900 px-2.5 py-1 text-xs text-stone-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="featured">推荐</option>
                  <option value="recent">最近</option>
                  <option value="scenes">规模</option>
                  <option value="name">名称</option>
                </select>

                {isFiltered && (
                  <button
                    onClick={resetFilters}
                    className="text-xs text-amber-300 hover:underline"
                  >
                    重置
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-800/70 pt-2.5">
              <span className="text-xs text-stone-500">数据源：</span>
              <button
                onClick={() => setFilter((f) => ({ ...f, sourceIds: [] }))}
                className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                  filter.sourceIds.length === 0
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                    : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
                }`}
              >
                全部
              </button>
              {sources
                .filter((s) => s.config.enabled)
                .map((src) => {
                  const selected = filter.sourceIds.includes(src.config.id);
                  return (
                    <button
                      key={src.config.id}
                      onClick={() => toggleSourceChip(src.config.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs transition ${
                        selected
                          ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                          : 'border-stone-800 bg-stone-900/90 text-stone-300 hover:border-stone-600'
                      }`}
                    >
                      {src.config.name}
                      <span className="ml-1 text-[11px] text-stone-400">({src.mods.length})</span>
                    </button>
                  );
                })}
              <button
                onClick={() => setSourceModalMode('add')}
                className="flex items-center gap-1 rounded-lg border border-dashed border-amber-500/50 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/10"
              >
                <Plus className="h-3 w-3" /> 添加数据源
              </button>
            </div>
          </section>

          {/* Clean MOD Grid */}
          {visibleItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-800 bg-[#111319] py-14 text-center">
              <p className="text-sm text-stone-300">没有匹配的 MOD</p>
              <div className="mt-3 flex gap-2.5">
                {isFiltered && (
                  <button
                    onClick={resetFilters}
                    className="rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-1.5 text-xs text-stone-200"
                  >
                    显示全部
                  </button>
                )}
                <button
                  onClick={() => setProjectModalState({ open: true, mode: 'create' })}
                  className="rounded-xl bg-emerald-500/20 px-3.5 py-1.5 text-xs text-emerald-200"
                >
                  + 新建本地工程
                </button>
                <button
                  onClick={() => setSourceModalMode('add')}
                  className="rounded-xl bg-amber-500/20 px-3.5 py-1.5 text-xs text-amber-200"
                >
                  + 添加数据源
                </button>
              </div>
            </div>
          ) : (
            <section className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleItems.map((item) => {
                const { entry } = item;
                const isLaunching = launchingKey === item.key;
                const editable = canEditStoreMod(item);

                return (
                  <article
                    key={item.key}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-stone-800/90 bg-[#12141b] shadow-lg transition hover:-translate-y-0.5 hover:border-amber-500/45"
                  >
                    <div
                      onClick={() => setDetailItem(item)}
                      className="relative aspect-video w-full cursor-pointer overflow-hidden border-b border-stone-800/70"
                    >
                      <ModBannerVisual item={item} />

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(entry.id);
                        }}
                        aria-label={item.isFavorite ? `取消收藏 ${entry.name}` : `收藏 ${entry.name}`}
                        className="absolute top-2.5 right-2.5 z-10 rounded-lg bg-black/60 p-1.5 text-stone-300 backdrop-blur-sm transition hover:bg-black hover:text-amber-300"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            item.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>

                      <div className="absolute right-2.5 bottom-2.5 left-2.5 z-10 flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-1">
                          <span className="rounded bg-black/70 px-2 py-0.5 text-stone-200 backdrop-blur-sm">
                            {SHORT_CATEGORY_LABELS[entry.category]}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 backdrop-blur-sm ${
                              editable
                                ? 'bg-emerald-950/85 text-emerald-300'
                                : 'bg-stone-900/85 text-stone-400'
                            }`}
                          >
                            {editable ? '本地工程' : '只读'}
                          </span>
                        </div>
                        {item.saveCount > 0 && (
                          <span className="rounded bg-emerald-950/85 px-2 py-0.5 text-emerald-300">
                            {item.saveCount} 存档
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                      <div>
                        <h3
                          onClick={() => setDetailItem(item)}
                          className="jyx2-font cursor-pointer truncate text-lg font-bold text-white transition group-hover:text-amber-300"
                        >
                          {entry.name}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-stone-400">
                          {entry.author} · {item.sourceName}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          disabled={Boolean(launchingKey)}
                          onClick={() => void handleLaunch(item, 'title')}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-stone-950 transition hover:bg-amber-400 disabled:opacity-60"
                        >
                          {isLaunching ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5 fill-current" />
                          )}
                          进入游戏
                        </button>
                        {editable && (
                          <button
                            disabled={Boolean(launchingKey)}
                            onClick={() => void handleLaunch(item, 'editor')}
                            aria-label={`编辑 ${entry.name}`}
                            title="打开本地工程编辑器"
                            className="rounded-xl border border-sky-700/60 bg-sky-950/50 p-2 text-sky-300 hover:border-sky-400"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {(item.sourceKind === 'local' || item.sourceKind === 'local-dir') && (
                          <button
                            onClick={() => setPendingDeleteItem(item)}
                            aria-label={`删除 ${entry.name}`}
                            title="移除或删除本地工程"
                            className="rounded-xl border border-stone-700 bg-stone-900 p-2 text-stone-400 hover:border-red-500/60 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </div>
      </main>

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
