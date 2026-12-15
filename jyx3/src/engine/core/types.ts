import type * as THREE from 'three';
import type { GridCoord } from '../../core/battle/battleEngine';
import type { SceneTheme, SkillCategory, SkillVfxStyle } from '../../core/schema/modSchema';

export type EngineMode = 'explore' | 'battle' | 'editor';
export type RendererMode = EngineMode;
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'extreme';
export type ViewportMode = 'topdown' | 'topdown_close' | 'follow';
export type EditorEntityKind = 'prop' | 'npc' | 'chest' | 'portal' | 'trigger';

export interface SelectedEditorTarget {
  kind: EditorEntityKind;
  id: string;
}

export interface ScreenLabelItem {
  id: string;
  x: number;
  y: number;
  title: string;
  subtitle?: string;
  kind: 'npc' | 'chest' | 'portal' | 'unit';
  hpPct?: number;
  mpPct?: number;
  team?: 'player' | 'enemy';
  active?: boolean;
  hovered?: boolean;
  poison?: number;
}

export interface SceneAtmosphereOverrides {
  theme?: SceneTheme;
  sunElevation?: number;
  sunAzimuth?: number;
  exposure?: number;
  bloomStrength?: number;
  fogDensity?: number;
  windStrength?: number;
}

export interface BattleGridOverlayState {
  reachable: GridCoord[];
  castable: GridCoord[];
  affected: GridCoord[];
  hoverCell: GridCoord | null;
}

export interface BattleVfxRequest {
  style: SkillVfxStyle | string;
  category?: SkillCategory;
  fromCell?: GridCoord;
  cells: GridCoord[];
  attackerUnitId?: string;
  targetUnitIds?: string[];
}

export interface CharacterCatalogEntry {
  id: string;
  name: string;
  modelStyle: string;
  gltfUrl?: string;
}

export interface WuxiaEngineCallbacks {
  onPlayerMove?: (pos: { x: number; y: number; z: number; rotY: number }) => void;
  onNearInteractable?: (
    target: {
      kind: 'npc' | 'chest' | 'portal';
      id: string;
      label: string;
      hasInteractive?: boolean;
      hasUseItem?: boolean;
    } | null
  ) => void;
  onInteractClick?: (target: { kind: 'npc' | 'chest' | 'portal'; id: string }) => void;
  onTriggerEnter?: (triggerId: string) => void;
  onBattleCellHover?: (coord: GridCoord | null) => void;
  onBattleCellClick?: (coord: GridCoord) => void;
  onBattleRightClick?: () => void;
  onEditorSelect?: (target: SelectedEditorTarget | null) => void;
  onEditorTransform?: (
    target: SelectedEditorTarget,
    position: { x: number; y: number; z: number },
    rotation: { x: number; y: number; z: number },
    scale: { x: number; y: number; z: number }
  ) => void;
  onEditorPlaceAt?: (pos: { x: number; y: number; z: number }) => void;
  onEditorPaintCell?: (coord: GridCoord) => void;
  onScreenLabels?: (labels: ScreenLabelItem[]) => void;
  onSceneLoading?: (loading: boolean, sceneName?: string) => void;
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
    x: number;
    y: number;
    z: number;
    radius: number;
    targetNodeNames?: string[];
  }>;
  events: Array<{
    name: string;
    eventIndex: number;
    x: number;
    y: number;
    z: number;
    radius: number;
    interactiveEventId: string;
    useItemEventId: string;
    enterEventId: string;
    targetNodePaths?: string[];
  }>;
  battleCells: Array<{ gx: number; gz: number; x: number; y: number; z: number }>;
  battleSpawns: Array<{ name: string; x: number; y: number; z: number }>;
  navMesh: { vertices: number[]; indices: number[] } | null;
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
  | 'pull_sword';

export interface PlayClipOptions {
  timeScale?: number;
  startTime?: number;
  fadeDuration?: number;
  forceRestart?: boolean;
  clampWhenFinished?: boolean;
}

export interface AnimatedCharacterHandle {
  group: THREE.Group;
  modelRoot: THREE.Object3D;
  ringMesh: THREE.Mesh;
  contactShadow: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<CharacterClipKey, THREE.AnimationAction>>;
  currentAnim: string;
  setTimeScale: (scale: number) => void;
  triggerHitFlash: (colorHex?: number, duration?: number) => void;
  play: (
    name: CharacterClipKey,
    loopOnce?: boolean,
    onFinished?: () => void,
    opts?: PlayClipOptions
  ) => void;
  update: (dt: number) => void;
}
