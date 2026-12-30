import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createBattleState, executeSkill } from '../presets/classicWuxia/battleEngine';
import { createRoleInstance } from '../rpg/roleLogic';
import { setModRulesSource } from '../rules/modRules';
import { SceneNpcSchema, type ModPackage } from '../schema/modSchema';
import {
  applyNativeWuxiaMaterials,
  isTerrainMeshNode,
} from '../../engine/pipeline/NativeMaterialSystem';
import { repairUnskinnedSkinNodes } from '../../engine/pipeline/NativeSceneComposer';
import {
  clearStoreEntryCoverCacheForMod,
  resolveStoreEntryAssetUrl,
  setActiveModAssetContext,
} from '../../platform/localWorkspace';
import { useGameStore } from '../../store/gameStore';
import { createBlankMod } from '../../data/blankMod';

function makeMinimalMod(): ModPackage {
  const base = createBlankMod();
  const tpl = base.characters[0];
  return {
    ...base,
    characters: [
      ...base.characters,
      { ...tpl, id: '76', name: '王语嫣', title: '正线', sex: 1 },
      { ...tpl, id: '445', name: '王语嫣', title: '邪线', sex: 1 },
    ],
  };
}

afterEach(() => {
  setModRulesSource(() => null);
  clearStoreEntryCoverCacheForMod();
});

