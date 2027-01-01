import React, { useMemo, useState } from 'react';
import {
  Box,
  Compass,
  Eye,
  Folder,
  FolderOpen,
  Globe,
  MapPin,
  Package,
  Plus,
  Search,
  Sparkles,
  Upload,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import {
  SCENE_PREFAB_CATEGORY_LABELS,
  type ScenePrefabCategory,
  type ScenePrefabTemplate,
} from '../../../core/editor/sceneAssetCatalog';
import {
  getAllAssetCollections,
  getBuiltinAssetCollection,
} from '../../../core/mod/assetUsage';
import { isModelAssetFormat } from '../../../core/mod/modProjectFormat';
import type {
  ModAssetCategory,
  ModPackage,
  PropKind,
  SceneDef,
} from '../../../core/schema/modSchema';
import type { EditorPlacementTool } from '../../../store/editorStore';
import { getCollectionBadgeClass } from '../AssetDetailModal';
import { Model3DThumbnail } from '../AssetPreviewWidgets';
import { ModelAssetLibrary } from '../ModelAssetLibrary';
import {
  ASSET_DRAG_MIME,
  serializeDraggedAsset,
  type DraggedEditorAssetPayload,
} from './EditorFieldWidgets';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

export type AssetsFolderKey =
  | 'scene_prefabs'
  | 'builtin_prefabs'
  | 'interactive_prefabs'
  | 'procedural_props'
  | 'local_models'
  | 'scenes';

const PROCEDURAL_PROPS: Array<{ kind: PropKind; label: string; category: string; tone: string }> = [
  { kind: 'pavilion', label: '飞檐凉亭', category: '建筑', tone: 'text-amber-300' },
  { kind: 'house', label: '青瓦民居', category: '建筑', tone: 'text-amber-300' },
  { kind: 'gate', label: '江湖山门', category: '建筑', tone: 'text-amber-300' },
  { kind: 'pagoda', label: '古刹宝塔', category: '建筑', tone: 'text-amber-300' },
  { kind: 'bridge', label: '石拱桥', category: '建筑', tone: 'text-stone-300' },
  { kind: 'altar', label: '论剑石台', category: '建筑', tone: 'text-stone-300' },
  { kind: 'lantern', label: '灯笼立柱', category: '器物', tone: 'text-rose-300' },
  { kind: 'banner', label: '门派旌旗', category: '器物', tone: 'text-rose-300' },
  { kind: 'campfire', label: '营地篝火', category: '器物', tone: 'text-orange-300' },
  { kind: 'pine', label: '迎客古松', category: '自然', tone: 'text-emerald-300' },
  { kind: 'bamboo', label: '修竹林丛', category: '自然', tone: 'text-emerald-300' },
  { kind: 'blossom_tree', label: '桃花古树', category: '自然', tone: 'text-pink-300' },
  { kind: 'rock', label: '太湖奇石', category: '自然', tone: 'text-stone-300' },
  { kind: 'water', label: '清池水塘', category: '自然', tone: 'text-sky-300' },
];

interface SceneAssetsPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  scenePrefabs: ScenePrefabTemplate[];
  builtinPrefabs: ScenePrefabTemplate[];
  placementTool: EditorPlacementTool | null;
  continuousPlace: boolean;
  defaultCharacterId: string;
  defaultPortalTargetId: string;
  defaultTriggerEventId: string;
  defaultChestSilver: number;
  defaultNpcKind: 'npc' | 'bed' | 'object';
  activeFolder: AssetsFolderKey;
  selectedLabel: string | null;

  onSetActiveFolder: (folder: AssetsFolderKey) => void;
  onSetPlacementTool: (tool: EditorPlacementTool | null) => void;
  onSetContinuousPlace: (v: boolean) => void;
  onSelectSceneId: (sceneId: string) => void;
  onPreviewPrefab: (prefab: ScenePrefabTemplate) => void;
  onStampPrefab: (prefab: ScenePrefabTemplate) => void;
  onStampProceduralProp: (kind: PropKind, label: string) => void;
  onStampInteractive: (kind: 'npc' | 'chest' | 'portal' | 'trigger') => void;
  onGetViewportPoint: () => { x: number; y: number; z: number };
  onApplyAssetToSelected: (assetPath: string, cat: ModAssetCategory) => void;
  onAssetDragStart?: (payload: DraggedEditorAssetPayload) => void;
  onAssetDragEnd?: () => void;
}

