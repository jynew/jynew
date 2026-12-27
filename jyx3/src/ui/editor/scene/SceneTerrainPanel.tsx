import React, { useState } from 'react';
import {
  Compass,
  Eraser,
  Footprints,
  Grid3X3,
  Mountain,
  Package,
  Paintbrush,
  Plus,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Sprout,
  UserPlus,
  Zap,
  MapPin,
} from 'lucide-react';
import {
  FOLIAGE_SPECIES,
  countFoliageInstances,
  type FoliageBrushMode,
} from '../../../core/editor/foliageBrush';
import {
  TERRAIN_LAYERS,
  type TerrainBrushMode,
} from '../../../core/editor/terrainBrush';
import type { ModPackage, SceneDef } from '../../../core/schema/modSchema';
import type { EditorPlacementTool } from '../../../store/editorStore';
import { ComponentSection } from './EditorFieldWidgets';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface SceneTerrainPanelProps {
  mod: ModPackage;
  scene: SceneDef;
  hasTerrain: boolean;
  terrainBrushMode: TerrainBrushMode;
  terrainBrushRadius: number;
  terrainBrushStrength: number;
  terrainBrushLayer: SceneDef['terrainEdits'] extends infer _ ? Parameters<typeof TERRAIN_LAYERS.find>[0] extends never ? never : (typeof TERRAIN_LAYERS)[number]['id'] : never;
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
  onSetTerrainBrushLayer: (layer: (typeof TERRAIN_LAYERS)[number]['id']) => void;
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
  onClearFoliage: () => void;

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

type TerrainSubTab = 'sculpt' | 'paint' | 'foliage' | 'navmesh' | 'brush';

export const SceneTerrainPanel: React.FC<SceneTerrainPanelProps> = ({
  mod,
  scene,
  hasTerrain,
  terrainBrushMode,
  terrainBrushRadius,
  terrainBrushStrength,
  terrainBrushLayer,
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
  onClearFoliage,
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

  const terrainHeightCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
  const terrainSplatCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
  const terrainTileRepeat = scene.terrainEdits?.tileRepeat ?? 10;
  const walkableCellsCount = Object.keys(scene.walkableArea?.cells ?? {}).length;
  const walkableAutoObstacles = scene.walkableArea?.autoUpdateFromObstacles ?? true;
  const foliageCount = countFoliageInstances(scene.foliage);

  return (
    <div
      data-testid="terrain-inspector-card"
      className="flex h-full w-full min-h-0 flex-col bg-stone-900/95 text-xs text-stone-200"
    >
      {/* Unity Terrain / Level Design Mode Ribbon */}
      <div className="grid grid-cols-5 gap-1 border-b border-stone-800 bg-stone-950/80 p-1.5 select-none">
        {(
          [
            ['sculpt', t('地形雕琢'), Mountain, terrainBrushMode === 'raise' || terrainBrushMode === 'lower' || terrainBrushMode === 'flatten' || terrainBrushMode === 'smooth'],
            ['paint', t('地表涂刷'), Paintbrush, terrainBrushMode === 'paint' || terrainBrushMode === 'blend' || terrainBrushMode === 'erase'],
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
                    max={16}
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
                <div className="text-[11px] font-medium text-stone-400">{t('选择地表材质层')}</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {TERRAIN_LAYERS.map((layer) => {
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
                        <span
                          className="h-6 w-6 shrink-0 rounded-md border border-white/25 shadow-inner"
                          style={{ backgroundColor: layer.swatch }}
                        />
                        <div className="min-w-0">
                          <div
                            className={`truncate text-[11px] font-semibold ${
                              active ? 'text-emerald-200' : 'text-stone-200'
                            }`}
                          >
                            {t(layer.label)}
                          </div>
                          <div className="truncate text-[9px] text-stone-500">{layer.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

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
                    min={1}
                    max={10}
                    step={1}
                    value={foliageBrushDensity}
                    onChange={(e) => onSetFoliageBrushDensity(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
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
