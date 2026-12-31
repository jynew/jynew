import type {
  Jyx2VfxParticleEmitterData,
  Jyx2VfxPrefabDef,
} from './jyx2VfxTypes';

export function createDefaultParticleEmitter(
  name = 'Emitter_1'
): Jyx2VfxParticleEmitterData {
  return {
    name,
    localPos: [0, 0.25, 0],
    localRot: [0, 0, 0, 1],
    localScale: [1, 1, 1],
    duration: 1.5,
    startDelay: [0, 0],
    simulationSpeed: 1,
    worldSpace: false,
    maxParticles: 40,
    scalingMode: 0,
    startLifetime: [0.45, 0.8],
    startSpeed: [1.5, 3.5],
    startSize: [0.35, 0.7],
    startRotation: [0, Math.PI * 2],
    startColorMode: 0,
    startColorA: [1, 0.82, 0.38, 1],
    gravity: 0.15,
    rateOverTime: 24,
    bursts: [{ time: 0, minCount: 10, maxCount: 14, cycles: 1, interval: 0.1 }],
    shape: {
      type: 0,
      radius: 0.35,
      radiusThickness: 1,
      angle: 25,
      arc: 360,
      length: 1,
      scale: [1, 1, 1],
      pos: [0, 0, 0],
      rot: [0, 0, 0],
      randomDir: 0.2,
    },
    colorOverLifetime: {
      colorKeys: [
        [0, 1, 0.9, 0.6],
        [1, 1, 0.35, 0.1],
      ],
      alphaKeys: [
        [0, 0],
        [0.15, 1],
        [1, 0],
      ],
    },
    sizeOverLifetime: [
      [0, 0.6],
      [0.3, 1.15],
      [1, 0.15],
    ],
    renderMode: 0,
    velocityScale: 0,
    lengthScale: 1,
    pivot: [0, 0, 0],
    sortingOrder: 0,
    material: {
      shaderKind: 'add',
      tintColor: [1, 0.85, 0.45, 1],
      emission: 1.8,
      opacity: 1,
      speedUV: [0, 0, 0, 0],
      useCenterGlow: true,
    },
  };
}

export function createBlankCustomVfxPrefab(
  id: string,
  name = '自定义特效'
): Jyx2VfxPrefabDef {
  return {
    id,
    guid: id,
    name,
    sourcePath: `custom/${id}`,
    group: '自定义',
    duration: 2.0,
    rotateBlock: false,
    emitters: [createDefaultParticleEmitter('MainEmitter')],
    flipbooks: [],
    meshes: [],
  };
}

/** Heat-wave distortion shimmer + rising embers (#1564). */
export function createHeatWaveDistortionTemplate(
  id: string,
  name = '灼热扭曲气浪'
): Jyx2VfxPrefabDef {
  const wave: Jyx2VfxParticleEmitterData = {
    ...createDefaultParticleEmitter('HeatDistortion'),
    localPos: [0, 0.7, 0],
    duration: 1.8,
    maxParticles: 16,
    startLifetime: [0.65, 1.0],
    startSpeed: [0.8, 1.5],
    startSize: [1.6, 2.5],
    gravity: -0.35,
    rateOverTime: 8,
    bursts: [{ time: 0, minCount: 3, maxCount: 4, cycles: 1, interval: 0.1 }],
    colorOverLifetime: {
      colorKeys: [
        [0, 1, 0.86, 0.6],
        [1, 1, 0.55, 0.25],
      ],
      alphaKeys: [
        [0, 0],
        [0.2, 0.85],
        [1, 0],
      ],
    },
    sizeOverLifetime: [
      [0, 0.55],
      [0.6, 1.35],
      [1, 1.7],
    ],
    material: {
      shaderKind: 'distortion',
      tintColor: [1, 0.88, 0.68, 0.75],
      addColor: [1, 0.62, 0.28, 0.6],
      emission: 1.4,
      opacity: 0.9,
      speedUV: [0.4, 0.8, -0.35, 0.6],
    },
  };
  const embers: Jyx2VfxParticleEmitterData = {
    ...createDefaultParticleEmitter('Embers'),
    localPos: [0, 0.35, 0],
    maxParticles: 24,
    startLifetime: [0.5, 1.1],
    startSpeed: [1.2, 2.8],
    startSize: [0.08, 0.18],
    gravity: -0.5,
    rateOverTime: 14,
    bursts: [{ time: 0, minCount: 8, maxCount: 12, cycles: 1, interval: 0.1 }],
    startColorA: [1, 0.55, 0.18, 1],
    material: {
      shaderKind: 'add',
      tintColor: [1, 0.65, 0.2, 1],
      emission: 2.2,
      opacity: 1,
      useCenterGlow: true,
    },
  };
  return {
    id,
    guid: id,
    name,
    sourcePath: `custom/${id}`,
    group: '自定义',
    duration: 2.2,
    rotateBlock: false,
    emitters: [wave, embers],
    flipbooks: [],
    meshes: [],
  };
}

