import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CharacterController } from '../character/CharacterController';
import {
  NavMeshPathfinder,
} from '../character/NavMeshPathfinder';
import { NpcBehaviorRunner } from '../character/NpcBehaviorRunner';
import type { Jyx2NavObstacleMeta, Jyx2SceneMeta } from '../core/types';
import { pickWalkableGroundHit, WuxiaEngine } from '../WuxiaEngine';

function buildFlatNavMesh(minX: number, maxX: number, minZ: number, maxZ: number, step = 2): NavMeshPathfinder {
  const vertices: number[] = [];
  const indices: number[] = [];
  const areas: number[] = [];
  const cols = Math.ceil((maxX - minX) / step);
  const rows = Math.ceil((maxZ - minZ) / step);
  for (let rz = 0; rz <= rows; rz++) {
    for (let cx = 0; cx <= cols; cx++) {
      vertices.push(minX + cx * step, 0, minZ + rz * step);
    }
  }
  const stride = cols + 1;
  for (let rz = 0; rz < rows; rz++) {
    for (let cx = 0; cx < cols; cx++) {
      const a = rz * stride + cx;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
      areas.push(0, 0);
    }
  }
  return new NavMeshPathfinder({ vertices, indices, areas });
}

describe('GitHub #1588 — Portal placeholder ring hidden in explore mode for custom scenes', () => {
  it('uses createInteractProxyRing unconditionally and toggles only the ring mesh by mode', () => {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'src', 'engine', 'WuxiaEngine.ts'), 'utf8');
    expect(src).not.toContain('createPortalMesh()');

    const rings: THREE.Mesh[] = [];
    const create = (mode: 'explore' | 'editor') =>
      (
        WuxiaEngine.prototype as unknown as {
          createInteractProxyRing: (color: number, radius: number) => THREE.Group;
        }
      ).createInteractProxyRing.call({ mode, interactProxyRings: rings }, 0x22d3ee, 1.0);

    const explorePortal = create('explore');
    expect(explorePortal.visible).toBe(true); // root stays true for proximity & raycast picking
    const exploreRing = explorePortal.children.find(
      (c) => (c as THREE.Mesh).geometry?.type === 'RingGeometry'
    );
    expect(exploreRing?.visible).toBe(false);

    const editorPortal = create('editor');
    const editorRing = editorPortal.children.find(
      (c) => (c as THREE.Mesh).geometry?.type === 'RingGeometry'
    );
    expect(editorRing?.visible).toBe(true);
  });
});

