import { create } from 'zustand';
import { audioEngine, resolveModMusicPrefix } from '../assets/audioEngine';
import {
  applyTerrainBrushStroke,
  cloneTerrainEdits,
  createDefaultTerrainEdits,
  hasAnyTerrainEdits,
  sampleTerrainHeightDelta,
  type TerrainBrushMode,
  type TerrainBrushPreset,
  type TerrainBrushProfileOptions,
} from '../core/editor/terrainBrush';
import {
  hasAnyFoliage,
  makeCustomFoliageSpeciesId,
  type FoliageBrushMode,
  type FoliageSpeciesRule,
} from '../core/editor/foliageBrush';
import {
  hasAnyPaintedWater,
  type WaterBrushMode,
  type WaterElevationMode,
} from '../core/editor/waterBrush';
import {
  nextReadableSceneId,
  renameSceneIdInMod,
  validateSceneId,
  type SceneIdRenameResult,
} from '../core/editor/sceneRename';
import { sortScriptKeys } from '../core/editor/scriptWorkspace';
import { normalizeBattleScenesInMod } from '../core/mod/normalizeBattleScenes';
import { validateMod, type ModValidationResult } from '../core/mod/validateMod';
import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  type BattleDef,
  type CharacterDef,
  type EventGraph,
  type GridCellType,
  type ItemDef,
  type ModAssetEntry,
  type ModPackage,
  type PropKind,
  type SceneDef,
  type SceneFoliageConfig,
  type SceneLight,
  type SceneLightType,
  type SceneNodeOverride,
  type SceneWaterConfig,
  type ShopDef,
  type SkillDef,
  type TerrainBounds,
  type TerrainCustomLayer,
  type TerrainEditConfig,
  type WalkableAreaConfig,
} from '../core/schema/modSchema';
import { createBlankMod } from '../data/blankMod';
import { bumpMaterialProfileRevision } from '../assets/modelProfiles';
import {
  makeWaypointEntityId,
  parseWaypointEntityId,
  type EditorBatchTransformItem,
  type EditorWalkablePaintMode,
  type SelectedEditorTarget,
} from '../engine/core/types';
import type { LocalProjectBinding } from '../platform/localWorkspace';
import { t as tr } from '../core/i18n';

export type EditorTab =
  | 'scene'
  | 'battlefield'
  | 'assets'
  | 'events'
  | 'data'
  | 'characters'
  | 'skills'
  | 'items'
  | 'battles'
  | 'shops'
  | 'meta';

export type BuiltinDataTableKey = 'characters' | 'skills' | 'items' | 'battles' | 'shops';
export type DataConfigTableKey = BuiltinDataTableKey | `custom:${string}`;

export function isBuiltinDataTab(tab: EditorTab): tab is BuiltinDataTableKey {
  return (
    tab === 'characters' ||
    tab === 'skills' ||
    tab === 'items' ||
    tab === 'battles' ||
    tab === 'shops'
  );
}

export function isDataConfigTab(tab: EditorTab): boolean {
  return tab === 'data' || isBuiltinDataTab(tab);
}

export type BattlefieldTargetMode = 'battle' | 'scene';

export type GizmoMode = 'hand' | 'translate' | 'rotate' | 'scale';
export type GizmoSpace = 'world' | 'local';
export type GridPaintTool = 'off' | GridCellType;
export type WalkablePaintTool = EditorWalkablePaintMode;

export function editorTargetKey(target: SelectedEditorTarget): string {
  return `${target.kind}:${target.id}`;
}

