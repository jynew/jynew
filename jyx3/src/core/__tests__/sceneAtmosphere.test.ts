import { describe, expect, it } from 'vitest';
import { deserializeProjectFilesToMod, serializeModToProjectFiles } from '../mod/modProjectFormat';
import { ModPackageSchema, SceneAtmosphereSchema } from '../schema/modSchema';
import { TEST_MOD } from './fixtures/testModFixture';

describe('per-scene lighting in MOD projects', () => {
  it('keeps legacy scenes sparse and round trips explicit zeroes and colours in both formats', () => {
    const mod = ModPackageSchema.parse(TEST_MOD);
    expect(mod.scenes[0]).not.toHaveProperty('atmosphere');
    const settings = {
      tint: '#e2A159', exposure: 1.16, saturation: 0, shadowStrength: 0, ambientOcclusion: 0,
      bloomStrength: 0, particleMode: 'none' as const, fogDensity: 0, windStrength: 0,
    };
    mod.scenes[0].atmosphere = settings;
    const one = ModPackageSchema.parse(JSON.parse(JSON.stringify(mod)));
    expect(one.scenes[0].atmosphere).toEqual(settings);
    const files = serializeModToProjectFiles(one);
    const parsed = deserializeProjectFilesToMod(files);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.mod.scenes[0].atmosphere).toEqual(settings);
    expect(parsed.mod.scenes[1]).not.toHaveProperty('atmosphere');
  });

  it.each([
    { sunElevation: 0 }, { sunIntensity: 4 }, { sunColor: 'red' }, { tint: '#abc' },
    { shadowTint: '#FFFFFFFF' }, { exposure: 0 }, { saturation: -1 }, { vignette: 1 },
    { ambientOcclusion: Infinity }, { occlusionRadius: 0 }, { lightShafts: 3 }, { cloudShadows: 1.5 },
    { fogDensity: 0.09 }, { particleDensity: 3 }, { particleMode: 'smoke' },
  ])('rejects out-of-range and unsupported parameters %o', patch => {
    expect(SceneAtmosphereSchema.safeParse(patch).success).toBe(false);
  });
});
