import * as THREE from 'three';
import { getBrushTile } from './PaintedSurfaces';

export interface NativeWaterOptions {
  name?: string;
  deepColor?: THREE.Color | string;
  shallowColor?: THREE.Color | string;
  skyColor?: THREE.Color | string;
  opacity?: number;
  isWorldMap?: boolean;
  map?: THREE.Texture | null;
}

/**
 * Ink-blue depths, jade shoals and fine wind streaks anchored in world space.
 */
export function createNativeWaterMaterial(opts: NativeWaterOptions = {}): THREE.ShaderMaterial {
  const deepCol =
    opts.deepColor instanceof THREE.Color
      ? opts.deepColor.clone()
      : new THREE.Color(opts.deepColor || (opts.isWorldMap ? '#125069' : '#154d56'));
  if (opts.isWorldMap) {
    deepCol.lerp(new THREE.Color('#104969'), 0.97);
  }
  const shallowCol =
    opts.shallowColor instanceof THREE.Color
      ? opts.shallowColor.clone()
      : new THREE.Color(opts.shallowColor || (opts.isWorldMap ? '#68cbba' : '#72bdae'));
  if (opts.isWorldMap) shallowCol.lerp(new THREE.Color('#69c8b3'), 0.95);
  else {
    deepCol.lerp(new THREE.Color('#104862'), 0.68);
    shallowCol.lerp(new THREE.Color('#5ec8b0'), 0.68);
  }
  const skyCol =
    opts.skyColor instanceof THREE.Color
      ? opts.skyColor.clone()
      : new THREE.Color(opts.skyColor || '#8ec5eb');

  if (opts.map) {
    opts.map.wrapS = THREE.RepeatWrapping;
    opts.map.wrapT = THREE.RepeatWrapping;
    opts.map.anisotropy = 8;
    opts.map.needsUpdate = true;
  }

  return new THREE.ShaderMaterial({
    name: opts.name || 'Jyx3NativeWater',
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uSunColor: { value: new THREE.Color('#fff1d4') },
      uDeepColor: { value: deepCol },
      uShallowColor: { value: shallowCol },
      uSkyColor: { value: skyCol },
      uFogColor: { value: new THREE.Color('#8bc1eb') },
      uFogNear: { value: opts.isWorldMap ? 165 : 44 },
      uFogFar: { value: opts.isWorldMap ? 480 : 165 },
      uOpacity: { value: opts.opacity ?? (opts.isWorldMap ? 0.97 : 0.86) },
      uWaveScale: { value: opts.isWorldMap ? 0.16 : 0.46 },
      uMap: { value: opts.map ?? null },
      uBrush: { value: getBrushTile() },
      uShore: { value: null },
      uHasShore: { value: 0 },
      uShoreRunout: { value: 0 },
      uShoreUv: { value: new THREE.Vector4() },
      uHasMap: { value: opts.map ? 1.0 : 0.0 },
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
      uniform sampler2D uMap, uShore, uBrush;
      uniform vec4 uShoreUv;
      uniform float uHasShore, uShoreRunout;
      uniform float uHasMap;

      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vViewDist;

      void main() {
        vec2 p = vWorldPos.xz * uWaveScale;
        float w1 = sin(p.x * 2.1 + uTime * 1.15 + cos(p.y * 1.6 - uTime * 0.7)) * 0.5 + 0.5;
        float w2 = cos(p.y * 2.6 - uTime * 0.95 + sin(p.x * 1.9 + uTime * 0.8)) * 0.5 + 0.5;
        float w3 = sin((p.x - p.y) * 3.7 + uTime * 1.45) * 0.5 + 0.5;
        float wave = 0.42 * w1 + 0.38 * w2 + 0.20 * w3;

        if (uHasMap > 0.5) {
          float texW = texture2D(uMap, vWorldPos.xz * (uWaveScale * 0.38) + vec2(uTime * 0.024, uTime * 0.015)).r;
          wave = mix(wave, texW, 0.35);
        }

        // Dual-octave scrolling ripple normals in world space
        float dx = cos(p.x * 2.1 + uTime * 1.15) * 0.11 + sin((p.x + p.y) * 2.4 + uTime * 1.3) * 0.06;
        float dz = sin(p.y * 2.6 - uTime * 0.95) * 0.11 + cos((p.x - p.y) * 2.3 - uTime * 1.1) * 0.06;
        vec3 N = normalize(vec3(dx, 1.0, dz));
        vec3 V = normalize(cameraPosition - vWorldPos);

        float fresnel = pow(max(0.0001, 1.0 - max(0.0, dot(N, V))), 3.6);
        vec2 uv = vWorldPos.xz * uShoreUv.xy + uShoreUv.zw;
        vec3 paint = texture2D(uBrush, p * vec2(0.33, 0.82) + vec2(0.01, -0.017) * uTime).rgb;
        float bank = 0.;
        if (uHasShore > 0.5) {
          vec2 edge = clamp(uv, 0., 1.);
          bank = texture2D(uShore, edge).r;
          if (uShoreRunout > 0.) {
            vec2 delta = abs((uv - edge) / uShoreUv.xy);
            float d = max(delta.x, delta.y);
            float waves = sin(vWorldPos.x * 0.34 + vWorldPos.z * 0.18) + sin(vWorldPos.z * 0.61 - vWorldPos.x * 0.25);
            bank *= 1. - smoothstep(-1.65, 1.1, d * (1. - 0.26 * waves) - uShoreRunout);
          } else if (any(notEqual(uv, edge))) bank = 0.;
        }
        float ripple = (wave - 0.5) * 0.09 + (paint.g - 0.5) * 0.055;
        float shallows = smoothstep(0.01, 0.63, bank + ripple);
        float band = smoothstep(0.37, 0.43, wave) + smoothstep(0.66, 0.71, wave);
        float blend = 0.10 + band * 0.045 + wave * 0.1 + paint.r * 0.09 + shallows * 0.61;
        vec3 col = mix(uDeepColor, uShallowColor, min(blend, 1.));
        col = mix(col, uSkyColor * 0.82, fresnel * 0.46);
        float surf = bank + ripple + 0.027 * cos(uTime * 1.6 + p.x * 2.0);
        float lip = 1. - smoothstep(0.012, 0.047, abs(surf - 0.44));
        float echo = 1. - smoothstep(0.004, 0.021, abs(surf - 0.26));
        col = mix(col, vec3(0.78, 0.98, 0.9), (lip * 0.68 + echo * 0.22) * smoothstep(0.4, 0.72, paint.r));

        // Subtle high-threshold sun sparkle
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(0.0001, dot(N, H)), 116.0);
        float glint = smoothstep(0.62, 0.80, paint.g) * smoothstep(0.55, 0.76, wave);
        float fleck = smoothstep(0.71, 0.82, paint.b) * smoothstep(0.44, 0.65, wave);
        col += uSunColor * (spec * (0.06 + paint.g * 0.15) + glint * 0.29 + fleck * 0.48);

        // Smooth distance fog into sky horizon
        float fogT = smoothstep(uFogNear, uFogFar, vViewDist);
        col = mix(col, uFogColor, fogT);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.25)), uOpacity);
      }
    `,
  });
}

/** The first water node can be an elevated mountain lake, even on a world map. */
export function findOceanSurface(root: THREE.Object3D, terrain: THREE.Mesh) {
  root.updateWorldMatrix(true, true);
  const land = new THREE.Box3().setFromObject(terrain);
  const span = land.getSize(new THREE.Vector3());
  let bestArea = span.x * span.z * 0.5;
  let result: { material: THREE.ShaderMaterial; bounds: THREE.Box3; level: number } | undefined;
  root.traverseVisible((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(obj.material) ? obj.material : [obj.material];
    const material = materials.find(m => m.userData.jyx2Converted === 'water');
    if (!(material instanceof THREE.ShaderMaterial)) return;
    const bounds = new THREE.Box3().setFromObject(obj);
    const size = bounds.getSize(new THREE.Vector3());
    const area = size.x * size.z;
    if (area <= bestArea || size.y > Math.min(size.x, size.z) * 0.1) return;
    bestArea = area;
    result = { material, bounds, level: (bounds.min.y + bounds.max.y) * 0.5 };
  });
  return result;
}

/**
 * Builds 4 outer water extension quads around the exported water bounds
 * so the ocean reaches the distant horizon with zero seams.
 */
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
    [innerMinX - ext, innerMinX, innerMinZ - ext, innerMaxZ + ext], // West
    [innerMaxX, innerMaxX + ext, innerMinZ - ext, innerMaxZ + ext], // East
    [innerMinX, innerMaxX, innerMaxZ, innerMaxZ + ext], // South
    [innerMinX, innerMaxX, innerMinZ - ext, innerMinZ], // North
  ];

  for (const [x0, x1, z0, z1] of bands) {
    const w = x1 - x0;
    const h = z1 - z0;
    const geo = new THREE.PlaneGeometry(w, h, 1, 1);
    const mesh = new THREE.Mesh(geo, mat);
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

  public register(mat: THREE.ShaderMaterial): void {
    this.materials.add(mat);
  }

  public clear(): void {
    this.materials.clear();
  }

  public update(elapsed: number, sunDir: THREE.Vector3, skyColor?: THREE.Color): void {
    for (const mat of this.materials) {
      if (mat.uniforms.uTime) mat.uniforms.uTime.value = elapsed;
      if (mat.uniforms.uSunDir) mat.uniforms.uSunDir.value.copy(sunDir).normalize();
      if (skyColor && mat.uniforms.uSkyColor) mat.uniforms.uSkyColor.value.copy(skyColor);
    }
  }
}
