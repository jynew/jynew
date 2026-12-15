import * as THREE from 'three';
import {
  gridKey,
  gridToWorld,
  isCellBlocked,
  type BattleState,
  type GridCoord,
} from '../../core/battle/battleEngine';
import {
  disposeObjectSubtree,
  fetchSceneMeta,
  loadCachedTexture,
  loadSceneGlb,
  waitAnimationFrames,
  waitForPendingTextures,
} from '../core/AssetCache';
import type {
  AnimatedCharacterHandle,
  BattleGridOverlayState,
  BattleVfxRequest,
  CharacterCatalogEntry,
  GraphicsQuality,
  Jyx2SceneMeta,
  ScreenLabelItem,
  VisualStyle,
} from '../core/types';
import { loadNativeCharacter } from '../character/CharacterAnimator';
import {
  applyNativeWuxiaMaterials,
  createMaterialAnimationContext,
} from '../pipeline/NativeMaterialSystem';
import { upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';
import { createCharacterRig, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import { audioEngine } from '../../assets/audioEngine';
import type { CameraRig } from '../camera/CameraRig';
import { MartialArtsVfxEngine } from './MartialArtsVfxEngine';

interface PendingHitReaction {
  timer: number;
  flashColor: number;
  playHitAnim: boolean;
  isFatal?: boolean;
  isHeavy?: boolean;
  impactDir?: THREE.Vector3;
}

interface GhostShadowClone {
  root: THREE.Object3D;
  materials: THREE.Material[];
  age: number;
  duration: number;
}

export interface BattlePostCallbacks {
  triggerShockwave?: (ndcX: number, ndcY: number, strength?: number, duration?: number) => void;
  triggerChromaticPulse?: (strength?: number, duration?: number) => void;
}

interface BattleUnitEntry {
  rig: CharacterRig;
  gltf?: AnimatedCharacterHandle;
  targetPos: THREE.Vector3;
  moveQueue: THREE.Vector3[];
  baseRotY: number;
  lungeTimer: number;
  team: 'player' | 'enemy';
  col: number;
  row: number;
  name: string;
  hpPct: number;
  displayedHpPct: number;
  mpPct: number;
  poison: number;
  active: boolean;
  alive: boolean;
  pendingDeath: boolean;
  poisonDeathDelay: number;
  deathTimer: number;
  pendingHits: PendingHitReaction[];
  hasPendingGltf: boolean;
}

let cachedBlockTextures: {
  blue: THREE.Texture;
  red: THREE.Texture;
  green: THREE.Texture;
  roleTag: THREE.CanvasTexture;
} | null = null;

function createBattleRoleTagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Outer warm golden radial glow
  const glow = ctx.createRadialGradient(128, 128, 62, 128, 128, 122);
  glow.addColorStop(0.0, 'rgba(255, 196, 64, 0)');
  glow.addColorStop(0.62, 'rgba(255, 184, 48, 0.42)');
  glow.addColorStop(0.82, 'rgba(255, 224, 110, 0.25)');
  glow.addColorStop(1.0, 'rgba(255, 180, 40, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);

  // Double calligraphic Wuxia halo arcs
  ctx.strokeStyle = 'rgba(255, 215, 90, 0.96)';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0.2, Math.PI * 1.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 128, 92, Math.PI + 0.2, Math.PI * 2.15);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 145, 24, 0.85)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(128, 128, 74, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getBlockTextures() {
  if (!cachedBlockTextures) {
    cachedBlockTextures = {
      blue: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_blue.png'),
      red: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_red.png'),
      green: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_green.png'),
      roleTag: createBattleRoleTagTexture(),
    };
  }
  return cachedBlockTextures;
}

/**
 * 1:1 Jyx2 BattleBlock shader using real block_blue/red/green.png textures,
 * enhanced with crisp glowing edge accents in nextgen_aa mode.
 * uState: 0 = hidden (raycast-pickable only), 1 = move (blue), 2 = castable (red),
 *         3 = affected AOE (green), 4 = hover highlight (gold-green).
 */
function createTacticalTileMaterial(visualStyle: VisualStyle): THREE.ShaderMaterial {
  const tex = getBlockTextures();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    uniforms: {
      uTexBlue: { value: tex.blue },
      uTexRed: { value: tex.red },
      uTexGreen: { value: tex.green },
      uState: { value: 0.0 },
      uTime: { value: 0.0 },
      uVisualStyle: { value: visualStyle === 'nextgen_aa' ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTexBlue;
      uniform sampler2D uTexRed;
      uniform sampler2D uTexGreen;
      uniform float uState;
      uniform float uTime;
      uniform float uVisualStyle;
      varying vec2 vUv;
      void main() {
        if (uState < 0.5) discard;
        vec4 s;
        vec3 accent = vec3(0.45, 0.85, 1.0);
        float pulse = 0.88 + 0.12 * sin(uTime * 4.2);
        float alphaMul = 0.72;
        if (uState < 1.5) {
          s = texture2D(uTexBlue, vUv);
          s.rgb = mix(s.rgb, vec3(0.55, 0.90, 1.0), 0.28);
          accent = vec3(0.42, 0.88, 1.0);
          alphaMul = 0.66;
        } else if (uState < 2.5) {
          s = texture2D(uTexRed, vUv);
          s.rgb = mix(s.rgb, vec3(1.0, 0.34, 0.24), 0.24);
          accent = vec3(1.0, 0.42, 0.30);
          alphaMul = 0.72;
        } else {
          s = texture2D(uTexGreen, vUv);
          accent = vec3(0.45, 1.0, 0.65);
          alphaMul = 0.82;
          if (uState > 3.5) {
            s.rgb = mix(s.rgb, vec3(1.0, 0.92, 0.42), 0.45);
            accent = vec3(1.0, 0.92, 0.45);
            pulse = 0.96 + 0.14 * sin(uTime * 6.0);
            alphaMul = 0.92;
          }
        }
        if (uVisualStyle > 0.5) {
          vec2 edge = min(vUv, 1.0 - vUv);
          float border = smoothstep(0.09, 0.015, min(edge.x, edge.y));
          float corner = smoothstep(0.24, 0.06, max(edge.x, edge.y)) * border;
          s.rgb += accent * (border * 0.45 + corner * 0.7);
        }
        float a = s.a * alphaMul * pulse;
        if (a < 0.03) discard;
        gl_FragColor = vec4(s.rgb, a);
      }
    `,
  });
}

function createFresnelGhostMaterial(color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: color.clone().multiplyScalar(1.65) },
      uProgress: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uProgress;
      varying vec3 vNormalW;
      varying vec3 vWorldPos;
      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(abs(dot(normalize(vNormalW), V)), 0.0, 1.0);
        float rim = pow(1.0 - ndv, 2.2);
        float noiseMask = fract(sin(dot(floor(vWorldPos.xz * 18.0 + vWorldPos.y * 12.0), vec2(12.9898, 78.233))) * 43758.5453);
        float dissolve = step(uProgress * 0.85, noiseMask + rim * 0.5);
        float alpha = (0.14 + rim * 0.82) * (1.0 - uProgress) * dissolve;
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(uColor * (0.8 + rim * 0.9), alpha);
      }
    `,
  });
}

export class BattleStageRenderer {
  public readonly battleGroup = new THREE.Group();
  private readonly backdropGroup = new THREE.Group();
  private readonly vfxGroup = new THREE.Group();
  private readonly vfx: MartialArtsVfxEngine;
  private readonly backdropMatAnims = createMaterialAnimationContext();

  private tiles = new Map<string, THREE.Mesh>();
  private units = new Map<string, BattleUnitEntry>();
  private ghostShadows: GhostShadowClone[] = [];
  private focusRing: THREE.Mesh | null = null;
  private lastActiveUnitId: string | null = null;
  private state: BattleState | null = null;
  private overlay: BattleGridOverlayState = {
    reachable: [],
    castable: [],
    affected: [],
    hoverCell: null,
  };

  private loadedSceneUrl: string | null = null;
  private loadedBattleId: string | null = null;
  private loadedMeta: Jyx2SceneMeta | null = null;
  private builtGridSig: string | null = null;
  private battleSpeed: 1 | 2 = 1;
  private loadSeq = 0;
  private pendingUnitLoads = new Set<Promise<void>>();
  private floorRaycaster = new THREE.Raycaster();
  private cameraRig: CameraRig;
  private postCallbacks?: BattlePostCallbacks;
  private hitstopTimer = 0;
  private slowMoTimer = 0;
  private slowMoScale = 1.0;
  private readonly tmpProjPos = new THREE.Vector3();
  private quality: GraphicsQuality = 'extreme';
  private visualStyle: VisualStyle = 'nextgen_aa';

  constructor(cameraRig: CameraRig, postCallbacks?: BattlePostCallbacks, isMobile = false) {
    this.cameraRig = cameraRig;
    this.postCallbacks = postCallbacks;
    this.battleGroup.name = 'NativeBattleStage';
    this.battleGroup.visible = false;
    this.backdropGroup.name = 'BattleBackdrop';
    this.battleGroup.add(this.backdropGroup);
    this.vfxGroup.name = 'BattleVfxGroup';
    this.battleGroup.add(this.vfxGroup);
    this.vfx = new MartialArtsVfxEngine(this.vfxGroup, isMobile);
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
  }

  public setVisualStyle(style: VisualStyle): void {
    this.visualStyle = style;
    const val = style === 'nextgen_aa' ? 1.0 : 0.0;
    for (const mesh of this.tiles.values()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uVisualStyle) mat.uniforms.uVisualStyle.value = val;
    }
  }

  public setBattleSpeed(speed: 1 | 2): void {
    this.battleSpeed = speed;
    for (const entry of this.units.values()) {
      entry.gltf?.setTimeScale(speed === 2 ? 1.75 : 1.0);
    }
  }

  public recenterActiveUnit(): void {
    const active = Array.from(this.units.values()).find((u) => u.active && u.alive);
    if (active) {
      this.cameraRig.recenterBattle(active.targetPos);
    }
  }

  public focusUnitById(unitId: string): void {
    const entry = this.units.get(unitId);
    if (entry && entry.alive) {
      this.cameraRig.recenterBattle(entry.rig.group.position);
    }
  }

  public setVisible(visible: boolean): void {
    this.battleGroup.visible = visible;
  }

  public getPickableTiles(): THREE.Object3D[] {
    return Array.from(this.tiles.values());
  }

  public async setBattleSceneAssets(
    gltfUrl: string | undefined,
    metaUrl: string | undefined,
    opts: {
      battleId?: string;
      onLoading?: (loading: boolean, name?: string) => void;
      onConfigureLighting?: (meta: Jyx2SceneMeta | null, center: THREE.Vector3) => void;
    } = {}
  ): Promise<void> {
    const reqBattleId = opts.battleId ?? this.state?.battleId ?? null;
    if (!gltfUrl) {
      this.loadedSceneUrl = null;
      this.loadedBattleId = reqBattleId;
      this.loadedMeta = null;
      this.clearBackdrop();
      opts.onConfigureLighting?.(null, new THREE.Vector3());
      return;
    }
    if (this.loadedSceneUrl === gltfUrl && this.loadedBattleId === reqBattleId) return;

    const seq = ++this.loadSeq;
    this.loadedBattleId = reqBattleId;
    if (this.loadedSceneUrl === gltfUrl) {
      opts.onLoading?.(true, this.state?.battleName || '战场');
      try {
        await Promise.resolve();
        if (this.pendingUnitLoads.size > 0) {
          await Promise.race([
            Promise.allSettled(Array.from(this.pendingUnitLoads)),
            new Promise<void>((r) => setTimeout(r, 3500)),
          ]);
        }
        await waitForPendingTextures(3500);
        if (this.loadSeq !== seq) return;
        await waitAnimationFrames(2);
      } finally {
        if (this.loadSeq === seq) {
          opts.onLoading?.(false);
        }
      }
      return;
    }

    this.clearBackdrop();
    this.loadedSceneUrl = gltfUrl;
    opts.onLoading?.(true, this.state?.battleName || '战场');
    try {
      const [gltf, meta] = await Promise.all([
        loadSceneGlb(gltfUrl),
        metaUrl ? fetchSceneMeta(metaUrl) : Promise.resolve(null),
      ]);
      if (this.loadSeq !== seq) return;

      this.loadedMeta = meta;
      const bRoot = gltf.scene;
      let terrainMesh: THREE.Mesh | null = null;
      bRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const n = (obj.name || '').toLowerCase();
          if (n === 'terrain' || n.includes('terrainmesh')) {
            terrainMesh = obj as THREE.Mesh;
          }
        }
      });

      const aniso =
        this.quality === 'extreme'
          ? 16
          : this.quality === 'high'
            ? 8
            : this.quality === 'medium'
              ? 4
              : 1;
      applyNativeWuxiaMaterials(bRoot, {
        defaultShader: 'static',
        terrainSplat: meta?.terrainSplat,
        maxAnisotropy: aniso,
        enableOutlines: this.visualStyle === 'classic' && this.quality !== 'low',
        visualStyle: this.visualStyle,
        onShaderCreated: (_mat, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            this.backdropMatAnims.windMaterials.push({
              uTime: refs.uTime,
              uWindStrength: refs.uWindStrength,
            });
          } else if (refs.uTime) {
            this.backdropMatAnims.timeMaterials.push({ uTime: refs.uTime });
          }
          if (refs.uSunDir) {
            this.backdropMatAnims.sunMaterials.push({ uSunDir: refs.uSunDir });
          }
        },
      });
      if (terrainMesh && meta?.terrainSplat) {
        upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, false, this.visualStyle);
      }

      // 1:1 BattleboxDataset: keep real GLB world origin when using real battleCells;
      // only shift legacy procedural fallback scenes without real battleCells.
      if (this.state && !this.state.grid.isRealBattlebox) {
        const grid = this.state.grid;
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

      this.backdropGroup.add(bRoot);

      // Compute arena center for shadow frustum & camera fallback
      const arenaCenter = new THREE.Vector3();
      if (meta && meta.battleCells.length > 0) {
        for (const c of meta.battleCells) {
          arenaCenter.x += c.x;
          arenaCenter.y += c.y;
          arenaCenter.z += c.z;
        }
        arenaCenter.divideScalar(meta.battleCells.length);
      } else if (this.state) {
        arenaCenter.set(
          this.state.grid.originX + (this.state.grid.cols * this.state.grid.cellSize) / 2,
          0,
          this.state.grid.originZ + (this.state.grid.rows * this.state.grid.cellSize) / 2
        );
      }

      // Snap tiles and units onto loaded battle GLB floor heights (clamped against roof rays)
      for (const mesh of this.tiles.values()) {
        const coord = mesh.userData.battleCell as GridCoord | undefined;
        const refY = coord && this.state ? gridToWorld(this.state.grid, coord).y : 0;
        const fy = this.sampleFloor(mesh.position.x, refY, mesh.position.z);
        if (fy !== null && Math.abs(fy - refY) <= 0.75) {
          mesh.position.y = fy + 0.055;
        } else {
          mesh.position.y = refY + 0.055;
        }
      }
      for (const u of this.units.values()) {
        const refY = this.state ? gridToWorld(this.state.grid, { col: u.col, row: u.row }).y : 0;
        const fy = this.sampleFloor(u.targetPos.x, refY, u.targetPos.z);
        const finalY = fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY;
        u.targetPos.y = finalY;
        u.rig.group.position.y = finalY;
      }

      this.cameraRig.updateBattleFraming(meta?.camera);
      opts.onConfigureLighting?.(meta, arenaCenter);

      if (this.pendingUnitLoads.size > 0) {
        await Promise.race([
          Promise.allSettled(Array.from(this.pendingUnitLoads)),
          new Promise<void>((r) => setTimeout(r, 3500)),
        ]);
      }
      if (this.loadSeq !== seq) return;
      await waitForPendingTextures(3500);
      if (this.loadSeq !== seq) return;
      await waitAnimationFrames(2);
    } catch (err) {
      console.warn(`[BattleStageRenderer] Failed loading battle GLB ${gltfUrl}:`, err);
    } finally {
      if (this.loadSeq === seq) {
        opts.onLoading?.(false);
      }
    }
  }

  public syncBattle(
    state: BattleState | null,
    overlay: BattleGridOverlayState | undefined,
    charCatalog: Map<string, CharacterCatalogEntry>
  ): void {
    this.state = state;
    if (overlay) this.overlay = overlay;
    if (!state) {
      this.loadedSceneUrl = null;
      this.loadedBattleId = null;
      this.loadedMeta = null;
      this.builtGridSig = null;
      this.lastActiveUnitId = null;
      this.focusRing = null;
      this.vfx.clear();
      this.clearBackdrop();
      this.clearForeground();
      this.tiles.clear();
      this.units.clear();
      return;
    }

    const gridSig = `${state.battleId}:${state.grid.cols}x${state.grid.rows}:${state.grid.cellSize}:${state.grid.isRealBattlebox ? 1 : 0}`;
    if (this.builtGridSig !== gridSig) {
      this.builtGridSig = gridSig;
      this.clearForeground();
      this.tiles.clear();
      this.units.clear();
      this.lastActiveUnitId = null;

      // 1:1 CurrentBattleRoleTag spinning reticle
      const roleTagTex = getBlockTextures().roleTag;
      const tagSize = Math.max(1.05, state.grid.cellSize * 1.1);
      this.focusRing = new THREE.Mesh(
        new THREE.PlaneGeometry(tagSize, tagSize),
        new THREE.MeshBasicMaterial({
          map: roleTagTex,
          color: 0xffffff,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
        })
      );
      this.focusRing.rotation.x = -Math.PI / 2;
      this.focusRing.renderOrder = 6;
      this.focusRing.visible = false;
      this.battleGroup.add(this.focusRing);

      const tileGeo = new THREE.PlaneGeometry(
        state.grid.cellSize * 0.93,
        state.grid.cellSize * 0.93
      );
      for (let r = 0; r < state.grid.rows; r++) {
        for (let c = 0; c < state.grid.cols; c++) {
          const coord = { col: c, row: r };
          if (isCellBlocked(state.grid, coord)) continue;
          const mat = createTacticalTileMaterial(this.visualStyle);
          const mesh = new THREE.Mesh(tileGeo, mat);
          mesh.rotation.x = -Math.PI / 2;
          mesh.renderOrder = 4;
          const pos = gridToWorld(state.grid, coord);
          const fy = this.sampleFloor(pos.x, pos.y, pos.z);
          const finalY = fy !== null && Math.abs(fy - pos.y) <= 0.75 ? fy : pos.y;
          mesh.position.set(pos.x, finalY + 0.055, pos.z);
          mesh.userData = { battleCell: coord, baseY: finalY + 0.055 };
          this.battleGroup.add(mesh);
          this.tiles.set(gridKey(c, r), mesh);
        }
      }

      const activeId = state.turnOrder[state.activeUnitIndex];
      const firstUnit = state.units.find((u) => u.unitId === activeId) ?? state.units[0];
      const focusCenter = firstUnit
        ? (() => {
            const p = gridToWorld(state.grid, { col: firstUnit.col, row: firstUnit.row });
            return new THREE.Vector3(p.x, p.y, p.z);
          })()
        : new THREE.Vector3(
            state.grid.originX + (state.grid.cols * state.grid.cellSize) / 2,
            0,
            state.grid.originZ + (state.grid.rows * state.grid.cellSize) / 2
          );
      this.cameraRig.configureBattle(focusCenter, this.loadedMeta?.camera);
    }

    const activeUnitId = state.turnOrder[state.activeUnitIndex];
    for (const unit of state.units) {
      const worldPos = gridToWorld(state.grid, { col: unit.col, row: unit.row });
      const fy = this.sampleFloor(worldPos.x, worldPos.y, worldPos.z);
      const groundY = fy !== null && Math.abs(fy - worldPos.y) <= 0.75 ? fy : worldPos.y;
      let entry = this.units.get(unit.unitId);
      if (!entry) {
        const ringColor = unit.team === 'player' ? 0x38bdf8 : 0xef4444;
        const charGltf = charCatalog.get(unit.role.characterId)?.gltfUrl;
        const rig = createCharacterRig(unit.role.modelStyle as never, ringColor);
        rig.group.position.set(worldPos.x, groundY, worldPos.z);
        rig.group.rotation.y = unit.facingRotY;
        rig.group.visible = !charGltf && unit.alive;
        this.battleGroup.add(rig.group);
        entry = {
          rig,
          targetPos: new THREE.Vector3(worldPos.x, groundY, worldPos.z),
          moveQueue: [],
          baseRotY: unit.facingRotY,
          lungeTimer: 0,
          team: unit.team,
          col: unit.col,
          row: unit.row,
          name: unit.role.name,
          hpPct: unit.role.hp / Math.max(1, unit.role.maxHp),
          displayedHpPct: unit.role.hp / Math.max(1, unit.role.maxHp),
          mpPct: unit.role.mp / Math.max(1, unit.role.maxMp),
          poison: unit.role.poison,
          active: unit.unitId === activeUnitId,
          alive: unit.alive,
          pendingDeath: false,
          poisonDeathDelay: 0,
          deathTimer: 0,
          pendingHits: [],
          hasPendingGltf: Boolean(charGltf),
        };
        this.units.set(unit.unitId, entry);

        if (charGltf) {
          const targetEntry = entry;
          const bId = state.battleId;
          const isPlayerHero = unit.role.characterId === '0' || unit.role.modelStyle === 'hero';
          const isSwordStyle = unit.role.weaponId ? /jian|sword|dao|blade/i.test(unit.role.weaponId) : false;
          const loadPromise = loadNativeCharacter(charGltf, ringColor, {
            visualStyle: this.visualStyle,
            attachHeroGear: this.visualStyle === 'nextgen_aa' && (isPlayerHero || unit.team === 'player'),
            startWeaponDrawn: isSwordStyle,
          })
            .then((handle) => {
              if (this.state?.battleId !== bId) return;
              targetEntry.rig.group.clear();
              targetEntry.rig.group.add(handle.group);
              handle.ringMesh.visible = false;
              targetEntry.rig.ringMesh = handle.ringMesh;
              targetEntry.gltf = handle;
              targetEntry.hasPendingGltf = false;
              targetEntry.rig.group.visible = targetEntry.alive || targetEntry.deathTimer > 0;
              handle.setTimeScale(this.battleSpeed === 2 ? 1.75 : 1.0);
              handle.play(targetEntry.alive ? 'battle_idle' : 'die', !targetEntry.alive, undefined, {
                clampWhenFinished: true,
              });
            })
            .catch(() => {
              targetEntry.hasPendingGltf = false;
              if (this.state?.battleId === bId) {
                targetEntry.rig.group.visible = targetEntry.alive || targetEntry.deathTimer > 0;
              }
            })
            .finally(() => {
              this.pendingUnitLoads.delete(loadPromise);
            });
          this.pendingUnitLoads.add(loadPromise);
        }
      } else {
        const wasAlive = entry.alive;
        entry.targetPos.set(worldPos.x, groundY, worldPos.z);
        entry.baseRotY = unit.facingRotY;
        if (entry.moveQueue.length === 0) {
          entry.rig.group.rotation.y = unit.facingRotY;
        }
        entry.col = unit.col;
        entry.row = unit.row;
        entry.hpPct = unit.role.hp / Math.max(1, unit.role.maxHp);
        entry.mpPct = unit.role.mp / Math.max(1, unit.role.maxMp);
        entry.poison = unit.role.poison;
        entry.active = unit.unitId === activeUnitId;

        if (wasAlive && !unit.alive) {
          entry.alive = false;
          entry.pendingDeath = true;
          entry.poisonDeathDelay = 0.52;
          entry.deathTimer = this.battleSpeed === 2 ? 1.25 : 2.1;
        }
      }

      if (entry.hasPendingGltf) {
        entry.rig.group.visible = false;
      } else if (entry.alive) {
        entry.rig.group.visible = true;
      } else if (entry.deathTimer <= 0) {
        entry.rig.group.visible = false;
      }
      if (!entry.gltf) {
        const ringMat = entry.rig.ringMesh.material as THREE.MeshBasicMaterial;
        ringMat.color.setHex(
          unit.unitId === activeUnitId
            ? 0xfacc15
            : unit.team === 'player'
              ? 0x38bdf8
              : 0xef4444
        );
        ringMat.opacity = unit.unitId === activeUnitId ? 0.9 : 0.45;
      }
    }

    if (activeUnitId && activeUnitId !== this.lastActiveUnitId) {
      this.lastActiveUnitId = activeUnitId;
      const activeEntry = this.units.get(activeUnitId);
      if (activeEntry) {
        this.cameraRig.setBattleFocusTarget(activeEntry.targetPos, true);
      }
    }

    this.refreshTileColors();
  }

  public setUnitMovePath(unitId: string, path: GridCoord[]): void {
    if (!this.state || path.length < 2) return;
    const entry = this.units.get(unitId);
    if (!entry) return;
    entry.moveQueue = path.slice(1).map((c) => {
      const wp = gridToWorld(this.state!.grid, c);
      const fy = this.sampleFloor(wp.x, wp.y, wp.z);
      const finalY = fy !== null && Math.abs(fy - wp.y) <= 0.75 ? fy : wp.y;
      return new THREE.Vector3(wp.x, finalY, wp.z);
    });
  }

  public updateOverlay(overlay: BattleGridOverlayState): void {
    this.overlay = overlay;
    this.refreshTileColors();
  }

  private refreshTileColors(): void {
    const reachSet = new Set(this.overlay.reachable.map((c) => gridKey(c.col, c.row)));
    const castSet = new Set(this.overlay.castable.map((c) => gridKey(c.col, c.row)));
    const affSet = new Set(this.overlay.affected.map((c) => gridKey(c.col, c.row)));
    const hoverK = this.overlay.hoverCell
      ? gridKey(this.overlay.hoverCell.col, this.overlay.hoverCell.row)
      : null;

    for (const [k, mesh] of this.tiles.entries()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (!mat.uniforms?.uState) continue;
      const baseY = (mesh.userData.baseY as number | undefined) ?? mesh.position.y;
      if (affSet.has(k)) {
        mat.uniforms.uState.value = 3.0;
        mesh.renderOrder = 5;
        mesh.position.y = baseY + 0.018;
      } else if (k === hoverK && (reachSet.has(k) || castSet.has(k))) {
        mat.uniforms.uState.value = 4.0;
        mesh.renderOrder = 5;
        mesh.position.y = baseY + 0.018;
      } else if (castSet.has(k)) {
        mat.uniforms.uState.value = 2.0;
        mesh.renderOrder = 4;
        mesh.position.y = baseY;
      } else if (reachSet.has(k)) {
        mat.uniforms.uState.value = 1.0;
        mesh.renderOrder = 4;
        mesh.position.y = baseY;
      } else {
        mat.uniforms.uState.value = 0.0;
        mesh.renderOrder = 4;
        mesh.position.y = baseY;
      }
    }
  }

  public playSkillVfx(req: BattleVfxRequest): void {
    if (!this.state) return;
    const targets = req.cells.map((c) => {
      const wp = gridToWorld(this.state!.grid, c);
      const fy = this.sampleFloor(wp.x, wp.y, wp.z);
      const finalY = fy !== null && Math.abs(fy - wp.y) <= 0.75 ? fy : wp.y;
      return new THREE.Vector3(wp.x, finalY, wp.z);
    });
    const center =
      targets.length > 0
        ? targets.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(targets.length)
        : undefined;

    let fromWorld: THREE.Vector3 | undefined;
    if (req.fromCell) {
      const fp = gridToWorld(this.state.grid, req.fromCell);
      const fy = this.sampleFloor(fp.x, fp.y, fp.z);
      const finalY = fy !== null && Math.abs(fy - fp.y) <= 0.75 ? fy : fp.y;
      fromWorld = new THREE.Vector3(fp.x, finalY, fp.z);
    }

    // Attacker choreography (face target + weapon-matched attack anim + brief lunge)
    const activeId = req.attackerUnitId ?? this.state.turnOrder[this.state.activeUnitIndex];
    const attacker = activeId ? this.units.get(activeId) : undefined;
    if (attacker) {
      if (center && center.distanceToSquared(attacker.rig.group.position) > 0.01) {
        attacker.rig.group.rotation.y = Math.atan2(
          center.x - attacker.rig.group.position.x,
          center.z - attacker.rig.group.position.z
        );
      }
      attacker.lungeTimer = this.battleSpeed === 2 ? 0.14 : 0.22;
      const isSwordCast =
        req.category === 'yujian' ||
        req.category === 'shuadao' ||
        req.style === 'slash' ||
        req.style === 'sword_rain' ||
        req.style === 'flame';
      attacker.gltf?.setWeaponDrawn?.(isSwordCast);
      const clip = isSwordCast
        ? 'sword_attack'
        : req.category === 'anqi' || req.style === 'anqi'
          ? 'anqi'
          : req.style === 'golden_heal' || req.style === 'heal'
            ? 'use_item'
            : 'attack';
      attacker.gltf?.play(clip, true, () => {
        if (!isSwordCast) attacker.gltf?.setWeaponDrawn?.(false);
        attacker.gltf?.play('battle_idle');
      });

      // GhostShadow translucent afterimage clones matching jyx2 Jyx2SkillDisplayAsset.IsGhostShadowOn
      if (req.isGhostShadowOn) {
        const ghostColor = new THREE.Color(req.ghostShadowColor || '#38bdf8');
        const forwardVec = center
          ? center.clone().sub(attacker.rig.group.position).setY(0).normalize()
          : new THREE.Vector3(Math.sin(attacker.rig.group.rotation.y), 0, Math.cos(attacker.rig.group.rotation.y));
        const sourceRoot = attacker.gltf?.modelRoot ?? attacker.rig.group;
        const isNextGen = this.visualStyle === 'nextgen_aa';
        for (let k = 1; k <= 3; k++) {
          const cloneRoot = new THREE.Group();
          const ghostMats: THREE.Material[] = [];
          sourceRoot.traverse((child) => {
            const m = child as THREE.Mesh;
            if (!m.isMesh || !m.geometry || m.userData?.isJyx2Outline) return;
            const gm = isNextGen
              ? createFresnelGhostMaterial(ghostColor)
              : new THREE.MeshBasicMaterial({
                  color: ghostColor,
                  transparent: true,
                  opacity: 0.42 - k * 0.08,
                  blending: THREE.AdditiveBlending,
                  depthWrite: false,
                });
            ghostMats.push(gm);
            const gMesh = new THREE.Mesh(m.geometry, gm);
            m.updateWorldMatrix(true, false);
            gMesh.applyMatrix4(m.matrixWorld);
            cloneRoot.add(gMesh);
          });
          cloneRoot.position.addScaledVector(forwardVec, k * 0.34);
          this.battleGroup.add(cloneRoot);
          this.ghostShadows.push({
            root: cloneRoot,
            materials: ghostMats,
            age: -(k - 1) * 0.045,
            duration: 0.44,
          });
        }
      }
    }

    // Schedule delayed target hit-flash + BeHit reaction aligned with VFX strike timing
    const isHarmful = req.style !== 'golden_heal' && req.style !== 'heal';
    const isHeavySkill =
      req.style === 'palm' ||
      req.style === 'neigong' ||
      req.style === 'flame' ||
      req.style === 'sword_rain' ||
      req.style === 'frost' ||
      req.style === 'beam';
    const baseDelay = this.battleSpeed === 2 ? 0.13 : 0.24;
    const impactDelay = req.behitDelayMs !== undefined ? Math.max(0.06, req.behitDelayMs / 1000) : baseDelay;
    if (isHarmful) {
      for (const u of this.state.units) {
        if (req.cells.some((c) => c.col === u.col && c.row === u.row)) {
          const targetEntry = this.units.get(u.unitId);
          if (targetEntry && targetEntry !== attacker && (targetEntry.alive || targetEntry.pendingDeath || targetEntry.deathTimer > 0)) {
            const dir = attacker
              ? targetEntry.rig.group.position.clone().sub(attacker.rig.group.position).setY(0).normalize()
              : undefined;
            targetEntry.pendingHits.push({
              timer: impactDelay,
              flashColor: req.style === 'poison_mist' ? 0xc084fc : 0xfff0c0,
              playHitAnim: u.alive,
              isFatal: !u.alive && targetEntry.pendingDeath,
              isHeavy: isHeavySkill,
              impactDir: dir,
            });
          }
        }
      }
      if (center) this.cameraRig.focusBattleSlightly(center);
      this.cameraRig.shake(0.2, 0.18);
    }

    this.vfx.spawn(req.style, targets, fromWorld, this.state.grid.cellSize, {
      visualStyle: this.visualStyle,
      attackerHandle: attacker?.gltf,
      isCritical: isHeavySkill,
    });
  }

  public projectGridCell(
    coord: GridCoord,
    camera: THREE.Camera,
    w: number,
    h: number
  ): { x: number; y: number } | null {
    if (!this.state) return null;
    const unitAtCell = Array.from(this.units.values()).find(
      (u) => u.col === coord.col && u.row === coord.row && (u.alive || u.deathTimer > 0)
    );
    const world = gridToWorld(this.state.grid, coord);
    const px = unitAtCell ? unitAtCell.rig.group.position.x : world.x;
    const py = (unitAtCell ? unitAtCell.rig.group.position.y : world.y) + 2.05;
    const pz = unitAtCell ? unitAtCell.rig.group.position.z : world.z;
    const v = new THREE.Vector3(px, py, pz).project(camera);
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
    };
  }

  public collectUnitLabels(
    proj: (pos: THREE.Vector3) => { x: number; y: number } | null
  ): ScreenLabelItem[] {
    const out: ScreenLabelItem[] = [];
    const hover = this.overlay.hoverCell;
    for (const [unitId, entry] of this.units.entries()) {
      if ((!entry.alive && !entry.pendingDeath) || entry.hasPendingGltf || !entry.rig.group.visible) continue;
      const sc = proj(entry.rig.group.position.clone().add(new THREE.Vector3(0, 2.25, 0)));
      if (!sc) continue;
      const hovered = Boolean(hover && hover.col === entry.col && hover.row === entry.row);
      out.push({
        id: unitId,
        x: sc.x,
        y: sc.y,
        title: entry.name,
        kind: 'unit',
        team: entry.team,
        hpPct: entry.displayedHpPct,
        mpPct: entry.mpPct,
        active: entry.active,
        hovered,
        poison: entry.poison,
      });
    }
    return out;
  }

  public update(dt: number, elapsed: number): void {
    // Next-Gen combat feel: brief impact hitstop (45-65ms) + finisher slow-mo (0.32x)
    let simDt = dt;
    let vfxDt = dt;
    if (this.visualStyle === 'nextgen_aa') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
        simDt = dt * 0.08;
        vfxDt = dt * 0.35;
      } else if (this.slowMoTimer > 0) {
        this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
        simDt = dt * this.slowMoScale;
        vfxDt = dt * this.slowMoScale;
      }
    } else {
      this.hitstopTimer = 0;
      this.slowMoTimer = 0;
    }

    for (const mesh of this.tiles.values()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = elapsed;
    }

    const moveSpeed = this.battleSpeed === 2 ? 12.2 : 7.0;
    let activeEntry: BattleUnitEntry | null = null;
    for (const entry of this.units.values()) {
      if (!entry.rig.group.visible) continue;
      if (entry.active && entry.alive) activeEntry = entry;

      // Advance delayed hit-flash, BeHit SFX & deferred death/HP-drop timers
      let playedImpactSfx = false;
      for (let i = entry.pendingHits.length - 1; i >= 0; i--) {
        const hit = entry.pendingHits[i];
        hit.timer -= simDt;
        if (hit.timer <= 0) {
          entry.gltf?.triggerHitFlash(hit.flashColor, 0.28);
          entry.displayedHpPct = entry.hpPct;
          if (!playedImpactSfx) {
            playedImpactSfx = true;
            audioEngine.playClip('behit.wav');
          }
          if (this.visualStyle === 'nextgen_aa') {
            this.tmpProjPos.copy(entry.rig.group.position).setY(entry.rig.group.position.y + 1.15);
            this.tmpProjPos.project(this.cameraRig.camera);
            const speedMult = this.battleSpeed === 2 ? 0.55 : 1.0;
            if (hit.isFatal) {
              this.hitstopTimer = Math.max(this.hitstopTimer, 0.062 * speedMult);
              this.slowMoTimer = Math.max(this.slowMoTimer, 0.35 * speedMult);
              this.slowMoScale = 0.32;
              this.cameraRig.punchBattleFov(-7, 0.45);
              this.cameraRig.shake(0.36, 0.28, hit.impactDir);
              this.postCallbacks?.triggerShockwave?.(this.tmpProjPos.x, this.tmpProjPos.y, 0.032, 0.36);
              this.postCallbacks?.triggerChromaticPulse?.(0.0058, 0.22);
            } else if (hit.isHeavy) {
              this.hitstopTimer = Math.max(this.hitstopTimer, 0.048 * speedMult);
              this.cameraRig.shake(0.26, 0.22, hit.impactDir);
              this.postCallbacks?.triggerShockwave?.(this.tmpProjPos.x, this.tmpProjPos.y, 0.022, 0.28);
              this.postCallbacks?.triggerChromaticPulse?.(0.0038, 0.16);
            } else {
              this.hitstopTimer = Math.max(this.hitstopTimer, 0.032 * speedMult);
              this.cameraRig.shake(0.16, 0.16, hit.impactDir);
            }
          }
          if (!entry.alive && entry.pendingDeath) {
            entry.pendingDeath = false;
            entry.gltf?.play('die', true, undefined, { clampWhenFinished: true, forceRestart: true });
          } else if (hit.playHitAnim && entry.alive) {
            entry.gltf?.play('hit', true, () => entry.gltf?.play('battle_idle'));
          }
          entry.pendingHits.splice(i, 1);
        }
      }

      if (entry.pendingHits.length === 0) {
        entry.displayedHpPct = THREE.MathUtils.lerp(
          entry.displayedHpPct,
          entry.hpPct,
          Math.min(1, simDt * 14)
        );
      }

      // Let dying units complete their collapse animation before hiding (with 0.5s poison fallback)
      if (!entry.alive) {
        if (entry.pendingDeath && entry.pendingHits.length === 0) {
          entry.poisonDeathDelay -= simDt;
          if (entry.poisonDeathDelay <= 0) {
            entry.pendingDeath = false;
            entry.displayedHpPct = entry.hpPct;
            entry.gltf?.play('die', true, undefined, { clampWhenFinished: true, forceRestart: true });
          }
        }
        entry.deathTimer = Math.max(0, entry.deathTimer - simDt);
        entry.gltf?.update(simDt);
        if (!entry.pendingDeath && entry.deathTimer <= 0) {
          entry.rig.group.visible = false;
        }
        continue;
      }

      entry.gltf?.update(simDt);

      if (entry.moveQueue.length > 0 && entry.lungeTimer <= 0) {
        const nextWp = entry.moveQueue[0];
        const dx = nextWp.x - entry.rig.group.position.x;
        const dz = nextWp.z - entry.rig.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.07) {
          const step = Math.min(dist, simDt * moveSpeed);
          entry.rig.group.position.x += (dx / dist) * step;
          entry.rig.group.position.z += (dz / dist) * step;
          entry.rig.group.position.y = THREE.MathUtils.lerp(
            entry.rig.group.position.y,
            nextWp.y,
            Math.min(1, simDt * 14)
          );
          entry.rig.group.rotation.y = Math.atan2(dx, dz);
          if (entry.active) {
            this.cameraRig.followBattleUnit(entry.rig.group.position);
          }
          if (entry.gltf) {
            entry.gltf.play('run');
          } else {
            const swing = Math.sin(elapsed * 14) * 0.55;
            entry.rig.leftLeg.rotation.x = swing;
            entry.rig.rightLeg.rotation.x = -swing;
          }
        } else {
          entry.rig.group.position.copy(nextWp);
          entry.moveQueue.shift();
          if (entry.moveQueue.length === 0) {
            entry.rig.group.rotation.y = entry.baseRotY;
            entry.gltf?.play('battle_idle');
          }
        }
        continue;
      }

      const desired = entry.targetPos.clone();
      if (entry.lungeTimer > 0) {
        const lungeDur = this.battleSpeed === 2 ? 0.14 : 0.22;
        entry.lungeTimer = Math.max(0, entry.lungeTimer - simDt);
        const f = Math.sin((entry.lungeTimer / lungeDur) * Math.PI) * 0.36;
        desired.x += Math.sin(entry.rig.group.rotation.y) * f;
        desired.z += Math.cos(entry.rig.group.rotation.y) * f;
      }

      const dist = entry.rig.group.position.distanceTo(desired);
      if (dist > 0.06 && entry.lungeTimer <= 0) {
        entry.rig.group.position.lerp(desired, Math.min(1, simDt * moveSpeed * 1.4));
        if (entry.gltf) {
          entry.gltf.play('run');
        } else {
          const swing = Math.sin(elapsed * 13) * 0.55;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
        }
      } else {
        if (entry.lungeTimer > 0) {
          entry.rig.group.position.lerp(desired, Math.min(1, simDt * 20));
        } else if (entry.gltf && (entry.gltf.currentAnim === 'walk' || entry.gltf.currentAnim === 'run')) {
          entry.gltf.play('battle_idle');
        } else {
          entry.rig.leftLeg.rotation.x *= 0.8;
          entry.rig.rightLeg.rotation.x *= 0.8;
        }
      }
    }

    if (this.focusRing) {
      if (activeEntry) {
        this.focusRing.visible = true;
        this.focusRing.position.set(
          activeEntry.rig.group.position.x,
          activeEntry.rig.group.position.y + 0.14,
          activeEntry.rig.group.position.z
        );
        this.focusRing.rotation.z = elapsed * 2.4;
        const pulse = 0.96 + Math.sin(elapsed * 4.2) * 0.08;
        this.focusRing.scale.setScalar(pulse);
      } else {
        this.focusRing.visible = false;
      }
    }

    // Advance GhostShadow clones
    for (let i = this.ghostShadows.length - 1; i >= 0; i--) {
      const gs = this.ghostShadows[i];
      gs.age += vfxDt;
      if (gs.age < 0) continue;
      const frac = Math.min(1, gs.age / gs.duration);
      const fade = Math.max(0, 1 - frac);
      for (const gm of gs.materials) {
        if (gm instanceof THREE.ShaderMaterial && gm.uniforms?.uProgress) {
          gm.uniforms.uProgress.value = frac;
        } else if (gm instanceof THREE.MeshBasicMaterial) {
          gm.opacity = 0.36 * fade;
        }
      }
      if (frac >= 1) {
        this.battleGroup.remove(gs.root);
        for (const gm of gs.materials) gm.dispose();
        this.ghostShadows.splice(i, 1);
      }
    }

    this.vfx.update(vfxDt);
    this.backdropMatAnims.update(elapsed, 0.35);
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    if (this.backdropGroup.children.length === 0) return null;
    this.floorRaycaster.set(new THREE.Vector3(x, refY + 2.5, z), new THREE.Vector3(0, -1, 0));
    const hits = this.floorRaycaster.intersectObject(this.backdropGroup, true);
    let bestY: number | null = null;
    let bestDiff = Infinity;
    for (const h of hits) {
      const d = Math.abs(h.point.y - refY);
      if (d <= 1.2 && d < bestDiff) {
        bestDiff = d;
        bestY = h.point.y;
      }
    }
    return bestY;
  }

  private clearBackdrop(): void {
    this.backdropMatAnims.clear();
    while (this.backdropGroup.children.length > 0) {
      const c = this.backdropGroup.children[0];
      this.backdropGroup.remove(c);
      disposeObjectSubtree(c);
    }
  }

  private clearForeground(): void {
    for (const gs of this.ghostShadows) {
      for (const gm of gs.materials) gm.dispose();
    }
    this.ghostShadows = [];
    this.vfx.clear();
    for (const child of [...this.battleGroup.children]) {
      if (child !== this.backdropGroup && child !== this.vfxGroup) {
        this.battleGroup.remove(child);
        disposeObjectSubtree(child);
      }
    }
  }
}
