import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SceneDefSchema } from '../../core/schema/modSchema';
import { disposeObjectSubtree, loadNativeModelAsset, registerLivePrefabSourceScene } from '../core/AssetCache';
import { indexGlbNodePaths } from '../core/glbNodeIndex';
import { fitGroundShadow } from '../pipeline/EnvironmentRig';
import { optimizeStaticSceneBatches } from '../pipeline/NativeSceneComposer';
import { applyNativeWuxiaMaterials, applySceneQuality } from '../pipeline/NativeMaterialSystem';
import { isYilinInn, readYilinTiles, yilinDetailUrl } from '../pipeline/YilinInn';

describe('Yilin Inn scenery', () => {
  it('only matches the original exploration layout', () => {
    const scene = SceneDefSchema.parse({
      id: '5',
      name: '怡麟楼',
      theme: 'village',
      groundSize: 100,
      spawnPoint: { x: -24.411, y: 5.5, z: 3.54, rotY: 0 },
      sceneGltfUrl: '/assets/jyx2-3d/scenes/sample/05_yilinlou.glb',
    });
    expect(isYilinInn(scene)).toBe(true);
    expect(yilinDetailUrl(scene, 'high')).toBe('/assets/jyx2-3d/scenes/sample/05_yilinlou.hd.glb');
    expect(yilinDetailUrl(scene, 'extreme')).toBe(yilinDetailUrl(scene, 'high'));
    expect(yilinDetailUrl(scene, 'medium')).toBeUndefined();
    expect(yilinDetailUrl(scene, 'low')).toBeUndefined();
    expect(yilinDetailUrl(scene, 'high', true)).toBeUndefined();
    expect(isYilinInn({ ...scene, isBattleScene: true })).toBe(false);
    expect(isYilinInn({ ...scene, sceneGltfUrl: scene.sceneGltfUrl + '#node=Level' })).toBe(false);
    expect(isYilinInn({ ...scene, sceneGltfUrl: '/another/05_yilinlou.glb' })).toBe(false);
    expect(isYilinInn({ ...scene, sceneNodeOverrides: { Level: { visible: false } } })).toBe(false);
  });

  it('retains the source map, tint, UV transform and normal handedness on the original mesh', () => {
    const map = new THREE.Texture();
    map.repeat.set(1.5, 2);
    const normalMap = new THREE.Texture();
    const src = new THREE.MeshStandardMaterial({ map, normalMap, color: 0xcbb3a0, name: '11_ground 1' });
    src.normalScale.set(.55, -.55);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), src);
    const geometry = mesh.geometry;
    applyNativeWuxiaMaterials(mesh, { surfaceDetail: true });
    for (const tier of ['high', 'medium', 'low', 'extreme'] as const) {
      const detail = tier === 'high' || tier === 'extreme';
      applySceneQuality(mesh, tier);
      expect(mesh.geometry).toBe(geometry);
      expect(mesh.material.color.getHex()).toBe(0xcbb3a0);
      expect(mesh.material.map).toBe(map);
      expect(map.repeat.toArray()).toEqual([1.5, 2]);
      expect(mesh.material.normalMap).toBe(detail ? normalMap : null);
      expect(mesh.material.normalScale.toArray()).toEqual([.55, -.55]);
      const program = { ...THREE.ShaderLib.lambert, uniforms: {} };
      mesh.material.onBeforeCompile(program as never, {} as never);
      expect(program.fragmentShader.includes('fineY')).toBe(detail);
    }
    disposeObjectSubtree(mesh);
  });

  it('matches HD terrain by URL and drops an incompatible set without changing splat weights', async () => {
    const textures = [new THREE.Texture(), new THREE.Texture(), new THREE.Texture()];
    const gltf = { parser: {
      json: { asset: { extras: { terrainTiles: { grass: [0, 1], rock: [2] } } } },
      getDependency: async (_kind: string, i: number) => textures[i],
    } } as unknown as Parameters<typeof readYilinTiles>[0];
    const terrain = { splatUrls: ['mask'], layers: ['rock', 'grass'].map(url => ({ url, repeatX: 8, repeatY: 8 })) };
    const tiles = await readYilinTiles(gltf, terrain);
    expect(tiles?.[0].color).toBe(textures[2]);
    expect(tiles?.[1].normal).toBe(textures[1]);
    expect(tiles?.[1].normal?.colorSpace).toBe(THREE.NoColorSpace);
    expect(tiles?.[1].color.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(terrain.splatUrls).toEqual(['mask']);
    expect(await readYilinTiles(gltf, { ...terrain, layers: [null] })).toBeUndefined();
    terrain.layers[1].url = 'unknown';
    expect(await readYilinTiles(gltf, terrain)).toBeUndefined();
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
    const url = '/test/yilin-prefab.glb';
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
});
