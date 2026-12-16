export type Jyx2VfxShaderKind =
  | 'add'
  | 'add_alpha8'
  | 'alpha_blend'
  | 'sword_slash'
  | 'dissolve'
  | 'distortion';

export interface Jyx2VfxMaterialData {
  shaderKind: Jyx2VfxShaderKind;
  mainTexUrl?: string;
  mainScale?: [number, number];
  mainOffset?: [number, number];
  noiseTexUrl?: string;
  noiseScale?: [number, number];
  noiseOffset?: [number, number];
  maskTexUrl?: string;
  emissionTexUrl?: string;
  tintColor: [number, number, number, number];
  addColor?: [number, number, number, number];
  emission: number;
  opacity?: number;
  speedUV?: [number, number, number, number];
  useCenterGlow?: boolean;
}

export interface Jyx2VfxBurst {
  time: number;
  minCount: number;
  maxCount: number;
  cycles: number;
  interval: number;
}

export interface Jyx2VfxShapeData {
  type: number;
  radius: number;
  radiusThickness: number;
  angle: number;
  arc: number;
  length: number;
  scale: [number, number, number];
  pos: [number, number, number];
  rot: [number, number, number];
  randomDir: number;
}

export interface Jyx2VfxColorGradient {
  colorKeys: Array<[number, number, number, number]>; // [t, r, g, b]
  alphaKeys: Array<[number, number]>; // [t, a]
}

export interface Jyx2VfxParticleEmitterData {
  name: string;
  localPos: [number, number, number];
  localRot: [number, number, number, number]; // quaternion x,y,z,w
  localScale: [number, number, number];
  duration: number;
  startDelay: [number, number];
  simulationSpeed: number;
  worldSpace: boolean;
  maxParticles: number;
  scalingMode: number;
  startLifetime: [number, number];
  startSpeed: [number, number];
  startSize: [number, number];
  startSize3D?: [number, number, number, number, number, number];
  startRotation: [number, number];
  startRotation3D?: [number, number, number, number, number, number];
  startColorMode: number;
  startColorA: [number, number, number, number];
  startColorB?: [number, number, number, number];
  gravity: number;
  rateOverTime: number;
  bursts: Jyx2VfxBurst[];
  shape?: Jyx2VfxShapeData;
  velocity?: {
    x: [number, number];
    y: [number, number];
    z: [number, number];
    orbital: [number, number, number];
    radial: number;
    worldSpace: boolean;
  };
  force?: {
    x: number;
    y: number;
    z: number;
    worldSpace: boolean;
  };
  limitVelocity?: {
    dampen: number;
    speed: number;
  };
  colorOverLifetime?: Jyx2VfxColorGradient;
  sizeOverLifetime?: Array<[number, number]>;
  rotOverLifetime?: {
    x: [number, number];
    y: [number, number];
    z: [number, number];
  };
  uvSheet?: {
    tilesX: number;
    tilesY: number;
    cycles: number;
    startFrame: [number, number];
    frameEnd: number;
  };
  renderMode: number; // 0=Billboard, 1=Stretched, 2=Horizontal, 3=Vertical, 4=Mesh, 5=None
  velocityScale: number;
  lengthScale: number;
  pivot: [number, number, number];
  sortingOrder: number;
  meshUrl?: string;
  material: Jyx2VfxMaterialData;
}

export interface Jyx2VfxFlipbookData {
  name: string;
  material: Jyx2VfxMaterialData;
  tilesX: number;
  tilesY: number;
  frameCount: number;
  fps: number;
  size: [number, number, number];
  lightColor?: [number, number, number];
  lightRange?: number;
}

export interface Jyx2VfxMeshObjectData {
  name: string;
  meshUrl: string;
  localPos: [number, number, number];
  localRot: [number, number, number, number];
  localScale: [number, number, number];
  material: Jyx2VfxMaterialData;
  isDragon?: boolean;
}

export interface Jyx2VfxPrefabDef {
  id: string;
  guid: string;
  name: string;
  sourcePath: string;
  group: string;
  duration: number;
  rotateBlock: boolean;
  emitters: Jyx2VfxParticleEmitterData[];
  flipbooks?: Jyx2VfxFlipbookData[];
  meshes?: Jyx2VfxMeshObjectData[];
}

export interface Jyx2VfxCatalog {
  schemaVersion: string;
  generatedAt: string;
  totalCount: number;
  guidToId: Record<string, string>;
  prefabs: Jyx2VfxPrefabDef[];
}
