import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBlankMod } from '../../data/blankMod';
import { useEditorStore } from '../../store/editorStore';
import {
  findAssetReferences,
  getAllAssetCollections,
  getBuiltinAssetCollection,
  getLocalAssetCollection,
} from '../mod/assetUsage';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import {
  DEFAULT_BUILTIN_COLLECTION,
  DEFAULT_LOCAL_COLLECTION,
  ModPackageSchema,
} from '../schema/modSchema';
import type { Jyx2VfxCatalog } from '../vfx/jyx2VfxTypes';

describe('Asset Collections, Asset Editing & 1:1 JYX2 VFX Bindings', () => {
  it('round-trips asset collections, builtin overrides, asset metadata, and 3-layer JYX2 skill VFX', () => {
    const mod = createBlankMod();
    mod.assetCollections = ['自制门派', 'Boss特效'];
    mod.builtinAssetCollections = {
      'builtin:vfx:long2': 'Boss特效',
      'builtin:head:head:0': '自制门派',
    };
    mod.assets = [
      {
        id: 'asset_sword_01',
        name: '青冥古剑',
        path: 'assets/models/qingming.glb',
        category: 'prop',
        format: 'glb',
        collection: '自制门派',
        tags: ['兵器', '古风'],
        description: '自制神兵模型',
        sizeBytes: 4096,
      },
    ];
    mod.skills[0] = {
      ...mod.skills[0],
      animationDelay: 0.1,
      castVfx: {
        prefabId: 'long2',
        delay: 1.65,
        offset: { x: 0, y: 0, z: 0 },
        scale: 1,
      },
      blockVfx: {
        prefabId: 'cfx3_hit_misc_b_yellow',
        delay: 1.54,
        offset: { x: 0, y: 1, z: 0 },
        scale: 10,
      },
      blockVfxAdd: {
        prefabId: 'spell_electric_cyan',
        delay: 0.4,
        offset: { x: 0, y: 0.2, z: 0 },
        scale: 1.2,
        duration: 1.5,
      },
    };

    const parsed = ModPackageSchema.parse(mod);
    const files = serializeModToProjectFiles(parsed);
    const restored = deserializeProjectFilesToMod(files);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    expect(restored.mod.assetCollections).toEqual(['自制门派', 'Boss特效']);
    expect(restored.mod.builtinAssetCollections).toEqual({
      'builtin:vfx:long2': 'Boss特效',
      'builtin:head:head:0': '自制门派',
    });
    expect(restored.mod.assets?.[0]).toMatchObject({
      name: '青冥古剑',
      collection: '自制门派',
      tags: ['兵器', '古风'],
      description: '自制神兵模型',
    });
    expect(restored.mod.skills[0].castVfx?.prefabId).toBe('long2');
    expect(restored.mod.skills[0].blockVfx?.scale).toBe(10);
    expect(restored.mod.skills[0].blockVfxAdd?.duration).toBe(1.5);
  });

  it('supports editorStore asset collection CRUD, asset editing, and built-in re-tagging', () => {
    const baseMod = createBlankMod();
    useEditorStore.getState().loadModIntoEditor(baseMod);

    useEditorStore.getState().registerModelAssets([
      {
        id: 'asset_test_portrait',
        name: '侠女立绘',
        path: 'assets/portraits/heroine.png',
        category: 'portrait',
        format: 'png',
      },
    ]);

    expect(getLocalAssetCollection(useEditorStore.getState().mod.assets?.[0].collection)).toBe(
      DEFAULT_LOCAL_COLLECTION
    );

    useEditorStore.getState().addAssetCollection('自制门派');
    useEditorStore.getState().updateModAsset('assets/portraits/heroine.png', {
      name: '峨眉侠女',
      collection: '自制门派',
      tags: ['峨眉', '主角'],
      description: '高清重绘立绘',
    });
    useEditorStore.getState().setBuiltinAssetCollection('builtin:vfx:long2', '自制门派');

    let cur = useEditorStore.getState().mod;
    expect(getAllAssetCollections(cur)).toEqual([
      DEFAULT_BUILTIN_COLLECTION,
      DEFAULT_LOCAL_COLLECTION,
      '自制门派',
    ]);
    expect(cur.assets?.[0]).toMatchObject({
      name: '峨眉侠女',
      collection: '自制门派',
      tags: ['峨眉', '主角'],
      description: '高清重绘立绘',
    });
    expect(getBuiltinAssetCollection(cur, 'builtin:vfx:long2')).toBe('自制门派');

    // Rename collection cascades to both local assets and built-in overrides
    useEditorStore.getState().renameAssetCollection('自制门派', '峨眉派素材');
    cur = useEditorStore.getState().mod;
    expect(cur.assets?.[0].collection).toBe('峨眉派素材');
    expect(getBuiltinAssetCollection(cur, 'builtin:vfx:long2')).toBe('峨眉派素材');

    // Delete custom collection falls back to defaults; reserved collections cannot be deleted
    useEditorStore.getState().deleteAssetCollection(DEFAULT_BUILTIN_COLLECTION);
    useEditorStore.getState().deleteAssetCollection(DEFAULT_LOCAL_COLLECTION);
    useEditorStore.getState().deleteAssetCollection('峨眉派素材');
    cur = useEditorStore.getState().mod;
    expect(cur.assets?.[0].collection).toBe(DEFAULT_LOCAL_COLLECTION);
    expect(getBuiltinAssetCollection(cur, 'builtin:vfx:long2')).toBe(DEFAULT_BUILTIN_COLLECTION);
    expect(cur.assetCollections).toBeUndefined();
  });

  it('tracks asset references across scenes, characters, skills, items, and battles', () => {
    const mod = createBlankMod();
    mod.characters[0].portraitId = 'assets/portraits/heroine.png';
    mod.skills[0].castVfx = {
      prefabId: 'long2',
      delay: 1.5,
      offset: { x: 0, y: 0, z: 0 },
      scale: 1,
    };
    const portraitHits = findAssetReferences(mod, { path: 'assets/portraits/heroine.png' });
    expect(portraitHits.some((h) => h.section === '角色' && h.field === '角色立绘')).toBe(true);

    const vfxHits = findAssetReferences(mod, { vfxPrefabId: 'long2' });
    expect(vfxHits.some((h) => h.section === '武功' && h.field === '施法特效 (castVfx)')).toBe(true);
  });

  it('verifies exported 1:1 JYX2 VFX catalog and jyx2.json skill bindings', () => {
    const catalogPath = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'jyx2-3d',
      'vfx',
      'vfx-catalog.json'
    );
    expect(fs.existsSync(catalogPath)).toBe(true);
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8')) as Jyx2VfxCatalog;
    expect(catalog.totalCount).toBeGreaterThanOrEqual(98);
    expect(JSON.stringify(catalog)).not.toContain('.tga');

    const dragon = catalog.prefabs.find((p) => p.id === 'long2');
    expect(dragon).toBeDefined();
    expect(dragon?.meshes?.some((m) => m.isDragon)).toBe(true);

    const cfxHit = catalog.prefabs.find((p) => p.id === 'cfx3_hit_misc_b_yellow');
    expect(cfxHit?.emitters[0]?.bursts[0]?.minCount).toBe(30);

    const jyx2ModPath = path.resolve(process.cwd(), 'public', 'mods', 'jyx2.json');
    const jyx2Mod = JSON.parse(fs.readFileSync(jyx2ModPath, 'utf-8')) as {
      skills: Array<{
        name: string;
        castVfx?: { prefabId: string };
        blockVfx?: { prefabId: string; scale: number };
      }>;
    };
    const xlsb = jyx2Mod.skills.find((s) => s.name === '降龙十八掌');
    expect(xlsb?.castVfx?.prefabId).toBe('long2');
    expect(xlsb?.blockVfx?.prefabId).toBe('cfx3_hit_misc_b_yellow');
    expect(xlsb?.blockVfx?.scale).toBe(10);

    const dgjj = jyx2Mod.skills.find((s) => s.name === '独孤九剑');
    expect(dgjj?.castVfx?.prefabId).toBe('absorb_wind_blue_01');
    expect(dgjj?.blockVfx?.prefabId).toBe('spell_electric_cyan');
  });
});
