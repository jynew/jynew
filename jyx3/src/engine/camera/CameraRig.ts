import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly orbitControls: OrbitControls;

  public yaw = Math.atan2(-7, 8);
  public elevation = Math.atan2(10, Math.hypot(-7, 8));
  public distance = 14.6;
  private targetDistance = 14.6;

  private battleFocus = new THREE.Vector3();
  private battleAutoTarget: THREE.Vector3 | null = null;
  private battleYaw = 0;
  private battlePitch = 0.78;
  private battleDist = 23.5;

  private shakeTimer = 0;
  private shakeDuration = 0.25;
  private shakeStrength = 0;
  private isWorldMap = false;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.orbitControls = new OrbitControls(camera, domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.maxPolarAngle = Math.PI * 0.48;
    this.orbitControls.minDistance = 4;
    this.orbitControls.maxDistance = 180;
    this.orbitControls.enabled = false;
  }

  public configureExplore(opts: {
    isWorldMap: boolean;
    fov?: number;
    offset?: { x: number; y: number; z: number };
    targetPos: THREE.Vector3;
  }): void {
    this.isWorldMap = opts.isWorldMap;
    if (opts.fov && opts.fov > 20) {
      this.camera.fov = opts.fov;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.fov = opts.isWorldMap ? 60 : 50;
      this.camera.updateProjectionMatrix();
    }

    const o = opts.offset ?? { x: -7, y: opts.isWorldMap ? 9.56 : 10, z: 8 };
    this.distance = Math.hypot(o.x, o.y, o.z);
    this.targetDistance = this.distance;
    this.yaw = Math.atan2(o.x, o.z);
    this.elevation = Math.atan2(o.y, Math.max(0.01, Math.hypot(o.x, o.z)));
    this.snapExplore(opts.targetPos);
  }

  public configureBattle(center: THREE.Vector3): void {
    this.battleFocus.copy(center);
    this.battleAutoTarget = null;
    this.battleYaw = 0.14;
    this.battlePitch = 0.76;
    this.battleDist = 23.5;
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
    this.applyBattleTransform(1);
  }

  public setBattleFocusTarget(worldPos: THREE.Vector3): void {
    this.battleAutoTarget = worldPos.clone();
  }

  public configureEditor(target: THREE.Vector3): void {
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.orbitControls.target.copy(target);
    this.camera.position.set(target.x - 16, target.y + 20, target.z + 20);
    this.orbitControls.update();
  }

  public focusEditorOn(target: THREE.Vector3): void {
    this.orbitControls.target.copy(target);
    this.orbitControls.update();
  }

  public snapExplore(targetPos: THREE.Vector3): void {
    const horiz = Math.cos(this.elevation) * this.distance;
    const vert = Math.sin(this.elevation) * this.distance;
    this.camera.position.set(
      targetPos.x + Math.sin(this.yaw) * horiz,
      targetPos.y + vert,
      targetPos.z + Math.cos(this.yaw) * horiz
    );
    this.camera.lookAt(targetPos.x, targetPos.y + 1.2, targetPos.z);
  }

  public orbitDrag(mode: 'explore' | 'battle', dx: number, dy: number): void {
    if (mode === 'explore') {
      // Original jyx2 CameraHelper: RMB rotates horizontally only, keeping crisp isometric pitch
      this.yaw -= dx * 0.0055;
    } else if (mode === 'battle') {
      this.battleYaw -= dx * 0.005;
      this.battlePitch = Math.max(0.52, Math.min(1.16, this.battlePitch + dy * 0.0035));
    }
  }

  public zoom(mode: 'explore' | 'battle', deltaY: number): void {
    const step = Math.sign(deltaY) * 1.4;
    if (mode === 'explore') {
      const minD = this.isWorldMap ? 8.5 : 6.0;
      const maxD = this.isWorldMap ? 44 : 28;
      this.targetDistance = Math.max(minD, Math.min(maxD, this.targetDistance + step));
    } else if (mode === 'battle') {
      this.battleDist = Math.max(12, Math.min(42, this.battleDist + step));
    }
  }

  public panBattle(dx: number, dz: number): void {
    this.battleAutoTarget = null;
    const cos = Math.cos(this.battleYaw);
    const sin = Math.sin(this.battleYaw);
    this.battleFocus.x += dx * cos + dz * sin;
    this.battleFocus.z += -dx * sin + dz * cos;
  }

  public focusBattleSlightly(worldPos: THREE.Vector3): void {
    this.battleAutoTarget = null;
    this.battleFocus.lerp(worldPos, 0.22);
  }

  public shake(strength = 0.28, duration = 0.24): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeDuration = Math.max(0.05, duration);
  }

  public updateExplore(dt: number, targetPos: THREE.Vector3, yawDelta: number): void {
    this.yaw += yawDelta;
    const damp = 1 - Math.exp(-10 * dt);
    this.distance = THREE.MathUtils.lerp(this.distance, this.targetDistance, damp);

    const horiz = Math.cos(this.elevation) * this.distance;
    const vert = Math.sin(this.elevation) * this.distance;
    const desired = new THREE.Vector3(
      targetPos.x + Math.sin(this.yaw) * horiz,
      targetPos.y + vert,
      targetPos.z + Math.cos(this.yaw) * horiz
    );
    this.camera.position.lerp(desired, damp);
    this.camera.lookAt(targetPos.x, targetPos.y + 1.2, targetPos.z);
  }

  public updateBattle(dt: number): void {
    const damp = 1 - Math.exp(-10 * dt);
    if (this.battleAutoTarget) {
      this.battleFocus.lerp(this.battleAutoTarget, 1 - Math.exp(-6.5 * dt));
      if (this.battleFocus.distanceToSquared(this.battleAutoTarget) < 0.01) {
        this.battleFocus.copy(this.battleAutoTarget);
        this.battleAutoTarget = null;
      }
    }
    this.applyBattleTransform(damp);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = (this.shakeTimer / this.shakeDuration) * this.shakeStrength;
      this.camera.position.x += (Math.random() - 0.5) * decay;
      this.camera.position.y += (Math.random() - 0.5) * decay;
    }
  }

  private applyBattleTransform(alpha: number): void {
    const horiz = Math.cos(this.battlePitch) * this.battleDist;
    const vert = Math.sin(this.battlePitch) * this.battleDist;
    const desired = new THREE.Vector3(
      this.battleFocus.x + Math.sin(this.battleYaw) * horiz,
      this.battleFocus.y + vert,
      this.battleFocus.z + Math.cos(this.battleYaw) * horiz
    );
    this.camera.position.lerp(desired, alpha);
    this.camera.lookAt(this.battleFocus.x, this.battleFocus.y + 0.6, this.battleFocus.z);
  }

  public dispose(): void {
    this.orbitControls.dispose();
  }
}
