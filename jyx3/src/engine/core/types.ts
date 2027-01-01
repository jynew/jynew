import type * as THREE from 'three';
import type { GridCoord } from '../../core/battle/battleEngine';
import type { TerrainBrushMode } from '../../core/editor/terrainBrush';
import type { WaterBrushMode } from '../../core/editor/waterBrush';
import type {
  SceneAtmosphere,
  SceneTheme,
  SkillCategory,
  SkillVfxConfig,
  SkillVfxLayer,
  SkillVfxStyle,
} from '../../core/schema/modSchema';

export type EngineMode = 'explore' | 'battle' | 'editor';
export type RendererMode = EngineMode;
export type { GraphicsQuality } from '../../core/store/graphicsQuality';
export type FrameRateMode = 'steady60' | 'high_refresh';
export type ViewportMode = 'topdown' | 'topdown_close' | 'follow';
export type EditorEntityKind =
  | 'prop'
  | 'npc'
  | 'chest'
  | 'portal'
  | 'trigger'
  | 'light'
  | 'spawn'
  | 'sceneNode'
  | 'waypoint';

const WAYPOINT_ID_SEP = '::wp::';
export function makeWaypointEntityId(npcId: string, index: number): string {
  return `${npcId}${WAYPOINT_ID_SEP}${index}`;
}
export function parseWaypointEntityId(id: string): { npcId: string; index: number } | null {
  const pos = id.lastIndexOf(WAYPOINT_ID_SEP);
  if (pos <= 0) return null;
  const npcId = id.slice(0, pos);
  const idx = Number(id.slice(pos + WAYPOINT_ID_SEP.length));
  if (!Number.isInteger(idx) || idx < 0) return null;
  return { npcId, index: idx };
}

export interface SelectedEditorTarget {
  kind: EditorEntityKind;
  id: string;
}

import type { BuffBadge } from '../../core/battle/battleBuffs';

export interface ScreenLabelItem {
  id: string;
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  kind: 'npc' | 'chest' | 'portal' | 'unit' | 'trigger' | 'spawn' | 'prop' | 'waypoint';
  hpPct?: number;
  mpPct?: number;
  team?: 'player' | 'enemy';
  active?: boolean;
  hovered?: boolean;
  poison?: number;
  /** Declared buffs shown over a battle unit's health bar (icon and stacks). */
  buffs?: BuffBadge[];
}

export type WeatherGroundEffect = 'none' | 'bounce' | 'ripple' | 'settle';

export type SceneAtmosphereOverrides = SceneAtmosphere & {
  theme?: SceneTheme;
  ambientColor?: string;
  fogColor?: string;
  particleTexture?: string | string[];
  particleScale?: number;
  particleTextureRatio?: number;
  particleGroundEffect?: WeatherGroundEffect;
  secondaryParticleMode?: SceneAtmosphere['particleMode'];
  secondaryParticleDensity?: number;
  secondaryParticleTexture?: string | string[];
  secondaryParticleScale?: number;
  secondaryParticleTextureRatio?: number;
  secondaryParticleGroundEffect?: WeatherGroundEffect;
  groundTexture?: string;
  groundCover?: number;
  groundTint?: string;
  groundTileScale?: number;
  hideGroundFoliage?: boolean;
  applyInBattle?: boolean;
};

export interface BattleGridOverlayState {
  /** Movement path, enemy attack union and support tint, all supplied by the current preview. */
  route?: GridCoord[];
  danger?: GridCoord[];
  reducedMotion?: boolean;
  support?: boolean;
  /** When `true` (e.g. AOE aiming), 3D ray picking prefers castable floor tiles over unit hitboxes. */
  preferTilePick?: boolean;
  /** Restricts 3D unit-hitbox picking to allies or enemies for targeted actions (single-target skills, hidden weapons, poison, heal, depoison). */
  targetTeam?: 'player' | 'enemy';
  reachable: GridCoord[];
  castable: GridCoord[];
  inaccessible?: GridCoord[];
  affected: GridCoord[];
  hoverCell: GridCoord | null;
}

export interface BattleVfxRequest {
  style: SkillVfxStyle | string;
  vfxConfig?: SkillVfxConfig;
  castVfx?: SkillVfxLayer;
  blockVfx?: SkillVfxLayer;
  blockVfxAdd?: SkillVfxLayer;
  skillName?: string;
  skillId?: string;
  category?: SkillCategory;
  weaponCode?: number;
  fromCell?: GridCoord;
  cells: GridCoord[];
  attackerUnitId?: string;
  targetUnitIds?: string[];
  behitDelayMs?: number;
  durationMs?: number;
  isGhostShadowOn?: boolean;
  ghostShadowColor?: string;
  /** `false`: skip skill / hit-cell VFX (MOD setting); attack animation, hit reactions and popups stay. */
  effects?: boolean;
}

