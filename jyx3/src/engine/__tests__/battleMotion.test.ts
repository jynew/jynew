import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { advanceBattlePath, BattleMotion } from '../battle/BattleMotion';
import { bladeTrail, findBladeTip } from '../battle/BladeTrail';

describe('battle animation remains local to the visual model', () => {
  it('crosses corners in 0.15 s per cell even on a low refresh rate', () => {
    for (const fps of [20, 30, 60, 120]) {
      const p = new THREE.Vector3();
      const route = [new THREE.Vector3(), new THREE.Vector3(1, 1, 0), new THREE.Vector3(1, 1, 1)];
      for (let f = 0; f < 0.3 * fps; f++) advanceBattlePath(p, route, 1 / (fps * 0.15));
      expect(p.toArray()).toEqual([1, 1, 1]);
      expect(route).toHaveLength(0);
    }
  });

  it('winds up, strikes on the hit frame and settles at the same cell at either playback rate', () => {
    for (const fast of [false, true]) {
      const root = new THREE.Group();
      const model = new THREE.Group();
      root.add(model);
      root.position.set(3, 0.5, 9);
      const cell = root.position.clone();
      const motion = new BattleMotion(root);
      motion.face(Math.PI / 2);
      const delay = fast ? 0.15 : 0.27;
      motion.attack(delay, 1, false, fast);
      motion.update(delay / 2);
      expect(motion.strike).toBeLessThan(0);
      motion.update(delay / 2);
      expect(motion.strike).toBeCloseTo(1);
      expect(root.position).toEqual(cell);
      const hitPoint = model.getWorldPosition(new THREE.Vector3());
      expect(hitPoint.x).toBeCloseTo(3.24);
      expect(hitPoint.z).toBe(9);
      motion.update(0.32);
      expect(motion.strike).toBe(0);
      expect(model.getWorldPosition(hitPoint)).toEqual(cell);
    }
  });

  it('uses the shortest turn, recoils away from the caster and cancels a pending swing', () => {
    const root = new THREE.Group();
    root.rotation.y = Math.PI - 0.1;
    const motion = new BattleMotion(root);
    motion.face(-Math.PI + 0.1);
    motion.update(0.005);
    expect(Math.abs(motion.visual.rotation.y)).toBeLessThan(0.2);
    motion.attack(0.25, 1.1, true, false);
    motion.update(0.25);
    expect(motion.visual.position.length()).toBeLessThan(0.12);
    motion.stagger(0, 1, false);
    motion.update(0.072);
    expect(motion.strike).toBe(0);
    expect(motion.hit).toBeCloseTo(1);
    const world = motion.visual.getWorldPosition(new THREE.Vector3());
    expect(world.x).toBeCloseTo(0);
    expect(world.z).toBeCloseTo(0.13);
    motion.reset();
    expect(motion.visual.position.length()).toBe(0);
    expect(motion.visual.rotation.y).toBe(0);
  });

  it('samples a rotated, scaled weapon tip and fades out its actual world-space trail', () => {
    const actor = new THREE.Group();
    actor.position.set(4, 0, 1);
    const grip = new THREE.Group();
    grip.userData = { jyx3WeaponMount: true, weaponCode: 1 };
    grip.scale.setScalar(0.5);
    actor.add(grip);
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(), new THREE.Vector3(0.1, 0, 0), new THREE.Vector3(0, 0, -2),
    ]);
    const blade = new THREE.Mesh(g);
    blade.rotation.y = Math.PI / 2;
    grip.add(blade);
    expect(findBladeTip(grip).x).toBeCloseTo(-2);
    const { mesh, update } = bladeTrail(actor, 1, 0.32, false, new THREE.Color(0x88ffee));
    update(0.3);
    expect(mesh.visible).toBe(false);
    grip.rotation.y = Math.PI / 2;
    update(0.37);
    expect(mesh.visible).toBe(true);
    const pos = mesh.geometry.getAttribute('position');
    expect(pos.getX(2)).toBeCloseTo(4);
    expect(pos.getZ(2)).toBeCloseTo(2);
    expect(pos.getX(5)).toBeCloseTo(3);
    expect(mesh.geometry.drawRange.count).toBe(12);
    update(1);
    expect(mesh.visible).toBe(false);
  });
});
