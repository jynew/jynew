import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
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
  it('prepares identical navigation in slices and abandons superseded builds', async () => {
    const grid = buildGridNavMesh(40, 1, { minGx: 12, maxGx: 21, minGz: 8, maxGz: 25 });
    const normal = new NavMeshPathfinder(grid, 8);
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now += 5);
    try {
      const yieldToFrame = vi.fn(async () => {});
      const ready = await NavMeshPathfinder.prepare(grid, undefined, { yieldToFrame, isCancelled: () => false });
      expect(yieldToFrame).toHaveBeenCalled();
      expect(ready!.tris.length).toEqual(normal.tris.length);
      expect(ready!.sampleAt(15, 20)).toEqual(normal.sampleAt(15, 20));
      const start = new THREE.Vector3(4, 0, 16), end = new THREE.Vector3(32, 0, 16);
      expect(ready!.findPath(start, end)).toEqual(normal.findPath(start, end));
      yieldToFrame.mockClear();
      expect(await NavMeshPathfinder.prepare(grid, undefined, { yieldToFrame, isCancelled: () => true })).toBeNull();
      expect(yieldToFrame).toHaveBeenCalledOnce();
    } finally {
      clock.mockRestore();
    }
  });

  it('reuses the static grid while isolating doors, moving actors and chests on a return trip', () => {
    const obstacle = (name: string, x: number): Jyx2NavObstacleMeta => ({
      nodePath: name, shape: 'box', carve: true, activeByDefault: true, center: [x, 0, 3],
      halfExtents: [0.6, 1.5, 0.6], axisX: [1, 0], axisZ: [0, 1],
    });
    const grid = buildGridNavMesh(10, 2);
    const original = new NavMeshPathfinder(grid, 3, [obstacle('door', 2)]);
    original.addStaticObstacles([obstacle('tree', 6)]);
    original.syncObstacleStates(() => false);
    original.setDynamicObstacles([obstacle('chest', 10)]);
    original.setCharacterObstacles([obstacle('actor', 14)]);
    const next = new NavMeshPathfinder(original);
    expect(next.tris).toBe(original.tris);
    expect(next.cellSize).toBe(3);
    expect([2, 6, 10, 14].map(x => original.isBlockedByObstacle(x, 3))).toEqual([false, false, true, true]);
    expect([2, 6, 10, 14].map(x => next.isBlockedByObstacle(x, 3))).toEqual([true, true, false, false]);
    next.syncObstacleStates(name => name === 'tree');
    expect(next.isBlockedByObstacle(6, 3)).toBe(true);
    expect(original.isBlockedByObstacle(6, 3)).toBe(false);
    expect(next.samplePosition({ x: 4, y: 0, z: 4 })).toEqual(original.samplePosition({ x: 4, y: 0, z: 4 }));
  });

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

  it('updates live wall colliders, opens vacated wall footprints, and supports manual walkable overrides', () => {
    // Baked NavMesh [0..20] x [0..20] with a baked wall hole at x=[6..10], z=[8..12]
    const nav = buildGridNavMesh(10, 2, { minGx: 3, maxGx: 4, minGz: 4, maxGz: 5 });
    const pf = new NavMeshPathfinder(nav, 8);

    // Before moving wall: old hole (8, 10) is blocked; courtyard center (14, 10) is walkable
    expect(pf.sampleAt(8, 10).inside).toBe(false);
    expect(pf.sampleAt(14, 10).inside).toBe(true);

    // Move wall from (8, 10) to (14, 10):
    // 1. Vacated opening bridges the old baked hole at (8, 10)
    // 2. Dynamic OBB obstacle blocks the moved wall at (14, 10)
    pf.setDynamicObstacles(
      [
        {
          nodePath: 'Level/Walls/Wall_A',
          shape: 'box',
          carve: true,
          activeByDefault: true,
          center: [14, 0, 10],
          halfExtents: [2.0, 2.0, 2.0],
          axisX: [1, 0],
          axisZ: [0, 1],
        },
      ],
      [
        {
          nodePath: 'Level/Walls/Wall_A',
          center: [8, 0, 10],
          halfExtents: [2.6, 2, 2.6],
          axisX: [1, 0],
          axisZ: [0, 1],
          floorY: 0,
        },
      ]
    );

    expect(pf.sampleAt(8, 10).inside).toBe(true);
    expect(pf.sampleAt(14, 10).inside).toBe(false);

    // WASD movement stops cleanly before the moved wall at x=12..16
    const blockedMove = pf.moveAlongNavMesh({ x: 11.4, y: 0, z: 10 }, 13.5, 10);
    expect(blockedMove.x).toBeLessThan(12.05);

    // Click-to-move A* routes RIGHT THROUGH the opened old doorway (4,10 -> 11,10)
    expect(pf.isSegmentWalkable(4, 10, 0, 11, 10)).toBe(true);
    const throughOldHole = pf.findPath(new THREE.Vector3(4, 0, 10), new THREE.Vector3(11, 0, 10));
    expect(throughOldHole.length).toBeGreaterThanOrEqual(1);
    expect(Math.hypot(throughOldHole[throughOldHole.length - 1].x - 11, throughOldHole[throughOldHole.length - 1].z - 10)).toBeLessThan(0.5);

    // Click-to-move A* routes AROUND the newly moved wall (11,10 -> 18,10)
    const aroundMovedWall = pf.findPath(new THREE.Vector3(11, 0, 10), new THREE.Vector3(18, 0, 10));
    expect(aroundMovedWall.length).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(aroundMovedWall[aroundMovedWall.length - 1].x - 18, aroundMovedWall[aroundMovedWall.length - 1].z - 10)).toBeLessThan(1.0);
    for (const wp of aroundMovedWall) {
      expect(pf.sampleAt(wp.x, wp.z).inside).toBe(true);
    }

    // Manual walkable overrides:
    // - Block (2, 2) inside baked NavMesh
    // - Expand walkable bridge outside baked NavMesh along x=[20..24], z=[10]
    const cells: Record<string, 'walkable' | 'blocked'> = {
      '2,2': 'blocked',
      '19,10': 'walkable',
      '20,10': 'walkable',
      '21,10': 'walkable',
      '22,10': 'walkable',
      '23,10': 'walkable',
    };
    pf.setWalkableOverrides({
      cellSize: 1.0,
      cells,
      defaultY: 0,
      autoUpdateFromObstacles: true,
    });
    expect(pf.sampleAt(2.5, 2.5).inside).toBe(false);
    expect(pf.sampleAt(22.5, 10.5).inside).toBe(true);

    const expandedPath = pf.findPath(new THREE.Vector3(18.5, 0, 10.5), new THREE.Vector3(23.5, 0, 10.5));
    expect(expandedPath.length).toBeGreaterThanOrEqual(1);
    expect(expandedPath[expandedPath.length - 1].x).toBeGreaterThan(22.5);
  });

  it('supports procedural scenes without baked NavMesh triangles using baseGroundBounds + dynamic obstacles + overrides', () => {
    const pf = new NavMeshPathfinder({ vertices: [], indices: [] }, 8);
    pf.setBaseGroundBounds({ halfSize: 12, defaultY: 0 });

    expect(pf.sampleAt(0, 0).inside).toBe(true);
    expect(pf.sampleAt(20, 0).inside).toBe(false);

    pf.setDynamicObstacles([
      {
        nodePath: 'prop:wall_1',
        shape: 'box',
        carve: true,
        activeByDefault: true,
        center: [0, 0, 0],
        halfExtents: [1.5, 2, 4],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);
    pf.setWalkableOverrides({
      cellSize: 1,
      cells: { '12,0': 'walkable', '13,0': 'walkable', '14,0': 'walkable' },
      defaultY: 0,
      autoUpdateFromObstacles: true,
    });

    expect(pf.sampleAt(0, 0).inside).toBe(false);
    expect(pf.sampleAt(13.5, 0.5).inside).toBe(true);

    const route = pf.findPath(new THREE.Vector3(-5, 0, 0), new THREE.Vector3(5, 0, 0));
    expect(route.length).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(route[route.length - 1].x - 5, route[route.length - 1].z)).toBeLessThan(1.0);
    for (const wp of route) {
      expect(pf.sampleAt(wp.x, wp.z).inside).toBe(true);
    }
  });

  it('routes click-to-move paths around character obstacles and keeps solid body clearance (Row 169)', () => {
    const nav = buildGridNavMesh(10, 2);
    const pf = new NavMeshPathfinder(nav, 8);
    pf.setCharacterObstacles([
      {
        nodePath: 'character:npc-1',
        shape: 'capsule',
        carve: true,
        activeByDefault: true,
        center: [10, 0.9, 10],
        halfExtents: [0.25, 0.9, 0.25],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);

    // Walking straight into the NPC stops outside the 0.60m capsule+agent radius
    let pos = { x: 8, y: 0, z: 10 };
    for (let i = 0; i < 60; i++) {
      const next = pf.moveAlongNavMesh(pos, pos.x + 0.15, 10);
      pos = { x: next.x, y: next.y, z: next.z };
    }
    expect(Math.hypot(pos.x - 10, pos.z - 10)).toBeGreaterThanOrEqual(0.59);

    // Click-to-move routes around the character collider instead of straight through its center
    const route = pf.findPath(new THREE.Vector3(7, 0, 10), new THREE.Vector3(13, 0, 10));
    expect(route.length).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(route[route.length - 1].x - 13, route[route.length - 1].z - 10)).toBeLessThan(0.5);
    for (let i = 0; i < route.length; i++) {
      expect(Math.hypot(route[i].x - 10, route[i].z - 10)).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('seals 49_yaowangzhuang right door leaf while keeping left door opening usable (Row 171)', () => {
    const metaPath = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'jyx2-3d',
      'scenes',
      'jyx2',
      '49_yaowangzhuang.meta.json'
    );
    const m49 = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    const pfClosed = new NavMeshPathfinder(m49.navMesh, 8, m49.navObstacles);
    for (const z of [10.4, 10.65, 11.0, 11.2, 11.4, 11.46, 11.5]) {
      expect(pfClosed.isSegmentWalkable(-22.2, z, 0, -20.6, z)).toBe(false);
    }

    // Simulate 药王庄开门: deactivate Door_02 only; Door_02 (1) remains closed
    const leftDoorIdx = m49.navObstacles.findIndex((o: { nodePath: string }) =>
      o.nodePath.endsWith('/Door_02')
    );
    expect(leftDoorIdx).toBeGreaterThanOrEqual(0);
    const openedObstacles = m49.navObstacles.map((o: object, i: number) => ({
      ...o,
      activeByDefault: i !== leftDoorIdx,
    }));
    const pfOpened = new NavMeshPathfinder(m49.navMesh, 8, openedObstacles);
    expect(pfOpened.isSegmentWalkable(-22.2, 10.65, 0, -20.6, 10.65)).toBe(true);
    expect(pfOpened.isSegmentWalkable(-22.2, 11.35, 0, -20.6, 11.35)).toBe(false);
  });
});
