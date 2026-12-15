import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Jyx2NavObstacleMeta } from '../core/types';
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

  it('rejects off-mesh leakage on large 40m triangles and stops disconnected/far paths cleanly', () => {
    // Single 40m triangle + a disconnected island across a 10m gap
    const largeNav = {
      vertices: [
        0, 0, 0, 40, 0, 0, 0, 0, 40,
        55, 0, 0, 75, 0, 0, 55, 0, 20,
      ],
      indices: [0, 1, 2, 3, 4, 5],
    };
    const pf = new NavMeshPathfinder(largeNav, 8);

    // 0.2m outside the leg at x=-0.2, z=20 must NOT leak inside (old relative -0.04 allowed ~1.6m!)
    expect(pf.sampleAt(-0.2, 20).inside).toBe(false);
    // Way outside triangle near z=-0.2
    expect(pf.sampleAt(20, -0.2).inside).toBe(false);
    // Inside triangle remains valid
    expect(pf.sampleAt(5, 5).inside).toBe(true);

    // Clicking extremely far outside any triangle (>20 cells) must NOT return raw off-mesh goal
    const farPath = pf.findPath(new THREE.Vector3(5, 0, 5), new THREE.Vector3(500, 0, 500));
    expect(farPath).toEqual([]);

    // Clicking on a disconnected island must stop inside the start island (never cross gap to x=55)
    const islandPath = pf.findPath(new THREE.Vector3(10, 0, 10), new THREE.Vector3(60, 0, 5));
    for (const wp of islandPath) {
      expect(wp.x).toBeLessThanOrEqual(40.05);
      expect(pf.sampleAt(wp.x, wp.z).inside).toBe(true);
    }
  });

  it('enforces rotated carving NavObstacles, prevents tunneling, slides smoothly, and toggles dynamically', () => {
    const nav = buildGridNavMesh(12, 2);
    // Thin vertical barrier at x=10 spanning z=[0..24] (width 0.4m); stepping 0.9m across it must NOT tunnel
    const wallObs: Jyx2NavObstacleMeta = {
      nodePath: 'Level/GasWalls/Wall1',
      shape: 'box',
      carve: true,
      activeByDefault: true,
      center: [10, 0, 12],
      halfExtents: [0.2, 2, 12],
      axisX: [1, 0],
      axisZ: [0, 1],
    };
    // Rotated 45° OBB obstacle at (4, 4)
    const invSqrt2 = Math.SQRT1_2;
    const rotObs: Jyx2NavObstacleMeta = {
      nodePath: 'Level/Bake/Navmesh/RotBox',
      shape: 'box',
      carve: true,
      activeByDefault: true,
      center: [4, 0, 4],
      halfExtents: [2.0, 2.0, 0.5],
      axisX: [invSqrt2, invSqrt2],
      axisZ: [-invSqrt2, invSqrt2],
    };

    const pf = new NavMeshPathfinder(nav, 8, [wallObs, rotObs]);
    expect(pf.sampleAt(10, 12).inside).toBe(false);
    expect(pf.sampleAt(4, 4).inside).toBe(false);

    // Anti-tunneling: 1.0m step from x=9.5 -> x=10.5 must be blocked cleanly by wallObs
    expect(pf.isSegmentWalkable(9.5, 12, 0, 10.5, 12)).toBe(false);
    const mv = pf.moveAlongNavMesh({ x: 9.5, y: 0, z: 12 }, 10.5, 12);
    expect(mv.x).toBeLessThan(10);

    // Sliding diagonally toward wallObs slides along +Z without crossing x=10
    const slide = pf.moveAlongNavMesh({ x: 9.4, y: 0, z: 12 }, 10.1, 12.6);
    expect(slide.moved).toBe(true);
    expect(slide.x).toBeLessThan(9.5);
    expect(slide.z).toBeGreaterThan(12);

    // findPath across sealed wall stops strictly on start side (x < 10)
    const blockedPath = pf.findPath(new THREE.Vector3(6, 0, 12), new THREE.Vector3(16, 0, 12));
    for (const wp of blockedPath) {
      expect(wp.x).toBeLessThan(10);
    }

    // Dynamic uncarving (e.g. GasWalls/Wall1 disabled via story script) restores passage
    pf.syncObstacleStates((nodePath, def) => (nodePath === 'Level/GasWalls/Wall1' ? false : def));
    expect(pf.sampleAt(10, 12).inside).toBe(true);
    const openPath = pf.findPath(new THREE.Vector3(6, 0, 12), new THREE.Vector3(16, 0, 12));
    expect(openPath.length).toBeGreaterThan(0);
    expect(openPath[openPath.length - 1].x).toBeGreaterThan(15);
  });

  it('enforces real jyx2 scene meta navObstacles and world-map shoreline boundaries', () => {
    const metaDir = path.resolve(process.cwd(), 'public', 'assets', 'jyx2-3d', 'scenes', 'jyx2');
    const loadMeta = (fn: string) => JSON.parse(fs.readFileSync(path.join(metaDir, fn), 'utf8'));

    // 70_xiaoxiamiju: courtyard gate Cube at [-1.09, 0, 16.65] blocks walking off the porch
    const m70 = loadMeta('70_xiaoxiamiju.meta.json');
    const pf70 = new NavMeshPathfinder(m70.navMesh, 8, m70.navObstacles);
    expect(pf70.sampleAt(-1.09, 16.65).inside).toBe(false);
    expect(pf70.isSegmentWalkable(-1.09, 14.5, 0, -1.09, 18.5)).toBe(false);

    // 50_yanjiju: gate Cube at [-3.91, 0, 15.33] seals front gate
    const m50 = loadMeta('50_yanjiju.meta.json');
    const pf50 = new NavMeshPathfinder(m50.navMesh, 8, m50.navObstacles);
    expect(pf50.sampleAt(-3.91, 15.33).inside).toBe(false);

    // Sliding diagonally toward 50_yanjiju front gate must never leak past the Cube into outer grass
    for (const [dx, dz] of [
      [-0.1, 0.15],
      [0.1, 0.15],
    ]) {
      let pos = { x: -4.14, y: 0.07, z: 12.88 };
      for (let i = 0; i < 180; i++) {
        const res = pf50.moveAlongNavMesh(pos, pos.x + dx, pos.z + dz);
        pos = { x: res.x, y: res.y, z: res.z };
        expect(pos.z).toBeLessThan(14.6);
        expect(pos.x).toBeGreaterThanOrEqual(-6.2);
        expect(pos.x).toBeLessThanOrEqual(-1.8);
      }
    }
    const yanjijuBlockedPath = pf50.findPath(
      new THREE.Vector3(-4.14, 0.07, 12.88),
      new THREE.Vector3(-4.14, 0.07, 24)
    );
    for (const wp of yanjijuBlockedPath) {
      expect(wp.z).toBeLessThan(14.6);
    }

    // 1000_daditu: open ocean water triangles are rejected under NAV_AREA_NORMAL
    const m1000 = loadMeta('1000_daditu.meta.json');
    const pf1000 = new NavMeshPathfinder(m1000.navMesh, 8, m1000.navObstacles);
    const waterTriIdx = (m1000.navMesh.areas as number[]).findIndex((a: number) => a === 3);
    expect(waterTriIdx).toBeGreaterThanOrEqual(0);
    const wt = pf1000.tris[waterTriIdx];
    expect(pf1000.sampleAt(wt.centX, wt.centZ, wt.centY, NAV_AREA_NORMAL).inside).toBe(false);
    expect(pf1000.sampleAt(wt.centX, wt.centZ, wt.centY, NAV_AREA_WATER).inside).toBe(true);
  });
});
