import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import * as AssetCache from '../../engine/core/AssetCache';
import {
  isAncestorUnityNodePath,
  isSelfUnityNodePath,
  setSceneObjectVisible,
} from '../rpg/sceneObjects';
import { resolveRoamingMerchantEventId } from '../save/legacyTriggerRepair';
import { markHiddenSelfSubtrees } from '../../engine/pipeline/NativeSceneComposer';
import { buildTerrainHeightField } from '../../engine/pipeline/TerrainGrid';
import { WeatherGroundDecals } from '../../engine/pipeline/WeatherGroundDecals';
import { AtmosphereParticles } from '../../engine/pipeline/AtmosphereParticles';
import {
  applyNativeWuxiaMaterials,
  patchStylizedWuxiaLambert,
  type WeatherGroundUniforms,
} from '../../engine/pipeline/NativeMaterialSystem';
import { upgradeTerrainMaterial } from '../../engine/pipeline/NativeTerrainSystem';
import { computeTransportWeiPatch } from '../../store/gameStore';
import type { ModPackage } from '../schema/modSchema';

describe('QQ Docs feedback round rows 205–212', () => {
  it('Row 205: terrain height field, weather ground decals, bounce/settle particles, and optional terrain sampler', () => {
    const geo = new THREE.PlaneGeometry(20, 20, 4, 4);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, pos.getX(i) * 0.25 + 2);
    }
    const terrain = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    const hf = buildTerrainHeightField(terrain);
    expect(hf).not.toBeNull();
    expect(hf!.texture.image.width).toBe(5);
    expect(hf!.texture.image.height).toBe(5);

    const particles = new AtmosphereParticles();
    particles.setGroundHeightField(hf);
    particles.setGroundEffect('bounce');
    expect(particles.material.uniforms.uHasGround.value).toBe(1);
    expect(particles.material.uniforms.uGroundEffect.value).toBe(1);
    particles.setGroundEffect('settle');
    expect(particles.material.uniforms.uGroundEffect.value).toBe(3);

    const decals = new WeatherGroundDecals();
    decals.setGroundHeightField(hf);
    decals.configure('ripple', 1, 1, false);
    expect(decals.visible).toBe(true);
    expect(decals.count).toBeGreaterThan(0);
    decals.configure('settle', 1, 0.5, false);
    expect(decals.visible).toBe(true);
    decals.configure('bounce', 1, 1, false);
    expect(decals.visible).toBe(false);
    expect(decals.count).toBe(0);

    const mat = new THREE.MeshLambertMaterial();
    patchStylizedWuxiaLambert(mat, { surface: 'terrain' });
    const wg = mat.userData.__jyx3WeatherGround as WeatherGroundUniforms;
    expect(wg).toBeDefined();
    expect(mat.customProgramCacheKey()).toContain(':wgm0');
    const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    wg.setMap(dummyTex);
    expect(mat.customProgramCacheKey()).toContain(':wgm1');
    wg.setMap(null);
    expect(mat.customProgramCacheKey()).toContain(':wgm0');

    // Named Terrain mesh with plain MeshStandardMaterial (no jyx2Shader tag) must still get weather ground uniforms.
    const plainGroup = new THREE.Group();
    const plainTerrain = new THREE.Mesh(geo.clone(), new THREE.MeshStandardMaterial());
    plainTerrain.name = 'Terrain';
    plainGroup.add(plainTerrain);
    applyNativeWuxiaMaterials(plainGroup, { defaultShader: 'static', terrainMesh: plainTerrain });
    const plainMat = plainTerrain.material as unknown as THREE.MeshLambertMaterial;
    const plainWg = plainMat.userData.__jyx3WeatherGround as WeatherGroundUniforms;
    expect(plainWg).toBeDefined();
    expect(plainMat.customProgramCacheKey()).toContain(':wgm0');
    plainWg.setMap(dummyTex);
    expect(plainMat.customProgramCacheKey()).toContain(':wgm1');
    plainWg.setMap(null);
    plainMat.dispose();
    plainTerrain.geometry.dispose();

    // upgradeTerrainMaterial must preserve base :wgm0 / :wgm1 cache key switching.
    const texSpy = vi.spyOn(AssetCache, 'loadCachedTexture').mockImplementation(() => new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1));
    try {
      const splatTerrain = new THREE.Mesh(geo.clone(), new THREE.MeshStandardMaterial());
      splatTerrain.name = 'Terrain';
      upgradeTerrainMaterial(splatTerrain, {
        splatUrls: ['assets/test_splat0.png'],
        layers: [{ url: 'assets/test_layer0.png', repeatX: 4, repeatY: 4 }],
      });
      const splatMat = splatTerrain.material as unknown as THREE.MeshLambertMaterial;
      const splatWg = splatMat.userData.__jyx3WeatherGround as WeatherGroundUniforms;
      expect(splatWg).toBeDefined();
      expect(splatMat.customProgramCacheKey()).toContain(':wgm0');
      splatWg.setMap(dummyTex);
      expect(splatMat.customProgramCacheKey()).toContain(':wgm1');
      splatWg.setMap(null);
      expect(splatMat.customProgramCacheKey()).toContain(':wgm0');
      splatMat.dispose();
      splatTerrain.geometry.dispose();
    } finally {
      texSpy.mockRestore();
    }

    dummyTex.dispose();
    mat.dispose();
    decals.dispose();
    particles.dispose();
    hf!.dispose();
    geo.dispose();
  });

  it('Row 206: resolveRoamingMerchantEventId strips events/ prefix and computeTransportWeiPatch moves Wei Xiaobao', () => {
    expect(
      resolveRoamingMerchantEventId({
        scripts: {
          'events/937': 'ctx.modifyEvent(-2, -2, -2, -2, 938, -1, -1); ctx.weiShop();',
          'events/938': 'ctx.weiShop();',
        },
      })
    ).toBe('lua:938');

    const mod = {
      id: 'test-wei',
      name: 'test',
      version: '1.0.0',
      startSceneId: '1',
      scripts: {
        'events/937': 'ctx.modifyEvent(-2,-2,-2,-2,938,-1,-1); ctx.weiShop();',
        'events/938': 'ctx.weiShop();',
      },
      shops: [
        { id: '1', name: '河洛客栈', triggerEventId: '16', items: [] },
        { id: '3', name: '有间客栈', triggerEventId: '14', items: [] },
      ],
      scenes: [
        {
          id: '1',
          name: '河洛客栈',
          npcs: [
            {
              id: 'wei_1',
              displayName: '韦小宝',
              position: { x: 0, y: 0, z: 0 },
              eventIndex: 16,
              eventId: 'lua:937',
              hiddenByDefault: false,
              targetNodePaths: ['Level/Dynamic/韦小宝'],
            },
          ],
        },
        {
          id: '3',
          name: '有间客栈',
          npcs: [
            {
              id: 'wei_3',
              displayName: '韦小宝',
              position: { x: 0, y: 0, z: 0 },
              eventIndex: 14,
              eventId: 'lua:938',
              hiddenByDefault: true,
              targetNodePaths: ['Level/Dynamic/韦小宝'],
            },
          ],
        },
      ],
    } as unknown as ModPackage;

    const rt = {
      sceneId: '1',
      playerPos: { x: 0, y: 0, z: 0, rotY: 0 },
      playerName: '小虾米',
      silver: 0,
      party: [],
      inventory: [],
      openedChests: [],
      openedChestIds: [],
      triggeredOnce: [],
      eventOverrides: { '1:16': { interactiveEventId: 'lua:events/938' } },
      eventCounters: {},
      fixObjectFlags: {},
      sceneObjectStates: {},
      hiddenEntities: [],
      flags: {},
      modData: {},
    };
    const patch = computeTransportWeiPatch(mod, rt, () => 0);
    expect(patch).not.toBeNull();
    expect(patch!.nextInnId).toBe('3');
    expect(patch!.sceneObjectStates['1:Dynamic/韦小宝']).toBe(false);
    expect(patch!.sceneObjectStates['3:Dynamic/韦小宝']).toBe(true);
    expect(patch!.eventOverrides['1:16'].interactiveEventId).toBe('-1');
    expect(patch!.eventOverrides['3:14'].interactiveEventId).toBe('lua:938');
    expect(patch!.hiddenEntities).toContain('wei_1');
    expect(patch!.hiddenEntities).toContain('show:wei_3');
  });

  it('Row 207: inventory.css .team-data .ink-vitals uses responsive auto-fit grid instead of fixed 3 columns', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../../ui/game/inventory.css'), 'utf-8');
    const blocks = css.match(/\.team-data\s+\.ink-vitals\s*\{[^}]*\}/g) ?? [];
    expect(blocks.length).toBeGreaterThanOrEqual(2);
    for (const block of blocks) {
      expect(block).toContain('repeat(auto-fit,');
      expect(block).not.toContain('repeat(3,');
    }
    expect(css).toContain('.team-data .ink-actions .ink-danger');
  });

  it('Row 209: markHiddenSelfSubtrees hides nested child nodes under hiddenByDefault parents', () => {
    const root = new THREE.Group();
    const parent = new THREE.Group();
    parent.name = '耶律齐事件';
    parent.userData.hiddenByDefault = true;
    parent.userData._jyx2HiddenRoot = true;
    parent.visible = false;
    const rider = new THREE.Group();
    rider.name = '蒙古骑兵';
    rider.visible = true;
    parent.add(rider);
    const npc = new THREE.Group();
    npc.name = '耶律齐';
    npc.visible = true;
    parent.add(npc);
    root.add(parent);

    const nodesByPath = new Map<string, THREE.Object3D[]>([
      ['Level/NPC/耶律齐事件', [parent]],
      ['Level/NPC/耶律齐事件/蒙古骑兵', [rider]],
      ['Level/NPC/耶律齐事件/耶律齐', [npc]],
    ]);
    const marked = markHiddenSelfSubtrees(root, nodesByPath, ['Level/NPC/耶律齐事件/蒙古骑兵']);
    expect(marked).toBe(1);
    expect(rider.visible).toBe(false);
    expect(rider.userData.hiddenByDefault).toBe(true);
    expect(rider.userData._jyx2HiddenRoot).toBe(true);
    expect(npc.visible).toBe(true);
  });

  it('Row 211: parent SetActive(true) does not force hiddenByDefault or explicitly hidden children visible', () => {
    expect(isSelfUnityNodePath('Level/NPC/普通/郭芙2', 'NPC/普通')).toBe(false);
    expect(isAncestorUnityNodePath('Level/NPC/普通/郭芙2', 'NPC/普通')).toBe(true);
    expect(isSelfUnityNodePath('Level/NPC/普通/郭芙2', 'NPC/普通/郭芙2')).toBe(true);

    const mod = {
      scenes: [
        {
          id: '90',
          npcs: [
            {
              id: 'npc_in',
              displayName: '郭芙',
              hiddenByDefault: false,
              targetNodePaths: ['Level/NPC/普通/郭芙'],
            },
            {
              id: 'npc_out',
              displayName: '郭芙2',
              hiddenByDefault: true,
              targetNodePaths: ['Level/NPC/普通/郭芙2'],
            },
          ],
        },
      ],
    } as unknown as ModPackage;

    // 1. Hide parent container NPC/普通
    const s1 = setSceneObjectVisible(mod, { hiddenEntities: [], sceneObjectStates: {} }, '90', 'NPC/普通', false);
    expect(s1.hiddenEntities).toContain('npc_in');
    expect(s1.hiddenEntities).toContain('npc_out');

    // 2. Show parent container NPC/普通 -> restores default-visible npc_in, NEVER adds show:npc_out
    const s2 = setSceneObjectVisible(mod, s1, '90', 'NPC/普通', true);
    expect(s2.hiddenEntities).not.toContain('npc_in');
    expect(s2.hiddenEntities).not.toContain('show:npc_out');

    // 3. Explicitly hide npc_in, then show parent container NPC/普通 again -> npc_in stays hidden
    const s3 = setSceneObjectVisible(mod, s2, '90', 'NPC/普通/郭芙', false);
    expect(s3.hiddenEntities).toContain('npc_in');
    const s4 = setSceneObjectVisible(mod, s3, '90', 'NPC/普通', true);
    expect(s4.hiddenEntities).toContain('npc_in');
    expect(s4.hiddenEntities).not.toContain('show:npc_in');
    expect(s4.hiddenEntities).not.toContain('show:npc_out');

    // Case C: Inactive parent folder NPC/邪线 containing nested hiddenSelfNodePaths entry Level/NPC/邪线/大婚
    const modC = {
      scenes: [
        {
          id: '22',
          hiddenSelfNodePaths: ['Level/NPC/邪线/大婚'],
          npcs: [
            {
              id: 'npc_evil_active',
              displayName: '公孙止',
              hiddenByDefault: true,
              targetNodePaths: ['Level/NPC/邪线/公孙止'],
            },
            {
              id: 'npc_evil_wedding',
              displayName: '公孙绿萼2',
              hiddenByDefault: true,
              targetNodePaths: ['Level/NPC/邪线/大婚/公孙绿萼2'],
            },
          ],
        },
      ],
    } as unknown as ModPackage;
    const c1 = setSceneObjectVisible(modC, { hiddenEntities: [], sceneObjectStates: {} }, '22', 'NPC/邪线', true);
    expect(c1.hiddenEntities).toContain('show:npc_evil_active');
    expect(c1.hiddenEntities).not.toContain('show:npc_evil_wedding');
    const c2 = setSceneObjectVisible(modC, c1, '22', 'NPC/邪线/大婚', true);
    expect(c2.hiddenEntities).toContain('show:npc_evil_wedding');
  });

  it('Row 208 & 212: source invariants for scoped movePlayerToNamedNode, multi-terrain border skip, and occluded click guard', () => {
    const engineSrc = fs.readFileSync(path.resolve(__dirname, '../../engine/WuxiaEngine.ts'), 'utf-8');
    expect(engineSrc).toContain("cleanParent === 'Triggers' || cleanParent.endsWith('/Triggers')");
    expect(engineSrc).toContain('const rootTarget = this.composedScene.root ?? this.composedScene.glbRoot;');
    expect(engineSrc).toContain('if (finalDist > maxReach) return;');

    const composerSrc = fs.readFileSync(path.resolve(__dirname, '../../engine/pipeline/NativeSceneComposer.ts'), 'utf-8');
    expect(composerSrc).toContain('terrainMeshes.length !== 1 ? null : terrainMesh');
    expect(composerSrc).toContain('obj.userData?.hiddenSelf === true');
  });
});
