import { describe, expect, it } from 'vitest';
import {
  applyFoliageBrushStroke,
  computeFoliageDensityFactor,
  countFoliageInstances,
} from '../editor/foliageBrush';
import { searchProjectSettings } from '../editor/projectSettingsSearch';
import {
  deserializeProjectFilesToMod,
  serializeModToProjectFiles,
} from '../mod/modProjectFormat';
import { createBlankMod } from '../../data/blankMod';
import {
  DEFAULT_EXPLORE_PLAYER_SPEED,
  DEFAULT_WORLD_MAP_PLAYER_SPEED,
  resolveModRules,
  resolveScenePlayerSpeed,
} from '../rules/modRules';
import {
  ModPackageSchema,
  ModRulesSchema,
  SceneAtmospherePresetSchema,
  SceneDefSchema,
} from '../schema/modSchema';

describe('Batch 3A: GitHub Issues #1569, #1571, #1577', () => {
  it('#1569: resolves player speed with exact precedence and round-trips rules + scene overrides', () => {
    expect(ModRulesSchema.parse({ explorePlayerSpeed: 10.5, worldMapPlayerSpeed: 18 })).toEqual({
      explorePlayerSpeed: 10.5,
      worldMapPlayerSpeed: 18,
    });
    expect(() => ModRulesSchema.parse({ explorePlayerSpeed: 0.2 })).toThrow();
    expect(() => ModRulesSchema.parse({ worldMapPlayerSpeed: 99 })).toThrow();

    const defaultRules = resolveModRules(undefined);
    expect(defaultRules.explorePlayerSpeed).toBeNull();
    expect(defaultRules.worldMapPlayerSpeed).toBeNull();

    // Engine defaults when unset
    expect(resolveScenePlayerSpeed({ isWorldMap: false }, defaultRules)).toBe(
      DEFAULT_EXPLORE_PLAYER_SPEED
    );
    expect(resolveScenePlayerSpeed({ isWorldMap: true }, defaultRules)).toBe(
      DEFAULT_WORLD_MAP_PLAYER_SPEED
    );
    // Meta playerSpeed clamped to >= 12 on world map when MOD/scene do not override
    expect(resolveScenePlayerSpeed({ isWorldMap: true }, defaultRules, 8)).toBe(12);
    expect(resolveScenePlayerSpeed({ isWorldMap: false }, defaultRules, 6.5)).toBe(6.5);

    // Explicit MOD rules bypass world map >= 12 clamp
    const customRules = resolveModRules({ explorePlayerSpeed: 9.5, worldMapPlayerSpeed: 8.5 });
    expect(resolveScenePlayerSpeed({ isWorldMap: false }, customRules, 6.5)).toBe(9.5);
    expect(resolveScenePlayerSpeed({ isWorldMap: true }, customRules, 15)).toBe(8.5);

    // Per-scene override wins over MOD rules and meta
    expect(resolveScenePlayerSpeed({ isWorldMap: true, playerSpeed: 22 }, customRules, 15)).toBe(22);

    // Search index finds new speed entries
    const hits = searchProjectSettings('移动速度');
    expect(hits.matchingEntries.some((e) => e.id === 'rules.playerSpeed')).toBe(true);

    // Project format round-trip
    const mod = createBlankMod();
    mod.rules = { explorePlayerSpeed: 11, worldMapPlayerSpeed: 19 };
    mod.scenes[0] = SceneDefSchema.parse({ ...mod.scenes[0], playerSpeed: 14 });
    const files = serializeModToProjectFiles(mod);
    const parsed = deserializeProjectFilesToMod(files);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.mod.rules?.explorePlayerSpeed).toBe(11);
      expect(parsed.mod.rules?.worldMapPlayerSpeed).toBe(19);
      expect(parsed.mod.scenes[0].playerSpeed).toBe(14);
    }
  });

  it('#1571: supports sparse low density, scale-aware clearance, per-species rules, and anti-clumping', () => {
    expect(computeFoliageDensityFactor(0.5)).toBeGreaterThan(computeFoliageDensityFactor(1));
    expect(computeFoliageDensityFactor(1)).toBeGreaterThan(computeFoliageDensityFactor(5));
    expect(computeFoliageDensityFactor(5)).toBeCloseTo(1.16, 4);
    expect(computeFoliageDensityFactor(10)).toBeCloseTo(0.55, 4);

    // Sparse low density (0.5) places far fewer trees than density 6 inside same 16m disk
    const sparseCfg = { layers: [] };
    const sparseRes = applyFoliageBrushStroke(sparseCfg, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 10,
      density: 0.5,
      scaleMin: 1,
      scaleMax: 1,
      speciesIds: ['custom_pine'],
      customGltfUrls: { custom_pine: 'assets/models/pine.glb' },
      sampleY: () => 0,
      seed: 101,
    });
    const denseCfg = { layers: [] };
    const denseRes = applyFoliageBrushStroke(denseCfg, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 10,
      density: 6,
      scaleMin: 1,
      scaleMax: 1,
      speciesIds: ['custom_pine'],
      customGltfUrls: { custom_pine: 'assets/models/pine.glb' },
      sampleY: () => 0,
      seed: 101,
    });
    expect(sparseRes.added).toBeGreaterThan(0);
    expect(sparseRes.added).toBeLessThan(denseRes.added);

    // Scale-aware spacing: large scale (2.5x) keeps wider clearance than small scale (0.7x)
    const bigCfg = { layers: [] };
    applyFoliageBrushStroke(bigCfg, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 10,
      density: 5,
      scaleMin: 2.5,
      scaleMax: 2.5,
      speciesIds: ['custom_big'],
      customGltfUrls: { custom_big: 'assets/models/big.glb' },
      sampleY: () => 0,
      seed: 7,
    });
    const smallCfg = { layers: [] };
    applyFoliageBrushStroke(smallCfg, {
      mode: 'scatter',
      worldX: 0,
      worldZ: 0,
      radius: 10,
      density: 5,
      scaleMin: 0.7,
      scaleMax: 0.7,
      speciesIds: ['custom_small'],
      customGltfUrls: { custom_small: 'assets/models/small.glb' },
      sampleY: () => 0,
      seed: 7,
    });
    expect(countFoliageInstances(bigCfg)).toBeLessThan(countFoliageInstances(smallCfg));

    // Per-species weight, spacing, and scale overrides + anti-clumping same-species repulsion
    const mixCfg = { layers: [] as Array<{ speciesId: string; gltfUrl?: string; instances: Array<[number, number, number, number, number]> }> };
    for (let s = 1; s <= 4; s++) {
      applyFoliageBrushStroke(mixCfg, {
        mode: 'scatter',
        worldX: 0,
        worldZ: 0,
        radius: 12,
        density: 5,
        scaleMin: 1,
        scaleMax: 1,
        speciesIds: ['pine_old', 'pine_young'],
        customGltfUrls: {
          pine_old: 'assets/models/old.glb',
          pine_young: 'assets/models/young.glb',
        },
        speciesRules: {
          pine_old: { weight: 1, spacing: 3.0, scaleMin: 1.5, scaleMax: 1.8 },
          pine_young: { weight: 3, spacing: 1.2, scaleMin: 0.6, scaleMax: 0.9 },
        },
        antiClump: true,
        sampleY: () => 0,
        seed: 200 + s,
      });
    }
    const oldLayer = mixCfg.layers.find((l) => l.speciesId === 'pine_old');
    const youngLayer = mixCfg.layers.find((l) => l.speciesId === 'pine_young');
    expect(oldLayer?.instances.length).toBeGreaterThan(0);
    expect(youngLayer?.instances.length).toBeGreaterThan(oldLayer?.instances.length ?? 0);
    for (const inst of oldLayer!.instances) {
      expect(inst[4]).toBeGreaterThanOrEqual(1.5);
      expect(inst[4]).toBeLessThanOrEqual(1.8);
    }
    for (const inst of youngLayer!.instances) {
      expect(inst[4]).toBeGreaterThanOrEqual(0.6);
      expect(inst[4]).toBeLessThanOrEqual(0.9);
    }
    // Check same-species minimum clearance honors 1.55x anti-clumping factor on pine_old
    const oldPts = oldLayer!.instances;
    const minSameOldDist = 3.0 * computeFoliageDensityFactor(5) * 1.5 * 1.55 * 0.98;
    for (let i = 0; i < oldPts.length; i++) {
      for (let j = i + 1; j < oldPts.length; j++) {
        const d = Math.hypot(oldPts[i][0] - oldPts[j][0], oldPts[i][2] - oldPts[j][2]);
        expect(d).toBeGreaterThanOrEqual(minSameOldDist);
      }
    }
  });

  it('#1577: validates and round-trips custom atmospherePresets in mod.manifest.json including deletion', () => {
    const preset = SceneAtmospherePresetSchema.parse({
      id: 'atmo_1',
      name: '松林午雾',
      theme: 'bamboo',
      ambientColor: '#aabbcc',
      fogColor: '#223344',
      atmosphere: {
        sunElevation: 38,
        exposure: 1.15,
        fogDensity: 0.008,
        particleMode: 'motes',
      },
    });
    const mod = createBlankMod();
    mod.atmospherePresets = [preset];
    expect(ModPackageSchema.parse(mod).atmospherePresets).toEqual([preset]);

    const files = serializeModToProjectFiles(mod);
    expect(files['mod.manifest.json']).toContain('松林午雾');
    const roundTripped = deserializeProjectFilesToMod(files);
    expect(roundTripped.ok).toBe(true);
    if (roundTripped.ok) {
      expect(roundTripped.mod.atmospherePresets).toEqual([preset]);
    }

    // Deleting last preset removes it cleanly from mod.manifest.json
    delete mod.atmospherePresets;
    const filesEmpty = serializeModToProjectFiles(mod);
    expect(filesEmpty['mod.manifest.json']).not.toContain('atmospherePresets');
    const parsedEmpty = deserializeProjectFilesToMod(filesEmpty);
    expect(parsedEmpty.ok).toBe(true);
    if (parsedEmpty.ok) {
      expect(parsedEmpty.mod.atmospherePresets).toBeUndefined();
    }
  });
});
