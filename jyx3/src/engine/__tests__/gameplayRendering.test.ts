import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { preloadJyx2VfxPrefabAssets } from '../battle/Jyx2VfxPlayer';
import { disposeObjectSubtree, invalidateModelAssetCache, loadNativeModelAsset, registerLivePrefabSourceScene } from '../core/AssetCache';
import { indexGlbNodePaths } from '../core/glbNodeIndex';
import { finishPendingShaderLinks } from '../core/PostProcessingPipeline';
import { fitGroundShadow } from '../pipeline/EnvironmentRig';
import { optimizeStaticSceneBatches } from '../pipeline/NativeSceneComposer';
import { applyNativeWuxiaMaterials, applySceneQuality, separateInstancedMaterials } from '../pipeline/NativeMaterialSystem';
import { prepareTerrainCulling } from '../pipeline/WorldTerrain';

describe('gameplay rendering with the original scene assets', () => {
  it('shares an incomplete GLTF parse only until the next request and releases its temporary copies', async () => {
    const url = '/models/offline-actor.gltf';
    const texture = new THREE.Texture();
    const released = vi.spyOn(texture, 'dispose');
    const makeAsset = (failed: number) => ({
      scene: new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), [
        new THREE.MeshBasicMaterial({ map: texture }),
        new THREE.MeshBasicMaterial({ map: failed ? null : new THREE.Texture() }),
      ])),
      userData: { _jyx3TextureReport: { failed } },
    }) as unknown as GLTF;
    const read = vi.spyOn(GLTFLoader.prototype, 'loadAsync')
      .mockResolvedValueOnce(makeAsset(1)).mockResolvedValueOnce(makeAsset(0));
    try {
      const load = () => loadNativeModelAsset(url);
      const [a, b] = await Promise.all([load(), load()]);
      expect(read).toHaveBeenCalledTimes(1);
      const first = a.root.children[0] as THREE.Mesh;
      const second = b.root.children[0] as THREE.Mesh;
      expect(first.geometry).not.toBe(second.geometry);
      const releaseFirst = vi.spyOn(first.geometry, 'dispose');
      disposeObjectSubtree(a.root);
      expect(releaseFirst).toHaveBeenCalledOnce();
      expect(released).not.toHaveBeenCalled();
      disposeObjectSubtree(b.root);
      expect(released).toHaveBeenCalledOnce();
      const restored = await load();
      const reused = await load();
      const mesh = restored.root.children[0] as THREE.Mesh;
      expect((mesh.material as THREE.MeshBasicMaterial[])[1].map).toBeTruthy();
      expect((reused.root.children[0] as THREE.Mesh).geometry).toBe(mesh.geometry);
      expect(read).toHaveBeenCalledTimes(2);
      disposeObjectSubtree(restored.root);
      disposeObjectSubtree(reused.root);
    } finally {
      read.mockRestore();
      invalidateModelAssetCache(url);
    }
  });

  it('remembers unsupported FBX versions while allowing a failed download to retry', async () => {
    const preload = (meshUrl: string) => preloadJyx2VfxPrefabAssets({
      id: 'fx', name: 'fx', guid: '', sourcePath: '', group: '', duration: 1,
      rotateBlock: false, emitters: [],
      meshes: [{
        name: 'mesh', meshUrl, localPos: [0, 0, 0], localRot: [0, 0, 0, 1], localScale: [1, 1, 1],
        material: { shaderKind: 'add', tintColor: [1, 1, 1, 1], emission: 1 },
      }],
    });
    const load = vi.spyOn(FBXLoader.prototype, 'loadAsync')
      .mockRejectedValueOnce(new Error('THREE.FBXLoader: FBX version not supported, FileVersion: 6100'))
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValue(new THREE.Group());
    try {
      await preload('/legacy.fbx');
      await preload('/legacy.fbx');
      expect(load).toHaveBeenCalledTimes(1);
      await preload('/retry.fbx');
      await preload('/retry.fbx');
      expect(load).toHaveBeenCalledTimes(3);
    } finally {
      load.mockRestore();
    }
  });

  it('splits mixed instancing programs once per material without duplicating textures or changing hooks', () => {
    const root = new THREE.Group();
    root.visible = false; // Battle backdrops are prepared off screen.
    const geometry = new THREE.BoxGeometry();
    const source = new THREE.MeshLambertMaterial({ map: new THREE.Texture() });
    source.defines = { JYX_SCENE_PALETTE: 1, JYX_SURFACE_DETAIL: 1 };
    source.userData.jyx3SurfaceFilter = true;
    source.onBeforeCompile = vi.fn();
    source.customProgramCacheKey = () => 'stock';
    const wall = new THREE.Mesh(geometry, source);
    const batch = () => {
      const mesh = new THREE.InstancedMesh(geometry, source, 2);
      mesh.castShadow = true;
      return mesh;
    };
    const a = batch(), b = batch();
    root.add(wall, a, b);
    separateInstancedMaterials(root);
    expect(wall.material).toBe(source);
    expect(a.material).not.toBe(source);
    expect(a.material).toBe(b.material);
    expect(a.material.map).toBe(source.map);
    expect(a.material.defines).toEqual(source.defines);
    expect(a.material.defines).not.toBe(source.defines);
    expect(a.material.onBeforeCompile).toBe(source.onBeforeCompile);
    expect(a.material.customProgramCacheKey()).toBe('stock');
    expect(a.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(a.customDepthMaterial).toBe(b.customDepthMaterial);
    applySceneQuality(root, 'low');
    expect(a.material.defines?.JYX_SURFACE_DETAIL).toBeUndefined();
    expect(a.material.defines?.JYX_SCENE_PALETTE).toBe(1);
    const release = vi.spyOn(a.customDepthMaterial!, 'dispose');
    disposeObjectSubtree(root);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('retains unshared material instances, authored shadows and alpha-tested cutouts', () => {
    const root = new THREE.Group();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshLambertMaterial({ alphaTest: .5 });
    material.defines = { JYX_SCENE_PALETTE: 1 };
    const cutout = new THREE.InstancedMesh(geometry, material, 2);
    cutout.castShadow = true;
    const wind = new THREE.InstancedMesh(geometry, material, 2);
    const depth = new THREE.MeshDepthMaterial();
    wind.customDepthMaterial = depth;
    wind.castShadow = true;
    const custom = new THREE.MeshLambertMaterial();
    const mod = new THREE.InstancedMesh(geometry, custom, 2);
    mod.castShadow = true;
    root.add(cutout, wind, mod, new THREE.Mesh(geometry, custom));
    separateInstancedMaterials(root);
    expect(cutout.material).toBe(material);
    expect(cutout.customDepthMaterial).toBeUndefined();
    expect(wind.customDepthMaterial).toBe(depth);
    expect(mod.material).toBe(custom);
    expect(mod.customDepthMaterial).toBeUndefined();
    disposeObjectSubtree(root);
  });

  it('waits only for unfinished parallel links before disposing the previous scene', () => {
    const queries: number[][] = [];
    const gl = {
      getExtension: () => ({ COMPLETION_STATUS_KHR: 99 }),
      isContextLost: () => false,
      LINK_STATUS: 42,
      getProgramParameter: (id: number, kind: number) => {
        queries.push([id, kind]);
        return id === 1;
      },
    };
    const renderer = { getContext: () => gl, info: { programs: [{ program: 1 }, { program: 2 }, {}] } };
    finishPendingShaderLinks(renderer as unknown as THREE.WebGLRenderer);
    expect(queries).toEqual([[1, 99], [2, 99], [2, 42]]);
    gl.isContextLost = () => true;
    finishPendingShaderLinks(renderer as unknown as THREE.WebGLRenderer);
    expect(queries).toHaveLength(3);
  });

  it('keeps the original stock scene palette separate from editable model tints', () => {
    for (const name of ['PineLeaf_Mat', 'HouseWall']) {
      for (const [sceneUrl, custom, stock] of [
        ['/assets/jyx2-3d/scenes/sample/inn.glb', false, true],
        ['assets/jyx2-3d/scenes/jyx2/courtyard.glb', true, false],
        ['/mods/my-scene.glb', false, false],
        [undefined, false, false],
      ] as const) {
        const mat = new THREE.MeshStandardMaterial({
          name, color: 0xbf8f31, map: new THREE.Texture(),
          userData: { jyx3CustomMaterialApplied: custom },
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(), mat);
        applyNativeWuxiaMaterials(mesh, { sceneUrl, filterSurfaces: true });
        for (const tier of ['high', 'low'] as const) {
          applySceneQuality(mesh, tier);
          expect(Boolean(mesh.material.defines?.JYX_SCENE_PALETTE)).toBe(stock);
        }
        disposeObjectSubtree(mesh);
      }
    }
  });

  it('filters only the original map in high tiers and keeps its UVs and tint', () => {
    const map = new THREE.Texture();
    map.repeat.set(1.5, 2);
    const src = new THREE.MeshStandardMaterial({ map, color: 0xcbb3a0, name: '11_ground 1' });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), src);
    const geometry = mesh.geometry;
    applyNativeWuxiaMaterials(mesh, { filterSurfaces: true });
    for (const tier of ['high', 'medium', 'low', 'extreme'] as const) {
      const detail = tier === 'high' || tier === 'extreme';
      applySceneQuality(mesh, tier);
      expect(mesh.geometry).toBe(geometry);
      expect(mesh.material.color.getHex()).toBe(0xcbb3a0);
      expect(mesh.material.map).toBe(map);
      expect(map.repeat.toArray()).toEqual([1.5, 2]);
      expect(mesh.material.normalMap).toBeNull();
      const program = { ...THREE.ShaderLib.lambert, uniforms: {} };
      mesh.material.onBeforeCompile(program as never, {} as never);
      expect(program.fragmentShader.includes('fineY')).toBe(detail);
      // Subsequent hooks (such as cave coverage) need this anchor at every tier.
      expect(program.fragmentShader.match(/#include <map_fragment>/g)).toHaveLength(1);
    }
    disposeObjectSubtree(mesh);
  });

  it('leaves editor materials and unsupported textures alone', () => {
    for (const editor of [true, false]) {
      const map = new THREE.Texture();
      map.generateMipmaps = editor;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ map }));
      applyNativeWuxiaMaterials(mesh, { filterSurfaces: !editor });
      applySceneQuality(mesh, 'extreme');
      expect(mesh.material.map).toBe(map);
      expect(mesh.material.userData.jyx3SurfaceFilter).toBeUndefined();
      disposeObjectSubtree(mesh);
    }
  });

  it('keeps all visible floor corners in the fully lit shadow region and skips horizon views', () => {
    const eye = new THREE.PerspectiveCamera(50, 16 / 9, .1, 300);
    const focus = new THREE.Vector3(2, 5, 0);
    eye.position.set(-4.65, 8, 5.32).add(focus);
    eye.lookAt(focus);
    eye.updateMatrixWorld();
    const sun = new THREE.Vector3(-44.88, 32.99, -5.75).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(sun).normalize();
    const up = sun.clone().cross(right).normalize();
    const offset = new THREE.Vector3();
    const d = fitGroundShadow(eye, focus, right, up, 34, offset);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(34);
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -5);
    const ray = new THREE.Raycaster();
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      ray.setFromCamera(new THREE.Vector2(x, y), eye);
      const p = ray.ray.intersectPlane(ground, new THREE.Vector3())!.sub(focus);
      expect(Math.abs(p.dot(right) - offset.x)).toBeLessThanOrEqual(.72 * d);
      expect(Math.abs(p.dot(up) - offset.y)).toBeLessThanOrEqual(.72 * d);
    }
    eye.lookAt(0, eye.position.y, 0);
    expect(fitGroundShadow(eye, focus, right, up, 34, offset)).toBe(0);
  });

  it('batches structural meshes without hiding protected children or prefab copies', async () => {
    const root = new THREE.Group(),
      batches = new THREE.Group();
    const wall = new THREE.BoxGeometry(),
      mat = new THREE.MeshBasicMaterial();
    const shutters = new Set<THREE.Object3D>();
    for (let i = 0; i < 4; i++) {
      const panel = new THREE.Mesh(wall, mat);
      const shutter = new THREE.Mesh(wall, mat);
      panel.name = 'Wall';
      panel.layers.enable(3);
      panel.add(shutter);
      root.add(panel);
      shutters.add(shutter);
    }
    expect(optimizeStaticSceneBatches(root, shutters, batches).instancedCount).toBe(0);
    expect(optimizeStaticSceneBatches(root, shutters, batches, 24, true).instancedCount).toBe(4);
    for (const shutter of shutters) {
      expect(shutter.parent!.visible).toBe(true);
      expect(shutter.parent!.layers.mask).toBe(0);
      expect(shutter.visible && shutter.layers.isEnabled(0)).toBe(true);
    }
    const batch = batches.getObjectByName('StaticInst_0');
    expect(batch?.layers.mask).toBe(9);
    const url = '/test/building-prefab.glb';
    const unregister = registerLivePrefabSourceScene(url, { root, ...indexGlbNodePaths(root) });
    try {
      const prefab = await loadNativeModelAsset(url + '#node=Wall');
      const wall = prefab.root.children[0];
      expect(wall.name).toBe('Wall');
      expect(wall.layers.mask).toBe(9);
      expect(wall.userData._jyx3BatchedParentMask).toBeUndefined();
      expect(root.children[0].layers.mask).toBe(0);
    } finally {
      unregister();
    }
    disposeObjectSubtree(batches);
    disposeObjectSubtree(root);
  });

  it('skips offscreen instance rows only for the current draw, including after a camera switch', () => {
    const root = new THREE.Group(), batches = new THREE.Group();
    const box = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
    for (const z of [2, 9, 16, 23]) {
      const mesh = new THREE.Mesh(box, mat);
      mesh.position.set(8, 0, z);
      root.add(mesh);
    }
    optimizeStaticSceneBatches(root, new Set(), batches, 24, true);
    const row = batches.getObjectByName('StaticInst_0') as THREE.InstancedMesh;
    const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
    const args = [{} as THREE.WebGLRenderer, new THREE.Scene(), camera, box, mat, null!] as const;
    for (const x of [0, 8, 0]) {
      camera.position.set(x, 0, 28);
      camera.updateMatrixWorld();
      row.onBeforeRender(...args);
      expect(row.count).toBe(x ? 4 : 0);
      row.onAfterRender(...args);
      expect(row.count).toBe(4);
    }
    disposeObjectSubtree(batches);
    disposeObjectSubtree(root);
  });

  it('preserves the layers, order and visibility of static parents and animated children', () => {
    const root = new THREE.Group(), batches = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial();
    const animated = new Set<THREE.Object3D>();
    const walls = Array.from({ length: 6 }, (_, i) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(), mat);
      wall.renderOrder = i < 3 ? 4 : 8;
      const child = new THREE.Group();
      child.visible = i > 0;
      wall.add(child);
      animated.add(child);
      root.add(wall);
      return wall;
    });
    const result = optimizeStaticSceneBatches(root, animated, batches, 24, true);
    expect(result.mergedCount).toBe(6);
    expect(batches.children[0].children.map(o => o.renderOrder)).toEqual([4, 8]);
    expect(walls.every(o => o.visible && o.layers.mask === 0)).toBe(true);
    expect(walls.map(o => o.children[0].visible)).toEqual([false, true, true, true, true, true]);
    disposeObjectSubtree(batches);
    disposeObjectSubtree(root);
  });
});

