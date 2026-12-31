import { describe, expect, it, vi } from 'vitest';
import {
  BattleDefSchema,
  CharacterDefSchema,
  ItemDefSchema,
  ModMediaPackDeclSchema,
  ModPackageSchema,
  SceneBoatSpawnSchema,
  SceneDefSchema,
  SceneVfxEmitterSchema,
  SkillDefSchema,
  type ModPackage,
} from '../schema/modSchema';
import { resolveLoadingScreenState } from '../extensions/loadingScreen';
import { findAssetReferences } from '../mod/assetUsage';
import { rewriteModAssetUrls } from '../store/modSourceSchema';
import {
  buildGridFromBattleMeta,
  createBattleState,
  estimateItemDamage,
} from '../battle/battleEngine';
import { previewAt, targetOptions } from '../battle/tacticalPreview';
import { applyExpAndLevelUp, createRoleInstance, getManualStepExpNeeded } from '../presets/classicWuxia/roleLogic';
import { exportBuiltinTableToCsv, parseBuiltinTableCsvImport } from '../editor/configTableCsv';
import { SceneVfxSystem } from '../../engine/pipeline/SceneVfxSystem';
import { useGameStore } from '../../store/gameStore';
import type { CoreHookInvoker } from '../extensions/coreHookTypes';

function makeMinimalMod(): ModPackage {
  return ModPackageSchema.parse({
    meta: {
      id: 'test-338-345',
      name: '测试MOD',
      version: '1.0.0',
      author: '测试作者',
    },
    startSceneId: '0',
    protagonistId: '0',
    characters: [
      CharacterDefSchema.parse({
        id: '0',
        name: '主角',
        level: 5,
        maxHp: 500,
        maxMp: 300,
        mpType: 'yin',
        anqi: 40,
      }),
      CharacterDefSchema.parse({
        id: '1',
        name: '敌人',
        level: 5,
        maxHp: 500,
        maxMp: 200,
        anqi: 20,
      }),
    ],
    skills: [
      SkillDefSchema.parse({
        id: '1',
        name: '普通拳法',
        category: 'quanzhang',
        coverType: 'POINT',
        castRange: 1,
        coverSize: 1,
        mpCost: 0,
        basePower: 100,
        iconUrl: 'assets/icons/custom_fist.png',
      }),
    ],
    items: [
      ItemDefSchema.parse({
        id: '40',
        name: '小无相功',
        type: 'manual',
        expNeeded: 500,
        setsMpType: 'harmony',
      }),
      ItemDefSchema.parse({
        id: '41',
        name: '十八泥偶',
        type: 'manual',
        expNeeded: 500,
        setsMpType: 'harmony',
      }),
      ItemDefSchema.parse({
        id: '200',
        name: '飞蝗石',
        type: 'hidden_weapon',
        hpRestore: -300,
        poisonAttack: 10,
      }),
    ],
    scenes: [
      SceneDefSchema.parse({
        id: '0',
        name: '测试村',
        loadingImageUrl: 'assets/ui/scene_0.jpg',
      }),
      SceneDefSchema.parse({
        id: '1',
        name: '测试战场场景',
        isBattleScene: true,
        loadingImageUrl: 'assets/ui/battle_scene_1.jpg',
      }),
    ],
    battles: [
      BattleDefSchema.parse({
        id: '1',
        name: '山谷一战',
        sceneId: '1',
        enemies: [{ characterId: '1' }],
        loadingImageUrl: 'assets/ui/battle_1.jpg',
      }),
      BattleDefSchema.parse({
        id: '2',
        name: '无专属图战斗',
        sceneId: '1',
        enemies: [{ characterId: '1' }],
      }),
    ],
  });
}

