import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Box,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Folder,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Search,
  Sparkles,
  Square,
  Star,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import {
  loadBuiltinAssetCatalog,
  type BuiltinSceneGlbEntry,
} from '../../assets/builtinCatalog';
import {
  buildModelFolderTree,
  extractModelFolderPath,
  filterModelPickerItems,
  inferModelPickerFormat,
  loadModelPickerPrefs,
  normalizeModelCategory,
  pushRecentModelUrl,
  saveModelPickerPrefs,
  toggleFavoriteModelUrl,
  type ModelFolderTreeNode,
  type ModelPickerCategory,
  type ModelPickerCategoryFilter,
  type ModelPickerItem,
  type ModelPickerSourceFilter,
} from '../../core/editor/modelPicker';
import type { ScenePrefabTemplate } from '../../core/editor/sceneAssetCatalog';
import {
  getAllAssetCollections,
  getBuiltinAssetCollection,
  getLocalAssetCollection,
} from '../../core/mod/assetUsage';
import { isModelAssetFormat } from '../../core/mod/modProjectFormat';
import {
  DEFAULT_LOCAL_COLLECTION,
  type ModAssetCategory,
} from '../../core/schema/modSchema';
import { invalidateThumbnailCache } from '../../engine/editor/AssetThumbnailRenderer';
import {
  importExternalModelFiles,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { getCollectionBadgeClass } from './AssetDetailModal';
import { Model3DThumbnail, ModelPreviewModal } from './AssetPreviewWidgets';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const CATEGORY_TABS: Array<{ id: ModelPickerCategoryFilter; label: string }> = [
  { id: 'all', label: '全部类别' },
  { id: 'character', label: '角色' },
  { id: 'scene', label: '场景' },
  { id: 'prop', label: '摆件' },
  { id: 'chest', label: '宝箱' },
  { id: 'vfx', label: '特效' },
];

const CATEGORY_SHORT_LABEL: Record<ModelPickerCategory, string> = {
  character: '角色',
  scene: '场景',
  prop: '摆件',
  chest: '宝箱',
  vfx: '特效',
};

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface ModelPickerModalProps {
  title: string;
  currentValue: string;
  importCategory: ModAssetCategory;
  builtinKind?: 'character' | 'scene' | 'battleScene';
  onSelect: (url: string, metaUrl?: string) => void;
  onClose: () => void;
}

const FolderTreeBranch: React.FC<{
  nodes: ModelFolderTreeNode[];
  depth: number;
  selectedFolder: string;
  expandedFolders: ReadonlySet<string>;
  onToggleExpand: (path: string) => void;
  onSelectFolder: (path: string) => void;
}> = ({
  nodes,
  depth,
  selectedFolder,
  expandedFolders,
  onToggleExpand,
  onSelectFolder,
}) => {
  return (
    <>
      {nodes.map((node) => {
        const hasChildren = node.children.length > 0;
        const expanded = expandedFolders.has(node.path);
        const active = selectedFolder === node.path;
        return (
          <div key={node.path}>
            <div
              style={{ paddingLeft: `${8 + depth * 12}px` }}
              className={`group flex items-center gap-1 rounded-md pr-1.5 py-1 text-[11px] transition ${
                active
                  ? 'bg-amber-500/20 font-semibold text-amber-200'
                  : 'text-stone-300 hover:bg-stone-800/70'
              }`}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleExpand(node.path);
                  }}
                  className="shrink-0 rounded p-0.5 text-stone-500 hover:text-stone-200"
                >
                  {expanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}
              <button
                type="button"
                onClick={() => onSelectFolder(active ? '' : node.path)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {active || expanded ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-stone-500" />
                )}
                <span className="truncate">{node.name}</span>
              </button>
              <span className="shrink-0 font-mono text-[10px] text-stone-500">{node.count}</span>
            </div>
            {hasChildren && expanded && (
              <FolderTreeBranch
                nodes={node.children}
                depth={depth + 1}
                selectedFolder={selectedFolder}
                expandedFolders={expandedFolders}
                onToggleExpand={onToggleExpand}
                onSelectFolder={onSelectFolder}
              />
            )}
          </div>
        );
      })}
    </>
  );
};

