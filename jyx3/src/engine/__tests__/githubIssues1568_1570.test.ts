import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  eulerDegToQuat,
  quatToEulerDeg,
} from '../../core/presets/classicWuxia/jyx2WeaponTypes';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../../core/mod/modProjectFormat';
import {
  EventNodeTypeSchema,
  NpcBehaviorSchema,
  SceneNpcSchema,
} from '../../core/schema/modSchema';
import { createBlankMod } from '../../data/blankMod';
import { NpcBehaviorRunner } from '../character/NpcBehaviorRunner';
import { collectModelAttachNodes } from '../character/WeaponMountManager';
import type { AnimatedCharacterHandle } from '../core/types';

describe('Batch 3B-2: GitHub Issues #1568 & #1570', () => {
  it('#1568: round-trips Euler degrees <-> quaternion and discovers bones + empty sockets', () => {
    const cases: Array<[number, number, number]> = [
      [0, 0, 0],
      [90, 0, 0],
      [0, 45, -30],
      [-25, 60, 15],
    ];
    for (const [rx, ry, rz] of cases) {
      const q = eulerDegToQuat(rx, ry, rz);
      expect(Math.hypot(q[0], q[1], q[2], q[3])).toBeCloseTo(1, 5);
      const back = quatToEulerDeg(q);
      expect(back[0]).toBeCloseTo(rx, 0);
      expect(back[1]).toBeCloseTo(ry, 0);
      expect(back[2]).toBeCloseTo(rz, 0);
    }

    const root = new THREE.Group();
    const hand = new THREE.Bone();
    hand.name = 'RightHand';
    root.add(hand);

    const finger = new THREE.Bone();
    finger.name = 'RightHandIndex1';
    hand.add(finger);

    const socket = new THREE.Object3D();
    socket.name = 'WeaponSocket_R';
    hand.add(socket);

    const plainEmpty = new THREE.Object3D();
    plainEmpty.name = 'HelperNull';
    root.add(plainEmpty);

    const bodyMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    bodyMesh.name = 'BodyMesh';
    root.add(bodyMesh);

    const nodes = collectModelAttachNodes(root);
    const byName = new Map(nodes.map((n) => [n.name, n]));

    expect(byName.get('RightHand')?.kind).toBe('bone');
    expect(byName.get('RightHand')?.recommended).toBe(true);
    expect(byName.get('RightHandIndex1')?.recommended).toBe(false);
    expect(byName.get('WeaponSocket_R')?.kind).toBe('empty');
    expect(byName.get('WeaponSocket_R')?.recommended).toBe(true);
    expect(byName.get('HelperNull')?.kind).toBe('empty');
    expect(byName.get('HelperNull')?.recommended).toBe(false);
    expect(byName.get('BodyMesh')?.kind).toBe('mesh');
  });

  it('#1570: validates NpcBehaviorSchema + npcBehavior event node and round-trips mod project', () => {
    expect(EventNodeTypeSchema.options).toContain('npcBehavior');
    const behavior = NpcBehaviorSchema.parse({
      enabled: true,
      trigger: 'auto',
      loop: 'pingpong',
      speed: 3.0,
      moveAnimation: 'run',
      arriveAnimation: 'idle',
      snapToGround: true,
      waypoints: [
        { position: { x: 4, y: 0, z: 0 }, waitSec: 1.0 },
        { position: { x: 8, y: 0, z: 2 }, waitSec: 0.5 },
      ],
    });
    const npc = SceneNpcSchema.parse({
      id: 'npc_patrol',
      characterId: 'char_1',
      position: { x: 0, y: 0, z: 0 },
      rotY: 0,
      behavior,
    });
    expect(npc.behavior?.waypoints.length).toBe(2);

    const mod = createBlankMod();
    mod.scenes[0].npcs = [npc];
    const files = serializeModToProjectFiles(mod);
    const rt = deserializeProjectFilesToMod(files);
    expect(rt.ok).toBe(true);
    if (rt.ok) {
      expect(rt.mod.scenes[0].npcs[0].behavior?.loop).toBe('pingpong');
      expect(rt.mod.scenes[0].npcs[0].behavior?.speed).toBe(3.0);
    }
  });

  it('#1570: NpcBehaviorRunner moves smoothly, switches animations only on transitions, and handles patrol/event/pause', () => {
    const obj = new THREE.Object3D();
    obj.position.set(0, 0, 0);
    obj.rotation.y = 0;

    const animCalls: string[] = [];
    const handle = {
      setIdleAnimation: vi.fn((name?: string) => {
        if (name) animCalls.push(name);
      }),
    } as unknown as AnimatedCharacterHandle;

    const runner = new NpcBehaviorRunner();
    runner.loadSceneNpcs([
      SceneNpcSchema.parse({
        id: 'guard',
        characterId: 'c1',
        position: { x: 0, y: 0, z: 0 },
        rotY: 0,
        idleAnimation: 'idle',
        behavior: {
          enabled: true,
          trigger: 'event',
          loop: 'once',
          speed: 2.0,
          moveAnimation: 'walk',
          arriveAnimation: 'sit',
          snapToGround: true,
          waypoints: [{ position: { x: 1.0, y: 0, z: 0 }, waitSec: 0.2 }],
        },
      }),
    ]);

    const ctx = {
      isPausedGlobally: false,
      getEntityObject: (id: string) => (id === 'guard' ? obj : undefined),
      getHandle: (id: string) => (id === 'guard' ? handle : undefined),
      sampleGroundY: (_x: number, _y: number, _z: number) => 0.5,
    };

    // Event-triggered stays still until start()
    runner.update(0.1, ctx);
    expect(obj.position.x).toBe(0);
    expect(animCalls.length).toBe(0);

    // Start moving
    expect(runner.start('guard', handle)).toBe(true);
    expect(animCalls).toEqual(['walk']);

    // Partial movement (0.1s at 2 m/s = 0.2m) — animation must NOT be re-triggered every frame
    runner.update(0.1, ctx);
    expect(obj.position.x).toBeCloseTo(0.2, 3);
    expect(obj.position.y).toBeCloseTo(0.5, 3);
    expect(obj.rotation.y).toBeGreaterThan(0); // turning toward +X
    expect(animCalls).toEqual(['walk']);

    // Pause stops motion
    expect(runner.pause('guard')).toBe(true);
    runner.update(0.1, ctx);
    expect(obj.position.x).toBeCloseTo(0.2, 3);
    expect(runner.resume('guard')).toBe(true);

    // Walk to arrival (0.5s total reaches x=1.0)
    for (let i = 0; i < 6; i++) runner.update(0.08, ctx);
    expect(obj.position.x).toBeCloseTo(1.0, 2);
    expect(animCalls).toEqual(['walk', 'sit']);

    // Single-waypoint loop patrols between origin and waypoint 0
    runner.loadSceneNpcs([
      SceneNpcSchema.parse({
        id: 'patrol',
        characterId: 'c1',
        position: { x: 0, y: 0, z: 0 },
        rotY: 0,
        behavior: {
          enabled: true,
          trigger: 'auto',
          loop: 'loop',
          speed: 10,
          moveAnimation: 'run',
          snapToGround: false,
          waypoints: [{ position: { x: 0.5, y: 0, z: 0 }, waitSec: 0 }],
        },
      }),
    ]);
    obj.position.set(0, 0, 0);
    const pCtx = {
      isPausedGlobally: false,
      getEntityObject: (id: string) => (id === 'patrol' ? obj : undefined),
      getHandle: () => undefined,
    };
    runner.update(0.08, pCtx); // arrives at (0.5,0,0), targets origin (0,0,0)
    expect(obj.position.x).toBeCloseTo(0.5, 3);
    runner.update(0.08, pCtx); // arrives back at origin (0,0,0)
    expect(obj.position.x).toBeCloseTo(0, 3);
  });
});
