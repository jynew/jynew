import * as THREE from 'three';
import { sampleTerrainHeightDelta } from '../../core/editor/terrainBrush';
import { getModRules, resolveScenePlayerSpeed } from '../../core/rules/modRules';
import type { SceneDef, TerrainEditConfig } from '../../core/schema/modSchema';
import type { AnimatedCharacterHandle, CharacterClipKey } from '../core/types';
import { disposeObjectSubtree } from '../core/AssetCache';
import { createCharacterRig, poseFigure, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import { isFoliageLeafMaterial } from '../pipeline/NativeMaterialSystem';
import { loadNativeCharacter } from './CharacterAnimator';
import { NAV_AREA_NORMAL, NavMeshPathfinder } from './NavMeshPathfinder';

const _rayOrigin = new THREE.Vector3();
const _rayDown = new THREE.Vector3(0, -1, 0);
const _tmpInstMat = new THREE.Matrix4();
const _tmpWorldMat = new THREE.Matrix4();
const _tmpNormalMat = new THREE.Matrix3();
const _tmpNormal = new THREE.Vector3();

const NON_WALKABLE_MATERIAL_KINDS = new Set([
  'water',
  'grass',
  'foliage',
  'billboard',
  'lightbeam',
  'ghost',
  'additive',
]);

function isVisibleInHierarchy(obj: THREE.Object3D, stopAt?: THREE.Object3D | null): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === stopAt) break;
    cur = cur.parent;
  }
  return true;
}

/**
 * Identifies solid scene meshes (terrain, floors, bridges, stairs, static batches)
 * eligible for walkable surface height snapping while excluding foliage, grass,
 * water, outlines, lightbeams, proxies, and character/chest meshes.
 */
export function isWalkableSurfaceMesh(
  obj: THREE.Object3D,
  stopAt?: THREE.Object3D | null
): obj is THREE.Mesh {
  const mesh = obj as THREE.Mesh;
  if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (!mesh.geometry?.getAttribute('position')) return false;
  if (
    mesh.userData?.isNonWalkableSurface ||
    mesh.userData?.isLandscapeDetail ||
    mesh.userData?.isJyx2Outline ||
    mesh.userData?.isJyx2GhostDepth ||
    mesh.userData?.isJyx2Ghost ||
    mesh.userData?.isShadowsOnly ||
    mesh.userData?.isJyx2Lightbeam ||
    mesh.userData?.isInteractProxy
  ) {
    return false;
  }
  const refKind = mesh.userData?.jyx3EntityRef?.kind;
  if (refKind === 'npc' || refKind === 'chest') return false;
  if (
    mesh.name === 'NativeMeadowGrass' ||
    mesh.name === 'NativeSkyDome' ||
    mesh.name === 'HorizonOcean' ||
    mesh.name.startsWith('BigMapLabel_')
  ) {
    return false;
  }

  let cur: THREE.Object3D | null = mesh;
  while (cur && cur !== stopAt) {
    if (cur.userData?.isNonWalkableSurface) return false;
    const nm = (cur.name || '').trim();
    if (nm === 'NPC') return false;
    const ek = cur.userData?.entityKind;
    if (ek === 'npc' || ek === 'chest' || ek === 'portal' || ek === 'trigger' || ek === 'spawn') {
      return false;
    }
    cur = cur.parent;
  }

  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  for (const m of mats) {
    if (!m) continue;
    const conv = (m.userData?.jyx2Converted as string | undefined) ?? '';
    if (NON_WALKABLE_MATERIAL_KINDS.has(conv)) continue;
    if (conv === 'leaf' && isFoliageLeafMaterial(m.name)) continue;
    if (m.transparent && !m.depthWrite) continue;
    return true;
  }
  return false;
}

export function getHitGeometricNormalY(hit: THREE.Intersection): number {
  if (!hit.face) return 1;
  const obj = hit.object;
  if ((obj as THREE.InstancedMesh).isInstancedMesh && hit.instanceId !== undefined) {
    (obj as THREE.InstancedMesh).getMatrixAt(hit.instanceId, _tmpInstMat);
    _tmpWorldMat.multiplyMatrices(obj.matrixWorld, _tmpInstMat);
  } else {
    _tmpWorldMat.copy(obj.matrixWorld);
  }
  _tmpNormalMat.getNormalMatrix(_tmpWorldMat);
  _tmpNormal.copy(hit.face.normal).applyMatrix3(_tmpNormalMat).normalize();
  if (_tmpWorldMat.determinant() < 0) {
    _tmpNormal.negate();
  }
  return _tmpNormal.y;
}

