import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  collectProtectedNodes,
  indexGlbNodePaths,
  markShadowOnlySubtrees,
  matchesGlbPath,
  optimizeStaticSceneBatches,
} from '../pipeline/NativeSceneComposer';
import { resolveIndexedGlbNode } from '../core/glbNodeIndex';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';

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

  it('excludes hidden subtrees and Level/NPC + Level/Dynamic containers from static batching', () => {
    const level = new THREE.Group();
    level.name = 'Level';

    const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    sharedMat.userData.jyx2Converted = 'static';
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    const npcGroup = new THREE.Group();
    npcGroup.name = 'NPC';
    level.add(npcGroup);

    const hiddenParent = new THREE.Group();
    hiddenParent.name = 'yangxiao';
    hiddenParent.visible = false;
    hiddenParent.userData = { hiddenByDefault: true, _jyx2HiddenRoot: true };
    npcGroup.add(hiddenParent);

    const swordMesh = new THREE.Mesh(boxGeo, sharedMat);
    swordMesh.name = 'SwordMesh';
    hiddenParent.add(swordMesh);

    const dynamicGroup = new THREE.Group();
    dynamicGroup.name = 'Dynamic';
    level.add(dynamicGroup);
    const letterMesh = new THREE.Mesh(boxGeo, sharedMat);
    letterMesh.name = '请帖';
    dynamicGroup.add(letterMesh);

    const protectedSet = collectProtectedNodes(level, new Map(), []);
    expect(protectedSet.has(swordMesh)).toBe(true);
    expect(protectedSet.has(letterMesh)).toBe(true);

    const batchParent = new THREE.Group();
    const res = optimizeStaticSceneBatches(level, protectedSet, batchParent, 36);
    expect(res.batchedDrawGroups).toBe(0);
    expect(res.instancedCount).toBe(0);
    expect(res.mergedCount).toBe(0);
  });

  it('marks ShadowCastingMode.ShadowsOnly subtrees with colorWrite=false, depthWrite=false, castShadow=true, no outline, and excludes from batching', () => {
    const level = new THREE.Group();
    level.name = 'Level';
    const bake = new THREE.Group();
    bake.name = 'Bake';
    const bakeShadow = new THREE.Group();
    bakeShadow.name = 'BakeShadow';
    level.add(bake);
    bake.add(bakeShadow);

    const sphereMat = new THREE.MeshStandardMaterial({
      name: 'Default-Material',
      color: 0xffffff,
    });
    sphereMat.userData.outlineWidth = 0.05;
    const geo = new THREE.BoxGeometry(1, 1, 1);

    const meshes: THREE.Mesh[] = [];
    const nodesByPath = new Map<string, THREE.Object3D[]>();
    for (let i = 1; i <= 4; i++) {
      const m = new THREE.Mesh(geo, sphereMat);
      m.name = `Sphere (${i})`;
      bakeShadow.add(m);
      nodesByPath.set(`Level/Bake/BakeShadow/Sphere (${i})`, [m]);
      meshes.push(m);
    }

    const marked = markShadowOnlySubtrees(level, nodesByPath, [
      'Level/Bake/BakeShadow/Sphere (1)',
      'Level/Bake/BakeShadow/Sphere (2)',
      'Level/Bake/BakeShadow/Sphere (3)',
      'Level/Bake/BakeShadow/Sphere (4)',
    ]);
    expect(marked).toBe(4);

    applyNativeWuxiaMaterials(level, { defaultShader: 'static', enableOutlines: true });
    for (const m of meshes) {
      const mat = m.material as THREE.MeshBasicMaterial;
      expect(mat.colorWrite).toBe(false);
      expect(mat.depthWrite).toBe(false);
      expect(m.castShadow).toBe(true);
      expect(m.receiveShadow).toBe(false);
      expect(m.userData._jyx2OutlineMesh).toBeUndefined();
    }

    const protectedSet = collectProtectedNodes(level, nodesByPath, []);
    for (const m of meshes) expect(protectedSet.has(m)).toBe(true);

    const batchParent = new THREE.Group();
    const res = optimizeStaticSceneBatches(level, protectedSet, batchParent, 36);
    expect(res.instancedCount).toBe(0);
    expect(res.mergedCount).toBe(0);
  });

  it('indexes duplicate sibling GLB nodes with unique #2/#3 suffixes while keeping legacy matchesGlbPath compatible', () => {
    const glbRoot = new THREE.Group();
    const doorFolder = new THREE.Group();
    doorFolder.name = 'Door';
    glbRoot.add(doorFolder);

    const geo = new THREE.BoxGeometry(1, 2, 0.2);
    const d1 = new THREE.Mesh(geo);
    d1.name = 'Door_01';
    const d2 = new THREE.Mesh(geo);
    d2.name = 'Door_01';
    const d3 = new THREE.Mesh(geo);
    d3.name = 'Door_01';
    doorFolder.add(d1, d2, d3);

    const { nodeByPath, nodesByPath } = indexGlbNodePaths(glbRoot);
    expect(nodeByPath.get('Door/Door_01')).toBe(d1);
    expect(nodeByPath.get('Door/Door_01#2')).toBe(d2);
    expect(nodeByPath.get('Door/Door_01#3')).toBe(d3);
    expect(nodesByPath.get('Door/Door_01')).toEqual([d1, d2, d3]);
    expect(matchesGlbPath('Door/Door_01#2', 'Door/Door_01')).toBe(true);
    expect(matchesGlbPath('Door/Door_01#2', 'Door/Door_01#2')).toBe(true);
    expect(matchesGlbPath('Door/Door_01#3', 'Door/Door_01#2')).toBe(false);
  });

  it('matches every affected JYX2 scene path with quoted unicode escapes', () => {
    const affectedPaths = [
      ['Level/NPC/少林弟子3', 'Level/NPC/"\\u5C11\\u6797\\u5F1F\\u5B503"'],
      ['Level/NPC/青城弟子0', 'Level/NPC/"\\u9752\\u57CE\\u5F1F\\u5B500"'],
      ['Level/Bake/Static/Door_中', 'Level/Bake/Static/"Door_\\u4E2D"'],
      ['Level/NPC/天山弟子1', 'Level/NPC/"\\u5929\\u5C71\\u5F1F\\u5B501"'],
      ['Level/NPC/丐帮弟子0', 'Level/NPC/"\\u4E10\\u5E2E\\u5F1F\\u5B500"'],
      ['Level/Dynamic/Door_右', 'Level/Dynamic/"Door_\\u53F3"'],
      ['Level/NPC/衡山弟子20', 'Level/NPC/"\\u8861\\u5C71\\u5F1F\\u5B5020"'],
      ['Level/NPC/神龙弟子7', 'Level/NPC/"\\u795E\\u9F99\\u5F1F\\u5B507"'],
    ] as const;
    for (const [actual, exported] of affectedPaths) {
      expect(matchesGlbPath(actual, exported)).toBe(true);
    }
  });

  it('resolves raw GLTF node paths against Three.js GLTFLoader sanitized names', () => {
    const glbRoot = new THREE.Group();
    const level = new THREE.Group();
    level.name = 'Level';
    const bake = new THREE.Group();
    bake.name = 'Bake';
    const stat = new THREE.Group();
    stat.name = 'Static';
    const others = new THREE.Group();
    others.name = 'Others';
    const sarkSanitized = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    sarkSanitized.name = 'Sark_4_(1)';
    const sarkSanitizedDup = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    sarkSanitizedDup.name = 'Sark_4_(1)_2';

    others.add(sarkSanitized, sarkSanitizedDup);
    stat.add(others);
    bake.add(stat);
    level.add(bake);
    glbRoot.add(level);

    const indexed = indexGlbNodePaths(glbRoot);
    expect(resolveIndexedGlbNode(indexed, 'Level/Bake/Static/Others/Sark_4 (1)')).toBe(
      sarkSanitized
    );
    expect(resolveIndexedGlbNode(indexed, 'Level/Bake/Static/Others/Sark_4 (1)_2')).toBe(
      sarkSanitizedDup
    );
  });

  it('does not world-merge wind-swaying grass meshes in Pass 2 while still instancing identical ones in Pass 1', () => {
    const root = new THREE.Group();
    const windMat = new THREE.MeshBasicMaterial({ color: 0x44aa44 });
    windMat.userData = { jyx2Converted: 'grass', jyx2WindSway: true };

    // 2 distinct geometries -> eligible for Pass 2 only; must NOT be merged because jyx2WindSway is true
    const gA = new THREE.PlaneGeometry(1, 1);
    const gB = new THREE.PlaneGeometry(1.5, 1.2);
    const mA = new THREE.Mesh(gA, windMat);
    const mB = new THREE.Mesh(gB, windMat);
    mA.position.set(1, 10, 1);
    mB.position.set(3, 10, 2);
    root.add(mA, mB);

    // 4 identical geometries -> eligible for Pass 1 InstancedMesh (preserves per-instance pivot)
    const sharedGrassGeo = new THREE.PlaneGeometry(1, 1);
    const instMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(sharedGrassGeo, windMat);
      m.position.set(i * 2, 10, 5);
      root.add(m);
      instMeshes.push(m);
    }

    const batchParent = new THREE.Group();
    const res = optimizeStaticSceneBatches(root, new Set(), batchParent, 36);
    expect(res.mergedCount).toBe(0);
    expect(res.instancedCount).toBe(4);
    expect(mA.visible).toBe(true);
    expect(mB.visible).toBe(true);
    for (const im of instMeshes) expect(im.visible).toBe(false);
  });
});
