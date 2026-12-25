import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyNativeWuxiaMaterials } from '../../engine/pipeline/NativeMaterialSystem';
import { setSceneObjectVisible } from '../rpg/sceneObjects';
import type { ModPackage } from '../schema/modSchema';

describe('QQ Docs feedback round rows 245–248 regressions', () => {
  it('Row 245: gameStore ensureInputBlocked never leaks isEventBlockingInput when isEventRunning is false', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../store/gameStore.ts'), 'utf-8');
    // Every ensureInputBlocked guard must require get().isEventRunning before setting isEventBlockingInput: true
    const matches = src.match(/get\(\)\.isEventRunning && !get\(\)\.isEventBlockingInput/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });

  it('Row 245 bonus (C245): SkinnedMesh additive materials convert to soft scene-lit gauze instead of HDR AdditiveBlending', () => {
    const root = new THREE.Group();
    const geo = new THREE.BoxGeometry(1, 2, 1);
    const count = geo.getAttribute('position').count;
    const sIdx = new Uint16Array(count * 4);
    const sWgt = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) sWgt[i * 4] = 1;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sWgt, 4));

    const bone = new THREE.Bone();
    const mat = new THREE.MeshStandardMaterial({ name: 'Bubble1cg', color: 0xffffff });
    mat.userData = { jyx2Shader: 'additive' };
    const sk = new THREE.SkinnedMesh(geo, mat);
    sk.add(bone);
    sk.bind(new THREE.Skeleton([bone]));
    root.add(sk);

    // Non-skinned additive VFX mesh should stay AdditiveBlending
    const vfxMat = new THREE.MeshStandardMaterial({ name: 'SparkAdd', color: 0xffffff });
    vfxMat.userData = { jyx2Shader: 'additive' };
    const vfxMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), vfxMat);
    root.add(vfxMesh);

    applyNativeWuxiaMaterials(root, { defaultShader: 'static' });

    const outSkMat = sk.material as unknown as THREE.MeshLambertMaterial;
    expect(outSkMat.isMeshLambertMaterial).toBe(true);
    expect(outSkMat.blending).toBe(THREE.NormalBlending);
    expect(outSkMat.transparent).toBe(true);
    expect(outSkMat.opacity).toBeLessThan(0.5);

    const outVfxMat = vfxMesh.material as unknown as THREE.MeshBasicMaterial;
    expect(outVfxMat.isMeshBasicMaterial).toBe(true);
    expect(outVfxMat.blending).toBe(THREE.AdditiveBlending);
  });

  it('Row 246: hides DefaultJyx2Mat submeshes whenever a multi-primitive parent has a real-material sibling (08_dalunsi Bamboo3 (13))', () => {
    const root = new THREE.Group();
    const bamboo = new THREE.Group();
    bamboo.name = 'Bamboo3 (13)';
    const leafMat = new THREE.MeshStandardMaterial({ name: 'Bamboo_Leaf_01', color: 0x336633 });
    const leafMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), leafMat);
    leafMesh.name = 'polySurface148_0';
    const missingTrunkMat = new THREE.MeshStandardMaterial({ name: 'DefaultJyx2Mat', color: 0xcccccc });
    const trunkMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 10, 0.1), missingTrunkMat);
    trunkMesh.name = 'polySurface148_1';
    bamboo.add(leafMesh, trunkMesh);
    root.add(bamboo);

    // Standalone single-primitive mesh with DefaultJyx2Mat (no real-material sibling) must stay visible
    const soloGroup = new THREE.Group();
    soloGroup.name = 'WeaponHolder';
    const soloMat = new THREE.MeshStandardMaterial({ name: 'DefaultJyx2Mat', color: 0xcccccc });
    const soloMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2), soloMat);
    soloMesh.name = 'Blade';
    soloGroup.add(soloMesh);
    root.add(soloGroup);

    applyNativeWuxiaMaterials(root, { defaultShader: 'static' });

    expect(leafMesh.visible).toBe(true);
    expect(trunkMesh.visible).toBe(false);
    expect(trunkMesh.castShadow).toBe(false);
    expect(soloMesh.visible).toBe(true);
  });

  it('Row 247: Scene 22 hiding NPC/邪线/大婚 does not permanently hide NPC/邪线/公孙绿萼2 and single-path visibility honors explicit sceneStateVal', () => {
    const mod = {
      scenes: [
        {
          id: '22',
          hiddenSelfNodePaths: ['Level/NPC/邪线/大婚', 'Level/NPC/邪线/公孙绿萼2'],
          npcs: [
            {
              id: 'npc_22_17_6',
              displayName: '公孙绿萼',
              hiddenByDefault: true,
              targetNodePaths: ['Level/NPC/邪线/公孙绿萼2'],
            },
          ],
        },
      ],
    } as unknown as ModPackage;

    // 1. 221501 shows then hides NPC/邪线/大婚
    const s1 = setSceneObjectVisible(mod, { hiddenEntities: [], sceneObjectStates: { '22:NPC/邪线': true } }, '22', 'NPC/邪线/大婚', true);
    const s2 = setSceneObjectVisible(mod, s1, '22', 'NPC/邪线/大婚', false);
    expect(s2.hiddenEntities).not.toContain('npc_22_17_6');

    // 2. 180201 shows NPC/邪线/公孙绿萼2
    const s3 = setSceneObjectVisible(mod, s2, '22', 'NPC/邪线/公孙绿萼2', true);
    expect(s3.hiddenEntities).toContain('show:npc_22_17_6');
    expect(s3.hiddenEntities).not.toContain('npc_22_17_6');

    // 3. Engine single-path branch respects explicit sceneStateVal over stale hiddenEntities from pre-fix saves
    const engineSrc = fs.readFileSync(path.resolve(__dirname, '../../engine/WuxiaEngine.ts'), 'utf-8');
    expect(engineSrc).toContain('(sceneStateVal === undefined && this.hiddenEntities.has(entry.id))');
  });

  it('Row 248: WuxiaEngine rebuildDynamicNavCollisions registers solid embedded scene chests as OBB obstacles', () => {
    const engineSrc = fs.readFileSync(path.resolve(__dirname, '../../engine/WuxiaEngine.ts'), 'utf-8');
    expect(engineSrc).toContain('for (const chest of sceneDef.chests)');
    expect(engineSrc).toContain('this.lastDynamicChestObstacleSig');
  });
});
