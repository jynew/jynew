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
 * 1:1 StylizedWater/Desktop + BigMap Ocean shader:
 * - Authentic deep cobalt BigMap sea (#092094 -> #1a54d6) or jade mountain streams
 * - Dual-octave scrolling normal perturbation (HasWaterNormal = 1)
 * - Fresnel sky reflection, sun specular glint, shoreline/wave crest foam, & smooth horizon fog blend
 */
export function createNativeWaterMaterial(opts: NativeWaterOptions = {}): THREE.ShaderMaterial {
  const deepCol =
    opts.deepColor instanceof THREE.Color
      ? opts.deepColor.clone()
      : new THREE.Color(opts.deepColor || (opts.isWorldMap ? '#092094' : '#145562'));
  if (opts.isWorldMap) {
    // Anchor BigMap ocean to the exact vibrant cobalt blue seen in 1000_daditu_unity.png
    deepCol.lerp(new THREE.Color('#0a249c'), 0.45);
  }
  const shallowCol =
    opts.shallowColor instanceof THREE.Color
      ? opts.shallowColor.clone()
      : new THREE.Color(opts.shallowColor || (opts.isWorldMap ? '#1e58d8' : '#3ea4ad'));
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
      uFogNear: { value: opts.isWorldMap ? 165 : 10000 },
      uFogFar: { value: opts.isWorldMap ? 480 : 20000 },
      uOpacity: { value: opts.opacity ?? (opts.isWorldMap ? 0.97 : 0.86) },
      uWaveScale: { value: opts.isWorldMap ? 0.16 : 0.46 },
      uMap: { value: opts.map ?? null },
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
      uniform sampler2D uMap;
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
        vec3 col = mix(uDeepColor, uShallowColor, clamp(0.14 + wave * 0.44, 0.0, 0.68));
        col = mix(col, uSkyColor * 0.82, clamp(fresnel * 0.28, 0.0, 0.3));

        // Subtle high-threshold sun sparkle
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(0.0001, dot(N, H)), 128.0);
        col += uSunColor * (spec * 0.42);

        // Delicate wave-crest sparkle
        float foam = smoothstep(0.86, 0.98, wave);
        col = mix(col, vec3(0.88, 0.95, 1.0), foam * 0.14);

        // Smooth distance fog into sky horizon
        float fogT = smoothstep(uFogNear, uFogFar, vViewDist);
        col = mix(col, uFogColor, fogT);

        gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(1.25)), uOpacity);
      }
    `,
  });
}

/**
 * Builds 4 outer water extension quads around BigMap bounds [-480..0, 0..480]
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
