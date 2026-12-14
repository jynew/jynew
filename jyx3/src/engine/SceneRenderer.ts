import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  gridKey,
  gridToWorld,
  worldToGrid,
  type BattleState,
  type GridCoord,
} from '../core/battle/battleEngine';
import type {
  GridCellType,
  SceneDef,
  SceneTheme,
  SkillDef,
} from '../core/schema/modSchema';
import {
  applyJyx2MaterialOverrides,
} from './jyx2Materials';
import {
  buildNavMeshIndex,
  fetchSceneMeta,
  loadAnimatedCharacterGltf,
  loadJyx2SceneGlb,
  loadSkyboxCubemap,
  sampleNavMeshAt,
  type AnimatedCharacterHandle,
  type Jyx2SceneMeta,
  type NavMeshIndex,
} from './jyx2SceneLoader';
import {
  createBedMesh,
  createCharacterRig,
  createChestMesh,
  createPortalMesh,
  createPropMesh,
  createSteleMesh,
  createTriggerMarkerMesh,
  loadGltfModel,
  type CharacterRig,
} from './proceduralModels';
import { getSkyHorizonTexture, getTerrainTexture } from './wuxiaTextures';

export type RendererMode = 'explore' | 'battle' | 'editor';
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
  poison?: number;
}

export interface BattleGridOverlayState {
  reachable: GridCoord[];
  castable: GridCoord[];
  affected: GridCoord[];
  hoverCell: GridCoord | null;
}

export interface RendererCallbacks {
  onPlayerMove?: (pos: { x: number; y: number; z: number; rotY: number }) => void;
  onNearInteractable?: (
    target: { kind: 'npc' | 'chest' | 'portal'; id: string; label: string; hasUseItem?: boolean } | null
  ) => void;
  onInteractClick?: (target: { kind: 'npc' | 'chest' | 'portal'; id: string }) => void;
  onTriggerEnter?: (triggerId: string) => void;
  onBattleCellHover?: (coord: GridCoord | null) => void;
  onBattleCellClick?: (coord: GridCoord) => void;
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

const THEME_FOG: Record<SceneTheme, string> = {
  village: '#2d3b32',
  bamboo: '#1d3025',
  manor: '#28333f',
  world: '#2a3d42',
  altar: '#191024',
  snow: '#8da4b5',
  night_inn: '#241c17',
};

interface ActiveVfx {
  mesh: THREE.Object3D;
  age: number;
  duration: number;
  update: (t: number) => void;
}

export class SceneRenderer {
  private container: HTMLElement;
  private callbacks: RendererCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private orbitControls: OrbitControls;
  private transformControls: TransformControls;
  private transformHelper: THREE.Object3D;
  private selectionBox: THREE.BoxHelper | null = null;

  private raycaster = new THREE.Raycaster();
  private floorRaycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private clock = new THREE.Clock();
  private rafId: number | null = null;
  private disposed = false;

  private mode: RendererMode = 'explore';
  private currentSceneDef: SceneDef | null = null;
  private loadSeq = 0;

  // Lights managed dynamically per loaded Unity scene
  private lightGroup = new THREE.Group();
  private primarySun: THREE.DirectionalLight | null = null;
  private primarySunOffset = new THREE.Vector3(20, 32, 18);
  private worldGroup = new THREE.Group();
  private glbSceneRoot: THREE.Object3D | null = null;
  private sceneMixer: THREE.AnimationMixer | null = null;
  private glbWaterMaterials: THREE.Material[] = [];
  private glbNodeByPath = new Map<string, THREE.Object3D>();
  private navMeshIndex: NavMeshIndex | null = null;
  private playerWasOnNavMesh = false;
  private playerPointLight: THREE.PointLight | null = null;

  private groundMesh: THREE.Mesh | null = null;
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private entityObjects = new Map<string, { kind: EditorEntityKind; id: string; obj: THREE.Object3D }>();
  private entityTargetPaths = new Map<string, string[]>();
  private pickableMeshes: THREE.Object3D[] = [];
  private interactProxyRings: THREE.Mesh[] = [];
  private chestLids = new Map<string, THREE.Object3D>();
  private portalsList: Array<{ id: string; obj: THREE.Object3D }> = [];
  private editorOnlyGrid: THREE.GridHelper | null = null;
  private battleBlockTextures: {
    blue: THREE.Texture;
    red: THREE.Texture;
    green: THREE.Texture;
  } | null = null;

  // Player & Animated GLTF Characters
  private playerRig: CharacterRig | null = null;
  private playerGltf: AnimatedCharacterHandle | null = null;
  private npcGltfHandles: AnimatedCharacterHandle[] = [];
  private playerPos = new THREE.Vector3(0, 0, 8);
  private playerRotY = Math.PI;
  private targetPlayerRotY = Math.PI;
  private playerScale = 1.0;
  private playerSpeed = 7.5;
  private bigMapIdleTimer = 0;
  private playingBigMapIdle = false;
  private moveTarget: THREE.Vector3 | null = null;
  private moveMarker: THREE.Mesh | null = null;
  private keysPressed = new Set<string>();
  private virtualInput = { x: 0, y: 0 };
  private cameraDistance = 14.6;
  private cameraYaw = Math.atan2(-7, 8);
  private cameraElevation = Math.atan2(10, Math.hypot(-7, 8));
  private rightDragging = false;
  private lastDragX = 0;

  // Battle visuals (including real Jyx2Battle_X.glb backdrop & animated fighters)
  private battleGroup = new THREE.Group();
  private battleBackdropGroup = new THREE.Group();
  private battleSceneUrlLoaded: string | null = null;
  private battleLoadSeq = 0;
  private battleUnitRigs = new Map<
    string,
    {
      rig: CharacterRig;
      gltf?: AnimatedCharacterHandle;
      targetPos: THREE.Vector3;
      team: 'player' | 'enemy';
      name: string;
      hpPct: number;
      mpPct: number;
      poison: number;
      active: boolean;
    }
  >();
  private battleGridTiles = new Map<string, THREE.Mesh>();
  private battleState: BattleState | null = null;
  private battleOverlay: BattleGridOverlayState = {
    reachable: [],
    castable: [],
    affected: [],
    hoverCell: null,
  };
  private vfxList: ActiveVfx[] = [];
  private particles: THREE.Points | null = null;

  // Editor state
  private editorPaintActive = false;
  private editorPlaceActive = false;
  private editorGridGroup = new THREE.Group();
  private editorSelected: SelectedEditorTarget | null = null;
  private isPointerDown = false;

  // Game state mirrors
  private openedChests = new Set<string>();
  private hiddenEntities = new Set<string>();
  private triggeredOnce = new Set<string>();
  private nearCooldown = 0;
  private labelTick = 0;
  private characterNames = new Map<
    string,
    { name: string; modelStyle: string; gltfUrl?: string }
  >();

  constructor(container: HTMLElement, callbacks: RendererCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1c262b');

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(46, w / h, 0.2, 900);
    this.camera.position.set(0, 12, 18);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.container.appendChild(this.renderer.domElement);

    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.maxPolarAngle = Math.PI * 0.47;
    this.orbitControls.minDistance = 4;
    this.orbitControls.maxDistance = 120;
    this.orbitControls.enabled = false;

    this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
    this.transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean((event as unknown as { value: boolean }).value);
      this.orbitControls.enabled = !dragging && this.mode === 'editor';
      if (!dragging && this.editorSelected) {
        this.emitEditorTransform(this.editorSelected);
      }
    });
    this.transformHelper = this.transformControls.getHelper();
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    this.scene.add(this.lightGroup);
    this.scene.add(this.worldGroup);
    this.battleGroup.add(this.battleBackdropGroup);
    this.scene.add(this.battleGroup);
    this.scene.add(this.editorGridGroup);

