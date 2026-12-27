import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Jyx2VfxPrefabDef } from '../../core/vfx/jyx2VfxTypes';
import { Jyx2VfxInstance, Jyx2VfxRuntime } from '../battle/Jyx2VfxPlayer';
import { selectAreaVfxTargets } from '../battle/MartialArtsVfxEngine';

function makePureEmitterPrefab(id: string): Jyx2VfxPrefabDef {
  return {
    id,
    name: id,
    guid: `test-guid-${id}`,
    sourcePath: `test/${id}.prefab`,
    group: 'test',
    rotateBlock: false,
    duration: 1.5,
    emitters: [
      {
        name: 'burst_core',
        localPos: [0, 0, 0],
        localRot: [0, 0, 0, 1],
        localScale: [1, 1, 1],
        duration: 1.0,
        startDelay: [0, 0],
        simulationSpeed: 1,
        worldSpace: false,
        maxParticles: 240,
        scalingMode: 0,
        startLifetime: [0.8, 0.8],
        startSpeed: [0, 0],
        startSize: [1, 1],
        startRotation: [0, 0],
        startColorMode: 0,
        startColorA: [1, 1, 1, 1],
        gravity: 0,
        rateOverTime: 0,
        bursts: [{ time: 0, minCount: 2, maxCount: 2, cycles: 1, interval: 0 }],
        renderMode: 0,
        velocityScale: 0,
        lengthScale: 1,
        pivot: [0, 0, 0],
        sortingOrder: 0,
        material: {
          shaderKind: 'add',
          tintColor: [1, 1, 1, 1],
          emission: 1,
        },
      },
    ],
  };
}

describe('Large-AoE VFX batching & downsampling', () => {
  it('returns targets unchanged with scaleBoost=1 when within maxTiles', () => {
    const targets = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
      new THREE.Vector3(4, 0, 0),
    ];
    const result = selectAreaVfxTargets(targets, undefined, 16);
    expect(result.targets).toHaveLength(3);
    expect(result.scaleBoost).toBe(1);
  });

  it('downsamples 121 tiles while keeping priority unit tiles and center', () => {
    const targets: THREE.Vector3[] = [];
    for (let r = -5; r <= 5; r++) {
      for (let c = -5; c <= 5; c++) {
        targets.push(new THREE.Vector3(c * 2.2, 0, r * 2.2));
      }
    }
    const unitA = new THREE.Vector3(-4 * 2.2, 0, 3 * 2.2);
    const unitB = new THREE.Vector3(5 * 2.2, 0, -5 * 2.2);
    const result = selectAreaVfxTargets(targets, [unitA, unitB], 24);

    expect(result.targets).toHaveLength(24);
    expect(result.targets.some((p) => p.equals(unitA))).toBe(true);
    expect(result.targets.some((p) => p.equals(unitB))).toBe(true);
    expect(result.targets.some((p) => p.x === 0 && p.z === 0)).toBe(true);
    expect(result.scaleBoost).toBeGreaterThan(1);
    expect(result.scaleBoost).toBeLessThanOrEqual(1.45);
  });

  it('tightens burst-only pool sizes and compacts live mesh.count in Jyx2VfxInstance', () => {
    const prefab = makePureEmitterPrefab('test_burst_only');
    const positions = [
      new THREE.Vector3(-2, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(2, 0, 0),
      new THREE.Vector3(4, 0, 0),
    ];
    const center = new THREE.Vector3(1, 0, 0);
    const inst = new Jyx2VfxInstance(
      prefab,
      center,
      { tilePositions: positions, multiTileCount: positions.length, isBlockLayer: true },
      1
    );

    const mesh = inst.root.children[0].children[0] as THREE.InstancedMesh;
    expect(mesh.isInstancedMesh).toBe(true);
    // Before first update, 0 instances drawn and hidden
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBe(false);
    // Pool tightened from 240*4=960 to burst-bounded size (perTileCap=1 -> batchedMax=4)
    expect(mesh.instanceMatrix.count).toBeLessThanOrEqual(16);

    // First update triggers burst across all 4 tiles
    expect(inst.update(0.05)).toBe(true);
    expect(mesh.count).toBe(4);
    expect(mesh.visible).toBe(true);

    // After lifetime expires (> 0.8s), mesh compacts back to 0 and hides
    inst.update(1.0);
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBe(false);

    inst.dispose();
  });

  it('batches pure-emitter area prefab into a single Jyx2VfxRuntime instance', async () => {
    const prefab = makePureEmitterPrefab('test_area_batch');
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ prefabs: [prefab] }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    try {
      const host = new THREE.Group();
      const runtime = new Jyx2VfxRuntime(host);
      const tiles = Array.from({ length: 20 }, (_, i) => new THREE.Vector3(i * 2, 0, 0));

      expect(runtime.spawnArea('test_area_batch', tiles, { isBlockLayer: true })).toBe(true);
      // Allow catalog promise microtasks to flush
      await new Promise((r) => setTimeout(r, 10));

      expect(runtime.activeInstanceCount).toBe(1);
      expect(host.children.filter((c) => !c.userData?._vfxPooledLight)).toHaveLength(1);

      runtime.clear();
      expect(runtime.activeInstanceCount).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