export const ModelPickerModal: React.FC<ModelPickerModalProps> = ({
  title,
  currentValue,
  importCategory,
  builtinKind,
  onSelect,
  onClose,
}) => {
  useLocale();
  const {
    mod,
    activeProject,
    mutateMod,
    registerModelAssets,
    addAssetCollection,
  } = useEditorStore();
  const { pushToast } = useGameStore();

  const [builtinPrefabs, setBuiltinPrefabs] = useState<ScenePrefabTemplate[]>([]);
  const [builtinScenes, setBuiltinScenes] = useState<BuiltinSceneGlbEntry[]>([]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<ModelPickerSourceFilter>('all');
  const [category, setCategory] = useState<ModelPickerCategoryFilter>(() => {
    if (builtinKind === 'character') return 'character';
    if (builtinKind === 'scene' || builtinKind === 'battleScene') return 'scene';
    return 'all';
  });
  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [folderFilter, setFolderFilter] = useState<string>('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(['assets', 'assets/models', 'builtin', 'builtin/scenes', 'builtin/props'])
  );
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [prefs, setPrefs] = useState(() => loadModelPickerPrefs());
  const [manualUrl, setManualUrl] = useState(currentValue);
  const [previewItem, setPreviewItem] = useState<ModelPickerItem | null>(null);
  const [importing, setImporting] = useState(false);

  // Batch collection management state
  const [batchMode, setBatchMode] = useState(false);
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(() => new Set());
  const [batchTargetCollection, setBatchTargetCollection] = useState<string>(DEFAULT_LOCAL_COLLECTION);
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEscapeKey(() => {
    if (previewItem) {
      setPreviewItem(null);
      return;
    }
    onClose();
  });

  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  useEffect(() => {
    let alive = true;
    void loadBuiltinAssetCatalog().then((cat) => {
      if (!alive) return;
      setBuiltinPrefabs(cat.prefabs.filter((p) => Boolean(p.gltfUrl)));
      setBuiltinScenes(cat.builtinAssets.scenes);
    });
    return () => {
      alive = false;
    };
  }, []);

  const allCollections = useMemo(() => getAllAssetCollections(mod), [mod]);

  // Unified catalog combining imported MOD 3D models + all built-in characters, props & scenes
  const allItems = useMemo<ModelPickerItem[]>(() => {
    const out: ModelPickerItem[] = [];

    for (const asset of mod.assets ?? []) {
      if (!isModelAssetFormat(asset.format)) continue;
      out.push({
        key: `local:${asset.path}`,
        url: asset.path,
        name: asset.name,
        source: 'imported',
        category: normalizeModelCategory(asset.category),
        format: inferModelPickerFormat(asset.path, asset.format),
        collection: getLocalAssetCollection(asset.collection),
        folderPath: extractModelFolderPath(asset.path, 'assets/models'),
        sizeBytes: asset.sizeBytes,
        subtitle: asset.tags?.length ? asset.tags.join(' · ') : undefined,
        assetId: asset.id,
      });
    }

    for (const pf of builtinPrefabs) {
      if (!pf.gltfUrl) continue;
      const colKey = `builtin:prefab:${pf.id}`;
      const cat: ModelPickerCategory = pf.category === 'character' ? 'character' : 'prop';
      out.push({
        key: colKey,
        url: pf.gltfUrl,
        name: pf.name,
        source: 'builtin',
        category: cat,
        format: inferModelPickerFormat(pf.gltfUrl),
        collection: getBuiltinAssetCollection(mod, colKey),
        folderPath:
          cat === 'character'
            ? 'builtin/characters'
            : `builtin/props/${pf.category || 'general'}`,
        subtitle: pf.category,
        builtinCollectionKey: colKey,
      });
    }

    for (const sc of builtinScenes) {
      const colKey = `builtin:scene:${sc.gltfUrl}`;
      const originTag = sc.gltfUrl.includes('/sample/')
        ? 'sample'
        : sc.gltfUrl.includes('/jyx2/')
          ? 'jyx2'
          : 'builtin';
      out.push({
        key: colKey,
        url: sc.gltfUrl,
        metaUrl: sc.metaUrl,
        name: sc.name,
        source: 'builtin',
        category: 'scene',
        format: inferModelPickerFormat(sc.gltfUrl),
        collection: getBuiltinAssetCollection(mod, colKey),
        folderPath: sc.isBattle ? 'builtin/scenes/battle' : 'builtin/scenes/explore',
        subtitle: sc.isBattle ? `${originTag} · ${t('战场')}` : originTag,
        builtinCollectionKey: colKey,
      });
    }

    return out;
  }, [mod, builtinPrefabs, builtinScenes]);

  const favoriteSet = useMemo(() => new Set(prefs.favoriteUrls), [prefs.favoriteUrls]);

  const availableFormats = useMemo(() => {
    const set = new Set<string>();
    for (const it of allItems) {
      if (it.format) set.add(it.format.toLowerCase());
    }
    return Array.from(set).sort();
  }, [allItems]);

  const sourceCounts = useMemo(() => {
    let imported = 0;
    let builtin = 0;
    let favorites = 0;
    let recent = 0;
    const recentSet = new Set(prefs.recentUrls);
    for (const it of allItems) {
      if (it.source === 'imported') imported += 1;
      else builtin += 1;
      if (favoriteSet.has(it.url)) favorites += 1;
      if (recentSet.has(it.url)) recent += 1;
    }
    return { all: allItems.length, imported, builtin, favorites, recent };
  }, [allItems, favoriteSet, prefs.recentUrls]);

  const collectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of allItems) {
      counts.set(it.collection, (counts.get(it.collection) ?? 0) + 1);
    }
    return counts;
  }, [allItems]);

  const treeSourceItems = useMemo(
    () =>
      filterModelPickerItems(allItems, {
        source,
        category,
        collection: collectionFilter,
        format: formatFilter,
        favorites: favoriteSet,
        recentUrls: prefs.recentUrls,
      }),
    [allItems, source, category, collectionFilter, formatFilter, favoriteSet, prefs.recentUrls]
  );

  const folderTree = useMemo(() => buildModelFolderTree(treeSourceItems), [treeSourceItems]);

  const filteredItems = useMemo(
    () =>
      filterModelPickerItems(allItems, {
        query,
        source,
        category,
        collection: collectionFilter,
        format: formatFilter,
        folderPath: folderFilter,
        favorites: favoriteSet,
        recentUrls: prefs.recentUrls,
      }),
    [
      allItems,
      query,
      source,
      category,
      collectionFilter,
      formatFilter,
      folderFilter,
      favoriteSet,
      prefs.recentUrls,
    ]
  );

  const recordRecentAndSelect = (url: string, metaUrl?: string) => {
    const clean = url.trim();
    if (clean) {
      const nextPrefs = {
        ...prefs,
        recentUrls: pushRecentModelUrl(prefs.recentUrls, clean),
      };
      setPrefs(nextPrefs);
      saveModelPickerPrefs(nextPrefs);
    }
    onSelect(clean, metaUrl);
    onClose();
  };

  const handleToggleFavorite = (url: string) => {
    const nextPrefs = {
      ...prefs,
      favoriteUrls: toggleFavoriteModelUrl(prefs.favoriteUrls, url),
    };
    setPrefs(nextPrefs);
    saveModelPickerPrefs(nextPrefs);
  };

  const handleToggleFolderExpand = (path: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleToggleCheck = (key: string) => {
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleCreateCollection = () => {
    const clean = newCollectionName.trim();
    if (!clean) return;
    addAssetCollection(clean);
    setBatchTargetCollection(clean);
    setCollectionFilter(clean);
    setNewCollectionName('');
    setCreatingCollection(false);
    pushToast(t('已创建素材集合「{name}」', { name: clean }), 'success');
  };

  const handleBatchAssignCollection = () => {
    if (checkedKeys.size === 0) return;
    const target = batchTargetCollection.trim() || DEFAULT_LOCAL_COLLECTION;
    const selectedItems = allItems.filter((it) => checkedKeys.has(it.key));
    if (selectedItems.length === 0) return;

    mutateMod((draft) => {
      if (!draft.assetCollections) draft.assetCollections = [];
      if (!draft.assetCollections.includes(target)) {
        draft.assetCollections.push(target);
      }
      for (const item of selectedItems) {
        if (item.source === 'imported') {
          const hit = (draft.assets ?? []).find(
            (a) => (item.assetId && a.id === item.assetId) || a.path === item.url
          );
          if (hit) hit.collection = target;
        } else if (item.builtinCollectionKey) {
          if (!draft.builtinAssetCollections) draft.builtinAssetCollections = {};
          draft.builtinAssetCollections[item.builtinCollectionKey] = target;
        }
      }
    });

    pushToast(
      t('已将 {count} 个模型批量归入集合「{collection}」', {
        count: selectedItems.length,
        collection: target,
      }),
      'success'
    );
    setCheckedKeys(new Set());
  };

  const handleImportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const targetCol =
        collectionFilter !== 'ALL' ? collectionFilter : DEFAULT_LOCAL_COLLECTION;
      const res = await importExternalModelFiles(
        activeProject,
        mod.meta.id,
        Array.from(fileList),
        importCategory,
        targetCol
      );
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入模型失败'), 'warn');
        return;
      }
      for (const ent of res.entries) invalidateThumbnailCache(ent.path);
      registerModelAssets(res.entries);
      pushToast(t('已导入并绑定模型【{name}】', { name: res.primaryEntry.name }), 'success');
      recordRecentAndSelect(res.primaryEntry.path);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const modalContent = (
    <div
      data-testid="model-picker-modal"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[84vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-950 text-xs text-stone-100 shadow-2xl">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-800 bg-stone-900/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Box className="h-4 w-4 shrink-0 text-amber-400" />
            <h3 className="truncate text-sm font-bold text-amber-200">{title}</h3>
            <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
              {filteredItems.length} / {allItems.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {importing ? t('导入中...') : t('导入本地模型')}
            </button>
            <button
              type="button"
              data-testid="model-picker-batch-btn"
              onClick={() => {
                setBatchMode((v) => !v);
                setCheckedKeys(new Set());
              }}
              className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition ${
                batchMode
                  ? 'border-emerald-500/60 bg-emerald-950/60 font-semibold text-emerald-200'
                  : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-600 hover:text-white'
              }`}
            >
              <Tag className="h-3.5 w-3.5" />
              {t('批量整理集合')}
            </button>
            <button
              type="button"
              data-testid="model-picker-close-btn"
              onClick={onClose}
              className="rounded-lg border border-stone-800 bg-stone-900 p-1.5 text-stone-400 hover:text-white"
              title={t('关闭')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Search + Source Tabs + Category / Format Filters */}
        <div className="space-y-2 border-b border-stone-800 bg-stone-900/50 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
              <input
                ref={searchInputRef}
                data-testid="model-picker-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('按名称、路径、格式（glb/fbx/obj）或集合关键字搜索...')}
                className="w-full rounded-lg border border-stone-700 bg-stone-950 py-1.5 pr-7 pl-8 text-xs text-stone-100 placeholder:text-stone-500 focus:border-amber-500 focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-500 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Source Tabs */}
            <div className="inline-flex flex-wrap rounded-lg border border-stone-800 bg-stone-950 p-0.5 text-[11px]">
              {(
                [
                  ['all', t('全部'), sourceCounts.all],
                  ['imported', t('已导入'), sourceCounts.imported],
                  ['builtin', t('内置模型'), sourceCounts.builtin],
                  ['favorites', t('收藏'), sourceCounts.favorites],
                  ['recent', t('最近使用'), sourceCounts.recent],
                ] as const
              ).map(([id, lbl, cnt]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`model-picker-source-${id}`}
                  onClick={() => setSource(id)}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 transition ${
                    source === id
                      ? 'bg-amber-500 font-bold text-stone-950'
                      : 'text-stone-400 hover:text-stone-100'
                  }`}
                >
                  {id === 'favorites' && <Star className="h-3 w-3" />}
                  {id === 'recent' && <Clock className="h-3 w-3" />}
                  <span>{lbl}</span>
                  <span className={`font-mono text-[10px] ${source === id ? 'text-stone-900' : 'text-stone-500'}`}>
                    {cnt}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Category Pills */}
            <div className="flex flex-wrap items-center gap-1">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`model-picker-cat-${tab.id}`}
                  onClick={() => setCategory(tab.id)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                    category === tab.id
                      ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                      : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {t(tab.label)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                className="rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
              >
                <option value="all">{t('全部格式')}</option>
                {availableFormats.map((fmt) => (
                  <option key={fmt} value={fmt}>
                    .{fmt.toUpperCase()}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  title={t('缩略图网格视图')}
                  className={`rounded p-1 ${
                    viewMode === 'grid'
                      ? 'bg-amber-500 text-stone-950'
                      : 'text-stone-400 hover:text-white'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  title={t('列表视图')}
                  className={`rounded p-1 ${
                    viewMode === 'list'
                      ? 'bg-amber-500 text-stone-950'
                      : 'text-stone-400 hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Main Body: Left Sidebar (Collections + Folder Tree) & Right Results */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-stone-800 bg-stone-900/40 p-2.5 space-y-4">
            {/* Custom Collections Section */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                  {t('自定义集合')}
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingCollection((v) => !v)}
                  className="flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                >
                  <FolderPlus className="h-3 w-3" /> {t('新建')}
                </button>
              </div>

              {creatingCollection && (
                <div className="flex items-center gap-1 px-1 py-1">
                  <input
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreateCollection();
                      if (e.key === 'Escape') setCreatingCollection(false);
                    }}
                    placeholder={t('输入集合名称...')}
                    className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCreateCollection}
                    className="rounded bg-amber-500 px-2 py-1 text-[10px] font-bold text-stone-950 hover:bg-amber-400"
                  >
                    {t('确定')}
                  </button>
                </div>
              )}

              <button
                type="button"
                data-testid="model-picker-col-ALL"
                onClick={() => setCollectionFilter('ALL')}
                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] transition ${
                  collectionFilter === 'ALL'
                    ? 'bg-amber-500/20 font-semibold text-amber-200'
                    : 'text-stone-300 hover:bg-stone-800/70'
                }`}
              >
                <span className="truncate">{t('全部集合')}</span>
                <span className="font-mono text-[10px] text-stone-500">{allItems.length}</span>
              </button>

              {allCollections.map((col) => {
                const active = collectionFilter === col;
                return (
                  <button
                    key={col}
                    type="button"
                    data-testid={`model-picker-col-${col}`}
                    onClick={() => setCollectionFilter(active ? 'ALL' : col)}
                    className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-[11px] transition ${
                      active
                        ? 'bg-amber-500/20 font-semibold text-amber-200'
                        : 'text-stone-300 hover:bg-stone-800/70'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5 truncate">
                      <Tag className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate">{t(col)}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-stone-500">
                      {collectionCounts.get(col) ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Folder Tree Section */}
            <div className="space-y-1 border-t border-stone-800/80 pt-3">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
                  {t('目录树浏览')}
                </span>
                {folderFilter && (
                  <button
                    type="button"
                    onClick={() => setFolderFilter('')}
                    className="text-[10px] text-amber-300 hover:text-amber-200"
                  >
                    {t('重置')}
                  </button>
                )}
              </div>
              {folderTree.length === 0 ? (
                <div className="px-2 py-2 text-[10px] text-stone-500">{t('暂无目录结构')}</div>
              ) : (
                <div className="space-y-0.5">
                  <FolderTreeBranch
                    nodes={folderTree}
                    depth={0}
                    selectedFolder={folderFilter}
                    expandedFolders={expandedFolders}
                    onToggleExpand={handleToggleFolderExpand}
                    onSelectFolder={setFolderFilter}
                  />
                </div>
              )}
            </div>
          </aside>

          {/* Right Results Area */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Batch Collection Bar */}
            {batchMode && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-800/60 bg-emerald-950/35 px-4 py-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-200">
                    {t('已勾选 {count} 个模型', { count: checkedKeys.size })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCheckedKeys(new Set(filteredItems.map((i) => i.key)))}
                    className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-200 hover:bg-stone-800"
                  >
                    {t('全选当前')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCheckedKeys(new Set())}
                    className="rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-400 hover:text-white"
                  >
                    {t('清空勾选')}
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-stone-400">{t('归入集合：')}</span>
                  <select
                    value={batchTargetCollection}
                    onChange={(e) => setBatchTargetCollection(e.target.value)}
                    className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-100"
                  >
                    {allCollections.map((c) => (
                      <option key={c} value={c}>
                        {t(c)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={checkedKeys.size === 0}
                    onClick={handleBatchAssignCollection}
                    className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-stone-950 hover:bg-emerald-400 disabled:opacity-40"
                  >
                    {t('应用到已选')}
                  </button>
                </div>
              </div>
            )}

            {/* Active Filter Breadcrumbs */}
            {(folderFilter || collectionFilter !== 'ALL' || formatFilter !== 'all' || query) && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-stone-800/70 bg-stone-900/30 px-4 py-1.5 text-[10px] text-stone-400">
                <span>{t('当前筛选：')}</span>
                {collectionFilter !== 'ALL' && (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-700/50 bg-emerald-950/50 px-1.5 py-0.5 text-emerald-200">
                    {t('集合')}: {t(collectionFilter)}
                    <button type="button" onClick={() => setCollectionFilter('ALL')}>
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )}
                {folderFilter && (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-700/50 bg-amber-950/50 px-1.5 py-0.5 font-mono text-amber-200">
                    {folderFilter}
                    <button type="button" onClick={() => setFolderFilter('')}>
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )}
                {formatFilter !== 'all' && (
                  <span className="inline-flex items-center gap-1 rounded border border-sky-700/50 bg-sky-950/50 px-1.5 py-0.5 uppercase text-sky-200">
                    .{formatFilter}
                    <button type="button" onClick={() => setFormatFilter('all')}>
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )}
                {query && (
                  <span className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-stone-200">
                    "{query}"
                    <button type="button" onClick={() => setQuery('')}>
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                )}
              </div>
            )}

            {/* Model Grid / List */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
              {filteredItems.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-stone-500">
                  <Sparkles className="h-7 w-7 text-stone-700" />
                  <div className="text-xs font-semibold text-stone-400">
                    {t('未找到匹配的 3D 模型')}
                  </div>
                  <p className="max-w-sm text-[11px] text-stone-500">
                    {t('可切换「全部类别」或清空筛选条件，也可直接点击右上角「导入本地模型」添加 .glb / .gltf / .fbx / .obj。')}
                  </p>
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {filteredItems.map((item) => {
                    const isSelected = currentValue === item.url;
                    const isFav = favoriteSet.has(item.url);
                    const isChecked = checkedKeys.has(item.key);
                    return (
                      <div
                        key={item.key}
                        data-testid={`model-picker-item-${item.name}`}
                        onClick={() => {
                          if (batchMode) {
                            handleToggleCheck(item.key);
                          } else {
                            recordRecentAndSelect(item.url, item.metaUrl);
                          }
                        }}
                        className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border p-2 transition ${
                          isSelected
                            ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/50'
                            : isChecked
                              ? 'border-emerald-400 bg-emerald-950/35'
                              : 'border-stone-800 bg-stone-900/75 hover:border-amber-500/50 hover:bg-stone-900'
                        }`}
                      >
                        {/* Top overlay controls */}
                        <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1">
                          {batchMode ? (
                            <span className="rounded bg-stone-950/85 p-0.5 text-emerald-300">
                              {isChecked ? (
                                <CheckSquare className="h-3.5 w-3.5" />
                              ) : (
                                <Square className="h-3.5 w-3.5 text-stone-400" />
                              )}
                            </span>
                          ) : (
                            <span className="rounded bg-stone-950/85 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-amber-300">
                              {item.format}
                            </span>
                          )}
                        </div>

                        <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFavorite(item.url);
                            }}
                            title={isFav ? t('取消收藏') : t('加入收藏')}
                            className={`rounded bg-stone-950/85 p-1 transition ${
                              isFav
                                ? 'text-amber-400'
                                : 'text-stone-400 opacity-75 hover:text-amber-300 hover:opacity-100'
                            }`}
                          >
                            <Star className={`h-3 w-3 ${isFav ? 'fill-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewItem(item);
                            }}
                            title={t('打开 3D 交互预览窗口')}
                            className="rounded bg-stone-950/85 p-1 text-stone-300 opacity-80 transition hover:text-sky-300 hover:opacity-100"
                          >
                            <Eye className="h-3 w-3" />
                          </button>
                        </div>

                        <Model3DThumbnail
                          url={item.url}
                          preset={item.category === 'character' ? 'character' : 'prop'}
                          className="h-24 w-full"
                          alt={item.name}
                        />

                        <div className="mt-2 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <div
                              className="truncate text-[11px] font-semibold text-stone-100"
                              title={item.name}
                            >
                              {item.name}
                            </div>
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`max-w-full truncate rounded border px-1 py-0.25 text-[9px] ${getCollectionBadgeClass(
                                item.collection
                              )}`}
                            >
                              {t(item.collection)}
                            </span>
                            <span className="rounded bg-stone-800 px-1 py-0.25 text-[9px] text-stone-400">
                              {t(CATEGORY_SHORT_LABEL[item.category])}
                            </span>
                          </div>
                          <div
                            className="truncate font-mono text-[9px] text-stone-500"
                            title={item.url}
                          >
                            {item.url}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredItems.map((item) => {
                    const isSelected = currentValue === item.url;
                    const isFav = favoriteSet.has(item.url);
                    const isChecked = checkedKeys.has(item.key);
                    return (
                      <div
                        key={item.key}
                        onClick={() => {
                          if (batchMode) handleToggleCheck(item.key);
                          else recordRecentAndSelect(item.url, item.metaUrl);
                        }}
                        className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-1.5 transition ${
                          isSelected
                            ? 'border-amber-400 bg-amber-500/15'
                            : isChecked
                              ? 'border-emerald-400 bg-emerald-950/35'
                              : 'border-stone-800/80 bg-stone-900/60 hover:border-amber-500/45 hover:bg-stone-900'
                        }`}
                      >
                        {batchMode && (
                          <span className="shrink-0 text-emerald-300">
                            {isChecked ? (
                              <CheckSquare className="h-4 w-4" />
                            ) : (
                              <Square className="h-4 w-4 text-stone-500" />
                            )}
                          </span>
                        )}
                        <Model3DThumbnail
                          url={item.url}
                          preset={item.category === 'character' ? 'character' : 'prop'}
                          className="h-10 w-10"
                          alt={item.name}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-stone-100">
                              {item.name}
                            </span>
                            <span className="rounded bg-stone-800 px-1 py-0.25 font-mono text-[9px] uppercase text-amber-300">
                              {item.format}
                            </span>
                            <span className="rounded bg-stone-800 px-1 py-0.25 text-[9px] text-stone-400">
                              {t(CATEGORY_SHORT_LABEL[item.category])}
                            </span>
                            <span
                              className={`truncate rounded border px-1 py-0.25 text-[9px] ${getCollectionBadgeClass(
                                item.collection
                              )}`}
                            >
                              {t(item.collection)}
                            </span>
                            {item.sizeBytes ? (
                              <span className="font-mono text-[9px] text-stone-500">
                                {formatFileSize(item.sizeBytes)}
                              </span>
                            ) : null}
                          </div>
                          <div className="truncate font-mono text-[10px] text-stone-500">
                            {item.url}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleFavorite(item.url);
                            }}
                            className={`rounded p-1.5 ${
                              isFav ? 'text-amber-400' : 'text-stone-500 hover:text-amber-300'
                            }`}
                          >
                            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewItem(item);
                            }}
                            className="rounded p-1.5 text-stone-400 hover:text-sky-300"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer: Direct URL Input + Confirm */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-800 bg-stone-900/85 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 text-[11px] text-stone-400">{t('模型路径：')}</span>
            <input
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') recordRecentAndSelect(manualUrl);
              }}
              placeholder={t('assets/models/...glb 或 /assets/...')}
              className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1 font-mono text-[11px] text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            {currentValue && (
              <button
                type="button"
                onClick={() => {
                  onSelect('');
                  onClose();
                }}
                className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] text-stone-300 hover:text-white"
              >
                {t('清除绑定')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-700 bg-stone-900 px-3 py-1.5 text-[11px] text-stone-300 hover:text-white"
            >
              {t('取消')}
            </button>
            <button
              type="button"
              onClick={() => recordRecentAndSelect(manualUrl)}
              className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-stone-950 hover:bg-amber-400"
            >
              {t('确定使用')}
            </button>
          </div>
        </footer>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga"
        onChange={(e) => void handleImportFiles(e)}
        className="hidden"
      />

      {previewItem && (
        <ModelPreviewModal
          title={previewItem.name}
          url={previewItem.url}
          preset={previewItem.category === 'character' ? 'character' : 'prop'}
          onClose={() => setPreviewItem(null)}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