/** Persistent horizontal ground crack decal + stone/dust burst (#1564). */
export function createGroundCrackTemplate(
  id: string,
  name = '裂地掌纹裂痕'
): Jyx2VfxPrefabDef {
  const crackDecal: Jyx2VfxParticleEmitterData = {
    ...createDefaultParticleEmitter('GroundCrackDecal'),
    localPos: [0, 0.04, 0],
    duration: 6.0,
    maxParticles: 1,
    startLifetime: [5.5, 5.5],
    startSpeed: [0, 0],
    startSize: [3.2, 3.2],
    startRotation: [0, Math.PI * 2],
    gravity: 0,
    rateOverTime: 0,
    bursts: [{ time: 0, minCount: 1, maxCount: 1, cycles: 1, interval: 0.1 }],
    renderMode: 2, // Horizontal ground decal
    sortingOrder: -1,
    colorOverLifetime: {
      colorKeys: [
        [0, 0.95, 0.72, 0.42],
        [0.12, 0.18, 0.15, 0.13],
        [1, 0.12, 0.11, 0.1],
      ],
      alphaKeys: [
        [0, 1],
        [0.75, 0.92],
        [1, 0],
      ],
    },
    sizeOverLifetime: [
      [0, 0.35],
      [0.06, 1.05],
      [1, 1.0],
    ],
    material: {
      shaderKind: 'alpha_blend',
      mainTexUrl: '/assets/jyx2-3d/vfx/textures/crack4_0.webp',
      tintColor: [0.35, 0.28, 0.24, 1],
      addColor: [1, 0.55, 0.2, 0.35],
      emission: 1.0,
      opacity: 0.95,
    },
  };
  const dustBurst: Jyx2VfxParticleEmitterData = {
    ...createDefaultParticleEmitter('ImpactDust'),
    localPos: [0, 0.18, 0],
    duration: 1.2,
    maxParticles: 24,
    startLifetime: [0.45, 0.9],
    startSpeed: [2.2, 4.8],
    startSize: [0.45, 0.9],
    gravity: 0.45,
    rateOverTime: 0,
    bursts: [{ time: 0, minCount: 14, maxCount: 18, cycles: 1, interval: 0.1 }],
    shape: {
      type: 10, // Circle
      radius: 0.65,
      radiusThickness: 0.8,
      angle: 35,
      arc: 360,
      length: 0.5,
      scale: [1, 1, 1],
      pos: [0, 0, 0],
      rot: [0, 0, 0],
      randomDir: 0.25,
    },
    material: {
      shaderKind: 'alpha_blend',
      tintColor: [0.78, 0.72, 0.62, 0.75],
      emission: 0.9,
      opacity: 0.72,
    },
  };
  return {
    id,
    guid: id,
    name,
    sourcePath: `custom/${id}`,
    group: '自定义',
    duration: 6.0,
    rotateBlock: false,
    emitters: [crackDecal, dustBurst],
    flipbooks: [],
    meshes: [],
  };
}
