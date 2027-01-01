import * as THREE from 'three';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import type { WeatherGroundEffect } from '../core/types';
import { withBasePath } from '../../platform/basePath';
import { trackPendingAsset } from '../core/AssetCache';
import type { TerrainHeightField } from './TerrainGrid';

const CAPACITY = 300;
const DUMMY_HEIGHT_DATA = new Uint16Array([0]);
const DUMMY_HEIGHT_TEX = (() => {
  const t = new THREE.DataTexture(DUMMY_HEIGHT_DATA, 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

const vertexShader = /* glsl */ `
  attribute vec4 aSeed;
  uniform vec3 uFocus;
  uniform vec4 uShelter;
  uniform float uTime, uSpan, uSizeScale, uHasGround;
  uniform int uEffect;
  uniform sampler2D uGroundHeights;
  uniform vec4 uGroundRect;
  uniform vec2 uGroundBase;
  varying vec2 vUv;
  varying float vLife, vFade, vSeed;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec2 sampleGround(vec2 xz) {
    if (uHasGround < 0.5) return vec2(uFocus.y, 0.0);
    vec2 huv = (xz - uGroundRect.xy) * uGroundRect.zw;
    if (huv.x < 0.0 || huv.x > 1.0 || huv.y < 0.0 || huv.y > 1.0) return vec2(uFocus.y, 0.0);
    vec2 s = textureLod(uGroundHeights, clamp(huv, uGroundBase.y, 1.0 - uGroundBase.y), 0.0).rg;
    return vec2(s.r + uGroundBase.x, s.g);
  }

  float sampleGroundY(vec2 xz) {
    return sampleGround(xz).x;
  }

  void main() {
    vUv = uv;
    float spanXZ = 24.0 * uSpan;
    bool isRipple = (uEffect == 2);
    float period = isRipple ? (0.48 + 0.30 * aSeed.w) : (7.5 + 6.0 * aSeed.w);
    float tNorm = uTime / period + aSeed.z;
    float cycle = floor(tNorm);
    float life = fract(tNorm);

    // Anchor each decal to a world cell so existing ripples/snow stay put as the camera moves.
    vec2 rnd = vec2(
      hash12(vec2(aSeed.x * 91.7 + cycle * 17.3, aSeed.y * 53.1 + 11.7)),
      hash12(vec2(aSeed.y * 73.3 + cycle * 23.9, aSeed.x * 41.9 + 5.1))
    );
    vec2 local = fract((rnd - (uFocus.xz / spanXZ)) + 0.5);
    vec2 wxz = uFocus.xz + (local - 0.5) * spanXZ;
    vec2 gSampleC = sampleGround(wxz);
    float hC = gSampleC.x;
    float roofOutdoor = 1.0 - smoothstep(0.15, 0.75, gSampleC.y);

    // Derive world texel step from existing uGroundRect / uGroundBase (zero new uniforms).
    vec3 surfN = vec3(0.0, 1.0, 0.0);
    float slopeFade = 1.0;
    if (uHasGround > 0.5) {
      vec2 texelW = (2.0 * uGroundBase.y) / max(uGroundRect.zw, vec2(1e-5));
      float eps = clamp(max(texelW.x, texelW.y), 0.25, 0.8);
      float hL = sampleGroundY(wxz - vec2(eps, 0.0));
      float hR = sampleGroundY(wxz + vec2(eps, 0.0));
      float hD = sampleGroundY(wxz - vec2(0.0, eps));
      float hU = sampleGroundY(wxz + vec2(0.0, eps));
      surfN = normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
      float maxStep = max(max(abs(hL - hC), abs(hR - hC)), max(abs(hD - hC), abs(hU - hC)));
      float stepFade = 1.0 - smoothstep(eps * 1.4, eps * 2.6, maxStep);
      float normalFade = isRipple ? smoothstep(0.82, 0.94, surfN.y) : smoothstep(0.42, 0.68, surfN.y);
      slopeFade = stepFade * normalFade;
    }

    float edge = smoothstep(0.0, 0.14, min(local.x, 1.0 - local.x))
               * smoothstep(0.0, 0.14, min(local.y, 1.0 - local.y));
    vec2 outside = abs(wxz - uShelter.xy) - uShelter.zw;
    float outdoor = smoothstep(-0.35, 0.75, max(outside.x, outside.y));

    float scale = 1.0;
    float rot = 0.0;
    if (isRipple) {
      float ease = 1.0 - (1.0 - life) * (1.0 - life);
      scale = mix(0.20, (0.72 + 0.42 * aSeed.w) * uSpan, ease);
    } else {
      // Snow settle: brief accumulation (0..0.12), hold (0.12..0.52), gradual melt (0.52..1.0).
      float baseSize = (0.18 + 0.16 * aSeed.w) * uSpan * uSizeScale;
      float grow = smoothstep(0.0, 0.12, life);
      float melt = 1.0 - smoothstep(0.52, 1.0, life);
      scale = baseSize * mix(0.55, 1.05, grow) * mix(0.18, 1.0, melt);
      rot = (aSeed.x + cycle * 0.618) * 6.2831853;
    }

    float ca = cos(rot), sa = sin(rot);
    vec2 p = position.xz * scale;
    vec2 pr = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
    vec3 refAxis = abs(surfN.z) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    // Keep right-handed frame with tZ x tX = +surfN so PlaneGeometry(-PI/2 X) front face points along +surfN.
    vec3 tX = normalize(cross(surfN, refAxis));
    vec3 tZ = cross(tX, surfN);
    float lift = isRipple ? 0.05 : mix(0.052, 0.085, clamp(1.0 - surfN.y, 0.0, 1.0));
    vec3 world = vec3(wxz.x, hC, wxz.y) + surfN * lift + tX * pr.x + tZ * pr.y;
    if (uHasGround > 0.5) {
      float localG = sampleGroundY(world.xz);
      world.y = max(world.y, localG + 0.028);
    }

    vLife = life;
    vFade = edge * outdoor * roofOutdoor * slopeFade;
    vSeed = fract(aSeed.w * 7.13 + cycle * 0.37);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform int uEffect;
  uniform sampler2D uMap;
  uniform float uHasMap, uMapTiles, uMapRatio;
  varying vec2 vUv;
  varying float vLife, vFade, vSeed;

  void main() {
    if (vFade < 0.01) discard;
    if (uEffect == 2) {
      // Rain impact ripple: expanding concentric rings + brief centre splash dot.
      vec2 p = vUv * 2.0 - 1.0;
      float r = length(p);
      if (r > 1.0) discard;
      float r1 = vLife * 0.92;
      float ring1 = 1.0 - smoothstep(0.025, 0.095, abs(r - r1));
      float life2 = max(0.0, vLife - 0.26) / 0.74;
      float r2 = life2 * 0.85;
      float ring2 = step(0.001, life2) * (1.0 - smoothstep(0.02, 0.085, abs(r - r2))) * 0.68;
      float splash = (1.0 - smoothstep(0.0, 0.22, r)) * (1.0 - smoothstep(0.0, 0.22, vLife)) * 0.9;
      float env = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.45, 1.0, vLife));
      float alpha = clamp((ring1 + ring2 + splash) * env * 0.72 * vFade, 0.0, 1.0);
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(vec3(0.86, 0.94, 1.0), alpha);
      return;
    }

    // Snow settle & melt.
    float env = smoothstep(0.0, 0.12, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
    if (uHasMap > 0.5 && vSeed < uMapRatio) {
      float subSeed = clamp(vSeed / max(0.001, uMapRatio), 0.0, 0.9999);
      float tile = floor(subSeed * max(1.0, uMapTiles));
      vec2 uv = vec2((tile + vUv.x) / max(1.0, uMapTiles), vUv.y);
      vec4 tex = texture2D(uMap, uv);
      float alpha = tex.a * env * 0.88 * vFade;
      if (alpha < 0.02) discard;
      gl_FragColor = vec4(tex.rgb * vec3(0.96, 0.98, 1.0), alpha);
      return;
    }
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    float mask = 1.0 - smoothstep(0.08, 0.92, r2);
    float alpha = mask * env * 0.76 * vFade;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vec3(0.95, 0.98, 1.0), alpha);
  }
`;

async function resolveDecalUrl(raw: string): Promise<string> {
  const sync = resolveModAssetUrlSync(raw);
  const candidate = isLocalModAssetPath(sync) ? await resolveModAssetUrlAsync(raw) : sync;
  return withBasePath(candidate);
}

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  trackPendingAsset(p);
  return p;
}

function effectCode(effect: WeatherGroundEffect | undefined): number {
  if (effect === 'bounce') return 1;
  if (effect === 'ripple') return 2;
  if (effect === 'settle') return 3;
  return 0;
}

/**
 * Horizontal ground-hugging weather decals for rain impact ripples (`'ripple'`)
 * and settling/melting snow patches (`'settle'`), rendered in a single InstancedMesh draw call.
 */
export class WeatherGroundDecals extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  readonly focus = new THREE.Vector3();
  private requested = 0;
  private effect: WeatherGroundEffect = 'none';
  private textureKey = '';
  private loadSeq = 0;
  private ownedTexture: THREE.Texture | null = null;
  private disposed = false;

  constructor(initialSeed = 31991) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    let seed = initialSeed;
    const nextRand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const seeds = new Float32Array(CAPACITY * 4);
    for (let i = 0; i < CAPACITY; i++) {
      seeds[i * 4 + 0] = nextRand();
      seeds[i * 4 + 1] = nextRand();
      seeds[i * 4 + 2] = nextRand();
      seeds[i * 4 + 3] = nextRand();
    }
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uFocus: { value: null },
        uShelter: { value: new THREE.Vector4(0, 0, -1, -1) },
        uTime: { value: 0 },
        uSpan: { value: 1 },
        uSizeScale: { value: 1 },
        uEffect: { value: 0 },
        uHasGround: { value: 0 },
        uGroundHeights: { value: DUMMY_HEIGHT_TEX },
        uGroundRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uGroundBase: { value: new THREE.Vector2(0, 0.5) },
        uMap: { value: null },
        uHasMap: { value: 0 },
        uMapTiles: { value: 1 },
        uMapRatio: { value: 1 },
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    super(geometry, material, CAPACITY);
    this.name = 'WeatherGroundDecals';
    this.material.uniforms.uFocus.value = this.focus;
    this.frustumCulled = false;
    this.renderOrder = 3;
    this.count = 0;
    this.visible = false;
    this.raycast = () => {};
  }

  setShelter(bounds?: THREE.Box3): void {
    const rect = this.material.uniforms.uShelter.value as THREE.Vector4;
    if (!bounds) rect.set(0, 0, -1, -1);
    else {
      const { min, max } = bounds;
      rect.set((min.x + max.x) / 2, (min.z + max.z) / 2, (max.x - min.x) / 2, (max.z - min.z) / 2);
    }
  }

  setGroundHeightField(field: TerrainHeightField | null): void {
    const u = this.material.uniforms;
    if (!field) {
      u.uHasGround.value = 0;
      u.uGroundHeights.value = DUMMY_HEIGHT_TEX;
      return;
    }
    u.uHasGround.value = 1;
    u.uGroundHeights.value = field.texture;
    (u.uGroundRect.value as THREE.Vector4).copy(field.rect);
    (u.uGroundBase.value as THREE.Vector2).copy(field.base);
  }

  private clearOwnedTexture(): void {
    const u = this.material.uniforms;
    u.uHasMap.value = 0;
    u.uMap.value = null;
    u.uMapTiles.value = 1;
    if (this.ownedTexture) {
      this.ownedTexture.dispose();
      this.ownedTexture = null;
    }
  }

  setTexture(spec?: string | string[] | null, scale = 1, ratio = 1): void {
    const u = this.material.uniforms;
    u.uSizeScale.value = Number.isFinite(scale) && scale > 0 ? Math.max(0.2, Math.min(5, scale)) : 1;
    u.uMapRatio.value = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 1;
    const rawList = (Array.isArray(spec) ? spec : spec ? [spec] : [])
      .map((s) => String(s ?? '').trim())
      .filter(Boolean);
    const key = rawList.join('\0');
    if (key === this.textureKey) return;
    this.textureKey = key;
    const seq = ++this.loadSeq;
    if (rawList.length === 0) {
      this.clearOwnedTexture();
      return;
    }
    void (async () => {
      const urls = await Promise.all(rawList.map(resolveDecalUrl));
      if (this.disposed || seq !== this.loadSeq) return;
      const imgs = (await Promise.all(urls.map(loadImageElement))).filter(
        (im): im is HTMLImageElement => Boolean(im && im.naturalWidth > 0 && im.naturalHeight > 0)
      );
      if (this.disposed || seq !== this.loadSeq) return;
      if (imgs.length === 0) {
        this.clearOwnedTexture();
        return;
      }
      this.clearOwnedTexture();
      if (imgs.length === 1) {
        const tex = new THREE.Texture(imgs[0]);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        this.ownedTexture = tex;
        u.uMap.value = tex;
        u.uMapTiles.value = 1;
        u.uHasMap.value = 1;
        return;
      }
      const tileSize = Math.max(
        32,
        Math.min(128, Math.max(...imgs.map((im) => Math.max(im.naturalWidth, im.naturalHeight))))
      );
      const canvas = document.createElement('canvas');
      canvas.width = tileSize * imgs.length;
      canvas.height = tileSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      imgs.forEach((im, idx) => {
        ctx.drawImage(im, idx * tileSize, 0, tileSize, tileSize);
      });
      const atlas = new THREE.CanvasTexture(canvas);
      atlas.colorSpace = THREE.SRGBColorSpace;
      atlas.wrapS = THREE.ClampToEdgeWrapping;
      atlas.wrapT = THREE.ClampToEdgeWrapping;
      atlas.minFilter = THREE.LinearMipmapLinearFilter;
      atlas.magFilter = THREE.LinearFilter;
      atlas.needsUpdate = true;
      this.ownedTexture = atlas;
      u.uMap.value = atlas;
      u.uMapTiles.value = imgs.length;
      u.uHasMap.value = 1;
    })();
  }

  configure(effect: WeatherGroundEffect | undefined, density: number, qualityScale: number, isWorld: boolean): void {
    const next = effect ?? 'none';
    this.effect = next;
    const u = this.material.uniforms;
    u.uEffect.value = effectCode(next);
    u.uSpan.value = isWorld ? 2.1 : 1;
    if (next === 'ripple') {
      this.requested = Math.min(CAPACITY, Math.round(135 * Math.max(0, density)));
    } else if (next === 'settle') {
      this.requested = Math.min(CAPACITY, Math.round(210 * Math.max(0, density)));
    } else {
      this.requested = 0;
    }
    this.setQuality(qualityScale);
  }

  setQuality(scale: number): void {
    const count =
      this.effect === 'ripple' || this.effect === 'settle'
        ? Math.min(CAPACITY, Math.round(this.requested * scale))
        : 0;
    this.count = count;
    this.visible = count > 0;
  }

  update(t: number): void {
    this.material.uniforms.uTime.value = t;
  }

  override dispose(): this {
    this.disposed = true;
    this.loadSeq++;
    this.clearOwnedTexture();
    this.geometry.dispose();
    this.material.dispose();
    return super.dispose();
  }
}
