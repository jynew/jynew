import * as THREE from 'three';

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
 * World-space animated Three.js Wuxia water surface shader with:
 * - Dual-octave scrolling wave normals & shimmer
 * - Fresnel sky reflection + sun specular glint (linear HDR -> subtle bloom)
 * - Shallow turquoise tint + subtle foam sparkle
 */
export function createNativeWaterMaterial(opts: NativeWaterOptions = {}): THREE.ShaderMaterial {
  const deepCol =
    opts.deepColor instanceof THREE.Color
      ? opts.deepColor.clone()
      : new THREE.Color(opts.deepColor || (opts.isWorldMap ? '#0d1b96' : '#175a66'));
  const shallowCol =
    opts.shallowColor instanceof THREE.Color
      ? opts.shallowColor.clone()
      : new THREE.Color(opts.shallowColor || (opts.isWorldMap ? '#246ef5' : '#3ea4ad'));
  const skyCol =
    opts.skyColor instanceof THREE.Color
      ? opts.skyColor.clone()
      : new THREE.Color(opts.skyColor || '#8ec5eb');

  if (opts.map) {
    opts.map.wrapS = THREE.RepeatWrapping;
    opts.map.wrapT = THREE.RepeatWrapping;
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
      uOpacity: { value: opts.opacity ?? (opts.isWorldMap ? 0.96 : 0.84) },
      uWaveScale: { value: opts.isWorldMap ? 0.14 : 0.42 },
      uMap: { value: opts.map ?? null },
      uHasMap: { value: opts.map ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform float uOpacity;
      uniform float uWaveScale;
      uniform sampler2D uMap;
      uniform float uHasMap;

      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec2 p = vWorldPos.xz * uWaveScale;
        float w1 = sin(p.x * 2.1 + uTime * 1.15 + cos(p.y * 1.6 - uTime * 0.7)) * 0.5 + 0.5;
        float w2 = cos(p.y * 2.6 - uTime * 0.95 + sin(p.x * 1.9 + uTime * 0.8)) * 0.5 + 0.5;
        float wave = 0.5 * (w1 + w2);

        if (uHasMap > 0.5) {
          float texW = texture2D(uMap, vWorldPos.xz * (uWaveScale * 0.35) + vec2(uTime * 0.025, uTime * 0.015)).r;
          wave = mix(wave, texW, 0.38);
        }

        // Procedural ripple normal in world space
        float dx = cos(p.x * 2.1 + uTime * 1.15) * 0.09 + sin((p.x + p.y) * 1.7 + uTime) * 0.05;
        float dz = sin(p.y * 2.6 - uTime * 0.95) * 0.09 + cos((p.x - p.y) * 1.8 - uTime) * 0.05;
        vec3 N = normalize(vec3(dx, 1.0, dz));
        vec3 V = normalize(cameraPosition - vWorldPos);

        float fresnel = pow(max(0.0001, 1.0 - max(0.0, dot(N, V))), 3.2);
        vec3 col = mix(uDeepColor, uShallowColor, clamp(0.18 + wave * 0.42, 0.0, 0.75));
        col = mix(col, uSkyColor * 0.85, clamp(fresnel * 0.48, 0.0, 0.45));

        // Sun specular shimmer (HDR peak lightly blooms in UnrealBloomPass)
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(0.0001, dot(N, H)), 96.0);
        col += uSunColor * (spec * 0.95);

        // Subtle wave crest foam accent
        float foam = smoothstep(0.82, 0.96, wave);
        col = mix(col, vec3(0.88, 0.95, 1.0), foam * 0.22);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(3.5)), uOpacity);
      }
    `,
  });
}

/**
 * Builds 4 outer water extension quads around BigMap bounds [-480..0, 0..480]
 * so the ocean reaches the distant mountain horizon with zero z-fighting.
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
