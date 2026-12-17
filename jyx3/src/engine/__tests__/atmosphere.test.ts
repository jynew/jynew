import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SceneAtmosphereSchema, SceneThemeSchema } from '../../core/schema/modSchema';
import type { EngineCore } from '../core/EngineCore';
import type { Jyx2SceneMeta } from '../core/types';
import type { PostProcessingPipeline } from '../core/PostProcessingPipeline';
import { AtmosphereParticles } from '../pipeline/AtmosphereParticles';
import { EnvironmentRig } from '../pipeline/EnvironmentRig';
import { locateFixtures } from '../pipeline/Lanterns';

const native = {
  lights: [{
    type: 'directional', color: '#ffddaa', intensity: 1.51, castShadows: true,
    direction: { x: 0, y: -.5, z: .5 }, shadowStrength: .6,
  }],
  fog: { enabled: true, color: '#aaccdd', start: 80, end: 160 },
} as Jyx2SceneMeta;

function makeRig() {
  const core = {
    renderer: { capabilities: { maxTextureSize: 4096 }, domElement: { height: 1080 } },
    camera: new THREE.PerspectiveCamera(),
    getQuality: vi.fn(() => 'high'),
    setExposure: vi.fn(),
    setEnvironmentTarget: vi.fn(),
    pmrem: { fromScene: vi.fn() },
    scene: new THREE.Scene(),
  };
  const post = { setAtmosphere: vi.fn(), setWindTime: vi.fn() };
  const rig = new EnvironmentRig(core as unknown as EngineCore, post as unknown as PostProcessingPipeline);
  const particles = core.scene.getObjectByName('AtmosphereParticles') as AtmosphereParticles;
  return { rig, core, particles, post };
}

describe('scene atmosphere', () => {
  it('uses valid, scene-specific presets even with no patch', () => {
    const { rig } = makeRig();
    for (const theme of SceneThemeSchema.options) {
      rig.applySceneAtmosphere(theme, { sceneMeta: native });
      const settings = SceneAtmosphereSchema.parse(rig.getDefaults());
      expect(Object.keys(settings).sort()).toEqual(Object.keys(SceneAtmosphereSchema.shape).sort());
    }
    rig.applySceneAtmosphere('bamboo', { sceneMeta: native, isEnclosedCave: true });
    expect(rig.getDefaults()).toMatchObject({ particleMode: 'dust', lightShafts: 0, cloudShadows: 0 });
    rig.applySceneAtmosphere('village', { sceneMeta: { ...native, isBattle: true,
      terrainSplat: { splatUrls: [], layers: [{ url: '/Tex_Ground_04-Edit_snow.jpg', repeatX: 1, repeatY: 1 }] },
    } });
    expect(rig.getDefaults()?.particleMode).toBe('snow');
    rig.dispose();
  });

  it('previews sparse patches without losing the scene lights, rebuilding the sky or leaking into the next map', () => {
    const { rig, post, core, particles } = makeRig();
    rig.applySceneAtmosphere('night_inn', { sceneMeta: native, center: new THREE.Vector3(5, 6, 7) });
    const defaults = rig.getDefaults();
    const direction = rig.getSunDirection().clone();
    const override = {
      exposure: .8, sunAzimuth: 98, sunIntensity: 0, ambientOcclusion: 0, particleDensity: 0,
      fogDensity: 0, bloomStrength: 0, lightShafts: 0, windStrength: 0,
    };
    rig.setOverrides(override);
    const [settings, sun] = post.setAtmosphere.mock.lastCall!;
    expect(settings).toEqual({ ...defaults, ...override });
    expect(sun.intensity).toBe(0);
    expect(core.scene.fog).toBeNull();
    expect(particles.visible).toBe(false);
    expect(particles.focus.toArray()).toEqual([5, 6, 7]);
    expect(core.setExposure).toHaveBeenLastCalledWith(.8);
    rig.update(.1, 2);
    expect(post.setWindTime).toHaveBeenCalledWith(0);
    rig.setOverrides({});
    expect(core.pmrem.fromScene).toHaveBeenCalledTimes(1);
    expect(core.scene.fog).toMatchObject({ near: 80, far: 160 });
    expect(rig.getSunDirection().distanceTo(direction)).toBeLessThan(1e-6);
    expect(particles.visible).toBe(true);
    rig.setOverrides(override);
    rig.applySceneAtmosphere('manor', { sceneMeta: native });
    expect(post.setAtmosphere.mock.lastCall![0]).toEqual(rig.getDefaults());
    expect(core.scene.fog).toBeInstanceOf(THREE.Fog);
    expect(sun.intensity).toBeGreaterThan(1.5);
    rig.dispose();
    expect(core.scene.children).toHaveLength(0);
  });

  it('keeps the particle buffer fixed, respects the tier and can switch off', () => {
    const { rig, particles } = makeRig();
    const geometry = particles.geometry;
    rig.applySceneAtmosphere('snow', { sceneMeta: native, overrides: { particleDensity: 2 } });
    rig.setQuality('extreme');
    const count = geometry.drawRange.count;
    expect(count).toBe(geometry.getAttribute('position').count);
    rig.setQuality('low');
    expect(geometry.drawRange.count).toBe(Math.round(count / 4));
    rig.setOverrides({ particleMode: 'none' });
    expect(particles.visible).toBe(false);
    rig.setOverrides({ particleMode: 'firefly' });
    expect(particles.material.blending).toBe(THREE.AdditiveBlending);
    expect(particles.geometry).toBe(geometry);
    const dispose = vi.spyOn(geometry, 'dispose');
    rig.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('aligns lamps to real furniture, skips hidden meshes, respects existing sources and the light budget', () => {
    const { rig, core } = makeRig();
    const room = new THREE.Group();
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1, 2.6), new THREE.MeshBasicMaterial({ name: 'Desk_03' }));
    desk.name = 'Desk_03';
    room.position.y = 2;
    for (let i = 0; i < 9; i++) {
      const table = desk.clone();
      table.position.x = i * 3;
      table.visible = i !== 8;
      room.add(table);
    }
    const fixtures = locateFixtures(room);
    expect(fixtures.lamps).toHaveLength(8);
    expect(fixtures.lamps[0].position.y).toBeCloseTo(2.72);
    const existing = { ...native.lights[0], type: 'point', position: { x: 0, y: 2.9, z: 0 }, range: 5 };
    rig.applySceneAtmosphere('night_inn', { fixtures, sceneMeta: { ...native, lights: [...native.lights, existing] } });
    const lights = core.scene.getObjectsByProperty('type', 'PointLight');
    expect(lights).toHaveLength(9); // Eight fixtures plus one focus light.
    expect(lights.filter(l => l.visible)).toHaveLength(6);
    core.getQuality.mockReturnValue('low');
    rig.setQuality('low');
    rig.followFocusPoint(new THREE.Vector3(21, 2, 0));
    expect(lights.filter(l => l.visible)).toHaveLength(2);
    expect(lights.find(l => l.position.x === 21)?.visible).toBe(true);
    rig.setOverrides({ theme: 'village' });
    expect(core.scene.getObjectByName('Paper lanterns')).toBeUndefined();
    rig.dispose();
  });
});
