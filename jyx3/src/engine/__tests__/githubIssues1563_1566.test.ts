import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  makeCustomClipRef,
  parseCustomClipRef,
} from '../../assets/customClips';
import { collectModAssetPaths } from '../../core/mod/modBundle';
import {
  deserializeProjectFilesToMod,
  inferAssetCategoryFromPath,
  serializeModToProjectFiles,
} from '../../core/mod/modProjectFormat';
import { CustomAnimationClipDefSchema } from '../../core/schema/modSchema';
import { createBlankMod } from '../../data/blankMod';
import {
  applySkillMotionBindingsToCategory,
  clipNameMatchesList,
} from '../character/CustomClipLibrary';
import {
  canBindClipDirectlyToSkeleton,
  retargetClipFromGlbToAvatar,
} from '../character/HumanoidRetargeter';

function buildRig(prefix: string, boneNames: { hips: string; spine: string; lArm: string; lFore: string }) {
  const root = new THREE.Group();
  const hips = new THREE.Bone();
  hips.name = `${prefix}${boneNames.hips}`;
  hips.position.set(0, 1.0, 0);
  root.add(hips);

  const spine = new THREE.Bone();
  spine.name = `${prefix}${boneNames.spine}`;
  spine.position.set(0, 0.3, 0);
  hips.add(spine);

  const lArm = new THREE.Bone();
  lArm.name = `${prefix}${boneNames.lArm}`;
  lArm.position.set(0.2, 0.25, 0);
  spine.add(lArm);

  const lFore = new THREE.Bone();
  lFore.name = `${prefix}${boneNames.lFore}`;
  lFore.position.set(0.3, 0, 0);
  lArm.add(lFore);

  root.updateMatrixWorld(true);
  return { root, hips, spine, lArm, lFore };
}

