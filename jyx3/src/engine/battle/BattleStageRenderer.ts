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
  CharacterClipKey,
  GraphicsQuality,
  Jyx2SceneMeta,
  ScreenLabelItem,
} from '../core/types';
import type { SkillCategory, SkillVfxConfig } from '../../core/schema/modSchema';
import { loadNativeCharacter } from '../character/CharacterAnimator';
import {
  getCachedJyx2WeaponCatalog,
  loadJyx2WeaponCatalog,
  preloadBattleWeapons,
} from '../character/WeaponMountManager';
import { resolveEffectiveWeaponCode } from '../../core/battle/jyx2WeaponTypes';
import {
  applyNativeWuxiaMaterials,
  createGhostDepthMaterial,
  createGhostShadowMaterial,
  createMaterialAnimationContext,
} from '../pipeline/NativeMaterialSystem';
import { upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';
import { markShadowOnlySubtrees } from '../pipeline/NativeSceneComposer';
import { createCharacterRig, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import { audioEngine } from '../../assets/audioEngine';
import type { CameraRig } from '../camera/CameraRig';
import { MartialArtsVfxEngine } from './MartialArtsVfxEngine';

interface PendingHitReaction {
  timer: number;
  flashColor: number;
  playHitAnim: boolean;
  isFatal?: boolean;
}

interface PendingVfxSpawn {
  timer: number;
  style: string;
  vfxConfig?: SkillVfxConfig;
  targets: THREE.Vector3[];
  fromWorld?: THREE.Vector3;
  cellSize: number;
}

interface GhostShadowClone {
  root: THREE.Object3D;
  materials: THREE.ShaderMaterial[];
  depthMaterials: THREE.MeshBasicMaterial[];
  geometries: THREE.BufferGeometry[];
  age: number;
  duration: number;
  baseAlpha: number;
}

interface GhostShadowEmitter {
  attacker: BattleUnitEntry;
  color: THREE.Color;
  forwardVec: THREE.Vector3;
  elapsed: number;
  remaining: number;
  interval: number;
  nextSpawnAt: number;
  spawnedCount: number;
  maxCount: number;
  ghostLife: number;
}

function bakeMeshSnapshotGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const srcGeo = mesh.geometry;
  const skinned = mesh as THREE.SkinnedMesh;
  if (skinned.isSkinnedMesh && skinned.skeleton) {
    skinned.updateMatrixWorld(true);
    skinned.skeleton.update();
    const posAttr = srcGeo.getAttribute('position');
    const normAttr = srcGeo.getAttribute('normal');
    const skinIdxAttr = srcGeo.getAttribute('skinIndex');
    const skinWtAttr = srcGeo.getAttribute('skinWeight');

    if (posAttr && skinIdxAttr && skinWtAttr) {
      const geo = new THREE.BufferGeometry();
      if (srcGeo.index) geo.setIndex(srcGeo.index.clone());
      const vCount = posAttr.count;
      const outPos = new Float32Array(vCount * 3);
      const outNorm = normAttr ? new Float32Array(vCount * 3) : null;

      const boneCount = skinned.skeleton.bones.length;
      const boneMats: THREE.Matrix4[] = new Array(boneCount);
      const tmpMat = new THREE.Matrix4();
      for (let b = 0; b < boneCount; b++) {
        const m = new THREE.Matrix4();
        tmpMat.multiplyMatrices(skinned.skeleton.bones[b].matrixWorld, skinned.skeleton.boneInverses[b]);
        m.multiplyMatrices(skinned.bindMatrixInverse, tmpMat).multiply(skinned.bindMatrix);
        boneMats[b] = m;
      }

      const baseP = new THREE.Vector3();
      const tmpP = new THREE.Vector3();
      const accP = new THREE.Vector3();
      const baseN = new THREE.Vector3();
      const tmpN = new THREE.Vector3();
      const accN = new THREE.Vector3();

      for (let i = 0; i < vCount; i++) {
        baseP.fromBufferAttribute(posAttr, i);
        accP.set(0, 0, 0);
        if (outNorm && normAttr) {
          baseN.fromBufferAttribute(normAttr, i);
          accN.set(0, 0, 0);
        }
        const i0 = skinIdxAttr.getX(i);
        const i1 = skinIdxAttr.getY(i);
        const i2 = skinIdxAttr.getZ(i);
        const i3 = skinIdxAttr.getW(i);
        const w0 = skinWtAttr.getX(i);
        const w1 = skinWtAttr.getY(i);
        const w2 = skinWtAttr.getZ(i);
        const w3 = skinWtAttr.getW(i);
        const idxs = [i0, i1, i2, i3];
        const wts = [w0, w1, w2, w3];

        for (let k = 0; k < 4; k++) {
          const w = wts[k];
          if (w === 0) continue;
          const m = boneMats[idxs[k]];
          if (!m) continue;
          accP.addScaledVector(tmpP.copy(baseP).applyMatrix4(m), w);
          if (outNorm) {
            accN.addScaledVector(tmpN.copy(baseN).transformDirection(m), w);
          }
        }
        outPos[i * 3] = accP.x;
        outPos[i * 3 + 1] = accP.y;
        outPos[i * 3 + 2] = accP.z;
        if (outNorm) {
          if (accN.lengthSq() > 1e-8) accN.normalize();
          else accN.set(0, 1, 0);
          outNorm[i * 3] = accN.x;
          outNorm[i * 3 + 1] = accN.y;
          outNorm[i * 3 + 2] = accN.z;
        }
      }

      geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
      if (outNorm) {
        geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
      } else {
        geo.computeVertexNormals();
      }
      return geo;
    }
  }
  const cloned = srcGeo.clone();
  if (!cloned.getAttribute('normal')) cloned.computeVertexNormals();
  return cloned;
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
  roleName: string;
  modelUrl?: string;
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
  stanceGroup?: 'blade' | 'unarmed';
  desiredWeaponCode?: number;
  desiredWeaponCategory?: SkillCategory;
}

let cachedBlockTextures: {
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
      green: loadCachedTexture('/assets/jyx2/ui/Jyx2UI/block_green.png'),
      roleTag: createBattleRoleTagTexture(),
    };
  }
  return cachedBlockTextures;
}

