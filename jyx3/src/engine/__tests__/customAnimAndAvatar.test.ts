import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ModelProfileSchema,
  SkillDefSchema,
  type HumanoidAvatarConfig,
} from '../../core/schema/modSchema';
import {
  applyCharacterClipMap,
  createCharacterMotion,
} from '../character/CharacterMotion';
import {
  DONOR_HIPS_HEIGHT,
  DONOR_RIG_NAME,
  autoDetectHumanoidBoneMap,
  computeCalibratedTPose,
  connectAvatarMotions,
  retargetJyx2ClipToAvatar,
} from '../character/HumanoidRetargeter';
import { Jyx2MotionBank } from '../character/Jyx2MotionBank';

function makeDummyClip(name: string, duration = 1): THREE.AnimationClip {
  const track = new THREE.QuaternionKeyframeTrack(
    'Root.quaternion',
    [0, duration],
    [0, 0, 0, 1, 0, 0.2588, 0, 0.9659]
  );
  return new THREE.AnimationClip(name, duration, [track]);
}

/** Builds a synthetic humanoid skeleton with configurable height scale, arm droop angle, facing, and optional twist bone. */
function buildCustomHumanoidRig(opts: {
  heightScale?: number;
  armDroopDeg?: number;
  faceNegZ?: boolean;
  includeTwistBone?: boolean;
}) {
  const s = opts.heightScale ?? 1;
  const droopRad = THREE.MathUtils.degToRad(opts.armDroopDeg ?? 0);
  const sign = opts.faceNegZ ? -1 : 1;

  const root = new THREE.Group();
  root.name = 'CustomHeroRoot';

  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x * s, y * s, z * s);
    parent.add(b);
    return b;
  };

  const hips = bone('pelvis_root', root, 0, DONOR_HIPS_HEIGHT, 0);
  const spine = bone('lower_spine', hips, 0, 0.14, 0);
  const chest = bone('mid_chest', spine, 0, 0.18, 0);
  const upperChest = bone('upper_chest', chest, 0, 0.14, 0);
  const neck = bone('neck_joint', upperChest, 0, 0.12, 0);
  bone('head_joint', neck, 0, 0.12, 0);

  const armY = -Math.sin(droopRad) * 0.28;
  const armX = Math.cos(droopRad) * 0.28;

  const lShoulder = bone('clavicle_L', upperChest, 0.08 * sign, 0.08, 0);
  const lUpper = bone('upperarm_L', lShoulder, 0.1 * sign, 0, 0);
  const lForeParent = opts.includeTwistBone
    ? bone('upperarm_twist_L', lUpper, armX * 0.5 * sign, armY * 0.5, 0)
    : lUpper;
  const lLower = bone(
    'forearm_L',
    lForeParent,
    opts.includeTwistBone ? armX * 0.5 * sign : armX * sign,
    opts.includeTwistBone ? armY * 0.5 : armY,
    0
  );
  bone('hand_L', lLower, armX * 0.85 * sign, armY * 0.85, 0);

  const rShoulder = bone('clavicle_R', upperChest, -0.08 * sign, 0.08, 0);
  const rUpper = bone('upperarm_R', rShoulder, -0.1 * sign, 0, 0);
  const rLower = bone('forearm_R', rUpper, -armX * sign, armY, 0);
  bone('hand_R', rLower, -armX * 0.85 * sign, armY * 0.85, 0);

  const lThigh = bone('thigh_L', hips, 0.1 * sign, -0.06, 0);
  const lCalf = bone('calf_L', lThigh, 0, -0.46, 0);
  const lFoot = bone('foot_L', lCalf, 0, -0.46, 0);
  bone('toe_L', lFoot, 0, -0.04, 0.14 * sign);

  const rThigh = bone('thigh_R', hips, -0.1 * sign, -0.06, 0);
  const rCalf = bone('calf_R', rThigh, 0, -0.46, 0);
  const rFoot = bone('foot_R', rCalf, 0, -0.46, 0);
  bone('toe_R', rFoot, 0, -0.04, 0.14 * sign);

  root.updateMatrixWorld(true);
  return { root, hips, lUpper, lLower, rUpper, rLower };
}

