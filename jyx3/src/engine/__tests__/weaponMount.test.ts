import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  resolveEffectiveWeaponCode,
  resolveWeaponMountFromCatalog,
  unityEulerToGltfQuat,
  type Jyx2WeaponCatalog,
} from '../../core/battle/jyx2WeaponTypes';
import { findCharacterBindBone, normalizeWeaponFbxRoot } from '../character/WeaponMountManager';

const CATALOG_PATH = path.resolve(
  process.cwd(),
  'public',
  'assets',
  'jyx2-3d',
  'weapons',
  'weapon-catalog.json'
);

function loadCatalogFromDisk(): Jyx2WeaponCatalog {
  return JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf-8')) as Jyx2WeaponCatalog;
}

describe('JYX2 1:1 Battle Weapon Mounting', () => {
  it('exports valid weapon meshes, textures, and calibrated mounts on disk', () => {
    expect(fs.existsSync(CATALOG_PATH)).toBe(true);
    const catalog = loadCatalogFromDisk();
    const publicRoot = path.resolve(process.cwd(), 'public');

    expect(Object.keys(catalog.weapons).length).toBeGreaterThanOrEqual(8);
    for (const def of Object.values(catalog.weapons)) {
      const fbxPath = path.join(publicRoot, (def.fbxUrl ?? '').replace(/^\/+/, ''));
      expect(fs.existsSync(fbxPath), `missing weapon FBX: ${def.fbxUrl}`).toBe(true);
      if (def.textureUrl) {
        const texPath = path.join(publicRoot, def.textureUrl.replace(/^\/+/, ''));
        expect(fs.existsSync(texPath), `missing weapon texture: ${def.textureUrl}`).toBe(true);
      }
    }

    // 林平之 -> RightHand SinSword (0.01 QuickRig bone -> scale 100)
    const linMount = resolveWeaponMountFromCatalog(catalog, 1, {
      roleName: '林平之',
      modelUrl: '/assets/jyx2-3d/models/Linpingzhi.glb',
    });
    expect(linMount).not.toBeNull();
    expect(linMount!.weaponId).toBe('W_Right_SinSword');
    expect(linMount!.bindBone).toBe('QuickRigCharacter_RightHand');
    expect(linMount!.scale).toEqual([100, 100, 100]);

    // 杨过 -> LeftHand BigSword (玄铁重剑)
    const ygMount = resolveWeaponMountFromCatalog(catalog, 1, {
      roleName: '杨过',
      modelUrl: '/assets/jyx2-3d/models/Yangguo.glb',
    });
    expect(ygMount).not.toBeNull();
    expect(ygMount!.weaponId).toBe('W_Right_BigSword');
    expect(ygMount!.bindBone).toBe('QuickRigCharacter_LeftHand');

    // Renamed protagonist using Zhujue.glb still resolves Sword / Knife / Gudgel by model filename
    const renamedSword = resolveWeaponMountFromCatalog(catalog, 1, {
      roleName: '自定义主角',
      modelUrl: '/assets/jyx2-3d/models/Zhujue.glb',
    });
    expect(renamedSword?.weaponId).toBe('W_Right_SinSword');
    expect(renamedSword?.bindBone).toBe('mixamorig:RightHand');

    // Donor fallback: 林平之 taught a Knife skill (weaponCode=2) reuses his 100-scaled RightHand calibration
    const linKnife = resolveWeaponMountFromCatalog(catalog, 2, {
      roleName: '林平之',
      modelUrl: '/assets/jyx2-3d/models/Linpingzhi.glb',
    });
    expect(linKnife).not.toBeNull();
    expect(linKnife!.weaponId).toBe('W_Right_SinKnif');
    expect(linKnife!.bindBone).toBe('QuickRigCharacter_RightHand');
    expect(linKnife!.scale).toEqual([100, 100, -100]);
  });

  it('respects explicit weaponCode=0 (六脉神剑) while inferring missing codes from category', () => {
    // 躺尸剑法: yujian, weaponCode=1 -> sword
    expect(resolveEffectiveWeaponCode(1, 'yujian')).toBe(1);
    // 六脉神剑: yujian, weaponCode=0 -> barehand (no sword!)
    expect(resolveEffectiveWeaponCode(0, 'yujian')).toBe(0);
    // 打狗棒法: quanzhang, weaponCode=3 -> staff/cudgel
    expect(resolveEffectiveWeaponCode(3, 'quanzhang')).toBe(3);
    // Custom MOD skill without weaponCode -> inferred from category
    expect(resolveEffectiveWeaponCode(undefined, 'yujian')).toBe(1);
    expect(resolveEffectiveWeaponCode(undefined, 'shuadao')).toBe(2);
    expect(resolveEffectiveWeaponCode(undefined, 'qimen')).toBe(3);
    expect(resolveEffectiveWeaponCode(undefined, 'quanzhang')).toBe(0);
  });

  it('matches Three.js YXZ quaternion + ToGltfRot(x, -y, -z, w) conversion', () => {
    const rx = -32.17;
    const ry = -107.225;
    const rz = -45.17;
    const q = unityEulerToGltfQuat(rx, ry, rz);

    const d2r = Math.PI / 180;
    const threeQ = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(rx * d2r, ry * d2r, rz * d2r, 'YXZ')
    );
    expect(q[0]).toBeCloseTo(threeQ.x, 5);
    expect(q[1]).toBeCloseTo(-threeQ.y, 5);
    expect(q[2]).toBeCloseTo(-threeQ.z, 5);
    expect(q[3]).toBeCloseTo(threeQ.w, 5);
  });

  it('strips FBX baked root mesh offset and locates right-hand bones reliably without hitting finger bones', () => {
    const fbxGroup = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.0));
    mesh.position.set(-0.4127, 1.0088, 0.3262);
    mesh.rotation.set(Math.PI, 0, 0);
    mesh.scale.set(0.01, 0.01, 0.01);
    fbxGroup.add(mesh);

    normalizeWeaponFbxRoot(fbxGroup, true);
    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
    expect(mesh.scale.toArray()).toEqual([1, 1, 1]);
    expect(mesh.quaternion.w).toBeCloseTo(1, 6);

    const root = new THREE.Group();
    const finger = new THREE.Object3D();
    finger.name = 'mixamorig:RightHandIndex1';
    const hand = new THREE.Object3D();
    hand.name = 'mixamorig:RightHand';
    root.add(finger);
    root.add(hand);

    expect(findCharacterBindBone(root, 'mixamorig:RightHand')).toBe(hand);
    expect(findCharacterBindBone(root)).toBe(hand);
    expect(findCharacterBindBone(root, 'QuickRigCharacter_RightHand')).toBe(hand);
  });
});
