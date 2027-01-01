import * as THREE from 'three';
import { prepareTerrainCulling } from '../pipeline/WorldTerrain';
import { locateFixtures, type SceneFixtures } from '../pipeline/Lanterns';
import { drawTacticalTiles, makeTileBatch, tacticalMaterial } from './TacticalTiles';
import {
  gridKey,
  gridToWorld,
  isCellBlocked,
  type BattleState,
  type GridCoord,
} from '../../core/battle/battleEngine';
import { battleSpeedFactor, clampBattleSpeed } from '../../core/battle/battleEngine';
import {
  disposeObjectSubtree,
  getGltfTextureReport,
  waitAnimationFrames,
  waitForPendingTextures,
  type SceneTextureReport,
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
import type { ItemDef, SceneLight, SkillCategory, SkillDef, SkillVfxConfig } from '../../core/schema/modSchema';
import { extractPunctualLightsFromObject } from '../core/glbLights';
import { getEffectiveStats } from '../../core/rpg/roleLogic';
import { loadNativeCharacter } from '../character/CharacterAnimator';
import {
  getCachedJyx2WeaponCatalog,
  loadJyx2WeaponCatalog,
  preloadBattleWeapons,
} from '../character/WeaponMountManager';
import {
  getCachedJyx2VfxPrefab,
  loadJyx2VfxCatalog,
  loadModVfxCatalog,
  preloadJyx2VfxPrefabAssets,
} from './Jyx2VfxPlayer';
import {
  resolveEffectiveWeaponCode,
  resolveWeaponMountFromCatalog,
} from '../../core/battle/jyx2WeaponTypes';
import {
  applyNativeWuxiaMaterials,
  collectGroundFoliageMaterials,
  separateInstancedMaterials,
  applySceneQuality,
  checkActorOccludedFromCamera,
  createGhostDepthMaterial,
  createGhostShadowMaterial,
  createMaterialAnimationContext,
  isTerrainMeshNode,
} from '../pipeline/NativeMaterialSystem';
import { findOceanSurface, NativeWaterSystem } from '../pipeline/NativeWaterSystem';
import { GRAPHICS_PROFILES } from '../core/graphicsQuality';
import { updateRockFloor } from '../pipeline/RockFooting';
import {
  buildSceneSurfaceHeightField,
  terrainGrid,
  type TerrainHeightField,
} from '../pipeline/TerrainGrid';
import { loadSceneWithTerrain, upgradeTerrainMaterial } from '../pipeline/NativeTerrainSystem';
import { finishCaveCutaway } from '../pipeline/CaveCutaway';
import { addTerrainBorder } from '../pipeline/TerrainBorder';
import { addLandscapeDetails } from '../pipeline/LandscapeDetails';
import {
  collectProtectedNodes,
  markShadowOnlySubtrees,
  optimizeStaticSceneBatches,
  repairUnskinnedSkinNodes,
} from '../pipeline/NativeSceneComposer';
import { createCharacterRig, poseFigure, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import { audioEngine } from '../../assets/audioEngine';
import type { CameraRig } from '../camera/CameraRig';
import { advanceBattlePath, BattleMotion } from './BattleMotion';
import { MartialArtsVfxEngine } from './MartialArtsVfxEngine';
import { isEmptyBuffText, listBuffBadges, type BuffBadge } from '../../core/battle/battleBuffs';

/** Up to four declared buffs a unit shows over its health bar. */
const overheadBuffs = (unit: { buffs?: Record<string, number>; buffTurns?: Record<string, number> }): BuffBadge[] =>
  unit.buffs ? listBuffBadges(unit).filter((b) => !b.undeclared && !isEmptyBuffText(b.text)).slice(0, 4) : [];

interface PendingHitReaction {
  timer: number;
  flashColor: number;
  playHitAnim: boolean;
  heading: number;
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

const _snapBonePool: THREE.Matrix4[] = [];
const _snapTmpMat = new THREE.Matrix4();
const _snapBaseP = new THREE.Vector3();
const _snapTmpP = new THREE.Vector3();
const _snapAccP = new THREE.Vector3();
const _snapBaseN = new THREE.Vector3();
const _snapTmpN = new THREE.Vector3();
const _snapAccN = new THREE.Vector3();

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
      while (_snapBonePool.length < boneCount) _snapBonePool.push(new THREE.Matrix4());
      for (let b = 0; b < boneCount; b++) {
        const m = _snapBonePool[b];
        _snapTmpMat.multiplyMatrices(skinned.skeleton.bones[b].matrixWorld, skinned.skeleton.boneInverses[b]);
        m.multiplyMatrices(skinned.bindMatrixInverse, _snapTmpMat).multiply(skinned.bindMatrix);
      }

      for (let i = 0; i < vCount; i++) {
        _snapBaseP.fromBufferAttribute(posAttr, i);
        _snapAccP.set(0, 0, 0);
        if (outNorm && normAttr) {
          _snapBaseN.fromBufferAttribute(normAttr, i);
          _snapAccN.set(0, 0, 0);
        }
        const i0 = skinIdxAttr.getX(i);
        const i1 = skinIdxAttr.getY(i);
        const i2 = skinIdxAttr.getZ(i);
        const i3 = skinIdxAttr.getW(i);
        const w0 = skinWtAttr.getX(i);
        const w1 = skinWtAttr.getY(i);
        const w2 = skinWtAttr.getZ(i);
        const w3 = skinWtAttr.getW(i);
        if (w0 !== 0 && i0 < boneCount) {
          const m = _snapBonePool[i0];
          _snapAccP.addScaledVector(_snapTmpP.copy(_snapBaseP).applyMatrix4(m), w0);
          if (outNorm) _snapAccN.addScaledVector(_snapTmpN.copy(_snapBaseN).transformDirection(m), w0);
        }
        if (w1 !== 0 && i1 < boneCount) {
          const m = _snapBonePool[i1];
          _snapAccP.addScaledVector(_snapTmpP.copy(_snapBaseP).applyMatrix4(m), w1);
          if (outNorm) _snapAccN.addScaledVector(_snapTmpN.copy(_snapBaseN).transformDirection(m), w1);
        }
        if (w2 !== 0 && i2 < boneCount) {
          const m = _snapBonePool[i2];
          _snapAccP.addScaledVector(_snapTmpP.copy(_snapBaseP).applyMatrix4(m), w2);
          if (outNorm) _snapAccN.addScaledVector(_snapTmpN.copy(_snapBaseN).transformDirection(m), w2);
        }
        if (w3 !== 0 && i3 < boneCount) {
          const m = _snapBonePool[i3];
          _snapAccP.addScaledVector(_snapTmpP.copy(_snapBaseP).applyMatrix4(m), w3);
          if (outNorm) _snapAccN.addScaledVector(_snapTmpN.copy(_snapBaseN).transformDirection(m), w3);
        }
        outPos[i * 3] = _snapAccP.x;
        outPos[i * 3 + 1] = _snapAccP.y;
        outPos[i * 3 + 2] = _snapAccP.z;
        if (outNorm) {
          if (_snapAccN.lengthSq() > 1e-8) _snapAccN.normalize();
          else _snapAccN.set(0, 1, 0);
          outNorm[i * 3] = _snapAccN.x;
          outNorm[i * 3 + 1] = _snapAccN.y;
          outNorm[i * 3 + 2] = _snapAccN.z;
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
  motion: BattleMotion;
  team: 'player' | 'enemy';
  col: number;
  row: number;
  name: string;
  roleName: string;
  /** `CharacterDef.id` (MOD weapon mounts by character). */
  characterId?: string;
  modelUrl?: string;
  hpPct: number;
  displayedHpPct: number;
  mpPct: number;
  poison: number;
  /** Declared buffs drawn over the health bar. */
  buffs: BuffBadge[];
  active: boolean;
  alive: boolean;
  pendingDeath: boolean;
  poisonDeathDelay: number;
  deathTimer: number;
  pendingHits: PendingHitReaction[];
  hasPendingGltf: boolean;
  fallbackRevealed?: boolean;
  skillId?: string;
  sampledAttack?: boolean;
  pendingAttack?: { timer: number; clip: CharacterClipKey; trail?: number; impact: number; color?: string };
  desiredWeaponCode?: number;
  desiredWeaponCategory?: SkillCategory;
}

let cachedBlockTextures: {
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
  return cachedBlockTextures ??= { roleTag: createBattleRoleTagTexture() };
}

export class BattleStageRenderer {
  public readonly battleGroup = new THREE.Group();
  private readonly backdropGroup = new THREE.Group();
  private readonly vfx: MartialArtsVfxEngine;
  private readonly backdropMatAnims = createMaterialAnimationContext();
  private readonly lastOccCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private readonly lastOccActorPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  private actorOccluded = false;

  // Pick proxies cover the whole board, even while the overlay is hidden.
  private tiles = new Map<string, THREE.Mesh>();
  private tileBatch: THREE.InstancedMesh | null = null;
  private units = new Map<string, BattleUnitEntry>();
  private ghostShadows: GhostShadowClone[] = [];
  private ghostEmitters: GhostShadowEmitter[] = [];
  private pendingVfxSpawns: PendingVfxSpawn[] = [];
  private focusRing: THREE.Mesh | null = null;
  private lastActiveKey: string | null = null;
  private state: BattleState | null = null;
  private modId = '';
  private skills = new Map<string, SkillDef>();
  private items = new Map<string, ItemDef>();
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
  private terrainMeshes: THREE.Mesh[] = [];
  private surfaceHeightField: TerrainHeightField | null = null;
  private groundFoliageMaterials: THREE.Material[] = [];
  private embeddedLights: SceneLight[] = [];
  private fixtures?: SceneFixtures;

  public getTerrainMeshes(): THREE.Mesh[] {
    return this.terrainMeshes;
  }

  public getSurfaceHeightField(): TerrainHeightField | null {
    return this.surfaceHeightField;
  }

  public getGroundFoliageMaterials(): THREE.Material[] {
    return this.groundFoliageMaterials;
  }
  /** Plays the clips an arena GLB carries (spectators standing beside the field). */
  private backdropMixer: THREE.AnimationMixer | null = null;
  private builtGridSig: string | null = null;
  private battleSpeed = 1;
  /** Animation time multiplier at the current battle speed (1× → 1, 2× → 0.55). */
  private get speedFactor(): number {
    return battleSpeedFactor(this.battleSpeed);
  }
  /** Value at the current speed, exact at 1× (`normal`) and 2× (`fast`), scaled beyond. */
  private bySpeed(normal: number, fast: number): number {
    return normal * Math.pow(fast / normal, Math.log2(clampBattleSpeed(this.battleSpeed)));
  }
  private loadSeq = 0;
  private isLoadingAssets = false;
  private pendingUnitLoads = new Set<Promise<void>>();
  private floorRaycaster = new THREE.Raycaster();
  /** Cached non-decorative ground/backdrop meshes used only when surfaceHeightField misses. */
  private floorRaycastTargets: THREE.Object3D[] = [];
  /** Floor heights already sampled on the loaded arena (a ray through a whole arena takes tens of ms). */
  private readonly floorCache = new Map<string, number | null>();
  private unitPickBox = new THREE.Box3();
  private unitPickHit = new THREE.Vector3();
  private cameraRig: CameraRig;
  private quality: GraphicsQuality = 'extreme';
  private maxAnisotropy = GRAPHICS_PROFILES.extreme.anisotropy;
  private samples = GRAPHICS_PROFILES.extreme.samples;
  private readonly water = new NativeWaterSystem();

  constructor(cameraRig: CameraRig) {
    this.cameraRig = cameraRig;
    this.battleGroup.name = 'NativeBattleStage';
    this.battleGroup.visible = false;
    this.backdropGroup.name = 'BattleBackdrop';
    this.battleGroup.add(this.backdropGroup);
    this.vfx = new MartialArtsVfxEngine(this.battleGroup);
  }

  public setQuality(
    q: GraphicsQuality, aniso = GRAPHICS_PROFILES[q].anisotropy, samples = GRAPHICS_PROFILES[q].samples,
    keepTextureFilters = false
  ): void {
    this.quality = q;
    this.samples = samples;
    this.vfx.setParticleDensity(GRAPHICS_PROFILES[q].particles);
    this.maxAnisotropy = aniso;
    applySceneQuality(this.battleGroup, q, keepTextureFilters ? null : aniso, samples);
  }

  public setSkillCatalog(modId: string, skills: readonly SkillDef[], items: readonly ItemDef[] = []): void {
    this.modId = modId;
    this.skills = new Map(skills.map(skill => [skill.id, skill]));
    this.items = new Map(items.map(item => [item.id, item]));
  }

  public setBattleSpeed(speed: number): void {
    this.battleSpeed = clampBattleSpeed(speed);
    for (const entry of this.units.values()) {
      entry.gltf?.setTimeScale(1 / this.speedFactor);
    }
  }

  public setBattleCameraFollow(enabled: boolean): void {
    this.cameraRig.setBattleFollowActiveUnit(enabled);
    if (enabled) this.recenterActiveUnit();
  }

  /** MOD-pinned battle camera (`BattleDef.fixedCamera`): no following, orbit, pan or zoom. */
  public setBattleCameraFixed(fixed: boolean): void {
    this.cameraRig.setBattleFixed(fixed);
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

    const castSet = new Set(this.overlay.castable.map((c) => gridKey(c.col, c.row)));
    const reachSet = new Set(this.overlay.reachable.map((c) => gridKey(c.col, c.row)));
    const filterTeam =
      castSet.size > 0 && !this.overlay.preferTilePick ? this.overlay.targetTeam : undefined;

    let unitCoord: GridCoord | null = null;
    let bestUnitDistSq = Infinity;
    const halfR = Math.max(0.38, (this.state?.grid.cellSize ?? 1.2) * 0.42);
    for (const entry of this.units.values()) {
      if (!entry.alive || !entry.rig.group.visible) continue;
      if (filterTeam && entry.team !== filterTeam) continue;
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

    if (castSet.size > 0) {
      if (this.overlay.preferTilePick) {
        if (tileCoord && castSet.has(gridKey(tileCoord.col, tileCoord.row))) {
          return tileCoord;
        }
        if (unitCoord && castSet.has(gridKey(unitCoord.col, unitCoord.row))) {
          return unitCoord;
        }
        return tileCoord ?? unitCoord;
      }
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

  private arenaCenter(meta: Jyx2SceneMeta | null): THREE.Vector3 {
    const grid = this.state?.grid;
    const active = grid?.worldCells ? Object.values(grid.worldCells) : [];
    const cells = active.length ? active : meta?.battleCells;
    const center = new THREE.Vector3();
    if (cells?.length) {
      for (const point of cells) center.add(point);
      return center.divideScalar(cells.length);
    }
    return grid ? center.set(
      grid.originX + grid.cols * grid.cellSize / 2, 0,
      grid.originZ + grid.rows * grid.cellSize / 2
    ) : center;
  }

  public async setBattleSceneAssets(
    gltfUrl: string | undefined,
    metaUrl: string | undefined,
    opts: {
      battleSessionKey?: string;
      battleId?: string;
      shadowOnlyNodePaths?: string[];
      staticTerrainRange?: boolean;
      onLoading?: (loading: boolean, key?: string, name?: string) => void;
      onConfigureLighting?: (
        meta: Jyx2SceneMeta | null,
        center: THREE.Vector3,
        fixtures?: SceneFixtures,
        terrainMeshes?: THREE.Mesh[],
        surfaceHeightField?: TerrainHeightField | null,
        groundFoliageMaterials?: THREE.Material[],
        embeddedLights?: SceneLight[]
      ) => void;
      onWarmupShaders?: () => Promise<void> | void;
      onError?: (err: unknown, url: string) => void;
      onTextureIssue?: (report: SceneTextureReport, metaError: string | null, url: string) => void;
    } = {}
  ): Promise<void> {
    const reqKey =
      opts.battleSessionKey ??
      (this.state
        ? `${this.state.battleId}:${this.state.sessionId ?? 0}`
        : opts.battleId ?? null);
    const reqName = this.state?.battleName || '战场';

    if (!gltfUrl) {
      const seq = ++this.loadSeq;
      this.loadedSceneUrl = null;
      this.loadedSessionKey = reqKey;
      this.loadedMeta = null;
      this.clearBackdrop();
      opts.onConfigureLighting?.(null, this.arenaCenter(null));
      if (this.pendingUnitLoads.size > 0) {
        this.isLoadingAssets = true;
        opts.onLoading?.(true, reqKey ?? undefined, reqName);
        try {
          await Promise.resolve();
          await this.awaitPendingUnits(seq, 8000);
          await waitForPendingTextures(3500);
          if (this.loadSeq !== seq) return;
          await opts.onWarmupShaders?.();
          if (this.loadSeq !== seq) return;
          await waitAnimationFrames(2);
        } finally {
          if (this.loadSeq === seq) {
            this.isLoadingAssets = false;
            opts.onLoading?.(false, reqKey ?? undefined, reqName);
          }
        }
      } else {
        this.isLoadingAssets = false;
        opts.onLoading?.(false, reqKey ?? undefined, reqName);
      }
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
        await this.awaitPendingUnits(seq, 10000);
        await waitForPendingTextures(3500);
        if (this.loadSeq !== seq) return;
        for (const mesh of this.tiles.values()) {
          const coord = mesh.userData.battleCell as GridCoord | undefined;
          const refY = coord && this.state ? gridToWorld(this.state.grid, coord).y : 0;
          const fy = this.sampleFloor(mesh.position.x, refY, mesh.position.z);
          const nextY = (fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY) + 0.055;
          mesh.position.y = nextY;
          mesh.userData.baseY = nextY;
          mesh.updateMatrixWorld();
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
        opts.onConfigureLighting?.(
          this.loadedMeta,
          this.arenaCenter(this.loadedMeta),
          this.fixtures,
          this.terrainMeshes,
          this.surfaceHeightField,
          this.groundFoliageMaterials,
          this.embeddedLights
        );
        await opts.onWarmupShaders?.();
        if (this.loadSeq !== seq) return;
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
    this.isLoadingAssets = true;
    opts.onLoading?.(true, reqKey ?? undefined, reqName);
    try {
      const { gltf, meta, metaError, terrainTextureFailures } = await loadSceneWithTerrain(gltfUrl, metaUrl);
      if (this.loadSeq !== seq) {
        disposeObjectSubtree(gltf.scene);
        return;
      }

      const rawReport = getGltfTextureReport(gltf);
      let battleTextureReport: SceneTextureReport | undefined =
        rawReport || terrainTextureFailures.length > 0
          ? {
              total: rawReport?.total ?? 0,
              failed: rawReport?.failed ?? 0,
              terrainFailed: rawReport?.terrainFailed ?? 0,
              failedSamples: [...(rawReport?.failedSamples ?? [])],
            }
          : undefined;
      const seenTerrainErr = new Set<string>();
      const recordTerrainFailure = (info: { url: string; resolvedUrl: string; reason: string }) => {
        const key = info.url || info.resolvedUrl;
        if (!key || seenTerrainErr.has(key)) return;
        seenTerrainErr.add(key);
        const rep = battleTextureReport ?? { total: 0, failed: 0, terrainFailed: 0, failedSamples: [] };
        rep.terrainFailed++;
        if (rep.failedSamples.length < 6) {
          rep.failedSamples.push({ uri: info.url, url: info.resolvedUrl || info.url, reason: info.reason });
        }
        battleTextureReport = rep;
      };
      for (const f of terrainTextureFailures) {
        recordTerrainFailure({ url: f.uri, resolvedUrl: f.url, reason: f.reason });
      }

      this.loadedSceneUrl = gltfUrl;
      this.loadedMeta = meta;
      const bRoot = gltf.scene;
      this.embeddedLights = extractPunctualLightsFromObject(bRoot, {
        strip: true,
        sourceGltfUrl: gltfUrl,
      });
      repairUnskinnedSkinNodes(bRoot);
      let terrainMesh: THREE.Mesh | null = null;
      const terrainMeshes: THREE.Mesh[] = [];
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
          if (isTerrainMeshNode(obj)) {
            terrainMesh = obj as THREE.Mesh;
            terrainMeshes.push(terrainMesh);
          }
        }
      });

      markShadowOnlySubtrees(bRoot, nodesByPath, opts.shadowOnlyNodePaths);

      applyNativeWuxiaMaterials(bRoot, {
        sceneUrl: gltfUrl,
        filterSurfaces: true,
        defaultShader: 'static',
        viewTarget: this.backdropMatAnims.viewTarget,
        cutoutWeight: this.backdropMatAnims.cutoutWeight,
        terrainSplat: meta?.terrainSplat,
        terrainMesh,
        terrainMeshes,
        maxAnisotropy: this.maxAnisotropy,
        waterSystem: this.water,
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
      if (terrainMesh && terrainMeshes.length === 1 && meta?.terrainSplat) {
        upgradeTerrainMaterial(terrainMesh, meta.terrainSplat, false, undefined, undefined, recordTerrainFailure);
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
        } else {
          const tm = terrainMesh as THREE.Mesh | null;
          if (tm) {
            const ocean = findOceanSurface(bRoot, tm);
            const posAttr = tm.geometry.getAttribute('position');
            if (ocean && posAttr && posAttr.count > 0) {
              bRoot.updateWorldMatrix(true, true);
              const tmp = new THREE.Vector3();
              let sumX = 0, sumY = 0, sumZ = 0, count = 0;
              const stride = Math.max(1, Math.floor(posAttr.count / 2000));
              for (let i = 0; i < posAttr.count; i += stride) {
                tmp.fromBufferAttribute(posAttr, i).applyMatrix4(tm.matrixWorld);
                if (tmp.y > ocean.level + 0.05) {
                  sumX += tmp.x;
                  sumY += tmp.y;
                  sumZ += tmp.z;
                  count++;
                }
              }
              if (count > 0) {
                ax = sumX / count;
                ay = sumY / count;
                az = sumZ / count;
              }
            }
          }
        }
        bRoot.position.set(gcx - ax, -ay, gcz - az);
        if (terrainMesh) updateRockFloor(terrainMesh);
      }

      this.terrainMeshes = terrainMeshes;
      const protectedNodes = collectProtectedNodes(bRoot, nodesByPath, [], gltf.animations);
      const enableTerrainCulling = prepareTerrainCulling(bRoot, terrainMeshes, protectedNodes, opts.staticTerrainRange);
      for (const tm of terrainMeshes) protectedNodes.add(tm);
      this.backdropGroup.add(bRoot);
      this.fixtures = locateFixtures(bRoot);
      if (terrainMesh && terrainMeshes.length === 1) addTerrainBorder(bRoot, terrainMesh, this.backdropGroup);
      else if (!terrainMesh) finishCaveCutaway(bRoot);
      addLandscapeDetails(bRoot, this.backdropGroup, protectedNodes, terrainMesh, this.backdropMatAnims);
      optimizeStaticSceneBatches(bRoot, protectedNodes, this.backdropGroup, 24, true);
      separateInstancedMaterials(this.backdropGroup);
      this.groundFoliageMaterials = collectGroundFoliageMaterials(this.backdropGroup);
      const baseBattleGrid =
        terrainMesh && terrainMeshes.length === 1 ? terrainGrid(terrainMesh) : null;
      this.surfaceHeightField?.dispose();
      this.surfaceHeightField = buildSceneSurfaceHeightField(this.backdropGroup, {
        terrainMesh,
        baseTerrainGrid: baseBattleGrid,
      });
      enableTerrainCulling?.();
      if (gltf.animations?.length) {
        const mixer = new THREE.AnimationMixer(bRoot);
        gltf.animations.forEach((clip, idx) => {
          const action = mixer.clipAction(clip);
          action.time = (idx * 0.43) % Math.max(0.1, clip.duration);
          action.play();
        });
        this.backdropMixer = mixer;
      }
      this.backdropGroup.updateMatrixWorld(true);
      this.floorCache.clear();
      this.rebuildFloorRaycastTargets();
      applySceneQuality(this.backdropGroup, this.quality, this.maxAnisotropy, this.samples);

      // Snap tiles and units onto loaded battle GLB floor heights (clamped against roof rays)
      for (const mesh of this.tiles.values()) {
        const coord = mesh.userData.battleCell as GridCoord | undefined;
        const refY = coord && this.state ? gridToWorld(this.state.grid, coord).y : 0;
        const fy = this.sampleFloor(mesh.position.x, refY, mesh.position.z);
        const nextY = (fy !== null && Math.abs(fy - refY) <= 0.75 ? fy : refY) + 0.055;
        mesh.position.y = nextY;
        mesh.userData.baseY = nextY;
        mesh.updateMatrixWorld();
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
      opts.onConfigureLighting?.(
        meta,
        this.arenaCenter(meta),
        this.fixtures,
        this.terrainMeshes,
        this.surfaceHeightField,
        this.groundFoliageMaterials,
        this.embeddedLights
      );

      await this.awaitPendingUnits(seq, 10000);
      if (this.loadSeq !== seq) return;
      await waitForPendingTextures(3500);
      if (this.loadSeq !== seq) return;
      if (
        battleTextureReport &&
        (battleTextureReport.failed > 0 || battleTextureReport.terrainFailed > 0)
      ) {
        opts.onTextureIssue?.(battleTextureReport, metaError, gltfUrl);
      } else if (metaError) {
        opts.onTextureIssue?.(
          { total: 0, failed: 0, terrainFailed: 0, failedSamples: [] },
          metaError,
          gltfUrl
        );
      }
      await opts.onWarmupShaders?.();
      if (this.loadSeq !== seq) return;
      await waitAnimationFrames(2);
    } catch (err) {
      if (this.loadSeq === seq) this.loadedSceneUrl = null;
      console.warn(`[BattleStageRenderer] Failed loading battle GLB ${gltfUrl}:`, err);
      if (this.loadSeq === seq) opts.onError?.(err, gltfUrl);
    } finally {
      if (this.loadSeq === seq) {
        this.isLoadingAssets = false;
        opts.onLoading?.(false, reqKey ?? undefined, reqName);
      }
    }
  }

  private async awaitPendingUnits(seq: number, budgetMs: number): Promise<void> {
    const deadline = Date.now() + budgetMs;
    while (this.pendingUnitLoads.size > 0 && this.loadSeq === seq) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const batch = Array.from(this.pendingUnitLoads);
      await Promise.race([
        Promise.allSettled(batch),
        new Promise<void>((r) => setTimeout(r, remaining)),
      ]);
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

    const mid = gridToWorld(state.grid, { col: Math.floor(state.grid.cols / 2), row: Math.floor(state.grid.rows / 2) });
    this.vfx.setAmbient(state.ambientVfx ?? [], new THREE.Vector3(mid.x, mid.y, mid.z));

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

      const tileGeo = new THREE.PlaneGeometry(state.grid.cellSize, state.grid.cellSize);
      const mat = tacticalMaterial();
      for (let r = 0; r < state.grid.rows; r++) {
        for (let c = 0; c < state.grid.cols; c++) {
          const coord = { col: c, row: r };
          if (isCellBlocked(state.grid, coord)) continue;
          const mesh = new THREE.Mesh(tileGeo, mat);
          mesh.rotation.x = -Math.PI / 2;
          mesh.renderOrder = 4;
          const pos = gridToWorld(state.grid, coord);
          const fy = this.sampleFloor(pos.x, pos.y, pos.z);
          const finalY = fy !== null && Math.abs(fy - pos.y) <= 0.75 ? fy : pos.y;
          mesh.position.set(pos.x, finalY + 0.055, pos.z);
          // Pick proxies are deliberately not children of the draw scene.
          mesh.updateMatrixWorld();
          mesh.userData = { battleCell: coord, baseY: finalY + 0.055 };
          this.tiles.set(gridKey(c, r), mesh);
        }
      }
      this.tileBatch = makeTileBatch(tileGeo, mat, this.tiles.size);
      this.battleGroup.add(this.tileBatch);

      const activeId = state.turnOrder[state.activeUnitIndex];
      const firstUnit = state.units.find((u) => u.unitId === activeId) ?? state.units[0];
      const focusCenter = !this.cameraRig.isBattleFixed() && firstUnit
        ? (() => {
            const p = gridToWorld(state.grid, { col: firstUnit.col, row: firstUnit.row });
            return new THREE.Vector3(p.x, p.y, p.z);
          })()
        : this.arenaCenter(this.loadedMeta);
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
            for (const m of Object.values(cat.byCharacterId?.[u.role.characterId] ?? {})) extraIds.add(m.weaponId);
            for (const m of Object.values(roleMounts ?? {})) extraIds.add(m.weaponId);
            for (const m of Object.values(modelMounts ?? {})) extraIds.add(m.weaponId);
            // Also preload default weapons required by each participant's learned skills (e.g. 五轮大法 weaponCode=3)
            for (const learned of u.role.skills) {
              const sk = this.skills.get(learned.skillId);
              if (!sk) continue;
              const code = resolveEffectiveWeaponCode(sk.weaponCode, sk.category);
              if (!code) continue;
              const resolvedMount = resolveWeaponMountFromCatalog(cat, code, {
                characterId: u.role.characterId,
                roleName: rName,
                modelUrl: cInfo?.gltfUrl,
              });
              const wid = resolvedMount?.weaponId ?? cat.defaults[String(code)];
              if (wid) extraIds.add(wid);
            }
          }
        }
        await preloadBattleWeapons(extraIds);
      })()
        .catch(() => {})
        .finally(() => {
          this.pendingUnitLoads.delete(weaponPreloadPromise);
        });
      this.pendingUnitLoads.add(weaponPreloadPromise);

      // Background-preload ALL VFX textures, flipbooks, and 3D meshes used by this battle's participants
      // so the very first cast of skills like 九阳神功 / 五轮大法 / 降龙十八掌 has zero download/decode hitch.
      const skillIdsInBattle = new Set<string>();
      for (const u of state.units) {
        for (const learned of u.role.skills) skillIdsInBattle.add(learned.skillId);
      }
      if (skillIdsInBattle.size > 0) {
        const vfxPreloadPromise = (async () => {
          await Promise.all([loadJyx2VfxCatalog(), loadModVfxCatalog()]);
          const prefabsToWarm = new Map<string, ReturnType<typeof getCachedJyx2VfxPrefab>>();
          for (const sid of skillIdsInBattle) {
            const sk = this.skills.get(sid);
            if (!sk) continue;
            for (const layer of [sk.castVfx, sk.blockVfx, sk.blockVfxAdd]) {
              const pid = layer?.prefabId;
              if (!pid || prefabsToWarm.has(pid)) continue;
              const def = getCachedJyx2VfxPrefab(pid);
              if (def) {
                prefabsToWarm.set(pid, def);
              }
            }
          }
          await Promise.allSettled(
            Array.from(prefabsToWarm.values())
              .filter((d): d is NonNullable<typeof d> => Boolean(d))
              .map((d) => preloadJyx2VfxPrefabAssets(d, 6000))
          );
        })()
          .catch(() => {})
          .finally(() => {
            this.pendingUnitLoads.delete(vfxPreloadPromise);
          });
        this.pendingUnitLoads.add(vfxPreloadPromise);
      }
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
        const isEmptyModel = unit.role.modelStyle === 'none' || charGltf === 'none';
        const effectiveGltf = isEmptyModel ? undefined : charGltf;
        const canonicalRoleName = catalogEntry?.name ?? unit.role.name;
        const skillId = unit.role.skills[0]?.skillId;
        const first = skillId === undefined ? undefined : this.skills.get(skillId);
        const category = first?.category ?? catalogEntry?.defaultSkillCategory;
        const initialWeaponCode = resolveEffectiveWeaponCode(
          first ? first.weaponCode : catalogEntry?.defaultWeaponCode, category
        );
        const rig = createCharacterRig(isEmptyModel ? 'none' : (unit.role.modelStyle as never), ringColor);
        rig.group.position.set(worldPos.x, groundY, worldPos.z);
        rig.group.rotation.y = unit.facingRotY;
        rig.group.visible = !effectiveGltf && unit.alive;
        this.battleGroup.add(rig.group);
        const unitEff = getEffectiveStats(unit.role, this.items);
        const effMaxHp = Math.max(1, unitEff.maxHp);
        const effMaxMp = Math.max(1, unitEff.maxMp);
        entry = {
          rig,
          targetPos: new THREE.Vector3(worldPos.x, groundY, worldPos.z),
          moveQueue: [],
          baseRotY: unit.facingRotY,
          motion: new BattleMotion(rig.group),
          team: unit.team,
          col: unit.col,
          row: unit.row,
          name: unit.role.name,
          roleName: canonicalRoleName,
          characterId: unit.role.characterId,
          modelUrl: effectiveGltf,
          hpPct: Math.min(1, unit.role.hp / effMaxHp),
          displayedHpPct: Math.min(1, unit.role.hp / effMaxHp),
          mpPct: Math.min(1, unit.role.mp / effMaxMp),
          poison: unit.role.poison,
          buffs: overheadBuffs(unit),
          active: unit.unitId === activeUnitId,
          alive: unit.alive,
          pendingDeath: false,
          poisonDeathDelay: 0,
          deathTimer: 0,
          pendingHits: [],
          hasPendingGltf: Boolean(effectiveGltf),
          skillId,
          desiredWeaponCode: initialWeaponCode,
          desiredWeaponCategory: category,
        };
        this.units.set(unit.unitId, entry);

        if (effectiveGltf) {
          const targetEntry = entry;
          const bId = state.battleId;
          // If mobile network takes >1.2s to deliver the character GLB, reveal the procedural rig
          // placeholder so units are never invisible floating HP bars, then swap seamlessly on arrival.
          const fallbackTimer =
            typeof window !== 'undefined'
              ? window.setTimeout(() => {
                  if (
                    this.state?.battleId === bId &&
                    this.units.get(unit.unitId) === targetEntry &&
                    targetEntry.hasPendingGltf &&
                    !targetEntry.gltf &&
                    targetEntry.alive
                  ) {
                    targetEntry.fallbackRevealed = true;
                    targetEntry.rig.group.visible = true;
                  }
                }, 1200)
              : null;
          const loadPromise = loadNativeCharacter(effectiveGltf, ringColor, { battle: true, maxAnisotropy: this.maxAnisotropy })
            .then(async (handle) => {
              if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
              if (this.state?.battleId !== bId || this.units.get(unit.unitId) !== targetEntry) {
                disposeObjectSubtree(handle.group);
                return;
              }
              const visual = targetEntry.motion.visual;
              disposeObjectSubtree(visual);
              visual.clear();
              visual.add(handle.group);
              handle.ringMesh.visible = false;
              targetEntry.rig.ringMesh = handle.ringMesh;
              targetEntry.gltf = handle;
              targetEntry.hasPendingGltf = false;
              targetEntry.fallbackRevealed = false;
              targetEntry.rig.group.visible = targetEntry.alive || targetEntry.deathTimer > 0;
              handle.setTimeScale(1 / this.speedFactor);
              applySceneQuality(handle.group, this.quality, this.maxAnisotropy, this.samples);
              this.bindSkillMotion(targetEntry);
              handle.play(targetEntry.alive ? 'battle_idle' : 'die', !targetEntry.alive, undefined, {
                fadeDuration: 0,
                clampWhenFinished: true,
              });
              // 1:1 RoleInstance.SwitchAnimationToSkill(Wugongs[0]) on battle start
              if (targetEntry.alive && (targetEntry.desiredWeaponCode ?? 0) > 0) {
                await handle.mountWeapon?.(targetEntry.desiredWeaponCode, {
                  roleName: targetEntry.roleName,
                  characterId: targetEntry.characterId,
                  modelUrl: targetEntry.modelUrl,
                  category: targetEntry.desiredWeaponCategory,
                });
              }
            })
            .catch(() => {
              if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
              targetEntry.hasPendingGltf = false;
              targetEntry.fallbackRevealed = false;
              if (this.state?.battleId === bId) {
                targetEntry.rig.group.visible = targetEntry.alive || targetEntry.deathTimer > 0;
              }
            })
            .finally(() => {
              if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
              this.pendingUnitLoads.delete(loadPromise);
            });
          this.pendingUnitLoads.add(loadPromise);
        }
      } else {
        const wasAlive = entry.alive;
        entry.targetPos.set(worldPos.x, groundY, worldPos.z);
        entry.baseRotY = unit.facingRotY;
        if (entry.moveQueue.length === 0) {
          entry.motion.face(unit.facingRotY);
        }
        const unitEff = getEffectiveStats(unit.role, this.items);
        entry.col = unit.col;
        entry.row = unit.row;
        entry.hpPct = Math.min(1, unit.role.hp / Math.max(1, unitEff.maxHp));
        entry.mpPct = Math.min(1, unit.role.mp / Math.max(1, unitEff.maxMp));
        entry.poison = unit.role.poison;
        entry.buffs = overheadBuffs(unit);
        entry.active = unit.unitId === activeUnitId;

        if (wasAlive && !unit.alive) {
          entry.alive = false;
          entry.pendingDeath = true;
          entry.poisonDeathDelay = 0.25;
          entry.deathTimer = this.bySpeed(2.6, 1.5);
        }
      }

      if (entry.hasPendingGltf && !entry.fallbackRevealed) {
        entry.rig.group.visible = false;
      } else if (entry.alive) {
        entry.rig.group.visible = true;
      } else if (entry.deathTimer <= 0) {
        entry.rig.group.visible = false;
      }
      if (!entry.gltf && !entry.rig.group.userData.isEmptyModel) {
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
    entry.motion.reset();
    entry.col = coord.col;
    entry.row = coord.row;
    entry.targetPos.set(wp.x, finalY, wp.z);
    entry.rig.group.position.set(wp.x, finalY, wp.z);
    if (facingRotY !== undefined) {
      entry.baseRotY = facingRotY;
      entry.rig.group.rotation.y = facingRotY;
    }
    entry.gltf?.play('battle_idle');
    entry.gltf?.resetSpringBones?.();
    this.cameraRig.setBattleFocusTarget(entry.targetPos, true);
  }

  private bindSkillMotion(entry: BattleUnitEntry): void {
    const skill = entry.skillId !== undefined ? this.skills.get(entry.skillId) : undefined;
    entry.sampledAttack = entry.gltf?.equipBattleSkill?.(
      this.modId,
      entry.skillId,
      skill?.name,
      skill?.motion,
      skill?.customMotionClips
    );
  }

  public switchUnitSkillStance(
    unitId: string,
    category?: SkillCategory,
    weaponCode?: number,
    skillId?: string
  ): void {
    const entry = this.units.get(unitId);
    if (!entry || !entry.alive || skillId === undefined) return;
    const effectiveCode = resolveEffectiveWeaponCode(weaponCode, category);
    const changed = entry.skillId !== skillId;
    entry.skillId = skillId;
    entry.desiredWeaponCode = effectiveCode;
    entry.desiredWeaponCategory = category;
    if (!entry.gltf) return;
    if (changed) this.bindSkillMotion(entry);
    void entry.gltf.mountWeapon?.(effectiveCode, {
      roleName: entry.roleName,
      characterId: entry.characterId,
      modelUrl: entry.modelUrl,
      category,
    });
    if (changed && entry.moveQueue.length === 0) entry.gltf.play('battle_idle');
  }

  private startAttack(entry: BattleUnitEntry) {
    const pending = entry.pendingAttack;
    if (!pending || entry.hasPendingGltf) return;
    entry.pendingAttack = undefined;
    const clip = entry.sampledAttack && pending.clip === 'sword_attack' ? 'attack' : pending.clip;
    entry.gltf?.play(clip, true, () => {
      if (entry.alive) entry.gltf?.play('battle_idle');
    }, { forceRestart: true });
    if (pending.trail) {
      this.vfx.traceBlade(entry.motion.visual, pending.trail, pending.impact, this.battleSpeed >= 1.5, pending.color);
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
    entry.gltf?.play('run');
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
    if (this.tileBatch) drawTacticalTiles(this.tileBatch, this.tiles, this.overlay);
  }

  /** Aim at the actual floor, not the floating numbers above a unit's head. */
  public tileScreenPoint(coord: GridCoord, width: number, height: number, keepInView = false) {
    const tile = this.tiles.get(gridKey(coord.col, coord.row));
    let worldPos: THREE.Vector3 | null = tile ? tile.position : null;
    if (!worldPos && !keepInView && this.state) {
      const wp = gridToWorld(this.state.grid, coord);
      worldPos = new THREE.Vector3(wp.x, wp.y, wp.z);
    }
    if (!worldPos) return null;
    const p = worldPos.clone().project(this.cameraRig.camera);
    if (keepInView && (p.x < -.73 || p.x > .45 || p.y < -.55 || p.y > .5 || p.z > 1)) {
      this.cameraRig.recenterBattle(worldPos);
    }
    return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2 };
  }

  public playSkillVfx(req: BattleVfxRequest): void {
    if (!this.state) return;
    let sampledCenterFloorY: number | null | undefined;
    if (req.cells.length > 48) {
      let sumCol = 0;
      let sumRow = 0;
      for (const c of req.cells) {
        sumCol += c.col;
        sumRow += c.row;
      }
      const centerWorld = gridToWorld(this.state.grid, {
        col: sumCol / req.cells.length,
        row: sumRow / req.cells.length,
      });
      sampledCenterFloorY = this.sampleFloor(centerWorld.x, centerWorld.y, centerWorld.z);
    }
    const resolveCellY = (c: GridCoord, wp: { x: number; y: number; z: number }): number => {
      const cachedTile = this.tiles.get(gridKey(c.col, c.row));
      const baseY = cachedTile?.userData?.baseY;
      if (typeof baseY === 'number' && Number.isFinite(baseY)) {
        return baseY - 0.055;
      }
      const fy =
        sampledCenterFloorY !== undefined
          ? sampledCenterFloorY
          : this.sampleFloor(wp.x, wp.y, wp.z);
      return fy !== null && Math.abs(fy - wp.y) <= 0.75 ? fy : wp.y;
    };
    const targets = req.cells.map((c) => {
      const wp = gridToWorld(this.state!.grid, c);
      return new THREE.Vector3(wp.x, resolveCellY(c, wp), wp.z);
    });
    const center =
      targets.length > 0
        ? targets.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(targets.length)
        : undefined;

    let fromWorld: THREE.Vector3 | undefined;
    if (req.fromCell) {
      const fp = gridToWorld(this.state.grid, req.fromCell);
      fromWorld = new THREE.Vector3(fp.x, resolveCellY(req.fromCell, fp), fp.z);
    }

    const baseDelay = this.bySpeed(0.25, 0.14);
    const impactDelay = req.behitDelayMs !== undefined ? Math.max(0, req.behitDelayMs / 1000) : baseDelay;
    const totalDur = req.durationMs !== undefined ? Math.max(impactDelay + 0.3, req.durationMs / 1000) : impactDelay + 0.5;

    const isHarmful = req.style !== 'golden_heal' && req.style !== 'heal';
    // Attacker choreography (face target + weapon-matched attack anim)
    const activeId = req.attackerUnitId ?? this.state.turnOrder[this.state.activeUnitIndex];
    const attacker = activeId ? this.units.get(activeId) : undefined;
    if (attacker) {
      const skill = req.skillId ? this.skills.get(req.skillId) : undefined;
      const weapon = resolveEffectiveWeaponCode(req.weaponCode ?? skill?.weaponCode, req.category ?? skill?.category);
      if (req.skillId !== undefined) {
        this.switchUnitSkillStance(activeId, req.category ?? skill?.category, weapon, req.skillId);
      }
      const sampled = req.skillId !== undefined && attacker.sampledAttack;
      if (center && center.distanceToSquared(attacker.rig.group.position) > 0.01) {
        const offsetX = center.x - attacker.rig.group.position.x;
        const offsetZ = center.z - attacker.rig.group.position.z;
        const distance = Math.hypot(offsetX, offsetZ);
        if (distance > 0.05) {
          attacker.baseRotY = Math.atan2(offsetX, offsetZ);
          attacker.motion.face(attacker.baseRotY);
          if (isHarmful && !sampled) {
            const cellSize = this.state.grid.cellSize;
            const ranged = distance > cellSize * 1.7 || req.category === 'anqi' || req.style === 'anqi';
            attacker.motion.attack(impactDelay, cellSize, ranged, this.battleSpeed >= 1.5);
          }
        }
      }

      // SkillCastHelper schedules the pose and the hit independently. Never
      // stretch a clip to fit the first impact of a multi-hit skill.
      const delay = (skill?.animationDelay ?? 0) * this.speedFactor;
      const clip = sampled ? 'attack' : !isHarmful ? 'use_item'
        : req.category === 'anqi' || req.style === 'anqi' ? 'anqi'
          : weapon > 0 ? 'sword_attack' : 'attack';
      attacker.pendingAttack = {
        timer: delay, clip, trail: isHarmful ? weapon : 0,
        impact: Math.max(0.06, impactDelay - delay), color: req.vfxConfig?.primaryColor,
      };
      if (delay <= 0) this.startAttack(attacker);

      // GhostShadow translucent afterimage clones matching jyx2 Jyx2SkillDisplayAsset.IsGhostShadowOn
      if (req.isGhostShadowOn && this.quality !== 'low') {
        const ghostColor = new THREE.Color(req.ghostShadowColor || '#38bdf8');
        const forwardVec = center
          ? center.clone().sub(attacker.rig.group.position).setY(0)
          : new THREE.Vector3(Math.sin(attacker.rig.group.rotation.y), 0, Math.cos(attacker.rig.group.rotation.y));
        if (forwardVec.lengthSq() > 1e-4) forwardVec.normalize();
        else forwardVec.set(0, 0, 1);
        const ghostLife = Math.max(0.55, Math.min(1.1, totalDur * 0.75));
        const maxGhosts =
          this.quality === 'medium' ? 2 : Math.max(2, Math.round(4 * GRAPHICS_PROFILES[this.quality].particles));
        this.ghostEmitters.push({
          attacker,
          color: ghostColor,
          forwardVec,
          elapsed: 0,
          remaining: Math.min(totalDur, 0.95),
          interval: 0.16,
          nextSpawnAt: 0.08,
          spawnedCount: 0,
          maxCount: maxGhosts,
          ghostLife,
        });
      }
    }

    // Schedule delayed target hit-flash + BeHit reaction aligned with behitDelayMs
    if (isHarmful) {
      const origin = fromWorld ?? attacker?.rig.group.position;
      const hitSet = req.targetUnitIds ? new Set(req.targetUnitIds) : null;
      for (const u of this.state.units) {
        const matched = hitSet
          ? hitSet.has(u.unitId)
          : req.cells.some((c) => c.col === u.col && c.row === u.row) &&
            (!attacker || u.team !== attacker.team);
        if (!matched) continue;
        const targetEntry = this.units.get(u.unitId);
        if (targetEntry && targetEntry !== attacker && (targetEntry.alive || targetEntry.pendingDeath || targetEntry.deathTimer > 0)) {
          if (!u.alive && targetEntry.pendingDeath) {
            targetEntry.deathTimer = Math.max(
              targetEntry.deathTimer,
              impactDelay + this.bySpeed(2.2, 1.4)
            );
          }
          targetEntry.pendingHits.push({
            timer: impactDelay,
            heading: origin
              ? Math.atan2(targetEntry.targetPos.x - origin.x, targetEntry.targetPos.z - origin.z)
              : targetEntry.baseRotY + Math.PI,
            flashColor: req.style === 'poison_mist' ? 0xc084fc : 0xfff0c0,
            playHitAnim: u.alive,
            isFatal: !u.alive && targetEntry.pendingDeath,
          });
        }
      }
    }

    if (req.effects === false) return;
    const hasAuthenticJyx2Layers = Boolean(req.castVfx || req.blockVfx || req.blockVfxAdd);
    if (hasAuthenticJyx2Layers) {
      const speedFactor = this.speedFactor;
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
      const hitCellKeys = new Set(req.cells.map((c) => `${c.col},${c.row}`));
      const priorityTargets: THREE.Vector3[] = [];
      for (const u of this.state.units) {
        const unitEntry = this.units.get(u.unitId);
        if ((!u.alive && !unitEntry?.pendingDeath) || !hitCellKeys.has(`${u.col},${u.row}`)) continue;
        if (unitEntry) {
          priorityTargets.push(unitEntry.targetPos.clone());
        } else {
          const wp = gridToWorld(this.state.grid, { col: u.col, row: u.row });
          priorityTargets.push(new THREE.Vector3(wp.x, wp.y, wp.z));
        }
      }
      this.vfx.spawnSkillLayers({
        castVfx: scaleLayer(req.castVfx),
        blockVfx: scaleLayer(req.blockVfx),
        blockVfxAdd: scaleLayer(req.blockVfxAdd),
        fromWorld: originWorld,
        targets,
        priorityTargets,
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
        ...(entry.buffs.length ? { buffs: entry.buffs } : {}),
      });
    }
    return out;
  }

  public update(dt: number, elapsed: number, sunDir?: THREE.Vector3, sky?: THREE.Color, wind = .35): void {
    if (this.tileBatch?.visible && this.tileBatch.material instanceof THREE.ShaderMaterial) {
      this.tileBatch.material.uniforms.inkTime.value = this.overlay.reducedMotion ? -1 : elapsed;
    }
    if (sunDir) this.water.update(elapsed, sunDir, sky);
    this.backdropMixer?.update(dt);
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
    const stepDuration = 0.15 * (this.speedFactor);
    const moveSpeed = cellSz / stepDuration;
    let activeEntry: BattleUnitEntry | null = null;
    // One BeHit SFX per frame for the whole area: N identical clips started together add up to
    // N times the amplitude and clip hard, whatever the volume setting.
    let playedImpactSfx = false;
    for (const entry of this.units.values()) {
      if (!entry.rig.group.visible) continue;
      if (entry.active && entry.alive) activeEntry = entry;

      if (entry.pendingAttack && entry.alive && (entry.pendingAttack.timer -= dt) <= 0) {
        this.startAttack(entry);
      }

      // Advance delayed hit-flash, BeHit SFX & deferred death/HP-drop timers
      for (let i = entry.pendingHits.length - 1; i >= 0; i--) {
        const hit = entry.pendingHits[i];
        hit.timer -= dt;
        if (hit.timer <= 1e-6) {
          if (!entry.gltf?.actions.hit?.getClip().name.startsWith('jyx2:')) {
            entry.motion.stagger(hit.heading, cellSz, this.battleSpeed >= 1.5);
          }
          entry.gltf?.triggerHitFlash(hit.flashColor, this.bySpeed(0.21, 0.13));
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

      entry.motion.update(dt);
      if (!entry.gltf && !entry.hasPendingGltf) {
        const travel = entry.moveQueue.length > 0 || entry.rig.group.position.distanceToSquared(entry.targetPos) > 0.0036;
        poseFigure(entry.rig, elapsed, dt, travel ? 14 : 0, true, entry.motion.strike, entry.motion.hit);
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
          if (entry.gltf?.currentAnim === 'hit') {
            entry.gltf.update(dt, wind);
            continue;
          }
          entry.poisonDeathDelay -= dt;
          if (entry.poisonDeathDelay <= 0) {
            entry.pendingDeath = false;
            entry.displayedHpPct = entry.hpPct;
            entry.gltf?.play('die', true, undefined, { clampWhenFinished: true, forceRestart: true });
          }
        }
        entry.deathTimer = Math.max(0, entry.deathTimer - dt);
        entry.gltf?.update(dt, wind);
        if (!entry.pendingDeath && entry.deathTimer <= 0) {
          entry.rig.group.visible = false;
        }
        continue;
      }

      if (entry.moveQueue.length > 0) {
        const pos = entry.rig.group.position;
        const heading = advanceBattlePath(pos, entry.moveQueue, dt * moveSpeed);
        if (entry.active) this.cameraRig.followBattleUnit(pos);
        if (entry.moveQueue.length === 0) {
          entry.motion.face(entry.baseRotY);
          entry.gltf?.play('battle_idle');
        } else {
          if (heading !== undefined) entry.motion.face(heading);
          entry.gltf?.play('run');
        }
        entry.gltf?.update(dt, wind);
        continue;
      }

      const desired = entry.targetPos;
      const dist = entry.rig.group.position.distanceTo(desired);
      if (dist > 0.06) {
        entry.rig.group.position.lerp(desired, Math.min(1, dt * moveSpeed * 1.4));
        entry.gltf?.play('run');
      } else if (entry.gltf && (entry.gltf.currentAnim === 'walk' || entry.gltf.currentAnim === 'run')) {
        entry.gltf.play('battle_idle');
      }
      entry.gltf?.update(dt, wind);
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
        sourceRoot.updateWorldMatrix(true, true);
        const cloneRoot = new THREE.Group();
        const geos: THREE.BufferGeometry[] = [];
        const baseAlpha = Math.max(0.42, 0.85 - (em.spawnedCount - 1) * 0.12);
        const orderBase = 10 + (em.spawnedCount - 1) * 2;
        const sharedDepthMat = createGhostDepthMaterial(THREE.FrontSide, 'BattleGhostDepth');
        const sharedRimMat = createGhostShadowMaterial({
          name: 'BattleGhostShadow',
          rimColor: em.color,
          rimIntensity: 0.4,
          alpha: baseAlpha,
        });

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

          const dMesh = new THREE.Mesh(bakedGeo, sharedDepthMat);
          dMesh.applyMatrix4(m.matrixWorld);
          dMesh.renderOrder = orderBase;
          dMesh.userData = { isJyx2GhostDepth: true };
          cloneRoot.add(dMesh);

          const gMesh = new THREE.Mesh(bakedGeo, sharedRimMat);
          gMesh.applyMatrix4(m.matrixWorld);
          gMesh.renderOrder = orderBase + 1;
          cloneRoot.add(gMesh);
        });

        if (geos.length > 0) {
          cloneRoot.position.addScaledVector(em.forwardVec, -em.spawnedCount * 0.18);
          this.battleGroup.add(cloneRoot);
          this.ghostShadows.push({
            root: cloneRoot,
            materials: [sharedRimMat],
            depthMaterials: [sharedDepthMat],
            geometries: geos,
            age: 0,
            duration: em.ghostLife,
            baseAlpha,
          });
        } else {
          sharedDepthMat.dispose();
          sharedRimMat.dispose();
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
    const activePos = activeEntry?.rig.group.position;
    if (activePos) {
      const camPos = this.cameraRig.camera.position;
      if (
        camPos.distanceToSquared(this.lastOccCamPos) > 0.0016 ||
        activePos.distanceToSquared(this.lastOccActorPos) > 0.0016
      ) {
        this.lastOccCamPos.copy(camPos);
        this.lastOccActorPos.copy(activePos);
        this.actorOccluded = checkActorOccludedFromCamera(camPos, activePos, this.backdropGroup);
      }
      this.backdropMatAnims.update(elapsed, wind, activePos, {
        occluded: this.actorOccluded,
        dt,
      });
    } else {
      this.actorOccluded = false;
      this.backdropMatAnims.update(elapsed, wind, undefined, { occluded: false, dt });
    }
  }

  private rebuildFloorRaycastTargets(): void {
    this.floorRaycastTargets = [];
    this.backdropGroup.traverse((obj) => {
      const m = obj as THREE.Mesh & { isSkinnedMesh?: boolean };
      if (
        !m.isMesh ||
        m.isSkinnedMesh ||
        !m.visible ||
        m.userData?.isJyx2Outline ||
        m.userData?.isJyx2GhostDepth ||
        m.userData?.isShadowsOnly ||
        m.userData?.isJyx2Lightbeam ||
        m.userData?.isLandscapeDetail ||
        m.userData?.isTerrainBorder
      ) {
        return;
      }
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      const conv = (mat?.userData?.jyx2Converted as string | undefined) ?? '';
      if (conv === 'billboard' || conv === 'grass' || conv === 'leaf' || conv === 'lightbeam' || conv === 'ghost') {
        return;
      }
      this.floorRaycastTargets.push(m);
    });
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    if (this.backdropGroup.children.length === 0) return null;
    const cacheKey = `${x},${refY},${z}`;
    const cached = this.floorCache.get(cacheKey);
    if (cached !== undefined) return cached;

    // O(1) heightfield fast path avoids hundreds of full-scene raycasts on first battle entry.
    const hfY = this.surfaceHeightField?.sampleHeight?.(x, z);
    if (hfY !== null && hfY !== undefined && Math.abs(hfY - refY) <= 0.75) {
      this.floorCache.set(cacheKey, hfY);
      return hfY;
    }

    this.floorRaycaster.set(new THREE.Vector3(x, refY + 2.5, z), new THREE.Vector3(0, -1, 0));
    const hits =
      this.floorRaycastTargets.length > 0
        ? this.floorRaycaster.intersectObjects(this.floorRaycastTargets, false)
        : this.floorRaycaster.intersectObject(this.backdropGroup, true);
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
    this.floorCache.set(cacheKey, bestY);
    return bestY;
  }

  private clearBackdrop(): void {
    this.terrainMeshes = [];
    this.groundFoliageMaterials = [];
    this.surfaceHeightField?.dispose();
    this.surfaceHeightField = null;
    this.floorRaycastTargets = [];
    this.floorCache.clear();
    this.backdropMixer?.stopAllAction();
    this.backdropMixer = null;
    this.backdropMatAnims.clear();
    this.actorOccluded = false;
    this.lastOccCamPos.set(Infinity, Infinity, Infinity);
    this.lastOccActorPos.set(Infinity, Infinity, Infinity);
    this.water.clear();
    while (this.backdropGroup.children.length > 0) {
      const c = this.backdropGroup.children[0];
      this.backdropGroup.remove(c);
      disposeObjectSubtree(c);
    }
  }

  private clearForeground(): void {
    this.tileBatch = null;
    this.ghostEmitters = [];
    for (const gs of this.ghostShadows) {
      for (const gm of gs.materials) gm.dispose();
      for (const dm of gs.depthMaterials) dm.dispose();
      for (const geo of gs.geometries) geo.dispose();
    }
    this.ghostShadows = [];
    for (const child of [...this.battleGroup.children]) {
      if (child !== this.backdropGroup && !child.userData?._vfxPooledLight) {
        this.battleGroup.remove(child);
        disposeObjectSubtree(child);
      }
    }
  }
}
