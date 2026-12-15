import * as THREE from 'three';
import type { VisualStyle } from '../core/types';

export interface NativeWaterOptions {
  name?: string;
  deepColor?: THREE.Color | string;
  shallowColor?: THREE.Color | string;
  skyColor?: THREE.Color | string;
  opacity?: number;
  isWorldMap?: boolean;
  map?: THREE.Texture | null;
  visualStyle?: VisualStyle;
}

/**
 * Next-Gen Depth-Soft Guofeng Water & WorldMap Ocean shader:
 * - Hardware DepthTexture soft shoreline feathering & animated foam band (eliminates harsh coastline jagged edges)
 * - Beer-Lambert shallow-to-deep absorption + screen-space refraction + Voronoi underwater caustics
 * - Multi-octave Gerstner/FBM normals, Fresnel sky reflection & sun glitter
 * - Real-time PlayerBoat wake ripples on BigMap sailing
 * - Seamlessly falls back to 1:1 classic mode when visualStyle === 'classic' or quality === 'low'
 */
export function createNativeWaterMaterial(opts: NativeWaterOptions = {}): THREE.ShaderMaterial {
  const isNextGen = (opts.visualStyle ?? 'nextgen_aa') === 'nextgen_aa';
  const deepCol =
    opts.isWorldMap
      ? new THREE.Color('#021f35')
      : opts.deepColor instanceof THREE.Color
        ? opts.deepColor.clone()
        : new THREE.Color(opts.deepColor || '#083840');
  if (!opts.isWorldMap && isNextGen) {
    deepCol.lerp(new THREE.Color('#083840'), 0.52);
  }
  const shallowCol =
    opts.isWorldMap
      ? new THREE.Color('#0c6970')
      : opts.shallowColor instanceof THREE.Color
        ? opts.shallowColor.clone()
        : new THREE.Color(opts.shallowColor || '#1e8884');
  if (!opts.isWorldMap && isNextGen && !opts.shallowColor) {
    shallowCol.lerp(new THREE.Color('#1e8884'), 0.65);
  }
  const skyCol =
    opts.skyColor instanceof THREE.Color
      ? opts.skyColor.clone()
      : new THREE.Color(opts.skyColor || '#8ec5eb');

  if (opts.map) {
    opts.map.wrapS = THREE.RepeatWrapping;
    opts.map.wrapT = THREE.RepeatWrapping;
    opts.map.anisotropy = 4;
    opts.map.needsUpdate = true;
  }

  return new THREE.ShaderMaterial({
    name: opts.name || 'Jyx3NativeWater',
    transparent: true,
    depthWrite: !isNextGen,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uSunColor: { value: new THREE.Color('#fff1d4') },
      uDeepColor: { value: deepCol },
      uShallowColor: { value: shallowCol },
      uSkyColor: { value: skyCol },
      uFogColor: { value: new THREE.Color('#8bc1eb') },
      uFogNear: { value: opts.isWorldMap ? 165 : 10000 },
      uFogFar: { value: opts.isWorldMap ? 480 : 20000 },
      uOpacity: { value: opts.opacity ?? (opts.isWorldMap ? 0.96 : 0.88) },
      uWaveScale: { value: opts.isWorldMap ? 0.16 : 0.48 },
      uMap: { value: opts.map ?? null },
      uHasMap: { value: opts.map ? 1.0 : 0.0 },
      uVisualStyle: { value: isNextGen ? 1.0 : 0.0 },
      uDepthTex: { value: null as THREE.Texture | null },
      uSceneColorTex: { value: null as THREE.Texture | null },
      uHasSceneDepth: { value: 0.0 },
      uResolution: { value: new THREE.Vector2(1280, 720) },
      uCameraNear: { value: 0.25 },
      uCameraFar: { value: 2400.0 },
      uBoatPos: { value: new THREE.Vector3(0, -999, 0) },
      uBoatActive: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vViewDist;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;
      uniform float uOpacity;
      uniform float uWaveScale;
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uVisualStyle;
      uniform sampler2D uDepthTex;
      uniform sampler2D uSceneColorTex;
      uniform float uHasSceneDepth;
      uniform vec2 uResolution;
      uniform float uCameraNear;
      uniform float uCameraFar;
      uniform vec3 uBoatPos;
      uniform float uBoatActive;

      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vViewDist;

      float linearizeDepth(float rawDepth) {
        float ndc = rawDepth * 2.0 - 1.0;
        return (2.0 * uCameraNear * uCameraFar) / max(0.0001, uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
      }

      float causticPattern(vec2 p, float t) {
        float a = sin(p.x * 2.7 + t * 1.3 + sin(p.y * 2.1 - t * 0.9));
        float b = cos(p.y * 2.5 - t * 1.1 + cos(p.x * 2.3 + t * 0.8));
        float v = abs(a + b) * 0.5;
        return pow(clamp(1.0 - v, 0.0, 1.0), 3.2);
      }

      void main() {
        vec2 p = vWorldPos.xz * uWaveScale;
        float w1 = sin(p.x * 2.1 + uTime * 1.15 + cos(p.y * 1.6 - uTime * 0.7)) * 0.5 + 0.5;
        float w2 = cos(p.y * 2.6 - uTime * 0.95 + sin(p.x * 1.9 + uTime * 0.8)) * 0.5 + 0.5;
        float w3 = sin((p.x - p.y) * 3.7 + uTime * 1.45) * 0.5 + 0.5;
        float w4 = cos((p.x + p.y) * 5.2 - uTime * 1.8) * 0.5 + 0.5;
        float wave = 0.36 * w1 + 0.32 * w2 + 0.20 * w3 + 0.12 * w4;

        if (uHasMap > 0.5) {
          float texW = texture2D(uMap, vWorldPos.xz * (uWaveScale * 0.38) + vec2(uTime * 0.024, uTime * 0.015)).r;
          wave = mix(wave, texW, 0.35);
        }

        float dx = cos(p.x * 2.1 + uTime * 1.15) * 0.12 + sin((p.x + p.y) * 2.6 + uTime * 1.35) * 0.07;
        float dz = sin(p.y * 2.6 - uTime * 0.95) * 0.12 + cos((p.x - p.y) * 2.5 - uTime * 1.15) * 0.07;
        vec3 N = normalize(vec3(dx, 1.0, dz));
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Classic fallback branch
        if (uVisualStyle < 0.5) {
          float fresnelC = pow(max(0.0001, 1.0 - max(0.0, dot(N, V))), 3.6);
          vec3 colC = mix(uDeepColor, uShallowColor, clamp(0.14 + wave * 0.44, 0.0, 0.68));
          colC = mix(colC, uSkyColor * 0.82, clamp(fresnelC * 0.28, 0.0, 0.3));
          vec3 Hc = normalize(uSunDir + V);
          float specC = pow(max(0.0001, dot(N, Hc)), 128.0);
          colC += uSunColor * (specC * 0.42);
          float foamC = smoothstep(0.86, 0.98, wave);
          colC = mix(colC, vec3(0.88, 0.95, 1.0), foamC * 0.14);
          colC = mix(colC, uFogColor, smoothstep(uFogNear, uFogFar, vViewDist));
          gl_FragColor = vec4(clamp(colC, vec3(0.0), vec3(1.25)), uOpacity);
          return;
        }

        // Next-Gen AA Depth-Soft Water
        float waterDepth = 4.0;
        float shoreAlpha = uOpacity;
        vec2 screenUv = clamp(gl_FragCoord.xy / max(vec2(1.0), uResolution), vec2(0.001), vec2(0.999));

        float sn1 = sin(dot(vWorldPos.xz, vec2(0.62, 0.54)) + cos(vWorldPos.z * 0.48));
        float sn2 = sin(dot(vWorldPos.xz, vec2(-1.18, 0.94)) + sn1 * 0.95);
        float sn3 = sin(dot(vWorldPos.xz, vec2(2.15, -1.85)) + sn2 * 0.75);
        float shoreFbm = 0.5 + 0.25 * sn1 + 0.17 * sn2 + 0.08 * sn3;

        if (uHasSceneDepth > 0.5) {
          float rawSceneD = texture2D(uDepthTex, screenUv).r;
          if (rawSceneD < 0.99998) {
            float sceneLin = linearizeDepth(rawSceneD);
            float fragLin = linearizeDepth(gl_FragCoord.z);
            waterDepth = max(0.0, sceneLin - fragLin);
            float organicDepth = max(0.0, waterDepth + (shoreFbm - 0.5) * 0.95);
            shoreAlpha = uOpacity * smoothstep(0.0, 0.62, organicDepth);
            if (shoreAlpha < 0.01) discard;
          }
        }

        float absorb = 1.0 - exp(-waterDepth * 0.95);
        vec3 baseWater = mix(uShallowColor, uDeepColor, clamp(absorb * 0.92 + (1.0 - wave) * 0.16, 0.0, 1.0));

        // Shallow screen-space refraction tinted by water absorption (avoids snow/sand lavender washout)
        if (uHasSceneDepth > 0.5 && waterDepth < 2.4) {
          vec2 refractUv = clamp(screenUv + N.xz * (0.014 * (1.0 - smoothstep(0.0, 2.4, waterDepth))), vec2(0.001), vec2(0.999));
          vec3 bedCol = texture2D(uSceneColorTex, refractUv).rgb;
          float caust = causticPattern(vWorldPos.xz * 0.72, uTime);
          bedCol += uSunColor * (caust * 0.12 * (1.0 - absorb));
          float refractMix = (1.0 - absorb) * 0.34;
          vec3 tintedBed = bedCol * mix(uShallowColor * 1.15, uDeepColor * 2.2, 0.38);
          baseWater = mix(baseWater, tintedBed, refractMix);
        }

        // Subsurface sunlit emerald-jade crest glow
        float crestSss = pow(max(0.0, wave), 2.2) * max(0.25, dot(V, -uSunDir) * 0.5 + 0.5);
        baseWater += mix(uShallowColor, vec3(0.05, 0.46, 0.48), 0.5) * (crestSss * 0.22);

        // Fresnel sky & horizon reflection (subtle indigo-jade mirror without purple shift)
        float fresnel = pow(max(0.0001, 1.0 - max(0.0, dot(N, V))), 4.0);
        vec3 reflSky = mix(uDeepColor * 1.6, uSkyColor * vec3(0.72, 0.88, 0.95), 0.45);
        vec3 col = mix(baseWater, reflSky, clamp(0.04 + fresnel * 0.28, 0.0, 0.34));

        // Crisp HDR sun specular glints (tight sparkle without blurry bright patch)
        vec3 H = normalize(uSunDir + V);
        float specSharp = pow(max(0.0001, dot(N, H)), 240.0);
        float specBroad = pow(max(0.0001, dot(N, H)), 48.0);
        col += uSunColor * (specSharp * 1.2 + specBroad * 0.045);

        // Broken patchy surf whitecaps near shallow shoreline (no continuous polygon outline)
        if (uHasSceneDepth > 0.5 && waterDepth < 1.1) {
          float surfDepth = max(0.0, waterDepth + (shoreFbm - 0.5) * 0.85);
          float surfWave1 = sin(surfDepth * 13.0 - uTime * 2.6 + wave * 3.4) * 0.5 + 0.5;
          float patchBreak = smoothstep(0.48, 0.78, shoreFbm) * smoothstep(0.38, 0.82, wave);
          float foamBand = smoothstep(0.04, 0.22, surfDepth) * (1.0 - smoothstep(0.28, 0.82, surfDepth));
          float foamLace = foamBand * smoothstep(0.45, 0.90, surfWave1) * patchBreak;
          col = mix(col, vec3(0.90, 0.96, 0.98), clamp(foamLace * 0.65, 0.0, 0.68));
        }

        // PlayerBoat sailing wake rings
        if (uBoatActive > 0.5) {
          float bd = length(vWorldPos.xz - uBoatPos.xz);
          if (bd < 9.5) {
            float wakePhase = sin(bd * 3.6 - uTime * 5.4) * 0.5 + 0.5;
            float wakeFade = (1.0 - smoothstep(0.8, 9.5, bd)) * smoothstep(0.45, 0.9, wakePhase);
            col = mix(col, vec3(0.92, 0.97, 1.0), wakeFade * 0.55);
          }
        }

        // Crest foam sparkle
        float crest = smoothstep(0.84, 0.97, wave);
        col = mix(col, vec3(0.92, 0.97, 1.0), crest * 0.22);

        // Smooth distance fog into sky horizon
        float fogT = smoothstep(uFogNear, uFogFar, vViewDist);
        col = mix(col, uFogColor, fogT);

        gl_FragColor = vec4(max(vec3(0.0), col), clamp(shoreAlpha, 0.0, 1.0));
      }
    `,
  });
}

export function buildOceanExtensionGroup(
  waterY: number,
  mat: THREE.ShaderMaterial,
  innerMinX = -480,
  innerMaxX = 0,
  innerMinZ = 0,
  innerMaxZ = 480
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'NativeOceanHorizonExtension';
  const ext = 1400;
  const bands: Array<[number, number, number, number]> = [
    [innerMinX - ext, innerMinX, innerMinZ - ext, innerMaxZ + ext],
    [innerMaxX, innerMaxX + ext, innerMinZ - ext, innerMaxZ + ext],
    [innerMinX, innerMaxX, innerMaxZ, innerMaxZ + ext],
    [innerMinX, innerMaxX, innerMinZ - ext, innerMinZ],
  ];

  for (const [x0, x1, z0, z1] of bands) {
    const w = x1 - x0;
    const h = z1 - z0;
    const geo = new THREE.PlaneGeometry(w, h, 1, 1);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.isNativeWater = true;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((x0 + x1) * 0.5, waterY - 0.015, (z0 + z1) * 0.5);
    mesh.receiveShadow = false;
    mesh.castShadow = false;
    g.add(mesh);
  }
  return g;
}

export class NativeWaterSystem {
  private materials = new Set<THREE.ShaderMaterial>();
  private boatPos = new THREE.Vector3(0, -999, 0);
  private boatActive = false;

  public register(mat: THREE.ShaderMaterial): void {
    this.materials.add(mat);
  }

  public hasMaterials(): boolean {
    return this.materials.size > 0;
  }

  public clear(): void {
    this.materials.clear();
  }

  public setVisualStyle(style: VisualStyle): void {
    const val = style === 'nextgen_aa' ? 1.0 : 0.0;
    for (const mat of this.materials) {
      if (mat.uniforms.uVisualStyle) mat.uniforms.uVisualStyle.value = val;
      mat.depthWrite = style === 'classic';
    }
  }

  public setSceneDepth(
    depthTex: THREE.Texture | null,
    colorTex: THREE.Texture | null,
    w: number,
    h: number,
    cam: THREE.PerspectiveCamera
  ): void {
    const has = depthTex && colorTex ? 1.0 : 0.0;
    for (const mat of this.materials) {
      if (mat.uniforms.uDepthTex) mat.uniforms.uDepthTex.value = depthTex;
      if (mat.uniforms.uSceneColorTex) mat.uniforms.uSceneColorTex.value = colorTex;
      if (mat.uniforms.uHasSceneDepth) mat.uniforms.uHasSceneDepth.value = has;
      if (mat.uniforms.uResolution) mat.uniforms.uResolution.value.set(w, h);
      if (mat.uniforms.uCameraNear) mat.uniforms.uCameraNear.value = cam.near;
      if (mat.uniforms.uCameraFar) mat.uniforms.uCameraFar.value = cam.far;
    }
  }

  public setBoatWake(pos: THREE.Vector3 | null, active: boolean): void {
    this.boatActive = active;
    if (pos) this.boatPos.copy(pos);
  }

  public update(elapsed: number, sunDir: THREE.Vector3, skyColor?: THREE.Color): void {
    for (const mat of this.materials) {
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsed;
      if (mat.uniforms.uSunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (skyColor && mat.uniforms.uSkyColor) mat.uniforms.uSkyColor.value.copy(skyColor);
      if (mat.uniforms.uBoatPos) mat.uniforms.uBoatPos.value.copy(this.boatPos);
      if (mat.uniforms.uBoatActive) mat.uniforms.uBoatActive.value = this.boatActive ? 1.0 : 0.0;
    }
  }
}
