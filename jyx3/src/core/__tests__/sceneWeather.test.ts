import { describe, expect, it } from 'vitest';
import { sanitizeSceneWeather } from '../runtime/tsModRuntime';
import { AtmosphereParticleSchema, SceneAtmosphereSchema } from '../schema/modSchema';

describe('sdk.game.setSceneWeather sanitizing', () => {
  it('keeps known fields and clamps them to the atmosphere ranges', () => {
    expect(
      sanitizeSceneWeather({
        particleMode: 'rain',
        particleDensity: 5,
        fogDensity: -1,
        windStrength: 1.5,
        exposure: 0.1,
        saturation: 0.8,
        tint: '#DFE6EE',
        sunElevation: 30,
        unknownField: 123,
      })
    ).toEqual({
      particleMode: 'rain',
      particleDensity: 2,
      fogDensity: 0,
      windStrength: 1.5,
      exposure: 0.5,
      saturation: 0.8,
      tint: '#DFE6EE',
      sunElevation: 30,
    });
  });

  it('drops unknown particle modes, bad tints and empty objects', () => {
    expect(sanitizeSceneWeather({ particleMode: 'lava', tint: 'red' })).toBeNull();
    expect(sanitizeSceneWeather(null)).toBeNull();
    expect(sanitizeSceneWeather('rain')).toBeNull();
    expect(sanitizeSceneWeather({ particleMode: 'hail' })).toEqual({ particleMode: 'hail' });
  });

  it('accepts rain and hail in scene atmosphere definitions', () => {
    expect(AtmosphereParticleSchema.options).toEqual(expect.arrayContaining(['rain', 'hail']));
    expect(SceneAtmosphereSchema.parse({ particleMode: 'rain' }).particleMode).toBe('rain');
  });

  it('keeps secondaryParticleMode, secondaryParticleDensity (clamped), and applyInBattle (Row 143)', () => {
    expect(
      sanitizeSceneWeather({
        particleMode: 'rain',
        secondaryParticleMode: 'snow',
        particleDensity: 1,
        secondaryParticleDensity: 5,
        applyInBattle: true,
      })
    ).toEqual({
      particleMode: 'rain',
      secondaryParticleMode: 'snow',
      particleDensity: 1,
      secondaryParticleDensity: 2,
      applyInBattle: true,
    });
    expect(
      sanitizeSceneWeather({
        secondaryParticleMode: 'invalid',
        applyInBattle: 'yes',
      })
    ).toBeNull();
  });

  it('keeps particle textures/scales, ground effects, and ground surface overrides (Row 205)', () => {
    expect(
      sanitizeSceneWeather({
        particleMode: 'snow',
        particleTexture: ['a.png', '  b.png  ', ''],
        particleScale: 9,
        particleGroundEffect: 'settle',
        secondaryParticleMode: 'hail',
        secondaryParticleTexture: 'assets/vfx/hail.png',
        secondaryParticleScale: 0.05,
        secondaryParticleGroundEffect: 'bounce',
        groundTexture: '  assets/scenes/terrain-tiles/snow.jpg  ',
        groundCover: 1.5,
        groundTint: '#f5f9ff',
        groundTileScale: 0.001,
      })
    ).toEqual({
      particleMode: 'snow',
      particleTexture: ['a.png', 'b.png'],
      particleScale: 5,
      particleGroundEffect: 'settle',
      secondaryParticleMode: 'hail',
      secondaryParticleTexture: 'assets/vfx/hail.png',
      secondaryParticleScale: 0.2,
      secondaryParticleGroundEffect: 'bounce',
      groundTexture: 'assets/scenes/terrain-tiles/snow.jpg',
      groundCover: 1,
      groundTint: '#f5f9ff',
      groundTileScale: 0.02,
    });
    expect(
      sanitizeSceneWeather({
        particleGroundEffect: 'explode',
        groundTint: 'white',
        particleTexture: '   ',
      })
    ).toBeNull();
  });
});
