import * as THREE from 'three';
import type { SceneVfxEmitter } from '../../core/schema/modSchema';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import { withBasePath } from '../../platform/basePath';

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

interface SmokeParticle {
  age: number;
  life: number;
  speed: number;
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
  group: THREE.Group;
  inst: THREE.InstancedMesh;
  mat: THREE.ShaderMaterial;
  geo: THREE.PlaneGeometry;
  alphaAttr: THREE.InstancedBufferAttribute;
  placeholderTex: THREE.DataTexture;
  tex: THREE.Texture | null;
  ownedTex: boolean;
  particles: SmokeParticle[];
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
    const group = new THREE.Group();
    group.name = `SceneVfx_${def.id}`;
    group.position.set(def.position.x, def.position.y, def.position.z);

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
    this.root.add(group);

    const handle: EmitterHandle = {
      def,
      group,
      inst,
      mat,
      geo,
      alphaAttr,
      placeholderTex,
      tex: null,
      ownedTex: false,
      particles,
      visibleByNode: true,
      disposed: false,
    };
    this.emitters.set(def.id, handle);
    this.updateEmitter(handle, 0, null);
    this.loadTextureAsync(handle, def.textureUrl || DEFAULT_SMOKE_TEXTURE);
  }

  private loadTextureAsync(handle: EmitterHandle, rawUrl: string): void {
    if (typeof Image === 'undefined') return;
    void (async () => {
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
    })();
  }

  private updateEmitter(handle: EmitterHandle, dt: number, camera: THREE.Camera | null): void {
    const baseSize = Math.max(0.05, handle.def.size ?? 1.0);
    const camQuat = camera ? camera.quaternion : null;
    for (let i = 0; i < handle.particles.length; i++) {
      const p = handle.particles[i];
      p.age += dt;
      if (p.age >= p.life) p.age -= p.life;
      if (p.age < 0) {
        this.tmpScale.set(0, 0, 0);
        this.tmpPos.set(0, 0, 0);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat.identity(), this.tmpScale);
        handle.inst.setMatrixAt(i, this.tmpMat);
        handle.alphaAttr.setX(i, 0);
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
      handle.alphaAttr.setX(i, alphaCurve);
    }
    handle.inst.instanceMatrix.needsUpdate = true;
    handle.alphaAttr.needsUpdate = true;
  }

  public update(dt: number, camera: THREE.Camera | null): void {
    if (this.disposed || dt <= 0) return;
    const clamped = Math.min(dt, 0.1);
    for (const handle of this.emitters.values()) {
      if (!handle.group.visible) continue;
      this.updateEmitter(handle, clamped, camera);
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