describe('Feedback Rows 338–345', () => {
  it('Row 338: exitToTitle preserves returnToEditorAfterTest and returnToEditor clears runtime state', () => {
    useGameStore.setState({
      appMode: 'playing',
      returnToEditorAfterTest: true,
      gameOver: true,
      sceneWeather: { rain: true } as never,
      pendingBattleSelect: {} as never,
    });
    useGameStore.getState().exitToTitle();
    expect(useGameStore.getState().appMode).toBe('title');
    expect(useGameStore.getState().returnToEditorAfterTest).toBe(true);

    useGameStore.setState({
      appMode: 'playing',
      returnToEditorAfterTest: true,
      gameOver: true,
      sceneWeather: { rain: true } as never,
      pendingBattleSelect: {} as never,
    });
    useGameStore.getState().returnToEditor();
    const after = useGameStore.getState();
    expect(after.appMode).toBe('editor');
    expect(after.returnToEditorAfterTest).toBe(false);
    expect(after.runtime).toBeNull();
    expect(after.gameOver).toBe(false);
    expect(after.sceneWeather).toBeNull();
    expect(after.pendingBattleSelect).toBeNull();
  });

  it('Row 339: buildGridFromBattleMeta supports 4-digit suffix fallback for long numeric battle ids', () => {
    const meta = {
      battleCells: [],
      battleBoxes: [
        { name: 'Battlebox_0', cells: [{ gx: 0, gz: 0, x: 0, y: 0, z: 0 }] },
        { name: 'Battlebox_1', cells: [{ gx: 10, gz: 10, x: 20, y: 0, z: 20 }] },
      ],
      battleSpawns: [
        { group: 'battle9994', name: '0', x: 20, y: 0, z: 20 },
      ],
    };
    const grid = buildGridFromBattleMeta(meta as never, '349994');
    expect(grid).not.toBeNull();
    expect(grid!.originX).toBeCloseTo(19.5);
  });

  it('Row 340: SceneVfxEmitterSchema & SceneVfxSystem support water_foam and water_splash with rotY and size > 10', () => {
    const foam = SceneVfxEmitterSchema.parse({
      id: 'foam_1',
      kind: 'water_foam',
      position: { x: 10, y: 4.5, z: -10 },
      size: 16,
      rotY: 1.57,
    });
    const splash = SceneVfxEmitterSchema.parse({
      id: 'splash_1',
      kind: 'water_splash',
      position: { x: 12, y: 4.5, z: -12 },
      size: 12,
      rotY: -0.5,
    });
    const boat = SceneBoatSpawnSchema.parse({
      modelUrl: 'assets/scenes/1000.glb#node=Level/PlayerBoat',
      x: 0,
      y: 0,
      z: 0,
      modelYawOffset: Math.PI / 2,
    });
    expect(boat.modelYawOffset).toBeCloseTo(Math.PI / 2);

    const sys = new SceneVfxSystem([foam, splash]);
    expect(sys.getEmitterIds()).toEqual(['foam_1', 'splash_1']);
    expect(() => sys.update(0.05, null)).not.toThrow();
    sys.dispose();
  });

  it('Row 341: estimateItemDamage runs calcItemDamage with isEstimate=true without mutating live units and previewAt populates hpLoss/mpLoss', () => {
    const mod = makeMinimalMod();
    const state = createBattleState(mod.battles[0], [createRoleInstance(mod.characters[0])], mod);
    const caster = state.units.find((u) => u.team === 'player')!;
    const target = state.units.find((u) => u.team === 'enemy')!;
    caster.col = 2;
    caster.row = 2;
    target.col = 3;
    target.row = 2;
    const origHp = target.role.hp;
    const origMp = target.role.mp;

    const invokeHookSync = vi.fn((_name: string, payload: Record<string, unknown>) => {
      expect(payload.isEstimate).toBe(true);
      (payload.target as { role: { hp: number } }).role.hp = 1;
      return { damage: 321, targetMpDelta: -45 };
    });
    const hooks: CoreHookInvoker = {
      hasHook: (name) => name === 'battle.calcItemDamage',
      invokeHookSync: invokeHookSync as unknown as CoreHookInvoker['invokeHookSync'],
      emitHookSync: () => {},
    };

    const item = mod.items.find((it) => it.id === '200')!;
    const est = estimateItemDamage(state, caster, target, item, mod, hooks);
    expect(est.hpLoss).toBe(321);
    expect(est.mpLoss).toBe(45);
    expect(target.role.hp).toBe(origHp);
    expect(target.role.mp).toBe(origMp);
    expect(invokeHookSync).toHaveBeenCalledTimes(1);

    const ui = { mode: 'item' as const, selectedItemId: '200' };
    const opts = targetOptions(state, caster, ui, mod, hooks);
    const prev = previewAt(state, caster, ui, opts, { col: target.col, row: target.row }, mod, hooks);
    expect(prev.hits).toHaveLength(1);
    expect(prev.hits[0].hpLoss).toBe(321);
    expect(prev.hits[0].mpLoss).toBe(45);
  });

  it('Row 342: resolveLoadingScreenState obeys priority chain and asset tracking covers new fields', () => {
    const mod = makeMinimalMod();
    mod.meta.sceneLoadingImages = ['assets/ui/s_pool_1.jpg', 'assets/ui/s_pool_2.jpg'];
    mod.meta.battleLoadingImages = ['assets/ui/b_pool_1.jpg'];
    mod.meta.loadingImages = ['assets/ui/g_pool_1.jpg'];

    // Hook wins
    const hookRes = resolveLoadingScreenState({
      mod,
      kind: 'battle',
      battleId: '1',
      sceneId: '1',
      hooks: {
        hasHook: (n) => n === 'ui.getLoadingScreen',
        invokeHookSync: (() => ({ backgroundUrl: 'assets/ui/hook.jpg' })) as unknown as CoreHookInvoker['invokeHookSync'],
        emitHookSync: () => {},
      },
    });
    expect(hookRes.backgroundUrl).toBe('assets/ui/hook.jpg');
    expect(hookRes.hasCustomBackground).toBe(true);

    // Dedicated battle image
    const btRes = resolveLoadingScreenState({ mod, kind: 'battle', battleId: '1', sceneId: '1' });
    expect(btRes.backgroundUrl).toBe('assets/ui/battle_1.jpg');
    expect(btRes.hasCustomBackground).toBe(true);

    // Battle scene fallback when battle has no dedicated image
    const bsRes = resolveLoadingScreenState({ mod, kind: 'battle', battleId: '2', sceneId: '1' });
    expect(bsRes.backgroundUrl).toBe('assets/ui/battle_scene_1.jpg');
    expect(bsRes.hasCustomBackground).toBe(true);

    // Scene pool fallback when scene has no dedicated image
    const modPoolOnly = makeMinimalMod();
    delete modPoolOnly.scenes[0].loadingImageUrl;
    modPoolOnly.meta.sceneLoadingImages = ['assets/ui/s_pool_1.jpg'];
    const spRes = resolveLoadingScreenState({ mod: modPoolOnly, kind: 'scene', sceneId: '0', seed: 'abc' });
    expect(spRes.backgroundUrl).toBe('assets/ui/s_pool_1.jpg');
    expect(spRes.hasCustomBackground).toBe(true);

    // Rewrite & assetUsage
    const rw = rewriteModAssetUrls(mod, 'https://cdn.example.com/mod/');
    expect(rw.scenes[0].loadingImageUrl).toBe('https://cdn.example.com/mod/assets/ui/scene_0.jpg');
    expect(rw.battles[0].loadingImageUrl).toBe('https://cdn.example.com/mod/assets/ui/battle_1.jpg');
    expect(rw.meta.battleLoadingImages).toEqual(['https://cdn.example.com/mod/assets/ui/b_pool_1.jpg']);
    expect(findAssetReferences(mod, { path: 'assets/ui/scene_0.jpg' }).length).toBeGreaterThan(0);
    expect(findAssetReferences(mod, { path: 'assets/ui/b_pool_1.jpg' }).length).toBeGreaterThan(0);
  });

  it('Row 343: SkillDef.iconUrl schema, CSV roundtrip, assetUsage and URL rewrite', () => {
    const mod = makeMinimalMod();
    expect(mod.skills[0].iconUrl).toBe('assets/icons/custom_fist.png');
    expect(findAssetReferences(mod, { path: 'assets/icons/custom_fist.png' }).some((h) => h.section === '武功')).toBe(true);
    const rw = rewriteModAssetUrls(mod, 'https://cdn.example.com/mod/');
    expect(rw.skills[0].iconUrl).toBe('https://cdn.example.com/mod/assets/icons/custom_fist.png');

    const csv = exportBuiltinTableToCsv('skills', mod);
    const imported = parseBuiltinTableCsvImport('skills', csv, mod);
    expect(imported.errors).toHaveLength(0);
    expect(imported.validRows[0]?.iconUrl).toBe('assets/icons/custom_fist.png');
  });

  it('Row 344: ModMediaPackDeclSchema parses valid declarations', () => {
    const decl = ModMediaPackDeclSchema.parse({
      id: 'pack0',
      label: '语音与立绘包',
      filenames: ['media_pack0.zip'],
    });
    expect(decl.id).toBe('pack0');
  });

  it('Row 345: skill-less manuals (40/41) harmonize mpType without overflow expForItem and CSV preserves setsMpType', () => {
    const mod = makeMinimalMod();
    for (const manualId of ['40', '41']) {
      const manual = mod.items.find((it) => it.id === manualId)!;
      const role = { ...createRoleInstance(mod.characters[0]), mpType: 'yin' as const, xiulianItemId: manualId, expForItem: 0 };
      const need = getManualStepExpNeeded(role, manual);
      // Huge single-battle exp gain (would previously leave overflow expForItem >= need)
      const res = applyExpAndLevelUp(role, Math.ceil(need / 0.8) + 2000, mod, []);
      expect(res.role.mpType).toBe('harmony');
      expect(res.role.expForItem).toBe(0);
      expect(res.logs.some((l) => l.includes('调和'))).toBe(true);
    }

    const csv = exportBuiltinTableToCsv('items', mod);
    const imported = parseBuiltinTableCsvImport('items', csv, mod);
    expect(imported.errors).toHaveLength(0);
    expect(imported.validRows.find((r) => r.id === '40')?.setsMpType).toBe('harmony');
    expect(imported.validRows.find((r) => r.id === '41')?.setsMpType).toBe('harmony');
  });
});
