import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseUnityLinearAmbientHex } from '../pipeline/EnvironmentRig';
import { applyNativeWuxiaMaterials } from '../pipeline/NativeMaterialSystem';

describe('GhostShadow shader and lighting parity', () => {
  it('converts SiSheEr_ghost (even exported as standard without map) into 2-pass Fresnel GhostShadow + depth pre-pass for static and SkinnedMesh', () => {
    const root = new THREE.Group();

    const staticGeo = new THREE.BoxGeometry(1, 1, 1);
    const ghostStandardMat = new THREE.MeshStandardMaterial({
      name: 'SiSheEr_ghost',
      color: new THREE.Color(1, 1, 1),
    });
    ghostStandardMat.userData = { jyx2Shader: 'standard' };
    const staticMesh = new THREE.Mesh(staticGeo, ghostStandardMat);
    staticMesh.name = 'StaticGhost';
    root.add(staticMesh);

    const skinnedGeo = new THREE.BoxGeometry(1, 2, 1);
    const posCount = skinnedGeo.getAttribute('position').count;
    const skinIndices = new Uint16Array(posCount * 4);
    const skinWeights = new Float32Array(posCount * 4);
    for (let i = 0; i < posCount; i++) skinWeights[i * 4] = 1;
    skinnedGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    skinnedGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    const bone = new THREE.Bone();
    const skeleton = new THREE.Skeleton([bone]);
    const explicitGhostMat = new THREE.MeshStandardMaterial({
      name: 'DragonBody',
      color: new THREE.Color(1, 1, 1),
    });
    explicitGhostMat.userData = {
      jyx2Shader: 'ghost',
      rimColor: '#e0b053',
      rimIntensity: 1.0,
    };
    const skinnedMesh = new THREE.SkinnedMesh(skinnedGeo, explicitGhostMat);
    skinnedMesh.name = 'SkinnedGhost';
    skinnedMesh.add(bone);
    skinnedMesh.bind(skeleton);
    root.add(skinnedMesh);

    applyNativeWuxiaMaterials(root, { defaultShader: 'static', enableOutlines: true });

    for (const m of [staticMesh, skinnedMesh]) {
      const mat = m.material as unknown as THREE.ShaderMaterial;
      expect(mat.isShaderMaterial).toBe(true);
      expect(mat.userData?.jyx2Converted).toBe('ghost');
      expect(mat.transparent).toBe(true);
      expect(mat.depthWrite).toBe(false);
      expect(mat.blending).toBe(THREE.CustomBlending);
      expect(mat.blendSrc).toBe(THREE.SrcAlphaFactor);
      expect(mat.blendDst).toBe(THREE.OneFactor);
      expect(m.castShadow).toBe(false);
      expect(m.receiveShadow).toBe(false);
      expect(m.renderOrder).toBe(11);
      expect(m.userData._jyx2OutlineMesh).toBeUndefined();

      const depthMesh = m.userData._jyx2GhostDepthMesh as THREE.Mesh;
      expect(depthMesh).toBeDefined();
      expect(depthMesh.userData?.isJyx2GhostDepth).toBe(true);
      expect(depthMesh.renderOrder).toBe(10);
      const dMat = depthMesh.material as THREE.MeshBasicMaterial;
      expect(dMat.colorWrite).toBe(false);
      expect(dMat.depthWrite).toBe(true);
      expect(dMat.transparent).toBe(true);
    }

    const skinnedDepth = skinnedMesh.userData._jyx2GhostDepthMesh as THREE.SkinnedMesh;
    expect(skinnedDepth.isSkinnedMesh).toBe(true);
    expect(skinnedDepth.skeleton).toBe(skinnedMesh.skeleton);
    expect(((skinnedMesh.material as unknown as THREE.ShaderMaterial).uniforms.uRimIntensity).value).toBe(1.0);
    expect(((staticMesh.material as unknown as THREE.ShaderMaterial).uniforms.uRimIntensity).value).toBe(0.1);
  });

  it('converts grass materials to unlit MeshBasicMaterial with wind uniforms and keeps emissiveIntensity at 1.0', () => {
    const root = new THREE.Group();

    const grassMat = new THREE.MeshStandardMaterial({
      name: 'Grass_01',
      alphaTest: 0.4,
    });
    grassMat.userData = { jyx2Shader: 'grass' };
    const grassMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), grassMat);
    root.add(grassMesh);

    const rockMat = new THREE.MeshStandardMaterial({
      name: 'UnderRock_2',
      emissive: new THREE.Color(0.053, 0.053, 0.053),
    });
    rockMat.userData = { jyx2Shader: 'static' };
    const rockMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), rockMat);
    root.add(rockMesh);

    let capturedWindRefs: { uTime?: unknown; uWindStrength?: unknown } | undefined;
    applyNativeWuxiaMaterials(root, {
      defaultShader: 'static',
      onShaderCreated: (mat, refs) => {
        if (mat === (grassMesh.material as unknown as THREE.Material)) capturedWindRefs = refs;
      },
    });

    const convertedGrass = grassMesh.material as unknown as THREE.MeshBasicMaterial;
    expect(convertedGrass.isMeshBasicMaterial).toBe(true);
    expect(convertedGrass.userData?.jyx2Converted).toBe('grass');
    expect(capturedWindRefs).toBeUndefined();
    // onBeforeCompile triggers uniform creation on compile; verify cache key and compile hook
    expect(convertedGrass.customProgramCacheKey()).toContain('grass_unlit_wind');
    const mockShader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '',
    };
    convertedGrass.onBeforeCompile(mockShader as never, {} as never);
    expect(capturedWindRefs?.uTime).toBeDefined();
    expect(capturedWindRefs?.uWindStrength).toBeDefined();

    const convertedRock = rockMesh.material as unknown as THREE.MeshLambertMaterial;
    expect(convertedRock.emissiveIntensity).toBe(1.0);
  });

  it('decodes Unity linear ambient hex without double-gamma darkening', () => {
    const c1 = parseUnityLinearAmbientHex('#363A42');
    expect(c1.r).toBeCloseTo(0x36 / 255, 3);
    expect(c1.g).toBeCloseTo(0x3a / 255, 3);
    expect(c1.b).toBeCloseTo(0x42 / 255, 3);

    const c2 = parseUnityLinearAmbientHex('#67738C');
    expect(c2.r).toBeCloseTo(0x67 / 255, 3);
    expect(c2.g).toBeCloseTo(0x73 / 255, 3);
    expect(c2.b).toBeCloseTo(0x8c / 255, 3);
  });
});