describe('Custom GLB Animation Clip Mapping (#1560)', () => {
  it('binds non-standard clip names via clipMap', () => {
    const root = new THREE.Group();
    const clips = [
      makeDummyClip('DaZuo', 1.2),
      makeDummyClip('CombatIdle', 1.5),
      makeDummyClip('dao_attack', 0.8),
      makeDummyClip('KnockDown', 1.0),
    ];
    const clipMap = {
      idle: 'DaZuo',
      battle_idle: 'CombatIdle',
      attack: 'dao_attack',
      die: 'KnockDown',
    };

    const motion = createCharacterMotion(root, clips, clipMap);
    expect(motion.mixer).not.toBeNull();
    expect(motion.actions.idle?.getClip().name).toBe('DaZuo');
    expect(motion.actions.battle_idle?.getClip().name).toBe('CombatIdle');
    expect(motion.actions.attack?.getClip().name).toBe('dao_attack');
    expect(motion.actions.die?.getClip().name).toBe('KnockDown');

    // applyCharacterClipMap overrides an existing slot cleanly
    applyCharacterClipMap(motion.mixer, clips, motion.actions, { idle: 'CombatIdle' });
    expect(motion.actions.idle?.getClip().name).toBe('CombatIdle');
  });

  it('creates an AnimationMixer when clips is empty and forceMixer is true', () => {
    const root = new THREE.Group();
    const withoutForce = createCharacterMotion(root, []);
    expect(withoutForce.mixer).toBeNull();

    const withForce = createCharacterMotion(root, [], undefined, true);
    expect(withForce.mixer).not.toBeNull();
  });

  it('round-trips ModelProfile and SkillDef custom animation fields through Zod', () => {
    const profile = ModelProfileSchema.parse({
      clipMap: { idle: 'DaZuo', attack: 'dao_attack' },
      skillClipMap: {
        skill_1: { attack: 'dao_attack', idle: 'CombatIdle' },
      },
      humanoidAvatar: {
        enabled: true,
        boneMap: { hips: 'pelvis_root', spine: 'lower_spine', head: 'head_joint' },
        autoAlignTPose: true,
        tPoseOffsets: { leftUpperArm: [0, 0, -15] },
        facingYawDeg: 180,
      },
    });
    expect(profile.clipMap?.attack).toBe('dao_attack');
    expect(profile.skillClipMap?.skill_1?.idle).toBe('CombatIdle');
    expect(profile.humanoidAvatar?.tPoseOffsets?.leftUpperArm).toEqual([0, 0, -15]);

    const skill = SkillDefSchema.parse({
      id: 'dao_slash',
      name: '狂风刀法',
      category: 'shuadao',
      coverType: 'POINT',
      castRange: 2,
      coverSize: 1,
      mpCost: 10,
      basePower: 120,
      customMotionClips: { attack: 'dao_attack', idle: 'CombatIdle' },
    });
    expect(skill.customMotionClips?.attack).toBe('dao_attack');
  });
});

