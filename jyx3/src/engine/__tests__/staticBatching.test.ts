import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  collectProtectedNodes,
  optimizeStaticSceneBatches,
} from '../pipeline/NativeSceneComposer';

describe('Static Scene Batching & Protected Node Isolation', () => {
  it('merges/instances static siblings while leaving protected chest/door nodes untouched', () => {
    const root = new THREE.Group();
    const staticGroup = new THREE.Group();
    staticGroup.name = 'StaticWalls';
    root.add(staticGroup);

    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    sharedMat.userData.jyx2Converted = 'static';
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    // 5 identical static wall pillars -> should become InstancedMesh
    const pillarMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(boxGeo, sharedMat);
      m.name = `WallPillar_${i}`;
      m.position.set(i * 2, 0, 0);
      staticGroup.add(m);
      pillarMeshes.push(m);
    }

    // Protected chest node & its child lid mesh -> MUST NOT be hidden or batched
    const chestNode = new THREE.Group();
    chestNode.name = 'Sark_1';
    const lidMesh = new THREE.Mesh(boxGeo, sharedMat);
    lidMesh.name = '对象001';
    chestNode.add(lidMesh);
    staticGroup.add(chestNode);

    const nodesByPath = new Map<string, THREE.Object3D[]>([
      ['StaticWalls/Sark_1', [chestNode]],
      ['StaticWalls/Sark_1/对象001', [lidMesh]],
    ]);

    const protectedSet = collectProtectedNodes(root, nodesByPath, ['Level/StaticWalls/Sark_1']);
    expect(protectedSet.has(chestNode)).toBe(true);
    expect(protectedSet.has(lidMesh)).toBe(true);
    expect(protectedSet.has(pillarMeshes[0])).toBe(false);

    const batchParent = new THREE.Group();
    const res = optimizeStaticSceneBatches(root, protectedSet, batchParent, 36);

    expect(res.instancedCount).toBe(5);
    expect(batchParent.children.length).toBeGreaterThan(0);
    // All static pillars are hidden & batched; chest lid remains untouched and visible
    for (const pm of pillarMeshes) {
      expect(pm.visible).toBe(false);
    }
    expect(lidMesh.visible).toBe(true);
  });

  it('merges distinct static geometries within spatial chunk when sharing material & attributes', () => {
    const root = new THREE.Group();
    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa });
    sharedMat.userData.jyx2Converted = 'static';

    const geoA = new THREE.BoxGeometry(1, 2, 1);
    const geoB = new THREE.CylinderGeometry(0.5, 0.5, 2, 8);
    const geoC = new THREE.BoxGeometry(2, 1, 1);

    const mA = new THREE.Mesh(geoA, sharedMat);
    const mB = new THREE.Mesh(geoB, sharedMat);
    const mC = new THREE.Mesh(geoC, sharedMat);
    mA.position.set(1, 0, 1);
    mB.position.set(4, 0, 2);
    mC.position.set(8, 0, 3);
    root.add(mA, mB, mC);

    const batchParent = new THREE.Group();
    const res = optimizeStaticSceneBatches(root, new Set(), batchParent, 36);

    expect(res.mergedCount).toBe(3);
    expect(batchParent.children.length).toBe(1);
    expect(mA.visible).toBe(false);
    expect(mB.visible).toBe(false);
    expect(mC.visible).toBe(false);
  });
});
