import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { setRuntimeAssetResolvers } from '../../assets/assetResolver';
import {
  getWeaponMeshFormat,
  getWeaponMeshUrl,
  mergeWeaponCatalogs,
  resolveWeaponMountFromCatalog,
  type Jyx2WeaponCatalog,
} from '../../core/battle/jyx2WeaponTypes';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../../core/mod/modProjectFormat';
import { validateMod } from '../../core/mod/validateMod';
import { WeaponCatalogOverlaySchema, type ModPackage } from '../../core/schema/modSchema';
import { TEST_MOD } from '../../core/__tests__/fixtures/testModFixture';
import {
  findCharacterBindBone,
  getCachedJyx2WeaponCatalog,
  loadJyx2WeaponCatalog,
  MOD_WEAPON_CATALOG_PATH,
  setModWeaponCatalogSource,
} from '../character/WeaponMountManager';

const BUILTIN = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'public/assets/jyx2-3d/weapons/weapon-catalog.json'), 'utf-8')
) as Jyx2WeaponCatalog;

/** Shape a converter emits from a V1 MOD's weapon prefabs (glTF local transforms under the hand bone). */
const OVERLAY = {
  version: 1 as const,
  weapons: {
    chengying_weapon: { url: 'assets/weapons/chengying_weapon.glb' },
    huangrong_weapon: { url: 'assets/weapons/huangrong_weapon.glb', bladeAxisZ: -1 as const },
  },
  byModel: {
    'assets/models/jyry_d7c84eb288.glb': {
      '1': {
        weaponId: 'chengying_weapon',
        bindBone: 'mixamorig:RightHand',
        position: [-0.0128, 0.126, 0.028] as [number, number, number],
        quaternion: [-0.543, -0.0992, -0.0698, 0.8309] as [number, number, number, number],
        scale: 154.58,
      },
    },
  },
  byRoleName: {
    番僧: {
      '3': {
        weaponId: 'ChanZhan',
        bindBone: 'QuickRigCharacter_RightHand',
        position: [-15.2, 65.1, -4.5] as [number, number, number],
        quaternion: [0.9988, 0.0397, -0.0033, 0.0269] as [number, number, number, number],
        scale: [0.9, 0.9, 0.9] as [number, number, number],
      },
    },
  },
  byCharacterId: {
    protagonist: { '1': { weaponId: 'huangrong_weapon' } },
  },
};