    this.applyDefaultLights();
    this.bindEvents();
    this.startLoop();
  }

  private applyDefaultLights(): void {
    this.lightGroup.clear();
    this.primarySun = null;
    const hemi = new THREE.HemisphereLight(0xf3efe4, 0x3b443b, 0.95);
    this.lightGroup.add(hemi);

    const dir = new THREE.DirectionalLight(0xfff1d2, 1.35);
    this.primarySunOffset.set(20, 32, 18);
    dir.position.copy(this.primarySunOffset);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 140;
    const d = 44;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    this.lightGroup.add(dir);
    this.lightGroup.add(dir.target);
    this.primarySun = dir;
  }

  private applyUnityLights(meta: Jyx2SceneMeta): void {
    this.lightGroup.clear();
    this.primarySun = null;

    const skyRaw = new THREE.Color(meta.ambient?.sky || '#657082');
    // Lift very dark Unity ambientSkyColor slightly while preserving its hue
    const sky = skyRaw.clone().lerp(new THREE.Color('#9aa6ba'), 0.35);
    const groundRaw = new THREE.Color(meta.ambient?.ground || '#3b352c');
    const ground = groundRaw.clone().lerp(new THREE.Color('#6b6154'), 0.45);
    const ambientIntensity = Math.max(0.45, Math.min(0.8, (meta.ambient?.intensity ?? 1) * 0.52));

    const amb = new THREE.AmbientLight(sky, ambientIntensity);
    this.lightGroup.add(amb);

    const hemi = new THREE.HemisphereLight(sky, ground, 0.28);
    this.lightGroup.add(hemi);

    const dirLights = (meta.lights || []).filter((l) => l.type === 'directional');
    // Pick the real shadow-casting sun light (prefer castShadows === true, fallback highest intensity)
    const primaryMeta =
      dirLights.find((l) => l.castShadows === true) ??
      dirLights.reduce<typeof dirLights[number] | undefined>(
        (best, cur) => (!best || cur.intensity > best.intensity ? cur : best),
        undefined
      );

    for (const l of meta.lights || []) {
      if (l.type === 'directional') {
        const scaledIntensity = Math.min(1.45, Math.max(0.28, l.intensity * 0.72));
        const dl = new THREE.DirectionalLight(l.color || '#fff1d2', scaledIntensity);
        const dirVec = new THREE.Vector3(l.direction.x, l.direction.y, l.direction.z);
        if (dirVec.lengthSq() < 1e-4) dirVec.set(0.4, -0.8, 0.4);
        dirVec.normalize().negate().multiplyScalar(48);
        dl.position.copy(dirVec);

        if (l === primaryMeta) {
          dl.castShadow = true;
          dl.shadow.mapSize.set(2048, 2048);
          dl.shadow.bias = -0.0005;
          dl.shadow.normalBias = 0.045;
          dl.shadow.radius = 2.5;
          dl.shadow.camera.near = 1;
          dl.shadow.camera.far = 160;
          const d = 44;
          dl.shadow.camera.left = -d;
          dl.shadow.camera.right = d;
          dl.shadow.camera.top = d;
          dl.shadow.camera.bottom = -d;
          this.primarySun = dl;
          this.primarySunOffset.copy(dirVec);
          this.lightGroup.add(dl.target);
        }
        this.lightGroup.add(dl);
      } else if (l.type === 'point') {
        const pl = new THREE.PointLight(
          l.color || '#ffa45e',
          Math.min(3.5, l.intensity * 0.85),
          Math.max(4, l.range * 1.6),
          1.4
        );
        pl.position.set(l.position.x, l.position.y, l.position.z);
        this.lightGroup.add(pl);
      }
    }

    if (!this.primarySun) {
      const sun = new THREE.DirectionalLight(0xfff1d2, 0.95);
      this.primarySunOffset.set(22, 34, 18);
      sun.position.copy(this.primarySunOffset);
      this.lightGroup.add(sun);
      this.lightGroup.add(sun.target);
      this.primarySun = sun;
    }
  }

  public setCharacterCatalog(
    chars: Array<{ id: string; name: string; modelStyle: string; gltfUrl?: string }>
  ): void {
    this.characterNames.clear();
    for (const c of chars) {
      this.characterNames.set(c.id, {
        name: c.name,
        modelStyle: c.modelStyle,
        gltfUrl: c.gltfUrl,
      });
    }
  }

  public setMode(mode: RendererMode): void {
    this.mode = mode;
    this.orbitControls.enabled = mode === 'editor';
    this.transformHelper.visible = mode === 'editor' && Boolean(this.editorSelected);
    this.battleGroup.visible = mode === 'battle';
    this.worldGroup.visible = mode !== 'battle';
    this.editorGridGroup.visible = mode === 'editor' && this.editorPaintActive;
    if (this.editorOnlyGrid) {
      this.editorOnlyGrid.visible = mode === 'editor';
    }
    if (this.playerRig) {
      this.playerRig.group.visible = mode === 'explore' && !this.playerGltf;
    }
    if (this.playerGltf) {
      this.playerGltf.group.visible = mode === 'explore';
    }
    if (this.selectionBox) {
      this.selectionBox.visible = mode === 'editor';
    }
    if (mode !== 'editor') {
      this.transformControls.detach();
    }
    for (const entry of this.entityObjects.values()) {
      if (entry.kind === 'trigger') {
        entry.obj.visible = mode === 'editor';
      }
    }
    for (const ring of this.interactProxyRings) {
      ring.visible = mode === 'editor';
    }
  }

  public setRuntimeFlags(opts: {
    openedChests: string[];
    hiddenEntities: string[];
    triggeredOnce: string[];
  }): void {
    this.openedChests = new Set(opts.openedChests);
    this.hiddenEntities = new Set(opts.hiddenEntities);
    this.triggeredOnce = new Set(opts.triggeredOnce);
    for (const [key, entry] of this.entityObjects.entries()) {
      if (entry.kind === 'npc') {
        const npcDef = this.currentSceneDef?.npcs.find((n) => n.id === entry.id);
        const hidden =
          this.hiddenEntities.has(entry.id) ||
          (npcDef?.hiddenByDefault && !this.hiddenEntities.has(`show:${entry.id}`));
        entry.obj.visible = this.mode === 'editor' ? true : !hidden;
        const paths = this.entityTargetPaths.get(key);
        if (paths) {
          for (const p of paths) {
            const realNode = this.glbNodeByPath.get(p);
            if (realNode) realNode.visible = this.mode === 'editor' ? true : !hidden;
          }
        }
      } else if (entry.kind === 'chest') {
        const lid = this.chestLids.get(key);
        if (lid) {
          lid.rotation.x = this.openedChests.has(entry.id) ? -Math.PI * 0.45 : 0;
        }
      }
    }
  }

  public setPlayerPosition(pos: { x: number; y: number; z: number; rotY?: number }): void {
    this.playerPos.set(pos.x, pos.y, pos.z);
    if (pos.rotY !== undefined) {
      this.playerRotY = pos.rotY;
      this.targetPlayerRotY = pos.rotY;
    }
    this.moveTarget = null;
    this.syncPlayerTransform();
  }

  private syncPlayerTransform(): void {
    if (this.playerRig) {
      this.playerRig.group.position.copy(this.playerPos);
      this.playerRig.group.rotation.y = this.playerRotY;
    }
    if (this.playerGltf) {
      this.playerGltf.group.position.copy(this.playerPos);
      this.playerGltf.group.rotation.y = this.playerRotY;
      this.playerGltf.group.scale.setScalar(this.playerScale);
    }
    if (this.playerPointLight) {
      this.playerPointLight.position.set(
        this.playerPos.x + Math.sin(this.playerRotY) * 0.37,
        this.playerPos.y + 1.34,
        this.playerPos.z + Math.cos(this.playerRotY) * 0.37
      );
    }
  }

  public setVirtualInput(x: number, y: number): void {
    this.virtualInput = { x, y };
  }

  public loadScene(
    sceneDef: SceneDef,
    protagonistStyle = 'hero',
    protagonistGltfUrl?: string
  ): void {
    const mySeq = ++this.loadSeq;
    this.currentSceneDef = sceneDef;
    this.clearWorld();

    const size = sceneDef.groundSize || 64;
    this.cameraYaw = Math.atan2(-7, 8);
    this.cameraElevation = Math.atan2(10, Math.hypot(-7, 8));
    this.cameraDistance = sceneDef.isWorldMap ? 14.3 : 14.6;
    this.playerScale = sceneDef.isWorldMap ? 0.7 : 1.0;
    this.playerSpeed = sceneDef.isWorldMap ? 11.5 : 7.5;
    this.bigMapIdleTimer = 0;
    this.playingBigMapIdle = false;
    this.targetPlayerRotY = sceneDef.spawnPoint.rotY ?? 0;
    const hasRealGlb = Boolean(sceneDef.sceneGltfUrl);

    if (!hasRealGlb) {
      // Custom MOD fallback scene without an exported Unity .glb
      const fogHex = sceneDef.fogColor || THEME_FOG[sceneDef.theme] || '#243038';
      const fogColor = new THREE.Color(fogHex);
      this.scene.background = fogColor;
      this.scene.fog = new THREE.FogExp2(
        fogColor.getHex(),
        sceneDef.isWorldMap ? 0.0048 : 0.0085
      );
      this.applyDefaultLights();

      const skyDome = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(150, size * 1.45), 24, 14),
        new THREE.MeshBasicMaterial({
          map: getSkyHorizonTexture(sceneDef.theme),
          side: THREE.BackSide,
          fog: false,
        })
      );
      this.worldGroup.add(skyDome);

      const groundGeo = new THREE.PlaneGeometry(size, size);
      const groundMat = new THREE.MeshStandardMaterial({
        map: getTerrainTexture(sceneDef.theme),
        roughness: 0.92,
        metalness: 0.02,
      });
      this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
      this.groundMesh.rotation.x = -Math.PI / 2;
      this.groundMesh.receiveShadow = true;
      this.worldGroup.add(this.groundMesh);
    } else {
      // Real 1:1 Unity scene .glb loading asynchronously
      this.scene.background = new THREE.Color('#27333d');
      this.scene.fog = null;
      this.callbacks.onSceneLoading?.(true, sceneDef.name);
      void this.attachRealUnityScene(sceneDef, mySeq);
    }

    // Editor-only alignment grid
    this.editorOnlyGrid = new THREE.GridHelper(size, Math.floor(size / 2), 0x78716c, 0x44403c);
    this.editorOnlyGrid.position.y = (sceneDef.spawnPoint.y || 0) + 0.03;
    this.editorOnlyGrid.visible = this.mode === 'editor';
    this.worldGroup.add(this.editorOnlyGrid);

    // Move target indicator
    this.moveMarker = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.42, 20),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.moveMarker.rotation.x = -Math.PI / 2;
    this.moveMarker.position.y = 0.06;
    this.moveMarker.visible = false;
    this.worldGroup.add(this.moveMarker);

    // Explicit props (always empty on imported 1:1 jyx2 scenes, or custom user props in Editor)
    for (const prop of sceneDef.props) {
      const obj = createPropMesh(prop.kind, prop.colorTint);
      obj.position.set(prop.position.x, prop.position.y, prop.position.z);
      obj.rotation.set(prop.rotation.x, prop.rotation.y, prop.rotation.z);
      obj.scale.set(prop.scale.x, prop.scale.y, prop.scale.z);
      this.registerEntity('prop', prop.id, obj);

      if (prop.gltfUrl) {
        void loadGltfModel(prop.gltfUrl)
          .then((gltfObj) => {
            if (this.disposed || this.loadSeq !== mySeq) return;
            obj.clear();
            obj.add(gltfObj);
          })
          .catch(() => {});
      }
    }

    // NPCs / Events / Beds / Objects
    for (const npc of sceneDef.npcs) {
      const info = this.characterNames.get(npc.characterId);
      const isBakedInGlb = hasRealGlb && Boolean(npc.targetNodePaths?.length);
      let obj: THREE.Object3D;

      if (isBakedInGlb) {
        obj = this.createInteractProxyRing(0x38bdf8, Math.min(1.1, npc.interactRadius * 0.45));
        this.entityTargetPaths.set(`npc:${npc.id}`, npc.targetNodePaths ?? []);
      } else if (npc.entityKind === 'bed') {
        obj = createBedMesh();
      } else if (npc.entityKind === 'object') {
        obj = createSteleMesh();
      } else {
        const rig = createCharacterRig(info?.modelStyle ?? 'hero', 0x38bdf8);
        obj = rig.group;
        if (info?.gltfUrl) {
          const charGltfUrl = info.gltfUrl;
          void loadAnimatedCharacterGltf(charGltfUrl, 0x38bdf8)
            .then((handle) => {
              if (this.disposed || this.loadSeq !== mySeq) return;
              obj.clear();
              obj.add(handle.group);
              this.npcGltfHandles.push(handle);
            })
            .catch(() => {});
        }
      }

      obj.position.set(npc.position.x, npc.position.y, npc.position.z);
      obj.rotation.y = npc.rotY;
      this.registerEntity('npc', npc.id, obj);
    }

    // Chests
    for (const chest of sceneDef.chests) {
      let group: THREE.Object3D;
      if (hasRealGlb && chest.targetNodePaths?.length) {
        group = this.createInteractProxyRing(0xf59e0b, 0.85);
        this.entityTargetPaths.set(`chest:${chest.id}`, chest.targetNodePaths);
      } else {
        const created = createChestMesh(this.openedChests.has(chest.id));
        group = created.group;
        this.chestLids.set(`chest:${chest.id}`, created.lid);
      }
      group.position.set(chest.position.x, chest.position.y, chest.position.z);
      group.rotation.y = chest.rotY;
      this.registerEntity('chest', chest.id, group);
    }

    // Portals (unobtrusive ground marker ring on real 1:1 GLB scenes, classic portal on custom scenes)
    for (const portal of sceneDef.portals) {
      const mesh = hasRealGlb
        ? this.createInteractProxyRing(0x22d3ee, Math.min(1.3, portal.radius * 0.45))
        : createPortalMesh();
      mesh.position.set(portal.position.x, portal.position.y, portal.position.z);
      if (!hasRealGlb) {
        this.portalsList.push({ id: portal.id, obj: mesh });
      }
      this.registerEntity('portal', portal.id, mesh);
    }

    // Triggers (visible in editor mode)
    for (const trig of sceneDef.triggers) {
      const mesh = createTriggerMarkerMesh(trig.radius);
      mesh.position.set(trig.position.x, trig.position.y, trig.position.z);
      mesh.visible = this.mode === 'editor';
      this.registerEntity('trigger', trig.id, mesh);
    }

    // Protagonist (load real Zhujue.glb when available; lightweight proxy until resolved)
    this.playerPos.set(
      sceneDef.spawnPoint.x,
      sceneDef.spawnPoint.y,
      sceneDef.spawnPoint.z
    );
    this.playerRotY = sceneDef.spawnPoint.rotY ?? 0;

    this.playerRig = createCharacterRig(protagonistStyle, 0xf59e0b);
    this.playerRig.group.position.copy(this.playerPos);
    this.playerRig.group.rotation.y = this.playerRotY;
    this.playerRig.group.visible = this.mode === 'explore' && !protagonistGltfUrl;
    this.worldGroup.add(this.playerRig.group);

    if (protagonistGltfUrl) {
      void loadAnimatedCharacterGltf(protagonistGltfUrl, 0xf59e0b)
        .then((handle) => {
          if (this.disposed || this.loadSeq !== mySeq) return;
          this.playerGltf = handle;
          handle.group.position.copy(this.playerPos);
          handle.group.rotation.y = this.playerRotY;
          handle.group.visible = this.mode === 'explore';
          this.worldGroup.add(handle.group);
          if (this.playerRig) this.playerRig.group.visible = false;
        })
        .catch(() => {
          if (this.playerRig) this.playerRig.group.visible = this.mode === 'explore';
        });
    }

    if (this.mode === 'editor') {
      const sp = sceneDef.spawnPoint;
      this.orbitControls.target.set(sp.x, sp.y + 1, sp.z);
      this.camera.position.set(sp.x - 16, sp.y + 22, sp.z + 20);
      this.orbitControls.update();
    } else {
      const horiz = Math.cos(this.cameraElevation) * this.cameraDistance;
      const vert = Math.sin(this.cameraElevation) * this.cameraDistance;
      this.camera.position.set(
        this.playerPos.x + Math.sin(this.cameraYaw) * horiz,
        this.playerPos.y + vert,
        this.playerPos.z + Math.cos(this.cameraYaw) * horiz
      );
      this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z);
    }
    this.rebuildEditorGrid();
  }

  private async attachRealUnityScene(sceneDef: SceneDef, seq: number): Promise<void> {
    if (!sceneDef.sceneGltfUrl) return;
    try {
      const [gltf, meta] = await Promise.all([
        loadJyx2SceneGlb(sceneDef.sceneGltfUrl),
        sceneDef.sceneMetaUrl ? fetchSceneMeta(sceneDef.sceneMetaUrl) : Promise.resolve(null),
      ]);

      if (this.disposed || this.loadSeq !== seq) return;

      const root = gltf.scene;
      this.glbSceneRoot = root;
      this.glbWaterMaterials = [];
      this.glbNodeByPath.clear();

      root.traverse((obj) => {
        // Record full path matching Unity GetTransformPath (excluding empty wrapper if present)
        const parts: string[] = [];
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== root) {
          if (cur.name) parts.unshift(cur.name);
          cur = cur.parent;
        }
        if (parts.length > 0) {
          const pathStr = parts.join('/');
          this.glbNodeByPath.set(pathStr, obj);
        }

        if (obj.userData?.hiddenByDefault) {
          obj.visible = this.mode === 'editor';
        }
      });

      applyJyx2MaterialOverrides(root, {
        defaultShader: 'static',
        terrainSplat: meta?.terrainSplat,
        waterMaterialsOut: this.glbWaterMaterials,
      });

      this.worldGroup.add(root);

      // Start all scene-embedded skinned NPC animations (sitting, idle breathing, etc.) with staggered phases
      if (gltf.animations && gltf.animations.length > 0) {
        this.sceneMixer = new THREE.AnimationMixer(root);
        gltf.animations.forEach((clip, idx) => {
          const action = this.sceneMixer!.clipAction(clip);
          action.setLoop(THREE.LoopRepeat, Infinity);
          action.time = (idx * 0.43) % Math.max(0.1, clip.duration);
          action.play();
        });
      }

      if (meta) {
        this.applyUnityLights(meta);

        // Attach subtle warm PlayerPointLight matching Assets/Prefabs/PlayerPointLight.prefab in dim/indoor scenes
        if (sceneDef.theme === 'night_inn' || sceneDef.theme === 'altar' || !sceneDef.isWorldMap) {
          const ppl = new THREE.PointLight(0xffc794, sceneDef.theme === 'night_inn' || sceneDef.theme === 'altar' ? 1.4 : 0.75, 4.2, 1.5);
          this.worldGroup.add(ppl);
          this.playerPointLight = ppl;
        }

        if (meta.skybox?.baseUrl) {
          this.scene.background = loadSkyboxCubemap(meta.skybox.baseUrl);
        } else {
          const isOutdoor =
            sceneDef.theme !== 'altar' &&
            sceneDef.theme !== 'night_inn' &&
            !sceneDef.name.includes('山洞') &&
            !sceneDef.name.includes('地牢') &&
            !sceneDef.name.includes('古墓');
          this.scene.background = isOutdoor
            ? loadSkyboxCubemap('/assets/jyx2-3d/skyboxes/Cartoon_FluffyBlueSky')
            : new THREE.Color(meta.ambient?.sky || '#1b222c');
        }

        if (meta.fog?.enabled && meta.fog.density > 0) {
          this.scene.fog = new THREE.FogExp2(
            new THREE.Color(meta.fog.color || '#808080').getHex(),
            Math.min(0.02, meta.fog.density)
          );
        }

        this.navMeshIndex = buildNavMeshIndex(meta.navMesh, 8);
        if (this.navMeshIndex.tris.length > 0) {
          const navCheck = sampleNavMeshAt(
            this.navMeshIndex,
            this.playerPos.x,
            this.playerPos.z,
            this.playerPos.y
          );
          this.playerWasOnNavMesh = navCheck.inside;
          if (navCheck.inside) {
            this.playerPos.y = navCheck.y;
            this.syncPlayerTransform();
          }
        }

        if (typeof meta.playerScale === 'number' && meta.playerScale > 0.1) {
          this.playerScale = meta.playerScale;
        }
        if (typeof meta.playerSpeed === 'number' && meta.playerSpeed > 0.5) {
          this.playerSpeed = sceneDef.isWorldMap ? Math.max(meta.playerSpeed, 11.5) : meta.playerSpeed;
        }
        if (meta.camera && this.mode === 'explore') {
          if (typeof meta.camera.fov === 'number' && meta.camera.fov > 20) {
            this.camera.fov = meta.camera.fov;
            this.camera.updateProjectionMatrix();
          }
          const o = meta.camera.offset;
          if (o) {
            this.cameraDistance = Math.hypot(o.x, o.y, o.z);
            this.cameraYaw = Math.atan2(o.x, o.z);
            this.cameraElevation = Math.atan2(o.y, Math.max(0.01, Math.hypot(o.x, o.z)));
            const horiz = Math.cos(this.cameraElevation) * this.cameraDistance;
            const vert = Math.sin(this.cameraElevation) * this.cameraDistance;
            this.camera.position.set(
              this.playerPos.x + Math.sin(this.cameraYaw) * horiz,
              this.playerPos.y + vert,
              this.playerPos.z + Math.cos(this.cameraYaw) * horiz
            );
            this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z);
          }
        }
      }

      // Snap ground height of player cleanly on actual GLB floor
      const floorY = this.sampleGlbFloor(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (floorY !== null && Math.abs(floorY - this.playerPos.y) < 3.5) {
        this.playerPos.y = floorY;
        this.syncPlayerTransform();
      }

      // Re-apply runtime hidden state onto newly mounted GLB nodes
      this.setRuntimeFlags({
        openedChests: Array.from(this.openedChests),
        hiddenEntities: Array.from(this.hiddenEntities),
        triggeredOnce: Array.from(this.triggeredOnce),
      });
    } catch (err) {
      console.warn(`[SceneRenderer] Failed loading 1:1 scene ${sceneDef.sceneGltfUrl}:`, err);
    } finally {
      if (!this.disposed && this.loadSeq === seq) {
        this.callbacks.onSceneLoading?.(false);
      }
    }
  }

  private createInteractProxyRing(colorHex: number, radius: number): THREE.Group {
    const g = new THREE.Group();
    const collider = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(0.6, radius), Math.max(0.6, radius), 2.2, 10),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    collider.position.y = 1.1;
    g.add(collider);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.38, radius * 0.65), Math.max(0.55, radius * 0.9), 20),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    // Hidden in clean play mode so scenes match original jyx2; shown in editor mode
    ring.visible = this.mode === 'editor';
    this.interactProxyRings.push(ring);
    g.add(ring);
    return g;
  }

  private sampleGlbFloor(x: number, refY: number, z: number): number | null {
    const target = this.mode === 'battle' && this.battleBackdropGroup.children.length > 0
      ? this.battleBackdropGroup
      : this.glbSceneRoot;
    if (!target) return null;
    this.floorRaycaster.set(new THREE.Vector3(x, refY + 4.5, z), new THREE.Vector3(0, -1, 0));
    const hits = this.floorRaycaster.intersectObject(target, true);
    for (const h of hits) {
      if (Math.abs(h.point.y - refY) <= 4.0) {
        return h.point.y;
      }
    }
    return hits.length > 0 ? hits[0].point.y : null;
  }

  private registerEntity(kind: EditorEntityKind, id: string, obj: THREE.Object3D): void {
    obj.userData = { entityKind: kind, entityId: id };
    obj.traverse((child) => {
      child.userData = { entityKind: kind, entityId: id };
    });
    this.worldGroup.add(obj);
    this.entityObjects.set(`${kind}:${id}`, { kind, id, obj });
    this.pickableMeshes.push(obj);
  }

  private clearWorld(): void {
    this.transformControls.detach();
    this.transformHelper.visible = false;
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox.dispose();
      this.selectionBox = null;
    }
    if (this.sceneMixer) {
      this.sceneMixer.stopAllAction();
      this.sceneMixer = null;
    }
    this.playerPointLight = null;
    this.entityObjects.clear();
    this.entityTargetPaths.clear();
    this.glbNodeByPath.clear();
    this.glbSceneRoot = null;
    this.glbWaterMaterials = [];
    this.navMeshIndex = null;
    this.playerWasOnNavMesh = false;
    this.pickableMeshes = [];
    this.interactProxyRings = [];
    this.chestLids.clear();
    this.portalsList = [];
    this.editorOnlyGrid = null;
    this.npcGltfHandles = [];
    this.disposeGroupChildren(this.worldGroup);
    this.playerRig = null;
    this.playerGltf = null;
    this.particles = null;
    this.groundMesh = null;
  }

  private disposeGroupChildren(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) {
            m.material.forEach((mt) => mt.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
    }
  }

  // ===== BATTLE MODE METHODS =====

  public async setBattleSceneAssets(gltfUrl?: string, metaUrl?: string): Promise<void> {
    const seq = ++this.battleLoadSeq;
    if (!gltfUrl) {
      this.battleSceneUrlLoaded = null;
      this.disposeGroupChildren(this.battleBackdropGroup);
      return;
    }
    if (this.battleSceneUrlLoaded === gltfUrl) return;

    this.disposeGroupChildren(this.battleBackdropGroup);
    this.battleSceneUrlLoaded = gltfUrl;
    this.callbacks.onSceneLoading?.(true, '战场载入');
    try {
      const [gltf, meta] = await Promise.all([
        loadJyx2SceneGlb(gltfUrl),
        metaUrl ? fetchSceneMeta(metaUrl) : Promise.resolve(null),
      ]);
      if (this.disposed || this.battleLoadSeq !== seq) return;

      const bRoot = gltf.scene;
      applyJyx2MaterialOverrides(bRoot, {
        defaultShader: 'static',
        terrainSplat: meta?.terrainSplat,
      });

      // Align exported Jyx2Battle_X arena center neatly with current battle grid center
      if (this.battleState) {
        const grid = this.battleState.grid;
        const gcx = grid.originX + (grid.cols * grid.cellSize) / 2;
        const gcz = grid.originZ + (grid.rows * grid.cellSize) / 2;
        let ax = 0, ay = 0, az = 0;
        if (meta && meta.battleCells.length > 0) {
          for (const c of meta.battleCells) {
            ax += c.x;
            ay += c.y;
            az += c.z;
          }
          ax /= meta.battleCells.length;
          ay /= meta.battleCells.length;
          az /= meta.battleCells.length;
        }
        bRoot.position.set(gcx - ax, -ay, gcz - az);
      }

      if (meta) {
        this.applyUnityLights(meta);
        if (meta.skybox?.baseUrl) {
          this.scene.background = loadSkyboxCubemap(meta.skybox.baseUrl);
        }
      }
      this.battleBackdropGroup.add(bRoot);
    } catch (err) {
      console.warn(`[SceneRenderer] Failed battle GLB ${gltfUrl}:`, err);
    } finally {
      if (!this.disposed && this.battleLoadSeq === seq) {
        this.callbacks.onSceneLoading?.(false);
      }
    }
  }

  public syncBattle(state: BattleState | null, overlay?: BattleGridOverlayState): void {
    this.battleState = state;
    if (overlay) this.battleOverlay = overlay;
    if (!state) {
      this.battleSceneUrlLoaded = null;
      this.disposeGroupChildren(this.battleBackdropGroup);
      for (const child of [...this.battleGroup.children]) {
        if (child !== this.battleBackdropGroup) this.battleGroup.remove(child);
      }
      this.battleGridTiles.clear();
      this.battleUnitRigs.clear();
      return;
    }

    if (this.battleGridTiles.size !== state.grid.cols * state.grid.rows) {
      for (const child of [...this.battleGroup.children]) {
        if (child !== this.battleBackdropGroup) this.battleGroup.remove(child);
      }
      this.battleGridTiles.clear();
      this.battleUnitRigs.clear();

      const tileGeo = new THREE.PlaneGeometry(state.grid.cellSize * 0.9, state.grid.cellSize * 0.9);
      for (let r = 0; r < state.grid.rows; r++) {
        for (let c = 0; c < state.grid.cols; c++) {
          const mat = new THREE.MeshBasicMaterial({
            color: 0x334155,
            transparent: true,
            opacity: 0.25,
            side: THREE.DoubleSide,
          });
          const mesh = new THREE.Mesh(tileGeo, mat);
          mesh.rotation.x = -Math.PI / 2;
          const pos = gridToWorld(state.grid, { col: c, row: r });
          mesh.position.set(pos.x, 0.08, pos.z);
          mesh.userData = { battleCell: { col: c, row: r } };
          this.battleGroup.add(mesh);
          this.battleGridTiles.set(gridKey(c, r), mesh);
        }
      }

      const cx = state.grid.originX + (state.grid.cols * state.grid.cellSize) / 2;
      const cz = state.grid.originZ + (state.grid.rows * state.grid.cellSize) / 2;
      this.camera.position.set(cx, 17, cz + 17);
      this.camera.lookAt(cx, 0.5, cz);
    }

    const activeUnitId = state.turnOrder[state.activeUnitIndex];
    for (const unit of state.units) {
      const worldPos = gridToWorld(state.grid, { col: unit.col, row: unit.row });
      let entry = this.battleUnitRigs.get(unit.unitId);
      if (!entry) {
        const ringColor = unit.team === 'player' ? 0x38bdf8 : 0xef4444;
        const rig = createCharacterRig(unit.role.modelStyle, ringColor);
        rig.group.position.set(worldPos.x, 0, worldPos.z);
        rig.group.rotation.y = unit.facingRotY;
        this.battleGroup.add(rig.group);
        entry = {
          rig,
          targetPos: new THREE.Vector3(worldPos.x, 0, worldPos.z),
          team: unit.team,
          name: unit.role.name,
          hpPct: unit.role.hp / Math.max(1, unit.role.maxHp),
          mpPct: unit.role.mp / Math.max(1, unit.role.maxMp),
          poison: unit.role.poison,
          active: unit.unitId === activeUnitId,
        };
        this.battleUnitRigs.set(unit.unitId, entry);

        const charGltf = this.characterNames.get(unit.role.characterId)?.gltfUrl;
        if (charGltf) {
          const targetEntry = entry;
          void loadAnimatedCharacterGltf(charGltf, ringColor)
            .then((handle) => {
              if (this.disposed || this.battleState?.battleId !== state.battleId) return;
              targetEntry.rig.group.clear();
              targetEntry.rig.group.add(handle.group);
              handle.ringMesh.visible = true;
              targetEntry.rig.ringMesh = handle.ringMesh;
              targetEntry.gltf = handle;
            })
            .catch(() => {});
        }
      } else {
        entry.targetPos.set(worldPos.x, 0, worldPos.z);
        entry.rig.group.rotation.y = unit.facingRotY;
        entry.hpPct = unit.role.hp / Math.max(1, unit.role.maxHp);
        entry.mpPct = unit.role.mp / Math.max(1, unit.role.maxMp);
        entry.poison = unit.role.poison;
        entry.active = unit.unitId === activeUnitId;
      }
      entry.rig.group.visible = unit.alive;
      const ringMat = entry.rig.ringMesh.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(
        unit.unitId === activeUnitId
          ? 0xfacc15
          : unit.team === 'player'
            ? 0x38bdf8
            : 0xef4444
      );
      ringMat.opacity = unit.unitId === activeUnitId ? 0.95 : 0.65;
    }

    this.refreshBattleTileColors();
  }

  public updateBattleOverlay(overlay: BattleGridOverlayState): void {
    this.battleOverlay = overlay;
    this.refreshBattleTileColors();
  }

  private ensureBattleBlockTextures(): {
    blue: THREE.Texture;
    red: THREE.Texture;
    green: THREE.Texture;
  } {
    if (this.battleBlockTextures) return this.battleBlockTextures;
    const loader = new THREE.TextureLoader();
    const prep = (url: string) => {
      const t = loader.load(url);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    this.battleBlockTextures = {
      blue: prep('/assets/jyx2/ui/Jyx2UI/block_blue.png'),
      red: prep('/assets/jyx2/ui/Jyx2UI/block_red.png'),
      green: prep('/assets/jyx2/ui/Jyx2UI/block_green.png'),
    };
    return this.battleBlockTextures;
  }

  private refreshBattleTileColors(): void {
    if (!this.battleState) return;
    const blockTex = this.ensureBattleBlockTextures();
    const reachSet = new Set(this.battleOverlay.reachable.map((c) => gridKey(c.col, c.row)));
    const castSet = new Set(this.battleOverlay.castable.map((c) => gridKey(c.col, c.row)));
    const affectSet = new Set(this.battleOverlay.affected.map((c) => gridKey(c.col, c.row)));
    const hoverKey = this.battleOverlay.hoverCell
      ? gridKey(this.battleOverlay.hoverCell.col, this.battleOverlay.hoverCell.row)
      : '';

    for (let r = 0; r < this.battleState.grid.rows; r++) {
      for (let c = 0; c < this.battleState.grid.cols; c++) {
        const k = gridKey(c, r);
        const mesh = this.battleGridTiles.get(k);
        if (!mesh) continue;
        const m = mesh.material as THREE.MeshBasicMaterial;
        const cellType = this.battleState.grid.cells[k] ?? 'walkable';

        let targetMap: THREE.Texture | null = null;
        if (cellType === 'blocked') {
          m.color.setHex(0x1f2937);
          m.opacity = 0.55;
        } else if (affectSet.has(k)) {
          m.color.setHex(0xffffff);
          targetMap = blockTex.red;
          m.opacity = 0.92;
        } else if (k === hoverKey) {
          m.color.setHex(0xffffff);
          targetMap = blockTex.green;
          m.opacity = 0.92;
        } else if (castSet.has(k)) {
          m.color.setHex(0xffffff);
          targetMap = blockTex.red;
          m.opacity = 0.72;
        } else if (reachSet.has(k)) {
          m.color.setHex(0xffffff);
          targetMap = blockTex.blue;
          m.opacity = 0.72;
        } else {
          m.color.setHex(0x94a3b8);
          m.opacity = 0.14;
        }
        if (m.map !== targetMap) {
          m.map = targetMap;
          m.needsUpdate = true;
        }
      }
    }
  }

  public playSkillVfx(style: SkillDef['vfxStyle'], cells: GridCoord[]): void {
    if (!this.battleState || cells.length === 0) return;
    const activeId = this.battleState.turnOrder[this.battleState.activeUnitIndex];
    const activeEntry = activeId ? this.battleUnitRigs.get(activeId) : undefined;
    if (activeEntry?.gltf) {
      const clipKey = style === 'sword_rain' || style === 'slash' ? 'sword_attack' : 'attack';
      const gltfHandle = activeEntry.gltf;
      gltfHandle.play(clipKey, true, () => gltfHandle.play('battle_idle'));
    }

    // Play hurt animation on any units standing in target cells
    const cellSet = new Set(cells.map((c) => gridKey(c.col, c.row)));
    for (const u of this.battleState.units) {
      if (!u.alive || u.unitId === activeId) continue;
      if (cellSet.has(gridKey(u.col, u.row))) {
        const targetEntry = this.battleUnitRigs.get(u.unitId);
        if (targetEntry?.gltf) {
          const tg = targetEntry.gltf;
          tg.play('hit', true, () => tg.play('battle_idle'));
        }
      }
    }

    const colorMap: Record<SkillDef['vfxStyle'], number> = {
      slash: 0x67e8f9,
      palm: 0xf59e0b,
      beam: 0x818cf8,
      sword_rain: 0x38bdf8,
      poison_mist: 0xa855f7,
      golden_heal: 0x4ade80,
      frost: 0xbae6fd,
      flame: 0xf97316,
    };
    const color = colorMap[style] ?? 0x38bdf8;
    for (const c of cells) {
      const pos = gridToWorld(this.battleState.grid, c);
      const ring = new THREE.Mesh(
        new THREE.CylinderGeometry(0.65, 0.85, 1.8, 12, 1, true),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
        })
      );
      ring.position.set(pos.x, 0.9, pos.z);
      this.battleGroup.add(ring);
      this.vfxList.push({
        mesh: ring,
        age: 0,
        duration: 0.55,
        update: (t) => {
          ring.scale.set(1 + t * 0.65, 1 + t * 0.45, 1 + t * 0.65);
          (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 * (1 - t));
        },
      });
    }
  }

  // ===== EDITOR MODE METHODS =====

  public setGizmoMode(mode: 'translate' | 'rotate' | 'scale'): void {
    this.transformControls.setMode(mode);
  }

  public setEditorSelection(target: SelectedEditorTarget | null): void {
    this.editorSelected = target;
    if (this.selectionBox) {
      this.scene.remove(this.selectionBox);
      this.selectionBox.dispose();
      this.selectionBox = null;
    }
    if (!target || this.mode !== 'editor') {
      this.transformControls.detach();
      this.transformHelper.visible = false;
      return;
    }
    const entry = this.entityObjects.get(`${target.kind}:${target.id}`);
    if (!entry) {
      this.transformControls.detach();
      this.transformHelper.visible = false;
      return;
    }
    this.transformControls.attach(entry.obj);
    this.transformHelper.visible = true;
    this.selectionBox = new THREE.BoxHelper(entry.obj, 0xfbbf24);
    this.scene.add(this.selectionBox);
  }

  public setEditorPlaceActive(active: boolean): void {
    this.editorPlaceActive = active;
  }

  public setEditorPaintActive(active: boolean): void {
    this.editorPaintActive = active;
    this.editorGridGroup.visible = this.mode === 'editor' && active;
    this.rebuildEditorGrid();
  }

  public rebuildEditorGrid(): void {
    this.disposeGroupChildren(this.editorGridGroup);
    if (!this.currentSceneDef || !this.editorPaintActive || this.mode !== 'editor') return;

    const grid = this.currentSceneDef.battleGrid;
    const baseY = (this.currentSceneDef.spawnPoint.y || 0) + 0.08;
    const tileGeo = new THREE.PlaneGeometry(grid.cellSize * 0.88, grid.cellSize * 0.88);
    const cellColors: Record<GridCellType, number> = {
      walkable: 0x475569,
      blocked: 0xef4444,
      player_spawn: 0x38bdf8,
      enemy_spawn: 0xf97316,
    };

    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const type = grid.cells[gridKey(c, r)] ?? 'walkable';
        const mesh = new THREE.Mesh(
          tileGeo,
          new THREE.MeshBasicMaterial({
            color: cellColors[type],
            transparent: true,
            opacity: type === 'walkable' ? 0.26 : 0.68,
            side: THREE.DoubleSide,
          })
        );
        mesh.rotation.x = -Math.PI / 2;
        const pos = gridToWorld(grid, { col: c, row: r });
        mesh.position.set(pos.x, baseY, pos.z);
        this.editorGridGroup.add(mesh);
      }
    }
  }

  private emitEditorTransform(target: SelectedEditorTarget): void {
    const entry = this.entityObjects.get(`${target.kind}:${target.id}`);
    if (!entry) return;
    this.callbacks.onEditorTransform?.(
      target,
      {
        x: Number(entry.obj.position.x.toFixed(2)),
        y: Number(entry.obj.position.y.toFixed(2)),
        z: Number(entry.obj.position.z.toFixed(2)),
      },
      {
        x: Number(entry.obj.rotation.x.toFixed(2)),
        y: Number(entry.obj.rotation.y.toFixed(2)),
        z: Number(entry.obj.rotation.z.toFixed(2)),
      },
      {
        x: Number(entry.obj.scale.x.toFixed(2)),
        y: Number(entry.obj.scale.y.toFixed(2)),
        z: Number(entry.obj.scale.z.toFixed(2)),
      }
    );
  }

  // ===== INPUT & EVENTS =====

  private onResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    this.keysPressed.add(e.key.toLowerCase());
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keysPressed.delete(e.key.toLowerCase());
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.mode === 'explore') {
      const minD = this.currentSceneDef?.isWorldMap ? 14 : 6;
      const maxD = this.currentSceneDef?.isWorldMap ? 72 : 34;
      this.cameraDistance = Math.max(minD, Math.min(maxD, this.cameraDistance + e.deltaY * 0.02));
    }
  };

  private updatePointer(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastSceneFloorPoint(fallbackY = 0): THREE.Vector3 | null {
    if (this.glbSceneRoot) {
      const hits = this.raycaster.intersectObject(this.glbSceneRoot, true);
      if (hits.length > 0) {
        return hits[0].point.clone();
      }
    }
    const p = new THREE.Plane(new THREE.Vector3(0, 1, 0), -fallbackY);
    const hitPoint = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(p, hitPoint) ? hitPoint : null;
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.isPointerDown = true;
    this.updatePointer(e);
    if (e.button === 2 && this.mode === 'explore') {
      this.rightDragging = true;
      this.lastDragX = e.clientX;
      return;
    }
    if (e.button !== 0) return;

    this.raycaster.setFromCamera(this.pointer, this.camera);

    if (this.mode === 'battle' && this.battleState) {
      const hitPoint = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.groundPlane, hitPoint)) {
        const coord = worldToGrid(this.battleState.grid, hitPoint.x, hitPoint.z);
        if (coord) {
          this.callbacks.onBattleCellClick?.(coord);
        }
      }
      return;
    }

    if (this.mode === 'editor') {
      if (this.transformControls.dragging) return;

      if (this.editorPaintActive && this.currentSceneDef) {
        const hitPoint = this.raycastSceneFloorPoint(this.currentSceneDef.spawnPoint.y || 0);
        if (hitPoint) {
          const coord = worldToGrid(this.currentSceneDef.battleGrid, hitPoint.x, hitPoint.z);
          if (coord) {
            this.callbacks.onEditorPaintCell?.(coord);
          }
        }
        return;
      }

      if (this.editorPlaceActive) {
        const hitPoint = this.raycastSceneFloorPoint(this.currentSceneDef?.spawnPoint.y || 0);
        if (hitPoint) {
          this.callbacks.onEditorPlaceAt?.({
            x: Number(hitPoint.x.toFixed(2)),
            y: Number(hitPoint.y.toFixed(2)),
            z: Number(hitPoint.z.toFixed(2)),
          });
        }
        return;
      }

      const hits = this.raycaster.intersectObjects(this.pickableMeshes, true);
      if (hits.length > 0) {
        const ud = hits[0].object.userData as { entityKind?: EditorEntityKind; entityId?: string };
        if (ud.entityKind && ud.entityId) {
          const target = { kind: ud.entityKind, id: ud.entityId };
          this.setEditorSelection(target);
          this.callbacks.onEditorSelect?.(target);
          return;
        }
      }
      this.setEditorSelection(null);
      this.callbacks.onEditorSelect?.(null);
      return;
    }

    if (this.mode === 'explore') {
      const hits = this.raycaster.intersectObjects(this.pickableMeshes, true);
      if (hits.length > 0) {
        const ud = hits[0].object.userData as { entityKind?: EditorEntityKind; entityId?: string };
        if (ud.entityKind === 'npc' || ud.entityKind === 'chest' || ud.entityKind === 'portal') {
          const entry = this.entityObjects.get(`${ud.entityKind}:${ud.entityId}`);
          if (entry && entry.obj.visible) {
            const dist = Math.hypot(
              this.playerPos.x - entry.obj.position.x,
              this.playerPos.z - entry.obj.position.z
            );
            if (dist <= 4.0) {
              this.callbacks.onInteractClick?.({ kind: ud.entityKind, id: ud.entityId! });
              return;
            } else {
              this.moveTarget = entry.obj.position.clone();
              if (this.moveMarker) {
                this.moveMarker.position.set(
                  this.moveTarget.x,
                  this.moveTarget.y + 0.08,
                  this.moveTarget.z
                );
                this.moveMarker.visible = true;
              }
              return;
            }
          }
        }
      }

      const hitPoint = this.raycastSceneFloorPoint(this.playerPos.y);
      if (hitPoint) {
        this.moveTarget = hitPoint;
        if (this.moveMarker) {
          this.moveMarker.position.set(hitPoint.x, hitPoint.y + 0.08, hitPoint.z);
          this.moveMarker.visible = true;
        }
      }
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    this.updatePointer(e);
    if (this.rightDragging && this.mode === 'explore') {
      const dx = e.clientX - this.lastDragX;
      this.lastDragX = e.clientX;
      this.cameraYaw -= dx * 0.0065;
      return;
    }
    if (this.mode === 'battle' && this.battleState) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hitPoint = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.groundPlane, hitPoint)) {
        const coord = worldToGrid(this.battleState.grid, hitPoint.x, hitPoint.z);
        this.callbacks.onBattleCellHover?.(coord);
      }
    } else if (this.mode === 'editor' && this.isPointerDown && this.editorPaintActive && this.currentSceneDef) {
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hitPoint = this.raycastSceneFloorPoint(this.currentSceneDef.spawnPoint.y || 0);
      if (hitPoint) {
        const coord = worldToGrid(this.currentSceneDef.battleGrid, hitPoint.x, hitPoint.z);
        if (coord) this.callbacks.onEditorPaintCell?.(coord);
      }
    }
  };

  private onPointerUp = (): void => {
    this.isPointerDown = false;
    this.rightDragging = false;
  };

  private onContextMenu = (e: MouseEvent): void => {
    if (this.mode === 'explore') e.preventDefault();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    dom.addEventListener('wheel', this.onWheel, { passive: true });
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointerup', this.onPointerUp);
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      this.updateParticles(elapsed);
      this.updatePortals(elapsed);
      if (this.sceneMixer && this.mode !== 'battle') {
        this.sceneMixer.update(dt);
      }
      for (const h of this.npcGltfHandles) h.update(dt);

      // Gentle animation on real jyx2 water materials
      if (this.glbWaterMaterials.length > 0) {
        for (const wm of this.glbWaterMaterials) {
          const sh = wm as THREE.ShaderMaterial;
          if (sh.isShaderMaterial && sh.uniforms?.uTime) {
            sh.uniforms.uTime.value = elapsed;
            continue;
          }
          const mapTex = (wm as { map?: THREE.Texture | null }).map;
          if (mapTex) {
            mapTex.offset.x = (elapsed * 0.025) % 1;
            mapTex.offset.y = (elapsed * 0.015) % 1;
          }
        }
      }

      if (this.mode === 'explore') {
        this.updateExplore(dt, elapsed);
      } else if (this.mode === 'battle') {
        this.updateBattle(dt, elapsed);
      } else if (this.mode === 'editor') {
        this.orbitControls.update();
        if (this.selectionBox) {
          this.selectionBox.update();
        }
      }

      this.labelTick += dt;
      if (this.labelTick > 0.05) {
        this.labelTick = 0;
        this.emitScreenLabels();
      }

      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  private updateParticles(elapsed: number): void {
    if (this.particles) {
      this.particles.rotation.y = elapsed * 0.025;
    }
  }

  private updatePortals(elapsed: number): void {
    for (const p of this.portalsList) {
      if (p.obj.children[0]) p.obj.children[0].rotation.z = elapsed * 0.9;
    }
  }

  public setSceneNodeVisibility(path: string, visible: boolean): void {
    const clean = path.replace(/^Level\//, '');
    const node = this.glbNodeByPath.get(path) ?? this.glbNodeByPath.get(`Level/${clean}`);
    if (node) node.visible = visible;
  }

  private tryMovePlayerXZ(nextX: number, nextZ: number): void {
    if (this.navMeshIndex && this.navMeshIndex.tris.length > 0) {
      const full = sampleNavMeshAt(this.navMeshIndex, nextX, nextZ, this.playerPos.y);
      if (full.inside) {
        this.playerPos.x = nextX;
        this.playerPos.z = nextZ;
        this.playerPos.y = full.y;
        this.playerWasOnNavMesh = true;
        return;
      }
      if (this.playerWasOnNavMesh) {
        const tryX = sampleNavMeshAt(this.navMeshIndex, nextX, this.playerPos.z, this.playerPos.y);
        if (tryX.inside) {
          this.playerPos.x = nextX;
          this.playerPos.y = tryX.y;
          return;
        }
        const tryZ = sampleNavMeshAt(this.navMeshIndex, this.playerPos.x, nextZ, this.playerPos.y);
        if (tryZ.inside) {
          this.playerPos.z = nextZ;
          this.playerPos.y = tryZ.y;
          return;
        }
        return;
      }
    }

    this.playerPos.x = nextX;
    this.playerPos.z = nextZ;
    const hitY = this.sampleGlbFloor(nextX, this.playerPos.y, nextZ);
    if (hitY !== null && Math.abs(hitY - this.playerPos.y) <= 2.2) {
      this.playerPos.y = hitY;
    }
  }

  private updateExplore(dt: number, elapsed: number): void {
    if (!this.currentSceneDef) return;

    let moveX = this.virtualInput.x;
    let moveZ = this.virtualInput.y;
    if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) moveZ -= 1;
    if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) moveZ += 1;
    if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) moveX -= 1;
    if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) moveX += 1;
    if (this.keysPressed.has('q')) this.cameraYaw -= dt * 1.6;
    if (this.keysPressed.has('e')) this.cameraYaw += dt * 1.6;

    let moving = false;
    const speed = this.playerSpeed || (this.currentSceneDef.isWorldMap ? 11.5 : 7.5);

    if (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05) {
      this.moveTarget = null;
      if (this.moveMarker) this.moveMarker.visible = false;
      const len = Math.hypot(moveX, moveZ);
      const nx = moveX / len;
      const nz = moveZ / len;
      const cos = Math.cos(this.cameraYaw);
      const sin = Math.sin(this.cameraYaw);
      const wx = nx * cos + nz * sin;
      const wz = -nx * sin + nz * cos;
      this.tryMovePlayerXZ(this.playerPos.x + wx * speed * dt, this.playerPos.z + wz * speed * dt);
      this.targetPlayerRotY = Math.atan2(wx, wz);
      moving = true;
    } else if (this.moveTarget) {
      const dx = this.moveTarget.x - this.playerPos.x;
      const dz = this.moveTarget.z - this.playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.25) {
        const step = Math.min(dist, speed * dt);
        this.tryMovePlayerXZ(
          this.playerPos.x + (dx / dist) * step,
          this.playerPos.z + (dz / dist) * step
        );
        this.targetPlayerRotY = Math.atan2(dx, dz);
        moving = true;
      } else {
        this.moveTarget = null;
        if (this.moveMarker) this.moveMarker.visible = false;
      }
    }

    // Smooth shortest-angle character turn interpolation matching Unity NavMeshAgent / PlayerMovement
    const angleDiff = Math.atan2(
      Math.sin(this.targetPlayerRotY - this.playerRotY),
      Math.cos(this.targetPlayerRotY - this.playerRotY)
    );
    this.playerRotY += angleDiff * Math.min(1, dt * 14);

    if (!this.glbSceneRoot && !this.currentSceneDef.sceneGltfUrl) {
      const half = (this.currentSceneDef.groundSize || 64) * 0.47;
      this.playerPos.x = Math.max(-half, Math.min(half, this.playerPos.x));
      this.playerPos.z = Math.max(-half, Math.min(half, this.playerPos.z));
    }

    this.syncPlayerTransform();

    if (this.primarySun) {
      this.primarySun.target.position.copy(this.playerPos);
      this.primarySun.position.copy(this.playerPos).add(this.primarySunOffset);
    }

    // Jyx2_PlayerMovement.cs: trigger BigMapIdle every 7s when stationary on WorldMap
    if (moving) {
      this.bigMapIdleTimer = 0;
      this.playingBigMapIdle = false;
      if (this.playerGltf) this.playerGltf.play('walk');
    } else {
      if (this.currentSceneDef.isWorldMap && !this.playingBigMapIdle) {
        this.bigMapIdleTimer += dt;
        if (this.bigMapIdleTimer > 7.0 && this.playerGltf) {
          this.bigMapIdleTimer = 0;
          this.playingBigMapIdle = true;
          const variant = Math.random() < 0.5 ? 'bigmap_idle1' : 'bigmap_idle2';
          this.playerGltf.play(variant, true, () => {
            this.playingBigMapIdle = false;
            this.playerGltf?.play('idle');
          });
        }
      }
      if (!this.playingBigMapIdle && this.playerGltf) {
        this.playerGltf.play('idle');
      }
    }
    if (this.playerGltf) {
      this.playerGltf.update(dt);
    }

    if (moving) {
      if (this.playerRig) {
        const swing = Math.sin(elapsed * 11) * 0.6;
        this.playerRig.leftLeg.rotation.x = swing;
        this.playerRig.rightLeg.rotation.x = -swing;
        this.playerRig.leftArm.rotation.x = -swing * 0.7;
        this.playerRig.rightArm.rotation.x = swing * 0.7;
      }
      this.callbacks.onPlayerMove?.({
        x: this.playerPos.x,
        y: this.playerPos.y,
        z: this.playerPos.z,
        rotY: this.playerRotY,
      });
    } else if (this.playerRig) {
      this.playerRig.leftLeg.rotation.x *= 0.85;
      this.playerRig.rightLeg.rotation.x *= 0.85;
      this.playerRig.leftArm.rotation.x *= 0.85;
      this.playerRig.rightArm.rotation.x *= 0.85;
    }

    const horiz = Math.cos(this.cameraElevation) * this.cameraDistance;
    const vert = Math.sin(this.cameraElevation) * this.cameraDistance;
    const desiredCam = new THREE.Vector3(
      this.playerPos.x + Math.sin(this.cameraYaw) * horiz,
      this.playerPos.y + vert,
      this.playerPos.z + Math.cos(this.cameraYaw) * horiz
    );
    this.camera.position.lerp(desiredCam, 0.16);
    this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z);

    this.nearCooldown += dt;
    if (this.nearCooldown > 0.12) {
      this.nearCooldown = 0;
      this.checkProximity();
    }
  }

  private checkProximity(): void {
    if (!this.currentSceneDef) return;
    let closest: {
      kind: 'npc' | 'chest' | 'portal';
      id: string;
      label: string;
      hasUseItem?: boolean;
      dist: number;
    } | null = null;

    for (const npc of this.currentSceneDef.npcs) {
      const entry = this.entityObjects.get(`npc:${npc.id}`);
      if (!entry || !entry.obj.visible) continue;
      const dist = Math.hypot(
        this.playerPos.x - entry.obj.position.x,
        this.playerPos.z - entry.obj.position.z
      );
      if (dist <= Math.max(2.6, npc.interactRadius) && (!closest || dist < closest.dist)) {
        const ch = this.characterNames.get(npc.characterId);
        closest = {
          kind: 'npc',
          id: npc.id,
          label: `${npc.displayName ?? ch?.name ?? npc.characterId}`,
          hasUseItem: Boolean(npc.useItemEventId && npc.useItemEventId !== '-1'),
          dist,
        };
      }
    }

    for (const chest of this.currentSceneDef.chests) {
      if (this.openedChests.has(chest.id)) continue;
      const entry = this.entityObjects.get(`chest:${chest.id}`);
      if (!entry) continue;
      const dist = Math.hypot(
        this.playerPos.x - entry.obj.position.x,
        this.playerPos.z - entry.obj.position.z
      );
      if (dist <= 2.6 && (!closest || dist < closest.dist)) {
        closest = { kind: 'chest', id: chest.id, label: chest.name, dist };
      }
    }

    for (const portal of this.currentSceneDef.portals) {
      const entry = this.entityObjects.get(`portal:${portal.id}`);
      if (!entry) continue;
      const dist = Math.hypot(
        this.playerPos.x - entry.obj.position.x,
        this.playerPos.z - entry.obj.position.z
      );
      if (dist <= portal.radius && (!closest || dist < closest.dist)) {
        closest = { kind: 'portal', id: portal.id, label: portal.label, dist };
      }
    }

    this.callbacks.onNearInteractable?.(
      closest
        ? {
            kind: closest.kind,
            id: closest.id,
            label: closest.label,
            hasUseItem: closest.hasUseItem,
          }
        : null
    );

    for (const trig of this.currentSceneDef.triggers) {
      if (!trig.autoTrigger) continue;
      if (trig.once && this.triggeredOnce.has(trig.id)) continue;
      const dx = this.playerPos.x - trig.position.x;
      const dz = this.playerPos.z - trig.position.z;
      if (Math.hypot(dx, dz) <= trig.radius) {
        this.triggeredOnce.add(trig.id);
        this.callbacks.onTriggerEnter?.(trig.id);
      }
    }
  }

  private updateBattle(dt: number, elapsed: number): void {
    for (const entry of this.battleUnitRigs.values()) {
      if (!entry.rig.group.visible) continue;
      if (entry.gltf) entry.gltf.update(dt);
      const dist = entry.rig.group.position.distanceTo(entry.targetPos);
      if (dist > 0.05) {
        entry.rig.group.position.lerp(entry.targetPos, Math.min(1, dt * 10));
        if (entry.gltf) {
          entry.gltf.play('walk');
        } else {
          const swing = Math.sin(elapsed * 13) * 0.55;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
        }
      } else {
        if (entry.gltf && entry.gltf.currentAnim === 'walk') {
          entry.gltf.play('battle_idle');
        } else {
          entry.rig.leftLeg.rotation.x *= 0.8;
          entry.rig.rightLeg.rotation.x *= 0.8;
        }
      }
    }

    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const vfx = this.vfxList[i];
      vfx.age += dt;
      const t = Math.min(1, vfx.age / vfx.duration);
      vfx.update(t);
      if (vfx.age >= vfx.duration) {
        this.battleGroup.remove(vfx.mesh);
        vfx.mesh.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material && !Array.isArray(m.material)) m.material.dispose();
        });
        this.vfxList.splice(i, 1);
      }
    }
  }

  private emitScreenLabels(): void {
    if (!this.callbacks.onScreenLabels || !this.currentSceneDef) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const labels: ScreenLabelItem[] = [];
    const proj = (pos: THREE.Vector3) => {
      const v = pos.clone().project(this.camera);
      if (v.z < -1 || v.z > 1) return null;
      return {
        x: (v.x * 0.5 + 0.5) * w,
        y: (-v.y * 0.5 + 0.5) * h,
      };
    };

    if (this.mode === 'editor') {
      for (const npc of this.currentSceneDef.npcs) {
        const entry = this.entityObjects.get(`npc:${npc.id}`);
        if (!entry || !entry.obj.visible) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 2.25, 0)));
        if (!sc) continue;
        const ch = this.characterNames.get(npc.characterId);
        labels.push({
          id: `npc:${npc.id}`,
          x: sc.x,
          y: sc.y,
          title: npc.displayName ?? ch?.name ?? npc.characterId,
          kind: 'npc',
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
          title: portal.label,
          kind: 'portal',
        });
      }
    } else if (this.mode === 'explore' && this.currentSceneDef.isWorldMap) {
      // Original jyx2 shows clean landmark labels only on BigMap, never NPC tooltip spam in interiors/villages
      for (const portal of this.currentSceneDef.portals) {
        const entry = this.entityObjects.get(`portal:${portal.id}`);
        if (!entry) continue;
        const dist = Math.hypot(
          this.playerPos.x - entry.obj.position.x,
          this.playerPos.z - entry.obj.position.z
        );
        if (dist > 55) continue;
        const sc = proj(entry.obj.position.clone().add(new THREE.Vector3(0, 2.4, 0)));
        if (!sc) continue;
        labels.push({
          id: `portal:${portal.id}`,
          x: sc.x,
          y: sc.y,
          title: portal.label,
          kind: 'portal',
        });
      }
    } else if (this.mode === 'battle') {
      for (const [unitId, entry] of this.battleUnitRigs.entries()) {
        if (!entry.rig.group.visible) continue;
        const sc = proj(entry.rig.group.position.clone().add(new THREE.Vector3(0, 2.35, 0)));
        if (!sc) continue;
        labels.push({
          id: unitId,
          x: sc.x,
          y: sc.y,
          title: entry.name,
          kind: 'unit',
          team: entry.team,
          hpPct: entry.hpPct,
          mpPct: entry.mpPct,
          active: entry.active,
          poison: entry.poison,
        });
      }
    }

    this.callbacks.onScreenLabels(labels);
  }

  public projectGridCell(coord: GridCoord): { x: number; y: number } | null {
    if (!this.battleState) return null;
    const world = gridToWorld(this.battleState.grid, coord);
    const v = new THREE.Vector3(world.x, 2.2, world.z).project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointerup', this.onPointerUp);

    this.clearWorld();
    this.disposeGroupChildren(this.battleGroup);
    this.disposeGroupChildren(this.editorGridGroup);
    this.transformControls.dispose();
    this.orbitControls.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
