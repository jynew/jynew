import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ModelStyleSchema, PropKindSchema } from '../../core/schema/modSchema';
import { disposeObjectSubtree } from '../core/AssetCache';
import {
  createBedMesh, createCharacterRig, createChestMesh, createPropMesh, createSteleMesh, poseFigure,
} from '../pipeline/WuxiaPrefabs';

function inspect(root: THREE.Object3D) {
  let meshes = 0;
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    meshes++;
    expect(o.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    for (const key of ['position', 'normal', 'color']) {
      const attr = o.geometry.getAttribute(key);
      if (!attr && key === 'color') continue;
      expect(attr.count).toBeGreaterThan(2);
      expect(attr.array.every(Number.isFinite)).toBe(true);
    }
  });
  expect(meshes).toBeGreaterThan(0);
  return meshes;
}

describe('built-in scene kit', () => {
  it('bakes each scenery prop into one mesh plus at most one animated part', () => {
    for (const kind of PropKindSchema.options) {
      const prop = createPropMesh(kind);
      expect(inspect(prop), kind).toBeLessThanOrEqual(2);
      disposeObjectSubtree(prop);
    }
  });

  it('reuses geometry but isolates custom tints, view targets and material lifetimes', () => {
    const a = createPropMesh('gate', undefined, new THREE.Vector3());
    const b = createPropMesh('gate');
    const tint = createPropMesh('gate', '#339988');
    const one = a.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const two = b.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    expect(one.geometry).toBe(two.geometry);
    expect(one.material).not.toBe(two.material);
    expect(one.material.customProgramCacheKey()).toContain(':view');
    expect(two.material.customProgramCacheKey()).not.toContain(':view');
    const tinted = (tint.children[0] as THREE.Mesh).geometry;
    expect(one.geometry).not.toBe(tinted);
    const shared = vi.spyOn(one.geometry, 'dispose');
    const local = vi.spyOn(tinted, 'dispose');
    for (const root of [a, b, tint]) disposeObjectSubtree(root);
    expect(shared).not.toHaveBeenCalled();
    expect(local).toHaveBeenCalledOnce();
    shared.mockRestore();
  });

  it('keeps the original hinge and distinct open and closed chest poses', () => {
    const a = createChestMesh(), b = createChestMesh(true);
    expect(b.lid.position.toArray()).toEqual([0, 0.56, -0.32]);
    expect(b.lid.rotation.x).toBeCloseTo(-Math.PI * 0.45);
    expect(a.lid.rotation.x).toBe(0);
    for (const root of [a.group, b.group, createBedMesh(), createSteleMesh()]) {
      expect(inspect(root)).toBeLessThanOrEqual(2);
      disposeObjectSubtree(root);
    }
  });

  it('animates all built-in styles without moving the interaction root and keeps none empty', () => {
    for (const style of ModelStyleSchema.options) {
      const rig = createCharacterRig(style);
      if (style === 'none') {
        expect(rig.group.userData.isEmptyModel).toBe(true);
        expect(rig.ringMesh.visible).toBe(false);
        let visibleMeshes = 0;
        rig.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && o.visible) visibleMeshes++;
        });
        expect(visibleMeshes).toBe(0);
        const start = rig.group.matrixWorld.clone();
        poseFigure(rig, 0.5, 0.3, 14, true);
        rig.group.updateMatrixWorld(true);
        expect(rig.group.matrixWorld.equals(start)).toBe(true);
        disposeObjectSubtree(rig.group);
        continue;
      }
      expect(inspect(rig.group)).toBe(11);
      for (const joint of [rig.torso, rig.leftArm, rig.rightArm, rig.leftLeg, rig.rightLeg]) {
        const line = joint.userData._jyx2OutlineMesh;
        expect(line.userData.isJyx2Outline).toBe(true);
        expect(line.material.userData.isCharacterOutline).toBe(true);
        expect(line.geometry).toBe((joint as THREE.Mesh).geometry);
        expect(line.parent).toBe(joint);
      }
      const start = rig.group.matrixWorld.clone();
      poseFigure(rig, 0.5, 0.3, 14, true);
      expect(rig.leftLeg.rotation.x).toBeCloseTo(-rig.rightLeg.rotation.x);
      expect(Math.abs(rig.leftLeg.rotation.x)).toBeGreaterThan(0.1);
      poseFigure(rig, 0.6, 0.1, 0, true, 1);
      expect(rig.rightArm.rotation.y).toBeLessThan(-1);
      rig.group.updateMatrixWorld(true);
      expect(rig.group.matrixWorld.equals(start)).toBe(true);
      disposeObjectSubtree(rig.group);
    }
  });
});
