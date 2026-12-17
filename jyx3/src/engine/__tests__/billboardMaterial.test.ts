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

  it('converts jyx2Shader lightbeam materials into 1:1 Lightbeam_Detail shader with animated uTime', () => {
    const geom = new THREE.BoxGeometry(1, 1, 1);
    const rawMat = new THREE.MeshStandardMaterial({
      name: 'LB_WuMingGu',
      color: new THREE.Color(0.958, 0.89, 0.487),
      opacity: 0.7569,
      transparent: true,
    });
    rawMat.userData = {
      jyx2Shader: 'lightbeam',
      lbWidth: 7.46,
      lbTweak: 7.85,
      lbDetailContrast: 1,
    };

    const group = new THREE.Group();
    const mesh = new THREE.Mesh(geom, rawMat);
    mesh.name = 'ExitLight';
    group.add(mesh);

    let capturedTime: { value: number } | undefined;
    applyNativeWuxiaMaterials(group, {
      defaultShader: 'static',
      onShaderCreated: (_mat, refs) => {
        if (refs.uTime) capturedTime = refs.uTime;
      },
    });

    const converted = mesh.material as unknown as THREE.ShaderMaterial;
    expect(converted.isShaderMaterial).toBe(true);
    expect(converted.userData?.jyx2Converted).toBe('lightbeam');
    expect(converted.side).toBe(THREE.FrontSide);
    expect(converted.transparent).toBe(true);
    expect(converted.depthWrite).toBe(false);
    expect(converted.uniforms.uWidth.value).toBeCloseTo(7.46, 2);
    expect(converted.uniforms.uTweak.value).toBeCloseTo(7.85, 2);
    expect(converted.uniforms.uDetailContrast.value).toBe(1);
    expect(capturedTime).toBeDefined();
    expect(mesh.renderOrder).toBe(6);
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  });
});
