import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Compass,
  FolderKanban,
  Layers,
  LayoutGrid,
  ListTree,
  Mountain,
  Terminal,
} from 'lucide-react';
import {
  isLocalModAssetPath,
  useRuntimeAssetVersion,
} from '../../assets/assetResolver';
import { loadBuiltinAssetCatalog } from '../../assets/builtinCatalog';
import { registerEditorViewportCapturer } from '../../store/aiAssistantStore';
import { countConsoleLevels } from '../../core/editor/editorConsole';
import type { ScenePrefabTemplate } from '../../core/editor/sceneAssetCatalog';
import type {
  SceneGlbHierarchyNode,
  SceneHierarchyNode,
} from '../../core/editor/sceneHierarchy';
import {
  SCENE_DEFAULT_DOCK_LAYOUT,
  SCENE_LAYOUT_PRESETS,
  SCENE_PANEL_IDS,
  type SceneLayoutPresetId,
  type ScenePanelId,
} from '../../core/editor/sceneLayouts';
import { sortScriptKeys } from '../../core/editor/scriptWorkspace';
import { countFoliageInstances } from '../../core/editor/foliageBrush';
import {
  getEffectiveTerrainLayers,
  type TerrainBrushMode,
} from '../../core/editor/terrainBrush';
import type {
  ModAssetCategory,
  PropKind,
  SceneAtmosphere,
  SceneLightType,
  SceneTheme,
  TerrainBounds,
} from '../../core/schema/modSchema';
import { inspectGlbLightsFromUrl } from '../../engine/core/glbLights';
import { deviceQuality } from '../../engine/core/graphicsQuality';
import {
  SceneRenderer,
  type GraphicsQuality,
  type EditorCameraState,
  type EditorCameraViewPreset,
  type EditorMarqueeRect,
  type EditorPlacementGhostSpec,
  type EditorShadingMode,
  type ScreenLabelItem,
  type SelectedEditorTarget,
} from '../../engine/SceneRenderer';
import { parseWaypointEntityId } from '../../engine/core/types';
import { setActiveModAssetContext } from '../../platform/localWorkspace';
import { useDockLayoutStore } from '../../store/dockLayoutStore';
import { subscribeEditorCommands } from '../../store/editorCommandBus';
import {
  attachEditorConsoleBridge,
  editorLog,
  useEditorConsoleStore,
} from '../../store/editorConsoleStore';
import {
  editorTargetKey,
  useEditorStore,
  type EditorPlacementTool,
} from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import { useEscapeKey } from '../common/useEscapeKey';
import { sameLabels } from '../game/ScreenLabelsLayer';
import { AssetDetailModal } from './AssetDetailModal';
import { DockWorkspace } from './DockWorkspace';
import { EditorConsolePanel } from './scene/EditorConsolePanel';
import {
  degToRad,
  type DraggedEditorAssetPayload,
} from './scene/EditorFieldWidgets';
import {
  SceneAssetsPanel,
  type AssetsFolderKey,
} from './scene/SceneAssetsPanel';
import { SceneHierarchyPanel } from './scene/SceneHierarchyPanel';
import { SceneInspectorPanel } from './scene/SceneInspectorPanel';
import { SceneTerrainPanel } from './scene/SceneTerrainPanel';
import { SceneAtmospherePanel } from './scene/SceneAtmospherePanel';
import { SceneViewportPanel } from './scene/SceneViewportPanel';
import { t as tr } from '../../core/i18n';
import { useLocale } from '../common/useI18n';

function getToolPreviewColor(tool: EditorPlacementTool | null): number {
  if (!tool) return 0xf59e0b;
  if (tool.kind === 'npc') return 0x38bdf8;
  if (tool.kind === 'chest') return 0xf59e0b;
  if (tool.kind === 'portal') return 0x22d3ee;
  if (tool.kind === 'trigger') return 0xa855f7;
  if (tool.kind === 'waypoint') return 0x38bdf8;
  if (tool.kind === 'spawn') return 0x10b981;
  return 0xfbbf24;
}

function describePlacementTool(tool: EditorPlacementTool): string {
  if (tool.kind === 'prop') {
    if (tool.name) return tr('3D 素材：{name}', { name: tool.name });
    return tr('3D 素材：{propKind}', { propKind: tool.propKind });
  }
  if (tool.kind === 'npc') return tr('NPC 实体');
  if (tool.kind === 'waypoint') return tr('NPC 行为路点（点击放置，Q/E 预设朝向）');
  if (tool.kind === 'chest') return tr('宝箱');
  if (tool.kind === 'portal') return tr('场景传送点');
  if (tool.kind === 'trigger') return tr('区域触发器');
  return tr('玩家出生点');
}

let lastBootLogAt = 0;

export interface SceneEditorPanelProps {
  onInitialSceneLoading?: (sceneName: string) => void;
  onInitialSceneReady?: () => void;
}

