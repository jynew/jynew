import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObjectSubtree } from '../core/AssetCache';
import {
  applyNativeWuxiaMaterials,
  resolveAndPrepareModelMaterials,
} from '../pipeline/NativeMaterialSystem';
import { paintedLeaves } from '../pipeline/PaintedSurfaces';
import { WuxiaEngine } from '../WuxiaEngine';

function makeMockShader(vertex = '#include <common>\n#include <project_vertex>\n#include <logdepthbuf_vertex>\nvoid main() {}') {
  return {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: vertex,
    fragmentShader:
      '#include <common>\n#include <clipping_planes_fragment>\n#include <map_fragment>\n#include <alphatest_fragment>\n#include <lights_lambert_fragment>\n#include <color_fragment>\nvoid main() {}',
  };
}

function makeFakeTex(): THREE.Texture {
  const tex = new THREE.DataTexture(new Uint8Array([0, 255, 0, 255]), 1, 1);
  tex.needsUpdate = true;
  return tex;
}

describe('GitHub Issues #1580, #1581, #1582 — prop wind, foliage tint, alpha-blend shadows', () => {
  it('#1580: keeps onShaderCreated lazy, shares _jyx3WindUniforms, and registers prop wind refs after entitySyncSeq bumps', () => {
    const tex = makeFakeTex();
    const mat = new THREE.MeshStandardMaterial({
      name: 'Pine_Leaf',
      map: tex,
      alphaTest: 0.42,
      userData: {
        jyx3CustomMaterialApplied: true,
        jyx3ShaderOverride: 'foliage',
        jyx3Wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.25, frequency: 1.2 },
      },
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), mat);
    mesh.castShadow = true;
    const root = new THREE.Group();
    root.add(mesh);

    let captured: { uTime?: { value: number }; uWindStrength?: { value: number } } | undefined;
    applyNativeWuxiaMaterials(root, {
      onShaderCreated: (_m, refs) => {
        captured = refs;
      },
    });

    // Lazy invariant preserved: onShaderCreated must NOT run before onBeforeCompile
    expect(captured).toBeUndefined();

    const converted = mesh.material as unknown as THREE.MeshLambertMaterial;
    expect(converted.userData.jyx2WindSway).toBe(true);
    expect(converted.userData._jyx3WindUniforms).toBeDefined();

    // Trigger onBeforeCompile later and verify uniforms share exact object refs
    const shader = makeMockShader();
    converted.onBeforeCompile(shader as never, {} as THREE.WebGLRenderer);
    expect(captured?.uTime).toBe(converted.userData._jyx3WindUniforms.uTime);
    expect(captured?.uWindStrength).toBe(converted.userData._jyx3WindUniforms.uWindStrength);
    expect(shader.uniforms.uTime).toBe(converted.userData._jyx3WindUniforms.uTime);

    // Verify WuxiaEngine.registerEntityWindRef ignores unrelated entitySyncSeq bumps and deduplicates
    const fakeEngine = {
      disposed: false,
      loadSeq: 7,
      entitySyncSeq: 99,
      entityObjects: new Map<string, { obj: THREE.Object3D; sig: string }>(),
      propWindByKey: new Map<string, Array<{ uTime: { value: number }; uWindStrength: { value: number } }>>(),
    };
    const holder = new THREE.Group();
    fakeEngine.entityObjects.set('prop:pine1', { obj: holder, sig: 's' });
    const reg = (
      WuxiaEngine.prototype as unknown as {
        registerEntityWindRef: (
          k: string,
          h: THREE.Object3D,
          seq: number,
          ref: { uTime: { value: number }; uWindStrength: { value: number } }
        ) => void;
      }
    ).registerEntityWindRef;
    const entry = {
      uTime: converted.userData._jyx3WindUniforms.uTime as { value: number },
      uWindStrength: converted.userData._jyx3WindUniforms.uWindStrength as { value: number },
    };
    reg.call(fakeEngine, 'prop:pine1', holder, 7, entry);
    reg.call(fakeEngine, 'prop:pine1', holder, 7, entry); // dedupe
    expect(fakeEngine.propWindByKey.get('prop:pine1')).toHaveLength(1);
    expect(fakeEngine.propWindByKey.get('prop:pine1')?.[0]).toBe(entry);
  });

  it('#1581: custom foliage/normalLift materials skip paintedLeaves/architecture overwrite and paintedLeaves preserves diffuse tint', async () => {
    // 1. Custom foliage material prepared via resolveAndPrepareModelMaterials skips paintedLeaves
    const tex = makeFakeTex();
    const raw = new THREE.MeshStandardMaterial({ name: 'PineLeaf_Mat', map: tex });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), raw);
    const root = new THREE.Group();
    root.add(mesh);

    const applied = await resolveAndPrepareModelMaterials(root, 'assets/models/pine.glb', {
      profile: {
        materialOverrides: {
          PineLeaf_Mat: {
            shader: 'foliage',
            normalLift: 0.65,
            color: '#225522',
            alphaTest: 0.42,
            wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.2, frequency: 1.0 },
          },
        },
      },
      materials: {},
    });
    expect(applied).toBe(true);
    applyNativeWuxiaMaterials(root);

    const leafMat = mesh.material as unknown as THREE.MeshLambertMaterial;
    const shader = makeMockShader();
    leafMat.onBeforeCompile(shader as never, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).not.toContain('jadeLeaf');
    expect(shader.fragmentShader).not.toContain('jyxArchTint');
    expect(leafMat.color.getHexString()).toBe('225522');

    // 2. Non-custom static material with paintedLeaves still preserves `diffuse` tint
    expect(paintedLeaves).toContain('jyxLeafTint');
    expect(paintedLeaves).toContain('diffuseColor.rgb = jyxLeafPainted * jyxLeafTint;');

    const staticMat = new THREE.MeshStandardMaterial({
      name: 'HouseWall',
      map: tex,
      userData: { jyx3CustomMaterialApplied: true },
    });
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), staticMat);
    const wallRoot = new THREE.Group();
    wallRoot.add(wallMesh);
    applyNativeWuxiaMaterials(wallRoot);
    const wallShader = makeMockShader();
    (wallMesh.material as unknown as THREE.MeshLambertMaterial).onBeforeCompile(
      wallShader as never,
      {} as THREE.WebGLRenderer
    );
    expect(wallShader.fragmentShader).not.toContain('jyxArchTint');
  });

  it('#1582: alphaMode BLEND leaf casts cutout shadows via customDepthMaterial/customDistanceMaterial + onBeforeShadow and disposes cleanly', () => {
    const tex = makeFakeTex();
    const blendLeaf = new THREE.MeshStandardMaterial({
      name: 'Needle_Leaf',
      map: tex,
      transparent: true,
      depthWrite: false,
      alphaTest: 0,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blendLeaf);
    mesh.castShadow = true;
    const root = new THREE.Group();
    root.add(mesh);

    applyNativeWuxiaMaterials(root);

    const mat = mesh.material as unknown as THREE.MeshLambertMaterial;
    expect(mat.shadowSide).toBe(THREE.DoubleSide);
    expect(mesh.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(mesh.customDistanceMaterial).toBeInstanceOf(THREE.MeshDistanceMaterial);

    // Simulate Three.js r174 WebGLShadowMap.getDepthMaterial resetting alphaTest to 0 right before onBeforeShadow
    const activeDepth = mesh.customDepthMaterial as THREE.MeshDepthMaterial;
    activeDepth.alphaTest = 0;
    activeDepth.side = THREE.FrontSide;
    mesh.onBeforeShadow(
      {} as THREE.WebGLRenderer,
      mesh as unknown as THREE.Scene,
      {} as THREE.Camera,
      {} as THREE.Camera,
      mesh.geometry,
      activeDepth,
      { start: 0, count: 6, materialIndex: 0 } as never
    );
    expect(activeDepth.alphaTest).toBeCloseTo(0.35, 3);
    expect(activeDepth.side).toBe(THREE.DoubleSide);

    // Preset "树叶风摆" (alphaTest: 0.42, no explicit transparent) turns BLEND material opaque cutout
    const presetLeaf = new THREE.MeshStandardMaterial({
      name: 'Preset_Leaf',
      map: tex,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.42,
      userData: {
        jyx3CustomMaterialApplied: true,
        jyx3ShaderOverride: 'foliage',
        jyx3Wind: { enabled: true, mode: 'tree_leaf', amplitude: 0.2, frequency: 1.0 },
      },
    });
    const windMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), presetLeaf);
    windMesh.castShadow = true;
    const windRoot = new THREE.Group();
    windRoot.add(windMesh);
    applyNativeWuxiaMaterials(windRoot);

    const wMat = windMesh.material as unknown as THREE.MeshLambertMaterial;
    expect(wMat.transparent).toBe(false);
    expect(wMat.depthWrite).toBe(true);
    expect(windMesh.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(windMesh.customDistanceMaterial).toBeInstanceOf(THREE.MeshDistanceMaterial);

    // Verify distance material replaces vWorldPosition = worldPosition.xyz with jyxWindW.xyz
    const distShader = makeMockShader(
      '#include <common>\n#include <project_vertex>\nvec4 worldPosition = modelMatrix * vec4(transformed, 1.0);\nvWorldPosition = worldPosition.xyz;\nvoid main() {}'
    );
    windMesh.customDistanceMaterial!.onBeforeCompile(distShader as never, {} as THREE.WebGLRenderer);
    expect(distShader.vertexShader).toContain('vWorldPosition = jyxWindW.xyz;');

    // Sync wind uniforms into shadow depth material onBeforeShadow
    wMat.userData._jyx3WindUniforms.uTime.value = 3.5;
    wMat.userData._jyx3WindUniforms.uWindStrength.value = 1.8;
    windMesh.onBeforeShadow(
      {} as THREE.WebGLRenderer,
      windMesh as unknown as THREE.Scene,
      {} as THREE.Camera,
      {} as THREE.Camera,
      windMesh.geometry,
      windMesh.customDepthMaterial as THREE.MeshDepthMaterial,
      { start: 0, count: 6, materialIndex: 0 } as never
    );
    const sw = windMesh.customDepthMaterial!.userData._jyx3ShadowWindUniforms;
    expect(sw.uTime.value).toBeCloseTo(3.5, 4);
    expect(sw.uWindStrength.value).toBeCloseTo(1.8, 4);

    // Verify disposeObjectSubtree disposes both customDepthMaterial and customDistanceMaterial
    const depthDisposeSpy = vi.spyOn(mesh.customDepthMaterial!, 'dispose');
    const distDisposeSpy = vi.spyOn(mesh.customDistanceMaterial!, 'dispose');
    disposeObjectSubtree(root);
    expect(depthDisposeSpy).toHaveBeenCalledTimes(1);
    expect(distDisposeSpy).toHaveBeenCalledTimes(1);
  });
});
