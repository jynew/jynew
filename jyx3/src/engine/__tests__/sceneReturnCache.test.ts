import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { SceneDef } from '../../core/schema/modSchema';
import { estimateSceneBytes, parkSceneResources, releaseSceneTextures, retainSceneTextures } from '../core/AssetCache';
import type { ComposedSceneHandle } from '../pipeline/NativeSceneComposer';
import { canReuseStaticScene, returnSceneBudget, SceneReturnCache, type ScenePreparation } from '../pipeline/SceneReturnCache';
import { buildSceneSurfaceHeightField, SceneSurfaceCache, terrainGrid } from '../pipeline/TerrainGrid';

const scene = { id: '5', sceneGltfUrl: '/assets/jyx2-3d/scenes/sample/05_yilinlou.glb' } as SceneDef;
const MiB = 1024 * 1024;

function makeMap() {
  const root = new THREE.Group();
  const glbRoot = new THREE.Group();
  root.add(glbRoot);
  const chest = new THREE.Object3D();
  chest.position.set(1, 2, 3);
  chest.layers.set(3);
  chest.userData._batchedStaticSkinned = true;
  glbRoot.add(chest);
  const dispose = vi.fn(() => releaseSceneTextures(glbRoot));
  const source = vi.fn();
  const setTime = vi.fn();
  const handle = {
    root, glbRoot, dispose, setPrefabSourceActive: source, sceneMixer: { setTime },
  } as unknown as ComposedSceneHandle;
  return { root, glbRoot, chest, handle, dispose, source, setTime };
}