/**
 * 1:1 Jyx2 BattleBlock shader using real rounded-square block_green.png texture
 * across both base layer (MoveZone green / AttackZone red) and overlaid RangeBlocks (blue).
 * uBaseState: 0 = hidden, 1 = MoveZone (green), 2 = AttackZone (red), 3 = Inaccessible (gray)
 * uRangeActive: 0 or 1 = RangeBlocks AOE preview (blue composited on top)
 * uHovered: 0 or 1 = Hover highlight tint (magenta, matching BattleboxHelper.TrySelectNewBlock)
 */
function createTacticalTileMaterial(): THREE.ShaderMaterial {
  const tex = getBlockTextures();
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    uniforms: {
      uTexMask: { value: tex.green },
      uBaseState: { value: 0.0 },
      uRangeActive: { value: 0.0 },
      uHovered: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTexMask;
      uniform float uBaseState;
      uniform float uRangeActive;
      uniform float uHovered;
      varying vec2 vUv;
      void main() {
        if (uBaseState < 0.5 && uRangeActive < 0.5) discard;
        vec4 mask = texture2D(uTexMask, vUv);
        if (mask.a < 0.04) discard;

        vec4 base = vec4(0.0);
        if (uBaseState > 0.5 && uBaseState < 1.5) {
          // MoveZone: translucent soft green rounded square
          base = vec4(mask.rgb, 0.46 * mask.a);
        } else if (uBaseState >= 1.5 && uBaseState < 2.5) {
          // AttackZone: translucent red rounded square
          base = vec4(0.95, 0.14, 0.12, 0.44 * mask.a);
        } else if (uBaseState >= 2.5) {
          // Inaccessible (e.g. LINE center tile)
          base = vec4(0.42, 0.42, 0.42, 0.34 * mask.a);
        }

        if (uHovered > 0.5 && uBaseState > 0.5 && uBaseState < 2.5) {
          base.rgb = mix(base.rgb, vec3(0.92, 0.24, 0.92), 0.52);
          base.a = min(0.75, base.a + 0.10 * mask.a);
        }

        vec4 outCol = base;
        if (uRangeActive > 0.5) {
          // Overlay Range layer (_rangeLayerBlocks): translucent blue rounded square on top
          vec4 rangeCol = vec4(0.12, 0.44, 1.0, 0.52 * mask.a);
          float outA = rangeCol.a + base.a * (1.0 - rangeCol.a);
          vec3 outRgb = (rangeCol.rgb * rangeCol.a + base.rgb * base.a * (1.0 - rangeCol.a)) / max(outA, 0.001);
          outCol = vec4(outRgb, outA);
        }

        if (outCol.a < 0.03) discard;
        gl_FragColor = outCol;
      }
    `,
  });
}

export class BattleStageRenderer {
  public readonly battleGroup = new THREE.Group();
  private readonly backdropGroup = new THREE.Group();
  private readonly vfx: MartialArtsVfxEngine;
  private readonly backdropMatAnims = createMaterialAnimationContext();

  private tiles = new Map<string, THREE.Mesh>();
  private units = new Map<string, BattleUnitEntry>();
  private ghostShadows: GhostShadowClone[] = [];
  private ghostEmitters: GhostShadowEmitter[] = [];
  private pendingVfxSpawns: PendingVfxSpawn[] = [];
  private focusRing: THREE.Mesh | null = null;
  private lastActiveKey: string | null = null;
  private state: BattleState | null = null;
  private overlay: BattleGridOverlayState = {
    reachable: [],
    castable: [],
    inaccessible: [],
    affected: [],
    hoverCell: null,
  };

  private loadedSceneUrl: string | null = null;
  private loadedSessionKey: string | null = null;
  private loadedMeta: Jyx2SceneMeta | null = null;
  private builtGridSig: string | null = null;
  private battleSpeed: 1 | 2 = 1;
  private loadSeq = 0;
  private isLoadingAssets = false;
  private pendingUnitLoads = new Set<Promise<void>>();
  private floorRaycaster = new THREE.Raycaster();
  private unitPickBox = new THREE.Box3();
  private unitPickHit = new THREE.Vector3();
  private cameraRig: CameraRig;
  private quality: GraphicsQuality = 'extreme';

  constructor(cameraRig: CameraRig) {
    this.cameraRig = cameraRig;
    this.battleGroup.name = 'NativeBattleStage';
    this.battleGroup.visible = false;
    this.backdropGroup.name = 'BattleBackdrop';
    this.battleGroup.add(this.backdropGroup);
    this.vfx = new MartialArtsVfxEngine(this.battleGroup);
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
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

  public pickBattleCell(raycaster: THREE.Raycaster, isHover = false): GridCoord | null {
    const tileHits = raycaster.intersectObjects(this.getPickableTiles(), false);
    const tileCoord =
      tileHits.length > 0 ? ((tileHits[0].object.userData.battleCell as GridCoord) ?? null) : null;

    let unitCoord: GridCoord | null = null;
    let bestUnitDistSq = Infinity;
    const halfR = Math.max(0.38, (this.state?.grid.cellSize ?? 1.2) * 0.42);
    for (const entry of this.units.values()) {
      if (!entry.alive || !entry.rig.group.visible) continue;
      const p = entry.rig.group.position;
      this.unitPickBox.min.set(p.x - halfR, p.y, p.z - halfR);
      this.unitPickBox.max.set(p.x + halfR, p.y + 1.95, p.z + halfR);
      const hit = raycaster.ray.intersectBox(this.unitPickBox, this.unitPickHit);
      if (!hit) continue;
      const dSq = raycaster.ray.origin.distanceToSquared(hit);
      if (dSq < bestUnitDistSq) {
        bestUnitDistSq = dSq;
        unitCoord = { col: entry.col, row: entry.row };
      }
    }

    const castSet = new Set(this.overlay.castable.map((c) => gridKey(c.col, c.row)));
    const reachSet = new Set(this.overlay.reachable.map((c) => gridKey(c.col, c.row)));

    if (castSet.size > 0) {
      if (unitCoord && castSet.has(gridKey(unitCoord.col, unitCoord.row))) {
        return unitCoord;
      }
      if (tileCoord && castSet.has(gridKey(tileCoord.col, tileCoord.row))) {
        return tileCoord;
      }
      return unitCoord ?? tileCoord;
    }

    if (!isHover && tileCoord && reachSet.has(gridKey(tileCoord.col, tileCoord.row))) {
      return tileCoord;
    }
    if (isHover && tileCoord && reachSet.has(gridKey(tileCoord.col, tileCoord.row))) {
      return tileCoord;
    }
    return unitCoord ?? tileCoord;
  }

  public cancelPendingLoad(): void {
    this.loadSeq++;
    this.isLoadingAssets = false;
  }

  public async setBattleSceneAssets(
    gltfUrl: string | undefined,
    metaUrl: string | undefined,
    opts: {
      battleSessionKey?: string;
      battleId?: string;
      shadowOnlyNodePaths?: string[];
      onLoading?: (loading: boolean, key?: string, name?: string) => void;
      onConfigureLighting?: (meta: Jyx2SceneMeta | null, center: THREE.Vector3) => void;
    } = {}
  ): Promise<void> {
    const reqKey =
      opts.battleSessionKey ??
      (this.state
        ? `${this.state.battleId}:${this.state.sessionId ?? 0}`
        : opts.battleId ?? null);
    const reqName = this.state?.battleName || '战场';

    if (!gltfUrl) {
      this.loadSeq++;
      this.isLoadingAssets = false;
      this.loadedSceneUrl = null;
      this.loadedSessionKey = reqKey;
      this.loadedMeta = null;
      this.clearBackdrop();
      opts.onConfigureLighting?.(null, new THREE.Vector3());
      opts.onLoading?.(false, reqKey ?? undefined, reqName);
      return;
    }

    if (this.loadedSceneUrl === gltfUrl && this.loadedSessionKey === reqKey) {
      if (!this.isLoadingAssets) {
        opts.onLoading?.(false, reqKey ?? undefined, reqName);
      }
      return;
    }

    const seq = ++this.loadSeq;
    this.loadedSessionKey = reqKey;
    if (this.loadedSceneUrl === gltfUrl) {
      this.isLoadingAssets = true;
      opts.onLoading?.(true, reqKey ?? undefined, reqName);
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
        for (const mesh of this.tiles.values()) {
          const coord = mesh.userData.battleCell as GridCoord | undefined;
          const refY = coord && this.state ? gridToWorld(this.state.grid, coord).y : 0;
          const fy = this.sampleFloor(mesh.position.x, refY, mesh.position.z);
          const nextY = (fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY) + 0.055;
          mesh.position.y = nextY;
          mesh.userData.baseY = nextY;
        }
        for (const u of this.units.values()) {
          const refY = this.state ? gridToWorld(this.state.grid, { col: u.col, row: u.row }).y : 0;
          const fy = this.sampleFloor(u.targetPos.x, refY, u.targetPos.z);
          const finalY = fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY;
          u.targetPos.y = finalY;
          u.rig.group.position.y = finalY;
        }
        this.refreshTileColors();
        this.cameraRig.updateBattleFraming(this.loadedMeta?.camera);
        await waitAnimationFrames(2);
      } finally {
        if (this.loadSeq === seq) {
          this.isLoadingAssets = false;
          opts.onLoading?.(false, reqKey ?? undefined, reqName);
        }
      }
      return;
    }

    this.clearBackdrop();
    this.loadedSceneUrl = gltfUrl;
    this.isLoadingAssets = true;
    opts.onLoading?.(true, reqKey ?? undefined, reqName);
    try {
      const [gltf, meta] = await Promise.all([
        loadSceneGlb(gltfUrl),
        metaUrl ? fetchSceneMeta(metaUrl) : Promise.resolve(null),
      ]);
      if (this.loadSeq !== seq) return;

      this.loadedMeta = meta;
      const bRoot = gltf.scene;
      let terrainMesh: THREE.Mesh | null = null;
      const nodesByPath = new Map<string, THREE.Object3D[]>();
      bRoot.traverse((obj) => {
        const parts: string[] = [];
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== bRoot) {
          if (cur.name) parts.unshift(cur.name);
          cur = cur.parent;
        }
        if (parts.length > 0) {
          const key = parts.join('/');
          const list = nodesByPath.get(key);
          if (list) list.push(obj);
          else nodesByPath.set(key, [obj]);
        }
        if (obj.userData?.hiddenByDefault) {
          let anc = obj.parent;
          let ancHidden = false;
          while (anc && anc !== bRoot) {
            if (anc.userData?.hiddenByDefault) {
              ancHidden = true;
              break;
            }
            anc = anc.parent;
          }
          if (!ancHidden) {
            obj.visible = false;
            obj.userData._jyx2HiddenRoot = true;
          }
        }
        if ((obj as THREE.Mesh).isMesh) {
          const n = (obj.name || '').toLowerCase();
          if (n === 'terrain' || n.includes('terrainmesh')) {
            terrainMesh = obj as THREE.Mesh;
          }
        }
      });

      markShadowOnlySubtrees(bRoot, nodesByPath, opts.shadowOnlyNodePaths);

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
        enableOutlines: this.quality !== 'low',
        onShaderCreated: (_mat, refs) => {
          if (refs.uTime && refs.uWindStrength) {
            this.backdropMatAnims.windMaterials.push({
              uTime: refs.uTime,
              uWindStrength: refs.uWindStrength,
            });
          } else if (refs.uTime) {
            this.backdropMatAnims.timeMaterials.push({ uTime: refs.uTime });
          }
        },
      });
      if (terrainMesh && meta?.terrainSplat) {
        upgradeTerrainMaterial(terrainMesh, meta.terrainSplat);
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

      // Compute arena center from the active battle grid first (handles multi-Battlebox scenes)
      const arenaCenter = new THREE.Vector3();
      const activeCells = this.state?.grid.worldCells
        ? Object.values(this.state.grid.worldCells)
        : [];
      if (activeCells.length > 0) {
        for (const c of activeCells) {
          arenaCenter.x += c.x;
          arenaCenter.y += c.y;
          arenaCenter.z += c.z;
        }
        arenaCenter.divideScalar(activeCells.length);
      } else if (meta && meta.battleCells.length > 0) {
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
        const nextY = (fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY) + 0.055;
        mesh.position.y = nextY;
        mesh.userData.baseY = nextY;
      }
      this.refreshTileColors();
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
        this.isLoadingAssets = false;
        opts.onLoading?.(false, reqKey ?? undefined, reqName);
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
      this.loadSeq++;
      this.isLoadingAssets = false;
      this.loadedSceneUrl = null;
      this.loadedSessionKey = null;
      this.loadedMeta = null;
      this.builtGridSig = null;
      this.lastActiveKey = null;
      this.focusRing = null;
      this.pendingVfxSpawns = [];
      this.vfx.clear();
      this.clearBackdrop();
      this.clearForeground();
      this.tiles.clear();
      this.units.clear();
      return;
    }

    const gridSig = `${state.battleId}:${state.sessionId ?? 0}:${state.grid.cols}x${state.grid.rows}:${state.grid.cellSize}:${state.grid.isRealBattlebox ? 1 : 0}`;
    if (this.builtGridSig !== gridSig) {
      this.builtGridSig = gridSig;
      this.clearForeground();
      this.pendingVfxSpawns = [];
      this.tiles.clear();
      this.units.clear();
      this.lastActiveKey = null;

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
        state.grid.cellSize * 0.94,
        state.grid.cellSize * 0.94
      );
      for (let r = 0; r < state.grid.rows; r++) {
        for (let c = 0; c < state.grid.cols; c++) {
          const coord = { col: c, row: r };
          if (isCellBlocked(state.grid, coord)) continue;
          const mat = createTacticalTileMaterial();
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

      // Preload weapon catalog + common/participant weapon meshes in parallel with battle characters
      const weaponPreloadPromise = (async () => {
        const cat = getCachedJyx2WeaponCatalog() ?? (await loadJyx2WeaponCatalog());
        const extraIds = new Set<string>();
        if (cat) {
          for (const u of state.units) {
            const cInfo = charCatalog.get(u.role.characterId);
            const rName = cInfo?.name ?? u.role.name;
            const mKey = cInfo?.gltfUrl?.split(/[?#]/)[0].split('/').pop()?.toLowerCase() ?? '';
            const roleMounts = cat.byRoleName[rName];
            const modelMounts = mKey ? cat.byModel[mKey] : undefined;
            for (const m of Object.values(roleMounts ?? {})) extraIds.add(m.weaponId);
            for (const m of Object.values(modelMounts ?? {})) extraIds.add(m.weaponId);
          }
        }
        await preloadBattleWeapons(extraIds);
      })()
        .catch(() => {})
        .finally(() => {
          this.pendingUnitLoads.delete(weaponPreloadPromise);
        });
      this.pendingUnitLoads.add(weaponPreloadPromise);
    }

    const activeUnitId = state.turnOrder[state.activeUnitIndex];
    for (const unit of state.units) {
      const worldPos = gridToWorld(state.grid, { col: unit.col, row: unit.row });
      const fy = this.sampleFloor(worldPos.x, worldPos.y, worldPos.z);
      const groundY = fy !== null && Math.abs(fy - worldPos.y) <= 0.75 ? fy : worldPos.y;
      let entry = this.units.get(unit.unitId);
      if (!entry) {
        const ringColor = unit.team === 'player' ? 0x38bdf8 : 0xef4444;
        const catalogEntry = charCatalog.get(unit.role.characterId);
        const charGltf = catalogEntry?.gltfUrl;
        const canonicalRoleName = catalogEntry?.name ?? unit.role.name;
        const initialWeaponCode = resolveEffectiveWeaponCode(
          catalogEntry?.defaultWeaponCode,
          catalogEntry?.defaultSkillCategory
        );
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
          roleName: canonicalRoleName,
          modelUrl: charGltf,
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
          stanceGroup: initialWeaponCode > 0 ? 'blade' : 'unarmed',
          desiredWeaponCode: initialWeaponCode,
          desiredWeaponCategory: catalogEntry?.defaultSkillCategory,
        };
        this.units.set(unit.unitId, entry);

        if (charGltf) {
          const targetEntry = entry;
          const bId = state.battleId;
          const loadPromise = loadNativeCharacter(charGltf, ringColor)
            .then(async (handle) => {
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
              // 1:1 RoleInstance.SwitchAnimationToSkill(Wugongs[0]) on battle start
              if (targetEntry.alive && (targetEntry.desiredWeaponCode ?? 0) > 0) {
                await handle.mountWeapon?.(targetEntry.desiredWeaponCode, {
                  roleName: targetEntry.roleName,
                  modelUrl: targetEntry.modelUrl,
                  category: targetEntry.desiredWeaponCategory,
                });
              }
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
          entry.poisonDeathDelay = 0.25;
          entry.deathTimer = this.battleSpeed === 2 ? 1.5 : 2.6;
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

    const activeTurnKey = activeUnitId ? `${activeUnitId}:${state.turnSeq ?? 1}` : null;
    if (activeUnitId && activeTurnKey !== this.lastActiveKey) {
      this.lastActiveKey = activeTurnKey;
      const activeEntry = this.units.get(activeUnitId);
      if (activeEntry) {
        this.cameraRig.setBattleFocusTarget(activeEntry.targetPos, true);
      }
    }

    this.refreshTileColors();
  }

  public snapUnitToGrid(unitId: string, coord: GridCoord, facingRotY?: number): void {
    if (!this.state) return;
    const entry = this.units.get(unitId);
    if (!entry) return;
    const wp = gridToWorld(this.state.grid, coord);
    const fy = this.sampleFloor(wp.x, wp.y, wp.z);
    const finalY = fy !== null && Math.abs(fy - wp.y) <= 0.75 ? fy : wp.y;
    entry.moveQueue = [];
    entry.lungeTimer = 0;
    entry.col = coord.col;
    entry.row = coord.row;
    entry.targetPos.set(wp.x, finalY, wp.z);
    entry.rig.group.position.set(wp.x, finalY, wp.z);
    if (facingRotY !== undefined) {
      entry.baseRotY = facingRotY;
      entry.rig.group.rotation.y = facingRotY;
    }
    entry.gltf?.play('battle_idle');
    this.cameraRig.setBattleFocusTarget(entry.targetPos, true);
  }

  public switchUnitSkillStance(
    unitId: string,
    category?: SkillCategory,
    weaponCode?: number
  ): void {
    const entry = this.units.get(unitId);
    if (!entry || !entry.alive) return;
    const effectiveCode = resolveEffectiveWeaponCode(weaponCode, category);
    entry.desiredWeaponCode = effectiveCode;
    entry.desiredWeaponCategory = category;

    if (!entry.gltf) return;
    void entry.gltf.mountWeapon?.(effectiveCode, {
      roleName: entry.roleName,
      modelUrl: entry.modelUrl,
      category,
    });

    const nextGroup: 'blade' | 'unarmed' = effectiveCode > 0 ? 'blade' : 'unarmed';
    if (nextGroup === 'blade' && entry.stanceGroup !== 'blade') {
      entry.stanceGroup = 'blade';
      entry.gltf.play('pull_sword', true, () => {
        if (entry.alive) entry.gltf?.play('battle_idle');
      });
    } else {
      entry.stanceGroup = nextGroup;
      if (entry.moveQueue.length === 0) {
        entry.gltf.play('battle_idle');
      }
    }
  }

  public playUnitClip(unitId: string, clip: CharacterClipKey): void {
    const entry = this.units.get(unitId);
    if (!entry || !entry.alive || !entry.gltf) return;
    entry.gltf.play(clip, true, () => {
      if (entry.alive) entry.gltf?.play('battle_idle');
    });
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
    const inaccSet = new Set((this.overlay.inaccessible ?? []).map((c) => gridKey(c.col, c.row)));
    const affSet = new Set(this.overlay.affected.map((c) => gridKey(c.col, c.row)));
    const hoverK = this.overlay.hoverCell
      ? gridKey(this.overlay.hoverCell.col, this.overlay.hoverCell.row)
      : null;

    for (const [k, mesh] of this.tiles.entries()) {
      const mat = mesh.material as THREE.ShaderMaterial;
      if (!mat.uniforms?.uBaseState) continue;
      const baseY = (mesh.userData.baseY as number | undefined) ?? mesh.position.y;
      const baseState = inaccSet.has(k)
        ? 3.0
        : castSet.has(k)
          ? 2.0
          : reachSet.has(k)
            ? 1.0
            : 0.0;
      const rangeActive = affSet.has(k) ? 1.0 : 0.0;
      const hovered = k === hoverK && (baseState === 1.0 || baseState === 2.0) ? 1.0 : 0.0;

      mat.uniforms.uBaseState.value = baseState;
      mat.uniforms.uRangeActive.value = rangeActive;
      mat.uniforms.uHovered.value = hovered;
      mesh.renderOrder = rangeActive > 0.5 ? 5 : 4;
      mesh.position.y = baseY + (rangeActive > 0.5 ? 0.006 : 0.0);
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

    const baseDelay = this.battleSpeed === 2 ? 0.14 : 0.25;
    const impactDelay = req.behitDelayMs !== undefined ? Math.max(0.06, req.behitDelayMs / 1000) : baseDelay;
    const totalDur = req.durationMs !== undefined ? Math.max(impactDelay + 0.3, req.durationMs / 1000) : impactDelay + 0.5;

    // Attacker choreography (face target + weapon-matched attack anim)
    const activeId = req.attackerUnitId ?? this.state.turnOrder[this.state.activeUnitIndex];
    const attacker = activeId ? this.units.get(activeId) : undefined;
    if (attacker) {
      if (center && center.distanceToSquared(attacker.rig.group.position) > 0.01) {
        attacker.rig.group.rotation.y = Math.atan2(
          center.x - attacker.rig.group.position.x,
          center.z - attacker.rig.group.position.z
        );
        attacker.baseRotY = attacker.rig.group.rotation.y;
      }

      // 1:1 BattleLoop.CastOnce -> SwitchAnimationToSkill: mount exact weapon for this skill
      const effectiveWeaponCode = resolveEffectiveWeaponCode(req.weaponCode, req.category);
      attacker.desiredWeaponCode = effectiveWeaponCode;
      attacker.desiredWeaponCategory = req.category;
      attacker.stanceGroup = effectiveWeaponCode > 0 ? 'blade' : 'unarmed';
      void attacker.gltf?.mountWeapon?.(effectiveWeaponCode, {
        roleName: attacker.roleName,
        modelUrl: attacker.modelUrl,
        category: req.category,
      });

      const clip =
        effectiveWeaponCode > 0
          ? 'sword_attack'
          : req.category === 'anqi' || req.style === 'anqi'
            ? 'anqi'
            : req.style === 'golden_heal' || req.style === 'heal'
              ? 'use_item'
              : 'attack';
      attacker.gltf?.play(clip, true, () => attacker.gltf?.play('battle_idle'));

      // GhostShadow translucent afterimage clones matching jyx2 Jyx2SkillDisplayAsset.IsGhostShadowOn
      if (req.isGhostShadowOn) {
        const ghostColor = new THREE.Color(req.ghostShadowColor || '#38bdf8');
        const forwardVec = center
          ? center.clone().sub(attacker.rig.group.position).setY(0)
          : new THREE.Vector3(Math.sin(attacker.rig.group.rotation.y), 0, Math.cos(attacker.rig.group.rotation.y));
        if (forwardVec.lengthSq() > 1e-4) forwardVec.normalize();
        else forwardVec.set(0, 0, 1);
        const ghostLife = Math.max(0.55, Math.min(1.1, totalDur * 0.75));
        this.ghostEmitters.push({
          attacker,
          color: ghostColor,
          forwardVec,
          elapsed: 0,
          remaining: Math.min(totalDur, 0.95),
          interval: 0.16,
          nextSpawnAt: 0.08,
          spawnedCount: 0,
          maxCount: 4,
          ghostLife,
        });
      }
    }

    // Schedule delayed target hit-flash + BeHit reaction aligned with behitDelayMs
    const isHarmful = req.style !== 'golden_heal' && req.style !== 'heal';
    if (isHarmful) {
      for (const u of this.state.units) {
        if (req.cells.some((c) => c.col === u.col && c.row === u.row)) {
          const targetEntry = this.units.get(u.unitId);
          if (targetEntry && targetEntry !== attacker && (targetEntry.alive || targetEntry.pendingDeath || targetEntry.deathTimer > 0)) {
            if (!u.alive && targetEntry.pendingDeath) {
              targetEntry.deathTimer = Math.max(
                targetEntry.deathTimer,
                impactDelay + (this.battleSpeed === 2 ? 1.4 : 2.2)
              );
            }
            targetEntry.pendingHits.push({
              timer: impactDelay,
              flashColor: req.style === 'poison_mist' ? 0xc084fc : 0xfff0c0,
              playHitAnim: u.alive,
              isFatal: !u.alive && targetEntry.pendingDeath,
            });
          }
        }
      }
    }

    const hasAuthenticJyx2Layers = Boolean(req.castVfx || req.blockVfx || req.blockVfxAdd);
    if (hasAuthenticJyx2Layers) {
      const speedFactor = this.battleSpeed === 2 ? 0.55 : 1.0;
      const scaleLayer = (layer: typeof req.castVfx) =>
        layer
          ? {
              ...layer,
              delay: Number(((layer.delay ?? 0) * speedFactor).toFixed(3)),
            }
          : undefined;
      const originWorld =
        fromWorld ??
        (attacker ? attacker.rig.group.position.clone() : targets[0]?.clone() ?? new THREE.Vector3());
      this.vfx.spawnSkillLayers({
        castVfx: scaleLayer(req.castVfx),
        blockVfx: scaleLayer(req.blockVfx),
        blockVfxAdd: scaleLayer(req.blockVfxAdd),
        fromWorld: originWorld,
        targets,
        rotY: attacker?.rig.group.rotation.y,
        vfxConfig: req.vfxConfig,
        cellSize: this.state.grid.cellSize,
      });
    } else {
      const isProjectile =
        req.style === 'anqi' ||
        req.style === 'beam' ||
        req.style === 'frost' ||
        req.style === 'sword_rain';
      const leadOffset = isProjectile ? 0.30 : 0.14;
      const vfxDelay = Math.max(0, impactDelay - leadOffset);
      this.pendingVfxSpawns.push({
        timer: vfxDelay,
        style: req.style,
        vfxConfig: req.vfxConfig,
        targets,
        fromWorld,
        cellSize: this.state.grid.cellSize,
      });
    }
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
    // Trigger delayed skill VFX synchronized with behitDelay
    for (let i = this.pendingVfxSpawns.length - 1; i >= 0; i--) {
      const sp = this.pendingVfxSpawns[i];
      sp.timer -= dt;
      if (sp.timer <= 0) {
        this.vfx.spawn(sp.style, sp.targets, sp.fromWorld, sp.cellSize, sp.vfxConfig);
        this.pendingVfxSpawns.splice(i, 1);
      }
    }

    const cellSz = this.state?.grid.cellSize ?? 1.2;
    const stepDuration = 0.15 * (this.battleSpeed === 2 ? 0.55 : 1.0);
    const moveSpeed = cellSz / stepDuration;
    let activeEntry: BattleUnitEntry | null = null;
    for (const entry of this.units.values()) {
      if (!entry.rig.group.visible) continue;
      if (entry.active && entry.alive) activeEntry = entry;

      // Advance delayed hit-flash, BeHit SFX & deferred death/HP-drop timers
      let playedImpactSfx = false;
      for (let i = entry.pendingHits.length - 1; i >= 0; i--) {
        const hit = entry.pendingHits[i];
        hit.timer -= dt;
        if (hit.timer <= 0) {
          entry.gltf?.triggerHitFlash(hit.flashColor, 0.28);
          entry.displayedHpPct = entry.hpPct;
          if (!playedImpactSfx) {
            playedImpactSfx = true;
            audioEngine.playClip('behit.wav');
          }
          if (!entry.alive && entry.pendingDeath) {
            // 1:1 Jyx2AnimationBattleRole.BeHit -> DeadOrIdle -> ShowDeath
            const playDeathClip = () => {
              entry.pendingDeath = false;
              entry.gltf?.play('die', true, undefined, { clampWhenFinished: true, forceRestart: true });
            };
            if (entry.gltf?.actions.hit) {
              entry.gltf.play('hit', true, playDeathClip);
            } else {
              playDeathClip();
            }
          } else if (hit.playHitAnim && entry.alive) {
            entry.gltf?.play('hit', true, () => entry.gltf?.play('battle_idle'));
          }
          entry.pendingHits.splice(i, 1);
        }
      }

      if (entry.pendingHits.length === 0 && !entry.pendingDeath) {
        entry.displayedHpPct = THREE.MathUtils.lerp(
          entry.displayedHpPct,
          entry.hpPct,
          Math.min(1, dt * 14)
        );
      }

      // Let dying units complete BeHit -> ShowDeath collapse animation before hiding
      if (!entry.alive) {
        if (entry.pendingDeath && entry.pendingHits.length === 0) {
          entry.poisonDeathDelay -= dt;
          if (entry.poisonDeathDelay <= 0) {
            entry.pendingDeath = false;
            entry.displayedHpPct = entry.hpPct;
            entry.gltf?.play('die', true, undefined, { clampWhenFinished: true, forceRestart: true });
          }
        }
        entry.deathTimer = Math.max(0, entry.deathTimer - dt);
        entry.gltf?.update(dt);
        if (!entry.pendingDeath && entry.deathTimer <= 0) {
          entry.rig.group.visible = false;
        }
        continue;
      }

      entry.gltf?.update(dt);

      if (entry.moveQueue.length > 0 && entry.lungeTimer <= 0) {
        const nextWp = entry.moveQueue[0];
        const dx = nextWp.x - entry.rig.group.position.x;
        const dz = nextWp.z - entry.rig.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05) {
          const step = Math.min(dist, dt * moveSpeed);
          entry.rig.group.position.x += (dx / dist) * step;
          entry.rig.group.position.z += (dz / dist) * step;
          entry.rig.group.position.y = THREE.MathUtils.lerp(
            entry.rig.group.position.y,
            nextWp.y,
            Math.min(1, dt * 16)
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
      const dist = entry.rig.group.position.distanceTo(desired);
      if (dist > 0.06) {
        entry.rig.group.position.lerp(desired, Math.min(1, dt * moveSpeed * 1.4));
        if (entry.gltf) {
          entry.gltf.play('run');
        } else {
          const swing = Math.sin(elapsed * 13) * 0.55;
          entry.rig.leftLeg.rotation.x = swing;
          entry.rig.rightLeg.rotation.x = -swing;
        }
      } else {
        if (entry.gltf && (entry.gltf.currentAnim === 'walk' || entry.gltf.currentAnim === 'run')) {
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
          activeEntry.rig.group.position.y + 0.15,
          activeEntry.rig.group.position.z
        );
        // 1:1 CurrentBattleRoleTag.anim (1.5s cycle: 0..0.8s scale 1.0->0.625, rot 0->PI; 0.8..1.5s back)
        const cyc = elapsed % 1.5;
        const u = cyc <= 0.8 ? cyc / 0.8 : (1.5 - cyc) / 0.7;
        const s = u * u * (3 - 2 * u);
        this.focusRing.rotation.z = s * Math.PI;
        this.focusRing.scale.setScalar(1.0 - s * 0.375);
      } else {
        this.focusRing.visible = false;
      }
    }

    // Tick active GhostShadow emitters (periodic posed snapshots during attack animation)
    for (let i = this.ghostEmitters.length - 1; i >= 0; i--) {
      const em = this.ghostEmitters[i];
      em.elapsed += dt;
      em.remaining -= dt;
      while (em.spawnedCount < em.maxCount && em.elapsed >= em.nextSpawnAt) {
        em.spawnedCount++;
        em.nextSpawnAt += em.interval;
        const sourceRoot = em.attacker.gltf?.modelRoot ?? em.attacker.rig.group;
        sourceRoot.updateMatrixWorld(true);
        const cloneRoot = new THREE.Group();
        const ghostMats: THREE.ShaderMaterial[] = [];
        const depthMats: THREE.MeshBasicMaterial[] = [];
        const geos: THREE.BufferGeometry[] = [];
        const baseAlpha = Math.max(0.42, 0.85 - (em.spawnedCount - 1) * 0.12);

        sourceRoot.traverseVisible((child) => {
          const m = child as THREE.Mesh;
          if (
            !m.isMesh ||
            !m.geometry ||
            m.userData?.isJyx2Outline ||
            m.userData?.isJyx2GhostDepth ||
            m.userData?.isShadowsOnly
          ) {
            return;
          }
          const bakedGeo = bakeMeshSnapshotGeometry(m);
          geos.push(bakedGeo);
          m.updateWorldMatrix(true, false);

          const orderBase = 10 + (em.spawnedCount - 1) * 2;
          const depthMat = createGhostDepthMaterial(THREE.FrontSide, 'BattleGhostDepth');
          depthMats.push(depthMat);
          const dMesh = new THREE.Mesh(bakedGeo, depthMat);
          dMesh.applyMatrix4(m.matrixWorld);
          dMesh.renderOrder = orderBase;
          dMesh.userData = { isJyx2GhostDepth: true };
          cloneRoot.add(dMesh);

          const rimMat = createGhostShadowMaterial({
            name: 'BattleGhostShadow',
            rimColor: em.color,
            rimIntensity: 0.4,
            alpha: baseAlpha,
          });
          ghostMats.push(rimMat);
          const gMesh = new THREE.Mesh(bakedGeo, rimMat);
          gMesh.applyMatrix4(m.matrixWorld);
          gMesh.renderOrder = orderBase + 1;
          cloneRoot.add(gMesh);
        });

        if (geos.length > 0) {
          cloneRoot.position.addScaledVector(em.forwardVec, -em.spawnedCount * 0.18);
          this.battleGroup.add(cloneRoot);
          this.ghostShadows.push({
            root: cloneRoot,
            materials: ghostMats,
            depthMaterials: depthMats,
            geometries: geos,
            age: 0,
            duration: em.ghostLife,
            baseAlpha,
          });
        }
      }
      if (em.remaining <= 0 || em.spawnedCount >= em.maxCount) {
        this.ghostEmitters.splice(i, 1);
      }
    }

    // Advance GhostShadow clones
    for (let i = this.ghostShadows.length - 1; i >= 0; i--) {
      const gs = this.ghostShadows[i];
      gs.age += dt;
      if (gs.age < 0) continue;
      const frac = Math.min(1, gs.age / gs.duration);
      const fade = Math.max(0, 1 - frac);
      for (const gm of gs.materials) {
        gm.uniforms.uAlpha.value = gs.baseAlpha * fade;
      }
      if (frac >= 1) {
        this.battleGroup.remove(gs.root);
        for (const gm of gs.materials) gm.dispose();
        for (const dm of gs.depthMaterials) dm.dispose();
        for (const geo of gs.geometries) geo.dispose();
        this.ghostShadows.splice(i, 1);
      }
    }

    this.vfx.update(dt, this.cameraRig.camera);
    this.backdropMatAnims.update(elapsed, 0.35);
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    if (this.backdropGroup.children.length === 0) return null;
    this.floorRaycaster.set(new THREE.Vector3(x, refY + 2.5, z), new THREE.Vector3(0, -1, 0));
    const hits = this.floorRaycaster.intersectObject(this.backdropGroup, true);
    let bestY: number | null = null;
    let bestDiff = Infinity;
    for (const h of hits) {
      if (
        !h.object.visible ||
        h.object.userData?.isJyx2Outline ||
        h.object.userData?.isJyx2GhostDepth ||
        h.object.userData?.isShadowsOnly ||
        h.object.userData?.isJyx2Lightbeam
      ) {
        continue;
      }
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
    this.ghostEmitters = [];
    for (const gs of this.ghostShadows) {
      for (const gm of gs.materials) gm.dispose();
      for (const dm of gs.depthMaterials) dm.dispose();
      for (const geo of gs.geometries) geo.dispose();
    }
    this.ghostShadows = [];
    for (const child of [...this.battleGroup.children]) {
      if (child !== this.backdropGroup) {
        this.battleGroup.remove(child);
        disposeObjectSubtree(child);
      }
    }
  }
}
