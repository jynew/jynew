import React, { useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Box,
  Compass,
  Eraser,
  Footprints,
  Grid3X3,
  ImagePlus,
  Mountain,
  Package,
  Paintbrush,
  Palette,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  ShieldAlert,
  Sparkles,
  Sprout,
  Trash2,
  UserPlus,
  Waves,
  Zap,
  MapPin,
} from 'lucide-react';
import {
  FOLIAGE_SPECIES,
  countFoliageInstances,
  getDefaultSpeciesSpacing,
  getFoliageSpeciesDisplayName,
  type FoliageBrushMode,
  type FoliageSpeciesRule,
} from '../../../core/editor/foliageBrush';
import {
  countPaintedWaterCells,
  type WaterBrushMode,
  type WaterElevationMode,
} from '../../../core/editor/waterBrush';
import {
  MAX_CUSTOM_TERRAIN_LAYERS,
  TERRAIN_BRUSH_PRESETS,
  TERRAIN_BRUSH_SHAPES,
  TERRAIN_FALLOFF_CURVES,
  getEffectiveTerrainLayers,
  type ResolvedTerrainLayer,
  type TerrainBrushMode,
  type TerrainBrushPreset,
  type TerrainBrushProfileOptions,
} from '../../../core/editor/terrainBrush';
import { isModelAssetFormat } from '../../../core/mod/modProjectFormat';
import type { ModPackage, SceneDef, TerrainCustomLayer } from '../../../core/schema/modSchema';
import type { EditorPlacementTool } from '../../../store/editorStore';
import { useResolvedAssetUrl } from '../../../assets/assetResolver';
import { resolveImageAssetUrl } from '../../../assets/jyx2Assets';
import { ImageAssetField } from '../AssetPreviewWidgets';
import { ComponentSection } from './EditorFieldWidgets';
import { ModelPickerModal } from '../ModelPickerModal';
import { ModelMaterialEditorModal } from '../ModelMaterialEditorModal';
import {
  importHeightmapImageFile,
  loadSavedTerrainBrushPresets,
  renderTerrainBrushPreviewDataUrl,
  saveCustomTerrainBrushPresets,
} from './heightmapImport';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

const TerrainLayerSwatch: React.FC<{ layer: ResolvedTerrainLayer }> = ({ layer }) => {
  const resolved = useResolvedAssetUrl(layer.textureUrl);
  const src = layer.textureUrl ? resolved || resolveImageAssetUrl(layer.textureUrl) : '';
  return (
    <span
      className="h-6 w-6 shrink-0 overflow-hidden rounded-md border border-white/25 shadow-inner"
      style={{ backgroundColor: layer.swatch }}
    >
      {src ? (
        <img
          src={src}
          alt={layer.label}
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : null}
    </span>
  );
};

interface SceneTerrainPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  hasTerrain: boolean;
  terrainBrushMode: TerrainBrushMode;
  terrainBrushRadius: number;
  terrainBrushStrength: number;
  terrainBrushLayer: string;
  terrainBrushProfile: TerrainBrushProfileOptions;
  walkablePaintTool: 'off' | 'walkable' | 'blocked' | 'erase';
  walkableBrushRadius: number;
  showWalkableOverlay: boolean;
  showColliders: boolean;
  foliageBrushMode: FoliageBrushMode;
  foliageBrushRadius: number;
  foliageBrushDensity: number;
  foliageScaleMin: number;
  foliageScaleMax: number;
  foliageSelectedSpecies: string[];
  foliageCustomGltfUrls: Record<string, string>;
  foliageSpeciesRules: Record<string, FoliageSpeciesRule>;
  foliageAntiClump: boolean;
  waterBrushMode: WaterBrushMode;
  waterBrushRadius: number;
  waterElevationMode: WaterElevationMode;
  waterFixedY: number;
  waterAutoCarve: boolean;
  waterCarveDepth: number;
  waterPaintBankSand: boolean;
  waterRestoreTerrainOnErase: boolean;
  placementTool: EditorPlacementTool | null;
  continuousPlace: boolean;
  placementYawDeg: number;
  brushCharId: string;
  brushNpcKind: 'npc' | 'bed' | 'object';
  brushChestSilver: number;
  brushPortalTargetId: string;
  brushTriggerEventId: string;
  atmospherePanel: React.ReactNode;
  lastNavStats: { obstacles: number; openings: number; manualCells: number } | null;

  onActivateTerrainBrush: (mode: TerrainBrushMode) => void;
  onSetTerrainBrushMode: (mode: TerrainBrushMode) => void;
  onSetTerrainBrushRadius: (r: number) => void;
  onSetTerrainBrushStrength: (s: number) => void;
  onSetTerrainBrushLayer: (layer: string) => void;
  onSetTerrainLayerTexture?: (layerId: string, textureUrl: string | null) => void;
  onAddCustomTerrainLayer?: (layer: { label: string; swatch: string; textureUrl: string; desc?: string }) => void;
  onUpdateCustomTerrainLayer?: (layerId: string, patch: Partial<Pick<TerrainCustomLayer, 'label' | 'swatch' | 'textureUrl' | 'desc'>>) => void;
  onRemoveCustomTerrainLayer?: (layerId: string) => void;
  onSetTerrainBrushProfile: (patch: Partial<TerrainBrushProfileOptions>) => void;
  onApplyTerrainBrushPreset: (preset: TerrainBrushPreset) => void;
  onSetTerrainTileRepeat: (repeat: number) => void;
  onClearTerrainHeightEdits: () => void;
  onClearTerrainPaintEdits: () => void;
  onClearAllTerrainEdits: () => void;

  onSetShowWalkableOverlay: (show: boolean) => void;
  onSetShowColliders: (show: boolean) => void;
  onSetWalkableAutoObstacles: (enabled: boolean) => void;
  onSetWalkablePaintTool: (mode: 'off' | 'walkable' | 'blocked' | 'erase') => void;
  onSetWalkableBrushRadius: (r: number) => void;
  onRefreshWalkableAndColliders: () => void;
  onClearWalkableEdits: () => void;

  onSetFoliageBrushMode: (mode: FoliageBrushMode) => void;
  onSetFoliageBrushRadius: (r: number) => void;
  onSetFoliageBrushDensity: (d: number) => void;
  onSetFoliageScaleRange: (min: number, max: number) => void;
  onToggleFoliageSpecies: (speciesId: string) => void;
  onAddCustomFoliageModel: (gltfUrl: string) => void;
  onRemoveCustomFoliageModel: (speciesId: string) => void;
  onSetFoliageSpeciesRule: (speciesId: string, patch: Partial<FoliageSpeciesRule>) => void;
  onResetFoliageSpeciesRule: (speciesId: string) => void;
  onSetFoliageAntiClump: (enabled: boolean) => void;
  onClearFoliage: () => void;

  onSetWaterBrushMode: (mode: WaterBrushMode) => void;
  onSetWaterBrushRadius: (r: number) => void;
  onSetWaterBrushOptions: (patch: {
    elevationMode?: WaterElevationMode;
    fixedY?: number;
    autoCarve?: boolean;
    carveDepth?: number;
    paintBankSand?: boolean;
    restoreTerrainOnErase?: boolean;
  }) => void;
  onUpdateSceneWaterProps: (
    patch: Partial<
      Pick<
        NonNullable<SceneDef['water']>,
        'deepColor' | 'shallowColor' | 'opacity' | 'waveScale' | 'blockWalkable'
      >
    >
  ) => void;
  onClearSceneWater: () => void;

  onSetPlacementTool: (tool: EditorPlacementTool | null) => void;
  onSetContinuousPlace: (v: boolean) => void;
  onSetPlacementYawDeg: (deg: number) => void;
  onSetBrushCharId: (id: string) => void;
  onSetBrushNpcKind: (kind: 'npc' | 'bed' | 'object') => void;
  onSetBrushChestSilver: (silver: number) => void;
  onSetBrushPortalTargetId: (id: string) => void;
  onSetBrushTriggerEventId: (id: string) => void;
  onStampNpc: () => void;
  onStampChest: () => void;
  onStampPortal: () => void;
  onStampTrigger: () => void;
  onPlaceAtCenter: () => void;

  onOpenBattlefieldEditor: () => void;
}

type TerrainSubTab = 'sculpt' | 'paint' | 'water' | 'foliage' | 'navmesh' | 'brush';