let cachedNavPointerTex: THREE.CanvasTexture | null = null;
function getNavPointerTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (!cachedNavPointerTex) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const cx = 64;
    const cy = 64;
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 58);
    glow.addColorStop(0, 'rgba(135, 255, 0, 0.85)');
    glow.addColorStop(0.28, 'rgba(135, 255, 0, 0.35)');
    glow.addColorStop(0.72, 'rgba(135, 255, 0, 0.08)');
    glow.addColorStop(1, 'rgba(135, 255, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 128, 128);

    ctx.strokeStyle = 'rgba(165, 255, 48, 0.96)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 38, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(210, 255, 110, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(225, 255, 145, 0.95)';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();

    cachedNavPointerTex = new THREE.CanvasTexture(canvas);
    cachedNavPointerTex.colorSpace = THREE.SRGBColorSpace;
  }
  return cachedNavPointerTex;
}

export interface CutsceneAnimStep {
  clip: CharacterClipKey;
  loopOnce?: boolean;
  timeScale?: number;
  startTime?: number;
  maxDuration?: number;
  fadeDuration?: number;
  clampWhenFinished?: boolean;
  onEnter?: () => void;
}

export class CharacterController {
  public readonly pos = new THREE.Vector3(0, 0, 8);
  public rotY = Math.PI;
  private targetRotY = Math.PI;
  public scale = 1.0;
  public baseSpeed = 7.5;

  private fallbackRig: CharacterRig | null = null;
  private gltfHandle: AnimatedCharacterHandle | null = null;
  public get modelHandle() { return this.gltfHandle; }
  private navMesh: NavMeshPathfinder | null = null;
  private areaMask = NAV_AREA_NORMAL;

  private waypoints: THREE.Vector3[] = [];
  private finalGoal: THREE.Vector3 | null = null;
  private navStuckTimer = 0;
  private navLastDist = Infinity;
  private navRepathCount = 0;
  private isScriptedAutoWalk = false;
  private destRing: THREE.Mesh | null = null;
  private navPointerTimer = 0;
  private onArriveCallback: (() => void) | undefined;
  private arriveThreshold = 0.28;

  private keysPressed = new Set<string>();
  private virtualInput = { x: 0, y: 0 };
  private defaultRun = false;
  private bigMapIdleTimer = 0;

  public setDefaultRun(enabled: boolean): void {
    this.defaultRun = enabled;
  }
  private playingBigMapIdle = false;
  private cutsceneAnim: CharacterClipKey | null = null;
  private cutsceneQueue: CutsceneAnimStep[] = [];
  private cutsceneStepElapsed = 0;
  private currentCutsceneStep: CutsceneAnimStep | null = null;

  private raycaster = new THREE.Raycaster();
  private floorTarget: THREE.Object3D | null = null;
  private walkableMeshes: THREE.Mesh[] = [];
  private isWorldMapScene = false;
  private terrainEdits: TerrainEditConfig | null = null;
  private worldGroup: THREE.Group;

  constructor(worldGroup: THREE.Group) {
    this.worldGroup = worldGroup;
  }

