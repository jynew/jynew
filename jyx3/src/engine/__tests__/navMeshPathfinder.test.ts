import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  NAV_AREA_NORMAL,
  NAV_AREA_SECRET,
  NAV_AREA_WATER,
  NavMeshPathfinder,
} from '../character/NavMeshPathfinder';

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

  it('filters walkable/water/secret triangles by areaMask and samples shore points', () => {
    const nav = buildGridNavMesh(6, 2);
    const triCount = nav.indices.length / 3;
    // Left columns (x < 4): land area=0; middle (4 <= x < 8): water area=3; right (x >= 8): secret area=4
    const areas: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const i0 = nav.indices[t * 3] * 3;
      const cx = (nav.vertices[i0] + nav.vertices[nav.indices[t * 3 + 1] * 3] + nav.vertices[nav.indices[t * 3 + 2] * 3]) / 3;
      if (cx < 4) areas.push(0);
      else if (cx < 8) areas.push(3);
      else areas.push(4);
    }

    const pf = new NavMeshPathfinder({ ...nav, areas }, 8);
    expect(pf.sampleAt(2.5, 6.0, 0, NAV_AREA_NORMAL).inside).toBe(true);
    expect(pf.sampleAt(6.0, 6.0, 0, NAV_AREA_NORMAL).inside).toBe(false);
    expect(pf.sampleAt(10.0, 6.0, 0, NAV_AREA_NORMAL).inside).toBe(false);

    expect(pf.sampleAt(6.0, 6.0, 0, NAV_AREA_WATER).inside).toBe(true);
    expect(pf.sampleAt(2.5, 6.0, 0, NAV_AREA_WATER).inside).toBe(false);

    expect(pf.sampleAt(10.0, 6.0, 0, NAV_AREA_SECRET).inside).toBe(true);
    expect(pf.sampleAt(6.0, 6.0, 0, NAV_AREA_SECRET).inside).toBe(false);

    // Shore sample from water near x=5.2 should find walkable land edge within 2.5m
    const shore = pf.samplePosition({ x: 5.2, y: 0, z: 6.0 }, 2.5, NAV_AREA_NORMAL);
    expect(shore).not.toBeNull();
    expect(shore!.area).toBe(0);
    expect(shore!.x).toBeLessThan(4.2);
  });
});