export const SceneTerrainPanel: React.FC<SceneTerrainPanelProps> = ({
  mod,
  scene,
  hasTerrain,
  terrainBrushMode,
  terrainBrushRadius,
  terrainBrushStrength,
  terrainBrushLayer,
  terrainBrushProfile,
  walkablePaintTool,
  walkableBrushRadius,
  showWalkableOverlay,
  showColliders,
  foliageBrushMode,
  foliageBrushRadius,
  foliageBrushDensity,
  foliageScaleMin,
  foliageScaleMax,
  foliageSelectedSpecies,
  foliageCustomGltfUrls,
  foliageSpeciesRules,
  foliageAntiClump,
  waterBrushMode,
  waterBrushRadius,
  waterElevationMode,
  waterFixedY,
  waterAutoCarve,
  waterCarveDepth,
  waterPaintBankSand,
  waterRestoreTerrainOnErase,
  placementTool,
  continuousPlace,
  placementYawDeg,
  brushCharId,
  brushNpcKind,
  brushChestSilver,
  brushPortalTargetId,
  brushTriggerEventId,
  atmospherePanel,
  lastNavStats,
  onActivateTerrainBrush,
  onSetTerrainBrushMode,
  onSetTerrainBrushRadius,
  onSetTerrainBrushStrength,
  onSetTerrainBrushLayer,
  onSetTerrainLayerTexture,
  onAddCustomTerrainLayer,
  onUpdateCustomTerrainLayer,
  onRemoveCustomTerrainLayer,
  onSetTerrainBrushProfile,
  onApplyTerrainBrushPreset,
  onSetTerrainTileRepeat,
  onClearTerrainHeightEdits,
  onClearTerrainPaintEdits,
  onClearAllTerrainEdits,
  onSetShowWalkableOverlay,
  onSetShowColliders,
  onSetWalkableAutoObstacles,
  onSetWalkablePaintTool,
  onSetWalkableBrushRadius,
  onRefreshWalkableAndColliders,
  onClearWalkableEdits,
  onSetFoliageBrushMode,
  onSetFoliageBrushRadius,
  onSetFoliageBrushDensity,
  onSetFoliageScaleRange,
  onToggleFoliageSpecies,
  onAddCustomFoliageModel,
  onRemoveCustomFoliageModel,
  onSetFoliageSpeciesRule,
  onResetFoliageSpeciesRule,
  onSetFoliageAntiClump,
  onClearFoliage,
  onSetWaterBrushMode,
  onSetWaterBrushRadius,
  onSetWaterBrushOptions,
  onUpdateSceneWaterProps,
  onClearSceneWater,
  onSetPlacementTool,
  onSetContinuousPlace,
  onSetPlacementYawDeg,
  onSetBrushCharId,
  onSetBrushNpcKind,
  onSetBrushChestSilver,
  onSetBrushPortalTargetId,
  onSetBrushTriggerEventId,
  onStampNpc,
  onStampChest,
  onStampPortal,
  onStampTrigger,
  onPlaceAtCenter,
  onOpenBattlefieldEditor,
}) => {
  useLocale();
  const [subTab, setSubTab] = useState<TerrainSubTab>('sculpt');
  const [addingCustomLayer, setAddingCustomLayer] = useState(false);
  const [newLayerLabel, setNewLayerLabel] = useState('');
  const [newLayerSwatch, setNewLayerSwatch] = useState('#7a9a58');
  const [newLayerTextureUrl, setNewLayerTextureUrl] = useState('');
  const effectiveTerrainLayers = useMemo(
    () => getEffectiveTerrainLayers(scene.terrainEdits),
    [scene.terrainEdits]
  );
  const activeTerrainLayer = useMemo(
    () => effectiveTerrainLayers.find((l) => l.id === terrainBrushLayer) ?? effectiveTerrainLayers[0],
    [effectiveTerrainLayers, terrainBrushLayer]
  );
  const [customPresets, setCustomPresets] = useState<TerrainBrushPreset[]>(() =>
    loadSavedTerrainBrushPresets()
  );
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [heightmapImportError, setHeightmapImportError] = useState<string | null>(null);
  const [customFoliageUrlInput, setCustomFoliageUrlInput] = useState('');
  const [editingFoliageMat, setEditingFoliageMat] = useState<{
    gltfUrl: string;
    label: string;
  } | null>(null);
  const [foliagePickerOpen, setFoliagePickerOpen] = useState(false);
  const heightmapInputRef = useRef<HTMLInputElement | null>(null);

  const terrainHeightCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
  const terrainSplatCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
  const terrainTileRepeat = scene.terrainEdits?.tileRepeat ?? 10;
  const walkableCellsCount = Object.keys(scene.walkableArea?.cells ?? {}).length;
  const walkableAutoObstacles = scene.walkableArea?.autoUpdateFromObstacles ?? true;
  const foliageCount = countFoliageInstances(scene.foliage);
  const waterCellsCount = countPaintedWaterCells(scene.water);

  const brushPreviewUrl = useMemo(
    () =>
      renderTerrainBrushPreviewDataUrl(
        terrainBrushProfile,
        64,
        terrainBrushMode === 'lower' ? '#38bdf8' : '#f59e0b'
      ),
    [terrainBrushProfile, terrainBrushMode]
  );

  const modelAssets = useMemo(
    () => (mod.assets ?? []).filter((a) => isModelAssetFormat(a.format)),
    [mod.assets]
  );

  const customFoliageEntries = useMemo(
    () =>
      Object.entries(foliageCustomGltfUrls).map(([speciesId, gltfUrl]) => ({
        speciesId,
        gltfUrl,
        label: getFoliageSpeciesDisplayName(speciesId, gltfUrl),
      })),
    [foliageCustomGltfUrls]
  );

  const handleUploadHeightmap = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setHeightmapImportError(null);
    try {
      const mask = await importHeightmapImageFile(file, 64);
      onSetTerrainBrushProfile({ shape: 'custom', customMask: mask, stampMode: true });
      if (hasTerrain && terrainBrushMode === 'off') {
        onActivateTerrainBrush('raise');
      }
    } catch (err) {
      setHeightmapImportError(err instanceof Error ? err.message : t('高度图解析失败'));
    }
  };

  const handleSaveCustomPreset = () => {
    const label = presetNameDraft.trim() || `${t('自定义山地')} ${customPresets.length + 1}`;
    const nextPreset: TerrainBrushPreset = {
      id: `user_preset_${Date.now().toString(36)}`,
      name: label,
      desc: `${terrainBrushProfile.shape ?? 'dome'} · ${terrainBrushRadius.toFixed(1)}m`,
      mode: terrainBrushMode === 'off' ? 'raise' : terrainBrushMode,
      radius: terrainBrushRadius,
      strength: terrainBrushStrength,
      shape: terrainBrushProfile.shape ?? 'dome',
      falloffCurve: terrainBrushProfile.falloffCurve ?? 'smooth',
      angleDeg: terrainBrushProfile.angleDeg ?? 0,
      aspect: terrainBrushProfile.aspect ?? 1,
      noiseIntensity: terrainBrushProfile.noiseIntensity ?? 0,
      noiseScale: terrainBrushProfile.noiseScale ?? 2.2,
      plateauTopRatio: terrainBrushProfile.plateauTopRatio ?? 0.55,
      stampMode: Boolean(terrainBrushProfile.stampMode),
      customMask:
        terrainBrushProfile.shape === 'custom'
          ? (terrainBrushProfile.customMask ?? null)
          : null,
      builtin: false,
    };
    const nextList = [nextPreset, ...customPresets].slice(0, 24);
    setCustomPresets(nextList);
    saveCustomTerrainBrushPresets(nextList);
    setPresetNameDraft('');
  };

  const handleDeleteCustomPreset = (id: string) => {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    saveCustomTerrainBrushPresets(nextList);
  };

  return (
    <div
      data-testid="terrain-inspector-card"
      className="flex h-full w-full min-h-0 flex-col bg-stone-900/95 text-xs text-stone-200"
    >
      {/* Unity Terrain / Level Design Mode Ribbon */}
      <div className="grid grid-cols-3 gap-1 border-b border-stone-800 bg-stone-950/80 p-1.5 select-none">
        {(
          [
            ['sculpt', t('地形雕琢'), Mountain, terrainBrushMode === 'raise' || terrainBrushMode === 'lower' || terrainBrushMode === 'flatten' || terrainBrushMode === 'smooth'],
            ['paint', t('地表涂刷'), Paintbrush, terrainBrushMode === 'paint' || terrainBrushMode === 'blend' || terrainBrushMode === 'erase'],
            ['water', t('水体笔刷'), Waves, waterBrushMode !== 'off'],
            ['foliage', t('植被散布'), Sprout, foliageBrushMode !== 'off'],
            ['navmesh', t('寻路碰撞'), Footprints, walkablePaintTool !== 'off'],
            ['brush', t('实体/氛围'), Sparkles, Boolean(placementTool)],
          ] as const
        ).map(([id, label, Icon, isToolLive]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 text-[10px] transition ${
              subTab === id
                ? 'border-amber-500/60 bg-amber-500/20 font-bold text-amber-200'
                : 'border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-700 hover:text-stone-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
            {isToolLive && (
              <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        ))}
      </div>

      {/* Scrollable Tool Content */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* Sub-tab 1: Sculpt Heightmap */}
        {subTab === 'sculpt' && (
          <>
            {!hasTerrain && (
              <div className="rounded-lg border border-amber-700/50 bg-amber-950/35 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
                {t('当前导入的 GLB 场景未检测到独立可编辑地形网格（室外大地图与新建程序化场景支持地形雕琢与地表刷）。')}
              </div>
            )}

            <ComponentSection
              title={t('高度雕琢笔刷 (Sculpt)')}
              icon={<Mountain className="h-3.5 w-3.5 text-amber-400" />}
              accent="amber"
              rightSlot={
                <span className="font-mono text-[10px] text-stone-400">
                  {t('已改')} {terrainHeightCount} {t('点')}
                </span>
              }
            >
              <div
                data-testid="terrain-editor-toolbar"
                className="grid grid-cols-3 gap-1.5 text-[11px]"
              >
                {(
                  [
                    ['off', t('关闭笔刷'), 'bg-stone-700 text-stone-100'],
                    ['raise', t('抬高'), 'bg-amber-500 text-stone-950'],
                    ['lower', t('压低'), 'bg-sky-500 text-stone-950'],
                    ['flatten', t('抹平'), 'bg-cyan-500 text-stone-950'],
                    ['smooth', t('平滑'), 'bg-indigo-400 text-stone-950'],
                    ['erase', t('擦除恢复'), 'bg-rose-500 text-white'],
                  ] as const
                ).map(([mode, lbl, activeCls]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`terrain-tool-${mode}`}
                    onClick={() =>
                      mode === 'off'
                        ? onSetTerrainBrushMode('off')
                        : onActivateTerrainBrush(mode)
                    }
                    className={`rounded-lg border py-1.5 font-medium transition ${
                      terrainBrushMode === mode
                        ? `border-transparent font-bold ${activeCls}`
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-amber-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-1 text-[11px]">
                <div>
                  <div className="mb-1 flex items-center justify-between text-stone-300">
                    <span>{t('笔刷半径（快捷键 [ / ]）')}</span>
                    <span className="font-mono text-amber-300">
                      {terrainBrushRadius.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={24}
                    step={0.5}
                    value={terrainBrushRadius}
                    onChange={(e) => onSetTerrainBrushRadius(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-stone-300">
                    <span>{t('笔刷强度')}</span>
                    <span className="font-mono text-emerald-300">
                      {Math.round(terrainBrushStrength * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={terrainBrushStrength}
                    onChange={(e) => onSetTerrainBrushStrength(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
              </div>

              {/* Mountain Shape Mask & Custom Heightmap (#1551) */}
              <div className="space-y-2 border-t border-stone-800/80 pt-2.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-stone-300">{t('山地形态遮罩')}</span>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-amber-200">
                    <input
                      type="checkbox"
                      checked={Boolean(terrainBrushProfile.stampMode)}
                      onChange={(e) =>
                        onSetTerrainBrushProfile({ stampMode: e.target.checked })
                      }
                      className="accent-amber-400"
                    />
                    {t('单点盖章成峰')}
                  </label>
                </div>

                <div className="flex items-start gap-2">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-stone-700 bg-stone-950">
                    {brushPreviewUrl && (
                      <img
                        src={brushPreviewUrl}
                        alt="brush-mask"
                        className="h-full w-full object-contain"
                      />
                    )}
                    <span className="absolute right-0.5 bottom-0.5 rounded bg-black/70 px-1 font-mono text-[8px] text-amber-300">
                      {Math.round(terrainBrushProfile.angleDeg ?? 0)}°
                    </span>
                  </div>
                  <div className="grid flex-1 grid-cols-2 gap-1">
                    {TERRAIN_BRUSH_SHAPES.map((sh) => {
                      const active = (terrainBrushProfile.shape ?? 'dome') === sh.id;
                      return (
                        <button
                          key={sh.id}
                          type="button"
                          data-testid={`terrain-shape-${sh.id}`}
                          title={t(sh.desc)}
                          onClick={() => onSetTerrainBrushProfile({ shape: sh.id })}
                          className={`truncate rounded border px-1.5 py-1 text-[10px] transition ${
                            active
                              ? 'border-amber-400 bg-amber-500/20 font-semibold text-amber-200'
                              : 'border-stone-800 bg-stone-950/70 text-stone-400 hover:border-stone-600 hover:text-stone-200'
                          }`}
                        >
                          {t(sh.label)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Falloff curve */}
                <div className="grid grid-cols-4 gap-1">
                  {TERRAIN_FALLOFF_CURVES.map((fc) => {
                    const active = (terrainBrushProfile.falloffCurve ?? 'smooth') === fc.id;
                    return (
                      <button
                        key={fc.id}
                        type="button"
                        onClick={() => onSetTerrainBrushProfile({ falloffCurve: fc.id })}
                        className={`rounded border py-1 text-[10px] transition ${
                          active
                            ? 'border-sky-400 bg-sky-500/20 font-semibold text-sky-200'
                            : 'border-stone-800 bg-stone-950/70 text-stone-400 hover:border-stone-600'
                        }`}
                      >
                        {t(fc.label)}
                      </button>
                    );
                  })}
                </div>

                {/* Rotation, Aspect, Noise */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                      <span>{t('旋转角度')}</span>
                      <span className="font-mono text-stone-200">
                        {Math.round(terrainBrushProfile.angleDeg ?? 0)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={terrainBrushProfile.angleDeg ?? 0}
                      onChange={(e) =>
                        onSetTerrainBrushProfile({ angleDeg: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </div>
                  <div>
                    <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                      <span>{t('山脊拉长比')}</span>
                      <span className="font-mono text-stone-200">
                        {(terrainBrushProfile.aspect ?? 1).toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={2.6}
                      step={0.05}
                      value={terrainBrushProfile.aspect ?? 1}
                      onChange={(e) =>
                        onSetTerrainBrushProfile({ aspect: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                      <span>{t('嶙峋噪声')}</span>
                      <span className="font-mono text-stone-200">
                        {Math.round((terrainBrushProfile.noiseIntensity ?? 0) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={terrainBrushProfile.noiseIntensity ?? 0}
                      onChange={(e) =>
                        onSetTerrainBrushProfile({ noiseIntensity: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-400"
                    />
                  </div>
                  <div>
                    <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                      <span>
                        {terrainBrushProfile.shape === 'plateau'
                          ? t('台顶占比')
                          : t('噪声精细度')}
                      </span>
                      <span className="font-mono text-stone-200">
                        {terrainBrushProfile.shape === 'plateau'
                          ? `${Math.round((terrainBrushProfile.plateauTopRatio ?? 0.55) * 100)}%`
                          : `${(terrainBrushProfile.noiseScale ?? 2.2).toFixed(1)}`}
                      </span>
                    </div>
                    {terrainBrushProfile.shape === 'plateau' ? (
                      <input
                        type="range"
                        min={0.2}
                        max={0.8}
                        step={0.05}
                        value={terrainBrushProfile.plateauTopRatio ?? 0.55}
                        onChange={(e) =>
                          onSetTerrainBrushProfile({
                            plateauTopRatio: Number(e.target.value),
                          })
                        }
                        className="w-full accent-sky-400"
                      />
                    ) : (
                      <input
                        type="range"
                        min={0.8}
                        max={6.0}
                        step={0.2}
                        value={terrainBrushProfile.noiseScale ?? 2.2}
                        onChange={(e) =>
                          onSetTerrainBrushProfile({ noiseScale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-400"
                      />
                    )}
                  </div>
                </div>

                {/* Custom grayscale heightmap uploader */}
                <div className="rounded-lg border border-stone-800 bg-stone-950/70 p-2">
                  <input
                    ref={heightmapInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUploadHeightmap(e)}
                    className="hidden"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 text-[10px] text-stone-400">
                      {terrainBrushProfile.customMask
                        ? `${t('当前高度图：')}${terrainBrushProfile.customMask.name}`
                        : t('支持导入 PNG/JPG 灰度高度图作为山形笔刷')}
                    </div>
                    <button
                      type="button"
                      onClick={() => heightmapInputRef.current?.click()}
                      className="flex shrink-0 items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                    >
                      <ImagePlus className="h-3 w-3" />
                      {t('导入高度图')}
                    </button>
                  </div>
                  {heightmapImportError && (
                    <div className="mt-1 text-[10px] text-rose-400">{heightmapImportError}</div>
                  )}
                </div>

                {/* Built-in & saved mountain brush presets */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-medium text-stone-400">
                    {t('山地笔刷预设')}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {TERRAIN_BRUSH_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`terrain-preset-${preset.id}`}
                        title={t(preset.desc)}
                        onClick={() => onApplyTerrainBrushPreset(preset)}
                        className="rounded-md border border-stone-800 bg-stone-900/90 px-2 py-1 text-left transition hover:border-amber-500/60 hover:bg-stone-800"
                      >
                        <div className="truncate text-[10px] font-semibold text-stone-200">
                          {t(preset.name)}
                        </div>
                        <div className="truncate text-[9px] text-stone-500">
                          {t(preset.desc)}
                        </div>
                      </button>
                    ))}
                  </div>

                  {customPresets.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      {customPresets.map((preset) => (
                        <div
                          key={preset.id}
                          className="flex items-center gap-1 rounded-md border border-stone-800 bg-stone-950/70 px-2 py-1"
                        >
                          <button
                            type="button"
                            onClick={() => onApplyTerrainBrushPreset(preset)}
                            className="min-w-0 flex-1 truncate text-left text-[10px] text-amber-200 hover:underline"
                          >
                            {preset.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomPreset(preset.id)}
                            title={t('删除预设')}
                            className="text-stone-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-1 pt-0.5">
                    <input
                      type="text"
                      value={presetNameDraft}
                      onChange={(e) => setPresetNameDraft(e.target.value)}
                      placeholder={t('保存当前笔刷为预设...')}
                      className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[10px] text-stone-200 placeholder:text-stone-600 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCustomPreset}
                      className="flex shrink-0 items-center gap-1 rounded border border-stone-700 bg-stone-800 px-2 py-1 text-[10px] text-stone-200 hover:border-amber-400"
                    >
                      <BookmarkPlus className="h-3 w-3" />
                      {t('保存')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                <button
                  type="button"
                  disabled={terrainHeightCount === 0}
                  onClick={onClearTerrainHeightEdits}
                  className="rounded-lg border border-stone-700 bg-stone-900 py-1.5 text-stone-300 hover:border-amber-500 disabled:opacity-40"
                >
                  {t('还原地形高度')}
                </button>
                <button
                  type="button"
                  disabled={terrainHeightCount === 0 && terrainSplatCount === 0}
                  onClick={onClearAllTerrainEdits}
                  className="rounded-lg border border-rose-800/60 bg-rose-950/35 py-1.5 text-rose-300 hover:bg-rose-900/50 disabled:opacity-40"
                >
                  {t('重置全部地形')}
                </button>
              </div>
            </ComponentSection>
          </>
        )}

        {/* Sub-tab 2: Surface Texture Splat Painting */}
        {subTab === 'paint' && (
          <>
            {!hasTerrain && (
              <div className="rounded-lg border border-amber-700/50 bg-amber-950/35 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
                {t('当前场景未检测到可涂刷地形网格。')}
              </div>
            )}

            <ComponentSection
              title={t('地表材质刷 (Paint Texture)')}
              icon={<Paintbrush className="h-3.5 w-3.5 text-emerald-400" />}
              accent="emerald"
              rightSlot={
                <span className="font-mono text-[10px] text-stone-400">
                  {t('已涂')} {terrainSplatCount} {t('点')}
                </span>
              }
            >
              <div className="grid grid-cols-4 gap-1 text-[11px]">
                {(
                  [
                    ['off', t('关'), 'bg-stone-700 text-stone-100'],
                    ['paint', t('涂刷'), 'bg-emerald-500 text-stone-950'],
                    ['blend', t('混合'), 'bg-purple-400 text-stone-950'],
                    ['erase', t('擦除'), 'bg-rose-500 text-white'],
                  ] as const
                ).map(([mode, lbl, activeCls]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`terrain-tool-${mode}`}
                    onClick={() =>
                      mode === 'off'
                        ? onSetTerrainBrushMode('off')
                        : onActivateTerrainBrush(mode)
                    }
                    className={`rounded-lg border py-1.5 font-medium transition ${
                      terrainBrushMode === mode
                        ? `border-transparent font-bold ${activeCls}`
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-stone-400">
                  <span>{t('选择地表材质层')}</span>
                  <span className="font-mono text-[10px] text-stone-500">
                    {(scene.terrainEdits?.customLayers?.length ?? 0)}/{MAX_CUSTOM_TERRAIN_LAYERS}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {effectiveTerrainLayers.map((layer) => {
                    const active = terrainBrushLayer === layer.id;
                    return (
                      <button
                        key={layer.id}
                        type="button"
                        data-testid={`terrain-layer-${layer.id}`}
                        onClick={() => {
                          onSetTerrainBrushLayer(layer.id);
                          if (hasTerrain && terrainBrushMode !== 'paint') {
                            onSetTerrainBrushMode('paint');
                          }
                        }}
                        className={`flex items-center gap-2 rounded-lg border p-2 text-left transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/40'
                            : 'border-stone-800 bg-stone-900/90 hover:border-stone-600'
                        }`}
                      >
                        <TerrainLayerSwatch layer={layer} />
                        <div className="min-w-0">
                          <div
                            className={`truncate text-[11px] font-semibold ${
                              active ? 'text-emerald-200' : 'text-stone-200'
                            }`}
                          >
                            {layer.builtin ? t(layer.label) : layer.label}
                          </div>
                          <div className="truncate text-[9px] text-stone-500">
                            {layer.textureUrl
                              ? t('已使用自定义贴图')
                              : t(layer.desc)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeTerrainLayer && onSetTerrainLayerTexture && (
                <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/60 p-2.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-stone-200">
                    <span>
                      {t('当前层自定义贴图')} ·{' '}
                      <span className="text-emerald-300">
                        {activeTerrainLayer.builtin ? t(activeTerrainLayer.label) : activeTerrainLayer.label}
                      </span>
                    </span>
                    {activeTerrainLayer.builtin && activeTerrainLayer.textureUrl && (
                      <button
                        type="button"
                        onClick={() => onSetTerrainLayerTexture(activeTerrainLayer.id, null)}
                        className="rounded border border-stone-700 bg-stone-900 px-1.5 py-0.5 text-[10px] text-amber-300 hover:border-amber-400"
                      >
                        {t('恢复内置纹理')}
                      </button>
                    )}
                    {!activeTerrainLayer.builtin && onRemoveCustomTerrainLayer && (
                      <button
                        type="button"
                        onClick={() => onRemoveCustomTerrainLayer(activeTerrainLayer.id)}
                        className="rounded border border-rose-500/40 bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300 hover:bg-rose-500/20"
                      >
                        {t('删除自定义层')}
                      </button>
                    )}
                  </div>
                  {!activeTerrainLayer.builtin && onUpdateCustomTerrainLayer && (
                    <div className="grid grid-cols-[1fr_44px] gap-1.5 text-[11px]">
                      <input
                        type="text"
                        value={activeTerrainLayer.label}
                        onChange={(e) =>
                          onUpdateCustomTerrainLayer(activeTerrainLayer.id, { label: e.target.value })
                        }
                        placeholder={t('地表层名称')}
                        className="rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100 focus:border-emerald-400 focus:outline-none"
                      />
                      <input
                        type="color"
                        value={activeTerrainLayer.swatch}
                        onChange={(e) =>
                          onUpdateCustomTerrainLayer(activeTerrainLayer.id, { swatch: e.target.value })
                        }
                        className="h-7 w-full cursor-pointer rounded border border-stone-700 bg-stone-900 p-0.5"
                      />
                    </div>
                  )}
                  <ImageAssetField
                    label={t('贴图文件')}
                    value={activeTerrainLayer.textureUrl ?? ''}
                    category="terrain"
                    placeholder="assets/terrain/..."
                    onChange={(nextUrl) => onSetTerrainLayerTexture(activeTerrainLayer.id, nextUrl || null)}
                  />
                </div>
              )}

              {onAddCustomTerrainLayer && (
                <div className="space-y-1.5 rounded-lg border border-dashed border-stone-700 bg-stone-950/40 p-2.5">
                  <button
                    type="button"
                    disabled={(scene.terrainEdits?.customLayers?.length ?? 0) >= MAX_CUSTOM_TERRAIN_LAYERS}
                    onClick={() => setAddingCustomLayer((v) => !v)}
                    className="flex w-full items-center justify-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 py-1.5 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {t('新增自定义地表层')}
                  </button>
                  {addingCustomLayer && (
                    <div className="space-y-2 pt-1 text-[11px]">
                      <div className="grid grid-cols-[1fr_44px] gap-1.5">
                        <input
                          type="text"
                          value={newLayerLabel}
                          onChange={(e) => setNewLayerLabel(e.target.value)}
                          placeholder={t('地表层名称')}
                          className="rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-100 focus:border-emerald-400 focus:outline-none"
                        />
                        <input
                          type="color"
                          value={newLayerSwatch}
                          onChange={(e) => setNewLayerSwatch(e.target.value)}
                          className="h-7 w-full cursor-pointer rounded border border-stone-700 bg-stone-900 p-0.5"
                        />
                      </div>
                      <ImageAssetField
                        label={t('贴图文件')}
                        value={newLayerTextureUrl}
                        category="terrain"
                        placeholder="assets/terrain/..."
                        onChange={(nextUrl) => setNewLayerTextureUrl(nextUrl)}
                      />
                      <button
                        type="button"
                        disabled={!newLayerTextureUrl.trim()}
                        onClick={() => {
                          onAddCustomTerrainLayer({
                            label: newLayerLabel.trim() || t('自定义地表层'),
                            swatch: newLayerSwatch,
                            textureUrl: newLayerTextureUrl.trim(),
                          });
                          setNewLayerLabel('');
                          setNewLayerTextureUrl('');
                          setAddingCustomLayer(false);
                        }}
                        className="w-full rounded-md bg-emerald-500 py-1.5 text-[11px] font-bold text-stone-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        {t('添加地表层')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2 pt-1 text-[11px]">
                <div>
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>{t('笔刷半径')}</span>
                    <span className="font-mono text-amber-300">
                      {terrainBrushRadius.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={0.5}
                    value={terrainBrushRadius}
                    onChange={(e) => onSetTerrainBrushRadius(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>{t('涂刷强度')}</span>
                    <span className="font-mono text-emerald-300">
                      {Math.round(terrainBrushStrength * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1.0}
                    step={0.05}
                    value={terrainBrushStrength}
                    onChange={(e) => onSetTerrainBrushStrength(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>{t('贴图平铺密度')}</span>
                    <span className="font-mono text-sky-300">{terrainTileRepeat}×</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={32}
                    step={1}
                    value={terrainTileRepeat}
                    onChange={(e) => onSetTerrainTileRepeat(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </div>
              </div>

              <button
                type="button"
                disabled={terrainSplatCount === 0}
                onClick={onClearTerrainPaintEdits}
                className="w-full rounded-lg border border-stone-700 bg-stone-900 py-1.5 text-[11px] text-stone-300 hover:border-emerald-500 disabled:opacity-40"
              >
                {t('清除地表涂刷')}
              </button>
            </ComponentSection>
          </>
        )}

        {/* Sub-tab 2.2: Water Body Brush (#1550) */}
        {subTab === 'water' && (
          <>
            <ComponentSection
              title={t('水体笔刷 (Water)')}
              icon={<Waves className="h-3.5 w-3.5 text-cyan-400" />}
              accent="sky"
              rightSlot={
                <span className="font-mono text-[10px] text-stone-400">
                  {t('已绘')} {waterCellsCount} {t('格')}
                </span>
              }
            >
              <div className="grid grid-cols-4 gap-1 text-[11px]">
                {(
                  [
                    ['off', t('关闭'), 'bg-stone-700 text-stone-100'],
                    ['paint', t('绘制水体'), 'bg-cyan-500 text-stone-950'],
                    ['level', t('拉平水位'), 'bg-sky-400 text-stone-950'],
                    ['erase', t('擦除水体'), 'bg-rose-500 text-white'],
                  ] as const
                ).map(([mode, lbl, activeCls]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`water-tool-${mode}`}
                    onClick={() =>
                      onSetWaterBrushMode(
                        mode === 'off' ? 'off' : waterBrushMode === mode ? 'off' : mode
                      )
                    }
                    className={`rounded-lg border py-1.5 font-medium transition ${
                      waterBrushMode === mode
                        ? `border-transparent font-bold ${activeCls}`
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-cyan-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-1 text-[11px]">
                <div>
                  <div className="mb-1 flex items-center justify-between text-stone-300">
                    <span>{t('笔刷半径（快捷键 [ / ]）')}</span>
                    <span className="font-mono text-cyan-300">
                      {waterBrushRadius.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    step={0.5}
                    value={waterBrushRadius}
                    onChange={(e) => onSetWaterBrushRadius(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>

                <div>
                  <div className="mb-1 text-[10px] text-stone-400">{t('水面海拔模式')}</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        ['auto_surface', t('自动贴地')],
                        ['fixed', t('固定海拔')],
                        ['follow_slope', t('随坡溪流')],
                      ] as const
                    ).map(([em, lbl]) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => onSetWaterBrushOptions({ elevationMode: em })}
                        className={`rounded border py-1 text-[10px] transition ${
                          waterElevationMode === em
                            ? 'border-cyan-400 bg-cyan-500/20 font-semibold text-cyan-200'
                            : 'border-stone-800 bg-stone-950/70 text-stone-400 hover:border-stone-600'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {waterElevationMode === 'fixed' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-stone-400">{t('固定水面高度 Y')}</span>
                    <input
                      type="number"
                      step={0.2}
                      value={waterFixedY}
                      onChange={(e) =>
                        onSetWaterBrushOptions({ fixedY: Number(e.target.value) || 0 })
                      }
                      className="w-24 rounded border border-stone-700 bg-stone-950 px-2 py-0.5 font-mono text-[11px] text-cyan-200"
                    />
                  </div>
                )}

                <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/60 p-2">
                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-stone-200">
                    <span>{t('自动下挖河床地形')}</span>
                    <input
                      type="checkbox"
                      checked={waterAutoCarve}
                      onChange={(e) =>
                        onSetWaterBrushOptions({ autoCarve: e.target.checked })
                      }
                      className="accent-cyan-400"
                    />
                  </label>

                  {waterAutoCarve && (
                    <div>
                      <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                        <span>{t('河床下挖深度')}</span>
                        <span className="font-mono text-cyan-300">
                          {waterCarveDepth.toFixed(1)} m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={4.5}
                        step={0.1}
                        value={waterCarveDepth}
                        onChange={(e) =>
                          onSetWaterBrushOptions({ carveDepth: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-400"
                      />
                    </div>
                  )}

                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-stone-300">
                    <span>{t('河岸自动铺设河滩沙')}</span>
                    <input
                      type="checkbox"
                      checked={waterPaintBankSand}
                      onChange={(e) =>
                        onSetWaterBrushOptions({ paintBankSand: e.target.checked })
                      }
                      className="accent-amber-400"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between text-[11px] text-stone-300">
                    <span>{t('擦除水体时恢复河床')}</span>
                    <input
                      type="checkbox"
                      checked={waterRestoreTerrainOnErase}
                      onChange={(e) =>
                        onSetWaterBrushOptions({ restoreTerrainOnErase: e.target.checked })
                      }
                      className="accent-rose-400"
                    />
                  </label>
                </div>

                {/* Live water appearance & walkability controls */}
                {scene.water && waterCellsCount > 0 && (
                  <div className="space-y-2 border-t border-stone-800/80 pt-2">
                    <div className="text-[10px] font-medium text-stone-400">
                      {t('水体外观与寻路规则')}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center justify-between rounded border border-stone-800 bg-stone-950/70 px-2 py-1 text-[10px] text-stone-300">
                        <span>{t('深水色')}</span>
                        <input
                          type="color"
                          value={scene.water.deepColor ?? '#143c5e'}
                          onChange={(e) =>
                            onUpdateSceneWaterProps({ deepColor: e.target.value })
                          }
                          className="h-4 w-7 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                      <label className="flex items-center justify-between rounded border border-stone-800 bg-stone-950/70 px-2 py-1 text-[10px] text-stone-300">
                        <span>{t('浅水色')}</span>
                        <input
                          type="color"
                          value={scene.water.shallowColor ?? '#3c8ca8'}
                          onChange={(e) =>
                            onUpdateSceneWaterProps({ shallowColor: e.target.value })
                          }
                          className="h-4 w-7 cursor-pointer border-0 bg-transparent p-0"
                        />
                      </label>
                    </div>

                    <div>
                      <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                        <span>{t('水体透明度')}</span>
                        <span className="font-mono text-stone-200">
                          {Math.round((scene.water.opacity ?? 0.84) * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.2}
                        max={1.0}
                        step={0.02}
                        value={scene.water.opacity ?? 0.84}
                        onChange={(e) =>
                          onUpdateSceneWaterProps({ opacity: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-400"
                      />
                    </div>

                    <div>
                      <div className="mb-0.5 flex justify-between text-[10px] text-stone-400">
                        <span>{t('波纹密度')}</span>
                        <span className="font-mono text-stone-200">
                          {(scene.water.waveScale ?? 1.0).toFixed(1)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={3.0}
                        step={0.1}
                        value={scene.water.waveScale ?? 1.0}
                        onChange={(e) =>
                          onUpdateSceneWaterProps({ waveScale: Number(e.target.value) })
                        }
                        className="w-full accent-sky-400"
                      />
                    </div>

                    <label className="flex cursor-pointer items-center justify-between rounded border border-cyan-900/50 bg-cyan-950/30 px-2 py-1.5 text-[11px] text-cyan-100">
                      <span>{t('自动阻挡角色步行入水')}</span>
                      <input
                        type="checkbox"
                        checked={scene.water.blockWalkable !== false}
                        onChange={(e) =>
                          onUpdateSceneWaterProps({ blockWalkable: e.target.checked })
                        }
                        className="accent-cyan-400"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-stone-800 bg-stone-950/60 px-2.5 py-1.5 text-[10px] leading-relaxed text-stone-400">
                {t('绘水区域自动生成波光水体并同步阻挡角色步行寻路；若需架桥通行，请在「寻路碰撞」中涂刷桥面为可行走区。')}
              </div>

              <button
                type="button"
                disabled={waterCellsCount === 0}
                onClick={onClearSceneWater}
                className="w-full rounded-lg border border-rose-800/60 bg-rose-950/35 py-1.5 text-[11px] text-rose-300 hover:bg-rose-900/50 disabled:opacity-40"
              >
                {t('清空全部绘制水体')}
              </button>
            </ComponentSection>
          </>
        )}

        {/* Sub-tab 2.5: Foliage Scatter Brush (#1545) */}
        {subTab === 'foliage' && (
          <>
            <ComponentSection
              title={t('植被散布笔刷 (Foliage)')}
              icon={<Sprout className="h-3.5 w-3.5 text-emerald-400" />}
              accent="emerald"
              rightSlot={
                <span className="font-mono text-[10px] text-stone-400">
                  {t('已种')} {foliageCount} {t('株')}
                </span>
              }
            >
              <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                {(
                  [
                    ['off', t('关闭笔刷'), 'bg-stone-700 text-stone-100'],
                    ['scatter', t('随机散布'), 'bg-emerald-500 text-stone-950'],
                    ['erase', t('橡皮擦'), 'bg-rose-500 text-white'],
                  ] as const
                ).map(([mode, lbl, activeCls]) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`foliage-tool-${mode}`}
                    onClick={() =>
                      onSetFoliageBrushMode(
                        mode === 'off' ? 'off' : foliageBrushMode === mode ? 'off' : mode
                      )
                    }
                    className={`rounded-lg border py-1.5 font-medium transition ${
                      foliageBrushMode === mode
                        ? `border-transparent font-bold ${activeCls}`
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-stone-400">
                  {t('选择散布植被（可多选混播）')}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {FOLIAGE_SPECIES.map((sp) => {
                    const active = foliageSelectedSpecies.includes(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        data-testid={`foliage-species-${sp.id}`}
                        onClick={() => onToggleFoliageSpecies(sp.id)}
                        className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/40'
                            : 'border-stone-800 bg-stone-900/90 hover:border-stone-600'
                        }`}
                      >
                        <span
                          className="relative h-5 w-5 shrink-0 rounded-md border border-white/25 shadow-inner"
                          style={{ backgroundColor: sp.swatch }}
                        >
                          {sp.accentSwatch && (
                            <span
                              className="absolute right-0.5 bottom-0.5 h-2 w-2 rounded-full border border-black/30"
                              style={{ backgroundColor: sp.accentSwatch }}
                            />
                          )}
                        </span>
                        <span
                          className={`truncate text-[11px] font-medium ${
                            active ? 'text-emerald-200 font-semibold' : 'text-stone-300'
                          }`}
                        >
                          {t(sp.label)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom 3D Model Foliage Brush (#1549) */}
              <div className="space-y-1.5 border-t border-stone-800/80 pt-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-stone-300">
                  <span className="flex items-center gap-1">
                    <Box className="h-3.5 w-3.5 text-emerald-400" />
                    {t('自定义 3D 模型植被')}
                  </span>
                  <span className="font-mono text-[10px] text-stone-500">
                    {customFoliageEntries.length}
                  </span>
                </div>

                {customFoliageEntries.length > 0 && (
                  <div className="space-y-1">
                    {customFoliageEntries.map((entry) => {
                      const active = foliageSelectedSpecies.includes(entry.speciesId);
                      return (
                        <div
                          key={entry.speciesId}
                          className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 transition ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/30'
                              : 'border-stone-800 bg-stone-900/90'
                          }`}
                        >
                          <button
                            type="button"
                            data-testid={`foliage-custom-${entry.speciesId}`}
                            onClick={() => onToggleFoliageSpecies(entry.speciesId)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div
                              className={`truncate text-[11px] ${
                                active ? 'font-semibold text-emerald-200' : 'text-stone-200'
                              }`}
                            >
                              {entry.label}
                            </div>
                            <div className="truncate font-mono text-[9px] text-stone-500">
                              {entry.gltfUrl}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setEditingFoliageMat({
                                gltfUrl: entry.gltfUrl,
                                label: entry.label,
                              })
                            }
                            title={t('编辑材质、共享贴图与风摆')}
                            className="shrink-0 text-stone-400 hover:text-amber-300"
                          >
                            <Palette className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveCustomFoliageModel(entry.speciesId)}
                            title={t('移除此植被模型')}
                            className="shrink-0 text-stone-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <button
                  type="button"
                  data-testid="foliage-model-picker-btn"
                  onClick={() => setFoliagePickerOpen(true)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-600/50 bg-emerald-950/35 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-900/40"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>
                    {modelAssets.length > 0
                      ? t('从模型库搜索添加植被模型（已导入 {count} 个 + 内置）', {
                          count: modelAssets.length,
                        })
                      : t('从模型库搜索添加植被模型')}
                  </span>
                </button>
                {foliagePickerOpen && (
                  <ModelPickerModal
                    title={t('选择自定义 3D 植被模型')}
                    currentValue=""
                    importCategory="prop"
                    onSelect={(url) => {
                      if (url) onAddCustomFoliageModel(url);
                    }}
                    onClose={() => setFoliagePickerOpen(false)}
                  />
                )}
                {editingFoliageMat && (
                  <ModelMaterialEditorModal
                    modelUrl={editingFoliageMat.gltfUrl}
                    modelTitle={editingFoliageMat.label}
                    preset="prop"
                    onClose={() => setEditingFoliageMat(null)}
                  />
                )}

                <div className="flex gap-1">
                  <input
                    type="text"
                    value={customFoliageUrlInput}
                    onChange={(e) => setCustomFoliageUrlInput(e.target.value)}
                    placeholder={t('输入 GLB/GLTF/FBX 路径，如 assets/models/tree.glb')}
                    className="min-w-0 flex-1 rounded border border-stone-700 bg-stone-950 px-2 py-1 text-[10px] text-stone-200 placeholder:text-stone-600 focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!customFoliageUrlInput.trim()}
                    onClick={() => {
                      if (!customFoliageUrlInput.trim()) return;
                      onAddCustomFoliageModel(customFoliageUrlInput.trim());
                      setCustomFoliageUrlInput('');
                    }}
                    className="flex shrink-0 items-center gap-1 rounded border border-emerald-600/60 bg-emerald-600/20 px-2 py-1 text-[10px] font-medium text-emerald-200 hover:bg-emerald-600/35 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    {t('添加')}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-1 text-[11px]">
                <div>
                  <div className="mb-1 flex items-center justify-between text-stone-300">
                    <span>{t('笔刷半径（快捷键 [ / ]）')}</span>
                    <span className="font-mono text-emerald-300">
                      {foliageBrushRadius.toFixed(1)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={16}
                    step={0.5}
                    value={foliageBrushRadius}
                    onChange={(e) => onSetFoliageBrushRadius(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between text-stone-300">
                    <span>{t('散布密度')}</span>
                    <span className="font-mono text-amber-300">{foliageBrushDensity} / 10</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={10}
                    step={0.5}
                    value={foliageBrushDensity}
                    onChange={(e) => onSetFoliageBrushDensity(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                {foliageSelectedSpecies.length > 1 && (
                  <label className="flex cursor-pointer items-center gap-2 rounded border border-stone-800 bg-stone-950/60 px-2 py-1.5 text-[10px] text-stone-300">
                    <input
                      type="checkbox"
                      checked={foliageAntiClump}
                      onChange={(e) => onSetFoliageAntiClump(e.target.checked)}
                      className="accent-emerald-400"
                    />
                    {t('混播防扎堆（同种保持更大间距）')}
                  </label>
                )}
                {foliageSelectedSpecies.length > 0 && (
                  <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/60 p-2">
                    <div className="text-[10px] font-semibold text-stone-300">
                      {t('各树种参数（比例 / 株距 / 缩放）')}
                    </div>
                    {(() => {
                      const totalWeight =
                        foliageSelectedSpecies.reduce(
                          (sum, id) => sum + Math.max(0.01, foliageSpeciesRules[id]?.weight ?? 1),
                          0
                        ) || 1;
                      return foliageSelectedSpecies.map((spId) => {
                        const rule = foliageSpeciesRules[spId];
                        const weight = rule?.weight ?? 1;
                        const pct = Math.round((Math.max(0.01, weight) / totalWeight) * 100);
                        const defaultSpacing = getDefaultSpeciesSpacing(spId, foliageCustomGltfUrls);
                        const label = getFoliageSpeciesDisplayName(spId, foliageCustomGltfUrls[spId]);
                        const hasRule = Boolean(rule && Object.keys(rule).length > 0);
                        return (
                          <div
                            key={`rule-${spId}`}
                            className="space-y-1 rounded border border-stone-800/80 bg-stone-900/70 p-1.5 text-[10px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-medium text-emerald-200">
                                {t(label)}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-stone-400">{pct}%</span>
                                {hasRule && (
                                  <button
                                    type="button"
                                    onClick={() => onResetFoliageSpeciesRule(spId)}
                                    className="text-stone-500 hover:text-amber-300"
                                  >
                                    {t('重置')}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="grid grid-cols-4 gap-1">
                              <label className="space-y-0.5 text-stone-500">
                                <span>{t('权重')}</span>
                                <input
                                  type="number"
                                  min={0.1}
                                  max={100}
                                  step={0.5}
                                  value={rule?.weight ?? ''}
                                  placeholder="1"
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onSetFoliageSpeciesRule(spId, {
                                      weight: v === '' ? undefined : Math.max(0.1, Number(v) || 1),
                                    });
                                  }}
                                  className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                />
                              </label>
                              <label className="space-y-0.5 text-stone-500">
                                <span>{t('株距m')}</span>
                                <input
                                  type="number"
                                  min={0.3}
                                  max={20}
                                  step={0.2}
                                  value={rule?.spacing ?? ''}
                                  placeholder={String(defaultSpacing)}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onSetFoliageSpeciesRule(spId, {
                                      spacing: v === '' ? undefined : Math.max(0.3, Math.min(20, Number(v) || defaultSpacing)),
                                    });
                                  }}
                                  className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                />
                              </label>
                              <label className="space-y-0.5 text-stone-500">
                                <span>{t('最小×')}</span>
                                <input
                                  type="number"
                                  min={0.3}
                                  max={3.0}
                                  step={0.05}
                                  value={rule?.scaleMin ?? ''}
                                  placeholder={String(foliageScaleMin)}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onSetFoliageSpeciesRule(spId, {
                                      scaleMin: v === '' ? undefined : Math.max(0.3, Math.min(3.0, Number(v) || foliageScaleMin)),
                                    });
                                  }}
                                  className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                />
                              </label>
                              <label className="space-y-0.5 text-stone-500">
                                <span>{t('最大×')}</span>
                                <input
                                  type="number"
                                  min={0.3}
                                  max={3.0}
                                  step={0.05}
                                  value={rule?.scaleMax ?? ''}
                                  placeholder={String(foliageScaleMax)}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onSetFoliageSpeciesRule(spId, {
                                      scaleMax: v === '' ? undefined : Math.max(0.3, Math.min(3.0, Number(v) || foliageScaleMax)),
                                    });
                                  }}
                                  className="w-full rounded border border-stone-700 bg-stone-950 px-1 py-0.5 font-mono text-stone-100"
                                />
                              </label>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-stone-400">
                      <span>{t('最小缩放')}</span>
                      <span className="font-mono text-stone-200">{foliageScaleMin.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={2.2}
                      step={0.05}
                      value={foliageScaleMin}
                      onChange={(e) =>
                        onSetFoliageScaleRange(Number(e.target.value), Math.max(Number(e.target.value), foliageScaleMax))
                      }
                      className="w-full accent-sky-400"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-stone-400">
                      <span>{t('最大缩放')}</span>
                      <span className="font-mono text-stone-200">{foliageScaleMax.toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={2.5}
                      step={0.05}
                      value={foliageScaleMax}
                      onChange={(e) =>
                        onSetFoliageScaleRange(Math.min(foliageScaleMin, Number(e.target.value)), Number(e.target.value))
                      }
                      className="w-full accent-sky-400"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-stone-800 bg-stone-950/60 px-2.5 py-1.5 text-[10px] leading-relaxed text-stone-400">
                {t('植被使用 GPU InstancedMesh 批量绘制，自动随风摆动且不产生寻路碰撞阻挡；冬季积雪天气时自动隐藏。')}
              </div>

              <button
                type="button"
                disabled={foliageCount === 0}
                onClick={onClearFoliage}
                className="w-full rounded-lg border border-rose-800/60 bg-rose-950/35 py-1.5 text-[11px] text-rose-300 hover:bg-rose-900/50 disabled:opacity-40"
              >
                {t('清空全部植被')}
              </button>
            </ComponentSection>
          </>
        )}

        {/* Sub-tab 3: NavMesh & Colliders */}
        {subTab === 'navmesh' && (
          <>
            <ComponentSection
              title={t('可行走区与碰撞体 (Navigation)')}
              icon={<Footprints className="h-3.5 w-3.5 text-emerald-400" />}
              accent="emerald"
              rightSlot={
                <span className="font-mono text-[10px] text-stone-400">
                  {t('手绘')} {walkableCellsCount} {t('格')}
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSetShowWalkableOverlay(!showWalkableOverlay)}
                  className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 font-medium ${
                    showWalkableOverlay
                      ? 'border-emerald-400 bg-emerald-500/20 font-semibold text-emerald-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                  }`}
                >
                  <Footprints className="h-3.5 w-3.5" />
                  {showWalkableOverlay ? t('隐藏可行走区') : t('显示可行走区')}
                </button>
                <button
                  type="button"
                  onClick={() => onSetShowColliders(!showColliders)}
                  className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 font-medium ${
                    showColliders
                      ? 'border-orange-400 bg-orange-500/20 font-semibold text-orange-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-orange-500/50'
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {showColliders ? t('隐藏碰撞盒') : t('显示碰撞盒')}
                </button>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-stone-300">
                <input
                  type="checkbox"
                  checked={walkableAutoObstacles}
                  onChange={(e) => onSetWalkableAutoObstacles(e.target.checked)}
                  className="accent-emerald-400"
                />
                {t('移动墙体/摆件时自动重算碰撞与寻路')}
              </label>

              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-stone-400">{t('手绘可行走区画笔')}</div>
                <div className="grid grid-cols-4 gap-1 text-[11px]">
                  {(
                    [
                      ['off', t('关'), 'bg-stone-700 text-stone-100'],
                      ['walkable', t('涂可走'), 'bg-cyan-500 text-stone-950'],
                      ['blocked', t('涂阻挡'), 'bg-rose-500 text-white'],
                      ['erase', t('擦除'), 'bg-amber-400 text-stone-950'],
                    ] as const
                  ).map(([m, lbl, activeCls]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onSetWalkablePaintTool(m)}
                      className={`rounded-lg border py-1.5 font-medium ${
                        walkablePaintTool === m
                          ? `border-transparent font-bold ${activeCls}`
                          : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-stone-300">
                  <span>{t('笔刷半径')}</span>
                  <span className="font-mono text-emerald-300">
                    {walkableBrushRadius.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={6}
                  step={0.5}
                  value={walkableBrushRadius}
                  onChange={(e) => onSetWalkableBrushRadius(Number(e.target.value))}
                  className="w-full accent-emerald-400"
                />
                <div className="mt-1 flex gap-1">
                  {[1.0, 2.0, 3.5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onSetWalkableBrushRadius(r)}
                      className={`flex-1 rounded border py-0.5 text-[10px] ${
                        Math.abs(walkableBrushRadius - r) < 0.25
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-stone-800 bg-stone-900 text-stone-400'
                      }`}
                    >
                      {r}m
                    </button>
                  ))}
                </div>
              </div>

              {lastNavStats && (
                <div className="grid grid-cols-3 gap-1 rounded-lg border border-stone-800 bg-stone-900/90 p-2 text-center text-[10px]">
                  <div>
                    <div className="font-mono text-sm font-bold text-orange-300">
                      {lastNavStats.obstacles}
                    </div>
                    <div className="text-stone-500">{t('障碍碰撞')}</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-bold text-emerald-300">
                      {lastNavStats.openings}
                    </div>
                    <div className="text-stone-500">{t('已打通原位')}</div>
                  </div>
                  <div>
                    <div className="font-mono text-sm font-bold text-cyan-300">
                      {lastNavStats.manualCells}
                    </div>
                    <div className="text-stone-500">{t('手绘格数')}</div>
                  </div>
                </div>
              )}

              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={onRefreshWalkableAndColliders}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-700/60 bg-emerald-950/50 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {t('重新烘焙碰撞/寻路')}
                </button>
                <button
                  type="button"
                  disabled={walkableCellsCount === 0}
                  onClick={onClearWalkableEdits}
                  className="flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-[11px] text-stone-300 hover:border-rose-500 disabled:opacity-40"
                >
                  <Eraser className="h-3 w-3" /> {t('清空')}
                </button>
              </div>
            </ComponentSection>

            <ComponentSection
              title={t('战棋棋盘编辑入口')}
              icon={<Grid3X3 className="h-3.5 w-3.5 text-sky-400" />}
              accent="sky"
            >
              <p className="text-[11px] leading-relaxed text-stone-400">
                {t('配置战斗棋盘格子、障碍格与敌我出生点请前往独立的「战场编辑」模块。')}
              </p>
              <button
                type="button"
                onClick={onOpenBattlefieldEditor}
                className="w-full rounded-lg border border-sky-500/50 bg-sky-500/15 py-1.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25"
              >
                {t('打开「战场编辑」配置棋盘 →')}
              </button>
            </ComponentSection>
          </>
        )}

        {/* Sub-tab 4: Entity Placement Brush & Live Atmosphere */}
        {subTab === 'brush' && (
          <>
            <ComponentSection
              title={t('交互实体快捷画笔')}
              icon={<Sparkles className="h-3.5 w-3.5 text-amber-400" />}
              accent="amber"
              rightSlot={
                <label className="flex cursor-pointer items-center gap-1 text-[10px] text-stone-400">
                  <input
                    type="checkbox"
                    checked={continuousPlace}
                    onChange={(e) => onSetContinuousPlace(e.target.checked)}
                    className="accent-amber-400"
                  />
                  {t('连续放置')}
                </label>
              }
            >
              {/* Placement rotation angle */}
              <div className="flex items-center justify-between gap-2 rounded-lg border border-stone-800 bg-stone-900/80 px-2 py-1.5 text-[11px]">
                <span className="text-stone-400">{t('摆放朝向')}</span>
                <div className="flex items-center gap-1">
                  <span className="font-mono font-semibold text-amber-300">{placementYawDeg}°</span>
                  <button
                    type="button"
                    onClick={() => onSetPlacementYawDeg((placementYawDeg + 45) % 360)}
                    className="flex items-center gap-0.5 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-200 hover:border-amber-500"
                  >
                    <RotateCw className="h-2.5 w-2.5" /> +45°
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetPlacementYawDeg(Math.floor(Math.random() * 8) * 45)}
                    className="rounded border border-stone-700 bg-stone-950 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-500"
                    title={t('随机旋转朝向（适合自然摆放树木岩石）')}
                  >
                    {t('随机')}
                  </button>
                </div>
              </div>

              {/* NPC */}
              <div className="flex items-center gap-1 text-[11px]">
                <select
                  value={brushCharId}
                  onChange={(e) => onSetBrushCharId(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
                >
                  {mod.characters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={brushNpcKind}
                  onChange={(e) =>
                    onSetBrushNpcKind(e.target.value as 'npc' | 'bed' | 'object')
                  }
                  className="rounded border border-stone-800 bg-stone-900 px-1 py-1 text-stone-300"
                >
                  <option value="npc">NPC</option>
                  <option value="bed">{t('床榻')}</option>
                  <option value="object">{t('碑石')}</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onSetPlacementTool(
                      placementTool?.kind === 'npc'
                        ? null
                        : {
                            kind: 'npc',
                            characterId: brushCharId,
                            entityKind: brushNpcKind,
                          }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'npc'
                      ? 'border-sky-400 bg-sky-500 font-bold text-stone-950'
                      : 'border-sky-700/60 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
                  }`}
                >
                  <UserPlus className="h-3 w-3" /> {t('摆NPC')}
                </button>
                <button
                  type="button"
                  title={t('立即在视口中心生成 NPC')}
                  onClick={onStampNpc}
                  className="rounded border border-sky-800 bg-stone-900 p-1 text-sky-300 hover:bg-sky-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              {/* Chest + Spawn */}
              <div className="flex items-center gap-1 text-[11px]">
                <input
                  type="number"
                  value={brushChestSilver}
                  onChange={(e) => onSetBrushChestSilver(Number(e.target.value) || 0)}
                  title={t('宝箱默认银两')}
                  className="w-12 rounded border border-stone-800 bg-stone-900 px-1 py-1 text-center text-stone-200"
                />
                <button
                  type="button"
                  onClick={() =>
                    onSetPlacementTool(
                      placementTool?.kind === 'chest'
                        ? null
                        : { kind: 'chest', silver: brushChestSilver }
                    )
                  }
                  className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 font-medium ${
                    placementTool?.kind === 'chest'
                      ? 'border-amber-400 bg-amber-500 font-bold text-stone-950'
                      : 'border-amber-700/60 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60'
                  }`}
                >
                  <Package className="h-3 w-3" /> {t('放宝箱')}
                </button>
                <button
                  type="button"
                  title={t('立即在视口中心放置宝箱')}
                  onClick={onStampChest}
                  className="rounded border border-amber-800 bg-stone-900 p-1 text-amber-300 hover:bg-amber-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSetPlacementTool(placementTool?.kind === 'spawn' ? null : { kind: 'spawn' })
                  }
                  className={`flex items-center justify-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'spawn'
                      ? 'border-emerald-400 bg-emerald-500 font-bold text-stone-950'
                      : 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60'
                  }`}
                >
                  <MapPin className="h-3 w-3" /> {t('出生点')}
                </button>
              </div>

              {/* Portal */}
              <div className="flex items-center gap-1 text-[11px]">
                <select
                  value={brushPortalTargetId}
                  onChange={(e) => onSetBrushPortalTargetId(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
                >
                  {mod.scenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      → {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onSetPlacementTool(
                      placementTool?.kind === 'portal'
                        ? null
                        : { kind: 'portal', targetSceneId: brushPortalTargetId }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'portal'
                      ? 'border-cyan-400 bg-cyan-500 font-bold text-stone-950'
                      : 'border-cyan-700/60 bg-cyan-950/60 text-cyan-200 hover:bg-cyan-900/60'
                  }`}
                >
                  <Compass className="h-3 w-3" /> {t('传送点')}
                </button>
                <button
                  type="button"
                  title={t('立即在视口中心放置传送点')}
                  onClick={onStampPortal}
                  className="rounded border border-cyan-800 bg-stone-900 p-1 text-cyan-300 hover:bg-cyan-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              {/* Trigger */}
              <div className="flex items-center gap-1 text-[11px]">
                <select
                  value={brushTriggerEventId}
                  onChange={(e) => onSetBrushTriggerEventId(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
                >
                  <option value="">{t('（自动新建事件）')}</option>
                  {mod.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    onSetPlacementTool(
                      placementTool?.kind === 'trigger'
                        ? null
                        : { kind: 'trigger', eventId: brushTriggerEventId }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'trigger'
                      ? 'border-purple-400 bg-purple-500 font-bold text-stone-950'
                      : 'border-purple-700/60 bg-purple-950/60 text-purple-200 hover:bg-purple-900/60'
                  }`}
                >
                  <Zap className="h-3 w-3" /> {t('触发器')}
                </button>
                <button
                  type="button"
                  title={t('立即在视口中心放置触发器')}
                  onClick={onStampTrigger}
                  className="rounded border border-purple-800 bg-stone-900 p-1 text-purple-300 hover:bg-purple-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              {placementTool && (
                <button
                  type="button"
                  onClick={onPlaceAtCenter}
                  className="w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  {t('把当前画笔放到视口中心')}
                </button>
              )}
            </ComponentSection>

            {atmospherePanel}
          </>
        )}
      </div>
    </div>
  );
};
