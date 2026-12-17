import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Check,
  Copy,
  Download,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Link2,
  Music,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useResolvedAssetUrl } from '../../assets/assetResolver';
import { audioEngine, isBuiltinMusicUrl, resolveModMusicPrefix } from '../../assets/audioEngine';
import { resolveImageAssetUrl } from '../../assets/jyx2Assets';
import {
  findAssetReferences,
  getAllAssetCollections,
  getBuiltinAssetCollection,
  getLocalAssetCollection,
} from '../../core/mod/assetUsage';
import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type ModAssetCategory,
  type ModAssetEntry,
} from '../../core/schema/modSchema';
import { invalidateThumbnailCache } from '../../engine/editor/AssetThumbnailRenderer';
import {
  cloneBuiltinAssetToLocal,
  deleteLocalProjectAsset,
  formatLocalAssetDisplayPath,
  hasLocalDiskFilesForAsset,
  replaceLocalProjectAssetFile,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useEditorStore } from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { DeleteLocalConfirmModal } from '../common/DeleteLocalConfirmModal';
import { useEscapeKey } from '../common/useEscapeKey';
import {
  Model3DInteractivePreview,
  VfxPrefabPreviewCanvas,
} from './AssetPreviewWidgets';
import { t } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

export interface InspectableAsset {
  origin: 'local' | 'builtin';
  key: string;
  name: string;
  subtitle?: string;
  previewKind: 'model' | 'vfx_prefab' | 'image' | 'audio';
  modelPreset?: 'prop' | 'character';
  url: string;
  vfxPrefabId?: string;
  vfxMeta?: {
    group: string;
    emitterCount: number;
    duration: number;
    rotateBlock: boolean;
    hasMeshes: boolean;
    hasFlipbooks: boolean;
  };
  category: ModAssetCategory;
  format: string;
  builtinId?: string;
  localEntry?: ModAssetEntry;
  canCloneToLocal?: boolean;
}

const CATEGORY_OPTIONS: Array<{ value: ModAssetCategory; label: string }> = [
  { value: 'character', label: '3D 角色模型' },
  { value: 'prop', label: '3D 场景模型 / 摆件' },
  { value: 'chest', label: '3D 宝箱 / 器物' },
  { value: 'portrait', label: '角色立绘' },
  { value: 'icon', label: '道具图标' },
  { value: 'audio', label: '音乐/音效' },
  { value: 'vfx', label: '技能特效' },
  { value: 'ui', label: '界面图片' },
];

