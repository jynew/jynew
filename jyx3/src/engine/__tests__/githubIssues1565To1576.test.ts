import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { cloneTerrainEdits } from '../../core/editor/terrainBrush';
import type { TerrainEditConfig } from '../../core/schema/modSchema';
import {
  DONOR_WORLD_TPOSE,
  HUMANOID_BONE_KEYS,
  applyCustomBoneMappingToSkeleton,
  autoDetectHumanoidBoneMap,
  computeCalibratedTPose,
  deleteCustomBoneMappingPreset,
  loadCustomBoneMappingPresets,
  parseCustomBoneMappingText,
  saveCustomBoneMappingPreset,
} from '../character/HumanoidRetargeter';
import { installSoftShadowEdgeFade } from '../pipeline/EnvironmentRig';
import { FoliageScatterSystem } from '../pipeline/FoliageScatterSystem';
import fs from 'node:fs';
import path from 'node:path';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GitHub Issues #1565, #1567, #1573, #1574, #1575, #1576', () => {
  it('#1576: cloneTerrainEdits deeply clones mutable maps and preserves optional layers', () => {
    const src: TerrainEditConfig = {
      gridSize: 32,
      bounds: { minX: -10, maxX: 10, minZ: -12, maxZ: 12 },
      heightDeltas: { '1,2': 0.5 },
      splatWeights: { '1,2': { grass: 0.7, dirt: 0.3 } },
      tileRepeat: 8,
      layerTextures: { grass: '/assets/grass.png' },
      customLayers: [{ id: 'moss', label: 'Moss', swatch: '#4a7043', textureUrl: '/assets/moss.png' }],
    };

    const copy = cloneTerrainEdits(src);
    expect(copy).toEqual(src);

    copy.bounds!.minX = -99;
    copy.heightDeltas['1,2'] = 42;
    copy.splatWeights['1,2'].grass = 0;
    copy.layerTextures!.grass = '/other.png';
    copy.customLayers![0].label = 'Mutated';

    expect(src.bounds!.minX).toBe(-10);
    expect(src.heightDeltas['1,2']).toBe(0.5);
    expect(src.splatWeights['1,2'].grass).toBe(0.7);
    expect(src.layerTextures!.grass).toBe('/assets/grass.png');
    expect(src.customLayers![0].label).toBe('Moss');
  });

  it('#1574: getTerrainTexture uses deterministic PRNG and 3x3 toroidal wrapping instead of linear modulo stripes', () => {
    const texSource = fs.readFileSync(
      path.resolve(__dirname, '../wuxiaTextures.ts'),
      'utf8'
    );
    expect(texSource).not.toContain('(i * 73) % 512');
    expect(texSource).not.toContain('(i * 137) % 512');
    expect(texSource).toContain('0x6d2b79f5');
    expect(texSource).toContain('xOffsets');
    expect(texSource).toContain('yOffsets');
  });

  it('#1573: FoliageScatterSystem.pickInstance hits instance root via raycast and honors maxDistance', () => {
    const sys = new FoliageScatterSystem();
    sys.sync({
      layers: [
        {
          speciesId: 'wild_grass',
          instances: [
            [2, 0, 3, 2, 0],
            [12, 0, 3, 2, 0],
          ],
        },
      ],
    });

    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(2, 5, 3),
      new THREE.Vector3(0, -1, 0)
    );
    const hit = sys.pickInstance(raycaster, 20);
    expect(hit).not.toBeNull();
    expect(hit!.speciesId).toBe('wild_grass');
    expect(hit!.instanceIndex).toBe(0);
    expect(hit!.x).toBe(2);
    expect(hit!.y).toBe(0);
    expect(hit!.z).toBe(3);

    // Miss outside instances
    const missRay = new THREE.Raycaster(
      new THREE.Vector3(-30, 5, -30),
      new THREE.Vector3(0, -1, 0)
    );
    expect(sys.pickInstance(missRay, 20)).toBeNull();

    // Clamped by maxDistance
    expect(sys.pickInstance(raycaster, 1)).toBeNull();

    sys.dispose();
  });

  it('#1575: installSoftShadowEdgeFade patches shadowmap_pars_fragment idempotently', () => {
    installSoftShadowEdgeFade();
    const afterFirst = THREE.ShaderChunk.shadowmap_pars_fragment;
    expect(afterFirst).toContain('jyxEdgeFade');
    expect(afterFirst).toContain('smoothstep( 0.0, 0.14, min( jyxEdgeDist.x, jyxEdgeDist.y ) )');
    const occurrences = (afterFirst.match(/jyxEdgeFade/g) ?? []).length;

    installSoftShadowEdgeFade();
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(afterFirst);
    expect((THREE.ShaderChunk.shadowmap_pars_fragment.match(/jyxEdgeFade/g) ?? []).length).toBe(
      occurrences
    );
  });

  it('#1567: DONOR_WORLD_TPOSE uses calibrated flat feet and computeCalibratedTPose preserves foot orientation', () => {
    expect(DONOR_WORLD_TPOSE.leftFoot).toEqual([-0.045888, 0.431297, 0.900774, -0.021972]);
    expect(DONOR_WORLD_TPOSE.rightFoot).toEqual([0.045917, 0.426333, 0.90314, 0.021675]);

    const root = new THREE.Group();
    const makeBone = (name: string, parent: THREE.Object3D, pos: [number, number, number]) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(...pos);
      parent.add(b);
      return b;
    };

    const hips = makeBone('Hips', root, [0, 1.0, 0]);
    const spine = makeBone('Spine', hips, [0, 0.2, 0]);
    makeBone('Head', spine, [0, 0.5, 0]);

    const lUpperLeg = makeBone('LeftUpLeg', hips, [0.1, 0, 0]);
    const lLowerLeg = makeBone('LeftLeg', lUpperLeg, [0, -0.45, 0]);
    const lFoot = makeBone('LeftFoot', lLowerLeg, [0, -0.45, 0]);
    lFoot.quaternion.setFromEuler(new THREE.Euler(0.12, 0.08, -0.04));
    const lToes = makeBone('LeftToeBase', lFoot, [0, 0, 0.16]);

    // Give upper leg a tilted rest pose so leg alignment actually rotates the parent chain.
    lUpperLeg.quaternion.setFromEuler(new THREE.Euler(0, 0, -0.25));
    root.updateMatrixWorld(true);

    const restFootWorldQ = lFoot.getWorldQuaternion(new THREE.Quaternion()).normalize();
    const restToesWorldQ = lToes.getWorldQuaternion(new THREE.Quaternion()).normalize();

    const calibrated = computeCalibratedTPose(root, {
      enabled: true,
      autoAlignTPose: true,
      boneMap: {
        hips: 'Hips',
        spine: 'Spine',
        head: 'Head',
        leftUpperLeg: 'LeftUpLeg',
        leftLowerLeg: 'LeftLeg',
        leftFoot: 'LeftFoot',
        leftToes: 'LeftToeBase',
      },
    });

    expect(calibrated.targetWorldTPose.leftFoot).toBeDefined();
    expect(calibrated.targetWorldTPose.leftFoot!.angleTo(restFootWorldQ)).toBeLessThan(1e-4);
    expect(calibrated.targetWorldTPose.leftToes).toBeDefined();
    expect(calibrated.targetWorldTPose.leftToes!.angleTo(restToesWorldQ)).toBeLessThan(1e-4);
  });

  it('#1565: Auto-Rig Pro 68-bone skeleton maps 22/22 cleanly without false positives', () => {
    const bones = [
      // Core Auto-Rig Pro rig
      'c_root_master.x',
      'spine_01.x',
      'spine_02.x',
      'spine_03.x',
      'neck.x',
      'head.x',
      'shoulder.l',
      'arm_stretch.l',
      'forearm_stretch.l',
      'hand.l',
      'shoulder.r',
      'arm_stretch.r',
      'forearm_stretch.r',
      'hand.r',
      'thigh_stretch.l',
      'leg_stretch.l',
      'foot.l',
      'toes_01.l',
      'thigh_stretch.r',
      'leg_stretch.r',
      'foot.r',
      'toes_01.r',
      // Noise: twist, roll, pole, target, heel, cursor, traj, fingers (46 extra = 68 total)
      'arm_twist.l',
      'arm_twist.r',
      'forearm_twist.l',
      'forearm_twist.r',
      'thigh_twist.l',
      'thigh_twist.r',
      'leg_twist.l',
      'leg_twist.r',
      'c_arms_pole.l',
      'c_arms_pole.r',
      'c_leg_pole.l',
      'c_leg_pole.r',
      'c_hand_ik.l_target',
      'c_hand_ik.r_target',
      'c_foot_ik.l_target',
      'c_foot_ik.r_target',
      'c_foot_heel.l',
      'c_foot_heel.r',
      'c_cursor.x',
      'c_traj',
      'thumb1.l',
      'thumb2.l',
      'thumb3.l',
      'index1.l',
      'index2.l',
      'index3.l',
      'middle1.l',
      'middle2.l',
      'middle3.l',
      'ring1.l',
      'ring2.l',
      'ring3.l',
      'pinky1.l',
      'pinky2.l',
      'pinky3.l',
      'thumb1.r',
      'thumb2.r',
      'thumb3.r',
      'index1.r',
      'index2.r',
      'index3.r',
      'middle1.r',
      'middle2.r',
      'middle3.r',
      'ring1.r',
      'ring2.r',
      'ring3.r',
      'pinky1.r',
      'pinky2.r',
    ];
    expect(bones.length).toBeGreaterThanOrEqual(68);

    const detected = autoDetectHumanoidBoneMap(bones);
    expect(Object.keys(detected).length).toBe(HUMANOID_BONE_KEYS.length);
    expect(detected.hips).toBe('c_root_master.x');
    expect(detected.spine).toBe('spine_01.x');
    expect(detected.chest).toBe('spine_02.x');
    expect(detected.upperChest).toBe('spine_03.x');
    expect(detected.neck).toBe('neck.x');
    expect(detected.head).toBe('head.x');
    expect(detected.leftUpperArm).toBe('arm_stretch.l');
    expect(detected.leftLowerArm).toBe('forearm_stretch.l');
    expect(detected.rightUpperArm).toBe('arm_stretch.r');
    expect(detected.rightLowerArm).toBe('forearm_stretch.r');
    expect(detected.leftUpperLeg).toBe('thigh_stretch.l');
    expect(detected.leftLowerLeg).toBe('leg_stretch.l');
    expect(detected.leftToes).toBe('toes_01.l');
    expect(detected.rightToes).toBe('toes_01.r');

    // Ensure no twist/pole/target/heel/cursor/traj/finger bone slipped in
    for (const val of Object.values(detected)) {
      expect(val).not.toMatch(/twist|pole|target|heel|cursor|traj|thumb|index|middle|ring|pinky/i);
    }
  });

  it('#1565: custom bone mapping parser, applier, and localStorage presets work across formats', () => {
    const jsonRes = parseCustomBoneMappingText(
      JSON.stringify({ boneMap: { LeftUpperArm: 'arm_stretch.l', hips: 'c_root_master.x' } })
    );
    expect(jsonRes.matchedCount).toBe(2);
    expect(jsonRes.map.leftUpperArm).toBe('arm_stretch.l');
    expect(jsonRes.map.hips).toBe('c_root_master.x');

    const kvRes = parseCustomBoneMappingText(
      'leftUpperArm=arm_stretch.l\n右脚: foot.r\n# comment\ninvalid line'
    );
    expect(kvRes.matchedCount).toBe(2);
    expect(kvRes.map.rightFoot).toBe('foot.r');
    expect(kvRes.unknownLines).toEqual(['invalid line']);

    const mdRes = parseCustomBoneMappingText(
      '| 槽位 | 骨骼 |\n| --- | --- |\n| leftHand | hand.l | rightHand | hand.r |'
    );
    expect(mdRes.matchedCount).toBe(2);
    expect(mdRes.map.leftHand).toBe('hand.l');
    expect(mdRes.map.rightHand).toBe('hand.r');

    const applied = applyCustomBoneMappingToSkeleton(
      { leftUpperArm: 'ARM_STRETCH.L' },
      ['arm_stretch.l', 'hand.l', 'c_root_master.x'],
      { fallbackAutoDetect: true }
    );
    expect(applied.leftUpperArm).toBe('arm_stretch.l');
    expect(applied.leftHand).toBe('hand.l');
    expect(applied.hips).toBe('c_root_master.x');

    // Preset storage round-trip (works with mocked window.localStorage in Node)
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    };
    try {
      const saved = saveCustomBoneMappingPreset('Auto-Rig Pro', { hips: 'c_root_master.x' });
      expect(saved.length).toBe(1);
      expect(loadCustomBoneMappingPresets()[0].name).toBe('Auto-Rig Pro');
      const afterDel = deleteCustomBoneMappingPreset(saved[0].id);
      expect(afterDel.length).toBe(0);
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});