export const SceneEditorPanel: React.FC<SceneEditorPanelProps> = ({
  onInitialSceneLoading,
  onInitialSceneReady,
}) => {
  useLocale();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const loadStartMsRef = useRef<number>(0);
  const initialReadyNotifiedRef = useRef(false);
  const bootHooksRef = useRef({ onInitialSceneLoading, onInitialSceneReady });
  bootHooksRef.current = { onInitialSceneLoading, onInitialSceneReady };

  const notifyInitialReady = useCallback(() => {
    if (initialReadyNotifiedRef.current) return;
    initialReadyNotifiedRef.current = true;
    requestAnimationFrame(() => {
      bootHooksRef.current.onInitialSceneReady?.();
    });
  }, []);

  const [sceneLoading, setSceneLoading] = useState(false);
  const [gridSnap, setGridSnap] = useState(false);
  const [gridSnapStep, setGridSnapStep] = useState(0.5);
  const [showGrid, setShowGrid] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [allowSceneNodes, setAllowSceneNodes] = useState(true);
  const [shadingMode, setShadingMode] = useState<EditorShadingMode>('shaded');
  const [sceneTypeFilter, setSceneTypeFilter] = useState<'all' | 'explore' | 'battle'>('all');
  const [assetsFolder, setAssetsFolder] = useState<AssetsFolderKey>('scene_prefabs');
  const [screenLabels, setScreenLabels] = useState<ScreenLabelItem[]>([]);
  const [cameraState, setCameraState] = useState<EditorCameraState | null>(null);
  const [scenePrefabs, setScenePrefabs] = useState<ScenePrefabTemplate[]>([]);
  const [builtinPrefabs, setBuiltinPrefabs] = useState<ScenePrefabTemplate[]>([]);
  const [glbTree, setGlbTree] = useState<SceneGlbHierarchyNode[]>([]);
  const [hasWater, setHasWater] = useState(false);
  const [previewPrefab, setPreviewPrefab] = useState<ScenePrefabTemplate | null>(null);
  const [placementYawDeg, setPlacementYawDeg] = useState(0);
  const [marqueeRect, setMarqueeRect] = useState<EditorMarqueeRect | null>(null);
  const [renamingTargetKey, setRenamingTargetKey] = useState<string | null>(null);
  const [inspectorLocked, setInspectorLocked] = useState(false);
  const [lockedTarget, setLockedTarget] = useState<SelectedEditorTarget | null>(null);
  const [lockedTargets, setLockedTargets] = useState<SelectedEditorTarget[]>([]);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [lastNavStats, setLastNavStats] = useState<{
    obstacles: number;
    openings: number;
    manualCells: number;
  } | null>(null);
  const [viewportContextMenu, setViewportContextMenu] = useState<{
    clientX: number;
    clientY: number;
    worldPos: { x: number; y: number; z: number } | null;
  } | null>(null);
  const [terrainInfo, setTerrainInfo] = useState<{
    hasTerrain: boolean;
    bounds: TerrainBounds | null;
  }>({ hasTerrain: true, bounds: null });

  const [brushCharId, setBrushCharId] = useState('');
  const [brushNpcKind, setBrushNpcKind] = useState<'npc' | 'bed' | 'object'>('npc');
  const [brushChestSilver, setBrushChestSilver] = useState(100);
  const [brushPortalTargetId, setBrushPortalTargetId] = useState('');
  const [brushTriggerEventId, setBrushTriggerEventId] = useState('');

  const [atmosphereDefaults, setAtmosphereDefaults] = useState<Required<SceneAtmosphere>>();
  const [previewQuality, setPreviewQuality] = useState<GraphicsQuality>(() => deviceQuality());
  const assetVersion = useRuntimeAssetVersion();
  const lastNodeOverridesRef = useRef<unknown>(undefined);

  const {
    mod,
    activeProject,
    selectedSceneId,
    selectedTarget,
    selectedTargets,
    gizmoMode,
    gizmoSpace,
    walkablePaintTool,
    walkableBrushRadius,
    showWalkableOverlay,
    showColliders,
    terrainBrushMode,
    terrainBrushRadius,
    terrainBrushStrength,
    terrainBrushLayer,
    terrainBrushProfile,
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
    setSelectedSceneId,
    setSelectedTarget,
    setSelectedTargets,
    toggleSelectedTarget,
    addSelectedTargets,
    clearSelection,
    setGizmoMode,
    setGizmoSpace,
    setWalkablePaintTool,
    setWalkableBrushRadius,
    setShowWalkableOverlay,
    setShowColliders,
    setTerrainBrushMode,
    setTerrainBrushRadius,
    setTerrainBrushStrength,
    setTerrainBrushLayer,
    setTerrainBrushProfile,
    applyTerrainBrushPreset,
    setFoliageBrushMode,
    setFoliageBrushRadius,
    setFoliageBrushDensity,
    setFoliageScaleRange,
    toggleFoliageSpecies,
    addCustomFoliageModel,
    removeCustomFoliageModel,
    setFoliageSpeciesRule,
    resetFoliageSpeciesRule,
    setFoliageAntiClump,
    commitFoliageConfig,
    clearFoliage,
    setWaterBrushMode,
    setWaterBrushRadius,
    setWaterBrushOptions,
    commitWaterEdits,
    updateSceneWaterProps,
    clearSceneWater,
    setPlacementTool,
    setContinuousPlace,
    setActiveTab,
    setBattlefieldTargetMode,
    mutateMod,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    updateMultiEntityTransforms,
    nudgeSelectedEntities,
    duplicateSelectedEntity,
    deleteSelectedEntity,
    renameEntity,
    paintWalkableAt,
    commitWalkableArea,
    clearWalkableEdits,
    setWalkableAutoObstacles,
    paintTerrainAt,
    commitTerrainEdits,
    setTerrainTileRepeat,
    setTerrainLayerTexture,
    addCustomTerrainLayer,
    updateCustomTerrainLayer,
    removeCustomTerrainLayer,
    clearTerrainHeightEdits,
    clearTerrainPaintEdits,
    clearAllTerrainEdits,
    createNewScene,
    createNewBattleScene,
    renameSceneId,
    extractBattleScenesFromBattles,
    duplicateScene,
    deleteScene,
    placeEntityAt,
    addPropAt,
    addNpcToScene,
    addChestToScene,
    addPortalToScene,
    addTriggerToScene,
    addLightToScene,
    createQuickLuaScriptForNpc,
    updateSceneNodeOverride,
    resetSceneNodeOverride,
    detachBakedEntity,
  } = useEditorStore();

  const { pushToast } = useGameStore();
  const focusDockPanel = useDockLayoutStore((s) => s.focusPanel);
  const activeLayoutPreset = useDockLayoutStore((s) => s.sceneLayoutPreset);
  const setSceneLayoutPreset = useDockLayoutStore((s) => s.setSceneLayoutPreset);
  const consoleEntries = useEditorConsoleStore((s) => s.entries);
  const clearConsole = useEditorConsoleStore((s) => s.clear);
  const clearOnSceneChange = useEditorConsoleStore((s) => s.clearOnSceneChange);

  const consoleCounts = useMemo(() => countConsoleLevels(consoleEntries), [consoleEntries]);
  const latestLog = consoleEntries.length > 0 ? consoleEntries[consoleEntries.length - 1] : null;

  const focusSceneDockPanel = useCallback(
    (panelId: ScenePanelId) => {
      focusDockPanel('scene', panelId, SCENE_PANEL_IDS, SCENE_DEFAULT_DOCK_LAYOUT);
    },
    [focusDockPanel]
  );

  const scene = mod.scenes.find((s) => s.id === selectedSceneId) ?? mod.scenes[0];

  const resolvedBrushCharId =
    brushCharId && mod.characters.some((c) => c.id === brushCharId)
      ? brushCharId
      : mod.characters[0]?.id ?? '';
  const resolvedBrushPortalTarget =
    brushPortalTargetId && mod.scenes.some((s) => s.id === brushPortalTargetId)
      ? brushPortalTargetId
      : mod.scenes.find((s) => s.id !== scene?.id)?.id ?? mod.scenes[0]?.id ?? '';
  const luaScriptKeys = useMemo(
    () => sortScriptKeys(Object.keys(mod.scripts ?? {})),
    [mod.scripts]
  );
  const resolvedBrushTriggerEvent =
    brushTriggerEventId &&
    ((brushTriggerEventId.startsWith('lua:') &&
      luaScriptKeys.includes(brushTriggerEventId.slice(4))) ||
      (brushTriggerEventId.includes('#') &&
        luaScriptKeys.includes(brushTriggerEventId.split('#')[0])) ||
      luaScriptKeys.includes(brushTriggerEventId) ||
      mod.events.some((e) => e.id === brushTriggerEventId))
      ? brushTriggerEventId
      : luaScriptKeys.length > 0
        ? `${luaScriptKeys[0]}#run`
        : mod.events[0]?.id ?? '';

  const callbacksRef = useRef({
    setSelectedTarget,
    setSelectedTargets,
    toggleSelectedTarget,
    addSelectedTargets,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    updateMultiEntityTransforms,
    placeEntityAt,
    setPlacementTool,
    paintWalkableAt,
    commitWalkableArea,
    paintTerrainAt,
    commitTerrainEdits,
    commitFoliageConfig,
    commitWaterEdits,
    pushToast,
  });
  callbacksRef.current = {
    setSelectedTarget,
    setSelectedTargets,
    toggleSelectedTarget,
    addSelectedTargets,
    beginTransformDrag,
    endTransformDrag,
    updateEntityTransform,
    updateMultiEntityTransforms,
    placeEntityAt,
    setPlacementTool,
    paintWalkableAt,
    commitWalkableArea,
    paintTerrainAt,
    commitTerrainEdits,
    commitFoliageConfig,
    commitWaterEdits,
    pushToast,
  };

  const selectedTargetRef = useRef(selectedTarget);
  selectedTargetRef.current = selectedTarget;
  const selectedTargetsRef = useRef(selectedTargets);
  selectedTargetsRef.current = selectedTargets;
  const placementToolRef = useRef(placementTool);
  placementToolRef.current = placementTool;
  const lastLoadedSceneKeyRef = useRef<string | null>(null);
  const sceneNameRef = useRef(scene?.name ?? '');
  sceneNameRef.current = scene?.name ?? '';

  // Attach browser console.warn/error capture while Scene Editor is mounted
  useEffect(() => {
    const detach = attachEditorConsoleBridge();
    const now = Date.now();
    if (now - lastBootLogAt > 1500) {
      lastBootLogAt = now;
      editorLog(
        tr('场景编辑器已就绪（Unity 工作区：Hierarchy / Scene / Assets / Console / Inspector / Terrain）'),
        { level: 'info', source: 'Editor' }
      );
    }
    return detach;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadBuiltinAssetCatalog().then((cat) => {
      if (cancelled) return;
      setBuiltinPrefabs(cat.prefabs);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!layoutMenuOpen) return;
    const close = () => setLayoutMenuOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [layoutMenuOpen]);

  useEscapeKey(() => setLayoutMenuOpen(false), layoutMenuOpen);

  // Mount Three.js WuxiaEngine in Editor Mode
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const renderer = new SceneRenderer(el, {
      onEditorSelect: (t, opts) => {
        if (opts?.additive && t) {
          callbacksRef.current.toggleSelectedTarget(t);
        } else {
          callbacksRef.current.setSelectedTarget(t);
        }
      },
      onEditorSelectMany: (targets, opts) => {
        if (opts?.additive) {
          callbacksRef.current.addSelectedTargets(targets);
        } else {
          callbacksRef.current.setSelectedTargets(targets);
        }
      },
      onEditorMarqueeChange: (rect) => setMarqueeRect(rect),
      onEditorTransformStart: () => callbacksRef.current.beginTransformDrag(),
      onEditorTransform: (t, pos, rot, sc) =>
        callbacksRef.current.updateEntityTransform(t, pos, rot, sc, false),
      onEditorMultiTransform: (items) =>
        callbacksRef.current.updateMultiEntityTransforms(items, false),
      onEditorTransformEnd: () => callbacksRef.current.endTransformDrag(),
      onEditorPlaceAt: (pos, rotY) => {
        callbacksRef.current.placeEntityAt(pos, rotY);
        editorLog(tr('已在 ({x}, {y}, {z}) 放置实体', { x: pos.x, y: pos.y, z: pos.z }), {
          level: 'info',
          source: 'Scene',
        });
      },
      onEditorCancelPlace: () => callbacksRef.current.setPlacementTool(null),
      onEditorPaintWalkable: (pos) => callbacksRef.current.paintWalkableAt(pos),
      onEditorCommitWalkable: (area) => callbacksRef.current.commitWalkableArea(area),
      onEditorPaintTerrain: (pos, phase) => {
        const info = renderer.getEditorTerrainInfo();
        if (!info.hasTerrain) return;
        const updated = callbacksRef.current.paintTerrainAt(pos, phase, info.bounds);
        renderer.applyEditorTerrainEdits(updated);
      },
      onEditorCommitTerrain: (edits) => callbacksRef.current.commitTerrainEdits(edits),
      onEditorCommitFoliage: (foliage) => callbacksRef.current.commitFoliageConfig(foliage),
      onEditorCommitWater: (water, edits) => callbacksRef.current.commitWaterEdits(water, edits),
      onEditorModelError: (entityKey, url, msg) => {
        callbacksRef.current.pushToast(tr('3D 模型加载失败 ({url}): {msg}', { url, msg }), 'warn');
        editorLog(tr('3D 模型加载失败: {url}', { url }), {
          level: 'error',
          source: 'Assets',
          details: `Entity: ${entityKey}\nURL: ${url}\nError: ${msg}`,
        });
      },
      onEditorContextMenu: (info) => setViewportContextMenu(info),
      onEditorCameraChange: (st) => setCameraState(st),
      onScreenLabels: (items) =>
        setScreenLabels((prev) => (sameLabels(prev, items) ? prev : items)),
      onSceneLoading: (loading) => {
        setSceneLoading(loading);
        setAtmosphereDefaults(loading ? undefined : renderer.getSceneAtmosphereDefaults());
        if (loading && !initialReadyNotifiedRef.current) {
          bootHooksRef.current.onInitialSceneLoading?.(sceneNameRef.current);
        }
        if (!loading) {
          const templates = renderer.getCurrentSceneAssetTemplates();
          const tree = renderer.getSceneHierarchyTree();
          const tInfo = renderer.getEditorTerrainInfo();
          const navStats = renderer.refreshEditorWalkableAndColliders();
          setScenePrefabs(templates);
          setGlbTree(tree);
          setHasWater(renderer.hasSceneWater());
          setTerrainInfo(tInfo);
          setLastNavStats(navStats);
          setCameraState(renderer.getEditorCameraState());
          const elapsedMs = Math.max(1, Math.round(performance.now() - loadStartMsRef.current));
          editorLog(
            tr('场景「{current}」载入完成 ({elapsedMs}ms) · 实景素材 {templatesCount} 种 · 碰撞体 {obstacles} 个', { current: sceneNameRef.current, elapsedMs, templatesCount: templates.length, obstacles: navStats.obstacles }),
            {
              level: 'info',
              source: 'Scene',
              details: tr('地形网格: {val}\n动态碰撞体: {obstacles}\n打通原位: {openings}\n手绘可行走格: {manualCells}', { val: tInfo.hasTerrain ? tr('支持雕琢与地表刷') : tr('无独立地形网格'), obstacles: navStats.obstacles, openings: navStats.openings, manualCells: navStats.manualCells }),
            }
          );
          notifyInitialReady();
        }
      },
    }, previewQuality);
    renderer.setMode('editor');
    rendererRef.current = renderer;
    registerEditorViewportCapturer(() => renderer.captureViewportDataUrl(1280));
    return () => {
      registerEditorViewportCapturer(null);
      lastLoadedSceneKeyRef.current = null;
      setSceneLoading(false);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Load / Sync active scene into 3D renderer
  const effectiveFoliageCustomGltfUrls = useMemo(() => {
    const merged: Record<string, string> = {};
    for (const layer of scene.foliage?.layers ?? []) {
      if (layer.gltfUrl) merged[layer.speciesId] = layer.gltfUrl;
    }
    Object.assign(merged, foliageCustomGltfUrls);
    return merged;
  }, [scene.foliage, foliageCustomGltfUrls]);

  useEffect(() => {
    setActiveModAssetContext(activeProject, mod.meta.id);
  }, [activeProject, mod.meta.id]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    if (!scene) {
      notifyInitialReady();
      return;
    }
    renderer.setCharacterCatalog(
      mod.characters.map((c) => ({
        id: c.id,
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      }))
    );
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId);
    const sceneGlbRev =
      isLocalModAssetPath(scene.sceneGltfUrl) || isLocalModAssetPath(scene.sceneMetaUrl)
        ? assetVersion
        : 0;
    const loadKey = `${scene.id}|${scene.sceneGltfUrl ?? ''}|rev=${sceneGlbRev}|${scene.sceneMetaUrl ?? ''}|${scene.groundSize}|${scene.isWorldMap}`;
    if (lastLoadedSceneKeyRef.current !== loadKey) {
      lastLoadedSceneKeyRef.current = loadKey;
      loadStartMsRef.current = performance.now();
      if (clearOnSceneChange) {
        clearConsole();
      }
      setScenePrefabs([]);
      setGlbTree([]);
      setHasWater(false);
      setInspectorLocked(false);
      if (scene.sceneGltfUrl && !initialReadyNotifiedRef.current) {
        bootHooksRef.current.onInitialSceneLoading?.(scene.name);
      }
      renderer.loadScene(scene, protDef?.modelStyle ?? 'hero', protDef?.gltfUrl);
      if (!scene.sceneGltfUrl) {
        setAtmosphereDefaults(renderer.getSceneAtmosphereDefaults());
        notifyInitialReady();
      }
      renderer.setMode('editor');
    } else if (!renderer.isEditorDragging()) {
      renderer.syncEditorEntities(scene);
      setAtmosphereDefaults(renderer.getSceneAtmosphereDefaults());
      if (scene.sceneGltfUrl && lastNodeOverridesRef.current !== scene.sceneNodeOverrides) {
        lastNodeOverridesRef.current = scene.sceneNodeOverrides;
        setGlbTree(renderer.getSceneHierarchyTree());
      }
    }
    if (!renderer.isEditorDragging()) {
      renderer.setEditorSelectionTargets(selectedTargetsRef.current);
    }
    renderer.setEditorPaintActive(false);
    renderer.setEditorBattleGridVisible(false);
    renderer.setEditorWalkablePaintMode(walkablePaintTool, walkableBrushRadius);
    renderer.setEditorWalkableVisualOptions(showWalkableOverlay, showColliders);
    renderer.setEditorTerrainBrush(
      terrainBrushMode,
      terrainBrushRadius,
      terrainBrushStrength,
      terrainBrushLayer,
      terrainBrushProfile
    );
    renderer.setEditorFoliageBrush(foliageBrushMode, foliageBrushRadius, {
      density: foliageBrushDensity,
      scaleMin: foliageScaleMin,
      scaleMax: foliageScaleMax,
      speciesIds: foliageSelectedSpecies,
      customGltfUrls: effectiveFoliageCustomGltfUrls,
      speciesRules: foliageSpeciesRules,
      antiClump: foliageAntiClump,
    });
    renderer.setEditorWaterBrush(waterBrushMode, waterBrushRadius, {
      elevationMode: waterElevationMode,
      fixedY: waterFixedY,
      autoCarve: waterAutoCarve,
      carveDepth: waterCarveDepth,
      paintBankSand: waterPaintBankSand,
      restoreTerrainOnErase: waterRestoreTerrainOnErase,
    });
    renderer.setEditorPlaceActive(Boolean(placementTool));
    renderer.setEditorPlacePreviewColor(getToolPreviewColor(placementTool));
  }, [scene, mod.characters, mod.protagonistId, mod.meta.id, mod.materials, mod.modelProfiles, activeProject, assetVersion]);

  useEffect(() => {
    rendererRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    rendererRef.current?.setGizmoSpace(gizmoSpace);
  }, [gizmoSpace]);

  useEffect(() => {
    if (!rendererRef.current || rendererRef.current.isEditorDragging()) return;
    rendererRef.current.setEditorSelectionTargets(selectedTargets);
  }, [selectedTargets]);

  useEffect(() => {
    rendererRef.current?.setEditorWalkablePaintMode(walkablePaintTool, walkableBrushRadius);
  }, [walkablePaintTool, walkableBrushRadius]);

  useEffect(() => {
    rendererRef.current?.setEditorTerrainBrush(
      terrainBrushMode,
      terrainBrushRadius,
      terrainBrushStrength,
      terrainBrushLayer,
      terrainBrushProfile
    );
  }, [
    terrainBrushMode,
    terrainBrushRadius,
    terrainBrushStrength,
    terrainBrushLayer,
    terrainBrushProfile,
  ]);

  const effectiveTerrainLayers = useMemo(
    () => getEffectiveTerrainLayers(scene?.terrainEdits),
    [scene?.terrainEdits]
  );

  const terrainAtlasSig = useMemo(() => {
    const edits = scene?.terrainEdits;
    if (!edits) return '';
    return JSON.stringify([edits.layerTextures ?? null, edits.customLayers ?? null, edits.tileRepeat ?? 10]);
  }, [scene?.terrainEdits?.layerTextures, scene?.terrainEdits?.customLayers, scene?.terrainEdits?.tileRepeat]);

  useEffect(() => {
    if (!rendererRef.current || !scene) return;
    rendererRef.current.applyEditorTerrainEdits(scene.terrainEdits);
  }, [terrainAtlasSig]);

  useEffect(() => {
    rendererRef.current?.setEditorFoliageBrush(foliageBrushMode, foliageBrushRadius, {
      density: foliageBrushDensity,
      scaleMin: foliageScaleMin,
      scaleMax: foliageScaleMax,
      speciesIds: foliageSelectedSpecies,
      customGltfUrls: effectiveFoliageCustomGltfUrls,
      speciesRules: foliageSpeciesRules,
      antiClump: foliageAntiClump,
    });
  }, [
    foliageBrushMode,
    foliageBrushRadius,
    foliageBrushDensity,
    foliageScaleMin,
    foliageScaleMax,
    foliageSelectedSpecies,
    effectiveFoliageCustomGltfUrls,
    foliageSpeciesRules,
    foliageAntiClump,
  ]);

  useEffect(() => {
    rendererRef.current?.setEditorWaterBrush(waterBrushMode, waterBrushRadius, {
      elevationMode: waterElevationMode,
      fixedY: waterFixedY,
      autoCarve: waterAutoCarve,
      carveDepth: waterCarveDepth,
      paintBankSand: waterPaintBankSand,
      restoreTerrainOnErase: waterRestoreTerrainOnErase,
    });
  }, [
    waterBrushMode,
    waterBrushRadius,
    waterElevationMode,
    waterFixedY,
    waterAutoCarve,
    waterCarveDepth,
    waterPaintBankSand,
    waterRestoreTerrainOnErase,
  ]);

  useEffect(() => {
    rendererRef.current?.setEditorWalkableVisualOptions(showWalkableOverlay, showColliders);
  }, [showWalkableOverlay, showColliders]);

  useEffect(() => {
    rendererRef.current?.setEditorAllowSceneNodes(allowSceneNodes);
  }, [allowSceneNodes]);

  useEffect(() => {
    rendererRef.current?.setGridSnap(gridSnap, gridSnapStep);
  }, [gridSnap, gridSnapStep]);

  useEffect(() => {
    rendererRef.current?.setEditorGridVisible(showGrid);
  }, [showGrid]);

  useEffect(() => {
    rendererRef.current?.setEditorWireframeMode(shadingMode);
  }, [shadingMode]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setEditorPlaceActive(Boolean(placementTool));
    const colorHex = getToolPreviewColor(placementTool);
    renderer.setEditorPlacePreviewColor(colorHex);
    if (!placementTool) {
      renderer.setEditorPlacementGhost(null);
      return;
    }
    let spec: EditorPlacementGhostSpec;
    if (placementTool.kind === 'prop') {
      spec = { kind: 'prop', gltfUrl: placementTool.gltfUrl, colorHex };
    } else if (placementTool.kind === 'npc') {
      const ch = mod.characters.find((c) => c.id === placementTool.characterId);
      spec = {
        kind: 'npc',
        gltfUrl: placementTool.gltfUrl || ch?.gltfUrl,
        modelStyle: ch?.modelStyle ?? 'hero',
        entityKind: placementTool.entityKind ?? 'npc',
        colorHex,
      };
    } else if (placementTool.kind === 'chest') {
      spec = { kind: 'chest', gltfUrl: placementTool.gltfUrl, colorHex };
    } else if (placementTool.kind === 'portal') {
      spec = { kind: 'portal', colorHex };
    } else if (placementTool.kind === 'trigger') {
      spec = { kind: 'trigger', radius: 3, colorHex };
    } else if (placementTool.kind === 'waypoint') {
      spec = { kind: 'waypoint', colorHex };
    } else {
      spec = { kind: 'spawn', colorHex };
    }
    renderer.setEditorPlacementGhost(spec);
    renderer.setEditorPlacementRotationY(degToRad(placementYawDeg));
  }, [placementTool, mod.characters, placementYawDeg]);

  // Keep the active NPC's behavior waypoints & route line visible in 3D whenever selected/inspected/placing (#1586).
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    let npcId: string | null = null;
    const activeInspected = inspectorLocked ? lockedTarget : selectedTarget;
    if (placementTool?.kind === 'waypoint') {
      npcId = placementTool.npcId;
    } else if (selectedTarget?.kind === 'waypoint') {
      npcId = parseWaypointEntityId(selectedTarget.id)?.npcId ?? null;
    } else if (selectedTarget?.kind === 'npc') {
      npcId = selectedTarget.id;
    } else if (activeInspected?.kind === 'waypoint') {
      npcId = parseWaypointEntityId(activeInspected.id)?.npcId ?? null;
    } else if (activeInspected?.kind === 'npc') {
      npcId = activeInspected.id;
    }
    renderer.setActiveWaypointNpcId(npcId);
  }, [placementTool, selectedTarget, inspectorLocked, lockedTarget, scene?.id]);

  useEffect(() => {
    if (!scene) return;
    if (sceneTypeFilter === 'battle' && !scene.isBattleScene) {
      setSceneTypeFilter('all');
    } else if (sceneTypeFilter === 'explore' && scene.isBattleScene) {
      setSceneTypeFilter('all');
    }
  }, [scene?.id]);

  const handleDuplicateSelected = useCallback(() => {
    const targets = selectedTargetsRef.current;
    if (targets.length === 0) return;
    const nodeTargets = targets.filter((t) => t.kind === 'sceneNode');
    if (nodeTargets.length > 0) {
      const posMap: Record<string, { x: number; y: number; z: number }> = {};
      for (const nt of nodeTargets) {
        const wp = rendererRef.current?.getSceneNodeWorldPosition(nt.id);
        if (wp) posMap[nt.id] = wp;
      }
      duplicateSelectedEntity(posMap);
    } else {
      duplicateSelectedEntity();
    }
    editorLog(tr('已复制 {targetsCount} 个选中对象', { targetsCount: targets.length }), { level: 'info', source: 'Editor' });
  }, [duplicateSelectedEntity]);

  const handleDeleteSelected = useCallback(() => {
    const count = selectedTargetsRef.current.length;
    if (count === 0) return;
    deleteSelectedEntity();
    editorLog(tr('已删除/隐藏 {count} 个选中对象', { count }), { level: 'info', source: 'Editor' });
  }, [deleteSelectedEntity]);

  const handleNudgeSelected = useCallback(
    (delta: { x: number; y: number; z: number }) => {
      if (delta.x === 0 && delta.y === 0 && delta.z === 0) return;
      const nodePaths = selectedTargetsRef.current
        .filter((t) => t.kind === 'sceneNode')
        .map((t) => t.id);
      const nodeMap =
        nodePaths.length > 0
          ? rendererRef.current?.getSceneNodeCurrentTransforms(nodePaths, delta)
          : undefined;
      nudgeSelectedEntities(delta, nodeMap);
    },
    [nudgeSelectedEntities]
  );

  // Full Unity Keyboard Shortcuts (Q/W/E/R/X/V/F/F2/Ctrl+D/Del/Esc)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (rendererRef.current?.isEditorNavigating()) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (e.altKey) return;
      if (e.key === 'F2' && selectedTargetRef.current) {
        const t = selectedTargetRef.current;
        if (t.kind !== 'spawn' && t.kind !== 'sceneNode') {
          e.preventDefault();
          setRenamingTargetKey(editorTargetKey(t));
          focusSceneDockPanel('hierarchy');
        }
        return;
      }
      if (placementTool && (k === '[' || k === ']' || k === 'q' || k === 'e')) {
        const step = e.shiftKey ? 15 : 45;
        const delta = k === '[' || k === 'q' ? -step : step;
        setPlacementYawDeg((prev) => {
          const next = (((prev + delta) % 360) + 360) % 360;
          rendererRef.current?.setEditorPlacementRotationY(degToRad(next));
          return next;
        });
        return;
      }
      if (terrainBrushMode !== 'off' && (k === '[' || k === ']')) {
        if (e.shiftKey) {
          const cur = terrainBrushProfile.angleDeg ?? 0;
          const next = (((cur + (k === '[' ? -15 : 15)) % 360) + 360) % 360;
          setTerrainBrushProfile({ angleDeg: next });
        } else {
          setTerrainBrushRadius(terrainBrushRadius + (k === '[' ? -1 : 1));
        }
        return;
      }
      if (foliageBrushMode !== 'off' && (k === '[' || k === ']')) {
        setFoliageBrushRadius(foliageBrushRadius + (k === '[' ? -1 : 1));
        return;
      }
      if (waterBrushMode !== 'off' && (k === '[' || k === ']')) {
        setWaterBrushRadius(waterBrushRadius + (k === '[' ? -1 : 1));
        return;
      }
      if (k === 'q') setGizmoMode('hand');
      else if (k === 'w') setGizmoMode('translate');
      else if (k === 'e') setGizmoMode('rotate');
      else if (k === 'r') setGizmoMode('scale');
      else if (k === 'x') setGizmoSpace(gizmoSpace === 'world' ? 'local' : 'world');
      else if (k === 'v') setGridSnap((v) => !v);
      else if (k === 'f') rendererRef.current?.focusSelection();
      else if (k === 'delete' || k === 'backspace') handleDeleteSelected();
      else if (e.key === 'Escape') {
        if (placementTool) setPlacementTool(null);
        else if (walkablePaintTool !== 'off') setWalkablePaintTool('off');
        else if (terrainBrushMode !== 'off') setTerrainBrushMode('off');
        else if (foliageBrushMode !== 'off') setFoliageBrushMode('off');
        else if (waterBrushMode !== 'off') setWaterBrushMode('off');
        else clearSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    setGizmoMode,
    setGizmoSpace,
    gizmoSpace,
    handleDeleteSelected,
    handleDuplicateSelected,
    placementTool,
    setPlacementTool,
    walkablePaintTool,
    setWalkablePaintTool,
    terrainBrushMode,
    terrainBrushRadius,
    terrainBrushProfile.angleDeg,
    setTerrainBrushMode,
    setTerrainBrushRadius,
    setTerrainBrushProfile,
    foliageBrushMode,
    foliageBrushRadius,
    setFoliageBrushMode,
    setFoliageBrushRadius,
    waterBrushMode,
    waterBrushRadius,
    setWaterBrushMode,
    setWaterBrushRadius,
    clearSelection,
    focusSceneDockPanel,
  ]);

  const latestCommandHandlersRef = useRef({
    createAtCenter: (
      _kind: 'npc' | 'chest' | 'portal' | 'trigger' | 'prop',
      _propKind?: PropKind
    ) => {},
    focusSelection: () => {},
    snapToGround: () => {},
    duplicateSelected: () => {},
    deleteSelected: () => {},
    toggleGridSnap: () => {},
    toggleWireframe: () => {},
    setView: (_preset: EditorCameraViewPreset) => {},
    openImportModels: () => {},
    syncLayoutPreset: (_presetId: SceneLayoutPresetId) => {},
  });

  useEffect(() => {
    return subscribeEditorCommands((cmd) => {
      const h = latestCommandHandlersRef.current;
      if (cmd.type === 'scene.create') h.createAtCenter(cmd.kind, cmd.propKind);
      else if (cmd.type === 'scene.focus') h.focusSelection();
      else if (cmd.type === 'scene.snapToGround') h.snapToGround();
      else if (cmd.type === 'scene.duplicate') h.duplicateSelected();
      else if (cmd.type === 'scene.delete') h.deleteSelected();
      else if (cmd.type === 'scene.toggleGridSnap') h.toggleGridSnap();
      else if (cmd.type === 'scene.toggleWireframe') h.toggleWireframe();
      else if (cmd.type === 'scene.setView') h.setView(cmd.preset);
      else if (cmd.type === 'scene.openImportModels') h.openImportModels();
      else if (cmd.type === 'scene.applyLayoutPreset') h.syncLayoutPreset(cmd.presetId);
    });
  }, []);

  if (!scene) return null;

  const getViewportPoint = () =>
    rendererRef.current?.getEditorTargetPoint() ?? {
      x: scene.spawnPoint.x,
      y: scene.spawnPoint.y,
      z: scene.spawnPoint.z,
    };

  const selectedKeySet = new Set(selectedTargets.map(editorTargetKey));
  const isTargetSelected = (t: SelectedEditorTarget) => selectedKeySet.has(editorTargetKey(t));

  const handleSelectClick = (e: React.MouseEvent, t: SelectedEditorTarget) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      toggleSelectedTarget(t);
    } else {
      setSelectedTarget(t);
    }
  };

  const snapSelectedToGround = () => {
    const targets =
      selectedTargets.length > 0 ? selectedTargets : selectedTarget ? [selectedTarget] : [];
    if (targets.length === 0 || !rendererRef.current) return;
    const renderer = rendererRef.current;
    mutateMod((d) => {
      const sc = d.scenes.find((s) => s.id === scene.id);
      if (!sc) return;
      for (const t of targets) {
        if (t.kind === 'prop') {
          const p = sc.props.find((x) => x.id === t.id);
          if (p) p.position.y = renderer.sampleGroundHeight(p.position.x, p.position.z);
        } else if (t.kind === 'npc') {
          const n = sc.npcs.find((x) => x.id === t.id);
          if (n) n.position.y = renderer.sampleGroundHeight(n.position.x, n.position.z);
        } else if (t.kind === 'chest') {
          const c = sc.chests.find((x) => x.id === t.id);
          if (c) c.position.y = renderer.sampleGroundHeight(c.position.x, c.position.z);
        } else if (t.kind === 'portal') {
          const p = sc.portals.find((x) => x.id === t.id);
          if (p) p.position.y = renderer.sampleGroundHeight(p.position.x, p.position.z);
        } else if (t.kind === 'trigger') {
          const tr = sc.triggers.find((x) => x.id === t.id);
          if (tr) tr.position.y = renderer.sampleGroundHeight(tr.position.x, tr.position.z);
        } else if (t.kind === 'waypoint') {
          const parsed = parseWaypointEntityId(t.id);
          const wp = parsed
            ? sc.npcs.find((n) => n.id === parsed.npcId)?.behavior?.waypoints[parsed.index]
            : undefined;
          if (wp) wp.position.y = renderer.sampleGroundHeight(wp.position.x, wp.position.z);
        } else if (t.kind === 'spawn') {
          sc.spawnPoint.y = renderer.sampleGroundHeight(sc.spawnPoint.x, sc.spawnPoint.z);
        }
      }
    });
    editorLog(tr('已将 {targetsCount} 个选中对象贴合地面高度', { targetsCount: targets.length }), {
      level: 'info',
      source: 'Editor',
    });
  };

  const activateTerrainBrush = (mode: TerrainBrushMode) => {
    const next = terrainBrushMode === mode ? 'off' : mode;
    if (next !== 'off' && !sceneLoading && !terrainInfo.hasTerrain) {
      const msg = tr('当前导入场景未检测到独立地形网格（室外地图与自定义场景支持地形雕琢与地表刷）');
      pushToast(msg, 'warn');
      editorLog(msg, { level: 'warn', source: 'Terrain' });
      return;
    }
    setTerrainBrushMode(next);
    if (next !== 'off') {
      editorLog(tr('已启用地形笔刷：{next}', { next }), { level: 'info', source: 'Terrain' });
    }
  };

  const placeAtViewportCenter = () => {
    const pt = getViewportPoint();
    const yaw = degToRad(placementYawDeg);
    if (placementTool) {
      placeEntityAt(pt, yaw);
    } else {
      setPlacementTool({ kind: 'chest', silver: brushChestSilver });
      useEditorStore.getState().placeEntityAt(pt, yaw);
    }
  };

  const handleCreateAtPoint = (
    kind: 'npc' | 'chest' | 'portal' | 'trigger' | 'prop' | 'light',
    pos: { x: number; y: number; z: number },
    propKind: PropKind = 'pavilion',
    lightType: SceneLightType = 'point'
  ) => {
    const yaw = degToRad(placementYawDeg);
    if (kind === 'npc') {
      addNpcToScene(resolvedBrushCharId, pos, { entityKind: brushNpcKind, rotY: yaw });
    } else if (kind === 'chest') {
      addChestToScene(pos, { silver: brushChestSilver, rotY: yaw });
    } else if (kind === 'portal') {
      addPortalToScene(resolvedBrushPortalTarget, pos);
    } else if (kind === 'trigger') {
      addTriggerToScene(resolvedBrushTriggerEvent, pos);
    } else if (kind === 'light') {
      addLightToScene(lightType, pos);
    } else {
      addPropAt(propKind, pos, undefined, undefined, yaw);
    }
    editorLog(tr('已在 ({x}, {z}) 创建 {kind}', { x: pos.x, z: pos.z, kind }), {
      level: 'info',
      source: 'Scene',
    });
  };

  const handleExtractGlbLights = async () => {
    if (!scene.sceneGltfUrl) return;
    let extracted = rendererRef.current?.getEmbeddedGlbLights() ?? [];
    if (extracted.length === 0) {
      try {
        extracted = await inspectGlbLightsFromUrl(scene.sceneGltfUrl);
      } catch {
        extracted = [];
      }
    }
    if (extracted.length === 0) {
      pushToast(tr('当前底图 GLB 中未检测到内置灯光节点 (KHR_lights_punctual)'), 'info');
      return;
    }
    mutateMod((d) => {
      const s = d.scenes.find((x) => x.id === scene.id);
      if (!s) return;
      s.lights ??= [];
      const existingPaths = new Set(s.lights.map((l) => l.sourceNodePath).filter(Boolean));
      const existingIds = new Set(s.lights.map((l) => l.id));
      for (const l of extracted) {
        if (l.sourceNodePath && existingPaths.has(l.sourceNodePath)) continue;
        let id = l.id;
        let suffix = 2;
        while (existingIds.has(id)) id = `${l.id}_${suffix++}`;
        existingIds.add(id);
        s.lights.push({ ...l, id });
      }
    });
    const msg = tr('已从底图 GLB 提取 {count} 盏内置灯光，可在 Hierarchy 与 Inspector 中逐项编辑', {
      count: extracted.length,
    });
    pushToast(msg, 'success');
    editorLog(msg, { level: 'info', source: 'Scene' });
  };

  const handleDropAssetOnViewport = (
    payload: DraggedEditorAssetPayload,
    clientX: number,
    clientY: number
  ) => {
    const pt = rendererRef.current?.raycastEditorClientPoint(clientX, clientY) ?? getViewportPoint();
    const yaw = degToRad(placementYawDeg);
    if (payload.kind === 'prop') {
      addPropAt(payload.propKind, pt, payload.gltfUrl, payload.name, yaw);
    } else if (payload.kind === 'npc') {
      addNpcToScene(payload.characterId || resolvedBrushCharId, pt, {
        entityKind: payload.entityKind ?? brushNpcKind,
        gltfUrl: payload.gltfUrl,
        rotY: yaw,
      });
    } else if (payload.kind === 'chest') {
      addChestToScene(pt, {
        name: payload.name,
        silver: payload.silver ?? brushChestSilver,
        gltfUrl: payload.gltfUrl,
        rotY: yaw,
      });
    } else if (payload.kind === 'portal') {
      addPortalToScene(payload.targetSceneId || resolvedBrushPortalTarget, pt);
    } else if (payload.kind === 'trigger') {
      addTriggerToScene(payload.eventId || resolvedBrushTriggerEvent, pt);
    } else if (payload.kind === 'spawn') {
      mutateMod((d) => {
        const s = d.scenes.find((x) => x.id === scene.id);
        if (s) s.spawnPoint = { ...pt, rotY: yaw };
      });
      setSelectedTarget({ kind: 'spawn', id: 'spawnPoint' });
    }
    editorLog(
      tr('拖放资源「{kind}」至 ({x}, {y}, {z})', { kind: payload.name ?? payload.kind, x: pt.x, y: pt.y, z: pt.z }),
      {
        level: 'info',
        source: 'Assets',
      }
    );
  };

  const handleApplyAssetToSelected = (assetPath: string, _cat: ModAssetCategory) => {
    if (!selectedTarget) return;
    if (selectedTarget.kind === 'prop') {
      mutateMod((d) => {
        const p = d.scenes
          .find((s) => s.id === scene.id)
          ?.props.find((x) => x.id === selectedTarget.id);
        if (p) p.gltfUrl = assetPath;
      });
      pushToast(tr('已应用外部模型到选中摆件'), 'success');
      editorLog(tr('已应用外部模型 {assetPath} 到选中摆件', { assetPath }), { level: 'info', source: 'Assets', target: selectedTarget });
    } else if (selectedTarget.kind === 'npc') {
      mutateMod((d) => {
        const n = d.scenes
          .find((s) => s.id === scene.id)
          ?.npcs.find((x) => x.id === selectedTarget.id);
        if (n) n.gltfUrl = assetPath;
      });
      pushToast(tr('已应用外部模型到选中 NPC'), 'success');
      editorLog(tr('已应用外部模型 {assetPath} 到选中 NPC', { assetPath }), { level: 'info', source: 'Assets', target: selectedTarget });
    } else if (selectedTarget.kind === 'chest') {
      mutateMod((d) => {
        const c = d.scenes
          .find((s) => s.id === scene.id)
          ?.chests.find((x) => x.id === selectedTarget.id);
        if (c) c.gltfUrl = assetPath;
      });
      pushToast(tr('已应用外部模型到选中宝箱'), 'success');
      editorLog(tr('已应用外部模型 {assetPath} 到选中宝箱', { assetPath }), { level: 'info', source: 'Assets', target: selectedTarget });
    }
  };

  const normalizeSelectedPropScale = () => {
    if (inspectedTarget?.kind !== 'prop') return;
    const bounds = rendererRef.current?.getSelectedEntityBounds();
    if (!bounds || bounds.maxDim <= 0.001) return;
    const factor = 2 / bounds.maxDim;
    mutateMod((d) => {
      const p = d.scenes
        .find((s) => s.id === scene.id)
        ?.props.find((x) => x.id === inspectedTarget.id);
      if (!p) return;
      p.scale = {
        x: Number((p.scale.x * factor).toFixed(2)),
        y: Number((p.scale.y * factor).toFixed(2)),
        z: Number((p.scale.z * factor).toFixed(2)),
      };
    });
  };

  const handleToggleHierarchyVisibility = (node: SceneHierarchyNode) => {
    if (!node.target) return;
    const t = node.target;
    if (t.kind === 'sceneNode') {
      const nextVis = node.visible === false;
      updateSceneNodeOverride(t.id, { visible: nextVis });
      editorLog(tr('{val}实景节点：{id}', { val: nextVis ? tr('显示') : tr('隐藏'), id: t.id }), {
        level: 'info',
        source: 'Scene',
        target: t,
      });
    } else if (t.kind === 'npc') {
      mutateMod((d) => {
        const n = d.scenes.find((s) => s.id === scene.id)?.npcs.find((x) => x.id === t.id);
        if (n) n.hiddenByDefault = !n.hiddenByDefault;
      });
    } else if (t.kind === 'portal') {
      mutateMod((d) => {
        const p = d.scenes.find((s) => s.id === scene.id)?.portals.find((x) => x.id === t.id);
        if (p) p.hiddenByDefault = !p.hiddenByDefault;
      });
    } else if (t.kind === 'light') {
      mutateMod((d) => {
        const l = d.scenes.find((s) => s.id === scene.id)?.lights?.find((x) => x.id === t.id);
        if (l) l.enabled = l.enabled === false;
      });
    }
  };

  const handleRefreshNavMesh = () => {
    const stats = rendererRef.current?.refreshEditorWalkableAndColliders();
    if (stats) {
      setLastNavStats(stats);
      const msg = tr('已刷新碰撞与可行走区：障碍 {obstacles} 个，已打通原位 {openings} 处，手绘 {manualCells} 格', { obstacles: stats.obstacles, openings: stats.openings, manualCells: stats.manualCells });
      pushToast(msg, 'info');
      editorLog(msg, { level: 'info', source: 'NavMesh' });
    }
  };

  const handleChangeSceneTheme = (theme: SceneTheme) => {
    mutateMod((d) => {
      const s = d.scenes.find((x) => x.id === scene.id);
      if (s) s.theme = theme;
    });
    editorLog(tr('场景主题已切换为 {theme}', { theme }), { level: 'info', source: 'Scene' });
  };

  const atmospherePanel = (
    <SceneAtmospherePanel
      key={scene.id}
      scene={scene}
      defaults={atmosphereDefaults}
      quality={previewQuality}
      presets={mod.atmospherePresets ?? []}
      onQuality={(level) => {
        setPreviewQuality(level);
        rendererRef.current?.setGraphicsQuality(level);
      }}
      onTheme={handleChangeSceneTheme}
      onPreview={(patch) => rendererRef.current?.setAtmosphereOverrides(patch)}
      onCommit={(patch, field) => {
        rendererRef.current?.setAtmosphereOverrides(patch);
        mutateMod((d) => {
          const target = d.scenes.find((s) => s.id === scene.id);
          if (!target) return;
          if (Object.keys(patch).length > 0) target.atmosphere = patch;
          else delete target.atmosphere;
        }, true, `lighting:${scene.id}:${field}`);
      }}
      onSavePreset={(name) => {
        const snapshot = atmosphereDefaults
          ? { ...atmosphereDefaults, ...(scene.atmosphere ?? {}) }
          : { ...(scene.atmosphere ?? {}) };
        const id = `atmo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        mutateMod((d) => {
          const list = [...(d.atmospherePresets ?? [])];
          list.push({
            id,
            name,
            theme: scene.theme,
            ambientColor: scene.ambientColor,
            fogColor: scene.fogColor,
            atmosphere: snapshot,
          });
          d.atmospherePresets = list;
        });
        pushToast(tr('已保存光照预设：{name}', { name }), 'success');
      }}
      onApplyPreset={(presetId) => {
        const preset = (mod.atmospherePresets ?? []).find((p) => p.id === presetId);
        if (!preset) return;
        const clonedAtmo = { ...preset.atmosphere };
        rendererRef.current?.setAtmosphereOverrides(clonedAtmo);
        mutateMod((d) => {
          const target = d.scenes.find((s) => s.id === scene.id);
          if (!target) return;
          if (preset.theme) target.theme = preset.theme;
          if (preset.ambientColor) target.ambientColor = preset.ambientColor;
          if (preset.fogColor) target.fogColor = preset.fogColor;
          if (Object.keys(clonedAtmo).length > 0) target.atmosphere = clonedAtmo;
          else delete target.atmosphere;
        });
        pushToast(tr('已套用光照预设：{name}', { name: preset.name }), 'info');
      }}
      onRenamePreset={(presetId, name) => {
        mutateMod((d) => {
          const item = d.atmospherePresets?.find((p) => p.id === presetId);
          if (item) item.name = name;
        });
      }}
      onOverwritePreset={(presetId) => {
        const snapshot = atmosphereDefaults
          ? { ...atmosphereDefaults, ...(scene.atmosphere ?? {}) }
          : { ...(scene.atmosphere ?? {}) };
        mutateMod((d) => {
          const item = d.atmospherePresets?.find((p) => p.id === presetId);
          if (!item) return;
          item.theme = scene.theme;
          item.ambientColor = scene.ambientColor;
          item.fogColor = scene.fogColor;
          item.atmosphere = snapshot;
        });
        const name = (mod.atmospherePresets ?? []).find((p) => p.id === presetId)?.name ?? '';
        pushToast(tr('已覆盖更新预设：{name}', { name }), 'success');
      }}
      onDeletePreset={(presetId) => {
        mutateMod((d) => {
          if (!d.atmospherePresets) return;
          const next = d.atmospherePresets.filter((p) => p.id !== presetId);
          if (next.length > 0) d.atmospherePresets = next;
          else delete d.atmospherePresets;
        });
      }}
    />
  );

  const handleApplyLayoutPreset = (presetId: SceneLayoutPresetId) => {
    const preset = SCENE_LAYOUT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSceneLayoutPreset(presetId, preset.build());
    setLayoutMenuOpen(false);
    editorLog(tr('工作区布局已切换为「{label}」', { label: preset.label }), { level: 'info', source: 'Editor' });
  };

  latestCommandHandlersRef.current = {
    createAtCenter: (kind, propKind) => handleCreateAtPoint(kind, getViewportPoint(), propKind),
    focusSelection: () => rendererRef.current?.focusSelection(),
    snapToGround: snapSelectedToGround,
    duplicateSelected: handleDuplicateSelected,
    deleteSelected: handleDeleteSelected,
    toggleGridSnap: () => setGridSnap((v) => !v),
    toggleWireframe: () =>
      setShadingMode((m) => (m === 'shaded' ? 'wireframe' : 'shaded')),
    setView: (preset) => rendererRef.current?.setEditorCameraView(preset),
    openImportModels: () => {
      setAssetsFolder('local_models');
      focusSceneDockPanel('assets');
    },
    syncLayoutPreset: () => {},
  };

  // Resolve Inspector target respecting Unity Inspector Lock
  const inspectedTarget = inspectorLocked ? lockedTarget : selectedTarget;
  const inspectedTargets = inspectorLocked ? lockedTargets : selectedTargets;
  const inspectedSceneNodeLiveTransform =
    inspectedTarget?.kind === 'sceneNode'
      ? rendererRef.current?.getSceneNodeTransform(inspectedTarget.id) ?? null
      : null;
  const inspectedNpcAnimations =
    inspectedTarget?.kind === 'npc'
      ? rendererRef.current?.getNpcAvailableAnimations(inspectedTarget.id) ?? []
      : inspectedTarget?.kind === 'waypoint'
        ? (() => {
            const parsed = parseWaypointEntityId(inspectedTarget.id);
            return parsed ? rendererRef.current?.getNpcAvailableAnimations(parsed.npcId) ?? [] : [];
          })()
        : [];

  const selectedPropObj =
    selectedTarget?.kind === 'prop'
      ? scene.props.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedNpcObj =
    selectedTarget?.kind === 'npc'
      ? scene.npcs.find((n) => n.id === selectedTarget.id)
      : undefined;
  const selectedChestObj =
    selectedTarget?.kind === 'chest'
      ? scene.chests.find((c) => c.id === selectedTarget.id)
      : undefined;
  const selectedSummaryLabel = selectedPropObj
    ? selectedPropObj.name
    : selectedNpcObj
      ? selectedNpcObj.displayName ||
        mod.characters.find((c) => c.id === selectedNpcObj.characterId)?.name ||
        selectedNpcObj.id
      : selectedChestObj
        ? selectedChestObj.name
        : null;

  const walkableCellsCount = Object.keys(scene.walkableArea?.cells ?? {}).length;
  const terrainHeightCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
  const terrainSplatCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
  const foliageCount = countFoliageInstances(scene.foliage);
  const totalEntitiesCount =
    scene.npcs.length +
    scene.chests.length +
    scene.portals.length +
    scene.triggers.length +
    scene.props.length +
    1;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-stone-950">
      {/* Main 6-Panel Unity Dockable Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <DockWorkspace
          workspaceId="scene"
          defaultLayout={SCENE_DEFAULT_DOCK_LAYOUT}
          panels={[
            {
              id: 'hierarchy',
              title: tr('层级 Hierarchy'),
              icon: <ListTree className="h-3.5 w-3.5 text-amber-400" />,
              badge: (
                <span className="rounded bg-stone-800 px-1 py-0.2 font-mono text-[9px] text-stone-400 tabular-nums">
                  {totalEntitiesCount}
                </span>
              ),
              content: (
                <SceneHierarchyPanel
                  mod={mod}
                  scene={scene}
                  glbTree={glbTree}
                  hasTerrain={terrainInfo.hasTerrain}
                  hasWater={hasWater}
                  walkableCellsCount={walkableCellsCount}
                  sceneTypeFilter={sceneTypeFilter}
                  selectedTargets={selectedTargets}
                  renamingTargetKey={renamingTargetKey}
                  onSetSceneTypeFilter={setSceneTypeFilter}
                  onSelectSceneId={setSelectedSceneId}
                  onCreateNewScene={() => {
                    createNewScene();
                    editorLog(tr('已新建 3D 探索场景'), { level: 'info', source: 'Scene' });
                  }}
                  onCreateNewBattleScene={() => {
                    createNewBattleScene();
                    editorLog(tr('已新建 3D 战斗场景'), { level: 'info', source: 'Scene' });
                  }}
                  onDuplicateScene={(id) => {
                    duplicateScene(id);
                    editorLog(tr('已复制场景 {id}', { id }), { level: 'info', source: 'Scene' });
                  }}
                  onDeleteScene={(id) => {
                    deleteScene(id);
                    editorLog(tr('已删除场景 {id}', { id }), { level: 'warn', source: 'Scene' });
                  }}
                  onExtractBattleScenes={() => {
                    const count = extractBattleScenesFromBattles();
                    if (count > 0) {
                      setSceneTypeFilter('battle');
                      const msg = tr('已从战斗配置提取 {count} 个 3D 战斗场景，可直接进行 3D 地编', { count });
                      pushToast(msg, 'success');
                      editorLog(msg, { level: 'info', source: 'Scene' });
                    }
                  }}
                  onSelectTarget={setSelectedTarget}
                  onSetSelectedTargets={setSelectedTargets}
                  onToggleSelectedTarget={toggleSelectedTarget}
                  onFocusSelection={() => rendererRef.current?.focusSelection()}
                  onSnapToGround={snapSelectedToGround}
                  onDuplicateSelected={handleDuplicateSelected}
                  onDeleteSelected={handleDeleteSelected}
                  onRenameEntity={(t, nextName) => {
                    renameEntity(t, nextName);
                    editorLog(tr('已重命名对象为「{nextName}」', { nextName }), {
                      level: 'info',
                      source: 'Editor',
                      target: t,
                    });
                  }}
                  onSetRenamingTargetKey={setRenamingTargetKey}
                  onToggleVisibility={handleToggleHierarchyVisibility}
                  onResetSceneNodeOverride={(np) => {
                    resetSceneNodeOverride(np);
                    editorLog(tr('已恢复实景节点初始状态：{np}', { np }), {
                      level: 'info',
                      source: 'Scene',
                      target: { kind: 'sceneNode', id: np },
                    });
                  }}
                  onQuickCreate={(kind, pk, lt) => handleCreateAtPoint(kind, getViewportPoint(), pk, lt)}
                  onSystemAction={(act) => {
                    if (act === 'scene' || act === 'lighting') {
                      setInspectorLocked(false);
                      clearSelection();
                      focusSceneDockPanel('inspector');
                      if (act === 'lighting') requestAnimationFrame(() => {
                        const panel = document.querySelector<HTMLElement>('[data-scene-lighting]');
                        panel?.focus({ preventScroll: true });
                        panel?.scrollIntoView({ block: 'start' });
                      });
                    } else if (act === 'terrain' || act === 'navmesh') {
                      focusSceneDockPanel('terrain');
                    } else if (act === 'camera') {
                      rendererRef.current?.setEditorCameraView('persp');
                    }
                  }}
                />
              ),
            },
            {
              id: 'viewport',
              title: tr('3D 场景 Scene'),
              icon: <Compass className="h-3.5 w-3.5 text-sky-400" />,
              content: (
                <SceneViewportPanel
                  containerRef={containerRef}
                  scene={scene}
                  sceneLoading={sceneLoading}
                  gizmoMode={gizmoMode}
                  gizmoSpace={gizmoSpace}
                  gridSnap={gridSnap}
                  gridSnapStep={gridSnapStep}
                  showGrid={showGrid}
                  showLabels={showLabels}
                  showWalkableOverlay={showWalkableOverlay}
                  showColliders={showColliders}
                  allowSceneNodes={allowSceneNodes}
                  shadingMode={shadingMode}
                  selectedTargets={selectedTargets}
                  isTargetSelected={isTargetSelected}
                  marqueeRect={marqueeRect}
                  screenLabels={screenLabels}
                  cameraState={cameraState}
                  viewportContextMenu={viewportContextMenu}
                  placementTool={placementTool}
                  continuousPlace={continuousPlace}
                  placementYawDeg={placementYawDeg}
                  placementLabel={placementTool ? describePlacementTool(placementTool) : null}
                  walkablePaintTool={walkablePaintTool}
                  walkableBrushRadius={walkableBrushRadius}
                  walkableCellsCount={walkableCellsCount}
                  terrainBrushMode={terrainBrushMode}
                  terrainBrushRadius={terrainBrushRadius}
                  terrainBrushStrength={terrainBrushStrength}
                  terrainBrushLayer={terrainBrushLayer}
                  terrainLayers={effectiveTerrainLayers}
                  terrainHeightCount={terrainHeightCount}
                  terrainSplatCount={terrainSplatCount}
                  foliageBrushMode={foliageBrushMode}
                  foliageBrushRadius={foliageBrushRadius}
                  foliageBrushDensity={foliageBrushDensity}
                  foliageCount={foliageCount}
                  onSetGizmoMode={setGizmoMode}
                  onSetGizmoSpace={setGizmoSpace}
                  onToggleGridSnap={() => setGridSnap((v) => !v)}
                  onSetGridSnapStep={(step) => {
                    setGridSnapStep(step);
                    setGridSnap(true);
                  }}
                  onToggleShowGrid={() => setShowGrid((v) => !v)}
                  onToggleShowLabels={() => setShowLabels((v) => !v)}
                  onToggleShowWalkable={() => setShowWalkableOverlay(!showWalkableOverlay)}
                  onToggleShowColliders={() => setShowColliders(!showColliders)}
                  onToggleAllowSceneNodes={() => setAllowSceneNodes((v) => !v)}
                  onSetShadingMode={setShadingMode}
                  onSnapToGround={snapSelectedToGround}
                  onFocusSelection={() => rendererRef.current?.focusSelection()}
                  onDuplicateSelected={handleDuplicateSelected}
                  onDeleteSelected={handleDeleteSelected}
                  onOpenTerrainPanel={() => focusSceneDockPanel('terrain')}
                  onSelectViewPreset={(preset: EditorCameraViewPreset) =>
                    rendererRef.current?.setEditorCameraView(preset)
                  }
                  onSetCameraFov={(fov) => rendererRef.current?.setEditorCameraFov(fov)}
                  onSetCameraFlySpeed={(speed) => rendererRef.current?.setEditorFlySpeed(speed)}
                  onSelectLabel={handleSelectClick}
                  onRotatePlacement45={() =>
                    setPlacementYawDeg((prev) => {
                      const next = (prev + 45) % 360;
                      rendererRef.current?.setEditorPlacementRotationY(degToRad(next));
                      return next;
                    })
                  }
                  onPlaceAtCenter={placeAtViewportCenter}
                  onCancelPlacement={() => setPlacementTool(null)}
                  onSetWalkableBrushRadius={setWalkableBrushRadius}
                  onClearWalkableEdits={() => {
                    clearWalkableEdits();
                    editorLog(tr('已清空手绘可行走区格子'), { level: 'info', source: 'NavMesh' });
                  }}
                  onExitWalkablePaint={() => setWalkablePaintTool('off')}
                  onSetTerrainBrushRadius={setTerrainBrushRadius}
                  onSetTerrainBrushStrength={setTerrainBrushStrength}
                  onSelectTerrainLayer={(layerId) => {
                    setTerrainBrushLayer(layerId);
                    if (terrainBrushMode !== 'paint') setTerrainBrushMode('paint');
                  }}
                  onSetTerrainBrushMode={setTerrainBrushMode}
                  onSetFoliageBrushMode={setFoliageBrushMode}
                  onSetFoliageBrushRadius={setFoliageBrushRadius}
                  onSetFoliageBrushDensity={setFoliageBrushDensity}
                  onClearFoliage={() => {
                    clearFoliage();
                    editorLog(tr('已清空场景散布植被'), { level: 'info', source: 'Terrain' });
                  }}
                  onDragOverViewport={(cx, cy) =>
                    rendererRef.current?.updateEditorDropHover(cx, cy) ?? null
                  }
                  onDragLeaveViewport={() =>
                    rendererRef.current?.clearEditorDropHover(Boolean(placementToolRef.current))
                  }
                  onDropAssetOnViewport={handleDropAssetOnViewport}
                  onCloseContextMenu={() => setViewportContextMenu(null)}
                  onCreateAtWorldPos={handleCreateAtPoint}
                />
              ),
            },
            {
              id: 'assets',
              title: tr('资产 Assets'),
              icon: <FolderKanban className="h-3.5 w-3.5 text-amber-300" />,
              content: (
                <SceneAssetsPanel
                  mod={mod}
                  scene={scene}
                  scenePrefabs={scenePrefabs}
                  builtinPrefabs={builtinPrefabs}
                  placementTool={placementTool}
                  continuousPlace={continuousPlace}
                  defaultCharacterId={resolvedBrushCharId}
                  defaultPortalTargetId={resolvedBrushPortalTarget}
                  defaultTriggerEventId={resolvedBrushTriggerEvent}
                  defaultChestSilver={brushChestSilver}
                  defaultNpcKind={brushNpcKind}
                  activeFolder={assetsFolder}
                  selectedLabel={selectedSummaryLabel}
                  onSetActiveFolder={setAssetsFolder}
                  onSetPlacementTool={setPlacementTool}
                  onSetContinuousPlace={setContinuousPlace}
                  onSelectSceneId={setSelectedSceneId}
                  onPreviewPrefab={setPreviewPrefab}
                  onStampPrefab={(item) => {
                    addPropAt(
                      'rock',
                      getViewportPoint(),
                      item.gltfUrl,
                      item.name,
                      degToRad(placementYawDeg)
                    );
                    editorLog(tr('已在视口中心放置素材「{name}」', { name: item.name }), {
                      level: 'info',
                      source: 'Assets',
                    });
                  }}
                  onStampProceduralProp={(kind, label) => {
                    addPropAt(kind, getViewportPoint(), undefined, label, degToRad(placementYawDeg));
                    editorLog(tr('已在视口中心放置程序化建筑「{label}」', { label }), {
                      level: 'info',
                      source: 'Assets',
                    });
                  }}
                  onStampInteractive={(kind) => handleCreateAtPoint(kind, getViewportPoint())}
                  onGetViewportPoint={getViewportPoint}
                  onApplyAssetToSelected={handleApplyAssetToSelected}
                />
              ),
            },
            {
              id: 'console',
              title: tr('日志 Console'),
              icon: <Terminal className="h-3.5 w-3.5 text-sky-400" />,
              badge:
                consoleCounts.error > 0 || consoleCounts.warn > 0 ? (
                  <span className="flex items-center gap-1 font-mono text-[9px] tabular-nums">
                    {consoleCounts.error > 0 && (
                      <span className="rounded bg-rose-500/25 px-1 text-rose-300">
                        ×{consoleCounts.error}
                      </span>
                    )}
                    {consoleCounts.warn > 0 && (
                      <span className="rounded bg-amber-500/25 px-1 text-amber-300">
                        !{consoleCounts.warn}
                      </span>
                    )}
                  </span>
                ) : undefined,
              content: (
                <EditorConsolePanel
                  onLocateTarget={(target) => {
                    setSelectedTarget(target);
                    setTimeout(() => rendererRef.current?.focusSelection(), 20);
                  }}
                />
              ),
            },
            {
              id: 'inspector',
              title: tr('属性 Inspector'),
              icon: <Layers className="h-3.5 w-3.5 text-emerald-400" />,
              content: (
                <SceneInspectorPanel
                  mod={mod}
                  scene={scene}
                  luaScriptKeys={luaScriptKeys}
                  selectedTarget={inspectedTarget}
                  selectedTargets={inspectedTargets}
                  locked={inspectorLocked}
                  atmospherePanel={atmospherePanel}
                  sceneNodeLiveTransform={inspectedSceneNodeLiveTransform}
                  selectedNpcAnimations={inspectedNpcAnimations}
                  onToggleLock={() => {
                    setInspectorLocked((prev) => {
                      const next = !prev;
                      if (next) {
                        setLockedTarget(selectedTarget);
                        setLockedTargets(selectedTargets);
                      }
                      return next;
                    });
                  }}
                  onSelectTarget={setSelectedTarget}
                  onToggleSelectedTarget={toggleSelectedTarget}
                  onClearSelection={clearSelection}
                  onMutateMod={mutateMod}
                  onFocusSelection={() => rendererRef.current?.focusSelection()}
                  onSnapToGround={snapSelectedToGround}
                  onDuplicateSelected={handleDuplicateSelected}
                  onDeleteSelected={handleDeleteSelected}
                  onNudgeSelected={handleNudgeSelected}
                  onNormalizeSelectedPropScale={normalizeSelectedPropScale}
                  onCreateQuickLuaScriptForNpc={(npcId) => {
                    const createdId = createQuickLuaScriptForNpc(npcId);
                    if (createdId) {
                      editorLog(tr('已为 NPC 新建并绑定脚本 {createdId}', { createdId }), {
                        level: 'info',
                        source: 'Editor',
                      });
                      setActiveTab('events');
                    }
                  }}
                  onDetachBakedEntity={(kind, id) => {
                    detachBakedEntity(kind, id);
                    editorLog(tr('已脱离实景烘焙网格 ({kind}:{id})', { kind, id }), {
                      level: 'info',
                      source: 'Scene',
                      target: { kind, id },
                    });
                  }}
                  onUpdateSceneNodeOverride={updateSceneNodeOverride}
                  onResetSceneNodeOverride={(np) => {
                    resetSceneNodeOverride(np);
                    editorLog(tr('已恢复实景节点初始状态：{np}', { np }), {
                      level: 'info',
                      source: 'Scene',
                      target: { kind: 'sceneNode', id: np },
                    });
                  }}
                  onOpenTerrainPanel={() => focusSceneDockPanel('terrain')}
                  onOpenBattlefieldEditor={() => {
                    setBattlefieldTargetMode('scene');
                    setActiveTab('battlefield');
                  }}
                  onAddSceneLight={(lt) => handleCreateAtPoint('light', getViewportPoint(), undefined, lt)}
                  onExtractGlbLights={() => void handleExtractGlbLights()}
                  onStartPlaceWaypoint={(npcId) => {
                    setPlacementTool({ kind: 'waypoint', npcId });
                    setPlacementYawDeg(0);
                    editorLog(tr('点击 3D 场景地面即可添加路点（Q/E 预设到达朝向，Esc 退出）'), {
                      level: 'info',
                      source: 'Editor',
                    });
                  }}
                  onSetGizmoMode={(mode) => setGizmoMode(mode)}
                  onRenameSceneId={(oldId, newId) => {
                    const res = renameSceneId(oldId, newId);
                    if (res.ok && res.newId !== oldId) {
                      // Rewrite the cached loadKey prefix so renaming the active scene
                      // never triggers a full 3D GLB reload or resets the camera (#1584).
                      if (lastLoadedSceneKeyRef.current?.startsWith(`${oldId}|`)) {
                        lastLoadedSceneKeyRef.current = `${res.newId}|${lastLoadedSceneKeyRef.current.slice(oldId.length + 1)}`;
                      }
                      if (brushPortalTargetId === oldId) {
                        setBrushPortalTargetId(res.newId);
                      }
                      editorLog(
                        res.scriptWarnings.length > 0
                          ? tr('场景 ID 已重命名：{oldId} → {newId}（同步 {count} 处引用；请核查脚本：{scripts}）', {
                              oldId,
                              newId: res.newId,
                              count: res.updatedRefs,
                              scripts: res.scriptWarnings.join(', '),
                            })
                          : tr('场景 ID 已重命名：{oldId} → {newId}（同步 {count} 处引用）', {
                              oldId,
                              newId: res.newId,
                              count: res.updatedRefs,
                            }),
                        { level: res.scriptWarnings.length > 0 ? 'warn' : 'info', source: 'Scene' }
                      );
                    }
                    return res;
                  }}
                />
              ),
            },
            {
              id: 'terrain',
              title: tr('地编 Terrain'),
              icon: <Mountain className="h-3.5 w-3.5 text-amber-400" />,
              badge:
                terrainBrushMode !== 'off' ||
                walkablePaintTool !== 'off' ||
                foliageBrushMode !== 'off' ||
                waterBrushMode !== 'off' ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                ) : undefined,
              content: (
                <SceneTerrainPanel
                  mod={mod}
                  scene={scene}
                  hasTerrain={terrainInfo.hasTerrain}
                  terrainBrushMode={terrainBrushMode}
                  terrainBrushRadius={terrainBrushRadius}
                  terrainBrushStrength={terrainBrushStrength}
                  terrainBrushLayer={terrainBrushLayer}
                  terrainBrushProfile={terrainBrushProfile}
                  walkablePaintTool={walkablePaintTool}
                  walkableBrushRadius={walkableBrushRadius}
                  showWalkableOverlay={showWalkableOverlay}
                  showColliders={showColliders}
                  foliageBrushMode={foliageBrushMode}
                  foliageBrushRadius={foliageBrushRadius}
                  foliageBrushDensity={foliageBrushDensity}
                  foliageScaleMin={foliageScaleMin}
                  foliageScaleMax={foliageScaleMax}
                  foliageSelectedSpecies={foliageSelectedSpecies}
                  foliageCustomGltfUrls={effectiveFoliageCustomGltfUrls}
                  foliageSpeciesRules={foliageSpeciesRules}
                  foliageAntiClump={foliageAntiClump}
                  waterBrushMode={waterBrushMode}
                  waterBrushRadius={waterBrushRadius}
                  waterElevationMode={waterElevationMode}
                  waterFixedY={waterFixedY}
                  waterAutoCarve={waterAutoCarve}
                  waterCarveDepth={waterCarveDepth}
                  waterPaintBankSand={waterPaintBankSand}
                  waterRestoreTerrainOnErase={waterRestoreTerrainOnErase}
                  placementTool={placementTool}
                  continuousPlace={continuousPlace}
                  placementYawDeg={placementYawDeg}
                  brushCharId={resolvedBrushCharId}
                  brushNpcKind={brushNpcKind}
                  brushChestSilver={brushChestSilver}
                  brushPortalTargetId={resolvedBrushPortalTarget}
                  brushTriggerEventId={resolvedBrushTriggerEvent}
                  atmospherePanel={atmospherePanel}
                  lastNavStats={lastNavStats}
                  onActivateTerrainBrush={activateTerrainBrush}
                  onSetTerrainBrushMode={setTerrainBrushMode}
                  onSetTerrainBrushRadius={setTerrainBrushRadius}
                  onSetTerrainBrushStrength={setTerrainBrushStrength}
                  onSetTerrainBrushLayer={setTerrainBrushLayer}
                  onSetTerrainBrushProfile={setTerrainBrushProfile}
                  onApplyTerrainBrushPreset={(preset) => {
                    if (!sceneLoading && !terrainInfo.hasTerrain) {
                      const msg = tr('当前导入场景未检测到独立地形网格（室外地图与自定义场景支持地形雕琢与地表刷）');
                      pushToast(msg, 'warn');
                      return;
                    }
                    applyTerrainBrushPreset(preset);
                    editorLog(tr('已套用山地笔刷预设：{name}', { name: preset.name }), {
                      level: 'info',
                      source: 'Terrain',
                    });
                  }}
                  onSetTerrainTileRepeat={setTerrainTileRepeat}
                  onSetTerrainLayerTexture={(layerId, url) =>
                    setTerrainLayerTexture(layerId, url, terrainInfo.bounds)
                  }
                  onAddCustomTerrainLayer={(layer) =>
                    addCustomTerrainLayer(layer, terrainInfo.bounds)
                  }
                  onUpdateCustomTerrainLayer={updateCustomTerrainLayer}
                  onRemoveCustomTerrainLayer={removeCustomTerrainLayer}
                  onClearTerrainHeightEdits={() => {
                    clearTerrainHeightEdits();
                    editorLog(tr('已还原场景地形高度编辑'), { level: 'info', source: 'Terrain' });
                  }}
                  onClearTerrainPaintEdits={() => {
                    clearTerrainPaintEdits();
                    editorLog(tr('已清除地表材质涂刷'), { level: 'info', source: 'Terrain' });
                  }}
                  onClearAllTerrainEdits={() => {
                    clearAllTerrainEdits();
                    editorLog(tr('已重置全部地形编辑数据'), { level: 'warn', source: 'Terrain' });
                  }}
                  onSetShowWalkableOverlay={setShowWalkableOverlay}
                  onSetShowColliders={setShowColliders}
                  onSetWalkableAutoObstacles={setWalkableAutoObstacles}
                  onSetWalkablePaintTool={setWalkablePaintTool}
                  onSetWalkableBrushRadius={setWalkableBrushRadius}
                  onRefreshWalkableAndColliders={handleRefreshNavMesh}
                  onClearWalkableEdits={() => {
                    clearWalkableEdits();
                    editorLog(tr('已清空手绘可行走区格子'), { level: 'info', source: 'NavMesh' });
                  }}
                  onSetFoliageBrushMode={setFoliageBrushMode}
                  onSetFoliageBrushRadius={setFoliageBrushRadius}
                  onSetFoliageBrushDensity={setFoliageBrushDensity}
                  onSetFoliageScaleRange={setFoliageScaleRange}
                  onToggleFoliageSpecies={toggleFoliageSpecies}
                  onAddCustomFoliageModel={(gltfUrl) => {
                    const id = addCustomFoliageModel(gltfUrl);
                    if (id) {
                      if (foliageBrushMode === 'off') setFoliageBrushMode('scatter');
                      pushToast(tr('已添加自定义植被模型，可在视口直接散布'), 'success');
                      editorLog(tr('已添加自定义植被笔刷：{gltfUrl}', { gltfUrl }), {
                        level: 'info',
                        source: 'Terrain',
                      });
                    }
                  }}
                  onRemoveCustomFoliageModel={removeCustomFoliageModel}
                  onSetFoliageSpeciesRule={setFoliageSpeciesRule}
                  onResetFoliageSpeciesRule={resetFoliageSpeciesRule}
                  onSetFoliageAntiClump={setFoliageAntiClump}
                  onClearFoliage={() => {
                    clearFoliage();
                    editorLog(tr('已清空场景散布植被'), { level: 'info', source: 'Terrain' });
                  }}
                  onSetWaterBrushMode={setWaterBrushMode}
                  onSetWaterBrushRadius={setWaterBrushRadius}
                  onSetWaterBrushOptions={setWaterBrushOptions}
                  onUpdateSceneWaterProps={updateSceneWaterProps}
                  onClearSceneWater={() => {
                    clearSceneWater();
                    editorLog(tr('已清空场景绘制水体'), { level: 'info', source: 'Terrain' });
                  }}
                  onSetPlacementTool={setPlacementTool}
                  onSetContinuousPlace={setContinuousPlace}
                  onSetPlacementYawDeg={(deg) => {
                    setPlacementYawDeg(deg);
                    rendererRef.current?.setEditorPlacementRotationY(degToRad(deg));
                  }}
                  onSetBrushCharId={(nextId) => {
                    setBrushCharId(nextId);
                    if (placementTool?.kind === 'npc') {
                      setPlacementTool({ ...placementTool, characterId: nextId });
                    }
                  }}
                  onSetBrushNpcKind={(nextKind) => {
                    setBrushNpcKind(nextKind);
                    if (placementTool?.kind === 'npc') {
                      setPlacementTool({ ...placementTool, entityKind: nextKind });
                    }
                  }}
                  onSetBrushChestSilver={(nextSilver) => {
                    setBrushChestSilver(nextSilver);
                    if (placementTool?.kind === 'chest') {
                      setPlacementTool({ ...placementTool, silver: nextSilver });
                    }
                  }}
                  onSetBrushPortalTargetId={(nextTarget) => {
                    setBrushPortalTargetId(nextTarget);
                    if (placementTool?.kind === 'portal') {
                      setPlacementTool({ ...placementTool, targetSceneId: nextTarget });
                    }
                  }}
                  onSetBrushTriggerEventId={(nextEv) => {
                    setBrushTriggerEventId(nextEv);
                    if (placementTool?.kind === 'trigger') {
                      setPlacementTool({ ...placementTool, eventId: nextEv });
                    }
                  }}
                  onStampNpc={() => handleCreateAtPoint('npc', getViewportPoint())}
                  onStampChest={() => handleCreateAtPoint('chest', getViewportPoint())}
                  onStampPortal={() => handleCreateAtPoint('portal', getViewportPoint())}
                  onStampTrigger={() => handleCreateAtPoint('trigger', getViewportPoint())}
                  onPlaceAtCenter={placeAtViewportCenter}
                  onOpenBattlefieldEditor={() => {
                    setBattlefieldTargetMode('scene');
                    setActiveTab('battlefield');
                  }}
                />
              ),
            },
          ]}
        />
      </div>

      {/* Unity-style Bottom Status Bar */}
      <footer
        data-testid="scene-unity-statusbar"
        className="flex h-6 shrink-0 items-center justify-between gap-2 border-t border-stone-800 bg-stone-900 px-2.5 text-[10px] text-stone-400 select-none"
      >
        {/* Left: Latest Console Message (click to open Console tab) */}
        <button
          type="button"
          onClick={() => focusSceneDockPanel('console')}
          title={tr('点击打开日志控制台 (Console)')}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-stone-100"
        >
          {latestLog?.level === 'error' ? (
            <AlertCircle className="h-3 w-3 shrink-0 text-rose-400" />
          ) : latestLog?.level === 'warn' ? (
            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
          ) : (
            <CheckCircle2 className="h-3 w-3 shrink-0 text-sky-400" />
          )}
          <span className="truncate font-mono">
            {latestLog ? `[${latestLog.source}] ${latestLog.message}` : 'Ready'}
          </span>
        </button>

        {/* Right: Counters, Gizmo/Cam Readout, Unity Layout Preset Selector */}
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => focusSceneDockPanel('console')}
            className="flex items-center gap-1.5 font-mono tabular-nums hover:text-stone-200"
            title={tr('查看控制台日志统计')}
          >
            <span className={consoleCounts.warn > 0 ? 'text-amber-300' : 'text-stone-500'}>
              ! {consoleCounts.warn}
            </span>
            <span className={consoleCounts.error > 0 ? 'text-rose-300' : 'text-stone-500'}>
              × {consoleCounts.error}
            </span>
          </button>

          <span className="hidden h-3 w-px bg-stone-800 md:inline-block" />
          <span className="hidden font-mono text-stone-500 md:inline">
            {gizmoMode.toUpperCase()} · {gizmoSpace === 'world' ? 'Global' : 'Local'}
            {gridSnap ? ` · Snap ${gridSnapStep}m` : ''}
          </span>
          <span className="hidden font-mono text-stone-500 lg:inline">
            Cam {Math.round(cameraState?.flySpeed ?? 14)}m/s · FOV {Math.round(cameraState?.fov ?? 50)}°
          </span>

          {/* Unity Layout Preset Dropdown */}
          <div className="relative">
            <button
              type="button"
              data-testid="scene-layout-preset-btn"
              onClick={(e) => {
                e.stopPropagation();
                setLayoutMenuOpen((v) => !v);
              }}
              className="flex items-center gap-1 rounded border border-stone-700 bg-stone-950 px-1.5 py-0.2 text-[10px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
              title={tr('切换 Unity 工作区布局预设')}
            >
              <LayoutGrid className="h-2.5 w-2.5 text-amber-400" />
              <span>
                {tr('布局:')}{' '}
                {tr(
                  SCENE_LAYOUT_PRESETS.find((p) => p.id === activeLayoutPreset)?.label ??
                    'Unity 默认'
                )}
              </span>
            </button>
            {layoutMenuOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute right-0 bottom-full z-50 mb-1 w-60 rounded-lg border border-stone-700 bg-stone-900 p-1 shadow-2xl"
              >
                <div className="px-2 py-1 text-[10px] font-semibold text-stone-500">
                  {tr('Unity 工作区布局预设')}
                </div>
                {SCENE_LAYOUT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`layout-preset-${preset.id}`}
                    onClick={() => handleApplyLayoutPreset(preset.id)}
                    className={`flex w-full flex-col rounded-md px-2 py-1.5 text-left transition ${
                      activeLayoutPreset === preset.id
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-stone-200 hover:bg-stone-800'
                    }`}
                  >
                    <span className="text-[11px] font-semibold">{tr(preset.label)}</span>
                    <span className="text-[10px] text-stone-400">{tr(preset.description)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </footer>

      {previewPrefab && (
        <AssetDetailModal
          asset={{
            origin: 'builtin',
            key: `builtin:prefab:${previewPrefab.id}`,
            name: previewPrefab.name,
            subtitle: previewPrefab.sourceScene
              ? tr('来自 {sourceScene}', { sourceScene: previewPrefab.sourceScene })
              : previewPrefab.rawName,
            previewKind: 'model',
            modelPreset: previewPrefab.category === 'character' ? 'character' : 'prop',
            url: previewPrefab.gltfUrl,
            category: previewPrefab.category === 'character' ? 'character' : 'prop',
            format: 'glb',
            canCloneToLocal: !previewPrefab.gltfUrl.includes('#node='),
          }}
          onClose={() => setPreviewPrefab(null)}
          onUseBrush={() =>
            setPlacementTool({
              kind: 'prop',
              propKind: 'rock',
              gltfUrl: previewPrefab.gltfUrl,
              name: previewPrefab.name,
            })
          }
          onPlaceCenter={() =>
            addPropAt(
              'rock',
              getViewportPoint(),
              previewPrefab.gltfUrl,
              previewPrefab.name,
              degToRad(placementYawDeg)
            )
          }
        />
      )}

      <style>{`.inp{width:100%;border-radius:0.5rem;border:1px solid #44403c;background:#0c0a09;padding:0.35rem 0.5rem;color:#f5f5f4;font-size:12px;}`}</style>
    </div>
  );
};
