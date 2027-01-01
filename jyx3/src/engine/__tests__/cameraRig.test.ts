import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BATTLE_ORBIT_YAW_SENSITIVITY,
  CameraRig,
  EXPLORE_ORBIT_YAW_SENSITIVITY,
} from '../camera/CameraRig';

function createStubDomElement(): HTMLElement {
  return {
    addEventListener: () => {},
    removeEventListener: () => {},
    style: {},
    clientWidth: 1280,
    clientHeight: 720,
    ownerDocument: {
      addEventListener: () => {},
      removeEventListener: () => {},
      pointerLockElement: null,
    },
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    getRootNode: () => ({ addEventListener: () => {}, removeEventListener: () => {} }),
  } as unknown as HTMLElement;
}

describe('CameraRig 1:1 JYX2 behavior', () => {
  it.each([true, false])('restores the cached map projection and orbit after battle (world %s)', isWorldMap => {
    const cam = new THREE.PerspectiveCamera(52, 16 / 9, .25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());
    const target = new THREE.Vector3(-5, 1, 6);
    rig.configureExplore({ isWorldMap, fov: 64, targetPos: target });
    rig.orbitDrag('explore', 51, 0);
    rig.zoom('explore', -1);
    rig.updateExplore(.3, target, 0);
    const projection = cam.projectionMatrix.clone(), pos = cam.position.clone();
    const rotation = cam.quaternion.clone();
    rig.configureBattle(new THREE.Vector3(), { fov: 35 });
    expect(cam.projectionMatrix.equals(projection)).toBe(false);
    rig.resumeExplore(target);
    expect(cam.projectionMatrix.equals(projection)).toBe(true);
    expect(cam.position.distanceTo(pos)).toBeLessThan(1e-6);
    expect(cam.quaternion.angleTo(rotation)).toBeLessThan(1e-6);
    rig.dispose();
  });

  it('locks BigMap camera against orbitDrag, zoom, and viewportMode changes', () => {
    const cam = new THREE.PerspectiveCamera(65, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureExplore({
      isWorldMap: true,
      fov: 65,
      offset: { x: -7, y: 9.561, z: 8 },
      targetPos: new THREE.Vector3(-230, 5.5, 358),
    });

    const initialQuat = cam.quaternion.clone();
    const initialDist = rig.distance;
    const initialFov = cam.fov;

    expect(rig.isWorldMapLocked()).toBe(true);
    expect(rig.canRotateExplore()).toBe(false);

    // Attempt forbidden BigMap rotation, zoom, and mode switch
    rig.orbitDrag('explore', 240, -120);
    rig.zoom('explore', -500);
    rig.setViewportMode('follow', new THREE.Vector3(-230, 5.5, 358));
    rig.updateExplore(0.016, new THREE.Vector3(-226, 5.5, 354));

    expect(rig.isWorldMapLocked()).toBe(true);
    expect(rig.distance).toBeCloseTo(initialDist, 4);
    expect(cam.fov).toBe(initialFov);
    expect(cam.quaternion.angleTo(initialQuat)).toBeLessThan(1e-5);
  });

  it('maintains rock-steady orientation when walking over uneven ground in regular scene', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureExplore({
      isWorldMap: false,
      fov: 50,
      offset: { x: -7, y: 10, z: 8 },
      targetPos: new THREE.Vector3(5, 0.1, -3),
    });

    const startQuat = cam.quaternion.clone();

    // Simulate erratic movement across uneven NavMesh Y steps without dragging
    const steps = [
      new THREE.Vector3(6.2, 0.35, -2.5),
      new THREE.Vector3(7.9, 0.12, -1.8),
      new THREE.Vector3(8.5, 0.6, -3.2),
      new THREE.Vector3(8.5, 0.55, -3.2),
    ];
    for (const p of steps) {
      rig.updateExplore(0.016, p);
      expect(cam.quaternion.angleTo(startQuat)).toBeLessThan(1e-5);
    }
  });

  it('allows smooth horizontal orbit & zoom inside regular scenes (topdown and topdown_close)', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureExplore({
      isWorldMap: false,
      fov: 50,
      offset: { x: -7, y: 10, z: 8 },
      targetPos: new THREE.Vector3(5, 0.1, -3),
    });
    expect(rig.canRotateExplore()).toBe(true);

    const startYaw = rig.yaw;
    const startElev = rig.elevation;
    const startDist = rig.distance;
    const startQuat = cam.quaternion.clone();

    rig.orbitDrag('explore', 180, 45);
    rig.zoom('explore', -120);
    for (let i = 0; i < 15; i++) {
      rig.updateExplore(0.016, new THREE.Vector3(5, 0.1, -3));
    }

    expect(Math.abs(rig.yaw - startYaw)).toBeGreaterThan(0.4);
    expect(cam.quaternion.angleTo(startQuat)).toBeGreaterThan(0.2);
    expect(Math.abs(rig.elevation - startElev)).toBeLessThan(0.02);
    expect(rig.distance).toBeLessThan(startDist);
  });

  it('allows horizontal orbit & zoom in follow viewport on non-BigMap scenes', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureExplore({
      isWorldMap: false,
      fov: 50,
      targetPos: new THREE.Vector3(0, 0, 0),
      playerRotY: 0,
    });
    rig.setViewportMode('follow', new THREE.Vector3(0, 0, 0), 0);
    expect(rig.isFollowMode()).toBe(true);

    const beforeQuat = cam.quaternion.clone();
    rig.orbitDrag('explore', 120, 0);
    rig.zoom('explore', 120);
    rig.updateExplore(0.05, new THREE.Vector3(0, 0, 0), 0);

    expect(cam.quaternion.angleTo(beforeQuat)).toBeGreaterThan(0.05);
  });

  it('applies explore and battle orbitDrag immediately on the same frame without lag', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureExplore({
      isWorldMap: false,
      fov: 50,
      offset: { x: -7, y: 10, z: 8 },
      targetPos: new THREE.Vector3(5, 0.1, -3),
    });
    const explorePos0 = cam.position.clone();
    const exploreYaw0 = rig.yaw;

    rig.orbitDrag('explore', 100, 0);
    expect(rig.yaw).toBeCloseTo(exploreYaw0 - 100 * EXPLORE_ORBIT_YAW_SENSITIVITY, 4);
    expect(cam.position.distanceTo(explorePos0)).toBeGreaterThan(1.0);

    rig.configureBattle(new THREE.Vector3(0, 0, 0));
    const battlePos0 = cam.position.clone();
    const battleYaw0 = rig.yaw;
    const battlePitch0 = rig.elevation;

    rig.orbitDrag('battle', 100, 50);
    expect(rig.yaw).toBeCloseTo(battleYaw0 - 100 * BATTLE_ORBIT_YAW_SENSITIVITY, 4);
    expect(rig.elevation).toBeCloseTo(battlePitch0, 6);
    expect(cam.position.distanceTo(battlePos0)).toBeGreaterThan(1.0);
  });

  it('can keep a fixed battle camera while still allowing manual recentering', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());
    const start = new THREE.Vector3(0, 0, 0);

    rig.configureBattle(start);
    rig.setBattleFollowActiveUnit(false);
    rig.setBattleFocusTarget(new THREE.Vector3(20, 0, 0));
    rig.updateBattle(0.5);

    expect(rig.battleViewCenter.distanceTo(start)).toBeLessThan(1e-5);

    rig.recenterBattle(new THREE.Vector3(20, 0, 0));
    rig.updateBattle(0.5);
    expect(rig.battleViewCenter.x).toBeGreaterThan(19);
  });

  it('supports Unity Scene View editor controls (RMB look + WASD/QE/Shift fly, Alt+LMB orbit, MMB pan, wheel zoom)', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.25, 2400);
    const rig = new CameraRig(cam, createStubDomElement());

    rig.configureEditor(new THREE.Vector3(0, 0, 0));
    const startPos = cam.position.clone();
    const startTarget = rig.getEditorTarget();

    // 1. RMB look rotates camera view in-place without moving camera position
    rig.editorLookDrag(120, -40);
    expect(cam.position.distanceTo(startPos)).toBeLessThan(1e-5);
    expect(rig.getEditorTarget().distanceTo(startTarget)).toBeGreaterThan(0.5);

    // 2. RMB + WASD + QE + Shift moves BOTH camera and target smoothly
    const beforeFlyCam = cam.position.clone();
    const beforeFlyTarget = rig.getEditorTarget();
    rig.editorFlyStep(0.1, { forward: 1, right: 0.5, up: 0.5, fast: true });
    const camDelta = cam.position.clone().sub(beforeFlyCam);
    const tgtDelta = rig.getEditorTarget().sub(beforeFlyTarget);
    expect(camDelta.length()).toBeGreaterThan(2.0);
    expect(camDelta.distanceTo(tgtDelta)).toBeLessThan(1e-4);

    // 3. MMB pan moves camera & target equally
    const beforePanCam = cam.position.clone();
    rig.editorPanDrag(80, -40);
    expect(cam.position.distanceTo(beforePanCam)).toBeGreaterThan(0.2);

    // 4. Alt+LMB orbits camera around fixed editor target
    const pivot = rig.getEditorTarget();
    const orbitCam0 = cam.position.clone();
    rig.editorOrbitDrag(150, 40);
    expect(rig.getEditorTarget().distanceTo(pivot)).toBeLessThan(1e-5);
    expect(cam.position.distanceTo(orbitCam0)).toBeGreaterThan(1.0);

    // 5. Wheel zoom moves closer to target without shifting target
    const distBeforeZoom = cam.position.distanceTo(pivot);
    rig.editorZoom(-200);
    expect(cam.position.distanceTo(pivot)).toBeLessThan(distBeforeZoom);
  });
});