function dedupeTargets(targets: SelectedEditorTarget[]): SelectedEditorTarget[] {
  const seen = new Set<string>();
  const out: SelectedEditorTarget[] = [];
  for (const t of targets) {
    const k = editorTargetKey(t);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

export type EditorPlacementTool =
  | { kind: 'prop'; propKind: PropKind; gltfUrl?: string; name?: string }
  | {
      kind: 'npc';
      characterId: string;
      entityKind?: 'npc' | 'bed' | 'object';
      eventId?: string;
      gltfUrl?: string;
    }
  | { kind: 'chest'; name?: string; silver?: number; gltfUrl?: string }
  | { kind: 'portal'; targetSceneId: string }
  | { kind: 'trigger'; eventId: string }
  | { kind: 'spawn' }
  | { kind: 'waypoint'; npcId: string };

interface EditorStoreState {
  mod: ModPackage;
  activeProject: LocalProjectBinding | null;
  lastSavedAt: string | null;
  lastReloadedAt: string | null;
  history: ModPackage[];
  future: ModPackage[];
  transformDragStartMod: ModPackage | null;
  dirty: boolean;
  validation: ModValidationResult;

  activeTab: EditorTab;
  selectedSceneId: string;
  selectedTarget: SelectedEditorTarget | null;
  selectedTargets: SelectedEditorTarget[];
  gizmoMode: GizmoMode;
  gizmoSpace: GizmoSpace;
  paintTool: GridPaintTool;
  walkablePaintTool: WalkablePaintTool;
  walkableBrushRadius: number;
  showWalkableOverlay: boolean;
  showColliders: boolean;
  terrainBrushMode: TerrainBrushMode;
  terrainBrushRadius: number;
  terrainBrushStrength: number;
  terrainBrushLayer: string;
  terrainBrushProfile: TerrainBrushProfileOptions;
  terrainFlattenTarget: number | null;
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

  selectedEventId: string;
  selectedNodeId: string | null;
  eventViewMode: 'graph' | 'json';
  selectedLuaScriptKey: string;

  selectedCharacterId: string;
  selectedSkillId: string;
  selectedItemId: string;
  selectedBattleId: string;
  selectedShopId: string;
  activeDataTable: DataConfigTableKey;
  selectedCustomRowId: string;
  battlefieldTargetMode: BattlefieldTargetMode;
  pendingInspectAssetUrl: string | null;

  openAssetInCenter: (url: string) => void;
  clearPendingInspectAsset: () => void;

  loadModIntoEditor: (mod: ModPackage) => void;
  loadProjectIntoEditor: (mod: ModPackage, binding: LocalProjectBinding | null) => void;
  setActiveProjectBinding: (binding: LocalProjectBinding | null) => void;
  resetToSampleMod: () => void;
  mutateMod: (
    updater: (draft: ModPackage) => void,
    recordHistory?: boolean,
    coalesceKey?: string
  ) => void;
  applyModReplacement: (
    nextMod: ModPackage,
    recordHistory?: boolean,
    focus?: { sceneId?: string; eventId?: string }
  ) => void;
  undo: () => boolean;
  redo: () => boolean;
  markSaved: () => void;
  markReloaded: () => void;

  setActiveTab: (tab: EditorTab) => void;
  setSelectedSceneId: (sceneId: string) => void;
  setSelectedTarget: (target: SelectedEditorTarget | null) => void;
  setSelectedTargets: (targets: SelectedEditorTarget[]) => void;
  toggleSelectedTarget: (target: SelectedEditorTarget) => void;
  addSelectedTargets: (targets: SelectedEditorTarget[]) => void;
  clearSelection: () => void;
  setGizmoMode: (mode: GizmoMode) => void;
  setGizmoSpace: (space: GizmoSpace) => void;
  setPaintTool: (tool: GridPaintTool) => void;
  setWalkablePaintTool: (tool: WalkablePaintTool) => void;
  setWalkableBrushRadius: (radius: number) => void;
  setShowWalkableOverlay: (show: boolean) => void;
  setShowColliders: (show: boolean) => void;
  setTerrainBrushMode: (mode: TerrainBrushMode) => void;
  setTerrainBrushRadius: (radius: number) => void;
  setTerrainBrushStrength: (strength: number) => void;
  setTerrainBrushLayer: (layer: string) => void;
  setTerrainBrushProfile: (patch: Partial<TerrainBrushProfileOptions>) => void;
  applyTerrainBrushPreset: (preset: TerrainBrushPreset) => void;
  setFoliageBrushMode: (mode: FoliageBrushMode) => void;
  setFoliageBrushRadius: (radius: number) => void;
  setFoliageBrushDensity: (density: number) => void;
  setFoliageScaleRange: (min: number, max: number) => void;
  toggleFoliageSpecies: (speciesId: string) => void;
  addCustomFoliageModel: (gltfUrl: string) => string | null;
  removeCustomFoliageModel: (speciesId: string) => void;
  setFoliageSpeciesRule: (speciesId: string, patch: Partial<FoliageSpeciesRule>) => void;
  resetFoliageSpeciesRule: (speciesId: string) => void;
  setFoliageAntiClump: (enabled: boolean) => void;
  commitFoliageConfig: (foliage: SceneFoliageConfig | undefined) => void;
  clearFoliage: () => void;
  setWaterBrushMode: (mode: WaterBrushMode) => void;
  setWaterBrushRadius: (radius: number) => void;
  setWaterBrushOptions: (patch: {
    elevationMode?: WaterElevationMode;
    fixedY?: number;
    autoCarve?: boolean;
    carveDepth?: number;
    paintBankSand?: boolean;
    restoreTerrainOnErase?: boolean;
  }) => void;
  commitWaterEdits: (
    water: SceneWaterConfig | undefined,
    terrainEdits?: TerrainEditConfig | undefined
  ) => void;
  updateSceneWaterProps: (
    patch: Partial<
      Pick<SceneWaterConfig, 'deepColor' | 'shallowColor' | 'opacity' | 'waveScale' | 'blockWalkable'>
    >
  ) => void;
  clearSceneWater: () => void;
  setPlacementTool: (tool: EditorPlacementTool | null) => void;
  setPlacePropKind: (kind: PropKind | null) => void;
  setContinuousPlace: (enabled: boolean) => void;

  setSelectedEventId: (id: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setEventViewMode: (mode: 'graph' | 'json') => void;
  setSelectedLuaScriptKey: (key: string) => void;

  setSelectedCharacterId: (id: string) => void;
  setSelectedSkillId: (id: string) => void;
  setSelectedItemId: (id: string) => void;
  setSelectedBattleId: (id: string) => void;
  setSelectedShopId: (id: string) => void;
  setActiveDataTable: (tableKey: DataConfigTableKey) => void;
  setSelectedCustomRowId: (rowId: string) => void;
  setBattlefieldTargetMode: (mode: BattlefieldTargetMode) => void;

  beginTransformDrag: () => void;
  endTransformDrag: () => void;
  updateEntityTransform: (
    target: SelectedEditorTarget,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number },
    recordHistory?: boolean
  ) => void;
  updateMultiEntityTransforms: (
    items: EditorBatchTransformItem[],
    recordHistory?: boolean
  ) => void;
  nudgeSelectedEntities: (
    delta: { x: number; y: number; z: number },
    sceneNodeCurrentMap?: Record<
      string,
      {
        position: { x: number; y: number; z: number };
        nextPosition?: { x: number; y: number; z: number };
        rotation: { x: number; y: number; z: number };
        scale: { x: number; y: number; z: number };
      }
    >
  ) => void;
  duplicateSelectedEntity: (
    sceneNodeWorldPos?: { x: number; y: number; z: number } | Record<string, { x: number; y: number; z: number }>
  ) => void;
  deleteSelectedEntity: () => void;
  renameEntity: (target: SelectedEditorTarget, nextName: string) => void;
  paintWalkableAt: (
    pos: { x: number; y: number; z: number },
    overrideMode?: 'walkable' | 'blocked' | 'erase',
    overrideRadius?: number
  ) => void;
  commitWalkableArea: (area: WalkableAreaConfig | undefined) => void;
  clearWalkableEdits: () => void;
  setWalkableAutoObstacles: (enabled: boolean) => void;
  paintTerrainAt: (
    pos: { x: number; y: number; z: number },
    phase: 'start' | 'move',
    terrainBounds?: TerrainBounds | null,
    opts?: {
      mode?: Exclude<TerrainBrushMode, 'off'>;
      radius?: number;
      strength?: number;
      layer?: string;
    }
  ) => TerrainEditConfig | null;
  commitTerrainEdits: (edits: TerrainEditConfig | undefined) => void;
  setTerrainTileRepeat: (repeat: number) => void;
  setTerrainLayerTexture: (layerId: string, textureUrl: string | null, terrainBounds?: TerrainBounds | null) => void;
  addCustomTerrainLayer: (
    layer: { label: string; swatch: string; textureUrl: string; desc?: string },
    terrainBounds?: TerrainBounds | null
  ) => string | null;
  updateCustomTerrainLayer: (
    layerId: string,
    patch: Partial<Pick<TerrainCustomLayer, 'label' | 'swatch' | 'textureUrl' | 'desc'>>
  ) => void;
  removeCustomTerrainLayer: (layerId: string) => void;
  clearTerrainHeightEdits: () => void;
  clearTerrainPaintEdits: () => void;
  clearAllTerrainEdits: () => void;
  createNewScene: (opts?: { id?: string; name?: string }) => string;
  createNewBattleScene: (opts?: { id?: string; name?: string }) => string;
  renameSceneId: (oldId: string, newId: string) => SceneIdRenameResult;
  promoteBattleArenaToScene: (battleId: string) => string | null;
  extractBattleScenesFromBattles: () => number;
  duplicateScene: (sceneId: string) => void;
  deleteScene: (sceneId: string) => void;
  placeEntityAt: (pos: { x: number; y: number; z: number }, rotY?: number) => void;
  addPropAt: (
    kind: PropKind,
    pos: { x: number; y: number; z: number },
    gltfUrl?: string,
    name?: string,
    rotY?: number
  ) => void;
  addNpcToScene: (
    characterId: string,
    pos: { x: number; y: number; z: number },
    opts?: { entityKind?: 'npc' | 'bed' | 'object'; eventId?: string; gltfUrl?: string; rotY?: number }
  ) => void;
  addChestToScene: (
    pos: { x: number; y: number; z: number },
    opts?: { name?: string; silver?: number; gltfUrl?: string; rotY?: number }
  ) => void;
  addPortalToScene: (targetSceneId: string, pos: { x: number; y: number; z: number }) => void;
  addTriggerToScene: (eventId: string, pos: { x: number; y: number; z: number }) => void;
  addLightToScene: (
    type: SceneLightType,
    pos: { x: number; y: number; z: number },
    partial?: Partial<SceneLight>
  ) => void;
  createQuickDialogueEventForNpc: (npcId: string) => string | null;
  createQuickLuaScriptForNpc: (npcId: string) => string | null;
  paintBattleCell: (col: number, row: number) => void;
  paintBattleGridCell: (
    target: { kind: 'scene'; sceneId: string } | { kind: 'battle'; battleId: string },
    col: number,
    row: number
  ) => void;
  registerModelAssets: (entries: ModAssetEntry[]) => void;
  updateModAsset: (
    relPath: string,
    patch: Partial<
      Pick<ModAssetEntry, 'name' | 'category' | 'collection' | 'tags' | 'description' | 'sizeBytes'>
    >
  ) => void;
  removeModelAsset: (relPath: string, opts?: { ignoreOnDisk?: boolean }) => void;
  addAssetCollection: (name: string) => void;
  renameAssetCollection: (oldName: string, newName: string) => void;
  deleteAssetCollection: (name: string) => void;
  setBuiltinAssetCollection: (assetKey: string, collection: string) => void;
  updateSceneNodeOverride: (nodePath: string, patch: Partial<SceneNodeOverride>) => void;
  resetSceneNodeOverride: (nodePath: string) => void;
  detachBakedEntity: (kind: 'npc' | 'chest', id: string) => void;
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function makeEntityId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
}

function initialIds(mod: ModPackage) {
  const scriptKeys = sortScriptKeys(Object.keys(mod.scripts ?? {}));
  return {
    selectedSceneId: mod.startSceneId || mod.scenes[0]?.id || '',
    selectedEventId: mod.events[0]?.id || '',
    selectedLuaScriptKey: scriptKeys[0] || '',
    selectedCharacterId: mod.characters[0]?.id || '',
    selectedSkillId: mod.skills[0]?.id || '',
    selectedItemId: mod.items[0]?.id || '',
    selectedBattleId: mod.battles[0]?.id || '',
    selectedShopId: mod.shops[0]?.id || '',
  };
}

const MAX_UNDO_HISTORY = 100;
const COALESCE_WINDOW_MS = 650;

function clampSelectionsAfterHistoryStep(
  mod: ModPackage,
  s: Pick<
    EditorStoreState,
    | 'selectedSceneId'
    | 'selectedEventId'
    | 'selectedLuaScriptKey'
    | 'selectedCharacterId'
    | 'selectedSkillId'
    | 'selectedItemId'
    | 'selectedBattleId'
    | 'selectedShopId'
    | 'selectedTargets'
  >
) {
  const selectedSceneId = mod.scenes.some((x) => x.id === s.selectedSceneId)
    ? s.selectedSceneId
    : mod.startSceneId || mod.scenes[0]?.id || '';
  const activeScene = mod.scenes.find((x) => x.id === selectedSceneId);
  const validTargets = activeScene
    ? s.selectedTargets.filter((t) => {
        if (t.kind === 'spawn' || t.kind === 'sceneNode') return true;
        if (t.kind === 'prop') return activeScene.props.some((p) => p.id === t.id);
        if (t.kind === 'npc') return activeScene.npcs.some((n) => n.id === t.id);
        if (t.kind === 'chest') return activeScene.chests.some((c) => c.id === t.id);
        if (t.kind === 'portal') return activeScene.portals.some((p) => p.id === t.id);
        if (t.kind === 'trigger') return activeScene.triggers.some((tr) => tr.id === t.id);
        if (t.kind === 'waypoint') {
          const parsed = parseWaypointEntityId(t.id);
          if (!parsed) return false;
          const npc = activeScene.npcs.find((n) => n.id === parsed.npcId);
          return Boolean(npc?.behavior && parsed.index < npc.behavior.waypoints.length);
        }
        return false;
      })
    : [];
  const scriptKeys = sortScriptKeys(Object.keys(mod.scripts ?? {}));
  const selectedLuaScriptKey =
    s.selectedLuaScriptKey &&
    mod.scripts &&
    Object.prototype.hasOwnProperty.call(mod.scripts, s.selectedLuaScriptKey)
      ? s.selectedLuaScriptKey
      : scriptKeys[0] || '';
  return {
    selectedSceneId,
    selectedTarget: validTargets.length > 0 ? validTargets[validTargets.length - 1] : null,
    selectedTargets: validTargets,
    selectedEventId: mod.events.some((x) => x.id === s.selectedEventId)
      ? s.selectedEventId
      : mod.events[0]?.id || '',
    selectedLuaScriptKey,
    selectedCharacterId: mod.characters.some((x) => x.id === s.selectedCharacterId)
      ? s.selectedCharacterId
      : mod.characters[0]?.id || '',
    selectedSkillId: mod.skills.some((x) => x.id === s.selectedSkillId)
      ? s.selectedSkillId
      : mod.skills[0]?.id || '',
    selectedItemId: mod.items.some((x) => x.id === s.selectedItemId)
      ? s.selectedItemId
      : mod.items[0]?.id || '',
    selectedBattleId: mod.battles.some((x) => x.id === s.selectedBattleId)
      ? s.selectedBattleId
      : mod.battles[0]?.id || '',
    selectedShopId: mod.shops.some((x) => x.id === s.selectedShopId)
      ? s.selectedShopId
      : mod.shops[0]?.id || '',
  };
}

export const useEditorStore = create<EditorStoreState>((set, get) => {
  const initMod = createBlankMod();
  let lastCoalesceKey: string | null = null;
  let lastCoalesceAt = 0;
  return {
    mod: initMod,
    activeProject: null,
    lastSavedAt: null,
    lastReloadedAt: null,
    history: [],
    future: [],
    transformDragStartMod: null,
    dirty: false,
    validation: validateMod(initMod),

    activeTab: 'scene',
    activeDataTable: 'characters',
    selectedCustomRowId: '',
    ...initialIds(initMod),
    selectedTarget: null,
    selectedTargets: [],
    gizmoMode: 'translate',
    gizmoSpace: 'world',
    paintTool: 'off',
    walkablePaintTool: 'off',
    walkableBrushRadius: 1.2,
    showWalkableOverlay: false,
    showColliders: false,
    terrainBrushMode: 'off',
    terrainBrushRadius: 4.0,
    terrainBrushStrength: 0.55,
    terrainBrushLayer: 'dirt',
    terrainBrushProfile: {
      shape: 'dome',
      falloffCurve: 'smooth',
      angleDeg: 0,
      aspect: 1.0,
      noiseIntensity: 0,
      noiseScale: 2.2,
      plateauTopRatio: 0.55,
      stampMode: false,
      customMask: null,
    },
    terrainFlattenTarget: null,
    foliageBrushMode: 'off',
    foliageBrushRadius: 3.5,
    foliageBrushDensity: 5,
    foliageScaleMin: 0.75,
    foliageScaleMax: 1.35,
    foliageSelectedSpecies: ['grass_short', 'flower_yellow'],
    foliageCustomGltfUrls: {},
    foliageSpeciesRules: {},
    foliageAntiClump: true,
    waterBrushMode: 'off',
    waterBrushRadius: 4.5,
    waterElevationMode: 'auto_surface',
    waterFixedY: 0,
    waterAutoCarve: true,
    waterCarveDepth: 1.2,
    waterPaintBankSand: true,
    waterRestoreTerrainOnErase: true,
    placementTool: null,
    continuousPlace: false,

    selectedNodeId: null,
    eventViewMode: 'graph',
    battlefieldTargetMode: 'battle',
    pendingInspectAssetUrl: null,

    openAssetInCenter: (url) =>
      set({
        activeTab: 'assets',
        pendingInspectAssetUrl: url,
      }),
    clearPendingInspectAsset: () => set({ pendingInspectAssetUrl: null }),

    loadModIntoEditor: (mod) => {
      get().loadProjectIntoEditor(mod, null);
    },

    loadProjectIntoEditor: (mod, binding) => {
      const cloned = deepClone(mod);
      audioEngine.setMusicPrefix(resolveModMusicPrefix(cloned));
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set({
        mod: cloned,
        activeProject: binding,
        lastSavedAt: null,
        lastReloadedAt: null,
        history: [],
        future: [],
        transformDragStartMod: null,
        dirty: false,
        validation: validateMod(cloned),
        selectedTarget: null,
        selectedTargets: [],
        selectedNodeId: null,
        placementTool: null,
        paintTool: 'off',
        walkablePaintTool: 'off',
        terrainBrushMode: 'off',
        terrainFlattenTarget: null,
        foliageBrushMode: 'off',
        waterBrushMode: 'off',
        ...initialIds(cloned),
      });
    },

    setActiveProjectBinding: (activeProject) => set({ activeProject }),

    resetToSampleMod: () => {
      get().loadProjectIntoEditor(createBlankMod(), null);
    },

    mutateMod: (updater, recordHistory = true, coalesceKey) => {
      const prev = get().mod;
      const prevJson = JSON.stringify(prev);
      const next = JSON.parse(prevJson) as ModPackage;
      updater(next);
      const nextJson = JSON.stringify(next);
      if (nextJson === prevJson) return;
      if (
        prev.materials !== next.materials &&
        JSON.stringify(prev.materials ?? null) !== JSON.stringify(next.materials ?? null)
      ) {
        bumpMaterialProfileRevision();
      } else if (
        prev.modelProfiles !== next.modelProfiles &&
        JSON.stringify(prev.modelProfiles ?? null) !== JSON.stringify(next.modelProfiles ?? null)
      ) {
        bumpMaterialProfileRevision();
      }
      const validation = validateMod(next);
      const now = Date.now();
      const canCoalesce = Boolean(
        recordHistory &&
          coalesceKey &&
          coalesceKey === lastCoalesceKey &&
          now - lastCoalesceAt < COALESCE_WINDOW_MS &&
          get().history.length > 0
      );
      if (recordHistory) {
        lastCoalesceKey = coalesceKey ?? null;
        lastCoalesceAt = now;
      }
      set((s) => ({
        mod: next,
        dirty: true,
        validation,
        history:
          recordHistory && !canCoalesce
            ? [...s.history.slice(-(MAX_UNDO_HISTORY - 1)), prev]
            : s.history,
        future: recordHistory ? [] : s.future,
      }));
    },

    applyModReplacement: (nextMod, recordHistory = true, focus) => {
      const prev = get().mod;
      const cloned = deepClone(nextMod);
      bumpMaterialProfileRevision();
      const validation = validateMod(cloned);
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set((s) => {
        const nextSceneId =
          focus?.sceneId && cloned.scenes.some((sc) => sc.id === focus.sceneId)
            ? focus.sceneId
            : cloned.scenes.some((sc) => sc.id === s.selectedSceneId)
              ? s.selectedSceneId
              : cloned.startSceneId || cloned.scenes[0]?.id || '';
        const nextEventId =
          focus?.eventId && cloned.events.some((ev) => ev.id === focus.eventId)
            ? focus.eventId
            : cloned.events.some((ev) => ev.id === s.selectedEventId)
              ? s.selectedEventId
              : cloned.events[0]?.id || '';
        const nextScriptKeys = sortScriptKeys(Object.keys(cloned.scripts ?? {}));
        const nextLuaKey =
          s.selectedLuaScriptKey &&
          cloned.scripts &&
          Object.prototype.hasOwnProperty.call(cloned.scripts, s.selectedLuaScriptKey)
            ? s.selectedLuaScriptKey
            : nextScriptKeys[0] || '';
        return {
          mod: cloned,
          dirty: recordHistory ? true : false,
          validation,
          history: recordHistory
            ? [...s.history.slice(-(MAX_UNDO_HISTORY - 1)), prev]
            : s.history,
          future: recordHistory ? [] : s.future,
          selectedSceneId: nextSceneId,
          selectedEventId: nextEventId,
          selectedLuaScriptKey: nextLuaKey,
          selectedTarget: null,
          selectedTargets: [],
          selectedNodeId: null,
        };
      });
    },

    undo: () => {
      const s = get();
      if (s.history.length === 0) return false;
      const previous = s.history[s.history.length - 1];
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      bumpMaterialProfileRevision();
      const clamped = clampSelectionsAfterHistoryStep(previous, s);
      if (
        !previous.scenes.some((x) => x.id === s.selectedSceneId) &&
        previous.scenes.length === s.mod.scenes.length
      ) {
        const curIdx = s.mod.scenes.findIndex((x) => x.id === s.selectedSceneId);
        if (curIdx >= 0 && previous.scenes[curIdx]) {
          clamped.selectedSceneId = previous.scenes[curIdx].id;
        }
      }
      set({
        mod: previous,
        history: s.history.slice(0, -1),
        future: [s.mod, ...s.future.slice(0, MAX_UNDO_HISTORY - 1)],
        validation: validateMod(previous),
        dirty: true,
        ...clamped,
      });
      return true;
    },

    redo: () => {
      const s = get();
      if (s.future.length === 0) return false;
      const next = s.future[0];
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      bumpMaterialProfileRevision();
      const clamped = clampSelectionsAfterHistoryStep(next, s);
      if (
        !next.scenes.some((x) => x.id === s.selectedSceneId) &&
        next.scenes.length === s.mod.scenes.length
      ) {
        const curIdx = s.mod.scenes.findIndex((x) => x.id === s.selectedSceneId);
        if (curIdx >= 0 && next.scenes[curIdx]) {
          clamped.selectedSceneId = next.scenes[curIdx].id;
        }
      }
      set({
        mod: next,
        history: [...s.history.slice(-(MAX_UNDO_HISTORY - 1)), s.mod],
        future: s.future.slice(1),
        validation: validateMod(next),
        dirty: true,
        ...clamped,
      });
      return true;
    },

    markSaved: () => set({ dirty: false, lastSavedAt: new Date().toISOString() }),
    markReloaded: () => set({ dirty: false, lastReloadedAt: new Date().toISOString() }),

    setActiveTab: (activeTab) =>
      set((s) => ({
        activeTab,
        activeDataTable: isBuiltinDataTab(activeTab) ? activeTab : s.activeDataTable,
      })),
    setActiveDataTable: (activeDataTable) =>
      set((s) => {
        if (activeDataTable.startsWith('custom:')) {
          const tableId = activeDataTable.slice('custom:'.length);
          const tbl = (s.mod.customTables ?? []).find((t) => t.id === tableId);
          return {
            activeDataTable,
            selectedCustomRowId: tbl?.rows[0]?.id ?? '',
          };
        }
        return { activeDataTable };
      }),
    setSelectedCustomRowId: (selectedCustomRowId) => set({ selectedCustomRowId }),
    setSelectedSceneId: (selectedSceneId) =>
      set({
        selectedSceneId,
        selectedTarget: null,
        selectedTargets: [],
        terrainFlattenTarget: null,
      }),
    setSelectedTarget: (selectedTarget) =>
      set({
        selectedTarget,
        selectedTargets: selectedTarget ? [selectedTarget] : [],
      }),
    setSelectedTargets: (targets) => {
      const uniq = dedupeTargets(targets);
      set({
        selectedTargets: uniq,
        selectedTarget: uniq.length > 0 ? uniq[uniq.length - 1] : null,
      });
    },
    toggleSelectedTarget: (target) => {
      const cur = get().selectedTargets;
      const key = editorTargetKey(target);
      const exists = cur.some((t) => editorTargetKey(t) === key);
      const next = exists
        ? cur.filter((t) => editorTargetKey(t) !== key)
        : [...cur, target];
      set({
        selectedTargets: next,
        selectedTarget: next.length > 0 ? next[next.length - 1] : null,
      });
    },
    addSelectedTargets: (targets) => {
      const merged = dedupeTargets([...get().selectedTargets, ...targets]);
      set({
        selectedTargets: merged,
        selectedTarget: merged.length > 0 ? merged[merged.length - 1] : null,
      });
    },
    clearSelection: () => set({ selectedTarget: null, selectedTargets: [] }),
    setGizmoMode: (gizmoMode) => set({ gizmoMode }),
    setGizmoSpace: (gizmoSpace) => set({ gizmoSpace }),
    setPaintTool: (paintTool) =>
      set({
        paintTool,
        walkablePaintTool: paintTool !== 'off' ? 'off' : get().walkablePaintTool,
        terrainBrushMode: paintTool !== 'off' ? 'off' : get().terrainBrushMode,
        foliageBrushMode: paintTool !== 'off' ? 'off' : get().foliageBrushMode,
        waterBrushMode: paintTool !== 'off' ? 'off' : get().waterBrushMode,
        placementTool: paintTool !== 'off' ? null : get().placementTool,
      }),
    setWalkablePaintTool: (walkablePaintTool) =>
      set((s) => ({
        walkablePaintTool,
        paintTool: walkablePaintTool !== 'off' ? 'off' : s.paintTool,
        terrainBrushMode: walkablePaintTool !== 'off' ? 'off' : s.terrainBrushMode,
        foliageBrushMode: walkablePaintTool !== 'off' ? 'off' : s.foliageBrushMode,
        waterBrushMode: walkablePaintTool !== 'off' ? 'off' : s.waterBrushMode,
        placementTool: walkablePaintTool !== 'off' ? null : s.placementTool,
        showWalkableOverlay: walkablePaintTool !== 'off' ? true : s.showWalkableOverlay,
        showColliders: walkablePaintTool !== 'off' ? true : s.showColliders,
      })),
    setWalkableBrushRadius: (walkableBrushRadius) =>
      set({ walkableBrushRadius: Math.max(0.5, Math.min(8, walkableBrushRadius)) }),
    setShowWalkableOverlay: (showWalkableOverlay) => set({ showWalkableOverlay }),
    setShowColliders: (showColliders) => set({ showColliders }),
    setTerrainBrushMode: (terrainBrushMode) =>
      set((s) => ({
        terrainBrushMode,
        terrainFlattenTarget: null,
        paintTool: terrainBrushMode !== 'off' ? 'off' : s.paintTool,
        walkablePaintTool: terrainBrushMode !== 'off' ? 'off' : s.walkablePaintTool,
        foliageBrushMode: terrainBrushMode !== 'off' ? 'off' : s.foliageBrushMode,
        waterBrushMode: terrainBrushMode !== 'off' ? 'off' : s.waterBrushMode,
        placementTool: terrainBrushMode !== 'off' ? null : s.placementTool,
      })),
    setTerrainBrushRadius: (terrainBrushRadius) =>
      set({ terrainBrushRadius: Math.max(0.8, Math.min(24, terrainBrushRadius)) }),
    setTerrainBrushStrength: (terrainBrushStrength) =>
      set({ terrainBrushStrength: Math.max(0.1, Math.min(1.0, terrainBrushStrength)) }),
    setTerrainBrushLayer: (terrainBrushLayer) => set({ terrainBrushLayer }),
    setTerrainBrushProfile: (patch) =>
      set((s) => ({
        terrainBrushProfile: {
          ...s.terrainBrushProfile,
          ...patch,
        },
      })),
    applyTerrainBrushPreset: (preset) =>
      set((s) => ({
        terrainBrushMode:
          preset.mode ?? (s.terrainBrushMode === 'off' ? 'raise' : s.terrainBrushMode),
        terrainBrushRadius:
          typeof preset.radius === 'number'
            ? Math.max(0.8, Math.min(24, preset.radius))
            : s.terrainBrushRadius,
        terrainBrushStrength:
          typeof preset.strength === 'number'
            ? Math.max(0.1, Math.min(1.0, preset.strength))
            : s.terrainBrushStrength,
        terrainBrushProfile: {
          shape: preset.shape,
          falloffCurve: preset.falloffCurve,
          angleDeg: preset.angleDeg,
          aspect: preset.aspect,
          noiseIntensity: preset.noiseIntensity,
          noiseScale: preset.noiseScale,
          plateauTopRatio: preset.plateauTopRatio,
          stampMode: preset.stampMode,
          customMask: preset.customMask ?? s.terrainBrushProfile.customMask ?? null,
        },
        paintTool: 'off',
        walkablePaintTool: 'off',
        foliageBrushMode: 'off',
        waterBrushMode: 'off',
        placementTool: null,
      })),
    setFoliageBrushMode: (foliageBrushMode) =>
      set((s) => ({
        foliageBrushMode,
        paintTool: foliageBrushMode !== 'off' ? 'off' : s.paintTool,
        walkablePaintTool: foliageBrushMode !== 'off' ? 'off' : s.walkablePaintTool,
        terrainBrushMode: foliageBrushMode !== 'off' ? 'off' : s.terrainBrushMode,
        waterBrushMode: foliageBrushMode !== 'off' ? 'off' : s.waterBrushMode,
        placementTool: foliageBrushMode !== 'off' ? null : s.placementTool,
      })),
    setFoliageBrushRadius: (foliageBrushRadius) =>
      set({ foliageBrushRadius: Math.max(1.0, Math.min(16, foliageBrushRadius)) }),
    setFoliageBrushDensity: (foliageBrushDensity) =>
      set({ foliageBrushDensity: Math.max(0.5, Math.min(10, Math.round(foliageBrushDensity * 2) / 2)) }),
    setFoliageScaleRange: (min, max) => {
      const clampedMin = Math.max(0.3, Math.min(2.5, Number(min.toFixed(2))));
      const clampedMax = Math.max(clampedMin, Math.min(2.5, Number(max.toFixed(2))));
      set({ foliageScaleMin: clampedMin, foliageScaleMax: clampedMax });
    },
    toggleFoliageSpecies: (speciesId) =>
      set((s) => {
        const has = s.foliageSelectedSpecies.includes(speciesId);
        if (has && s.foliageSelectedSpecies.length <= 1) return s;
        return {
          foliageSelectedSpecies: has
            ? s.foliageSelectedSpecies.filter((x) => x !== speciesId)
            : [...s.foliageSelectedSpecies, speciesId],
        };
      }),
    addCustomFoliageModel: (gltfUrl) => {
      const clean = gltfUrl.trim();
      if (!clean) return null;
      const speciesId = makeCustomFoliageSpeciesId(clean);
      set((s) => {
        const alreadySelected = s.foliageSelectedSpecies.includes(speciesId);
        const allCustomSelected =
          s.foliageSelectedSpecies.length > 0 &&
          s.foliageSelectedSpecies.every((id) => Boolean(s.foliageCustomGltfUrls[id]));
        return {
          foliageCustomGltfUrls: {
            ...s.foliageCustomGltfUrls,
            [speciesId]: clean,
          },
          foliageSelectedSpecies: alreadySelected
            ? s.foliageSelectedSpecies
            : allCustomSelected
              ? [...s.foliageSelectedSpecies, speciesId]
              : [speciesId],
        };
      });
      return speciesId;
    },
    setFoliageSpeciesRule: (speciesId, patch) =>
      set((s) => {
        const prev = s.foliageSpeciesRules[speciesId] ?? {};
        const next: FoliageSpeciesRule = { ...prev, ...patch };
        for (const k of Object.keys(next) as Array<keyof FoliageSpeciesRule>) {
          if (next[k] === undefined || !Number.isFinite(next[k])) delete next[k];
        }
        const rules = { ...s.foliageSpeciesRules };
        if (Object.keys(next).length > 0) rules[speciesId] = next;
        else delete rules[speciesId];
        return { foliageSpeciesRules: rules };
      }),
    resetFoliageSpeciesRule: (speciesId) =>
      set((s) => {
        if (!s.foliageSpeciesRules[speciesId]) return s;
        const rules = { ...s.foliageSpeciesRules };
        delete rules[speciesId];
        return { foliageSpeciesRules: rules };
      }),
    setFoliageAntiClump: (foliageAntiClump) => set({ foliageAntiClump }),
    removeCustomFoliageModel: (speciesId) =>
      set((s) => {
        const nextUrls = { ...s.foliageCustomGltfUrls };
        delete nextUrls[speciesId];
        const remaining = s.foliageSelectedSpecies.filter((id) => id !== speciesId);
        return {
          foliageCustomGltfUrls: nextUrls,
          foliageSelectedSpecies: remaining.length > 0 ? remaining : ['grass_short'],
        };
      }),
    setWaterBrushMode: (waterBrushMode) =>
      set((s) => ({
        waterBrushMode,
        paintTool: waterBrushMode !== 'off' ? 'off' : s.paintTool,
        walkablePaintTool: waterBrushMode !== 'off' ? 'off' : s.walkablePaintTool,
        terrainBrushMode: waterBrushMode !== 'off' ? 'off' : s.terrainBrushMode,
        foliageBrushMode: waterBrushMode !== 'off' ? 'off' : s.foliageBrushMode,
        placementTool: waterBrushMode !== 'off' ? null : s.placementTool,
      })),
    setWaterBrushRadius: (waterBrushRadius) =>
      set({ waterBrushRadius: Math.max(1.0, Math.min(20, waterBrushRadius)) }),
    setWaterBrushOptions: (patch) =>
      set((s) => ({
        waterElevationMode: patch.elevationMode ?? s.waterElevationMode,
        waterFixedY: patch.fixedY ?? s.waterFixedY,
        waterAutoCarve: patch.autoCarve ?? s.waterAutoCarve,
        waterCarveDepth:
          patch.carveDepth !== undefined
            ? Math.max(0.2, Math.min(6.0, patch.carveDepth))
            : s.waterCarveDepth,
        waterPaintBankSand: patch.paintBankSand ?? s.waterPaintBankSand,
        waterRestoreTerrainOnErase:
          patch.restoreTerrainOnErase ?? s.waterRestoreTerrainOnErase,
      })),
    setPlacementTool: (placementTool) =>
      set({
        placementTool,
        paintTool: placementTool ? 'off' : get().paintTool,
        walkablePaintTool: placementTool ? 'off' : get().walkablePaintTool,
        terrainBrushMode: placementTool ? 'off' : get().terrainBrushMode,
        foliageBrushMode: placementTool ? 'off' : get().foliageBrushMode,
        waterBrushMode: placementTool ? 'off' : get().waterBrushMode,
      }),
    setPlacePropKind: (kind) =>
      get().setPlacementTool(kind ? { kind: 'prop', propKind: kind } : null),
    setContinuousPlace: (continuousPlace) => set({ continuousPlace }),

    setSelectedEventId: (selectedEventId) =>
      set({ selectedEventId, selectedNodeId: null }),
    setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),
    setEventViewMode: (eventViewMode) => set({ eventViewMode }),
    setSelectedLuaScriptKey: (selectedLuaScriptKey) => set({ selectedLuaScriptKey }),

    setSelectedCharacterId: (selectedCharacterId) => set({ selectedCharacterId }),
    setSelectedSkillId: (selectedSkillId) => set({ selectedSkillId }),
    setSelectedItemId: (selectedItemId) => set({ selectedItemId }),
    setSelectedBattleId: (selectedBattleId) => set({ selectedBattleId }),
    setSelectedShopId: (selectedShopId) => set({ selectedShopId }),
    setBattlefieldTargetMode: (battlefieldTargetMode) => set({ battlefieldTargetMode }),

    beginTransformDrag: () => {
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      // `mod` is replaced immutably by mutateMod / commit*, so storing the reference avoids
      // an expensive full-mod JSON deepClone on every drag start (#1544/#1546).
      set({ transformDragStartMod: get().mod });
    },

    endTransformDrag: () => {
      const { transformDragStartMod, mod, history } = get();
      if (!transformDragStartMod) {
        set({ terrainFlattenTarget: null });
        return;
      }
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      if (transformDragStartMod !== mod) {
        set({
          history: [...history.slice(-(MAX_UNDO_HISTORY - 1)), transformDragStartMod],
          future: [],
          transformDragStartMod: null,
          terrainFlattenTarget: null,
        });
      } else {
        set({ transformDragStartMod: null, terrainFlattenTarget: null });
      }
    },

    updateEntityTransform: (target, position, rotation, scale, recordHistory = false) => {
      get().updateMultiEntityTransforms([{ target, position, rotation, scale }], recordHistory);
    },

    updateMultiEntityTransforms: (items, recordHistory = false) => {
      if (!items || items.length === 0) return;
      const sceneId = get().selectedSceneId;
      const gizmoMode = get().gizmoMode;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        for (const { target, position, rotation, scale } of items) {
          if (target.kind === 'prop') {
            const item = scene.props.find((p) => p.id === target.id);
            if (item) {
              item.position = position;
              item.rotation = rotation;
              item.scale = scale;
            }
          } else if (target.kind === 'npc') {
            const item = scene.npcs.find((n) => n.id === target.id);
            if (item) {
              if (item.embeddedInScene && !item.bakedOrigin) {
                item.bakedOrigin = {
                  x: item.position.x,
                  y: item.position.y,
                  z: item.position.z,
                  rotY: item.rotY,
                };
              }
              item.position = position;
              item.rotY = rotation.y;
              item.scale = scale;
            }
          } else if (target.kind === 'chest') {
            const item = scene.chests.find((c) => c.id === target.id);
            if (item) {
              if (item.embeddedInScene && !item.bakedOrigin) {
                item.bakedOrigin = {
                  x: item.position.x,
                  y: item.position.y,
                  z: item.position.z,
                  rotY: item.rotY,
                };
              }
              item.position = position;
              item.rotY = rotation.y;
              item.scale = scale;
            }
          } else if (target.kind === 'portal') {
            const item = scene.portals.find((p) => p.id === target.id);
            if (item) item.position = position;
          } else if (target.kind === 'trigger') {
            const item = scene.triggers.find((t) => t.id === target.id);
            if (item) item.position = position;
          } else if (target.kind === 'light') {
            const item = (scene.lights ?? []).find((l) => l.id === target.id);
            if (item) {
              item.position = position;
              item.rotation = rotation;
            }
          } else if (target.kind === 'spawn') {
            scene.spawnPoint = {
              x: position.x,
              y: position.y,
              z: position.z,
              rotY: rotation.y,
            };
          } else if (target.kind === 'waypoint') {
            const parsed = parseWaypointEntityId(target.id);
            if (!parsed) continue;
            const npc = scene.npcs.find((n) => n.id === parsed.npcId);
            const wp = npc?.behavior?.waypoints[parsed.index];
            if (!npc || !wp) continue;
            wp.position = position;
            // Only persist explicit `rotY` when rotating or already set / clearly turned,
            // so pure translate drags never freeze an auto-facing waypoint angle.
            const prevPos =
              parsed.index === 0 ? npc.position : npc.behavior!.waypoints[parsed.index - 1].position;
            const autoYaw = Math.atan2(wp.position.x - prevPos.x, wp.position.z - prevPos.z);
            const angleDiff = Math.abs(
              Math.atan2(Math.sin(rotation.y - autoYaw), Math.cos(rotation.y - autoYaw))
            );
            if (gizmoMode === 'rotate' || wp.rotY !== undefined || angleDiff > 0.02) {
              wp.rotY = Number(rotation.y.toFixed(4));
            }
          } else if (target.kind === 'sceneNode') {
            scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
            const prev = scene.sceneNodeOverrides[target.id] ?? {};
            scene.sceneNodeOverrides[target.id] = {
              ...prev,
              position,
              rotation,
              scale,
            };
          }
        }
      }, recordHistory);
    },

    nudgeSelectedEntities: (delta, sceneNodeCurrentMap) => {
      const { selectedTargets, selectedTarget, selectedSceneId, mutateMod } = get();
      const targets =
        selectedTargets.length > 0 ? selectedTargets : selectedTarget ? [selectedTarget] : [];
      if (targets.length === 0) return;
      const r2 = (n: number) => Number(n.toFixed(2));
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        for (const t of targets) {
          if (t.kind === 'prop') {
            const x = scene.props.find((p) => p.id === t.id);
            if (x) {
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'npc') {
            const x = scene.npcs.find((n) => n.id === t.id);
            if (x) {
              if (x.embeddedInScene && !x.bakedOrigin) {
                x.bakedOrigin = { x: x.position.x, y: x.position.y, z: x.position.z, rotY: x.rotY };
              }
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'chest') {
            const x = scene.chests.find((c) => c.id === t.id);
            if (x) {
              if (x.embeddedInScene && !x.bakedOrigin) {
                x.bakedOrigin = { x: x.position.x, y: x.position.y, z: x.position.z, rotY: x.rotY };
              }
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'portal') {
            const x = scene.portals.find((p) => p.id === t.id);
            if (x) {
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'trigger') {
            const x = scene.triggers.find((tr) => tr.id === t.id);
            if (x) {
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'light') {
            const x = (scene.lights ?? []).find((l) => l.id === t.id);
            if (x) {
              x.position = { x: r2(x.position.x + delta.x), y: r2(x.position.y + delta.y), z: r2(x.position.z + delta.z) };
            }
          } else if (t.kind === 'waypoint') {
            const parsed = parseWaypointEntityId(t.id);
            if (!parsed) continue;
            const wp = scene.npcs.find((n) => n.id === parsed.npcId)?.behavior?.waypoints[parsed.index];
            if (wp) {
              wp.position = {
                x: r2(wp.position.x + delta.x),
                y: r2(wp.position.y + delta.y),
                z: r2(wp.position.z + delta.z),
              };
            }
          } else if (t.kind === 'spawn') {
            scene.spawnPoint = {
              ...scene.spawnPoint,
              x: r2(scene.spawnPoint.x + delta.x),
              y: r2(scene.spawnPoint.y + delta.y),
              z: r2(scene.spawnPoint.z + delta.z),
            };
          } else if (t.kind === 'sceneNode') {
            scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
            const cur = sceneNodeCurrentMap?.[t.id];
            const prev = scene.sceneNodeOverrides[t.id] ?? {};
            const basePos = prev.position ?? cur?.position ?? { x: 0, y: 0, z: 0 };
            const nextPos = cur?.nextPosition
              ? { x: r2(cur.nextPosition.x), y: r2(cur.nextPosition.y), z: r2(cur.nextPosition.z) }
              : { x: r2(basePos.x + delta.x), y: r2(basePos.y + delta.y), z: r2(basePos.z + delta.z) };
            scene.sceneNodeOverrides[t.id] = {
              ...prev,
              position: nextPos,
              rotation: prev.rotation ?? cur?.rotation,
              scale: prev.scale ?? cur?.scale,
            };
          }
        }
      });
    },

    duplicateSelectedEntity: (sceneNodeWorldPos) => {
      const { selectedTargets, selectedTarget, selectedSceneId, mutateMod } = get();
      const targets = (
        selectedTargets.length > 0 ? selectedTargets : selectedTarget ? [selectedTarget] : []
      ).filter((t) => t.kind !== 'spawn');
      if (targets.length === 0) return;

      const isSinglePos =
        sceneNodeWorldPos &&
        typeof (sceneNodeWorldPos as { x?: unknown }).x === 'number';
      const created: SelectedEditorTarget[] = [];

      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const offset = (pos: { x: number; y: number; z: number }) => ({
          x: Number((pos.x + 1.5).toFixed(2)),
          y: pos.y,
          z: Number((pos.z + 1.5).toFixed(2)),
        });

        for (const t of targets) {
          if (t.kind === 'sceneNode') {
            if (!scene.sceneGltfUrl) continue;
            const nodePath = t.id;
            const rawSeg = (nodePath.split('/').pop() || tr('物体')).replace(/#\d+$/, '');
            const pos = isSinglePos
              ? (sceneNodeWorldPos as { x: number; y: number; z: number })
              : ((sceneNodeWorldPos as Record<string, { x: number; y: number; z: number }> | undefined)?.[
                  nodePath
                ] ?? {
                  x: scene.spawnPoint.x,
                  y: scene.spawnPoint.y,
                  z: scene.spawnPoint.z,
                });
            const newId = makeEntityId('prop');
            scene.props.push({
              id: newId,
              name: tr('{rawSeg} (复制)', { rawSeg }),
              kind: 'rock',
              gltfUrl: `${scene.sceneGltfUrl}#node=${encodeURIComponent(nodePath)}`,
              position: {
                x: Number((pos.x + 1.5).toFixed(2)),
                y: Number(pos.y.toFixed(2)),
                z: Number((pos.z + 1.5).toFixed(2)),
              },
              rotation: { x: 0, y: 0, z: 0 },
              scale: { x: 1, y: 1, z: 1 },
            });
            created.push({ kind: 'prop', id: newId });
          } else if (t.kind === 'prop') {
            const src = scene.props.find((p) => p.id === t.id);
            if (!src) continue;
            const newId = makeEntityId('prop');
            scene.props.push({
              ...deepClone(src),
              id: newId,
              name: tr('{name} 副本', { name: src.name }),
              position: offset(src.position),
            });
            created.push({ kind: 'prop', id: newId });
          } else if (t.kind === 'npc') {
            const src = scene.npcs.find((n) => n.id === t.id);
            if (!src) continue;
            const newId = makeEntityId('npc');
            scene.npcs.push({
              ...deepClone(src),
              id: newId,
              position: offset(src.position),
              embeddedInScene: false,
              targetNodePaths: undefined,
            });
            created.push({ kind: 'npc', id: newId });
          } else if (t.kind === 'chest') {
            const src = scene.chests.find((c) => c.id === t.id);
            if (!src) continue;
            const newId = makeEntityId('chest');
            scene.chests.push({
              ...deepClone(src),
              id: newId,
              name: tr('{name} 副本', { name: src.name }),
              position: offset(src.position),
              embeddedInScene: false,
              targetNodePaths: undefined,
              chestId: undefined,
            });
            created.push({ kind: 'chest', id: newId });
          } else if (t.kind === 'portal') {
            const src = scene.portals.find((p) => p.id === t.id);
            if (!src) continue;
            const newId = makeEntityId('portal');
            scene.portals.push({
              ...deepClone(src),
              id: newId,
              label: tr('{label} 副本', { label: src.label }),
              position: offset(src.position),
              targetNodePaths: undefined,
            });
            created.push({ kind: 'portal', id: newId });
          } else if (t.kind === 'trigger') {
            const src = scene.triggers.find((tr) => tr.id === t.id);
            if (!src) continue;
            const newId = makeEntityId('trig');
            scene.triggers.push({
              ...deepClone(src),
              id: newId,
              name: tr('{name} 副本', { name: src.name }),
              position: offset(src.position),
            });
            created.push({ kind: 'trigger', id: newId });
          } else if (t.kind === 'waypoint') {
            const parsed = parseWaypointEntityId(t.id);
            if (!parsed) continue;
            const npc = scene.npcs.find((n) => n.id === parsed.npcId);
            const wps = npc?.behavior?.waypoints;
            if (!npc || !wps || parsed.index >= wps.length) continue;
            const src = wps[parsed.index];
            const copy = {
              ...deepClone(src),
              position: offset(src.position),
            };
            wps.splice(parsed.index + 1, 0, copy);
            created.push({ kind: 'waypoint', id: makeWaypointEntityId(parsed.npcId, parsed.index + 1) });
          } else if (t.kind === 'light') {
            const src = (scene.lights ?? []).find((l) => l.id === t.id);
            if (!src) continue;
            scene.lights ??= [];
            const newId = makeEntityId('light');
            scene.lights.push({
              ...deepClone(src),
              id: newId,
              name: tr('{name} 副本', { name: src.name }),
              position: offset(src.position),
              sourceGltfUrl: undefined,
              sourceNodePath: undefined,
            });
            created.push({ kind: 'light', id: newId });
          }
        }
      });

      if (created.length > 0) {
        set({
          selectedTargets: created,
          selectedTarget: created[created.length - 1],
        });
      }
    },

    deleteSelectedEntity: () => {
      const { selectedTargets, selectedTarget, selectedSceneId, mutateMod } = get();
      const targets = (
        selectedTargets.length > 0 ? selectedTargets : selectedTarget ? [selectedTarget] : []
      ).filter((t) => t.kind !== 'spawn');
      if (targets.length === 0) return;

      let fallbackTarget: SelectedEditorTarget | null = null;
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const waypointDeletes: Array<{ npcId: string; index: number }> = [];
        for (const t of targets) {
          if (t.kind === 'waypoint') {
            const parsed = parseWaypointEntityId(t.id);
            if (parsed) waypointDeletes.push(parsed);
            continue;
          }
          if (t.kind === 'sceneNode') {
            scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
            scene.sceneNodeOverrides[t.id] = {
              ...(scene.sceneNodeOverrides[t.id] ?? {}),
              visible: false,
            };
          } else if (t.kind === 'prop') {
            scene.props = scene.props.filter((p) => p.id !== t.id);
          } else if (t.kind === 'npc') {
            const doomed = scene.npcs.find((n) => n.id === t.id);
            if (doomed?.targetNodePaths?.length) {
              scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
              for (const np of doomed.targetNodePaths) {
                scene.sceneNodeOverrides[np] = {
                  ...(scene.sceneNodeOverrides[np] ?? {}),
                  visible: false,
                };
              }
            }
            scene.npcs = scene.npcs.filter((n) => n.id !== t.id);
          } else if (t.kind === 'chest') {
            const doomed = scene.chests.find((c) => c.id === t.id);
            if (doomed?.targetNodePaths?.length) {
              scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
              for (const np of doomed.targetNodePaths) {
                scene.sceneNodeOverrides[np] = {
                  ...(scene.sceneNodeOverrides[np] ?? {}),
                  visible: false,
                };
              }
            }
            scene.chests = scene.chests.filter((c) => c.id !== t.id);
          } else if (t.kind === 'portal') {
            scene.portals = scene.portals.filter((p) => p.id !== t.id);
          } else if (t.kind === 'trigger') {
            scene.triggers = scene.triggers.filter((tr) => tr.id !== t.id);
          } else if (t.kind === 'light') {
            scene.lights = (scene.lights ?? []).filter((l) => l.id !== t.id);
          }
        }
        // Delete waypoints from highest index down so indices never shift prematurely.
        waypointDeletes.sort((a, b) => (a.npcId === b.npcId ? b.index - a.index : 0));
        for (const del of waypointDeletes) {
          const npc = scene.npcs.find((n) => n.id === del.npcId);
          if (!npc?.behavior) continue;
          npc.behavior.waypoints.splice(del.index, 1);
          fallbackTarget =
            npc.behavior.waypoints.length > 0
              ? {
                  kind: 'waypoint',
                  id: makeWaypointEntityId(
                    del.npcId,
                    Math.min(del.index, npc.behavior.waypoints.length - 1)
                  ),
                }
              : { kind: 'npc', id: del.npcId };
        }
      });
      set(
        fallbackTarget
          ? { selectedTarget: fallbackTarget, selectedTargets: [fallbackTarget] }
          : { selectedTarget: null, selectedTargets: [] }
      );
    },

    renameEntity: (target, nextName) => {
      const clean = nextName.trim();
      if (!clean) return;
      const { selectedSceneId, mutateMod } = get();
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        if (target.kind === 'prop') {
          const item = scene.props.find((p) => p.id === target.id);
          if (item) item.name = clean;
        } else if (target.kind === 'npc') {
          const item = scene.npcs.find((n) => n.id === target.id);
          if (item) item.displayName = clean;
        } else if (target.kind === 'chest') {
          const item = scene.chests.find((c) => c.id === target.id);
          if (item) item.name = clean;
        } else if (target.kind === 'portal') {
          const item = scene.portals.find((p) => p.id === target.id);
          if (item) item.label = clean;
        } else if (target.kind === 'trigger') {
          const item = scene.triggers.find((tr) => tr.id === target.id);
          if (item) item.name = clean;
        } else if (target.kind === 'light') {
          const item = (scene.lights ?? []).find((l) => l.id === target.id);
          if (item) item.name = clean;
        }
      });
    },

    paintWalkableAt: (pos, overrideMode, overrideRadius) => {
      const { walkablePaintTool, walkableBrushRadius, selectedSceneId, mutateMod } = get();
      const mode = overrideMode ?? (walkablePaintTool !== 'off' ? walkablePaintTool : null);
      if (!mode) return;
      const radius = Math.max(0.4, overrideRadius ?? walkableBrushRadius);
      mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === selectedSceneId);
        if (!scene) return;
        const area = scene.walkableArea ?? {
          cellSize: 1.0,
          cells: {},
          autoUpdateFromObstacles: true,
        };
        const cs = area.cellSize || 1.0;
        if (area.defaultY === undefined) {
          area.defaultY = Number(pos.y.toFixed(2));
        }
        const gx0 = Math.floor((pos.x - radius) / cs);
        const gx1 = Math.floor((pos.x + radius) / cs);
        const gz0 = Math.floor((pos.z - radius) / cs);
        const gz1 = Math.floor((pos.z + radius) / cs);
        let changed = false;
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gz = gz0; gz <= gz1; gz++) {
            const cx = (gx + 0.5) * cs;
            const cz = (gz + 0.5) * cs;
            if (Math.hypot(cx - pos.x, cz - pos.z) > radius + cs * 0.25) continue;
            const key = `${gx},${gz}`;
            if (mode === 'erase') {
              if (key in area.cells) {
                delete area.cells[key];
                changed = true;
              }
            } else if (area.cells[key] !== mode) {
              area.cells[key] = mode;
              changed = true;
            }
          }
        }
        if (changed || !scene.walkableArea) {
          scene.walkableArea = area;
        }
      }, false);
    },

    commitWalkableArea: (area) => {
      const { mod, selectedSceneId, history } = get();
      const idx = mod.scenes.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return;
      const nextScenes = mod.scenes.slice();
      const prevScene = nextScenes[idx];
      const nextScene = { ...prevScene };
      if (area) nextScene.walkableArea = area;
      else delete nextScene.walkableArea;
      nextScenes[idx] = nextScene;
      const nextMod: ModPackage = { ...mod, scenes: nextScenes };
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set({
        mod: nextMod,
        dirty: true,
        history: [...history.slice(-(MAX_UNDO_HISTORY - 1)), mod],
        future: [],
      });
    },

    clearWalkableEdits: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        if (scene.walkableArea) {
          scene.walkableArea = {
            ...scene.walkableArea,
            cells: {},
          };
        }
      });
    },

    setWalkableAutoObstacles: (enabled) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.walkableArea = {
          cellSize: scene.walkableArea?.cellSize ?? 1.0,
          cells: scene.walkableArea?.cells ?? {},
          defaultY: scene.walkableArea?.defaultY,
          autoUpdateFromObstacles: enabled,
        };
      });
    },

    paintTerrainAt: (pos, phase, terrainBounds, opts) => {
      const state = get();
      const mode =
        opts?.mode ?? (state.terrainBrushMode !== 'off' ? state.terrainBrushMode : null);
      if (!mode) return null;
      const radius = opts?.radius ?? state.terrainBrushRadius;
      const strength = opts?.strength ?? state.terrainBrushStrength;
      const layer = opts?.layer ?? state.terrainBrushLayer;
      const sceneId = state.selectedSceneId;

      const curScene = state.mod.scenes.find((s) => s.id === sceneId);
      if (!curScene) return null;

      const fallbackHalf = (curScene.groundSize || 64) * 0.5;
      const effectiveBounds: TerrainBounds = curScene.terrainEdits?.bounds ??
        terrainBounds ?? {
          minX: -fallbackHalf,
          maxX: fallbackHalf,
          minZ: -fallbackHalf,
          maxZ: fallbackHalf,
        };

      let flattenTargetDelta = state.terrainFlattenTarget ?? undefined;
      if (mode === 'flatten' && phase === 'start') {
        const previewEdits =
          curScene.terrainEdits ?? createDefaultTerrainEdits(effectiveBounds, 64);
        flattenTargetDelta = sampleTerrainHeightDelta(previewEdits, pos.x, pos.z);
        set({ terrainFlattenTarget: flattenTargetDelta });
      }

      let resultingEdits: TerrainEditConfig | null = curScene.terrainEdits ?? null;
      state.mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        const edits: TerrainEditConfig = scene.terrainEdits
          ? cloneTerrainEdits(scene.terrainEdits, effectiveBounds, 64)
          : createDefaultTerrainEdits(effectiveBounds, 64);

        const res = applyTerrainBrushStroke(edits, {
          mode,
          worldX: pos.x,
          worldZ: pos.z,
          radius,
          strength,
          layer,
          flattenTargetDelta,
          ...state.terrainBrushProfile,
        });
        if (res.changed || !scene.terrainEdits) {
          if (hasAnyTerrainEdits(edits)) {
            scene.terrainEdits = edits;
            resultingEdits = edits;
          } else {
            delete scene.terrainEdits;
            resultingEdits = null;
          }
        }
      }, false);

      return resultingEdits;
    },

    commitTerrainEdits: (edits) => {
      const { mod, selectedSceneId, history } = get();
      const idx = mod.scenes.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return;
      const nextScenes = mod.scenes.slice();
      const prevScene = nextScenes[idx];
      const nextScene = { ...prevScene };
      if (edits && hasAnyTerrainEdits(edits)) nextScene.terrainEdits = edits;
      else delete nextScene.terrainEdits;
      nextScenes[idx] = nextScene;
      const nextMod: ModPackage = { ...mod, scenes: nextScenes };
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set({
        mod: nextMod,
        dirty: true,
        history: [...history.slice(-(MAX_UNDO_HISTORY - 1)), mod],
        future: [],
        terrainFlattenTarget: null,
      });
    },

    setTerrainTileRepeat: (repeat) => {
      const clamped = Math.max(2, Math.min(48, Math.round(repeat)));
      const sceneId = get().selectedSceneId;
      get().mutateMod(
        (draft) => {
          const scene = draft.scenes.find((s) => s.id === sceneId);
          if (!scene || !scene.terrainEdits) return;
          scene.terrainEdits = {
            ...scene.terrainEdits,
            tileRepeat: clamped,
          };
        },
        true,
        `terrain-tile-repeat:${sceneId}`
      );
    },

    setTerrainLayerTexture: (layerId, textureUrl, terrainBounds) => {
      const sceneId = get().selectedSceneId;
      const trimmed = textureUrl?.trim() || '';
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        const fallbackHalf = (scene.groundSize || 64) * 0.5;
        const baseEdits: TerrainEditConfig = scene.terrainEdits
          ? {
              ...scene.terrainEdits,
              layerTextures: scene.terrainEdits.layerTextures
                ? { ...scene.terrainEdits.layerTextures }
                : undefined,
              customLayers: scene.terrainEdits.customLayers
                ? scene.terrainEdits.customLayers.map((c) => ({ ...c }))
                : undefined,
            }
          : createDefaultTerrainEdits(
              terrainBounds ?? {
                minX: -fallbackHalf,
                maxX: fallbackHalf,
                minZ: -fallbackHalf,
                maxZ: fallbackHalf,
              }
            );
        const customIdx = baseEdits.customLayers?.findIndex((c) => c.id === layerId) ?? -1;
        if (customIdx >= 0 && baseEdits.customLayers) {
          if (!trimmed) return;
          baseEdits.customLayers[customIdx] = {
            ...baseEdits.customLayers[customIdx],
            textureUrl: trimmed,
          };
        } else {
          const nextMap = { ...(baseEdits.layerTextures ?? {}) };
          if (trimmed) nextMap[layerId] = trimmed;
          else delete nextMap[layerId];
          if (Object.keys(nextMap).length > 0) baseEdits.layerTextures = nextMap;
          else delete baseEdits.layerTextures;
        }
        if (hasAnyTerrainEdits(baseEdits)) scene.terrainEdits = baseEdits;
        else delete scene.terrainEdits;
      });
    },

    addCustomTerrainLayer: (layer, terrainBounds) => {
      const state = get();
      const sceneId = state.selectedSceneId;
      const curScene = state.mod.scenes.find((s) => s.id === sceneId);
      if (!curScene) return null;
      const existing = curScene.terrainEdits?.customLayers ?? [];
      if (existing.length >= 8) return null;
      const textureUrl = layer.textureUrl.trim();
      if (!textureUrl) return null;
      const used = new Set(existing.map((c) => c.id));
      let n = 1;
      while (used.has(`custom_${n}`)) n++;
      const newId = `custom_${n}`;
      const newEntry: TerrainCustomLayer = {
        id: newId,
        label: layer.label.trim() || `自定义层 ${n}`,
        swatch: layer.swatch || '#7a9a58',
        textureUrl,
        ...(layer.desc?.trim() ? { desc: layer.desc.trim() } : {}),
      };
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        const fallbackHalf = (scene.groundSize || 64) * 0.5;
        const baseEdits: TerrainEditConfig = scene.terrainEdits
          ? {
              ...scene.terrainEdits,
              customLayers: [...(scene.terrainEdits.customLayers ?? []), newEntry],
            }
          : {
              ...createDefaultTerrainEdits(
                terrainBounds ?? {
                  minX: -fallbackHalf,
                  maxX: fallbackHalf,
                  minZ: -fallbackHalf,
                  maxZ: fallbackHalf,
                }
              ),
              customLayers: [newEntry],
            };
        scene.terrainEdits = baseEdits;
      });
      set({ terrainBrushLayer: newId });
      return newId;
    },

    updateCustomTerrainLayer: (layerId, patch) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.terrainEdits?.customLayers) return;
        const idx = scene.terrainEdits.customLayers.findIndex((c) => c.id === layerId);
        if (idx < 0) return;
        const nextLayers = scene.terrainEdits.customLayers.slice();
        const cur = nextLayers[idx];
        nextLayers[idx] = {
          ...cur,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.swatch !== undefined ? { swatch: patch.swatch } : {}),
          ...(patch.textureUrl !== undefined && patch.textureUrl.trim()
            ? { textureUrl: patch.textureUrl.trim() }
            : {}),
          ...(patch.desc !== undefined ? { desc: patch.desc || undefined } : {}),
        };
        scene.terrainEdits = { ...scene.terrainEdits, customLayers: nextLayers };
      });
    },

    removeCustomTerrainLayer: (layerId) => {
      const sceneId = get().selectedSceneId;
      const wasSelected = get().terrainBrushLayer === layerId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.terrainEdits) return;
        const nextCustom = (scene.terrainEdits.customLayers ?? []).filter((c) => c.id !== layerId);
        const nextSplats: Record<string, Record<string, number>> = {};
        for (const [k, cell] of Object.entries(scene.terrainEdits.splatWeights ?? {})) {
          if (!(layerId in cell)) {
            nextSplats[k] = cell;
            continue;
          }
          const copy = { ...cell };
          delete copy[layerId];
          if (Object.keys(copy).length > 0) nextSplats[k] = copy;
        }
        const next: TerrainEditConfig = {
          ...scene.terrainEdits,
          splatWeights: nextSplats,
        };
        if (nextCustom.length > 0) next.customLayers = nextCustom;
        else delete next.customLayers;
        if (hasAnyTerrainEdits(next)) scene.terrainEdits = next;
        else delete scene.terrainEdits;
      });
      if (wasSelected) set({ terrainBrushLayer: 'grass' });
    },

    clearTerrainHeightEdits: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.terrainEdits) return;
        const next: TerrainEditConfig = {
          ...scene.terrainEdits,
          heightDeltas: {},
        };
        if (hasAnyTerrainEdits(next)) {
          scene.terrainEdits = next;
        } else {
          delete scene.terrainEdits;
        }
      });
    },

    clearTerrainPaintEdits: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.terrainEdits) return;
        const next: TerrainEditConfig = {
          ...scene.terrainEdits,
          splatWeights: {},
        };
        if (hasAnyTerrainEdits(next)) {
          scene.terrainEdits = next;
        } else {
          delete scene.terrainEdits;
        }
      });
    },

    clearAllTerrainEdits: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.terrainEdits) return;
        delete scene.terrainEdits;
      });
    },

    commitFoliageConfig: (foliage) => {
      const { mod, selectedSceneId, history } = get();
      const idx = mod.scenes.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return;
      const nextScenes = mod.scenes.slice();
      const prevScene = nextScenes[idx];
      const nextScene = { ...prevScene };
      if (foliage && hasAnyFoliage(foliage)) nextScene.foliage = foliage;
      else delete nextScene.foliage;
      nextScenes[idx] = nextScene;
      const nextMod: ModPackage = { ...mod, scenes: nextScenes };
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set({
        mod: nextMod,
        dirty: true,
        history: [...history.slice(-(MAX_UNDO_HISTORY - 1)), mod],
        future: [],
      });
    },

    clearFoliage: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.foliage) return;
        delete scene.foliage;
      });
    },

    commitWaterEdits: (water, terrainEdits) => {
      const { mod, selectedSceneId, history } = get();
      const idx = mod.scenes.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return;
      const nextScenes = mod.scenes.slice();
      const prevScene = nextScenes[idx];
      const nextScene = { ...prevScene };
      if (water && hasAnyPaintedWater(water)) nextScene.water = water;
      else delete nextScene.water;
      if (terrainEdits !== undefined) {
        if (hasAnyTerrainEdits(terrainEdits)) nextScene.terrainEdits = terrainEdits;
        else delete nextScene.terrainEdits;
      }
      nextScenes[idx] = nextScene;
      const nextMod: ModPackage = { ...mod, scenes: nextScenes };
      lastCoalesceKey = null;
      lastCoalesceAt = 0;
      set({
        mod: nextMod,
        dirty: true,
        history: [...history.slice(-(MAX_UNDO_HISTORY - 1)), mod],
        future: [],
      });
    },

    updateSceneWaterProps: (patch) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod(
        (draft) => {
          const scene = draft.scenes.find((s) => s.id === sceneId);
          if (!scene?.water) return;
          Object.assign(scene.water, patch);
        },
        true,
        `water-props:${sceneId}`
      );
    },

    clearSceneWater: () => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.water) return;
        delete scene.water;
      });
    },

    createNewScene: (opts) => {
      const existingIds = get().mod.scenes.map((s) => s.id);
      const customCheck = opts?.id ? validateSceneId(opts.id, existingIds) : null;
      const id = customCheck?.ok ? customCheck.id : nextReadableSceneId(existingIds, 'scene');
      get().mutateMod((draft) => {
        const scene: SceneDef = {
          id,
          name: opts?.name?.trim() || tr('新场景 {val}', { val: draft.scenes.length + 1 }),
          subtitle: tr('自定义3D江湖场景'),
          isWorldMap: false,
          theme: 'village',
          groundSize: 64,
          bgmId: 'village',
          ambientColor: '#b7c9d8',
          fogColor: '#1a232e',
          spawnPoint: { x: 0, y: 0, z: 8, rotY: 3.14 },
          props: [],
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
          battleGrid: {
            cols: 12,
            rows: 10,
            cellSize: 2.2,
            originX: -12,
            originZ: -10,
            cells: {},
          },
        };
        draft.scenes.push(scene);
      });
      set({ selectedSceneId: id, selectedTarget: null, selectedTargets: [] });
      return id;
    },

    createNewBattleScene: (opts) => {
      const existingIds = get().mod.scenes.map((s) => s.id);
      const customCheck = opts?.id ? validateSceneId(opts.id, existingIds) : null;
      const id = customCheck?.ok
        ? customCheck.id
        : nextReadableSceneId(existingIds, 'battle_scene');
      get().mutateMod((draft) => {
        const battleCount = draft.scenes.filter((s) => s.isBattleScene).length;
        const cells: SceneDef['battleGrid']['cells'] = {};
        for (const r of [3, 4, 5, 6]) {
          cells[`1,${r}`] = 'player_spawn';
          cells[`10,${r}`] = 'enemy_spawn';
        }
        cells['2,4'] = 'player_spawn';
        cells['2,5'] = 'player_spawn';
        cells['9,4'] = 'enemy_spawn';
        cells['9,5'] = 'enemy_spawn';
        const scene: SceneDef = {
          id,
          name: opts?.name?.trim() || tr('战斗场景 {val}', { val: battleCount + 1 }),
          subtitle: tr('3D 战棋战斗场景'),
          isWorldMap: false,
          isBattleScene: true,
          theme: 'altar',
          groundSize: 56,
          bgmId: '5',
          ambientColor: '#c9bba8',
          fogColor: '#1f232b',
          spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
          props: [],
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
          battleGrid: {
            cols: 12,
            rows: 10,
            cellSize: 2.2,
            originX: -12.1,
            originZ: -9.9,
            cells,
          },
        };
        draft.scenes.push(scene);
      });
      set({ selectedSceneId: id, selectedTarget: null, selectedTargets: [] });
      return id;
    },

    renameSceneId: (oldId, newId) => {
      let result: SceneIdRenameResult = {
        ok: false,
        error: tr('未找到要重命名的场景：{id}', { id: oldId }),
        oldId,
        newId: newId.trim(),
        updatedRefs: 0,
        breakdown: {
          startScene: false,
          worldMap: false,
          portals: 0,
          battles: 0,
          teleports: 0,
          customTableRefs: 0,
        },
        scriptWarnings: [],
        matchingShopIds: [],
      };
      get().mutateMod((draft) => {
        result = renameSceneIdInMod(draft, oldId, newId);
      });
      if (result.ok && result.newId !== oldId) {
        set((s) => ({
          selectedSceneId: s.selectedSceneId === oldId ? result.newId : s.selectedSceneId,
          placementTool:
            s.placementTool?.kind === 'portal' && s.placementTool.targetSceneId === oldId
              ? { ...s.placementTool, targetSceneId: result.newId }
              : s.placementTool,
        }));
      }
      return result;
    },

    promoteBattleArenaToScene: (battleId) => {
      const state = get();
      const battle = state.mod.battles.find((b) => b.id === battleId);
      if (!battle) return null;
      const linked = state.mod.scenes.find((s) => s.id === battle.sceneId);
      if (linked?.isBattleScene && (!battle.battleSceneGltfUrl || linked.sceneGltfUrl === battle.battleSceneGltfUrl)) {
        set({ selectedSceneId: linked.id, selectedTarget: null, selectedTargets: [] });
        return linked.id;
      }

      const arenaUrl = battle.battleSceneGltfUrl?.trim();
      if (arenaUrl) {
        const existingArena = state.mod.scenes.find(
          (s) => s.isBattleScene && s.sceneGltfUrl === arenaUrl
        );
        if (existingArena) {
          get().mutateMod((draft) => {
            const b = draft.battles.find((x) => x.id === battleId);
            if (b) {
              b.sceneId = existingArena.id;
              delete b.battleSceneGltfUrl;
              delete b.battleSceneMetaUrl;
              delete b.shadowOnlyNodePaths;
            }
          });
          set({ selectedSceneId: existingArena.id, selectedTarget: null, selectedTargets: [] });
          return existingArena.id;
        }
      }

      const stem = arenaUrl
        ? arenaUrl.split('/').pop()?.replace(/\.(glb|gltf|fbx|obj)$/i, '') || battle.name
        : battle.name;
      const safeStem = stem.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'arena';
      let nextId = `battle_${safeStem}`;
      const usedIds = new Set(state.mod.scenes.map((s) => s.id));
      let idx = 1;
      while (usedIds.has(nextId)) {
        nextId = `battle_${safeStem}_${idx++}`;
      }

      get().mutateMod((draft) => {
        const b = draft.battles.find((x) => x.id === battleId);
        if (!b) return;
        const baseScene = draft.scenes.find((s) => s.id === b.sceneId) ?? draft.scenes[0];
        const nextScene: SceneDef = {
          id: nextId,
          name: arenaUrl ? tr('战场·{stem}', { stem }) : tr('战场·{name}', { name: b.name }),
          subtitle: tr('由战斗「{name}」提取的 3D 战斗场景', { name: b.name }),
          isWorldMap: false,
          isBattleScene: true,
          sceneGltfUrl: arenaUrl || baseScene?.sceneGltfUrl,
          sceneMetaUrl: b.battleSceneMetaUrl || (arenaUrl ? undefined : baseScene?.sceneMetaUrl),
          shadowOnlyNodePaths: b.shadowOnlyNodePaths ? [...b.shadowOnlyNodePaths] : undefined,
          theme: baseScene?.theme ?? 'altar',
          groundSize: baseScene?.groundSize ?? 56,
          bgmId: b.bgmId || '5',
          ambientColor: baseScene?.ambientColor ?? '#c9bba8',
          fogColor: baseScene?.fogColor ?? '#1f232b',
          spawnPoint: { x: 0, y: 0, z: 0, rotY: 0 },
          props: [],
          npcs: [],
          chests: [],
          portals: [],
          triggers: [],
          battleGrid: deepClone(
            b.battleGrid ??
              (b.battleSceneMetaUrl
                ? {
                    cols: 12,
                    rows: 10,
                    cellSize: 1.5,
                    originX: -9,
                    originZ: -7.5,
                    cells: {},
                  }
                : baseScene?.battleGrid ?? {
                    cols: 12,
                    rows: 10,
                    cellSize: 2.2,
                    originX: -12,
                    originZ: -10,
                    cells: {},
                  })
          ),
        };
        draft.scenes.push(nextScene);
        b.sceneId = nextId;
        delete b.battleSceneGltfUrl;
        delete b.battleSceneMetaUrl;
        delete b.shadowOnlyNodePaths;
      });
      set({ selectedSceneId: nextId, selectedTarget: null, selectedTargets: [] });
      return nextId;
    },

    extractBattleScenesFromBattles: () => {
      let created = 0;
      get().mutateMod((draft) => {
        const res = normalizeBattleScenesInMod(draft);
        created = res.createdCount;
      });
      return created;
    },

    duplicateScene: (sceneId) => {
      const src = get().mod.scenes.find((s) => s.id === sceneId);
      if (!src) return;
      const id = makeEntityId('scene');
      get().mutateMod((draft) => {
        const clone = deepClone(src);
        clone.id = id;
        clone.name = tr('{name} 副本', { name: src.name });
        draft.scenes.push(clone);
      });
      set({ selectedSceneId: id, selectedTarget: null, selectedTargets: [] });
    },

    deleteScene: (sceneId) => {
      const { mod, mutateMod } = get();
      if (mod.scenes.length <= 1) return;
      let nextSelected = '';
      mutateMod((draft) => {
        draft.scenes = draft.scenes.filter((s) => s.id !== sceneId);
        if (draft.startSceneId === sceneId && draft.scenes[0]) {
          draft.startSceneId = draft.scenes[0].id;
        }
        nextSelected = draft.scenes[0]?.id ?? '';
      });
      if (get().selectedSceneId === sceneId) {
        set({ selectedSceneId: nextSelected, selectedTarget: null, selectedTargets: [] });
      }
    },

    placeEntityAt: (pos, rotY = 0) => {
      const { placementTool, continuousPlace, selectedSceneId } = get();
      if (!placementTool) return;

      if (placementTool.kind === 'prop') {
        get().addPropAt(
          placementTool.propKind,
          pos,
          placementTool.gltfUrl,
          placementTool.name,
          rotY
        );
      } else if (placementTool.kind === 'npc') {
        get().addNpcToScene(placementTool.characterId, pos, {
          entityKind: placementTool.entityKind,
          eventId: placementTool.eventId,
          gltfUrl: placementTool.gltfUrl,
          rotY,
        });
      } else if (placementTool.kind === 'chest') {
        get().addChestToScene(pos, {
          name: placementTool.name,
          silver: placementTool.silver,
          gltfUrl: placementTool.gltfUrl,
          rotY,
        });
      } else if (placementTool.kind === 'portal') {
        get().addPortalToScene(placementTool.targetSceneId, pos);
      } else if (placementTool.kind === 'trigger') {
        get().addTriggerToScene(placementTool.eventId, pos);
      } else if (placementTool.kind === 'waypoint') {
        const npcId = placementTool.npcId;
        let newWpId: string | null = null;
        get().mutateMod((draft) => {
          const scene = draft.scenes.find((s) => s.id === selectedSceneId);
          const npc = scene?.npcs.find((n) => n.id === npcId);
          if (!npc) return;
          npc.behavior = npc.behavior
            ? { ...npc.behavior, enabled: true }
            : {
                enabled: true,
                trigger: 'auto',
                loop: 'once',
                speed: 2.2,
                moveAnimation: 'walk',
                snapToGround: true,
                waypoints: [],
              };
          const newIdx = npc.behavior.waypoints.length;
          npc.behavior.waypoints.push({
            position: { x: pos.x, y: pos.y, z: pos.z },
            ...(Math.abs(rotY) > 0.001 ? { rotY: Number(rotY.toFixed(4)) } : {}),
            waitSec: 1.5,
          });
          newWpId = makeWaypointEntityId(npcId, newIdx);
        });
        if (newWpId && !continuousPlace) {
          set({
            selectedTarget: { kind: 'waypoint', id: newWpId },
            selectedTargets: [{ kind: 'waypoint', id: newWpId }],
            placementTool: null,
          });
          return;
        }
      } else if (placementTool.kind === 'spawn') {
        get().mutateMod((draft) => {
          const scene = draft.scenes.find((s) => s.id === selectedSceneId);
          if (scene) {
            scene.spawnPoint = {
              x: pos.x,
              y: pos.y,
              z: pos.z,
              rotY: rotY || scene.spawnPoint.rotY,
            };
          }
        });
        set({
          selectedTarget: { kind: 'spawn', id: 'spawnPoint' },
          selectedTargets: [{ kind: 'spawn', id: 'spawnPoint' }],
          placementTool: null,
        });
        return;
      }

      if (!continuousPlace) {
        set({ placementTool: null });
      }
    },

    addPropAt: (kind, pos, gltfUrl, name, rotY = 0) => {
      const id = makeEntityId('prop');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.props.push({
          id,
          name: name?.trim() || kind,
          kind,
          ...(gltfUrl ? { gltfUrl } : {}),
          position: pos,
          rotation: { x: 0, y: Number(rotY.toFixed(3)), z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        });
      });
      set({ selectedTarget: { kind: 'prop', id }, selectedTargets: [{ kind: 'prop', id }] });
    },

    addNpcToScene: (characterId, pos, opts) => {
      const id = makeEntityId('npc');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        const resolvedCharId =
          draft.characters.find((c) => c.id === characterId)?.id ??
          draft.characters[0]?.id ??
          characterId;
        scene.npcs.push({
          id,
          characterId: resolvedCharId,
          position: pos,
          rotY: Number((opts?.rotY ?? 0).toFixed(3)),
          entityKind: opts?.entityKind ?? 'npc',
          ...(opts?.gltfUrl ? { gltfUrl: opts.gltfUrl } : {}),
          ...(opts?.eventId ? { eventId: opts.eventId } : {}),
          interactRadius: 2.8,
          hiddenByDefault: false,
        });
      });
      set({ selectedTarget: { kind: 'npc', id }, selectedTargets: [{ kind: 'npc', id }] });
    },

    addChestToScene: (pos, opts) => {
      const id = makeEntityId('chest');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.chests.push({
          id,
          name: opts?.name?.trim() || tr('秘宝木箱'),
          position: pos,
          rotY: Number((opts?.rotY ?? 0).toFixed(3)),
          ...(opts?.gltfUrl ? { gltfUrl: opts.gltfUrl } : {}),
          items: draft.items[0] ? [{ itemId: draft.items[0].id, count: 1 }] : [],
          silver: opts?.silver ?? 100,
        });
      });
      set({ selectedTarget: { kind: 'chest', id }, selectedTargets: [{ kind: 'chest', id }] });
    },

    addPortalToScene: (targetSceneId, pos) => {
      const id = makeEntityId('portal');
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        const dest =
          draft.scenes.find((s) => s.id === targetSceneId) ?? draft.scenes[0];
        if (!scene || !dest) return;
        scene.portals.push({
          id,
          label: tr('前往 {name}', { name: dest.name }),
          position: pos,
          radius: 2.5,
          targetSceneId: dest.id,
        });
      });
      set({ selectedTarget: { kind: 'portal', id }, selectedTargets: [{ kind: 'portal', id }] });
    },

    addTriggerToScene: (eventId, pos) => {
      const id = makeEntityId('trig');
      const sceneId = get().selectedSceneId;
      let createdEventId = eventId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        if (!createdEventId) {
          if (draft.events[0]) {
            createdEventId = draft.events[0].id;
          } else {
            createdEventId = makeEntityId('ev');
            draft.events.push({
              id: createdEventId,
              name: tr('区域触发剧情'),
              description: '',
              nodes: [
                {
                  id: 'n_start',
                  type: 'start',
                  position: { x: 80, y: 140 },
                  data: {},
                  next: 'n_msg',
                  outputs: {},
                },
                {
                  id: 'n_msg',
                  type: 'showMessage',
                  position: { x: 320, y: 140 },
                  data: { message: tr('踏入了未知之地……') },
                  outputs: {},
                },
              ],
            });
          }
        }
        scene.triggers.push({
          id,
          name: tr('区域触发器'),
          position: pos,
          radius: 3.2,
          eventId: createdEventId,
          once: true,
          autoTrigger: true,
        });
      });
      set({ selectedTarget: { kind: 'trigger', id }, selectedTargets: [{ kind: 'trigger', id }] });
    },

    addLightToScene: (type, pos, partial) => {
      const id = makeEntityId('light');
      const sceneId = get().selectedSceneId;
      const defaultName =
        type === 'spot'
          ? tr('聚光灯')
          : type === 'directional'
            ? tr('平行补光')
            : tr('点光源');
      const elevatedPos = {
        x: Number(pos.x.toFixed(2)),
        y: Number((pos.y + (type === 'directional' ? 6 : 2.8)).toFixed(2)),
        z: Number(pos.z.toFixed(2)),
      };
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.lights ??= [];
        scene.lights.push({
          id,
          name: defaultName,
          type,
          position: elevatedPos,
          rotation: { x: -Math.PI / 3, y: 0, z: 0 },
          color: type === 'directional' ? '#fff4dc' : '#ffd89c',
          intensity: type === 'directional' ? 1.1 : type === 'spot' ? 3.5 : 2.8,
          distance: type === 'directional' ? 0 : 12,
          decay: type === 'directional' ? 0 : 1.5,
          angleDeg: 38,
          penumbra: 0.35,
          castShadow: false,
          enabled: true,
          ...partial,
        });
      });
      set({ selectedTarget: { kind: 'light', id }, selectedTargets: [{ kind: 'light', id }] });
    },

    createQuickDialogueEventForNpc: (npcId) => {
      const sceneId = get().selectedSceneId;
      const scene = get().mod.scenes.find((s) => s.id === sceneId);
      const npc = scene?.npcs.find((n) => n.id === npcId);
      if (!scene || !npc) return null;

      const ch = get().mod.characters.find((c) => c.id === npc.characterId);
      const npcName = npc.displayName || ch?.name || tr('江湖人士');
      const evId = makeEntityId('ev_npc');

      get().mutateMod((draft) => {
        const targetScene = draft.scenes.find((s) => s.id === sceneId);
        const targetNpc = targetScene?.npcs.find((n) => n.id === npcId);
        if (!targetNpc) return;
        draft.events.push({
          id: evId,
          name: tr('{npcName} 对话剧情', { npcName }),
          description: tr('由场景 {name} 的 {npcName} 触发', { name: scene.name, npcName }),
          nodes: [
            {
              id: 'n_start',
              type: 'start',
              position: { x: 80, y: 140 },
              data: {},
              next: 'n_talk',
              outputs: {},
            },
            {
              id: 'n_talk',
              type: 'talk',
              position: { x: 340, y: 140 },
              data: {
                speakerId: npc.characterId,
                text: tr('少侠安好，此处乃{name}，有何需要老朽效劳的？', { name: scene.name }),
              },
              outputs: {},
            },
          ],
        });
        targetNpc.eventId = evId;
      });
      set({ selectedEventId: evId });
      return evId;
    },

    createQuickLuaScriptForNpc: (npcId) => {
      const sceneId = get().selectedSceneId;
      const scene = get().mod.scenes.find((s) => s.id === sceneId);
      const npc = scene?.npcs.find((n) => n.id === npcId);
      if (!scene || !npc) return null;

      const ch = get().mod.characters.find((c) => c.id === npc.characterId);
      const npcName = npc.displayName || ch?.name || tr('江湖人士');
      const existing = new Set(Object.keys(get().mod.scripts ?? {}));
      const baseSlug = `events/npc_${npc.characterId.replace(/[^a-zA-Z0-9_-]/g, '') || 'talk'}`;
      let scriptKey = baseSlug;
      let suffix = 1;
      while (existing.has(scriptKey)) {
        scriptKey = `${baseSlug}_${suffix++}`;
      }
      const eventRef = `${scriptKey}#run`;
      const safeSpeakerName = npcName.replace(/['\\]/g, '');
      const safeSceneName = scene.name.replace(/['\\]/g, '');
      const code = [
        "import type { StoryContext } from 'jyx3';",
        '',
        tr('// 场景「{safeSceneName}」NPC「{safeSpeakerName}」交互脚本', { safeSceneName, safeSpeakerName }),
        'export async function run(ctx: StoryContext): Promise<void> {',
        tr('  await ctx.talk(0, \'少侠安好，此处乃{safeSceneName}，有何需要{safeSpeakerName}效劳的？\', \'talkname0\', 1);', { safeSceneName, safeSpeakerName }),
        '}',
        '',
      ].join('\n');

      get().mutateMod((draft) => {
        const targetScene = draft.scenes.find((s) => s.id === sceneId);
        const targetNpc = targetScene?.npcs.find((n) => n.id === npcId);
        if (!targetNpc) return;
        draft.scripts = {
          ...(draft.scripts ?? {}),
          [scriptKey]: code,
        };
        targetNpc.eventId = eventRef;
      });
      set({ selectedLuaScriptKey: scriptKey });
      return eventRef;
    },

    paintBattleCell: (col, row) => {
      const { selectedSceneId } = get();
      get().paintBattleGridCell({ kind: 'scene', sceneId: selectedSceneId }, col, row);
    },

    paintBattleGridCell: (target, col, row) => {
      const { paintTool, mutateMod } = get();
      if (paintTool === 'off') return;
      const key = `${col},${row}`;
      mutateMod((draft) => {
        if (target.kind === 'scene') {
          const scene = draft.scenes.find((s) => s.id === target.sceneId);
          if (!scene) return;
          if (paintTool === 'walkable') {
            delete scene.battleGrid.cells[key];
          } else {
            scene.battleGrid.cells[key] = paintTool;
          }
          return;
        }
        const battle = draft.battles.find((b) => b.id === target.battleId);
        if (!battle) return;
        if (!battle.battleGrid) {
          const linked = draft.scenes.find((s) => s.id === battle.sceneId) ?? draft.scenes[0];
          battle.battleGrid = deepClone(
            linked?.battleGrid ?? {
              cols: 12,
              rows: 10,
              cellSize: 2.2,
              originX: -12,
              originZ: -10,
              cells: {},
            }
          );
        }
        if (paintTool === 'walkable') {
          delete battle.battleGrid.cells[key];
        } else {
          battle.battleGrid.cells[key] = paintTool;
        }
      }, false);
    },

    registerModelAssets: (entries) => {
      if (!entries || entries.length === 0) return;
      get().mutateMod((draft) => {
        const list = [...(draft.assets ?? [])];
        for (const next of entries) {
          const normPath = next.path.replace(/\\/g, '/').replace(/^\.\//, '');
          const col = next.collection?.trim() || DEFAULT_LOCAL_COLLECTION;
          const normalized = { ...next, path: normPath, collection: col };
          const idx = list.findIndex((a) => a.path === normalized.path);
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...normalized };
          } else {
            list.push(normalized);
          }
          if (draft.ignoredAssetPaths?.length) {
            draft.ignoredAssetPaths = draft.ignoredAssetPaths.filter(
              (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() !== normPath.toLowerCase()
            );
            if (draft.ignoredAssetPaths.length === 0) {
              delete draft.ignoredAssetPaths;
            }
          }
          if (
            col !== DEFAULT_BUILTIN_COLLECTION &&
            col !== DEFAULT_LOCAL_COLLECTION &&
            !(draft.assetCollections ?? []).includes(col)
          ) {
            draft.assetCollections = [...(draft.assetCollections ?? []), col];
          }
        }
        draft.assets = list;
      });
    },

    updateModAsset: (relPath, patch) => {
      get().mutateMod((draft) => {
        if (!draft.assets) return;
        const target = draft.assets.find((a) => a.path === relPath);
        if (!target) return;
        if (patch.name !== undefined) {
          const trimmed = patch.name.trim();
          if (trimmed) target.name = trimmed;
        }
        if (patch.category !== undefined) {
          target.category = patch.category;
        }
        if (patch.collection !== undefined) {
          const col = patch.collection.trim() || DEFAULT_LOCAL_COLLECTION;
          target.collection = col;
          if (
            col !== DEFAULT_BUILTIN_COLLECTION &&
            col !== DEFAULT_LOCAL_COLLECTION &&
            !(draft.assetCollections ?? []).includes(col)
          ) {
            draft.assetCollections = [...(draft.assetCollections ?? []), col];
          }
        }
        if (patch.tags !== undefined) {
          const cleaned = patch.tags.map((t) => t.trim()).filter(Boolean);
          target.tags = cleaned.length > 0 ? cleaned : undefined;
        }
        if (patch.description !== undefined) {
          target.description = patch.description.trim() || undefined;
        }
        if (patch.sizeBytes !== undefined) {
          target.sizeBytes = patch.sizeBytes;
        }
      });
    },

    removeModelAsset: (relPath, opts) => {
      const norm = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
      get().mutateMod((draft) => {
        if (draft.assets) {
          draft.assets = draft.assets.filter(
            (a) => a.path.replace(/\\/g, '/').replace(/^\.\//, '') !== norm
          );
        }
        const existingIgnored = (draft.ignoredAssetPaths ?? []).filter(
          (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() !== norm.toLowerCase()
        );
        if (opts?.ignoreOnDisk) {
          draft.ignoredAssetPaths = [...existingIgnored, norm];
        } else if (existingIgnored.length > 0) {
          draft.ignoredAssetPaths = existingIgnored;
        } else {
          delete draft.ignoredAssetPaths;
        }
      });
    },

    addAssetCollection: (rawName) => {
      const name = rawName.trim();
      if (!name || name === DEFAULT_BUILTIN_COLLECTION || name === DEFAULT_LOCAL_COLLECTION) return;
      get().mutateMod((draft) => {
        const list = draft.assetCollections ?? [];
        if (!list.includes(name)) {
          draft.assetCollections = [...list, name];
        }
      });
    },

    renameAssetCollection: (oldRaw, newRaw) => {
      const oldName = oldRaw.trim();
      const newName = newRaw.trim();
      if (
        !oldName ||
        !newName ||
        oldName === newName ||
        oldName === DEFAULT_BUILTIN_COLLECTION ||
        oldName === DEFAULT_LOCAL_COLLECTION
      ) {
        return;
      }
      get().mutateMod((draft) => {
        draft.assetCollections = Array.from(
          new Set(
            (draft.assetCollections ?? [])
              .map((c) => (c === oldName ? newName : c))
              .filter(
                (c) => c !== DEFAULT_BUILTIN_COLLECTION && c !== DEFAULT_LOCAL_COLLECTION
              )
          )
        );
        for (const asset of draft.assets ?? []) {
          if (asset.collection === oldName) asset.collection = newName;
        }
        if (draft.builtinAssetCollections) {
          for (const [k, v] of Object.entries(draft.builtinAssetCollections)) {
            if (v === oldName) {
              if (newName === DEFAULT_BUILTIN_COLLECTION) {
                delete draft.builtinAssetCollections[k];
              } else {
                draft.builtinAssetCollections[k] = newName;
              }
            }
          }
          if (Object.keys(draft.builtinAssetCollections).length === 0) {
            delete draft.builtinAssetCollections;
          }
        }
      });
    },

    deleteAssetCollection: (rawName) => {
      const name = rawName.trim();
      if (!name || name === DEFAULT_BUILTIN_COLLECTION || name === DEFAULT_LOCAL_COLLECTION) return;
      get().mutateMod((draft) => {
        draft.assetCollections = (draft.assetCollections ?? []).filter((c) => c !== name);
        if (draft.assetCollections.length === 0) {
          delete draft.assetCollections;
        }
        for (const asset of draft.assets ?? []) {
          if (asset.collection === name) asset.collection = DEFAULT_LOCAL_COLLECTION;
        }
        if (draft.builtinAssetCollections) {
          for (const [k, v] of Object.entries(draft.builtinAssetCollections)) {
            if (v === name) delete draft.builtinAssetCollections[k];
          }
          if (Object.keys(draft.builtinAssetCollections).length === 0) {
            delete draft.builtinAssetCollections;
          }
        }
      });
    },

    setBuiltinAssetCollection: (assetKey, rawCollection) => {
      const col = rawCollection.trim() || DEFAULT_BUILTIN_COLLECTION;
      get().mutateMod((draft) => {
        const map = { ...(draft.builtinAssetCollections ?? {}) };
        if (col === DEFAULT_BUILTIN_COLLECTION) {
          delete map[assetKey];
        } else {
          map[assetKey] = col;
          if (
            col !== DEFAULT_LOCAL_COLLECTION &&
            !(draft.assetCollections ?? []).includes(col)
          ) {
            draft.assetCollections = [...(draft.assetCollections ?? []), col];
          }
        }
        draft.builtinAssetCollections = Object.keys(map).length > 0 ? map : undefined;
      });
    },

    updateSceneNodeOverride: (nodePath, patch) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
        scene.sceneNodeOverrides[nodePath] = {
          ...(scene.sceneNodeOverrides[nodePath] ?? {}),
          ...patch,
        };
      });
    },

    resetSceneNodeOverride: (nodePath) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene?.sceneNodeOverrides) return;
        delete scene.sceneNodeOverrides[nodePath];
        if (Object.keys(scene.sceneNodeOverrides).length === 0) {
          delete scene.sceneNodeOverrides;
        }
      });
    },

    detachBakedEntity: (kind, id) => {
      const sceneId = get().selectedSceneId;
      get().mutateMod((draft) => {
        const scene = draft.scenes.find((s) => s.id === sceneId);
        if (!scene) return;
        if (kind === 'npc') {
          const npc = scene.npcs.find((n) => n.id === id);
          if (!npc) return;
          if (npc.targetNodePaths?.length) {
            scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
            for (const np of npc.targetNodePaths) {
              scene.sceneNodeOverrides[np] = {
                ...(scene.sceneNodeOverrides[np] ?? {}),
                visible: false,
              };
            }
          }
          npc.embeddedInScene = false;
          npc.targetNodePaths = undefined;
          npc.bakedOrigin = undefined;
          if (npc.entityKind === 'object' || npc.entityKind === 'bed') {
            npc.entityKind = 'npc';
          }
        } else {
          const chest = scene.chests.find((c) => c.id === id);
          if (!chest) return;
          if (chest.targetNodePaths?.length) {
            scene.sceneNodeOverrides = scene.sceneNodeOverrides ?? {};
            for (const np of chest.targetNodePaths) {
              scene.sceneNodeOverrides[np] = {
                ...(scene.sceneNodeOverrides[np] ?? {}),
                visible: false,
              };
            }
          }
          chest.embeddedInScene = false;
          chest.targetNodePaths = undefined;
          chest.bakedOrigin = undefined;
          chest.chestId = undefined;
        }
      });
    },
  };
});

export type { BattleDef, CharacterDef, EventGraph, ItemDef, ShopDef, SkillDef };