export const SceneAssetsPanel: React.FC<SceneAssetsPanelProps> = ({
  mod,
  scene,
  scenePrefabs,
  builtinPrefabs,
  placementTool,
  continuousPlace,
  defaultCharacterId,
  defaultPortalTargetId,
  defaultTriggerEventId,
  defaultChestSilver,
  defaultNpcKind,
  activeFolder,
  selectedLabel,
  onSetActiveFolder,
  onSetPlacementTool,
  onSetContinuousPlace,
  onSelectSceneId,
  onPreviewPrefab,
  onStampPrefab,
  onStampProceduralProp,
  onStampInteractive,
  onGetViewportPoint,
  onApplyAssetToSelected,
  onAssetDragStart,
  onAssetDragEnd,
}) => {
  useLocale();
  const [query, setQuery] = useState('');
  const [importTriggerTick, setImportTriggerTick] = useState(0);
  const [catFilter, setCatFilter] = useState<'all' | ScenePrefabCategory>('all');
  const [collectionFilter, setCollectionFilter] = useState<string>('ALL');
  const [tileSize, setTileSize] = useState<number>(106);

  const localModelsCount = useMemo(
    () => (mod.assets ?? []).filter((a) => isModelAssetFormat(a.format)).length,
    [mod.assets]
  );
  const allCols = useMemo(() => getAllAssetCollections(mod), [mod]);

  const effectiveFolder: AssetsFolderKey =
    activeFolder === 'scene_prefabs' && scenePrefabs.length === 0 && !scene.sceneGltfUrl
      ? 'builtin_prefabs'
      : activeFolder;

  const startDrag = (e: React.DragEvent, payload: DraggedEditorAssetPayload) => {
    const serialized = serializeDraggedAsset(payload);
    e.dataTransfer.setData(ASSET_DRAG_MIME, serialized);
    e.dataTransfer.setData('text/plain', serialized);
    e.dataTransfer.effectAllowed = 'copy';
    onAssetDragStart?.(payload);
  };

  const folderItems: Array<{
    key: AssetsFolderKey;
    label: string;
    count: number;
    tone: string;
  }> = [
    ...(scene.sceneGltfUrl || scenePrefabs.length > 0
      ? [
          {
            key: 'scene_prefabs' as const,
            label: t('当前场景素材'),
            count: scenePrefabs.length,
            tone: 'text-amber-300',
          },
        ]
      : []),
    {
      key: 'builtin_prefabs',
      label: t('内置 3D 素材库'),
      count: builtinPrefabs.length,
      tone: 'text-sky-300',
    },
    {
      key: 'interactive_prefabs',
      label: t('交互实体预制体'),
      count: 5,
      tone: 'text-emerald-300',
    },
    {
      key: 'procedural_props',
      label: t('程序化武侠建筑'),
      count: PROCEDURAL_PROPS.length,
      tone: 'text-orange-300',
    },
    {
      key: 'local_models',
      label: t('本地导入模型'),
      count: localModelsCount,
      tone: 'text-purple-300',
    },
    {
      key: 'scenes',
      label: t('场景文件 (Scenes)'),
      count: mod.scenes.length,
      tone: 'text-stone-300',
    },
  ];

  const renderPrefabGrid = (sourceList: ScenePrefabTemplate[], isBuiltin: boolean) => {
    const q = query.trim().toLowerCase();
    const filtered = sourceList.filter((item) => {
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      const itemCol = getBuiltinAssetCollection(mod, `builtin:prefab:${item.id}`);
      if (collectionFilter !== 'ALL' && itemCol !== collectionFilter) return false;
      if (
        q &&
        !`${item.name} ${item.rawName} ${item.sourceScene ?? ''} ${itemCol}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
    const shown = filtered.slice(0, 100);

    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Category & Collection sub-filter strip */}
        <div className="flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-stone-800/70 bg-stone-950/50 px-2.5 py-1 text-[10px] whitespace-nowrap">
          {(
            [
              ['all', t('全部分类')],
              ['arch', t(SCENE_PREFAB_CATEGORY_LABELS.arch)],
              ['furniture', t(SCENE_PREFAB_CATEGORY_LABELS.furniture)],
              ['nature', t(SCENE_PREFAB_CATEGORY_LABELS.nature)],
              ['decor', t(SCENE_PREFAB_CATEGORY_LABELS.decor)],
              ...(isBuiltin
                ? ([['character', t(SCENE_PREFAB_CATEGORY_LABELS.character)]] as const)
                : []),
            ] as const
          ).map(([catKey, catLbl]) => (
            <button
              key={catKey}
              type="button"
              onClick={() => setCatFilter(catKey)}
              className={`shrink-0 rounded border px-1.5 py-0.5 whitespace-nowrap transition ${
                catFilter === catKey
                  ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
              }`}
            >
              {catLbl}
            </button>
          ))}
          <span className="mx-1 h-3 w-px shrink-0 bg-stone-800" />
          <button
            type="button"
            onClick={() => setCollectionFilter('ALL')}
            className={`shrink-0 rounded-full border px-1.5 py-0.5 whitespace-nowrap ${
              collectionFilter === 'ALL'
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
            }`}
          >
            {t('全部集合')}
          </button>
          {allCols.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCollectionFilter(c)}
              className={`shrink-0 rounded-full border px-1.5 py-0.5 whitespace-nowrap ${
                collectionFilter === c
                  ? getCollectionBadgeClass(c)
                  : 'border-stone-800 bg-stone-900 text-stone-400 hover:text-stone-200'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {shown.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-stone-800/80 bg-stone-950/60 p-4 text-[11px] text-stone-500">
              {sourceList.length === 0
                ? t('正在加载 3D 素材列表…')
                : t('无匹配素材，请更换关键词或分类')}
            </div>
          ) : tileSize <= 64 ? (
            /* Compact Unity List View when slider is pulled all the way left */
            <div data-testid="scene-prefab-grid" className="space-y-0.5">
              {shown.map((item) => {
                const active =
                  placementTool?.kind === 'prop' && placementTool.gltfUrl === item.gltfUrl;
                const payload: DraggedEditorAssetPayload = {
                  kind: 'prop',
                  propKind: 'rock',
                  gltfUrl: item.gltfUrl,
                  name: item.name,
                };
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => startDrag(e, payload)}
                    onDragEnd={() => onAssetDragEnd?.()}
                    onClick={() => onSetPlacementTool(active ? null : payload)}
                    className={`group flex cursor-grab items-center justify-between gap-2 rounded px-2 py-1 text-[11px] transition active:cursor-grabbing ${
                      active
                        ? 'bg-amber-500/20 font-semibold text-amber-200'
                        : 'text-stone-200 hover:bg-stone-800/75'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Box className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                      <span className="truncate">{item.name}</span>
                      <span className="shrink-0 text-[10px] text-stone-500">
                        {t(SCENE_PREFAB_CATEGORY_LABELS[item.category])}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewPrefab(item);
                        }}
                        className="rounded p-0.5 text-stone-400 hover:bg-stone-700 hover:text-sky-300"
                        title={t('3D 预览')}
                      >
                        <Eye className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStampPrefab(item);
                        }}
                        className="rounded p-0.5 text-amber-300 hover:bg-amber-500 hover:text-stone-950"
                        title={t('直接放置到视口中心')}
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              data-testid="scene-prefab-grid"
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(auto-fill, minmax(${tileSize}px, 1fr))`,
              }}
            >
              {shown.map((item) => {
                const active =
                  placementTool?.kind === 'prop' && placementTool.gltfUrl === item.gltfUrl;
                const itemCol = getBuiltinAssetCollection(mod, `builtin:prefab:${item.id}`);
                const payload: DraggedEditorAssetPayload = {
                  kind: 'prop',
                  propKind: 'rock',
                  gltfUrl: item.gltfUrl,
                  name: item.name,
                };
                const thumbHeight = Math.max(56, Math.round(tileSize * 0.68));
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={(e) => startDrag(e, payload)}
                    onDragEnd={() => onAssetDragEnd?.()}
                    className={`group relative flex cursor-grab flex-col overflow-hidden rounded-lg border transition active:cursor-grabbing ${
                      active
                        ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/60'
                        : 'border-stone-800 bg-stone-950/90 hover:border-stone-600'
                    }`}
                  >
                    <span
                      className={`pointer-events-none absolute top-1 left-1 z-10 max-w-[55%] truncate rounded-full border px-1 py-0.2 text-[8px] font-semibold backdrop-blur-xs ${getCollectionBadgeClass(itemCol)}`}
                    >
                      {itemCol}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSetPlacementTool(active ? null : payload)}
                      title={t('拖拽到 3D 视口直接放置，或点击启用画笔：{name}', { name: item.name })}
                      className="flex flex-1 flex-col text-left"
                    >
                      <div style={{ height: thumbHeight }} className="w-full overflow-hidden">
                        <Model3DThumbnail
                          url={item.gltfUrl}
                          preset={item.category === 'character' ? 'character' : 'prop'}
                          className="h-full w-full rounded-none border-0 border-b border-stone-800/80"
                          alt={item.name}
                        />
                      </div>
                      <div className="px-1.5 py-1">
                        <div
                          className={`truncate text-[10px] font-semibold ${
                            active ? 'text-amber-200' : 'text-stone-200'
                          }`}
                        >
                          {item.name}
                        </div>
                        <div className="flex items-center justify-between text-[9px] text-stone-500">
                          <span>{t(SCENE_PREFAB_CATEGORY_LABELS[item.category])}</span>
                          {item.count > 1 && <span>×{item.count}</span>}
                        </div>
                      </div>
                    </button>

                    <div className="absolute top-1 right-1 flex items-center gap-0.5">
                      <button
                        type="button"
                        title={t('3D 旋转预览「{name}」', { name: item.name })}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewPrefab(item);
                        }}
                        className="rounded bg-black/75 p-1 text-stone-300 opacity-80 backdrop-blur-xs transition hover:bg-sky-500 hover:text-stone-950 group-hover:opacity-100"
                      >
                        <Eye className="h-2.5 w-2.5" />
                      </button>
                      <button
                        type="button"
                        title={t('放到视口中心「{name}」', { name: item.name })}
                        onClick={(e) => {
                          e.stopPropagation();
                          onStampPrefab(item);
                        }}
                        className="rounded bg-black/75 p-1 text-amber-300 opacity-80 backdrop-blur-xs transition hover:bg-amber-500 hover:text-stone-950 group-hover:opacity-100"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {filtered.length > shown.length && (
                <div className="col-span-full pt-1 text-center text-[10px] text-stone-500">
                  {t('还有')} {filtered.length - shown.length} {t('个素材，请输入关键词筛选')}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const activeFolderMeta = folderItems.find((f) => f.key === effectiveFolder);

  return (
    <div
      data-testid="scene-assets-panel"
      className="flex h-full w-full min-h-0 flex-col bg-stone-950 text-xs text-stone-200"
    >
      {/* Unity Project Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-stone-800 bg-stone-900/95 px-2.5 py-1 select-none">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] whitespace-nowrap">
          <span className="shrink-0 font-semibold text-stone-400">Assets</span>
          <span className="shrink-0 text-stone-600">/</span>
          <span className="truncate font-semibold text-amber-200">
            {activeFolderMeta?.label ?? t('资产库')}
          </span>
          <span className="hidden shrink-0 text-[10px] text-stone-500 2xl:inline">
            {t('· 支持直接拖拽到 3D 视口放置')}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10px] whitespace-nowrap text-stone-400">
            <input
              type="checkbox"
              checked={continuousPlace}
              onChange={(e) => onSetContinuousPlace(e.target.checked)}
              className="accent-amber-400"
            />
            {t('连续放置')}
          </label>

          <div className="relative shrink-0">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('搜索素材/模型/场景...')}
              className="w-28 rounded border border-stone-700 bg-stone-950 py-0.5 pr-5 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none lg:w-40"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-1.5 -translate-y-1/2 text-stone-500 hover:text-stone-200"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Unity Icon Size Slider */}
          <div className="flex shrink-0 items-center gap-1 text-[10px] whitespace-nowrap text-stone-500" title={t('调整资产缩略图大小（最左切换紧凑列表视图）')}>
            <span>{t('列表')}</span>
            <input
              type="range"
              min={56}
              max={156}
              step={10}
              value={tileSize}
              onChange={(e) => setTileSize(Number(e.target.value))}
              className="w-14 accent-amber-400 lg:w-16"
            />
            <span>{t('大图')}</span>
          </div>
        </div>
      </div>

      {/* 2-Column Unity Project Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Folder Tree */}
        <aside className="w-32 shrink-0 overflow-y-auto border-r border-stone-800 bg-stone-900/75 p-1.5 select-none lg:w-44">
          <div className="mb-1 px-1.5 text-[10px] font-semibold tracking-wider text-stone-500 uppercase">
            Project Folders
          </div>
          <div className="space-y-0.5">
            {folderItems.map((f) => {
              const active = effectiveFolder === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  data-testid={`assets-folder-${f.key}`}
                  onClick={() => onSetActiveFolder(f.key)}
                  className={`flex w-full items-center justify-between gap-1 rounded-md px-2 py-1.5 text-left text-[11px] transition ${
                    active
                      ? 'bg-sky-500/20 font-semibold text-white'
                      : 'text-stone-300 hover:bg-stone-800/80'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {active ? (
                      <FolderOpen className={`h-3.5 w-3.5 shrink-0 ${f.tone}`} />
                    ) : (
                      <Folder className={`h-3.5 w-3.5 shrink-0 ${f.tone} opacity-80`} />
                    )}
                    <span className="truncate">{f.label}</span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-stone-500 tabular-nums">
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 border-t border-stone-800 pt-2">
            <button
              type="button"
              onClick={() => {
                onSetActiveFolder('local_models');
                setImportTriggerTick((n) => n + 1);
              }}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
            >
              <Upload className="h-3 w-3" /> {t('导入外部 3D 模型')}
            </button>
          </div>
        </aside>

        {/* Right Asset Browser Area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {effectiveFolder === 'scene_prefabs' && renderPrefabGrid(scenePrefabs, false)}
          {effectiveFolder === 'builtin_prefabs' && renderPrefabGrid(builtinPrefabs, true)}

          {effectiveFolder === 'interactive_prefabs' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <div
                className="grid gap-2"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(130, tileSize + 24)}px, 1fr))`,
                }}
              >
                {(
                  [
                    {
                      id: 'npc',
                      title: t('NPC 交互角色'),
                      desc: t('可绑定对话/剧情/切磋脚本'),
                      icon: UserPlus,
                      tone: 'border-sky-700/60 bg-sky-950/40 text-sky-200',
                      payload: {
                        kind: 'npc',
                        characterId: defaultCharacterId,
                        entityKind: defaultNpcKind,
                        name: t('NPC 实体'),
                      } as DraggedEditorAssetPayload,
                      onStamp: () => onStampInteractive('npc'),
                    },
                    {
                      id: 'chest',
                      title: t('江湖宝箱'),
                      desc: t('默认银两 {defaultChestSilver} 两 · 支持物品与上锁', { defaultChestSilver }),
                      icon: Package,
                      tone: 'border-amber-700/60 bg-amber-950/40 text-amber-200',
                      payload: {
                        kind: 'chest',
                        silver: defaultChestSilver,
                        name: t('宝箱'),
                      } as DraggedEditorAssetPayload,
                      onStamp: () => onStampInteractive('chest'),
                    },
                    {
                      id: 'portal',
                      title: t('场景传送点'),
                      desc: t('玩家踏入后切换至目标场景'),
                      icon: Compass,
                      tone: 'border-cyan-700/60 bg-cyan-950/40 text-cyan-200',
                      payload: {
                        kind: 'portal',
                        targetSceneId: defaultPortalTargetId,
                        name: t('传送点'),
                      } as DraggedEditorAssetPayload,
                      onStamp: () => onStampInteractive('portal'),
                    },
                    {
                      id: 'trigger',
                      title: t('区域事件触发器'),
                      desc: t('进入范围自动触发剧情脚本'),
                      icon: Zap,
                      tone: 'border-purple-700/60 bg-purple-950/40 text-purple-200',
                      payload: {
                        kind: 'trigger',
                        eventId: defaultTriggerEventId,
                        name: t('区域触发器'),
                      } as DraggedEditorAssetPayload,
                      onStamp: () => onStampInteractive('trigger'),
                    },
                    {
                      id: 'spawn',
                      title: t('玩家出生点'),
                      desc: t('设置主角进入场景的落点与朝向'),
                      icon: MapPin,
                      tone: 'border-emerald-700/60 bg-emerald-950/40 text-emerald-200',
                      payload: { kind: 'spawn', name: t('玩家出生点') } as DraggedEditorAssetPayload,
                      onStamp: undefined,
                    },
                  ] as const
                ).map((card) => {
                  const Icon = card.icon;
                  const active = placementTool?.kind === card.payload.kind;
                  return (
                    <div
                      key={card.id}
                      draggable
                      onDragStart={(e) => startDrag(e, card.payload)}
                      onDragEnd={() => onAssetDragEnd?.()}
                      onClick={() => onSetPlacementTool(active ? null : card.payload)}
                      className={`group relative flex cursor-grab flex-col justify-between rounded-xl border p-2.5 transition active:cursor-grabbing ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/60'
                          : `${card.tone} hover:brightness-125`
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/35">
                          <Icon className="h-4 w-4" />
                        </div>
                        {card.onStamp && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              card.onStamp?.();
                            }}
                            title={t('立即在视口中心放置')}
                            className="rounded bg-black/50 p-1 text-stone-200 hover:bg-amber-500 hover:text-stone-950"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <div className="mt-2">
                        <div className="text-[11px] font-bold">{card.title}</div>
                        <div className="mt-0.5 text-[10px] opacity-75">{card.desc}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {effectiveFolder === 'procedural_props' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <div
                className="grid gap-1.5"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(108, tileSize)}px, 1fr))`,
                }}
              >
                {PROCEDURAL_PROPS.filter(
                  (p) =>
                    !query.trim() ||
                    `${p.label} ${p.kind} ${p.category}`
                      .toLowerCase()
                      .includes(query.trim().toLowerCase())
                ).map((p) => {
                  const active =
                    placementTool?.kind === 'prop' &&
                    !placementTool.gltfUrl &&
                    placementTool.propKind === p.kind;
                  const payload: DraggedEditorAssetPayload = {
                    kind: 'prop',
                    propKind: p.kind,
                    name: p.label,
                  };
                  return (
                    <div
                      key={p.kind}
                      draggable
                      onDragStart={(e) => startDrag(e, payload)}
                      onDragEnd={() => onAssetDragEnd?.()}
                      onClick={() => onSetPlacementTool(active ? null : payload)}
                      className={`group relative flex cursor-grab flex-col items-center justify-center rounded-xl border p-2.5 text-center transition active:cursor-grabbing ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-stone-800 bg-stone-900/90 text-stone-200 hover:border-stone-600'
                      }`}
                    >
                      <Sparkles className={`h-5 w-5 ${p.tone}`} />
                      <div className="mt-1.5 text-[11px] font-semibold">{t(p.label)}</div>
                      <div className="text-[9px] text-stone-500">{t(p.category)} {t('· 程序化')}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStampProceduralProp(p.kind, t(p.label));
                        }}
                        title={t('在视口中心放置「{label}」', { label: t(p.label) })}
                        className="absolute top-1 right-1 rounded bg-black/60 p-1 text-amber-300 opacity-0 transition group-hover:opacity-100 hover:bg-amber-500 hover:text-stone-950"
                      >
                        <Plus className="h-2.5 w-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {effectiveFolder === 'local_models' && (
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <ModelAssetLibrary
                defaultCharacterId={defaultCharacterId}
                onGetViewportPoint={onGetViewportPoint}
                onApplyToSelected={onApplyAssetToSelected}
                selectedLabel={selectedLabel}
                searchQuery={query}
                importTriggerTick={importTriggerTick}
              />
            </div>
          )}

          {effectiveFolder === 'scenes' && (
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
              <div
                className="grid gap-1.5"
                style={{
                  gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(132, tileSize + 24)}px, 1fr))`,
                }}
              >
                {mod.scenes
                  .filter(
                    (s) =>
                      !query.trim() ||
                      `${s.name} ${s.id} ${s.subtitle}`
                        .toLowerCase()
                        .includes(query.trim().toLowerCase())
                  )
                  .map((s) => {
                    const isCur = s.id === scene.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onDoubleClick={() => onSelectSceneId(s.id)}
                        onClick={() => onSelectSceneId(s.id)}
                        className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition ${
                          isCur
                            ? 'border-amber-400 bg-amber-500/15 text-amber-100 ring-1 ring-amber-400/40'
                            : 'border-stone-800 bg-stone-900/85 text-stone-300 hover:border-stone-600'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <Globe
                            className={`h-4 w-4 ${
                              s.isBattleScene
                                ? 'text-rose-400'
                                : s.isWorldMap
                                  ? 'text-emerald-400'
                                  : 'text-sky-400'
                            }`}
                          />
                          <span className="rounded bg-stone-950/90 px-1.5 py-0.5 text-[9px] text-stone-400">
                            {s.isBattleScene ? t('战斗') : s.isWorldMap ? t('大地图') : t('探索')}
                          </span>
                        </div>
                        <div className="mt-1.5 w-full truncate text-[11px] font-bold">
                          {s.name}
                        </div>
                        <div className="w-full truncate font-mono text-[9px] text-stone-500">
                          {s.id}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[9px] text-stone-500">
                          <span>NPC {s.npcs.length}</span>
                          <span>{t('摆件')} {s.props.length}</span>
                          {s.id === mod.startSceneId && (
                            <span className="text-emerald-400">{t('★ 初始')}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
