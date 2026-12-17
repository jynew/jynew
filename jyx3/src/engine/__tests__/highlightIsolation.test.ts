import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';
import { matchesGlbPath } from '../pipeline/NativeSceneComposer';

describe('Interactive outline highlight isolation', () => {
  it('assigns independent per-mesh outline materials even when sibling meshes share one source material', () => {
    const root = new THREE.Group();
    const sharedSrcMat = new THREE.MeshStandardMaterial({
      name: 'Sark_1',
      color: new THREE.Color('#8b5a2b'),
    });
    sharedSrcMat.userData = {
      jyx2Shader: 'mktoon',
      outlineWidth: 0.03,
      outlineColor: '#000000',
    };

    const geom = new THREE.BoxGeometry(1, 1, 1);
    const parentA = new THREE.Group();
    parentA.position.set(8.7, 0, -0.5);
    const meshA = new THREE.Mesh(geom, sharedSrcMat);
    meshA.name = 'Sark_1';
    parentA.add(meshA);

    const parentB = new THREE.Group();
    parentB.position.set(8.7, 0, 0.6);
    const meshB = new THREE.Mesh(geom, sharedSrcMat);
    meshB.name = 'Sark_1';
    parentB.add(meshB);

    root.add(parentA, parentB);

    applyNativeWuxiaMaterials(root, { defaultShader: 'static', enableOutlines: true });

    const matA = meshA.material as THREE.Material;
    const matB = meshB.material as THREE.Material;
    expect(matA).toBe(matB);

    const outA = meshA.userData._jyx2OutlineMesh as THREE.Mesh;
    const outB = meshB.userData._jyx2OutlineMesh as THREE.Mesh;
    expect(outA).toBeDefined();
    expect(outB).toBeDefined();
    expect(outA).not.toBe(outB);

    const outMatA = outA.material as THREE.MeshBasicMaterial;
    const outMatB = outB.material as THREE.MeshBasicMaterial;
    expect(outMatA).not.toBe(outMatB);

    const surfaceColorBefore = (matA as THREE.MeshLambertMaterial).color.clone();
    const outColorBBefore = outMatB.color.clone();

    outMatA.color.setHex(0xff2418);

    expect(outMatB.color.getHex()).toBe(outColorBBefore.getHex());
    expect((matA as THREE.MeshLambertMaterial).color.getHex()).toBe(surfaceColorBefore.getHex());
  });

  it('matches GLTFLoader sanitized and deduplicated node paths without false sibling matches', () => {
    expect(
      matchesGlbPath('Level/Bake/Static/Others/Sark_1_(1)', 'Level/Bake/Static/Others/Sark_1 (1)')
    ).toBe(true);
    expect(
      matchesGlbPath('Level/Bake/Static/Others/Sark_1_2', 'Level/Bake/Static/Others/Sark_1')
    ).toBe(true);
    expect(
      matchesGlbPath('Level/Bake/Static/Others/Sark_1_(1)', 'Level/Bake/Static/Others/Sark_1')
    ).toBe(false);
    expect(
      matchesGlbPath('Level/Bake/Static/Others/Box_3_2', 'Level/Bake/Static/Others/Box_3')
    ).toBe(true);
    expect(
      matchesGlbPath('Level/Bake/Static/Others/Box_2', 'Level/Bake/Static/Others/Box_3')
    ).toBe(false);
    expect(
      [
        'Level/Bake/Static/Others/Sark_1',
        'Level/Bake/Static/Others/Sark_1_2',
        'Level/Bake/Static/Others/Sark_1_(1)',
        'Level/Bake/Static/Others/Sark_1_(2)',
      ].filter((p) => matchesGlbPath(p, 'Level/Bake/Static/Others/Sark_1'))
    ).toEqual([
      'Level/Bake/Static/Others/Sark_1',
      'Level/Bake/Static/Others/Sark_1_2',
    ]);
  });
});