function regularTerrain() {
  const geometry = new THREE.PlaneGeometry(64, 64, 64, 64).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  mesh.userData.jyx2Terrain = true;
  mesh.name = 'Terrain';
  return mesh;
}

describe('exploration and battle ground', () => {
  it('covers every visible tile without updating the index on integrated Radeon D3D11', () => {
    const root = new THREE.Scene(), fixed = regularTerrain(), packed = regularTerrain();
    root.add(fixed, packed);
    prepareTerrainCulling(root, [fixed], new Set(), true)!();
    prepareTerrainCulling(root, [packed], new Set())!();
    const camera = new THREE.OrthographicCamera(-8, 8, 6, -6, 0.1, 250);
    const index = fixed.geometry.index!;
    const version = index.version;
    let partial = false;
    for (const x of [-100, -28, -14, 0, 14, 28, 100]) {
      for (const z of [-22, 0, 22]) {
        camera.position.set(x, 90, z);
        camera.lookAt(x, 0, z);
        camera.updateMatrixWorld();
        for (const mesh of [fixed, packed]) {
          mesh.onBeforeRender({} as THREE.WebGLRenderer, root, camera, mesh.geometry, mesh.material, null!);
        }
        const range = fixed.geometry.drawRange, reference = packed.geometry.drawRange;
        expect(range.count === 0).toBe(reference.count === 0);
        if (range.count > 0 && range.count < index.count) partial = true;
        const actual = index.array, expected = packed.geometry.index!.array;
        const end = range.start + range.count;
        let cursor = range.start;
        for (let i = reference.start; i < reference.start + reference.count; i += 3) {
          while (cursor < end && (actual[cursor] !== expected[i] ||
              actual[cursor + 1] !== expected[i + 1] || actual[cursor + 2] !== expected[i + 2])) cursor += 3;
          cursor += 3;
        }
        expect(cursor).toBeLessThanOrEqual(end);
      }
    }
    expect(partial).toBe(true);
    expect(index.version).toBe(version);
    expect(index.updateRanges).toHaveLength(0);
    disposeObjectSubtree(root);
  });

  it('culls independent grids after the height bake and preserves out-of-view picks and prefab topology', async () => {
    const root = new THREE.Group(), terrain = regularTerrain(), other = regularTerrain();
    other.name = 'Terrain_1';
    other.position.set(70, 2, 0);
    root.add(terrain, other);
    root.updateMatrixWorld(true);
    const original = terrain.geometry.index!;
    const unculled = new THREE.Mesh(terrain.geometry.clone(), terrain.material);
    const enable = prepareTerrainCulling(root, [terrain, other], new Set());
    expect(terrain.geometry.index).toBe(original);
    enable!();
    expect(terrain.geometry.index).not.toBe(original);
    expect(prepareTerrainCulling(root, [terrain, other], new Set())).toBeUndefined();
    const eye = new THREE.PerspectiveCamera(42, 1, .1, 100);
    eye.position.set(0, 12, 2);
    eye.lookAt(0, 0, 0);
    eye.updateMatrixWorld();
    terrain.onBeforeRender({} as THREE.WebGLRenderer, new THREE.Scene(), eye, terrain.geometry, terrain.material, null!);
    const count = terrain.geometry.drawRange.count;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(original.count);
    for (const surface of [terrain, other]) {
      const from = new THREE.Vector3(-30.3, 25, -30.6).add(surface.position);
      const hit = new THREE.Raycaster(from, new THREE.Vector3(0, -1, 0)).intersectObject(surface)[0];
      expect(hit.object).toBe(surface);
      expect(hit.point.y).toBeCloseTo(surface.position.y);
    }
    // A view can be over a different tile than the picked destination.
    for (let i = 0; i < 64; ++i) {
      const origin = new THREE.Vector3(i - 31.77, 8, (i * 29) % 64 - 31.51);
      const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0));
      const actual = ray.intersectObject(terrain)[0], expected = ray.intersectObject(unculled)[0];
      expect(actual.faceIndex).toBe(expected.faceIndex);
      expect(actual.point.distanceTo(expected.point)).toBeLessThan(1e-6);
      expect(actual.uv!.distanceTo(expected.uv!)).toBeLessThan(1e-6);
    }
    unculled.geometry.dispose();
    const url = '/test/landscape-prefab.glb';
    const unregister = registerLivePrefabSourceScene(url, { root, ...indexGlbNodePaths(root) });
    try {
      const prefab = await loadNativeModelAsset(url + '#node=Terrain');
      const copy = prefab.root.children[0] as THREE.Mesh;
      expect(copy.geometry.drawRange.count).toBe(original.count);
      expect(copy.geometry.index!.array).toEqual(original.array);
      expect(terrain.geometry.drawRange.count).toBe(count);
    } finally {
      unregister();
      disposeObjectSubtree(root);
    }
  });

  it('skips protected, shared, custom, shadow-casting or partial surfaces', () => {
    const root = new THREE.Group();
    const a = regularTerrain(), b = regularTerrain(), c = regularTerrain(), d = regularTerrain();
    const e = regularTerrain(), f = regularTerrain();
    b.raycast = () => {};
    c.castShadow = true;
    d.geometry.setDrawRange(0, 30);
    e.onBeforeRender = () => {};
    root.add(a, b, c, d, e, f, new THREE.Mesh(f.geometry));
    const surfaces = [a, b, c, d, e, f];
    prepareTerrainCulling(root, surfaces, new Set([a]))?.();
    expect(surfaces.map(m => m.geometry.drawRange.count)).toEqual([Infinity, Infinity, Infinity, 30, Infinity, Infinity]);
    disposeObjectSubtree(root);
  });
});
