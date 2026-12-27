import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildItemMap,
  canUseItem,
  createRoleInstance,
  getEffectiveStats,
  healAllyOutOfBattle,
  useItemOnRole,
} from '../presets/classicWuxia/roleLogic';
import {
  applyBattleUnitPatch,
  executeHealAction,
  executeItemInBattle,
  type BattleState,
  type BattleUnit,
} from '../presets/classicWuxia/battleEngine';
import type { CharacterDef, ItemDef, ModPackage } from '../schema/modSchema';
import { isChunkLoadError } from '../../platform/lazyWithRetry';
import {
  optimizeStaticSkinnedGroups,
  repairUnskinnedSkinNodes,
  syncCrowdBatchVisibility,
} from '../../engine/pipeline/NativeSceneComposer';
import { buildSceneSurfaceHeightField } from '../../engine/pipeline/TerrainGrid';
import { Jyx2VfxInstance, Jyx2VfxRuntime } from '../../engine/battle/Jyx2VfxPlayer';
import { NavMeshPathfinder, NAV_AREA_NORMAL } from '../../engine/character/NavMeshPathfinder';
import type { Jyx2VfxPrefabDef } from '../vfx/jyx2VfxTypes';

function makeTestChar(overrides: Partial<CharacterDef> = {}): CharacterDef {
  return {
    id: 'c_test',
    name: '钟灵',
    title: '',
    bio: '',
    portraitId: '1',
    modelStyle: 'hero',
    sex: 1,
    level: 10,
    exp: 0,
    maxHp: 1853,
    maxMp: 800,
    mpType: 'harmony',
    attack: 100,
    defence: 80,
    qinggong: 90,
    iq: 70,
    heal: 15,
    usePoison: 10,
    dePoison: 10,
    antiPoison: 20,
    quanzhang: 50,
    yujian: 78,
    shuadao: 30,
    qimen: 40,
    anqi: 25,
    wuxuechangshi: 10,
    pinde: 50,
    shengwang: 0,
    attackPoison: 0,
    zuoyouhubo: false,
    hpInc: 15,
    skills: [],
    items: [],
    ...overrides,
  };
}

function makeTestItem(overrides: Partial<ItemDef> = {}): ItemDef {
  return {
    id: 'item_test',
    name: '测试装备',
    iconId: '1',
    type: 'armor',
    price: 50,
    description: '',
    attack: 0,
    defence: 0,
    qinggong: 0,
    maxHp: 0,
    maxMp: 0,
    hpRestore: 0,
    mpRestore: 0,
    tiliRestore: 0,
    hurtRestore: 0,
    poisonRestore: 0,
    poisonAttack: 0,
    healGain: 0,
    usePoisonGain: 0,
    dePoisonGain: 0,
    antiPoisonGain: 0,
    quanzhangGain: 0,
    yujianGain: 0,
    shuadaoGain: 0,
    qimenGain: 0,
    anqiGain: 0,
    wuxueGain: 0,
    pindeGain: 0,
    grantsZuoyouhubo: false,
    expNeeded: 1,
    consumable: false,
    ...overrides,
  };
}

function makeTestMod(items: ItemDef[]): ModPackage {
  return {
    meta: {
      id: 'test-mod',
      name: 'Test Mod',
      version: '1.0.0',
      author: 'test',
      description: '',
    },
    protagonistId: 'c_test',
    startSceneId: 's1',
    scenes: [],
    characters: [makeTestChar()],
    skills: [],
    items,
    shops: [],
    events: [],
    battles: [],
  } as unknown as ModPackage;
}