describe('Humanoid Avatar Auto-Detection & Motion Retargeting (#1561)', () => {
  it('auto-detects bones across Mixamo, Blender, Unreal, VRM, and Biped rigs without duplicates', () => {
    const rigs: Record<string, string[]> = {
      mixamo: [
        'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Spine1', 'mixamorig:Spine2',
        'mixamorig:Neck', 'mixamorig:Head',
        'mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand',
        'mixamorig:LeftHandIndex1', 'mixamorig:RightShoulder', 'mixamorig:RightArm',
        'mixamorig:RightForeArm', 'mixamorig:RightHand',
        'mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot', 'mixamorig:LeftToeBase',
        'mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot', 'mixamorig:RightToeBase',
      ],
      blender: [
        'pelvis', 'spine.001', 'spine.002', 'spine.003', 'neck', 'head',
        'shoulder.L', 'upper_arm.L', 'forearm.L', 'hand.L',
        'shoulder.R', 'upper_arm.R', 'forearm.R', 'hand.R',
        'thigh.L', 'shin.L', 'foot.L', 'toe.L',
        'thigh.R', 'shin.R', 'foot.R', 'toe.R',
      ],
      unreal: [
        'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
        'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_twist_01_l',
        'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
        'thigh_l', 'calf_l', 'foot_l', 'ball_l',
        'thigh_r', 'calf_r', 'foot_r', 'ball_r',
      ],
      vrm: [
        'J_Bip_C_Hips', 'J_Bip_C_Spine', 'J_Bip_C_Chest', 'J_Bip_C_UpperChest',
        'J_Bip_C_Neck', 'J_Bip_C_Head',
        'J_Bip_L_Shoulder', 'J_Bip_L_UpperArm', 'J_Bip_L_LowerArm', 'J_Bip_L_Hand',
        'J_Bip_R_Shoulder', 'J_Bip_R_UpperArm', 'J_Bip_R_LowerArm', 'J_Bip_R_Hand',
        'J_Bip_L_UpperLeg', 'J_Bip_L_LowerLeg', 'J_Bip_L_Foot', 'J_Bip_L_ToeBase',
        'J_Bip_R_UpperLeg', 'J_Bip_R_LowerLeg', 'J_Bip_R_Foot', 'J_Bip_R_ToeBase',
      ],
      biped: [
        'Bip001 Pelvis', 'Bip001 Spine', 'Bip001 Spine1', 'Bip001 Spine2',
        'Bip001 Neck', 'Bip001 Head',
        'Bip001 L Clavicle', 'Bip001 L UpperArm', 'Bip001 L Forearm', 'Bip001 L Hand',
        'Bip001 R Clavicle', 'Bip001 R UpperArm', 'Bip001 R Forearm', 'Bip001 R Hand',
        'Bip001 L Thigh', 'Bip001 L Calf', 'Bip001 L Foot', 'Bip001 L Toe0',
        'Bip001 R Thigh', 'Bip001 R Calf', 'Bip001 R Foot', 'Bip001 R Toe0',
      ],
    };

    for (const [label, bones] of Object.entries(rigs)) {
      const map = autoDetectHumanoidBoneMap(bones);
      const values = Object.values(map);
      expect(values.length, `${label} mapped count`).toBeGreaterThanOrEqual(20);
      expect(new Set(values).size, `${label} duplicate assignments`).toBe(values.length);
      expect(map.hips, `${label} hips`).toBeDefined();
      expect(map.head, `${label} head`).toBeDefined();
      expect(map.leftUpperArm, `${label} leftUpperArm`).toBeDefined();
      expect(map.rightHand, `${label} rightHand`).toBeDefined();
      expect(values.some((v) => /index|twist/i.test(v ?? '')), `${label} excluded finger/twist`).toBe(false);
    }
  });

  it('calibrates A-Pose (45°), arms-down (80°), and -Z facing skeletons cleanly', () => {
    for (const armDroopDeg of [45, 80]) {
      const { root, lUpper, lLower, rUpper, rLower } = buildCustomHumanoidRig({ armDroopDeg });
      const restLeftQ = lUpper.quaternion.clone();
      const boneMap = {
        hips: 'pelvis_root',
        spine: 'lower_spine',
        chest: 'mid_chest',
        upperChest: 'upper_chest',
        neck: 'neck_joint',
        head: 'head_joint',
        leftShoulder: 'clavicle_L',
        leftUpperArm: 'upperarm_L',
        leftLowerArm: 'forearm_L',
        leftHand: 'hand_L',
        rightShoulder: 'clavicle_R',
        rightUpperArm: 'upperarm_R',
        rightLowerArm: 'forearm_R',
        rightHand: 'hand_R',
        leftUpperLeg: 'thigh_L',
        leftLowerLeg: 'calf_L',
        leftFoot: 'foot_L',
        leftToes: 'toe_L',
        rightUpperLeg: 'thigh_R',
        rightLowerLeg: 'calf_R',
        rightFoot: 'foot_R',
        rightToes: 'toe_R',
      };
      const avatar: HumanoidAvatarConfig = {
        enabled: true,
        boneMap,
        autoAlignTPose: true,
      };
      const cal = computeCalibratedTPose(root, avatar);

      // Rest pose must be restored untouched
      expect(lUpper.quaternion.angleTo(restLeftQ)).toBeLessThan(1e-5);

      // Applying calibrated T-Pose must align upper arms horizontally along +X / -X
      lUpper.quaternion.copy(cal.calibratedLocalQuats.leftUpperArm!);
      rUpper.quaternion.copy(cal.calibratedLocalQuats.rightUpperArm!);
      root.updateMatrixWorld(true);
      const lDir = lLower
        .getWorldPosition(new THREE.Vector3())
        .sub(lUpper.getWorldPosition(new THREE.Vector3()))
        .normalize();
      const rDir = rLower
        .getWorldPosition(new THREE.Vector3())
        .sub(rUpper.getWorldPosition(new THREE.Vector3()))
        .normalize();
      expect(lDir.x, `droop ${armDroopDeg} L.x`).toBeGreaterThan(0.99);
      expect(rDir.x, `droop ${armDroopDeg} R.x`).toBeLessThan(-0.99);
    }

    const negZ = buildCustomHumanoidRig({ armDroopDeg: 35, faceNegZ: true });
    const negZCal = computeCalibratedTPose(negZ.root, {
      enabled: true,
      boneMap: {
        hips: 'pelvis_root',
        leftUpperArm: 'upperarm_L',
        leftLowerArm: 'forearm_L',
        rightUpperArm: 'upperarm_R',
        rightLowerArm: 'forearm_R',
      },
      autoAlignTPose: true,
    });
    expect(Math.abs(Math.abs(negZCal.facingYawRad) - Math.PI)).toBeLessThan(0.05);
  });

  it('retargets real motion.bin Zhujue clips (0 & 2) onto a 1.5x A-Pose rig with unmapped twist bone', () => {
    const motionPath = path.resolve(
      process.cwd(),
      'public/assets/jyx2-3d/motion.bin'
    );
    const bytes = new Uint8Array(fs.readFileSync(motionPath));
    const bank = new Jyx2MotionBank(bytes, 'gzip');

    const { root } = buildCustomHumanoidRig({
      heightScale: 1.5,
      armDroopDeg: 45,
      includeTwistBone: true,
    });

    const fullAvatar: HumanoidAvatarConfig = {
      enabled: true,
      boneMap: {
        hips: 'pelvis_root',
        spine: 'lower_spine',
        chest: 'mid_chest',
        upperChest: 'upper_chest',
        neck: 'neck_joint',
        head: 'head_joint',
        leftShoulder: 'clavicle_L',
        leftUpperArm: 'upperarm_L',
        leftLowerArm: 'forearm_L',
        leftHand: 'hand_L',
        rightShoulder: 'clavicle_R',
        rightUpperArm: 'upperarm_R',
        rightLowerArm: 'forearm_R',
        rightHand: 'hand_R',
        leftUpperLeg: 'thigh_L',
        leftLowerLeg: 'calf_L',
        leftFoot: 'foot_L',
        leftToes: 'toe_L',
        rightUpperLeg: 'thigh_R',
        rightLowerLeg: 'calf_R',
        rightFoot: 'foot_R',
        rightToes: 'toe_R',
      },
      autoAlignTPose: true,
    };

    const calibrated = computeCalibratedTPose(root, fullAvatar);
    expect(calibrated.heightScale).toBeGreaterThan(1.3);
    expect(calibrated.heightScale).toBeLessThan(1.7);

    for (const clipId of [0, 2]) {
      const donor = bank.clip(DONOR_RIG_NAME, clipId);
      expect(donor).toBeDefined();
      const retargeted = retargetJyx2ClipToAvatar(donor!, root, fullAvatar, calibrated);
      expect(retargeted.tracks.length).toBeGreaterThan(10);

      // Unmapped twist bone must NOT receive a track
      expect(retargeted.tracks.some((t) => t.name.includes('upperarm_twist_L'))).toBe(false);

      // Verify finite unit quaternions and hemisphere continuity
      for (const track of retargeted.tracks) {
        for (let i = 0; i < track.values.length; i++) {
          expect(Number.isFinite(track.values[i])).toBe(true);
        }
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          const vals = track.values;
          for (let f = 0; f < track.times.length; f++) {
            const o = f * 4;
            const len = Math.hypot(vals[o], vals[o + 1], vals[o + 2], vals[o + 3]);
            expect(Math.abs(len - 1)).toBeLessThan(1e-3);
            if (f > 0) {
              const p = (f - 1) * 4;
              const dot =
                vals[p] * vals[o] +
                vals[p + 1] * vals[o + 1] +
                vals[p + 2] * vals[o + 2] +
                vals[p + 3] * vals[o + 3];
              expect(dot).toBeGreaterThanOrEqual(-1e-5);
            }
          }
        }
      }

      // Hips Y position must be scaled around 1.5 * DONOR_HIPS_HEIGHT
      const hipsTrack = retargeted.tracks.find((t) => t.name === 'pelvis_root.position');
      expect(hipsTrack).toBeDefined();
      expect(hipsTrack!.values[1]).toBeGreaterThan(DONOR_HIPS_HEIGHT * 1.3);
      expect(hipsTrack!.values[1]).toBeLessThan(DONOR_HIPS_HEIGHT * 1.9);
    }

    // Partial bone map fallback must still succeed and connectAvatarMotions must bind actions
    const partialAvatar: HumanoidAvatarConfig = {
      enabled: true,
      boneMap: {
        hips: 'pelvis_root',
        spine: 'lower_spine',
        leftUpperArm: 'upperarm_L',
        rightUpperArm: 'upperarm_R',
      },
      autoAlignTPose: true,
    };
    const mixer = new THREE.AnimationMixer(root);
    const actions: Record<string, THREE.AnimationAction> = {};
    const connected = connectAvatarMotions(root, partialAvatar, bank, mixer, actions);
    expect(connected.locomotion).toBe(true);
    expect(actions.idle).toBeDefined();
    expect(actions.walk).toBeDefined();
    expect(connected.equip('__test__')).toBe(false);
    expect(actions.battle_idle).toBeDefined();
    connected.die();
    expect(actions.die).toBeDefined();
  });
});