describe('bounded map return cache', () => {
  it('counts only decoded pixels for an image Three never uploaded', () => {
    const { glbRoot, root } = makeMap();
    const pixels = new THREE.Texture({ width: 512, height: 512 } as HTMLImageElement);
    retainSceneTextures(glbRoot, [pixels]);
    const cold = parkSceneResources(root, () => false);
    const hot = parkSceneResources(root, () => true);
    expect(cold.bytes).toBe(MiB + 3 * 2048);
    expect(hot.bytes).toBe(estimateSceneBytes(root));
    expect(hot.fit(2 * MiB)).toBe(false);
    expect(cold.fit(2 * MiB)).toBe(true);
    expect(cold.needsRestore).toBe(false);
    releaseSceneTextures(glbRoot);
  });

  it.each([48, 96, 192, 384])('retains recent rooms within one %i MiB budget', budget => {
    const cache = new SceneReturnCache();
    const rooms = ['A', 'B', 'C', 'D'].map(id => ({ def: { ...scene, id }, ...makeMap() }));
    for (const room of rooms) {
      cache.capture(room.def, room.handle, 'high', 2);
      cache.release(room.def, room.handle, budget * MiB);
    }
    expect(cache.ready(rooms[0].def, 'high', 2)).toBe(false);
    expect(cache.ready(rooms[1].def, 'high', 2)).toBe(budget >= 160);
    expect(cache.ready(rooms[3].def, 'medium', 2)).toBe(false);
    expect(cache.ready(rooms[3].def, 'high', 3)).toBe(false);
    expect(cache.take(rooms[3].def, 'high', 2)).toBe(rooms[3].handle);
    cache.clear();
    for (const room of rooms.slice(0, 3)) expect(room.dispose).toHaveBeenCalledOnce();
    expect(rooms[3].dispose).not.toHaveBeenCalled();
  });

  it('evicts the older map when two maps together exceed the budget', () => {
    const cache = new SceneReturnCache();
    const a = makeMap(), b = makeMap();
    for (const [i, map] of [a, b].entries()) {
      const def = { ...scene, id: String(i) };
      retainSceneTextures(map.glbRoot, [new THREE.Texture({ width: 4096, height: 4096 } as HTMLImageElement)]);
      cache.capture(def, map.handle, 'medium', 0);
      cache.release(def, map.handle, 192 * MiB);
    }
    expect(a.dispose).toHaveBeenCalledOnce();
    expect(b.dispose).not.toHaveBeenCalled();
    cache.clear();
    expect(b.dispose).toHaveBeenCalledOnce();
  });

  it('claims a pending portal once and wakes its idle wait without activating it early', async () => {
    const cache = new SceneReturnCache();
    const a = makeMap();
    const key = { def: scene, quality: 'high' as const, revision: 1 };
    const build = vi.fn(async (task: ScenePreparation) => {
      await task.yieldToFrame();
      expect(task.isBackground()).toBe(false);
      expect(task.isCancelled()).toBe(false);
      return a.handle;
    });
    const idle = vi.fn(() => 42), cancel = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    vi.stubGlobal('cancelIdleCallback', cancel);
    try {
      cache.prepare(key, MiB, build, () => false);
      cache.prepare(key, MiB, build, () => false);
      await Promise.resolve();
      expect(cache.ready(scene, 'high', 1)).toBe(false);
      const result = cache.take(scene, 'high', 1);
      expect(cache.take(scene, 'high', 1)).toBeUndefined();
      expect(await result).toBe(a.handle);
      expect(build).toHaveBeenCalledOnce();
      expect(cancel).toHaveBeenCalledWith(42);
      expect(a.source).not.toHaveBeenCalled();
      expect(a.dispose).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not let a replaced or late portal result evict the chosen destination', async () => {
    const cache = new SceneReturnCache();
    const a = makeMap(), b = makeMap();
    const other = { ...scene, id: '3' };
    let finish!: (value: ComposedSceneHandle) => void;
    const pending = new Promise<ComposedSceneHandle>(resolve => { finish = resolve; });
    cache.prepare({ def: scene, quality: 'high', revision: 0 }, MiB, () => pending, () => false);
    await Promise.resolve();
    cache.prepare({ def: other, quality: 'high', revision: 0 }, MiB, async () => b.handle, () => false);
    await vi.waitFor(() => expect(cache.ready(other, 'high', 0)).toBe(true));
    finish(a.handle);
    await vi.waitFor(() => expect(a.dispose).toHaveBeenCalledOnce());
    expect(cache.take(other, 'high', 0)).toBe(b.handle);
    expect(b.source.mock.calls).toEqual([[false], [true]]);
    expect(b.dispose).not.toHaveBeenCalled();
  });

  it.each(['stale', 'incomplete', 'throw', 'clear'])('discards a %s preparation', async reason => {
    const cache = new SceneReturnCache();
    const a = makeMap();
    const key = { def: scene, quality: 'high' as const, revision: 1 };
    if (reason === 'incomplete') a.handle.metaError = 'failed';
    cache.prepare(key, MiB, async () => {
      if (reason === 'throw') throw new Error('decode');
      return a.handle;
    }, () => false);
    await Promise.resolve();
    if (reason === 'clear') cache.clear();
    const result = cache.take(scene, 'high', reason === 'stale' ? 2 : 1);
    expect(await result).toBe(reason === 'clear' || reason === 'stale' ? undefined : null);
    if (reason !== 'throw') await vi.waitFor(() => expect(a.dispose).toHaveBeenCalledOnce());
    expect(cache.contains(scene)).toBe(false);
  });
  it('limits retention by memory, device, backend and quality', () => {
    expect(returnSceneBudget(true, 'medium', 2)).toBe(0);
    expect(returnSceneBudget(true, 'medium')).toBe(48 * MiB);
    expect(returnSceneBudget(true, 'low', 8)).toBe(48 * MiB);
    expect(returnSceneBudget(true, 'medium', 8)).toBe(160 * MiB);
    expect(returnSceneBudget(false, 'high', 4)).toBe(96 * MiB);
    expect(returnSceneBudget(false, 'high', 8)).toBe(384 * MiB);
    expect(returnSceneBudget(false, 'low', 8, true)).toBe(0);
    expect(canReuseStaticScene(scene)).toBe(true);
    for (const def of [
      { ...scene, sceneGltfUrl: scene.sceneGltfUrl!.slice(1) },
      { ...scene, sceneGltfUrl: 'blob:local' },
      { ...scene, sceneGltfUrl: '/assets/jyx2-3d/scenes/../local.glb' },
      { ...scene, sceneMetaUrl: '/assets/jyx2-3d/scenes/custom/../../local.meta.json' },
      { ...scene, sceneMetaUrl: 'blob:custom' },
      { ...scene, terrainEdits: {} }, { ...scene, water: {} }, { ...scene, foliage: { layers: [{}] } },
    ]) expect(canReuseStaticScene(def as SceneDef)).toBe(false);
  });

  it('restores baked state and detached prefab ownership on A to B to A', () => {
    const cache = new SceneReturnCache();
    const { root, chest, handle, source, setTime, dispose } = makeMap();
    const frozen = new THREE.Object3D();
    frozen.matrixAutoUpdate = false;
    frozen.matrix.makeTranslation(1, 4, 7);
    root.add(frozen);
    cache.capture(scene, handle, 'high', 3);
    chest.position.setScalar(42);
    chest.scale.setScalar(0);
    chest.rotation.x = 1;
    chest.layers.disableAll();
    chest.visible = false;
    chest.userData._jyx3BatchHidden = true;
    cache.release(scene, handle, MiB);
    expect(source).toHaveBeenLastCalledWith(false);
    expect(setTime).toHaveBeenCalledWith(0);
    expect(cache.take(scene, 'high', 3)).toBe(handle);
    expect(chest.position.toArray()).toEqual([1, 2, 3]);
    expect(chest.rotation.x).toBeCloseTo(0);
    expect(chest.scale.toArray()).toEqual([1, 1, 1]);
    expect(chest.visible).toBe(true);
    expect(chest.layers.isEnabled(3)).toBe(true);
    expect(chest.userData._jyx3BatchHidden).toBe(false);
    expect(frozen.matrix.elements.slice(12, 15)).toEqual([1, 4, 7]);
    expect(source).toHaveBeenLastCalledWith(true);
    expect(cache.take(scene, 'high', 3)).toBeUndefined();
    cache.clear();
    expect(dispose).not.toHaveBeenCalled();
  });

  it.each(['failed', 'terrainFailed'] as const)('retries texture failures on the next visit (%s)', key => {
    const cache = new SceneReturnCache();
    const { handle, dispose } = makeMap();
    cache.capture(scene, handle, 'high', 3);
    handle.textureReport = { total: 2, failed: 0, terrainFailed: 0, failedSamples: [] };
    handle.textureReport[key] = 1;
    cache.release(scene, handle, MiB);
    expect(cache.contains(scene)).toBe(false);
    expect(cache.take(scene, 'high', 3)).toBeUndefined();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it.each(['variant', 'quality', 'revision', 'cancel', 'changed', 'unready', 'oversized', 'clear'])(
    'discards and frees a previous scene exactly once on %s', reason => {
      const cache = new SceneReturnCache();
      const { glbRoot, root, chest, handle, dispose } = makeMap();
      const texture = new THREE.Texture(reason === 'unready' ? undefined : { width: 32, height: 32 } as HTMLImageElement);
      const freed = vi.fn();
      texture.addEventListener('dispose', freed);
      retainSceneTextures(glbRoot, [texture, texture]);
      if (reason === 'unready') expect(estimateSceneBytes(root)).toBe(Infinity);
      else expect(estimateSceneBytes(root)).toBeCloseTo(3 * 2048 + 32 * 32 * (4 + 16 / 3));
      cache.capture(scene, handle, 'high', 3);
      if (reason === 'changed') root.add(chest); // same traversal order, different parent
      cache.release(scene, handle, reason === 'cancel' ? 0 : reason === 'oversized' ? 8192 : MiB);
      if (reason === 'clear') cache.clear();
      expect(cache.take(reason === 'variant' ? { ...scene } : scene,
        reason === 'quality' ? 'medium' : 'high', reason === 'revision' ? 4 : 3)).toBeUndefined();
      cache.clear();
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(freed).toHaveBeenCalledTimes(1);
    }
  );
});

describe('static scene surface samples', () => {
  it('discards cancelled rows and publishes only a complete raster matching the foreground', async () => {
    const cache = new SceneSurfaceCache();
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8, 8, 8).rotateX(-Math.PI / 2));
    const options = { resolution: 192, terrainMesh: ground, baseTerrainGrid: terrainGrid(ground) };
    expect(options.baseTerrainGrid).not.toBeNull();
    let time = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => time += 6);
    try {
      const cancelled = await cache.getOrBuild(scene, 'high/1', null, ground, options, async () => true);
      expect(cancelled).toBeUndefined();
      ground.position.y += 2;
      options.baseTerrainGrid = terrainGrid(ground);
      const pause = vi.fn(async () => false);
      const field = (await cache.getOrBuild(scene, 'high/1', null, ground, options, pause))!;
      const expected = buildSceneSurfaceHeightField(ground, options)!;
      expect(pause).toHaveBeenCalledTimes(2);
      expect(field.sampleHeight!(0, 0)).toBeCloseTo(2);
      expect(field.texture.image.data).toEqual(expected.texture.image.data);
      field.dispose();
      expected.dispose();
    } finally {
      clock.mockRestore();
    }
  });

  it('reuses immutable samples with an independent texture and respects revision, eviction and shelter', async () => {
    const cache = new SceneSurfaceCache();
    const ground = new THREE.Mesh(new THREE.BoxGeometry(8, 2, 8), new THREE.MeshBasicMaterial());
    const opts = { resolution: 16, weatherBlockers: [{
      shape: 'box' as const, center: [0, 2, 0] as [number, number, number],
      halfExtents: [2, 1, 2] as [number, number, number],
    }] };
    const reference = buildSceneSurfaceHeightField(ground, opts)!;
    const first = (await cache.getOrBuild(scene, 'low/1', null, ground, opts))!;
    expect(first.texture.image.data).toEqual(reference.texture.image.data);
    first.dispose();
    ground.position.y = 2;
    const again = (await cache.getOrBuild(scene, 'low/1', null, ground, opts))!;
    expect(again.texture).not.toBe(first.texture);
    expect(again.sampleHeight!(0, 0)).toBe(1);
    expect(again.sampleShelter!(0, 0)).toBe(1);
    expect(again.sampleShelter!(3, 3)).toBe(0);
    expect((await cache.getOrBuild(scene, 'low/2', null, ground, opts))!.sampleHeight!(0, 0)).toBe(3);
    for (let i = 0; i < 4; i++) (await cache.getOrBuild({}, 'low/2', null, ground, opts))!.dispose();
    ground.position.y = 5;
    expect((await cache.getOrBuild(scene, 'low/2', null, ground, opts))!.sampleHeight!(0, 0)).toBe(6);
    cache.clear();
  });
});
