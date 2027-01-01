import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Crosshair,
  Eye,
  FolderUp,
  Globe,
  Link2,
  MapPin,
  Paintbrush,
  Palette,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  loadBuiltinAssetCatalog,
  type BuiltinSceneGlbEntry,
} from '../../assets/builtinCatalog';
import type { ScenePrefabTemplate } from '../../core/editor/sceneAssetCatalog';
import {
  getAllAssetCollections,
  getLocalAssetCollection,
} from '../../core/mod/assetUsage';
import {
  inferModelFormatFromPath,
  isModelAssetFormat,
  sanitizeProjectFileStem,
} from '../../core/mod/modProjectFormat';
import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type ModAssetCategory,
  type ModAssetEntry,
} from '../../core/schema/modSchema';
import { invalidateThumbnailCache } from '../../engine/editor/AssetThumbnailRenderer';
import {
  deleteLocalProjectAsset,
  formatLocalAssetDisplayPath,
  hasLocalDiskFilesForAsset,
  importExternalModelFiles,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { useEscapeKey } from '../common/useEscapeKey';
import {
  AssetDetailModal,
  getCollectionBadgeClass,
  type InspectableAsset,
} from './AssetDetailModal';
import { Model3DThumbnail, ModelPreviewModal } from './AssetPreviewWidgets';
import { ModelMaterialEditorModal } from './ModelMaterialEditorModal';
import { ModelPickerModal } from './ModelPickerModal';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

const CATEGORY_LABELS: Record<ModAssetCategory, string> = {
  prop: '3D 场景模型',
  character: '3D 角色',
  chest: '3D 宝箱/器物',
  scene: '3D 场景模型',
  portrait: '角色立绘',
  icon: '道具图标',
  audio: '音效/乐曲',
  vfx: '技能特效',
  ui: '界面图片',
  video: '过场视频',
  terrain: '自定义地形贴图',
  animation: '动画片段',
  texture: '共享材质贴图',
};

const MODEL_CATEGORIES: Array<Extract<ModAssetCategory, 'prop' | 'character' | 'chest'>> = [
  'prop',
  'character',
  'chest',
];

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ModelSelectorField: React.FC<{
  label: string;
  value: string;
  category: ModAssetCategory;
  placeholder?: string;
  builtinKind?: 'character' | 'scene' | 'battleScene';
  onChange: (nextUrl: string) => void;
  onSelectSceneWithMeta?: (gltfUrl: string, metaUrl?: string) => void;
}> = ({
  label,
  value,
  category,
  placeholder,
  builtinKind,
  onChange,
  onSelectSceneWithMeta,
}) => {
  useLocale();
  const { mod, activeProject, registerModelAssets } = useEditorStore();
  const { pushToast } = useGameStore();
  const [importing, setImporting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [builtinChars, setBuiltinChars] = useState<ScenePrefabTemplate[]>([]);
  const [builtinScenes, setBuiltinScenes] = useState<BuiltinSceneGlbEntry[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!builtinKind) return;
    void loadBuiltinAssetCatalog().then((cat) => {
      if (builtinKind === 'character') {
        setBuiltinChars(cat.prefabs.filter((p) => p.category === 'character'));
      } else {
        setBuiltinScenes(
          builtinKind === 'battleScene'
            ? cat.builtinAssets.scenes.filter((s) => s.isBattle)
            : cat.builtinAssets.scenes
        );
      }
    });
  }, [builtinKind]);

  const assets = useMemo(
    () => (mod.assets ?? []).filter((a) => isModelAssetFormat(a.format)),
    [mod.assets]
  );

  const matchedSummary = useMemo(() => {
    if (!value) return null;
    const localHit = assets.find((a) => a.path === value);
    if (localHit) {
      return {
        name: localHit.name,
        badge: getLocalAssetCollection(localHit.collection),
        format: localHit.format.toUpperCase(),
      };
    }
    const charHit = builtinChars.find((c) => c.gltfUrl === value);
    if (charHit) {
      return { name: charHit.name, badge: DEFAULT_BUILTIN_COLLECTION, format: 'GLB' };
    }
    const sceneHit = builtinScenes.find((s) => s.gltfUrl === value);
    if (sceneHit) {
      return { name: sceneHit.name, badge: DEFAULT_BUILTIN_COLLECTION, format: 'GLB' };
    }
    const tail = value.split('/').pop() || value;
    return { name: tail, badge: '', format: '' };
  }, [value, assets, builtinChars, builtinScenes]);

  const totalModelCount =
    assets.length +
    (builtinKind === 'character'
      ? builtinChars.length
      : builtinKind === 'scene' || builtinKind === 'battleScene'
        ? builtinScenes.length
        : 0);

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importExternalModelFiles(
        activeProject,
        mod.meta.id,
        Array.from(fileList),
        category
      );
      if (!res.ok || !res.primaryEntry) {
        pushToast(res.error || t('导入模型失败'), 'warn');
        return;
      }
      for (const ent of res.entries) invalidateThumbnailCache(ent.path);
      registerModelAssets(res.entries);
      onChange(res.primaryEntry.path);
      pushToast(t('已导入并绑定模型【{name}】', { name: res.primaryEntry.name }), 'success');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <label className="min-w-0 text-[11px] text-stone-400">{label}</label>
        <div className="flex shrink-0 items-center gap-1">
          {value && (
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/60"
              title={t('打开 3D 交互预览窗口')}
            >
              <Eye className="h-2.5 w-2.5 shrink-0" /> {t('预览')}
            </button>
          )}
          <button
            type="button"
            disabled={importing}
            onClick={() => fileRef.current?.click()}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            title={t('从本地选择 .glb / .gltf(+纹理) / .fbx / .obj 文件导入并自动绑定')}
          >
            <Upload className="h-2.5 w-2.5 shrink-0" />
            {importing ? t('导入中...') : t('导入模型')}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="shrink-0 whitespace-nowrap rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-400 hover:text-white"
            >
              {t('清除')}
            </button>
          )}
        </div>
      </div>

      {/* Unified Searchable Model Picker Trigger */}
      <button
        type="button"
        data-testid="model-picker-open-btn"
        onClick={() => setPickerOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-left text-[11px] text-stone-200 transition hover:border-amber-500/60 hover:bg-stone-900"
      >
        {value ? (
          <Model3DThumbnail
            url={value}
            preset={category === 'character' ? 'character' : 'prop'}
            className="h-8 w-8"
            alt={matchedSummary?.name || label}
          />
        ) : (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-stone-800 bg-stone-900 text-stone-500">
            <Search className="h-3.5 w-3.5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium text-stone-100">
              {matchedSummary ? matchedSummary.name : t('搜索或浏览 3D 模型库...')}
            </span>
            {matchedSummary?.format && (
              <span className="shrink-0 rounded bg-stone-800 px-1 py-0.25 font-mono text-[9px] text-amber-300">
                {matchedSummary.format}
              </span>
            )}
            {matchedSummary?.badge && (
              <span
                className={`shrink-0 rounded border px-1 py-0.25 text-[9px] ${getCollectionBadgeClass(
                  matchedSummary.badge
                )}`}
              >
                {t(matchedSummary.badge)}
              </span>
            )}
          </div>
          <div className="truncate text-[10px] text-stone-500">
            {value
              ? value
              : totalModelCount > 0
                ? t('支持关键字搜索、集合/目录树筛选、收藏与最近使用（共 {count} 个可用模型）', {
                    count: totalModelCount,
                  })
                : t('支持关键字搜索、集合/目录树筛选、收藏与最近使用')}
          </div>
        </div>
        <span className="shrink-0 rounded border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
          {t('浏览')}
        </span>
      </button>

      <input
        value={value}
        placeholder={placeholder ?? t('assets/models/...glb 或 /assets/...')}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2 py-1.5 text-xs text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
      />
      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga"
        onChange={(e) => void handleImport(e)}
        className="hidden"
      />
      {previewOpen && value && (
        <ModelPreviewModal
          title={label}
          url={value}
          preset={category === 'character' ? 'character' : 'prop'}
          onClose={() => setPreviewOpen(false)}
        />
      )}
      {pickerOpen && (
        <ModelPickerModal
          title={label}
          currentValue={value}
          importCategory={category}
          builtinKind={builtinKind}
          onSelect={(url, metaUrl) => {
            if (url && onSelectSceneWithMeta && metaUrl !== undefined) {
              onSelectSceneWithMeta(url, metaUrl);
            } else {
              onChange(url);
            }
          }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </div>
  );
};

export const ModelAssetLibrary: React.FC<{
  defaultCharacterId: string;
  onGetViewportPoint: () => { x: number; y: number; z: number };
  onApplyToSelected?: (assetPath: string, category: ModAssetCategory) => void;
  selectedLabel?: string | null;
  searchQuery?: string;
  importTriggerTick?: number;
}> = ({
  defaultCharacterId,
  onGetViewportPoint,
  onApplyToSelected,
  selectedLabel,
  searchQuery = '',
  importTriggerTick = 0,
}) => {
  useLocale();
  const {
    mod,
    activeProject,
    selectedSceneId,
    setPlacementTool,
    addPropAt,
    addNpcToScene,
    addChestToScene,
    mutateMod,
    registerModelAssets,
    removeModelAsset,
  } = useEditorStore();
  const { pushToast } = useGameStore();

  const [category, setCategory] = useState<ModAssetCategory>('prop');
  const [uploadCollection, setUploadCollection] = useState<string>(DEFAULT_LOCAL_COLLECTION);
  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');
  const [modelKindFilter, setModelKindFilter] = useState<'all' | 'character' | 'scene_model'>('all');
  const [draggingOver, setDraggingOver] = useState(false);
  const [importing, setImporting] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [remoteName, setRemoteName] = useState('');
  const [inspectAsset, setInspectAsset] = useState<InspectableAsset | null>(null);
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<ModAssetEntry | null>(null);
  const [deletingAsset, setDeletingAsset] = useState(false);
  const [materialLibraryOpen, setMaterialLibraryOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  useEscapeKey(() => setImportModalOpen(false), importModalOpen);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastImportTickRef = useRef(importTriggerTick);

  useEffect(() => {
    if (importTriggerTick > lastImportTickRef.current) {
      lastImportTickRef.current = importTriggerTick;
      setImportModalOpen(true);
    }
  }, [importTriggerTick]);

  const allCollections = useMemo(
    () => getAllAssetCollections(mod).filter((c) => c !== DEFAULT_BUILTIN_COLLECTION),
    [mod]
  );

  const allModelAssets = useMemo(
    () => (mod.assets ?? []).filter((a) => isModelAssetFormat(a.format)),
    [mod.assets]
  );

  const assets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allModelAssets.filter((a) => {
      if (collectionFilter !== 'ALL' && getLocalAssetCollection(a.collection) !== collectionFilter) {
        return false;
      }
      if (modelKindFilter === 'character') {
        if (a.category !== 'character') return false;
      } else if (modelKindFilter === 'scene_model') {
        if (a.category === 'character') return false;
      }
      if (q) {
        const hay = `${a.name} ${a.path} ${getLocalAssetCollection(a.collection)} ${a.format}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allModelAssets, collectionFilter, modelKindFilter, searchQuery]);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setImporting(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await importExternalModelFiles(
        activeProject,
        mod.meta.id,
        files,
        category,
        uploadCollection
      );
      if (!res.ok) {
        pushToast(res.error || t('导入外部模型失败'), 'warn');
        return;
      }
      for (const ent of res.entries) invalidateThumbnailCache(ent.path);
      registerModelAssets(res.entries);
      pushToast(
        t('已导入 {entriesCount} 个 3D 模型到集合「{uploadCollection}」{val}', { entriesCount: res.entries.length, uploadCollection, val: activeProject?.backend === 'disk-path' ? t('（已写入本地工程目录）') : '' }),
        'success'
      );
      setImportModalOpen(false);
    } finally {
      setImporting(false);
    }
  };

  const handleAddRemoteUrl = () => {
    const cleanUrl = remoteUrl.trim();
    if (!cleanUrl) return;
    const fmt = inferModelFormatFromPath(cleanUrl) ?? 'glb';
    const rawName =
      remoteName.trim() ||
      cleanUrl.split(/[/?#]/).filter(Boolean).pop()?.replace(/\.[^.]+$/, '') ||
      t('外部模型');
    const entry: ModAssetEntry = {
      id: `asset_url_${sanitizeProjectFileStem(rawName)}_${Date.now().toString(36).slice(-4)}`,
      name: rawName,
      path: cleanUrl,
      category,
      format: fmt,
      collection: uploadCollection,
      addedAt: new Date().toISOString(),
    };
    registerModelAssets([entry]);
    setRemoteUrl('');
    setRemoteName('');
    setImportModalOpen(false);
    pushToast(t('已登记外部模型 URL【{name}】到「{uploadCollection}」', { name: entry.name, uploadCollection }), 'success');
  };

  const handleStartBrush = (entry: ModAssetEntry) => {
    if (entry.category === 'scene') {
      mutateMod((d) => {
        const sc = d.scenes.find((s) => s.id === selectedSceneId);
        if (sc) sc.sceneGltfUrl = entry.path;
      });
      pushToast(t('已将【{name}】设为当前场景 3D 底图', { name: entry.name }), 'success');
      return;
    }
    if (entry.category === 'character') {
      setPlacementTool({
        kind: 'npc',
        characterId: defaultCharacterId,
        entityKind: 'npc',
        gltfUrl: entry.path,
      });
      return;
    }
    if (entry.category === 'chest') {
      setPlacementTool({
        kind: 'chest',
        name: entry.name,
        silver: 100,
        gltfUrl: entry.path,
      });
      return;
    }
    setPlacementTool({
      kind: 'prop',
      propKind: 'rock',
      gltfUrl: entry.path,
      name: entry.name,
    });
  };

  const handlePlaceCenter = (entry: ModAssetEntry) => {
    if (entry.category === 'scene') {
      handleStartBrush(entry);
      return;
    }
    const pt = onGetViewportPoint();
    if (entry.category === 'character') {
      addNpcToScene(defaultCharacterId, pt, { entityKind: 'npc', gltfUrl: entry.path });
    } else if (entry.category === 'chest') {
      addChestToScene(pt, { name: entry.name, silver: 100, gltfUrl: entry.path });
    } else {
      addPropAt('rock', pt, entry.path, entry.name);
    }
    pushToast(t('已在视口中心放置【{name}】', { name: entry.name }), 'success');
  };

  const handleConfirmDeleteAsset = async (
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
        pushToast(res.error || t('删除模型资源失败'), 'warn');
        return;
      }
      invalidateThumbnailCache(entry.path);
      removeModelAsset(entry.path, { ignoreOnDisk: !deleteDiskFiles && hasDisk });
      pushToast(
        deleteDiskFiles && hasDisk
          ? t('已删除模型【{name}】及本地磁盘文件', { name: entry.name })
          : hasDisk
            ? t('已从清单移除模型【{name}】（本地磁盘文件已保留）', { name: entry.name })
            : t('已移除模型【{name}】', { name: entry.name }),
        'info'
      );
      setPendingDeleteAsset(null);
    } finally {
      setDeletingAsset(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2.5 text-xs">
      {/* Compact Filter Bar (#1579: reclaim space for the model grid) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
          {(
            [
              { id: 'all', label: t('全部模型') },
              { id: 'character', label: t('3D 角色') },
              { id: 'scene_model', label: t('3D 场景模型') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setModelKindFilter(tab.id)}
              className={`rounded-md border px-2 py-0.5 transition ${
                modelKindFilter === tab.id
                  ? 'border-amber-500/70 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
          {allCollections.length > 1 && (
            <>
              <span className="mx-0.5 text-stone-700">|</span>
              <button
                type="button"
                onClick={() => setCollectionFilter('ALL')}
                className={`rounded-full border px-2 py-0.5 ${
                  collectionFilter === 'ALL'
                    ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                    : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                }`}
              >
                {t('全部 (')}{allModelAssets.length})
              </button>
              {allCollections.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCollectionFilter(c)}
                  className={`rounded-full border px-2 py-0.5 ${
                    collectionFilter === c
                      ? getCollectionBadgeClass(c)
                      : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {c}
                </button>
              ))}
            </>
          )}
        </div>
        <div className="flex items-center gap-2 text-[10px] text-stone-400">
          <span className="font-semibold">
            {t('工程模型库 (')}{assets.length})
          </span>
          <button
            type="button"
            onClick={() => setMaterialLibraryOpen(true)}
            className="inline-flex items-center gap-1 rounded border border-amber-600/50 bg-amber-950/35 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-900/45"
          >
            <Palette className="h-3 w-3" />
            {t('共享材质库')}
          </button>
        </div>
      </div>

      {/* Model Grid with Compact Import Tile as First Card */}
      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}
      >
        <button
          type="button"
          data-testid="local-model-import-tile"
          onClick={() => setImportModalOpen(true)}
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingOver(true);
          }}
          onDragLeave={() => setDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingOver(false);
            const dropped = Array.from(e.dataTransfer.files);
            void handleFiles(dropped);
          }}
          className={`flex min-h-[96px] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-2.5 text-center transition ${
            draggingOver
              ? 'border-amber-400 bg-amber-500/15 text-amber-200'
              : 'border-stone-700 bg-stone-950/70 text-stone-300 hover:border-amber-500/70 hover:text-amber-200'
          }`}
          title={t('点击打开导入弹窗，或直接拖拽模型文件到此卡片')}
        >
          <FolderUp className="h-5 w-5 text-amber-400" />
          <span className="text-[11px] font-semibold">
            {importing ? t('正在导入...') : t('导入外部模型')}
          </span>
          <span className="text-[9px] text-stone-500">
            {t('点击或拖入 .glb / .fbx / .obj / URL')}
          </span>
        </button>

        {assets.map((entry) => {
            const col = getLocalAssetCollection(entry.collection);
            const toInspectable = (): InspectableAsset => ({
              origin: 'local',
              key: entry.path,
              name: entry.name,
              previewKind: 'model',
              modelPreset: entry.category === 'character' ? 'character' : 'prop',
              url: entry.path,
              category: entry.category,
              format: entry.format,
              localEntry: entry,
            });
            return (
            <div
              key={entry.id}
              className="space-y-1.5 rounded-xl border border-stone-800 bg-stone-950/80 p-2"
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  onClick={() => setInspectAsset(toInspectable())}
                  title={t('点击预览并编辑资产')}
                  className="group relative shrink-0"
                >
                  <Model3DThumbnail
                    url={entry.path}
                    preset={entry.category === 'character' ? 'character' : 'prop'}
                    className="h-14 w-14 group-hover:border-amber-500/70"
                    alt={entry.name}
                  />
                  <span className="absolute right-0.5 bottom-0.5 rounded bg-black/70 p-0.5 text-amber-300 opacity-0 transition group-hover:opacity-100">
                    <Eye className="h-2.5 w-2.5" />
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex min-w-0 items-center gap-1">
                      <Box className="h-3 w-3 shrink-0 text-amber-400" />
                      <span className="truncate font-semibold text-stone-100">{entry.name}</span>
                    </div>
                    <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                      {entry.format}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-stone-500">{entry.path}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9px] text-stone-400">
                    <span
                      className={`rounded-full border px-1.5 py-0.2 text-[9px] font-medium ${getCollectionBadgeClass(col)}`}
                    >
                      {col}
                    </span>
                    <span>{t(CATEGORY_LABELS[entry.category])}</span>
                    {entry.sizeBytes ? <span>{formatFileSize(entry.sizeBytes)}</span> : null}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {entry.category !== 'scene' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStartBrush(entry)}
                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Paintbrush className="h-2.5 w-2.5" /> {t('画笔放置')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePlaceCenter(entry)}
                      className="flex items-center gap-1 rounded border border-emerald-700/60 bg-emerald-950/60 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-900/60"
                    >
                      <MapPin className="h-2.5 w-2.5" /> {t('放中心')}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStartBrush(entry)}
                    className="flex items-center gap-1 rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/60"
                  >
                    {t('设为场景底图')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectAsset(toInspectable())}
                  className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
                  title={t('360° 预览与编辑资产（集合、名称、原地替换文件）')}
                >
                  <Eye className="h-2.5 w-2.5" /> {t('预览/编辑')}
                </button>
                {onApplyToSelected && selectedLabel && entry.category !== 'scene' && (
                  <button
                    type="button"
                    onClick={() => onApplyToSelected(entry.path, entry.category)}
                    className="flex items-center gap-1 rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/60"
                    title={t('替换当前选中目标（{selectedLabel}）的模型', { selectedLabel })}
                  >
                    <Crosshair className="h-2.5 w-2.5" /> {t('应用到选中')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPendingDeleteAsset(entry)}
                  aria-label={t('删除模型 {name}', { name: entry.name })}
                  className="ml-auto rounded border border-stone-800 p-1 text-stone-500 hover:border-red-700 hover:text-red-300"
                  title={t('删除模型资源')}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
            );
          })}
      </div>

      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setImportModalOpen(false)}
        >
          <div
            className="w-full max-w-lg space-y-3 rounded-2xl border border-stone-700 bg-stone-900 p-4 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <div className="flex items-center gap-2 font-bold text-amber-200">
                <FolderUp className="h-4 w-4 text-amber-400" />
                {t('导入外部 3D 模型')}
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded border border-stone-700 px-2 py-0.5 text-[11px] text-stone-400 hover:text-white"
              >
                {t('关闭')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ModAssetCategory)}
                className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
              >
                {MODEL_CATEGORIES.map((k) => (
                  <option key={k} value={k}>
                    {t('用途：')}{t(CATEGORY_LABELS[k])}
                  </option>
                ))}
              </select>
              <select
                value={uploadCollection}
                onChange={(e) => setUploadCollection(e.target.value)}
                className="rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-amber-200"
                title={t('导入归属的资产集合')}
              >
                {allCollections.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingOver(true);
              }}
              onDragLeave={() => setDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingOver(false);
                const dropped = Array.from(e.dataTransfer.files);
                void handleFiles(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 py-6 text-center transition ${
                draggingOver
                  ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                  : 'border-stone-700 bg-stone-950/70 text-stone-300 hover:border-amber-500/70'
              }`}
            >
              <FolderUp className="mb-1.5 h-6 w-6 text-amber-400" />
              <div className="font-semibold">
                {importing ? t('正在写入工程资源目录...') : t('点击选择或拖拽模型文件到此处')}
              </div>
              <div className="mt-0.5 text-[10px] text-stone-500">
                {t('支持 .glb / .gltf(+bin/贴图多选) / .fbx / .obj')}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".glb,.gltf,.fbx,.obj,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  void handleFiles(list);
                  e.target.value = '';
                }}
                className="hidden"
              />
            </div>

            <div className="space-y-1.5 border-t border-stone-800 pt-2.5">
              <div className="flex items-center gap-1 text-[10px] text-stone-400">
                <Globe className="h-3 w-3" /> {t('或添加静态路径 / 远程模型 URL')}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={remoteName}
                  onChange={(e) => setRemoteName(e.target.value)}
                  placeholder={t('名称(可选)')}
                  className="w-24 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
                />
                <input
                  value={remoteUrl}
                  onChange={(e) => setRemoteUrl(e.target.value)}
                  placeholder={t('https://... 或 /assets/...')}
                  className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200"
                />
                <button
                  type="button"
                  onClick={handleAddRemoteUrl}
                  className="shrink-0 rounded border border-sky-700/60 bg-sky-950/60 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-900/60"
                >
                  <Link2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {inspectAsset && (
        <AssetDetailModal
          asset={inspectAsset}
          onClose={() => setInspectAsset(null)}
          onSwitchAsset={(next) => setInspectAsset(next)}
          onUseBrush={
            inspectAsset.localEntry && inspectAsset.localEntry.category !== 'scene'
              ? () => handleStartBrush(inspectAsset.localEntry!)
              : undefined
          }
          onPlaceCenter={
            inspectAsset.localEntry && inspectAsset.localEntry.category !== 'scene'
              ? () => handlePlaceCenter(inspectAsset.localEntry!)
              : undefined
          }
        />
      )}

      {materialLibraryOpen && (
        <ModelMaterialEditorModal onClose={() => setMaterialLibraryOpen(false)} />
      )}

      {pendingDeleteAsset && (
        <DeleteLocalConfirmModal
          title={t('删除模型资源')}
          targetName={pendingDeleteAsset.name}
          targetKindLabel={t('本地 3D 模型资产')}
          localPath={formatLocalAssetDisplayPath(activeProject, pendingDeleteAsset.path)}
          supportsDeleteLocalFiles={hasLocalDiskFilesForAsset(activeProject)}
          keepFilesDescription={t('仅从当前 MOD 资产清单中移除，本地工程目录下的模型文件将保留在磁盘上（请记得保存工程以同步清单）。')}
          deleteFilesWarning={t('危险操作：将从资产清单移除，并永久删除本地磁盘上的对应模型文件，此操作无法撤销！')}
          nonDiskNotice={t('该模型资源存储在浏览器本地缓存中，确认后将从当前 MOD 与浏览器缓存中删除。')}
          confirmLabelWhenKeeping={t('仅从清单移除（保留本地文件）')}
          confirmLabelWhenDeletingFiles={t('确认并删除本地文件')}
          busy={deletingAsset}
          onCancel={() => setPendingDeleteAsset(null)}
          onConfirm={(opts) => handleConfirmDeleteAsset(pendingDeleteAsset, opts)}
        />
      )}
    </div>
  );
};
