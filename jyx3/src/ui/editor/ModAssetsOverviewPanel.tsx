import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  Copy,
  Edit3,
  Eye,
  Film,
  Filter,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Music,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  countAssetsByExtension,
  filterAndRankAssets,
  isVideoAssetExt,
  normalizeAssetExtension,
} from '../../core/editor/assetSearch';
import {
  isLocalModAssetPath,
  useResolvedAsset,
} from '../../assets/assetResolver';
import {
  audioEngine,
  isBuiltinMusicUrl,
  resolveBuiltinMusicUrl,
  resolveModMusicPrefix,
} from '../../assets/audioEngine';
import {
  loadBuiltinAssetCatalog,
  type BuiltinCatalogPayload,
} from '../../assets/builtinCatalog';
import {
  getItemIconUrl,
  getPortraitUrl,
  resolveImageAssetUrl,
} from '../../assets/jyx2Assets';
import { withBasePath } from '../../platform/basePath';
import {
  getAllAssetCollections,
  getBuiltinAssetCollection,
  getLocalAssetCollection,
  isReservedCollection,
} from '../../core/mod/assetUsage';
import {
  isAudioAssetFormat,
  isImageAssetFormat,
  isModelAssetFormat,
} from '../../core/mod/modProjectFormat';
import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type ModAssetCategory,
  type ModAssetEntry,
} from '../../core/schema/modSchema';
import type { Jyx2VfxCatalog } from '../../core/vfx/jyx2VfxTypes';
import { loadJyx2VfxCatalog } from '../../engine/battle/Jyx2VfxPlayer';
import { invalidateThumbnailCache } from '../../engine/editor/AssetThumbnailRenderer';
import {
  deleteLocalProjectAsset,
  formatLocalAssetDisplayPath,
  hasLocalDiskFilesForAsset,
  importModAssetFiles,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import {
  AssetDetailModal,
  getCollectionBadgeClass,
  type InspectableAsset,
} from './AssetDetailModal';
import { Model3DThumbnail, VfxPrefabThumbnail } from './AssetPreviewWidgets';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

type TypeFilterKey =
  | 'all'
  | 'character_model'
  | 'scene_model'
  | 'vfx_prefab'
  | 'portrait'
  | 'icon'
  | 'audio'
  | 'video'
  | 'ui';

const TYPE_FILTER_TABS: Array<{ key: TypeFilterKey; label: string }> = [
  { key: 'all', label: '全部类型' },
  { key: 'character_model', label: '3D 角色' },
  { key: 'scene_model', label: '3D 场景模型' },
  { key: 'vfx_prefab', label: '战斗特效' },
  { key: 'portrait', label: '角色立绘' },
  { key: 'icon', label: '道具图标' },
  { key: 'audio', label: '音乐/音效' },
  { key: 'video', label: '视频动画' },
  { key: 'ui', label: '界面/贴图' },
];

const UPLOAD_CATEGORY_OPTIONS: Array<{ value: ModAssetCategory; label: string; accept: string }> = [
  {
    value: 'character',
    label: '3D 角色模型 (.glb/.gltf/.fbx/.obj)',
    accept: '.glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga',
  },
  {
    value: 'prop',
    label: '3D 场景模型 / 摆件 (.glb/.gltf/.fbx/.obj)',
    accept: '.glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga',
  },
  {
    value: 'chest',
    label: '3D 宝箱 / 器物 (.glb/.gltf/.fbx/.obj)',
    accept: '.glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga',
  },
  {
    value: 'portrait',
    label: '角色立绘图片 (.png/.jpg/.webp/.svg)',
    accept: '.png,.jpg,.jpeg,.webp,.svg',
  },
  {
    value: 'icon',
    label: '道具图标图片 (.png/.jpg/.webp/.svg)',
    accept: '.png,.jpg,.jpeg,.webp,.svg',
  },
  { value: 'audio', label: '音频文件 (.mp3/.wav/.ogg)', accept: '.mp3,.wav,.ogg' },
  {
    value: 'vfx',
    label: '技能特效贴图或 3D 模型',
    accept: '.png,.jpg,.jpeg,.webp,.svg,.glb,.gltf,.fbx,.obj',
  },
  {
    value: 'ui',
    label: '标题背景/Logo/UI 图片',
    accept: '.png,.jpg,.jpeg,.webp,.svg',
  },
  {
    value: 'terrain',
    label: '地形自定义地表贴图 (.png/.jpg/.webp)',
    accept: '.png,.jpg,.jpeg,.webp',
  },
];

interface UnifiedAssetCardItem extends InspectableAsset {
  collection: string;
  tags?: string[];
  sizeBytes?: number;
  typeBucket: Exclude<TypeFilterKey, 'all'>;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ModAssetsOverviewPanel: React.FC = () => {
  useLocale();
  const {
    mod,
    activeProject,
    pendingInspectAssetUrl,
    clearPendingInspectAsset,
    registerModelAssets,
    removeModelAsset,
    addAssetCollection,
    renameAssetCollection,
    deleteAssetCollection,
  } = useEditorStore();
  const { pushToast } = useGameStore();

  const [originFilter, setOriginFilter] = useState<'all' | 'local' | 'builtin'>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<TypeFilterKey>('all');
  const [extFilter, setExtFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pageLimit, setPageLimit] = useState(48);

  const [uploadCategory, setUploadCategory] = useState<ModAssetCategory>('portrait');
  const [uploadCollection, setUploadCollection] = useState<string>(DEFAULT_LOCAL_COLLECTION);
  const [importing, setImporting] = useState(false);

  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionInput, setNewCollectionInput] = useState('');
  const [renamingCol, setRenamingCol] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');

  const [builtinCatalog, setBuiltinCatalog] = useState<BuiltinCatalogPayload | null>(null);
  const [vfxCatalog, setVfxCatalog] = useState<Jyx2VfxCatalog | null>(null);
  const [inspectingAsset, setInspectingAsset] = useState<InspectableAsset | null>(null);
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<ModAssetEntry | null>(null);
  const [deletingAsset, setDeletingAsset] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadBuiltinAssetCatalog().then((cat) => setBuiltinCatalog(cat));
    void loadJyx2VfxCatalog().then((vfx) => setVfxCatalog(vfx));
  }, []);

  const allCollections = useMemo(() => getAllAssetCollections(mod), [mod]);
  const headPrefix = mod.jyx2Meta?.assetHeadPrefix ?? 'head';
  const musicPrefix = resolveModMusicPrefix(mod);

  // Assemble unified list of BOTH local project assets (本地集合 / custom) and built-in JYX2 assets (默认集合 / custom-retagged)
  const unifiedItems = useMemo<UnifiedAssetCardItem[]>(() => {
    const out: UnifiedAssetCardItem[] = [];

    // 1. Local project assets
    for (const entry of mod.assets ?? []) {
      const ext = normalizeAssetExtension(entry.format, entry.path);
      const isModel = isModelAssetFormat(entry.format);
      const isImg = isImageAssetFormat(entry.format);
      const isAudio = isAudioAssetFormat(entry.format);
      const isVideo = entry.category === 'video' || isVideoAssetExt(ext);
      const previewKind: InspectableAsset['previewKind'] = isModel
        ? 'model'
        : isAudio
          ? 'audio'
          : 'image';
      let typeBucket: UnifiedAssetCardItem['typeBucket'] = 'ui';
      if (isVideo) typeBucket = 'video';
      else if (isModel && entry.category === 'character') typeBucket = 'character_model';
      else if (isModel && entry.category === 'vfx') typeBucket = 'vfx_prefab';
      else if (isModel) typeBucket = 'scene_model';
      else if (entry.category === 'portrait') typeBucket = 'portrait';
      else if (entry.category === 'icon') typeBucket = 'icon';
      else if (entry.category === 'audio' || isAudio) typeBucket = 'audio';
      else if (entry.category === 'vfx' && !isImg) typeBucket = 'vfx_prefab';
      else typeBucket = 'ui';

      out.push({
        origin: 'local',
        key: entry.path,
        name: entry.name,
        subtitle: entry.path,
        previewKind,
        modelPreset: entry.category === 'character' ? 'character' : 'prop',
        url: entry.path,
        category: entry.category,
        format: ext,
        collection: getLocalAssetCollection(entry.collection),
        tags: entry.tags,
        sizeBytes: entry.sizeBytes,
        localEntry: entry,
        typeBucket,
      });
    }

    // 2. Built-in 98 JYX2 Authentic Battle VFX Prefabs
    for (const p of vfxCatalog?.prefabs ?? []) {
      const key = `builtin:vfx:${p.id}`;
      out.push({
        origin: 'builtin',
        key,
        name: p.name,
        subtitle: tr('{group} · {emittersCount}发射器', { group: p.group, emittersCount: p.emitters.length }),
        previewKind: 'vfx_prefab',
        url: p.sourcePath,
        vfxPrefabId: p.id,
        vfxMeta: {
          group: p.group,
          emitterCount: p.emitters.length,
          duration: p.duration,
          rotateBlock: p.rotateBlock,
          hasMeshes: Boolean(p.meshes?.length),
          hasFlipbooks: Boolean(p.flipbooks?.length),
        },
        category: 'vfx',
        format: 'vfx',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'vfx_prefab',
        canCloneToLocal: false,
      });
    }

    // 3. Built-in 3D Character GLBs & 3D Scene Model Prefabs (split cleanly into character_model vs scene_model)
    for (const pf of builtinCatalog?.prefabs ?? []) {
      const key = `builtin:prefab:${pf.id}`;
      const isChar = pf.category === 'character';
      out.push({
        origin: 'builtin',
        key,
        name: pf.name,
        subtitle: pf.sourceScene ? tr('来自 {sourceScene}', { sourceScene: pf.sourceScene }) : pf.rawName,
        previewKind: 'model',
        modelPreset: isChar ? 'character' : 'prop',
        url: pf.gltfUrl,
        category: isChar ? 'character' : 'prop',
        format: 'glb',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: isChar ? 'character_model' : 'scene_model',
        canCloneToLocal: !pf.gltfUrl.includes('#node='),
      });
    }

    // 4. Built-in Portraits
    const heads =
      headPrefix === 'sample-head' && (builtinCatalog?.builtinAssets.sampleHeads.length ?? 0) > 0
        ? builtinCatalog!.builtinAssets.sampleHeads
        : builtinCatalog?.builtinAssets.heads ?? [];
    for (const hid of heads) {
      const key = `builtin:head:${headPrefix}:${hid}`;
      out.push({
        origin: 'builtin',
        key,
        name: tr('立绘 #{hid}', { hid }),
        subtitle: `${headPrefix}/${hid}.png`,
        previewKind: 'image',
        url: getPortraitUrl(hid, headPrefix),
        builtinId: hid,
        category: 'portrait',
        format: 'png',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'portrait',
        canCloneToLocal: true,
      });
    }

    // 5. Built-in Item Icons
    for (const iid of builtinCatalog?.builtinAssets.items ?? []) {
      const key = `builtin:item:${iid}`;
      out.push({
        origin: 'builtin',
        key,
        name: tr('道具图标 #{iid}', { iid }),
        subtitle: `items/${iid}.png`,
        previewKind: 'image',
        url: getItemIconUrl(iid),
        builtinId: iid,
        category: 'icon',
        format: 'png',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'icon',
        canCloneToLocal: true,
      });
    }

    // 6. Built-in BGM & SFX
    for (const mid of builtinCatalog?.builtinAssets.musics ?? []) {
      const key = `builtin:bgm:${mid}`;
      const resolvedUrl = resolveBuiltinMusicUrl(mid, musicPrefix);
      out.push({
        origin: 'builtin',
        key,
        name: tr('原版配乐 #{mid}', { mid }),
        subtitle: resolvedUrl.replace(/^\/assets\/jyx2\//, ''),
        previewKind: 'audio',
        url: resolvedUrl,
        builtinId: mid,
        category: 'audio',
        format: 'mp3',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'audio',
        canCloneToLocal: true,
      });
    }
    for (const sfx of builtinCatalog?.builtinAssets.sfx ?? []) {
      const key = `builtin:sfx:${sfx}`;
      out.push({
        origin: 'builtin',
        key,
        name: sfx.replace(/\.[^.]+$/, ''),
        subtitle: `sfx/${sfx}`,
        previewKind: 'audio',
        url: withBasePath(`/assets/jyx2/sfx/${sfx}`),
        builtinId: sfx,
        category: 'audio',
        format: sfx.split('.').pop()?.toLowerCase() || 'wav',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'audio',
        canCloneToLocal: true,
      });
    }

    // 7. Built-in UI & VFX Textures
    for (const url of [
      ...(builtinCatalog?.builtinAssets.uiImages ?? []),
      ...(builtinCatalog?.builtinAssets.vfxTextures ?? []),
    ]) {
      const key = `builtin:ui:${url}`;
      const fname = url.split('/').pop() || url;
      out.push({
        origin: 'builtin',
        key,
        name: fname.replace(/\.[^.]+$/, ''),
        subtitle: url,
        previewKind: 'image',
        url,
        category: 'ui',
        format: fname.split('.').pop()?.toLowerCase() || 'png',
        collection: getBuiltinAssetCollection(mod, key),
        typeBucket: 'ui',
        canCloneToLocal: true,
      });
    }

    return out;
  }, [mod, builtinCatalog, vfxCatalog, headPrefix, musicPrefix]);

  // Auto-open a specific model when jumped from Character Library (#1578).
  useEffect(() => {
    if (!pendingInspectAssetUrl) return;
    const raw = pendingInspectAssetUrl.trim();
    const base = raw.split('#')[0];
    const match =
      unifiedItems.find((it) => it.url === raw) ??
      unifiedItems.find((it) => it.url === base);
    if (match) {
      setInspectingAsset(match);
    } else {
      const name = base.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') || raw;
      const ext = normalizeAssetExtension(undefined, base) || 'glb';
      setInspectingAsset({
        origin: /^\/?assets\/jyx2/i.test(base) ? 'builtin' : 'local',
        key: raw,
        name,
        previewKind: 'model',
        modelPreset: 'character',
        url: raw,
        category: 'character',
        format: ext,
      });
    }
    clearPendingInspectAsset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInspectAssetUrl, unifiedItems.length]);

  const countsByCollection = useMemo(() => {
    const map = new Map<string, number>();
    for (const col of allCollections) map.set(col, 0);
    for (const item of unifiedItems) {
      map.set(item.collection, (map.get(item.collection) ?? 0) + 1);
    }
    return map;
  }, [unifiedItems, allCollections]);

  const localCount = useMemo(
    () => unifiedItems.filter((item) => item.origin === 'local').length,
    [unifiedItems]
  );
  const builtinCount = unifiedItems.length - localCount;

  const baseFilteredItems = useMemo(
    () =>
      filterAndRankAssets(unifiedItems, {
        query: searchQuery,
        originFilter,
        collectionFilter,
        typeFilter: 'all',
        extFilter: 'all',
      }),
    [unifiedItems, originFilter, collectionFilter, searchQuery]
  );

  const countsByType = useMemo(() => {
    const map: Record<TypeFilterKey, number> = {
      all: 0,
      character_model: 0,
      scene_model: 0,
      vfx_prefab: 0,
      portrait: 0,
      icon: 0,
      audio: 0,
      video: 0,
      ui: 0,
    };
    const extScoped =
      extFilter === 'all'
        ? baseFilteredItems
        : baseFilteredItems.filter(
            (item) => normalizeAssetExtension(item.format, item.url) === extFilter
          );
    map.all = extScoped.length;
    for (const item of extScoped) {
      map[item.typeBucket] = (map[item.typeBucket] ?? 0) + 1;
    }
    return map;
  }, [baseFilteredItems, extFilter]);

  const typeScopedItems = useMemo(() => {
    if (typeFilter === 'all') return baseFilteredItems;
    return baseFilteredItems.filter((item) => item.typeBucket === typeFilter);
  }, [baseFilteredItems, typeFilter]);

  const extensionStats = useMemo(
    () => countAssetsByExtension(typeScopedItems),
    [typeScopedItems]
  );

  const filteredItems = useMemo(() => {
    if (extFilter === 'all') return typeScopedItems;
    return typeScopedItems.filter(
      (item) => normalizeAssetExtension(item.format, item.url) === extFilter
    );
  }, [typeScopedItems, extFilter]);

  const hasActiveFilters =
    originFilter !== 'all' ||
    collectionFilter !== 'ALL' ||
    typeFilter !== 'all' ||
    extFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const resetAllFilters = () => {
    setOriginFilter('all');
    setCollectionFilter('ALL');
    setTypeFilter('all');
    setExtFilter('all');
    setSearchQuery('');
    setPageLimit(48);
  };

  const visibleItems = filteredItems.slice(0, pageLimit);

  const activeUploadSpec =
    UPLOAD_CATEGORY_OPTIONS.find((o) => o.value === uploadCategory) ?? UPLOAD_CATEGORY_OPTIONS[0];

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const targetCol =
        uploadCollection === DEFAULT_BUILTIN_COLLECTION
          ? DEFAULT_LOCAL_COLLECTION
          : uploadCollection;
      const res = await importModAssetFiles(
        activeProject,
        mod.meta.id,
        files,
        uploadCategory,
        targetCol
      );
      if (!res.ok) {
        pushToast(res.error || tr('导入资产失败'), 'warn');
        return;
      }
      for (const ent of res.entries) invalidateThumbnailCache(ent.path);
      registerModelAssets(res.entries);
      pushToast(tr('已导入 {entriesCount} 个资源到集合「{targetCol}」', { entriesCount: res.entries.length, targetCol }), 'success');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleCreateCollection = () => {
    const clean = newCollectionInput.trim();
    if (!clean) return;
    addAssetCollection(clean);
    setCollectionFilter(clean);
    setUploadCollection(clean);
    setNewCollectionInput('');
    setAddingCollection(false);
    pushToast(tr('已新建资产集合「{clean}」', { clean }), 'success');
  };

  const handleCommitRename = (oldName: string) => {
    const next = renameInput.trim();
    if (next && next !== oldName) {
      renameAssetCollection(oldName, next);
      if (collectionFilter === oldName) setCollectionFilter(next);
      if (uploadCollection === oldName) setUploadCollection(next);
      pushToast(tr('已将资产集合重命名为「{next}」', { next }), 'success');
    }
    setRenamingCol(null);
    setRenameInput('');
  };

  const handleDeleteCollection = (colName: string) => {
    deleteAssetCollection(colName);
    if (collectionFilter === colName) setCollectionFilter('ALL');
    if (uploadCollection === colName) setUploadCollection(DEFAULT_LOCAL_COLLECTION);
    pushToast(tr('已删除自定义集合「{colName}」（原资产已归回默认/本地集合）', { colName }), 'info');
  };

  const handleConfirmDeleteLocal = async (
    entry: ModAssetEntry,
    { deleteDiskFiles }: { deleteDiskFiles: boolean }
  ) => {
    setDeletingAsset(true);
    try {
      const hasDisk = hasLocalDiskFilesForAsset(activeProject);
      const res = await deleteLocalProjectAsset(activeProject, mod.meta.id, entry.path, {
        deleteDiskFiles,
      });
      if (!res.ok) {
        pushToast(res.error || tr('删除本地资产失败'), 'warn');
        return;
      }
      invalidateThumbnailCache(entry.path);
      removeModelAsset(entry.path, { ignoreOnDisk: !deleteDiskFiles && hasDisk });
      pushToast(
        deleteDiskFiles && hasDisk
          ? tr('已删除资源【{name}】及本地磁盘文件', { name: entry.name })
          : hasDisk
            ? tr('已从清单移除资源【{name}】（本地磁盘文件已保留）', { name: entry.name })
            : tr('已删除资源【{name}】', { name: entry.name }),
        'info'
      );
      setPendingDeleteAsset(null);
    } finally {
      setDeletingAsset(false);
    }
  };

  const handleCopyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      pushToast(tr('已复制：{p}', { p }), 'info');
    } catch {
      pushToast(p, 'info');
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-stone-800 bg-stone-900 p-4">
      {/* Header + Import Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-amber-200">
            <Layers className="h-4 w-4 text-amber-400" />
            {tr('全量资产中心 (')}{unifiedItems.length})
          </h3>
          <p className="text-[11px] text-stone-400">
            {tr('统一预览、编辑并按「资产集合」（默认集合 / 本地集合 / 自定义集合）管理全部 3D 角色、3D 场景模型、98 套战斗特效、立绘、图标与音频，以及你的本地导入资产。')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label={tr('导入资产用途')}
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as ModAssetCategory)}
            className="rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
          >
            {UPLOAD_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {tr(opt.label)}
              </option>
            ))}
          </select>
          <select
            aria-label={tr('导入目标资产集合')}
            value={uploadCollection}
            onChange={(e) => setUploadCollection(e.target.value)}
            className="rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-amber-200"
            title={tr('导入后自动标注的资产集合')}
          >
            {allCollections
              .filter((c) => c !== DEFAULT_BUILTIN_COLLECTION)
              .map((c) => (
                <option key={c} value={c}>
                  {tr('导入到：')}{c}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {importing ? tr('导入中...') : tr('导入资产')}
          </button>
        </div>
      </div>

      {/* Quick Origin Filter (全部资产 / 我的导入资产 / 内置默认资产) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setOriginFilter('all');
            setPageLimit(48);
          }}
          className={`rounded-xl border px-3 py-1 text-xs font-semibold transition ${
            originFilter === 'all'
              ? 'border-amber-400 bg-amber-500 text-stone-950'
              : 'border-stone-800 bg-stone-950 text-stone-300 hover:border-stone-600'
          }`}
        >
          {tr('全部资产 (')}{unifiedItems.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setOriginFilter('local');
            setCollectionFilter('ALL');
            setPageLimit(48);
          }}
          className={`rounded-xl border px-3 py-1 text-xs font-semibold transition ${
            originFilter === 'local'
              ? 'border-emerald-400 bg-emerald-500 text-stone-950'
              : 'border-emerald-800/60 bg-emerald-950/40 text-emerald-200 hover:border-emerald-500'
          }`}
        >
          {tr('我的导入资产 (')}{localCount})
        </button>
        <button
          type="button"
          onClick={() => {
            setOriginFilter('builtin');
            setPageLimit(48);
          }}
          className={`rounded-xl border px-3 py-1 text-xs font-semibold transition ${
            originFilter === 'builtin'
              ? 'border-sky-400 bg-sky-500 text-stone-950'
              : 'border-sky-800/60 bg-sky-950/40 text-sky-200 hover:border-sky-500'
          }`}
        >
          {tr('内置默认资产 (')}{builtinCount})
        </button>
      </div>

      {/* Asset Collection Bar (默认集合 / 本地集合 / 自定义集合) */}
      <div className="space-y-2 rounded-xl border border-stone-800/90 bg-stone-950/75 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-stone-400">{tr('资产集合：')}</span>
            <button
              type="button"
              onClick={() => {
                setCollectionFilter('ALL');
                setPageLimit(48);
              }}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                collectionFilter === 'ALL'
                  ? 'border-amber-400 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
              }`}
            >
              {tr('全部集合 (')}{unifiedItems.length})
            </button>
            {allCollections.map((col) => {
              const count = countsByCollection.get(col) ?? 0;
              const active = collectionFilter === col;
              const reserved = isReservedCollection(col);
              if (renamingCol === col) {
                return (
                  <span key={col} className="inline-flex items-center gap-1">
                    <input
                      value={renameInput}
                      onChange={(e) => setRenameInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleCommitRename(col);
                        if (e.key === 'Escape') setRenamingCol(null);
                      }}
                      className="w-28 rounded border border-amber-500 bg-stone-900 px-1.5 py-0.5 text-[11px] text-stone-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleCommitRename(col)}
                      className="rounded bg-amber-500 p-0.5 text-stone-950"
                      title={tr('确认重命名')}
                    >
                      <Check className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingCol(null)}
                      className="rounded border border-stone-700 p-0.5 text-stone-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              }
              return (
                <div
                  key={col}
                  className={`inline-flex items-center rounded-full border transition ${
                    active
                      ? getCollectionBadgeClass(col) + ' ring-1 ring-amber-400/50'
                      : 'border-stone-800 bg-stone-900 text-stone-300 hover:border-stone-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCollectionFilter(col);
                      setPageLimit(48);
                    }}
                    className="px-2.5 py-0.5 text-[11px] font-medium"
                  >
                    {col} ({count})
                  </button>
                  {!reserved && (
                    <span className="flex items-center gap-0.5 pr-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingCol(col);
                          setRenameInput(col);
                        }}
                        title={tr('重命名集合「{col}」', { col })}
                        className="rounded p-0.5 text-stone-400 hover:text-amber-200"
                      >
                        <Edit3 className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCollection(col)}
                        title={tr('删除集合「{col}」', { col })}
                        className="rounded p-0.5 text-stone-500 hover:text-red-300"
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAddingCollection((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-emerald-700/60 bg-emerald-950/50 px-2.5 py-1 text-[11px] text-emerald-200 hover:bg-emerald-900/50"
          >
            <FolderPlus className="h-3.5 w-3.5" /> {tr('新建集合')}
          </button>
        </div>

        {addingCollection && (
          <div className="flex items-center gap-2 pt-1">
            <input
              aria-label={tr('新建资产集合名称')}
              value={newCollectionInput}
              placeholder={tr('输入新集合名称（如 自制门派、剧情专属、Boss特效）')}
              onChange={(e) => setNewCollectionInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateCollection();
              }}
              className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCreateCollection}
              className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-stone-950 hover:bg-amber-400"
            >
              {tr('确认新建')}
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingCollection(false);
                setNewCollectionInput('');
              }}
              className="rounded-lg border border-stone-700 px-2.5 py-1 text-xs text-stone-400 hover:text-white"
            >
              {tr('取消')}
            </button>
          </div>
        )}
      </div>

      {/* Type Tabs + Fuzzy Search */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1" data-testid="asset-type-filters">
            {TYPE_FILTER_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                data-testid={`asset-type-tab-${tab.key}`}
                onClick={() => {
                  setTypeFilter(tab.key);
                  setPageLimit(48);
                }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                  typeFilter === tab.key
                    ? 'border-amber-500/70 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                }`}
              >
                {tr(tab.label)} ({countsByType[tab.key]})
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <div className="relative min-w-[240px]">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-stone-500" />
              <input
                aria-label={tr('搜索资产')}
                data-testid="asset-fuzzy-search-input"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPageLimit(48);
                }}
                placeholder={tr('模糊查找文件名、.后缀、标签、集合…')}
                className="w-full rounded-lg border border-stone-800 bg-stone-950 py-1 pr-7 pl-8 text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title={tr('清除搜索')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-stone-500 hover:text-stone-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                data-testid="asset-reset-filters-btn"
                onClick={resetAllFilters}
                title={tr('重置全部筛选')}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-300 hover:border-amber-500/60 hover:text-amber-200"
              >
                <RotateCcw className="h-3 w-3" /> {tr('重置')}
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Extension / Suffix Filter Chips */}
        {extensionStats.length > 0 && (
          <div
            data-testid="asset-ext-filters"
            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-800/80 bg-stone-950/60 px-2.5 py-1.5"
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-stone-400">
              <Filter className="h-3 w-3 text-amber-400/80" /> {tr('后缀筛选：')}
            </span>
            <button
              type="button"
              data-testid="asset-ext-chip-all"
              onClick={() => {
                setExtFilter('all');
                setPageLimit(48);
              }}
              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                extFilter === 'all'
                  ? 'border-amber-500/70 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
              }`}
            >
              {tr('全部后缀')} ({typeScopedItems.length})
            </button>
            {extensionStats.map(({ ext, count }) => (
              <button
                key={ext}
                type="button"
                data-testid={`asset-ext-chip-${ext}`}
                onClick={() => {
                  setExtFilter((prev) => (prev === ext ? 'all' : ext));
                  setPageLimit(48);
                }}
                className={`rounded-md border px-2 py-0.5 font-mono text-[10px] transition ${
                  extFilter === ext
                    ? 'border-sky-400/80 bg-sky-500/20 font-semibold text-sky-200'
                    : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-600 hover:text-stone-200'
                }`}
              >
                .{ext} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Asset Grid */}
      {visibleItems.length === 0 ? (
        <div className="rounded-xl border border-stone-800 bg-stone-950/60 p-6 text-center text-xs text-stone-500">
          {tr('当前集合与筛选条件下暂无资产。你可以点击「导入资产」添加到本地集合，或点击任意「默认集合」资产将其标注到自定义集合。')}
        </div>
      ) : (
        <>
          <div
            className="grid gap-2.5"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))' }}
          >
            {visibleItems.map((item) => (
              <div
                key={item.key}
                className="group flex flex-col overflow-hidden rounded-xl border border-stone-800 bg-stone-950/90 transition hover:border-amber-500/60"
              >
                <div
                  onClick={() => setInspectingAsset(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setInspectingAsset(item);
                  }}
                  className="relative flex h-24 cursor-pointer items-center justify-center border-b border-stone-800/80 bg-stone-950"
                >
                  {item.previewKind === 'model' ? (
                    <Model3DThumbnail
                      url={item.url}
                      preset={item.modelPreset ?? 'prop'}
                      className="h-full w-full rounded-none border-0"
                      alt={item.name}
                    />
                  ) : item.previewKind === 'vfx_prefab' && item.vfxPrefabId ? (
                    <VfxPrefabThumbnail
                      prefabId={item.vfxPrefabId}
                      groupLabel={item.vfxMeta?.group}
                      className="h-full w-full rounded-none border-0"
                      alt={item.name}
                    />
                  ) : item.typeBucket === 'video' ? (
                    <div className="flex flex-col items-center gap-1 text-fuchsia-300">
                      <Film className="h-7 w-7" />
                      <span className="text-[10px] uppercase">{item.format}</span>
                    </div>
                  ) : item.previewKind === 'image' ? (
                    <ResolvedAssetImg path={item.url} alt={item.name} />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-emerald-300">
                      <Music className="h-7 w-7" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          audioEngine.previewAudio(
                            item.builtinId ?? item.url,
                            isBuiltinMusicUrl(item.url) ? 'bgm' : 'sfx',
                            musicPrefix
                          );
                        }}
                        className="flex items-center gap-1 rounded bg-emerald-950/80 px-2 py-0.5 text-[10px] hover:bg-emerald-900"
                      >
                        <Volume2 className="h-3 w-3" /> {tr('试听')}
                      </button>
                    </div>
                  )}

                  <span
                    className={`absolute top-1 left-1 max-w-[65%] truncate rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${getCollectionBadgeClass(item.collection)}`}
                  >
                    {item.collection}
                  </span>
                  <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                    {item.format}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between gap-1.5 p-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-[11px] font-semibold text-stone-100">
                      {item.typeBucket === 'character_model' ? (
                        <Users className="h-3 w-3 shrink-0 text-violet-400" />
                      ) : item.previewKind === 'model' ? (
                        <Box className="h-3 w-3 shrink-0 text-amber-400" />
                      ) : item.previewKind === 'vfx_prefab' ? (
                        <Sparkles className="h-3 w-3 shrink-0 text-emerald-400" />
                      ) : item.typeBucket === 'video' ? (
                        <Film className="h-3 w-3 shrink-0 text-fuchsia-400" />
                      ) : item.previewKind === 'image' ? (
                        <ImageIcon className="h-3 w-3 shrink-0 text-sky-400" />
                      ) : (
                        <Music className="h-3 w-3 shrink-0 text-emerald-400" />
                      )}
                      <span className="truncate">{item.name}</span>
                    </div>
                    <div className="truncate text-[9px] text-stone-500" title={item.subtitle}>
                      {item.subtitle}
                    </div>
                    {item.tags && item.tags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.tags.slice(0, 3).map((t) => (
                          <span
                            key={t}
                            className="rounded bg-stone-800 px-1 py-0.2 text-[9px] text-stone-300"
                          >
                            #{t}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setInspectingAsset(item)}
                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Eye className="h-2.5 w-2.5" /> {tr('预览/编辑')}
                    </button>
                    <div className="flex items-center gap-1">
                      {item.sizeBytes ? (
                        <span className="text-[9px] text-stone-500">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyPath(item.vfxPrefabId ?? item.builtinId ?? item.url)
                        }
                        title={tr('复制路径或标识')}
                        className="rounded border border-stone-800 p-1 text-stone-400 hover:border-amber-500 hover:text-amber-200"
                      >
                        <Copy className="h-2.5 w-2.5" />
                      </button>
                      {item.origin === 'local' && item.localEntry && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteAsset(item.localEntry!)}
                          aria-label={tr('删除本地资产 {name}', { name: item.localEntry.name })}
                          title={tr('删除本地资产')}
                          className="rounded border border-stone-800 p-1 text-stone-500 hover:border-red-600 hover:text-red-300"
                        >
                          <Trash2 className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {filteredItems.length > visibleItems.length && (
            <div className="flex items-center justify-center pt-1">
              <button
                type="button"
                onClick={() => setPageLimit((n) => n + 48)}
                className="rounded-lg border border-stone-700 bg-stone-950 px-4 py-1.5 text-xs text-stone-200 hover:border-amber-500 hover:text-amber-200"
              >
                {tr('加载更多资产（已显示')} {visibleItems.length} / {filteredItems.length}）
              </button>
            </div>
          )}
        </>
      )}

      <input
        ref={fileRef}
        type="file"
        multiple
        accept={activeUploadSpec.accept}
        onChange={(e) => void handleImport(e)}
        className="hidden"
      />

      {inspectingAsset && (
        <AssetDetailModal
          asset={inspectingAsset}
          onClose={() => setInspectingAsset(null)}
          onSwitchAsset={(next) => setInspectingAsset(next)}
        />
      )}

      {pendingDeleteAsset && (
        <DeleteLocalConfirmModal
          title={tr('删除本地资产')}
          targetName={pendingDeleteAsset.name}
          targetKindLabel={tr('本地导入资产')}
          localPath={formatLocalAssetDisplayPath(activeProject, pendingDeleteAsset.path)}
          supportsDeleteLocalFiles={hasLocalDiskFilesForAsset(activeProject)}
          keepFilesDescription={tr('仅从当前 MOD 资产清单中移除，本地工程目录下的原文件将保留在磁盘上（请记得保存工程以同步清单）。')}
          deleteFilesWarning={tr('危险操作：将从资产清单移除，并永久删除本地磁盘上的对应资源文件，此操作无法撤销！')}
          nonDiskNotice={tr('该资产存储在浏览器本地缓存中，确认后将从当前 MOD 与浏览器缓存中删除。')}
          confirmLabelWhenKeeping={tr('仅从清单移除（保留本地文件）')}
          confirmLabelWhenDeletingFiles={tr('确认并删除本地文件')}
          busy={deletingAsset}
          onCancel={() => setPendingDeleteAsset(null)}
          onConfirm={(opts) => handleConfirmDeleteLocal(pendingDeleteAsset, opts)}
        />
      )}
    </div>
  );
};

const ResolvedAssetImg: React.FC<{ path: string; alt: string }> = ({ path, alt }) => {
  useLocale();
  const { url: resolved, pending } = useResolvedAsset(path);
  const src = pending && isLocalModAssetPath(path) ? '' : resolved || resolveImageAssetUrl(path);
  if (!src) {
    return <div className="h-full w-full animate-pulse bg-stone-900/50" />;
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className="h-full w-full object-contain p-1"
    />
  );
};
