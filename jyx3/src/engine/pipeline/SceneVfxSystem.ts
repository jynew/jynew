import * as THREE from 'three';
import type { SceneVfxEmitter } from '../../core/schema/modSchema';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import { withBasePath } from '../../platform/basePath';
import { trackPendingAsset } from '../core/AssetCache';

const DEFAULT_SMOKE_TEXTURE = '/assets/jyx2-3d/vfx/textures/cfx3_t_smokepuff_aff991.webp';

const SMOKE_VERTEX_SHADER = /* glsl */ `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;

void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vec4 mvPosition = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SMOKE_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasMap;
uniform float uMaskMode;
uniform float uFallbackMode;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying float vAlpha;

void main() {
  vec3 texRgb = vec3(1.0);
  float mask = 1.0;
  if (uHasMap > 0.5) {
    vec4 t = texture2D(uMap, vUv);
    if (uMaskMode > 1.5) {
      texRgb = vec3(1.0);
      mask = max(t.r, max(t.g, t.b));
    } else if (uMaskMode > 0.5) {
      texRgb = t.rgb;
      mask = max(t.r, max(t.g, t.b));
    } else {
      texRgb = t.rgb;
      mask = t.a;
    }
  } else if (uFallbackMode > 1.5) {
    // Procedural turbulent splash droplets
    vec2 p = (vUv - 0.5) * 2.0;
    float d = length(p);
    float ang = atan(p.y, p.x);
    float wobble = 0.72 + 0.22 * sin(ang * 5.0) + 0.12 * cos(ang * 9.0 + 1.1);
    float core = smoothstep(wobble, wobble * 0.25, d);
    float mist = smoothstep(1.0, 0.25, d) * 0.45;
    mask = clamp(max(core, mist), 0.0, 1.0);
  } else if (uFallbackMode > 0.5) {
    // Procedural frothy water foam ring
    vec2 p = (vUv - 0.5) * 2.0;
    float d = length(p);
    float ang = atan(p.y, p.x);
    float n = 0.07 * sin(ang * 6.0) + 0.05 * cos(ang * 11.0 - 0.6);
    float outer = smoothstep(0.95 + n, 0.62 + n, d);
    float inner = smoothstep(0.28 + n * 0.5, 0.62 + n * 0.5, d);
    float wisps = 0.65 + 0.35 * sin(ang * 7.0 + d * 8.0);
    mask = clamp(outer * (0.45 + 0.55 * inner) * wisps, 0.0, 1.0);
  } else {
    vec2 p = (vUv - 0.5) * 2.0;
    mask = clamp(1.0 - dot(p, p), 0.0, 1.0);
  }
  float alpha = mask * vAlpha * uOpacity;
  if (alpha <= 0.002) discard;
  gl_FragColor = vec4(texRgb * uColor, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function inspectMaskMode(img: HTMLImageElement): number {
  if (typeof document === 'undefined') return 0.0;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return 0.0;
    ctx.clearRect(0, 0, 32, 32);
    ctx.drawImage(img, 0, 0, 32, 32);
    const data = ctx.getImageData(0, 0, 32, 32).data;
    let minAlpha = 255;
    let minLum = 255;
    let maxLum = 0;
    let maxSpread = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a < minAlpha) minAlpha = a;
      const lum = Math.max(r, g, b);
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
      if (lum > 16) {
        const spread = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
        if (spread > maxSpread) maxSpread = spread;
      }
    }
    if (minAlpha === 255 && minLum < 16 && maxLum > 128) {
      return maxSpread < 24 ? 2.0 : 1.0;
    }
    return 0.0;
  } catch {
    return 0.0;
  }
}

const BUTTERFLY_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
attribute float aPhase;
attribute float aFlapSpeed;
attribute vec3 aColor;
varying vec2 vUv;
varying vec3 vColor;

void main() {
  vUv = uv;
  vColor = aColor;
  vec3 pos = position;
  float side = abs(pos.x) > 0.0005 ? sign(pos.x) : 0.0;
  if (side != 0.0) {
    float wingDist = abs(pos.x);
    float flap = 0.25 + sin(uTime * aFlapSpeed + aPhase) * 0.95;
    float c = cos(flap);
    float s = sin(flap);
    pos.x = side * wingDist * c;
    pos.y += wingDist * s;
  }
  vec4 mvPosition = vec4(pos, 1.0);
  #ifdef USE_INSTANCING
    mvPosition = instanceMatrix * mvPosition;
  #endif
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const BUTTERFLY_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vColor;

void main() {
  if (uHasMap > 0.5) {
    vec4 t = texture2D(uMap, vUv);
    float a = t.a * uOpacity;
    if (a <= 0.05) discard;
    gl_FragColor = vec4(t.rgb * vColor * uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // Procedural twin-lobe butterfly wing silhouette (x: 0=body hinge -> 1=wing tip, y: 0=bottom -> 1=top)
  vec2 p = vUv;
  vec2 fore = vec2((p.x - 0.52) / 0.48, (p.y - 0.64) / 0.34);
  vec2 hind = vec2((p.x - 0.38) / 0.34, (p.y - 0.28) / 0.26);
  float dFore = length(fore + vec2(0.0, (p.x - 0.3) * -0.18));
  float dHind = length(hind);
  float mask = smoothstep(1.02, 0.86, min(dFore, dHind));
  // Subtle dark outer margin & wing veins for readability over flowers
  float edgeShade = mix(0.55, 1.0, smoothstep(1.0, 0.48, min(dFore, dHind)));
  float bodyMask = smoothstep(0.08, 0.0, p.x) * smoothstep(0.18, 0.35, p.y) * smoothstep(0.82, 0.65, p.y);
  float alpha = max(mask, bodyMask) * uOpacity;
  if (alpha <= 0.04) discard;
  vec3 tint = mix(vColor * uColor * edgeShade, vec3(0.14, 0.10, 0.08), bodyMask);
  gl_FragColor = vec4(tint, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const BEE_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
uniform float uHasMap;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vColor;

void main() {
  if (uHasMap > 0.5) {
    vec4 t = texture2D(uMap, vUv);
    float a = t.a * uOpacity;
    if (a <= 0.05) discard;
    gl_FragColor = vec4(t.rgb * vColor * uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    return;
  }
  // Procedural jade bee: buzzing translucent oval wings + compact dark-banded golden body
  vec2 p = vUv;
  vec2 wingPos = vec2((p.x - 0.48) / 0.46, (p.y - 0.56) / 0.24);
  float wingMask = smoothstep(1.02, 0.72, length(wingPos));
  float wingAlpha = wingMask * 0.58;
  float bodyDist = length(vec2(p.x / 0.16, (p.y - 0.5) / 0.44));
  float bodyMask = smoothstep(1.05, 0.75, bodyDist);
  float stripe = step(0.45, fract(p.y * 5.0));
  vec3 bodyCol = mix(vec3(0.18, 0.13, 0.08), vColor * uColor * 1.15, stripe);
  vec3 wingCol = mix(vec3(0.96, 0.99, 0.92), vColor, 0.3);
  float alpha = max(wingAlpha, bodyMask) * uOpacity;
  if (alpha <= 0.04) discard;
  vec3 tint = mix(wingCol, bodyCol, bodyMask);
  gl_FragColor = vec4(tint, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const BUTTERFLY_PALETTE = [
  '#ffd859', // golden yellow
  '#ff9e5e', // peach orange
  '#9be2ff', // pale sky blue
  '#fff7dc', // ivory white
  '#e5b8ff', // soft lilac
  '#ffb7d5', // blossom pink
];

const BEE_PALETTE = [
  '#ffe58f', // warm amber gold
  '#fff6d6', // pale jade ivory
  '#ffd066', // honey gold
  '#f0ffb8', // subtle jade glow
];

function createButterflyGeometry(count: number): {
  geo: THREE.BufferGeometry;
  phaseAttr: THREE.InstancedBufferAttribute;
  flapSpeedAttr: THREE.InstancedBufferAttribute;
  colorAttr: THREE.InstancedBufferAttribute;
} {
  // Two hinged quads meeting at x=0 (centerline body), facing upward (+Y)
  const positions = new Float32Array([
    // Right wing (+X): v0(hinge-back), v1(tip-back), v2(tip-front), v3(hinge-front)
    0, 0, -0.5,   0.55, 0, -0.5,   0.55, 0, 0.5,   0, 0, 0.5,
    // Left wing (-X)
    0, 0, -0.5,  -0.55, 0, -0.5,  -0.55, 0, 0.5,   0, 0, 0.5,
  ]);
  const uvs = new Float32Array([
    // Right wing: u=0 at hinge, u=1 at tip, v=0 at back, v=1 at front
    0, 0,   1, 0,   1, 1,   0, 1,
    // Left wing: mirrored along X (u=0 at hinge, u=1 at tip)
    0, 0,   1, 0,   1, 1,   0, 1,
  ]);
  const indices = [
    0, 2, 1,  0, 3, 2,
    4, 5, 6,  4, 6, 7,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const phaseAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  const flapSpeedAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1);
  const colorAttr = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
  geo.setAttribute('aPhase', phaseAttr);
  geo.setAttribute('aFlapSpeed', flapSpeedAttr);
  geo.setAttribute('aColor', colorAttr);
  return { geo, phaseAttr, flapSpeedAttr, colorAttr };
}

interface ButterflyParticle {
  angle: number;
  freqX: number;
  freqZ: number;
  freqY: number;
  ampX: number;
  ampZ: number;
  baseY: number;
  ampY: number;
  phaseX: number;
  phaseZ: number;
  phaseY: number;
  speed: number;
  sizeMul: number;
}

interface SmokeParticle {
  age: number;
  life: number;
  speed: number;
  upVel: number;
  offsetX: number;
  offsetZ: number;
  driftX: number;
  driftZ: number;
  rot: number;
  rotSpeed: number;
  sizeMul: number;
}

interface EmitterHandle {
  def: SceneVfxEmitter;
  kind: 'smoke' | 'butterflies' | 'bees' | 'water_foam' | 'water_splash';
  group: THREE.Group;
  inst: THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  geo: THREE.BufferGeometry;
  alphaAttr?: THREE.InstancedBufferAttribute;
  placeholderTex: THREE.DataTexture;
  tex: THREE.Texture | null;
  ownedTex: boolean;
  particles: SmokeParticle[];
  butterflies: ButterflyParticle[];
  elapsed: number;
  visibleByNode: boolean;
  disposed: boolean;
}

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Exploration-scene looping VFX emitters declared in `sceneDef.sceneVfx`.
 * Mirrors Unity `ParticleSystem` columns such as `CFX3_SmokeColumn_Black (Prewarm)`
 * with node-path visibility binding so `ReplaceSceneObject` hides/restores them cleanly.
 */
export class SceneVfxSystem {
  public readonly root = new THREE.Group();
  private readonly emitters = new Map<string, EmitterHandle>();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpRoll = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly flatQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  private disposed = false;

  constructor(defs: readonly SceneVfxEmitter[] = []) {
    this.root.name = 'SceneVfxSystem';
    for (const def of defs) {
      this.addEmitter(def);
    }
  }

  public getEmitterIds(): string[] {
    return Array.from(this.emitters.keys());
  }

  public getEmitterDef(id: string): SceneVfxEmitter | undefined {
    return this.emitters.get(id)?.def;
  }

  public isEmitterVisible(id: string): boolean {
    return Boolean(this.emitters.get(id)?.group.visible);
  }

  public setEmitterVisible(id: string, visible: boolean): void {
    const h = this.emitters.get(id);
    if (!h) return;
    h.visibleByNode = visible;
    h.group.visible = visible;
  }

  private addEmitter(def: SceneVfxEmitter): void {
    if (this.emitters.has(def.id)) return;
    if (def.kind === 'butterflies' || def.kind === 'bees') {
      this.addButterflyEmitter(def);
      return;
    }
    if (def.kind === 'water_foam' || def.kind === 'water_splash') {
      this.addWaterEmitter(def);
      return;
    }
    const group = new THREE.Group();
    group.name = `SceneVfx_${def.id}`;
    group.position.set(def.position.x, def.position.y, def.position.z);
    if (def.rotY) group.rotation.y = def.rotY;

    const maxParticles = Math.max(1, Math.min(120, Math.floor(def.maxParticles ?? 30)));
    const geo = new THREE.PlaneGeometry(1, 1);
    const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles), 1);
    geo.setAttribute('aAlpha', alphaAttr);

    const placeholderTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    placeholderTex.needsUpdate = true;

    const baseOpacity = Math.max(0, Math.min(1, def.opacity ?? 0.5));
    const mat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      uniforms: {
        uMap: { value: placeholderTex },
        uHasMap: { value: 0.0 },
        uMaskMode: { value: 0.0 },
        uFallbackMode: { value: 0.0 },
        uColor: { value: new THREE.Color(def.color || '#ffffff') },
        uOpacity: { value: baseOpacity },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const inst = new THREE.InstancedMesh(geo, mat, maxParticles);
    inst.name = `SceneVfxMesh_${def.id}`;
    inst.frustumCulled = false;
    inst.renderOrder = 6;
    // Never intercept clicks or raycasts.
    inst.raycast = () => {};

    const rand = makeSeededRand(hashString(def.id));
    const baseLife = Math.max(0.2, def.lifetime ?? 6);
    const baseSpeed = Math.max(0, def.speed ?? 0.25);
    const spread = Math.max(0, def.spread ?? 0.15);
    const particles: SmokeParticle[] = [];
    for (let i = 0; i < maxParticles; i++) {
      const life = baseLife * (0.85 + rand() * 0.3);
      const age = def.prewarm !== false ? (i / maxParticles) * life : -(i / maxParticles) * life;
      const angle = rand() * Math.PI * 2;
      const r = rand() * Math.min(0.06, spread * 0.35 + 0.02);
      particles.push({
        age,
        life,
        speed: baseSpeed * (0.78 + rand() * 0.44),
        upVel: 0,
        offsetX: Math.cos(angle) * r,
        offsetZ: Math.sin(angle) * r,
        driftX: Math.cos(angle) * spread * (0.35 + rand() * 0.65),
        driftZ: Math.sin(angle) * spread * (0.35 + rand() * 0.65),
        rot: rand() * Math.PI * 2,
        rotSpeed: (rand() * 2 - 1) * 1.1,
        sizeMul: 0.8 + rand() * 0.4,
      });
    }

    group.add(inst);
    group.visible = !def.hiddenByDefault;
    this.root.add(group);

    const handle: EmitterHandle = {
      def,
      kind: 'smoke',
      group,
      inst,
      mat,
      geo,
      alphaAttr,
      placeholderTex,
      tex: null,
      ownedTex: false,
      particles,
      butterflies: [],
      elapsed: 0,
      visibleByNode: !def.hiddenByDefault,
      disposed: false,
    };
    this.emitters.set(def.id, handle);
    this.updateEmitter(handle, 0, null);
    this.loadTextureAsync(handle, def.textureUrl || DEFAULT_SMOKE_TEXTURE);
  }

  private addWaterEmitter(def: SceneVfxEmitter): void {
    const isSplash = def.kind === 'water_splash';
    const group = new THREE.Group();
    group.name = `SceneVfx_${def.id}`;
    group.position.set(def.position.x, def.position.y, def.position.z);
    if (def.rotY) group.rotation.y = def.rotY;

    const maxParticles = Math.max(1, Math.min(120, Math.floor(def.maxParticles ?? (isSplash ? 28 : 22))));
    const geo = new THREE.PlaneGeometry(1, 1);
    const alphaAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxParticles), 1);
    geo.setAttribute('aAlpha', alphaAttr);

    const placeholderTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    placeholderTex.needsUpdate = true;

    const baseOpacity = Math.max(0, Math.min(1, def.opacity ?? (isSplash ? 0.68 : 0.58)));
    const mat = new THREE.ShaderMaterial({
      vertexShader: SMOKE_VERTEX_SHADER,
      fragmentShader: SMOKE_FRAGMENT_SHADER,
      uniforms: {
        uMap: { value: placeholderTex },
        uHasMap: { value: 0.0 },
        uMaskMode: { value: 0.0 },
        uFallbackMode: { value: isSplash ? 2.0 : 1.0 },
        uColor: { value: new THREE.Color(def.color || (isSplash ? '#e8f7ff' : '#d8f1fa')) },
        uOpacity: { value: baseOpacity },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const inst = new THREE.InstancedMesh(geo, mat, maxParticles);
    inst.name = `SceneVfxMesh_${def.id}`;
    inst.frustumCulled = false;
    inst.renderOrder = isSplash ? 6 : 5;
    inst.raycast = () => {};

    const rand = makeSeededRand(hashString(def.id));
    const baseLife = Math.max(0.4, def.lifetime ?? (isSplash ? 1.8 : 2.6));
    const baseSpeed = Math.max(0, def.speed ?? (isSplash ? 2.2 : 0.9));
    const spread = Math.max(0.1, def.spread ?? (isSplash ? 2.4 : 4.0));
    const particles: SmokeParticle[] = [];
    for (let i = 0; i < maxParticles; i++) {
      const life = baseLife * (0.75 + rand() * 0.5);
      const age = def.prewarm !== false ? (i / maxParticles) * life : -(i / maxParticles) * life;
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * spread * (isSplash ? 0.55 : 0.65);
      const driftDist = spread * (isSplash ? 0.35 + rand() * 0.45 : 0.25 + rand() * 0.4);
      particles.push({
        age,
        life,
        speed: baseSpeed * (0.7 + rand() * 0.6),
        upVel: isSplash ? baseSpeed * (0.9 + rand() * 0.7) : baseSpeed * (0.28 + rand() * 0.35),
        offsetX: Math.cos(angle) * r,
        offsetZ: Math.sin(angle) * r,
        driftX: Math.cos(angle) * driftDist + (isSplash ? 0 : baseSpeed * 0.45),
        driftZ: Math.sin(angle) * driftDist,
        rot: rand() * Math.PI * 2,
        rotSpeed: (rand() * 2 - 1) * (isSplash ? 0.65 : 0.45),
        sizeMul: 0.72 + rand() * 0.58,
      });
    }

    group.add(inst);
    group.visible = !def.hiddenByDefault;
    this.root.add(group);

    const handle: EmitterHandle = {
      def,
      kind: isSplash ? 'water_splash' : 'water_foam',
      group,
      inst,
      mat,
      geo,
      alphaAttr,
      placeholderTex,
      tex: null,
      ownedTex: false,
      particles,
      butterflies: [],
      elapsed: 0,
      visibleByNode: !def.hiddenByDefault,
      disposed: false,
    };
    this.emitters.set(def.id, handle);
    this.updateWaterEmitter(handle, 0, null);
    if (def.textureUrl) {
      this.loadTextureAsync(handle, def.textureUrl);
    }
  }

  private updateWaterEmitter(handle: EmitterHandle, dt: number, camera: THREE.Camera | null): void {
    const isSplash = handle.kind === 'water_splash';
    const baseSize = Math.max(0.1, handle.def.size ?? (isSplash ? 2.4 : 4.2));
    const camQuat = camera ? camera.quaternion : null;
    const alphaAttr = handle.alphaAttr;
    if (!alphaAttr) return;
    const gravity = isSplash ? 4.2 : 1.1;
    for (let i = 0; i < handle.particles.length; i++) {
      const p = handle.particles[i];
      p.age += dt;
      if (p.age >= p.life) p.age -= p.life;
      if (p.age < 0) {
        this.tmpScale.set(0, 0, 0);
        this.tmpPos.set(0, 0, 0);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale);
        handle.inst.setMatrixAt(i, this.tmpMat);
        alphaAttr.setX(i, 0);
        continue;
      }
      const t = Math.max(0, Math.min(1, p.age / p.life));
      const sizeCurve = isSplash
        ? (t < 0.45 ? 0.35 + (t / 0.45) * 0.65 : 1.0 - ((t - 0.45) / 0.55) * 0.3)
        : (t < 0.5 ? 0.45 + (t / 0.5) * 0.6 : 1.05 - ((t - 0.5) / 0.5) * 0.2);
      const alphaCurve = isSplash
        ? (t < 0.16 ? t / 0.16 : t < 0.48 ? 1.0 : Math.max(0, 1.0 - (t - 0.48) / 0.52))
        : (t < 0.18 ? t / 0.18 : t < 0.55 ? 1.0 : Math.max(0, 1.0 - (t - 0.55) / 0.45));
      const s = baseSize * p.sizeMul * sizeCurve;
      const y = isSplash
        ? Math.max(-0.15, p.upVel * p.age - 0.5 * gravity * p.age * p.age)
        : Math.max(0.06, p.upVel * p.age - 0.5 * gravity * p.age * p.age);
      const x = p.offsetX + p.driftX * t;
      const z = p.offsetZ + p.driftZ * t;
      this.tmpPos.set(x, y, z);
      this.tmpScale.set(s, s, s);
      const angle = p.rot + p.rotSpeed * p.age;
      this.tmpRoll.setFromAxisAngle(this.zAxis, angle);
      if (isSplash && camQuat) {
        this.tmpQuat.copy(camQuat).multiply(this.tmpRoll);
      } else {
        this.tmpQuat.copy(this.flatQuat).multiply(this.tmpRoll);
      }
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      handle.inst.setMatrixAt(i, this.tmpMat);
      alphaAttr.setX(i, alphaCurve);
    }
    handle.inst.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  private addButterflyEmitter(def: SceneVfxEmitter): void {
    const isBees = def.kind === 'bees';
    const group = new THREE.Group();
    group.name = `SceneVfx_${def.id}`;
    group.position.set(def.position.x, def.position.y, def.position.z);

    const maxParticles = Math.max(1, Math.min(120, Math.floor(def.maxParticles ?? (isBees ? 36 : 16))));
    const { geo, phaseAttr, flapSpeedAttr, colorAttr } = createButterflyGeometry(maxParticles);
    const placeholderTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    placeholderTex.needsUpdate = true;

    const baseOpacity = Math.max(0, Math.min(1, def.opacity ?? 0.95));
    const mat = new THREE.ShaderMaterial({
      vertexShader: BUTTERFLY_VERTEX_SHADER,
      fragmentShader: isBees ? BEE_FRAGMENT_SHADER : BUTTERFLY_FRAGMENT_SHADER,
      uniforms: {
        uTime: { value: 0 },
        uMap: { value: placeholderTex },
        uHasMap: { value: 0.0 },
        uColor: { value: new THREE.Color(def.color || '#ffffff') },
        uOpacity: { value: baseOpacity },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const inst = new THREE.InstancedMesh(geo, mat, maxParticles);
    inst.name = `SceneVfxMesh_${def.id}`;
    inst.frustumCulled = false;
    inst.renderOrder = 7;
    inst.raycast = () => {};

    const rand = makeSeededRand(hashString(def.id));
    const spread = Math.max(0.5, def.spread ?? (isBees ? 1.8 : 5));
    const baseSpeed = Math.max(0.15, def.speed ?? (isBees ? 1.8 : 1.0));
    const palette = isBees ? BEE_PALETTE : BUTTERFLY_PALETTE;
    const butterflies: ButterflyParticle[] = [];
    const tmpColor = new THREE.Color();

    for (let i = 0; i < maxParticles; i++) {
      phaseAttr.setX(i, rand() * Math.PI * 2);
      flapSpeedAttr.setX(i, isBees ? 28 + rand() * 14 : 12 + rand() * 8);
      tmpColor.set(palette[Math.floor(rand() * palette.length)]);
      colorAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);

      butterflies.push({
        angle: rand() * Math.PI * 2,
        freqX: isBees ? 1.15 + rand() * 1.1 : 0.35 + rand() * 0.55,
        freqZ: isBees ? 1.05 + rand() * 1.1 : 0.3 + rand() * 0.5,
        freqY: isBees ? 2.2 + rand() * 1.8 : 1.1 + rand() * 1.1,
        ampX: spread * (0.28 + rand() * 0.72),
        ampZ: spread * (0.28 + rand() * 0.72),
        baseY: isBees ? (rand() - 0.35) * 1.1 : 0.55 + rand() * 1.4,
        ampY: isBees ? 0.18 + rand() * 0.35 : 0.22 + rand() * 0.45,
        phaseX: rand() * Math.PI * 2,
        phaseZ: rand() * Math.PI * 2,
        phaseY: rand() * Math.PI * 2,
        speed: baseSpeed * (0.65 + rand() * 0.7),
        sizeMul: 0.78 + rand() * 0.55,
      });
    }
    phaseAttr.needsUpdate = true;
    flapSpeedAttr.needsUpdate = true;
    colorAttr.needsUpdate = true;

    group.add(inst);
    group.visible = !def.hiddenByDefault;
    this.root.add(group);

    const handle: EmitterHandle = {
      def,
      kind: isBees ? 'bees' : 'butterflies',
      group,
      inst,
      mat,
      geo,
      placeholderTex,
      tex: null,
      ownedTex: false,
      particles: [],
      butterflies,
      elapsed: 0,
      visibleByNode: !def.hiddenByDefault,
      disposed: false,
    };
    this.emitters.set(def.id, handle);
    this.updateButterflyEmitter(handle, 0);
    if (def.textureUrl) {
      this.loadTextureAsync(handle, def.textureUrl);
    }
  }

  private updateButterflyEmitter(handle: EmitterHandle, dt: number): void {
    handle.elapsed += dt;
    const t = handle.elapsed;
    handle.mat.uniforms.uTime.value = t;
    const baseSize = Math.max(0.08, handle.def.size ?? 0.32);
    const yAxis = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < handle.butterflies.length; i++) {
      const b = handle.butterflies[i];
      const u = t * b.speed;
      const x = Math.sin(u * b.freqX + b.phaseX) * b.ampX;
      const z = Math.cos(u * b.freqZ + b.phaseZ) * b.ampZ;
      const y = b.baseY + Math.sin(u * b.freqY + b.phaseY) * b.ampY;
      // Tangent direction for smooth flight heading
      const vx = Math.cos(u * b.freqX + b.phaseX) * b.ampX * b.freqX;
      const vz = -Math.sin(u * b.freqZ + b.phaseZ) * b.ampZ * b.freqZ;
      const yaw = Math.atan2(vx, vz);
      this.tmpPos.set(x, y, z);
      this.tmpQuat.setFromAxisAngle(yAxis, yaw);
      const s = baseSize * b.sizeMul;
      this.tmpScale.set(s, s, s);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      handle.inst.setMatrixAt(i, this.tmpMat);
    }
    handle.inst.instanceMatrix.needsUpdate = true;
  }

  private loadTextureAsync(handle: EmitterHandle, rawUrl: string): void {
    if (typeof Image === 'undefined') return;
    trackPendingAsset(
      (async () => {
        try {
          const sync = resolveModAssetUrlSync(rawUrl);
          const resolved = isLocalModAssetPath(sync) ? await resolveModAssetUrlAsync(rawUrl) : sync;
          const url = withBasePath(resolved);
          if (this.disposed || handle.disposed) return;
          const img = await new Promise<HTMLImageElement | null>((resolve) => {
            const im = new Image();
            im.crossOrigin = 'anonymous';
            im.onload = () => resolve(im);
            im.onerror = () => resolve(null);
            im.src = url;
          });
          if (this.disposed || handle.disposed || !img || img.naturalWidth === 0) return;
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.needsUpdate = true;
          handle.tex = tex;
          handle.ownedTex = true;
          handle.mat.uniforms.uMaskMode.value = inspectMaskMode(img);
          handle.mat.uniforms.uMap.value = tex;
          handle.mat.uniforms.uHasMap.value = 1.0;
          handle.mat.needsUpdate = true;
        } catch {
          // Leave soft radial fallback if offline/test environment cannot load texture.
        }
      })()
    );
  }

  private updateEmitter(handle: EmitterHandle, dt: number, camera: THREE.Camera | null): void {
    const baseSize = Math.max(0.05, handle.def.size ?? 1.0);
    const camQuat = camera ? camera.quaternion : null;
    const alphaAttr = handle.alphaAttr;
    if (!alphaAttr) return;
    for (let i = 0; i < handle.particles.length; i++) {
      const p = handle.particles[i];
      p.age += dt;
      if (p.age >= p.life) p.age -= p.life;
      if (p.age < 0) {
        this.tmpScale.set(0, 0, 0);
        this.tmpPos.set(0, 0, 0);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale);
        handle.inst.setMatrixAt(i, this.tmpMat);
        alphaAttr.setX(i, 0);
        continue;
      }
      const t = Math.max(0, Math.min(1, p.age / p.life));
      // Unity CFX3_SmokeColumn_Black curve: size 0.3 -> 1.0 -> 0.5
      const sizeCurve = t < 0.5 ? 0.3 + (t / 0.5) * 0.7 : 1.0 - ((t - 0.5) / 0.5) * 0.5;
      // Alpha curve: 0 -> 1 (t=0.15) -> 1 (t=0.5) -> 0 (t=1.0)
      const alphaCurve =
        t < 0.15 ? t / 0.15 : t < 0.5 ? 1.0 : Math.max(0, 1.0 - (t - 0.5) / 0.5);
      const s = baseSize * p.sizeMul * sizeCurve;
      const y = p.speed * p.age;
      const x = p.offsetX + p.driftX * t;
      const z = p.offsetZ + p.driftZ * t;
      this.tmpPos.set(x, y, z);
      this.tmpScale.set(s, s, s);
      const angle = p.rot + p.rotSpeed * p.age;
      this.tmpRoll.setFromAxisAngle(this.zAxis, angle);
      if (camQuat) {
        this.tmpQuat.copy(camQuat).multiply(this.tmpRoll);
      } else {
        this.tmpQuat.copy(this.tmpRoll);
      }
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      handle.inst.setMatrixAt(i, this.tmpMat);
      alphaAttr.setX(i, alphaCurve);
    }
    handle.inst.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  }

  public update(dt: number, camera: THREE.Camera | null): void {
    if (this.disposed || dt <= 0) return;
    const clamped = Math.min(dt, 0.1);
    for (const handle of this.emitters.values()) {
      if (!handle.group.visible) continue;
      if (handle.kind === 'butterflies' || handle.kind === 'bees') {
        this.updateButterflyEmitter(handle, clamped);
      } else if (handle.kind === 'water_foam' || handle.kind === 'water_splash') {
        this.updateWaterEmitter(handle, clamped, camera);
      } else {
        this.updateEmitter(handle, clamped, camera);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const handle of this.emitters.values()) {
      handle.disposed = true;
      handle.geo.dispose();
      handle.mat.dispose();
      handle.placeholderTex.dispose();
      if (handle.ownedTex && handle.tex) handle.tex.dispose();
      handle.group.parent?.remove(handle.group);
    }
    this.emitters.clear();
  }
}
