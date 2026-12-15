import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ViewportMode } from '../core/types';

/**
 * 1:1 port of JYX2 CameraGroup / CM vcam1 / GameViewPortManager / CameraHelper:
 * - BigMap (1000_daditu): Strictly locked WorldSpace Topdown Transposer (zero rotate/pan/zoom).
 * - Explore Topdown (default): Strictly locked WorldSpace Topdown Transposer (far: -7,10,8 / close: -5,8,5).
 * - Explore Follow (optional in settings): Smooth 3rd-person shoulder follow with horizontal orbit & zoom.
 * - Single followAnchor shared by camera.position AND camera.lookAt so camera orientation NEVER wobbles/sways.
 */
export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly orbitControls: OrbitControls;

  public yaw = Math.atan2(-7, 8);
  public elevation = Math.atan2(10, Math.hypot(-7, 8));
  public distance = 14.6;

  private viewportMode: ViewportMode = 'topdown';
  private baseOffset = new THREE.Vector3(-7, 10, 8);
  private closeOffset = new THREE.Vector3(-5, 8, 5);
  private exploreFov = 50;
  private followAnchor = new THREE.Vector3();

  private followDist = 4.9;
  private targetFollowDist = 4.9;
  private followYawOffset = 0;

  private battleFocus = new THREE.Vector3();
  private battleSmoothFocus = new THREE.Vector3();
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

  public isLockedTopdown(): boolean {
    return this.isWorldMap || this.viewportMode !== 'follow';
  }

  public getViewportMode(): ViewportMode {
    return this.viewportMode;
  }

  public setViewportMode(mode: ViewportMode, playerPos?: THREE.Vector3, playerRotY = 0): void {
    this.viewportMode = mode;
    if (!this.isWorldMap && playerPos) {
      if (mode === 'follow') {
        this.followYawOffset = playerRotY + Math.PI;
        this.camera.fov = 50;
      } else {
        this.camera.fov = this.exploreFov;
      }
      this.camera.updateProjectionMatrix();
      this.snapExplore(playerPos, playerRotY);
    }
  }

  private getActiveExploreOffset(): THREE.Vector3 {
    if (this.isWorldMap) return this.baseOffset;
    if (this.viewportMode === 'topdown_close') return this.closeOffset;
    return this.baseOffset;
  }

  public configureExplore(opts: {
    isWorldMap: boolean;
    fov?: number;
    offset?: { x: number; y: number; z: number };
    targetPos: THREE.Vector3;
    playerRotY?: number;
  }): void {
    this.isWorldMap = opts.isWorldMap;
    this.exploreFov =
      opts.fov && opts.fov > 20 ? opts.fov : opts.isWorldMap ? 65 : 50;

    const o = opts.offset ?? { x: -7, y: opts.isWorldMap ? 9.561 : 10, z: 8 };
    this.baseOffset.set(o.x, o.y, o.z);
    this.closeOffset.set(-5, 8, 5);

    const active = this.getActiveExploreOffset();
    this.distance = active.length();
    this.yaw = Math.atan2(active.x, active.z);
    this.elevation = Math.atan2(active.y, Math.max(0.01, Math.hypot(active.x, active.z)));

    this.followDist = 4.9;
    this.targetFollowDist = 4.9;
    this.followYawOffset = (opts.playerRotY ?? 0) + Math.PI;

    this.camera.fov = !this.isWorldMap && this.viewportMode === 'follow' ? 50 : this.exploreFov;
    this.camera.updateProjectionMatrix();
    this.snapExplore(opts.targetPos, opts.playerRotY ?? 0);
  }

  public configureBattle(center: THREE.Vector3): void {
    this.battleFocus.copy(center);
    this.battleSmoothFocus.copy(center);
    this.battleAutoTarget = null;
    this.battleYaw = 0.14;
    this.battlePitch = 0.76;
    this.battleDist = 23.5;
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
    this.applyBattleTransform();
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

  public snapExplore(targetPos: THREE.Vector3, _playerRotY = 0): void {
    this.followAnchor.copy(targetPos);
    this.applyExploreFromAnchor();
  }

  private applyExploreFromAnchor(): void {
    if (this.isLockedTopdown()) {
      const off = this.getActiveExploreOffset();
      this.yaw = Math.atan2(off.x, off.z);
      this.distance = off.length();
      this.elevation = Math.atan2(off.y, Math.max(0.01, Math.hypot(off.x, off.z)));
      const lookY = this.isWorldMap ? 0.6 : 1.05;
      this.camera.position.set(
        this.followAnchor.x + off.x,
        this.followAnchor.y + off.y,
        this.followAnchor.z + off.z
      );
      this.camera.lookAt(
        this.followAnchor.x,
        this.followAnchor.y + lookY,
        this.followAnchor.z
      );
      return;
    }

    // Optional 3rd-person Follow camera (non-BigMap only)
    this.yaw = this.followYawOffset;
    const elev = 0.44;
    const horiz = Math.cos(elev) * this.followDist;
    const vert = Math.sin(elev) * this.followDist + 0.5;
    this.camera.position.set(
      this.followAnchor.x + Math.sin(this.followYawOffset) * horiz,
      this.followAnchor.y + vert,
      this.followAnchor.z + Math.cos(this.followYawOffset) * horiz
    );
    this.camera.lookAt(
      this.followAnchor.x,
      this.followAnchor.y + 1.45,
      this.followAnchor.z
    );
  }

  public orbitDrag(mode: 'explore' | 'battle', dx: number, dy: number): void {
    if (mode === 'explore') {
      // BigMap & Topdown NEVER allow rotating/moving the camera!
      if (this.isLockedTopdown()) return;
      this.followYawOffset -= dx * 0.0055;
    } else if (mode === 'battle') {
      this.battleYaw -= dx * 0.005;
      this.battlePitch = Math.max(0.52, Math.min(1.16, this.battlePitch + dy * 0.0035));
    }
  }

  public zoom(mode: 'explore' | 'battle', deltaY: number): void {
    const step = Math.sign(deltaY) * 1.4;
    if (mode === 'explore') {
      // BigMap & fixed Topdown NEVER zoom (matches Jyx2_PlayerInput.cs & CM vcam1)
      if (this.isLockedTopdown()) return;
      this.targetFollowDist = Math.max(2.6, Math.min(9.5, this.targetFollowDist + step * 0.65));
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

  public updateExplore(dt: number, targetPos: THREE.Vector3, _playerRotY = 0): void {
    // Cinemachine-equivalent frame-rate-independent damping on single followAnchor
    const dampXZ = this.isWorldMap
      ? 1 - Math.exp(-12.0 * dt)
      : 1 - Math.exp(-6.2 * dt);
    const dampY = this.isWorldMap
      ? 1 - Math.exp(-6.5 * dt)
      : 1 - Math.exp(-4.5 * dt);

    this.followAnchor.x = THREE.MathUtils.lerp(this.followAnchor.x, targetPos.x, dampXZ);
    this.followAnchor.z = THREE.MathUtils.lerp(this.followAnchor.z, targetPos.z, dampXZ);
    this.followAnchor.y = THREE.MathUtils.lerp(this.followAnchor.y, targetPos.y, dampY);

    if (!this.isLockedTopdown()) {
      const distDamp = 1 - Math.exp(-10 * dt);
      this.followDist = THREE.MathUtils.lerp(this.followDist, this.targetFollowDist, distDamp);
    }

    this.applyExploreFromAnchor();
  }

  public updateBattle(dt: number): void {
    if (this.battleAutoTarget) {
      this.battleFocus.lerp(this.battleAutoTarget, 1 - Math.exp(-6.5 * dt));
      if (this.battleFocus.distanceToSquared(this.battleAutoTarget) < 0.01) {
        this.battleFocus.copy(this.battleAutoTarget);
        this.battleAutoTarget = null;
      }
    }
    const damp = 1 - Math.exp(-9.0 * dt);
    this.battleSmoothFocus.lerp(this.battleFocus, damp);
    this.applyBattleTransform();

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = (this.shakeTimer / this.shakeDuration) * this.shakeStrength;
      this.camera.position.x += (Math.random() - 0.5) * decay;
      this.camera.position.y += (Math.random() - 0.5) * decay;
    }
  }

  private applyBattleTransform(): void {
    const horiz = Math.cos(this.battlePitch) * this.battleDist;
    const vert = Math.sin(this.battlePitch) * this.battleDist;
    this.camera.position.set(
      this.battleSmoothFocus.x + Math.sin(this.battleYaw) * horiz,
      this.battleSmoothFocus.y + vert,
      this.battleSmoothFocus.z + Math.cos(this.battleYaw) * horiz
    );
    this.camera.lookAt(
      this.battleSmoothFocus.x,
      this.battleSmoothFocus.y + 0.6,
      this.battleSmoothFocus.z
    );
  }

  public dispose(): void {
    this.orbitControls.dispose();
  }
}
