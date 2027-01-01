import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  BoxSelect,
  Camera,
  Compass,
  Copy,
  Crosshair,
  Eraser,
  Eye,
  Footprints,
  Globe,
  Grid3X3,
  Hand,
  Layers,
  Magnet,
  Maximize2,
  Mountain,
  Move,
  Package,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
  Sprout,
  Trash2,
  User,
  Zap,
} from 'lucide-react';
import type { FoliageBrushMode } from '../../../core/editor/foliageBrush';
import {
  TERRAIN_LAYERS,
  type ResolvedTerrainLayer,
  type TerrainBrushMode,
} from '../../../core/editor/terrainBrush';
import type { PropKind, SceneDef } from '../../../core/schema/modSchema';
import type {
  EditorCameraState,
  EditorCameraViewPreset,
  EditorGizmoMode,
  EditorGizmoSpace,
  EditorMarqueeRect,
  EditorShadingMode,
  ScreenLabelItem,
  SelectedEditorTarget,
} from '../../../engine/core/types';
import type { EditorPlacementTool } from '../../../store/editorStore';
import { useEscapeKey } from '../../common/useEscapeKey';
import {
  parseDraggedAsset,
  type DraggedEditorAssetPayload,
} from './EditorFieldWidgets';
import { SceneOrientationGizmo } from './SceneOrientationGizmo';
import { t as tr } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface SceneViewportPanelProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  scene: SceneDef;
  sceneLoading: boolean;
  gizmoMode: EditorGizmoMode;
  gizmoSpace: EditorGizmoSpace;
  gridSnap: boolean;
  gridSnapStep: number;
  showGrid: boolean;
  showLabels: boolean;
  showWalkableOverlay: boolean;
  showColliders: boolean;
  allowSceneNodes: boolean;
  shadingMode: EditorShadingMode;
  selectedTargets: SelectedEditorTarget[];
  isTargetSelected: (t: SelectedEditorTarget) => boolean;
  marqueeRect: EditorMarqueeRect | null;
  screenLabels: ScreenLabelItem[];
  cameraState: EditorCameraState | null;
  viewportContextMenu: {
    clientX: number;
    clientY: number;
    worldPos: { x: number; y: number; z: number } | null;
  } | null;

  placementTool: EditorPlacementTool | null;
  continuousPlace: boolean;
  placementYawDeg: number;
  placementLabel: string | null;

  walkablePaintTool: 'off' | 'walkable' | 'blocked' | 'erase';
  walkableBrushRadius: number;
  walkableCellsCount: number;

  terrainBrushMode: TerrainBrushMode;
  terrainBrushRadius: number;
  terrainBrushStrength: number;
  terrainBrushLayer: string;
  terrainLayers?: ResolvedTerrainLayer[];
  terrainHeightCount: number;
  terrainSplatCount: number;

  foliageBrushMode: FoliageBrushMode;
  foliageBrushRadius: number;
  foliageBrushDensity: number;
  foliageCount: number;

  onSetGizmoMode: (mode: EditorGizmoMode) => void;
  onSetGizmoSpace: (space: EditorGizmoSpace) => void;
  onToggleGridSnap: () => void;
  onSetGridSnapStep: (step: number) => void;
  onToggleShowGrid: () => void;
  onToggleShowLabels: () => void;
  onToggleShowWalkable: () => void;
  onToggleShowColliders: () => void;
  onToggleAllowSceneNodes: () => void;
  onSetShadingMode: (mode: EditorShadingMode) => void;

  onSnapToGround: () => void;
  onFocusSelection: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onOpenTerrainPanel: () => void;

  onSelectViewPreset: (preset: EditorCameraViewPreset) => void;
  onSetCameraFov: (fov: number) => void;
  onSetCameraFlySpeed: (speed: number) => void;
  onSelectLabel: (e: React.MouseEvent, target: SelectedEditorTarget) => void;

  onRotatePlacement45: () => void;
  onPlaceAtCenter: () => void;
  onCancelPlacement: () => void;

  onSetWalkableBrushRadius: (r: number) => void;
  onClearWalkableEdits: () => void;
  onExitWalkablePaint: () => void;

  onSetTerrainBrushRadius: (r: number) => void;
  onSetTerrainBrushStrength: (s: number) => void;
  onSelectTerrainLayer: (layer: string) => void;
  onSetTerrainBrushMode: (mode: TerrainBrushMode) => void;

  onSetFoliageBrushMode: (mode: FoliageBrushMode) => void;
  onSetFoliageBrushRadius: (r: number) => void;
  onSetFoliageBrushDensity: (d: number) => void;
  onClearFoliage: () => void;

  onDragOverViewport: (clientX: number, clientY: number) => { x: number; y: number; z: number } | null;
  onDragLeaveViewport: () => void;
  onDropAssetOnViewport: (payload: DraggedEditorAssetPayload, clientX: number, clientY: number) => void;

  onCloseContextMenu: () => void;
  onCreateAtWorldPos: (
    kind: 'npc' | 'chest' | 'portal' | 'trigger' | 'prop',
    pos: { x: number; y: number; z: number },
    propKind?: PropKind
  ) => void;
}

