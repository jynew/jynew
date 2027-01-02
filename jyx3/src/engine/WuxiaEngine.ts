import * as THREE from 'three';
import { AdaptiveQuality, detectMobileBrowser, deviceQuality, graphicsBackend } from './core/graphicsQuality';
import {
  getRuntimeAssetContextVersion,
  isLocalModAssetPath,
} from '../assets/assetResolver';
import { canPreloadScene, readModLoadMode } from '../platform/modLoadMode';
import { setModI18nPlayerName, t } from '../core/i18n';
import { canvasFraction, gameDelta, viewportTurn } from './core/gameViewport';
import type { BattleState, GridCoord } from '../core/battle/battleEngine';
import {
  classifyJyx2AssetName,
  extractAssetBaseName,
  formatJyx2AssetLabel,
  isStructuralFolderName,
  type SceneObjectSummary,
  type ScenePrefabTemplate,
} from '../core/editor/sceneAssetCatalog';
import type { SceneGlbHierarchyNode, SceneGlbNodeKind } from '../core/editor/sceneHierarchy';
import {
  applyTerrainBrushStroke,
  cloneTerrainEdits,
  createDefaultTerrainEdits,
  hasAnyTerrainEdits,
  sampleTerrainHeightDelta,
  type TerrainBrushProfileOptions,
} from '../core/editor/terrainBrush';
import {
  applyFoliageBrushStroke,
  cloneFoliageConfig,
  hasAnyFoliage,
  type FoliageSpeciesRule,
} from '../core/editor/foliageBrush';
import { getModRules, resolveScenePlayerSpeed } from '../core/rules/modRules';
import {
  applyWaterBrushStroke,
  cloneWaterConfig,
  createDefaultWaterConfig,
  hasAnyPaintedWater,
  type WaterElevationMode,
} from '../core/editor/waterBrush';
import type {
  BattleGridConfig,
  ItemDef,
  SceneAtmosphere,
  SceneDef,
  SceneFoliageConfig,
  SceneWaterConfig,
  TerrainBounds,
  TerrainEditConfig,
  WalkableAreaConfig,
} from '../core/schema/modSchema';
import { overridesNodeTransform, resolvePropCollidable } from '../core/schema/modSchema';
import { isHiddenNpcEventOverrideActive } from '../core/rpg/sceneObjects';
import { BattleStageRenderer } from './battle/BattleStageRenderer';
import { createVfxShaderWarmupGroup } from './battle/Jyx2VfxPlayer';
import { CameraRig, FOLLOW_ORBIT_YAW_SENSITIVITY } from './camera/CameraRig';
import { loadNativeCharacter } from './character/CharacterAnimator';
import {
  NpcBehaviorRunner,
  type NpcBehaviorMoveCommand,
} from './character/NpcBehaviorRunner';
import { loadJyx2MotionBank } from './character/Jyx2MotionBank';
import { StoryMotion, type TimelineOptions } from './character/StoryMotion';
import {
  CharacterController,
  getHitGeometricNormalY,
  isWalkableSurfaceMesh,
} from './character/CharacterController';
import {
  NavMeshPathfinder,
  NAV_AREA_NORMAL,
  NAV_AREA_SECRET,
  NAV_AREA_WATER,
  type VacatedNavOpening,
} from './character/NavMeshPathfinder';
import {
  disposeObjectSubtree,
  fetchChestClips,
  loadNativeModelAsset,
  primeSceneBytes,
  primeSceneRequests,
  waitAnimationFrames,
  waitForPendingTextures,
  trackPendingAsset,
  type SceneTextureReport,
} from './core/AssetCache';
import { EngineCore } from './core/EngineCore';
import { matchesGlbPath, resolveIndexedGlbNode } from './core/glbNodeIndex';
import { finishPendingShaderLinks, PostProcessingPipeline } from './core/PostProcessingPipeline';
import { canReuseStaticScene, returnSceneBudget, SceneReturnCache } from './pipeline/SceneReturnCache';
import { warmArrival } from './pipeline/SceneWarmup';
import { SceneVfxSystem } from './pipeline/SceneVfxSystem';
import type {
  AnimatedCharacterHandle,
  BattleGridOverlayState,
  BattleVfxRequest,
  BoatPromptInfo,
  CharacterCatalogEntry,
  CharacterClipKey,
  ChestClipCatalog,
  ChestClipData,
  EditorCameraState,
  EditorCameraViewPreset,
  EditorEntityKind,
  EditorFoliageBrushMode,
  EditorGizmoMode,
  EditorGizmoSpace,
  EditorPlacementGhostSpec,
  EditorShadingMode,
  EditorTerrainBrushMode,
  EditorWalkablePaintMode,
  EditorWaterBrushMode,
  EngineMode,
  EngineWorldBoatState,
  GraphicsQuality,
  Jyx2NavObstacleMeta,
  SceneAtmosphereOverrides,
  ScreenLabelItem,
  SelectedEditorTarget,
  ViewportMode,
  WuxiaEngineCallbacks,
} from './core/types';
import { makeWaypointEntityId } from './core/types';
import { SceneEditorController } from './editor/SceneEditorController';
import { getMaterialProfileRevision } from '../assets/modelProfiles';
import { EnvironmentRig } from './pipeline/EnvironmentRig';
import { revealMapPlayer, worldCaveTarget } from './pipeline/WorldLandmarks';
import {
  applyPropMaterialOverrides,
  checkActorOcclusion,
  createOutlineMaterial,
  applyOutlineQuality,
  applySceneQuality,
  isTerrainMeshNode,
} from './pipeline/NativeMaterialSystem';
import {
  buildScenePropObject,
  composeNativeScene,
  syncCrowdBatchVisibility,
  type ComposedSceneHandle,
} from './pipeline/NativeSceneComposer';
import {
  applyTerrainEditsToMesh,
  getTerrainWorldBounds,
} from './pipeline/NativeTerrainSystem';
import { SceneSurfaceCache, terrainGrid } from './pipeline/TerrainGrid';
import {
  createBedMesh,
  createCharacterRig,
  poseFigure,
  type CharacterRig,
  createChestMesh,
  createPropMesh,
  createSpawnPointMarkerMesh,
  createSteleMesh,
  createTriggerMarkerMesh,
  createWaypointMarkerMesh,
} from './pipeline/WuxiaPrefabs';

/**
 * Selects the best ground hit under a pointer raycast, skipping non-walkable canopies,
 * grass details, foliage scatter, vertical walls, and elevated roofs far above the player.
 * Exported for deterministic unit testing (Feedback Row 364).
 */
export function pickWalkableGroundHit(
  hits: THREE.Intersection[],
  opts: {
    floorTarget?: THREE.Object3D | null;
    playerY: number;
    navMesh?: NavMeshPathfinder | null;
    allowElevatedOnNav?: boolean;
  }
): THREE.Intersection | null {
  for (let i = 0; i < hits.length; i++) {
    const h = hits[i];
    if (!isWalkableSurfaceMesh(h.object, opts.floorTarget ?? null)) continue;
    if (getHitGeometricNormalY(h) < 0.55) continue;
    const dy = Math.abs(h.point.y - opts.playerY);
    if (dy > 3.5) {
      if (!opts.allowElevatedOnNav || !opts.navMesh || opts.navMesh.isEmpty) continue;
      if (!opts.navMesh.sampleAt(h.point.x, h.point.z, h.point.y).inside) continue;
    }
    return h;
  }
  return null;
}

/**
 * Modular Three.js Native Wuxia Engine orchestrator.
 * Replaces the monolithic legacy SceneRenderer with focused systems:
 * EngineCore, PostProcessingPipeline, EnvironmentRig, NativeSceneComposer,
 * CharacterController + NavMeshPathfinder, CameraRig, BattleStageRenderer, SceneEditorController.
 */
/**
 * Resolves explicit or ancestor-propagated visibility/active state for scene node paths.
 * When `propagateAncestorTrue` is enabled (used for NavMeshObstacle groups such as `GasWalls1/Wall`
 * whose nodes are omitted from GLB), an ancestor `true` activates child obstacles unless a child
 * explicitly overrides its state or another ancestor is `false`.
 */
export function resolveSceneObjectStateMap(
  sceneObjectStates: Record<string, boolean>,
  sceneId: string,
  paths: string[],
  normalize: (p: string) => string = (p) => p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, ''),
  opts?: { propagateAncestorTrue?: boolean }
): boolean | undefined {
  if (!paths || paths.length === 0) return undefined;
  const prefix = `${sceneId}:`;
  const canonicalStates = new Map<string, boolean>();
  for (const [fullKey, val] of Object.entries(sceneObjectStates)) {
    if (!fullKey.startsWith(prefix)) continue;
    const canon = normalize(fullKey.slice(prefix.length)).replace(/^Level\//, '');
    if (canon) canonicalStates.set(canon, val);
  }
  let anySelfState: boolean | undefined;
  let blockedByAncestor = false;
  let enabledByAncestor = false;
  for (const rawPath of paths) {
    const cleanPath = normalize(rawPath).replace(/^Level\//, '');
    let selfState: boolean | undefined = canonicalStates.get(cleanPath);
    let ancFalse = false;
    let ancTrue = false;
    for (const [objPath, val] of canonicalStates.entries()) {
      if (cleanPath === objPath || cleanPath.endsWith(`/${objPath}`)) {
        if (selfState === undefined) selfState = val;
      } else if (cleanPath.startsWith(`${objPath}/`) || cleanPath.includes(`/${objPath}/`)) {
        if (val === false) ancFalse = true;
        else if (opts?.propagateAncestorTrue && val === true) ancTrue = true;
      }
    }
    if (ancFalse) blockedByAncestor = true;
    else if (selfState !== undefined) anySelfState = selfState;
    else if (ancTrue) enabledByAncestor = true;
  }
  if (anySelfState !== undefined) return anySelfState;
  if (blockedByAncestor) return false;
  if (enabledByAncestor) return true;
  return undefined;
}

export class WuxiaEngine {
  private adaptiveQuality?: { monitor: AdaptiveQuality; paused: boolean; changed: (level: GraphicsQuality) => void };

  private backend?: ReturnType<typeof graphicsBackend>;
  private staticTerrainRange = false;
  private autoCompatFallbackApplied = false;
  private postFallbackTriggered = false;

  public configureGraphicsBudget(requested: GraphicsQuality, automatic: boolean): GraphicsQuality {
    if (!this.backend) {
      const { renderer } = this.core;
      const gl = renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      const adapter = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      this.backend = graphicsBackend(renderer.capabilities.maxTextureSize, adapter);
      this.staticTerrainRange = !this.core.isMobile() && /AMD Radeon\(TM\) Graphics.*Direct3D11/i.test(adapter);
    }
    this.core.setAutomaticBudget(automatic, this.backend === 'software');
    return automatic ? this.automaticGraphicsLevel(requested) : requested;
  }

  public graphicsAdvice(quality: GraphicsQuality) {
    return {
      recommended: this.automaticGraphicsLevel(deviceQuality()),
      height: this.core.getResolutionLimit(quality).height,
    };
  }

  private automaticGraphicsLevel(requested: GraphicsQuality): GraphicsQuality {
    if (this.backend === 'software' || this.backend === 'limited') return 'low';
    if ((this.backend === 'integrated' || this.core.isMobile()) && (requested === 'high' || requested === 'extreme')) {
      return 'medium';
    }
    return requested;
  }

  public watchAutomaticQuality(changed?: (level: GraphicsQuality) => void, paused = false): void {
    this.adaptiveQuality = changed ? { monitor: new AdaptiveQuality(), paused, changed } : undefined;
  }

  private readonly core: EngineCore;
  private readonly post: PostProcessingPipeline;
  private readonly env: EnvironmentRig;
  private readonly cameraRig: CameraRig;
  private readonly player: CharacterController;
  private readonly battleStage: BattleStageRenderer;
  private battleShaderWarmup?: THREE.Group;
  private readonly editor: SceneEditorController;
  private readonly callbacks: WuxiaEngineCallbacks;

  private readonly worldGroup = new THREE.Group();
  private composedScene: ComposedSceneHandle | null = null;
  private sceneVfx: SceneVfxSystem | null = null;
  private alphaSampleCache = new WeakMap<
    object,
    { data: Uint8ClampedArray; w: number; h: number } | null
  >();
  private currentSceneDef: SceneDef | null = null;
  private pendingMovePlayer: { targetName: string; parentPath?: string; targetObj?: string } | null = null;
  private loadSeq = 0;
  private readonly sceneReturns = new SceneReturnCache();
  private portalRead = 0;
  private playerUrl?: string;
  private preparedPlayer?: { url: string; revision: number; model: AnimatedCharacterHandle };
  private readonly drawnScenes = new WeakSet<ComposedSceneHandle>();
  private readonly preparedNavigation = new WeakMap<ComposedSceneHandle, NavMeshPathfinder>();
  private readonly sceneSurfaces = new SceneSurfaceCache();
  private sceneReady = false;
  private composingWorld = false;
  private worldNavigation?: {
    def: SceneDef;
    revision: number;
    meta: ComposedSceneHandle['meta'];
    trees: ComposedSceneHandle['worldTreeColliders'];
    nav: NavMeshPathfinder;
  };
  private entitySyncSeq = 0;
  private mode: EngineMode = 'explore';
  /** Runtime weather layered over exploration scenes (and optionally outdoor battle stages). */
  private sceneWeather: SceneAtmosphereOverrides | null = null;
  private currentBattleLightingScene: SceneDef | null = null;
  private rafId: number | null = null;
  private disposed = false;
  private editorSelectedTarget: SelectedEditorTarget | null = null;
  private editorSelectedTargets: SelectedEditorTarget[] = [];
  private editorBattlePainting = false;
  private lastBattlePaintedKey = '';
  private editorMarqueeStart: { x: number; y: number } | null = null;
  private editorMarqueeActive = false;
  private editorWalkablePainting = false;
  private lastWalkablePaintAt = 0;
  private pendingWalkableArea: WalkableAreaConfig | null = null;
  private pendingWalkableDirty = false;
  private editorTerrainPainting = false;
  private lastTerrainPaintAt = 0;
  private pendingTerrainEdits: TerrainEditConfig | null = null;
  private pendingTerrainDirty = false;
  private pendingTerrainHeightsDirty = false;
  private pendingTerrainFlattenTarget: number | undefined = undefined;
  private editorFoliagePainting = false;
  private lastFoliagePaintAt = 0;
  private pendingFoliageConfig: SceneFoliageConfig | null = null;
  private pendingFoliageDirty = false;
  private editorWaterPainting = false;
  private lastWaterPaintAt = 0;
  private pendingWaterConfig: SceneWaterConfig | null = null;
  private pendingWaterTerrainEdits: TerrainEditConfig | null = null;
  private pendingWaterDirty = false;
  private pendingWaterTerrainDirty = false;
  private pendingWaterTerrainHeightsDirty = false;
  private pendingWaterLevelY: number | undefined = undefined;
  private lastLiveCollisionRebuildAt = 0;

  private characterCatalog = new Map<string, CharacterCatalogEntry>();
  private entityObjects = new Map<string, { kind: EditorEntityKind; id: string; obj: THREE.Object3D }>();
  private entityVisualSigs = new Map<string, string>();
  private propWindByKey = new Map<
    string,
    Array<{ uTime: { value: number }; uWindStrength: { value: number } }>
  >();
  private overriddenSceneNodePaths = new Set<string>();
  private allowSceneNodePicking = true;
  private entityTargetPaths = new Map<string, string[]>();
  private pickableEntities: THREE.Object3D[] = [];
  private interactProxyRings: THREE.Mesh[] = [];
  private activeWaypointNpcId: string | null = null;
  private waypointRouteGroup: THREE.Group | null = null;
  private chestLids = new Map<string, THREE.Object3D>();
  private portalsList: Array<{ id: string; obj: THREE.Object3D }> = [];
  private bigMapLabelSprites: Array<{
    portalId: string;
    isHome: boolean;
    sprite: THREE.Sprite;
    tex: THREE.Texture;
    mat: THREE.SpriteMaterial;
  }> = [];
  private lastEmittedLabelCount = -1;
  private npcHandles: AnimatedCharacterHandle[] = [];
  private figures = new Map<THREE.Object3D, CharacterRig>();
  private npcHandlesById = new Map<string, AnimatedCharacterHandle>();
  private npcBehaviors = new NpcBehaviorRunner();

  private openedChests = new Set<string>();
  private openedChestIds = new Set<string>();
  private hiddenEntities = new Set<string>();
  private triggeredOnce = new Set<string>();
  private insideTriggerIds = new Set<string>();
  private eventOverrides: Record<
    string,
    { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean }
  > = {};
  private fixObjectFlags: Record<string, string> = {};
  private sceneObjectStates: Record<string, boolean> = {};
  private chestClipsCache: ChestClipCatalog | null = null;
  private activeChestAnims: Array<{
    node: THREE.Object3D;
    clip: ChestClipData;
    elapsed: number;
    cmdId?: number;
    hideOnEnd?: boolean;
    entityObj?: THREE.Object3D;
    allNodes?: THREE.Object3D[];
  }> = [];
  private boatNode: THREE.Object3D | null = null;
  private ownedBoatNode: THREE.Object3D | null = null;
  private boatInitialTransform: { x: number; y: number; z: number; rotY: number } | null = null;
  private boatMinShoreY: number | null = null;
  private onBoat = false;
  private savedWorldBoat: EngineWorldBoatState | null = null;
  private lastBoatPromptKey = '';
  private occlusionCache = new Map<
    string,
    { root: THREE.Object3D; px: number; py: number; pz: number; tx: number; ty: number; tz: number; result: boolean }
  >();
  private lastEmittedBoat: { x: number; z: number; onBoat: boolean } = { x: NaN, z: NaN, onBoat: false };
  /** Character roots (parents of skinned meshes) in the current scene GLB, collected once per GLB root. */
  private sceneCharacterNodes: { root: THREE.Object3D; nodes: THREE.Object3D[] } | null = null;
  private characterColliderCooldown = 0;
  private lastDynamicChestObstacleSig = '';
  private characterCollidersActive = false;
  private activeCharacterColliderUuids = new Set<string>();
  private inputBlocked = false;
  private playerName = '小虾米';

  private highlightedKey: string | null = null;
  private highlightedRestore: Array<() => void> = [];
  private highlightedOutlineTargets: Array<{ mat: THREE.MeshBasicMaterial; baseNdc: number }> = [];

  private readonly story: StoryMotion;
  private roleAnimations: Record<string, string> = {};
  private fallbackTimeline?: string;
  private rotateKeys = new Set<string>();

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private isLmbDown = false;
  private isRmbDown = false;
  private editorRmbDown = false;
  private editorRmbDrag = 0;
  private editorMmbDown = false;
  private editorAltLmbDown = false;
  private editorAltRmbDown = false;
  private editorHandPanDown = false;
  private editorFlyUsed = false;
  private editorFlyKeys = new Set<string>();
  private editorShadingMode: EditorShadingMode = 'shaded';
  private origWireframeMap = new WeakMap<THREE.Material, boolean>();
  private lastEditorCamSig = '';
  private activeEditorNavPointerId: number | null = null;
  private activeRmbPointerId: number | null = null;
  private lmbDownTime = 0;
  private rmbDownTime = 0;
  private lmbDragDistance = 0;
  private rmbDragDistance = 0;
  private lastHoldWalkTime = 0;
  private lastPointerPos = { x: 0, y: 0 };
  private hoverCooldown = 0;
  private nearCooldown = 0;
  private labelCooldown = 0;
  private lastFrameTimeMs = 0;
  private readonly actorCutoutTarget = new THREE.Vector3(0, -999, 0);
  private readonly actorCutoutWeight = { value: 0 };
  private readonly actorScaleUniform = { value: 1 };
  private readonly terrainRevealWeight = { value: 0 };
  private readonly lastOcclusionCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly lastOcclusionActorPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private occlusionCheckCooldown = 0;
  private actorOccludedByScene = false;
  private actorOccludedByTerrain = false;
  private mapRevealSetVisible: ((visible: boolean) => void) | null = null;

  constructor(
    container: HTMLElement,
    callbacks: WuxiaEngineCallbacks = {},
    initialQuality: GraphicsQuality = 'extreme',
    private standby = false
  ) {
    this.callbacks = callbacks;
    this.core = new EngineCore(container, initialQuality);
    this.post = new PostProcessingPipeline(this.core, initialQuality);
    this.post.setEdgeResolve(true);
    this.env = new EnvironmentRig(this.core, this.post);
    this.cameraRig = new CameraRig(this.core.camera, this.core.renderer.domElement);

    this.worldGroup.name = 'NativeExploreWorld';
    this.core.scene.add(this.worldGroup);

    this.player = new CharacterController(this.worldGroup);
    this.story = new StoryMotion({
      world: this.worldGroup,
      player: this.player,
      find: path => this.findSceneNodesByPath(path)[0],
      handle: path => this.findRoleHandle(path),
      prepare: group => this.applyCurrentQuality(group),
      focus: point => this.cameraRig.setCutsceneFocus(point),
      complete: id => this.callbacks.onCutsceneDone?.(id),
    });
    this.battleStage = new BattleStageRenderer(this.cameraRig);
    this.battleStage.setQuality(initialQuality, this.core.getMaxAnisotropy(), this.post.samples);
    this.core.scene.add(this.battleStage.battleGroup);

    const editorCallbacks: WuxiaEngineCallbacks = {
      ...callbacks,
      onEditorTransformEnd: () => {
        callbacks.onEditorTransformEnd?.();
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
      },
    };
    this.editor = new SceneEditorController(
      this.core.scene,
      this.cameraRig,
      this.core.renderer.domElement,
      editorCallbacks,
      (target, obj) => this.handleLocalGizmoSync(target, obj)
    );
    // Re-connect OrbitControls AFTER TransformControls so gizmo handles intercept pointerdown first
    this.cameraRig.orbitControls.disconnect();
    this.cameraRig.orbitControls.connect();

    this.post.onFallbackCallback((reason) => {
      if (this.disposed) return;
      this.postFallbackTriggered = true;
      this.callbacks.onRenderIssue?.({
        kind: 'shader-or-fbo-error',
        severity: 'warning',
        sceneId: this.currentSceneDef?.id,
        sceneName: this.currentSceneDef?.name,
        detail: `${reason}\n${this.core.getDiagnosticsSummary()}`,
        fallbackApplied: true,
      });
    });
    this.core.onShaderError((info) => {
      if (this.disposed) return;
      // PostProcessingPipeline switches directly to directRender if the error occurred inside post passes.
      if (this.postFallbackTriggered && this.post.isDirectRenderFallback()) {
        this.postFallbackTriggered = false;
        return;
      }
      if (!this.autoCompatFallbackApplied && !this.post.isDirectRenderFallback()) {
        this.autoCompatFallbackApplied = true;
        this.enableCompatibilityRenderMode();
        this.callbacks.onRenderIssue?.({
          kind: 'shader-or-fbo-error',
          severity: 'warning',
          sceneId: this.currentSceneDef?.id,
          sceneName: this.currentSceneDef?.name,
          detail: `${info.summary}\n${this.core.getDiagnosticsSummary()}`,
          fallbackApplied: true,
        });
        return;
      }
      this.callbacks.onRenderIssue?.({
        kind: 'shader-or-fbo-error',
        severity: 'error',
        sceneId: this.currentSceneDef?.id,
        sceneName: this.currentSceneDef?.name,
        detail: `${info.summary}\n${this.core.getDiagnosticsSummary()}`,
        fallbackApplied: this.post.isDirectRenderFallback(),
      });
    });
    this.core.onContextLost(() => {
      if (this.disposed) return;
      this.callbacks.onRenderIssue?.({
        kind: 'webgl-context-lost',
        severity: 'error',
        sceneId: this.currentSceneDef?.id,
        sceneName: this.currentSceneDef?.name,
        detail: this.core.getDiagnosticsSummary(),
      });
    });
    this.core.onContextRestored(() => {
      if (this.disposed) return;
      this.callbacks.onRenderIssue?.(null);
      if (this.mode === 'battle') {
        this.env.setOverrides(this.atmosphereFor(this.currentBattleLightingScene, true));
      } else if (this.currentSceneDef) {
        this.configureSceneLighting(this.currentSceneDef, this.composedScene ?? undefined);
      }
      this.core.requestForceRedraw();
    });
    if (standby) {
      // clearWorld removes the temporary VFX lights on the first real load.
      // Exclude them now so the shader light counts match that first frame.
      this.worldGroup.visible = false;
    } else {
      this.bindInputEvents();
      this.startLoop();
    }
  }

  /** Only used while the player creates a character. No gameplay, global
   * input handlers, visible canvas or render loop until activation. */
  public static prepareStart(scene: SceneDef, quality: GraphicsQuality, automatic: boolean, playerUrl?: string): WuxiaEngine | undefined {
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (detectMobileBrowser() || returnSceneBudget(false, quality, memory) < 160 * 1024 * 1024 ||
        !canReuseStaticScene(scene) || scene.variants || !canPreloadScene()) return;
    const engine = new WuxiaEngine(document.createElement('div'), {}, quality, true);
    try {
      engine.setGraphicsQuality(engine.configureGraphicsBudget(quality, automatic));
      if (engine.sceneBudget() >= 160 * 1024 * 1024) {
        engine.prepareDestination(scene, scene.spawnPoint, playerUrl);
        engine.post.primePasses();
        if (scene.chests.length) void fetchChestClips().catch(() => {});
        return engine;
      }
    } catch {
      // Ordinary gameplay will retry renderer setup and report failures.
    }
    engine.dispose();
  }

  public activateStart(container: HTMLElement, callbacks: WuxiaEngineCallbacks): boolean {
    if (!this.standby || this.disposed || this.core.isContextLost() || this.autoCompatFallbackApplied ||
        this.post.isDirectRenderFallback()) return false;
    this.core.attachTo(container);
    this.standby = false;
    this.worldGroup.visible = true;
    Object.assign(this.callbacks, callbacks);
    this.bindInputEvents();
    this.startLoop();
    return true;
  }

  public enableCompatibilityRenderMode(): void {
    this.sceneReturns.clear();
    if (this.core.getQuality() !== 'low') {
      this.core.setQuality('low');
      this.env.setQuality('low');
      const aniso = this.core.getMaxAnisotropy();
      this.battleStage.setQuality('low', aniso, 0, true);
      applySceneQuality(this.worldGroup, 'low', aniso, 0);
    }
    this.post.setDirectRenderFallback(true);
    this.core.requestForceRedraw();
  }

  public getGraphicsDiagnostics(): string {
    return this.core.getDiagnosticsSummary();
  }

  private reportTextureIssue(
    report: SceneTextureReport,
    metaError: string | null | undefined,
    sceneId: string | undefined,
    sceneName: string | undefined,
    assetUrl: string | undefined
  ): void {
    const failedTotal = report.failed + report.terrainFailed;
    const allFailed = report.total > 0 && report.failed >= report.total;
    const ratio = report.total > 0 ? report.failed / report.total : 0;
    const severe = allFailed || report.terrainFailed > 0 || failedTotal >= 3 || ratio >= 0.25;
    const lines: string[] = [];
    if (report.failed > 0) {
      lines.push(`GLB 贴图失败: ${report.failed}/${report.total}`);
    }
    if (report.terrainFailed > 0) {
      lines.push(`地形贴图失败: ${report.terrainFailed}`);
    }
    if (metaError) {
      lines.push(`场景元数据 (.meta.json) 异常: ${metaError}`);
    }
    if (report.failedSamples.length > 0) {
      lines.push('失败样本:');
      for (const s of report.failedSamples) {
        lines.push(`  - ${s.uri} => ${s.reason}`);
      }
    }
    lines.push(this.core.getDiagnosticsSummary());
    this.callbacks.onRenderIssue?.({
      kind: 'textures-missing',
      severity: severe ? 'error' : 'warning',
      sceneId,
      sceneName,
      assetUrl,
      detail: lines.join('\n'),
      failedCount: failedTotal,
      totalCount: report.total + report.terrainFailed,
    });
  }

  private applyCurrentQuality(root: THREE.Object3D): void {
    applySceneQuality(root, this.core.getQuality(), this.core.getMaxAnisotropy(), this.post.samples);
  }

  public setGraphicsQuality(quality: GraphicsQuality, adaptive = false): void {
    if (quality === this.core.getQuality()) return;
    this.sceneReturns.clear();
    this.core.setQuality(quality);
    this.post.setQuality(quality);
    this.env.setQuality(quality);
    const aniso = this.core.getMaxAnisotropy();
    this.battleStage.setQuality(quality, aniso, this.post.samples, adaptive);
    applySceneQuality(this.worldGroup, quality, adaptive ? null : aniso, this.post.samples);
  }

  /** Link visible scene programs behind the loading curtain, including those
   * reachable on an automatic downshift. Lower tiers share the offscreen colour
   * space, so they need no temporary framebuffers, draw calls or texture uploads. */
  private warmSceneShaders(root: THREE.Group): void {
    const level = this.core.getQuality();
    // Prioritise the first playable frame over programs for possible
    // downshifts. The driver can finish the latter during the curtain fade.
    this.post.compileVisible();
    this.post.render();
    if (this.adaptiveQuality && level !== 'low') {
      const { renderer } = this.core;
      const shadows = renderer.shadowMap.enabled;
      try {
        for (const q of ['low', 'medium'] as const) {
          if (q === level) break;
          renderer.shadowMap.enabled = q !== 'low' && shadows;
          this.env.setShaderLightBudget(q);
          applySceneQuality(root, q, null, 0);
          this.post.compileVisible();
        }
      } finally {
        renderer.shadowMap.enabled = shadows;
        this.env.setShaderLightBudget(level);
        applySceneQuality(root, level, null, this.post.samples);
      }
    }
  }

  public setViewportMode(mode: ViewportMode): void {
    this.cameraRig.setViewportMode(mode, this.player.pos, this.player.rotY);
  }

  private resolveEffectiveSceneLights(scene: SceneDef, composed?: ComposedSceneHandle): NonNullable<SceneDef['lights']> {
    const authored = scene.lights ?? [];
    if (authored.length > 0) return authored;
    return composed?.embeddedLights ?? [];
  }

  public getEmbeddedGlbLights(): NonNullable<SceneDef['lights']> {
    return (this.composedScene?.embeddedLights ?? []).map((l) => ({
      ...l,
      position: { ...l.position },
      rotation: { ...l.rotation },
    }));
  }

  private configureSceneLighting(scene: SceneDef, composed?: ComposedSceneHandle): void {
    const meta = composed?.meta;
    const terrainMeshes =
      composed?.terrainMeshes ?? (composed?.terrainMesh ? [composed.terrainMesh] : []);
    const center = meta && scene.isWorldMap ? new THREE.Vector3(-240, 0, 240) :
      meta ? this.player.pos.clone() : new THREE.Vector3().copy(scene.spawnPoint);
    this.env.applySceneAtmosphere(scene.theme, {
      overrides: this.atmosphereFor(scene),
      fitGroundShadows: this.mode !== 'editor',
      isWorldMap: scene.isWorldMap,
      hasPointLight: scene.hasPointLight,
      sceneMeta: meta,
      fixtures: composed?.fixtures,
      terrainMeshes,
      terrainHeightField: composed?.terrainHeightField ?? null,
      groundFoliageMaterials: composed?.groundFoliageMaterials ?? [],
      isEnclosedCave: Boolean(meta && !scene.isWorldMap && !meta.skybox?.baseUrl && !meta.terrainSplat),
      center,
    });
    this.env.setCustomLights(this.resolveEffectiveSceneLights(scene, composed), center);
  }

  public getSceneAtmosphereDefaults(): Required<SceneAtmosphere> | undefined {
    return this.env.getDefaults();
  }

  private atmosphereFor(scene: SceneDef | null | undefined, battleStage = false): SceneAtmosphereOverrides {
    const weather =
      this.mode === 'editor'
        ? null
        : battleStage
          ? (this.sceneWeather?.applyInBattle ? this.sceneWeather : null)
          : (!scene?.isBattleScene ? this.sceneWeather : null);
    if (!scene) return weather ? { ...weather } : {};
    const { theme, ambientColor, fogColor, atmosphere } = scene;
    return { theme, ambientColor, fogColor, ...atmosphere, ...weather };
  }

  /**
   * Weather over exploration scenes (and outdoor battle stages when `applyInBattle` is true)
   * until replaced or cleared (`null`). Indoor areas stay dry through the particle shelter.
   */
  public setSceneWeather(weather: SceneAtmosphereOverrides | null): void {
    this.sceneWeather = weather && Object.keys(weather).length > 0 ? { ...weather } : null;
    if (this.mode === 'explore' && this.currentSceneDef) {
      this.env.setOverrides(this.atmosphereFor(this.currentSceneDef, false));
    } else if (this.mode === 'battle') {
      this.env.setOverrides(this.atmosphereFor(this.currentBattleLightingScene, true));
    }
  }

  public setAtmosphereOverrides(overrides: SceneAtmosphereOverrides): void {
    const scene = this.currentSceneDef;
    this.env.setOverrides({
      theme: scene?.theme, ambientColor: scene?.ambientColor, fogColor: scene?.fogColor, ...overrides,
    });
  }

  public setCharacterCatalog(
    chars: CharacterCatalogEntry[],
    modId = '',
    skills: readonly import('../core/schema/modSchema').SkillDef[] = [],
    items: readonly ItemDef[] = []
  ): void {
    this.battleStage.setSkillCatalog(modId, skills, items);
    this.characterCatalog.clear();
    for (const c of chars) this.characterCatalog.set(c.id, c);
  }

  private sceneBudget(): number {
    return returnSceneBudget(this.core.isMobile(), this.core.getQuality(),
      (navigator as Navigator & { deviceMemory?: number }).deviceMemory, this.backend === 'software');
  }

  public canDeferScenePoster(def: SceneDef): boolean {
    const quickRestore = !this.core.isMobile() && this.sceneBudget() >= 160 * 1024 * 1024;
    return !this.disposed && this.sceneReady && this.mode === 'explore' &&
      this.sceneReturns.ready(def, this.core.getQuality(), getRuntimeAssetContextVersion(),
        quickRestore ? this.drawnScenes : undefined);
  }

  /** Only prepare a destination already offered to the player. Never attach
   * actors, register live prefab sources or run events for a speculative map. */
  public primePortal(scene: SceneDef, spawn: THREE.Vector3Like = scene.spawnPoint): void {
    if (this.disposed || this.mode !== 'explore' || !this.sceneReady || scene === this.currentSceneDef) return;
    this.sceneReturns.cancelPreparation(scene);
    this.portalRead++;
    if (this.sceneReturns.contains(scene, this.core.getQuality(), getRuntimeAssetContextVersion()) ||
        scene.variants || !canPreloadScene()) return;
    if (!primeSceneRequests(scene.sceneGltfUrl, scene.sceneMetaUrl)) return;
    this.prepareDestination(scene, spawn);
  }

  private prepareDestination(scene: SceneDef, spawn: THREE.Vector3Like, playerUrl = this.playerUrl): void {
    const budget = this.sceneBudget();
    if (!canReuseStaticScene(scene)) return;
    const quality = this.core.getQuality();
    const revision = getRuntimeAssetContextVersion();
    if (this.core.isMobile() || budget < 160 * 1024 * 1024) {
      const read = this.portalRead;
      const seq = this.loadSeq;
      if (budget) primeSceneBytes(scene.sceneGltfUrl!, () => this.disposed || this.loadSeq !== seq ||
        this.portalRead !== read || revision !== getRuntimeAssetContextVersion() || !canPreloadScene());
      return;
    }
    const nextLoad = this.loadSeq + 1;
    // Use a fresh model for the destination's shader variants. Compiling
    // the live player here would replace its current uniform bindings.
    if (!this.preparedPlayer && playerUrl && /^\/assets\/jyx2-3d\/models\/[^/?#]+\.glb$/i.test(playerUrl)) {
      void loadNativeCharacter(playerUrl).then(model => {
        if (this.disposed || this.loadSeq >= nextLoad || this.preparedPlayer ||
            revision !== getRuntimeAssetContextVersion()) disposeObjectSubtree(model.group);
        else this.preparedPlayer = { url: playerUrl, revision, model };
      }).catch(() => {}); // initPlayer will retry and handle missing assets.
    }
    this.sceneReturns.prepare({ def: scene, quality, revision }, budget, async task => {
      const isCancelled = () => task.isCancelled() || this.disposed || this.loadSeq > nextLoad ||
        revision !== getRuntimeAssetContextVersion();
      const handle = await composeNativeScene(scene, quality, {
        isCancelled, yieldToFrame: task.yieldToFrame,
        maxAnisotropy: this.core.getMaxAnisotropy(), staticTerrainRange: this.staticTerrainRange,
        surfaces: { cache: this.sceneSurfaces, revision },
      });
      if (!handle) return null;
      try {
        // Keep surface rasterisation and shader submission in separate tasks.
        if (task.isBackground()) await task.yieldToFrame();
        if (!isCancelled() && task.isBackground()) {
          if (this.standby) this.configureSceneLighting(scene, handle);
          await warmArrival(this.core, this.post, scene, handle, spawn, task, this.standby,
            this.preparedPlayer?.model.group);
        }
        if (scene.isWorldMap && handle.meta?.navMesh && this.worldNavigation?.meta !== handle.meta &&
            !isCancelled() && task.isBackground()) {
          const nav = await NavMeshPathfinder.prepare(handle.meta.navMesh, handle.meta.navObstacles, task);
          if (nav) this.preparedNavigation.set(handle, nav);
        }
      } catch {
        // Optional warm-up never replaces the actual foreground checks.
      }
      if (isCancelled()) {
        handle.dispose();
        return null;
      }
      return handle;
    }, texture => this.core.renderer.properties.has(texture));
  }

  /** True when the requested exploration scene (and its GLB composition if any) is already loaded in memory. */
  public hasLoadedExploreScene(sceneId: string, sceneGltfUrl?: string): boolean {
    if (!this.currentSceneDef || this.currentSceneDef.id !== sceneId) return false;
    if ((this.currentSceneDef.sceneGltfUrl ?? '') !== (sceneGltfUrl ?? '')) return false;
    if (sceneGltfUrl && !this.composedScene) return false;
    return true;
  }

  public setMode(mode: EngineMode): void {
    // The UI also syncs the battle state on each move. Do not rebuild lights,
    // weather bindings and the exploration visibility map for every move.
    if (mode === 'battle' && this.mode === 'battle') return;
    const returningToMap = this.mode === 'battle' && mode === 'explore';
    this.mode = mode;
    this.post.setEdgeResolve(mode !== 'editor');
    const isEditor = mode === 'editor';
    const isBattle = mode === 'battle';
    if (isEditor) this.sceneReturns.clear();
    if (isBattle) {
      this.sceneReturns.cancelPreparation();
      this.composingWorld = false;
      this.loadSeq++;
      this.callbacks.onSceneLoading?.(false);
    } else {
      this.battleStage.cancelPendingLoad();
      this.callbacks.onBattleLoading?.(false);
    }
    this.worldGroup.visible = !isBattle;
    this.battleStage.setVisible(isBattle);
    this.player.setVisible(mode === 'explore' && !this.onBoat);
    this.editor.setMode(isEditor);

    for (const entry of this.entityObjects.values()) {
      if (entry.kind === 'trigger' || entry.kind === 'spawn' || entry.kind === 'waypoint') {
        entry.obj.visible = isEditor;
      }
    }
    if (this.waypointRouteGroup) {
      this.waypointRouteGroup.visible = isEditor;
    }
    for (const ring of this.interactProxyRings) {
      ring.visible = isEditor;
    }
    for (const lbl of this.bigMapLabelSprites) {
      lbl.sprite.visible = mode === 'explore';
    }
    if (returningToMap && this.currentSceneDef) {
      // A cached map has no loadScene call to reset the battle projection,
      // sky, light anchors or weather field. Restore them before the first draw.
      this.cameraRig.resumeExplore(this.player.pos, this.player.rotY);
      this.configureSceneLighting(this.currentSceneDef, this.composedScene ?? undefined);
    } else if (mode === 'explore' && this.currentSceneDef) {
      const composed = this.composedScene;
      const terrainMeshes =
        composed?.terrainMeshes ?? (composed?.terrainMesh ? [composed.terrainMesh] : []);
      this.env.setActiveTerrain(terrainMeshes, composed?.terrainHeightField ?? null, composed?.fixtures?.indoor);
      this.env.setActiveGroundFoliage(composed?.groundFoliageMaterials ?? []);
      this.env.setOverrides(this.atmosphereFor(this.currentSceneDef, false));
    } else if (mode === 'editor' && this.currentSceneDef) {
      const composed = this.composedScene;
      this.env.setActiveGroundFoliage(composed?.groundFoliageMaterials ?? []);
      this.env.setOverrides(this.atmosphereFor(this.currentSceneDef, false));
    } else if (mode === 'battle') {
      this.env.setActiveTerrain(
        this.battleStage.getTerrainMeshes(),
        this.battleStage.getSurfaceHeightField()
      );
      this.env.setActiveGroundFoliage(this.battleStage.getGroundFoliageMaterials());
      this.env.setOverrides(this.atmosphereFor(this.currentBattleLightingScene, true));
    }
    this.applyVisibilityFlags();
  }

  private overlayRenderMode: 'normal' | 'slow' | 'paused' = 'normal';
  private lastOverlayRenderMs = 0;

  public setOverlayRenderMode(mode: 'normal' | 'slow' | 'paused'): void {
    if (this.overlayRenderMode === mode) return;
    const wasThrottled = this.overlayRenderMode !== 'normal';
    this.overlayRenderMode = mode;
    if (mode === 'normal' && wasThrottled) {
      // Discard accumulated delta so DRS / physics never see a stall spike on modal close.
      this.core.clock.getDelta();
      this.lastFrameTimeMs = performance.now();
    }
  }

  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.releasePointerState();
      this.rotateKeys.clear();
      this.player.clearInputs();
      this.player.stopMovement(true);
      this.activeCharacterColliderUuids.clear();
    } else {
      this.nearCooldown = 0.2;
      if (this.mode === 'explore') {
        this.refreshCharacterColliders();
        this.characterColliderCooldown = 0;
      }
    }
  }

  public setPlayerFacing(dir: number): void {
    // 1:1 Jyx2_PlayerMovement.SetRotation: Unity {-90, 0, 180, 90} -> Three.js RH {+pi/2, 0, pi, -pi/2}
    const angles = [Math.PI / 2, 0, Math.PI, -Math.PI / 2];
    const targetRot = angles[((dir % 4) + 4) % 4] ?? 0;
    this.player.setFacingImmediate(targetRot);
  }

  public playCutsceneTimeline(name: string, tagRole = '', speed = 1, options: TimelineOptions = {}): void {
    this.story.play(name, tagRole, speed, options, () => {
      // Custom MODs without the optional bank can still use embedded clips.
      const clip = mapJyx2AnimToClip(name);
      if (tagRole && tagRole !== 'PLAYER') {
        this.findRoleHandle(tagRole)?.play(clip, true, undefined, { timeScale: speed });
      } else if (!options.simple) {
        this.fallbackTimeline = name;
        this.player.playCutsceneAnim(clip, true, { timeScale: speed });
      }
    });
  }

  public stopCutsceneTimeline(name?: string): void {
    this.story.stop(name);
    if (!name || this.fallbackTimeline === name) {
      this.player.clearCutsceneAnim();
      this.fallbackTimeline = undefined;
    }
  }

  /**
   * Resolves a collision-free player destination for `jyx2_MovePlayer` when the target marker
   * overlaps a visible NPC/character body or active NavMeshObstacle (matching V1 Unity
   * NavMeshAgent.Warp / obstacle avoidance so story teleports land cleanly in front of an NPC
   * rather than clipping inside them or jumping off-mesh to the wrong side of a gate).
   */
  private resolveCollisionFreeMoveTarget(
    targetPos: THREE.Vector3,
    targetNode: THREE.Object3D | null,
    nav: NavMeshPathfinder | null,
    areaMask: number
  ): THREE.Vector3 {
    const sceneDef = this.currentSceneDef;
    if (!sceneDef || sceneDef.isWorldMap) return targetPos;

    const BODY_CLEARANCE = 0.65;
    const optOut = new Set<THREE.Object3D>();
    for (const [path, ov] of Object.entries(sceneDef.sceneNodeOverrides ?? {})) {
      if (ov.collidable !== false) continue;
      const node = this.resolveSceneNodeObject(path);
      if (node) optOut.add(node);
    }
    const bodies: THREE.Object3D[] = [];
    for (const npc of sceneDef.npcs) {
      const kind = npc.entityKind ?? 'npc';
      const baked = !npc.gltfUrl && (Boolean(npc.embeddedInScene) || Boolean(npc.targetNodePaths?.length));
      if (npc.collidable === false) {
        for (const p of npc.targetNodePaths ?? []) {
          const node = this.resolveSceneNodeObject(p);
          if (node) optOut.add(node);
        }
        continue;
      }
      if (baked || kind !== 'npc') continue;
      const entry = this.entityObjects.get(`npc:${npc.id}`);
      if (entry) bodies.push(entry.obj);
    }
    const isOptedOut = (node: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = node;
      while (cur) {
        if (optOut.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };
    for (const node of this.collectSceneCharacterNodes()) {
      if (!isOptedOut(node)) bodies.push(node);
    }

    const nearbyBodies: Array<{ node: THREE.Object3D; x: number; y: number; z: number }> = [];
    const wp = new THREE.Vector3();
    for (const body of bodies) {
      if (!this.isHierarchyVisible(body)) continue;
      body.updateWorldMatrix(true, false);
      body.getWorldPosition(wp);
      if (Math.hypot(wp.x - targetPos.x, wp.z - targetPos.z) > 6.5) continue;
      if (Math.abs(wp.y - targetPos.y) > 2.2) continue;
      nearbyBodies.push({ node: body, x: wp.x, y: wp.y, z: wp.z });
    }

    const overlapsBody = (x: number, y: number, z: number): THREE.Object3D | null => {
      for (const b of nearbyBodies) {
        if (Math.abs(b.y - y) > 1.8) continue;
        if (Math.hypot(b.x - x, b.z - z) < BODY_CLEARANCE) return b.node;
      }
      return null;
    };

    const blockingBody = overlapsBody(targetPos.x, targetPos.y, targetPos.z);
    const navReady = Boolean(nav && !nav.isEmpty);
    const blockedByNav = navReady && nav!.isBlockedByObstacle(targetPos.x, targetPos.z, targetPos.y);
    if (!blockingBody && !blockedByNav) {
      return targetPos;
    }

    // Prefer stepping directly in front of the blocking NPC/target node along its world +Z forward axis
    // (e.g. 张真人 at rotY = -π faces -Z into the open center of the Shengtang NPC U-formation).
    let prefX = 0;
    let prefZ = 0;
    const facingSource = blockingBody ?? targetNode;
    if (facingSource) {
      facingSource.updateWorldMatrix(true, false);
      const q = new THREE.Quaternion();
      facingSource.getWorldQuaternion(q);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const len = Math.hypot(fwd.x, fwd.z);
      if (len > 1e-3) {
        prefX = fwd.x / len;
        prefZ = fwd.z / len;
      }
    }
    if (Math.hypot(prefX, prefZ) < 1e-3) {
      const dx = this.player.pos.x - targetPos.x;
      const dz = this.player.pos.z - targetPos.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-3) {
        prefX = dx / len;
        prefZ = dz / len;
      } else {
        prefX = 0;
        prefZ = -1;
      }
    }

    const testCandidate = (cx: number, cz: number): THREE.Vector3 | null => {
      let cy = targetPos.y;
      if (navReady) {
        const hit = nav!.sampleAt(cx, cz, targetPos.y, areaMask);
        if (!hit.inside || Math.abs(hit.y - targetPos.y) > 1.5) return null;
        cy = hit.y;
      }
      if (overlapsBody(cx, cy, cz)) return null;
      return new THREE.Vector3(cx, cy, cz);
    };

    const baseAngle = Math.atan2(prefX, prefZ);
    const fanAngles = [0, 0.35, -0.35, 0.7, -0.7, 1.15, -1.15, 1.6, -1.6, 2.2, -2.2, Math.PI];
    for (const r of [0.85, 1.05, 1.25, 1.55]) {
      for (const da of fanAngles) {
        const ang = baseAngle + da;
        const ok = testCandidate(targetPos.x + Math.sin(ang) * r, targetPos.z + Math.cos(ang) * r);
        if (ok) return ok;
      }
    }
    for (const r of [1.9, 2.35, 2.85, 3.4]) {
      for (let i = 0; i < 16; i++) {
        const ang = baseAngle + (i / 16) * Math.PI * 2;
        const ok = testCandidate(targetPos.x + Math.sin(ang) * r, targetPos.z + Math.cos(ang) * r);
        if (ok) return ok;
      }
    }
    if (navReady) {
      const fallback = nav!.samplePosition(targetPos, 3.5, areaMask);
      if (fallback && !overlapsBody(fallback.x, fallback.y, fallback.z)) {
        return new THREE.Vector3(fallback.x, fallback.y, fallback.z);
      }
    }
    return targetPos;
  }

  public movePlayerToNamedNode(targetName: string, parentPath?: string, targetObj?: string): void {
    if (!targetName) return;
    if (!this.composedScene) {
      this.pendingMovePlayer = { targetName, parentPath, targetObj };
      return;
    }
    let resolvedSceneNode: THREE.Object3D | null = null;
    const resolved = resolveMovePlayerTarget(
      targetName,
      parentPath,
      this.composedScene.meta,
      this.currentSceneDef,
      (p) => {
        const node = this.findSceneNodesByPath(p)[0];
        if (!node) return null;
        resolvedSceneNode = node;
        node.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3();
        node.getWorldPosition(wp);
        return { x: wp.x, y: wp.y, z: wp.z };
      }
    );
    if (!resolved) return;
    if (!resolvedSceneNode && parentPath) {
      const combined = `${parentPath.replace(/\/$/, '')}/${targetName}`;
      resolvedSceneNode = this.findSceneNodesByPath(combined)[0] ?? this.findSceneNodesByPath(targetName)[0] ?? null;
    } else if (!resolvedSceneNode) {
      resolvedSceneNode = this.findSceneNodesByPath(targetName)[0] ?? null;
    }
    const rawTargetWorldPos = new THREE.Vector3(resolved.x, resolved.y, resolved.z);
    const targetRotY = resolved.rotY;

    if (targetObj && targetObj !== '' && targetObj !== 'PLAYER') {
      const nodes = this.findSceneNodesByPath(targetObj);
      for (const n of nodes) {
        if (n.parent) {
          n.parent.updateWorldMatrix(true, false);
          n.position.copy(n.parent.worldToLocal(rawTargetWorldPos.clone()));
        } else {
          n.position.copy(rawTargetWorldPos);
        }
        if (targetRotY !== undefined) n.rotation.y = targetRotY;
      }
      return;
    }

    const nav = this.player.getNavMesh();
    const areaMask = this.player.getAreaMask();
    const targetWorldPos = this.resolveCollisionFreeMoveTarget(rawTargetWorldPos, resolvedSceneNode, nav, areaMask);
    const offMesh = Boolean(nav && !nav.isEmpty && !nav.samplePosition(targetWorldPos, 1.5, areaMask));
    this.player.warpTo(
      {
        x: targetWorldPos.x,
        y: targetWorldPos.y,
        z: targetWorldPos.z,
        rotY: targetRotY,
      },
      offMesh
    );
    this.callbacks.onPlayerMove?.({
      x: this.player.pos.x,
      y: this.player.pos.y,
      z: this.player.pos.z,
      rotY: this.player.rotY,
    });
  }

  public walkPlayerFromTo(fromName: string, toName: string, cmdId?: number): void {
    const finish = () => {
      this.callbacks.onPlayerMove?.({
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        rotY: this.player.rotY,
      });
      if (cmdId !== undefined) this.callbacks.onCutsceneDone?.(cmdId);
    };
    if (!this.composedScene) {
      finish();
      return;
    }
    const resolveNamed = (n: string): { x: number; y: number; z: number; rotY?: number } | null => {
      if (!n || n === '-1') return null;
      const markers = this.composedScene?.meta?.dynamicMarkers;
      const navObj = markers?.find(
        (dm) => dm.path === `Level/NavigateObjs/${n}` || dm.path === `NavigateObjs/${n}`
      );
      if (navObj) return { x: navObj.x, y: navObj.y, z: navObj.z, rotY: navObj.rotY };
      const m = markers?.find(
        (dm) => dm.name === n || dm.path === n || dm.path.endsWith(`/${n}`)
      );
      if (m) return { x: m.x, y: m.y, z: m.z, rotY: m.rotY };
      const sp = this.composedScene?.meta?.spawns.find((s) => s.name === n || s.name.includes(n));
      if (sp) return sp;
      const node = this.findSceneNodesByPath(n)[0];
      if (node) {
        const wp = new THREE.Vector3();
        node.getWorldPosition(wp);
        return { x: wp.x, y: wp.y, z: wp.z };
      }
      return null;
    };
    const fromPt = resolveNamed(fromName);
    if (fromPt) {
      this.player.warpTo(fromPt, true);
      this.callbacks.onPlayerMove?.({
        x: this.player.pos.x,
        y: this.player.pos.y,
        z: this.player.pos.z,
        rotY: this.player.rotY,
      });
    }
    const toPt = resolveNamed(toName);
    if (!toPt) {
      finish();
      return;
    }
    this.player.navigateToWithCallback(new THREE.Vector3(toPt.x, toPt.y, toPt.z), finish, 0.5, true);
  }

  private findRoleHandle(path: string) {
    const clean = path.replace(/^Level\//, '');
    return this.npcHandlesById.get(clean) ?? this.npcHandlesById.get(clean.replace(/^NPC\//, ''));
  }

  private restoreRoleAnimations() {
    if (!this.currentSceneDef || !this.composedScene || this.mode === 'editor') return;
    const prefix = this.currentSceneDef.id + ':';
    for (const [key, controller] of Object.entries(this.roleAnimations)) {
      if (key.startsWith(prefix)) this.switchRoleAnimation(key.slice(prefix.length), controller);
    }
  }

  public switchRoleAnimation(rolePath: string, animPath: string): void {
    if (!rolePath || rolePath === 'PLAYER') {
      const take = this.player.modelHandle?.bindStoryController?.(animPath);
      if (take) this.player.playCutsceneAnim('story', !take.loop);
      else {
        const clip = mapJyx2AnimToClip(animPath);
        this.player.playCutsceneAnim(clip, clip === 'die' || clip === 'laying' || clip === 'faint');
      }
      return;
    }
    this.story.setController(rolePath, animPath);
  }

  public runNpcBehaviorCommand(cmd: NpcBehaviorMoveCommand): void {
    const obj = this.entityObjects.get(`npc:${cmd.npcId}`)?.obj;
    const handle = this.npcHandlesById.get(cmd.npcId);
    const npcDef = this.currentSceneDef?.npcs.find((n) => n.id === cmd.npcId);
    if (cmd.action === 'start') {
      this.npcBehaviors.start(cmd.npcId, handle);
    } else if (cmd.action === 'stop') {
      this.npcBehaviors.stop(cmd.npcId, { obj, handle });
    } else if (cmd.action === 'pause') {
      this.npcBehaviors.pause(cmd.npcId);
    } else if (cmd.action === 'resume') {
      this.npcBehaviors.resume(cmd.npcId);
    } else if (cmd.action === 'moveTo' && cmd.position) {
      this.npcBehaviors.moveTo(cmd.npcId, cmd.position, {
        rotY: cmd.rotY,
        speed: cmd.speed,
        moveAnimation: cmd.moveAnimation,
        arriveAnimation: cmd.arriveAnimation,
        obj,
        handle,
        baseIdleAnimation: npcDef?.idleAnimation,
      });
    }
  }

  public getNpcPosition(npcId: string): { x: number; y: number; z: number; rotY: number } | null {
    const obj = this.entityObjects.get(`npc:${npcId}`)?.obj;
    if (!obj) return null;
    return {
      x: obj.position.x,
      y: obj.position.y,
      z: obj.position.z,
      rotY: obj.rotation.y,
    };
  }

  public setCameraFollowTarget(targetPath?: string): void {
    if (!targetPath || !this.composedScene) {
      this.cameraRig.setCutsceneFocus(null);
      return;
    }
    const pos = resolveCameraFollowPosition(
      targetPath,
      (p) => {
        const node = this.findSceneNodesByPath(p)[0];
        if (!node) return null;
        node.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3();
        node.getWorldPosition(wp);
        return { x: wp.x, y: wp.y, z: wp.z };
      },
      this.composedScene.meta
    );
    if (pos) {
      this.cameraRig.setCutsceneFocus(new THREE.Vector3(pos.x, pos.y, pos.z));
    }
  }

  public playChestOpenAnimation(opts: {
    cmdId?: number;
    entityKey?: string;
    chestId?: string;
    displayType?: 'hide' | 'setOpened';
    prefabKey?: string;
    targetPath?: string;
  }): void {
    const done = () => {
      if (opts.cmdId !== undefined) this.callbacks.onCutsceneDone?.(opts.cmdId);
    };
    const chestDef = this.currentSceneDef?.chests.find(
      (c) =>
        (opts.entityKey && c.id === opts.entityKey) ||
        (opts.chestId && c.chestId === opts.chestId)
    );
    const key = chestDef ? `chest:${chestDef.id}` : opts.entityKey ? `chest:${opts.entityKey}` : '';
    const ent = key ? this.entityObjects.get(key) : undefined;
    const paths = opts.targetPath
      ? [opts.targetPath]
      : chestDef?.targetNodePaths ?? (key ? this.entityTargetPaths.get(key) : undefined) ?? [];

    const nodes =
      paths.length > 0 && this.composedScene
        ? this.resolveTargetNodes(paths, ent?.obj.position ?? chestDef?.position)
        : [];
    const displayType = opts.displayType ?? chestDef?.displayType ?? 'setOpened';
    const prefabKey = opts.prefabKey ?? chestDef?.prefabKey;
    const clip = prefabKey && this.chestClipsCache ? this.chestClipsCache[prefabKey] : undefined;

    if (clip && nodes.length > 0) {
      const targetNode = nodes[0];
      for (const n of nodes) this.setNodeVisible(n, true);
      if (displayType === 'hide' && ent) ent.obj.visible = false;
      this.activeChestAnims = this.activeChestAnims.filter((a) => a.node !== targetNode);
      applyChestClipAtTime(targetNode, clip, 0);
      this.activeChestAnims.push({
        node: targetNode,
        clip,
        elapsed: 0,
        cmdId: opts.cmdId,
        hideOnEnd: displayType === 'hide',
        entityObj: ent?.obj,
        allNodes: nodes,
      });
      return;
    }

    if (displayType === 'hide') {
      for (const n of nodes) this.setNodeVisible(n, false);
      if (ent) ent.obj.visible = false;
      done();
      return;
    }

    const lid = key ? this.chestLids.get(key) : undefined;
    if (lid) {
      lid.rotation.x = -Math.PI * 0.45;
    }
    done();
  }

  public isOnBoat(): boolean {
    return this.onBoat;
  }

  private getBoatMinShoreY(): number {
    if (this.boatMinShoreY !== null) return this.boatMinShoreY;
    if (this.currentSceneDef?.isWorldMap) {
      return Math.max(4.95, (this.boatInitialTransform?.y ?? 4.85) + 0.08);
    }
    return (this.boatInitialTransform?.y ?? 0) + 0.15;
  }

  public toggleBoat(): boolean {
    if (!this.boatNode || this.mode !== 'explore') {
      return false;
    }
    if (!this.onBoat) {
      const bp = new THREE.Vector3();
      this.boatNode.getWorldPosition(bp);
      const dist = Math.hypot(bp.x - this.player.pos.x, bp.z - this.player.pos.z);
      if (dist > 3.6) return false;
      this.onBoat = true;
      this.player.setVisible(false);
      this.player.setAreaMask(NAV_AREA_WATER);
      this.player.warpTo({ x: bp.x, y: bp.y, z: bp.z, rotY: this.boatNode.rotation.y });
      this.emitBoatStateNow();
      this.lastBoatPromptKey = '';
      this.callbacks.onBoatPrompt?.(null);
      return true;
    }

    const nav = this.player.getNavMesh();
    const minShoreY = this.getBoatMinShoreY();
    const shore = nav?.samplePosition(this.player.pos, 2.6, NAV_AREA_NORMAL, minShoreY);
    if (shore && shore.y >= minShoreY) {
      this.onBoat = false;
      this.player.setAreaMask(NAV_AREA_NORMAL);
      this.player.setVisible(true);
      this.player.warpTo({ x: shore.x, y: shore.y, z: shore.z });
      this.emitBoatStateNow();
      this.lastBoatPromptKey = '';
      this.callbacks.onBoatPrompt?.(null);
      return true;
    }
    return false;
  }

  private emitBoatStateNow(): void {
    if (!this.boatNode || !this.currentSceneDef?.isWorldMap) return;
    const bp = new THREE.Vector3();
    this.boatNode.getWorldPosition(bp);
    this.lastEmittedBoat = { x: bp.x, z: bp.z, onBoat: this.onBoat };
    this.callbacks.onBoatStateChange?.({
      x: bp.x,
      y: bp.y,
      z: bp.z,
      rotY: this.boatNode.rotation.y,
      onBoat: this.onBoat,
      areaMask: this.player.getAreaMask(),
    });
  }

  /** Path lookups per composed scene; its node index does not change once composed. */
  private readonly sceneNodePathCache = new WeakMap<object, Map<string, THREE.Object3D[]>>();

  private normalizeSceneObjPath(rawPath: string): string {
    return rawPath.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
  }

  private findSceneNodesByPath(rawPath: string): THREE.Object3D[] {
    const cleanPath = this.normalizeSceneObjPath(rawPath);
    if (!this.composedScene || !cleanPath) return [];
    let cache = this.sceneNodePathCache.get(this.composedScene);
    if (!cache) {
      cache = new Map();
      this.sceneNodePathCache.set(this.composedScene, cache);
    }
    let found = cache.get(cleanPath);
    if (!found) {
      found = this.lookupSceneNodesByPath(cleanPath);
      cache.set(cleanPath, found);
    }
    return found.slice();
  }

  private lookupSceneNodesByPath(rawPath: string): THREE.Object3D[] {
    const cleanPath = this.normalizeSceneObjPath(rawPath);
    if (!this.composedScene || !cleanPath) return [];
    const out: THREE.Object3D[] = [];
    const seen = new Set<THREE.Object3D>();
    const variants = [
      cleanPath,
      cleanPath.startsWith('Level/') ? cleanPath.slice(6) : `Level/${cleanPath}`,
    ];
    for (const v of variants) {
      const list =
        this.composedScene.findNodesByUnityPath?.(v) ??
        this.composedScene.nodesByPath?.get(v);
      if (list) {
        for (const n of list) {
          if (!seen.has(n)) {
            seen.add(n);
            out.push(n);
          }
        }
      }
      const one = this.composedScene.nodeByPath.get(v);
      if (one && !seen.has(one)) {
        seen.add(one);
        out.push(one);
      }
    }
    if (out.length === 0) {
      const suffix = `/${cleanPath}`;
      for (const [p, node] of this.composedScene.nodeByPath.entries()) {
        if ((p === cleanPath || p.endsWith(suffix)) && !seen.has(node)) {
          seen.add(node);
          out.push(node);
        }
      }
    }
    return out;
  }

  public setPlayerName(name: string): void {
    const next = (name || '小虾米').trim() || '小虾米';
    setModI18nPlayerName(next);
    if (this.playerName === next) return;
    this.playerName = next;
    for (const entry of this.bigMapLabelSprites) {
      if (!entry.isHome) continue;
      entry.tex.image = this.buildBigMapLabelCanvas(`${this.playerName}居`);
      entry.tex.needsUpdate = true;
    }
  }

  public setRuntimeFlags(opts: {
    openedChests: string[];
    openedChestIds?: string[];
    hiddenEntities: string[];
    triggeredOnce: string[];
    eventOverrides?: Record<
      string,
      { interactiveEventId?: string; useItemEventId?: string; enterEventId?: string; visible?: boolean }
    >;
    fixObjectFlags?: Record<string, string>;
    sceneObjectStates?: Record<string, boolean>;
    sceneRoleAnimations?: Record<string, string>;
    worldBoat?: EngineWorldBoatState | null;
  }): void {
    this.openedChests = new Set(opts.openedChests);
    if (opts.openedChestIds) {
      this.openedChestIds = new Set(opts.openedChestIds);
    }
    this.hiddenEntities = new Set(opts.hiddenEntities);
    this.triggeredOnce = new Set(opts.triggeredOnce);
    if (opts.eventOverrides) {
      this.eventOverrides = opts.eventOverrides;
    }
    if (opts.fixObjectFlags) {
      this.fixObjectFlags = opts.fixObjectFlags;
    }
    if (opts.sceneObjectStates) {
      this.sceneObjectStates = opts.sceneObjectStates;
    }
    if (opts.sceneRoleAnimations) {
      this.roleAnimations = opts.sceneRoleAnimations;
      this.restoreRoleAnimations();
    }
    if (opts.worldBoat !== undefined) {
      this.savedWorldBoat = opts.worldBoat;
      if (this.composedScene && this.currentSceneDef?.isWorldMap && this.boatNode) {
        this.applySavedBoatState();
      }
    }
    this.applyVisibilityFlags();
    if (this.mode === 'explore' && this.currentSceneDef && this.composedScene && !this.inputBlocked) {
      this.checkProximity();
    }
  }

  private setNodeVisible(node: THREE.Object3D, visible: boolean): void {
    if (node.userData?._batchedStaticSkinned) {
      node.userData._jyx3BatchHidden = !visible;
      node.visible = false;
      const outline = node.userData?._jyx2OutlineMesh as THREE.Object3D | undefined;
      if (outline) outline.visible = false;
      return;
    }
    node.visible = visible;
    const outline = node.userData?._jyx2OutlineMesh as THREE.Object3D | undefined;
    if (outline) outline.visible = visible;
    const ghostDepth = node.userData?._jyx2GhostDepthMesh as THREE.Object3D | undefined;
    if (ghostDepth) ghostDepth.visible = visible;
  }

  private isValidEventId(v?: string): boolean {
    return Boolean(v && v !== '-1' && v !== 'lua:-1' && v !== '-2' && v !== 'lua:-2');
  }

  private resolveSceneObjectState(
    paths?: string[],
    opts?: { propagateAncestorTrue?: boolean }
  ): boolean | undefined {
    if (!paths || paths.length === 0 || !this.currentSceneDef) return undefined;
    const scId = this.currentSceneDef.id;
    return resolveSceneObjectStateMap(
      this.sceneObjectStates,
      scId,
      paths,
      (p) => this.normalizeSceneObjPath(p),
      opts
    );
  }

  private isChestEventSlotActive(chest: SceneDef['chests'][number]): {
    hasInteractive: boolean;
    hasUseItem: boolean;
  } {
    if (chest.eventIndex === undefined || !this.currentSceneDef) {
      return { hasInteractive: true, hasUseItem: false };
    }
    const ov = this.eventOverrides[`${this.currentSceneDef.id}:${chest.eventIndex}`];
    const effInter = ov?.interactiveEventId ?? chest.eventId;
    const effUse = ov?.useItemEventId ?? chest.useItemEventId;
    return {
      hasInteractive: this.isValidEventId(effInter),
      hasUseItem: this.isValidEventId(effUse),
    };
  }

  private isRoamingShopNpcFallback(npc: SceneDef['npcs'][number]): boolean {
    return (
      npc.entityKind === 'object' &&
      !npc.eventId &&
      Boolean(npc.targetNodePaths?.some((p) => /(?:^|\/)Dynamic\/(?:韦小宝|weixiaobao)$/i.test(p)))
    );
  }

  private resolveTriggerDisplayPosition(
    trig: SceneDef['triggers'][number],
    fallback?: THREE.Vector3
  ): THREE.Vector3 {
    const paths = this.entityTargetPaths.get(`trigger:${trig.id}`) ?? trig.targetNodePaths;
    if (paths?.length && this.composedScene) {
      const nodes = this.resolveTargetNodes(paths, trig.position);
      const visibleNode = nodes.find((n) => this.isHierarchyVisible(n)) ?? nodes[0];
      if (visibleNode) {
        visibleNode.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3();
        visibleNode.getWorldPosition(wp);
        return wp;
      }
    }
    return fallback ? fallback.clone() : new THREE.Vector3(trig.position.x, trig.position.y, trig.position.z);
  }

  private resolveTriggerLabel(trig: SceneDef['triggers'][number]): string {
    if (trig.name && !/^触发\d+$/.test(trig.name)) return trig.name;
    const paths = this.entityTargetPaths.get(`trigger:${trig.id}`) ?? trig.targetNodePaths;
    if (paths?.length && this.currentSceneDef) {
      const normSet = new Set(paths.map((p) => p.replace(/^Level\//, '')));
      const matchingNpc = this.currentSceneDef.npcs.find((n) =>
        n.targetNodePaths?.some((p) => normSet.has(p.replace(/^Level\//, '')))
      );
      if (matchingNpc) {
        if (matchingNpc.entityKind === 'object' && matchingNpc.characterId === '0') {
          return matchingNpc.displayName || trig.name || t('调查');
        }
        const ch = this.characterCatalog.get(matchingNpc.characterId);
        return ch?.name ?? matchingNpc.displayName ?? trig.name ?? t('调查');
      }
    }
    return trig.name || t('调查');
  }

  private appendEntityRef(
    obj: THREE.Object3D,
    ref: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string }
  ): void {
    const ud = obj.userData;
    const refs = (Array.isArray(ud.jyx3EntityRefs)
      ? ud.jyx3EntityRefs
      : (ud.jyx3EntityRefs = [])) as Array<{ kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string }>;
    if (!refs.some((r) => r.kind === ref.kind && r.id === ref.id)) {
      refs.push(ref);
    }
    if (!ud.jyx3EntityRef) {
      ud.jyx3EntityRef = ref;
    }
  }

  private isEntityCurrentlyInteractable(kind: 'npc' | 'chest' | 'portal' | 'trigger', id: string): boolean {
    if (!this.currentSceneDef) return false;
    const ent = this.entityObjects.get(`${kind}:${id}`);
    if (!ent) return false;
    if (kind === 'trigger') {
      const trig = this.currentSceneDef.triggers.find((t) => t.id === id);
      if (!trig || trig.eventIndex === undefined) return false;
      const ov = this.eventOverrides[`${this.currentSceneDef.id}:${trig.eventIndex}`];
      const effEnter = ov?.enterEventId ?? (trig.autoTrigger ? trig.eventId : undefined);
      if (this.isValidEventId(effEnter)) return false;
      return this.isValidEventId(ov?.interactiveEventId) || this.isValidEventId(ov?.useItemEventId);
    }
    if (kind === 'portal') return ent.obj.visible;
    if (kind === 'chest') {
      if (!ent.obj.visible) return false;
      const chest = this.currentSceneDef.chests.find((c) => c.id === id);
      if (!chest) return false;
      if (this.openedChests.has(chest.id)) return false;
      const { hasInteractive, hasUseItem } = this.isChestEventSlotActive(chest);
      if (chest.eventIndex !== undefined) {
        return hasInteractive || hasUseItem;
      }
      return !(chest.chestId && this.openedChestIds.has(chest.chestId));
    }
    const npc = this.currentSceneDef.npcs.find((n) => n.id === id);
    if (!npc || !this.isNpcEventActive(npc, ent.obj)) return false;
    if (npc.eventIndex === undefined) return true;
    const ov = this.eventOverrides[`${this.currentSceneDef.id}:${npc.eventIndex}`];
    const effEnter = ov?.enterEventId ?? npc.enterEventId;
    if (this.isValidEventId(effEnter)) return false;
    const effInter = ov?.interactiveEventId ?? npc.eventId;
    const effUse = ov?.useItemEventId ?? npc.useItemEventId;
    if (this.isValidEventId(effInter) || this.isValidEventId(effUse)) return true;
    if (ov?.interactiveEventId === '-1' || ov?.interactiveEventId === 'lua:-1') return false;
    return this.isRoamingShopNpcFallback(npc);
  }

  private applySavedBoatState(): void {
    if (!this.currentSceneDef?.isWorldMap || !this.boatNode) return;
    if (this.savedWorldBoat) {
      const b = this.savedWorldBoat;
      this.boatNode.position.set(b.x, b.y, b.z);
      this.boatNode.rotation.y = b.rotY;
      this.onBoat = b.onBoat;
      this.player.setAreaMask(b.areaMask || (b.onBoat ? NAV_AREA_WATER : NAV_AREA_NORMAL));
      this.player.setVisible(this.mode === 'explore' && !b.onBoat);
      if (b.onBoat) {
        this.player.warpTo({ x: b.x, y: b.y, z: b.z, rotY: b.rotY }, true);
      }
    } else {
      this.onBoat = false;
      this.player.setAreaMask(NAV_AREA_NORMAL);
      this.player.setVisible(this.mode === 'explore');
    }
  }

  private isHierarchyVisible(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  private syncNavObstacles(): void {
    const nav = this.player.getNavMesh();
    if (!nav || !this.currentSceneDef) return;
    const fixActivePaths = new Set<string>();
    if (this.composedScene?.meta?.fixObjects?.length) {
      for (const fo of this.composedScene.meta.fixObjects) {
        const flagVal = this.fixObjectFlags[fo.flag];
        if (flagVal === '1' || flagVal === 'true') {
          fixActivePaths.add(fo.nodePath);
        }
      }
    }
    const overriddenSet = new Set(
      Object.entries(this.currentSceneDef.sceneNodeOverrides ?? {})
        .filter(([, ov]) => overridesNodeTransform(ov) || ov?.collidable === false)
        .map(([path]) => path)
    );
    nav.syncObstacleStates((nodePath, defaultActive) => {
      if (overriddenSet.has(nodePath)) return false;
      for (const fp of fixActivePaths) {
        if (
          matchesGlbPath(nodePath, fp) ||
          nodePath.startsWith(`${fp}/`)
        ) {
          return false;
        }
      }
      const st = this.resolveSceneObjectState([nodePath], { propagateAncestorTrue: true });
      if (st !== undefined) return st;
      if (this.composedScene) {
        const matched = this.findSceneNodesByPath(nodePath);
        if (matched.length > 0) {
          return matched.some((n) => this.isHierarchyVisible(n));
        }
      }
      return defaultActive;
    });
  }

  private sampleFloorForNav(x: number, refY: number, z: number): number | null {
    const playerHit = this.player.sampleWalkableSurface(x, z, refY, refY);
    if (playerHit !== null) return playerHit;
    const hfY = this.composedScene?.terrainHeightField?.sampleHeight?.(x, z);
    if (hfY !== null && hfY !== undefined && Number.isFinite(hfY)) return hfY;
    // Only raycast visible terrain meshes (never `composedScene.root`, which traverses thousands
    // of hidden tree/prop meshes in Three.js Raycaster and caused multi-minute freezes on #1546).
    const terrains = (this.composedScene?.terrainMeshes ?? []).filter((m) =>
      this.isHierarchyVisible(m)
    );
    if (terrains.length === 0) return null;
    const downRay = new THREE.Raycaster(
      new THREE.Vector3(x, refY + 3.5, z),
      new THREE.Vector3(0, -1, 0)
    );
    const hits = downRay.intersectObjects(terrains, false);
    let bestY: number | null = null;
    let bestDiff = Infinity;
    for (const h of hits) {
      const d = Math.abs(h.point.y - refY);
      if (d <= 8.0 && d < bestDiff) {
        bestDiff = d;
        bestY = h.point.y;
      }
    }
    return bestY;
  }

  private computeObjectWorldObb(
    obj: THREE.Object3D,
    nodePath: string,
    opts?: { forceCollidable?: boolean }
  ): Jyx2NavObstacleMeta | null {
    // Never treat floor slabs, roads, carpets, terrain, water, or stairs as blocking wall obstacles
    // (unless the user explicitly forced collidable=true on a custom prop).
    if (
      !opts?.forceCollidable &&
      /(^|\/)(ground|floor|terrain|terraintrees|road|carpet|rug|water|river|lake|pond|bridge|grass|lawn|field|step|stair)([/_#(]|$)/i.test(
        nodePath
      )
    ) {
      return null;
    }
    obj.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(obj.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const localBox = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    let meshCount = 0;
    let nonFoliageMeshCount = 0;
    let tooManyMeshes = false;

    const stack: THREE.Object3D[] = [obj];
    while (stack.length > 0) {
      const child = stack.pop()!;
      for (let i = 0; i < child.children.length; i++) stack.push(child.children[i]);
      const m = child as THREE.Mesh;
      if (
        !m.isMesh ||
        !m.geometry ||
        !m.visible ||
        m.userData?.isJyx2Outline ||
        m.userData?.isJyx2GhostDepth ||
        m.userData?.isShadowsOnly ||
        m.userData?.isJyx2Lightbeam ||
        m.userData?.isNativeWater ||
        m.userData?.isInteractProxy ||
        m.userData?._jyx3StaticBatch
      ) {
        continue;
      }
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const matKind = (mat?.userData?.jyx2Converted as string | undefined) ?? '';
      if (matKind === 'terrain' || matKind === 'water') continue;
      if (!opts?.forceCollidable && (matKind === 'billboard' || matKind === 'grass' || matKind === 'leaf')) {
        continue;
      }
      meshCount++;
      // Reject huge container groups (e.g. Level/Bake, TerrainTrees) so hiding a folder never
      // generates a giant world-spanning VacatedNavOpening (#1546).
      if (meshCount > 64) {
        tooManyMeshes = true;
        break;
      }
      nonFoliageMeshCount++;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      if (!m.geometry.boundingBox || m.geometry.boundingBox.isEmpty()) continue;
      relMat.multiplyMatrices(invRoot, m.matrixWorld);
      tmpBox.copy(m.geometry.boundingBox).applyMatrix4(relMat);
      localBox.union(tmpBox);
    }

    if (tooManyMeshes || nonFoliageMeshCount === 0 || localBox.isEmpty()) return null;
    const localCenter = new THREE.Vector3();
    const localSize = new THREE.Vector3();
    localBox.getCenter(localCenter);
    localBox.getSize(localSize);

    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    obj.matrixWorld.decompose(worldPos, worldQuat, worldScale);

    const sx = Math.abs(worldScale.x);
    const sy = Math.abs(worldScale.y);
    const sz = Math.abs(worldScale.z);
    const wx = localSize.x * sx;
    const wy = localSize.y * sy;
    const wz = localSize.z * sz;

    // Filter out flat carpets/floors/tiny pebbles, sunken foundations, or huge container envelopes
    if (wy < 0.35 || Math.max(wx, wz) < 0.22) return null;
    if (!opts?.forceCollidable && Math.max(wx, wz) > 64) return null;
    if (wx > 42 && wz > 42 && wy < 2.0) return null;

    const worldCenter = localCenter.clone().applyMatrix4(obj.matrixWorld);
    const refFloorY = this.currentSceneDef?.spawnPoint.y ?? 0;
    const worldTopY = worldCenter.y + wy * 0.5;
    if (worldTopY <= refFloorY + 0.32 && Math.max(wx, wz) > 2.5) return null;
    const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(worldQuat);
    const xLen = Math.hypot(xAxis.x, xAxis.z);
    const axX = xLen > 1e-4 ? xAxis.x / xLen : 1;
    const axZ = xLen > 1e-4 ? xAxis.z / xLen : 0;
    // Perpendicular XZ Z-axis
    const azX = -axZ;
    const azZ = axX;

    return {
      nodePath,
      shape: 'box',
      center: [
        Number(worldCenter.x.toFixed(3)),
        Number(worldCenter.y.toFixed(3)),
        Number(worldCenter.z.toFixed(3)),
      ],
      halfExtents: [
        Number(Math.max(0.15, wx * 0.5).toFixed(3)),
        Number(Math.max(0.2, wy * 0.5).toFixed(3)),
        Number(Math.max(0.15, wz * 0.5).toFixed(3)),
      ],
      axisX: [Number(axX.toFixed(4)), Number(axZ.toFixed(4))],
      axisZ: [Number(azX.toFixed(4)), Number(azZ.toFixed(4))],
      carve: true,
      activeByDefault: true,
    };
  }

  private ensureNavPathfinder(sceneDef: SceneDef): NavMeshPathfinder {
    let nav = this.player.getNavMesh();
    if (!nav) {
      nav = new NavMeshPathfinder(null, 8);
      nav.setBaseGroundBounds({
        halfSize: Math.max(8, (sceneDef.groundSize || 64) * 0.5 - 1),
        defaultY: sceneDef.spawnPoint.y || 0,
      });
      this.player.setNavMesh(nav);
    }
    nav.setFloorHeightSampler((x, refY, z) => this.sampleFloorForNav(x, refY, z));
    return nav;
  }

  private rebuildDynamicNavCollisions(sceneDef: SceneDef | null): void {
    if (!sceneDef) return;
    const nav = this.ensureNavPathfinder(sceneDef);
    nav.setWalkableOverrides(sceneDef.walkableArea);
    nav.setPaintedWater(sceneDef.water);

    const autoObstacles = sceneDef.walkableArea?.autoUpdateFromObstacles !== false;
    const dynamicObstacles: Jyx2NavObstacleMeta[] = [];
    const vacatedOpenings: VacatedNavOpening[] = [];

    if (autoObstacles) {
      // 1. Overridden baked scene nodes (walls, pillars, buildings, furniture)
      for (const [nodePath, ov] of Object.entries(sceneDef.sceneNodeOverrides ?? {})) {
        if (!overridesNodeTransform(ov) && ov?.collidable !== false) continue;
        const node = this.resolveSceneNodeObject(nodePath);
        if (!node) continue;
        const origObb = node.userData._jyx3OrigWorldObb as Jyx2NavObstacleMeta | undefined;
        const curObb =
          ov.visible === false || ov.collidable === false
            ? null
            : this.computeObjectWorldObb(node, nodePath);

        if (origObb) {
          const moved =
            !curObb ||
            Math.hypot(
              curObb.center[0] - origObb.center[0],
              curObb.center[2] - origObb.center[2]
            ) > 0.12 ||
            Math.abs(curObb.axisX[0] - origObb.axisX[0]) > 0.06 ||
            curObb.halfExtents[0] < origObb.halfExtents[0] * 0.9 ||
            curObb.halfExtents[2] < origObb.halfExtents[2] * 0.9;
          if (moved) {
            // Expand vacated footprint by +0.55m to bridge Unity's baked agentRadius margin around the old wall
            vacatedOpenings.push({
              nodePath,
              center: [...origObb.center],
              halfExtents: [
                Number((origObb.halfExtents[0] + 0.55).toFixed(3)),
                origObb.halfExtents[1],
                Number((origObb.halfExtents[2] + 0.55).toFixed(3)),
              ],
              axisX: [...origObb.axisX],
              axisZ: [...origObb.axisZ],
              floorY: Math.max(
                sceneDef.spawnPoint.y || 0,
                origObb.center[1] - origObb.halfExtents[1]
              ),
            });
          }
        }
        if (curObb) {
          dynamicObstacles.push(curObb);
        }
      }

      // 2. Editor-placed solid 3D props (respects explicit `collidable` & non-collidable defaults like grass/flowers)
      for (const prop of sceneDef.props) {
        if (!resolvePropCollidable(prop)) continue;
        const ent = this.entityObjects.get(`prop:${prop.id}`);
        if (!ent || !ent.obj.visible) continue;
        const obb = this.computeObjectWorldObb(ent.obj, `prop:${prop.id}`, {
          forceCollidable: prop.collidable === true,
        });
        if (obb) {
          dynamicObstacles.push(obb);
        }
      }

      // 3. Embedded solid scene chests whose Unity Prefab NavMeshObstacle had m_Carve=0 (e.g.
      // 10_Shandong Box_3 x3) and therefore were neither carved into the baked NavMesh nor
      // listed in meta.navObstacles. Flat floor slabs (R1_floor4) are filtered out by
      // computeObjectWorldObb's wy >= 0.35 and floor-path guards.
      if (this.composedScene && !sceneDef.isWorldMap) {
        const staticObs = this.composedScene.meta?.navObstacles ?? [];
        const chestIdsForSig: string[] = [];
        for (const chest of sceneDef.chests) {
          const paths = chest.targetNodePaths;
          if (!paths?.length) continue;
          const isOpened =
            this.openedChests.has(chest.id) ||
            Boolean(chest.chestId && this.openedChestIds.has(chest.chestId));
          if (isOpened && chest.displayType === 'hide') continue;
          const refPos = chest.bakedOrigin ?? chest.position;
          const nodes = this.resolveTargetNodes(paths, refPos);
          for (const node of nodes) {
            if (!this.isHierarchyVisible(node)) continue;
            const obb = this.computeObjectWorldObb(node, paths[0]);
            if (!obb) continue;
            const coveredByStatic = staticObs.some(
              (so) =>
                so.carve !== false &&
                Math.hypot(so.center[0] - obb.center[0], so.center[2] - obb.center[2]) < 0.45
            );
            if (coveredByStatic) continue;
            dynamicObstacles.push(obb);
            chestIdsForSig.push(chest.id);
          }
        }
        this.lastDynamicChestObstacleSig = chestIdsForSig.join(',');
      } else {
        this.lastDynamicChestObstacleSig = '';
      }
    }

    nav.setDynamicObstacles(dynamicObstacles, vacatedOpenings);
    this.syncNavObstacles();

    if (this.mode === 'editor') {
      if (this.editor.needsWalkableOrColliderVisuals()) {
        this.editor.rebuildWalkableAndColliderVisuals(nav, sceneDef);
      } else {
        this.editor.markWalkableVisualsDirty();
      }
    }
  }

  /**
   * A FixWithGameRuntime move of `Level/Triggers/<n>` also moves where event <n> is interacted with.
   * Only the scene node used to move, so an NPC sent elsewhere by the story (嵩山弟子 to the
   * Hengshan gate) showed up there but could only be talked to at its old spot.
   */
  private moveEventProxiesForFix(nodePath: string, target: THREE.Vector3 | null): void {
    if (this.mode === 'editor' || !this.currentSceneDef) return;
    const m = /^Level\/Triggers\/(\d+)$/.exec(nodePath);
    if (!m) return;
    const eventIndex = Number(m[1]);
    for (const entry of this.entityObjects.values()) {
      const def =
        entry.kind === 'npc'
          ? this.currentSceneDef.npcs.find((n) => n.id === entry.id)
          : entry.kind === 'chest'
            ? this.currentSceneDef.chests.find((c) => c.id === entry.id)
            : entry.kind === 'trigger'
              ? this.currentSceneDef.triggers.find((t) => t.id === entry.id)
              : undefined;
      if (def?.eventIndex !== eventIndex) continue;
      const ud = entry.obj.userData;
      if (target) {
        if (!ud._fixOrigPos) ud._fixOrigPos = entry.obj.position.clone();
        entry.obj.position.copy(target);
      } else if (ud._fixOrigPos) {
        entry.obj.position.copy(ud._fixOrigPos as THREE.Vector3);
        delete ud._fixOrigPos;
      }
      entry.obj.updateMatrixWorld(true);
    }
  }

  private applyVisibilityFlags(): void {
    const isEditor = this.mode === 'editor';
    const propLights: THREE.PointLight[] = [];
    // Scene-GLB nodes an NPC's own model stands in for: they stay hidden whatever the scene flags say.
    const replacedNodes = new Set<THREE.Object3D>();
    for (const [key, entry] of this.entityObjects.entries()) {
      if (entry.kind === 'prop' && this.mode !== 'battle' && entry.obj.visible) {
        // Lanterns and fires are direct children of the generated model.
        for (const child of entry.obj.children[0]?.children ?? []) {
          if (child instanceof THREE.PointLight) propLights.push(child);
        }
      }
      if (entry.kind === 'npc') {
        const npcDef = this.currentSceneDef?.npcs.find((n) => n.id === entry.id);
        const ov =
          npcDef?.eventIndex !== undefined && this.currentSceneDef
            ? this.eventOverrides[`${this.currentSceneDef.id}:${npcDef.eventIndex}`]
            : undefined;
        const paths = this.entityTargetPaths.get(key);
        const defaultHidden = Boolean(npcDef?.hiddenByDefault);
        if (paths && paths.length > 1 && this.composedScene) {
          const refPos = npcDef?.bakedOrigin ?? entry.obj.position;
          const anyPathHasExplicitState = paths.some((q) => this.resolveSceneObjectState([q]) !== undefined);
          const entityLevelHidden =
            ov?.visible === false || (!anyPathHasExplicitState && this.hiddenEntities.has(entry.id));
          const entityLevelShown =
            ov?.visible === true || (!anyPathHasExplicitState && this.hiddenEntities.has(`show:${entry.id}`));
          let anyNodeVisible = false;
          for (const p of paths) {
            const pState = this.resolveSceneObjectState([p]);
            const pExplicitlyHidden = pState === false || entityLevelHidden;
            const pExplicitlyShown = pState === true || entityLevelShown;
            for (const node of this.resolveTargetNodes([p], refPos)) {
              if (npcDef?.gltfUrl) {
                this.setNodeVisible(node, false);
                replacedNodes.add(node);
                continue;
              }
              const nodeDefaultHidden = Boolean(node.userData?._jyx2HiddenRoot);
              const nodeHidden =
                pExplicitlyHidden || ((defaultHidden || nodeDefaultHidden) && !pExplicitlyShown);
              this.setNodeVisible(node, isEditor ? true : !nodeHidden);
              if (!nodeHidden) anyNodeVisible = true;
            }
          }
          entry.obj.visible = isEditor ? true : ov?.visible !== false && anyNodeVisible;
        } else {
          const sceneStateVal = this.resolveSceneObjectState(paths);
          const explicitlyShown =
            ov?.visible === true ||
            sceneStateVal === true ||
            (sceneStateVal === undefined && this.hiddenEntities.has(`show:${entry.id}`));
          const explicitlyHidden =
            ov?.visible === false ||
            sceneStateVal === false ||
            (sceneStateVal === undefined && this.hiddenEntities.has(entry.id));
          const hidden = explicitlyHidden || (defaultHidden && !explicitlyShown);
          entry.obj.visible = isEditor ? true : !hidden;
          if (paths && this.composedScene) {
            const refPos = npcDef?.bakedOrigin ?? entry.obj.position;
            for (const node of this.resolveTargetNodes(paths, refPos)) {
              if (npcDef?.gltfUrl) {
                this.setNodeVisible(node, false);
                replacedNodes.add(node);
                continue;
              }
              const nodeDefaultHidden = Boolean(node.userData?._jyx2HiddenRoot);
              const effHidden = hidden || (nodeDefaultHidden && !explicitlyShown);
              this.setNodeVisible(node, isEditor ? true : !effHidden);
              if (effHidden && !isEditor) entry.obj.visible = false;
            }
          }
        }
      } else if (entry.kind === 'chest') {
        const chestDef = this.currentSceneDef?.chests.find((c) => c.id === entry.id);
        const eventSlotActive = chestDef
          ? (() => {
              const s = this.isChestEventSlotActive(chestDef);
              return chestDef.eventIndex !== undefined && (s.hasInteractive || s.hasUseItem);
            })()
          : false;
        const isOpened =
          this.openedChests.has(entry.id) ||
          (!eventSlotActive && Boolean(chestDef?.chestId && this.openedChestIds.has(chestDef.chestId)));
        const paths = chestDef?.targetNodePaths ?? this.entityTargetPaths.get(key);
        if (paths && this.composedScene) {
          const nodes = this.resolveTargetNodes(paths, chestDef?.bakedOrigin ?? entry.obj.position);
          if (chestDef?.gltfUrl) {
            for (const node of nodes) this.setNodeVisible(node, false);
          } else if (isOpened) {
            if (chestDef?.displayType === 'hide') {
              const animatingNow = nodes.some((n) =>
                this.activeChestAnims.some((a) => a.node === n)
              );
              if (!animatingNow) {
                for (const node of nodes) this.setNodeVisible(node, isEditor);
                entry.obj.visible = isEditor;
              }
            } else if (chestDef?.prefabKey && this.chestClipsCache?.[chestDef.prefabKey]) {
              const clip = this.chestClipsCache[chestDef.prefabKey];
              for (const node of nodes) {
                if (this.activeChestAnims.some((a) => a.node === node)) continue;
                applyChestClipAtTime(node, clip, clip.duration);
              }
            }
          }
        }
        const lid = this.chestLids.get(key);
        if (lid) {
          lid.rotation.x = isOpened ? -Math.PI * 0.45 : 0;
        }
      } else if (entry.kind === 'portal') {
        const portalDef = this.currentSceneDef?.portals.find((p) => p.id === entry.id);
        const portalPaths = [
          ...(portalDef?.nodePath ? [portalDef.nodePath] : []),
          ...(portalDef?.targetNodePaths ?? []),
        ];
        const sceneStateVal = this.resolveSceneObjectState(portalPaths);
        const defaultHidden = Boolean(portalDef?.hiddenByDefault);
        const visible = isEditor
          ? true
          : sceneStateVal !== undefined
            ? sceneStateVal
            : !defaultHidden;
        entry.obj.visible = visible;
        if (portalPaths.length > 0 && this.composedScene) {
          for (const node of this.resolveTargetNodes(portalPaths, entry.obj.position)) {
            this.setNodeVisible(node, visible);
          }
        }
      }
    }

    this.env.setPropLights(propLights);

    // Apply FixWithGameRuntime transforms in two passes so an inactive flag sharing the same
    // nodePath (e.g. 侠客岛弟子让路 vs 侠客岛弟子移动到岛主后) never overwrites an active move.
    if (this.composedScene?.meta?.fixObjects?.length) {
      const fixObjects = this.composedScene.meta.fixObjects;
      const syncShells = (node: THREE.Object3D) => {
        node.updateMatrixWorld(true);
        // The outline / occlusion-ghost shells are siblings that copied the node's transform when
        // created; move them too, or a door that opened still shows its outline in the doorway.
        for (const key of ['_jyx2OutlineMesh', '_jyx2GhostDepthMesh'] as const) {
          const shell = node.userData?.[key] as THREE.Object3D | undefined;
          if (!shell) continue;
          shell.position.copy(node.position);
          shell.quaternion.copy(node.quaternion);
          shell.scale.copy(node.scale);
          shell.updateMatrixWorld(true);
        }
      };
      const resetProxyPaths = new Set<string>();
      for (const fo of fixObjects) {
        for (const node of this.findSceneNodesByPath(fo.nodePath)) {
          if (!node.userData._jyx2OrigTransform) {
            node.userData._jyx2OrigTransform = {
              position: node.position.clone(),
              quaternion: node.quaternion.clone(),
              scale: node.scale.clone(),
            };
          }
          const orig = node.userData._jyx2OrigTransform as {
            position: THREE.Vector3;
            quaternion: THREE.Quaternion;
            scale: THREE.Vector3;
          };
          node.position.copy(orig.position);
          node.quaternion.copy(orig.quaternion);
          node.scale.copy(orig.scale);
          syncShells(node);
        }
        if (!resetProxyPaths.has(fo.nodePath)) {
          resetProxyPaths.add(fo.nodePath);
          this.moveEventProxiesForFix(fo.nodePath, null);
        }
      }
      for (const fo of fixObjects) {
        const flagVal = this.fixObjectFlags[fo.flag];
        const isFixed = flagVal === '1' || flagVal === 'true';
        if (!isFixed) continue;
        const targetWorldPos = new THREE.Vector3(fo.worldPos.x, fo.worldPos.y, fo.worldPos.z);
        const targetWorldQuat = new THREE.Quaternion(
          fo.worldRot[0],
          fo.worldRot[1],
          fo.worldRot[2],
          fo.worldRot[3]
        );
        for (const node of this.findSceneNodesByPath(fo.nodePath)) {
          if (node.parent) {
            node.parent.updateWorldMatrix(true, false);
            node.position.copy(node.parent.worldToLocal(targetWorldPos.clone()));
            const pQuat = new THREE.Quaternion();
            node.parent.getWorldQuaternion(pQuat);
            node.quaternion.copy(pQuat.invert().multiply(targetWorldQuat));
          } else {
            node.position.copy(targetWorldPos);
            node.quaternion.copy(targetWorldQuat);
          }
          syncShells(node);
        }
        this.moveEventProxiesForFix(fo.nodePath, targetWorldPos);
      }
    }

    // Apply ReplaceSceneObject overrides (e.g. 83_shengtang book144..157, FightForTop NPC hiding).
    // Deduplicate canonical paths (so legacy saves containing both "NPC/others": true and
    // "NPC/others/": false settle to the latest value) and sort by segment depth ascending.
    if (this.composedScene && this.currentSceneDef) {
      const prefix = `${this.currentSceneDef.id}:`;
      const mergedByCanon = new Map<string, { objPath: string; visible: boolean; depth: number }>();
      for (const [fullKey, visible] of Object.entries(this.sceneObjectStates)) {
        if (!fullKey.startsWith(prefix)) continue;
        const cleanObjPath = this.normalizeSceneObjPath(fullKey.slice(prefix.length));
        if (!cleanObjPath) continue;
        const canonKey = cleanObjPath.replace(/^Level\//, '');
        const depth = canonKey.split('/').filter(Boolean).length;
        mergedByCanon.set(canonKey, { objPath: cleanObjPath, visible, depth });
      }
      const ordered = Array.from(mergedByCanon.values()).sort((a, b) => a.depth - b.depth);
      for (const { objPath, visible } of ordered) {
        const nodes = this.findSceneNodesByPath(objPath);
        for (const node of nodes) {
          if (replacedNodes.has(node)) continue;
          this.setNodeVisible(node, isEditor ? true : visible);
        }
      }
      syncCrowdBatchVisibility(this.composedScene.glbRoot);
    }
    this.syncNavObstacles();
    if (this.composedScene && this.currentSceneDef && !this.currentSceneDef.isWorldMap && this.lastDynamicChestObstacleSig) {
      const trackedIds = new Set(this.lastDynamicChestObstacleSig.split(',').filter(Boolean));
      const nextChestSig = this.currentSceneDef.chests
        .filter((chest) => {
          if (!trackedIds.has(chest.id) || !chest.targetNodePaths?.length) return false;
          const opened =
            this.openedChests.has(chest.id) ||
            Boolean(chest.chestId && this.openedChestIds.has(chest.chestId));
          if (opened && chest.displayType === 'hide') return false;
          const nodes = this.resolveTargetNodes(chest.targetNodePaths, chest.bakedOrigin ?? chest.position);
          return nodes.some((n) => this.isHierarchyVisible(n));
        })
        .map((c) => c.id)
        .join(',');
      if (nextChestSig !== this.lastDynamicChestObstacleSig) {
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
      }
    }
    if (this.sceneVfx && this.composedScene) {
      for (const id of this.sceneVfx.getEmitterIds()) {
        const def = this.sceneVfx.getEmitterDef(id);
        let vis = this.mode !== 'battle';
        if (vis && !isEditor) {
          if (def?.targetNodePath) {
            const matched = this.findSceneNodesByPath(def.targetNodePath);
            if (matched.length > 0) {
              vis = matched.some((n) => this.isHierarchyVisible(n));
            } else {
              const st = this.resolveSceneObjectState([def.targetNodePath]);
              vis = st !== undefined ? st : !def.hiddenByDefault;
            }
          } else if (def?.hiddenByDefault) {
            vis = false;
          }
        }
        this.sceneVfx.setEmitterVisible(id, vis);
      }
    }
    if (this.mode === 'explore') {
      this.refreshCharacterColliders();
      this.characterColliderCooldown = 0;
    }
  }

  public setPlayerPosition(pos: { x: number; y: number; z: number; rotY?: number }): void {
    this.player.setPosition(pos);
    if (this.mode === 'explore') {
      this.cameraRig.snapExplore(this.player.pos, this.player.rotY);
    }
  }

  public setVirtualInput(x: number, y: number, sprint = false): void {
    if (this.inputBlocked && (x || y)) return;
    this.player.setVirtualInput(x, y, sprint);
  }

  private zoomRemainder = 0;

  /** CameraRig.zoom advances one notch per call. Accumulate analog input independently of FPS. */
  public adjustCamera(x: number, y: number, zoom: number, dt: number): void {
    if (this.inputBlocked || (this.mode !== 'explore' && this.mode !== 'battle')) return;
    if (x || y) {
      const dx = x * dt * 520;
      this.cameraRig.orbitDrag(this.mode, dx, y * dt * 360);
      if (this.mode === 'explore' && this.cameraRig.isFollowMode() && this.cameraRig.canRotateExplore()) {
        this.player.rotateFacingBy(-dx * FOLLOW_ORBIT_YAW_SENSITIVITY);
      }
    }
    this.zoomRemainder = zoom ? this.zoomRemainder + zoom * dt * 8 : 0;
    if (Math.abs(this.zoomRemainder) >= 1) {
      this.cameraRig.zoom(this.mode, this.zoomRemainder);
      this.zoomRemainder -= Math.sign(this.zoomRemainder);
    }
  }

  public loadScene(
    sceneDef: SceneDef,
    protagonistStyle = 'hero',
    protagonistGltfUrl?: string
  ): void {
    const mySeq = ++this.loadSeq;
    const isSameScene = this.currentSceneDef?.id === sceneDef.id && Boolean(this.composedScene);
    const savedPos = isSameScene ? this.player.pos.clone() : null;
    const savedRot = isSameScene ? this.player.rotY : null;
    if (this.currentSceneDef && this.currentSceneDef.id !== sceneDef.id) {
      this.pendingMovePlayer = null;
    }

    if (!this.core.isContextLost()) {
      this.callbacks.onRenderIssue?.(null);
    }

    const hasRealGlb = Boolean(sceneDef.sceneGltfUrl);
    const hasPlayerGlb = Boolean(protagonistGltfUrl && protagonistGltfUrl !== 'none');
    if (hasRealGlb || hasPlayerGlb) {
      this.callbacks.onSceneLoading?.(true, sceneDef.name);
    }

    const quality = this.core.getQuality();
    const revision = getRuntimeAssetContextVersion();
    const reusable = this.mode === 'explore' && canReuseStaticScene(sceneDef);
    const budget = this.mode === 'explore' && hasRealGlb ? this.sceneBudget() : 0;
    const returning = budget ? this.sceneReturns.take(sceneDef, quality, revision) : undefined;
    if (!budget) this.sceneReturns.clear();
    this.clearWorld(this.sceneReady && !isSameScene ? budget : 0);
    this.sceneReady = false;
    this.composingWorld = hasRealGlb && this.mode === 'explore';
    this.currentSceneDef = sceneDef;

    if (!hasRealGlb) this.configureSceneLighting(sceneDef);

    // Give the map and its metadata a fetch slot before the actor/prop queue.
    const compose = () => composeNativeScene(sceneDef, quality, {
      isCancelled: () => this.disposed || this.loadSeq !== mySeq,
      maxAnisotropy: this.core.getMaxAnisotropy(),
      isEditor: this.mode === 'editor',
      staticTerrainRange: this.staticTerrainRange,
      surfaces: reusable ? { cache: this.sceneSurfaces, revision } : undefined,
    });

    const composition = returning ?? compose();
    if (mySeq === 1 && this.composingWorld && !returning) {
      // Submit the fullscreen passes alongside I/O instead of drawing an
      // empty world before the first map has even started loading.
      this.post.primePasses();
    }

    const size = sceneDef.groundSize || 64;
    const gridHelper = new THREE.GridHelper(size, Math.floor(size / 2), 0x78716c, 0x44403c);
    gridHelper.position.y = (sceneDef.spawnPoint.y || 0) + 0.03;
    gridHelper.visible = this.mode === 'editor';
    this.worldGroup.add(gridHelper);
    this.editor.alignmentGrid = gridHelper;

    this.playerUrl = protagonistStyle === 'none' ? undefined : protagonistGltfUrl;
    const candidate = this.preparedPlayer;
    this.preparedPlayer = undefined;
    const preparedModel = candidate && candidate.url === this.playerUrl && candidate.revision === revision
      ? candidate.model : undefined;
    if (candidate && !preparedModel) disposeObjectSubtree(candidate.model.group);
    const playerReady = this.player.initPlayer(sceneDef, protagonistStyle, protagonistGltfUrl, {
      preparedModel,
      visible: this.mode === 'explore',
      isCancelled: () => this.disposed || this.loadSeq !== mySeq,
      onModelReady: group => this.applyCurrentQuality(group),
    });
    // Start warming the shared motion bank in the background without blocking scene display.
    void loadJyx2MotionBank();
    if (savedPos) {
      this.player.setPosition({
        x: savedPos.x,
        y: savedPos.y,
        z: savedPos.z,
        rotY: savedRot ?? 0,
      });
    }

    // Entity models are attached to loading placeholders and continue loading in the
    // background. They should not keep the scene curtain up after the scene and player
    // are ready to receive input.
    this.npcBehaviors.loadSceneNpcs(sceneDef.npcs);
    const entityPending = this.populateSceneEntities(sceneDef, hasRealGlb, mySeq);

    void (async () => {
      try {
        const prepared = await composition;
        const restored = !!returning && !!prepared;
        const composed = prepared ?? (returning && !this.disposed && this.loadSeq === mySeq ? await compose() : null);
        if (!composed) return;
        if (this.disposed || this.loadSeq !== mySeq) {
          composed.dispose();
          return;
        }
        if (restored) composed.setPrefabSourceActive?.(true);
        this.composedScene = composed;
        if (budget) this.sceneReturns.capture(sceneDef, composed, quality, revision);
        this.worldGroup.add(composed.root);
        if (composed.terrainMesh?.userData.isWorldRelief) {
          void playerReady.then(() => {
            const hero = this.player.modelHandle?.modelRoot;
            if (hero && !this.disposed && this.composedScene === composed && this.mode === 'explore') {
              this.mapRevealSetVisible = revealMapPlayer(hero, this.terrainRevealWeight);
            }
          });
        }
        for (const { portalId, sprite } of this.bigMapLabelSprites) {
          const height = composed.worldLabelHeights?.get(portalId);
          if (height !== undefined) sprite.position.y = height;
        }

        if (hasRealGlb) {
          this.configureSceneLighting(this.currentSceneDef ?? sceneDef, composed);
        } else {
          this.env.setActiveTerrain(
            composed.terrainMeshes ?? (composed.terrainMesh ? [composed.terrainMesh] : []),
            composed.terrainHeightField ?? null,
            composed.fixtures?.indoor
          );
          this.env.setActiveGroundFoliage(composed.groundFoliageMaterials ?? []);
        }
        if (composed.meta) {
          if (typeof composed.meta.playerScale === 'number' && composed.meta.playerScale > 0.1) {
            this.player.scale = composed.meta.playerScale;
          }
          this.player.baseSpeed = resolveScenePlayerSpeed(
            sceneDef,
            getModRules(),
            composed.meta.playerSpeed
          );
          if (composed.meta.navMesh) {
            const reuseNavigation = sceneDef.isWorldMap && reusable;
            const saved = reuseNavigation ? this.worldNavigation : undefined;
            const trees = composed.worldTreeColliders;
            const sameMap = saved && saved.def === sceneDef && saved.meta === composed.meta &&
              saved.revision === revision && saved.trees?.length === trees?.length &&
              (!trees || trees.every((tree, i) => {
                const prev = saved.trees![i];
                return prev.x === tree.x && prev.z === tree.z && prev.y === tree.y && prev.radius === tree.radius;
              }));
            const nav = sameMap
              ? new NavMeshPathfinder(saved.nav)
              : this.preparedNavigation.get(composed) ??
                new NavMeshPathfinder(composed.meta.navMesh, 8, composed.meta.navObstacles);
            this.preparedNavigation.delete(composed);
            if (sceneDef.isWorldMap) {
              let initMask = NAV_AREA_NORMAL;
              if (composed.meta.secretNavs?.length) {
                let bestD = Infinity;
                for (const sn of composed.meta.secretNavs) {
                  const d = Math.hypot(this.player.pos.x - sn.x, this.player.pos.z - sn.z);
                  if (d <= sn.radius && d < bestD) {
                    bestD = d;
                    initMask = sn.isEnterSecret ? NAV_AREA_SECRET : NAV_AREA_NORMAL;
                  }
                }
              }
              if (initMask === NAV_AREA_NORMAL) {
                const secretHit = nav.samplePosition(this.player.pos, 0.75, NAV_AREA_SECRET);
                if (secretHit && Math.hypot(secretHit.x - this.player.pos.x, secretHit.z - this.player.pos.z) < 0.35) {
                  const normalHit = nav.samplePosition(this.player.pos, 0.75, NAV_AREA_NORMAL);
                  if (!normalHit || Math.hypot(normalHit.x - this.player.pos.x, normalHit.z - this.player.pos.z) > 0.35) {
                    initMask = NAV_AREA_SECRET;
                  }
                }
              }
              if (this.player.getAreaMask() !== initMask) {
                this.player.setAreaMask(initMask);
              }
            }
            if (!sameMap && sceneDef.isWorldMap && composed.worldTreeColliders?.length) {
              const exclusions: Array<{ x: number; z: number }> = [
                { x: sceneDef.spawnPoint.x, z: sceneDef.spawnPoint.z },
              ];
              for (const p of sceneDef.portals) exclusions.push({ x: p.position.x, z: p.position.z });
              for (const p of composed.meta.portals ?? []) exclusions.push({ x: p.x, z: p.z });
              const bs = sceneDef.boatSpawn ?? composed.meta.boatSpawn;
              if (bs) exclusions.push({ x: bs.x, z: bs.z });
              const existingObs = composed.meta.navObstacles ?? [];
              const treeObs: Jyx2NavObstacleMeta[] = [];
              const secretMask = NAV_AREA_NORMAL | (1 << 4);
              for (let i = 0; i < composed.worldTreeColliders.length; i++) {
                const t = composed.worldTreeColliders[i];
                // Skip trees already carved out of Unity NavMesh (e.g. base JYX2 1000_daditu)
                if (!nav.samplePosition({ x: t.x, y: t.y, z: t.z }, 0.25, secretMask)) continue;
                let skip = false;
                for (let j = 0; j < exclusions.length; j++) {
                  if (Math.hypot(t.x - exclusions[j].x, t.z - exclusions[j].z) < 1.2) {
                    skip = true;
                    break;
                  }
                }
                if (skip) continue;
                for (let j = 0; j < existingObs.length; j++) {
                  const eo = existingObs[j];
                  if (Math.hypot(t.x - eo.center[0], t.z - eo.center[2]) < 0.8) {
                    skip = true;
                    break;
                  }
                }
                if (skip) continue;
                treeObs.push({
                  nodePath: `__worldTree_${i}`,
                  shape: 'capsule',
                  carve: true,
                  activeByDefault: true,
                  center: [t.x, t.y, t.z],
                  halfExtents: [t.radius, 1.5, t.radius],
                  axisX: [1, 0],
                  axisZ: [0, 1],
                });
              }
              if (treeObs.length > 0) {
                nav.addStaticObstacles(treeObs);
              }
            }
            if (reuseNavigation && !sameMap) {
              this.worldNavigation = { def: sceneDef, revision, meta: composed.meta, trees, nav: new NavMeshPathfinder(nav) };
            }
            this.player.setNavMesh(nav);
            this.syncNavObstacles();
    if (this.composedScene && this.currentSceneDef && !this.currentSceneDef.isWorldMap) {
      const nextChestSig = this.currentSceneDef.chests
        .filter((chest) => {
          if (!chest.targetNodePaths?.length) return false;
          const opened =
            this.openedChests.has(chest.id) ||
            Boolean(chest.chestId && this.openedChestIds.has(chest.chestId));
          if (opened && chest.displayType === 'hide') return false;
          const nodes = this.resolveTargetNodes(chest.targetNodePaths, chest.bakedOrigin ?? chest.position);
          return nodes.some((n) => this.isHierarchyVisible(n));
        })
        .map((c) => c.id)
        .join(',');
      if (this.lastDynamicChestObstacleSig && nextChestSig !== this.lastDynamicChestObstacleSig) {
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
      }
    }
          }
          if (this.mode === 'explore') {
            this.cameraRig.configureExplore({
              isWorldMap: sceneDef.isWorldMap,
              fov: composed.meta.camera?.fov,
              offset: composed.meta.camera?.offset,
              targetPos: this.player.pos,
              playerRotY: this.player.rotY,
            });
          }
        }

        this.cameraRig.setFollowOccluderRoot(composed.glbRoot ?? composed.terrainMesh);

        // Tag baked GLB NPCs, chests, and triggers for direct click-to-interact
        for (const npc of sceneDef.npcs) {
          if (!npc.targetNodePaths?.length) continue;
          for (const node of this.resolveTargetNodes(npc.targetNodePaths, npc.position)) {
            node.traverse((child) => {
              if ((child as THREE.Mesh).isMesh && !child.userData?.isJyx2Outline && !child.userData?.isJyx2GhostDepth) {
                this.appendEntityRef(child, { kind: 'npc', id: npc.id });
              }
            });
          }
        }
        for (const chest of sceneDef.chests) {
          if (!chest.targetNodePaths?.length) continue;
          for (const node of this.resolveTargetNodes(chest.targetNodePaths, chest.position)) {
            node.traverse((child) => {
              if ((child as THREE.Mesh).isMesh && !child.userData?.isJyx2Outline && !child.userData?.isJyx2GhostDepth) {
                this.appendEntityRef(child, { kind: 'chest', id: chest.id });
              }
            });
          }
        }
        for (const trig of sceneDef.triggers) {
          const paths = trig.targetNodePaths?.length
            ? trig.targetNodePaths
            : composed.meta?.events?.find((me) => me.eventIndex === trig.eventIndex)?.targetNodePaths;
          if (!paths?.length) continue;
          this.entityTargetPaths.set(`trigger:${trig.id}`, paths);
          for (const node of this.resolveTargetNodes(paths, trig.position)) {
            node.traverse((child) => {
              if ((child as THREE.Mesh).isMesh && !child.userData?.isJyx2Outline && !child.userData?.isJyx2GhostDepth) {
                this.appendEntityRef(child, { kind: 'trigger', id: trig.id });
              }
            });
          }
        }

        // Bind walkable floor target after entity tagging so NPC/chest meshes are excluded
        // and StaticBatchedScene under composed.root is included.
        this.player.setTerrainEdits(sceneDef.terrainEdits);
        this.player.setFloorTarget(composed.root, { isWorldMap: Boolean(sceneDef.isWorldMap) });

        // Register portal targetNodePaths from meta if present for outline highlighting
        if (composed.meta?.portals) {
          for (const portal of sceneDef.portals) {
            if (portal.targetNodePaths?.length) {
              this.entityTargetPaths.set(`portal:${portal.id}`, portal.targetNodePaths);
              continue;
            }
            const metaPortal = composed.meta.portals.find(
              (mp) =>
                mp.name === portal.label ||
                Math.hypot(mp.x - portal.position.x, mp.z - portal.position.z) < 0.8
            );
            if (metaPortal?.targetNodePaths?.length) {
              this.entityTargetPaths.set(`portal:${portal.id}`, metaPortal.targetNodePaths);
            }
          }
        }

        // Track optional chest clip & boat loads inside pending assets so full-mode loading curtain waits for them.
        if (!this.chestClipsCache && sceneDef.chests.length > 0) {
          trackPendingAsset(
            fetchChestClips().then((clips) => {
              if (this.disposed || this.loadSeq !== mySeq) return;
              this.chestClipsCache = clips;
              this.applyVisibilityFlags();
            })
          );
        }

        // Locate or spawn PlayerBoat (WorldMap or any scene declaring boatSpawn)
        const activeBoatSpec = sceneDef.boatSpawn ?? composed.meta?.boatSpawn ?? null;
        if (activeBoatSpec?.nodePath) {
          const bNode = this.findSceneNodesByPath(activeBoatSpec.nodePath)[0] ?? null;
          this.boatNode = bNode;
          if (bNode) {
            this.boatInitialTransform = {
              x: activeBoatSpec.x,
              y: activeBoatSpec.y,
              z: activeBoatSpec.z,
              rotY: activeBoatSpec.rotY ?? 0,
            };
            this.boatMinShoreY = sceneDef.boatSpawn?.minShoreY ?? null;
            if (sceneDef.isWorldMap) this.applySavedBoatState();
          }
        } else if (sceneDef.boatSpawn?.modelUrl) {
          const boatCfg = sceneDef.boatSpawn;
          const boatUrl = boatCfg.modelUrl!;
          this.boatInitialTransform = {
            x: boatCfg.x,
            y: boatCfg.y,
            z: boatCfg.z,
            rotY: boatCfg.rotY ?? 0,
          };
          this.boatMinShoreY = boatCfg.minShoreY ?? null;
          trackPendingAsset(
            loadNativeModelAsset(boatUrl)
              .then((asset) => {
                if (this.disposed || this.loadSeq !== mySeq) return;
                // When extracting a boat node from a scene GLB via `#node=`, buildNormalizedPrefabFromSourceNode
                // bakes the source node's world quaternion (including yaw) onto asset.root.children[0].
                // Strip only the baked world Y-axis yaw so wrapper.rotation.y === player.rotY matches
                // the world map where Level/PlayerBoat.rotation.y is overwritten directly.
                if (boatUrl.includes('#node=') && asset.root.children.length > 0) {
                  const inner = asset.root.children[0];
                  const euler = new THREE.Euler(0, 0, 0, 'YXZ').setFromQuaternion(inner.quaternion);
                  if (Math.abs(euler.y) > 1e-4) {
                    const stripYaw = new THREE.Quaternion().setFromAxisAngle(
                      new THREE.Vector3(0, 1, 0),
                      -euler.y
                    );
                    inner.quaternion.premultiply(stripYaw);
                  }
                }
                if (boatCfg.modelYawOffset) {
                  asset.root.rotation.y += boatCfg.modelYawOffset;
                }
                const wrapper = new THREE.Group();
                wrapper.name = 'ScenePlayerBoat';
                wrapper.add(asset.root);
                wrapper.position.set(boatCfg.x, boatCfg.y, boatCfg.z);
                wrapper.rotation.y = boatCfg.rotY ?? 0;
                if (boatCfg.scale && boatCfg.scale !== 1) wrapper.scale.setScalar(boatCfg.scale);
                this.worldGroup.add(wrapper);
                this.ownedBoatNode = wrapper;
                this.boatNode = wrapper;
                this.applyCurrentQuality(wrapper);
                if (sceneDef.isWorldMap) this.applySavedBoatState();
              })
              .catch(() => {
                // Optional boat model failed to load; leave boat disabled gracefully.
              })
          );
        }

        this.applyCurrentQuality(this.worldGroup);
        this.applyBakedEntityTransforms(sceneDef);
        this.applySceneNodeOverrides(sceneDef);
        if (this.sceneVfx) {
          this.sceneVfx.dispose();
          this.sceneVfx = null;
        }
        if (sceneDef.sceneVfx?.length) {
          this.sceneVfx = new SceneVfxSystem(sceneDef.sceneVfx);
          this.worldGroup.add(this.sceneVfx.root);
        }
        this.applyVisibilityFlags();
        this.rebuildDynamicNavCollisions(sceneDef);
        if (this.pendingMovePlayer) {
          const pending = this.pendingMovePlayer;
          this.pendingMovePlayer = null;
          this.movePlayerToNamedNode(pending.targetName, pending.parentPath, pending.targetObj);
        }
        if (this.mode === 'editor' && this.editorShadingMode === 'wireframe') {
          this.setEditorWireframeMode('wireframe');
        }
        if (this.mode === 'editor' && this.editorSelectedTargets.length > 0) {
          this.editor.setSelectionTargets(
            this.editorSelectedTargets,
            this.entityObjects,
            true,
            (p) => this.resolveSceneNodeObject(p)
          );
        }

        const isFullMode = readModLoadMode() === 'full';
        if (hasRealGlb) {
          // Wait for player model, nearby scene entity GLBs, motion bank, and all tracked textures
          // (including terrain splats/tiles, custom foliage, weather decals, boat & chest clips)
          // inside the loading curtain so no white textures or pop-in appear after reveal.
          await Promise.all([
            Promise.race([playerReady, new Promise<void>((r) => setTimeout(r, isFullMode ? 12000 : 10000))]),
            Promise.race([
              Promise.allSettled(entityPending),
              new Promise<void>((r) => setTimeout(r, isFullMode ? 12000 : 4000)),
            ]),
            Promise.race([
              loadJyx2MotionBank().catch(() => {}),
              new Promise<void>((r) => setTimeout(r, isFullMode ? 8000 : 2000)),
            ]),
          ]);
          if (this.disposed || this.loadSeq !== mySeq) return;
          await waitForPendingTextures(isFullMode ? 10000 : 2500);
          if (this.disposed || this.loadSeq !== mySeq) return;
          const texReport = composed.textureReport;
          if (texReport && (texReport.failed > 0 || texReport.terrainFailed > 0)) {
            this.sceneReturns.clear();
            this.reportTextureIssue(
              texReport,
              composed.metaError,
              sceneDef.id,
              sceneDef.name,
              sceneDef.sceneGltfUrl
            );
          } else if (composed.metaError) {
            this.callbacks.onRenderIssue?.({
              kind: 'textures-missing',
              severity: 'warning',
              sceneId: sceneDef.id,
              sceneName: sceneDef.name,
              assetUrl: sceneDef.sceneMetaUrl,
              detail: `场景元数据 (.meta.json) 异常: ${composed.metaError}\n${this.core.getDiagnosticsSummary()}`,
            });
          }
          // A restored scene keeps its linked shaders. Still render a real
          // frame for the new camera, lighting, actors and visibility flags.
          this.composingWorld = false;
          const alreadyDrawn = restored && this.drawnScenes.has(composed);
          try {
            if (alreadyDrawn) this.post.render();
            else this.warmSceneShaders(this.worldGroup);
            this.drawnScenes.add(composed);
          } catch {
            // Safe fallback on mocked/headless WebGL contexts
          } finally {
            composed.releaseWarmup?.();
          }
          if (this.disposed || this.loadSeq !== mySeq) return;
          if (this.mode === 'explore') {
            this.restoreRoleAnimations();
            this.checkEnterTriggers(true);
          }
          await waitAnimationFrames(alreadyDrawn ? 1 : 2);
          if (!this.disposed && this.loadSeq === mySeq) this.sceneReady = true;
        } else if (hasPlayerGlb) {
          await Promise.race([playerReady, new Promise<void>((r) => setTimeout(r, 8000))]);
          if (this.disposed || this.loadSeq !== mySeq) return;
          await waitForPendingTextures(isFullMode ? 6000 : 2000);
          if (this.disposed || this.loadSeq !== mySeq) return;
          await waitAnimationFrames(1);
        }
      } catch (err) {
        console.warn(`[WuxiaEngine] Scene compose failed for ${sceneDef.id}:`, err);
        if (!this.disposed && this.loadSeq === mySeq) {
          if (hasRealGlb) {
            this.core.scene.background = new THREE.Color('#0c0b0e');
            this.core.scene.fog = null;
          }
          const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
          this.callbacks.onRenderIssue?.({
            kind: 'scene-load-failed',
            severity: 'error',
            sceneId: sceneDef.id,
            sceneName: sceneDef.name,
            assetUrl: sceneDef.sceneGltfUrl,
            detail: `${msg}\n${this.core.getDiagnosticsSummary()}`,
          });
        }
      } finally {
        if (!this.disposed && this.loadSeq === mySeq) {
          this.composingWorld = false;
          this.callbacks.onSceneLoading?.(false);
        }
      }
    })();

    if (this.mode === 'editor') {
      this.cameraRig.configureEditor(
        new THREE.Vector3(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y + 1, sceneDef.spawnPoint.z)
      );
      this.emitEditorCameraState(true);
    } else {
      this.cameraRig.configureExplore({
        isWorldMap: sceneDef.isWorldMap,
        targetPos: this.player.pos,
        playerRotY: this.player.rotY,
      });
    }
    this.editor.rebuildBattleGrid(sceneDef);
  }

  private createLoadingPlaceholderBox(colorHex: number): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.4, 1.1),
      new THREE.MeshBasicMaterial({ color: colorHex, wireframe: true, transparent: true, opacity: 0.75 })
    );
    mesh.position.y = 0.7;
    mesh.userData.isLoadingPlaceholder = true;
    return mesh;
  }

  private registerEntityWindRef(
    entityKey: string,
    holder: THREE.Object3D,
    seq: number,
    ref: { uTime: { value: number }; uWindStrength: { value: number } }
  ): void {
    if (this.disposed || this.loadSeq !== seq) return;
    if (this.entityObjects.get(entityKey)?.obj !== holder) return;
    let list = this.propWindByKey.get(entityKey);
    if (!list) {
      list = [];
      this.propWindByKey.set(entityKey, list);
    }
    if (!list.some((w) => w.uTime === ref.uTime)) {
      list.push(ref);
    }
  }

  private createPropObjectForDef(
    prop: SceneDef['props'][number],
    seq: number,
    syncSeq: number,
    pending?: Promise<void>[]
  ): { obj: THREE.Object3D; sig: string } {
    const rev = isLocalModAssetPath(prop.gltfUrl) ? getRuntimeAssetContextVersion() : 0;
    const matRev = getMaterialProfileRevision();
    const ovKey = prop.materialOverrides ? JSON.stringify(prop.materialOverrides) : '';
    const sig = `prop|${prop.kind}|${prop.gltfUrl ?? ''}|rev=${rev}|mat=${matRev}|${ovKey}|${prop.colorTint ?? ''}`;
    const propKey = `prop:${prop.id}`;
    this.propWindByKey.delete(propKey);
    const holder = new THREE.Group();
    holder.position.set(prop.position.x, prop.position.y, prop.position.z);
    holder.rotation.set(prop.rotation.x, prop.rotation.y, prop.rotation.z);
    holder.scale.set(prop.scale.x, prop.scale.y, prop.scale.z);
    // Props start loading before composeNativeScene has finished.
    const viewTarget = this.mode === 'editor' ? undefined : this.actorCutoutTarget;
    const cutoutWeight = this.mode === 'editor' ? undefined : this.actorCutoutWeight;
    const actorScale = this.mode === 'editor' ? undefined : this.actorScaleUniform;
    if (prop.gltfUrl) {
      holder.add(this.createLoadingPlaceholderBox(0xfbbf24));
      let mounted = false;
      const windRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
      const p = buildScenePropObject(prop.kind, prop.colorTint, prop.gltfUrl, {
        viewTarget,
        cutoutWeight,
        actorScale,
        emissive: prop.emissive,
        emissiveIntensity: prop.emissiveIntensity,
        materialOverrides: prop.materialOverrides,
        onShaderCreated: (_m, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            const entry = { uTime: refs.uTime, uWindStrength: refs.uWindStrength };
            windRefs.push(entry);
            // Register lazily when Three.js triggers onBeforeCompile on the first render/compile
            // (possibly long after .then() and after unrelated entitySyncSeq bumps) (#1580).
            if (mounted) {
              this.registerEntityWindRef(propKey, holder, seq, entry);
            }
          }
        },
        onError: (err) => {
          this.callbacks.onEditorModelError?.(
            `prop:${prop.id}`,
            prop.gltfUrl!,
            (err as Error)?.message || t('模型加载失败')
          );
        },
      }).then((obj) => {
        if (this.disposed || this.loadSeq !== seq || this.entitySyncSeq !== syncSeq) {
          disposeObjectSubtree(obj);
          return;
        }
        disposeObjectSubtree(holder);
        holder.clear();
        holder.add(obj);
        mounted = true;
        for (const entry of windRefs) {
          this.registerEntityWindRef(propKey, holder, seq, entry);
        }
        this.tagEntitySubtree('prop', prop.id, holder);
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
        if (
          this.mode === 'editor' &&
          this.editorSelectedTargets.some((t) => t.kind === 'prop' && t.id === prop.id)
        ) {
          this.editor.setSelectionTargets(
            this.editorSelectedTargets,
            this.entityObjects,
            true,
            (np) => this.resolveSceneNodeObject(np)
          );
        }
      });
      pending?.push(p);
    } else {
      const mesh = createPropMesh(prop.kind, prop.colorTint, viewTarget, cutoutWeight, actorScale);
      if (prop.emissive || prop.emissiveIntensity !== undefined) {
        applyPropMaterialOverrides(mesh, {
          emissive: prop.emissive,
          emissiveIntensity: prop.emissiveIntensity,
        });
      }
      holder.add(mesh);
    }
    return { obj: holder, sig };
  }

  private createLightMarkerMesh(light: NonNullable<SceneDef['lights']>[number]): THREE.Group {
    const group = new THREE.Group();
    group.name = `EditorLightMarker:${light.id}`;
    const col = new THREE.Color(light.color || '#ffe3b3');
    const enabled = light.enabled !== false;

    const hitSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    group.add(hitSphere);

    const bulb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.28, 1),
      new THREE.MeshBasicMaterial({
        color: enabled ? col : 0x57534e,
        wireframe: !enabled,
      })
    );
    group.add(bulb);

    const wireMat = new THREE.LineBasicMaterial({
      color: enabled ? col : 0x57534e,
      transparent: true,
      opacity: enabled ? 0.65 : 0.25,
    });

    if (light.type === 'point') {
      const r = Math.min(8, Math.max(0.8, (light.distance || 10) * 0.25));
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), wireMat));
    } else if (light.type === 'spot') {
      const len = Math.min(6, Math.max(1.8, (light.distance || 12) * 0.35));
      const rad = Math.tan(THREE.MathUtils.degToRad(Math.max(5, Math.min(75, light.angleDeg ?? 38)))) * len;
      const conePts: THREE.Vector3[] = [];
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        conePts.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, -len));
      }
      group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(conePts), wireMat));
      const ringPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ringPts.push(new THREE.Vector3(Math.cos(a) * rad, Math.sin(a) * rad, -len));
      }
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), wireMat));
    } else {
      const arrowPts = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -2.6),
        new THREE.Vector3(0, 0, -2.6),
        new THREE.Vector3(0.32, 0, -2.0),
        new THREE.Vector3(0, 0, -2.6),
        new THREE.Vector3(-0.32, 0, -2.0),
      ];
      group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(arrowPts), wireMat));
    }

    group.position.set(light.position.x, light.position.y, light.position.z);
    group.rotation.set(light.rotation?.x ?? -Math.PI / 3, light.rotation?.y ?? 0, light.rotation?.z ?? 0);
    group.visible = this.mode === 'editor';
    return group;
  }

  private createNpcObjectForDef(
    npc: SceneDef['npcs'][number],
    hasRealGlb: boolean,
    seq: number,
    syncSeq: number,
    pending?: Promise<void>[]
  ): { obj: THREE.Object3D; sig: string } {
    const info = this.characterCatalog.get(npc.characterId);
    const customUrl = npc.gltfUrl || info?.gltfUrl;
    const isBakedInGlb =
      hasRealGlb &&
      !npc.gltfUrl &&
      (Boolean(npc.embeddedInScene) || Boolean(npc.targetNodePaths?.length));
    const rev = isLocalModAssetPath(customUrl) ? getRuntimeAssetContextVersion() : 0;
    const matRev = getMaterialProfileRevision();
    const npcKey = `npc:${npc.id}`;
    this.propWindByKey.delete(npcKey);
    const sig = `npc|${npc.characterId}|${npc.entityKind ?? 'npc'}|${customUrl ?? ''}|rev=${rev}|mat=${matRev}|${
      isBakedInGlb ? 1 : 0
    }|${npc.interactRadius}|${info?.modelStyle ?? 'hero'}`;

    let obj: THREE.Object3D;
    if (isBakedInGlb) {
      obj = this.createInteractProxyRing(0x38bdf8, Math.min(1.1, npc.interactRadius * 0.45));
      if (npc.targetNodePaths?.length) {
        this.entityTargetPaths.set(`npc:${npc.id}`, npc.targetNodePaths);
      }
    } else if (!npc.gltfUrl && npc.entityKind === 'bed') {
      obj = createBedMesh();
    } else if (!npc.gltfUrl && npc.entityKind === 'object') {
      obj = createSteleMesh();
    } else if (npc.gltfUrl && (npc.entityKind === 'object' || npc.entityKind === 'bed')) {
      // Static prop models (e.g. collectible scrolls/pages) should not receive the 1.15m character shadow disc.
      const holder = new THREE.Group();
      holder.add(this.createLoadingPlaceholderBox(0x38bdf8));
      let mounted = false;
      const windRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
      const p = buildScenePropObject('altar', undefined, npc.gltfUrl, {
        onShaderCreated: (_m, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            const entry = { uTime: refs.uTime, uWindStrength: refs.uWindStrength };
            windRefs.push(entry);
            if (mounted) this.registerEntityWindRef(npcKey, holder, seq, entry);
          }
        },
        onError: (err) => {
          this.callbacks.onEditorModelError?.(
            `npc:${npc.id}`,
            npc.gltfUrl!,
            (err as Error)?.message || t('场景物品模型加载失败')
          );
        },
      }).then((loaded) => {
        if (this.disposed || this.loadSeq !== seq || this.entitySyncSeq !== syncSeq) {
          disposeObjectSubtree(loaded);
          return;
        }
        disposeObjectSubtree(holder);
        holder.clear();
        this.applyCurrentQuality(loaded);
        holder.add(loaded);
        mounted = true;
        for (const entry of windRefs) {
          this.registerEntityWindRef(npcKey, holder, seq, entry);
        }
        this.tagEntitySubtree('npc', npc.id, holder);
        if (
          this.mode === 'editor' &&
          this.editorSelectedTarget?.kind === 'npc' &&
          this.editorSelectedTarget.id === npc.id
        ) {
          this.editor.setSelection(
            this.editorSelectedTarget,
            this.entityObjects,
            true,
            (np) => this.resolveSceneNodeObject(np)
          );
        }
      });
      pending?.push(p);
      obj = holder;
    } else {
      obj = new THREE.Group();
      const isEmptyModel = info?.modelStyle === 'none' || customUrl === 'none';
      const useFigure = () => {
        const rig = createCharacterRig(isEmptyModel ? 'none' : ((info?.modelStyle as never) ?? 'hero'), 0x38bdf8);
        obj.add(rig.group);
        this.figures.set(obj, rig);
      };
      if (customUrl && !isEmptyModel) {
        obj.add(this.createLoadingPlaceholderBox(0x38bdf8));
        const p = loadNativeCharacter(customUrl, 0x38bdf8)
          .then((handle) => {
            if (this.disposed || this.loadSeq !== seq || this.entitySyncSeq !== syncSeq) {
              disposeObjectSubtree(handle.group);
              return;
            }
            disposeObjectSubtree(obj);
            obj.clear();
            this.applyCurrentQuality(handle.group);
            obj.add(handle.group);
            this.tagEntitySubtree('npc', npc.id, obj);
            this.npcHandles.push(handle);
            this.npcHandlesById.set(npc.id, handle);
            if (npc.displayName) this.npcHandlesById.set(npc.displayName, handle);
            if (npc.idleAnimation) {
              handle.setIdleAnimation?.(npc.idleAnimation);
            }
            this.npcBehaviors.syncHandleAnimation(npc.id, handle);
            if (
              this.mode === 'editor' &&
              this.editorSelectedTarget?.kind === 'npc' &&
              this.editorSelectedTarget.id === npc.id
            ) {
              this.editor.setSelection(
                this.editorSelectedTarget,
                this.entityObjects,
                true,
                (np) => this.resolveSceneNodeObject(np)
              );
            }
          })
          .catch((err) => {
            if (this.disposed || this.loadSeq !== seq || this.entitySyncSeq !== syncSeq) return;
            this.callbacks.onEditorModelError?.(
              `npc:${npc.id}`,
              customUrl,
              (err as Error)?.message || t('角色模型加载失败')
            );
            disposeObjectSubtree(obj);
            obj.clear();
            useFigure();
            this.tagEntitySubtree('npc', npc.id, obj);
          });
        pending?.push(p);
      } else {
        useFigure();
      }
    }
    // An NPC with its own model that replaces baked scene nodes: hide those nodes and let
    // scene flags on them (`sceneApi.setActive`) show / hide the model instead.
    if (!isBakedInGlb && npc.gltfUrl && npc.targetNodePaths?.length) {
      this.entityTargetPaths.set(`npc:${npc.id}`, npc.targetNodePaths);
    }
    obj.position.set(npc.position.x, npc.position.y, npc.position.z);
    obj.rotation.y = npc.rotY;
    if (npc.scale) {
      obj.scale.set(npc.scale.x, npc.scale.y, npc.scale.z);
    }
    return { obj, sig };
  }

  private createChestObjectForDef(
    chest: SceneDef['chests'][number],
    hasRealGlb: boolean,
    seq: number,
    syncSeq: number,
    pending?: Promise<void>[]
  ): { obj: THREE.Object3D; sig: string } {
    const isBakedInGlb =
      hasRealGlb &&
      !chest.gltfUrl &&
      (Boolean(chest.embeddedInScene) || Boolean(chest.targetNodePaths?.length));
    const rev = isLocalModAssetPath(chest.gltfUrl) ? getRuntimeAssetContextVersion() : 0;
    const matRev = getMaterialProfileRevision();
    const chestKey = `chest:${chest.id}`;
    this.propWindByKey.delete(chestKey);
    const sig = `chest|${isBakedInGlb ? 1 : 0}|${chest.gltfUrl ?? ''}|rev=${rev}|mat=${matRev}`;

    let group: THREE.Object3D;
    if (isBakedInGlb) {
      group = this.createInteractProxyRing(0xf59e0b, 0.85);
      if (chest.targetNodePaths?.length) {
        this.entityTargetPaths.set(`chest:${chest.id}`, chest.targetNodePaths);
      }
    } else if (chest.gltfUrl) {
      const holder = new THREE.Group();
      holder.add(this.createLoadingPlaceholderBox(0xf59e0b));
      let mounted = false;
      const windRefs: Array<{ uTime: { value: number }; uWindStrength: { value: number } }> = [];
      const p = buildScenePropObject('altar', undefined, chest.gltfUrl, {
        onShaderCreated: (_m, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            const entry = { uTime: refs.uTime, uWindStrength: refs.uWindStrength };
            windRefs.push(entry);
            if (mounted) this.registerEntityWindRef(chestKey, holder, seq, entry);
          }
        },
        onError: (err) => {
          this.callbacks.onEditorModelError?.(
            `chest:${chest.id}`,
            chest.gltfUrl!,
            (err as Error)?.message || t('宝箱模型加载失败')
          );
        },
      }).then((loaded) => {
        if (this.disposed || this.loadSeq !== seq || this.entitySyncSeq !== syncSeq) {
          disposeObjectSubtree(loaded);
          return;
        }
        disposeObjectSubtree(holder);
        holder.clear();
        holder.add(loaded);
        mounted = true;
        for (const entry of windRefs) {
          this.registerEntityWindRef(chestKey, holder, seq, entry);
        }
        this.tagEntitySubtree('chest', chest.id, holder);
        if (
          this.mode === 'editor' &&
          this.editorSelectedTarget?.kind === 'chest' &&
          this.editorSelectedTarget.id === chest.id
        ) {
          this.editor.setSelection(
            this.editorSelectedTarget,
            this.entityObjects,
            true,
            (np) => this.resolveSceneNodeObject(np)
          );
        }
      });
      pending?.push(p);
      group = holder;
    } else {
      const created = createChestMesh(this.openedChests.has(chest.id));
      group = created.group;
      this.chestLids.set(`chest:${chest.id}`, created.lid);
    }
    group.position.set(chest.position.x, chest.position.y, chest.position.z);
    group.rotation.y = chest.rotY;
    if (chest.scale) {
      group.scale.set(chest.scale.x, chest.scale.y, chest.scale.z);
    }
    return { obj: group, sig };
  }

  private tagEntitySubtree(kind: EditorEntityKind, id: string, root: THREE.Object3D): void {
    root.userData = { ...root.userData, entityKind: kind, entityId: id };
    root.traverse((c) => {
      c.userData = { ...c.userData, entityKind: kind, entityId: id };
    });
  }

  private populateSceneEntities(sceneDef: SceneDef, hasRealGlb: boolean, seq: number): Promise<void>[] {
    const syncSeq = this.entitySyncSeq;
    const pending: Promise<void>[] = [];

    for (const prop of sceneDef.props) {
      const { obj, sig } = this.createPropObjectForDef(prop, seq, syncSeq, pending);
      this.entityVisualSigs.set(`prop:${prop.id}`, sig);
      this.registerEntity('prop', prop.id, obj);
    }

    for (const npc of sceneDef.npcs) {
      const { obj, sig } = this.createNpcObjectForDef(npc, hasRealGlb, seq, syncSeq, pending);
      this.entityVisualSigs.set(`npc:${npc.id}`, sig);
      this.registerEntity('npc', npc.id, obj);
    }

    for (const chest of sceneDef.chests) {
      const { obj, sig } = this.createChestObjectForDef(chest, hasRealGlb, seq, syncSeq, pending);
      this.entityVisualSigs.set(`chest:${chest.id}`, sig);
      this.registerEntity('chest', chest.id, obj);
    }

    for (const portal of sceneDef.portals) {
      const mesh = this.createInteractProxyRing(0x22d3ee, Math.min(1.3, portal.radius * 0.45));
      mesh.position.set(portal.position.x, portal.position.y, portal.position.z);
      this.entityVisualSigs.set(`portal:${portal.id}`, `portal|${portal.radius}`);
      this.registerEntity('portal', portal.id, mesh);

      if (sceneDef.isWorldMap) {
        const isHome = portal.targetSceneId === '70' || portal.label === '小虾米居';
        const title = isHome ? `${this.playerName}居` : portal.label;
        const created = this.createBigMapLabelSprite(title);
        created.sprite.position.set(portal.position.x, portal.position.y + 3.1, portal.position.z);
        created.sprite.visible = this.mode === 'explore';
        this.worldGroup.add(created.sprite);
        this.bigMapLabelSprites.push({
          portalId: portal.id,
          isHome,
          ...created,
        });
      }
    }

    for (const trig of sceneDef.triggers) {
      const mesh = createTriggerMarkerMesh(trig.radius);
      mesh.position.set(trig.position.x, trig.position.y, trig.position.z);
      mesh.visible = this.mode === 'editor';
      this.entityVisualSigs.set(`trigger:${trig.id}`, `trigger|${trig.radius}`);
      this.registerEntity('trigger', trig.id, mesh);
    }

    for (const light of sceneDef.lights ?? []) {
      const marker = this.createLightMarkerMesh(light);
      const sig = `light|${light.type}|${light.color}|${light.distance}|${light.angleDeg}|${light.enabled !== false ? 1 : 0}`;
      this.entityVisualSigs.set(`light:${light.id}`, sig);
      this.registerEntity('light', light.id, marker);
    }

    const spawnMarker = createSpawnPointMarkerMesh();
    spawnMarker.position.set(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z);
    spawnMarker.rotation.y = sceneDef.spawnPoint.rotY;
    spawnMarker.visible = this.mode === 'editor';
    this.entityVisualSigs.set('spawn:spawnPoint', 'spawn');
    this.registerEntity('spawn', 'spawnPoint', spawnMarker);
    return pending;
  }

  private createInteractProxyRing(colorHex: number, radius: number): THREE.Group {
    const g = new THREE.Group();
    g.userData.isInteractProxy = true;
    const collider = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.6, radius), Math.max(0.6, radius), 2.2, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    collider.position.y = 1.1;
    collider.userData.isInteractProxy = true;
    g.add(collider);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.4, radius - 0.14), Math.max(0.55, radius), 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    ring.visible = this.mode === 'editor';
    ring.userData.isInteractProxy = true;
    this.interactProxyRings.push(ring);
    g.add(ring);
    return g;
  }

  private registerEntity(kind: EditorEntityKind, id: string, obj: THREE.Object3D): void {
    obj.userData = { ...obj.userData, entityKind: kind, entityId: id };
    obj.traverse((c) => {
      c.userData = { ...c.userData, entityKind: kind, entityId: id };
    });
    this.worldGroup.add(obj);
    this.entityObjects.set(`${kind}:${id}`, { kind, id, obj });
    this.pickableEntities.push(obj);
  }

  private buildBigMapLabelCanvas(text: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.font = 'bold 52px "Microsoft YaHei", "SimHei", "PingFang SC", "Heiti SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.88)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;

    ctx.lineJoin = 'round';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(10, 6, 4, 0.94)';
    ctx.strokeText(text, canvas.width / 2, canvas.height / 2);

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#FFF6DE';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);

    return canvas;
  }

  private createBigMapLabelSprite(text: string) {
    // Keep the map shader variant stable, but rasterise a label only after
    // frustum culling. Most world portals never enter the arrival camera.
    const tex = new THREE.Texture();
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(8, this.core.getMaxAnisotropy());
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      alphaTest: 0.02,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.onBeforeRender = () => {
      if (tex.image) return;
      tex.image = this.buildBigMapLabelCanvas(text);
      tex.needsUpdate = true;
    };
    sprite.scale.set(6.2, 1.55, 1);
    sprite.renderOrder = 100;
    sprite.name = `BigMapLabel_${text}`;
    return { sprite, tex, mat };
  }

  private clearWorld(returnBudget = 0): void {
    if (this.composedScene) finishPendingShaderLinks(this.core.renderer);
    this.story.clear();
    this.player.clearCutsceneAnim();
    this.fallbackTimeline = undefined;
    this.clearTargetHighlight();
    this.cameraRig.setCutsceneFocus(null);
    this.cameraRig.setFollowOccluderRoot(null);
    this.actorCutoutTarget.y = -999;
    this.actorCutoutWeight.value = 0;
    this.actorScaleUniform.value = 1;
    this.terrainRevealWeight.value = 0;
    this.actorOccludedByScene = false;
    this.actorOccludedByTerrain = false;
    this.mapRevealSetVisible?.(false);
    this.mapRevealSetVisible = null;
    this.occlusionCheckCooldown = 0;
    this.lastOcclusionCamPos.set(Infinity, Infinity, Infinity);
    this.lastOcclusionActorPos.set(Infinity, Infinity, Infinity);
    this.editor.clearSelectionVisual();
    this.editor.clearHoverTerrainCache();
    this.editor.alignmentGrid = null;
    this.pendingWalkableArea = null;
    this.pendingWalkableDirty = false;
    this.pendingTerrainEdits = null;
    this.pendingTerrainDirty = false;
    this.pendingTerrainHeightsDirty = false;
    this.pendingFoliageConfig = null;
    this.pendingFoliageDirty = false;
    this.pendingWaterConfig = null;
    this.pendingWaterTerrainEdits = null;
    this.pendingWaterDirty = false;
    this.pendingWaterTerrainDirty = false;
    this.pendingWaterTerrainHeightsDirty = false;
    this.pendingWaterLevelY = undefined;
    this.player.setFloorTarget(null);
    this.player.setAreaMask(NAV_AREA_NORMAL);
    this.entityObjects.clear();
    this.entityVisualSigs.clear();
    this.propWindByKey.clear();
    this.overriddenSceneNodePaths.clear();
    this.entityTargetPaths.clear();
    this.pickableEntities = [];
    this.interactProxyRings = [];
    if (this.waypointRouteGroup) {
      this.waypointRouteGroup.parent?.remove(this.waypointRouteGroup);
      disposeObjectSubtree(this.waypointRouteGroup);
      this.waypointRouteGroup = null;
    }
    this.chestLids.clear();
    this.activeChestAnims = [];
    if (this.ownedBoatNode) {
      this.ownedBoatNode.parent?.remove(this.ownedBoatNode);
      disposeObjectSubtree(this.ownedBoatNode);
      this.ownedBoatNode = null;
    }
    this.boatNode = null;
    this.boatInitialTransform = null;
    this.boatMinShoreY = null;
    this.onBoat = false;
    this.player.setAreaMask(NAV_AREA_NORMAL);
    this.player.setVisible(this.mode === 'explore');
    this.lastBoatPromptKey = '';
    this.callbacks.onBoatPrompt?.(null);
    this.occlusionCache.clear();
    this.sceneCharacterNodes = null;
    this.characterColliderCooldown = 0;
    this.characterCollidersActive = false;
    this.portalsList = [];
    for (const lbl of this.bigMapLabelSprites) {
      lbl.tex.dispose();
      lbl.mat.dispose();
    }
    this.bigMapLabelSprites = [];
    this.lastEmittedLabelCount = -1;
    this.insideTriggerIds.clear();
    this.npcHandles = [];
    this.npcHandlesById.clear();
    this.npcBehaviors.clear();
    this.figures.clear();
    this.env.setPropLights([]);

    if (this.sceneVfx) {
      this.sceneVfx.dispose();
      this.sceneVfx = null;
    }
    if (this.composedScene) {
      // Drop weather sampler references before disposal. A loading frame
      // between the two scenes would otherwise re-upload the old height map.
      this.env.setActiveTerrain([]);
      this.env.setActiveGroundFoliage([]);
      this.composedScene.root.removeFromParent();
      this.sceneReturns.release(this.currentSceneDef, this.composedScene, returnBudget,
        texture => this.core.renderer.properties.has(texture));
      this.composedScene = null;
    }
    while (this.worldGroup.children.length > 0) {
      const c = this.worldGroup.children[0];
      this.worldGroup.remove(c);
      disposeObjectSubtree(c);
    }
  }

  // ===== BATTLE PASSTHROUGHS =====
  public setBattleSceneAssets(
    gltfUrl?: string,
    metaUrl?: string,
    battleSessionKey?: string,
    shadowOnlyNodePaths?: string[],
    lightingScene?: SceneDef
  ): Promise<void> {
    if (this.battleShaderWarmup) finishPendingShaderLinks(this.core.renderer);
    this.currentBattleLightingScene = lightingScene ?? null;
    if (!gltfUrl) {
      this.env.setOverrides(this.atmosphereFor(lightingScene, true));
    }
    return this.battleStage.setBattleSceneAssets(gltfUrl, metaUrl, {
      battleSessionKey,
      shadowOnlyNodePaths,
      staticTerrainRange: this.staticTerrainRange,
      onLoading: (loading, key, name) => {
        if (loading && this.mode === 'battle') {
          // The previous backdrop may already have released its height texture.
          this.env.setActiveTerrain([]);
          this.env.setActiveGroundFoliage([]);
        }
        if (this.callbacks.onBattleLoading) {
          this.callbacks.onBattleLoading(loading, key, name);
        } else {
          this.callbacks.onSceneLoading?.(loading, name);
        }
      },
      onConfigureLighting: (meta, center, fixtures, terrainMeshes, surfaceHeightField, groundFoliageMaterials, embeddedLights) => {
        this.env.applySceneAtmosphere(lightingScene?.theme ?? 'village', {
          fitGroundShadows: true,
          sceneMeta: meta,
          center,
          fixtures,
          terrainMeshes: terrainMeshes ?? [],
          terrainHeightField: surfaceHeightField ?? null,
          groundFoliageMaterials: groundFoliageMaterials ?? [],
          overrides: this.atmosphereFor(lightingScene, true),
          hasPointLight: lightingScene?.hasPointLight,
          isEnclosedCave: Boolean(meta && !meta.skybox?.baseUrl && !meta.terrainSplat),
        });
        const battleLights = lightingScene?.lights?.length ? lightingScene.lights : embeddedLights;
        this.env.setCustomLights(battleLights, center);
      },
      onWarmupShaders: async () => {
        if (this.disposed) return;
        // Keep program references through the battle. Disposing the last
        // material right after compile evicts the just-linked WebGL program.
        const vfxWarmup = this.battleShaderWarmup ??= createVfxShaderWarmupGroup();
        this.core.scene.add(vfxWarmup);
        try {
          this.warmSceneShaders(this.battleStage.battleGroup);
        } catch {
          // Safe fallback on headless or mock WebGL contexts
        } finally {
          this.core.scene.remove(vfxWarmup);
        }
      },
      onError: (err, url) => {
        if (this.disposed) return;
        const msg = err instanceof Error ? err.message : String(err ?? 'Unknown error');
        this.callbacks.onRenderIssue?.({
          kind: 'battle-scene-load-failed',
          severity: 'error',
          sceneId: lightingScene?.id,
          sceneName: lightingScene?.name,
          assetUrl: url,
          detail: `${msg}\n${this.core.getDiagnosticsSummary()}`,
        });
      },
      onTextureIssue: (report, metaError, url) => {
        if (this.disposed) return;
        if (report.failed > 0 || report.terrainFailed > 0) {
          this.reportTextureIssue(report, metaError, lightingScene?.id, lightingScene?.name, url);
        } else if (metaError) {
          this.callbacks.onRenderIssue?.({
            kind: 'textures-missing',
            severity: 'warning',
            sceneId: lightingScene?.id,
            sceneName: lightingScene?.name,
            assetUrl: metaUrl,
            detail: `战斗场景元数据 (.meta.json) 异常: ${metaError}\n${this.core.getDiagnosticsSummary()}`,
          });
        }
      },
    });
  }

  public setBattleSpeed(speed: number): void {
    this.battleStage.setBattleSpeed(speed);
  }

  public setBattleCameraFollow(enabled: boolean): void {
    this.battleStage.setBattleCameraFollow(enabled);
  }

  public setDefaultRun(enabled: boolean): void {
    this.player.setDefaultRun(enabled);
  }

  public setBattleCameraFixed(fixed: boolean): void {
    this.battleStage.setBattleCameraFixed(fixed);
  }

  public recenterBattleCamera(): void {
    this.battleStage.recenterActiveUnit();
  }

  public focusBattleUnit(unitId: string): void {
    this.battleStage.focusUnitById(unitId);
  }

  public syncBattle(state: BattleState | null, overlay?: BattleGridOverlayState): void {
    if (!state) {
      this.currentBattleLightingScene = null;
      if (this.battleShaderWarmup) {
        finishPendingShaderLinks(this.core.renderer);
        disposeObjectSubtree(this.battleShaderWarmup);
        this.battleShaderWarmup = undefined;
      }
    }
    this.battleStage.syncBattle(state, overlay, this.characterCatalog);
  }

  public updateBattleOverlay(overlay: BattleGridOverlayState): void {
    this.battleStage.updateOverlay(overlay);
  }

  public tileScreenPoint(coord: GridCoord, keepInView = false) {
    return this.battleStage.tileScreenPoint(coord, this.core.container.clientWidth,
      this.core.container.clientHeight, keepInView);
  }

  public playSkillVfx(req: BattleVfxRequest | string, cells?: GridCoord[]): void {
    if (typeof req === 'string') {
      this.battleStage.playSkillVfx({ style: req, cells: cells ?? [] });
    } else {
      this.battleStage.playSkillVfx(req);
    }
  }

  public playBattleUnitPath(unitId: string, path: GridCoord[]): void {
    this.battleStage.setUnitMovePath(unitId, path);
  }

  public switchBattleUnitSkillStance(
    unitId: string,
    category?: import('../core/schema/modSchema').SkillCategory,
    weaponCode?: number,
    skillId?: string
  ): void {
    this.battleStage.switchUnitSkillStance(unitId, category, weaponCode, skillId);
  }

  public playBattleUnitClip(unitId: string, clip: CharacterClipKey): void {
    this.battleStage.playUnitClip(unitId, clip);
  }

  public snapBattleUnit(unitId: string, coord: GridCoord, facingRotY?: number): void {
    this.battleStage.snapUnitToGrid(unitId, coord, facingRotY);
  }

  public projectGridCell(coord: GridCoord): { x: number; y: number } | null {
    return this.battleStage.projectGridCell(
      coord,
      this.core.camera,
      this.core.container.clientWidth,
      this.core.container.clientHeight
    );
  }

  // ===== EDITOR PASSTHROUGHS =====
  public isEditorDragging(): boolean {
    return (
      this.editor.isDragging() ||
      this.editorWalkablePainting ||
      this.editorTerrainPainting ||
      this.editorFoliagePainting ||
      this.editorWaterPainting
    );
  }

  private resolveSceneNodeObject(nodePath: string): THREE.Object3D | null {
    if (!this.composedScene || !nodePath) return null;
    const direct = resolveIndexedGlbNode(this.composedScene, nodePath);
    if (direct) return direct;
    const alt = nodePath.startsWith('Level/') ? nodePath.slice(6) : `Level/${nodePath}`;
    return resolveIndexedGlbNode(this.composedScene, alt);
  }

  private applyNodeTransformToList(
    node: THREE.Object3D,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number },
    visible?: boolean
  ): void {
    node.position.set(position.x, position.y, position.z);
    node.rotation.set(rotation.x, rotation.y, rotation.z);
    node.scale.set(scale.x, scale.y, scale.z);
    if (visible !== undefined) {
      node.visible = visible;
    }
    node.updateMatrixWorld(true);
    const outline = node.userData?._jyx2OutlineMesh as THREE.Object3D | undefined;
    if (outline) {
      outline.position.copy(node.position);
      outline.rotation.copy(node.rotation);
      outline.scale.copy(node.scale);
      if (visible !== undefined) outline.visible = visible;
    }
  }

  private applySceneNodeOverrides(sceneDef: SceneDef): void {
    if (!this.composedScene) return;
    const overrides = sceneDef.sceneNodeOverrides ?? {};
    const isEditor = this.mode === 'editor';

    for (const prevPath of Array.from(this.overriddenSceneNodePaths)) {
      if (prevPath in overrides) continue;
      const node = this.resolveSceneNodeObject(prevPath);
      const orig = node?.userData?._jyx3OrigNodeTransform as
        | { position: THREE.Vector3; rotation: THREE.Euler; scale: THREE.Vector3; visible: boolean }
        | undefined;
      if (node && orig) {
        this.applyNodeTransformToList(node, orig.position, orig.rotation, orig.scale, orig.visible);
        applyPropMaterialOverrides(node, {});
      }
      this.overriddenSceneNodePaths.delete(prevPath);
    }

    for (const [nodePath, ov] of Object.entries(overrides)) {
      const node = this.resolveSceneNodeObject(nodePath);
      if (!node) continue;
      if (!node.userData._jyx3OrigNodeTransform) {
        node.userData._jyx3OrigNodeTransform = {
          position: node.position.clone(),
          rotation: node.rotation.clone(),
          scale: node.scale.clone(),
          visible: node.visible,
        };
        node.userData._jyx3OrigWorldObb = this.computeObjectWorldObb(node, nodePath);
      }
      const orig = node.userData._jyx3OrigNodeTransform as {
        position: THREE.Vector3;
        rotation: THREE.Euler;
        scale: THREE.Vector3;
        visible: boolean;
      };
      this.overriddenSceneNodePaths.add(nodePath);
      const nextVis = ov.visible !== undefined ? ov.visible : orig.visible;
      this.applyNodeTransformToList(
        node,
        ov.position ?? orig.position,
        ov.rotation ?? orig.rotation,
        ov.scale ?? orig.scale,
        isEditor ? (ov.visible !== false) : nextVis
      );
      applyPropMaterialOverrides(node, {
        emissive: ov.emissive,
        emissiveIntensity: ov.emissiveIntensity,
      });
    }
  }

  private applySingleBakedEntityTransform(
    paths: string[],
    pos: { x: number; y: number; z: number },
    rotY: number,
    scale: { x: number; y: number; z: number },
    origin?: { x: number; y: number; z: number; rotY: number },
    hasCustomModel = false
  ): void {
    if (!this.composedScene || paths.length === 0) return;
    const baseOrigin = origin ?? { x: pos.x, y: pos.y, z: pos.z, rotY };
    const nodes = this.resolveTargetNodes(paths, baseOrigin);
    if (hasCustomModel) {
      for (const n of nodes) this.setNodeVisible(n, false);
      return;
    }

    const dx = pos.x - baseOrigin.x;
    const dy = pos.y - baseOrigin.y;
    const dz = pos.z - baseOrigin.z;
    const dRotY = rotY - (baseOrigin.rotY ?? 0);
    const rotQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dRotY);
    const originVec = new THREE.Vector3(baseOrigin.x, baseOrigin.y, baseOrigin.z);
    const targetVec = new THREE.Vector3(pos.x, pos.y, pos.z);
    const scaleVec = new THREE.Vector3(scale.x, scale.y, scale.z);

    for (const node of nodes) {
      if (!node.userData._jyx3BakedWorldBase) {
        node.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3();
        const wq = new THREE.Quaternion();
        const ws = new THREE.Vector3();
        node.matrixWorld.decompose(wp, wq, ws);
        node.userData._jyx3BakedWorldBase = { wp, wq, ws };
      }
      const base = node.userData._jyx3BakedWorldBase as {
        wp: THREE.Vector3;
        wq: THREE.Quaternion;
        ws: THREE.Vector3;
      };
      if (
        Math.abs(dx) < 1e-4 &&
        Math.abs(dy) < 1e-4 &&
        Math.abs(dz) < 1e-4 &&
        Math.abs(dRotY) < 1e-4 &&
        Math.abs(scale.x - 1) < 1e-3 &&
        Math.abs(scale.y - 1) < 1e-3 &&
        Math.abs(scale.z - 1) < 1e-3
      ) {
        if (node.parent) {
          node.parent.updateWorldMatrix(true, false);
          node.position.copy(node.parent.worldToLocal(base.wp.clone()));
          const pQuat = new THREE.Quaternion();
          node.parent.getWorldQuaternion(pQuat);
          node.quaternion.copy(pQuat.invert().multiply(base.wq));
          const pScale = new THREE.Vector3();
          node.parent.getWorldScale(pScale);
          node.scale.set(
            base.ws.x / (pScale.x || 1),
            base.ws.y / (pScale.y || 1),
            base.ws.z / (pScale.z || 1)
          );
        }
        node.updateMatrixWorld(true);
        continue;
      }

      const offsetFromOrigin = base.wp.clone().sub(originVec).multiply(scaleVec).applyQuaternion(rotQuat);
      const nextWorldPos = targetVec.clone().add(offsetFromOrigin);
      const nextWorldQuat = rotQuat.clone().multiply(base.wq);
      const nextWorldScale = base.ws.clone().multiply(scaleVec);

      if (node.parent) {
        node.parent.updateWorldMatrix(true, false);
        node.position.copy(node.parent.worldToLocal(nextWorldPos));
        const pQuat = new THREE.Quaternion();
        node.parent.getWorldQuaternion(pQuat);
        node.quaternion.copy(pQuat.invert().multiply(nextWorldQuat));
        const pScale = new THREE.Vector3();
        node.parent.getWorldScale(pScale);
        node.scale.set(
          nextWorldScale.x / (pScale.x || 1),
          nextWorldScale.y / (pScale.y || 1),
          nextWorldScale.z / (pScale.z || 1)
        );
      } else {
        node.position.copy(nextWorldPos);
        node.quaternion.copy(nextWorldQuat);
        node.scale.copy(nextWorldScale);
      }
      node.updateMatrixWorld(true);
    }
  }

  private applyBakedEntityTransforms(sceneDef: SceneDef): void {
    if (!this.composedScene) return;
    for (const npc of sceneDef.npcs) {
      if (!npc.targetNodePaths?.length) continue;
      this.applySingleBakedEntityTransform(
        npc.targetNodePaths,
        npc.position,
        npc.rotY,
        npc.scale ?? { x: 1, y: 1, z: 1 },
        npc.bakedOrigin,
        Boolean(npc.gltfUrl)
      );
    }
    for (const chest of sceneDef.chests) {
      if (!chest.targetNodePaths?.length) continue;
      this.applySingleBakedEntityTransform(
        chest.targetNodePaths,
        chest.position,
        chest.rotY,
        chest.scale ?? { x: 1, y: 1, z: 1 },
        chest.bakedOrigin,
        Boolean(chest.gltfUrl)
      );
    }
  }

  private handleLocalGizmoSync(target: SelectedEditorTarget, obj: THREE.Object3D): void {
    if (!this.currentSceneDef || !this.composedScene) return;
    if (target.kind === 'sceneNode') {
      if (!obj.userData._jyx3OrigNodeTransform) {
        obj.userData._jyx3OrigNodeTransform = {
          position: obj.position.clone(),
          rotation: obj.rotation.clone(),
          scale: obj.scale.clone(),
          visible: obj.visible,
        };
        obj.userData._jyx3OrigWorldObb = this.computeObjectWorldObb(obj, target.id);
      }
      const outline = obj.userData?._jyx2OutlineMesh as THREE.Object3D | undefined;
      if (outline) {
        outline.position.copy(obj.position);
        outline.rotation.copy(obj.rotation);
        outline.scale.copy(obj.scale);
      }
      const now = performance.now();
      if (now - this.lastLiveCollisionRebuildAt >= 75) {
        this.lastLiveCollisionRebuildAt = now;
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
      }
      return;
    }
    if (target.kind === 'prop') {
      const now = performance.now();
      if (now - this.lastLiveCollisionRebuildAt >= 75) {
        this.lastLiveCollisionRebuildAt = now;
        this.rebuildDynamicNavCollisions(this.currentSceneDef);
      }
      return;
    }
    if (target.kind === 'npc') {
      const npc = this.currentSceneDef.npcs.find((n) => n.id === target.id);
      if (npc?.targetNodePaths?.length && !npc.gltfUrl) {
        this.applySingleBakedEntityTransform(
          npc.targetNodePaths,
          { x: obj.position.x, y: obj.position.y, z: obj.position.z },
          obj.rotation.y,
          { x: obj.scale.x, y: obj.scale.y, z: obj.scale.z },
          npc.bakedOrigin ?? { ...npc.position, rotY: npc.rotY },
          false
        );
      }
      if (target.id === this.activeWaypointNpcId) {
        this.refreshWaypointRouteLine(this.currentSceneDef);
      }
    } else if (target.kind === 'waypoint') {
      this.refreshWaypointRouteLine(this.currentSceneDef);
    } else if (target.kind === 'chest') {
      const chest = this.currentSceneDef.chests.find((c) => c.id === target.id);
      if (chest?.targetNodePaths?.length && !chest.gltfUrl) {
        this.applySingleBakedEntityTransform(
          chest.targetNodePaths,
          { x: obj.position.x, y: obj.position.y, z: obj.position.z },
          obj.rotation.y,
          { x: obj.scale.x, y: obj.scale.y, z: obj.scale.z },
          chest.bakedOrigin ?? { ...chest.position, rotY: chest.rotY },
          false
        );
      }
    }
  }

  public syncEditorEntities(sceneDef: SceneDef): void {
    this.entitySyncSeq++;
    const syncSeq = this.entitySyncSeq;
    const loadSeq = this.loadSeq;
    const previous = this.currentSceneDef;
    this.currentSceneDef = sceneDef;
    if (previous?.theme !== sceneDef.theme || previous?.ambientColor !== sceneDef.ambientColor ||
        previous?.fogColor !== sceneDef.fogColor ||
        JSON.stringify(previous?.atmosphere) !== JSON.stringify(sceneDef.atmosphere)) {
      this.env.setOverrides(this.atmosphereFor(sceneDef));
    }

    const hasRealGlb = Boolean(sceneDef.sceneGltfUrl);

    const desiredKeys = new Set<string>();
    for (const p of sceneDef.props) desiredKeys.add(`prop:${p.id}`);
    for (const n of sceneDef.npcs) desiredKeys.add(`npc:${n.id}`);
    for (const c of sceneDef.chests) desiredKeys.add(`chest:${c.id}`);
    for (const pt of sceneDef.portals) desiredKeys.add(`portal:${pt.id}`);
    for (const tr of sceneDef.triggers) desiredKeys.add(`trigger:${tr.id}`);
    for (const l of sceneDef.lights ?? []) desiredKeys.add(`light:${l.id}`);
    desiredKeys.add('spawn:spawnPoint');

    const removeEntry = (key: string) => {
      const old = this.entityObjects.get(key);
      if (old) {
        if (this.editor.getSelectedObject() === old.obj) {
          this.editor.clearSelectionVisual();
        }
        this.worldGroup.remove(old.obj);
        disposeObjectSubtree(old.obj);
        this.entityObjects.delete(key);
      }
      this.entityVisualSigs.delete(key);
      this.propWindByKey.delete(key);
      this.entityTargetPaths.delete(key);
      this.chestLids.delete(key);
    };

    for (const existingKey of Array.from(this.entityObjects.keys())) {
      if (!desiredKeys.has(existingKey)) {
        removeEntry(existingKey);
      }
    }

    const rebuildIfChanged = (
      key: string,
      kind: EditorEntityKind,
      id: string,
      build: () => { obj: THREE.Object3D; sig: string },
      nextSig: string,
      updateTransform: (obj: THREE.Object3D) => void
    ) => {
      const existing = this.entityObjects.get(key);
      const prevSig = this.entityVisualSigs.get(key);
      if (existing && prevSig === nextSig) {
        updateTransform(existing.obj);
        return;
      }
      if (existing) removeEntry(key);
      const created = build();
      this.entityVisualSigs.set(key, created.sig);
      this.registerEntity(kind, id, created.obj);
    };

    for (const prop of sceneDef.props) {
      const rev = isLocalModAssetPath(prop.gltfUrl) ? getRuntimeAssetContextVersion() : 0;
      const matRev = getMaterialProfileRevision();
      const ovKey = prop.materialOverrides ? JSON.stringify(prop.materialOverrides) : '';
      const nextSig = `prop|${prop.kind}|${prop.gltfUrl ?? ''}|rev=${rev}|mat=${matRev}|${ovKey}|${prop.colorTint ?? ''}`;
      rebuildIfChanged(
        `prop:${prop.id}`,
        'prop',
        prop.id,
        () => this.createPropObjectForDef(prop, loadSeq, syncSeq),
        nextSig,
        (obj) => {
          obj.position.set(prop.position.x, prop.position.y, prop.position.z);
          obj.rotation.set(prop.rotation.x, prop.rotation.y, prop.rotation.z);
          obj.scale.set(prop.scale.x, prop.scale.y, prop.scale.z);
          applyPropMaterialOverrides(obj, {
            colorTint: prop.colorTint,
            emissive: prop.emissive,
            emissiveIntensity: prop.emissiveIntensity,
          });
        }
      );
    }

    for (const npc of sceneDef.npcs) {
      const info = this.characterCatalog.get(npc.characterId);
      const customUrl = npc.gltfUrl || info?.gltfUrl;
      const isBakedInGlb =
        hasRealGlb &&
        !npc.gltfUrl &&
        (Boolean(npc.embeddedInScene) || Boolean(npc.targetNodePaths?.length));
      const rev = isLocalModAssetPath(customUrl) ? getRuntimeAssetContextVersion() : 0;
      const matRev = getMaterialProfileRevision();
      const nextSig = `npc|${npc.characterId}|${npc.entityKind ?? 'npc'}|${customUrl ?? ''}|rev=${rev}|mat=${matRev}|${
        isBakedInGlb ? 1 : 0
      }|${npc.interactRadius}|${info?.modelStyle ?? 'hero'}`;
      rebuildIfChanged(
        `npc:${npc.id}`,
        'npc',
        npc.id,
        () => this.createNpcObjectForDef(npc, hasRealGlb, loadSeq, syncSeq),
        nextSig,
        (obj) => {
          obj.position.set(npc.position.x, npc.position.y, npc.position.z);
          obj.rotation.y = npc.rotY;
          const s = npc.scale ?? { x: 1, y: 1, z: 1 };
          obj.scale.set(s.x, s.y, s.z);
          this.npcHandlesById.get(npc.id)?.setIdleAnimation?.(npc.idleAnimation);
        }
      );
    }

    for (const chest of sceneDef.chests) {
      const isBakedInGlb =
        hasRealGlb &&
        !chest.gltfUrl &&
        (Boolean(chest.embeddedInScene) || Boolean(chest.targetNodePaths?.length));
      const rev = isLocalModAssetPath(chest.gltfUrl) ? getRuntimeAssetContextVersion() : 0;
      const matRev = getMaterialProfileRevision();
      const nextSig = `chest|${isBakedInGlb ? 1 : 0}|${chest.gltfUrl ?? ''}|rev=${rev}|mat=${matRev}`;
      rebuildIfChanged(
        `chest:${chest.id}`,
        'chest',
        chest.id,
        () => this.createChestObjectForDef(chest, hasRealGlb, loadSeq, syncSeq),
        nextSig,
        (obj) => {
          obj.position.set(chest.position.x, chest.position.y, chest.position.z);
          obj.rotation.y = chest.rotY;
          const s = chest.scale ?? { x: 1, y: 1, z: 1 };
          obj.scale.set(s.x, s.y, s.z);
        }
      );
    }

    this.portalsList = [];
    for (const portal of sceneDef.portals) {
      const nextSig = `portal|${portal.radius}`;
      rebuildIfChanged(
        `portal:${portal.id}`,
        'portal',
        portal.id,
        () => {
          const mesh = this.createInteractProxyRing(0x22d3ee, Math.min(1.3, portal.radius * 0.45));
          mesh.position.set(portal.position.x, portal.position.y, portal.position.z);
          return { obj: mesh, sig: nextSig };
        },
        nextSig,
        (obj) => {
          obj.position.set(portal.position.x, portal.position.y, portal.position.z);
        }
      );
    }

    for (const trig of sceneDef.triggers) {
      const nextSig = `trigger|${trig.radius}`;
      rebuildIfChanged(
        `trigger:${trig.id}`,
        'trigger',
        trig.id,
        () => {
          const mesh = createTriggerMarkerMesh(trig.radius);
          mesh.position.set(trig.position.x, trig.position.y, trig.position.z);
          mesh.visible = this.mode === 'editor';
          return { obj: mesh, sig: nextSig };
        },
        nextSig,
        (obj) => {
          obj.position.set(trig.position.x, trig.position.y, trig.position.z);
          obj.visible = this.mode === 'editor';
        }
      );
    }

    for (const light of sceneDef.lights ?? []) {
      const nextSig = `light|${light.type}|${light.color}|${light.distance}|${light.angleDeg}|${light.enabled !== false ? 1 : 0}`;
      rebuildIfChanged(
        `light:${light.id}`,
        'light',
        light.id,
        () => ({ obj: this.createLightMarkerMesh(light), sig: nextSig }),
        nextSig,
        (obj) => {
          obj.position.set(light.position.x, light.position.y, light.position.z);
          obj.rotation.set(
            light.rotation?.x ?? -Math.PI / 3,
            light.rotation?.y ?? 0,
            light.rotation?.z ?? 0
          );
          obj.visible = this.mode === 'editor';
        }
      );
    }

    // Sync scene custom lights (in-place update when structure unchanged, full rebuild otherwise)
    const prevLights = previous?.lights ?? [];
    const nextLights = this.resolveEffectiveSceneLights(sceneDef, this.composedScene ?? undefined);
    const lightsShapeSame =
      prevLights.length === nextLights.length &&
      prevLights.every((pl, i) => pl.id === nextLights[i].id && pl.type === nextLights[i].type);
    if (lightsShapeSame && nextLights.length > 0 && previous?.lights?.length) {
      let allInPlace = true;
      for (const l of nextLights) {
        if (!this.env.updateCustomLightInPlace(l)) {
          allInPlace = false;
          break;
        }
      }
      if (!allInPlace) this.env.setCustomLights(nextLights);
    } else {
      this.env.setCustomLights(nextLights);
    }

    rebuildIfChanged(
      'spawn:spawnPoint',
      'spawn',
      'spawnPoint',
      () => {
        const spawnMarker = createSpawnPointMarkerMesh();
        spawnMarker.position.set(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z);
        spawnMarker.rotation.y = sceneDef.spawnPoint.rotY;
        spawnMarker.visible = this.mode === 'editor';
        return { obj: spawnMarker, sig: 'spawn' };
      },
      'spawn',
      (obj) => {
        obj.position.set(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z);
        obj.rotation.y = sceneDef.spawnPoint.rotY;
        obj.visible = this.mode === 'editor';
      }
    );

    this.syncActiveWaypointEntities(sceneDef);
    this.pickableEntities = Array.from(this.entityObjects.values()).map((e) => e.obj);
    this.interactProxyRings = [];
    for (const ent of this.entityObjects.values()) {
      ent.obj.traverse((c) => {
        if (c.userData?.isInteractProxy && (c as THREE.Mesh).geometry?.type === 'RingGeometry') {
          this.interactProxyRings.push(c as THREE.Mesh);
        }
      });
    }

    this.applyBakedEntityTransforms(sceneDef);
    this.applySceneNodeOverrides(sceneDef);
    if (!this.editorWaterPainting) {
      this.applyEditorTerrainEdits(sceneDef.terrainEdits);
      this.composedScene?.paintedWaterSystem?.sync(sceneDef.water);
    }
    if (!this.editorFoliagePainting) {
      this.composedScene?.foliageSystem?.sync(sceneDef.foliage);
    }
    this.applyVisibilityFlags();
    if (!this.editorTerrainPainting && !this.editorWaterPainting) {
      this.rebuildDynamicNavCollisions(sceneDef);
    }
    if (this.mode === 'editor') {
      this.editor.setSelectionTargets(
        this.editorSelectedTargets,
        this.entityObjects,
        true,
        (np) => this.resolveSceneNodeObject(np)
      );
      this.editor.updateSelectionBox();
    }
  }

  public setEditorAllowSceneNodes(enabled: boolean): void {
    this.allowSceneNodePicking = enabled;
  }

  public getSelectedEntityBounds(): {
    width: number;
    height: number;
    depth: number;
    maxDim: number;
  } | null {
    const obj = this.editor.getSelectedObject();
    if (!obj) return null;
    obj.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return null;
    const size = new THREE.Vector3();
    box.getSize(size);
    return {
      width: Number(size.x.toFixed(2)),
      height: Number(size.y.toFixed(2)),
      depth: Number(size.z.toFixed(2)),
      maxDim: Number(Math.max(size.x, size.y, size.z).toFixed(2)),
    };
  }

  public getSceneNodeTransform(nodePath: string): {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
    visible: boolean;
  } | null {
    const node = this.resolveSceneNodeObject(nodePath);
    if (!node) return null;
    return {
      position: {
        x: Number(node.position.x.toFixed(2)),
        y: Number(node.position.y.toFixed(2)),
        z: Number(node.position.z.toFixed(2)),
      },
      rotation: {
        x: Number(node.rotation.x.toFixed(3)),
        y: Number(node.rotation.y.toFixed(3)),
        z: Number(node.rotation.z.toFixed(3)),
      },
      scale: {
        x: Number(node.scale.x.toFixed(2)),
        y: Number(node.scale.y.toFixed(2)),
        z: Number(node.scale.z.toFixed(2)),
      },
      visible: node.visible,
    };
  }

  public getSceneNodeWorldPosition(nodePath: string): { x: number; y: number; z: number } | null {
    const node = this.resolveSceneNodeObject(nodePath);
    if (!node) return null;
    node.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(node);
    if (!box.isEmpty()) {
      const c = new THREE.Vector3();
      box.getCenter(c);
      return {
        x: Number(c.x.toFixed(2)),
        y: Number(box.min.y.toFixed(2)),
        z: Number(c.z.toFixed(2)),
      };
    }
    const wp = new THREE.Vector3();
    node.getWorldPosition(wp);
    return {
      x: Number(wp.x.toFixed(2)),
      y: Number(wp.y.toFixed(2)),
      z: Number(wp.z.toFixed(2)),
    };
  }

  public getNpcAvailableAnimations(npcId: string): string[] {
    return this.npcHandlesById.get(npcId)?.listAnimations?.() ?? [];
  }

  public getCurrentSceneAssetTemplates(): ScenePrefabTemplate[] {
    if (!this.composedScene?.glbRoot || !this.currentSceneDef?.sceneGltfUrl) return [];
    const glbRoot = this.composedScene.glbRoot;
    const baseUrl = this.currentSceneDef.sceneGltfUrl;
    const sceneLabel = this.currentSceneDef.name;
    const map = new Map<string, ScenePrefabTemplate>();

    const walk = (node: THREE.Object3D, parentFolder: string) => {
      const name = node.name || '';
      const lower = name.toLowerCase();
      if (
        !node.visible ||
        isTerrainMeshNode(node) ||
        lower === 'npc' ||
        lower === 'fx' ||
        lower === 'gaswalls' ||
        node.userData?.isJyx2Outline ||
        node.userData?.isJyx2GhostDepth ||
        node.userData?.isJyx2Lightbeam ||
        node.userData?.isShadowsOnly ||
        (node as THREE.Bone).isBone ||
        node.userData?._jyx3StaticBatch ||
        node.userData?.jyx3EntityRef
      ) {
        return;
      }
      const hasOwnMesh = Boolean((node as THREE.Mesh).isMesh);
      if (!hasOwnMesh && isStructuralFolderName(name)) {
        for (const ch of node.children) walk(ch, name);
        return;
      }
      const nodePath = node.userData?._jyx3NodePath as string | undefined;
      if (!nodePath) {
        for (const ch of node.children) walk(ch, name);
        return;
      }
      let hasDescendantMesh = hasOwnMesh;
      if (!hasDescendantMesh) {
        node.traverse((c) => {
          if ((c as THREE.Mesh).isMesh && !c.userData?.isJyx2Outline && !c.userData?.isJyx2GhostDepth && !c.userData?.isShadowsOnly) {
            hasDescendantMesh = true;
          }
        });
      }
      if (!hasDescendantMesh) return;

      const base = extractAssetBaseName(name) || name;
      if (
        /^(cube|plane|sphere|cylinder|box\d*|对象\d*)$/i.test(base) &&
        !parentFolder.toLowerCase().startsWith('wall') &&
        !parentFolder.toLowerCase().startsWith('ground')
      ) {
        return;
      }

      const key = `${parentFolder}::${base}`;
      const existing = map.get(key);
      if (existing) {
        existing.count++;
        return;
      }
      map.set(key, {
        id: `scene_${this.currentSceneDef?.id ?? 'cur'}_${map.size}`,
        name: formatJyx2AssetLabel(name, parentFolder),
        rawName: base,
        category: classifyJyx2AssetName(base, parentFolder),
        gltfUrl: `${baseUrl}#node=${encodeURIComponent(nodePath)}`,
        sourceScene: sceneLabel,
        count: 1,
      });
    };

    for (const rootChild of glbRoot.children) {
      walk(rootChild, '');
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }

  public listCurrentSceneObjects(): SceneObjectSummary[] {
    if (!this.composedScene?.glbRoot) return [];
    const glbRoot = this.composedScene.glbRoot;
    const out: SceneObjectSummary[] = [];
    const walk = (node: THREE.Object3D, parentFolder: string) => {
      const name = node.name || '';
      const lower = name.toLowerCase();
      if (
        isTerrainMeshNode(node) ||
        lower === 'npc' ||
        lower === 'fx' ||
        lower === 'gaswalls' ||
        node.userData?.isJyx2Outline ||
        node.userData?.isJyx2GhostDepth ||
        node.userData?.isJyx2Lightbeam ||
        node.userData?.isShadowsOnly ||
        (node as THREE.Bone).isBone ||
        node.userData?._jyx3StaticBatch ||
        node.userData?.jyx3EntityRef
      ) {
        return;
      }
      const hasOwnMesh = Boolean((node as THREE.Mesh).isMesh);
      if (!hasOwnMesh && isStructuralFolderName(name)) {
        for (const ch of node.children) walk(ch, name);
        return;
      }
      const nodePath = node.userData?._jyx3NodePath as string | undefined;
      if (!nodePath) {
        for (const ch of node.children) walk(ch, name);
        return;
      }
      let hasMesh = hasOwnMesh;
      if (!hasMesh) {
        node.traverse((c) => {
          if ((c as THREE.Mesh).isMesh && !c.userData?.isJyx2Outline && !c.userData?.isJyx2GhostDepth && !c.userData?.isShadowsOnly) {
            hasMesh = true;
          }
        });
      }
      if (!hasMesh) return;
      out.push({
        nodePath,
        name: formatJyx2AssetLabel(name, parentFolder),
        category: classifyJyx2AssetName(name, parentFolder),
        visible: node.visible,
      });
    };
    for (const rootChild of glbRoot.children) {
      walk(rootChild, '');
    }
    return out;
  }

  public getSceneHierarchyTree(): SceneGlbHierarchyNode[] {
    if (!this.composedScene?.glbRoot) return [];
    const glbRoot = this.composedScene.glbRoot;
    const overrides = this.currentSceneDef?.sceneNodeOverrides ?? {};

    const classifyNodeKind = (node: THREE.Object3D): SceneGlbNodeKind => {
      const lower = (node.name || '').toLowerCase();
      if (node.userData?.isNativeWater || /water|river|lake|pond/.test(lower)) return 'water';
      if (isTerrainMeshNode(node)) return 'terrain';
      if ((node as THREE.Light).isLight || /light/.test(lower)) return 'light';
      if ((node as THREE.Mesh).isMesh) return 'mesh';
      return 'group';
    };

    const buildNode = (node: THREE.Object3D, parentFolder: string, depth: number): SceneGlbHierarchyNode | null => {
      if (
        (node as THREE.Bone).isBone ||
        node.userData?._jyx3StaticBatch ||
        node.userData?.isJyx2Outline ||
        node.userData?.isJyx2GhostDepth ||
        node.userData?.isJyx2Lightbeam ||
        node.userData?.isShadowsOnly
      ) {
        return null;
      }
      const rawName = node.name || node.type || 'Node';
      const nodePath = (node.userData?._jyx3NodePath as string | undefined) ?? '';
      const hasOwnMesh = Boolean((node as THREE.Mesh).isMesh);
      const children: SceneGlbHierarchyNode[] = [];
      let meshCount = hasOwnMesh ? 1 : 0;

      if (depth < 14) {
        for (const ch of node.children) {
          const built = buildNode(ch, rawName, depth + 1);
          if (built) {
            children.push(built);
            meshCount += built.meshCount;
          }
        }
      }

      // Prune empty non-mesh helper nodes with no path and no children
      if (!nodePath && children.length === 0 && !hasOwnMesh) return null;
      if (!hasOwnMesh && children.length === 0 && isStructuralFolderName(rawName)) return null;

      const isFolder = !hasOwnMesh && (children.length > 0 || isStructuralFolderName(rawName));
      const displayName = isFolder
        ? rawName
        : formatJyx2AssetLabel(rawName, parentFolder);
      const entRef = node.userData?.jyx3EntityRef as
        | { kind: 'npc' | 'chest' | 'portal'; id: string }
        | undefined;

      return {
        nodePath: nodePath || rawName,
        name: rawName,
        displayName,
        nodeKind: classifyNodeKind(node),
        visible: node.visible,
        overridden: Boolean(nodePath && overrides[nodePath]),
        meshCount,
        entityRef: entRef,
        children,
      };
    };

    const roots: SceneGlbHierarchyNode[] = [];
    for (const ch of glbRoot.children) {
      const built = buildNode(ch, '', 0);
      if (built) roots.push(built);
    }
    return roots;
  }

  public hasSceneWater(): boolean {
    if (!this.composedScene) return false;
    let found = false;
    this.composedScene.root.traverse((obj) => {
      if (!found && obj.userData?.isNativeWater) found = true;
    });
    return found;
  }

  public setGizmoMode(mode: EditorGizmoMode): void {
    this.editor.setGizmoMode(mode);
    const dom = this.core.renderer.domElement;
    if (this.mode === 'editor') {
      dom.style.cursor = mode === 'hand' ? 'grab' : '';
    }
  }

  public setGizmoSpace(space: EditorGizmoSpace): void {
    this.editor.setGizmoSpace(space);
  }

  public setGridSnap(
    enabled: boolean,
    translateStep = 0.5,
    rotateDegStep = 15,
    scaleStep = 0.1
  ): void {
    this.editor.setGridSnap(enabled, translateStep, rotateDegStep, scaleStep);
  }

  public setEditorGridVisible(visible: boolean): void {
    this.editor.setAlignmentGridVisible(visible, this.mode === 'editor');
  }

  public setEditorWireframeMode(mode: EditorShadingMode): void {
    this.editorShadingMode = mode;
    const applyRoot = (root: THREE.Object3D | null | undefined) => {
      if (!root) return;
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        if (
          mesh.userData?.isJyx2Outline ||
          mesh.userData?.isJyx2GhostDepth ||
          mesh.userData?.isJyx2Lightbeam
        ) {
          return;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const matWithWire = m as THREE.Material & { wireframe?: boolean };
          if (typeof matWithWire.wireframe !== 'boolean') continue;
          if (!this.origWireframeMap.has(m)) {
            this.origWireframeMap.set(m, matWithWire.wireframe);
          }
          matWithWire.wireframe =
            mode === 'wireframe' ? true : (this.origWireframeMap.get(m) ?? false);
        }
      });
    };
    applyRoot(this.composedScene?.root);
    applyRoot(this.worldGroup);
  }

  public setEditorCameraView(preset: EditorCameraViewPreset): void {
    this.cameraRig.setEditorCameraView(preset);
    this.emitEditorCameraState(true);
  }

  public setEditorCameraFov(fov: number): void {
    this.cameraRig.setEditorFov(fov);
    this.emitEditorCameraState(true);
  }

  public setEditorFlySpeed(speed: number): void {
    this.cameraRig.setEditorFlySpeed(speed);
    this.emitEditorCameraState(true);
  }

  public getEditorCameraState(): EditorCameraState {
    return this.cameraRig.getEditorCameraState();
  }

  private emitEditorCameraState(force = false): void {
    if (this.mode !== 'editor' || !this.callbacks.onEditorCameraChange) return;
    const st = this.cameraRig.getEditorCameraState();
    const sig = `${st.yaw.toFixed(3)}|${st.pitch.toFixed(3)}|${st.fov.toFixed(1)}|${st.flySpeed.toFixed(1)}|${st.viewLabel}`;
    if (!force && sig === this.lastEditorCamSig) return;
    this.lastEditorCamSig = sig;
    this.callbacks.onEditorCameraChange(st);
  }

  public raycastEditorClientPoint(
    clientX: number,
    clientY: number
  ): { x: number; y: number; z: number } | null {
    const dom = this.core.renderer.domElement;
    const rect = dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.core.camera);
    return this.editor.raycastPlacementPoint(
      this.raycaster,
      this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
      this.groundPlane
    );
  }

  public updateEditorDropHover(
    clientX: number,
    clientY: number
  ): { x: number; y: number; z: number } | null {
    const dom = this.core.renderer.domElement;
    const rect = dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.core.camera);
    const pt = this.editor.raycastPlacementPoint(
      this.raycaster,
      this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
      this.groundPlane
    );
    if (pt) {
      this.editor.setPlaceActive(true);
      this.editor.updatePlacementHover(
        this.raycaster,
        this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
        this.groundPlane
      );
    }
    return pt;
  }

  public clearEditorDropHover(restorePlaceActive = false): void {
    this.editor.setPlaceActive(restorePlaceActive);
  }

  public focusSelection(): void {
    this.editor.focusSelection(this.entityObjects, (np) => this.resolveSceneNodeObject(np));
  }

  public setEditorSelection(target: SelectedEditorTarget | null): void {
    this.setEditorSelectionTargets(target ? [target] : []);
  }

  public setEditorSelectionTargets(targets: SelectedEditorTarget[]): void {
    this.editorSelectedTargets = targets;
    this.editorSelectedTarget = targets.length > 0 ? targets[targets.length - 1] : null;
    this.editor.setSelectionTargets(
      targets,
      this.entityObjects,
      this.mode === 'editor',
      (np) => this.resolveSceneNodeObject(np)
    );
  }

  public setEditorWalkablePaintMode(mode: EditorWalkablePaintMode, radius: number): void {
    this.editor.setWalkablePaintMode(mode, radius, this.mode === 'editor');
    if (mode !== 'off' && this.currentSceneDef && this.editor.isWalkableVisualsDirty()) {
      this.rebuildDynamicNavCollisions(this.currentSceneDef);
    }
  }

  public setEditorTerrainBrush(
    mode: EditorTerrainBrushMode,
    radius: number,
    strength?: number,
    layer?: string,
    profile?: TerrainBrushProfileOptions
  ): void {
    this.editor.setTerrainBrushMode(mode, radius, this.mode === 'editor', strength, layer, profile);
  }

  public setEditorFoliageBrush(
    mode: EditorFoliageBrushMode,
    radius: number,
    opts?: {
      density?: number;
      scaleMin?: number;
      scaleMax?: number;
      speciesIds?: string[];
      customGltfUrls?: Record<string, string>;
      speciesRules?: Record<string, FoliageSpeciesRule>;
      antiClump?: boolean;
    }
  ): void {
    this.editor.setFoliageBrushMode(mode, radius, this.mode === 'editor', opts);
  }

  public setEditorWaterBrush(
    mode: EditorWaterBrushMode,
    radius: number,
    opts?: {
      elevationMode?: WaterElevationMode;
      fixedY?: number;
      autoCarve?: boolean;
      carveDepth?: number;
      paintBankSand?: boolean;
      restoreTerrainOnErase?: boolean;
    }
  ): void {
    this.editor.setWaterBrushMode(mode, radius, this.mode === 'editor', opts);
  }

  public applyEditorTerrainEdits(edits?: TerrainEditConfig | null): void {
    if (this.currentSceneDef) {
      this.currentSceneDef.terrainEdits = edits ? cloneTerrainEdits(edits) : undefined;
    }
    this.player.setTerrainEdits(edits);
    const mesh = this.composedScene?.terrainMesh;
    if (!mesh) return;
    applyTerrainEditsToMesh(mesh, edits);
  }

  public getEditorTerrainInfo(): { hasTerrain: boolean; bounds: TerrainBounds | null } {
    const mesh = this.composedScene?.terrainMesh;
    if (!mesh) return { hasTerrain: false, bounds: null };
    return {
      hasTerrain: true,
      bounds: getTerrainWorldBounds(mesh),
    };
  }

  public setEditorWalkableVisualOptions(showWalkable: boolean, showColliders: boolean): void {
    this.editor.setWalkableVisualOptions(showWalkable, showColliders, this.mode === 'editor');
    if ((showWalkable || showColliders) && this.currentSceneDef && this.editor.isWalkableVisualsDirty()) {
      this.rebuildDynamicNavCollisions(this.currentSceneDef);
    }
  }

  public refreshEditorWalkableAndColliders(): {
    obstacles: number;
    openings: number;
    manualCells: number;
  } {
    this.rebuildDynamicNavCollisions(this.currentSceneDef);
    const nav = this.player.getNavMesh();
    const manualCells = Object.keys(this.currentSceneDef?.walkableArea?.cells ?? {}).length;
    return {
      obstacles: nav?.getActiveObstacles().length ?? 0,
      openings: nav?.getVacatedOpenings().length ?? 0,
      manualCells,
    };
  }

  public probeWalkableAt(x: number, z: number, refY?: number): { inside: boolean; y: number } {
    const nav = this.player.getNavMesh();
    if (!nav) return { inside: true, y: refY ?? 0 };
    const hit = nav.sampleAt(x, z, refY);
    return { inside: hit.inside, y: hit.y };
  }

  public getSceneNodeCurrentTransforms(
    paths: string[],
    worldDelta?: { x: number; y: number; z: number }
  ): Record<
    string,
    {
      position: { x: number; y: number; z: number };
      nextPosition?: { x: number; y: number; z: number };
      rotation: { x: number; y: number; z: number };
      scale: { x: number; y: number; z: number };
    }
  > {
    const out: Record<
      string,
      {
        position: { x: number; y: number; z: number };
        nextPosition?: { x: number; y: number; z: number };
        rotation: { x: number; y: number; z: number };
        scale: { x: number; y: number; z: number };
      }
    > = {};
    for (const p of paths) {
      const node = this.resolveSceneNodeObject(p);
      const tr = this.getSceneNodeTransform(p);
      if (!tr || !node) continue;
      let nextPosition: { x: number; y: number; z: number } | undefined;
      if (worldDelta) {
        node.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3();
        node.getWorldPosition(wp);
        wp.x += worldDelta.x;
        wp.y += worldDelta.y;
        wp.z += worldDelta.z;
        if (node.parent) {
          node.parent.updateWorldMatrix(true, false);
          node.parent.worldToLocal(wp);
        }
        nextPosition = {
          x: Number(wp.x.toFixed(2)),
          y: Number(wp.y.toFixed(2)),
          z: Number(wp.z.toFixed(2)),
        };
      }
      out[p] = {
        position: tr.position,
        nextPosition,
        rotation: tr.rotation,
        scale: tr.scale,
      };
    }
    return out;
  }

  public setEditorPaintActive(active: boolean): void {
    this.editor.setPaintActive(active, this.mode === 'editor');
  }

  public setEditorBattleGridVisible(visible: boolean): void {
    this.editor.setBattleGridVisible(visible, this.mode === 'editor');
  }

  public focusEditorOnBattleGrid(): void {
    this.editor.focusBattleGrid();
  }

  public setEditorPlaceActive(active: boolean): void {
    this.editor.setPlaceActive(active);
  }

  public setEditorPlacePreviewColor(colorHex: number): void {
    this.editor.setPlacePreviewColor(colorHex);
  }

  public setEditorPlacementGhost(spec: EditorPlacementGhostSpec | null): void {
    this.editor.setPlacementGhost(spec);
  }

  public setEditorPlacementRotationY(rotY: number): void {
    this.editor.setPlacementRotationY(rotY);
  }

  public rotateEditorPlacement(deltaRad: number): number {
    return this.editor.rotatePlacementBy(deltaRad);
  }

  public getEditorPlacementRotationY(): number {
    return this.editor.getPlacementRotationY();
  }

  public sampleGroundHeight(x: number, z: number): number {
    const floor = this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null;
    if (floor) {
      const downRay = new THREE.Raycaster(
        new THREE.Vector3(x, (this.currentSceneDef?.spawnPoint.y ?? 0) + 60, z),
        new THREE.Vector3(0, -1, 0)
      );
      const hits = downRay.intersectObject(floor, true);
      if (hits.length > 0) {
        return Number(hits[0].point.y.toFixed(2));
      }
    }
    return Number((this.currentSceneDef?.spawnPoint.y ?? 0).toFixed(2));
  }

  public isEditorNavigating(): boolean {
    return (
      this.editorRmbDown ||
      this.editorMmbDown ||
      this.editorAltLmbDown ||
      this.editorAltRmbDown ||
      this.editorHandPanDown
    );
  }

  public getEditorTargetPoint(): { x: number; y: number; z: number } {
    const t = this.cameraRig.getEditorTarget();
    const x = Number(t.x.toFixed(2));
    const z = Number(t.z.toFixed(2));
    const y = this.sampleGroundHeight(x, z);
    return { x, y, z };
  }

  public rebuildEditorGrid(gridOverride?: BattleGridConfig | null): void {
    this.editor.rebuildBattleGrid(this.currentSceneDef, gridOverride);
  }

  public setSceneNodeVisibility(path: string, visible: boolean): void {
    const clean = path.replace(/^Level\//, '');
    const node =
      this.composedScene?.nodeByPath.get(path) ??
      this.composedScene?.nodeByPath.get(`Level/${clean}`);
    if (node) node.visible = visible;
  }

  // ===== INPUT & FRAME LOOP =====
  private bindInputEvents(): void {
    const dom = this.core.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('dblclick', this.onDoubleClick);
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener(viewportTurn, this.onWindowBlur);
  }

  private releasePointerState(): void {
    this.touchPoints.clear();
    this.touchDrag = false;
    const dom = this.core.renderer.domElement;
    if (this.activeRmbPointerId !== null) {
      try {
        dom.releasePointerCapture?.(this.activeRmbPointerId);
      } catch {
        // Ignore if capture was already released
      }
      this.activeRmbPointerId = null;
    }
    if (this.activeEditorNavPointerId !== null) {
      try {
        dom.releasePointerCapture?.(this.activeEditorNavPointerId);
      } catch {
        // Ignore
      }
      this.activeEditorNavPointerId = null;
    }
    this.isLmbDown = false;
    this.isRmbDown = false;
    this.editorRmbDown = false;
    this.editorRmbDrag = 0;
    this.editorMmbDown = false;
    this.editorAltLmbDown = false;
    this.editorAltRmbDown = false;
    this.editorHandPanDown = false;
    this.editorFlyUsed = false;
    this.editorWalkablePainting = false;
    this.pendingWalkableArea = null;
    this.pendingWalkableDirty = false;
    this.editorTerrainPainting = false;
    this.pendingTerrainEdits = null;
    this.pendingTerrainDirty = false;
    this.pendingTerrainHeightsDirty = false;
    this.pendingTerrainFlattenTarget = undefined;
    this.editorFoliagePainting = false;
    this.pendingFoliageConfig = null;
    this.pendingFoliageDirty = false;
    this.editorWaterPainting = false;
    this.pendingWaterConfig = null;
    this.pendingWaterTerrainEdits = null;
    this.pendingWaterDirty = false;
    this.pendingWaterTerrainDirty = false;
    this.pendingWaterTerrainHeightsDirty = false;
    this.pendingWaterLevelY = undefined;
    if (this.editorMarqueeActive) {
      this.callbacks.onEditorMarqueeChange?.(null);
    }
    this.editorMarqueeActive = false;
    this.editorMarqueeStart = null;
    dom.style.cursor = '';
  }

  private onPointerCancel = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && this.mode !== 'editor' && !this.touchPoints.has(e.pointerId)) return;
    this.releasePointerState();
  };

  private onWindowBlur = () => {
    this.releasePointerState();
    this.rotateKeys.clear();
    this.editorFlyKeys.clear();
    this.player.clearInputs();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const k = e.key.toLowerCase();
    if (this.mode !== 'editor' && (this.inputBlocked || e.defaultPrevented)) return;
    if (this.mode !== 'editor' && (k === '+' || k === '=' || k === '-')) {
      this.cameraRig.zoom(this.mode === 'battle' ? 'battle' : 'explore', k === '-' ? 1 : -1);
      return;
    }
    this.player.onKeyChange(k, true);
    this.editorFlyKeys.add(k);
    if (this.inputBlocked) return;
    if (k === 'q' || k === 'e') {
      this.rotateKeys.add(k);
    }
    if (this.mode === 'editor') {
      if (k === 'f') this.focusSelection();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.player.onKeyChange(k, false);
    this.rotateKeys.delete(k);
    this.editorFlyKeys.delete(k);
  };

  private onWheel = (e: WheelEvent) => {
    if (this.inputBlocked) return;
    if (this.mode === 'editor') {
      e.preventDefault();
      if (this.editorRmbDown) {
        this.cameraRig.editorAdjustFlySpeed(e.deltaY);
      } else {
        this.cameraRig.editorZoom(e.deltaY);
      }
      return;
    }
    if (this.mode === 'explore' || this.mode === 'battle') {
      this.cameraRig.zoom(this.mode, e.deltaY);
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.mode === 'explore' || this.mode === 'battle' || this.mode === 'editor') {
      e.preventDefault();
    }
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (
      this.mode !== 'editor' ||
      this.inputBlocked ||
      e.target !== this.core.renderer.domElement ||
      this.editor.isPlaceActive() ||
      this.editor.isTerrainBrushActive() ||
      this.editor.isFoliageBrushActive() ||
      this.editor.isWaterBrushActive() ||
      this.editor.isWalkablePaintActive() ||
      this.editor.isPaintActive() ||
      this.editor.isHandToolActive()
    ) {
      return;
    }
    if (this.editorSelectedTargets.length > 0) {
      this.focusSelection();
    }
  };

  private readonly touchPoints = new Map<number, { x: number; y: number; startX: number; startY: number }>();
  private touchDrag = false;
  private pinchPixels = 0;

  private stampWalkableLocally(pt: { x: number; y: number; z: number }): void {
    const sceneDef = this.currentSceneDef;
    const mode = this.editor.getWalkablePaintMode();
    if (!sceneDef || mode === 'off') return;
    if (!this.pendingWalkableArea) {
      const base = sceneDef.walkableArea;
      this.pendingWalkableArea = {
        cellSize: base?.cellSize ?? 1.0,
        cells: { ...(base?.cells ?? {}) },
        defaultY: base?.defaultY,
        autoUpdateFromObstacles: base?.autoUpdateFromObstacles ?? true,
      };
    }
    const area = this.pendingWalkableArea;
    const cs = area.cellSize || 1.0;
    if (area.defaultY === undefined) area.defaultY = Number(pt.y.toFixed(2));
    const radius = Math.max(0.4, this.editor.getWalkableBrushRadius());
    const gx0 = Math.floor((pt.x - radius) / cs);
    const gx1 = Math.floor((pt.x + radius) / cs);
    const gz0 = Math.floor((pt.z - radius) / cs);
    const gz1 = Math.floor((pt.z + radius) / cs);
    let changed = false;
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const cx = (gx + 0.5) * cs;
        const cz = (gz + 0.5) * cs;
        if (Math.hypot(cx - pt.x, cz - pt.z) > radius + cs * 0.25) continue;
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
    if (changed) {
      this.pendingWalkableDirty = true;
      const nav = this.ensureNavPathfinder(sceneDef);
      nav.setWalkableOverrides(area);
      this.editor.updateManualWalkableVisual(nav, sceneDef, area, pt.y);
    }
  }

  private stampTerrainLocally(
    pt: { x: number; y: number; z: number },
    phase: 'start' | 'move'
  ): void {
    const sceneDef = this.currentSceneDef;
    const mesh = this.composedScene?.terrainMesh;
    const mode = this.editor.getTerrainBrushMode();
    if (!sceneDef || !mesh || mode === 'off') return;
    if (!this.pendingTerrainEdits) {
      const bounds = sceneDef.terrainEdits?.bounds ?? getTerrainWorldBounds(mesh);
      const src = sceneDef.terrainEdits;
      this.pendingTerrainEdits = src
        ? cloneTerrainEdits(src, bounds, 64)
        : createDefaultTerrainEdits(bounds, 64);
    }
    const profile = this.editor.getTerrainBrushProfile();
    if (profile.stampMode && phase === 'move') return;
    if (mode === 'flatten' && phase === 'start') {
      this.pendingTerrainFlattenTarget = sampleTerrainHeightDelta(
        this.pendingTerrainEdits,
        pt.x,
        pt.z
      );
    }
    const res = applyTerrainBrushStroke(this.pendingTerrainEdits, {
      mode,
      worldX: pt.x,
      worldZ: pt.z,
      radius: this.editor.getTerrainBrushRadius(),
      strength: this.editor.getTerrainBrushStrength(),
      layer: this.editor.getTerrainBrushLayer(),
      flattenTargetDelta: this.pendingTerrainFlattenTarget,
      ...profile,
    });
    if (res.changed) {
      this.pendingTerrainDirty = true;
      if (res.heightChanged) this.pendingTerrainHeightsDirty = true;
      applyTerrainEditsToMesh(mesh, this.pendingTerrainEdits, {
        dirtyRect: res.heightChanged ? res.dirtyRect : undefined,
        heightsDirty: res.heightChanged,
        skipRockFloor: true,
      });
    }
  }

  private stampFoliageLocally(pt: { x: number; y: number; z: number }): void {
    const sceneDef = this.currentSceneDef;
    const mode = this.editor.getFoliageBrushMode();
    if (!sceneDef || mode === 'off') return;
    if (!this.pendingFoliageConfig) {
      this.pendingFoliageConfig = cloneFoliageConfig(sceneDef.foliage);
    }
    const mesh = this.composedScene?.terrainMesh ?? null;
    const grid = mesh ? terrainGrid(mesh) : null;
    const nav = this.player.getNavMesh();
    const scaleRange = this.editor.getFoliageScaleRange();
    const res = applyFoliageBrushStroke(this.pendingFoliageConfig, {
      mode,
      worldX: pt.x,
      worldZ: pt.z,
      radius: this.editor.getFoliageBrushRadius(),
      density: this.editor.getFoliageBrushDensity(),
      scaleMin: scaleRange.min,
      scaleMax: scaleRange.max,
      speciesIds: this.editor.getFoliageSpeciesIds(),
      customGltfUrls: this.editor.getFoliageCustomGltfUrls(),
      speciesRules: this.editor.getFoliageSpeciesRules(),
      antiClump: this.editor.getFoliageAntiClump(),
      sampleY: (wx, wz) => {
        if (grid) {
          const gy = grid.sample(wx, wz);
          if (gy !== null) return gy;
        }
        if (nav && !nav.isEmpty) {
          const hit = nav.sampleAt(wx, wz, pt.y);
          if (hit.inside) return hit.y;
        }
        return pt.y;
      },
    });
    if (res.changed) {
      this.pendingFoliageDirty = true;
      this.composedScene?.foliageSystem?.sync(this.pendingFoliageConfig);
    }
  }

  private stampWaterLocally(
    pt: { x: number; y: number; z: number },
    phase: 'start' | 'move'
  ): void {
    const sceneDef = this.currentSceneDef;
    const mode = this.editor.getWaterBrushMode();
    if (!sceneDef || mode === 'off') return;

    const mesh = this.composedScene?.terrainMesh ?? null;
    const defaultBounds: TerrainBounds = mesh
      ? getTerrainWorldBounds(mesh)
      : {
          minX: -sceneDef.groundSize * 0.5,
          maxX: sceneDef.groundSize * 0.5,
          minZ: -sceneDef.groundSize * 0.5,
          maxZ: sceneDef.groundSize * 0.5,
        };

    if (!this.pendingWaterConfig) {
      const existing = cloneWaterConfig(sceneDef.water);
      this.pendingWaterConfig =
        existing ?? createDefaultWaterConfig(sceneDef.terrainEdits?.bounds ?? defaultBounds, 64);
      if (!this.pendingWaterConfig.bounds) {
        this.pendingWaterConfig.bounds = { ...(sceneDef.terrainEdits?.bounds ?? defaultBounds) };
      }
    }
    if (mesh && !this.pendingWaterTerrainEdits) {
      const src = sceneDef.terrainEdits;
      const gridSize = this.pendingWaterConfig.gridSize ?? 64;
      const bounds = src?.bounds ?? this.pendingWaterConfig.bounds ?? defaultBounds;
      this.pendingWaterTerrainEdits = src
        ? cloneTerrainEdits(src, bounds, gridSize)
        : createDefaultTerrainEdits(bounds, gridSize);
    }

    const opts = this.editor.getWaterBrushOptions();
    if (phase === 'start' || this.pendingWaterLevelY === undefined) {
      this.pendingWaterLevelY =
        opts.elevationMode === 'fixed' ? opts.fixedY : Number((pt.y - 0.08).toFixed(3));
    }

    const grid = mesh ? terrainGrid(mesh) : null;
    const res = applyWaterBrushStroke(
      this.pendingWaterConfig,
      this.pendingWaterTerrainEdits,
      {
        mode,
        worldX: pt.x,
        worldZ: pt.z,
        radius: this.editor.getWaterBrushRadius(),
        waterLevelY: this.pendingWaterLevelY,
        elevationMode: opts.elevationMode,
        autoCarve: opts.autoCarve,
        carveDepth: opts.carveDepth,
        paintBankSand: opts.paintBankSand,
        restoreTerrainOnErase: opts.restoreTerrainOnErase,
        sampleBaseTerrainY: grid ? (wx, wz) => grid.sample(wx, wz) : undefined,
      }
    );

    if (res.waterChanged) {
      this.pendingWaterDirty = true;
      this.composedScene?.paintedWaterSystem?.sync(this.pendingWaterConfig);
    }
    if (res.terrainChanged && mesh && this.pendingWaterTerrainEdits) {
      this.pendingWaterTerrainDirty = true;
      if (res.terrainHeightChanged) this.pendingWaterTerrainHeightsDirty = true;
      applyTerrainEditsToMesh(mesh, this.pendingWaterTerrainEdits, {
        dirtyRect: res.terrainHeightChanged ? res.dirtyRect : undefined,
        heightsDirty: res.terrainHeightChanged,
        skipRockFloor: true,
      });
    }
  }

  private onPointerDown = (e: PointerEvent) => {
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    if (this.inputBlocked) return;

    const dom = this.core.renderer.domElement;
    if (e.pointerType === 'touch' && this.mode !== 'editor') {
      this.touchPoints.set(e.pointerId, { x:e.clientX, y:e.clientY, startX:e.clientX, startY:e.clientY });
      if (this.touchPoints.size === 1) {
        this.touchDrag = false;
        this.pinchPixels = 0;
      } else {
        this.touchDrag = true;
      }
      dom.setPointerCapture?.(e.pointerId);
      return;
    }
    if (this.mode === 'editor' && e.target === dom) {
      if (e.button === 2) {
        if (e.altKey) {
          this.editorAltRmbDown = true;
        } else {
          this.editorRmbDown = true;
          this.editorRmbDrag = 0;
          this.editorFlyUsed = false;
        }
        this.activeEditorNavPointerId = e.pointerId;
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
        dom.style.cursor = 'grabbing';
        return;
      }
      if (e.button === 1) {
        e.preventDefault();
        this.editorMmbDown = true;
        this.activeEditorNavPointerId = e.pointerId;
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
        dom.style.cursor = 'move';
        return;
      }
      if (e.button === 0 && e.altKey && !this.editor.isGizmoActive()) {
        this.editorAltLmbDown = true;
        this.activeEditorNavPointerId = e.pointerId;
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
        dom.style.cursor = 'grabbing';
        return;
      }
      if (
        e.button === 0 &&
        this.editor.isHandToolActive() &&
        !this.editor.isPlaceActive() &&
        !this.editor.isWalkablePaintActive() &&
        !this.editor.isTerrainBrushActive() &&
        !this.editor.isFoliageBrushActive() &&
        !this.editor.isWaterBrushActive() &&
        !this.editor.isPaintActive()
      ) {
        this.editorHandPanDown = true;
        this.activeEditorNavPointerId = e.pointerId;
        try {
          dom.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore
        }
        dom.style.cursor = 'grabbing';
        return;
      }
    }

    if (e.button === 2 && (this.mode === 'explore' || this.mode === 'battle') && e.target === dom) {
      this.isRmbDown = true;
      this.rmbDragDistance = 0;
      this.rmbDownTime = performance.now();
      this.activeRmbPointerId = e.pointerId;
      try {
        dom.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore environments without pointer capture
      }
      if (this.mode === 'battle' || this.cameraRig.canRotateExplore()) {
        dom.style.cursor = 'grabbing';
      }
      if (this.mode === 'explore') {
        this.lastHoldWalkTime = 0;
        this.updatePointerNDC(e);
      }
    } else if (
      e.button === 0 &&
      (this.mode === 'explore' || this.mode === 'editor' || this.mode === 'battle') &&
      e.target === dom
    ) {
      this.isLmbDown = true;
      this.lmbDragDistance = 0;
      this.lmbDownTime = performance.now();
      this.lastHoldWalkTime = 0;
      this.updatePointerNDC(e);
      if (this.mode === 'editor' && !this.editor.isGizmoActive()) {
        this.editor.resetGizmoInteraction();
        if (this.editor.isWalkablePaintActive()) {
          this.editorWalkablePainting = true;
          this.pendingWalkableArea = null;
          this.pendingWalkableDirty = false;
          this.raycaster.setFromCamera(this.pointer, this.core.camera);
          const pt = this.editor.updateWalkableBrushHover(
            this.raycaster,
            this.composedScene?.terrainMesh ?? this.composedScene?.glbRoot ?? null,
            this.groundPlane
          );
          if (pt) {
            this.lastWalkablePaintAt = performance.now();
            if (this.callbacks.onEditorCommitWalkable) {
              this.stampWalkableLocally(pt);
            } else {
              this.callbacks.onEditorTransformStart?.();
              this.callbacks.onEditorPaintWalkable?.(pt);
            }
          }
        } else if (this.editor.isTerrainBrushActive()) {
          this.editorTerrainPainting = true;
          this.pendingTerrainEdits = null;
          this.pendingTerrainDirty = false;
          this.pendingTerrainHeightsDirty = false;
          this.pendingTerrainFlattenTarget = undefined;
          this.raycaster.setFromCamera(this.pointer, this.core.camera);
          const pt = this.editor.updateTerrainBrushHover(
            this.raycaster,
            this.composedScene?.terrainMesh ?? null,
            this.groundPlane
          );
          if (pt) {
            this.lastTerrainPaintAt = performance.now();
            if (this.callbacks.onEditorCommitTerrain) {
              this.stampTerrainLocally(pt, 'start');
            } else {
              this.callbacks.onEditorTransformStart?.();
              this.callbacks.onEditorPaintTerrain?.(pt, 'start');
            }
          }
        } else if (this.editor.isFoliageBrushActive()) {
          this.editorFoliagePainting = true;
          this.pendingFoliageConfig = null;
          this.pendingFoliageDirty = false;
          this.raycaster.setFromCamera(this.pointer, this.core.camera);
          const pt = this.editor.updateFoliageBrushHover(
            this.raycaster,
            this.composedScene?.terrainMesh ?? null,
            this.composedScene?.terrainMesh ?? this.composedScene?.glbRoot ?? null,
            this.groundPlane,
            this.composedScene?.foliageSystem ?? null
          );
          if (pt) {
            this.lastFoliagePaintAt = performance.now();
            this.stampFoliageLocally(pt);
          }
        } else if (this.editor.isWaterBrushActive()) {
          this.editorWaterPainting = true;
          this.pendingWaterConfig = null;
          this.pendingWaterTerrainEdits = null;
          this.pendingWaterDirty = false;
          this.pendingWaterTerrainDirty = false;
          this.pendingWaterTerrainHeightsDirty = false;
          this.pendingWaterLevelY = undefined;
          this.raycaster.setFromCamera(this.pointer, this.core.camera);
          const pt = this.editor.updateWaterBrushHover(
            this.raycaster,
            this.composedScene?.terrainMesh ?? null,
            this.groundPlane
          );
          if (pt) {
            this.lastWaterPaintAt = performance.now();
            this.stampWaterLocally(pt, 'start');
          }
        } else if (this.editor.isPaintActive()) {
          this.editorBattlePainting = true;
          this.lastBattlePaintedKey = '';
          this.callbacks.onEditorTransformStart?.();
          this.raycaster.setFromCamera(this.pointer, this.core.camera);
          const coord = this.editor.pickBattleGridCell(this.raycaster);
          if (coord) {
            this.lastBattlePaintedKey = `${coord.col},${coord.row}`;
            this.callbacks.onEditorPaintCell?.(coord);
          }
        } else if (
          !this.editor.isPlaceActive() &&
          !this.editor.isPaintActive() &&
          !this.editor.isTerrainBrushActive() &&
          !this.editor.isFoliageBrushActive() &&
          !this.editor.isWaterBrushActive()
        ) {
          const rect = dom.getBoundingClientRect();
          this.editorMarqueeStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
          this.editorMarqueeActive = false;
        }
      }
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && this.mode !== 'editor') {
      // Only contacts that began on this canvas can pan or pinch. The HUD owns its own contacts.
      const point = this.touchPoints.get(e.pointerId);
      if (!point || this.inputBlocked) return;
      const {x:dx,y:dy} = gameDelta(e.clientX - point.x,e.clientY - point.y);
      if (Math.hypot(e.clientX - point.startX, e.clientY - point.startY) > 8) this.touchDrag = true;
      if (this.touchDrag && (this.mode === 'battle' || this.mode === 'explore')) {
        const other = Array.from(this.touchPoints.values()).find(p => p !== point);
        if (other) {
          this.pinchPixels += Math.hypot(point.x - other.x, point.y - other.y) -
            Math.hypot(e.clientX - other.x, e.clientY - other.y);
          if (Math.abs(this.pinchPixels) >= 18) {
            this.cameraRig.zoom(this.mode, this.pinchPixels);
            this.pinchPixels %= 18;
          }
          if (this.mode === 'battle') this.cameraRig.orbitDrag('battle', dx / 2, dy / 2);
        } else if (this.mode === 'battle') {
          const scale = 15 / Math.max(this.core.renderer.domElement.clientHeight, 1);
          this.cameraRig.panBattle(-dx * scale, -dy * scale);
        } else if (this.cameraRig.canRotateExplore()) {
          this.cameraRig.orbitDrag('explore', dx, dy);
          if (this.cameraRig.isFollowMode()) this.player.rotateFacingBy(-dx * FOLLOW_ORBIT_YAW_SENSITIVITY);
        }
      }
      point.x = e.clientX;
      point.y = e.clientY;
      return;
    }
    const {x:dx,y:dy} = gameDelta(e.clientX - this.lastPointerPos.x,e.clientY - this.lastPointerPos.y);
    const stepDist = Math.hypot(dx, dy);
    if (this.isRmbDown) this.rmbDragDistance += stepDist;
    if (this.editorRmbDown) this.editorRmbDrag += stepDist;
    if (this.isLmbDown) this.lmbDragDistance += stepDist;
    this.lastPointerPos = { x: e.clientX, y: e.clientY };
    if (this.isLmbDown || this.isRmbDown) this.updatePointerNDC(e);

    if (this.inputBlocked) {
      this.releasePointerState();
      return;
    }

    if (this.mode === 'editor') {
      if (this.editorRmbDown) {
        this.cameraRig.editorLookDrag(dx, dy);
        return;
      }
      if (this.editorAltRmbDown) {
        this.cameraRig.editorZoom(dy * 4);
        return;
      }
      if (this.editorMmbDown || this.editorHandPanDown) {
        this.cameraRig.editorPanDrag(dx, dy);
        return;
      }
      if (this.editorAltLmbDown) {
        this.cameraRig.editorOrbitDrag(dx, dy);
        return;
      }
      if (
        this.editor.isWalkablePaintActive() &&
        (e.target === this.core.renderer.domElement || this.editorWalkablePainting)
      ) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const pt = this.editor.updateWalkableBrushHover(
          this.raycaster,
          this.composedScene?.terrainMesh ?? this.composedScene?.glbRoot ?? null,
          this.groundPlane
        );
        if (this.editorWalkablePainting && pt) {
          const now = performance.now();
          if (now - this.lastWalkablePaintAt >= 16) {
            this.lastWalkablePaintAt = now;
            if (this.callbacks.onEditorCommitWalkable) {
              this.stampWalkableLocally(pt);
            } else {
              this.callbacks.onEditorPaintWalkable?.(pt);
            }
          }
        }
        return;
      }
      if (
        this.editor.isTerrainBrushActive() &&
        (e.target === this.core.renderer.domElement || this.editorTerrainPainting)
      ) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const pt = this.editor.updateTerrainBrushHover(
          this.raycaster,
          this.composedScene?.terrainMesh ?? null,
          this.groundPlane
        );
        if (this.editorTerrainPainting && pt) {
          const now = performance.now();
          if (now - this.lastTerrainPaintAt >= 16) {
            this.lastTerrainPaintAt = now;
            if (this.callbacks.onEditorCommitTerrain) {
              this.stampTerrainLocally(pt, 'move');
            } else {
              this.callbacks.onEditorPaintTerrain?.(pt, 'move');
            }
          }
        }
        return;
      }
      if (
        this.editor.isFoliageBrushActive() &&
        (e.target === this.core.renderer.domElement || this.editorFoliagePainting)
      ) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const pt = this.editor.updateFoliageBrushHover(
          this.raycaster,
          this.composedScene?.terrainMesh ?? null,
          this.composedScene?.terrainMesh ?? this.composedScene?.glbRoot ?? null,
          this.groundPlane,
          this.composedScene?.foliageSystem ?? null
        );
        if (this.editorFoliagePainting && pt) {
          const now = performance.now();
          if (now - this.lastFoliagePaintAt >= 32) {
            this.lastFoliagePaintAt = now;
            this.stampFoliageLocally(pt);
          }
        }
        return;
      }
      if (
        this.editor.isWaterBrushActive() &&
        (e.target === this.core.renderer.domElement || this.editorWaterPainting)
      ) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const pt = this.editor.updateWaterBrushHover(
          this.raycaster,
          this.composedScene?.terrainMesh ?? null,
          this.groundPlane
        );
        if (this.editorWaterPainting && pt) {
          const now = performance.now();
          if (now - this.lastWaterPaintAt >= 20) {
            this.lastWaterPaintAt = now;
            this.stampWaterLocally(pt, 'move');
          }
        }
        return;
      }
      if (this.editorBattlePainting && this.editor.isPaintActive()) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        const coord = this.editor.pickBattleGridCell(this.raycaster);
        if (coord) {
          const key = `${coord.col},${coord.row}`;
          if (key !== this.lastBattlePaintedKey) {
            this.lastBattlePaintedKey = key;
            this.callbacks.onEditorPaintCell?.(coord);
          }
        }
        return;
      }
      if (this.editor.isPlaceActive() && e.target === this.core.renderer.domElement) {
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        this.editor.updatePlacementHover(
          this.raycaster,
          this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
          this.groundPlane
        );
        return;
      }
      if (
        this.editorMarqueeStart &&
        this.isLmbDown &&
        !this.editor.isDragging() &&
        !this.editor.isGizmoActive()
      ) {
        const rect = this.core.renderer.domElement.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        if (
          this.editorMarqueeActive ||
          Math.hypot(cx - this.editorMarqueeStart.x, cy - this.editorMarqueeStart.y) > 6
        ) {
          this.editorMarqueeActive = true;
          this.callbacks.onEditorMarqueeChange?.({
            x1: this.editorMarqueeStart.x,
            y1: this.editorMarqueeStart.y,
            x2: cx,
            y2: cy,
          });
        }
      }
      return;
    }

    if (this.mode === 'explore') {
      // BigMap NEVER rotates camera; regular scenes rotate immediately via RMB drag
      if (this.isRmbDown && this.cameraRig.canRotateExplore()) {
        this.cameraRig.orbitDrag('explore', dx, dy, true);
        if (this.cameraRig.isFollowMode()) {
          this.player.rotateFacingBy(-dx * FOLLOW_ORBIT_YAW_SENSITIVITY);
        }
      }
      return;
    }

    if (this.isRmbDown && this.mode === 'battle') {
      this.cameraRig.orbitDrag('battle', dx, dy, true);
      return;
    }

    if (this.mode === 'battle' && e.target === this.core.renderer.domElement) {
      const now = performance.now();
      if (now - this.hoverCooldown > 40) {
        this.hoverCooldown = now;
        this.updatePointerNDC(e);
        this.raycaster.setFromCamera(this.pointer, this.core.camera);
        this.callbacks.onBattleCellHover?.(this.battleStage.pickBattleCell(this.raycaster, true));
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    const dom = this.core.renderer.domElement;
    if (e.pointerType === 'touch' && this.mode !== 'editor') {
      const point = this.touchPoints.get(e.pointerId);
      this.touchPoints.delete(e.pointerId);
      if (!point || this.touchDrag || this.inputBlocked || e.target !== dom ||
        Math.hypot(e.clientX-point.startX, e.clientY-point.startY) > 8) return;
      // Route only a clean single tap through the existing world/battle hit tests.
      this.isLmbDown = true;
      this.lmbDragDistance = 0;
      this.lmbDownTime = performance.now();
    }

    if (this.mode === 'editor') {
      if (this.activeEditorNavPointerId !== null && (e.button === 2 || e.button === 1 || e.button === 0)) {
        try {
          dom.releasePointerCapture?.(this.activeEditorNavPointerId);
        } catch {
          // ignore
        }
        this.activeEditorNavPointerId = null;
      }
      if (e.button === 2) {
        const wasEditorClick = this.editorRmbDown && this.editorRmbDrag <= 6 && !this.editorFlyUsed;
        this.editorRmbDown = false;
        this.editorAltRmbDown = false;
        this.editorRmbDrag = 0;
        this.editorFlyUsed = false;
        dom.style.cursor = this.editor.isHandToolActive() ? 'grab' : '';
        if (!this.inputBlocked && wasEditorClick) {
          if (this.editor.isPlaceActive()) {
            this.callbacks.onEditorCancelPlace?.();
          } else {
            const worldPos = this.raycastEditorClientPoint(e.clientX, e.clientY);
            this.callbacks.onEditorContextMenu?.({
              clientX: e.clientX,
              clientY: e.clientY,
              worldPos,
            });
          }
        }
        return;
      }
      if (e.button === 1 && this.editorMmbDown) {
        this.editorMmbDown = false;
        dom.style.cursor = this.editor.isHandToolActive() ? 'grab' : '';
        return;
      }
      if (e.button === 0 && this.editorAltLmbDown) {
        this.editorAltLmbDown = false;
        dom.style.cursor = this.editor.isHandToolActive() ? 'grab' : '';
        return;
      }
      if (e.button === 0 && this.editorHandPanDown) {
        this.editorHandPanDown = false;
        dom.style.cursor = 'grab';
        return;
      }
    }

    if (e.button === 2) {
      const wasClick = this.isRmbDown && this.rmbDragDistance <= 6;
      const wasHoldWalk = performance.now() - this.rmbDownTime >= 240;
      if (this.activeRmbPointerId !== null) {
        try {
          dom.releasePointerCapture?.(this.activeRmbPointerId);
        } catch {
          // Ignore
        }
        this.activeRmbPointerId = null;
      }
      this.isRmbDown = false;
      dom.style.cursor = '';
      if (this.inputBlocked) return;
      if (this.mode === 'battle') {
        if (wasClick) this.callbacks.onBattleRightClick?.();
        return;
      }
      if (
        this.mode === 'explore' &&
        wasClick &&
        !wasHoldWalk &&
        e.target === dom
      ) {
        // Non-drag RMB click walks on ground (while RMB drag orbits camera)
        this.updatePointerNDC(e);
        const pt = this.raycastGroundUnderPointer();
        if (pt) this.player.navigateTo(pt, true);
      }
      return;
    }

    const lmbDrag = this.lmbDragDistance;
    const lmbDuration = performance.now() - this.lmbDownTime;
    const wasHoldWalk = lmbDuration >= 240;
    const wasLmbDown = this.isLmbDown;
    this.isLmbDown = false;

    if (this.inputBlocked) return;
    if (e.button !== 0 || !wasLmbDown) return;

    if (this.mode === 'editor') {
      if (this.editorBattlePainting) {
        this.editorBattlePainting = false;
        this.lastBattlePaintedKey = '';
        this.callbacks.onEditorTransformEnd?.();
        return;
      }
      if (this.editorWalkablePainting) {
        this.editorWalkablePainting = false;
        const area = this.pendingWalkableArea;
        const dirty = this.pendingWalkableDirty;
        this.pendingWalkableArea = null;
        this.pendingWalkableDirty = false;
        if (this.callbacks.onEditorCommitWalkable) {
          if (dirty && area) {
            if (this.currentSceneDef) {
              this.currentSceneDef = { ...this.currentSceneDef, walkableArea: area };
            }
            this.callbacks.onEditorCommitWalkable(area);
          }
        } else {
          this.callbacks.onEditorTransformEnd?.();
        }
        return;
      }
      if (this.editorTerrainPainting) {
        this.editorTerrainPainting = false;
        const edits = this.pendingTerrainEdits;
        const dirty = this.pendingTerrainDirty;
        const heightsDirty = this.pendingTerrainHeightsDirty;
        this.pendingTerrainEdits = null;
        this.pendingTerrainDirty = false;
        this.pendingTerrainHeightsDirty = false;
        this.pendingTerrainFlattenTarget = undefined;
        if (this.callbacks.onEditorCommitTerrain) {
          if (dirty && edits) {
            const finalEdits = hasAnyTerrainEdits(edits) ? edits : undefined;
            const mesh = this.composedScene?.terrainMesh;
            if (mesh && heightsDirty) {
              applyTerrainEditsToMesh(mesh, finalEdits, {
                heightsDirty: false,
                finalize: true,
              });
              this.editor.clearHoverTerrainCache();
            }
            this.player.setTerrainEdits(finalEdits);
            if (this.currentSceneDef) {
              this.currentSceneDef = { ...this.currentSceneDef, terrainEdits: finalEdits };
              if (heightsDirty) {
                this.rebuildDynamicNavCollisions(this.currentSceneDef);
              }
            }
            this.callbacks.onEditorCommitTerrain(finalEdits);
          }
        } else {
          this.callbacks.onEditorTransformEnd?.();
          if (this.currentSceneDef) {
            this.rebuildDynamicNavCollisions(this.currentSceneDef);
          }
        }
        return;
      }
      if (this.editorFoliagePainting) {
        this.editorFoliagePainting = false;
        const foliage = this.pendingFoliageConfig;
        const dirty = this.pendingFoliageDirty;
        this.pendingFoliageConfig = null;
        this.pendingFoliageDirty = false;
        if (dirty && foliage) {
          const finalFoliage = hasAnyFoliage(foliage) ? foliage : undefined;
          if (this.currentSceneDef) {
            this.currentSceneDef = { ...this.currentSceneDef, foliage: finalFoliage };
          }
          this.callbacks.onEditorCommitFoliage?.(finalFoliage);
        }
        return;
      }
      if (this.editorWaterPainting) {
        this.editorWaterPainting = false;
        const water = this.pendingWaterConfig;
        const edits = this.pendingWaterTerrainEdits;
        const waterDirty = this.pendingWaterDirty;
        const terrainDirty = this.pendingWaterTerrainDirty;
        const heightsDirty = this.pendingWaterTerrainHeightsDirty;
        this.pendingWaterConfig = null;
        this.pendingWaterTerrainEdits = null;
        this.pendingWaterDirty = false;
        this.pendingWaterTerrainDirty = false;
        this.pendingWaterTerrainHeightsDirty = false;
        this.pendingWaterLevelY = undefined;
        if (waterDirty || terrainDirty) {
          const finalWater = water && hasAnyPaintedWater(water) ? water : undefined;
          const finalEdits =
            terrainDirty && edits
              ? hasAnyTerrainEdits(edits)
                ? edits
                : undefined
              : this.currentSceneDef?.terrainEdits;
          const mesh = this.composedScene?.terrainMesh;
          if (mesh && heightsDirty) {
            applyTerrainEditsToMesh(mesh, finalEdits, {
              heightsDirty: false,
              finalize: true,
            });
            this.editor.clearHoverTerrainCache();
          }
          if (terrainDirty) {
            this.player.setTerrainEdits(finalEdits);
          }
          if (this.currentSceneDef) {
            this.currentSceneDef = {
              ...this.currentSceneDef,
              water: finalWater,
              ...(terrainDirty ? { terrainEdits: finalEdits } : {}),
            };
            this.rebuildDynamicNavCollisions(this.currentSceneDef);
          }
          this.callbacks.onEditorCommitWater?.(
            finalWater,
            terrainDirty ? finalEdits : undefined
          );
        }
        return;
      }
      if (this.editorMarqueeActive && this.editorMarqueeStart) {
        const rectDom = dom.getBoundingClientRect();
        const cx = Math.max(0, Math.min(rectDom.width, e.clientX - rectDom.left));
        const cy = Math.max(0, Math.min(rectDom.height, e.clientY - rectDom.top));
        const marqueeRect = {
          x1: this.editorMarqueeStart.x,
          y1: this.editorMarqueeStart.y,
          x2: cx,
          y2: cy,
        };
        this.editorMarqueeStart = null;
        this.editorMarqueeActive = false;
        this.callbacks.onEditorMarqueeChange?.(null);
        const hits = this.editor.collectTargetsInScreenRect(
          marqueeRect,
          rectDom.width,
          rectDom.height,
          this.entityObjects,
          {
            glbRoot: this.composedScene?.glbRoot ?? null,
            allowSceneNodePicking: this.allowSceneNodePicking,
          }
        );
        this.callbacks.onEditorSelectMany?.(hits, {
          additive: e.shiftKey || e.ctrlKey || e.metaKey,
        });
        return;
      }
      this.editorMarqueeStart = null;
      this.editorMarqueeActive = false;
    }

    if (e.target !== dom) return;
    if (this.editor.isDragging() || (this.mode === 'editor' && this.editor.consumeGizmoInteraction())) return;

    this.updatePointerNDC(e);
    this.raycaster.setFromCamera(this.pointer, this.core.camera);

    if (this.mode === 'editor') {
      if (lmbDrag > 6) return;
      this.editor.handlePointerClick(
        this.raycaster,
        this.pickableEntities,
        this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh ?? null,
        this.groundPlane,
        {
          glbRoot: this.composedScene?.glbRoot ?? null,
          allowSceneNodePicking: this.allowSceneNodePicking,
          additive: e.shiftKey || e.ctrlKey || e.metaKey,
        }
      );
      return;
    }

    if (this.mode === 'battle') {
      if (lmbDrag > 24) return;
      const picked = this.battleStage.pickBattleCell(this.raycaster, false);
      if (picked) {
        this.callbacks.onBattleCellClick?.(picked, e.pointerType);
      }
      return;
    }

    if (wasHoldWalk || (lmbDrag > 10 && this.cameraRig.isFollowMode())) return;

    // Explore mode click: tap near interactable OR walk smoothly onto clicked point
    const visiblePickables = this.pickableEntities.filter((o) => {
      const k = o.userData?.entityKind as 'npc' | 'chest' | 'portal' | 'prop' | 'trigger' | undefined;
      const eid = o.userData?.entityId as string | undefined;
      if (!k || !eid || (k !== 'npc' && k !== 'chest' && k !== 'portal' && k !== 'trigger')) return false;
      if (!this.isEntityCurrentlyInteractable(k, eid)) return false;
      if (this.isHierarchyVisible(o)) return true;
      return k === 'npc' && Boolean(o.userData?.isInteractProxy);
    });
    const nonProxyPickables = visiblePickables.filter((o) => !o.userData?.isInteractProxy);
    const proxyPickables = visiblePickables.filter((o) => Boolean(o.userData?.isInteractProxy));
    let entityHits = this.raycaster.intersectObjects(nonProxyPickables, true);
    let hitRef: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string } | null = null;
    if (entityHits.length > 0) {
      let cur: THREE.Object3D | null = entityHits[0].object;
      while (cur && !cur.userData?.entityKind) cur = cur.parent;
      if (cur?.userData?.entityKind && cur.userData.entityKind !== 'prop' && cur.userData.entityKind !== 'spawn') {
        hitRef = {
          kind: cur.userData.entityKind as 'npc' | 'chest' | 'portal' | 'trigger',
          id: cur.userData.entityId as string,
        };
      }
    } else if (this.composedScene?.glbRoot) {
      // Pre-filter visible raycast targets to avoid triggering Three.js CPU SkinnedMesh
      // boundingSphere recomputation across thousands of non-interactive background meshes.
      const clickTargets: THREE.Object3D[] = [];
      this.composedScene.glbRoot.traverseVisible((obj) => {
        const m = obj as THREE.Mesh;
        if (
          !m.isMesh ||
          m.userData?.isJyx2Outline ||
          m.userData?.isJyx2GhostDepth ||
          m.userData?.isShadowsOnly
        ) {
          return;
        }
        if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
          let cur: THREE.Object3D | null = m;
          let hasRef = false;
          while (cur && cur !== this.composedScene?.glbRoot) {
            if (cur.userData?.jyx3EntityRef || cur.userData?.jyx3EntityRefs) {
              hasRef = true;
              break;
            }
            cur = cur.parent;
          }
          if (!hasRef) return;
        }
        clickTargets.push(m);
      });
      entityHits = this.raycaster.intersectObjects(clickTargets, false);
      let fallbackCutoutRef: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string } | null = null;
      const resolveHitActiveRef = (
        obj: THREE.Object3D,
        pt: THREE.Vector3
      ): { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string } | null => {
        let cur: THREE.Object3D | null = obj;
        while (cur && !cur.userData?.jyx3EntityRefs && !cur.userData?.jyx3EntityRef) cur = cur.parent;
        if (!cur) return null;
        const rawRefs = Array.isArray(cur.userData?.jyx3EntityRefs)
          ? (cur.userData.jyx3EntityRefs as Array<{ kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string }>)
          : cur.userData?.jyx3EntityRef
            ? [cur.userData.jyx3EntityRef as { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string }]
            : [];
        const activeRefs = rawRefs.filter((r) => this.isEntityCurrentlyInteractable(r.kind, r.id));
        if (activeRefs.length === 1) return activeRefs[0];
        if (activeRefs.length > 1) {
          let bestDist = Infinity;
          let best: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string } | null = null;
          for (const r of activeRefs) {
            const ent = this.entityObjects.get(`${r.kind}:${r.id}`);
            const trigDef =
              r.kind === 'trigger'
                ? this.currentSceneDef?.triggers.find((t) => t.id === r.id)
                : undefined;
            const pos = trigDef
              ? this.resolveTriggerDisplayPosition(trigDef, ent?.obj.position)
              : ent?.obj.position;
            const d = pos ? pt.distanceTo(pos) : 0;
            if (d < bestDist) {
              bestDist = d;
              best = r;
            }
          }
          return best;
        }
        return null;
      };
      for (const h of entityHits) {
        if (
          !this.isHierarchyVisible(h.object) ||
          h.object.userData?.isJyx2Outline ||
          h.object.userData?.isJyx2GhostDepth ||
          h.object.userData?.isShadowsOnly
        ) {
          continue;
        }
        const m = h.object as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const isCutoutHole =
          mats.length > 0 &&
          mats.every(
            (mat) =>
              mat &&
              ((mat.transparent && mat.opacity < 0.85) ||
                this.isAlphaTestHitTransparent(h, mat, m, this.isActiveNavObstacleNode(m)))
          );
        const ref = resolveHitActiveRef(h.object, h.point);
        if (!ref && this.isDecorativeFoliageMesh(m)) {
          continue;
        }
        if (isCutoutHole) {
          if (ref && !fallbackCutoutRef) fallbackCutoutRef = ref;
          continue;
        }
        hitRef = ref ?? fallbackCutoutRef;
        break;
      }
      if (!hitRef && fallbackCutoutRef) {
        hitRef = fallbackCutoutRef;
      }
    }
    if (!hitRef && proxyPickables.length > 0) {
      const proxyHits = this.raycaster.intersectObjects(proxyPickables, true);
      if (proxyHits.length > 0) {
        let cur: THREE.Object3D | null = proxyHits[0].object;
        while (cur && !cur.userData?.entityKind) cur = cur.parent;
        if (cur?.userData?.entityKind && cur.userData.entityKind !== 'prop' && cur.userData.entityKind !== 'spawn') {
          hitRef = {
            kind: cur.userData.entityKind as 'npc' | 'chest' | 'portal' | 'trigger',
            id: cur.userData.entityId as string,
          };
        }
      }
    }

    if (hitRef) {
      const { kind, id } = hitRef;
      const ent = this.entityObjects.get(`${kind}:${id}`);
      if (ent && this.isEntityCurrentlyInteractable(kind, id)) {
        const trigDef =
          kind === 'trigger' ? this.currentSceneDef?.triggers.find((t) => t.id === id) : undefined;
        const npcDef =
          kind === 'npc' ? this.currentSceneDef?.npcs.find((n) => n.id === id) : undefined;
        const npcHalfExtents =
          npcDef?.halfExtents ??
          (npcDef?.eventIndex !== undefined
            ? this.composedScene?.meta?.events?.find((me) => me.eventIndex === npcDef.eventIndex)?.halfExtents
            : undefined);
        const resolveInteractPoint = (px: number, pz: number): THREE.Vector3 => {
          if (trigDef) {
            return this.resolveTriggerDisplayPosition(trigDef, ent.obj.position);
          }
          if (npcHalfExtents) {
            const c = closestPointOnBoxXZ(px, pz, ent.obj.position, npcHalfExtents);
            return new THREE.Vector3(c.x, ent.obj.position.y, c.z);
          }
          return ent.obj.position.clone();
        };
        const interactPos = resolveInteractPoint(this.player.pos.x, this.player.pos.z);
        const dist = Math.hypot(
          this.player.pos.x - interactPos.x,
          this.player.pos.z - interactPos.z
        );
        const occluded = this.isOccludedByWall(
          interactPos.x,
          interactPos.y,
          interactPos.z,
          `${kind}:${id}`,
          ent.obj
        );
        if (dist < 3.0 && !occluded) {
          this.player.stopMovement();
          this.player.lookAtPoint(interactPos);
          this.callbacks.onInteractClick?.({ kind, id });
        } else {
          const targetPos = interactPos.clone();
          const npcRadius =
            kind === 'npc'
              ? (npcDef?.interactRadius ?? 2.8)
              : kind === 'trigger'
                ? Math.min(4.5, trigDef?.radius ?? 2.8)
                : 2.8;
          const maxReach = Math.max(3.0, npcRadius + 0.6);
          this.player.navigateToWithCallback(
            targetPos,
            () => {
              if (!this.isEntityCurrentlyInteractable(kind, id)) return;
              const checkPos = resolveInteractPoint(this.player.pos.x, this.player.pos.z);
              const finalDist = Math.hypot(
                this.player.pos.x - checkPos.x,
                this.player.pos.z - checkPos.z
              );
              if (finalDist > maxReach) return;
              if (
                this.isOccludedByWall(
                  checkPos.x,
                  checkPos.y,
                  checkPos.z,
                  `${kind}:${id}`,
                  ent.obj
                )
              ) {
                return;
              }
              this.player.lookAtPoint(checkPos);
              this.callbacks.onInteractClick?.({ kind, id });
            },
            1.95
          );
        }
        return;
      }
    }

    const pt = this.raycastGroundUnderPointer();
    if (pt) this.player.navigateTo(pt, true);
  };

  private raycastGroundUnderPointer(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.pointer, this.core.camera);
    const floorTarget = this.composedScene?.root ?? this.composedScene?.glbRoot ?? this.composedScene?.terrainMesh;
    const playerY = this.player.pos.y;
    const navMesh = this.player.getNavMesh();
    if (floorTarget) {
      const floorMeshes: THREE.Object3D[] = [];
      floorTarget.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (
          !m.isMesh ||
          (m as THREE.SkinnedMesh).isSkinnedMesh ||
          m.userData?.isNonWalkableSurface ||
          m.userData?.isLandscapeDetail ||
          m.userData?.isFoliageScatter ||
          m.userData?.isJyx2Outline ||
          m.userData?.isJyx2Lightbeam ||
          m.userData?.isJyx2GhostDepth ||
          m.userData?.isShadowsOnly
        ) {
          return;
        }
        const mat = Array.isArray(m.material) ? m.material[0] : m.material;
        if (mat && mat.transparent && !mat.depthWrite) return;
        floorMeshes.push(m);
      });
      const hits = this.raycaster.intersectObjects(floorMeshes, false);
      if (this.currentSceneDef?.isWorldMap) {
        const ground = hits.find(hit => hit.object === this.composedScene?.terrainMesh);
        const entrance = ground && worldCaveTarget(ground);
        if (entrance) return entrance;
      }
      const walkableHit = pickWalkableGroundHit(hits, {
        floorTarget,
        playerY,
        navMesh,
        allowElevatedOnNav: true,
      });
      if (walkableHit) return walkableHit.point.clone();
    }
    const groundPt = new THREE.Vector3();
    const playerPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -playerY);
    return this.raycaster.ray.intersectPlane(playerPlane, groundPt) ? groundPt : null;
  }

  private updatePointerNDC(e: PointerEvent): void {
    const rect = this.core.renderer.domElement.getBoundingClientRect();
    const { x, y } = canvasFraction(rect, e.clientX, e.clientY);
    this.pointer.x = x * 2 - 1;
    this.pointer.y = 1 - y * 2;
  }

  private readonly frameListeners = new Set<(deltaMs: number) => void>();

  /** Registers a per-frame callback (frame delta in ms); returns a function that removes it. */
  public addFrameListener(listener: (deltaMs: number) => void): () => void {
    this.frameListeners.add(listener);
    return () => {
      this.frameListeners.delete(listener);
    };
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      if (this.core.isContextLost()) return;
      const nowMs = performance.now();
      const resizedBeforeTick = this.core.flushPendingResize();
      // Avoid compiling, uploading and drawing an incomplete world behind
      // the opaque curtain. Asset promises and animation-frame waits still run.
      if (this.composingWorld && this.mode === 'explore') {
        this.lastFrameTimeMs = nowMs;
        this.core.clock.getDelta();
        return;
      }
      if (this.mode !== 'editor' && !resizedBeforeTick) {
        if (this.overlayRenderMode === 'paused') {
          this.lastFrameTimeMs = nowMs;
          this.core.clock.getDelta();
          return;
        }
        if (this.overlayRenderMode === 'slow' && nowMs - this.lastOverlayRenderMs < 100) {
          this.lastFrameTimeMs = nowMs;
          this.core.clock.getDelta();
          return;
        }
      }
      const rawFrameMs = this.lastFrameTimeMs > 0 ? nowMs - this.lastFrameTimeMs : 16.6;
      this.lastFrameTimeMs = nowMs;
      if (this.overlayRenderMode === 'normal') {
        this.core.recordFrameTime(rawFrameMs);
        if (this.adaptiveQuality && !this.adaptiveQuality.paused && !resizedBeforeTick && !document.hidden && this.mode !== 'editor') {
          const level = this.core.getQuality();
          const next = this.adaptiveQuality.monitor.sample(
            rawFrameMs, level, this.core.isMobile(), this.core.getResolutionScale(),
          );
          if (next !== level) {
            this.setGraphicsQuality(next, true);
            this.adaptiveQuality.changed(next);
          }
        }
        // Apply any DRS DPR change synchronously BEFORE post.render() so the canvas is never left blank.
        this.core.flushPendingResize();
      } else {
        this.lastOverlayRenderMs = nowMs;
      }
      const dt = Math.min(0.05, this.core.clock.getDelta());
      const elapsed = this.core.clock.elapsedTime;
      if (this.frameListeners.size > 0) {
        for (const listener of this.frameListeners) {
          try {
            listener(rawFrameMs);
          } catch (err) {
            console.error('[WuxiaEngine] frame listener failed', err);
          }
        }
      }

      this.env.update(dt, elapsed);
      for (const p of this.portalsList) {
        if (p.obj.children[0]) p.obj.children[0].rotation.z = elapsed * 0.9;
      }
      if (this.composedScene && this.mode !== 'battle') {
        if (this.sceneVfx) {
          this.sceneVfx.update(dt, this.core.camera);
        }
        if (this.composedScene.sceneMixer) {
          this.composedScene.sceneMixer.update(dt);
        }
        this.composedScene.waterSystem.update(
          elapsed,
          this.env.getSunDirection(),
          this.env.getSkyColor()
        );
        if (this.mode === 'explore') {
          this.occlusionCheckCooldown -= dt;
          const camPos = this.core.camera.position;
          const moved =
            camPos.distanceToSquared(this.lastOcclusionCamPos) > 0.0016 ||
            this.player.pos.distanceToSquared(this.lastOcclusionActorPos) > 0.0016;
          if (moved || this.occlusionCheckCooldown <= 0) {
            this.lastOcclusionCamPos.copy(camPos);
            this.lastOcclusionActorPos.copy(this.player.pos);
            this.occlusionCheckCooldown = 0.12;
            const occluders: THREE.Object3D[] = [this.composedScene.root];
            for (const [k, entry] of this.entityObjects) {
              if (k.startsWith('prop:') && entry.obj.visible) {
                occluders.push(entry.obj);
              }
            }
            const occ = checkActorOcclusion(
              camPos,
              this.player.pos,
              occluders,
              { actorScale: this.player.scale }
            );
            this.actorOccludedByScene = occ.byScene;
            this.actorOccludedByTerrain = occ.byTerrain;
          }
          this.composedScene.matAnims.update(elapsed, this.env.getWindStrength(), this.player.pos, {
            occluded: this.actorOccludedByScene,
            dt,
            actorScale: this.player.scale,
          });
          this.actorCutoutTarget.copy(this.composedScene.matAnims.viewTarget);
          this.actorCutoutWeight.value = this.composedScene.matAnims.cutoutWeight.value;
          this.actorScaleUniform.value = this.composedScene.matAnims.actorScale.value;
          this.terrainRevealWeight.value = this.actorOccludedByTerrain
            ? Math.min(1, this.terrainRevealWeight.value + dt * 8.0)
            : Math.max(0, this.terrainRevealWeight.value - dt * 7.5);
          this.mapRevealSetVisible?.(this.terrainRevealWeight.value > 0.005);
        } else {
          this.composedScene.matAnims.update(elapsed, this.env.getWindStrength(), undefined);
          this.actorCutoutTarget.y = -999;
          this.actorCutoutWeight.value = 0;
          this.terrainRevealWeight.value = 0;
          this.mapRevealSetVisible?.(false);
        }
      }
      if (this.mode !== 'battle' && this.propWindByKey.size > 0) {
        const wStrength = this.env.getWindStrength();
        for (const list of this.propWindByKey.values()) {
          for (const entry of list) {
            entry.uTime.value = elapsed;
            entry.uWindStrength.value = wStrength;
          }
        }
      }
      if (this.activeChestAnims.length > 0) {
        const remaining: typeof this.activeChestAnims = [];
        for (const anim of this.activeChestAnims) {
          anim.elapsed += dt;
          applyChestClipAtTime(anim.node, anim.clip, anim.elapsed);
          if (anim.elapsed >= anim.clip.duration) {
            if (anim.hideOnEnd) {
              for (const n of anim.allNodes ?? [anim.node]) {
                this.setNodeVisible(n, false);
              }
              if (anim.entityObj) anim.entityObj.visible = false;
            }
            if (anim.cmdId !== undefined) this.callbacks.onCutsceneDone?.(anim.cmdId);
          } else {
            remaining.push(anim);
          }
        }
        this.activeChestAnims = remaining;
      }
      if (this.mode === 'explore' && this.currentSceneDef) {
        const sceneNpcs = this.currentSceneDef.npcs;
        const navReady = this.sceneReady && !this.composingWorld;
        const navForNpc = this.player.getNavMesh();
        this.npcBehaviors.update(dt, {
          isPausedGlobally: this.inputBlocked,
          isSceneNavReady: navReady,
          navMesh: navForNpc,
          getDynamicActors: (selfNpcId) => {
            const actors: Array<{ id: string; x: number; y: number; z: number; radius: number }> = [
              {
                id: 'player',
                x: this.player.pos.x,
                y: this.player.pos.y,
                z: this.player.pos.z,
                radius: 0.35,
              },
            ];
            const tmp = new THREE.Vector3();
            for (const other of sceneNpcs) {
              if (other.id === selfNpcId || other.collidable === false) continue;
              if ((other.entityKind ?? 'npc') !== 'npc') continue;
              const entry = this.entityObjects.get(`npc:${other.id}`);
              if (!entry || !this.isHierarchyVisible(entry.obj)) continue;
              entry.obj.getWorldPosition(tmp);
              actors.push({ id: `npc:${other.id}`, x: tmp.x, y: tmp.y, z: tmp.z, radius: 0.32 });
            }
            return actors;
          },
          getEntityObject: (npcId) => this.entityObjects.get(`npc:${npcId}`)?.obj,
          getHandle: (npcId) => this.npcHandlesById.get(npcId),
          sampleGroundY: (x, refY, z) => this.sampleFloorForNav(x, refY, z) ?? refY,
          onBakedTransformChanged: (npcId, obj) => {
            const npc = sceneNpcs.find((n) => n.id === npcId);
            if (!npc?.targetNodePaths?.length || npc.gltfUrl) return;
            this.applySingleBakedEntityTransform(
              npc.targetNodePaths,
              { x: obj.position.x, y: obj.position.y, z: obj.position.z },
              obj.rotation.y,
              { x: obj.scale.x, y: obj.scale.y, z: obj.scale.z },
              npc.bakedOrigin ?? { ...npc.position, rotY: npc.rotY },
              false
            );
          },
        });
      }
      const windStrength = this.env.getWindStrength();
      for (const h of this.npcHandles) h.update(dt, windStrength);
      for (const [obj, rig] of this.figures) {
        if (!obj.parent) this.figures.delete(obj);
        else if (obj.visible) {
          const eid = obj.userData?.entityKind === 'npc' ? (obj.userData.entityId as string) : '';
          const moveSpd = eid && this.mode === 'explore' ? this.npcBehaviors.getMovingSpeed(eid) : 0;
          poseFigure(rig, elapsed + obj.id, dt, moveSpd);
        }
      }

      if (this.mode === 'explore' && this.currentSceneDef) {
        // Keyboard Q/E smooth horizontal scene camera rotation (regular scenes only, never BigMap)
        if (!this.inputBlocked && this.cameraRig.canRotateExplore()) {
          if (this.rotateKeys.has('q')) {
            this.cameraRig.orbitDrag('explore', -500 * dt, 0, true);
            if (this.cameraRig.isFollowMode()) {
              this.player.rotateFacingBy(500 * dt * FOLLOW_ORBIT_YAW_SENSITIVITY);
            }
          }
          if (this.rotateKeys.has('e')) {
            this.cameraRig.orbitDrag('explore', 500 * dt, 0, true);
            if (this.cameraRig.isFollowMode()) {
              this.player.rotateFacingBy(-500 * dt * FOLLOW_ORBIT_YAW_SENSITIVITY);
            }
          }
        }
        // Hold LMB (or RMB on locked BigMap) continuous walking toward cursor
        if (
          !this.inputBlocked &&
          (this.isLmbDown || (this.isRmbDown && this.cameraRig.isWorldMapLocked()))
        ) {
          const now = performance.now();
          const downAt = this.isLmbDown ? this.lmbDownTime : this.rmbDownTime;
          if (now - downAt > 55 && now - this.lastHoldWalkTime > 110) {
            this.lastHoldWalkTime = now;
            const pt = this.raycastGroundUnderPointer();
            if (pt) this.player.navigateTo(pt, false);
          }
        }
        const isScriptedWalking = this.inputBlocked && this.player.hasScriptedAutoWalk();
        const res =
          this.inputBlocked && !isScriptedWalking
            ? { moved: false }
            : this.player.update(dt, elapsed, this.currentSceneDef, this.cameraRig.yaw, this.inputBlocked, windStrength);

        // Sync PlayerBoat (any scene) & WorldMap SecretNav regions
        if (this.onBoat && this.boatNode) {
          this.boatNode.position.set(this.player.pos.x, this.boatInitialTransform?.y ?? this.player.pos.y, this.player.pos.z);
          this.boatNode.rotation.y = this.player.rotY;
          if (this.currentSceneDef.isWorldMap) {
            const movedDist = Math.hypot(
              this.player.pos.x - this.lastEmittedBoat.x,
              this.player.pos.z - this.lastEmittedBoat.z
            );
            if (!Number.isFinite(movedDist) || movedDist > 0.35 || !this.lastEmittedBoat.onBoat) {
              this.emitBoatStateNow();
            }
          }
        } else if (this.currentSceneDef.isWorldMap && this.composedScene?.meta?.secretNavs?.length) {
            let bestTriggerDist = Infinity;
            let bestTriggerMask: number | null = null;
            let bestVolumeDist = Infinity;
            let bestVolumeMask: number | null = null;
            for (const sn of this.composedScene.meta.secretNavs) {
              const d = Math.hypot(this.player.pos.x - sn.x, this.player.pos.z - sn.z);
              if (d > sn.radius) continue;
              const isVolume = sn.radius > 2.5 && sn.isEnterSecret;
              if (!isVolume) {
                if (d < bestTriggerDist) {
                  bestTriggerDist = d;
                  bestTriggerMask = sn.isEnterSecret ? NAV_AREA_SECRET : NAV_AREA_NORMAL;
                }
              } else if (d < bestVolumeDist) {
                bestVolumeDist = d;
                bestVolumeMask = NAV_AREA_SECRET;
              }
            }
            let bestMask = bestTriggerMask;
            if (bestMask === null && bestVolumeMask !== null) {
              // Only let oversized Secret volume circles engage NAV_AREA_SECRET when the
              // player is actually standing on a NAV_AREA_SECRET (area 4) triangle, preventing
              // walking along an outer mountain ridge from unlocking secret paths prematurely.
              const nav = this.player.getNavMesh();
              const onSecretArea = nav?.sampleAt(
                this.player.pos.x,
                this.player.pos.z,
                this.player.pos.y,
                1 << 4
              );
              if (onSecretArea) {
                bestMask = NAV_AREA_SECRET;
              }
            }
            if (bestMask !== null && this.player.getAreaMask() !== bestMask) {
              this.player.setAreaMask(bestMask);
            }
        }
        if (this.inputBlocked) {
          if (!isScriptedWalking) this.player.gltfHandleUpdateOnly(dt, elapsed, windStrength);
        }
        this.story.update(dt, this.core.camera);
        this.cameraRig.updateExplore(dt, this.player.pos, this.player.rotY);
        this.env.followFocusPoint(
          this.player.pos,
          this.core.camera.position.distanceTo(this.player.pos)
        );
        if (res.moved) {
          this.callbacks.onPlayerMove?.({
            x: this.player.pos.x,
            y: this.player.pos.y,
            z: this.player.pos.z,
            rotY: this.player.rotY,
          });
        }
        if (this.highlightedOutlineTargets.length > 0) {
          const wave = 0.5 + 0.5 * Math.sin(elapsed * 5.2);
          for (const item of this.highlightedOutlineTargets) {
            const ndc = item.baseNdc * (0.9 + 0.2 * wave);
            item.mat.userData._targetOutlineNDC = ndc;
            const uNdc = item.mat.userData._uOutlineNDC as { value: number } | undefined;
            if (uNdc) uNdc.value = ndc;
            item.mat.color.setRGB(1.0, 0.12 + 0.14 * wave, 0.08 + 0.08 * wave);
          }
        }
        this.nearCooldown += dt;
        if (!this.inputBlocked && this.nearCooldown > 0.08) {
          this.nearCooldown = 0;
          this.checkProximity();
        }
        this.characterColliderCooldown += dt;
        if (this.characterColliderCooldown > 0.2) {
          this.characterColliderCooldown = 0;
          this.refreshCharacterColliders();
        }
      } else if (this.mode === 'battle') {
        if (!this.inputBlocked) {
          if (this.rotateKeys.has('q')) {
            this.cameraRig.orbitDrag('battle', -dt * 520, 0);
          }
          if (this.rotateKeys.has('e')) {
            this.cameraRig.orbitDrag('battle', dt * 520, 0);
          }
          const axes = this.player.getMoveAxes();
          if (Math.abs(axes.x) > 0.05 || Math.abs(axes.z) > 0.05) {
            this.cameraRig.panBattle(axes.x * dt * 16, axes.z * dt * 16);
          }
        }
        this.battleStage.update(dt, elapsed, this.env.getSunDirection(), this.env.getSkyColor(), this.env.getWindStrength());
        this.cameraRig.updateBattle(dt);
        this.env.followFocusPoint(
          this.cameraRig.battleViewCenter,
          this.core.camera.position.distanceTo(this.cameraRig.battleViewCenter)
        );
      } else if (this.mode === 'editor') {
        if (this.editorRmbDown && !this.inputBlocked) {
          const forward =
            (this.editorFlyKeys.has('w') || this.editorFlyKeys.has('arrowup') ? 1 : 0) -
            (this.editorFlyKeys.has('s') || this.editorFlyKeys.has('arrowdown') ? 1 : 0);
          const right =
            (this.editorFlyKeys.has('d') || this.editorFlyKeys.has('arrowright') ? 1 : 0) -
            (this.editorFlyKeys.has('a') || this.editorFlyKeys.has('arrowleft') ? 1 : 0);
          const up =
            (this.editorFlyKeys.has('e') ? 1 : 0) - (this.editorFlyKeys.has('q') ? 1 : 0);
          if (forward !== 0 || right !== 0 || up !== 0) {
            this.editorFlyUsed = true;
            this.cameraRig.editorFlyStep(dt, {
              forward,
              right,
              up,
              fast: this.editorFlyKeys.has('shift'),
            });
          }
        }
        this.env.followFocusPoint(
          this.cameraRig.orbitControls.target,
          this.core.camera.position.distanceTo(this.cameraRig.orbitControls.target)
        );
        this.editor.updateSelectionBox();
        this.emitEditorCameraState(false);
      }

      this.post.render();

      if (this.mode === 'battle' || resizedBeforeTick) {
        this.emitScreenLabels();
      } else {
        this.labelCooldown += dt;
        if (this.labelCooldown > 0.05) {
          this.labelCooldown = 0;
          this.emitScreenLabels();
        }
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private resolveTargetNodes(paths: string[], refPos?: { x: number; z: number }): THREE.Object3D[] {
    if (!this.composedScene || paths.length === 0) return [];
    const result: THREE.Object3D[] = [];
    const box = new THREE.Box3();
    const center = new THREE.Vector3();

    for (const p of paths) {
      const candidates =
        this.composedScene.findNodesByUnityPath?.(p) ??
        this.composedScene.nodesByPath?.get(p);
      if (!candidates || candidates.length === 0) {
        const single = this.composedScene.nodeByPath.get(p);
        if (single) result.push(single);
        continue;
      }
      if (candidates.length === 1 || !refPos) {
        if (candidates.length === 1) result.push(candidates[0]);
        else result.push(...candidates);
        continue;
      }

      let best = candidates[0];
      let bestDistSq = Infinity;
      for (const c of candidates) {
        c.updateWorldMatrix(true, true);
        box.setFromObject(c);
        if (!box.isEmpty()) {
          box.getCenter(center);
        } else {
          c.getWorldPosition(center);
        }
        const dx = center.x - refPos.x;
        const dz = center.z - refPos.z;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          best = c;
        }
      }
      result.push(best);
    }
    return result;
  }

  private clearTargetHighlight(): void {
    for (const fn of this.highlightedRestore) fn();
    this.highlightedRestore = [];
    this.highlightedOutlineTargets = [];
    this.highlightedKey = null;
  }

  private applyTargetHighlight(key: string | null): void {
    if (this.highlightedKey === key) return;
    this.clearTargetHighlight();
    if (!key) return;
    this.highlightedKey = key;

    const ent = this.entityObjects.get(key);
    const paths = this.entityTargetPaths.get(key);
    const roots =
      paths && this.composedScene ? this.resolveTargetNodes(paths, ent?.obj.position) : [];
    if (ent && roots.length === 0) roots.push(ent.obj);

    const seenMeshes = new Set<THREE.Mesh>();
    for (const root of roots) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (
          !mesh.isMesh ||
          !this.isHierarchyVisible(mesh) ||
          mesh.userData?.isJyx2Outline ||
          mesh.userData?.isJyx2GhostDepth ||
          mesh.userData?.isInteractProxy ||
          seenMeshes.has(mesh)
        ) {
          return;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        if (!mats.some((m) => m && m.visible)) return;
        seenMeshes.add(mesh);

        const existingOutline = mesh.userData?._jyx2OutlineMesh as THREE.Mesh | undefined;
        if (existingOutline && existingOutline.material instanceof THREE.MeshBasicMaterial) {
          const origMat = existingOutline.material;
          const prevVisible = existingOutline.visible;
          const prevNdc = Number(
            origMat.userData._targetOutlineNDC ?? origMat.userData._baseOutlineNDC ?? 0.002
          );
          const hlNdc = Math.max(prevNdc * 2.6, 0.0048);

          if (origMat.userData?._sharedOutlineMaterial) {
            const hlMat = createOutlineMaterial('#ff2418', hlNdc);
            hlMat.toneMapped = false;
            hlMat.userData.interacting = true;
            hlMat.userData.isCharacterOutline = origMat.userData.isCharacterOutline;
            existingOutline.material = hlMat;
            existingOutline.visible = true;
            this.highlightedOutlineTargets.push({ mat: hlMat, baseNdc: hlNdc });
            this.highlightedRestore.push(() => {
              existingOutline.material = origMat;
              existingOutline.visible = mesh.visible ? prevVisible : false;
              hlMat.dispose();
            });
          } else {
            const outMat = origMat;
            const prevColor = outMat.color.clone();
            const prevTone = outMat.toneMapped;

            existingOutline.visible = true;
            outMat.userData.interacting = true;
            outMat.visible = true;
            outMat.color.setHex(0xff2418);
            outMat.toneMapped = false;
            outMat.userData._targetOutlineNDC = hlNdc;
            const uNdc = outMat.userData._uOutlineNDC as { value: number } | undefined;
            if (uNdc) uNdc.value = hlNdc;

            this.highlightedOutlineTargets.push({ mat: outMat, baseNdc: hlNdc });
            this.highlightedRestore.push(() => {
              existingOutline.visible = mesh.visible ? prevVisible : false;
              outMat.userData.interacting = false;
              applyOutlineQuality(outMat, this.core.getQuality());
              outMat.color.copy(prevColor);
              outMat.toneMapped = prevTone;
              outMat.userData._targetOutlineNDC = prevNdc;
              const uRestore = outMat.userData._uOutlineNDC as { value: number } | undefined;
              if (uRestore) uRestore.value = prevNdc;
            });
          }
        } else if (
          mesh.parent &&
          mesh.geometry &&
          !mats.some((m) => m && (m.transparent || m.alphaTest > 0.01))
        ) {
          const skinned = mesh as THREE.SkinnedMesh;
          const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
          const tmpMat = createOutlineMaterial('#ff2418', 0.0048);
          tmpMat.toneMapped = false;
          const tmpOut = isSkinned
            ? new THREE.SkinnedMesh(mesh.geometry, tmpMat)
            : new THREE.Mesh(mesh.geometry, tmpMat);
          if (isSkinned && tmpOut instanceof THREE.SkinnedMesh) {
            tmpOut.bind(skinned.skeleton, skinned.bindMatrix);
          }
          tmpOut.name = `${mesh.name}_HighlightOutline`;
          tmpOut.position.copy(mesh.position);
          tmpOut.rotation.copy(mesh.rotation);
          tmpOut.scale.copy(mesh.scale);
          tmpOut.castShadow = false;
          tmpOut.receiveShadow = false;
          tmpOut.userData = { isJyx2Outline: true, isTempHighlightOutline: true };
          mesh.parent.add(tmpOut);

          this.highlightedOutlineTargets.push({ mat: tmpMat, baseNdc: 0.0048 });
          this.highlightedRestore.push(() => {
            tmpOut.parent?.remove(tmpOut);
            tmpMat.dispose();
          });
        }
      });
    }
  }

  private isOccludedByWall(
    tx: number,
    ty: number,
    tz: number,
    targetKey: string,
    targetEntryObj: THREE.Object3D
  ): boolean {
    if (!this.composedScene?.glbRoot) return false;
    // A recursive raycast against the whole scene GLB is expensive (thousands of nodes) and runs every
    // proximity tick while something is in range; reuse the answer until the player or target moves.
    const p = this.player.pos;
    const cached = this.occlusionCache.get(targetKey);
    if (
      cached && cached.root === this.composedScene.glbRoot &&
      Math.abs(cached.px - p.x) + Math.abs(cached.py - p.y) + Math.abs(cached.pz - p.z) < 0.25 &&
      Math.abs(cached.tx - tx) + Math.abs(cached.ty - ty) + Math.abs(cached.tz - tz) < 0.1
    ) {
      return cached.result;
    }
    const result = this.computeWallOcclusion(tx, ty, tz, targetKey, targetEntryObj);
    this.occlusionCache.set(targetKey, { root: this.composedScene.glbRoot, px: p.x, py: p.y, pz: p.z, tx, ty, tz, result });
    return result;
  }

  private computeWallOcclusion(
    tx: number,
    ty: number,
    tz: number,
    targetKey: string,
    targetEntryObj: THREE.Object3D
  ): boolean {
    if (!this.composedScene?.glbRoot) return false;
    const origin = new THREE.Vector3(this.player.pos.x, this.player.pos.y + 0.9, this.player.pos.z);
    const goal = new THREE.Vector3(tx, ty + 0.9, tz);
    const diff = goal.clone().sub(origin);
    const dist = diff.length();
    if (dist < 0.75) return false;

    const paths = this.entityTargetPaths.get(targetKey);
    const ownNodes =
      paths && this.composedScene
        ? new Set(this.resolveTargetNodes(paths, targetEntryObj.position))
        : new Set<THREE.Object3D>([targetEntryObj]);

    const belongsToTarget = (obj: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (ownNodes.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };

    const ray = new THREE.Raycaster(origin, diff.normalize(), 0.2, dist - 0.35);
    const rootTarget = this.composedScene.root ?? this.composedScene.glbRoot;
    const wallCandidates: THREE.Object3D[] = [];
    rootTarget.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (
        !m.isMesh ||
        (m as THREE.SkinnedMesh).isSkinnedMesh ||
        m.userData?.isJyx2Outline ||
        m.userData?.isJyx2GhostDepth ||
        m.userData?.isJyx2Lightbeam ||
        m.userData?.isShadowsOnly ||
        m.userData?.isLandscapeDetail ||
        m.userData?.isNativeWater ||
        m.name === 'TerrainBackdrop'
      ) {
        return;
      }
      wallCandidates.push(m);
    });
    const hits = ray.intersectObjects(wallCandidates, false);
    for (const h of hits) {
      const m = h.object as THREE.Mesh;
      if (
        !this.isHierarchyVisible(m) ||
        m.userData?.isJyx2Outline ||
        m.userData?.isJyx2GhostDepth ||
        m.userData?.isJyx2Lightbeam ||
        m.userData?.isShadowsOnly ||
        m.userData?.isLandscapeDetail ||
        m.userData?.isNativeWater ||
        m.name === 'TerrainBackdrop'
      ) {
        continue;
      }
      if (belongsToTarget(m)) continue;
      if (h.face && h.face.normal.y > 0.72) continue;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const solidObstacle = this.isActiveNavObstacleNode(m);
      if (!solidObstacle && this.isDecorativeFoliageMesh(m)) {
        continue;
      }
      if (
        mats.length > 0 &&
        mats.every(
          (mat) =>
            mat &&
            ((mat.transparent && mat.opacity < 0.85) ||
              this.isAlphaTestHitTransparent(h, mat, m, solidObstacle))
        )
      ) {
        continue;
      }
      // Interactive mechanisms embedded inside a static wall or prop mesh (e.g. a wall keyhole
      // or stone-tablet carving whose trigger sits slightly inside the wall block) are hosted
      // by that wall rather than occluded behind a separate room divider.
      if (!solidObstacle && h.distance >= dist - 1.1) {
        let hitBox: THREE.Box3 | null = null;
        const inst = m as THREE.InstancedMesh;
        if (inst.isInstancedMesh && h.instanceId !== undefined && m.geometry) {
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          if (m.geometry.boundingBox) {
            const instMat = new THREE.Matrix4();
            inst.getMatrixAt(h.instanceId, instMat);
            instMat.premultiply(m.matrixWorld);
            hitBox = m.geometry.boundingBox.clone().applyMatrix4(instMat);
          }
        } else {
          hitBox = new THREE.Box3().setFromObject(m);
        }
        if (
          hitBox &&
          !hitBox.isEmpty() &&
          hitBox.clone().expandByScalar(0.08).containsPoint(goal) &&
          !hitBox.containsPoint(origin)
        ) {
          const boxSize = new THREE.Vector3();
          hitBox.getSize(boxSize);
          if (Math.min(boxSize.x, boxSize.z) <= 4.5) {
            continue;
          }
        }
      }
      return true;
    }
    return false;
  }

  private isDecorativeFoliageMesh(mesh: THREE.Mesh): boolean {
    if (this.isActiveNavObstacleNode(mesh)) return false;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.length === 0) return false;
    return mats.every((mat) => {
      const kind = mat?.userData?.jyx2Converted as string | undefined;
      return kind === 'grass' || kind === 'billboard' || kind === 'leaf';
    });
  }

  private isActiveNavObstacleNode(obj: THREE.Object3D): boolean {
    const obstacles = this.composedScene?.meta?.navObstacles;
    if (!obstacles?.length) return false;
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== this.composedScene?.root) {
      const nodePath = cur.userData?._jyx3NodePath as string | undefined;
      const rawPath = cur.userData?._jyx3RawPath as string | undefined;
      if (nodePath || rawPath) {
        for (const obs of obstacles) {
          if (!obs.nodePath) continue;
          if (
            (nodePath && (nodePath === obs.nodePath || matchesGlbPath(nodePath, obs.nodePath))) ||
            (rawPath && (rawPath === obs.nodePath || matchesGlbPath(rawPath, obs.nodePath)))
          ) {
            return this.isHierarchyVisible(cur);
          }
        }
      }
      cur = cur.parent;
    }
    return false;
  }

  private isAlphaTestHitTransparent(
    hit: THREE.Intersection,
    mat: THREE.Material,
    mesh: THREE.Object3D,
    treatAsSolidObstacle: boolean
  ): boolean {
    if (!mat || !(mat.alphaTest > 0.01)) return false;
    if (treatAsSolidObstacle) return false;
    const map = (mat as THREE.MeshLambertMaterial).map;
    const img = map?.image as
      | (CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number })
      | undefined;
    if (
      !hit.uv ||
      !img ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      return !/door|wall|gate/i.test(mesh.name || '');
    }
    let sampled = this.alphaSampleCache.get(img);
    if (sampled === undefined) {
      sampled = null;
      try {
        const iw = img.naturalWidth || img.width || 0;
        const ih = img.naturalHeight || img.height || 0;
        if (iw > 0 && ih > 0) {
          const scale = Math.min(1, 256 / Math.max(iw, ih));
          const w = Math.max(1, Math.round(iw * scale));
          const h = Math.max(1, Math.round(ih * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx2d = canvas.getContext('2d');
          if (ctx2d) {
            ctx2d.drawImage(img, 0, 0, w, h);
            sampled = { data: ctx2d.getImageData(0, 0, w, h).data, w, h };
          }
        }
      } catch {
        sampled = null;
      }
      this.alphaSampleCache.set(img, sampled);
    }
    if (!sampled) return !/door|wall|gate/i.test(mesh.name || '');
    const uv = hit.uv.clone();
    if (map) {
      uv.x = uv.x * map.repeat.x + map.offset.x;
      uv.y = uv.y * map.repeat.y + map.offset.y;
    }
    const u = ((uv.x % 1) + 1) % 1;
    const v = ((uv.y % 1) + 1) % 1;
    const px = Math.min(sampled.w - 1, Math.floor(u * sampled.w));
    const py = map && map.flipY === false
      ? Math.min(sampled.h - 1, Math.floor(v * sampled.h))
      : Math.min(sampled.h - 1, Math.floor((1 - v) * sampled.h));
    const alpha = sampled.data[(py * sampled.w + px) * 4 + 3] / 255;
    return alpha < mat.alphaTest;
  }

  private collectSceneCharacterNodes(): THREE.Object3D[] {
    const root = this.composedScene?.glbRoot;
    if (!root) return [];
    if (this.sceneCharacterNodes?.root === root) return this.sceneCharacterNodes.nodes;
    // A character root is the parent of a skinned mesh (Unity exports the skin beside its Bip001 rig),
    // wherever the scene keeps it (`Level/Dynamic`, `Level/NPC`, ...).
    const found = new Set<THREE.Object3D>();
    root.traverse((o) => {
      if (!(o as THREE.SkinnedMesh).isSkinnedMesh || o.userData?.isJyx2Outline || o.userData?.isJyx2GhostDepth) return;
      if (o.parent && o.parent !== root) found.add(o.parent);
    });
    const nodes = Array.from(found);
    this.sceneCharacterNodes = { root, nodes };
    return nodes;
  }

  /**
   * Small body colliders for visible characters (JYX2 NPCs carry a NavMeshObstacle that the export
   * loses, so only those baked into the navmesh blocked). Off during story events and for characters
   * marked `collidable: false` (scene NPC or `sceneNodeOverrides`), and never around the player.
   */
  private refreshCharacterColliders(): void {
    const nav = this.player.getNavMesh();
    const sceneDef = this.currentSceneDef;
    if (!nav || !sceneDef) return;
    if (this.inputBlocked || sceneDef.isWorldMap) {
      if (this.characterCollidersActive) nav.setCharacterObstacles([]);
      this.characterCollidersActive = false;
      this.activeCharacterColliderUuids.clear();
      return;
    }
    const BODY_RADIUS = 0.25;
    const AGENT_RADIUS = 0.35;
    const COLLISION_RADIUS = BODY_RADIUS + AGENT_RADIUS;
    const optOut = new Set<THREE.Object3D>();
    for (const [path, ov] of Object.entries(sceneDef.sceneNodeOverrides ?? {})) {
      if (ov.collidable !== false) continue;
      const node = this.resolveSceneNodeObject(path);
      if (node) optOut.add(node);
    }
    const isOptedOut = (node: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = node;
      while (cur) {
        if (optOut.has(cur)) return true;
        cur = cur.parent;
      }
      return false;
    };
    const bodies: THREE.Object3D[] = [];
    for (const npc of sceneDef.npcs) {
      const kind = npc.entityKind ?? 'npc';
      const baked = !npc.gltfUrl && (Boolean(npc.embeddedInScene) || Boolean(npc.targetNodePaths?.length));
      if (npc.collidable === false) {
        for (const p of npc.targetNodePaths ?? []) {
          const node = this.resolveSceneNodeObject(p);
          if (node) optOut.add(node);
        }
        continue;
      }
      if (baked || kind !== 'npc') continue;
      const entry = this.entityObjects.get(`npc:${npc.id}`);
      if (entry) bodies.push(entry.obj);
    }
    for (const node of this.collectSceneCharacterNodes()) {
      if (!isOptedOut(node)) bodies.push(node);
    }
    const obstacles: Jyx2NavObstacleMeta[] = [];
    const nextActiveUuids = new Set<string>();
    const wp = new THREE.Vector3();
    for (const body of bodies) {
      if (!this.isHierarchyVisible(body)) continue;
      body.getWorldPosition(wp);
      const dist = Math.hypot(wp.x - this.player.pos.x, wp.z - this.player.pos.z);
      // Only register nearby character body colliders so scenes with 400+ background soldiers
      // don't push hundreds of far-away capsules into NavMesh pathfinding every tick.
      if (dist > 22) continue;
      // Never drop an already-active collider just because the player walked right up to its rim
      // (~0.60m). Defer newly appearing colliders with a generous margin (0.68m) so closing a
      // dialogue never traps the player inside a 3cm off-mesh band [0.57m, 0.60m).
      if (!this.activeCharacterColliderUuids.has(body.uuid) && dist < COLLISION_RADIUS + 0.08) continue;
      nextActiveUuids.add(body.uuid);
      obstacles.push({
        nodePath: `character:${body.uuid}`,
        shape: 'capsule',
        carve: true,
        activeByDefault: true,
        center: [wp.x, wp.y + 0.9, wp.z],
        halfExtents: [BODY_RADIUS, 0.9, BODY_RADIUS],
        axisX: [1, 0],
        axisZ: [0, 1],
      });
    }
    this.activeCharacterColliderUuids = nextActiveUuids;
    if (obstacles.length || this.characterCollidersActive) nav.setCharacterObstacles(obstacles);
    this.characterCollidersActive = obstacles.length > 0;
  }

  /**
   * Whether an NPC/object event can be used. Target nodes only decorate an event: a story that hides
   * them and then assigns the event a new script (another character took the spot) keeps it usable.
   */
  private isNpcEventActive(npc: SceneDef['npcs'][number], obj: THREE.Object3D): boolean {
    if (obj.visible) return true;
    if (npc.eventIndex === undefined || !npc.targetNodePaths?.length) return false;
    const ov = this.eventOverrides[`${this.currentSceneDef?.id}:${npc.eventIndex}`];
    return isHiddenNpcEventOverrideActive({
      npcId: npc.id,
      sceneStateVal: this.resolveSceneObjectState(npc.targetNodePaths),
      hiddenEntities: this.hiddenEntities,
      override: ov,
      isValidEventId: (id) => this.isValidEventId(id),
    });
  }

  private checkProximity(): void {
    if (!this.currentSceneDef) return;
    const forward = this.player.getForwardDir();
    const isInConeOrClose = (tx: number, tz: number) => {
      const dx = tx - this.player.pos.x;
      const dz = tz - this.player.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1.45) return true;
      const dot = (dx * forward.x + dz * forward.z) / Math.max(0.001, dist);
      // 150-degree front cone (cos 75 deg ≈ 0.258) matching Jyx2Player.CanSee
      return dot >= 0.25;
    };

    // Boat prompt check (WorldMap or any scene with a boat)
    if (this.boatNode) {
      let nextPrompt: BoatPromptInfo | null = null;
      if (!this.onBoat) {
        const bp = new THREE.Vector3();
        this.boatNode.getWorldPosition(bp);
        if (Math.hypot(bp.x - this.player.pos.x, bp.z - this.player.pos.z) <= 3.5) {
          nextPrompt = { mode: 'board', label: t('上船') };
        }
      } else {
        const nav = this.player.getNavMesh();
        const minShoreY = this.getBoatMinShoreY();
        const shore = nav?.samplePosition(this.player.pos, 2.5, NAV_AREA_NORMAL, minShoreY);
        if (shore && shore.y >= minShoreY) {
          nextPrompt = { mode: 'disembark', label: t('上岸') };
        }
      }
      const key = nextPrompt ? `${nextPrompt.mode}:${nextPrompt.label}` : '';
      if (key !== this.lastBoatPromptKey) {
        this.lastBoatPromptKey = key;
        this.callbacks.onBoatPrompt?.(nextPrompt);
      }
    } else if (this.lastBoatPromptKey) {
      this.lastBoatPromptKey = '';
      this.callbacks.onBoatPrompt?.(null);
    }

    type NearInteractCandidate = {
      kind: 'npc' | 'chest' | 'portal' | 'trigger';
      id: string;
      label: string;
      hasInteractive?: boolean;
      hasUseItem?: boolean;
      dist: number;
    };
    let closest: NearInteractCandidate | null = null;
    let sideObjectFallback: NearInteractCandidate | null = null;

    for (const npc of this.currentSceneDef.npcs) {
      const entry = this.entityObjects.get(`npc:${npc.id}`);
      if (!entry || !this.isNpcEventActive(npc, entry.obj)) continue;

      const ov =
        npc.eventIndex !== undefined
          ? this.eventOverrides[`${this.currentSceneDef.id}:${npc.eventIndex}`]
          : undefined;
      const effEnter = ov?.enterEventId ?? npc.enterEventId;
      if (this.isValidEventId(effEnter)) continue;
      const effInteractive = ov?.interactiveEventId ?? npc.eventId;
      const effUseItem = ov?.useItemEventId ?? npc.useItemEventId;
      const shopFallback =
        !this.isValidEventId(effInteractive) &&
        ov?.interactiveEventId !== '-1' &&
        ov?.interactiveEventId !== 'lua:-1' &&
        this.isRoamingShopNpcFallback(npc);
      const hasInteractive =
        npc.eventIndex === undefined ? true : this.isValidEventId(effInteractive) || shopFallback;
      const hasUseItem = this.isValidEventId(effUseItem);
      // For imported jyx2 events, skip placeholder objects with no active events
      if (npc.eventIndex !== undefined && !hasInteractive && !hasUseItem) continue;

      const halfExtents =
        npc.halfExtents ??
        (npc.eventIndex !== undefined
          ? this.composedScene?.meta?.events?.find((me) => me.eventIndex === npc.eventIndex)?.halfExtents
          : undefined);
      let targetX = entry.obj.position.x;
      let targetZ = entry.obj.position.z;
      let dist = Math.hypot(this.player.pos.x - targetX, this.player.pos.z - targetZ);
      let maxRange = Math.max(2.3, Math.min(3.2, npc.interactRadius));
      if (halfExtents) {
        const nearest = closestPointOnBoxXZ(
          this.player.pos.x,
          this.player.pos.z,
          entry.obj.position,
          halfExtents
        );
        targetX = nearest.x;
        targetZ = nearest.z;
        dist = nearest.dist;
        maxRange = Math.max(1.9, Math.min(2.6, npc.interactRadius));
      }
      if (dist > maxRange) continue;
      const inCone = isInConeOrClose(targetX, targetZ);
      if (inCone) {
        if (
          (!closest || dist < closest.dist) &&
          !this.isOccludedByWall(
            targetX,
            entry.obj.position.y,
            targetZ,
            `npc:${npc.id}`,
            entry.obj
          )
        ) {
          const ch = this.characterCatalog.get(npc.characterId);
          closest = {
            kind: 'npc',
            id: npc.id,
            label: `${npc.displayName ?? ch?.name ?? npc.characterId}`,
            hasInteractive,
            hasUseItem,
            dist,
          };
        }
      } else if (npc.entityKind === 'object' && dist <= Math.min(maxRange, 2.55)) {
        const dx = targetX - this.player.pos.x;
        const dz = targetZ - this.player.pos.z;
        const dot = (dx * forward.x + dz * forward.z) / Math.max(0.001, dist);
        if (
          dot >= -0.35 &&
          (!sideObjectFallback || dist < sideObjectFallback.dist) &&
          !this.isOccludedByWall(
            targetX,
            entry.obj.position.y,
            targetZ,
            `npc:${npc.id}`,
            entry.obj
          )
        ) {
          const ch = this.characterCatalog.get(npc.characterId);
          sideObjectFallback = {
            kind: 'npc',
            id: npc.id,
            label: `${npc.displayName ?? ch?.name ?? npc.characterId}`,
            hasInteractive,
            hasUseItem,
            dist,
          };
        }
      }
    }

    for (const chest of this.currentSceneDef.chests) {
      if (this.openedChests.has(chest.id)) continue;
      const entry = this.entityObjects.get(`chest:${chest.id}`);
      if (!entry || !entry.obj.visible) continue;
      const { hasInteractive, hasUseItem } = this.isChestEventSlotActive(chest);
      if (chest.eventIndex !== undefined) {
        if (!hasInteractive && !hasUseItem) continue;
      } else if (chest.chestId && this.openedChestIds.has(chest.chestId)) {
        continue;
      }

      const dist = Math.hypot(
        this.player.pos.x - entry.obj.position.x,
        this.player.pos.z - entry.obj.position.z
      );
      if (
        dist <= 2.3 &&
        isInConeOrClose(entry.obj.position.x, entry.obj.position.z) &&
        (!closest || dist < closest.dist) &&
        !this.isOccludedByWall(
          entry.obj.position.x,
          entry.obj.position.y,
          entry.obj.position.z,
          `chest:${chest.id}`,
          entry.obj
        )
      ) {
        closest = {
          kind: 'chest',
          id: chest.id,
          label: chest.name,
          hasInteractive,
          hasUseItem,
          dist,
        };
      }
    }

    // Triggers switched to interactive / use-item mode by ModifyEvent (e.g. 黑木崖任我行 320 -> 321).
    for (const trig of this.currentSceneDef.triggers) {
      if (trig.eventIndex === undefined) continue;
      const ov = this.eventOverrides[`${this.currentSceneDef.id}:${trig.eventIndex}`];
      if (!ov) continue;
      const effEnter = ov.enterEventId ?? (trig.autoTrigger ? trig.eventId : undefined);
      if (this.isValidEventId(effEnter)) continue;
      const hasInteractive = this.isValidEventId(ov.interactiveEventId);
      const hasUseItem = this.isValidEventId(ov.useItemEventId);
      if (!hasInteractive && !hasUseItem) continue;
      const entry = this.entityObjects.get(`trigger:${trig.id}`);
      const baseAt = entry?.obj.position ?? trig.position;
      const nodeAt = this.resolveTriggerDisplayPosition(trig, entry?.obj.position);
      const distBase = Math.hypot(this.player.pos.x - baseAt.x, this.player.pos.z - baseAt.z);
      const distNode = Math.hypot(this.player.pos.x - nodeAt.x, this.player.pos.z - nodeAt.z);
      const useNode = distNode < distBase;
      const at = useNode ? nodeAt : baseAt;
      const dist = Math.min(distBase, distNode);
      const maxRange = Math.max(2.6, Math.min(4.5, trig.radius));
      if (dist <= maxRange && isInConeOrClose(at.x, at.z) && (!closest || dist < closest.dist)) {
        closest = {
          kind: 'trigger',
          id: trig.id,
          label: this.resolveTriggerLabel(trig),
          hasInteractive,
          hasUseItem,
          dist,
        };
      }
    }

    for (const portal of this.currentSceneDef.portals) {
      const entry = this.entityObjects.get(`portal:${portal.id}`);
      if (!entry || !entry.obj.visible) continue;
      const dist = Math.hypot(
        this.player.pos.x - entry.obj.position.x,
        this.player.pos.z - entry.obj.position.z
      );
      // Include hero capsule overlap (+0.55m) to match Unity CharacterController vs Leave BoxCollider
      if (dist <= portal.radius + 0.55 && (!closest || dist < closest.dist)) {
        closest = { kind: 'portal', id: portal.id, label: portal.label, hasInteractive: true, dist };
      }
    }

    if (!closest && sideObjectFallback) {
      closest = sideObjectFallback;
    }

    const highlightKey =
      closest &&
      (closest.kind === 'npc' ||
        closest.kind === 'chest' ||
        ((closest.kind === 'portal' || closest.kind === 'trigger') &&
          this.entityTargetPaths.has(`${closest.kind}:${closest.id}`)))
        ? `${closest.kind}:${closest.id}`
        : null;
    this.applyTargetHighlight(highlightKey);

    this.callbacks.onNearInteractable?.(
      closest
        ? {
            kind: closest.kind,
            id: closest.id,
            label: closest.label,
            hasInteractive: closest.hasInteractive,
            hasUseItem: closest.hasUseItem,
          }
        : null
    );

    // Don't start GLB scene triggers until the 3D scene GLB finishes composing
    this.checkEnterTriggers(false);
  }

  private checkEnterTriggers(initialCheck: boolean): void {
    if (!this.currentSceneDef || this.inputBlocked) return;
    if (this.currentSceneDef.sceneGltfUrl && !this.composedScene) return;

    let firedOne = false;
    for (const trig of this.currentSceneDef.triggers) {
      let activeAuto = trig.autoTrigger;
      if (trig.eventIndex !== undefined) {
        const ov = this.eventOverrides[`${this.currentSceneDef.id}:${trig.eventIndex}`];
        if (ov?.enterEventId === '-1' || ov?.enterEventId === 'lua:-1') continue;
        if (ov?.enterEventId && ov.enterEventId !== '-1') activeAuto = true;
      }
      if (!activeAuto) continue;
      const isSlotTrigger = trig.eventIndex !== undefined;
      if (!isSlotTrigger && trig.once && this.triggeredOnce.has(trig.id)) continue;

      const metaTrigHalf =
        !trig.halfExtents && trig.eventIndex !== undefined
          ? this.composedScene?.meta?.events?.find((me) => me.eventIndex === trig.eventIndex)?.halfExtents
          : undefined;
      const effTrig = metaTrigHalf ? { ...trig, halfExtents: metaTrigHalf } : trig;
      const inside = isPointInsideTrigger(this.player.pos.x, this.player.pos.z, effTrig, 0);
      const outsideHysteresis = !isPointInsideTrigger(this.player.pos.x, this.player.pos.z, effTrig, 0.45);
      if (inside) {
        if (!firedOne && (!this.insideTriggerIds.has(trig.id) || initialCheck)) {
          const accepted = this.callbacks.onTriggerEnter?.(trig.id);
          if (accepted !== false) {
            this.insideTriggerIds.add(trig.id);
            if (!isSlotTrigger && trig.once) this.triggeredOnce.add(trig.id);
            firedOne = true;
          }
        }
      } else if (outsideHysteresis) {
        this.insideTriggerIds.delete(trig.id);
      }
    }

    // Dynamic enterEventId activated via ModifyEvent on NPC/object events
    if (!firedOne) {
      for (const npc of this.currentSceneDef.npcs) {
        if (npc.eventIndex === undefined) continue;
        const ent = this.entityObjects.get(`npc:${npc.id}`);
        if (ent && !this.isNpcEventActive(npc, ent.obj)) continue;
        const ov = this.eventOverrides[`${this.currentSceneDef.id}:${npc.eventIndex}`];
        const effEnter = ov?.enterEventId ?? npc.enterEventId;
        if (!this.isValidEventId(effEnter)) continue;
        const enterKey = `npc_enter:${npc.id}`;
        // The proxy, not the authored spot: a story move (FixWithGameRuntime) may have shifted it.
        const at = ent?.obj.position ?? npc.position;
        const rad = Math.max(1.5, npc.interactRadius);
        const halfExtents =
          npc.halfExtents ??
          this.composedScene?.meta?.events?.find((me) => me.eventIndex === npc.eventIndex)?.halfExtents;
        const inside = halfExtents
          ? isPointInsideTrigger(this.player.pos.x, this.player.pos.z, { position: at, radius: rad, halfExtents }, 0)
          : Math.hypot(this.player.pos.x - at.x, this.player.pos.z - at.z) <= rad;
        const outside = halfExtents
          ? !isPointInsideTrigger(
              this.player.pos.x,
              this.player.pos.z,
              { position: at, radius: rad, halfExtents },
              0.45
            )
          : Math.hypot(this.player.pos.x - at.x, this.player.pos.z - at.z) > rad + 0.45;
        if (inside) {
          if (!this.insideTriggerIds.has(enterKey) || initialCheck) {
            const accepted = this.callbacks.onTriggerEnter?.(enterKey);
            if (accepted !== false) {
              this.insideTriggerIds.add(enterKey);
              break;
            }
          }
        } else if (outside) {
          this.insideTriggerIds.delete(enterKey);
        }
      }
    }
  }

  private emitScreenLabels(): void {
    if (!this.callbacks.onScreenLabels || !this.currentSceneDef) return;
    const w = this.core.container.clientWidth;
    const h = this.core.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const proj = (pos: THREE.Vector3) => {
      const v = pos.clone().project(this.core.camera);
      if (v.z < -1 || v.z > 1) return null;
      return { x: Math.round((v.x * 0.5 + 0.5) * w), y: Math.round((-v.y * 0.5 + 0.5) * h) };
    };

    let labels: ScreenLabelItem[] = [];
    if (this.mode === 'editor') {
      for (const npc of this.currentSceneDef.npcs) {
        const entry = this.entityObjects.get(`npc:${npc.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 2.25, 0)));
        if (!sc) continue;
        const ch = this.characterCatalog.get(npc.characterId);
        labels.push({
          id: `npc:${npc.id}`,
          x: sc.x,
          y: sc.y,
          title: npc.displayName ?? ch?.name ?? npc.characterId,
          kind: 'npc',
        });
      }
      for (const chest of this.currentSceneDef.chests) {
        const entry = this.entityObjects.get(`chest:${chest.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.35, 0)));
        if (!sc) continue;
        labels.push({
          id: `chest:${chest.id}`,
          x: sc.x,
          y: sc.y,
          title: chest.name,
          kind: 'chest',
        });
      }
      for (const portal of this.currentSceneDef.portals) {
        const entry = this.entityObjects.get(`portal:${portal.id}`);
        if (!entry) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.9, 0)));
        if (!sc) continue;
        labels.push({
          id: `portal:${portal.id}`,
          x: sc.x,
          y: sc.y,
          title: portal.targetSceneId === '70' || portal.label === '小虾米居' ? `${this.playerName}居` : portal.label,
          kind: 'portal',
        });
      }
      for (const trig of this.currentSceneDef.triggers) {
        const entry = this.entityObjects.get(`trigger:${trig.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.1, 0)));
        if (!sc) continue;
        labels.push({
          id: `trigger:${trig.id}`,
          x: sc.x,
          y: sc.y,
          title: trig.name,
          kind: 'trigger',
        });
      }
      const spawnEntry = this.entityObjects.get('spawn:spawnPoint');
      if (spawnEntry && spawnEntry.obj.visible) {
        const sc = proj(spawnEntry.obj.position.clone().add(new THREE.Vector3(0, 2.0, 0)));
        if (sc) {
          labels.push({
            id: 'spawn:spawnPoint',
            x: sc.x,
            y: sc.y,
            title: t('出生点'),
            kind: 'spawn',
          });
        }
      }
      if (this.activeWaypointNpcId) {
        const wpNpc = this.currentSceneDef.npcs.find((n) => n.id === this.activeWaypointNpcId);
        const wps = wpNpc?.behavior?.waypoints ?? [];
        for (let i = 0; i < wps.length; i++) {
          const wpId = makeWaypointEntityId(this.activeWaypointNpcId, i);
          const entry = this.entityObjects.get(`waypoint:${wpId}`);
          if (!entry || !entry.obj.visible) continue;
          const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.35, 0)));
          if (!sc) continue;
          const wp = wps[i];
          const deg =
            wp.rotY !== undefined ? ` · ${Math.round((wp.rotY * 180) / Math.PI)}°` : '';
          labels.push({
            id: `waypoint:${wpId}`,
            x: sc.x,
            y: sc.y,
            title: `#${i + 1}${deg}`,
            kind: 'waypoint',
          });
        }
      }
      let emittedProps = 0;
      for (const prop of this.currentSceneDef.props) {
        const isSel =
          this.editorSelectedTarget?.kind === 'prop' && this.editorSelectedTarget.id === prop.id;
        if (!isSel && !prop.gltfUrl && emittedProps >= 60) continue;
        const entry = this.entityObjects.get(`prop:${prop.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 1.8, 0)));
        if (!sc) continue;
        emittedProps++;
        labels.push({
          id: `prop:${prop.id}`,
          x: sc.x,
          y: sc.y,
          title: prop.name || prop.kind,
          kind: 'prop',
        });
      }
    } else if (this.mode === 'battle') {
      labels = this.battleStage.collectUnitLabels(proj);
    }

    if (labels.length === 0 && this.lastEmittedLabelCount === 0) return;
    this.lastEmittedLabelCount = labels.length;
    this.callbacks.onScreenLabels(labels);
  }

  /** Sets which NPC's behavior waypoints are currently visualized & editable in 3D editor mode (#1586). */
  public setActiveWaypointNpcId(npcId: string | null): void {
    if (this.activeWaypointNpcId === npcId) return;
    this.activeWaypointNpcId = npcId;
    if (!this.currentSceneDef) return;
    this.syncActiveWaypointEntities(this.currentSceneDef);
    this.pickableEntities = Array.from(this.entityObjects.values()).map((e) => e.obj);
    if (this.mode === 'editor') {
      this.editor.setSelectionTargets(
        this.editorSelectedTargets,
        this.entityObjects,
        true,
        (np) => this.resolveSceneNodeObject(np)
      );
    }
  }

  private syncActiveWaypointEntities(sceneDef: SceneDef): void {
    const keepKeys = new Set<string>();
    const npc =
      this.mode === 'editor' && this.activeWaypointNpcId
        ? sceneDef.npcs.find((n) => n.id === this.activeWaypointNpcId)
        : undefined;
    const wps = npc?.behavior?.waypoints ?? [];

    if (npc && wps.length > 0) {
      for (let i = 0; i < wps.length; i++) {
        const wp = wps[i];
        const wpId = makeWaypointEntityId(npc.id, i);
        const key = `waypoint:${wpId}`;
        keepKeys.add(key);

        const prevPos = i === 0 ? npc.position : wps[i - 1].position;
        const autoYaw = Math.atan2(wp.position.x - prevPos.x, wp.position.z - prevPos.z);
        const hasFacing = wp.rotY !== undefined;
        const yaw = hasFacing ? wp.rotY! : autoYaw;
        const selected = this.editorSelectedTargets.some(
          (t) => t.kind === 'waypoint' && t.id === wpId
        );
        const sig = `wp|${hasFacing ? 1 : 0}|${selected ? 1 : 0}`;
        const existing = this.entityObjects.get(key);
        if (existing && this.entityVisualSigs.get(key) === sig) {
          existing.obj.position.set(wp.position.x, wp.position.y, wp.position.z);
          existing.obj.rotation.y = yaw;
          existing.obj.visible = this.mode === 'editor';
        } else {
          if (existing) {
            existing.obj.parent?.remove(existing.obj);
            disposeObjectSubtree(existing.obj);
            this.entityObjects.delete(key);
          }
          const marker = createWaypointMarkerMesh(hasFacing, selected);
          marker.position.set(wp.position.x, wp.position.y, wp.position.z);
          marker.rotation.y = yaw;
          marker.visible = this.mode === 'editor';
          this.entityVisualSigs.set(key, sig);
          this.registerEntity('waypoint', wpId, marker);
        }
      }
    }

    for (const [k, ent] of Array.from(this.entityObjects.entries())) {
      if (ent.kind === 'waypoint' && !keepKeys.has(k)) {
        ent.obj.parent?.remove(ent.obj);
        disposeObjectSubtree(ent.obj);
        this.entityObjects.delete(k);
        this.entityVisualSigs.delete(k);
      }
    }

    this.refreshWaypointRouteLine(sceneDef);
  }

  private refreshWaypointRouteLine(sceneDef: SceneDef): void {
    if (this.waypointRouteGroup) {
      this.waypointRouteGroup.parent?.remove(this.waypointRouteGroup);
      disposeObjectSubtree(this.waypointRouteGroup);
      this.waypointRouteGroup = null;
    }
    if (this.mode !== 'editor' || !this.activeWaypointNpcId) return;
    const npc = sceneDef.npcs.find((n) => n.id === this.activeWaypointNpcId);
    const wps = npc?.behavior?.waypoints ?? [];
    if (!npc || wps.length === 0) return;

    const group = new THREE.Group();
    group.name = 'NpcWaypointRouteOverlay';
    const npcObj = this.entityObjects.get(`npc:${npc.id}`)?.obj;
    const startPos = npcObj
      ? new THREE.Vector3(npcObj.position.x, npcObj.position.y + 0.18, npcObj.position.z)
      : new THREE.Vector3(npc.position.x, npc.position.y + 0.18, npc.position.z);
    const pts: THREE.Vector3[] = [startPos];
    for (let i = 0; i < wps.length; i++) {
      const wpId = makeWaypointEntityId(npc.id, i);
      const wpObj = this.entityObjects.get(`waypoint:${wpId}`)?.obj;
      pts.push(
        wpObj
          ? new THREE.Vector3(wpObj.position.x, wpObj.position.y + 0.18, wpObj.position.z)
          : new THREE.Vector3(wps[i].position.x, wps[i].position.y + 0.18, wps[i].position.z)
      );
    }

    const loopMode = npc.behavior?.loop ?? 'once';
    const lineColor = loopMode === 'pingpong' ? 0xf59e0b : 0x38bdf8;
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({ color: lineColor, transparent: true, opacity: 0.9 });
    group.add(new THREE.Line(lineGeo, lineMat));

    // Mid-segment direction cones showing waypoint order.
    const coneGeo = new THREE.ConeGeometry(0.11, 0.28, 6);
    coneGeo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({ color: lineColor });
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      if (len < 0.6) continue;
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.lerpVectors(a, b, 0.5);
      cone.lookAt(b);
      group.add(cone);
    }

    // Closing return edge for loop patrol mode.
    if (loopMode === 'loop' && pts.length >= 2) {
      const retGeo = new THREE.BufferGeometry().setFromPoints([
        pts[pts.length - 1],
        pts.length >= 3 ? pts[1] : pts[0],
      ]);
      const retMat = new THREE.LineBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.72,
      });
      group.add(new THREE.Line(retGeo, retMat));
    }

    this.waypointRouteGroup = group;
    this.worldGroup.add(group);
  }

  /** Renders one fresh frame synchronously and returns a scaled JPEG data URL for AI vision / snapshots. */
  public captureViewportDataUrl(maxEdge = 1280): string | null {
    if (this.disposed) return null;
    try {
      this.post.render();
      const src = this.core.renderer.domElement;
      const w = src.width;
      const h = src.height;
      if (!w || !h) return null;
      const scale = Math.min(1, maxEdge / Math.max(w, h));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      const out = document.createElement('canvas');
      out.width = tw;
      out.height = th;
      const ctx = out.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(src, 0, 0, tw, th);
      return out.toDataURL('image/jpeg', 0.85);
    } catch {
      return null;
    }
  }

  public dispose(): void {
    this.frameListeners.clear();
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);

    const dom = this.core.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('dblclick', this.onDoubleClick);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener(viewportTurn, this.onWindowBlur);

    this.clearWorld();
    if (this.preparedPlayer) {
      disposeObjectSubtree(this.preparedPlayer.model.group);
      this.preparedPlayer = undefined;
    }
    this.sceneReturns.clear();
    this.worldNavigation = undefined;
    this.sceneSurfaces.clear();
    this.syncBattle(null);
    this.editor.dispose();
    this.cameraRig.dispose();
    this.env.dispose();
    this.post.dispose();
    this.core.dispose();
    // A user can repeatedly cancel character creation without ever mounting
    // the canvas. Return these unused contexts to the browser immediately.
    if (this.standby) this.core.renderer.forceContextLoss();
  }
}

function applyChestClipAtTime(root: THREE.Object3D, clip: ChestClipData, rawTime: number): void {
  const times = clip.times;
  if (!times || times.length === 0) return;
  const clamped = Math.max(0, Math.min(clip.duration || times[times.length - 1], rawTime));
  let idx0 = 0;
  let idx1 = times.length - 1;
  let alpha = 0;
  if (clamped >= times[times.length - 1]) {
    idx0 = times.length - 1;
    idx1 = times.length - 1;
    alpha = 0;
  } else {
    for (let i = 0; i < times.length - 1; i++) {
      if (clamped >= times[i] && clamped <= times[i + 1]) {
        idx0 = i;
        idx1 = i + 1;
        const span = times[i + 1] - times[i];
        alpha = span > 1e-5 ? (clamped - times[i]) / span : 0;
        break;
      }
    }
  }

  for (const track of clip.tracks) {
    let target = root.getObjectByName(track.childName);
    if (!target) {
      root.traverse((obj) => {
        if (obj.userData?.isJyx2Outline || obj.userData?.isJyx2GhostDepth) return;
        if (!target && (obj.name === track.childName || obj.name.startsWith(track.childName))) {
          target = obj;
        }
      });
    }
    if (!target) continue;

    if (track.positions.length > idx0) {
      const p0 = track.positions[idx0];
      const p1 = track.positions[Math.min(idx1, track.positions.length - 1)];
      target.position.set(
        THREE.MathUtils.lerp(p0[0], p1[0], alpha),
        THREE.MathUtils.lerp(p0[1], p1[1], alpha),
        THREE.MathUtils.lerp(p0[2], p1[2], alpha)
      );
    }
    if (track.rotations.length > idx0) {
      const r0 = track.rotations[idx0];
      const r1 = track.rotations[Math.min(idx1, track.rotations.length - 1)];
      const q0 = new THREE.Quaternion(r0[0], r0[1], r0[2], r0[3]);
      const q1 = new THREE.Quaternion(r1[0], r1[1], r1[2], r1[3]);
      target.quaternion.copy(q0).slerp(q1, alpha);
    }
    target.updateMatrixWorld(true);
    // Keep sibling outline / ghost shells aligned with the animated lid.
    for (const key of ['_jyx2OutlineMesh', '_jyx2GhostDepthMesh'] as const) {
      const shell = target.userData?.[key] as THREE.Object3D | undefined;
      if (!shell) continue;
      shell.position.copy(target.position);
      shell.quaternion.copy(target.quaternion);
      shell.scale.copy(target.scale);
      shell.updateMatrixWorld(true);
    }
  }
}

export interface MovePlayerMetaLike {
  dynamicMarkers?: Array<{ name: string; path: string; x: number; y: number; z: number; rotY?: number }>;
  spawns?: Array<{ name: string; x: number; y: number; z: number; rotY?: number }>;
  events?: Array<{ name?: string; eventIndex?: number; nodePath?: string; x: number; y: number; z: number; rotY?: number }>;
}

export interface MovePlayerSceneDefLike {
  npcs?: Array<{ eventIndex?: number; position: { x: number; y: number; z: number }; rotY?: number }>;
  triggers?: Array<{ eventIndex?: number; name?: string; position: { x: number; y: number; z: number } }>;
}

/**
 * Resolves `jyx2_MovePlayer(targetName, parentPath)` coordinates with parent-scoped priority
 * so e.g. `("1", "Level/Triggers")` matches `Level/Triggers/1` instead of `Level/NavigateObjs/1`.
 */
export function resolveMovePlayerTarget(
  targetName: string,
  parentPath: string | undefined,
  meta: MovePlayerMetaLike | null | undefined,
  sceneDef: MovePlayerSceneDefLike | null | undefined,
  findNodeWorldPos?: (nodePath: string) => { x: number; y: number; z: number } | null
): { x: number; y: number; z: number; rotY?: number } | null {
  if (!targetName) return null;
  const cleanParent = parentPath ? parentPath.replace(/^Level\//, '').replace(/\/+$/, '') : '';
  if (cleanParent) {
    const scopedPath = `${cleanParent}/${targetName}`;
    const scopedMarker = meta?.dynamicMarkers?.find(
      (m) => m.path.replace(/^Level\//, '') === scopedPath || m.path === `${parentPath}/${targetName}`
    );
    if (scopedMarker) {
      return { x: scopedMarker.x, y: scopedMarker.y, z: scopedMarker.z, rotY: scopedMarker.rotY };
    }
    if (cleanParent === 'Triggers' || cleanParent.endsWith('/Triggers')) {
      const scopedSpawn = meta?.spawns?.find((s) => s.name === targetName);
      if (scopedSpawn) {
        return { x: scopedSpawn.x, y: scopedSpawn.y, z: scopedSpawn.z, rotY: scopedSpawn.rotY };
      }
      const scopedEvent = meta?.events?.find(
        (e) =>
          e.nodePath === `${parentPath}/${targetName}` ||
          e.nodePath?.replace(/^Level\//, '') === scopedPath ||
          e.name === targetName ||
          (e.eventIndex !== undefined && String(e.eventIndex) === targetName)
      );
      if (scopedEvent) {
        return { x: scopedEvent.x, y: scopedEvent.y, z: scopedEvent.z, rotY: scopedEvent.rotY };
      }
      const matchedNpc = sceneDef?.npcs?.find(
        (n) => n.eventIndex !== undefined && String(n.eventIndex) === targetName
      );
      if (matchedNpc) {
        return {
          x: matchedNpc.position.x,
          y: matchedNpc.position.y,
          z: matchedNpc.position.z,
          rotY: matchedNpc.rotY,
        };
      }
      const matchedTrig = sceneDef?.triggers?.find(
        (t) =>
          (t.eventIndex !== undefined && String(t.eventIndex) === targetName) ||
          t.name === targetName
      );
      if (matchedTrig) {
        return {
          x: matchedTrig.position.x,
          y: matchedTrig.position.y,
          z: matchedTrig.position.z,
        };
      }
    }
    const scopedNodePos = findNodeWorldPos?.(`${parentPath}/${targetName}`);
    if (scopedNodePos) return scopedNodePos;
  }

  const marker = meta?.dynamicMarkers?.find(
    (m) => m.name === targetName || m.path === targetName || m.path.endsWith(`/${targetName}`)
  );
  if (marker) {
    return { x: marker.x, y: marker.y, z: marker.z, rotY: marker.rotY };
  }

  const spawn = meta?.spawns?.find((s) => s.name === targetName || s.name.includes(targetName));
  if (spawn) {
    return { x: spawn.x, y: spawn.y, z: spawn.z, rotY: spawn.rotY };
  }

  const nodePos =
    (parentPath ? findNodeWorldPos?.(`${parentPath}/${targetName}`) : null) ??
    findNodeWorldPos?.(targetName);
  return nodePos ?? null;
}

/**
 * Resolves `jyx2_CameraFollow(targetPath)` coordinates by preferring the LIVE scene node's
 * current world position (so `jyx2_FixMapObject` / `sceneNodeOverrides` relocations are always
 * honored), falling back to baked `meta.dynamicMarkers` only when no live node matches.
 */
export function resolveCameraFollowPosition(
  targetPath: string,
  findNodeWorldPos: ((nodePath: string) => { x: number; y: number; z: number } | null) | undefined,
  meta: MovePlayerMetaLike | null | undefined
): { x: number; y: number; z: number } | null {
  if (!targetPath) return null;
  const livePos = findNodeWorldPos?.(targetPath);
  if (livePos) return livePos;
  const m = meta?.dynamicMarkers?.find(
    (dm) => dm.name === targetPath || dm.path === targetPath || dm.path.endsWith(`/${targetPath}`)
  );
  if (m) return { x: m.x, y: m.y, z: m.z };
  return null;
}

export function closestPointOnBoxXZ(
  px: number,
  pz: number,
  center: { x: number; z: number },
  halfExtents: { x: number; z: number }
): { x: number; z: number; dist: number } {
  const x = Math.max(center.x - halfExtents.x, Math.min(center.x + halfExtents.x, px));
  const z = Math.max(center.z - halfExtents.z, Math.min(center.z + halfExtents.z, pz));
  return { x, z, dist: Math.hypot(px - x, pz - z) };
}

export function isPointInsideTrigger(
  px: number,
  pz: number,
  trig: { position: { x: number; z: number }; radius: number; halfExtents?: { x: number; z: number } },
  margin = 0
): boolean {
  const dx = px - trig.position.x;
  const dz = pz - trig.position.z;
  if (trig.halfExtents) {
    return (
      Math.abs(dx) <= trig.halfExtents.x + margin &&
      Math.abs(dz) <= trig.halfExtents.z + margin
    );
  }
  return Math.hypot(dx, dz) <= trig.radius + margin;
}

function mapJyx2AnimToClip(name: string): CharacterClipKey {
  if (name.includes('晕') || name.includes('倒') || name.includes('faint')) return 'faint';
  if (name.includes('躺') || name.includes('醒来')) return 'laying';
  if (name.includes('站起') || name.includes('苏醒')) return 'stand_up';
  if (name.includes('四处观察')) return 'look_around';
  if (name.includes('迷惑')) return 'maze_look';
  if (name.includes('转身')) return 'turn_around';
  if (name.includes('拔')) return 'pull_sword';
  if (name.includes('剑')) return 'sword_attack';
  if (name.includes('攻') || name.includes('打') || name.includes('掌')) return 'attack';
  if (name.includes('走') || name.includes('walk')) return 'walk';
  if (name.includes('跑') || name.includes('run')) return 'run';
  if (name.includes('死') || name.includes('die')) return 'die';
  if (name.includes('喝')) return 'drink';
  if (name.includes('寻') || name.includes('挖')) return 'search';
  return 'idle';
}
