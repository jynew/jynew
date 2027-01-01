import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { EditorCameraState, EditorCameraViewPreset, ViewportMode } from '../core/types';

/** In-game right-click / touch camera orbit sensitivity (radians per pixel). */
export const EXPLORE_ORBIT_YAW_SENSITIVITY = 0.0036;
export const FOLLOW_ORBIT_YAW_SENSITIVITY = 0.0034;
export const BATTLE_ORBIT_YAW_SENSITIVITY = 0.0034;
export const BATTLE_ORBIT_PITCH_SENSITIVITY = 0.0024;

/**
 * 1:1 port of JYX2 CameraGroup / CM vcam1 / GameViewPortManager / CameraHelper:
 * - BigMap (1000_daditu): Strictly locked WorldSpace Topdown Transposer (zero rotate/pan/zoom).
 * - Regular Scenes (Topdown / TopdownClose): Smooth 360° horizontal RMB/Q/E orbit & wheel zoom around followAnchor.
 * - Regular Scenes (Follow): Smooth 3rd-person shoulder follow with horizontal orbit & zoom.
 * - Single followAnchor + damped yaw/zoom shared by camera.position AND camera.lookAt so camera NEVER wobbles while walking.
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

  private targetSceneYaw = Math.atan2(-7, 8);
  private smoothSceneYaw = Math.atan2(-7, 8);
  private targetZoomScale = 1.0;
  private smoothZoomScale = 1.0;

  private followDist = 4.9;
  private targetFollowDist = 4.9;
  private followYawOffset = 0;

  private battleFocus = new THREE.Vector3();
  private battleSmoothFocus = new THREE.Vector3();
  private battleAutoTarget: THREE.Vector3 | null = null;
  private battleLockedToUnit = true;
  private battleFollowActiveUnit = true;
  /** A MOD-pinned battle camera: keeps the board framing, ignores following, orbit, pan and zoom. */
  private battleFixed = false;
  private battleYaw = Math.atan2(-7, 8);
  private battlePitch = Math.atan2(10, Math.hypot(-7, 8));
  private battleDist = Math.hypot(-7, 10, 8);

  private shakeTimer = 0;
  private shakeDuration = 0.25;
  private shakeStrength = 0;
  private isWorldMap = false;

  // Dedicated Unity-style Scene View camera state for MOD Editor
  private editorTarget = new THREE.Vector3();
  private editorYaw = Math.atan2(14, -18);
  private editorPitch = -0.62;
  private editorDistance = 28;
  private editorFlySpeed = 14;
  private editorViewLabel = 'Persp';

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

  public isWorldMapLocked(): boolean {
    return this.isWorldMap;
  }

  public isLockedTopdown(): boolean {
    return this.isWorldMap;
  }

  public canRotateExplore(): boolean {
    return !this.isWorldMap;
  }

  public isFollowMode(): boolean {
    return !this.isWorldMap && this.viewportMode === 'follow';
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
    const defaultYaw = Math.atan2(active.x, active.z);
    this.targetSceneYaw = defaultYaw;
    this.smoothSceneYaw = defaultYaw;
    this.targetZoomScale = 1.0;
    this.smoothZoomScale = 1.0;
    this.distance = active.length();
    this.yaw = defaultYaw;
    this.elevation = Math.atan2(active.y, Math.max(0.01, Math.hypot(active.x, active.z)));

    this.followDist = 4.9;
    this.targetFollowDist = 4.9;
    this.followYawOffset = (opts.playerRotY ?? 0) + Math.PI;

    this.resumeExplore(opts.targetPos, opts.playerRotY);
  }

  /** A battle borrows the same camera. Keep exploration's orbit and zoom. */
  public resumeExplore(target: THREE.Vector3, rotY = 0): void {
    this.camera.fov = this.isFollowMode() ? 50 : this.exploreFov;
    // Tighten near/far ratio on normal scenes to improve depth-buffer precision on mobile GPUs
    // (reducing foliage/decal Z-fighting); world map keeps wide horizon clip planes.
    this.camera.near = this.isWorldMap ? 0.35 : 0.6;
    this.camera.far = this.isWorldMap ? 2400 : 480;
    this.camera.updateProjectionMatrix();
    this.snapExplore(target, rotY);
  }

  public configureBattle(
    center: THREE.Vector3,
    metaCamera?: { offset?: { x: number; y: number; z: number }; fov?: number }
  ): void {
    const off = metaCamera?.offset ?? { x: -7, y: 10, z: 8 };
    const horiz = Math.hypot(off.x, off.z);
    this.battleFocus.copy(center);
    this.battleSmoothFocus.copy(center);
    this.battleAutoTarget = null;
    this.battleLockedToUnit = this.battleFollowActiveUnit && !this.battleFixed;
    this.battleYaw = Math.atan2(off.x, off.z);
    this.battlePitch = Math.atan2(off.y, Math.max(0.01, horiz));
    this.battleDist = Math.max(8, Math.hypot(horiz, off.y));
    this.camera.fov =
      metaCamera?.fov && metaCamera.fov > 20 ? metaCamera.fov : 50;
    this.camera.near = 0.6;
    this.camera.far = 420;
    this.camera.updateProjectionMatrix();
    this.applyBattleTransform();
  }

  public updateBattleFraming(
    metaCamera?: { offset?: { x: number; y: number; z: number }; fov?: number }
  ): void {
    const off = metaCamera?.offset ?? { x: -7, y: 10, z: 8 };
    const horiz = Math.hypot(off.x, off.z);
    this.battleYaw = Math.atan2(off.x, off.z);
    this.battlePitch = Math.atan2(off.y, Math.max(0.01, horiz));
    this.battleDist = Math.max(8, Math.hypot(horiz, off.y));
    this.camera.fov =
      metaCamera?.fov && metaCamera.fov > 20 ? metaCamera.fov : 50;
    this.camera.near = 0.6;
    this.camera.far = 420;
    this.camera.updateProjectionMatrix();
    this.applyBattleTransform();
  }

  /** Pin the battle camera to its board framing (e.g. a chessboard arena). */
  public setBattleFixed(fixed: boolean): void {
    this.battleFixed = fixed;
    if (fixed) {
      this.battleAutoTarget = null;
      this.battleLockedToUnit = false;
    }
  }

  public isBattleFixed(): boolean {
    return this.battleFixed;
  }

  public setBattleFocusTarget(worldPos: THREE.Vector3, lock = true): void {
    if (!this.battleFollowActiveUnit || this.battleFixed) return;
    this.battleAutoTarget = worldPos.clone();
    if (lock) this.battleLockedToUnit = true;
  }

  /** Enables or disables automatic framing of the active battle unit. */
  public setBattleFollowActiveUnit(enabled: boolean): void {
    this.battleFollowActiveUnit = enabled;
    this.battleAutoTarget = null;
    this.battleLockedToUnit = enabled;
  }

  public recenterBattle(worldPos: THREE.Vector3): void {
    if (this.battleFixed) return;
    this.battleLockedToUnit = true;
    this.battleAutoTarget = worldPos.clone();
  }

  public followBattleUnit(worldPos: THREE.Vector3): void {
    if (!this.battleFollowActiveUnit || !this.battleLockedToUnit || this.battleFixed) return;
    this.battleAutoTarget = worldPos.clone();
  }

  private getEditorForwardDir(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.editorPitch);
    return out.set(
      cp * Math.sin(this.editorYaw),
      Math.sin(this.editorPitch),
      cp * Math.cos(this.editorYaw)
    ).normalize();
  }

  private syncEditorFromOrbitTarget(): void {
    const dir = this.getEditorForwardDir();
    this.camera.position.copy(this.editorTarget).addScaledVector(dir, -this.editorDistance);
    this.camera.lookAt(this.editorTarget);
    this.orbitControls.target.copy(this.editorTarget);
  }

  public configureEditor(target: THREE.Vector3): void {
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.orbitControls.enabled = false;
    this.editorTarget.copy(target);
    this.camera.position.set(target.x - 16, target.y + 20, target.z + 20);
    const dir = this.editorTarget.clone().sub(this.camera.position);
    this.editorDistance = Math.max(4, dir.length());
    dir.normalize();
    this.editorPitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.99, 0.99)), -1.48, 1.48);
    this.editorYaw = Math.atan2(dir.x, dir.z);
    this.camera.lookAt(this.editorTarget);
    this.orbitControls.target.copy(this.editorTarget);
  }

  public focusEditorOn(target: THREE.Vector3, radius?: number): void {
    this.editorTarget.copy(target);
    if (radius !== undefined && Number.isFinite(radius)) {
      this.editorDistance = THREE.MathUtils.clamp(radius * 2.8, 3.5, 48);
    }
    this.syncEditorFromOrbitTarget();
  }

  public editorLookDrag(dx: number, dy: number): void {
    this.editorViewLabel = 'Persp';
    this.editorYaw -= dx * 0.0042;
    this.editorPitch = THREE.MathUtils.clamp(this.editorPitch - dy * 0.0042, -1.55, 1.55);
    const dir = this.getEditorForwardDir();
    this.editorTarget.copy(this.camera.position).addScaledVector(dir, this.editorDistance);
    this.camera.lookAt(this.editorTarget);
    this.orbitControls.target.copy(this.editorTarget);
  }

  public editorFlyStep(
    dt: number,
    input: { forward: number; right: number; up: number; fast: boolean }
  ): void {
    const f = input.forward;
    const r = input.right;
    const u = input.up;
    if (Math.abs(f) < 1e-4 && Math.abs(r) < 1e-4 && Math.abs(u) < 1e-4) return;
    const forwardDir = this.getEditorForwardDir();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const rightDir = new THREE.Vector3().crossVectors(forwardDir, worldUp);
    if (rightDir.lengthSq() < 1e-6) rightDir.set(1, 0, 0);
    else rightDir.normalize();
    const speed = this.editorFlySpeed * (input.fast ? 2.6 : 1.0) * dt;
    const delta = new THREE.Vector3()
      .addScaledVector(forwardDir, f * speed)
      .addScaledVector(rightDir, r * speed)
      .addScaledVector(worldUp, u * speed);
    this.camera.position.add(delta);
    this.editorTarget.add(delta);
    this.orbitControls.target.copy(this.editorTarget);
  }

  public editorAdjustFlySpeed(deltaY: number): number {
    const factor = deltaY < 0 ? 1.15 : 1 / 1.15;
    this.editorFlySpeed = THREE.MathUtils.clamp(this.editorFlySpeed * factor, 3, 60);
    return this.editorFlySpeed;
  }

  public editorOrbitDrag(dx: number, dy: number): void {
    this.editorViewLabel = 'Persp';
    this.editorYaw -= dx * 0.0048;
    this.editorPitch = THREE.MathUtils.clamp(this.editorPitch - dy * 0.0048, -1.55, 1.55);
    this.syncEditorFromOrbitTarget();
  }

  public editorPanDrag(dx: number, dy: number): void {
    const forwardDir = this.getEditorForwardDir();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const rightDir = new THREE.Vector3().crossVectors(forwardDir, worldUp);
    if (rightDir.lengthSq() < 1e-6) rightDir.set(1, 0, 0);
    else rightDir.normalize();
    const camUp = new THREE.Vector3().crossVectors(rightDir, forwardDir).normalize();
    const scale = Math.max(0.01, this.editorDistance * 0.0016);
    const delta = new THREE.Vector3()
      .addScaledVector(rightDir, -dx * scale)
      .addScaledVector(camUp, dy * scale);
    this.camera.position.add(delta);
    this.editorTarget.add(delta);
    this.orbitControls.target.copy(this.editorTarget);
  }

  public editorZoom(deltaY: number): void {
    const factor = Math.pow(1.0014, deltaY);
    this.editorDistance = THREE.MathUtils.clamp(this.editorDistance * factor, 0.8, 220);
    this.syncEditorFromOrbitTarget();
  }

  public getEditorTarget(): THREE.Vector3 {
    return this.editorTarget.clone();
  }

  public setEditorCameraView(preset: EditorCameraViewPreset): void {
    if (preset === 'top') {
      this.editorYaw = 0;
      this.editorPitch = -1.55;
      this.editorViewLabel = 'Top';
    } else if (preset === 'bottom') {
      this.editorYaw = 0;
      this.editorPitch = 1.55;
      this.editorViewLabel = 'Bottom';
    } else if (preset === 'front') {
      this.editorYaw = Math.PI;
      this.editorPitch = 0;
      this.editorViewLabel = 'Front';
    } else if (preset === 'back') {
      this.editorYaw = 0;
      this.editorPitch = 0;
      this.editorViewLabel = 'Back';
    } else if (preset === 'right') {
      this.editorYaw = -Math.PI / 2;
      this.editorPitch = 0;
      this.editorViewLabel = 'Right';
    } else if (preset === 'left') {
      this.editorYaw = Math.PI / 2;
      this.editorPitch = 0;
      this.editorViewLabel = 'Left';
    } else {
      this.editorYaw = Math.atan2(16, -20);
      this.editorPitch = -0.62;
      this.editorViewLabel = 'Persp';
    }
    this.syncEditorFromOrbitTarget();
  }

  public setEditorFov(fov: number): void {
    this.camera.fov = THREE.MathUtils.clamp(fov, 25, 90);
    this.camera.updateProjectionMatrix();
  }

  public setEditorFlySpeed(speed: number): void {
    this.editorFlySpeed = THREE.MathUtils.clamp(speed, 2, 80);
  }

  public getEditorCameraState(): EditorCameraState {
    this.camera.updateMatrixWorld();
    const e = this.camera.matrixWorld.elements;
    return {
      yaw: this.editorYaw,
      pitch: this.editorPitch,
      distance: this.editorDistance,
      fov: this.camera.fov,
      flySpeed: this.editorFlySpeed,
      viewLabel: this.editorViewLabel,
      right: [e[0], e[1], e[2]],
      up: [e[4], e[5], e[6]],
      forward: [-e[8], -e[9], -e[10]],
    };
  }

  public snapExplore(targetPos: THREE.Vector3, _playerRotY = 0): void {
    this.followAnchor.copy(targetPos);
    this.applyExploreFromAnchor();
  }

  private applyExploreFromAnchor(): void {
    if (this.isWorldMap) {
      const off = this.baseOffset;
      this.yaw = Math.atan2(off.x, off.z);
      this.distance = off.length();
      this.elevation = Math.atan2(off.y, Math.max(0.01, Math.hypot(off.x, off.z)));
      this.camera.position.set(
        this.followAnchor.x + off.x,
        this.followAnchor.y + off.y,
        this.followAnchor.z + off.z
      );
      this.camera.lookAt(
        this.followAnchor.x,
        this.followAnchor.y + 0.6,
        this.followAnchor.z
      );
      return;
    }

    if (this.viewportMode === 'follow') {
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
      return;
    }

    // Scene Topdown / TopdownClose: smooth horizontal orbit & zoom around rock-steady followAnchor
    const base = this.getActiveExploreOffset();
    const baseHoriz = Math.hypot(base.x, base.z);
    const horiz = baseHoriz * this.smoothZoomScale;
    const vert = base.y * this.smoothZoomScale;
    const offX = Math.sin(this.smoothSceneYaw) * horiz;
    const offZ = Math.cos(this.smoothSceneYaw) * horiz;

    this.yaw = this.smoothSceneYaw;
    this.distance = Math.hypot(horiz, vert);
    this.elevation = Math.atan2(vert, Math.max(0.01, horiz));

    this.camera.position.set(
      this.followAnchor.x + offX,
      this.followAnchor.y + vert,
      this.followAnchor.z + offZ
    );
    this.camera.lookAt(
      this.followAnchor.x,
      this.followAnchor.y + 1.05,
      this.followAnchor.z
    );
  }

  public orbitDrag(
    mode: 'explore' | 'battle',
    dx: number,
    _dy: number,
    immediate = true
  ): void {
    if (mode === 'explore') {
      // BigMap is NEVER rotatable; regular scenes support instant, crisp horizontal rotation
      if (this.isWorldMap) return;
      if (this.viewportMode === 'follow') {
        this.followYawOffset -= dx * FOLLOW_ORBIT_YAW_SENSITIVITY;
        this.applyExploreFromAnchor();
      } else {
        this.targetSceneYaw -= dx * EXPLORE_ORBIT_YAW_SENSITIVITY;
        if (immediate) {
          this.smoothSceneYaw = this.targetSceneYaw;
        }
        this.applyExploreFromAnchor();
      }
    } else if (mode === 'battle') {
      if (this.battleFixed) return;
      // Battle camera only orbits horizontally; elevation angle stays locked to battle framing
      this.battleYaw -= dx * BATTLE_ORBIT_YAW_SENSITIVITY;
      this.applyBattleTransform();
    }
  }

  public zoom(mode: 'explore' | 'battle', deltaY: number): void {
    const step = Math.sign(deltaY) * 1.4;
    if (mode === 'explore') {
      // BigMap NEVER zooms; regular scenes support smooth zoom
      if (this.isWorldMap) return;
      if (this.viewportMode === 'follow') {
        this.targetFollowDist = Math.max(2.6, Math.min(9.5, this.targetFollowDist + step * 0.65));
      } else {
        this.targetZoomScale = Math.max(0.65, Math.min(1.55, this.targetZoomScale + Math.sign(deltaY) * 0.08));
      }
    } else if (mode === 'battle') {
      if (this.battleFixed) return;
      this.battleDist = Math.max(7.5, Math.min(24, this.battleDist + step));
    }
  }

  public panBattle(dx: number, dz: number): void {
    if (this.battleFixed) return;
    this.battleAutoTarget = null;
    this.battleLockedToUnit = false;
    const cos = Math.cos(this.battleYaw);
    const sin = Math.sin(this.battleYaw);
    this.battleFocus.x += dx * cos + dz * sin;
    this.battleFocus.z += -dx * sin + dz * cos;
  }

  public focusBattleSlightly(worldPos: THREE.Vector3): void {
    if (this.battleFixed) return;
    this.battleAutoTarget = null;
    this.battleFocus.lerp(worldPos, 0.25);
  }

  public shake(strength = 0.28, duration = 0.24): void {
    this.shakeStrength = Math.max(this.shakeStrength, strength);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
    this.shakeDuration = Math.max(0.05, duration);
  }

  private cutsceneFocus: THREE.Vector3 | null = null;
  private followOccluderRoot: THREE.Object3D | null = null;
  private followRaycaster = new THREE.Raycaster();
  private smoothedPullbackDist = -1;

  public setCutsceneFocus(targetPos: THREE.Vector3 | null): void {
    this.cutsceneFocus = targetPos ? targetPos.clone() : null;
  }

  public setFollowOccluderRoot(root: THREE.Object3D | null): void {
    this.followOccluderRoot = root;
    this.smoothedPullbackDist = -1;
  }

  public triggerExploreShake(strength = 0.3, duration = 0.35): void {
    this.shake(strength, duration);
  }

  public updateExplore(dt: number, targetPos: THREE.Vector3, _playerRotY = 0): void {
    // Cinemachine-equivalent frame-rate-independent damping on single followAnchor
    const goal = this.cutsceneFocus ?? targetPos;
    const dampXZ = this.cutsceneFocus
      ? 1 - Math.exp(-5.0 * dt)
      : this.isWorldMap
        ? 1 - Math.exp(-12.0 * dt)
        : 1 - Math.exp(-6.2 * dt);
    const dampY = this.cutsceneFocus
      ? 1 - Math.exp(-5.0 * dt)
      : this.isWorldMap
        ? 1 - Math.exp(-6.5 * dt)
        : 1 - Math.exp(-4.5 * dt);

    this.followAnchor.x = THREE.MathUtils.lerp(this.followAnchor.x, goal.x, dampXZ);
    this.followAnchor.z = THREE.MathUtils.lerp(this.followAnchor.z, goal.z, dampXZ);
    this.followAnchor.y = THREE.MathUtils.lerp(this.followAnchor.y, goal.y, dampY);

    if (!this.isWorldMap) {
      if (this.viewportMode === 'follow') {
        const distDamp = 1 - Math.exp(-16 * dt);
        this.followDist = THREE.MathUtils.lerp(this.followDist, this.targetFollowDist, distDamp);
      } else {
        const rotDamp = 1 - Math.exp(-18 * dt);
        const zoomDamp = 1 - Math.exp(-18 * dt);
        this.smoothSceneYaw = THREE.MathUtils.lerp(this.smoothSceneYaw, this.targetSceneYaw, rotDamp);
        this.smoothZoomScale = THREE.MathUtils.lerp(this.smoothZoomScale, this.targetZoomScale, zoomDamp);
      }
    }

    this.applyExploreFromAnchor();

    // Pull follow camera inside obstructing walls while recovering smoothly when clear
    if (!this.isWorldMap && this.viewportMode === 'follow' && this.followOccluderRoot && !this.cutsceneFocus) {
      const origin = new THREE.Vector3(this.followAnchor.x, this.followAnchor.y + 1.35, this.followAnchor.z);
      const toCam = this.camera.position.clone().sub(origin);
      const desiredDist = toCam.length();
      if (desiredDist > 0.6) {
        const dir = toCam.clone().divideScalar(desiredDist);
        this.followRaycaster.set(origin, dir);
        this.followRaycaster.near = 0.3;
        this.followRaycaster.far = desiredDist;
        const hits = this.followRaycaster.intersectObject(this.followOccluderRoot, true);
        let wallDist = desiredDist;
        for (const h of hits) {
          const obj = h.object as THREE.Mesh;
          if (!obj.visible || obj.userData?.isJyx2Lightbeam || obj.userData?.isJyx2Outline || obj.userData?.isJyx2GhostDepth || obj.userData?.isShadowsOnly) continue;
          const m = obj.material as THREE.Material | undefined;
          if (m && m.transparent && m.opacity < 0.9) continue;
          wallDist = Math.max(0.95, h.distance - 0.28);
          break;
        }
        if (this.smoothedPullbackDist < 0) this.smoothedPullbackDist = desiredDist;
        if (wallDist < this.smoothedPullbackDist) {
          this.smoothedPullbackDist = wallDist;
        } else {
          this.smoothedPullbackDist = THREE.MathUtils.lerp(
            this.smoothedPullbackDist,
            desiredDist,
            1 - Math.exp(-6.0 * dt)
          );
        }
        if (this.smoothedPullbackDist < desiredDist - 0.02) {
          this.camera.position.copy(origin).addScaledVector(dir, this.smoothedPullbackDist);
        }
      }
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const decay = (this.shakeTimer / this.shakeDuration) * this.shakeStrength;
      this.camera.position.x += (Math.random() - 0.5) * decay;
      this.camera.position.y += (Math.random() - 0.5) * decay;
    }
  }

  /** Smoothed centre of the board view. It is independent of camera shake. */
  public get battleViewCenter(): THREE.Vector3 {
    return this.battleSmoothFocus;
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
    this.yaw = this.battleYaw;
    this.elevation = this.battlePitch;
    this.distance = this.battleDist;
    this.camera.position.set(
      this.battleSmoothFocus.x + Math.sin(this.battleYaw) * horiz,
      this.battleSmoothFocus.y + vert,
      this.battleSmoothFocus.z + Math.cos(this.battleYaw) * horiz
    );
    this.camera.lookAt(
      this.battleSmoothFocus.x,
      this.battleSmoothFocus.y + 0.85,
      this.battleSmoothFocus.z
    );
  }

  public dispose(): void {
    this.orbitControls.dispose();
  }
}