describe('Rows 260-265 regression suite', () => {
  describe('Row 260: O(1) battle floor heightfield lookup', () => {
    it('samples static floor elevation via TerrainHeightField.sampleHeight without raycasts', () => {
      const root = new THREE.Group();
      const geo = new THREE.PlaneGeometry(20, 20, 4, 4);
      geo.rotateX(-Math.PI / 2);
      const floor = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      floor.position.set(0, 1.25, 0);
      root.add(floor);
      root.updateMatrixWorld(true);

      const hf = buildSceneSurfaceHeightField(root, { resolution: 64 });
      expect(hf).not.toBeNull();
      expect(typeof hf?.sampleHeight).toBe('function');
      const sampled = hf?.sampleHeight?.(0, 0);
      expect(sampled).not.toBeNull();
      expect(Math.abs((sampled ?? 0) - 1.25)).toBeLessThan(0.05);
      expect(hf?.sampleHeight?.(999, 999)).toBeNull();
      hf?.dispose();
    });
  });

  describe('Row 261: Dragon VFX pooled PointLights & AoE cap', () => {
    it('never adds dynamic PointLights inside Jyx2VfxInstance and pools lights on Jyx2VfxRuntime', () => {
      const host = new THREE.Group();
      const runtime = new Jyx2VfxRuntime(host);
      const pooledLights = host.children.filter((c) => c instanceof THREE.PointLight);
      expect(pooledLights.length).toBe(2);
      expect(pooledLights.every((l) => l.userData._vfxPooledLight === true)).toBe(true);

      const dragonPrefab: Jyx2VfxPrefabDef = {
        id: 'test_dragon_aoe',
        guid: 'test_guid',
        name: 'test_dragon_aoe',
        sourcePath: 'test/dragon.prefab',
        group: 'dragon',
        rotateBlock: false,
        duration: 1.5,
        emitters: [],
        flipbooks: [
          {
            name: 'test_fb',
            size: [2, 2, 1],
            fps: 16,
            frameCount: 16,
            tilesX: 4,
            tilesY: 4,
            lightColor: [1, 0.8, 0.3],
            lightRange: 8,
            material: { shaderKind: 'add', tintColor: [1, 1, 1, 1], emission: 1 },
          },
        ],
        meshes: [
          {
            name: 'test_dragon',
            isDragon: true,
            meshUrl: '',
            localPos: [0, 0, 0],
            localRot: [0, 0, 0, 1],
            localScale: [1, 1, 1],
            material: { shaderKind: 'add', tintColor: [1, 1, 1, 1], addColor: [0.9, 0.7, 0.3, 1], emission: 1 },
          },
        ],
      };

      const inst = new Jyx2VfxInstance(dragonPrefab, new THREE.Vector3(0, 0, 0));
      let embeddedLights = 0;
      inst.root.traverse((o) => {
        if (o instanceof THREE.PointLight) embeddedLights++;
      });
      expect(embeddedLights).toBe(0);
      inst.dispose();
      runtime.clear();
    });
  });

  describe('Row 262: Chunk error classification', () => {
    it('distinguishes dynamic import chunk load failures from normal runtime errors', () => {
      expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/Game-abc.js'))).toBe(true);
      expect(isChunkLoadError(new Error('Loading chunk 42 failed'))).toBe(true);
      expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true);
      expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    });
  });

  describe('Row 263: Unskinned _Skin repair & crowd batch child visibility sync', () => {
    it('copies sibling empty node transform onto identity non-skinned <Base>_Skin (Guo Xiang hair)', () => {
      const root = new THREE.Group();
      const charRoot = new THREE.Group();
      charRoot.name = '郭襄_prefab';

      const hairEmpty = new THREE.Object3D();
      hairEmpty.name = '头发';
      hairEmpty.position.set(0, 1.56295, -0.0208115);

      const hairSkin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial());
      hairSkin.name = '头发_Skin';
      hairSkin.position.set(0, 0, 0);

      charRoot.add(hairEmpty, hairSkin);
      root.add(charRoot);

      const repaired = repairUnskinnedSkinNodes(root);
      expect(repaired).toBe(1);
      expect(hairSkin.position.y).toBeCloseTo(1.56295, 4);
      expect(hairSkin.position.z).toBeCloseTo(-0.0208115, 4);
    });

    it('keeps small 3-character story squads native and syncs per-slot visibility for 6+ crowds', () => {
      const makeSkinnedGeo = () => {
        const g = new THREE.BoxGeometry(0.5, 1, 0.5);
        const count = g.getAttribute('position').count;
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
        const w = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) w[i * 4] = 1;
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
        return g;
      };
      const makeSoldier = (name: string, parts: number, x: number, sharedGeo: THREE.BufferGeometry, sharedMat: THREE.Material) => {
        const g = new THREE.Group();
        g.name = name;
        g.position.set(x, 0, 0);
        const bone = new THREE.Bone();
        g.add(bone);
        const skel = new THREE.Skeleton([bone]);
        for (let p = 0; p < parts; p++) {
          const sk = new THREE.SkinnedMesh(sharedGeo, sharedMat);
          sk.name = `${name}_part_${p}`;
          sk.bind(skel);
          g.add(sk);
        }
        return g;
      };

      const sharedGeo = makeSkinnedGeo();
      const sharedMat = new THREE.MeshStandardMaterial();

      // Case A: 3 horsemen × 10 skinned parts = 30 primitives (>= 24), but only 3 distinct children (< 6) -> stays native!
      const rootSmall = new THREE.Group();
      const npcSmall = new THREE.Group();
      npcSmall.name = 'NPC';
      const squad = new THREE.Group();
      squad.name = '郭襄剧情';
      for (let i = 0; i < 3; i++) squad.add(makeSoldier(`蒙古骑兵${i + 1}`, 10, i * 2, sharedGeo, sharedMat));
      npcSmall.add(squad);
      rootSmall.add(npcSmall);

      const resSmall = optimizeStaticSkinnedGroups(rootSmall, [], new Set(), 24);
      expect(resSmall.bakedSkinnedCount).toBe(0);

      // Case B: 8 horsemen × 4 skinned parts = 32 primitives (>= 24) and 8 children (>= 6) -> batched, and hiding child zeroes its slots!
      const rootLarge = new THREE.Group();
      const npcLarge = new THREE.Group();
      npcLarge.name = 'NPC';
      const wave = new THREE.Group();
      wave.name = '第1波';
      const soldiers: THREE.Group[] = [];
      for (let i = 0; i < 8; i++) {
        const s = makeSoldier(`蒙古骑兵${i + 1}`, 4, i * 2, sharedGeo, sharedMat);
        soldiers.push(s);
        wave.add(s);
      }
      npcLarge.add(wave);
      rootLarge.add(npcLarge);

      const resLarge = optimizeStaticSkinnedGroups(rootLarge, [], new Set(), 24);
      expect(resLarge.bakedSkinnedCount).toBe(32);

      const inst = wave.children.find((c) => c instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
      expect(inst).toBeDefined();

      // Hide soldier 0 -> its 4 slots should be zero-scaled after syncCrowdBatchVisibility
      soldiers[0].visible = false;
      syncCrowdBatchVisibility(rootLarge);
      const m = new THREE.Matrix4();
      const scale = new THREE.Vector3();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      inst.getMatrixAt(0, m);
      m.decompose(pos, quat, scale);
      expect(scale.length()).toBe(0);

      // Soldier 1 remains visible
      inst.getMatrixAt(4, m);
      m.decompose(pos, quat, scale);
      expect(scale.length()).toBeGreaterThan(0.5);

      // Show soldier 0 again -> restored!
      soldiers[0].visible = true;
      syncCrowdBatchVisibility(rootLarge);
      inst.getMatrixAt(0, m);
      m.decompose(pos, quat, scale);
      expect(scale.length()).toBeGreaterThan(0.5);
    });
  });

  describe('Row 264: Equipment bonus stats (yujian, maxHp, wuxue, heal, etc.)', () => {
    it('applies secondary & maxHp equipment bonuses across getEffectiveStats, conditions, unequip, heal, and battle patch', () => {
      const swordSheath = makeTestItem({ id: '2268', name: '碧玉剑鞘', type: 'armor', yujianGain: 50, conditions: { yujian: 20 } });
      const mirrorArmor = makeTestItem({ id: '2267', name: '龙纹护心镜', type: 'armor', maxHp: 5000 });
      const wuxueBook = makeTestItem({ id: '9901', name: '武常宝典', type: 'weapon', wuxueGain: 200, healGain: 30, anqiGain: 40 });
      const needSwordManual = makeTestItem({ id: '9902', name: '剑法秘籍', type: 'manual', conditions: { yujian: 120 } });
      const bigMedicine = makeTestItem({ id: '9903', name: '大还丹', type: 'consumable', hpRestore: 4000, consumable: true });

      const mod = makeTestMod([swordSheath, mirrorArmor, wuxueBook, needSwordManual, bigMedicine]);
      const itemsById = buildItemMap(mod);
      let role = createRoleInstance(makeTestChar());

      // Equip 2268 碧玉剑鞘 (+50 yujian) + 9901 (+200 wuxue, +30 heal, +40 anqi)
      role = useItemOnRole(role, swordSheath, mod).role;
      role = useItemOnRole(role, wuxueBook, mod).role;
      const eff1 = getEffectiveStats(role, itemsById);
      expect(eff1.yujian).toBe(128);
      expect(eff1.wuxuechangshi).toBe(210);
      expect(eff1.heal).toBe(45);
      expect(eff1.anqi).toBe(65);

      // Manual requiring yujian >= 120 now passes with 2268 equipped!
      expect(canUseItem(role, needSwordManual, null, itemsById).ok).toBe(true);

      // Out-of-battle heal threshold (>= 20) passes with +30 heal weapon!
      const wounded = createRoleInstance(makeTestChar({ id: 'ally2', maxHp: 1000 }));
      wounded.hp = 500;
      const healRes = healAllyOutOfBattle(role, wounded, mod);
      expect(healRes.ok).toBe(true);
      expect(healRes.target.hp).toBeGreaterThan(500);

      // Swap armor to 2267 龙纹护心镜 (+5000 maxHp -> effective 6853)
      role = useItemOnRole(role, mirrorArmor, mod).role;
      const eff2 = getEffectiveStats(role, itemsById);
      expect(eff2.maxHp).toBe(6853);

      // In battle: item heal, skill heal, and battle patch preserve HP up to 6853!
      const unit: BattleUnit = {
        unitId: 'u1',
        team: 'player',
        col: 1,
        row: 1,
        facingRotY: 0,
        alive: true,
        hasMoved: false,
        hasActed: false,
        role: { ...role, hp: 1853 },
      };
      const battle: BattleState = {
        battleId: 'b1',
        battleName: '测试战',
        sceneId: 's1',
        canRetreat: true,
        status: 'ongoing',
        round: 1,
        turnSeq: 1,
        activeUnitIndex: 0,
        turnOrder: ['u1'],
        units: [unit],
        grid: { cols: 8, rows: 8, cellSize: 1.5, originX: 0, originZ: 0, cells: {} },
        logs: [],
        lastPopups: [],
      };

      const itemUse = executeItemInBattle(
        battle,
        'u1',
        '9903',
        { col: 1, row: 1 },
        [{ itemId: '9903', count: 1 }],
        mod,
        () => 0
      );
      expect(itemUse.result.ok).toBe(true);
      const healedHp = itemUse.result.state.units[0].role.hp;
      expect(healedHp).toBeGreaterThan(5000);
      expect(healedHp).toBeLessThanOrEqual(6853);

      // applyBattleUnitPatch with mod must NOT chop HP back down to base maxHp (1853)!
      const patchedUnit = structuredClone(itemUse.result.state.units[0]);
      applyBattleUnitPatch(patchedUnit, { role: { hurt: 0 } }, mod);
      expect(patchedUnit.role.hp).toBe(healedHp);

      // Battle heal action allows healing above base maxHp when wearing 2267
      const battleForHeal: BattleState = {
        ...battle,
        units: [{ ...unit, role: { ...role, hp: 3000, tili: 100 } }],
      };
      const bHeal = executeHealAction(battleForHeal, 'u1', { col: 1, row: 1 }, mod, () => 0);
      expect(bHeal.ok).toBe(true);
      expect(bHeal.state.units[0].role.hp).toBeGreaterThan(3000);

      // Unequipping 2267 clamps HP cleanly back down to base maxHp (1853)
      const boostedRole = { ...role, hp: 5500 };
      const unequipped = useItemOnRole(boostedRole, mirrorArmor, mod).role;
      expect(unequipped.armorId).toBeUndefined();
      expect(unequipped.hp).toBe(1853);
    });
  });

  describe('Row 265: NavMesh obstacle avoidance in samplePosition', () => {
    it('pushes a target point inside a blocking obstacle onto the nearest clear walkable point', () => {
      // Build a flat 10x10 walkable NavMesh centered at origin
      const nav = new NavMeshPathfinder(
        {
          vertices: [-5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5],
          indices: [0, 1, 2, 0, 2, 3],
          areas: [0, 0],
        },
        4
      );
      nav.setCharacterObstacles([
        {
          nodePath: 'Level/NPC/最终NPC/张真人',
          shape: 'capsule',
          carve: true,
          activeByDefault: true,
          center: [0, 0.9, 0],
          halfExtents: [0.4, 0.9, 0.4],
          axisX: [1, 0],
          axisZ: [0, 1],
        },
      ]);
      const res = nav.samplePosition({ x: 0, y: 0, z: 0 }, 2.5, NAV_AREA_NORMAL);
      expect(res).not.toBeNull();
      const distFromObstacle = Math.hypot(res!.x, res!.z);
      expect(distFromObstacle).toBeGreaterThanOrEqual(0.7);
      expect(distFromObstacle).toBeLessThanOrEqual(1.5);
    });
  });
});
