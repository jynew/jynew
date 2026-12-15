import * as THREE from 'three';
import type { SceneDef } from '../../core/schema/modSchema';
import type { AnimatedCharacterHandle, CharacterClipKey, VisualStyle } from '../core/types';
import { createCharacterRig, type CharacterRig } from '../pipeline/WuxiaPrefabs';
import { loadNativeCharacter } from './CharacterAnimator';
import { NAV_AREA_NORMAL, NavMeshPathfinder } from './NavMeshPathfinder';

let cachedNavPointerTex: THREE.CanvasTexture | null = null;
function getNavPointerTexture(): THREE.CanvasTexture {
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
  private pointLight: THREE.PointLight | null = null;
  private navMesh: NavMeshPathfinder | null = null;
  private areaMask = NAV_AREA_NORMAL;
  private wasOnNavMesh = false;

  private waypoints: THREE.Vector3[] = [];
  private destRing: THREE.Mesh | null = null;
  private navPointerTimer = 0;
  private onArriveCallback: (() => void) | undefined;
  private arriveThreshold = 0.28;

  private keysPressed = new Set<string>();
  private virtualInput = { x: 0, y: 0 };
  private bigMapIdleTimer = 0;
  private playingBigMapIdle = false;
  private cutsceneAnim: CharacterClipKey | null = null;
  private cutsceneQueue: CutsceneAnimStep[] = [];
  private cutsceneStepElapsed = 0;
  private currentCutsceneStep: CutsceneAnimStep | null = null;

  private raycaster = new THREE.Raycaster();
  private floorTarget: THREE.Object3D | null = null;
  private worldGroup: THREE.Group;
  private prevPosForMotion = new THREE.Vector3();
  private prevRotForMotion = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private windStrength = 1.0;
  private onFootstepCb: ((worldPos: THREE.Vector3, foot: 'left' | 'right') => void) | null = null;

  constructor(worldGroup: THREE.Group) {
    this.worldGroup = worldGroup;
  }

  public initPlayer(
    sceneDef: SceneDef,
    style: string,
    gltfUrl: string | undefined,
    opts: { visible: boolean; isCancelled: () => boolean; visualStyle?: VisualStyle }
  ): Promise<void> {
    this.waypoints = [];
    this.navMesh = null;
    this.wasOnNavMesh = false;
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
    this.prevPosForMotion.copy(this.pos);
    this.prevRotForMotion = this.rotY;
    this.lookTarget = null;
    this.scale = sceneDef.isWorldMap ? 0.7 : 1.0;
    this.baseSpeed = sceneDef.isWorldMap ? 12.0 : 7.8;

    this.fallbackRig = createCharacterRig(style as never, 0xf59e0b);
    this.fallbackRig.group.position.copy(this.pos);
    this.fallbackRig.group.rotation.y = this.rotY;
    this.fallbackRig.group.visible = opts.visible && !gltfUrl;
    this.worldGroup.add(this.fallbackRig.group);
    this.gltfHandle = null;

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

    if (gltfUrl) {
      return loadNativeCharacter(gltfUrl, 0xf59e0b, {
        visualStyle: opts.visualStyle,
        attachHeroGear: (opts.visualStyle ?? 'nextgen_aa') === 'nextgen_aa',
        startWeaponDrawn: false,
      })
        .then((handle) => {
          if (opts.isCancelled()) return;
          this.gltfHandle = handle;
          handle.setOnFootstep?.(this.onFootstepCb);
          handle.group.position.copy(this.pos);
          handle.group.rotation.y = this.rotY;
          handle.group.scale.setScalar(this.scale);
          handle.group.visible = opts.visible;
          this.worldGroup.add(handle.group);
          if (this.fallbackRig) this.fallbackRig.group.visible = false;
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
          if (this.fallbackRig) this.fallbackRig.group.visible = opts.visible;
        });
    }
    return Promise.resolve();
  }

  public setNavMesh(nav: NavMeshPathfinder | null): void {
    this.navMesh = nav;
    if (nav && !nav.isEmpty) {
      const check = nav.sampleAt(this.pos.x, this.pos.z, this.pos.y, this.areaMask);
      this.wasOnNavMesh = check.inside;
      if (check.inside) {
        this.pos.y = check.y;
        this.syncTransform();
      }
    }
  }

  public setAreaMask(mask: number): void {
    this.areaMask = mask;
    if (this.navMesh && !this.navMesh.isEmpty) {
      const check = this.navMesh.sampleAt(this.pos.x, this.pos.z, this.pos.y, this.areaMask);
      this.wasOnNavMesh = check.inside;
    }
  }

  public getAreaMask(): number {
    return this.areaMask;
  }

  public warpTo(pos: { x: number; y: number; z: number; rotY?: number }): void {
    this.setPosition(pos);
    if (this.navMesh && !this.navMesh.isEmpty) {
      const check = this.navMesh.sampleAt(this.pos.x, this.pos.z, this.pos.y, this.areaMask);
      this.wasOnNavMesh = check.inside;
    }
  }

  public setFloorTarget(target: THREE.Object3D | null): void {
    this.floorTarget = target;
    const fy = this.sampleFloor(this.pos.x, this.pos.y, this.pos.z);
    if (fy !== null && Math.abs(fy - this.pos.y) < 3.5) {
      this.pos.y = fy;
      this.syncTransform();
    }
  }

  public attachPointLight(light: THREE.PointLight | null): void {
    this.pointLight = light;
    this.syncTransform();
  }

  public setLookTarget(pos: THREE.Vector3 | null): void {
    this.lookTarget = pos ? pos.clone() : null;
  }

  public setWindStrength(strength: number): void {
    this.windStrength = strength;
  }

  public setOnFootstep(cb: ((worldPos: THREE.Vector3, foot: 'left' | 'right') => void) | null): void {
    this.onFootstepCb = cb;
    this.gltfHandle?.setOnFootstep?.(cb);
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

  public stopMovement(preserveCutscene = false): void {
    this.keysPressed.clear();
    this.virtualInput = { x: 0, y: 0 };
    this.waypoints = [];
    this.navPointerTimer = 0;
    this.onArriveCallback = undefined;
    this.arriveThreshold = 0.28;
    if (this.destRing) this.destRing.visible = false;
    if (!preserveCutscene && !this.cutsceneAnim) {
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

  public setPosition(pos: { x: number; y: number; z: number; rotY?: number }): void {
    this.pos.set(pos.x, pos.y, pos.z);
    if (pos.rotY !== undefined) {
      this.rotY = pos.rotY;
      this.targetRotY = pos.rotY;
    }
    this.waypoints = [];
    this.refreshPathVisual();
    this.syncTransform();
  }

  public setVirtualInput(x: number, y: number): void {
    this.virtualInput = { x, y };
  }

  public onKeyChange(key: string, down: boolean): void {
    if (down) this.keysPressed.add(key);
    else this.keysPressed.delete(key);
  }

  public clearInputs(): void {
    this.keysPressed.clear();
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
    this.onArriveCallback = undefined;
    this.arriveThreshold = 0.28;
    if (this.navMesh && !this.navMesh.isEmpty) {
      this.waypoints = this.navMesh.findPath(this.pos, goal, 4000, this.areaMask);
    } else {
      this.waypoints = [goal.clone()];
    }
    this.refreshPathVisual(showIndicator);
  }

  public navigateToWithCallback(
    goal: THREE.Vector3,
    onArrive: () => void,
    arriveDist = 1.85
  ): void {
    this.onArriveCallback = onArrive;
    this.arriveThreshold = arriveDist;
    if (this.navMesh && !this.navMesh.isEmpty) {
      this.waypoints = this.navMesh.findPath(this.pos, goal, 4000, this.areaMask);
    } else {
      this.waypoints = [goal.clone()];
    }
    this.refreshPathVisual(true);
  }

  private refreshPathVisual(showIndicator = true): void {
    if (!this.destRing) return;
    if (!showIndicator || this.waypoints.length === 0) {
      this.destRing.visible = false;
      this.navPointerTimer = 0;
      return;
    }
    const end = this.waypoints[this.waypoints.length - 1];
    this.destRing.position.set(end.x, end.y + 0.08, end.z);
    this.destRing.visible = true;
    this.navPointerTimer = 0.95;
    (this.destRing.material as THREE.MeshBasicMaterial).opacity = 0.78;
  }

  private sampleFloor(x: number, refY: number, z: number): number | null {
    if (!this.floorTarget) return null;
    this.raycaster.set(new THREE.Vector3(x, refY + 4.5, z), new THREE.Vector3(0, -1, 0));
    const hits = this.raycaster.intersectObject(this.floorTarget, true);
    for (const h of hits) {
      if (Math.abs(h.point.y - refY) <= 4.0) return h.point.y;
    }
    return hits.length > 0 ? hits[0].point.y : null;
  }

  private tryMoveXZ(nextX: number, nextZ: number, dt: number): void {
    const yAlpha = 1 - Math.exp(-16 * Math.max(0.001, dt));
    if (this.navMesh && !this.navMesh.isEmpty) {
      const full = this.navMesh.sampleAt(nextX, nextZ, this.pos.y, this.areaMask);
      if (full.inside) {
        this.pos.x = nextX;
        this.pos.z = nextZ;
        this.pos.y = THREE.MathUtils.lerp(this.pos.y, full.y, yAlpha);
        this.wasOnNavMesh = true;
        return;
      }
      if (this.wasOnNavMesh) {
        const tryX = this.navMesh.sampleAt(nextX, this.pos.z, this.pos.y, this.areaMask);
        if (tryX.inside) {
          this.pos.x = nextX;
          this.pos.y = THREE.MathUtils.lerp(this.pos.y, tryX.y, yAlpha);
          return;
        }
        const tryZ = this.navMesh.sampleAt(this.pos.x, nextZ, this.pos.y, this.areaMask);
        if (tryZ.inside) {
          this.pos.z = nextZ;
          this.pos.y = THREE.MathUtils.lerp(this.pos.y, tryZ.y, yAlpha);
          return;
        }
        return;
      }
    }

    this.pos.x = nextX;
    this.pos.z = nextZ;
    const hitY = this.sampleFloor(nextX, this.pos.y, nextZ);
    if (hitY !== null && Math.abs(hitY - this.pos.y) <= 2.2) {
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, hitY, yAlpha);
    }
  }

  public gltfHandleUpdateOnly(dt: number): void {
    const isProne = this.cutsceneAnim === 'laying' || this.cutsceneAnim === 'faint';
    const angleDiff = Math.atan2(
      Math.sin(this.targetRotY - this.rotY),
      Math.cos(this.targetRotY - this.rotY)
    );
    if (!isProne && Math.abs(angleDiff) > 0.005) {
      this.rotY += angleDiff * Math.min(1, dt * 6.5);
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
    this.gltfHandle?.update(dt);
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
    if (this.pointLight) {
      this.pointLight.position.set(
        this.pos.x + Math.sin(this.rotY) * 0.37,
        this.pos.y + 1.38,
        this.pos.z + Math.cos(this.rotY) * 0.37
      );
    }
  }

  public update(
    dt: number,
    elapsed: number,
    sceneDef: SceneDef,
    cameraYaw: number
  ): { moved: boolean } {
    let moveX = this.virtualInput.x;
    let moveZ = this.virtualInput.y;
    if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) moveZ -= 1;
    if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) moveZ += 1;
    if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) moveX -= 1;
    if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) moveX += 1;

    const sprinting = this.keysPressed.has('shift');
    const speed = this.baseSpeed * (sprinting ? 1.42 : 1.0);
    let moving = false;

    if (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05) {
      if (this.waypoints.length > 0 || this.onArriveCallback) {
        this.waypoints = [];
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
      this.tryMoveXZ(this.pos.x + wx * speed * dt, this.pos.z + wz * speed * dt, dt);
      this.targetRotY = Math.atan2(wx, wz);
      moving = true;
    } else if (this.waypoints.length > 0) {
      const wp = this.waypoints[0];
      const isFinal = this.waypoints.length === 1;
      const thresh = isFinal && this.onArriveCallback ? this.arriveThreshold : 0.28;
      const dx = wp.x - this.pos.x;
      const dz = wp.z - this.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > thresh) {
        const step = Math.min(dist, speed * dt);
        this.tryMoveXZ(this.pos.x + (dx / dist) * step, this.pos.z + (dz / dist) * step, dt);
        this.targetRotY = Math.atan2(dx, dz);
        moving = true;
      } else {
        this.waypoints.shift();
        if (this.waypoints.length === 0) {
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
    this.rotY += angleDiff * Math.min(1, dt * 15);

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

    if (moving) {
      this.bigMapIdleTimer = 0;
      this.playingBigMapIdle = false;
      this.gltfHandle?.play(sprinting ? 'run' : 'walk');
      if (this.fallbackRig) {
        const swing = Math.sin(elapsed * (sprinting ? 14 : 11)) * 0.6;
        this.fallbackRig.leftLeg.rotation.x = swing;
        this.fallbackRig.rightLeg.rotation.x = -swing;
        this.fallbackRig.leftArm.rotation.x = -swing * 0.7;
        this.fallbackRig.rightArm.rotation.x = swing * 0.7;
      }
    } else {
      if (sceneDef.isWorldMap && !this.cutsceneAnim && !this.playingBigMapIdle && this.gltfHandle) {
        this.bigMapIdleTimer += dt;
        if (this.bigMapIdleTimer > 6.5) {
          this.bigMapIdleTimer = 0;
          this.playingBigMapIdle = true;
          const variant = Math.random() < 0.5 ? 'bigmap_idle1' : 'bigmap_idle2';
          this.gltfHandle.play(variant, true, () => {
            this.playingBigMapIdle = false;
            if (!this.cutsceneAnim) this.gltfHandle?.play('idle');
          });
        }
      }
      if (!this.cutsceneAnim && !this.playingBigMapIdle) {
        this.gltfHandle?.play('idle');
      }
      if (this.fallbackRig) {
        this.fallbackRig.leftLeg.rotation.x *= 0.85;
        this.fallbackRig.rightLeg.rotation.x *= 0.85;
        this.fallbackRig.leftArm.rotation.x *= 0.85;
        this.fallbackRig.rightArm.rotation.x *= 0.85;
      }
    }

    const safeDt = Math.max(0.004, dt);
    const frameMoved = Math.hypot(
      this.pos.x - this.prevPosForMotion.x,
      this.pos.z - this.prevPosForMotion.z
    );
    const rotDelta = Math.atan2(
      Math.sin(this.rotY - this.prevRotForMotion),
      Math.cos(this.rotY - this.prevRotForMotion)
    );
    this.prevPosForMotion.copy(this.pos);
    this.prevRotForMotion = this.rotY;

    this.gltfHandle?.setMotionState?.({
      speedRatio: moving ? THREE.MathUtils.clamp(frameMoved / (this.baseSpeed * safeDt), 0, 1.5) : 0,
      turnRate: rotDelta / safeDt,
      isGrounded: true,
      lookTarget: this.lookTarget,
      windStrength: this.windStrength,
    });
    this.gltfHandle?.update(dt);
    return { moved: moving };
  }
}