  public initPlayer(
    sceneDef: SceneDef,
    style: string,
    gltfUrl: string | undefined,
    opts: {
      visible: boolean;
      isCancelled: () => boolean;
      onModelReady?: (group: THREE.Group) => void;
      preparedModel?: AnimatedCharacterHandle;
    }
  ): Promise<void> {
    this.waypoints = [];
    this.finalGoal = null;
    this.navStuckTimer = 0;
    this.navLastDist = Infinity;
    this.navRepathCount = 0;
    this.isScriptedAutoWalk = false;
    this.navMesh = null;
    this.bigMapIdleTimer = 0;
    this.playingBigMapIdle = false;
    this.cutsceneAnim = null;
    this.cutsceneQueue = [];
    this.cutsceneStepElapsed = 0;
    this.currentCutsceneStep = null;
    this.navPointerTimer = 0;
    this.onArriveCallback = undefined;
    this.arriveThreshold = 0.28;

    this.pos.set(sceneDef.spawnPoint.x, sceneDef.spawnPoint.y, sceneDef.spawnPoint.z);
    this.rotY = sceneDef.spawnPoint.rotY ?? 0;
    this.targetRotY = this.rotY;
    this.isWorldMapScene = Boolean(sceneDef.isWorldMap);
    this.scale = sceneDef.isWorldMap ? 0.7 : 1.0;
    this.baseSpeed = resolveScenePlayerSpeed(sceneDef, getModRules());

    this.fallbackRig = null;
    this.gltfHandle = null;
    const isEmptyModel = style === 'none' || gltfUrl === 'none';
    const useFigure = () => {
      if (this.fallbackRig) return;
      const rig = createCharacterRig(isEmptyModel ? 'none' : (style as never), 0xf59e0b);
      rig.group.position.copy(this.pos);
      rig.group.rotation.y = this.rotY;
      rig.group.scale.setScalar(this.scale);
      rig.group.visible = opts.visible;
      this.worldGroup.add(rig.group);
      this.fallbackRig = rig;
    };
    if (!gltfUrl || isEmptyModel) useFigure();

    // 1:1 JYX2 NavgationPointer decal (decal.pointer.mat green ground ripple)
    this.destRing = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: getNavPointerTexture(),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.destRing.rotation.x = -Math.PI / 2;
    this.destRing.renderOrder = 5;
    this.destRing.visible = false;
    this.worldGroup.add(this.destRing);

    if (gltfUrl && !isEmptyModel) {
      // If a slow mobile connection takes >1.2s to deliver the protagonist GLB, show the
      // procedural placeholder rig immediately and swap it out seamlessly once the GLB arrives.
      const fallbackTimer =
        typeof window !== 'undefined'
          ? window.setTimeout(() => {
              if (!opts.isCancelled() && !this.gltfHandle && !this.fallbackRig) {
                useFigure();
              }
            }, 1200)
          : null;
      const model = opts.preparedModel ? Promise.resolve(opts.preparedModel) : loadNativeCharacter(gltfUrl, 0xf59e0b);
      return model
        .then((handle) => {
          if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
          if (opts.isCancelled()) {
            disposeObjectSubtree(handle.group);
            return;
          }
          if (this.fallbackRig) {
            this.worldGroup.remove(this.fallbackRig.group);
            disposeObjectSubtree(this.fallbackRig.group);
            this.fallbackRig = null;
          }
          opts.onModelReady?.(handle.group);
          this.gltfHandle = handle;
          handle.group.position.copy(this.pos);
          handle.group.rotation.y = this.rotY;
          handle.group.scale.setScalar(this.scale);
          handle.group.visible = opts.visible;
          this.worldGroup.add(handle.group);
          handle.resetSpringBones?.();
          if (this.currentCutsceneStep) {
            this.playCutsceneStepNow(this.currentCutsceneStep);
          } else if (this.cutsceneAnim) {
            handle.play(
              this.cutsceneAnim,
              this.cutsceneAnim === 'die' ||
                this.cutsceneAnim === 'laying' ||
                this.cutsceneAnim === 'faint'
            );
          }
        })
        .catch(() => {
          if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
          if (!opts.isCancelled() && !this.gltfHandle) useFigure();
        });
    }
    return Promise.resolve();
  }

  public setNavMesh(nav: NavMeshPathfinder | null): void {
    this.navMesh = nav;
    if (nav && !nav.isEmpty) {
      const check = nav.sampleAt(this.pos.x, this.pos.z, this.pos.y, this.areaMask);
      if (check.inside) {
        this.pos.y = this.resolveSurfaceY(this.pos.x, this.pos.z, check.y, this.pos.y);
        this.syncTransform();
      } else {
        const snap = nav.samplePosition(this.pos, 6.0, this.areaMask);
        if (snap) {
          const snappedY = this.resolveSurfaceY(snap.x, snap.z, snap.y, Math.max(this.pos.y, snap.y));
          this.pos.set(snap.x, snappedY, snap.z);
          this.syncTransform();
        }
      }
    }
  }

  public setAreaMask(mask: number): void {
    this.areaMask = mask;
  }

  public getAreaMask(): number {
    return this.areaMask;
  }

  public getNavMesh(): NavMeshPathfinder | null {
    return this.navMesh;
  }

  public hasScriptedAutoWalk(): boolean {
    return this.isScriptedAutoWalk && this.waypoints.length > 0;
  }

  public warpTo(
    pos: { x: number; y: number; z: number; rotY?: number },
    allowOffNavMesh = false
  ): void {
    this.setPosition(pos, allowOffNavMesh);
  }

  public setFloorTarget(
    target: THREE.Object3D | null,
    opts?: { isWorldMap?: boolean }
  ): void {
    this.floorTarget = target;
    if (opts?.isWorldMap !== undefined) {
      this.isWorldMapScene = opts.isWorldMap;
    }
    this.walkableMeshes = [];
    if (target) {
      target.updateMatrixWorld(true);
      target.traverse((obj) => {
        if (isWalkableSurfaceMesh(obj, target)) {
          this.walkableMeshes.push(obj);
        }
      });
    }
    const navRefY =
      this.navMesh && !this.navMesh.isEmpty
        ? (() => {
            const c = this.navMesh.sampleAt(this.pos.x, this.pos.z, this.pos.y, this.areaMask);
            return c.inside ? c.y : this.pos.y;
          })()
        : this.pos.y;
    const fy = this.sampleWalkableSurface(this.pos.x, this.pos.z, navRefY, this.pos.y);
    if (fy !== null && Math.abs(fy - this.pos.y) < 3.5) {
      this.pos.y = fy;
      this.syncTransform();
    }
  }

  public setTerrainEdits(edits?: TerrainEditConfig | null): void {
    this.terrainEdits = edits ?? null;
  }

