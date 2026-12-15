import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  createWuxiaHeroSword,
  findHumanoidBones,
  VerletSilkRibbon,
} from '../character/HeroAttachments';

function buildMockRig(prefix: string): { root: THREE.Group; bones: Record<string, THREE.Bone> } {
  const root = new THREE.Group();
  const names = [
    'Hips',
    'Spine',
    'Spine1',
    'Spine2',
    'Neck',
    'Head',
    'LeftHand',
    'RightHand',
    'LeftFoot',
    'RightFoot',
  ];
  const bones: Record<string, THREE.Bone> = {};
  let parent: THREE.Object3D = root;
  for (const short of names) {
    const b = new THREE.Bone();
    b.name = `${prefix}${short}`;
    parent.add(b);
    bones[short] = b;
    if (short === 'Hips' || short === 'Spine' || short === 'Spine1' || short === 'Spine2' || short === 'Neck') {
      parent = b;
    }
  }
  // Attach hands & feet properly onto spine2 / hips
  bones.Spine2.add(bones.LeftHand, bones.RightHand);
  bones.Hips.add(bones.LeftFoot, bones.RightFoot);
  return { root, bones };
}

describe('Humanoid Bones, Bespoke Hero Sword & Verlet Silk Sash', () => {
  it('resolves mixamorig:* (Zhujue) and QuickRigCharacter_* (NPC) skeletons uniformly', () => {
    const hero = buildMockRig('mixamorig:');
    const heroBones = findHumanoidBones(hero.root);
    expect(heroBones.hips).toBe(hero.bones.Hips);
    expect(heroBones.spine2).toBe(hero.bones.Spine2);
    expect(heroBones.head).toBe(hero.bones.Head);
    expect(heroBones.rightHand).toBe(hero.bones.RightHand);
    expect(heroBones.leftFoot).toBe(hero.bones.LeftFoot);

    const npc = buildMockRig('QuickRigCharacter_');
    const npcBones = findHumanoidBones(npc.root);
    expect(npcBones.hips).toBe(npc.bones.Hips);
    expect(npcBones.spine1).toBe(npc.bones.Spine1);
    expect(npcBones.neck).toBe(npc.bones.Neck);
    expect(npcBones.rightFoot).toBe(npc.bones.RightFoot);
  });

  it('switches hero sword cleanly between back sheath and right hand with blade anchors', () => {
    const hero = buildMockRig('mixamorig:');
    // Simulate Mixamo 0.01 scale root bone
    hero.bones.Hips.scale.setScalar(0.01);
    const bones = findHumanoidBones(hero.root);

    const sword = createWuxiaHeroSword();
    sword.attachToSkeleton(bones, hero.root);
    expect(sword.tipAnchor.parent).toBe(sword.swordGroup);
    expect(sword.baseAnchor.parent).toBe(sword.swordGroup);

    // Default sheathed on back -> scabbard visible
    expect(sword.scabbardMesh.visible).toBe(true);
    expect(sword.swordGroup.parent?.parent).toBe(bones.spine2);

    // Drawn into rightHand -> scabbard hidden, inverse bone scale preserved
    sword.setDrawn(true);
    expect(sword.scabbardMesh.visible).toBe(false);
    expect(sword.swordGroup.parent?.parent).toBe(bones.rightHand);
    expect(sword.swordGroup.parent!.scale.x).toBeGreaterThan(50);

    sword.dispose();
  });

  it('keeps VerletSilkRibbon node positions finite under rapid movement & wind', () => {
    const ribbon = new VerletSilkRibbon();
    const anchor = new THREE.Vector3(0, 0.94, -0.14);
    const vel = new THREE.Vector3(1.5, 0, 8.2);

    for (let i = 0; i < 60; i++) {
      ribbon.update(0.016, i * 0.016, anchor, vel, 3.2, 1.8);
    }

    const nodes = ribbon.getNodePositions();
    for (let i = 0; i < nodes.length; i++) {
      expect(Number.isFinite(nodes[i])).toBe(true);
    }
    // Root node stays locked on waist anchor
    expect(nodes[0]).toBeCloseTo(anchor.x, 4);
    expect(nodes[1]).toBeCloseTo(anchor.y, 4);
    expect(nodes[2]).toBeCloseTo(anchor.z, 4);

    ribbon.dispose();
  });
});