export const SceneViewportPanel: React.FC<SceneViewportPanelProps> = ({
  containerRef,
  scene,
  sceneLoading,
  gizmoMode,
  gizmoSpace,
  gridSnap,
  gridSnapStep,
  showGrid,
  showLabels,
  showWalkableOverlay,
  showColliders,
  allowSceneNodes,
  shadingMode,
  selectedTargets,
  isTargetSelected,
  marqueeRect,
  screenLabels,
  cameraState,
  viewportContextMenu,
  placementTool,
  continuousPlace,
  placementYawDeg,
  placementLabel,
  walkablePaintTool,
  walkableBrushRadius,
  walkableCellsCount,
  terrainBrushMode,
  terrainBrushRadius,
  terrainBrushStrength,
  terrainBrushLayer,
  terrainLayers,
  terrainHeightCount,
  terrainSplatCount,
  foliageBrushMode,
  foliageBrushRadius,
  foliageBrushDensity,
  foliageCount,
  onSetGizmoMode,
  onSetGizmoSpace,
  onToggleGridSnap,
  onSetGridSnapStep,
  onToggleShowGrid,
  onToggleShowLabels,
  onToggleShowWalkable,
  onToggleShowColliders,
  onToggleAllowSceneNodes,
  onSetShadingMode,
  onSnapToGround,
  onFocusSelection,
  onDuplicateSelected,
  onDeleteSelected,
  onOpenTerrainPanel,
  onSelectViewPreset,
  onSetCameraFov,
  onSetCameraFlySpeed,
  onSelectLabel,
  onRotatePlacement45,
  onPlaceAtCenter,
  onCancelPlacement,
  onSetWalkableBrushRadius,
  onClearWalkableEdits,
  onExitWalkablePaint,
  onSetTerrainBrushRadius,
  onSetTerrainBrushStrength,
  onSelectTerrainLayer,
  onSetTerrainBrushMode,
  onSetFoliageBrushMode,
  onSetFoliageBrushRadius,
  onSetFoliageBrushDensity,
  onClearFoliage,
  onDragOverViewport,
  onDragLeaveViewport,
  onDropAssetOnViewport,
  onCloseContextMenu,
  onCreateAtWorldPos,
}) => {
  useLocale();
  const [openMenu, setOpenMenu] = useState<'none' | 'overlays' | 'camera' | 'snap'>('none');
  const [dropPreviewPos, setDropPreviewPos] = useState<{
    x: number;
    y: number;
    z: number;
  } | null>(null);

  useEffect(() => {
    if (openMenu === 'none' && !viewportContextMenu) return;
    const onDown = () => {
      setOpenMenu('none');
      onCloseContextMenu();
    };
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('pointerdown', onDown);
    };
  }, [openMenu, viewportContextMenu, onCloseContextMenu]);

  useEscapeKey(() => {
    setOpenMenu('none');
    onCloseContextMenu();
  }, openMenu !== 'none' || Boolean(viewportContextMenu));

  return (
    <div
      data-testid="scene-viewport-panel"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        const pt = onDragOverViewport(e.clientX, e.clientY);
        setDropPreviewPos(pt);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setDropPreviewPos(null);
        onDragLeaveViewport();
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDropPreviewPos(null);
        onDragLeaveViewport();
        const payload = parseDraggedAsset(e.dataTransfer);
        if (payload) {
          onDropAssetOnViewport(payload, e.clientX, e.clientY);
        }
      }}
      className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-stone-950"
    >
      {/* Sleek Unity Scene View Top Control Strip */}
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-stone-800 bg-stone-900/95 px-2 py-1 text-[11px] select-none">
        {/* Left: Q/W/E/R Transform Tools + Space + Snap */}
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex items-center rounded-md border border-stone-700/80 bg-stone-950 p-0.5">
            {(
              [
                ['hand', Hand, tr('漫游平移 (Q)')],
                ['translate', Move, tr('移动工具 (W)')],
                ['rotate', RotateCw, tr('旋转工具 (E)')],
                ['scale', Maximize2, tr('缩放工具 (R)')],
              ] as const
            ).map(([mode, Icon, title]) => (
              <button
                key={mode}
                type="button"
                data-testid={`gizmo-tool-${mode}`}
                onClick={() => onSetGizmoMode(mode)}
                title={title}
                className={`flex items-center gap-1 rounded px-2 py-0.5 transition ${
                  gizmoMode === mode
                    ? 'bg-amber-500 font-bold text-stone-950'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">
                  {mode === 'hand'
                    ? tr('漫游')
                    : mode === 'translate'
                      ? tr('移动')
                      : mode === 'rotate'
                        ? tr('旋转')
                        : tr('缩放')}
                </span>
              </button>
            ))}
          </div>

          {/* Global / Local Coordinate Space (X) */}
          <button
            type="button"
            data-testid="gizmo-space-toggle"
            onClick={() => onSetGizmoSpace(gizmoSpace === 'world' ? 'local' : 'world')}
            title={tr('切换坐标系：世界坐标 Global / 局部坐标 Local（快捷键 X）')}
            className="flex items-center gap-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-[11px] text-stone-200 hover:border-amber-500"
          >
            <Globe className="h-3 w-3 text-sky-400" />
            <span>{gizmoSpace === 'world' ? 'Global' : 'Local'}</span>
          </button>

          {/* Grid Snap + Step Dropdown */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={onToggleGridSnap}
              title={tr('网格吸附（快捷键 V）· 平移 {gridSnapStep}m / 旋转 15°', { gridSnapStep })}
              className={`flex items-center gap-1 rounded-l-md border px-2 py-1 transition ${
                gridSnap
                  ? 'border-emerald-400 bg-emerald-500/20 font-semibold text-emerald-200'
                  : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-500'
              }`}
            >
              <Magnet className="h-3 w-3" />
              <span>{gridSnapStep}m</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenu((m) => (m === 'snap' ? 'none' : 'snap'));
              }}
              title={tr('设置吸附步长')}
              className="rounded-r-md border border-l-0 border-stone-700 bg-stone-950 px-1 py-1 text-stone-400 hover:text-stone-100"
            >
              ▾
            </button>
            {openMenu === 'snap' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full left-0 z-50 mt-1 w-32 rounded-lg border border-stone-700 bg-stone-900 p-1 shadow-2xl"
              >
                <div className="px-2 py-0.5 text-[10px] text-stone-500">{tr('平移吸附步长')}</div>
                {[0.25, 0.5, 1.0, 2.0].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => {
                      onSetGridSnapStep(step);
                      setOpenMenu('none');
                    }}
                    className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
                      gridSnapStep === step
                        ? 'bg-amber-500/20 font-semibold text-amber-200'
                        : 'text-stone-300 hover:bg-stone-800'
                    }`}
                  >
                    <span>{step} m</span>
                    {gridSnapStep === step && <span>✓</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selection Actions when something is selected */}
          {selectedTargets.length > 0 && (
            <>
              <span className="mx-0.5 h-4 w-px bg-stone-800" />
              {selectedTargets.length > 1 && (
                <span className="flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                  <BoxSelect className="h-3 w-3" /> {selectedTargets.length}
                </span>
              )}
              <button
                type="button"
                onClick={onSnapToGround}
                title={tr('贴合地面')}
                className="flex items-center gap-1 rounded px-1.5 py-1 text-stone-300 hover:bg-stone-800 hover:text-amber-200"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onFocusSelection}
                title={tr('聚焦选中对象 (F)')}
                className="flex items-center gap-1 rounded px-1.5 py-1 text-stone-300 hover:bg-stone-800 hover:text-amber-200"
              >
                <Crosshair className="h-3.5 w-3.5" />
              </button>
              {selectedTargets.some((t) => t.kind !== 'spawn') && (
                <>
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    title={tr('复制 (Ctrl+D)')}
                    className="flex items-center gap-1 rounded px-1.5 py-1 text-stone-300 hover:bg-stone-800 hover:text-amber-200"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelected}
                    title={tr('删除 / 隐藏 (Del)')}
                    className="flex items-center gap-1 rounded px-1.5 py-1 text-rose-300 hover:bg-rose-950/70"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </>
          )}
        </div>

        {/* Right: Shading, Overlays/Gizmos, Camera Settings, Terrain Shortcut */}
        <div className="flex flex-wrap items-center gap-1">
          {/* Shading Mode */}
          <button
            type="button"
            onClick={() =>
              onSetShadingMode(shadingMode === 'shaded' ? 'wireframe' : 'shaded')
            }
            title={tr('切换着色渲染 / 线框模式 (Shaded / Wireframe)')}
            className={`rounded-md border px-2 py-1 text-[11px] transition ${
              shadingMode === 'wireframe'
                ? 'border-sky-400 bg-sky-500/20 font-semibold text-sky-200'
                : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-500'
            }`}
          >
            {shadingMode === 'wireframe' ? tr('线框') : tr('着色')}
          </button>

          {/* Scene Node Picking Quick Toggle */}
          {scene.sceneGltfUrl && (
            <button
              type="button"
              onClick={onToggleAllowSceneNodes}
              title={tr('允许直接在 3D 视口中拾取与编辑 GLB 实景墙体/桌椅/树木原件')}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 transition ${
                allowSceneNodes
                  ? 'border-sky-500/60 bg-sky-500/20 font-semibold text-sky-200'
                  : 'border-stone-700 bg-stone-950 text-stone-400 hover:text-stone-200'
              }`}
            >
              <Layers className="h-3 w-3" /> {tr('实景拾取')}
            </button>
          )}

          {/* Gizmos & Overlays Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenu((m) => (m === 'overlays' ? 'none' : 'overlays'));
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 transition ${
                openMenu === 'overlays' || showWalkableOverlay || showColliders
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-500'
              }`}
              title={tr('视口辅助显示开关（网格 / 实体标签 / 可行走区 / 碰撞盒）')}
            >
              <Eye className="h-3 w-3" /> Gizmos ▾
            </button>
            {openMenu === 'overlays' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full right-0 z-50 mt-1 w-48 space-y-1 rounded-lg border border-stone-700 bg-stone-900 p-2 text-[11px] shadow-2xl"
              >
                <div className="text-[10px] font-semibold text-stone-500">{tr('视口辅助叠加层')}</div>
                <label className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-stone-800">
                  <span className="flex items-center gap-1.5">
                    <Grid3X3 className="h-3.5 w-3.5 text-stone-400" /> {tr('参考网格 (Grid)')}
                  </span>
                  <input
                    type="checkbox"
                    checked={showGrid}
                    onChange={onToggleShowGrid}
                    className="accent-amber-400"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-stone-800">
                  <span className="flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-sky-400" /> {tr('实体名称浮标')}
                  </span>
                  <input
                    type="checkbox"
                    checked={showLabels}
                    onChange={onToggleShowLabels}
                    className="accent-amber-400"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-stone-800">
                  <span className="flex items-center gap-1.5">
                    <Footprints className="h-3.5 w-3.5 text-emerald-400" /> {tr('可行走区 (NavMesh)')}
                  </span>
                  <input
                    type="checkbox"
                    checked={showWalkableOverlay}
                    onChange={onToggleShowWalkable}
                    className="accent-emerald-400"
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 hover:bg-stone-800">
                  <span className="flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-orange-400" /> {tr('障碍碰撞盒')}
                  </span>
                  <input
                    type="checkbox"
                    checked={showColliders}
                    onChange={onToggleShowColliders}
                    className="accent-orange-400"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Camera Settings Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenu((m) => (m === 'camera' ? 'none' : 'camera'));
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 transition ${
                openMenu === 'camera'
                  ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                  : 'border-stone-700 bg-stone-950 text-stone-300 hover:border-stone-500'
              }`}
              title={tr('场景相机设置（视场角 FOV / 漫游飞行速度 / 视角重置）')}
            >
              <Camera className="h-3 w-3" /> ▾
            </button>
            {openMenu === 'camera' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full right-0 z-50 mt-1 w-56 space-y-2.5 rounded-lg border border-stone-700 bg-stone-900 p-2.5 text-[11px] shadow-2xl"
              >
                <div className="flex items-center justify-between text-[10px] font-semibold text-stone-400">
                  <span className="flex items-center gap-1">
                    <SlidersHorizontal className="h-3 w-3" /> Scene Camera
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectViewPreset('persp');
                      onSetCameraFov(50);
                      onSetCameraFlySpeed(14);
                    }}
                    className="flex items-center gap-0.5 text-amber-300 hover:text-amber-200"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> {tr('重置')}
                  </button>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>{tr('视场角 (FOV)')}</span>
                    <span className="font-mono text-amber-300">
                      {Math.round(cameraState?.fov ?? 50)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={85}
                    step={1}
                    value={Math.round(cameraState?.fov ?? 50)}
                    onChange={(e) => onSetCameraFov(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-stone-300">
                    <span>{tr('漫游飞行速度')}</span>
                    <span className="font-mono text-sky-300">
                      {Math.round(cameraState?.flySpeed ?? 14)} m/s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={60}
                    step={1}
                    value={Math.round(cameraState?.flySpeed ?? 14)}
                    onChange={(e) => onSetCameraFlySpeed(Number(e.target.value))}
                    className="w-full accent-sky-400"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1 pt-0.5 text-[10px]">
                  {(
                    [
                      ['persp', tr('透视')],
                      ['top', tr('顶视')],
                      ['front', tr('前视')],
                      ['right', tr('右视')],
                      ['left', tr('左视')],
                      ['back', tr('后视')],
                    ] as Array<[EditorCameraViewPreset, string]>
                  ).map(([preset, lbl]) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onSelectViewPreset(preset)}
                      className="rounded border border-stone-700 bg-stone-950 py-1 text-stone-300 hover:border-amber-500 hover:text-amber-200"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Open Dedicated Terrain / Level Tools Panel */}
          <button
            type="button"
            onClick={onOpenTerrainPanel}
            title={tr('打开地编工具面板（地形雕琢 / 地表刷 / 寻路碰撞）')}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 transition ${
              terrainBrushMode !== 'off' || walkablePaintTool !== 'off' || foliageBrushMode !== 'off'
                ? 'border-amber-400 bg-amber-500 font-bold text-stone-950'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
            }`}
          >
            <Mountain className="h-3 w-3" /> {tr('地编')}
          </button>
        </div>
      </div>

      {/* 3D WebGL Canvas Area + Overlays */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* Scene Loading Banner */}
        {sceneLoading && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center">
            <div className="rounded-lg border border-amber-500/50 bg-stone-950/90 px-4 py-1 text-xs text-amber-200 shadow-lg backdrop-blur">
              {tr('正在载入 1:1 实景模型 (')}{scene.unitySceneName ?? scene.name})…
            </div>
          </div>
        )}

        {/* Unity 3D Orientation Scene Gizmo (Top-Right) */}
        <div className="pointer-events-none absolute top-3 right-3 z-20">
          <SceneOrientationGizmo
            cameraState={cameraState}
            onSelectView={onSelectViewPreset}
          />
        </div>

        {/* Live Drag-and-Drop Coordinate Pill */}
        {dropPreviewPos && (
          <div className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-amber-400/80 bg-stone-950/90 px-3.5 py-1 text-[11px] font-semibold text-amber-200 shadow-xl backdrop-blur">
            {tr('松开鼠标即可放置到 (')}{dropPreviewPos.x}, {dropPreviewPos.y}, {dropPreviewPos.z})
          </div>
        )}

        {/* Marquee Box Selection Overlay */}
        {marqueeRect && (
          <div
            data-testid="scene-marquee-box"
            className="pointer-events-none absolute z-30 border-2 border-sky-400 bg-sky-400/15 shadow-[0_0_12px_rgba(56,189,248,0.35)]"
            style={{
              left: Math.min(marqueeRect.x1, marqueeRect.x2),
              top: Math.min(marqueeRect.y1, marqueeRect.y2),
              width: Math.abs(marqueeRect.x2 - marqueeRect.x1),
              height: Math.abs(marqueeRect.y2 - marqueeRect.y1),
            }}
          />
        )}

        {/* Clickable Screen-Space Entity Label Badges */}
        {showLabels &&
          screenLabels.map((lbl) => {
            const colonIdx = lbl.id.indexOf(':');
            const kind = colonIdx >= 0 ? lbl.id.slice(0, colonIdx) : '';
            const id = colonIdx >= 0 ? lbl.id.slice(colonIdx + 1) : '';
            const isSel = Boolean(kind && id && isTargetSelected({ kind: kind as never, id }));
            const tone =
              lbl.kind === 'npc'
                ? 'border-sky-500/60 bg-sky-950/85 text-sky-200'
                : lbl.kind === 'chest'
                  ? 'border-amber-500/60 bg-amber-950/85 text-amber-200'
                  : lbl.kind === 'portal'
                    ? 'border-cyan-500/60 bg-cyan-950/85 text-cyan-200'
                    : lbl.kind === 'trigger'
                      ? 'border-purple-500/60 bg-purple-950/85 text-purple-200'
                      : lbl.kind === 'waypoint'
                        ? 'border-sky-400/80 bg-sky-900/90 text-amber-200 font-mono'
                        : lbl.kind === 'prop'
                          ? 'border-stone-500/60 bg-stone-900/85 text-stone-200'
                          : 'border-emerald-500/60 bg-emerald-950/85 text-emerald-200';
            return (
              <button
                key={lbl.id}
                type="button"
                onClick={(e) => {
                  if (kind && id) {
                    onSelectLabel(e, { kind: kind as never, id });
                  }
                }}
                style={{ left: lbl.x, top: lbl.y }}
                className={`absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap shadow backdrop-blur-sm transition ${tone} ${
                  isSel ? 'ring-2 ring-amber-400' : 'opacity-85 hover:opacity-100'
                }`}
              >
                {lbl.title}
              </button>
            );
          })}

        {/* Contextual Bottom HUD: Walkable Paint Mode */}
        {walkablePaintTool !== 'off' && (
          <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-emerald-400/80 bg-stone-950/95 px-4 py-1.5 text-xs text-stone-100 shadow-xl backdrop-blur">
            <span className="flex items-center gap-1.5 font-bold text-emerald-300">
              <Footprints className="h-3.5 w-3.5" />
              {tr('可行走区编辑：')}
              {walkablePaintTool === 'walkable'
                ? tr('涂抹可行走 (青)')
                : walkablePaintTool === 'blocked'
                  ? tr('涂抹阻挡 (红)')
                  : tr('橡皮擦')}
            </span>
            <span className="text-[11px] text-stone-400">
              {tr('左键拖拽涂抹 · 已手绘')} {walkableCellsCount} {tr('格')}
            </span>
            <div className="flex items-center gap-1">
              {[1.0, 2.0, 3.5].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => onSetWalkableBrushRadius(r)}
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    Math.abs(walkableBrushRadius - r) < 0.25
                      ? 'bg-emerald-400 font-bold text-stone-950'
                      : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                  }`}
                >
                  {r}m
                </button>
              ))}
            </div>
            {walkableCellsCount > 0 && (
              <button
                type="button"
                onClick={onClearWalkableEdits}
                className="flex items-center gap-1 rounded-full bg-rose-950/80 px-2 py-0.5 text-[11px] text-rose-200 hover:bg-rose-900"
              >
                <Eraser className="h-3 w-3" /> {tr('清空')}
              </button>
            )}
            <button
              type="button"
              onClick={onExitWalkablePaint}
              className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
            >
              {tr('Esc 退出')}
            </button>
          </div>
        )}

        {/* Contextual Bottom HUD: Terrain Sculpt / Paint Mode */}
        {terrainBrushMode !== 'off' && (
          <div
            data-testid="terrain-brush-hud"
            className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex max-w-[94%] -translate-x-1/2 flex-col items-center gap-1.5 rounded-2xl border border-amber-400/70 bg-stone-950/95 px-4 py-2 text-xs text-stone-100 shadow-2xl backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span className="flex items-center gap-1.5 font-bold text-amber-300">
                <Mountain className="h-3.5 w-3.5" />
                {tr('地形：')}
                {terrainBrushMode === 'raise'
                  ? tr('抬高')
                  : terrainBrushMode === 'lower'
                    ? tr('压低')
                    : terrainBrushMode === 'flatten'
                      ? tr('抹平')
                      : terrainBrushMode === 'smooth'
                        ? tr('平滑')
                        : terrainBrushMode === 'paint'
                          ? tr('地表刷 ({val})', { val: tr((terrainLayers ?? TERRAIN_LAYERS).find((l) => l.id === terrainBrushLayer)?.label ?? terrainBrushLayer) })
                          : terrainBrushMode === 'blend'
                            ? tr('混合过渡')
                            : tr('擦除恢复')}
              </span>
              <span className="text-[11px] text-stone-400">
                {tr('高度')} {terrainHeightCount} {tr('· 地表')} {terrainSplatCount}
              </span>
              <label className="flex items-center gap-1 text-[11px] text-stone-300">
                {tr('半径')} {terrainBrushRadius.toFixed(1)}m
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={0.5}
                  value={terrainBrushRadius}
                  onChange={(e) => onSetTerrainBrushRadius(Number(e.target.value))}
                  className="w-16 accent-amber-400"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-stone-300">
                {tr('强度')} {Math.round(terrainBrushStrength * 100)}%
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={terrainBrushStrength}
                  onChange={(e) => onSetTerrainBrushStrength(Number(e.target.value))}
                  className="w-16 accent-emerald-400"
                />
              </label>
              <button
                type="button"
                onClick={() => onSetTerrainBrushMode('off')}
                className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
              >
                {tr('Esc 退出')}
              </button>
            </div>
            {(terrainBrushMode === 'paint' || terrainBrushMode === 'blend') && (
              <div className="flex flex-wrap items-center justify-center gap-1 border-t border-stone-800 pt-1">
                {(terrainLayers ?? TERRAIN_LAYERS).map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    onClick={() => onSelectTerrainLayer(layer.id)}
                    className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${
                      terrainBrushMode === 'paint' && terrainBrushLayer === layer.id
                        ? 'border-emerald-400 bg-emerald-500/20 font-bold text-emerald-200'
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500'
                    }`}
                  >
                    <span
                      className="inline-block h-2 w-2 rounded-full border border-white/30"
                      style={{ backgroundColor: layer.swatch }}
                    />
                    {tr(layer.label)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Contextual Bottom HUD: Foliage Scatter Brush (#1545) */}
        {foliageBrushMode !== 'off' && (
          <div
            data-testid="foliage-brush-hud"
            className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex max-w-[94%] -translate-x-1/2 flex-wrap items-center justify-center gap-2.5 rounded-full border border-emerald-400/80 bg-stone-950/95 px-4 py-1.5 text-xs text-stone-100 shadow-2xl backdrop-blur"
          >
            <span className="flex items-center gap-1.5 font-bold text-emerald-300">
              <Sprout className="h-3.5 w-3.5" />
              {foliageBrushMode === 'scatter' ? tr('植被散布') : tr('植被擦除')}
            </span>
            <span className="text-[11px] text-stone-400">
              {tr('左键拖拽涂抹 · 已种')} {foliageCount} {tr('株')}
            </span>
            <label className="flex items-center gap-1 text-[11px] text-stone-300">
              {tr('半径')} {foliageBrushRadius.toFixed(1)}m
              <input
                type="range"
                min={1}
                max={16}
                step={0.5}
                value={foliageBrushRadius}
                onChange={(e) => onSetFoliageBrushRadius(Number(e.target.value))}
                className="w-16 accent-emerald-400"
              />
            </label>
            {foliageBrushMode === 'scatter' && (
              <label className="flex items-center gap-1 text-[11px] text-stone-300">
                {tr('密度')} {foliageBrushDensity}
                <input
                  type="range"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={foliageBrushDensity}
                  onChange={(e) => onSetFoliageBrushDensity(Number(e.target.value))}
                  className="w-14 accent-amber-400"
                />
              </label>
            )}
            <button
              type="button"
              onClick={() =>
                onSetFoliageBrushMode(foliageBrushMode === 'scatter' ? 'erase' : 'scatter')
              }
              className="rounded-full bg-stone-800 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-stone-700"
            >
              {foliageBrushMode === 'scatter' ? tr('切橡皮擦') : tr('切散布')}
            </button>
            {foliageCount > 0 && (
              <button
                type="button"
                onClick={onClearFoliage}
                className="flex items-center gap-1 rounded-full bg-rose-950/80 px-2 py-0.5 text-[11px] text-rose-200 hover:bg-rose-900"
              >
                <Eraser className="h-3 w-3" /> {tr('清空')}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSetFoliageBrushMode('off')}
              className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
            >
              {tr('Esc 退出')}
            </button>
          </div>
        )}

        {/* Contextual Bottom HUD: Placement Mode */}
        {placementTool && placementLabel && (
          <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-amber-400 bg-amber-500/95 px-4 py-1.5 text-xs font-bold text-stone-950 shadow-xl">
            <span>
              {tr('摆放【')}{placementLabel}】{continuousPlace ? tr('（连续）') : ''} {tr('· 朝向')} {placementYawDeg}°
            </span>
            <button
              type="button"
              onClick={onRotatePlacement45}
              title={tr('旋转预览朝向（快捷键 Q / E 或 [ / ]）')}
              className="flex items-center gap-1 rounded-full bg-stone-950/20 px-2 py-0.5 text-[11px] hover:bg-stone-950/35"
            >
              <RotateCw className="h-3 w-3" /> +45°
            </button>
            <button
              type="button"
              onClick={onPlaceAtCenter}
              className="rounded-full bg-stone-950/20 px-2 py-0.5 text-[11px] hover:bg-stone-950/35"
            >
              {tr('放视口中心')}
            </button>
            <button
              type="button"
              onClick={onCancelPlacement}
              className="rounded-full bg-stone-950/25 px-2 py-0.5 text-[11px] hover:bg-stone-950/40"
            >
              {tr('Esc 退出')}
            </button>
          </div>
        )}

        {/* Right-Click Unity Context Menu inside 3D Viewport */}
        {viewportContextMenu && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: Math.min(viewportContextMenu.clientX, window.innerWidth - 210),
              top: Math.min(viewportContextMenu.clientY, window.innerHeight - 280),
            }}
            className="fixed z-[110] w-52 rounded-lg border border-stone-700 bg-stone-900/98 py-1 text-[11px] text-stone-200 shadow-2xl backdrop-blur"
          >
            {viewportContextMenu.worldPos && (
              <>
                <div className="border-b border-stone-800 px-2.5 py-1 font-mono text-[10px] text-stone-400">
                  {tr('在此处创建 (')}{viewportContextMenu.worldPos.x}, {viewportContextMenu.worldPos.z})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAtWorldPos('npc', viewportContextMenu.worldPos!);
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
                >
                  <User className="h-3.5 w-3.5 text-sky-400" /> {tr('在此处放置 NPC')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAtWorldPos('chest', viewportContextMenu.worldPos!);
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
                >
                  <Package className="h-3.5 w-3.5 text-amber-400" /> {tr('在此处放置宝箱')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAtWorldPos('portal', viewportContextMenu.worldPos!);
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
                >
                  <Compass className="h-3.5 w-3.5 text-cyan-400" /> {tr('在此处放置传送点')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAtWorldPos('trigger', viewportContextMenu.worldPos!);
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
                >
                  <Zap className="h-3.5 w-3.5 text-purple-400" /> {tr('在此处放置触发器')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCreateAtWorldPos('prop', viewportContextMenu.worldPos!, 'pavilion');
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1 hover:bg-stone-800"
                >
                  <Box className="h-3.5 w-3.5 text-orange-300" /> {tr('在此处放置 3D 凉亭')}
                </button>
                <div className="my-1 border-t border-stone-800" />
              </>
            )}

            {selectedTargets.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onFocusSelection();
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center justify-between px-2.5 py-1 hover:bg-stone-800"
                >
                  <span className="flex items-center gap-1.5">
                    <Crosshair className="h-3 w-3 text-sky-400" /> {tr('聚焦选中项')}
                  </span>
                  <span className="font-mono text-[10px] text-stone-500">F</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSnapToGround();
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-1.5 px-2.5 py-1 hover:bg-stone-800"
                >
                  <ArrowDownToLine className="h-3 w-3 text-emerald-400" /> {tr('贴合地面')}
                </button>
                {selectedTargets.some((t) => t.kind !== 'spawn') && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateSelected();
                        onCloseContextMenu();
                      }}
                      className="flex w-full items-center justify-between px-2.5 py-1 hover:bg-stone-800"
                    >
                      <span className="flex items-center gap-1.5">
                        <Copy className="h-3 w-3" /> {tr('复制')}
                      </span>
                      <span className="font-mono text-[10px] text-stone-500">Ctrl+D</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSelected();
                        onCloseContextMenu();
                      }}
                      className="flex w-full items-center justify-between px-2.5 py-1 text-rose-300 hover:bg-rose-950/60"
                    >
                      <span className="flex items-center gap-1.5">
                        <Trash2 className="h-3 w-3" /> {tr('删除 / 隐藏')}
                      </span>
                      <span className="font-mono text-[10px] text-rose-400/70">Del</span>
                    </button>
                  </>
                )}
                <div className="my-1 border-t border-stone-800" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onSelectViewPreset('persp');
                onCloseContextMenu();
              }}
              className="flex w-full items-center gap-1.5 px-2.5 py-1 hover:bg-stone-800"
            >
              <RotateCcw className="h-3 w-3 text-stone-400" /> {tr('重置默认透视视角')}
            </button>
          </div>
        )}

        {/* Three.js Canvas Mount Container */}
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
};
