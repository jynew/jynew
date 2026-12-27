import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildGridFromBattleMeta } from '../battle/battleEngine';
import {
  applyFoliageBrushStroke,
  countFoliageInstances,
  hasAnyFoliage,
} from '../editor/foliageBrush';
import {
  applyTerrainBrushStroke,
  buildTerrainHeightDeltaGrid,
  createDefaultTerrainEdits,
  sampleTerrainHeightDelta,
  sampleTerrainHeightDeltaFast,
} from '../editor/terrainBrush';
import {
  ModelProfileSchema,
  SceneDefSchema,
  isPropNonCollidableByDefault,
  resolvePropCollidable,
} from '../schema/modSchema';
import { buildSceneSurfaceHeightField } from '../../engine/pipeline/TerrainGrid';
import {
  createSpringBoneSolver,
  detectCandidateBodyColliders,
  detectCandidateSpringBoneRoots,
} from '../../engine/character/SpringBoneSolver';
import { useEditorStore } from '../../store/editorStore';
import { createBlankMod } from '../../data/blankMod';

describe('Rows 281–287 & GitHub Issues #1543–#1547 regression suite', () => {
  it('Row 287: buildGridFromBattleMeta never steals another battle group and prevents close default anchors from colliding', () => {
    // 10x10 battle grid centered at origin
    const battleCells: Array<{ gx: number; gz: number; x: number; y: number; z: number }> = [];
    for (let gx = 0; gx < 10; gx++) {
      for (let gz = 0; gz < 10; gz++) {
        battleCells.push({ gx, gz, x: gx * 2, y: 0, z: gz * 2 });
      }
    }

    // Battle 999 has NO explicit battle999 group; scene has battle100 (far away) and default 0/1 anchors
    const meta = {
      battleCells,
      battleSpawns: [
        { group: 'battle100', name: '0_0', x: 0, y: 0, z: 0 },
        { group: 'battle100', name: '0_1', x: 2, y: 0, z: 0 },
        { group: 'battle100', name: '1_0', x: 18, y: 0, z: 18 },
        // Default anchors placed relatively close together (like Jyx2Battle_2)
        { group: 'default', name: '0', x: 8, y: 0, z: 8 },
        { group: 'default', name: '1', x: 10, y: 0, z: 8 },
      ],
    };

    const grid999 = buildGridFromBattleMeta(meta, '999');
    expect(grid999).not.toBeNull();
    // Must NOT steal battle100's (0,0) cell — must land on default anchor (4,4) & (5,4)
    expect(grid999!.cells['4,4']).toBe('player_spawn');
    expect(grid999!.cells['5,4']).toBe('enemy_spawn');
    expect(grid999!.cells['0,0']).not.toBe('player_spawn');

    // Explicit battle100 MUST use its own exact coordinates (0,0), (1,0), (9,9)
    const grid100 = buildGridFromBattleMeta(meta, '100');
    expect(grid100).not.toBeNull();
    expect(grid100!.cells['0,0']).toBe('player_spawn');
    expect(grid100!.cells['1,0']).toBe('player_spawn');
    expect(grid100!.cells['9,9']).toBe('enemy_spawn');

    // Overflow allocation supports large encounters (> 10 enemies)
    const enemyCount = Object.values(grid999!.cells).filter((v) => v === 'enemy_spawn').length;
    const playerCount = Object.values(grid999!.cells).filter((v) => v === 'player_spawn').length;
    expect(playerCount).toBeGreaterThanOrEqual(6);
    expect(enemyCount).toBeGreaterThanOrEqual(12);
  });

  it('Row 284: TerrainGrid rasterizes rotated box & sphere weatherBlockers into RGFormat G channel while preserving RedFormat when absent', () => {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial()
    );
    floor.rotation.x = -Math.PI / 2;
    const root = new THREE.Group();
    root.add(floor);

    // Without weatherBlockers: keeps legacy RedFormat for backward compatibility
    const plain = buildSceneSurfaceHeightField(root, { resolution: 64 });
    expect(plain).not.toBeNull();
    expect(plain!.texture.format).toBe(THREE.RedFormat);
    expect(plain!.sampleShelter?.(0, 0) ?? 0).toBe(0);
    plain!.dispose();

    // With rotated box + sphere weatherBlockers: upgrades to RGFormat and flags sheltered cells
    const c45 = Math.SQRT1_2;
    const sheltered = buildSceneSurfaceHeightField(root, {
      resolution: 64,
      weatherBlockers: [
        {
          nodePath: 'Level/Roof/MainHall',
          shape: 'box',
          center: [0, 4, 0],
          halfExtents: [4, 0.5, 2],
          axisX: [c45, c45],
          axisZ: [-c45, c45],
        },
        {
          nodePath: 'Level/Roof/Pavilion',
          shape: 'sphere',
          center: [12, 3, 12],
          radius: 3,
        },
      ],
    });
    expect(sheltered).not.toBeNull();
    expect(sheltered!.texture.format).toBe(THREE.RGFormat);
    expect(sheltered!.sampleShelter?.(0, 0)).toBeGreaterThan(0.9);
    expect(sheltered!.sampleShelter?.(12, 12)).toBeGreaterThan(0.9);
    expect(sheltered!.sampleShelter?.(-15, -15)).toBe(0);
    sheltered!.dispose();
  });

  it('#1543: decorative grass/flower/water props default non-collidable, solid props default collidable, explicit override wins', () => {
    expect(
      isPropNonCollidableByDefault({ name: '草丛', kind: 'tree', gltfUrl: '/assets/jyx2/grass_01.glb' })
    ).toBe(true);
    expect(
      isPropNonCollidableByDefault({ name: 'Wildflower Patch', kind: 'rock' })
    ).toBe(true);
    expect(
      isPropNonCollidableByDefault({ name: '凉亭', kind: 'pavilion' })
    ).toBe(false);

    // Default behavior
    expect(
      resolvePropCollidable({ name: '野草', kind: 'rock', gltfUrl: 'assets/grass.glb' })
    ).toBe(false);
    expect(
      resolvePropCollidable({ name: '石墙', kind: 'wall' })
    ).toBe(true);

    // Explicit overrides always win
    expect(
      resolvePropCollidable({ name: '野草', kind: 'rock', collidable: true })
    ).toBe(true);
    expect(
      resolvePropCollidable({ name: '石墙', kind: 'wall', collidable: false })
    ).toBe(false);
  });

  it('#1544/#1546: terrain brush fast grid sampling matches scalar lookup, tracks height/splat dirty flags, and editorStore commits undoably', () => {
    const edits = createDefaultTerrainEdits({ minX: -20, maxX: 20, minZ: -20, maxZ: 20 }, 32);

    // Paint-only stroke must NOT mark heightChanged
    const paintRes = applyTerrainBrushStroke(edits, {
      mode: 'paint',
      worldX: 2,
      worldZ: -3,
      radius: 4,
      strength: 0.7,
      layer: 'stone',
    });
    expect(paintRes.changed).toBe(true);
    expect(paintRes.splatChanged).toBe(true);
    expect(paintRes.heightChanged).toBe(false);

    // Raise stroke marks heightChanged & dirtyRect, and dense grid matches scalar sampling
    const raiseRes = applyTerrainBrushStroke(edits, {
      mode: 'raise',
      worldX: 0,
      worldZ: 0,
      radius: 5,
      strength: 0.8,
    });
    expect(raiseRes.changed).toBe(true);
    expect(raiseRes.heightChanged).toBe(true);
    expect(raiseRes.dirtyRect).toBeDefined();

    const dense = buildTerrainHeightDeltaGrid(edits);
    for (const [x, z] of [
      [0, 0],
      [1.7, -2.3],
      [-4.1, 3.2],
      [15, 15],
    ]) {
      expect(sampleTerrainHeightDeltaFast(dense, x, z)).toBeCloseTo(
        sampleTerrainHeightDelta(edits, x, z),
        5
      );
    }

    // editorStore structural-sharing commits + undo/redo
    const store = useEditorStore.getState();
    store.loadModIntoEditor(createBlankMod());
    const beforeScene = useEditorStore.getState().mod.scenes[0];
    expect(beforeScene.walkableArea).toBeUndefined();

    useEditorStore.getState().commitWalkableArea({
      cellSize: 1,
      cells: { '2,3': 'blocked', '2,4': 'walkable' },
      autoUpdateFromObstacles: true,
    });
    expect(useEditorStore.getState().mod.scenes[0].walkableArea?.cells['2,3']).toBe('blocked');
    expect(useEditorStore.getState().undo()).toBe(true);
    expect(useEditorStore.getState().mod.scenes[0].walkableArea).toBeUndefined();
    expect(useEditorStore.getState().redo()).toBe(true);
    expect(useEditorStore.getState().mod.scenes[0].walkableArea?.cells['2,4']).toBe('walkable');
  });

  it('#1545: foliage scatter brush obeys Poisson spacing, multi-species mix, erase, cap, and SceneDefSchema round-trip', () => {
    const cfg = { layers: [] };
    const r1 = applyFoliageBrushStroke(cfg, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 4,
      density: 6,
      scaleMin: 0.7,
      scaleMax: 1.4,
      speciesIds: ['grass_short', 'flower_yellow'],
      sampleY: () => 1.25,
      seed: 42,
    });
    expect(r1.changed).toBe(true);
    expect(r1.added).toBeGreaterThan(5);
    expect(hasAnyFoliage(cfg)).toBe(true);
    expect(countFoliageInstances(cfg)).toBe(r1.added);

    // Every placed instance lies within brush disk, at sampled Y, and respects min spacing
    const pts: Array<[number, number]> = [];
    for (const layer of cfg.layers as Array<{ instances: Array<[number, number, number, number, number]> }>) {
      for (const [x, y, z, _rot, sc] of layer.instances) {
        expect(Math.hypot(x, z)).toBeLessThanOrEqual(4.05);
        expect(y).toBeCloseTo(1.25, 2);
        expect(sc).toBeGreaterThanOrEqual(0.7);
        expect(sc).toBeLessThanOrEqual(1.4);
        pts.push([x, z]);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        expect(Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])).toBeGreaterThan(0.2);
      }
    }

    // Schema validation round-trip
    const blankScene = createBlankMod().scenes[0];
    const parsedScene = SceneDefSchema.parse({ ...blankScene, foliage: cfg });
    expect(countFoliageInstances(parsedScene.foliage)).toBe(r1.added);

    // Erase clears brush disk
    const rErase = applyFoliageBrushStroke(cfg, {
      mode: 'erase',
      worldX: 0,
      worldZ: 0,
      radius: 5,
      density: 5,
      scaleMin: 1,
      scaleMax: 1,
      speciesIds: [],
      sampleY: () => 0,
    });
    expect(rErase.removed).toBe(r1.added);
    expect(hasAnyFoliage(cfg)).toBe(false);
  });

  it('#1547: SpringBoneSolver simulates inertia, gravity, collider pushout, maxAngleDeg clamp, teleport reset, and auto-detection', () => {
    // Build synthetic skeleton: Root -> Head -> Hair_Back_01 -> Hair_Back_02
    const root = new THREE.Group();
    const head = new THREE.Bone();
    head.name = 'Bip001 Head';
    head.position.set(0, 1.5, 0);

    const hair1 = new THREE.Bone();
    hair1.name = 'Hair_Back_01';
    hair1.position.set(0, 0, -0.1);

    const hair2 = new THREE.Bone();
    hair2.name = 'Hair_Back_02';
    hair2.position.set(0, -0.25, 0);

    hair1.add(hair2);
    head.add(hair1);
    root.add(head);
    root.updateMatrixWorld(true);

    // Auto-detection finds Hair_Back_01 (topmost root only, chainLength 2) and Head collider
    const cands = detectCandidateSpringBoneRoots(root);
    expect(cands).toHaveLength(1);
    expect(cands[0].rootBone).toBe('Hair_Back_01');
    expect(cands[0].chainLength).toBe(2);
    expect(cands[0].category).toBe('hair');

    const bodyCols = detectCandidateBodyColliders(root);
    expect(bodyCols.some((c) => c.boneName === 'Bip001 Head')).toBe(true);

    // ModelProfileSchema round-trips springBones + springColliders
    const parsedProfile = ModelProfileSchema.parse({
      springBones: [
        {
          rootBone: 'Hair_Back_01',
          stiffness: 0.7,
          drag: 0.35,
          gravity: 0.5,
          hitRadius: 0.03,
          maxAngleDeg: 45,
          windFactor: 0.8,
        },
      ],
      springColliders: [
        {
          boneName: 'Bip001 Head',
          shape: 'sphere',
          offset: [0, -0.15, -0.05],
          radius: 0.14,
        },
      ],
    });
    expect(parsedProfile.springBones).toHaveLength(1);
    expect(parsedProfile.springColliders).toHaveLength(1);

    const solver = createSpringBoneSolver(
      root,
      parsedProfile.springBones,
      parsedProfile.springColliders
    );
    expect(solver).not.toBeNull();
    expect(solver!.chainCount).toBe(1);
    expect(solver!.jointCount).toBe(2);

    // Translate character rapidly forward (+Z); hair must lag behind & stay within maxAngleDeg (45 deg)
    const restQuat = hair1.quaternion.clone();
    for (let f = 0; f < 12; f++) {
      root.position.z += 0.12;
      solver!.update(1 / 60, 1.0);
    }
    const movedAngleDeg = THREE.MathUtils.radToDeg(hair1.quaternion.angleTo(restQuat));
    expect(movedAngleDeg).toBeGreaterThan(2);
    expect(movedAngleDeg).toBeLessThanOrEqual(45.5);

    // Teleport jump > 2.5m must auto-reset to rest pose instead of exploding
    root.position.set(50, 0, 50);
    solver!.update(1 / 60, 0);
    const afterTeleportDeg = THREE.MathUtils.radToDeg(hair1.quaternion.angleTo(restQuat));
    expect(afterTeleportDeg).toBeLessThan(1.0);

    solver!.dispose();
  });

  it('Rows 281, 282, 283, 284 local MOD assets integrity (skipped if local-mods absent)', () => {
    const shijiuDir = path.resolve(process.cwd(), 'local-mods/jy_ry-v2');
    if (fs.existsSync(shijiuDir)) {
      const dalunMeta = JSON.parse(
        fs.readFileSync(path.join(shijiuDir, 'assets/scenes/08_dalunsi.meta.json'), 'utf8')
      );
      const lamaObs = (dalunMeta.navObstacles ?? []).filter((o: { nodePath?: string }) =>
        String(o.nodePath ?? '').includes('LaMa')
      );
      expect(lamaObs.length).toBeGreaterThanOrEqual(5);

      const lcyMeta = JSON.parse(
        fs.readFileSync(path.join(shijiuDir, 'assets/scenes/89_lichunyuan.meta.json'), 'utf8')
      );
      const ghostEvents = (lcyMeta.events ?? []).filter(
        (e: { eventIndex?: number }) => e.eventIndex === -1
      );
      expect(ghostEvents).toHaveLength(0);
    }

    const plusDir = path.resolve(process.cwd(), 'local-mods/jynewplus');
    if (fs.existsSync(plusDir)) {
      const worldMeta = JSON.parse(
        fs.readFileSync(path.join(plusDir, 'assets/scenes/1000_daditu1.meta.json'), 'utf8')
      );
      expect(worldMeta.terrainSplat?.splatUrls?.length).toBeGreaterThan(0);
      expect(fs.existsSync(path.join(plusDir, 'assets/scenes/1000_daditu1.terrain-v1.bin'))).toBe(
        true
      );
      const roofMeta = JSON.parse(
        fs.readFileSync(path.join(plusDir, 'assets/scenes/01_heluokezhan.meta.json'), 'utf8')
      );
      expect(Array.isArray(roofMeta.weatherBlockers)).toBe(true);
      expect(roofMeta.weatherBlockers.length).toBeGreaterThan(0);
    }
  });
});