function acceptForPreviewKind(kind: InspectableAsset['previewKind']): string {
  if (kind === 'model') return '.glb,.gltf,.fbx,.obj';
  if (kind === 'audio') return '.mp3,.wav,.ogg';
  return '.png,.jpg,.jpeg,.webp,.svg';
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getCollectionBadgeClass(collection: string): string {
  if (collection === DEFAULT_BUILTIN_COLLECTION) {
    return 'border-sky-700/60 bg-sky-950/75 text-sky-200';
  }
  if (collection === DEFAULT_LOCAL_COLLECTION) {
    return 'border-amber-600/60 bg-amber-950/75 text-amber-200';
  }
  return 'border-emerald-600/60 bg-emerald-950/75 text-emerald-200';
}

export const AssetDetailModal: React.FC<{
  asset: InspectableAsset;
  onClose: () => void;
  onSwitchAsset?: (next: InspectableAsset) => void;
  onUseBrush?: (asset: InspectableAsset) => void;
  onPlaceCenter?: (asset: InspectableAsset) => void;
}> = ({ asset, onClose, onSwitchAsset, onUseBrush, onPlaceCenter }) => {
  useLocale();
  const {
    mod,
    activeProject,
    registerModelAssets,
    updateModAsset,
    removeModelAsset,
    addAssetCollection,
    setBuiltinAssetCollection,
  } = useEditorStore();
  const { pushToast } = useGameStore();

  // Always read latest localEntry from store so edits reflect immediately
  const liveLocalEntry = useMemo(
    () =>
      asset.origin === 'local'
        ? (mod.assets ?? []).find((a) => a.path === asset.url) ?? asset.localEntry
        : undefined,
    [asset.origin, asset.url, asset.localEntry, mod.assets]
  );

  const liveCollection =
    asset.origin === 'local'
      ? getLocalAssetCollection(liveLocalEntry?.collection)
      : getBuiltinAssetCollection(mod, asset.key);

  const allCollections = useMemo(() => getAllAssetCollections(mod), [mod]);

  const [nameInput, setNameInput] = useState(liveLocalEntry?.name ?? asset.name);
  const [categoryInput, setCategoryInput] = useState<ModAssetCategory>(
    liveLocalEntry?.category ?? asset.category
  );
  const [tagsInput, setTagsInput] = useState((liveLocalEntry?.tags ?? []).join(', '));
  const [descInput, setDescInput] = useState(liveLocalEntry?.description ?? '');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingLocal, setDeletingLocal] = useState(false);

  useEscapeKey(() => {
    if (!deletingLocal) onClose();
  });
  const [previewVersion, setPreviewVersion] = useState(0);
  const [imgZoom, setImgZoom] = useState<'fit' | '100' | '200'>('fit');
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNameInput(liveLocalEntry?.name ?? asset.name);
    setCategoryInput(liveLocalEntry?.category ?? asset.category);
    setTagsInput((liveLocalEntry?.tags ?? []).join(', '));
    setDescInput(liveLocalEntry?.description ?? '');
    setImgDims(null);
    setImgZoom('fit');
  }, [asset.key, liveLocalEntry?.name, liveLocalEntry?.category]);

  const resolvedMediaUrl = useResolvedAssetUrl(
    asset.previewKind === 'image' || asset.previewKind === 'audio' ? asset.url : ''
  );
  const mediaSrc =
    asset.previewKind === 'image'
      ? resolvedMediaUrl || resolveImageAssetUrl(asset.url)
      : resolvedMediaUrl || asset.url;
  const bustMediaSrc =
    previewVersion > 0 && mediaSrc && !mediaSrc.startsWith('blob:') && !mediaSrc.startsWith('data:')
      ? `${mediaSrc}${mediaSrc.includes('?') ? '&' : '?'}v=${previewVersion}`
      : mediaSrc;

  const refs = useMemo(
    () =>
      findAssetReferences(mod, {
        path: asset.url,
        builtinId: asset.builtinId,
        vfxPrefabId: asset.vfxPrefabId,
      }),
    [mod, asset.url, asset.builtinId, asset.vfxPrefabId]
  );

  const handleAssignCollection = (col: string) => {
    const clean = col.trim();
    if (!clean) return;
    if (asset.origin === 'local' && liveLocalEntry) {
      updateModAsset(liveLocalEntry.path, { collection: clean });
    } else {
      setBuiltinAssetCollection(asset.key, clean);
    }
    pushToast(t('已将【{name}】标注到集合「{clean}」', { name: liveLocalEntry?.name ?? asset.name, clean }), 'success');
  };

  const handleCreateAndAssignCollection = () => {
    const clean = newCollectionName.trim();
    if (!clean) return;
    addAssetCollection(clean);
    handleAssignCollection(clean);
    setNewCollectionName('');
    setCreatingCollection(false);
  };

  const handleSaveLocalMeta = () => {
    if (asset.origin !== 'local' || !liveLocalEntry) return;
    const tags = tagsInput
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    updateModAsset(liveLocalEntry.path, {
      name: nameInput.trim() || liveLocalEntry.name,
      category: categoryInput,
      tags,
      description: descInput,
    });
    pushToast(t('已保存资产【{name}】的编辑', { name: nameInput.trim() || liveLocalEntry.name }), 'success');
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || asset.origin !== 'local' || !liveLocalEntry) return;
    setReplacing(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await replaceLocalProjectAssetFile(
        activeProject,
        mod.meta.id,
        liveLocalEntry.path,
        file
      );
      if (!res.ok) {
        pushToast(res.error || t('替换资源文件失败'), 'warn');
        return;
      }
      invalidateThumbnailCache(liveLocalEntry.path);
      if (res.sizeBytes !== undefined) {
        updateModAsset(liveLocalEntry.path, { sizeBytes: res.sizeBytes });
      }
      setPreviewVersion((v) => v + 1);
      pushToast(t('已原地替换文件【{path}】，全部引用已同步生效', { path: liveLocalEntry.path }), 'success');
    } finally {
      setReplacing(false);
      e.target.value = '';
    }
  };

  const handleCloneToLocal = async () => {
    if (!asset.canCloneToLocal) return;
    setCloning(true);
    try {
      setActiveModAssetContext(activeProject, mod.meta.id);
      const res = await cloneBuiltinAssetToLocal(
        activeProject,
        mod.meta.id,
        asset.url,
        asset.category,
        asset.name,
        DEFAULT_LOCAL_COLLECTION
      );
      if (!res.ok || !res.entry) {
        pushToast(res.error || t('克隆到本地集合失败'), 'warn');
        return;
      }
      invalidateThumbnailCache(res.entry.path);
      registerModelAssets([res.entry]);
      pushToast(t('已克隆【{name}】到「{DEFAULT_LOCAL_COLLECTION}」：{path}', { name: asset.name, DEFAULT_LOCAL_COLLECTION, path: res.entry.path }), 'success');
      if (onSwitchAsset) {
        onSwitchAsset({
          origin: 'local',
          key: res.entry.path,
          name: res.entry.name,
          previewKind: asset.previewKind,
          modelPreset: asset.modelPreset,
          url: res.entry.path,
          category: res.entry.category,
          format: res.entry.format,
          localEntry: res.entry,
        });
      }
    } finally {
      setCloning(false);
    }
  };

  const handleConfirmDeleteLocal = async ({ deleteDiskFiles }: { deleteDiskFiles: boolean }) => {
    if (asset.origin !== 'local' || !liveLocalEntry) return;
    setDeletingLocal(true);
    try {
      const hasDisk = hasLocalDiskFilesForAsset(activeProject);
      const res = await deleteLocalProjectAsset(activeProject, mod.meta.id, liveLocalEntry.path, {
        deleteDiskFiles,
      });
      if (!res.ok) {
        pushToast(res.error || t('删除本地资产失败'), 'warn');
        return;
      }
      invalidateThumbnailCache(liveLocalEntry.path);
      removeModelAsset(liveLocalEntry.path, { ignoreOnDisk: !deleteDiskFiles && hasDisk });
      pushToast(
        deleteDiskFiles && hasDisk
          ? t('已删除资源【{name}】及本地磁盘文件', { name: liveLocalEntry.name })
          : hasDisk
            ? t('已从清单移除资源【{name}】（本地磁盘文件已保留）', { name: liveLocalEntry.name })
            : t('已删除资源【{name}】', { name: liveLocalEntry.name }),
        'info'
      );
      setConfirmDeleteOpen(false);
      onClose();
    } finally {
      setDeletingLocal(false);
    }
  };

  const handleCopyValue = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      pushToast(t('已复制：{val}', { val }), 'info');
    } catch {
      pushToast(val, 'info');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-stone-700 bg-stone-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-stone-800 bg-stone-950/90 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {asset.previewKind === 'model' ? (
              <Box className="h-4 w-4 shrink-0 text-amber-400" />
            ) : asset.previewKind === 'vfx_prefab' ? (
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : asset.previewKind === 'audio' ? (
              <Music className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <ImageIcon className="h-4 w-4 shrink-0 text-sky-400" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="truncate text-sm font-bold text-amber-200">
                  {liveLocalEntry?.name ?? asset.name}
                </h3>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getCollectionBadgeClass(liveCollection)}`}
                >
                  {liveCollection}
                </span>
                <span className="rounded bg-stone-800 px-1.5 py-0.5 text-[10px] uppercase text-stone-300">
                  {asset.format}
                </span>
              </div>
              <div className="truncate text-[10px] text-stone-500">
                {asset.vfxPrefabId ? `vfx:${asset.vfxPrefabId} · ${asset.subtitle ?? ''}` : asset.url}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-700 p-1.5 text-stone-400 hover:border-stone-500 hover:text-white"
            aria-label={t('关闭资产详情')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-12">
          {/* Left Preview Stage */}
          <div className="space-y-3 lg:col-span-7">
            {asset.previewKind === 'model' && (
              <Model3DInteractivePreview
                key={`${asset.url}_${previewVersion}`}
                url={asset.url}
                preset={asset.modelPreset ?? (asset.category === 'character' ? 'character' : 'prop')}
                height={330}
                title={liveLocalEntry?.name ?? asset.name}
              />
            )}

            {asset.previewKind === 'vfx_prefab' && asset.vfxPrefabId && (
              <div className="space-y-2">
                <VfxPrefabPreviewCanvas prefabId={asset.vfxPrefabId} height={320} />
                {asset.vfxMeta && (
                  <div className="grid grid-cols-4 gap-2 rounded-xl border border-stone-800 bg-stone-950/80 p-2.5 text-[11px]">
                    <div>
                      <div className="text-[10px] text-stone-500">{t('资源包')}</div>
                      <div className="font-semibold text-stone-200">{asset.vfxMeta.group}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500">{t('发射器数')}</div>
                      <div className="font-semibold text-emerald-300">
                        {asset.vfxMeta.emitterCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500">{t('基准时长')}</div>
                      <div className="font-semibold text-stone-200">
                        {asset.vfxMeta.duration}s
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-stone-500">{t('特性')}</div>
                      <div className="font-semibold text-amber-200">
                        {[
                          asset.vfxMeta.rotateBlock ? t('自动朝向') : null,
                          asset.vfxMeta.hasMeshes ? t('3D网格') : null,
                          asset.vfxMeta.hasFlipbooks ? t('序列帧') : null,
                        ]
                          .filter(Boolean)
                          .join(' / ') || t('粒子')}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {asset.previewKind === 'image' && (
              <div className="overflow-hidden rounded-2xl border border-stone-800 bg-stone-950">
                <div className="flex items-center justify-between border-b border-stone-800 bg-stone-900/90 px-3 py-1.5 text-[11px]">
                  <span className="text-stone-300">
                    {t('图片预览')} {imgDims ? `(${imgDims.w} × ${imgDims.h} px)` : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    {(['fit', '100', '200'] as const).map((z) => (
                      <button
                        key={z}
                        type="button"
                        onClick={() => setImgZoom(z)}
                        className={`rounded px-2 py-0.5 text-[10px] ${
                          imgZoom === z
                            ? 'bg-amber-500 font-bold text-stone-950'
                            : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                        }`}
                      >
                        {z === 'fit' ? t('适应') : `${z}%`}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  className="flex h-[320px] items-center justify-center overflow-auto p-4"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #1c1917 25%, transparent 25%), linear-gradient(-45deg, #1c1917 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1c1917 75%), linear-gradient(-45deg, transparent 75%, #1c1917 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                    backgroundColor: '#0c0a09',
                  }}
                >
                  <img
                    src={bustMediaSrc}
                    alt={asset.name}
                    onLoad={(e) => {
                      const el = e.currentTarget;
                      setImgDims({ w: el.naturalWidth, h: el.naturalHeight });
                    }}
                    style={
                      imgZoom === 'fit'
                        ? { maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }
                        : imgZoom === '100'
                          ? { width: imgDims?.w, height: imgDims?.h }
                          : {
                              width: imgDims ? imgDims.w * 2 : undefined,
                              height: imgDims ? imgDims.h * 2 : undefined,
                            }
                    }
                    className="rounded shadow-lg"
                  />
                </div>
              </div>
            )}

            {asset.previewKind === 'audio' && (
              <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-stone-800 bg-stone-950 p-6">
                <div className="flex h-20 w-20 items-center justify-center rounded-full border border-emerald-700/50 bg-emerald-950/50 text-emerald-300">
                  <Music className="h-9 w-9" />
                </div>
                <div className="text-center">
                  <div className="text-sm font-bold text-stone-100">
                    {liveLocalEntry?.name ?? asset.name}
                  </div>
                  <div className="text-[11px] text-stone-500">{asset.url}</div>
                </div>
                <audio
                  key={`${bustMediaSrc}_${previewVersion}`}
                  controls
                  src={bustMediaSrc}
                  muted={audioEngine.isMuted()}
                  className="w-full max-w-md"
                />
                <button
                  type="button"
                  onClick={() =>
                    audioEngine.previewAudio(
                      asset.builtinId ?? asset.url,
                      isBuiltinMusicUrl(asset.url) ? 'bgm' : 'sfx',
                      resolveModMusicPrefix(mod)
                    )
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-700/60 bg-emerald-950/60 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-900/60"
                >
                  <Volume2 className="h-3.5 w-3.5" /> {t('使用引擎试听')}
                </button>
              </div>
            )}

            {/* Quick placement actions when launched from Scene Editor */}
            {(onUseBrush || onPlaceCenter) && (
              <div className="flex flex-wrap gap-2 text-xs">
                {onUseBrush && (
                  <button
                    type="button"
                    onClick={() => {
                      onUseBrush(asset);
                      onClose();
                    }}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-stone-950 hover:bg-amber-400"
                  >
                    {t('使用画笔摆放')}
                  </button>
                )}
                {onPlaceCenter && (
                  <button
                    type="button"
                    onClick={() => {
                      onPlaceCenter(asset);
                      onClose();
                    }}
                    className="rounded-lg border border-emerald-600/60 bg-emerald-950/70 px-3 py-1.5 text-emerald-200 hover:bg-emerald-900/70"
                  >
                    {t('直接放到视口中心')}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right Inspector & Editor Pane */}
          <div className="space-y-3 text-xs lg:col-span-5">
            {/* Asset Collection Assignment */}
            <div className="space-y-2 rounded-xl border border-stone-800 bg-stone-950/80 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-bold text-amber-200">
                  <Layers className="h-3.5 w-3.5 text-amber-400" /> {t('资产集合标注')}
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingCollection((v) => !v)}
                  className="flex items-center gap-1 rounded border border-stone-700 bg-stone-900 px-2 py-0.5 text-[10px] text-stone-200 hover:border-amber-500"
                >
                  <FolderPlus className="h-3 w-3" /> {t('新建集合')}
                </button>
              </div>

              <select
                aria-label={t('资产所属集合')}
                value={liveCollection}
                onChange={(e) => handleAssignCollection(e.target.value)}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100"
              >
                {allCollections.map((c) => (
                  <option key={c} value={c}>
                    {c}
                    {c === DEFAULT_BUILTIN_COLLECTION
                      ? t('（内置默认）')
                      : c === DEFAULT_LOCAL_COLLECTION
                        ? t('（本地工程）')
                        : t('（自定义集合）')}
                  </option>
                ))}
              </select>

              {creatingCollection && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    value={newCollectionName}
                    placeholder={t('输入集合名，如 自制门派 / Boss特效')}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCreateAndAssignCollection();
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCreateAndAssignCollection}
                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-stone-950 hover:bg-amber-400"
                  >
                    {t('创建并标注')}
                  </button>
                </div>
              )}
            </div>

            {/* Local Asset Editable Properties */}
            {asset.origin === 'local' && liveLocalEntry ? (
              <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-950/80 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-200">{t('编辑本地资产信息')}</span>
                  {liveLocalEntry.sizeBytes ? (
                    <span className="text-[10px] text-stone-500">
                      {formatBytes(liveLocalEntry.sizeBytes)}
                    </span>
                  ) : null}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">{t('显示名称')}</label>
                  <input
                    aria-label={t('资产名称')}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">{t('用途分类')}</label>
                  <select
                    aria-label={t('资产用途分类')}
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value as ModAssetCategory)}
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.label)}
                      </option>
                    ))}
                    {categoryInput === 'scene' && (
                      <option value="scene">{t('3D 场景模型（旧版场景分类）')}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] text-stone-400">
                    <Tag className="h-3 w-3" /> {t('标签（逗号分隔）')}
                  </label>
                  <input
                    aria-label={t('资产标签')}
                    value={tagsInput}
                    placeholder={t('如 主角, 少林, 金色剑气')}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-stone-400">{t('备注说明')}</label>
                  <textarea
                    rows={2}
                    value={descInput}
                    placeholder={t('记录来源、版权或修改说明...')}
                    onChange={(e) => setDescInput(e.target.value)}
                    className="w-full rounded-lg border border-stone-700 bg-stone-900 p-2 text-xs text-stone-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSaveLocalMeta}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-stone-950 hover:bg-amber-400"
                  >
                    <Check className="h-3.5 w-3.5" /> {t('保存元数据')}
                  </button>
                  <button
                    type="button"
                    disabled={replacing}
                    onClick={() => replaceInputRef.current?.click()}
                    className="flex items-center gap-1 rounded-lg border border-sky-700/60 bg-sky-950/60 px-2.5 py-1.5 text-sky-200 hover:bg-sky-900/60 disabled:opacity-50"
                    title={t('上传新文件原地覆盖当前路径，所有已引用场景/角色/武功自动生效')}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {replacing ? t('替换中...') : t('原地替换文件')}
                  </button>
                </div>

                <div className="flex items-center justify-between border-t border-stone-800/80 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyValue(liveLocalEntry.path)}
                    className="flex items-center gap-1 text-[11px] text-stone-400 hover:text-amber-200"
                  >
                    <Copy className="h-3 w-3" /> {t('复制工程路径')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(true)}
                    className="flex items-center gap-1 text-[11px] text-red-400 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" /> {t('删除本地资产')}
                  </button>
                </div>

                <input
                  ref={replaceInputRef}
                  type="file"
                  accept={acceptForPreviewKind(asset.previewKind)}
                  onChange={(e) => void handleReplaceFile(e)}
                  className="hidden"
                />
              </div>
            ) : (
              /* Built-in Default Collection Asset Actions */
              <div className="space-y-2.5 rounded-xl border border-stone-800 bg-stone-950/80 p-3">
                <div className="font-bold text-sky-200">{t('内置默认资源信息')}</div>
                <p className="text-[11px] leading-relaxed text-stone-400">
                  {t('此资源来自 JYX2 原生内置库（默认归属「')}{DEFAULT_BUILTIN_COLLECTION}{t('」）。你可以在上方将其重新标注到任意自定义集合；若需修改文件内容，可一键克隆到「')}{DEFAULT_LOCAL_COLLECTION}」。
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyValue(asset.vfxPrefabId ?? asset.builtinId ?? asset.url)}
                    className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-stone-200 hover:border-amber-500"
                  >
                    <Copy className="h-3.5 w-3.5" /> {t('复制标识 / URL')}
                  </button>
                  {asset.canCloneToLocal && (
                    <button
                      type="button"
                      disabled={cloning}
                      onClick={() => void handleCloneToLocal()}
                      className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-stone-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {cloning ? t('克隆中...') : t('克隆到「{DEFAULT_LOCAL_COLLECTION}」', { DEFAULT_LOCAL_COLLECTION })}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Where Used References */}
            <div className="space-y-1.5 rounded-xl border border-stone-800 bg-stone-950/80 p-3">
              <div className="flex items-center gap-1.5 font-bold text-stone-200">
                <Link2 className="h-3.5 w-3.5 text-amber-400" />
                {t('当前 MOD 引用追踪 (')}{refs.length})
              </div>
              {refs.length === 0 ? (
                <div className="text-[11px] text-stone-500">
                  {t('暂未被当前 MOD 的场景/角色/武功/道具引用。')}
                </div>
              ) : (
                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                  {refs.map((r, i) => (
                    <div
                      key={`${r.section}_${r.entityId}_${r.field}_${i}`}
                      className="flex items-center justify-between gap-2 rounded border border-stone-800/80 bg-stone-900/70 px-2 py-1 text-[11px]"
                    >
                      <span className="truncate text-stone-200">
                        <span className="mr-1 rounded bg-stone-800 px-1 py-0.5 text-[9px] text-amber-300">
                          {r.section}
                        </span>
                        {r.label}
                      </span>
                      <span className="shrink-0 text-[10px] text-stone-500">{r.field}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {confirmDeleteOpen && liveLocalEntry && (
        <DeleteLocalConfirmModal
          title={t('删除本地资产')}
          targetName={liveLocalEntry.name}
          targetKindLabel={t('本地导入资产')}
          localPath={formatLocalAssetDisplayPath(activeProject, liveLocalEntry.path)}
          supportsDeleteLocalFiles={hasLocalDiskFilesForAsset(activeProject)}
          keepFilesDescription={t('仅从当前 MOD 资产清单中移除，本地工程目录下的原文件将保留在磁盘上（请记得保存工程以同步清单）。')}
          deleteFilesWarning={t('危险操作：将从资产清单移除，并永久删除本地磁盘上的对应资源文件，此操作无法撤销！')}
          nonDiskNotice={t('该资产存储在浏览器本地缓存中，确认后将从当前 MOD 与浏览器缓存中删除。')}
          confirmLabelWhenKeeping={t('仅从清单移除（保留本地文件）')}
          confirmLabelWhenDeletingFiles={t('确认并删除本地文件')}
          busy={deletingLocal}
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={(opts) => handleConfirmDeleteLocal(opts)}
        />
      )}
    </div>
  );
};
