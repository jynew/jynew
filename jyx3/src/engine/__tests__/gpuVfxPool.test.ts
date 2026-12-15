import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GpuVfxPool } from '../battle/GpuVfxPool';

describe('GpuVfxPool Zero-GC Instanced VFX', () => {
  it('pre-allocates spark/puff/sword instanced meshes & decals without runtime leaks', () => {
    const host = new THREE.Group();
    const pool = new GpuVfxPool(host, false);

    // 3 InstancedMeshes + 12 Decal meshes + 1 pooled PointLight = 16 children
    expect(host.children.length).toBe(16);
    expect(pool.getActiveCounts()).toEqual({ sparks: 0, puffs: 0, swords: 0, decals: 0 });

    pool.spawnBurst({
      pos: new THREE.Vector3(1, 0, 2),
      color: 0xff9f1c,
      count: 15,
      life: 0.4,
      kind: 'spark',
    });
    pool.spawnBurst({
      pos: new THREE.Vector3(1, 0, 2),
      color: 0xc084fc,
      count: 6,
      life: 0.5,
      kind: 'puff',
    });
    pool.spawnSpiritSword({
      startPos: new THREE.Vector3(0, 6, 0),
      endPos: new THREE.Vector3(1, 0.4, 2),
      color: 0x38bdf8,
      duration: 0.3,
    });
    pool.flashImpactLight(new THREE.Vector3(1, 0, 2), 0xffaa00, 4.5, 8.0, 0.25);

    expect(pool.getActiveCounts()).toEqual({ sparks: 15, puffs: 6, swords: 1, decals: 0 });

    // Advance past lifetime -> all pooled particles expire cleanly with zero child churn
    pool.update(0.35, 0.35);
    expect(pool.getActiveCounts().swords).toBe(1); // still lingering briefly
    pool.update(0.45, 0.8);
    expect(pool.getActiveCounts()).toEqual({ sparks: 0, puffs: 0, swords: 0, decals: 0 });
    expect(host.children.length).toBe(16);

    pool.dispose();
    expect(host.children.length).toBe(0);
  });

  it('recycles ground decal ring buffer deterministically when exceeding capacity (12)', () => {
    const host = new THREE.Group();
    const pool = new GpuVfxPool(host, true);

    for (let i = 0; i < 18; i++) {
      pool.spawnGroundDecal({
        pos: new THREE.Vector3(i, 0, 0),
        color: 0xfacc15,
        kind: i % 2 === 0 ? 'scorch' : 'lotus',
        duration: 1.5,
      });
    }

    expect(pool.getActiveCounts().decals).toBe(12);
    expect(host.children.length).toBe(16);

    pool.clear();
    expect(pool.getActiveCounts().decals).toBe(0);
    pool.dispose();
  });
});
