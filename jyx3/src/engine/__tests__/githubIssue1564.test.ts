import { afterEach, describe, expect, it } from 'vitest';
import {
  setCustomVfxSource,
  setEditorCustomVfxSource,
} from '../../assets/customVfx';
import { collectModAssetPaths } from '../../core/mod/modBundle';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../../core/mod/modProjectFormat';
import { CustomVfxPrefabDefSchema } from '../../core/schema/modSchema';
import {
  createGroundCrackTemplate,
  createHeatWaveDistortionTemplate,
} from '../../core/vfx/customVfxTemplates';
import { createBlankMod } from '../../data/blankMod';
import {
  getAllAvailableVfxPrefabs,
  getCachedJyx2VfxPrefab,
} from '../battle/Jyx2VfxPlayer';

afterEach(() => {
  setCustomVfxSource(() => undefined);
  setEditorCustomVfxSource(() => undefined);
});

describe('Batch 3C-1: GitHub Issue #1564 (Custom Particle VFX Editor)', () => {
  it('validates heat-wave distortion & ground crack templates and round-trips data/custom-vfx.json + embedded assets', () => {
    const heat = CustomVfxPrefabDefSchema.parse(
      createHeatWaveDistortionTemplate('vfx_heat', '灼热掌风')
    );
    expect(heat.emitters[0].material.shaderKind).toBe('distortion');

    const crack = CustomVfxPrefabDefSchema.parse(
      createGroundCrackTemplate('vfx_crack', '裂地掌痕')
    );
    crack.emitters[0].material.mainTexUrl = 'assets/vfx/my_crack.png';
    crack.meshes = [
      {
        name: 'SlashMesh',
        meshUrl: 'assets/models/slash_arc.glb',
        localPos: [0, 0.5, 0],
        localRot: [0, 0, 0, 1],
        localScale: [1, 1, 1],
        material: {
          shaderKind: 'sword_slash',
          tintColor: [1, 1, 1, 1],
          emission: 1.8,
        },
      },
    ];
    expect(crack.emitters[0].renderMode).toBe(2);
    expect(crack.duration).toBe(6);

    const mod = createBlankMod();
    mod.customVfx = [heat, crack];

    // collectModAssetPaths automatically picks up textures & GLB meshes inside customVfx
    const assetPaths = collectModAssetPaths(mod);
    expect(assetPaths).toContain('assets/vfx/my_crack.png');
    expect(assetPaths).toContain('assets/models/slash_arc.glb');

    const files = serializeModToProjectFiles(mod);
    expect(files['data/custom-vfx.json']).toBeDefined();
    expect(files['data/custom-vfx.json']).toContain('灼热掌风');

    const rt = deserializeProjectFilesToMod(files);
    expect(rt.ok).toBe(true);
    if (rt.ok) {
      expect(rt.mod.customVfx).toHaveLength(2);
      expect(rt.mod.customVfx![0].emitters[0].material.shaderKind).toBe('distortion');
      expect(rt.mod.customVfx![1].meshes![0].meshUrl).toBe('assets/models/slash_arc.glb');
    }
  });

  it('resolves custom VFX prefabs ahead of built-in catalog and merges available prefabs', () => {
    const heat = createHeatWaveDistortionTemplate('vfx_custom_heat', '热浪');
    const crack = createGroundCrackTemplate('vfx_custom_crack', '地裂');

    setCustomVfxSource(() => [heat]);
    expect(getCachedJyx2VfxPrefab('vfx_custom_heat')?.name).toBe('热浪');
    expect(getAllAvailableVfxPrefabs().some((p) => p.id === 'vfx_custom_heat')).toBe(true);

    // Editor live source takes priority over active game source for live previews
    setEditorCustomVfxSource(() => [crack]);
    expect(getCachedJyx2VfxPrefab('vfx_custom_crack')?.name).toBe('地裂');
    const merged = getAllAvailableVfxPrefabs([heat]);
    expect(merged.map((p) => p.id)).toContain('vfx_custom_heat');
    expect(merged.map((p) => p.id)).toContain('vfx_custom_crack');
  });
});
