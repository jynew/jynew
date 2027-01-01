import * as THREE from 'three';
import {
  isLocalModAssetPath,
  resolveModAssetUrlAsync,
  resolveModAssetUrlSync,
} from '../../assets/assetResolver';
import type { SceneAtmosphere } from '../../core/schema/modSchema';
import type { WeatherGroundEffect } from '../core/types';
import { withBasePath } from '../../platform/basePath';
import { trackPendingAsset } from '../core/AssetCache';
import type { TerrainHeightField } from './TerrainGrid';

const DUMMY_HEIGHT_DATA = new Uint16Array([0]);
const DUMMY_HEIGHT_TEX = (() => {
  const t = new THREE.DataTexture(DUMMY_HEIGHT_DATA, 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = THREE.NearestFilter;
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

function groundEffectCode(effect: WeatherGroundEffect | undefined): number {
  if (effect === 'bounce') return 1;
  if (effect === 'ripple') return 2;
  if (effect === 'settle') return 3;
  return 0;
}

type Mode = NonNullable<SceneAtmosphere['particleMode']>;
const styles: Record<Mode, [number, number, string, number]> = {
  // shader, concentration per volume, base pigment, diameter in metres
  none:    [0,   0, '#ffffff', 0],
  motes:   [0, 225, '#fff1ac', .071],
  blossom: [1, 145, '#ffb3aa', .105],
  snow:    [2, 415, '#f1fbff', .086],
  firefly: [3, 115, '#e8ff85', .19],
  embers:  [4, 170, '#ff9143', .092],
  dust:    [5, 210, '#f6d8b4', .048],
  rain:    [6, 415, '#e4eef8', .34],
  hail:    [7, 260, '#f4f9ff', .1],
};

// Seeds stay in world space as the camera moves. Wrap just beyond the visible
// volume and fade both ends of each trajectory, including vertical travel.
const vertexShader = /* glsl */ `
  uniform vec3 uFocus;
  uniform vec4 uShelter;
  uniform float uTime, uWindTime, uScale, uSpan, uSize, uSizeScale, uHasMap, uMapRatio, uHasGround;
  uniform int uMode, uGroundEffect;
  uniform sampler2D uGroundHeights;
  uniform vec4 uGroundRect;
  uniform vec2 uGroundBase;
  varying float vPhase, vFade, vSeed;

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
    float seed = position.x * 81.41 + position.z * 39.65;
    float speed = .55 + .8 * fract(seed);
    float t = uTime * speed;
    float w = uWindTime * speed;
    float phase = seed + t;
    bool precip = uMode == 6 || uMode == 7;
    bool falling = uMode == 1 || uMode == 2 || precip;
    float yBias = falling ? .15 : .22;
    vec3 span = vec3(26., falling ? 13. : 6., 26.) * uSpan;
    vec3 world;
    vec3 local;
    float extraFade = 1.;

    if (uGroundEffect == 1) {
      // Closed-form multi-bounce ground physics (e.g. hail pellets bouncing 2-3 times).
      float period = (2.15 + 1.05 * fract(seed * 3.71)) / max(.5, speed);
      float tNorm = uTime / period + fract(seed * 5.31);
      float cycle = floor(tNorm);
      float u = fract(tNorm);
      vec2 baseRnd = vec2(
        hash12(vec2(position.x * 73.1 + cycle * 19.3, position.z * 47.9 + 7.1)),
        hash12(vec2(position.z * 61.7 + cycle * 29.7, position.x * 37.3 + 13.7))
      );
      vec2 localXZ = fract((baseRnd - (uFocus.xz / span.xz)) + .5);
      local = vec3(localXZ.x, .5, localXZ.y);
      vec2 hitXZ = uFocus.xz + (localXZ - .5) * span.xz;
      vec2 g0Sample = sampleGround(hitXZ);
      float g0 = g0Sample.x;
      float ang = hash12(vec2(seed, cycle * 13.1)) * 6.2831853;
      vec2 bDir = vec2(cos(ang), sin(ang));
      float h1 = (.85 + .55 * fract(seed * 11.17)) * uSpan;
      float driftXZ = (.55 + .65 * fract(seed * 17.3)) * uSpan;
      vec2 currXZ = hitXZ;
      float currY = g0;
      if (u < .48) {
        float s = u / .48;
        float windAmt = (1. - s) * .28 * uSpan;
        currXZ = hitXZ - vec2(1., .29) * windAmt * (uMode == 7 ? 1. : .5);
        currY = g0 + span.y * (1. - s);
        extraFade = smoothstep(0., .10, s);
      } else if (u < .70) {
        float s = (u - .48) / .22;
        currXZ = hitXZ + bDir * driftXZ * (.52 * s);
        currY = sampleGroundY(currXZ) + 4. * h1 * s * (1. - s);
      } else if (u < .85) {
        float s = (u - .70) / .15;
        currXZ = hitXZ + bDir * driftXZ * (.52 + .32 * s);
        currY = sampleGroundY(currXZ) + 4. * (h1 * .30) * s * (1. - s);
      } else if (u < .94) {
        float s = (u - .85) / .09;
        currXZ = hitXZ + bDir * driftXZ * (.84 + .16 * s);
        currY = sampleGroundY(currXZ) + 4. * (h1 * .09) * s * (1. - s);
      } else {
        float s = (u - .94) / .06;
        currXZ = hitXZ + bDir * driftXZ;
        currY = sampleGroundY(currXZ) + .04;
        extraFade = 1. - s;
      }
      if (uHasGround > 0.5) {
        float currShelter = max(g0Sample.y, sampleGround(currXZ).y);
        extraFade *= 1.0 - smoothstep(0.15, 0.75, currShelter);
      }
      world = vec3(currXZ.x, currY, currXZ.y);
    } else {
      float drift = precip ? .22 : falling ? .56 : uMode == 3 ? .075 : .14;
      float rise = uMode == 6 ? -7.5 : uMode == 7 ? -5.2 : uMode == 1 ? -.53 : uMode == 2 ? -1.05 : uMode == 4 ? .57 : .043;
      vec3 p = position * span;
      p.xz += vec2(w, .29 * w) * drift + vec2(sin(seed + w), cos(seed + w * .72)) * drift;
      if (uMode == 3) p.xz += vec2(cos(.78 * phase), sin(.63 * phase)) * .8;
      p.y += rise * t + (precip ? 0. : falling ? .047 : .23) * sin(phase * .87);
      local = fract((p - uFocus) / span + vec3(.5, yBias, .5));
      world = uFocus + (local - vec3(.5, yBias, .5)) * span;
      if (falling && uHasGround > 0.5) {
        vec2 gSample = sampleGround(world.xz);
        float gY = gSample.x;
        float pad = uMode == 6 ? 0.12 : clamp(uSize * uSizeScale * 0.55, 0.06, 0.25);
        float fadeBand = uMode == 6 ? 0.45 : 0.38;
        extraFade = smoothstep(gY + pad * 0.35, gY + pad * 0.35 + fadeBand, world.y)
                  * (1.0 - smoothstep(0.15, 0.75, gSample.y));
      }
    }

    vec3 edge = smoothstep(vec3(0.), vec3(.13), min(local, 1. - local));
    vec4 view = viewMatrix * vec4(world, 1.);
    vFade = edge.x * edge.y * edge.z * smoothstep(1.8, 4.5, -view.z) * extraFade;
    vec2 outside = abs(world.xz - uShelter.xy) - uShelter.zw;
    vFade *= smoothstep(-.35, .75, max(outside.x, outside.y));
    vPhase = phase;
    vSeed = fract(seed * 7.13);
    gl_Position = projectionMatrix * view;
    bool useTex = uHasMap > .5 && vSeed < uMapRatio;
    float maxPx = useTex ? 40. : 24.;
    float effScale = useTex ? uSizeScale : min(uSizeScale, 1.15);
    gl_PointSize = vFade < 0.002 ? 0.0 : clamp(uSize * effScale * uSpan * uScale * (.62 + .52 * fract(seed * 1.31))
                        / max(.5, -view.z), 1.5, maxPx);
  }
`;

const fragmentShader = /* glsl */ `
  uniform int uMode;
  uniform vec3 uPigment;
  uniform sampler2D uMap;
  uniform float uHasMap, uMapTiles, uMapRatio;
  varying float vPhase, vFade, vSeed;
  void main() {
    if (uHasMap > .5 && vSeed < uMapRatio) {
      vec2 p = gl_PointCoord - vec2(.5);
      float a = vPhase * (uMode == 2 ? .65 : 1.1);
      float ca = cos(a), sa = sin(a);
      p = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca) + vec2(.5);
      if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) discard;
      float subSeed = clamp(vSeed / max(0.001, uMapRatio), 0.0, 0.9999);
      float tile = floor(subSeed * max(1., uMapTiles));
      vec2 uv = vec2((tile + p.x) / max(1., uMapTiles), p.y);
      vec4 tex = texture2D(uMap, uv);
      if (tex.a < .04) discard;
      gl_FragColor = vec4(tex.rgb * uPigment, tex.a * vFade);
      return;
    }
    vec2 uv = gl_PointCoord * 2. - 1.;
    float r2 = dot(uv, uv);
    float alpha = 1. - smoothstep(.0, .94, r2);
    vec3 col = uPigment;
    if (uMode == 1) {
      float a = vPhase * 1.7;
      vec2 cs = vec2(cos(a), sin(a));
      vec2 p = vec2(dot(uv, cs.yx * vec2(-1.,1.)), dot(uv, cs));
      p.x *= 1.25 + .9 * abs(sin(vPhase));
      p.x += .45 * p.y * p.y;
      alpha = 1. - smoothstep(.48, .9, dot(p,p));
      col = mix(col, vec3(1., .84, .72), .5 + .5 * p.y);
    } else if (uMode == 2) {
      alpha = (1. - smoothstep(.12, .85, r2)) * .84;
    } else if (uMode == 6) {
      // Rain: a thin, slightly slanted vertical streak inside the point sprite.
      float x = uv.x + .12 * uv.y;
      alpha = (1. - smoothstep(.06, .2, abs(x))) * (1. - smoothstep(.6, 1., abs(uv.y))) * .8;
    } else if (uMode == 7) {
      // Hail: small hard pellets with a bright core.
      alpha = 1. - smoothstep(.25, .6, r2);
      col = mix(col, vec3(1.), exp(-r2 * 9.));
    } else {
      bool hot = uMode == 3 || uMode == 4;
      float pulse = .52 + .45 * sin(vPhase * (hot ? 2.35 : 1.5));
      float core = exp(-r2 * (hot ? 23. : 8.));
      alpha = (core + alpha * (hot ? .24 : .35)) * (hot ? pulse : .46 + .45 * pulse);
      col *= (hot ? 2.5 : uMode == 5 ? .92 : 1.58);
    }
    gl_FragColor = vec4(col, alpha * vFade);
  }
`;

async function resolveParticleUrl(raw: string): Promise<string> {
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

export class AtmosphereParticles extends THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  readonly focus = new THREE.Vector3();
  private requested = 0;
  private textureKey = '';
  private loadSeq = 0;
  private ownedTexture: THREE.Texture | null = null;
  private disposed = false;

  constructor(initialSeed = 12489) {
    const geometry = new THREE.BufferGeometry();
    const capacity = 2 * Math.max(...Object.values(styles).map((s) => s[1]));
    let seed = initialSeed;
    const seeds = Float32Array.from({ length: 3 * capacity }, () =>
      (seed = (seed * 16807) % 2147483647) / 2147483647);
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    super(geometry, new THREE.ShaderMaterial({
      uniforms: {
        uFocus: { value: null }, uShelter: { value: new THREE.Vector4(0, 0, -1, -1) },
        uTime: { value: 0 }, uWindTime: { value: 0 },
        uScale: { value: 1 }, uSpan: { value: 1 }, uMode: { value: 0 },
        uSize: { value: 0 }, uSizeScale: { value: 1 }, uPigment: { value: new THREE.Color() },
        uMap: { value: null }, uHasMap: { value: 0 }, uMapTiles: { value: 1 }, uMapRatio: { value: 1 },
        uGroundEffect: { value: 0 },
        uHasGround: { value: 0 },
        uGroundHeights: { value: DUMMY_HEIGHT_TEX },
        uGroundRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uGroundBase: { value: new THREE.Vector2(0, 0.5) },
      },
      vertexShader, fragmentShader, transparent: true, depthWrite: false,
    }));
    this.name = 'AtmosphereParticles';
    this.material.uniforms.uFocus.value = this.focus;
    this.frustumCulled = false;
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

  setGroundEffect(effect?: WeatherGroundEffect): void {
    this.material.uniforms.uGroundEffect.value = groundEffectCode(effect);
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
      const urls = await Promise.all(rawList.map(resolveParticleUrl));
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

  configure(mode: Mode, density: number, qualityScale: number, isWorld: boolean): void {
    const [index, count, pigment, size] = styles[mode];
    const u = this.material.uniforms;
    u.uMode.value = index;
    u.uPigment.value.set(pigment);
    u.uSize.value = size;
    u.uSpan.value = isWorld ? 2.3 : 1;
    this.material.blending = mode === 'firefly' || mode === 'embers' || mode === 'motes'
      ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.requested = density * count;
    this.setQuality(qualityScale);
  }

  setQuality(scale: number): void {
    const count = Math.round(this.requested * scale);
    this.geometry.setDrawRange(0, count);
    this.visible = count > 0;
  }

  update(t: number, windTime: number, scale: number): void {
    const u = this.material.uniforms;
    u.uTime.value = t;
    u.uWindTime.value = windTime;
    u.uScale.value = scale;
  }

  dispose(): void {
    this.disposed = true;
    this.loadSeq++;
    this.clearOwnedTexture();
    this.geometry.dispose();
    this.material.dispose();
  }
}