describe('Batch 3B-1: GitHub Issues #1563 & #1566', () => {
  it('#1566: validates customClips, infers animation category, embeds glbPath, and round-trips manifest', () => {
    expect(inferAssetCategoryFromPath('assets/animations/slash.glb')).toBe('animation');
    expect(makeCustomClipRef('slash_01')).toBe('clip:slash_01');
    expect(parseCustomClipRef('clip:slash_01')).toBe('slash_01');
    expect(parseCustomClipRef('Attack_01')).toBeNull();

    const clip = CustomAnimationClipDefSchema.parse({
      id: 'slash_01',
      name: '通用刀攻',
      glbPath: 'assets/animations/slash.glb',
      clipName: 'Slash',
      duration: 0.85,
      category: 'shuadao',
    });

    const mod = createBlankMod();
    mod.customClips = [clip];
    const assetPaths = collectModAssetPaths(mod);
    expect(assetPaths).toContain('assets/animations/slash.glb');

    const files = serializeModToProjectFiles(mod);
    expect(files['mod.manifest.json']).toContain('通用刀攻');
    const rt = deserializeProjectFilesToMod(files);
    expect(rt.ok).toBe(true);
    if (rt.ok) {
      expect(rt.mod.customClips).toEqual([clip]);
    }

    // Deleting last clip clears it cleanly from manifest
    delete mod.customClips;
    const filesEmpty = serializeModToProjectFiles(mod);
    expect(filesEmpty['mod.manifest.json']).not.toContain('customClips');
    const rtEmpty = deserializeProjectFilesToMod(filesEmpty);
    expect(rtEmpty.ok).toBe(true);
    if (rtEmpty.ok) {
      expect(rtEmpty.mod.customClips).toBeUndefined();
    }
  });

  it('#1566: detects direct binding compatibility and retargets arbitrary donor GLB clips onto target avatar', () => {
    const donor = buildRig('mixamorig', {
      hips: 'Hips',
      spine: 'Spine',
      lArm: 'LeftArm',
      lFore: 'LeftForeArm',
    });
    const targetSame = buildRig('mixamorig', {
      hips: 'Hips',
      spine: 'Spine',
      lArm: 'LeftArm',
      lFore: 'LeftForeArm',
    });
    const targetDiff = buildRig('', {
      hips: 'c_root_master.x',
      spine: 'spine_01.x',
      lArm: 'arm_stretch.l',
      lFore: 'forearm_stretch.l',
    });

    const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0));
    const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.8));
    const donorClip = new THREE.AnimationClip('Slash', 0.5, [
      new THREE.QuaternionKeyframeTrack(
        'mixamorigLeftArm.quaternion',
        [0, 0.5],
        [q0.x, q0.y, q0.z, q0.w, q1.x, q1.y, q1.z, q1.w]
      ),
      new THREE.QuaternionKeyframeTrack(
        'mixamorigSpine.quaternion',
        [0, 0.5],
        [0, 0, 0, 1, 0, 0, 0, 1]
      ),
      new THREE.QuaternionKeyframeTrack(
        'mixamorigHips.quaternion',
        [0, 0.5],
        [0, 0, 0, 1, 0, 0, 0, 1]
      ),
      new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 0.5], [0, 1.0, 0, 0, 1.1, 0]),
    ]);

    expect(canBindClipDirectlyToSkeleton(donorClip, targetSame.root)).toBe(true);
    expect(canBindClipDirectlyToSkeleton(donorClip, targetDiff.root)).toBe(false);

    const retargeted = retargetClipFromGlbToAvatar(
      donorClip,
      donor.root,
      targetDiff.root,
      {
        enabled: true,
        autoAlignTPose: true,
        boneMap: {
          hips: 'c_root_master.x',
          spine: 'spine_01.x',
          leftUpperArm: 'arm_stretch.l',
          leftLowerArm: 'forearm_stretch.l',
        },
      }
    );

    expect(retargeted.duration).toBeCloseTo(0.5, 4);
    expect(retargeted.tracks.length).toBeGreaterThanOrEqual(4);
    for (const track of retargeted.tracks) {
      for (const v of track.values) {
        expect(Number.isFinite(v)).toBe(true);
      }
    }
    const armTrack = retargeted.tracks.find((t) => t.name.includes('arm_stretch'));
    expect(armTrack).toBeDefined();
  });

  it('#1563: matches GLB clip names like runtime and batch-applies bindings by category', () => {
    const glbClips = ['Armature|Attack_Slash', 'Idle_Loop', 'Hit_React'];
    expect(clipNameMatchesList(glbClips, 'Attack_Slash')).toBe(true);
    expect(clipNameMatchesList(glbClips, 'attackslash')).toBe(true);
    expect(clipNameMatchesList(glbClips, 'idle_loop')).toBe(true);
    expect(clipNameMatchesList(glbClips, 'Missing_Clip')).toBe(false);

    const mod = createBlankMod();
    const base = mod.skills[0];
    const s1 = {
      ...base,
      id: 'blade_a',
      name: '刀法甲',
      category: 'shuadao' as const,
      customMotionClips: { attack: 'clip:slash_01', idle: 'Idle_Blade' },
      motion: { attack: 12 },
    };
    const s2 = {
      ...base,
      id: 'blade_b',
      name: '刀法乙',
      category: 'shuadao' as const,
      customMotionClips: { attack: 'Keep_Custom' },
      motion: undefined,
    };
    const s3 = {
      ...base,
      id: 'sword_a',
      name: '剑法甲',
      category: 'yujian' as const,
      customMotionClips: undefined,
      motion: undefined,
    };
    const list = [s1, s2, s3];

    // Fill-empty preserves existing attack on blade_b and never touches sword_a
    const fillRes = applySkillMotionBindingsToCategory(list, s1, 'fill-empty', true);
    expect(fillRes.updatedCount).toBe(1);
    expect(s2.customMotionClips).toEqual({ attack: 'Keep_Custom', idle: 'Idle_Blade' });
    expect(s2.motion).toEqual({ attack: 12 });
    expect(s3.customMotionClips).toBeUndefined();

    // Overwrite updates blade_b attack too
    const ovRes = applySkillMotionBindingsToCategory(list, s1, 'overwrite', true);
    expect(ovRes.updatedCount).toBe(1);
    expect(s2.customMotionClips?.attack).toBe('clip:slash_01');
  });
});
