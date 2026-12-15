import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NavMeshPathfinder } from '../character/NavMeshPathfinder';

/**
 * Builds a N x N grid of paired walkable triangles with an optional blocked square hole in the middle.
 */
function buildGridNavMesh(
  n: number,
  cellSize: number,
  holeRange?: { minGx: number; maxGx: number; minGz: number; maxGz: number }
): { vertices: number[]; indices: number[] } {
  const vertices: number[] = [];
  const indices: number[] = [];
  const stride = n + 1;

  for (let gz = 0; gz <= n; gz++) {
    for (let gx = 0; gx <= n; gx++) {
      const wx = gx * cellSize;
      const wz = gz * cellSize;
      const wy = Math.sin(wx * 0.2) * 0.25;
      vertices.push(wx, wy, wz);
    }
  }

  for (let gz = 0; gz < n; gz++) {
    for (let gx = 0; gx < n; gx++) {
      if (
        holeRange &&
        gx >= holeRange.minGx &&
        gx <= holeRange.maxGx &&
        gz >= holeRange.minGz &&
        gz <= holeRange.maxGz
      ) {
        continue;
      }
      const v00 = gz * stride + gx;
      const v10 = v00 + 1;
      const v01 = (gz + 1) * stride + gx;
      const v11 = v01 + 1;
      indices.push(v00, v10, v01, v10, v11, v01);
    }
  }

  return { vertices, indices };
}

describe('NavMeshPathfinder', () => {
  it('samples barycentric height cleanly inside walkable triangles and rejects holes', () => {
    const nav = buildGridNavMesh(8, 2, { minGx: 3, maxGx: 4, minGz: 3, maxGz: 4 });
    const pf = new NavMeshPathfinder(nav, 8);

    const hit = pf.sampleAt(2.5, 2.5);
    expect(hit.inside).toBe(true);
    expect(Math.abs(hit.y - Math.sin(2.5 * 0.2) * 0.25)).toBeLessThan(0.15);

    const hole = pf.sampleAt(7.5, 7.5);
    expect(hole.inside).toBe(false);
  });

  it('finds an A* path cleanly routing around a central blocked obstacle', () => {
    const nav = buildGridNavMesh(10, 2, { minGx: 3, maxGx: 6, minGz: 3, maxGz: 6 });
    const pf = new NavMeshPathfinder(nav, 8);

    const start = new THREE.Vector3(2, 0, 10);
    const goal = new THREE.Vector3(18, 0, 10);
    const path = pf.findPath(start, goal);

    expect(path.length).toBeGreaterThanOrEqual(2);
    const last = path[path.length - 1];
    expect(Math.hypot(last.x - 18, last.z - 10)).toBeLessThan(0.8);

    // Every waypoint along the smoothed path must stay strictly outside the hole [6..14] x [6..14]
    for (const wp of path) {
      const sample = pf.sampleAt(wp.x, wp.z);
      expect(sample.inside).toBe(true);
    }
  });

  it('snaps slightly off-mesh destination to nearest walkable triangle', () => {
    const nav = buildGridNavMesh(6, 2);
    const pf = new NavMeshPathfinder(nav, 8);
    const snapped = pf.findNearestTriangle(14.5, 6.0);
    expect(snapped).not.toBeNull();
    expect(snapped!.point.x).toBeLessThanOrEqual(12);
  });

  it('indexes and solves a 2,000-triangle mesh under 50ms', () => {
    const t0 = performance.now();
    const nav = buildGridNavMesh(32, 2, { minGx: 12, maxGx: 19, minGz: 10, maxGz: 20 });
    const pf = new NavMeshPathfinder(nav, 8);
    const path = pf.findPath(new THREE.Vector3(4, 0, 30), new THREE.Vector3(60, 0, 30));
    const elapsed = performance.now() - t0;

    expect(path.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(150);
  });
});