describe('Feedback batch Rows 314-327 regressions', () => {
  it('Row 314: resolveStoreEntryAssetUrl isolates local-path covers from activeAssetContext', () => {
    setActiveModAssetContext(null, 'other-mod');
    const url = resolveStoreEntryAssetUrl(
      { id: 'imported-mod-a', projectFormat: 'storage' },
      'assets/ui/title_bg.png',
      'local'
    );
    expect(url).toBe('');
    const builtinUrl = resolveStoreEntryAssetUrl(
      { id: 'sample', projectFormat: 'single-file' },
      '/assets/jyx2/ui/cover.png'
    );
    expect(builtinUrl).toContain('/assets/jyx2/ui/cover.png');
  });

  it('Row 315: Beiming MP-drain respects attrCaps.maxMp (999) and live +maxMp equipment cap', () => {
    const base = makeMinimalMod();
    const drainSkill = {
      ...base.skills[0],
      id: 'test_beiming',
      name: '北冥神功',
      damageType: 1,
      mpCost: 10,
      levels: Array.from({ length: 10 }, () => ({
        power: 0,
        castRange: 4,
        coverSize: 0,
        killMp: 200,
        addMp: 200,
      })),
    };
    const mpBelt = {
      ...base.items[0],
      id: 'mp_belt',
      name: '聚气带',
      type: 'armor' as const,
      addMaxMp: 150,
    };
    const drainMod: ModPackage = {
      ...base,
      skills: [...base.skills, drainSkill],
      items: [...base.items, mpBelt],
    };
    const heroRole = {
      ...createRoleInstance(drainMod.characters[0]),
      hp: 500,
      maxHp: 500,
      mp: 950,
      maxMp: 990,
      tili: 100,
      armorId: 'mp_belt',
      skills: [{ skillId: 'test_beiming', level: 10, exp: 0 }],
    };
    const enemyChar = drainMod.characters[1];
    const battleDef = {
      id: 'b_beiming',
      name: '测试战',
      sceneId: drainMod.startSceneId,
      bgmId: '0',
      maxPartySize: 6,
      enemies: [{ characterId: enemyChar.id }],
      rewardExp: 0,
      rewardSilver: 0,
      rewardItems: [],
      canRetreat: false,
    };
    const state = createBattleState(battleDef, [heroRole], drainMod);
    const pUnit = state.units.find((u) => u.team === 'player')!;
    const eUnit = state.units.find((u) => u.team === 'enemy')!;
    const drainPlayer = { ...pUnit, hasActed: false };
    const drainEnemy = {
      ...eUnit,
      col: pUnit.col + 1,
      row: pUnit.row,
      role: { ...eUnit.role, hp: 500, maxHp: 500, mp: 800, maxMp: 800 },
    };
    const drainState = {
      ...state,
      units: [drainPlayer, drainEnemy],
      turnOrder: [drainPlayer.unitId, drainEnemy.unitId],
      activeUnitIndex: 0,
    };
    const res = executeSkill(
      drainState,
      drainPlayer.unitId,
      'test_beiming',
      { col: drainEnemy.col, row: drainEnemy.row },
      drainMod,
      () => 0.99
    );
    expect(res.ok).toBe(true);
    const updatedCaster = res.state.units.find((u) => u.unitId === drainPlayer.unitId)!;
    // Classic attrCaps.maxMp is 999: base maxMp must NOT exceed 999 during battle
    expect(updatedCaster.role.maxMp).toBeLessThanOrEqual(999);
    // With +150 equipment bonus, effective maxMp is up to 999 + 150 = 1149
    expect(updatedCaster.role.mp).toBeGreaterThan(950);
    expect(updatedCaster.role.mp).toBeLessThanOrEqual(updatedCaster.role.maxMp + 150);
  });

  it('Rows 316 & 318: repairUnskinnedSkinNodes handles GLTFLoader deduplicated _Skin_N suffixes', () => {
    const root = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const prefab = new THREE.Group();
      prefab.name = i === 0 ? '郭襄_prefab' : `郭襄_prefab_${i}`;
      const hairTarget = new THREE.Group();
      hairTarget.name = i === 0 ? '头发' : `头发_${i}`;
      hairTarget.userData = { _jyx3OrigName: '头发' };
      hairTarget.position.set(0, 1.563, -0.021);
      const hairMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2));
      hairMesh.name = i === 0 ? '头发_Skin' : `头发_Skin_${i}`;
      hairMesh.userData = { _jyx3OrigName: '头发_Skin' };
      prefab.add(hairTarget, hairMesh);
      root.add(prefab);
    }
    const count = repairUnskinnedSkinNodes(root);
    expect(count).toBe(3);
    root.children.forEach((prefab) => {
      const mesh = prefab.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh;
      expect(mesh.position.y).toBeCloseTo(1.563, 3);
      expect(mesh.position.z).toBeCloseTo(-0.021, 3);
    });
  });

  it('Row 319: SceneNpcSchema accepts optional idleAnimation field', () => {
    const parsed = SceneNpcSchema.parse({
      id: 'npc_test',
      characterId: '0',
      position: { x: 0, y: 0, z: 0 },
      idleAnimation: 'laying',
    });
    expect(parsed.idleAnimation).toBe('laying');
  });

  it('Row 320: isTerrainMeshNode recognizes GLTFLoader deduplicated multi-terrain nodes', () => {
    const t0 = new THREE.Mesh();
    t0.name = 'Terrain';
    const t1 = new THREE.Mesh();
    t1.name = 'Terrain_1';
    const t2 = new THREE.Mesh();
    t2.name = 'Terrain_2';
    t2.userData = { _jyx3OrigName: 'Terrain' };
    const rock = new THREE.Mesh();
    rock.name = 'Rock_1';
    expect(isTerrainMeshNode(t0)).toBe(true);
    expect(isTerrainMeshNode(t1)).toBe(true);
    expect(isTerrainMeshNode(t2)).toBe(true);
    expect(isTerrainMeshNode(rock)).toBe(false);
  });

  it('Row 324: inTeam strictly matches characterId without equating same-name characters', () => {
    const mod = makeMinimalMod();
    const store = useGameStore.getState();
    store.setActiveMod(mod);
    store.startNewGame();
    const host = useGameStore.getState()._createLuaBridgeHost();
    // Only join 王语嫣 id=445, NOT id=76
    host.join(445, false);
    expect(host.inTeam(445)).toBe(true);
    expect(host.inTeam(76)).toBe(false);
    // Leaving id=76 must NOT remove id=445
    host.leave(76, false);
    expect(host.inTeam(445)).toBe(true);
  });

  it('Row 327: world-baked grass meshes get root-anchored uWindBaseY and quadratic bend sway', () => {
    const group = new THREE.Group();
    const geo = new THREE.BoxGeometry(0.4, 0.65, 0.4);
    geo.translate(0, 4.9375 + 0.325, 0);
    const mat = new THREE.MeshStandardMaterial({ name: 'SA_9' });
    mat.userData = { jyx2Shader: 'grass' };
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    applyNativeWuxiaMaterials(group, { defaultShader: 'static', isWorldMap: true });
    const converted = mesh.material as unknown as THREE.MeshBasicMaterial;
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '',
    };
    converted.onBeforeCompile(shader as never, {} as never);
    expect(Number(shader.uniforms.uWindBaseY?.value)).toBeCloseTo(4.9375, 3);
    expect(shader.vertexShader).toContain('uWindBaseY');
    expect(shader.vertexShader).toContain('smoothstep');
  });
});