export interface CharacterCatalogEntry {
  id: string;
  name: string;
  modelStyle: string;
  gltfUrl?: string;
  defaultWeaponCode?: number;
  defaultSkillCategory?: SkillCategory;
}

export interface BoatPromptInfo {
  mode: 'board' | 'disembark';
  label: string;
}

export interface EngineWorldBoatState {
  x: number;
  y: number;
  z: number;
  rotY: number;
  onBoat: boolean;
  areaMask: number;
}

export interface ChestClipTrack {
  childName: string;
  positions: Array<[number, number, number]>;
  rotations: Array<[number, number, number, number]>;
}

export interface ChestClipData {
  duration: number;
  times: number[];
  tracks: ChestClipTrack[];
}

export type ChestClipCatalog = Record<string, ChestClipData>;

export interface EditorPlacementGhostSpec {
  kind: 'prop' | 'npc' | 'chest' | 'portal' | 'trigger' | 'spawn' | 'waypoint';
  gltfUrl?: string;
  modelStyle?: string;
  entityKind?: 'npc' | 'bed' | 'object';
  colorHex?: number;
  radius?: number;
}

export interface EditorMarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type EditorWalkablePaintMode = 'off' | 'walkable' | 'blocked' | 'erase';
export type EditorTerrainBrushMode = TerrainBrushMode;
export type EditorFoliageBrushMode = 'off' | 'scatter' | 'erase';
export type EditorWaterBrushMode = WaterBrushMode;
export type EditorGizmoMode = 'hand' | 'translate' | 'rotate' | 'scale';
export type EditorGizmoSpace = 'world' | 'local';
export type EditorShadingMode = 'shaded' | 'wireframe';
export type EditorCameraViewPreset =
  | 'persp'
  | 'top'
  | 'bottom'
  | 'front'
  | 'back'
  | 'left'
  | 'right';

export interface EditorCameraState {
  yaw: number;
  pitch: number;
  distance: number;
  fov: number;
  flySpeed: number;
  viewLabel: string;
  /** Camera basis vectors in world space for the 3D Orientation Gizmo. */
  right: [number, number, number];
  up: [number, number, number];
  forward: [number, number, number];
}

export interface EditorBatchTransformItem {
  target: SelectedEditorTarget;
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  scale: { x: number; y: number; z: number };
}

export type EngineRenderIssueKind =
  | 'webgl-init'
  | 'webgl-context-lost'
  | 'scene-load-failed'
  | 'battle-scene-load-failed'
  | 'textures-missing'
  | 'shader-or-fbo-error';

export interface EngineRenderIssue {
  kind: EngineRenderIssueKind;
  severity: 'error' | 'warning';
  sceneId?: string;
  sceneName?: string;
  assetUrl?: string;
  detail: string;
  failedCount?: number;
  totalCount?: number;
  fallbackApplied?: boolean;
}

