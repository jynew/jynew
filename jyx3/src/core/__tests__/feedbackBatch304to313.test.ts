import { describe, expect, it } from 'vitest';
import { createBattleState, executeItemInBattle } from '../presets/classicWuxia/battleEngine';
import { createRoleInstance, limitRoleAttrs } from '../presets/classicWuxia/roleLogic';
import {
  detectWeaponBoneFamily,
  resolveWeaponMountWithSource,
  type Jyx2WeaponCatalog,
} from '../presets/classicWuxia/jyx2WeaponTypes';
import {
  normalizeLegacyUnityPath,
  setSceneObjectVisible,
} from '../rpg/sceneObjects';
import { createGlbPathMatcher, matchesGlbPath } from '../../engine/core/glbNodeIndex';
import { sanitizeSceneWeather } from '../runtime/tsModRuntime';
import {
  planGlbDependencies,
  planModAssets,
  planSceneMetaDependencies,
} from '../store/modAssetPlan';
import { createBlankMod } from '../../data/blankMod';
import type { ItemDef, ModPackage } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('Feedback batch 304-313 engine regressions', () => {
  it('Row 306: does not clamp enemy maxHp/maxMp down to 9999 on consumable use or limitRoleAttrs(inParty=false)', () => {
    const mod: ModPackage = structuredClone(TEST_MOD);
    const pill: ItemDef = {
      id: '20',
      name: '天王保命丹',
      type: 'consumable',
      iconId: 'pill',
      price: 1000,
      description: '',
      consumable: true,
      attack: 0,
      defence: 0,
      qinggong: 0,
      maxHp: 0,
      maxMp: 0,
      hpRestore: 9999,
      mpRestore: 9999,
      tiliRestore: 100,
      hurtRestore: 100,
      poisonRestore: 500,
      poisonAttack: 0,
      expNeeded: 1,
    };
    mod.items.push(pill);

    const protDef = mod.characters.find((c) => c.id === mod.protagonistId)!;
    const baseBattle = mod.battles.find((b) => b.id === 'battle_village_spar')!;
    const state = createBattleState(baseBattle, [createRoleInstance(protDef)], mod);
    const bossUnit = state.units.find((u) => u.team === 'enemy')!;
    bossUnit.role.maxHp = 29999;
    bossUnit.role.hp = 10000;
    bossUnit.role.maxMp = 29999;
    bossUnit.role.mp = 0;

    const limitedOutOfParty = limitRoleAttrs(bossUnit.role, false);
    expect(limitedOutOfParty.maxHp).toBe(29999);
    expect(limitedOutOfParty.maxMp).toBe(29999);

    state.activeUnitIndex = state.turnOrder.indexOf(bossUnit.unitId);
    const res = executeItemInBattle(
      state,
      bossUnit.unitId,
      pill.id,
      { col: bossUnit.col, row: bossUnit.row },
      [{ itemId: pill.id, count: 30 }],
      mod,
      () => 0.5
    );
    expect(res.result.ok).toBe(true);
    const after = res.result.state.units.find((u) => u.unitId === bossUnit.unitId)!.role;
    expect(after.maxMp).toBe(29999);
    expect(after.maxHp).toBe(29999);
    expect(after.mp).toBe(9999);
  });

  it('Row 308: sanitizeSceneWeather forwards day/night theme, sun/ambient/fog colors, and sceneVariant', () => {
    const night = sanitizeSceneWeather({
      theme: 'night_inn',
      sceneVariant: 'night',
      sunElevation: 15,
      sunAzimuth: 240,
      sunColor: '#ffbe82',
      sunIntensity: 1.5,
      ambientColor: '#1a2340',
      fogColor: '#121828',
      exposure: 0.9,
    });
    expect(night).toEqual({
      theme: 'night_inn',
      sceneVariant: 'night',
      sunElevation: 15,
      sunAzimuth: 240,
      sunColor: '#ffbe82',
      sunIntensity: 1.5,
      ambientColor: '#1a2340',
      fogColor: '#121828',
      exposure: 0.9,
    });

    const resetDay = sanitizeSceneWeather({ sceneVariant: null, theme: 'invalid_theme' });
    expect(resetDay).toEqual({ sceneVariant: null });
  });

  it('Row 309: normalizes trailing slashes in ReplaceSceneObject and GLB path matching', () => {
    expect(normalizeLegacyUnityPath('NPC/others/')).toBe('NPC/others');
    expect(normalizeLegacyUnityPath('/Level//NPC/others///')).toBe('Level/NPC/others');

    const mod = createBlankMod();
    let vis = { hiddenEntities: [] as string[], sceneObjectStates: {} as Record<string, boolean> };
    vis = setSceneObjectVisible(mod, vis, '93', 'NPC/others', true);
    expect(vis.sceneObjectStates['93:NPC/others']).toBe(true);

    vis = setSceneObjectVisible(mod, vis, '93', 'NPC/others/', false);
    expect(vis.sceneObjectStates['93:NPC/others']).toBe(false);
    expect('93:NPC/others/' in vis.sceneObjectStates).toBe(false);

    expect(matchesGlbPath('Level/NPC/others', 'Level/NPC/others/')).toBe(true);
    const matcher = createGlbPathMatcher(['Level/NPC/others', 'Level/NPC/others/丘处机']);
    expect(matcher('Level/NPC/others/')).toEqual(['Level/NPC/others']);
  });

  it('Row 313: detects bone family mismatch and refuses copying custom 150x GLB donor onto default FBX', () => {
    expect(detectWeaponBoneFamily('QuickRigCharacter_RightHand')).toBe('quickrig');
    expect(detectWeaponBoneFamily('mixamorig:RightHand')).toBe('mixamo');

    const catalog: Jyx2WeaponCatalog = {
      version: 1,
      defaults: { '1': 'W_Right_SinSword', '2': 'W_Right_SinKnif', '3': 'W_Right_Gudgel' },
      weapons: {
        W_Right_SinSword: { id: 'W_Right_SinSword', fbxUrl: '/a.fbx', stripRootTransform: true },
        W_Right_SinKnif: { id: 'W_Right_SinKnif', fbxUrl: '/b.fbx', stripRootTransform: true },
        chengying_weapon: { id: 'chengying_weapon', url: 'assets/weapons/cy.glb', stripRootTransform: false },
      },
      byRoleName: {
        小龙女: {
          '1': {
            weaponCode: 1,
            bindBone: 'QuickRigCharacter_RightHand',
            weaponId: 'W_Right_SinSword',
            position: [-0.1, 0, 0],
            quaternion: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      },
      byModel: {},
      byCharacterId: {
        '63': {
          '1': {
            weaponCode: 1,
            bindBone: 'mixamorig:RightHand',
            weaponId: 'chengying_weapon',
            position: [0, 0.12, 0],
            quaternion: [0, 0, 0, 1],
            scale: [154.58, 154.58, 154.58],
          },
        },
      },
    };

    const hit = resolveWeaponMountWithSource(catalog, 1, { roleName: '小龙女', characterId: '738' });
    expect(hit?.source).toBe('byRoleName');
    const skipped = resolveWeaponMountWithSource(catalog, 1, {
      roleName: '小龙女',
      characterId: '738',
      skipRoleName: true,
    });
    expect(skipped).toBeNull();

    // Character 63 using weaponCode=2 must NOT inherit chengying_weapon's 154x scale onto W_Right_SinKnif!
    const knife = resolveWeaponMountWithSource(catalog, 2, { characterId: '63' });
    expect(knife).toBeNull();
  });

  it('Row 304: plans uiFontUrl, scene variants, meta terrainSplat/skybox, and GLB external dependencies', () => {
    const pkg = {
      meta: { id: 'jynewplus', uiFontUrl: 'assets/fonts/xfont.ttf' },
      scenes: [
        {
          id: '8',
          sceneGltfUrl: 'assets/scenes/08_dalunsi.glb',
          variants: {
            night: {
              sceneGltfUrl: 'assets/scenes/08_dalunsi_night.glb',
              sceneMetaUrl: 'assets/scenes/08_dalunsi_night.meta.json',
            },
          },
        },
      ],
    };
    const plan = planModAssets(pkg, 'https://example.com/mod/');
    const paths = plan.assets.map((a) => a.localPath);
    expect(paths).toContain('assets/fonts/xfont.ttf');
    expect(paths).toContain('assets/scenes/08_dalunsi_night.glb');
    expect(paths).toContain('assets/scenes/08_dalunsi_night.meta.json');

    const metaDeps = planSceneMetaDependencies(
      JSON.stringify({
        terrainSplat: {
          splatUrls: ['assets/scenes/1000.splat0.png'],
          layers: [{ url: 'assets/terrain-tiles/snow.jpg' }],
        },
        skybox: { baseUrl: 'assets/sky/day' },
      }),
      'https://example.com/mod/assets/scenes/1000.meta.json',
      'assets/scenes/1000.meta.json'
    );
    expect(metaDeps.map((d) => d.localPath)).toEqual([
      'assets/scenes/1000.splat0.png',
      'assets/terrain-tiles/snow.jpg',
      'assets/sky/day/px.jpg',
      'assets/sky/day/nx.jpg',
      'assets/sky/day/py.jpg',
      'assets/sky/day/ny.jpg',
      'assets/sky/day/pz.jpg',
      'assets/sky/day/nz.jpg',
    ]);

    // Build minimal valid GLB header + JSON chunk referencing ../shared/tex/a.webp & ../shared/mesh/b.bin
    const jsonBytes = new TextEncoder().encode(
      JSON.stringify({
        buffers: [{ uri: '../shared/mesh/b.bin', byteLength: 16 }],
        images: [{ uri: '../shared/tex/a.webp' }],
      })
    );
    const pad = (4 - (jsonBytes.length % 4)) % 4;
    const glb = new Uint8Array(20 + jsonBytes.length + pad);
    const dv = new DataView(glb.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, glb.length, true);
    dv.setUint32(12, jsonBytes.length + pad, true);
    dv.setUint32(16, 0x4e4f534a, true);
    glb.set(jsonBytes, 20);
    for (let i = 0; i < pad; i++) glb[20 + jsonBytes.length + i] = 0x20;

    const glbDeps = planGlbDependencies(
      glb,
      'https://example.com/mod/assets/scenes/1000_daditu1.glb',
      'assets/scenes/1000_daditu1.glb'
    );
    expect(glbDeps.map((d) => d.localPath)).toEqual([
      'assets/shared/mesh/b.bin',
      'assets/shared/tex/a.webp',
      'assets/scenes/1000_daditu1.terrain-v1.bin',
    ]);
  });
});
