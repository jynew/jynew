import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Box,
  BoxSelect,
  Compass,
  Copy,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Footprints,
  Grid3X3,
  Layers,
  ListTree,
  Lock,
  MapPin,
  Maximize2,
  Mountain,
  Move,
  Package,
  Paintbrush,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlink,
  Unlock,
  Upload,
  UserPlus,
  X,
  Zap,
} from 'lucide-react';
import { loadBuiltinAssetCatalog } from '../../assets/builtinCatalog';
import { getFallbackPortraitUrl, getPortraitUrl } from '../../assets/jyx2Assets';
import {
  createSplitNode,
  createTabsNode,
  type DockNode,
} from '../../core/editor/dockLayout';
import {
  SCENE_PREFAB_CATEGORY_LABELS,
  type SceneObjectSummary,
  type ScenePrefabCategory,
  type ScenePrefabTemplate,
} from '../../core/editor/sceneAssetCatalog';
import {
  TERRAIN_LAYERS,
  type TerrainBrushMode,
} from '../../core/editor/terrainBrush';
import { sortScriptKeys } from '../../core/editor/scriptWorkspace';
import { isModelAssetFormat } from '../../core/mod/modProjectFormat';
import type {
  ModAssetCategory,
  SceneTheme,
  TerrainBounds,
} from '../../core/schema/modSchema';
import {
  SceneRenderer,
  type EditorMarqueeRect,
  type EditorPlacementGhostSpec,
  type ScreenLabelItem,
  type SelectedEditorTarget,
} from '../../engine/SceneRenderer';
import { setActiveModAssetContext } from '../../platform/localWorkspace';
import {
  editorTargetKey,
  useEditorStore,
  type EditorPlacementTool,
} from '../../store/editorStore';
import { useGameStore } from '../../store/gameStore';
import {
  getAllAssetCollections,
  getBuiltinAssetCollection,
} from '../../core/mod/assetUsage';
import {
  AssetDetailModal,
  getCollectionBadgeClass,
} from './AssetDetailModal';
import {
  AudioAssetField,
  Model3DThumbnail,
} from './AssetPreviewWidgets';
import { DockWorkspace } from './DockWorkspace';
import { ModelAssetLibrary, ModelSelectorField } from './ModelAssetLibrary';

const SCENE_DEFAULT_DOCK_LAYOUT: DockNode = createSplitNode(
  'scene_root_split',
  'horizontal',
  [
    createTabsNode('scene_left', ['palette'], 'palette'),
    createTabsNode('scene_center', ['viewport'], 'viewport'),
    createTabsNode('scene_right', ['inspector'], 'inspector'),
  ],
  [0.22, 0.55, 0.23]
);

const THEMES: SceneTheme[] = [
  'village',
  'bamboo',
  'manor',
  'world',
  'altar',
  'snow',
  'night_inn',
];

function getToolPreviewColor(tool: EditorPlacementTool | null): number {
  if (!tool) return 0xf59e0b;
  if (tool.kind === 'npc') return 0x38bdf8;
  if (tool.kind === 'chest') return 0xf59e0b;
  if (tool.kind === 'portal') return 0x22d3ee;
  if (tool.kind === 'trigger') return 0xa855f7;
  if (tool.kind === 'spawn') return 0x10b981;
  return 0xfbbf24;
}

function describePlacementTool(tool: EditorPlacementTool): string {
  if (tool.kind === 'prop') {
    if (tool.name) return `3D 素材：${tool.name}`;
    return `3D 素材：${tool.propKind}`;
  }
  if (tool.kind === 'npc') return 'NPC 实体';
  if (tool.kind === 'chest') return '宝箱';
  if (tool.kind === 'portal') return '场景传送点';
  if (tool.kind === 'trigger') return '区域触发器';
  return '玩家出生点';
}

function radToDeg(rad: number): number {
  return Math.round((rad * 180) / Math.PI);
}

function degToRad(deg: number): number {
  return Number(((deg * Math.PI) / 180).toFixed(3));
}