export interface WuxiaEngineCallbacks {
  onPlayerMove?: (pos: { x: number; y: number; z: number; rotY: number }) => void;
  onNearInteractable?: (
    target: {
      kind: 'npc' | 'chest' | 'portal' | 'trigger';
      id: string;
      label: string;
      hasInteractive?: boolean;
      hasUseItem?: boolean;
    } | null
  ) => void;
  onInteractClick?: (target: { kind: 'npc' | 'chest' | 'portal' | 'trigger'; id: string }) => void;
  onTriggerEnter?: (triggerId: string) => boolean | void;
  onBattleCellHover?: (coord: GridCoord | null) => void;
  onBattleCellClick?: (coord: GridCoord, pointerType: string) => void;
  onBattleRightClick?: () => void;
  onEditorSelect?: (target: SelectedEditorTarget | null, opts?: { additive?: boolean }) => void;
  onEditorSelectMany?: (targets: SelectedEditorTarget[], opts?: { additive?: boolean }) => void;
  onEditorMarqueeChange?: (rect: EditorMarqueeRect | null) => void;
  onEditorTransformStart?: () => void;
  onEditorTransform?: (
    target: SelectedEditorTarget,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number }
  ) => void;
  onEditorMultiTransform?: (items: EditorBatchTransformItem[]) => void;
  onEditorTransformEnd?: () => void;
  onEditorPlaceAt?: (pos: { x: number; y: number; z: number }, rotY?: number) => void;
  onEditorCancelPlace?: () => void;
  onEditorPaintCell?: (coord: GridCoord) => void;
  onEditorPaintWalkable?: (pos: { x: number; y: number; z: number }) => void;
  onEditorCommitWalkable?: (area: import('../../core/schema/modSchema').WalkableAreaConfig | undefined) => void;
  onEditorPaintTerrain?: (pos: { x: number; y: number; z: number }, phase: 'start' | 'move') => void;
  onEditorCommitTerrain?: (edits: import('../../core/schema/modSchema').TerrainEditConfig | undefined) => void;
  onEditorCommitFoliage?: (foliage: import('../../core/schema/modSchema').SceneFoliageConfig | undefined) => void;
  onEditorCommitWater?: (
    water: import('../../core/schema/modSchema').SceneWaterConfig | undefined,
    terrainEdits?: import('../../core/schema/modSchema').TerrainEditConfig | undefined
  ) => void;
  onEditorModelError?: (entityKey: string, url: string, message: string) => void;
  onEditorContextMenu?: (info: {
    clientX: number;
    clientY: number;
    worldPos: { x: number; y: number; z: number } | null;
  }) => void;
  onEditorCameraChange?: (state: EditorCameraState) => void;
  onScreenLabels?: (labels: ScreenLabelItem[]) => void;
  onSceneLoading?: (loading: boolean, sceneName?: string) => void;
  onBattleLoading?: (loading: boolean, battleSessionKey?: string, battleName?: string) => void;
  onBoatPrompt?: (prompt: BoatPromptInfo | null) => void;
  onBoatStateChange?: (boat: EngineWorldBoatState) => void;
  onCutsceneDone?: (cmdId: number) => void;
  onRenderIssue?: (issue: EngineRenderIssue | null) => void;
}
export type RendererCallbacks = WuxiaEngineCallbacks;

export interface Jyx2TerrainLayerMeta {
  url: string;
  repeatX: number;
  repeatY: number;
}

export interface Jyx2TerrainSplatMeta {
  splatUrls: string[];
  layers: Array<Jyx2TerrainLayerMeta | null>;
}

export interface Jyx2LightMeta {
  type: 'directional' | 'point' | 'spot' | string;
  color: string;
  intensity: number;
  range: number;
  castShadows?: boolean;
  shadowStrength?: number;
  position: { x: number; y: number; z: number };
  direction: { x: number; y: number; z: number };
}

export interface Jyx2SceneMeta {
  sceneName: string;
  isWorldMap: boolean;
  isBattle: boolean;
  bounds: {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
  };
  skybox: { baseUrl: string } | null;
  terrainSplat?: Jyx2TerrainSplatMeta | null;
  ambient: {
    sky: string;
    equator: string;
    ground: string;
    intensity: number;
    mode?: number;
  };
  fog: {
    enabled: boolean;
    color: string;
    density: number;
    start: number;
    end: number;
  };
  lights: Jyx2LightMeta[];
  camera: {
    offset: { x: number; y: number; z: number };
    fov: number;
  };
  playerScale?: number;
  playerSpeed?: number;
  spawns: Array<{ name: string; x: number; y: number; z: number; rotY: number }>;
  portals: Array<{
    name: string;
    label: string;
    transportTriggerName: string;
    extraCommand?: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    targetNodeNames?: string[];
    targetNodePaths?: string[];
  }>;
  events: Array<{
    name: string;
    eventIndex: number;
    nodePath?: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    halfExtents?: { x: number; z: number };
    interactiveEventId: string;
    useItemEventId: string;
    enterEventId: string;
    targetNodePaths?: string[];
  }>;
  chests?: Array<{
    id: string;
    nodePath: string;
    displayType: 'hide' | 'setOpened';
    prefabKey: string;
    isLock: boolean;
    x: number;
    y: number;
    z: number;
  }>;
  fixObjects?: Array<{
    flag: string;
    nodePath: string;
    worldPos: { x: number; y: number; z: number };
    worldRot: [number, number, number, number];
    localScale: { x: number; y: number; z: number };
  }>;
  dynamicMarkers?: Array<{
    path: string;
    name: string;
    x: number;
    y: number;
    z: number;
    rotY: number;
  }>;
  secretNavs?: Array<{
    path: string;
    isEnterSecret: boolean;
    x: number;
    y: number;
    z: number;
    radius: number;
  }>;
  boatSpawn?: {
    nodePath: string;
    x: number;
    y: number;
    z: number;
    rotY: number;
  } | null;
  battleCells: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  battleBoxes?: Array<{
    name: string;
    cells: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  }>;
  battleSpawns: Array<{ group?: string; name: string; x: number; y: number; z: number }>;
  navObstacles?: Jyx2NavObstacleMeta[];
  /**
   * Invisible overhead roof / shelter colliders (e.g. Unity `Roof` volumes with
   * MeshRenderer disabled and BoxCollider/SphereCollider enabled) that block
   * precipitation particles and weather ground decals inside interiors.
   */
  weatherBlockers?: Jyx2WeatherBlocker[];
  navMesh: { vertices: number[]; indices: number[]; areas?: number[] } | null;
}