describe('GitHub #1585 — NPC behavior pathfinding, obstacle & actor avoidance, and facing', () => {
  it('detours around walls instead of tunneling, yields to player, and ignores unreachable points', () => {
    const nav = buildFlatNavMesh(-8, 8, -8, 8, 2);
    nav.setDynamicObstacles([
      {
        nodePath: 'wall_mid',
        shape: 'box',
        carve: true,
        activeByDefault: true,
        center: [0, 1, 0],
        halfExtents: [0.4, 2, 3.0],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);

    const runner = new NpcBehaviorRunner();
    const npcObj = new THREE.Object3D();
    npcObj.position.set(-4, 0, 0);
    runner.loadSceneNpcs([
      {
        id: 'npc_detour',
        characterId: 'c1',
        position: { x: -4, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
        behavior: {
          enabled: true,
          trigger: 'auto',
          loop: 'once',
          speed: 3.0,
          moveAnimation: 'walk',
          snapToGround: true,
          waypoints: [{ position: { x: 4, y: 0, z: 0 }, rotY: 1.57, waitSec: 0 }],
        },
      },
    ]);

    let enteredWall = false;
    for (let i = 0; i < 200; i++) {
      runner.update(0.05, {
        isPausedGlobally: false,
        isSceneNavReady: true,
        navMesh: nav,
        getEntityObject: () => npcObj,
        getHandle: () => undefined,
        sampleGroundY: () => 0,
      });
      if (Math.abs(npcObj.position.x) < 0.4 && Math.abs(npcObj.position.z) < 3.0) {
        enteredWall = true;
      }
    }
    expect(enteredWall).toBe(false);
    expect(npcObj.position.x).toBeGreaterThan(3.5);
    expect(npcObj.rotation.y).toBeCloseTo(1.57, 2);

    // Yielding when player blocks the corridor
    const blockerObj = new THREE.Object3D();
    blockerObj.position.set(-2, 0, 0);
    const runner2 = new NpcBehaviorRunner();
    runner2.loadSceneNpcs([
      {
        id: 'npc_yield',
        characterId: 'c2',
        position: { x: -2, y: 0, z: 0 },
        rotY: 0,
        interactRadius: 2.5,
        hiddenByDefault: false,
        behavior: {
          enabled: true,
          trigger: 'auto',
          loop: 'once',
          speed: 2.5,
          moveAnimation: 'walk',
          snapToGround: true,
          waypoints: [{ position: { x: 2, y: 0, z: 0 }, waitSec: 0 }],
        },
      },
    ]);
    for (let i = 0; i < 30; i++) {
      runner2.update(0.05, {
        isPausedGlobally: false,
        isSceneNavReady: true,
        navMesh: nav,
        getDynamicActors: () => [{ id: 'player', x: -1.35, y: 0, z: 0, radius: 0.35 }],
        getEntityObject: () => blockerObj,
        getHandle: () => undefined,
      });
      expect(Math.hypot(blockerObj.position.x - -1.35, blockerObj.position.z)).toBeGreaterThan(0.6);
    }

    // Sealed unreachable target stops cleanly without tunneling
    const closedNav = buildFlatNavMesh(-6, 6, -6, 6, 2);
    closedNav.setDynamicObstacles([
      { nodePath: 'box_n', shape: 'box', carve: true, activeByDefault: true, center: [3, 1, 2], halfExtents: [2, 2, 0.4], axisX: [1, 0], axisZ: [0, 1] },
      { nodePath: 'box_s', shape: 'box', carve: true, activeByDefault: true, center: [3, 1, -2], halfExtents: [2, 2, 0.4], axisX: [1, 0], axisZ: [0, 1] },
      { nodePath: 'box_w', shape: 'box', carve: true, activeByDefault: true, center: [1, 1, 0], halfExtents: [0.4, 2, 2.4], axisX: [1, 0], axisZ: [0, 1] },
      { nodePath: 'box_e', shape: 'box', carve: true, activeByDefault: true, center: [5, 1, 0], halfExtents: [0.4, 2, 2.4], axisX: [1, 0], axisZ: [0, 1] },
    ]);
    const trappedObj = new THREE.Object3D();
    trappedObj.position.set(-4, 0, 0);
    const runner3 = new NpcBehaviorRunner();
    runner3.moveTo('npc_unreach', { x: 3, y: 0, z: 0 }, { obj: trappedObj });
    for (let i = 0; i < 60; i++) {
      runner3.update(0.05, {
        isPausedGlobally: false,
        isSceneNavReady: true,
        navMesh: closedNav,
        getEntityObject: () => trappedObj,
        getHandle: () => undefined,
      });
      expect(
        trappedObj.position.x > 1.4 &&
          trappedObj.position.x < 4.6 &&
          Math.abs(trappedObj.position.z) < 1.6
      ).toBe(false);
    }
  });
});

describe('Feedback Row 364 — Ground raycast filtering, off-mesh recovery & real Heluo/Nanxian scenes', () => {
  it('filters canopies, grass details, vertical walls, and elevated roofs in pickWalkableGroundHit', () => {
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    canopy.userData.isNonWalkableSurface = true;
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    grass.userData.isLandscapeDetail = true;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshBasicMaterial());

    const hits: THREE.Intersection[] = [
      { distance: 1, point: new THREE.Vector3(0, 6, 0), object: canopy, face: { normal: new THREE.Vector3(0, 1, 0) } as THREE.Face },
      { distance: 2, point: new THREE.Vector3(0, 0.2, 0), object: grass, face: { normal: new THREE.Vector3(0, 1, 0) } as THREE.Face },
      { distance: 3, point: new THREE.Vector3(0, 1.5, 0), object: wall, face: { normal: new THREE.Vector3(1, 0, 0) } as THREE.Face },
      { distance: 4, point: new THREE.Vector3(0, 5.2, 0), object: roof, face: { normal: new THREE.Vector3(0, 1, 0) } as THREE.Face },
      { distance: 5, point: new THREE.Vector3(0, 0, 0), object: floor, face: { normal: new THREE.Vector3(0, 1, 0) } as THREE.Face },
    ];
    const picked = pickWalkableGroundHit(hits, { playerY: 0 });
    expect(picked?.object).toBe(floor);
  });

  it('recovers from 3cm off-mesh NPC collider band and repaths in CharacterController', () => {
    const nav = buildFlatNavMesh(-6, 6, -6, 6, 2);
    const capsule: Jyx2NavObstacleMeta = {
      nodePath: 'character:npc1',
      shape: 'capsule',
      carve: true,
      activeByDefault: true,
      center: [0, 0.9, 0],
      halfExtents: [0.25, 0.9, 0.25],
      axisX: [1, 0],
      axisZ: [0, 1],
    };
    nav.setCharacterObstacles([capsule]);

    // Player stopped 0.58m from NPC center (inside 0.60m combined radius)
    const start = new THREE.Vector3(0.58, 0, 0);
    expect(nav.sampleAt(start.x, start.z, start.y).inside).toBe(false);
    const escape = nav.findPath(start, new THREE.Vector3(4, 0, 0));
    expect(escape.length).toBeGreaterThan(0);
    expect(escape[escape.length - 1].x).toBeGreaterThan(3.5);

    // CharacterController recovers cleanly when stepping toward a blocked obstacle
    const wg = new THREE.Group();
    const ctrl = new CharacterController(wg);
    ctrl.setNavMesh(nav);
    ctrl.pos.set(-3, 0, 0);
    nav.setDynamicObstacles([
      {
        nodePath: 'mid_pillar',
        shape: 'box',
        carve: true,
        activeByDefault: true,
        center: [0, 1, 0],
        halfExtents: [0.4, 2, 1.5],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);
    ctrl.navigateTo(new THREE.Vector3(3, 0, 0), false);
    for (let i = 0; i < 160; i++) {
      ctrl.update(0.05, i * 0.05, {} as never, 0, false);
    }
    expect(ctrl.pos.x).toBeGreaterThan(2.5);

    // Hold-LMB empty-path protection: when findPath returns [], keep the existing valid path.
    ctrl.navigateTo(new THREE.Vector3(-3, 0, 0), false);
    expect((ctrl as unknown as { waypoints: THREE.Vector3[] }).waypoints.length).toBeGreaterThan(0);
    const findPathSpy = vi.spyOn(nav, 'findPath').mockReturnValueOnce([]);
    try {
      ctrl.navigateTo(new THREE.Vector3(0, 0, 0), false);
      expect((ctrl as unknown as { waypoints: THREE.Vector3[] }).waypoints.length).toBeGreaterThan(0);
    } finally {
      findPathSpy.mockRestore();
    }
  });

  it('navigates cleanly in real 01_heluokezhan and 64_nanxianju with embedded NPC capsules', () => {
    const scenesDir = path.resolve(process.cwd(), 'public', 'assets', 'jyx2-3d', 'scenes', 'jyx2');
    const heluoPath = path.join(scenesDir, '01_heluokezhan.meta.json');
    const nanxianPath = path.join(scenesDir, '64_nanxianju.meta.json');
    expect(fs.existsSync(heluoPath)).toBe(true);
    expect(fs.existsSync(nanxianPath)).toBe(true);

    const heluo = JSON.parse(fs.readFileSync(heluoPath, 'utf8')) as Jyx2SceneMeta;
    const nanxian = JSON.parse(fs.readFileSync(nanxianPath, 'utf8')) as Jyx2SceneMeta;
    expect(heluo.navMesh).toBeTruthy();
    expect(nanxian.navMesh).toBeTruthy();
    if (!heluo.navMesh || !nanxian.navMesh) return;

    const heluoNav = new NavMeshPathfinder(heluo.navMesh, 8, heluo.navObstacles ?? []);
    heluoNav.setCharacterObstacles([
      {
        nodePath: 'character:weixiaobao',
        shape: 'capsule',
        carve: true,
        activeByDefault: true,
        center: [1.225, 5.5 + 0.9, 20.356],
        halfExtents: [0.25, 0.9, 0.25],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
      {
        nodePath: 'character:xiaoer',
        shape: 'capsule',
        carve: true,
        activeByDefault: true,
        center: [12.146, 5.5 + 0.9, 10.674],
        halfExtents: [0.25, 0.9, 0.25],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);

    // Previously severed by Wei Xiaobao inside Tri 830 and leaked behind Cube (2) at x=-16.66
    const heluoPathOut = heluoNav.findPath(
      new THREE.Vector3(-15.43, 5.5, 14.01),
      new THREE.Vector3(12.5, 5.5, 14.0)
    );
    expect(heluoPathOut.length).toBeGreaterThan(0);
    const heluoEnd = heluoPathOut[heluoPathOut.length - 1];
    expect(heluoEnd.x).toBeGreaterThan(8.0);

    // Exiting past Dian Xiao Er must not return []
    const xiaoErEscape = heluoNav.findPath(
      new THREE.Vector3(12.95, 5.5, 10.4),
      new THREE.Vector3(-10, 5.5, 14.0)
    );
    expect(xiaoErEscape.length).toBeGreaterThan(0);

    // Nanxian residence: beside Nanxian must not return [] or freeze
    const nanxianNav = new NavMeshPathfinder(nanxian.navMesh, 8, nanxian.navObstacles ?? []);
    nanxianNav.setCharacterObstacles([
      {
        nodePath: 'character:nanxian',
        shape: 'capsule',
        carve: true,
        activeByDefault: true,
        center: [-4.433, 0.5 + 0.9, 9.072],
        halfExtents: [0.25, 0.9, 0.25],
        axisX: [1, 0],
        axisZ: [0, 1],
      },
    ]);
    const nanxianExit1 = nanxianNav.findPath(
      new THREE.Vector3(-4.0, 0.5, 9.5),
      new THREE.Vector3(-14.0, 0.5, 14.5)
    );
    expect(nanxianExit1.length).toBeGreaterThan(0);
    expect(nanxianExit1[nanxianExit1.length - 1].x).toBeLessThan(-10.0);

    const nanxianExit2 = nanxianNav.findPath(
      new THREE.Vector3(-3.83, 0.5, 8.91),
      new THREE.Vector3(-14.0, 0.5, 14.5)
    );
    expect(nanxianExit2.length).toBeGreaterThan(0);
    expect(nanxianExit2[nanxianExit2.length - 1].x).toBeLessThan(-10.0);
  });
});