  private getTerrainDelta(x: number, z: number): number {
    if (!this.terrainEdits) return 0;
    return sampleTerrainHeightDelta(this.terrainEdits, x, z);
  }

  public setVisible(visible: boolean): void {
    if (this.fallbackRig) this.fallbackRig.group.visible = visible && !this.gltfHandle;
    if (this.gltfHandle) this.gltfHandle.group.visible = visible;
    if (!visible && this.destRing) {
      this.destRing.visible = false;
    }
  }

  private playCutsceneStepNow(step: CutsceneAnimStep): void {
    step.onEnter?.();
    this.cutsceneAnim = step.clip;
    this.currentCutsceneStep = step;
    this.cutsceneStepElapsed = 0;
    this.playingBigMapIdle = false;
    if (!this.gltfHandle) return;
    const loopOnce = step.loopOnce ?? false;
    this.gltfHandle.play(
      step.clip,
      loopOnce,
      () => {
        if (this.currentCutsceneStep === step && this.cutsceneQueue.length > 0) {
          const next = this.cutsceneQueue.shift()!;
          this.playCutsceneStepNow(next);
        }
      },
      {
        timeScale: step.timeScale,
        startTime: step.startTime,
        fadeDuration: step.fadeDuration,
        forceRestart: true,
        clampWhenFinished: step.clampWhenFinished ?? loopOnce,
      }
    );
    if (step.fadeDuration !== undefined && step.fadeDuration <= 0.02) {
      this.gltfHandle.update(0);
    }
  }

  public playCutsceneAnim(
    clip: CharacterClipKey,
    loopOnce = false,
    opts?: Omit<CutsceneAnimStep, 'clip' | 'loopOnce'>
  ): void {
    this.cutsceneQueue = [];
    this.playCutsceneStepNow({ clip, loopOnce, ...opts });
  }

  public playCutsceneSequence(steps: CutsceneAnimStep[]): void {
    if (steps.length === 0) return;
    const [first, ...rest] = steps;
    this.cutsceneQueue = [...rest];
    this.playCutsceneStepNow(first);
  }

  public clearCutsceneAnim(): void {
    this.cutsceneAnim = null;
    this.cutsceneQueue = [];
    this.currentCutsceneStep = null;
    this.cutsceneStepElapsed = 0;
    this.playingBigMapIdle = false;
    this.gltfHandle?.play('idle');
  }

  public stopMovement(preserveCutscene = false, clearKeys = false): void {
    if (clearKeys) this.keysPressed.clear();
    this.setVirtualInput(0, 0);
    if (preserveCutscene && this.isScriptedAutoWalk) {
      return;
    }
    this.waypoints = [];
    this.finalGoal = null;
    this.navStuckTimer = 0;
    this.navLastDist = Infinity;
    this.navRepathCount = 0;
    this.isScriptedAutoWalk = false;
    this.navPointerTimer = 0;
    this.onArriveCallback = undefined;
    this.arriveThreshold = 0.28;
    if (this.destRing) this.destRing.visible = false;
    if (!this.cutsceneAnim) {
      this.bigMapIdleTimer = 0;
      this.playingBigMapIdle = false;
      this.gltfHandle?.play('idle');
    }
  }

  public getForwardDir(): THREE.Vector3 {
    return new THREE.Vector3(Math.sin(this.rotY), 0, Math.cos(this.rotY)).normalize();
  }

  public lookAtPoint(pt: { x: number; z: number }, smooth = false): void {
    const dx = pt.x - this.pos.x;
    const dz = pt.z - this.pos.z;
    if (Math.hypot(dx, dz) > 0.05) {
      this.targetRotY = Math.atan2(dx, dz);
      if (!smooth) {
        this.rotY = this.targetRotY;
        this.syncTransform();
      }
    }
  }

  public setPosition(
    pos: { x: number; y: number; z: number; rotY?: number },
    allowOffNavMesh = false
  ): void {
    let targetX = pos.x;
    let targetY = pos.y;
    let targetZ = pos.z;
    if (!allowOffNavMesh && this.navMesh && !this.navMesh.isEmpty) {
      const check = this.navMesh.sampleAt(targetX, targetZ, targetY, this.areaMask);
      if (check.inside) {
        targetY = this.resolveSurfaceY(targetX, targetZ, check.y, targetY);
      } else {
        const snap = this.navMesh.samplePosition(
          { x: targetX, y: targetY, z: targetZ },
          4.0,
          this.areaMask
        );
        if (snap) {
          targetX = snap.x;
          targetY = this.resolveSurfaceY(snap.x, snap.z, snap.y, Math.max(targetY, snap.y));
          targetZ = snap.z;
        }
      }
    }
    const prevX = this.pos.x;
    const prevY = this.pos.y;
    const prevZ = this.pos.z;
    this.pos.set(targetX, targetY, targetZ);
    if (pos.rotY !== undefined) {
      this.rotY = pos.rotY;
      this.targetRotY = pos.rotY;
    }
    this.waypoints = [];
    this.finalGoal = null;
    this.navStuckTimer = 0;
    this.navLastDist = Infinity;
    this.navRepathCount = 0;
    this.isScriptedAutoWalk = false;
    this.refreshPathVisual();
    this.syncTransform();
    const jumpSq =
      (targetX - prevX) * (targetX - prevX) +
      (targetY - prevY) * (targetY - prevY) +
      (targetZ - prevZ) * (targetZ - prevZ);
    if (jumpSq > 6.25) {
      this.gltfHandle?.resetSpringBones?.();
    }
  }

