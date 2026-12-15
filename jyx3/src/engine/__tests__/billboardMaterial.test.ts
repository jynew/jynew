import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';

describe('NativeMaterialSystem BigMap billboard tree conversion', () => {
  it('configures jyx2Shader billboard materials as cylindrical GPU billboards without casting shadows', () => {
    const geom = new THREE.PlaneGeometry(2, 2);
    const rawMat = new THREE.MeshStandardMaterial({
      name: 'BigMapTree_1',
      alphaTest: 0.3,
    });
    rawMat.userData = { jyx2Shader: 'billboard' };

    const group = new THREE.Group();
    const mesh = new THREE.Mesh(geom, rawMat);
    mesh.name = 'Tree_0_BigMap_Tree 1';
    group.add(mesh);

    applyNativeWuxiaMaterials(group, {
      defaultShader: 'static',
      isWorldMap: true,
      enableOutlines: true,
    });

    const converted = mesh.material as unknown as THREE.MeshLambertMaterial;
    expect(converted.userData?.jyx2Converted).toBe('billboard');
    expect(converted.side).toBe(THREE.DoubleSide);
    expect(converted.transparent).toBe(false);
    expect(converted.alphaTest).toBeGreaterThanOrEqual(0.42);
    expect(converted.customProgramCacheKey()).toContain(':billboard:');
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  });
});