export interface Jyx2WeatherBlocker {
  nodePath?: string;
  shape: 'box' | 'sphere';
  center: [number, number, number];
  /** Half-extents for `box` blockers in local axis frame `[hx, hy, hz]`. */
  halfExtents?: [number, number, number];
  /** Normalized XZ local X axis for rotated `box` blockers (defaults to `[1, 0]`). */
  axisX?: [number, number];
  /** Normalized XZ local Z axis for rotated `box` blockers (defaults to `[0, 1]`). */
  axisZ?: [number, number];
  /** Radius for `sphere` blockers (or XZ ellipse radii `radiusX` / `radiusZ` under non-uniform scale). */
  radius?: number;
  radiusX?: number;
  radiusZ?: number;
}

export interface Jyx2NavObstacleMeta {
  nodePath: string;
  shape: 'box' | 'capsule';
  carve: boolean;
  activeByDefault: boolean;
  center: [number, number, number];
  halfExtents: [number, number, number];
  axisX: [number, number];
  axisZ: [number, number];
}

export type CharacterClipKey =
  | 'idle'
  | 'walk'
  | 'run'
  | 'bigmap_idle1'
  | 'bigmap_idle2'
  | 'battle_idle'
  | 'attack'
  | 'sword_attack'
  | 'hit'
  | 'die'
  | 'use_item'
  | 'anqi'
  | 'laying'
  | 'stand_up'
  | 'stun'
  | 'maze_look'
  | 'look_around'
  | 'look_around_idle'
  | 'look_left'
  | 'turn_around'
  | 'faint'
  | 'drink'
  | 'search'
  | 'pull_sword'
  | 'story';

export interface PlayClipOptions {
  timeScale?: number;
  startTime?: number;
  fadeDuration?: number;
  forceRestart?: boolean;
  clampWhenFinished?: boolean;
  endHold?: number;
}

export interface AnimatedCharacterHandle {
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  ringMesh: THREE.Mesh;
  contactShadow: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<CharacterClipKey, THREE.AnimationAction>>;
  currentAnim: string;
  equipBattleSkill?: (
    modId: string,
    id?: string,
    name?: string,
    motion?: Partial<Record<'idle' | 'move' | 'attack' | 'hurt' | 'stun', number>>,
    customMotionClips?: Partial<Record<'idle' | 'move' | 'attack' | 'hurt' | 'stun', string>>
  ) => boolean;
  bindStoryController?: (path: string) => { loop: boolean; duration: number } | undefined;
  setLocomotion?: (sprinting: boolean, speedRatio: number, turnAmount: number) => void;
  modelUrl?: string;
  mountWeapon?: (
    weaponCode?: number | null,
    opts?: { roleName?: string; characterId?: string; modelUrl?: string; category?: SkillCategory }
  ) => Promise<void>;
  unmountWeapon?: () => void;
  getMountedWeaponCode?: () => number;
  setTimeScale: (scale: number) => void;
  /** Lists available animation clip names (standard motion keys + raw GLB clip names). */
  listAnimations?: () => string[];
  /** Applies an optional default idle/action animation clip (`'none'` holds frame 0; empty resets to `'idle'`). */
  setIdleAnimation?: (clipName?: string) => void;
  triggerHitFlash: (colorHex?: number, duration?: number) => void;
  play: (
    name: CharacterClipKey,
    loopOnce?: boolean,
    onFinished?: () => void,
    opts?: PlayClipOptions
  ) => void;
  setSpringConfig?: (
    springBones?: import('../../core/schema/modSchema').SpringBoneConfig[],
    springColliders?: import('../../core/schema/modSchema').SpringColliderConfig[]
  ) => void;
  resetSpringBones?: () => void;
  update: (dt: number, windStrength?: number) => void;
}