describe('MOD weapon catalog overlay', () => {
  afterEach(() => setModWeaponCatalogSource(() => undefined));

  it('validates the converter shape and rejects meshes without a url', () => {
    expect(WeaponCatalogOverlaySchema.safeParse(OVERLAY).success).toBe(true);
    expect(WeaponCatalogOverlaySchema.safeParse({ weapons: { x: { colorHex: '#fff' } } }).success).toBe(false);
    expect(
      WeaponCatalogOverlaySchema.safeParse({ byModel: { 'a.glb': { sword: { weaponId: 'x' } } } }).success
    ).toBe(false);
  });

  it('merges over the built-in catalog and resolves MOD and built-in weapons', () => {
    const merged = mergeWeaponCatalogs(BUILTIN, OVERLAY)!;
    // Built-in content stays.
    expect(merged.weapons.ChanZhan.fbxUrl).toBe(BUILTIN.weapons.ChanZhan.fbxUrl);
    expect(merged.defaults).toEqual(BUILTIN.defaults);
    expect(Object.keys(merged.byRoleName)).toEqual(expect.arrayContaining(Object.keys(BUILTIN.byRoleName)));
    // MOD meshes: GLB, no root strip, id from the key.
    const cy = merged.weapons.chengying_weapon;
    expect(cy).toMatchObject({ id: 'chengying_weapon', url: 'assets/weapons/chengying_weapon.glb', stripRootTransform: false });
    expect(getWeaponMeshFormat(getWeaponMeshUrl(cy))).toBe('gltf');
    expect(getWeaponMeshFormat(getWeaponMeshUrl(merged.weapons.ChanZhan))).toBe('fbx');

    // byModel keys normalise to the file name; uniform scale becomes a vector.
    const byModel = resolveWeaponMountFromCatalog(merged, 1, { modelUrl: 'assets/models/jyry_d7c84eb288.glb' })!;
    expect(byModel).toMatchObject({ weaponCode: 1, weaponId: 'chengying_weapon', bindBone: 'mixamorig:RightHand', scale: [154.58, 154.58, 154.58] });

    // A MOD mount may use a built-in weapon id.
    expect(resolveWeaponMountFromCatalog(merged, 3, { roleName: '番僧' })?.weaponId).toBe('ChanZhan');

    // byCharacterId wins over role / model mounts; omitted transform = identity.
    const byChar = resolveWeaponMountFromCatalog(merged, 1, {
      characterId: 'protagonist',
      roleName: '番僧',
      modelUrl: 'assets/models/jyry_d7c84eb288.glb',
    })!;
    expect(byChar).toMatchObject({ weaponId: 'huangrong_weapon', bindBone: '', position: [0, 0, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] });

    // A MOD weapon id equal to a built-in one replaces its mesh (and drops the built-in texture).
    const swapped = mergeWeaponCatalogs(BUILTIN, { weapons: { ChanZhan: { url: 'assets/weapons/zhujian.glb' } } })!;
    expect(swapped.weapons.ChanZhan.fbxUrl).toBeUndefined();
    expect(swapped.weapons.ChanZhan.textureUrl).toBeUndefined();
    expect(getWeaponMeshUrl(swapped.weapons.ChanZhan)).toBe('assets/weapons/zhujian.glb');
  });

  it('follows the active MOD source and drops the overlay when it changes', async () => {
    let overlay: typeof OVERLAY | undefined = OVERLAY;
    setModWeaponCatalogSource(() => overlay);
    expect((await loadJyx2WeaponCatalog())?.weapons.chengying_weapon).toBeDefined();
    expect(getCachedJyx2WeaponCatalog()?.weapons.chengying_weapon).toBeDefined();
    overlay = undefined;
    expect(getCachedJyx2WeaponCatalog()?.weapons.chengying_weapon).toBeUndefined();
  });

  it('loads assets/weapons/weapon-catalog.json of the active MOD; the manifest field wins', async () => {
    const fileOverlay = {
      weapons: { zhujian: { url: 'assets/weapons/zhujian.glb' }, chengying_weapon: { url: 'assets/weapons/old.glb' } },
    };
    const dataUrl = `data:application/json,${encodeURIComponent(JSON.stringify(fileOverlay))}`;
    setRuntimeAssetResolvers(
      (raw) => raw,
      async (raw) => (raw === MOD_WEAPON_CATALOG_PATH ? dataUrl : raw)
    );
    try {
      setModWeaponCatalogSource(() => OVERLAY);
      const cat = (await loadJyx2WeaponCatalog())!;
      expect(cat.weapons.zhujian.url).toBe('assets/weapons/zhujian.glb');
      expect(cat.weapons.chengying_weapon.url).toBe('assets/weapons/chengying_weapon.glb');
    } finally {
      setRuntimeAssetResolvers(null, null);
    }
    // MOD switch (asset context change): the file overlay is gone until reloaded.
    expect(getCachedJyx2WeaponCatalog()).toBeNull();
    expect((await loadJyx2WeaponCatalog())?.weapons.zhujian).toBeUndefined();
  });

  it('finds a configured bone after GLTFLoader stripped reserved characters from its name', () => {
    const root = new THREE.Group();
    const spine = new THREE.Bone();
    spine.name = 'mixamorigSpine2';
    root.add(spine);
    expect(findCharacterBindBone(root, 'mixamorig:Spine2')).toBe(spine);
  });

  it('round-trips through data/weapon-catalog.json and validates character ids', () => {
    const mod = { ...structuredClone(TEST_MOD), weaponCatalog: structuredClone(OVERLAY) } as ModPackage;
    const files = serializeModToProjectFiles(mod);
    expect(JSON.parse(files['data/weapon-catalog.json'])).toEqual(OVERLAY);
    const back = deserializeProjectFilesToMod(files);
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.mod.weaponCatalog).toEqual(OVERLAY);
    expect(serializeModToProjectFiles(structuredClone(TEST_MOD))['data/weapon-catalog.json']).toBeUndefined();

    files['data/weapon-catalog.json'] = JSON.stringify({ weapons: { bad: {} } });
    expect(deserializeProjectFilesToMod(files).ok).toBe(false);

    const ok = validateMod(mod);
    expect(ok.warnings.some((w) => w.path.startsWith('weaponCatalog'))).toBe(false);
    const bad = validateMod({ ...mod, weaponCatalog: { byCharacterId: { nobody: { '1': { weaponId: 'x' } } } } });
    expect(bad.warnings.some((w) => w.path === 'weaponCatalog.byCharacterId.nobody')).toBe(true);
  });
});