export const SceneEditorPanel: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<SceneRenderer | null>(null);
  const [sceneLoading, setSceneLoading] = useState(false);
  const [gridSnap, setGridSnap] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [allowSceneNodes, setAllowSceneNodes] = useState(true);
  const [sceneTypeFilter, setSceneTypeFilter] = useState<'all' | 'explore' | 'battle'>('all');
  const [leftTab, setLeftTab] = useState<'place' | 'models' | 'outliner'>('place');
  const [uniformPropScale, setUniformPropScale] = useState(false);
  const [screenLabels, setScreenLabels] = useState<ScreenLabelItem[]>([]);
  const [outlinerQuery, setOutlinerQuery] = useState('');
  const [outlinerFilter, setOutlinerFilter] = useState<
    'all' | 'npc' | 'chest' | 'portal' | 'trigger' | 'prop' | 'sceneNode' | 'sceneObj'
  >('all');
  const [scenePrefabs, setScenePrefabs] = useState<ScenePrefabTemplate[]>([]);
  const [builtinPrefabs, setBuiltinPrefabs] = useState<ScenePrefabTemplate[]>([]);
  const [sceneObjects, setSceneObjects] = useState<SceneObjectSummary[]>([]);
  const [prefabSourceTab, setPrefabSourceTab] = useState<'scene' | 'builtin'>('scene');
  const [prefabCatFilter, setPrefabCatFilter] = useState<'all' | ScenePrefabCategory>('all');
  const [prefabCollectionFilter, setPrefabCollectionFilter] = useState<string>('ALL');
  const [prefabQuery, setPrefabQuery] = useState('');
  const [previewPrefab, setPreviewPrefab] = useState<ScenePrefabTemplate | null>(null);
  const [placementYawDeg, setPlacementYawDeg] = useState(0);
  const [marqueeRect, setMarqueeRect] = useState<EditorMarqueeRect | null>(null);
  const [customNudge, setCustomNudge] = useState({ x: 0, y: 0, z: 0 });
  const [terrainInfo, setTerrainInfo] = useState<{
    hasTerrain: boolean;
    bounds: TerrainBounds | null;
  }>({ hasTerrain: true, bounds: null });

  const [brushCharId, setBrushCharId] = useState('');
  const [brushNpcKind, setBrushNpcKind] = useState<'npc' | 'bed' | 'object'>('npc');
  const [brushChestSilver, setBrushChestSilver] = useState(100);
  const [brushPortalTargetId, setBrushPortalTargetId] = useState('');
  const [brushTriggerEventId, setBrushTriggerEventId] = useState('');

  const [atmo, setAtmo] = useState({
    sunElevation: 38,
    exposure: 1.0,
    bloomStrength: 0.0,
    fogDensity: 0.0,
  });

  const {
    mod,
    activeProject,
    selectedSceneId,
    selectedTarget,
    selectedTargets,
    gizmoMode,
    walkablePaintTool,
    walkableBrushRadius,
    showWalkableOverlay,
    showColliders,
    terrainBrushMode,
    terrainBrushRadius,
    terrainBrushStrength,
    terrainBrushLayer,
    placementTool,
    continuousPlace,
    setSelectedSceneId,
    setSelectedTarget,
    setSelectedTargets,
    toggleSelectedTarget,
    addSelectedTargets,
    clearSelection,
    setGizmoMode,
    setWalkablePaintTool,
    setWalkableBrushRadius,
    setShowWalkableOverlay,
    setShowColliders,
    setTerrainBrushMode,
    setTerrainBrushRadius,
    setTerrainBrushStrength,
    setTerrainBrushLayer,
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
    paintWalkableAt,
    clearWalkableEdits,
    setWalkableAutoObstacles,
    paintTerrainAt,
    setTerrainTileRepeat,
    clearTerrainHeightEdits,
    clearTerrainPaintEdits,
    clearAllTerrainEdits,
    createNewScene,
    createNewBattleScene,
    extractBattleScenesFromBattles,
    duplicateScene,
    deleteScene,
    placeEntityAt,
    addPropAt,
    addNpcToScene,
    addChestToScene,
    addPortalToScene,
    addTriggerToScene,
    createQuickLuaScriptForNpc,
    updateSceneNodeOverride,
    resetSceneNodeOverride,
    detachBakedEntity,
  } = useEditorStore();
  const { pushToast } = useGameStore();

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
    paintTerrainAt,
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
    paintTerrainAt,
    pushToast,
  };

  const selectedTargetRef = useRef(selectedTarget);
  selectedTargetRef.current = selectedTarget;
  const selectedTargetsRef = useRef(selectedTargets);
  selectedTargetsRef.current = selectedTargets;

  const lastLoadedSceneKeyRef = useRef<string | null>(null);

  useEffect(() => {
    void loadBuiltinAssetCatalog().then((cat) => setBuiltinPrefabs(cat.prefabs));
  }, []);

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
      onEditorPlaceAt: (pos, rotY) => callbacksRef.current.placeEntityAt(pos, rotY),
      onEditorCancelPlace: () => callbacksRef.current.setPlacementTool(null),
      onEditorPaintWalkable: (pos) => callbacksRef.current.paintWalkableAt(pos),
      onEditorPaintTerrain: (pos, phase) => {
        const info = renderer.getEditorTerrainInfo();
        if (!info.hasTerrain) return;
        const updated = callbacksRef.current.paintTerrainAt(pos, phase, info.bounds);
        renderer.applyEditorTerrainEdits(updated);
      },
      onEditorModelError: (_entityKey, url, msg) =>
        callbacksRef.current.pushToast(`3D 模型加载失败 (${url}): ${msg}`, 'warn'),
      onScreenLabels: (items) => setScreenLabels(items),
      onSceneLoading: (loading) => {
        setSceneLoading(loading);
        if (!loading) {
          setScenePrefabs(renderer.getCurrentSceneAssetTemplates());
          setSceneObjects(renderer.listCurrentSceneObjects());
          setTerrainInfo(renderer.getEditorTerrainInfo());
          renderer.refreshEditorWalkableAndColliders();
        }
      },
    });
    renderer.setMode('editor');
    rendererRef.current = renderer;
    return () => {
      lastLoadedSceneKeyRef.current = null;
      setSceneLoading(false);
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !scene) return;
    setActiveModAssetContext(activeProject, mod.meta.id);
    renderer.setCharacterCatalog(
      mod.characters.map((c) => ({
        id: c.id,
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      }))
    );
    const protDef = mod.characters.find((c) => c.id === mod.protagonistId);
    const loadKey = `${scene.id}|${scene.sceneGltfUrl ?? ''}|${scene.sceneMetaUrl ?? ''}|${scene.groundSize}|${scene.isWorldMap}`;
    if (lastLoadedSceneKeyRef.current !== loadKey) {
      lastLoadedSceneKeyRef.current = loadKey;
      setScenePrefabs([]);
      setSceneObjects([]);
      renderer.loadScene(scene, protDef?.modelStyle ?? 'hero', protDef?.gltfUrl);
      renderer.setMode('editor');
    } else if (!renderer.isEditorDragging()) {
      renderer.syncEditorEntities(scene);
      if (scene.sceneGltfUrl) {
        setSceneObjects(renderer.listCurrentSceneObjects());
      }
    }
    if (!renderer.isEditorDragging()) {
      renderer.setEditorSelectionTargets(selectedTargetsRef.current);
    }
    renderer.setEditorPaintActive(false);
    renderer.setEditorBattleGridVisible(false);
    renderer.setEditorWalkablePaintMode(walkablePaintTool, walkableBrushRadius);
    renderer.setEditorWalkableVisualOptions(showWalkableOverlay, showColliders);
    renderer.setEditorTerrainBrush(terrainBrushMode, terrainBrushRadius);
    renderer.setEditorPlaceActive(Boolean(placementTool));
    renderer.setEditorPlacePreviewColor(getToolPreviewColor(placementTool));
  }, [scene, mod.characters, mod.protagonistId, mod.meta.id, activeProject]);

  useEffect(() => {
    rendererRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    if (!rendererRef.current || rendererRef.current.isEditorDragging()) return;
    rendererRef.current.setEditorSelectionTargets(selectedTargets);
  }, [selectedTargets]);

  useEffect(() => {
    rendererRef.current?.setEditorWalkablePaintMode(walkablePaintTool, walkableBrushRadius);
  }, [walkablePaintTool, walkableBrushRadius]);

  useEffect(() => {
    rendererRef.current?.setEditorTerrainBrush(terrainBrushMode, terrainBrushRadius);
  }, [terrainBrushMode, terrainBrushRadius]);

  useEffect(() => {
    rendererRef.current?.setEditorWalkableVisualOptions(showWalkableOverlay, showColliders);
  }, [showWalkableOverlay, showColliders]);

  useEffect(() => {
    rendererRef.current?.setEditorAllowSceneNodes(allowSceneNodes);
  }, [allowSceneNodes]);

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
    } else {
      spec = { kind: 'spawn', colorHex };
    }
    renderer.setEditorPlacementGhost(spec);
    renderer.setEditorPlacementRotationY(degToRad(placementYawDeg));
  }, [placementTool, mod.characters, placementYawDeg]);

  useEffect(() => {
    if (!scene) return;
    if (sceneTypeFilter === 'battle' && !scene.isBattleScene) {
      setSceneTypeFilter('all');
    } else if (sceneTypeFilter === 'explore' && scene.isBattleScene) {
      setSceneTypeFilter('all');
    }
  }, [scene?.id]);

  useEffect(() => {
    rendererRef.current?.setGridSnap(gridSnap);
  }, [gridSnap]);

  const handleDuplicateSelected = () => {
    const targets = selectedTargetsRef.current;
    const nodeTargets = targets.filter((t) => t.kind === 'sceneNode');
    if (nodeTargets.length > 0) {
      const posMap: Record<string, { x: number; y: number; z: number }> = {};
      for (const nt of nodeTargets) {
        const wp = rendererRef.current?.getSceneNodeWorldPosition(nt.id);
        if (wp) posMap[nt.id] = wp;
      }
      duplicateSelectedEntity(posMap);
      return;
    }
    duplicateSelectedEntity();
  };

  const handleNudgeSelected = (delta: { x: number; y: number; z: number }) => {
    if (delta.x === 0 && delta.y === 0 && delta.z === 0) return;
    const nodePaths = selectedTargetsRef.current
      .filter((t) => t.kind === 'sceneNode')
      .map((t) => t.id);
    const nodeMap =
      nodePaths.length > 0
        ? rendererRef.current?.getSceneNodeCurrentTransforms(nodePaths, delta)
        : undefined;
    nudgeSelectedEntities(delta, nodeMap);
  };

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
        setTerrainBrushRadius(terrainBrushRadius + (k === '[' ? -1 : 1));
        return;
      }
      if (k === 'w') setGizmoMode('translate');
      else if (k === 'e') setGizmoMode('rotate');
      else if (k === 'r') setGizmoMode('scale');
      else if (k === 'f') rendererRef.current?.focusSelection();
      else if (k === 'delete' || k === 'backspace') deleteSelectedEntity();
      else if (e.key === 'Escape') {
        if (placementTool) setPlacementTool(null);
        else if (walkablePaintTool !== 'off') setWalkablePaintTool('off');
        else if (terrainBrushMode !== 'off') setTerrainBrushMode('off');
        else clearSelection();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    setGizmoMode,
    deleteSelectedEntity,
    duplicateSelectedEntity,
    placementTool,
    setPlacementTool,
    walkablePaintTool,
    setWalkablePaintTool,
    terrainBrushMode,
    terrainBrushRadius,
    setTerrainBrushMode,
    setTerrainBrushRadius,
    clearSelection,
  ]);

  if (!scene) return null;

  const selectedProp =
    selectedTarget?.kind === 'prop'
      ? scene.props.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedNpc =
    selectedTarget?.kind === 'npc'
      ? scene.npcs.find((n) => n.id === selectedTarget.id)
      : undefined;
  const selectedChest =
    selectedTarget?.kind === 'chest'
      ? scene.chests.find((c) => c.id === selectedTarget.id)
      : undefined;
  const selectedPortal =
    selectedTarget?.kind === 'portal'
      ? scene.portals.find((p) => p.id === selectedTarget.id)
      : undefined;
  const selectedTrigger =
    selectedTarget?.kind === 'trigger'
      ? scene.triggers.find((t) => t.id === selectedTarget.id)
      : undefined;
  const isSpawnSelected = selectedTarget?.kind === 'spawn';
  const selectedSceneNodePath =
    selectedTarget?.kind === 'sceneNode' ? selectedTarget.id : undefined;
  const selectedSceneNodeOverride = selectedSceneNodePath
    ? scene.sceneNodeOverrides?.[selectedSceneNodePath]
    : undefined;
  const selectedSceneNodeLiveTransform = selectedSceneNodePath
    ? rendererRef.current?.getSceneNodeTransform(selectedSceneNodePath) ?? null
    : null;

  const getViewportPoint = () =>
    rendererRef.current?.getEditorTargetPoint() ?? {
      x: scene.spawnPoint.x,
      y: scene.spawnPoint.y,
      z: scene.spawnPoint.z,
    };

  const isMultiSelected = selectedTargets.length > 1;
  const selectedKeySet = new Set(selectedTargets.map(editorTargetKey));
  const isTargetSelected = (t: SelectedEditorTarget) => selectedKeySet.has(editorTargetKey(t));
  const handleSelectClick = (e: React.MouseEvent, t: SelectedEditorTarget) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      toggleSelectedTarget(t);
    } else {
      setSelectedTarget(t);
    }
  };

  const describeTarget = (t: SelectedEditorTarget): { tag: string; label: string } => {
    if (t.kind === 'prop') {
      const p = scene.props.find((x) => x.id === t.id);
      return { tag: '摆件', label: p?.name ?? t.id };
    }
    if (t.kind === 'npc') {
      const n = scene.npcs.find((x) => x.id === t.id);
      const ch = n ? mod.characters.find((c) => c.id === n.characterId) : undefined;
      return { tag: 'NPC', label: n?.displayName || ch?.name || t.id };
    }
    if (t.kind === 'chest') {
      const c = scene.chests.find((x) => x.id === t.id);
      return { tag: '宝箱', label: c?.name ?? t.id };
    }
    if (t.kind === 'portal') {
      const p = scene.portals.find((x) => x.id === t.id);
      return { tag: '传送', label: p?.label ?? t.id };
    }
    if (t.kind === 'trigger') {
      const tr = scene.triggers.find((x) => x.id === t.id);
      return { tag: '触发', label: tr?.name ?? t.id };
    }
    if (t.kind === 'spawn') {
      return { tag: '出生点', label: '玩家出生点' };
    }
    const seg = t.id.split('/').pop() || t.id;
    return { tag: '实景', label: seg };
  };

  const walkableCellsCount = Object.keys(scene.walkableArea?.cells ?? {}).length;
  const walkableAutoObstacles = scene.walkableArea?.autoUpdateFromObstacles ?? true;
  const terrainHeightCount = Object.keys(scene.terrainEdits?.heightDeltas ?? {}).length;
  const terrainSplatCount = Object.keys(scene.terrainEdits?.splatWeights ?? {}).length;
  const terrainTileRepeat = scene.terrainEdits?.tileRepeat ?? 10;

  const activateTerrainBrush = (mode: TerrainBrushMode) => {
    const next = terrainBrushMode === mode ? 'off' : mode;
    if (next !== 'off' && !sceneLoading && !terrainInfo.hasTerrain) {
      pushToast(
        '当前导入场景未检测到独立地形网格（室外地图与自定义场景支持地形雕琢与地表刷）',
        'warn'
      );
      return;
    }
    setTerrainBrushMode(next);
  };

  const snapSelectedToGround = () => {
    const targets = selectedTargets.length > 0 ? selectedTargets : selectedTarget ? [selectedTarget] : [];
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
        } else if (t.kind === 'spawn') {
          sc.spawnPoint.y = renderer.sampleGroundHeight(sc.spawnPoint.x, sc.spawnPoint.z);
        }
      }
    });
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

  const handleApplyAssetToSelected = (assetPath: string, _cat: ModAssetCategory) => {
    if (!selectedTarget) return;
    if (selectedTarget.kind === 'prop') {
      mutateMod((d) => {
        const p = d.scenes
          .find((s) => s.id === scene.id)
          ?.props.find((x) => x.id === selectedTarget.id);
        if (p) p.gltfUrl = assetPath;
      });
      pushToast('已应用外部模型到选中摆件', 'success');
    } else if (selectedTarget.kind === 'npc') {
      mutateMod((d) => {
        const n = d.scenes
          .find((s) => s.id === scene.id)
          ?.npcs.find((x) => x.id === selectedTarget.id);
        if (n) n.gltfUrl = assetPath;
      });
      pushToast('已应用外部模型到选中 NPC', 'success');
    } else if (selectedTarget.kind === 'chest') {
      mutateMod((d) => {
        const c = d.scenes
          .find((s) => s.id === scene.id)
          ?.chests.find((x) => x.id === selectedTarget.id);
        if (c) c.gltfUrl = assetPath;
      });
      pushToast('已应用外部模型到选中宝箱', 'success');
    }
  };

  const normalizeSelectedPropScale = () => {
    if (!selectedProp) return;
    const bounds = rendererRef.current?.getSelectedEntityBounds();
    if (!bounds || bounds.maxDim <= 0.001) return;
    const factor = 2 / bounds.maxDim;
    mutateMod((d) => {
      const p = d.scenes
        .find((s) => s.id === scene.id)
        ?.props.find((x) => x.id === selectedProp.id);
      if (!p) return;
      p.scale = {
        x: Number((p.scale.x * factor).toFixed(2)),
        y: Number((p.scale.y * factor).toFixed(2)),
        z: Number((p.scale.z * factor).toFixed(2)),
      };
    });
  };

  const queryLower = outlinerQuery.trim().toLowerCase();
  const matchQuery = (txt: string) => !queryLower || txt.toLowerCase().includes(queryLower);

  const selectedNpcCharacter = selectedNpc
    ? mod.characters.find((c) => c.id === selectedNpc.characterId)
    : undefined;

  const sceneNodeOverrideEntries = Object.entries(scene.sceneNodeOverrides ?? {});
  const totalOutlinerCount =
    scene.npcs.length +
    scene.chests.length +
    scene.portals.length +
    scene.triggers.length +
    scene.props.length +
    sceneNodeOverrideEntries.length +
    1;

  const selectedSummaryLabel = selectedProp
    ? selectedProp.name
    : selectedNpc
      ? selectedNpc.displayName || selectedNpcCharacter?.name || selectedNpc.id
      : selectedChest
        ? selectedChest.name
        : null;

  const palettePanel = (
      <div className="flex h-full w-full flex-col bg-stone-900/95">
        <div className="border-b border-stone-800 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-400">
              3D 场景 ({mod.scenes.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setSceneTypeFilter('all');
                  createNewScene();
                }}
                title="新建 3D 探索场景"
                className="flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
              >
                <Plus className="h-3 w-3" /> 探索
              </button>
              <button
                type="button"
                onClick={() => {
                  setSceneTypeFilter('all');
                  createNewBattleScene();
                }}
                title="新建 3D 战斗场景"
                className="flex items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[11px] text-rose-300 hover:bg-rose-500/30"
              >
                <Plus className="h-3 w-3" /> 战斗
              </button>
              <button
                type="button"
                onClick={() => duplicateScene(scene.id)}
                title="复制当前场景"
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
              >
                <Copy className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={mod.scenes.length <= 1}
                onClick={() => deleteScene(scene.id)}
                title="删除当前场景"
                className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-400 hover:border-red-500 hover:text-red-300 disabled:opacity-35"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
          {(() => {
            const battleScenesCount = mod.scenes.filter((s) => s.isBattleScene).length;
            const exploreScenesCount = mod.scenes.length - battleScenesCount;
            const filteredScenes = mod.scenes.filter((s) =>
              sceneTypeFilter === 'battle'
                ? Boolean(s.isBattleScene)
                : sceneTypeFilter === 'explore'
                  ? !s.isBattleScene
                  : true
            );
            const extractableArenaCount = new Set(
              mod.battles
                .map((b) => b.battleSceneGltfUrl?.trim())
                .filter((u): u is string => Boolean(u))
            ).size;
            return (
              <>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-stone-950/70 p-0.5 text-[10px]">
                  {(
                    [
                      ['all', `全部 ${mod.scenes.length}`],
                      ['explore', `探索 ${exploreScenesCount}`],
                      ['battle', `战斗 ${battleScenesCount}`],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      data-testid={`scene-filter-${val}`}
                      onClick={() => {
                        setSceneTypeFilter(val);
                        if (val === 'battle' && !scene.isBattleScene) {
                          const firstBattle = mod.scenes.find((s) => s.isBattleScene);
                          if (firstBattle) setSelectedSceneId(firstBattle.id);
                        } else if (val === 'explore' && scene.isBattleScene) {
                          const firstExplore = mod.scenes.find((s) => !s.isBattleScene);
                          if (firstExplore) setSelectedSceneId(firstExplore.id);
                        }
                      }}
                      className={`rounded py-0.5 transition ${
                        sceneTypeFilter === val
                          ? 'bg-stone-800 font-bold text-amber-200'
                          : 'text-stone-400 hover:text-stone-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <select
                  value={filteredScenes.some((s) => s.id === scene.id) ? scene.id : (filteredScenes[0]?.id ?? scene.id)}
                  onChange={(e) => setSelectedSceneId(e.target.value)}
                  className="w-full rounded-lg border border-stone-700 bg-stone-950 px-2.5 py-1.5 text-xs text-stone-100"
                >
                  {filteredScenes.length === 0 ? (
                    <option value={scene.id}>（当前分类暂无场景）</option>
                  ) : (
                    filteredScenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.isBattleScene ? '[战斗] ' : s.isWorldMap ? '[大地图] ' : ''}
                        {s.name} ({s.id}){s.id === mod.startSceneId ? ' [初始]' : ''}
                      </option>
                    ))
                  )}
                </select>
                {extractableArenaCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const count = extractBattleScenesFromBattles();
                      if (count > 0) {
                        setSceneTypeFilter('battle');
                        pushToast(`已从战斗配置提取 ${count} 个 3D 战斗场景，可直接进行 3D 地编`, 'success');
                      }
                    }}
                    className="w-full rounded-lg border border-rose-500/40 bg-rose-950/35 px-2 py-1 text-[11px] text-rose-200 transition hover:bg-rose-900/45"
                  >
                    提取战斗 3D 场景入库 ({extractableArenaCount})
                  </button>
                )}
              </>
            );
          })()}
        </div>

        {/* Left Mode Switcher Tabs */}
        <div className="grid grid-cols-3 border-b border-stone-800 bg-stone-950/60 p-1 text-[11px]">
          <button
            onClick={() => setLeftTab('place')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
              leftTab === 'place'
                ? 'bg-amber-500 font-bold text-stone-950'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <Paintbrush className="h-3 w-3" /> 摆放组件
          </button>
          <button
            onClick={() => setLeftTab('models')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
              leftTab === 'models'
                ? 'bg-amber-500 font-bold text-stone-950'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <Upload className="h-3 w-3" /> 模型 (
            {(mod.assets ?? []).filter((a) => isModelAssetFormat(a.format)).length})
          </button>
          <button
            onClick={() => setLeftTab('outliner')}
            className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
              leftTab === 'outliner'
                ? 'bg-amber-500 font-bold text-stone-950'
                : 'text-stone-400 hover:text-stone-100'
            }`}
          >
            <ListTree className="h-3 w-3" /> 大纲 ({totalOutlinerCount})
          </button>
        </div>

        {/* Tab 1: Entity & Prop Placement Brushes */}
        {leftTab === 'place' && (
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-300">交互实体画笔</span>
              <label className="flex cursor-pointer items-center gap-1 text-[11px] text-stone-400">
                <input
                  type="checkbox"
                  checked={continuousPlace}
                  onChange={(e) => setContinuousPlace(e.target.checked)}
                  className="accent-amber-400"
                />
                连续放置
              </label>
            </div>

            <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/70 p-2 text-[11px]">
              <div className="flex items-center gap-1">
                <select
                  value={resolvedBrushCharId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBrushCharId(nextId);
                    if (placementTool?.kind === 'npc') {
                      setPlacementTool({ ...placementTool, characterId: nextId });
                    }
                  }}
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
                  onChange={(e) => {
                    const nextKind = e.target.value as 'npc' | 'bed' | 'object';
                    setBrushNpcKind(nextKind);
                    if (placementTool?.kind === 'npc') {
                      setPlacementTool({ ...placementTool, entityKind: nextKind });
                    }
                  }}
                  className="rounded border border-stone-800 bg-stone-900 px-1 py-1 text-stone-300"
                >
                  <option value="npc">NPC</option>
                  <option value="bed">床榻</option>
                  <option value="object">碑石</option>
                </select>
                <button
                  onClick={() =>
                    setPlacementTool(
                      placementTool?.kind === 'npc'
                        ? null
                        : {
                            kind: 'npc',
                            characterId: resolvedBrushCharId,
                            entityKind: brushNpcKind,
                          }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'npc'
                      ? 'border-sky-400 bg-sky-500 text-stone-950 font-bold'
                      : 'border-sky-700/60 bg-sky-950/60 text-sky-200 hover:bg-sky-900/60'
                  }`}
                >
                  <UserPlus className="h-3 w-3" /> 摆NPC
                </button>
                <button
                  title="立即在视口中心生成 NPC"
                  onClick={() =>
                    addNpcToScene(resolvedBrushCharId, getViewportPoint(), {
                      entityKind: brushNpcKind,
                    })
                  }
                  className="rounded border border-sky-800 bg-stone-900 p-1 text-sky-300 hover:bg-sky-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <input
                  type="number"
                  value={brushChestSilver}
                  onChange={(e) => {
                    const nextSilver = Number(e.target.value) || 0;
                    setBrushChestSilver(nextSilver);
                    if (placementTool?.kind === 'chest') {
                      setPlacementTool({ ...placementTool, silver: nextSilver });
                    }
                  }}
                  title="宝箱默认银两"
                  className="w-12 rounded border border-stone-800 bg-stone-900 px-1 py-1 text-center text-stone-200"
                />
                <button
                  onClick={() =>
                    setPlacementTool(
                      placementTool?.kind === 'chest'
                        ? null
                        : { kind: 'chest', silver: brushChestSilver }
                    )
                  }
                  className={`flex flex-1 items-center justify-center gap-1 rounded border py-1 font-medium ${
                    placementTool?.kind === 'chest'
                      ? 'border-amber-400 bg-amber-500 text-stone-950 font-bold'
                      : 'border-amber-700/60 bg-amber-950/60 text-amber-200 hover:bg-amber-900/60'
                  }`}
                >
                  <Package className="h-3 w-3" /> 放宝箱
                </button>
                <button
                  title="立即在视口中心放置宝箱"
                  onClick={() => addChestToScene(getViewportPoint(), { silver: brushChestSilver })}
                  className="rounded border border-amber-800 bg-stone-900 p-1 text-amber-300 hover:bg-amber-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <button
                  onClick={() =>
                    setPlacementTool(placementTool?.kind === 'spawn' ? null : { kind: 'spawn' })
                  }
                  className={`flex items-center justify-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'spawn'
                      ? 'border-emerald-400 bg-emerald-500 text-stone-950 font-bold'
                      : 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200 hover:bg-emerald-900/60'
                  }`}
                >
                  <MapPin className="h-3 w-3" /> 出生点
                </button>
              </div>

              <div className="flex items-center gap-1">
                <select
                  value={resolvedBrushPortalTarget}
                  onChange={(e) => {
                    const nextTarget = e.target.value;
                    setBrushPortalTargetId(nextTarget);
                    if (placementTool?.kind === 'portal') {
                      setPlacementTool({ ...placementTool, targetSceneId: nextTarget });
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
                >
                  {mod.scenes.map((s) => (
                    <option key={s.id} value={s.id}>
                      → {s.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() =>
                    setPlacementTool(
                      placementTool?.kind === 'portal'
                        ? null
                        : { kind: 'portal', targetSceneId: resolvedBrushPortalTarget }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'portal'
                      ? 'border-cyan-400 bg-cyan-500 text-stone-950 font-bold'
                      : 'border-cyan-700/60 bg-cyan-950/60 text-cyan-200 hover:bg-cyan-900/60'
                  }`}
                >
                  <Compass className="h-3 w-3" /> 传送点
                </button>
                <button
                  title="立即在视口中心放置传送点"
                  onClick={() => addPortalToScene(resolvedBrushPortalTarget, getViewportPoint())}
                  className="rounded border border-cyan-800 bg-stone-900 p-1 text-cyan-300 hover:bg-cyan-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              <div className="flex items-center gap-1">
                <select
                  value={resolvedBrushTriggerEvent}
                  onChange={(e) => {
                    const nextEv = e.target.value;
                    setBrushTriggerEventId(nextEv);
                    if (placementTool?.kind === 'trigger') {
                      setPlacementTool({ ...placementTool, eventId: nextEv });
                    }
                  }}
                  className="min-w-0 flex-1 rounded border border-stone-800 bg-stone-900 px-1.5 py-1 text-stone-200"
                >
                  <option value="">（自动新建事件）</option>
                  {mod.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() =>
                    setPlacementTool(
                      placementTool?.kind === 'trigger'
                        ? null
                        : { kind: 'trigger', eventId: resolvedBrushTriggerEvent }
                    )
                  }
                  className={`flex shrink-0 items-center gap-1 rounded border px-2 py-1 font-medium ${
                    placementTool?.kind === 'trigger'
                      ? 'border-purple-400 bg-purple-500 text-stone-950 font-bold'
                      : 'border-purple-700/60 bg-purple-950/60 text-purple-200 hover:bg-purple-900/60'
                  }`}
                >
                  <Zap className="h-3 w-3" /> 触发器
                </button>
                <button
                  title="立即在视口中心放置触发器"
                  onClick={() => addTriggerToScene(resolvedBrushTriggerEvent, getViewportPoint())}
                  className="rounded border border-purple-800 bg-stone-900 p-1 text-purple-300 hover:bg-purple-900/50"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-stone-400">
                <span>已有 3D 素材库（点击画笔 / + 放中心）</span>
              </div>
              {placementTool && (
                <button
                  onClick={placeAtViewportCenter}
                  className="mb-1.5 w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
                >
                  把当前画笔【{describePlacementTool(placementTool)}】放到视口中心
                </button>
              )}

              {(() => {
                const effSource =
                  scene.sceneGltfUrl && scenePrefabs.length > 0 ? prefabSourceTab : 'builtin';
                const sourceList = effSource === 'scene' ? scenePrefabs : builtinPrefabs;
                const allCols = getAllAssetCollections(mod);
                const q = prefabQuery.trim().toLowerCase();
                const filteredPrefabs = sourceList.filter((item) => {
                  if (prefabCatFilter !== 'all' && item.category !== prefabCatFilter) return false;
                  const itemCol = getBuiltinAssetCollection(mod, `builtin:prefab:${item.id}`);
                  if (prefabCollectionFilter !== 'ALL' && itemCol !== prefabCollectionFilter) {
                    return false;
                  }
                  if (
                    q &&
                    !`${item.name} ${item.rawName} ${item.sourceScene ?? ''} ${itemCol}`.toLowerCase().includes(q)
                  ) {
                    return false;
                  }
                  return true;
                });
                const shownPrefabs = filteredPrefabs.slice(0, 80);
                return (
                  <div className="space-y-1.5">
                    {scene.sceneGltfUrl && (
                      <div className="grid grid-cols-2 gap-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setPrefabSourceTab('scene')}
                          className={`rounded border py-1 ${
                            effSource === 'scene'
                              ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                              : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          当前场景 ({scenePrefabs.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrefabSourceTab('builtin')}
                          className={`rounded border py-1 ${
                            effSource === 'builtin'
                              ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-200'
                              : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          全部内置素材 ({builtinPrefabs.length})
                        </button>
                      </div>
                    )}

                    <div className="relative">
                      <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
                      <input
                        value={prefabQuery}
                        onChange={(e) => setPrefabQuery(e.target.value)}
                        placeholder="搜索墙体、门窗、桌椅、书架、树花..."
                        className="w-full rounded border border-stone-800 bg-stone-950 py-1 pr-2 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setPrefabCollectionFilter('ALL')}
                        className={`rounded-full border px-1.5 py-0.5 ${
                          prefabCollectionFilter === 'ALL'
                            ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                            : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                        }`}
                      >
                        全部集合
                      </button>
                      {allCols.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setPrefabCollectionFilter(c)}
                          className={`rounded-full border px-1.5 py-0.5 ${
                            prefabCollectionFilter === c
                              ? getCollectionBadgeClass(c)
                              : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {(
                        [
                          ['all', '全部'],
                          ['arch', SCENE_PREFAB_CATEGORY_LABELS.arch],
                          ['furniture', SCENE_PREFAB_CATEGORY_LABELS.furniture],
                          ['nature', SCENE_PREFAB_CATEGORY_LABELS.nature],
                          ['decor', SCENE_PREFAB_CATEGORY_LABELS.decor],
                          ...(effSource === 'builtin'
                            ? ([['character', SCENE_PREFAB_CATEGORY_LABELS.character]] as const)
                            : []),
                        ] as const
                      ).map(([catKey, catLbl]) => (
                        <button
                          key={catKey}
                          type="button"
                          onClick={() => setPrefabCatFilter(catKey)}
                          className={`rounded border px-1.5 py-0.5 ${
                            prefabCatFilter === catKey
                              ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                              : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                          }`}
                        >
                          {catLbl}
                        </button>
                      ))}
                    </div>

                    {shownPrefabs.length === 0 ? (
                      <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-3 text-center text-[11px] text-stone-500">
                        {sourceList.length === 0
                          ? '正在加载已有 3D 素材列表…'
                          : '无匹配素材，请尝试更换分类或关键词'}
                      </div>
                    ) : (
                      <div
                        data-testid="scene-prefab-grid"
                        className="grid gap-1.5"
                        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))' }}
                      >
                        {shownPrefabs.map((item) => {
                          const active =
                            placementTool?.kind === 'prop' &&
                            placementTool.gltfUrl === item.gltfUrl;
                          const itemCol = getBuiltinAssetCollection(
                            mod,
                            `builtin:prefab:${item.id}`
                          );
                          return (
                            <div
                              key={item.id}
                              className={`group relative flex flex-col overflow-hidden rounded-xl border transition ${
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
                                onClick={() =>
                                  setPlacementTool(
                                    active
                                      ? null
                                      : {
                                          kind: 'prop',
                                          propKind: 'rock',
                                          gltfUrl: item.gltfUrl,
                                          name: item.name,
                                        }
                                  )
                                }
                                title={`点击启用画笔：${item.name}${item.sourceScene ? ` · 来源: ${item.sourceScene}` : ''}`}
                                className="flex flex-1 flex-col text-left"
                              >
                                <Model3DThumbnail
                                  url={item.gltfUrl}
                                  preset={item.category === 'character' ? 'character' : 'prop'}
                                  className="h-20 w-full rounded-none border-0 border-b border-stone-800/80"
                                  alt={item.name}
                                />
                                <div className="px-1.5 py-1">
                                  <div
                                    className={`truncate text-[10px] font-semibold ${
                                      active ? 'text-amber-200' : 'text-stone-200'
                                    }`}
                                  >
                                    {item.name}
                                  </div>
                                  <div className="flex items-center justify-between text-[9px] text-stone-500">
                                    <span>{SCENE_PREFAB_CATEGORY_LABELS[item.category]}</span>
                                    {item.count > 1 && <span>×{item.count}</span>}
                                  </div>
                                </div>
                              </button>

                              {/* Quick hover controls: 3D Preview + Stamp at Center */}
                              <div className="absolute top-1 right-1 flex items-center gap-0.5">
                                <button
                                  type="button"
                                  title={`3D 旋转预览「${item.name}」`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewPrefab(item);
                                  }}
                                  className="rounded bg-black/70 p-1 text-stone-300 opacity-80 backdrop-blur-xs transition hover:bg-sky-500 hover:text-stone-950 group-hover:opacity-100"
                                >
                                  <Eye className="h-2.5 w-2.5" />
                                </button>
                                <button
                                  type="button"
                                  title={`直接在视口中心放置「${item.name}」`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    addPropAt(
                                      'rock',
                                      getViewportPoint(),
                                      item.gltfUrl,
                                      item.name,
                                      degToRad(placementYawDeg)
                                    );
                                  }}
                                  className="rounded bg-black/70 p-1 text-amber-300 opacity-80 backdrop-blur-xs transition hover:bg-amber-500 hover:text-stone-950 group-hover:opacity-100"
                                >
                                  <Plus className="h-2.5 w-2.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                        {filteredPrefabs.length > shownPrefabs.length && (
                          <div className="col-span-full pt-1 text-center text-[10px] text-stone-500">
                            还有 {filteredPrefabs.length - shownPrefabs.length} 个素材，请输入关键词过滤显示
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* Tab 2: External 3D Model Asset Library */}
        {leftTab === 'models' && (
          <ModelAssetLibrary
            defaultCharacterId={resolvedBrushCharId}
            onGetViewportPoint={getViewportPoint}
            onApplyToSelected={handleApplyAssetToSelected}
            selectedLabel={selectedSummaryLabel}
          />
        )}

        {/* Tab 3: Scene Entity Outliner */}
        {leftTab === 'outliner' && (
          <div className="flex min-h-0 flex-1 flex-col p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between font-semibold text-stone-400">
              <span>场景实体大纲</span>
              <span className="text-[10px] text-stone-500">Shift/Ctrl 多选 · 双击聚焦</span>
            </div>
            <div className="relative mb-1.5">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3 w-3 -translate-y-1/2 text-stone-500" />
              <input
                value={outlinerQuery}
                onChange={(e) => setOutlinerQuery(e.target.value)}
                placeholder="过滤名称、模型或 ID..."
                className="w-full rounded border border-stone-800 bg-stone-950 py-1 pr-2 pl-6 text-[11px] text-stone-200 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="mb-2 flex flex-wrap gap-1 text-[10px]">
              {(
                [
                  ['all', '全部'],
                  ['npc', `NPC(${scene.npcs.length})`],
                  ['chest', `宝箱(${scene.chests.length})`],
                  ['portal', `传送(${scene.portals.length})`],
                  ['trigger', `触发(${scene.triggers.length})`],
                  ['prop', `摆件(${scene.props.length})`],
                  ...(sceneNodeOverrideEntries.length > 0
                    ? ([['sceneNode', `已改(${sceneNodeOverrideEntries.length})`]] as const)
                    : []),
                  ...(sceneObjects.length > 0
                    ? ([['sceneObj', `场景原件(${sceneObjects.length})`]] as const)
                    : []),
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  onClick={() => setOutlinerFilter(k)}
                  className={`rounded border px-1.5 py-0.5 ${
                    outlinerFilter === k
                      ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                      : 'border-stone-800 bg-stone-950 text-stone-400 hover:text-stone-200'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-1 overflow-y-auto">
              {outlinerFilter === 'all' && matchQuery('玩家出生点 spawnPoint') && (
                <button
                  onClick={(e) => handleSelectClick(e, { kind: 'spawn', id: 'spawnPoint' })}
                  onDoubleClick={() => {
                    setSelectedTarget({ kind: 'spawn', id: 'spawnPoint' });
                    setTimeout(() => rendererRef.current?.focusSelection(), 20);
                  }}
                  className={`block w-full truncate rounded px-2 py-1 text-left ${
                    isTargetSelected({ kind: 'spawn', id: 'spawnPoint' })
                      ? 'bg-emerald-500/20 text-emerald-200 font-semibold'
                      : 'text-emerald-300/90 hover:bg-stone-800'
                  }`}
                >
                  [出生点] 玩家出生点 ({scene.spawnPoint.x}, {scene.spawnPoint.z})
                </button>
              )}

              {(outlinerFilter === 'all' || outlinerFilter === 'npc') &&
                scene.npcs.map((n) => {
                  const label =
                    n.displayName ||
                    mod.characters.find((c) => c.id === n.characterId)?.name ||
                    n.characterId;
                  if (!matchQuery(`${label} ${n.id} ${n.characterId} ${n.gltfUrl ?? ''}`)) {
                    return null;
                  }
                  const target: SelectedEditorTarget = { kind: 'npc', id: n.id };
                  return (
                    <button
                      key={n.id}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-sky-200/90 hover:bg-stone-800'
                      }`}
                    >
                      [NPC] {label}
                      {n.gltfUrl ? ' ★模型' : n.embeddedInScene ? ' (烘焙)' : ''}
                    </button>
                  );
                })}

              {(outlinerFilter === 'all' || outlinerFilter === 'chest') &&
                scene.chests.map((c) => {
                  if (!matchQuery(`${c.name} ${c.id} ${c.gltfUrl ?? ''}`)) return null;
                  const target: SelectedEditorTarget = { kind: 'chest', id: c.id };
                  return (
                    <button
                      key={c.id}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-amber-200/90 hover:bg-stone-800'
                      }`}
                    >
                      [宝箱] {c.name}
                      {c.gltfUrl ? ' ★模型' : c.embeddedInScene ? ' (烘焙)' : ''}
                    </button>
                  );
                })}

              {(outlinerFilter === 'all' || outlinerFilter === 'portal') &&
                scene.portals.map((p) => {
                  if (!matchQuery(`${p.label} ${p.id} ${p.targetSceneId}`)) return null;
                  const target: SelectedEditorTarget = { kind: 'portal', id: p.id };
                  return (
                    <button
                      key={p.id}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-cyan-200/90 hover:bg-stone-800'
                      }`}
                    >
                      [传送] {p.label}
                    </button>
                  );
                })}

              {(outlinerFilter === 'all' || outlinerFilter === 'trigger') &&
                scene.triggers.map((t) => {
                  if (!matchQuery(`${t.name} ${t.id} ${t.eventId}`)) return null;
                  const target: SelectedEditorTarget = { kind: 'trigger', id: t.id };
                  return (
                    <button
                      key={t.id}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-purple-200/90 hover:bg-stone-800'
                      }`}
                    >
                      [触发] {t.name}
                    </button>
                  );
                })}

              {(outlinerFilter === 'all' || outlinerFilter === 'prop') &&
                scene.props.map((p) => {
                  if (!matchQuery(`${p.name} ${p.kind} ${p.id} ${p.gltfUrl ?? ''}`)) return null;
                  const target: SelectedEditorTarget = { kind: 'prop', id: p.id };
                  return (
                    <button
                      key={p.id}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-amber-500/20 text-amber-200 font-semibold'
                          : 'text-stone-300 hover:bg-stone-800'
                      }`}
                    >
                      [摆件] {p.name} {p.gltfUrl ? '★外模' : `(${p.kind})`}
                    </button>
                  );
                })}

              {(outlinerFilter === 'all' || outlinerFilter === 'sceneNode') &&
                sceneNodeOverrideEntries.map(([nodePath, ov]) => {
                  if (!matchQuery(nodePath)) return null;
                  const shortName = nodePath.split('/').pop() || nodePath;
                  const target: SelectedEditorTarget = { kind: 'sceneNode', id: nodePath };
                  return (
                    <button
                      key={nodePath}
                      onClick={(e) => handleSelectClick(e, target)}
                      onDoubleClick={() => {
                        setSelectedTarget(target);
                        setTimeout(() => rendererRef.current?.focusSelection(), 20);
                      }}
                      className={`block w-full truncate rounded px-2 py-1 text-left ${
                        isTargetSelected(target)
                          ? 'bg-sky-500/20 text-sky-200 font-semibold'
                          : 'text-stone-400 hover:bg-stone-800'
                      }`}
                    >
                      [实景] {shortName}
                      {ov.visible === false ? ' (已隐藏)' : ''}
                    </button>
                  );
                })}

              {outlinerFilter === 'sceneObj' &&
                sceneObjects
                  .filter((obj) => matchQuery(`${obj.name} ${obj.nodePath}`))
                  .slice(0, 200)
                  .map((obj) => {
                    const target: SelectedEditorTarget = { kind: 'sceneNode', id: obj.nodePath };
                    return (
                      <button
                        key={obj.nodePath}
                        onClick={(e) => handleSelectClick(e, target)}
                        onDoubleClick={() => {
                          setSelectedTarget(target);
                          setTimeout(() => rendererRef.current?.focusSelection(), 20);
                        }}
                        title={obj.nodePath}
                        className={`block w-full truncate rounded px-2 py-1 text-left ${
                          isTargetSelected(target)
                            ? 'bg-sky-500/20 text-sky-200 font-semibold'
                            : 'text-stone-300 hover:bg-stone-800'
                        }`}
                      >
                        [{SCENE_PREFAB_CATEGORY_LABELS[obj.category]}] {obj.name}
                        {!obj.visible ? ' (隐藏)' : ''}
                      </button>
                    );
                  })}
            </div>
          </div>
        )}
      </div>
  );

  const viewportPanel = (
      <div className="relative h-full w-full flex-1 overflow-hidden bg-stone-950">
        {sceneLoading && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
            <div className="rounded border border-amber-500/50 bg-stone-950/90 px-4 py-1 text-xs text-amber-200 shadow">
              正在载入 1:1 实景模型 ({scene.unitySceneName ?? scene.name})…
            </div>
          </div>
        )}

        {/* Top Floating Viewport Toolbar */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 backdrop-blur">
            <button
              onClick={() => setGizmoMode('translate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'translate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Move className="h-3.5 w-3.5" /> 移动
            </button>
            <button
              onClick={() => setGizmoMode('rotate')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'rotate'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" /> 旋转
            </button>
            <button
              onClick={() => setGizmoMode('scale')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs ${
                gizmoMode === 'scale'
                  ? 'bg-amber-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Maximize2 className="h-3.5 w-3.5" /> 缩放
            </button>
            <button
              onClick={() => setGridSnap((v) => !v)}
              className={`rounded-lg px-2 py-1 text-[11px] ${
                gridSnap
                  ? 'bg-emerald-500/80 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
              title="平移 0.5m / 旋转 15° 吸附"
            >
              吸附
            </button>
            {selectedTargets.length > 0 && (
              <>
                {selectedTargets.length > 1 && (
                  <span className="flex items-center gap-1 rounded-lg bg-sky-500/20 px-2 py-1 text-[11px] font-bold text-sky-200">
                    <BoxSelect className="h-3 w-3" /> 已选 {selectedTargets.length}
                  </span>
                )}
                <button
                  onClick={snapSelectedToGround}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                  title="将选中实体贴合地面高度"
                >
                  <ArrowDownToLine className="h-3 w-3" /> 贴地
                </button>
                <button
                  onClick={() => rendererRef.current?.focusSelection()}
                  className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                  title="聚焦选中实体 (F)"
                >
                  <Crosshair className="h-3 w-3" /> 聚焦
                </button>
                {selectedTargets.some((t) => t.kind !== 'spawn') && (
                  <button
                    onClick={handleDuplicateSelected}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-200 hover:bg-stone-800"
                    title="复制选中实体 (Ctrl+D)"
                  >
                    <Copy className="h-3 w-3" /> 复制
                  </button>
                )}
              </>
            )}
            <button
              onClick={() => setShowLabels((v) => !v)}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-stone-300 hover:bg-stone-800"
              title="显示/隐藏 3D 实体浮标"
            >
              {showLabels ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} 标签
            </button>
            {scene.sceneGltfUrl && (
              <button
                onClick={() => setAllowSceneNodes((v) => !v)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] ${
                  allowSceneNodes
                    ? 'bg-sky-500 font-bold text-stone-950'
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
                title="开启后可直接在 3D 视口中点击编辑场景内的墙体、桌椅、门窗、树木等素材"
              >
                <Layers className="h-3 w-3" /> 编辑场景原件
              </button>
            )}
            <button
              onClick={() => setLeftTab('models')}
              className="flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-medium text-amber-200 hover:bg-amber-500/25"
              title="导入并管理外部 GLB / GLTF / FBX / OBJ 3D 模型"
            >
              <Upload className="h-3 w-3" /> 导入模型
            </button>
          </div>

          {/* Walkable Area & Live Collider Toolbar */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 text-[11px] backdrop-blur">
            <button
              type="button"
              onClick={() => setShowWalkableOverlay(!showWalkableOverlay)}
              title="切换显示整个场景的可行走范围（绿=可行走 / 青=手绘可行走 / 红=阻挡）"
              className={`flex items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap ${
                showWalkableOverlay
                  ? 'bg-emerald-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <Footprints className="h-3 w-3" /> 可行走区
            </button>
            <button
              type="button"
              onClick={() => setShowColliders(!showColliders)}
              title="切换显示墙体/摆件实时碰撞盒线框"
              className={`flex items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap ${
                showColliders
                  ? 'bg-orange-500 font-bold text-stone-950'
                  : 'text-stone-300 hover:bg-stone-800'
              }`}
            >
              <ShieldAlert className="h-3 w-3" /> 碰撞盒
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-stone-700" />
            {(
              [
                ['walkable', '涂可走', 'bg-cyan-500 text-stone-950'],
                ['blocked', '涂阻挡', 'bg-rose-500 text-white'],
                ['erase', '擦除', 'bg-amber-400 text-stone-950'],
              ] as const
            ).map(([mode, lbl, activeCls]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setWalkablePaintTool(walkablePaintTool === mode ? 'off' : mode)}
                className={`rounded-lg px-2 py-1 whitespace-nowrap ${
                  walkablePaintTool === mode
                    ? `${activeCls} font-bold`
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {lbl}
              </button>
            ))}
            {walkablePaintTool !== 'off' && (
              <div className="flex items-center gap-0.5 pl-0.5">
                {(
                  [
                    [1.0, '小'],
                    [2.0, '中'],
                    [3.5, '大'],
                  ] as const
                ).map(([r, lbl]) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setWalkableBrushRadius(r)}
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      Math.abs(walkableBrushRadius - r) < 0.25
                        ? 'bg-stone-100 font-bold text-stone-950'
                        : 'text-stone-400 hover:bg-stone-800'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                const stats = rendererRef.current?.refreshEditorWalkableAndColliders();
                if (stats) {
                  pushToast(
                    `已刷新碰撞与可行走区：障碍 ${stats.obstacles} 个，已打通原位 ${stats.openings} 处，手绘 ${stats.manualCells} 格`,
                    'info'
                  );
                }
              }}
              title="立即重新计算全部动态墙体碰撞盒与可行走区域"
              className="rounded-lg p-1 text-stone-300 hover:bg-stone-800 hover:text-emerald-300"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>

          {/* 3D Terrain Sculpt & Surface Splat Brush Toolbar */}
          <div
            data-testid="terrain-editor-toolbar"
            className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-stone-700 bg-stone-900/90 p-1 text-[11px] backdrop-blur"
          >
            <span
              className={`flex items-center gap-1 rounded-lg px-2 py-1 font-medium whitespace-nowrap ${
                terrainBrushMode !== 'off'
                  ? 'bg-amber-500/20 text-amber-300'
                  : terrainInfo.hasTerrain
                    ? 'text-stone-300'
                    : 'text-stone-500'
              }`}
              title={
                terrainInfo.hasTerrain
                  ? '地形高低雕琢与多图层地表刷（支持 Ctrl+Z 撤销）'
                  : '当前导入场景不含独立地形网格'
              }
            >
              <Mountain className="h-3 w-3" /> 地形
            </span>
            {(
              [
                ['raise', '抬高', 'bg-amber-500 text-stone-950'],
                ['lower', '压低', 'bg-sky-500 text-stone-950'],
                ['flatten', '抹平', 'bg-cyan-500 text-stone-950'],
                ['smooth', '平滑', 'bg-indigo-400 text-stone-950'],
              ] as const
            ).map(([mode, lbl, activeCls]) => (
              <button
                key={mode}
                type="button"
                data-testid={`terrain-tool-${mode}`}
                onClick={() => activateTerrainBrush(mode)}
                className={`rounded-lg px-2 py-1 whitespace-nowrap ${
                  terrainBrushMode === mode
                    ? `${activeCls} font-bold`
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {lbl}
              </button>
            ))}
            <span className="mx-0.5 h-3.5 w-px bg-stone-700" />
            {(
              [
                ['paint', '地表刷', 'bg-emerald-500 text-stone-950'],
                ['blend', '混合', 'bg-purple-400 text-stone-950'],
                ['erase', '擦除', 'bg-rose-500 text-white'],
              ] as const
            ).map(([mode, lbl, activeCls]) => (
              <button
                key={mode}
                type="button"
                data-testid={`terrain-tool-${mode}`}
                onClick={() => activateTerrainBrush(mode)}
                className={`rounded-lg px-2 py-1 whitespace-nowrap ${
                  terrainBrushMode === mode
                    ? `${activeCls} font-bold`
                    : 'text-stone-300 hover:bg-stone-800'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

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
                      : lbl.kind === 'prop'
                        ? 'border-stone-500/60 bg-stone-900/85 text-stone-200'
                        : 'border-emerald-500/60 bg-emerald-950/85 text-emerald-200';
            return (
              <button
                key={lbl.id}
                onClick={(e) => {
                  if (kind && id) {
                    handleSelectClick(e, { kind: kind as never, id });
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

        {walkablePaintTool !== 'off' && (
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-emerald-400/80 bg-stone-950/95 px-4 py-1.5 text-xs text-stone-100 shadow-xl backdrop-blur">
            <span className="flex items-center gap-1.5 font-bold text-emerald-300">
              <Footprints className="h-3.5 w-3.5" />
              可行走区编辑：
              {walkablePaintTool === 'walkable'
                ? '涂抹可行走 (青色)'
                : walkablePaintTool === 'blocked'
                  ? '涂抹阻挡 (红色)'
                  : '橡皮擦 (恢复默认)'}
            </span>
            <span className="text-[11px] text-stone-400">
              左键拖拽涂抹 · 已手绘 {walkableCellsCount} 格
            </span>
            <div className="flex items-center gap-1">
              {[1.0, 2.0, 3.5].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setWalkableBrushRadius(r)}
                  className={`rounded-full px-2 py-0.5 text-[10px] ${
                    Math.abs(walkableBrushRadius - r) < 0.25
                      ? 'bg-emerald-400 font-bold text-stone-950'
                      : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                  }`}
                >
                  半径 {r}m
                </button>
              ))}
            </div>
            {walkableCellsCount > 0 && (
              <button
                type="button"
                onClick={clearWalkableEdits}
                className="flex items-center gap-1 rounded-full bg-rose-950/80 px-2.5 py-0.5 text-[11px] text-rose-200 hover:bg-rose-900"
              >
                <Eraser className="h-3 w-3" /> 清空手绘
              </button>
            )}
            <button
              type="button"
              onClick={() => setWalkablePaintTool('off')}
              className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
            >
              Esc 退出
            </button>
          </div>
        )}

        {terrainBrushMode !== 'off' && (
          <div
            data-testid="terrain-brush-hud"
            className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex max-w-[92%] -translate-x-1/2 flex-col items-center gap-2 rounded-2xl border border-amber-400/70 bg-stone-950/95 px-4 py-2 text-xs text-stone-100 shadow-2xl backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span className="flex items-center gap-1.5 font-bold text-amber-300">
                <Mountain className="h-3.5 w-3.5" />
                地形编辑：
                {terrainBrushMode === 'raise'
                  ? '抬高地形'
                  : terrainBrushMode === 'lower'
                    ? '压低地形'
                    : terrainBrushMode === 'flatten'
                      ? '抹平地形'
                      : terrainBrushMode === 'smooth'
                        ? '平滑坡度'
                        : terrainBrushMode === 'paint'
                          ? `地表刷（${TERRAIN_LAYERS.find((l) => l.id === terrainBrushLayer)?.label ?? terrainBrushLayer}）`
                          : terrainBrushMode === 'blend'
                            ? '混合过渡'
                            : '擦除恢复'}
              </span>
              <span className="text-[11px] text-stone-400">
                左键拖拽刷绘 · 高度 {terrainHeightCount} · 地表 {terrainSplatCount}
              </span>
              <label className="flex items-center gap-1.5 text-[11px] text-stone-300">
                半径 {terrainBrushRadius.toFixed(1)}m
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={0.5}
                  value={terrainBrushRadius}
                  onChange={(e) => setTerrainBrushRadius(Number(e.target.value))}
                  className="w-20 accent-amber-400"
                />
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-stone-300">
                强度 {Math.round(terrainBrushStrength * 100)}%
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={terrainBrushStrength}
                  onChange={(e) => setTerrainBrushStrength(Number(e.target.value))}
                  className="w-20 accent-emerald-400"
                />
              </label>
              <button
                type="button"
                onClick={() => setTerrainBrushMode('off')}
                className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] text-stone-200 hover:bg-stone-700"
              >
                Esc 退出
              </button>
            </div>
            {(terrainBrushMode === 'paint' || terrainBrushMode === 'blend') && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-stone-800 pt-1.5">
                <span className="text-[10px] text-stone-400">地表纹理：</span>
                {TERRAIN_LAYERS.map((layer) => (
                  <button
                    key={layer.id}
                    type="button"
                    data-testid={`terrain-layer-${layer.id}`}
                    onClick={() => {
                      setTerrainBrushLayer(layer.id);
                      if (terrainBrushMode !== 'paint') setTerrainBrushMode('paint');
                    }}
                    title={layer.desc}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                      terrainBrushMode === 'paint' && terrainBrushLayer === layer.id
                        ? 'border-emerald-400 bg-emerald-500/20 font-bold text-emerald-200'
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500'
                    }`}
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full border border-white/30"
                      style={{ backgroundColor: layer.swatch }}
                    />
                    {layer.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setTerrainBrushMode('blend')}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    terrainBrushMode === 'blend'
                      ? 'border-purple-400 bg-purple-500/25 font-bold text-purple-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-purple-400/50'
                  }`}
                >
                  混合羽化
                </button>
              </div>
            )}
          </div>
        )}

        {placementTool && (
          <div className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-amber-400 bg-amber-500/95 px-4 py-1.5 text-xs font-bold text-stone-950 shadow-xl">
            <span>
              摆放【{describePlacementTool(placementTool)}】
              {continuousPlace ? '（连续）' : ''} · 朝向 {placementYawDeg}°
            </span>
            <button
              type="button"
              onClick={() =>
                setPlacementYawDeg((prev) => {
                  const next = (prev + 45) % 360;
                  rendererRef.current?.setEditorPlacementRotationY(degToRad(next));
                  return next;
                })
              }
              title="旋转预览模型朝向（快捷键 Q / E 或 [ / ]）"
              className="flex items-center gap-1 rounded-full bg-stone-950/20 px-2 py-0.5 text-[11px] hover:bg-stone-950/35"
            >
              <RotateCw className="h-3 w-3" /> +45°
            </button>
            <button
              type="button"
              onClick={placeAtViewportCenter}
              className="rounded-full bg-stone-950/20 px-2 py-0.5 text-[11px] hover:bg-stone-950/35"
            >
              放视口中心
            </button>
            <button
              type="button"
              onClick={() => setPlacementTool(null)}
              className="rounded-full bg-stone-950/25 px-2 py-0.5 text-[11px] hover:bg-stone-950/40"
            >
              Esc 退出
            </button>
          </div>
        )}

        <div ref={containerRef} className="h-full w-full" />
      </div>
  );

  const inspectorPanel = (
      <div className="h-full w-full overflow-y-auto bg-stone-900/95 p-4 text-xs">
        {isMultiSelected ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="flex items-center gap-1.5 font-bold text-sky-200">
                <BoxSelect className="h-4 w-4" />
                已多选 {selectedTargets.length} 个对象
              </span>
              <button
                type="button"
                onClick={clearSelection}
                className="rounded border border-stone-700 bg-stone-950 px-2 py-0.5 text-[11px] text-stone-300 hover:border-amber-500"
              >
                清空
              </button>
            </div>

            <div className="rounded-lg border border-sky-700/40 bg-sky-950/30 p-2.5 text-[11px] text-sky-200">
              可在 3D 视口中直接拖拽群体坐标轴同步移动 / 旋转 / 缩放，或使用下方批量微调与操作。
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={snapSelectedToGround}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <ArrowDownToLine className="h-3.5 w-3.5" /> 批量贴地
              </button>
              <button
                type="button"
                onClick={() => rendererRef.current?.focusSelection()}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-stone-200 hover:border-amber-500"
              >
                <Crosshair className="h-3.5 w-3.5" /> 聚焦群体 (F)
              </button>
              {selectedTargets.some((t) => t.kind !== 'spawn') && (
                <>
                  <button
                    type="button"
                    onClick={handleDuplicateSelected}
                    className="flex items-center justify-center gap-1 rounded-lg border border-amber-600/50 bg-amber-950/40 py-1.5 text-amber-200 hover:bg-amber-900/50"
                  >
                    <Copy className="h-3.5 w-3.5" /> 批量复制 (Ctrl+D)
                  </button>
                  <button
                    type="button"
                    onClick={deleteSelectedEntity}
                    className="flex items-center justify-center gap-1 rounded-lg bg-red-950/70 py-1.5 text-red-200 hover:bg-red-900"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 删除 / 隐藏 (Del)
                  </button>
                </>
              )}
            </div>

            <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
              <div className="font-semibold text-amber-200">群体世界坐标位移 (m)</div>
              <div className="grid grid-cols-3 gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: -1, y: 0, z: 0 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  X -1
                </button>
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: 0, y: 0.5, z: 0 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  Y +0.5
                </button>
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: 0, y: 0, z: -1 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  Z -1
                </button>
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: 1, y: 0, z: 0 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  X +1
                </button>
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: 0, y: -0.5, z: 0 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  Y -0.5
                </button>
                <button
                  type="button"
                  onClick={() => handleNudgeSelected({ x: 0, y: 0, z: 1 })}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-200 hover:border-amber-500"
                >
                  Z +1
                </button>
              </div>
              <Vec3Fields
                label="自定义位移 ΔX / ΔY / ΔZ"
                val={customNudge}
                step={0.5}
                onChange={setCustomNudge}
              />
              <button
                type="button"
                onClick={() => handleNudgeSelected(customNudge)}
                className="w-full rounded-lg border border-amber-500/50 bg-amber-500/20 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                应用位移 ({customNudge.x}, {customNudge.y}, {customNudge.z})
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] font-semibold text-stone-400">
                选中清单（点击单选 · × 移出）
              </div>
              <div className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-stone-800 bg-stone-950/70 p-1.5">
                {selectedTargets.map((t) => {
                  const key = editorTargetKey(t);
                  const info = describeTarget(t);
                  return (
                    <div
                      key={key}
                      className="flex items-center justify-between gap-1 rounded px-1.5 py-1 hover:bg-stone-800/80"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedTarget(t)}
                        className="min-w-0 flex-1 truncate text-left text-[11px] text-stone-200"
                        title={t.id}
                      >
                        <span className="mr-1 rounded bg-stone-800 px-1 py-0.5 text-[10px] text-sky-300">
                          {info.tag}
                        </span>
                        {info.label}
                      </button>
                      <button
                        type="button"
                        title="移出多选"
                        onClick={() => toggleSelectedTarget(t)}
                        className="rounded p-0.5 text-stone-500 hover:bg-stone-700 hover:text-stone-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : selectedTarget ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="flex items-center gap-1.5 font-bold text-amber-200">
                <Box className="h-4 w-4" />
                属性 ({selectedTarget.kind})
              </span>
              <div className="flex items-center gap-1">
                {selectedTarget.kind !== 'sceneNode' && (
                  <button
                    onClick={snapSelectedToGround}
                    title="贴合地面"
                    className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                  >
                    <ArrowDownToLine className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={() => rendererRef.current?.focusSelection()}
                  title="聚焦 (F)"
                  className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                >
                  <Crosshair className="h-3.5 w-3.5" />
                </button>
                {selectedTarget.kind !== 'spawn' && (
                  <>
                    <button
                      onClick={handleDuplicateSelected}
                      title="复制 (Ctrl+D)"
                      className="rounded border border-stone-700 bg-stone-950 p-1 text-stone-300 hover:border-amber-500"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={deleteSelectedEntity}
                      title={selectedTarget.kind === 'sceneNode' ? '隐藏该实景物体' : '删除实体'}
                      className="flex items-center gap-1 rounded bg-red-950/70 px-2 py-1 text-red-300 hover:bg-red-900"
                    >
                      <Trash2 className="h-3.5 w-3.5" />{' '}
                      {selectedTarget.kind === 'sceneNode' ? '隐藏' : '删除'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {selectedProp && (
              <>
                <Field label="名称">
                  <input
                    value={selectedProp.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <ModelSelectorField
                  label="3D 素材模型 (内置#node / 本地导入 / URL)"
                  value={selectedProp.gltfUrl ?? ''}
                  category="prop"
                  placeholder="/assets/... 或 assets/models/...glb"
                  onChange={(url) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.gltfUrl = url || undefined;
                    })
                  }
                />
                <Field label="染色 Tint（可选）">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={selectedProp.colorTint || '#ffffff'}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.colorTint = e.target.value;
                        })
                      }
                      className="h-7 w-10 rounded border border-stone-700 bg-stone-950"
                    />
                    <input
                      value={selectedProp.colorTint ?? ''}
                      placeholder="无"
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.props.find((x) => x.id === selectedProp.id);
                          if (p) p.colorTint = e.target.value || undefined;
                        })
                      }
                      className="inp flex-1"
                    />
                    {selectedProp.colorTint && (
                      <button
                        onClick={() =>
                          mutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) p.colorTint = undefined;
                          })
                        }
                        className="text-stone-400 hover:text-white"
                      >
                        清除
                      </button>
                    )}
                  </div>
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedProp.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) p.position = v;
                    })
                  }
                />
                <Vec3Fields
                  label="旋转 (度)"
                  val={{
                    x: radToDeg(selectedProp.rotation.x),
                    y: radToDeg(selectedProp.rotation.y),
                    z: radToDeg(selectedProp.rotation.z),
                  }}
                  step={5}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.props.find((x) => x.id === selectedProp.id);
                      if (p) {
                        p.rotation = {
                          x: degToRad(v.x),
                          y: degToRad(v.y),
                          z: degToRad(v.z),
                        };
                      }
                    })
                  }
                />
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-stone-400">缩放 (X / Y / Z)</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setUniformPropScale((v) => !v)}
                        className={`flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] ${
                          uniformPropScale
                            ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                            : 'border-stone-700 bg-stone-950 text-stone-400'
                        }`}
                        title="锁定等比缩放"
                      >
                        {uniformPropScale ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
                        等比
                      </button>
                      <button
                        type="button"
                        onClick={normalizeSelectedPropScale}
                        className="rounded border border-sky-700/50 bg-sky-950/50 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-sky-900/50"
                        title="按外包围盒自动缩放到约 2m 标准尺寸"
                      >
                        适配2m
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          mutateMod((d) => {
                            const p = d.scenes
                              .find((s) => s.id === scene.id)
                              ?.props.find((x) => x.id === selectedProp.id);
                            if (p) {
                              p.rotation = { x: 0, y: 0, z: 0 };
                              p.scale = { x: 1, y: 1, z: 1 };
                            }
                          })
                        }
                        className="rounded border border-stone-700 bg-stone-950 p-0.5 text-stone-400 hover:text-white"
                        title="重置旋转与缩放"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <Vec3Fields
                    hideLabel
                    label="缩放"
                    step={0.1}
                    uniformLock={uniformPropScale}
                    val={selectedProp.scale}
                    onChange={(v) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.props.find((x) => x.id === selectedProp.id);
                        if (p) p.scale = v;
                      })
                    }
                  />
                </div>
              </>
            )}

            {selectedNpc && (
              <>
                {(selectedNpc.embeddedInScene || selectedNpc.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2 text-[11px] text-sky-200">
                    <div>当前 NPC 关联实景 GLB 内置网格，移动或缩放将同步作用于场景中的模型。</div>
                    <button
                      type="button"
                      onClick={() => detachBakedEntity('npc', selectedNpc.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 py-1 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                    >
                      <Unlink className="h-3 w-3" /> 脱离烘焙网格（转为可替换独立实体）
                    </button>
                  </div>
                )}

                {selectedNpcCharacter && (
                  <div className="flex items-center gap-2.5 rounded-xl border border-stone-800 bg-stone-950/70 p-2">
                    <img
                      src={getPortraitUrl(
                        selectedNpcCharacter.portraitId,
                        selectedNpcCharacter.name,
                        mod.jyx2Meta?.assetHeadPrefix ?? 'head'
                      )}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = getFallbackPortraitUrl(
                          selectedNpcCharacter.portraitId,
                          selectedNpcCharacter.name
                        );
                      }}
                      alt={selectedNpcCharacter.name}
                      className="h-11 w-11 rounded-lg border border-amber-500/40 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-bold text-white">
                        {selectedNpcCharacter.name}
                      </div>
                      <div className="truncate text-[10px] text-stone-400">
                        Lv.{selectedNpcCharacter.level} · {selectedNpcCharacter.title}
                      </div>
                    </div>
                  </div>
                )}

                <Field label="绑定角色">
                  <select
                    value={selectedNpc.characterId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.characterId = e.target.value;
                      })
                    }
                    className="inp"
                  >
                    {mod.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="覆盖显示名">
                    <input
                      value={selectedNpc.displayName ?? ''}
                      placeholder="默认角色名"
                      onChange={(e) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.displayName = e.target.value || undefined;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label="实体外观类型">
                    <select
                      value={selectedNpc.entityKind ?? 'npc'}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.entityKind = e.target.value as 'npc' | 'bed' | 'object';
                        })
                      }
                      className="inp"
                    >
                      <option value="npc">江湖人物 (npc)</option>
                      <option value="bed">客栈床榻 (bed)</option>
                      <option value="object">碑石器物 (object)</option>
                    </select>
                  </Field>
                </div>

                <Field label="交互触发脚本 (eventId)">
                  <div className="space-y-1.5">
                    <EventSelect
                      value={selectedNpc.eventId ?? ''}
                      emptyLabel="（默认简介对话）"
                      events={mod.events}
                      luaKeys={luaScriptKeys}
                      onChange={(val) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.eventId = val || undefined;
                        })
                      }
                    />
                    <button
                      onClick={() => {
                        const createdId = createQuickLuaScriptForNpc(selectedNpc.id);
                        if (createdId) {
                          setActiveTab('events');
                        }
                      }}
                      className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Sparkles className="h-3 w-3" /> 一键新建并绑定 Lua 脚本
                    </button>
                  </div>
                </Field>

                <Field label="使用物品触发事件 (useItemEventId)">
                  <EventSelect
                    value={selectedNpc.useItemEventId ?? ''}
                    emptyLabel="（无）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.useItemEventId = val || undefined;
                      })
                    }
                  />
                </Field>

                <Field label="靠近自动触发事件 (enterEventId)">
                  <EventSelect
                    value={selectedNpc.enterEventId ?? ''}
                    emptyLabel="（无）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.enterEventId = val || undefined;
                      })
                    }
                  />
                </Field>

                <ModelSelectorField
                  label="NPC 模型覆盖 (gltfUrl，可选)"
                  value={selectedNpc.gltfUrl ?? ''}
                  category="character"
                  builtinKind="character"
                  placeholder="留空则使用角色库模型或场景内置网格"
                  onChange={(url) =>
                    mutateMod((d) => {
                      const n = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.npcs.find((x) => x.id === selectedNpc.id);
                      if (n) n.gltfUrl = url || undefined;
                    })
                  }
                />

                <Vec3Fields
                  label="位置"
                  val={selectedNpc.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const n = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.npcs.find((x) => x.id === selectedNpc.id);
                      if (n) {
                        if (n.embeddedInScene && !n.bakedOrigin) {
                          n.bakedOrigin = { ...n.position, rotY: n.rotY };
                        }
                        n.position = v;
                      }
                    })
                  }
                />

                <Vec3Fields
                  label="缩放"
                  step={0.1}
                  uniformLock
                  val={selectedNpc.scale ?? { x: 1, y: 1, z: 1 }}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const n = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.npcs.find((x) => x.id === selectedNpc.id);
                      if (n) {
                        if (n.embeddedInScene && !n.bakedOrigin) {
                          n.bakedOrigin = { ...n.position, rotY: n.rotY };
                        }
                        n.scale = v;
                      }
                    })
                  }
                />

                <div className="grid grid-cols-2 gap-2">
                  <Field label={`朝向 (${radToDeg(selectedNpc.rotY)}°)`}>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={radToDeg(selectedNpc.rotY)}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) {
                            if (n.embeddedInScene && !n.bakedOrigin) {
                              n.bakedOrigin = { ...n.position, rotY: n.rotY };
                            }
                            n.rotY = degToRad(Number(e.target.value));
                          }
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </Field>
                  <Field label="交互半径 (m)">
                    <input
                      type="number"
                      step="0.2"
                      min={0.8}
                      max={8}
                      value={selectedNpc.interactRadius}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const n = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.npcs.find((x) => x.id === selectedNpc.id);
                          if (n) n.interactRadius = Math.max(0.8, Math.min(8, Number(e.target.value) || 2.8));
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>

                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={selectedNpc.hiddenByDefault}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const n = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.npcs.find((x) => x.id === selectedNpc.id);
                        if (n) n.hiddenByDefault = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  默认隐藏（需剧情显隐节点开启）
                </label>
              </>
            )}

            {selectedChest && (
              <>
                {(selectedChest.embeddedInScene || selectedChest.targetNodePaths?.length) && (
                  <div className="space-y-1.5 rounded-lg border border-amber-700/40 bg-amber-950/30 p-2 text-[11px] text-amber-200">
                    <div>当前宝箱关联实景 GLB 内置网格，移动/旋转/缩放将同步作用于场景模型。</div>
                    <button
                      type="button"
                      onClick={() => detachBakedEntity('chest', selectedChest.id)}
                      className="flex w-full items-center justify-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    >
                      <Unlink className="h-3 w-3" /> 脱离烘焙网格（转为独立宝箱模型）
                    </button>
                  </div>
                )}
                <Field label="宝箱名称">
                  <input
                    value={selectedChest.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <ModelSelectorField
                  label="自定义宝箱模型 (gltfUrl，可选)"
                  value={selectedChest.gltfUrl ?? ''}
                  category="chest"
                  placeholder="留空使用默认宝箱/内置网格"
                  onChange={(url) =>
                    mutateMod((d) => {
                      const c = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.chests.find((x) => x.id === selectedChest.id);
                      if (c) c.gltfUrl = url || undefined;
                    })
                  }
                />
                <Vec3Fields
                  label="位置"
                  val={selectedChest.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const c = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.chests.find((x) => x.id === selectedChest.id);
                      if (c) {
                        if (c.embeddedInScene && !c.bakedOrigin) {
                          c.bakedOrigin = { ...c.position, rotY: c.rotY };
                        }
                        c.position = v;
                      }
                    })
                  }
                />
                <Vec3Fields
                  label="缩放"
                  step={0.1}
                  uniformLock
                  val={selectedChest.scale ?? { x: 1, y: 1, z: 1 }}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const c = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.chests.find((x) => x.id === selectedChest.id);
                      if (c) {
                        if (c.embeddedInScene && !c.bakedOrigin) {
                          c.bakedOrigin = { ...c.position, rotY: c.rotY };
                        }
                        c.scale = v;
                      }
                    })
                  }
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field label={`朝向 (${radToDeg(selectedChest.rotY)}°)`}>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={radToDeg(selectedChest.rotY)}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) {
                            if (c.embeddedInScene && !c.bakedOrigin) {
                              c.bakedOrigin = { ...c.position, rotY: c.rotY };
                            }
                            c.rotY = degToRad(Number(e.target.value));
                          }
                        })
                      }
                      className="w-full accent-amber-400"
                    />
                  </Field>
                  <Field label="内含银两">
                    <input
                      type="number"
                      min={0}
                      value={selectedChest.silver}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.silver = Math.max(0, Number(e.target.value) || 0);
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>

                {/* Chest Items List */}
                <div className="space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-amber-200">
                      内含物品 ({selectedChest.items.length})
                    </span>
                    <button
                      onClick={() =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c && d.items[0]) {
                            c.items.push({ itemId: d.items[0].id, count: 1 });
                          }
                        })
                      }
                      className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
                    >
                      + 添加物品
                    </button>
                  </div>
                  {selectedChest.items.length === 0 ? (
                    <div className="text-[11px] text-stone-500">暂无物品，可点击右上角添加</div>
                  ) : (
                    selectedChest.items.map((entry, idx) => (
                      <div key={`${entry.itemId}_${idx}`} className="flex items-center gap-1">
                        <select
                          value={entry.itemId}
                          onChange={(e) =>
                            mutateMod((d) => {
                              const c = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.chests.find((x) => x.id === selectedChest.id);
                              if (c?.items[idx]) c.items[idx].itemId = e.target.value;
                            })
                          }
                          className="inp min-w-0 flex-1"
                        >
                          {mod.items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={entry.count}
                          onChange={(e) =>
                            mutateMod((d) => {
                              const c = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.chests.find((x) => x.id === selectedChest.id);
                              if (c?.items[idx]) {
                                c.items[idx].count = Math.max(1, Number(e.target.value) || 1);
                              }
                            })
                          }
                          className="inp w-14 text-center"
                        />
                        <button
                          onClick={() =>
                            mutateMod((d) => {
                              const c = d.scenes
                                .find((s) => s.id === scene.id)
                                ?.chests.find((x) => x.id === selectedChest.id);
                              if (c) c.items.splice(idx, 1);
                            })
                          }
                          className="text-stone-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Field label="开启后表现">
                    <select
                      value={selectedChest.displayType ?? 'setOpened'}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.displayType = e.target.value as 'hide' | 'setOpened';
                        })
                      }
                      className="inp"
                    >
                      <option value="setOpened">保持开盖</option>
                      <option value="hide">开启后消失</option>
                    </select>
                  </Field>
                  <Field label="解锁 Flag">
                    <input
                      value={selectedChest.requiredFlag ?? ''}
                      placeholder="可选"
                      onChange={(e) =>
                        mutateMod((d) => {
                          const c = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.chests.find((x) => x.id === selectedChest.id);
                          if (c) c.requiredFlag = e.target.value || undefined;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>

                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedChest.isLocked)}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.isLocked = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  上锁宝箱
                </label>

                <Field label="自定义交互事件（覆盖默认开箱）">
                  <EventSelect
                    value={selectedChest.eventId ?? ''}
                    emptyLabel="（默认直接开箱领奖）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.eventId = val || undefined;
                      })
                    }
                  />
                </Field>
                <Field label="使用钥匙物品事件">
                  <EventSelect
                    value={selectedChest.useItemEventId ?? ''}
                    emptyLabel="（无）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
                        const c = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.chests.find((x) => x.id === selectedChest.id);
                        if (c) c.useItemEventId = val || undefined;
                      })
                    }
                  />
                </Field>
              </>
            )}

            {selectedPortal && (
              <>
                <Field label="传送点标题">
                  <input
                    value={selectedPortal.label}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.label = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="目标场景">
                  <select
                    value={selectedPortal.targetSceneId}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.targetSceneId = e.target.value;
                      })
                    }
                    className="inp"
                  >
                    {mod.scenes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.id})
                      </option>
                    ))}
                  </select>
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedPortal.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const p = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.portals.find((x) => x.id === selectedPortal.id);
                      if (p) p.position = v;
                    })
                  }
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="触发半径 (m)">
                    <input
                      type="number"
                      step="0.2"
                      min={0.8}
                      max={8}
                      value={selectedPortal.radius}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.radius = Math.max(0.8, Math.min(8, Number(e.target.value) || 2.5));
                        })
                      }
                      className="inp"
                    />
                  </Field>
                  <Field label="通行 Flag（可选）">
                    <input
                      value={selectedPortal.requiredFlag ?? ''}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p) p.requiredFlag = e.target.value || undefined;
                        })
                      }
                      className="inp"
                    />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedPortal.hiddenByDefault)}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const p = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.portals.find((x) => x.id === selectedPortal.id);
                        if (p) p.hiddenByDefault = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  默认隐藏传送点
                </label>

                <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
                  <label className="flex items-center gap-2 font-semibold text-stone-200">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedPortal.targetSpawn)}
                      onChange={(e) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (!p) return;
                          if (e.target.checked) {
                            const dest = d.scenes.find((s) => s.id === p.targetSceneId);
                            p.targetSpawn = dest
                              ? { ...dest.spawnPoint }
                              : { x: 0, y: 0, z: 6, rotY: 0 };
                          } else {
                            p.targetSpawn = undefined;
                          }
                        })
                      }
                      className="accent-amber-400"
                    />
                    指定目标落点坐标
                  </label>
                  {selectedPortal.targetSpawn && (
                    <Vec3Fields
                      label="目标落点"
                      val={selectedPortal.targetSpawn}
                      onChange={(v) =>
                        mutateMod((d) => {
                          const p = d.scenes
                            .find((s) => s.id === scene.id)
                            ?.portals.find((x) => x.id === selectedPortal.id);
                          if (p && p.targetSpawn) {
                            p.targetSpawn = { ...p.targetSpawn, ...v };
                          }
                        })
                      }
                    />
                  )}
                </div>
              </>
            )}

            {selectedTrigger && (
              <>
                <Field label="触发器名称">
                  <input
                    value={selectedTrigger.name}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.name = e.target.value;
                      })
                    }
                    className="inp"
                  />
                </Field>
                <Field label="触发事件">
                  <EventSelect
                    value={selectedTrigger.eventId}
                    emptyLabel="（请选择事件）"
                    events={mod.events}
                    luaKeys={luaScriptKeys}
                    onChange={(val) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t && val) t.eventId = val;
                      })
                    }
                  />
                </Field>
                <Vec3Fields
                  label="位置"
                  val={selectedTrigger.position}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const t = d.scenes
                        .find((s) => s.id === scene.id)
                        ?.triggers.find((x) => x.id === selectedTrigger.id);
                      if (t) t.position = v;
                    })
                  }
                />
                <Field label="触发半径 (m)">
                  <input
                    type="number"
                    step="0.2"
                    min={1}
                    max={16}
                    value={selectedTrigger.radius}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.radius = Math.max(1, Math.min(16, Number(e.target.value) || 3));
                      })
                    }
                    className="inp"
                  />
                </Field>
                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={selectedTrigger.once}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.once = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  仅触发一次 (once)
                </label>
                <label className="flex items-center gap-2 text-stone-300">
                  <input
                    type="checkbox"
                    checked={selectedTrigger.autoTrigger}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const t = d.scenes
                          .find((s) => s.id === scene.id)
                          ?.triggers.find((x) => x.id === selectedTrigger.id);
                        if (t) t.autoTrigger = e.target.checked;
                      })
                    }
                    className="accent-amber-400"
                  />
                  走入自动触发 (autoTrigger)
                </label>
              </>
            )}

            {selectedSceneNodePath && (
              <>
                <div className="space-y-1.5 rounded-lg border border-sky-700/40 bg-sky-950/30 p-2.5 text-[11px] text-sky-200">
                  <div className="font-semibold">实景物体节点 (GLB Node)</div>
                  <div className="break-all font-mono text-[10px] text-sky-300">
                    {selectedSceneNodePath}
                  </div>
                  <div className="text-[10px] text-emerald-300/90">
                    移动、旋转、缩放或隐藏墙体/障碍物时，碰撞盒与可行走范围会实时同步更新。
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedSceneNodePath.includes('/') && (
                      <button
                        type="button"
                        onClick={() => {
                          const parent = selectedSceneNodePath.split('/').slice(0, -1).join('/');
                          if (parent) setSelectedTarget({ kind: 'sceneNode', id: parent });
                        }}
                        className="rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-200 hover:bg-sky-500/25"
                      >
                        选中父级节点
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleDuplicateSelected}
                      className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200 hover:bg-amber-500/25"
                    >
                      <Copy className="h-2.5 w-2.5" /> 复制为独立摆件 (Ctrl+D)
                    </button>
                  </div>
                </div>

                {(() => {
                  const pos =
                    selectedSceneNodeOverride?.position ??
                    selectedSceneNodeLiveTransform?.position ?? { x: 0, y: 0, z: 0 };
                  const rot =
                    selectedSceneNodeOverride?.rotation ??
                    selectedSceneNodeLiveTransform?.rotation ?? { x: 0, y: 0, z: 0 };
                  const scale =
                    selectedSceneNodeOverride?.scale ??
                    selectedSceneNodeLiveTransform?.scale ?? { x: 1, y: 1, z: 1 };
                  const visible = selectedSceneNodeOverride?.visible ?? true;
                  return (
                    <>
                      <Vec3Fields
                        label="局部位置"
                        val={pos}
                        onChange={(v) => updateSceneNodeOverride(selectedSceneNodePath, { position: v })}
                      />
                      <Vec3Fields
                        label="旋转 (度)"
                        step={5}
                        val={{ x: radToDeg(rot.x), y: radToDeg(rot.y), z: radToDeg(rot.z) }}
                        onChange={(v) =>
                          updateSceneNodeOverride(selectedSceneNodePath, {
                            rotation: { x: degToRad(v.x), y: degToRad(v.y), z: degToRad(v.z) },
                          })
                        }
                      />
                      <Vec3Fields
                        label="缩放"
                        step={0.1}
                        val={scale}
                        onChange={(v) => updateSceneNodeOverride(selectedSceneNodePath, { scale: v })}
                      />
                      <label className="flex items-center gap-2 text-stone-300">
                        <input
                          type="checkbox"
                          checked={visible}
                          onChange={(e) =>
                            updateSceneNodeOverride(selectedSceneNodePath, {
                              visible: e.target.checked,
                            })
                          }
                          className="accent-sky-400"
                        />
                        在场景中显示此物体
                      </label>
                      <button
                        type="button"
                        onClick={() => resetSceneNodeOverride(selectedSceneNodePath)}
                        className="flex w-full items-center justify-center gap-1 rounded-lg border border-stone-700 bg-stone-950 py-1.5 text-[11px] text-stone-300 hover:border-amber-500 hover:text-amber-200"
                      >
                        <RotateCcw className="h-3 w-3" /> 恢复场景原位与初始显隐
                      </button>
                    </>
                  );
                })()}
              </>
            )}

            {isSpawnSelected && (
              <>
                <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/30 p-2.5 text-[11px] text-emerald-200">
                  玩家进入该场景时的默认落点与朝向。可在 3D 视口中直接拖拽移动或旋转绿色出生点信标。
                </div>
                <Vec3Fields
                  label="出生点坐标"
                  val={scene.spawnPoint}
                  onChange={(v) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.spawnPoint = { ...s.spawnPoint, ...v };
                    })
                  }
                />
                <Field label={`初始朝向 (${radToDeg(scene.spawnPoint.rotY)}°)`}>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={radToDeg(scene.spawnPoint.rotY)}
                    onChange={(e) =>
                      mutateMod((d) => {
                        const s = d.scenes.find((x) => x.id === scene.id);
                        if (s) s.spawnPoint.rotY = degToRad(Number(e.target.value));
                      })
                    }
                    className="w-full accent-emerald-400"
                  />
                </Field>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-stone-800 pb-2">
              <span className="font-bold text-amber-200">场景全局属性</span>
              {mod.startSceneId !== scene.id ? (
                <button
                  onClick={() =>
                    mutateMod((d) => {
                      d.startSceneId = scene.id;
                    })
                  }
                  className="rounded bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-amber-500/30"
                >
                  设为初始场景
                </button>
              ) : (
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">
                  当前初始场景
                </span>
              )}
            </div>

            <Field label="场景名称">
              <input
                value={scene.name}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.name = e.target.value;
                  })
                }
                className="inp"
              />
            </Field>
            <Field label="副标题">
              <input
                value={scene.subtitle}
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.subtitle = e.target.value;
                  })
                }
                className="inp"
              />
            </Field>
            <Field label="场景用途分类">
              <select
                value={scene.isBattleScene ? 'battle' : scene.isWorldMap ? 'world' : 'explore'}
                onChange={(e) => {
                  const v = e.target.value;
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (!s) return;
                    s.isWorldMap = v === 'world';
                    s.isBattleScene = v === 'battle' ? true : undefined;
                  });
                }}
                className="inp"
              >
                <option value="explore">探索场景（自由漫游 / 城镇 / 迷宫）</option>
                <option value="world">江湖大地图（锁定俯视视角）</option>
                <option value="battle">3D 战斗场景（供战场编辑与战斗调用）</option>
              </select>
            </Field>

            <Field label="场景主题（实时切换 Three.js 天空盒/山水/打光）">
              <select
                value={scene.theme}
                onChange={(e) => {
                  const theme = e.target.value as SceneTheme;
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.theme = theme;
                  });
                  rendererRef.current?.setAtmosphereOverrides({ theme });
                }}
                className="inp"
              >
                {THEMES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>

            <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/75 p-2.5">
              <div className="text-[11px] font-semibold text-amber-300">
                Three.js 实时氛围与后处理
              </div>
              <Field label={`太阳高度角 (${atmo.sunElevation}°)`}>
                <input
                  type="range"
                  min={4}
                  max={75}
                  value={atmo.sunElevation}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, sunElevation: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`泛光 Bloom (${atmo.bloomStrength.toFixed(2)})`}>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={atmo.bloomStrength}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, bloomStrength: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`曝光 Exposure (${atmo.exposure.toFixed(2)})`}>
                <input
                  type="range"
                  min={0.65}
                  max={1.5}
                  step={0.02}
                  value={atmo.exposure}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, exposure: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
                  className="w-full accent-amber-400"
                />
              </Field>
              <Field label={`雾效浓度 (${atmo.fogDensity.toFixed(4)})`}>
                <input
                  type="range"
                  min={0}
                  max={0.012}
                  step={0.0004}
                  value={atmo.fogDensity}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    const next = { ...atmo, fogDensity: v };
                    setAtmo(next);
                    rendererRef.current?.setAtmosphereOverrides(next);
                  }}
                  className="w-full accent-amber-400"
                />
              </Field>
            </div>

            <AudioAssetField
              label="进入场景背景音乐 (bgmId)"
              kind="bgm"
              value={scene.bgmId}
              onChange={(val) =>
                mutateMod((d) => {
                  const s = d.scenes.find((x) => x.id === scene.id);
                  if (s) s.bgmId = val;
                })
              }
            />
            <AudioAssetField
              label="离开场景背景音乐 (outMusicId，可选)"
              kind="bgm"
              value={scene.outMusicId ?? ''}
              onChange={(val) =>
                mutateMod((d) => {
                  const s = d.scenes.find((x) => x.id === scene.id);
                  if (s) s.outMusicId = val || undefined;
                })
              }
            />
            <div className="grid grid-cols-3 gap-2">
              <Field label="地面边长 (m)">
                <input
                  type="number"
                  value={scene.groundSize}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.groundSize = Math.max(24, Number(e.target.value) || 64);
                    })
                  }
                  className="inp"
                />
              </Field>
              <Field label="环境光颜色">
                <input
                  type="color"
                  value={scene.ambientColor || '#b7c9d8'}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.ambientColor = e.target.value;
                    })
                  }
                  className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                />
              </Field>
              <Field label="雾效颜色">
                <input
                  type="color"
                  value={scene.fogColor || '#1a232e'}
                  onChange={(e) =>
                    mutateMod((d) => {
                      const s = d.scenes.find((x) => x.id === scene.id);
                      if (s) s.fogColor = e.target.value;
                    })
                  }
                  className="h-7 w-full rounded border border-stone-700 bg-stone-950"
                />
              </Field>
            </div>

            <ModelSelectorField
              label={
                scene.isBattleScene
                  ? '3D 战斗场景模型（内置/导入 .glb/.gltf/.fbx/.obj）'
                  : '实景 3D 模型（内置/导入 .glb/.gltf/.fbx/.obj）'
              }
              value={scene.sceneGltfUrl ?? ''}
              category="scene"
              builtinKind={scene.isBattleScene ? 'battleScene' : 'scene'}
              placeholder="留空则使用程序化武侠地形"
              onChange={(url) =>
                mutateMod((d) => {
                  const s = d.scenes.find((x) => x.id === scene.id);
                  if (s) s.sceneGltfUrl = url || undefined;
                })
              }
              onSelectSceneWithMeta={(gltfUrl, metaUrl) =>
                mutateMod((d) => {
                  const s = d.scenes.find((x) => x.id === scene.id);
                  if (s) {
                    s.sceneGltfUrl = gltfUrl;
                    s.sceneMetaUrl = metaUrl;
                  }
                })
              }
            />
            <Field label="实景 Meta JSON URL（可选）">
              <input
                value={scene.sceneMetaUrl ?? ''}
                placeholder="/assets/jyx2-3d/scenes/.../meta.json"
                onChange={(e) =>
                  mutateMod((d) => {
                    const s = d.scenes.find((x) => x.id === scene.id);
                    if (s) s.sceneMetaUrl = e.target.value || undefined;
                  })
                }
                className="inp"
              />
            </Field>

            {/* 3D Terrain Sculpt & Surface Splat Inspector Card */}
            <div
              data-testid="terrain-inspector-card"
              className="space-y-2 rounded-lg border border-amber-700/60 bg-stone-950/80 p-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-semibold text-amber-300">
                  <Mountain className="h-3.5 w-3.5" /> 地形雕琢与地表涂刷
                </span>
                <span className="text-[10px] text-stone-400">
                  {terrainHeightCount > 0 || terrainSplatCount > 0
                    ? `高度 ${terrainHeightCount} · 地表 ${terrainSplatCount}`
                    : '未编辑'}
                </span>
              </div>
              {!terrainInfo.hasTerrain && (
                <div className="rounded border border-amber-800/50 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-300">
                  当前导入场景未检测到独立地形网格（自定义场景与室外地图支持地形编辑）。
                </div>
              )}
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {(
                  [
                    ['off', '关闭'],
                    ['raise', '抬高'],
                    ['lower', '压低'],
                    ['flatten', '抹平'],
                    ['smooth', '平滑'],
                    ['paint', '地表刷'],
                    ['blend', '混合'],
                    ['erase', '擦除'],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      m === 'off' ? setTerrainBrushMode('off') : activateTerrainBrush(m)
                    }
                    className={`rounded border py-1 ${
                      terrainBrushMode === m
                        ? 'border-amber-400 bg-amber-500 font-bold text-stone-950'
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-amber-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="space-y-1">
                <div className="text-[10px] text-stone-400">地表刷材质图层（点击切换）</div>
                <div className="grid grid-cols-3 gap-1 text-[10px]">
                  {TERRAIN_LAYERS.map((layer) => (
                    <button
                      key={layer.id}
                      type="button"
                      onClick={() => {
                        setTerrainBrushLayer(layer.id);
                        if (terrainInfo.hasTerrain && terrainBrushMode !== 'paint') {
                          setTerrainBrushMode('paint');
                        }
                      }}
                      title={layer.desc}
                      className={`flex items-center gap-1.5 rounded border px-1.5 py-1 ${
                        terrainBrushLayer === layer.id
                          ? 'border-emerald-400 bg-emerald-500/20 font-semibold text-emerald-200'
                          : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500'
                      }`}
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
                        style={{ backgroundColor: layer.swatch }}
                      />
                      <span className="truncate">{layer.label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5 text-[10px]">
                <label className="flex items-center justify-between gap-2 text-stone-300">
                  <span>笔刷半径</span>
                  <span className="font-mono text-amber-300">{terrainBrushRadius.toFixed(1)}m</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={0.5}
                  value={terrainBrushRadius}
                  onChange={(e) => setTerrainBrushRadius(Number(e.target.value))}
                  className="w-full accent-amber-400"
                />
                <label className="flex items-center justify-between gap-2 text-stone-300">
                  <span>笔刷强度</span>
                  <span className="font-mono text-emerald-300">
                    {Math.round(terrainBrushStrength * 100)}%
                  </span>
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.05}
                  value={terrainBrushStrength}
                  onChange={(e) => setTerrainBrushStrength(Number(e.target.value))}
                  className="w-full accent-emerald-400"
                />
                {terrainSplatCount > 0 && (
                  <>
                    <label className="flex items-center justify-between gap-2 text-stone-300">
                      <span>地表贴图平铺密度</span>
                      <span className="font-mono text-stone-300">{terrainTileRepeat}×</span>
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={32}
                      step={1}
                      value={terrainTileRepeat}
                      onChange={(e) => setTerrainTileRepeat(Number(e.target.value))}
                      className="w-full accent-sky-400"
                    />
                  </>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1 text-[10px]">
                <button
                  type="button"
                  disabled={terrainHeightCount === 0}
                  onClick={clearTerrainHeightEdits}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-300 hover:border-amber-500 disabled:opacity-40"
                >
                  还原高度
                </button>
                <button
                  type="button"
                  disabled={terrainSplatCount === 0}
                  onClick={clearTerrainPaintEdits}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-stone-300 hover:border-emerald-500 disabled:opacity-40"
                >
                  清除涂刷
                </button>
                <button
                  type="button"
                  disabled={terrainHeightCount === 0 && terrainSplatCount === 0}
                  onClick={clearAllTerrainEdits}
                  className="rounded border border-stone-700 bg-stone-900 py-1 text-rose-300 hover:border-rose-500 disabled:opacity-40"
                >
                  全部重置
                </button>
              </div>
            </div>

            {/* Scene Walkable Area & Live Colliders Settings */}
            <div className="space-y-2 rounded-lg border border-emerald-800/60 bg-stone-950/80 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-semibold text-emerald-300">
                  <Footprints className="h-3.5 w-3.5" /> 场景可行走范围与碰撞体
                </span>
                <span className="text-[10px] text-stone-400">手绘 {walkableCellsCount} 格</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowWalkableOverlay(!showWalkableOverlay)}
                  className={`rounded border py-1 ${
                    showWalkableOverlay
                      ? 'border-emerald-400 bg-emerald-500/20 font-semibold text-emerald-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                  }`}
                >
                  {showWalkableOverlay ? '隐藏可行走区' : '显示可行走区'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowColliders(!showColliders)}
                  className={`rounded border py-1 ${
                    showColliders
                      ? 'border-orange-400 bg-orange-500/20 font-semibold text-orange-200'
                      : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-orange-500/50'
                  }`}
                >
                  {showColliders ? '隐藏碰撞盒' : '显示碰撞盒'}
                </button>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-stone-300">
                <input
                  type="checkbox"
                  checked={walkableAutoObstacles}
                  onChange={(e) => setWalkableAutoObstacles(e.target.checked)}
                  className="accent-emerald-400"
                />
                移动墙体/摆件时实时更新碰撞盒与可行走区
              </label>
              <div className="grid grid-cols-4 gap-1 text-[10px]">
                {(
                  [
                    ['off', '关闭'],
                    ['walkable', '涂可走'],
                    ['blocked', '涂阻挡'],
                    ['erase', '擦除'],
                  ] as const
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWalkablePaintTool(m)}
                    className={`rounded border py-1 ${
                      walkablePaintTool === m
                        ? 'border-emerald-400 bg-emerald-500 font-bold text-stone-950'
                        : 'border-stone-700 bg-stone-900 text-stone-300 hover:border-emerald-500/50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-1.5 text-[10px]">
                <span className="text-stone-400">画笔半径</span>
                <div className="flex gap-1">
                  {[1.0, 2.0, 3.5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setWalkableBrushRadius(r)}
                      className={`rounded border px-2 py-0.5 ${
                        Math.abs(walkableBrushRadius - r) < 0.25
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-stone-700 bg-stone-900 text-stone-400'
                      }`}
                    >
                      {r}m
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const stats = rendererRef.current?.refreshEditorWalkableAndColliders();
                    if (stats) {
                      pushToast(
                        `已刷新碰撞与可行走区：障碍 ${stats.obstacles} 个，已打通原位 ${stats.openings} 处`,
                        'info'
                      );
                    }
                  }}
                  className="flex flex-1 items-center justify-center gap-1 rounded border border-emerald-700/50 bg-emerald-950/50 py-1 text-[11px] text-emerald-200 hover:bg-emerald-900/50"
                >
                  <RefreshCw className="h-3 w-3" /> 刷新碰撞
                </button>
                <button
                  type="button"
                  disabled={walkableCellsCount === 0}
                  onClick={clearWalkableEdits}
                  className="rounded border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] text-stone-300 hover:border-red-500 disabled:opacity-40"
                >
                  清空手绘
                </button>
              </div>
            </div>

            {/* Link to standalone Battlefield Editor module */}
            <div className="space-y-2 rounded-lg border border-sky-800/50 bg-sky-950/25 p-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-semibold text-sky-300">
                  <Grid3X3 className="h-3.5 w-3.5" /> 战场编辑已独立为专属模块
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-stone-400">
                当前页专注 3D 场景与模型地编（探索场景与战斗场景通用）。战棋棋盘、障碍格与敌我出生点请前往「战场编辑」模块配置。
              </p>
              <button
                type="button"
                onClick={() => {
                  setBattlefieldTargetMode('scene');
                  setActiveTab('battlefield');
                }}
                className="w-full rounded-lg border border-sky-500/50 bg-sky-500/15 py-1.5 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
              >
                前往「战场编辑」编辑此场景棋盘 →
              </button>
            </div>

            <p className="rounded-lg bg-stone-950 p-2.5 text-[11px] leading-relaxed text-stone-400">
              Unity 视窗操作：按住右键 + 鼠标环视 / WSAD+QE 飞行（滚轮调速 / Shift 加速）· 中键平移 · Alt+左键环绕 · 滚轮缩放。
              <br />
              选择与编辑：左键拖拽框选多选 · Shift/Ctrl+左键加选 · W 移动 · E 旋转 · R 缩放 · F 聚焦 · Ctrl+D 复制 · Del 删除/隐藏 · Esc 取消。
            </p>
          </div>
        )}
      </div>
  );

  return (
    <div className="relative flex h-full w-full overflow-hidden">
      <DockWorkspace
        workspaceId="scene"
        defaultLayout={SCENE_DEFAULT_DOCK_LAYOUT}
        panels={[
          {
            id: 'palette',
            title: '场景组件与大纲',
            icon: <ListTree className="h-3.5 w-3.5 text-amber-400" />,
            content: palettePanel,
          },
          {
            id: 'viewport',
            title: '3D 场景视窗',
            icon: <Compass className="h-3.5 w-3.5 text-sky-400" />,
            content: viewportPanel,
          },
          {
            id: 'inspector',
            title: '属性检视器',
            icon: <Layers className="h-3.5 w-3.5 text-emerald-400" />,
            content: inspectorPanel,
          },
        ]}
      />

      {previewPrefab && (
        <AssetDetailModal
          asset={{
            origin: 'builtin',
            key: `builtin:prefab:${previewPrefab.id}`,
            name: previewPrefab.name,
            subtitle: previewPrefab.sourceScene
              ? `来自 ${previewPrefab.sourceScene}`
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

const EventSelect: React.FC<{
  value: string;
  emptyLabel: string;
  events: Array<{ id: string; name: string }>;
  luaKeys: string[];
  onChange: (val: string) => void;
}> = ({ value, emptyLabel, events, luaKeys, onChange }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} className="inp">
    <option value="">{emptyLabel}</option>
    {luaKeys.length > 0 && (
      <optgroup label="TypeScript 脚本 (scripts/*.ts)">
        {luaKeys.slice(0, 200).map((k) => (
          <option key={`${k}#run`} value={`${k}#run`}>
            [TS] {k}#run
          </option>
        ))}
      </optgroup>
    )}
    {events.length > 0 && (
      <optgroup label="兼容旧版事件">
        {events.map((ev) => (
          <option key={ev.id} value={ev.id}>
            [事件] {ev.name} ({ev.id})
          </option>
        ))}
      </optgroup>
    )}
  </select>
);

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div>
    <label className="mb-1 block text-[11px] text-stone-400">{label}</label>
    {children}
  </div>
);

const NumericInput: React.FC<{
  value: number;
  step?: number;
  className?: string;
  onCommit: (next: number) => void;
}> = ({ value, step = 0.25, className = 'inp text-center', onCommit }) => {
  const [text, setText] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="number"
      step={step}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(text);
        if (text.trim() === '' || !Number.isFinite(parsed)) {
          setText(String(value));
        } else {
          setText(String(parsed));
          if (parsed !== value) onCommit(parsed);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const parsed = Number(raw);
        if (raw.trim() !== '' && raw !== '-' && raw !== '-.' && Number.isFinite(parsed)) {
          onCommit(parsed);
        }
      }}
      className={className}
    />
  );
};

const Vec3Fields: React.FC<{
  label: string;
  val: { x: number; y: number; z: number };
  step?: number;
  hideLabel?: boolean;
  uniformLock?: boolean;
  onChange: (v: { x: number; y: number; z: number }) => void;
}> = ({ label, val, step = 0.25, hideLabel = false, uniformLock = false, onChange }) => (
  <div>
    {!hideLabel && (
      <label className="mb-1 block text-[11px] text-stone-400">{label} (X / Y / Z)</label>
    )}
    <div className="grid grid-cols-3 gap-1">
      {(['x', 'y', 'z'] as const).map((axis) => (
        <NumericInput
          key={axis}
          step={step}
          value={val[axis]}
          onCommit={(nextVal) => {
            if (uniformLock && Math.abs(val[axis]) > 1e-4) {
              const ratio = nextVal / val[axis];
              onChange({
                x: Number((val.x * ratio).toFixed(2)),
                y: Number((val.y * ratio).toFixed(2)),
                z: Number((val.z * ratio).toFixed(2)),
              });
            } else {
              onChange({ ...val, [axis]: nextVal });
            }
          }}
          className="inp text-center"
        />
      ))}
    </div>
  </div>
);