  private analogSprint = false;

  public setVirtualInput(x: number, y: number, sprint = false): void {
    this.virtualInput = { x, y };
    this.analogSprint = sprint;
  }

  public onKeyChange(key: string, down: boolean): void {
    if (down) this.keysPressed.add(key);
    else this.keysPressed.delete(key);
  }

  public clearInputs(): void {
    this.keysPressed.clear();
    this.setVirtualInput(0, 0);
  }

  public getMoveAxes(): { x: number; z: number } {
    let x = this.virtualInput.x;
    let z = this.virtualInput.y;
    if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) z -= 1;
    if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) z += 1;
    if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) x -= 1;
    if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) x += 1;
    return { x, z };
  }

  public navigateTo(goal: THREE.Vector3, showIndicator = true): void {
    const nextWaypoints =
      this.navMesh && !this.navMesh.isEmpty
        ? this.navMesh.findPath(
            this.pos,
            goal,
            this.isWorldMapScene ? 12000 : 4000,
            this.areaMask
          )
        : [goal.clone()];
    if (!showIndicator && nextWaypoints.length === 0 && this.waypoints.length > 0) {
      return;
    }
    this.isScriptedAutoWalk = false;
    this.onArriveCallback = undefined;
    this.arriveThreshold = 0.22;
    this.finalGoal = goal.clone();
    this.navStuckTimer = 0;
    this.navLastDist = Infinity;
    this.navRepathCount = 0;
    this.waypoints = nextWaypoints;
    this.refreshPathVisual(showIndicator, goal.y);
  }

  public navigateToWithCallback(
    goal: THREE.Vector3,
    onArrive: () => void,
    arriveDist = 1.85,
    scripted = false
  ): void {
    this.isScriptedAutoWalk = scripted;
    this.onArriveCallback = onArrive;
    this.arriveThreshold = arriveDist;
    this.finalGoal = goal.clone();
    this.navStuckTimer = 0;
    this.navLastDist = Infinity;
    this.navRepathCount = 0;
    if (this.navMesh && !this.navMesh.isEmpty) {
      this.waypoints = this.navMesh.findPath(
        this.pos,
        goal,
        this.isWorldMapScene ? 12000 : 4000,
        this.areaMask
      );
    } else {
      this.waypoints = [goal.clone()];
    }
    this.refreshPathVisual(!scripted, goal.y);
  }

  private refreshPathVisual(showIndicator = true, preferredEndY?: number): void {
    if (!this.destRing) return;
    if (!showIndicator || this.waypoints.length === 0) {
      this.destRing.visible = false;
      this.navPointerTimer = 0;
      return;
    }
    const end = this.waypoints[this.waypoints.length - 1];
    const hintY = preferredEndY !== undefined ? Math.max(end.y, preferredEndY) : end.y;
    const visualY = this.resolveSurfaceY(end.x, end.z, end.y, hintY);
    this.destRing.position.set(end.x, visualY + 0.08, end.z);
    this.destRing.visible = true;
    this.navPointerTimer = 0.95;
    (this.destRing.material as THREE.MeshBasicMaterial).opacity = 0.78;
  }

  /**
   * Samples the actual upward-facing 3D walkable surface (stairs, arched bridges,
   * terrain, floors) at (x, z) starting from waist height above `max(currentFeetY, navY)`.
   * Starting from waist height (+0.95m) ensures indoor roofs/ceilings/door lintels
   * are never hit while arched bridges and steep staircases track flush to the 3D deck
   * even where Unity's coarse NavMesh triangulation cuts underneath the arch.
   */
  public sampleWalkableSurface(
    x: number,
    z: number,
    navY: number,
    currentFeetY: number
  ): number | null {
    if (!this.floorTarget || this.walkableMeshes.length === 0) return null;

    const visibleMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < this.walkableMeshes.length; i++) {
      const m = this.walkableMeshes[i];
      if (isVisibleInHierarchy(m, this.floorTarget)) {
        visibleMeshes.push(m);
      }
    }
    if (visibleMeshes.length === 0) return null;

    const terrainDelta = this.getTerrainDelta(x, z);
    const baseNavY = navY + terrainDelta;
    const stepUpCap = this.isWorldMapScene ? 0.55 : 0.9;
    const maxAboveNav = this.isWorldMapScene ? 1.5 : 3.2;
    const anchorY = Math.max(currentFeetY, baseNavY);
    const maxAllowedY = Math.min(anchorY + stepUpCap, baseNavY + maxAboveNav);
    const minAllowedY = baseNavY - 0.35;
    const rayStartY = maxAllowedY + 0.12;

    _rayOrigin.set(x, rayStartY, z);
    this.raycaster.set(_rayOrigin, _rayDown);
    this.raycaster.near = 0;
    this.raycaster.far = Math.max(0.5, rayStartY - minAllowedY + 0.1);

    const hits = this.raycaster.intersectObjects(visibleMeshes, false);
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (h.point.y > maxAllowedY + 0.02 || h.point.y < minAllowedY) continue;
      if (getHitGeometricNormalY(h) < 0.55) continue;
      return h.point.y;
    }
    return null;
  }

  private resolveSurfaceY(x: number, z: number, navY: number, currentFeetY: number): number {
    const surfaceY = this.sampleWalkableSurface(x, z, navY, currentFeetY);
    if (surfaceY !== null) return surfaceY;
    return navY + this.getTerrainDelta(x, z);
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    const surfaceY = this.sampleWalkableSurface(x, z, refY, refY);
    if (surfaceY !== null) return surfaceY;
    if (!this.floorTarget) return null;
    this.raycaster.set(_rayOrigin.set(x, refY + 4.5, z), _rayDown);
    this.raycaster.near = 0;
    this.raycaster.far = 12.0;
    const hits = this.raycaster.intersectObject(this.floorTarget, true);
    for (const h of hits) {
      if (!isVisibleInHierarchy(h.object, this.floorTarget)) continue;
      if (Math.abs(h.point.y - refY) <= 4.0 && getHitGeometricNormalY(h) >= 0.55) {
        return h.point.y;
      }
    }
    return null;
  }

  private tryMoveXZ(nextX: number, nextZ: number, dt: number): boolean {
    const clampedDt = Math.max(0.001, dt);
    const downAlpha = 1 - Math.exp(-20 * clampedDt);
    const upAlpha = 1 - Math.exp(-38 * clampedDt);
    if (this.navMesh && !this.navMesh.isEmpty) {
      const res = this.navMesh.moveAlongNavMesh(this.pos, nextX, nextZ, this.areaMask);
      if (res.moved) {
        this.pos.x = res.x;
        this.pos.z = res.z;
        const targetY = this.resolveSurfaceY(res.x, res.z, res.y, this.pos.y);
        const alpha = targetY > this.pos.y ? upAlpha : downAlpha;
        this.pos.y = THREE.MathUtils.lerp(this.pos.y, targetY, alpha);
        return true;
      }
      return false;
    }

    this.pos.x = nextX;
    this.pos.z = nextZ;
    const hitY = this.sampleFloor(nextX, this.pos.y, nextZ);
    if (hitY !== null && Math.abs(hitY - this.pos.y) <= 2.2) {
      const alpha = hitY > this.pos.y ? upAlpha : downAlpha;
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, hitY, alpha);
    }
    return true;
  }

  public gltfHandleUpdateOnly(dt: number, elapsed = 0, windStrength?: number): void {
    const isProne = this.cutsceneAnim === 'laying' || this.cutsceneAnim === 'faint';
    const angleDiff = Math.atan2(
      Math.sin(this.targetRotY - this.rotY),
      Math.cos(this.targetRotY - this.rotY)
    );
    if (!isProne && Math.abs(angleDiff) > 0.005) {
      this.rotY += angleDiff * (1 - Math.exp(-7 * dt));
      this.syncTransform();
    }
    if (this.currentCutsceneStep?.maxDuration) {
      this.cutsceneStepElapsed += dt;
      if (
        this.cutsceneStepElapsed >= this.currentCutsceneStep.maxDuration &&
        this.cutsceneQueue.length > 0
      ) {
        const next = this.cutsceneQueue.shift()!;
        this.playCutsceneStepNow(next);
      }
    }
    if (!this.cutsceneAnim && !this.playingBigMapIdle && this.gltfHandle) {
      const anim = this.gltfHandle.currentAnim;
      if (anim === 'run' || anim === 'walk') {
        this.gltfHandle.play('idle');
      }
    }
    this.gltfHandle?.update(dt, windStrength);
    if (this.fallbackRig && !this.gltfHandle) {
      poseFigure(this.fallbackRig, elapsed, dt, 0);
    }
  }

  public setFacingImmediate(rotY: number): void {
    this.rotY = rotY;
    this.targetRotY = rotY;
    this.syncTransform();
  }

  public setTargetRotY(rotY: number): void {
    this.targetRotY = rotY;
  }

  public rotateFacingBy(deltaRad: number): void {
    this.targetRotY += deltaRad;
    this.rotY += deltaRad;
    this.syncTransform();
  }

  public syncTransform(): void {
    if (this.fallbackRig) {
      this.fallbackRig.group.position.copy(this.pos);
      this.fallbackRig.group.rotation.y = this.rotY;
      this.fallbackRig.group.scale.setScalar(this.scale);
    }
    if (this.gltfHandle) {
      this.gltfHandle.group.position.copy(this.pos);
      this.gltfHandle.group.rotation.y = this.rotY;
      this.gltfHandle.group.scale.setScalar(this.scale);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    sceneDef: SceneDef,
    cameraYaw: number,
    ignoreManualInput = false,
    windStrength?: number
  ): { moved: boolean } {
    let moveX = ignoreManualInput ? 0 : this.virtualInput.x;
    let moveZ = ignoreManualInput ? 0 : this.virtualInput.y;
    if (!ignoreManualInput) {
      if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) moveZ -= 1;
      if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) moveZ += 1;
      if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) moveX -= 1;
      if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) moveX += 1;
    }

    const sprintHeld = !ignoreManualInput && (this.keysPressed.has('shift') || this.analogSprint);
    const sprinting = this.isScriptedAutoWalk ? false : this.defaultRun !== sprintHeld;
    const speed = this.baseSpeed * (sprinting ? 1.42 : 1.0);
    const startX = this.pos.x, startZ = this.pos.z;
    let moving = false;

    if (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05) {
      if (this.waypoints.length > 0 || this.onArriveCallback) {
        this.waypoints = [];
        this.finalGoal = null;
        this.navStuckTimer = 0;
        this.navLastDist = Infinity;
        this.navRepathCount = 0;
        this.isScriptedAutoWalk = false;
        this.onArriveCallback = undefined;
        this.arriveThreshold = 0.28;
        this.refreshPathVisual(false);
      }
      const len = Math.hypot(moveX, moveZ);
      const nx = moveX / len;
      const nz = moveZ / len;
      const cos = Math.cos(cameraYaw);
      const sin = Math.sin(cameraYaw);
      const wx = nx * cos + nz * sin;
      const wz = -nx * sin + nz * cos;
      const step = Math.min(1, len) * speed * dt;
      moving = this.tryMoveXZ(this.pos.x + wx * step, this.pos.z + wz * step, dt);
      this.targetRotY = Math.atan2(wx, wz);
    } else if (this.waypoints.length > 0) {
      const wp = this.waypoints[0];
      const isFinal = this.waypoints.length === 1;
      const thresh = isFinal ? (this.onArriveCallback ? this.arriveThreshold : 0.22) : 0.35;
      const dx = wp.x - this.pos.x;
      const dz = wp.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > thresh) {
        const prevX = this.pos.x;
        const prevZ = this.pos.z;
        const step = Math.min(dist, speed * dt);
        const didMove = this.tryMoveXZ(
          this.pos.x + (dx / dist) * step,
          this.pos.z + (dz / dist) * step,
          dt
        );
        this.targetRotY = Math.atan2(dx, dz);
        const newDist = Math.hypot(wp.x - this.pos.x, wp.z - this.pos.z);
        const movedDist = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);
        if (didMove && movedDist > 1e-4) {
          moving = true;
          if (newDist < this.navLastDist - 0.04) {
            this.navLastDist = newDist;
            this.navStuckTimer = 0;
          } else {
            this.navStuckTimer += dt;
          }
        } else {
          this.navStuckTimer += dt;
        }

        // Handle blocked step or sliding-in-place stall: skip near corner waypoint or repath (up to 2x)
        if (!didMove || this.navStuckTimer > 0.35) {
          if (!isFinal && dist < 0.65) {
            this.waypoints.shift();
            this.navStuckTimer = 0;
            this.navLastDist = Infinity;
            moving = true;
          } else if (this.navMesh && !this.navMesh.isEmpty && this.finalGoal && this.navRepathCount < 2) {
            this.navRepathCount += 1;
            const fresh = this.navMesh.findPath(
              this.pos,
              this.finalGoal,
              this.isWorldMapScene ? 12000 : 4000,
              this.areaMask
            );
            this.navStuckTimer = 0;
            this.navLastDist = Infinity;
            if (fresh.length > 0) {
              this.waypoints = fresh;
              moving = true;
            } else {
              const cb = this.onArriveCallback;
              const withinArrive =
                Math.hypot(this.finalGoal.x - this.pos.x, this.finalGoal.z - this.pos.z) <=
                this.arriveThreshold + 0.5;
              this.waypoints = [];
              this.finalGoal = null;
              this.isScriptedAutoWalk = false;
              this.refreshPathVisual(false);
              this.onArriveCallback = undefined;
              this.arriveThreshold = 0.28;
              if (withinArrive) cb?.();
            }
          } else {
            const cb = this.onArriveCallback;
            const goalDist = this.finalGoal
              ? Math.hypot(this.finalGoal.x - this.pos.x, this.finalGoal.z - this.pos.z)
              : dist;
            const withinArrive = goalDist <= this.arriveThreshold + 0.5;
            this.waypoints = [];
            this.finalGoal = null;
            this.navStuckTimer = 0;
            this.navLastDist = Infinity;
            this.navRepathCount = 0;
            this.isScriptedAutoWalk = false;
            this.refreshPathVisual(false);
            this.onArriveCallback = undefined;
            this.arriveThreshold = 0.28;
            if (withinArrive) cb?.();
          }
        }
      } else {
        this.waypoints.shift();
        this.navStuckTimer = 0;
        this.navLastDist = Infinity;
        if (this.waypoints.length === 0) {
          this.finalGoal = null;
          this.navRepathCount = 0;
          this.isScriptedAutoWalk = false;
          this.refreshPathVisual(false);
          const cb = this.onArriveCallback;
          this.onArriveCallback = undefined;
          this.arriveThreshold = 0.28;
          cb?.();
        } else {
          moving = true;
        }
      }
    }

    const angleDiff = Math.atan2(
      Math.sin(this.targetRotY - this.rotY),
      Math.cos(this.targetRotY - this.rotY)
    );
    this.rotY += angleDiff * (1 - Math.exp(-17 * dt));

    // Clamp only procedural custom scenes without exported geometry
    if (!sceneDef.sceneGltfUrl) {
      const half = (sceneDef.groundSize || 64) * 0.47;
      this.pos.x = Math.max(-half, Math.min(half, this.pos.x));
      this.pos.z = Math.max(-half, Math.min(half, this.pos.z));
    }

    this.syncTransform();

    if (this.destRing && this.destRing.visible) {
      this.navPointerTimer -= dt;
      if (this.navPointerTimer <= 0) {
        this.destRing.visible = false;
      } else {
        const t = 1 - Math.max(0, this.navPointerTimer) / 0.95;
        const fade = Math.min(1, this.navPointerTimer / 0.35);
        (this.destRing.material as THREE.MeshBasicMaterial).opacity = 0.92 * fade;
        const pulse = 0.78 + t * 0.42 + Math.sin(elapsed * 8) * 0.05;
        this.destRing.scale.setScalar(pulse);
      }
    }

    const travel = Math.hypot(this.pos.x - startX, this.pos.z - startZ);
    moving = moving && travel > 0.00001;
    if (moving) {
      this.bigMapIdleTimer = 0;
      this.playingBigMapIdle = false;
      const pace = travel / Math.max(0.0001, dt * speed);
      if (sceneDef.isWorldMap) {
        // On BigMap the avatar is scaled down (0.7) while moving much faster (>=12 m/s);
        // keep ground speed intact and accelerate the run cycle proportionally to avoid foot skating.
        const refSceneSprint = 7.8 * 1.42;
        const effectiveGroundSpeed = speed / Math.max(0.4, this.scale);
        const worldMapStrideBoost = THREE.MathUtils.clamp(
          effectiveGroundSpeed / refSceneSprint,
          1.25,
          1.95
        );
        this.gltfHandle?.setLocomotion?.(true, pace * worldMapStrideBoost, angleDiff);
        if (this.fallbackRig) {
          poseFigure(this.fallbackRig, elapsed, dt, (sprinting ? 14 : 11) * worldMapStrideBoost);
        }
      } else {
        this.gltfHandle?.setLocomotion?.(sprinting, Math.min(pace, 1.12), angleDiff);
        if (this.fallbackRig) poseFigure(this.fallbackRig, elapsed, dt, sprinting ? 14 : 11);
      }
    } else {
      if (sceneDef.isWorldMap && !this.cutsceneAnim && !this.playingBigMapIdle && this.gltfHandle) {
        this.bigMapIdleTimer += dt;
        if (this.bigMapIdleTimer > 7) {
          this.bigMapIdleTimer = 0;
          const { bigmap_idle1, bigmap_idle2 } = this.gltfHandle.actions;
          if (bigmap_idle1 || bigmap_idle2) {
            this.playingBigMapIdle = true;
            const useFirst = bigmap_idle1 && (!bigmap_idle2 || Math.random() < 0.5);
            this.gltfHandle.play(useFirst ? 'bigmap_idle1' : 'bigmap_idle2', true, () => {
              this.playingBigMapIdle = false;
              if (!this.cutsceneAnim) this.gltfHandle?.play('idle');
            });
          }
        }
      }
      if (!this.cutsceneAnim && !this.playingBigMapIdle) {
        this.gltfHandle?.play('idle');
      }
      if (this.fallbackRig) poseFigure(this.fallbackRig, elapsed, dt, 0);
    }

    this.gltfHandle?.update(dt, windStrength);
    return { moved: moving };
  }
}
