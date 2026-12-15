import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneTheme } from '../../core/schema/modSchema';
import { loadSkyboxCubemap } from '../core/AssetCache';
import type { EngineCore } from '../core/EngineCore';
import type { PostProcessingPipeline } from '../core/PostProcessingPipeline';
import type { GraphicsQuality, Jyx2SceneMeta, SceneAtmosphereOverrides } from '../core/types';

export interface ThemeAtmospherePreset {
  sunElevation: number;
  sunAzimuth: number;
  sunColor: string;
  sunIntensity: number;
  skyColor: string;
  groundColor: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  mountainFarColor: string;
  mountainNearColor: string;
  skirtGroundColor: string;
  grassTint: string;
  gradeTint: string;
  gradeShadow: string;
  turbidity: number;
  rayleigh: number;
  particleColor: string;
  particleCount: number;
  particleMode: 'motes' | 'blossom' | 'snow' | 'firefly' | 'embers';
  isNight: boolean;
}

export const THEME_PRESETS: Record<SceneTheme, ThemeAtmospherePreset> = {
  village: {
    sunElevation: 41,
    sunAzimuth: 145,
    sunColor: '#FFEBC9',
    sunIntensity: 1.38,
    skyColor: '#8dc1ea',
    groundColor: '#2c311f',
    hemiIntensity: 1.25,
    fogColor: '#b7ced6',
    fogDensity: 0.0024,
    mountainFarColor: '#7ca0b8',
    mountainNearColor: '#48665e',
    skirtGroundColor: '#66762a',
    grassTint: '#6c8432',
    gradeTint: '#fffef8',
    gradeShadow: '#edf2fa',
    turbidity: 4.5,
    rayleigh: 1.5,
    particleColor: '#fff2be',
    particleCount: 90,
    particleMode: 'motes',
    isNight: false,
  },
  bamboo: {
    sunElevation: 38,
    sunAzimuth: 125,
    sunColor: '#E9F6D4',
    sunIntensity: 1.32,
    skyColor: '#88b8a8',
    groundColor: '#243422',
    hemiIntensity: 1.22,
    fogColor: '#9dc2b3',
    fogDensity: 0.0036,
    mountainFarColor: '#6f9b8d',
    mountainNearColor: '#2d5144',
    skirtGroundColor: '#567230',
    grassTint: '#64853d',
    gradeTint: '#f7fff4',
    gradeShadow: '#e4f0ec',
    turbidity: 6.0,
    rayleigh: 1.9,
    particleColor: '#a6dc82',
    particleCount: 120,
    particleMode: 'motes',
    isNight: false,
  },
  manor: {
    sunElevation: 33,
    sunAzimuth: 160,
    sunColor: '#FFE3BD',
    sunIntensity: 1.3,
    skyColor: '#9bb6d2',
    groundColor: '#363029',
    hemiIntensity: 1.15,
    fogColor: '#c3b8b0',
    fogDensity: 0.0022,
    mountainFarColor: '#8d9cb4',
    mountainNearColor: '#545b70',
    skirtGroundColor: '#5c6638',
    grassTint: '#6e8340',
    gradeTint: '#fff8ef',
    gradeShadow: '#ebeef8',
    turbidity: 5.5,
    rayleigh: 1.7,
    particleColor: '#ffb7cf',
    particleCount: 110,
    particleMode: 'blossom',
    isNight: false,
  },
  world: {
    sunElevation: 48,
    sunAzimuth: 138,
    sunColor: '#FFF4E1',
    sunIntensity: 1.36,
    skyColor: '#8bc1eb',
    groundColor: '#2e3820',
    hemiIntensity: 1.35,
    fogColor: '#8bc1eb',
    fogDensity: 0.0011,
    mountainFarColor: '#7ca8cc',
    mountainNearColor: '#48717a',
    skirtGroundColor: '#66762a',
    grassTint: '#6f8736',
    gradeTint: '#ffffff',
    gradeShadow: '#f2f6fc',
    turbidity: 3.8,
    rayleigh: 1.35,
    particleColor: '#fff6d6',
    particleCount: 64,
    particleMode: 'motes',
    isNight: false,
  },
  snow: {
    sunElevation: 35,
    sunAzimuth: 140,
    sunColor: '#EFF7FF',
    sunIntensity: 1.24,
    skyColor: '#b7cedc',
    groundColor: '#546672',
    hemiIntensity: 1.28,
    fogColor: '#cbdbe5',
    fogDensity: 0.0038,
    mountainFarColor: '#9eb6c7',
    mountainNearColor: '#678094',
    skirtGroundColor: '#9db1be',
    grassTint: '#91a8a2',
    gradeTint: '#f5fbff',
    gradeShadow: '#e3edf7',
    turbidity: 2.4,
    rayleigh: 1.1,
    particleColor: '#ffffff',
    particleCount: 220,
    particleMode: 'snow',
    isNight: false,
  },
  night_inn: {
    sunElevation: 16,
    sunAzimuth: 165,
    sunColor: '#8ba8e0',
    sunIntensity: 0.9,
    skyColor: '#253352',
    groundColor: '#1d1714',
    hemiIntensity: 0.95,
    fogColor: '#1d2638',
    fogDensity: 0.0034,
    mountainFarColor: '#222d44',
    mountainNearColor: '#161e2e',
    skirtGroundColor: '#2a3320',
    grassTint: '#415130',
    gradeTint: '#ffe3c4',
    gradeShadow: '#8ba0c8',
    turbidity: 9.0,
    rayleigh: 2.4,
    particleColor: '#ffd468',
    particleCount: 110,
    particleMode: 'firefly',
    isNight: true,
  },
  altar: {
    sunElevation: 18,
    sunAzimuth: 190,
    sunColor: '#ffaa78',
    sunIntensity: 0.98,
    skyColor: '#3b243f',
    groundColor: '#22161c',
    hemiIntensity: 0.9,
    fogColor: '#26182c',
    fogDensity: 0.0042,
    mountainFarColor: '#36213f',
    mountainNearColor: '#221329',
    skirtGroundColor: '#2e2420',
    grassTint: '#4a3d2e',
    gradeTint: '#ffe4cc',
    gradeShadow: '#937db2',
    turbidity: 10.0,
    rayleigh: 2.8,
    particleColor: '#ff7b3b',
    particleCount: 130,
    particleMode: 'embers',
    isNight: true,
  },
};

export function shadowResForQuality(
  q: GraphicsQuality,
  isMobile = false,
  highRefresh = false
): number {
  if (q === 'low') return 512;
  if (isMobile) {
    if (highRefresh) return q === 'medium' ? 768 : 1024;
    return q === 'medium' ? 1024 : 1536;
  }
  if (q === 'extreme' || q === 'high') return 2048;
  return 1024;
}

let sharedHaloTex: THREE.CanvasTexture | null = null;
function getSoftParticleTexture(): THREE.CanvasTexture {
  if (sharedHaloTex) return sharedHaloTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  sharedHaloTex = new THREE.CanvasTexture(c);
  sharedHaloTex.colorSpace = THREE.SRGBColorSpace;
  return sharedHaloTex;
}

function createInstancedParticleGeometry(): THREE.BufferGeometry {
  // Compact 2-triangle tumbling petal/snowflake/mote quad with proper UVs for radial alpha masking
  const geo = new THREE.BufferGeometry();
  const s = 0.085;
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-s, -s, 0, s, -s, 0, s, s, 0, -s, s, 0],
      3
    )
  );
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  return geo;
}

function createCloudDomeMesh(): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(1250, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.46);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.78, 0.42).normalize() },
      uSunColor: { value: new THREE.Color('#fff2d6') },
      uCloudColor: { value: new THREE.Color('#f4f7fc') },
      uOpacity: { value: 0.42 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uCloudColor;
      uniform float uOpacity;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        float y = max(0.04, vDir.y);
        vec2 skyUv = (vDir.xz / y) * 0.42 + vec2(uTime * 0.008, uTime * 0.004);
        float c1 = fbm(skyUv);
        float c2 = fbm(skyUv * 1.9 - vec2(uTime * 0.005, 0.0));
        float density = smoothstep(0.46, 0.78, c1 * 0.72 + c2 * 0.28);
        float horizonFade = smoothstep(0.05, 0.28, vDir.y);
        float sunAligned = pow(max(0.0, dot(normalize(vDir), uSunDir)), 8.0);
        vec3 col = mix(uCloudColor, uSunColor * 1.28, sunAligned * 0.65);
        float a = density * horizonFade * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'NextGenCloudDome';
  mesh.renderOrder = -1;
  return { mesh, mat };
}

function buildShanshuiHorizonRing(
  center: THREE.Vector3,
  radius: number,
  heightAmp: number,
  seedOffset: number,
  nearColor: string,
  farColor: string,
  fogColor: string
): THREE.Mesh {
  const segs = 96;
  const geo = new THREE.CylinderGeometry(radius, radius + 24, heightAmp, segs, 1, true);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0) {
      const ang = Math.atan2(pos.getZ(i), pos.getX(i));
      const ridge =
        Math.sin(ang * 3 + seedOffset) * 0.34 +
        Math.sin(ang * 7 - seedOffset * 1.4) * 0.25 +
        Math.cos(ang * 13 + seedOffset * 2.1) * 0.14 +
        0.55;
      pos.setY(i, Math.max(4, ridge * heightAmp) - heightAmp * 0.5);
    }
  }
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: true,
    uniforms: {
      uNearColor: { value: new THREE.Color(nearColor) },
      uFarColor: { value: new THREE.Color(farColor) },
      uFogColor: { value: new THREE.Color(fogColor) },
      uMix: { value: Math.min(1, seedOffset * 0.35) },
      uHeight: { value: heightAmp },
    },
    vertexShader: /* glsl */ `
      varying float vNormY;
      void main() {
        vNormY = uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uNearColor;
      uniform vec3 uFarColor;
      uniform vec3 uFogColor;
      uniform float uMix;
      varying float vNormY;
      void main() {
        vec3 base = mix(uNearColor, uFarColor, uMix);
        float mist = smoothstep(0.08, 0.72, vNormY);
        vec3 col = mix(uFogColor, base, mist);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(center.x, center.y + heightAmp * 0.28 - 10, center.z);
  mesh.name = `ShanshuiMountainRing_${Math.round(radius)}`;
  return mesh;
}

interface PointLightSpec {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  range: number;
  phase: number;
}

interface ParticleState {
  center: THREE.Vector3;
  span: number;
  pos: Float32Array;
  vel: Float32Array;
  rot: Float32Array;
  scale: Float32Array;
  count: number;
}

export class EnvironmentRig {
  private core: EngineCore;
  private post: PostProcessingPipeline;
  private root = new THREE.Group();
  private sky: Sky;
  private skyScene = new THREE.Scene();
  private iblDome: THREE.Mesh;
  private cloudDome: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial };
  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private pointLightsGroup = new THREE.Group();
  private horizonGroup = new THREE.Group();
  private godRaysGroup = new THREE.Group();
  private particleMesh: THREE.InstancedMesh | null = null;
  private particleState: ParticleState | null = null;
  private pDummy = new THREE.Object3D();

  private pointLightSpecs: PointLightSpec[] = [];
  private pointLightPool: THREE.PointLight[] = [];
  private flameHalosMesh: THREE.InstancedMesh | null = null;
  private lastSortPos = new THREE.Vector3(Infinity, 0, Infinity);
  private lastSceneMeta: Jyx2SceneMeta | null = null;
  private lastIsWorldMap = false;

  private sunDir = new THREE.Vector3(0.45, 0.75, 0.45).normalize();
  private sunOffset = new THREE.Vector3(24, 38, 22);
  private shadowHalfExtent = 24;
  private currentTheme: SceneTheme = 'village';
  private activePreset: ThemeAtmospherePreset = THEME_PRESETS.village;
  private overrides: SceneAtmosphereOverrides = {};
  private windStrength = 1.0;

  private snapRight = new THREE.Vector3();
  private snapUp = new THREE.Vector3();
  private snappedFocus = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private fallbackUp = new THREE.Vector3(0, 0, 1);

  constructor(core: EngineCore, post: PostProcessingPipeline) {
    this.core = core;
    this.post = post;
    this.root.name = 'NativeEnvironmentRig';
    this.core.scene.add(this.root);

    this.sky = new Sky();
    this.sky.scale.setScalar(1800);
    this.root.add(this.sky);

    this.cloudDome = createCloudDomeMesh();
    this.root.add(this.cloudDome.mesh);

    this.iblDome = new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uSkyTop: { value: new THREE.Color('#6ba6d9') },
          uSkyHorizon: { value: new THREE.Color('#b8d4e6') },
          uGround: { value: new THREE.Color('#2c311f') },
          uSunDir: { value: new THREE.Vector3(0.45, 0.75, 0.45).normalize() },
          uSunColor: { value: new THREE.Color('#FFEBC9') },
          uSunEnergy: { value: 4.2 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uSkyTop;
          uniform vec3 uSkyHorizon;
          uniform vec3 uGround;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform float uSunEnergy;
          varying vec3 vDir;
          void main() {
            float y = vDir.y;
            vec3 col = y >= 0.0
              ? mix(uSkyHorizon, uSkyTop, pow(max(0.0001, clamp(y, 0.0, 1.0)), 0.55))
              : mix(uSkyHorizon * 0.72, uGround, pow(max(0.0001, clamp(-y, 0.0, 1.0)), 0.5));
            float sunDisc = pow(max(0.0, dot(vDir, uSunDir)), 42.0);
            col += uSunColor * (sunDisc * uSunEnergy);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    this.skyScene.add(this.iblDome);

    this.hemiLight = new THREE.HemisphereLight('#363A42', '#0C0B09', 1.25);
    this.root.add(this.hemiLight);

    const initQ = core.getQuality();
    const initShadowRes = shadowResForQuality(
      initQ,
      core.isMobile(),
      core.getFrameRateMode() === 'high_refresh'
    );

    this.sunLight = new THREE.DirectionalLight('#FFEBC9', 1.35);
    this.sunLight.castShadow = initQ !== 'low';
    this.sunLight.shadow.mapSize.set(initShadowRes, initShadowRes);
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.024;
    this.sunLight.shadow.radius = 1.6;
    this.configureShadowFrustum(false);
    this.root.add(this.sunLight);
    this.root.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight('#DAE5FF', 0.6);
    this.fillLight.position.set(-28, 22, -24);
    this.root.add(this.fillLight);
    this.root.add(this.fillLight.target);

    this.root.add(this.pointLightsGroup);
    this.root.add(this.horizonGroup);
    this.root.add(this.godRaysGroup);
  }

  private configureShadowFrustum(isWorldMap: boolean): void {
    const d = isWorldMap ? 44 : 24;
    this.shadowHalfExtent = d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = isWorldMap ? 165 : 120;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = isWorldMap ? -0.00035 : -0.00025;
    this.sunLight.shadow.normalBias = isWorldMap ? 0.032 : 0.022;
    this.sunLight.shadow.camera.updateProjectionMatrix();
  }

  public getSunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  public getSkyColor(): THREE.Color {
    return new THREE.Color(this.activePreset.skyColor);
  }

  public getWindStrength(): number {
    return this.windStrength;
  }

  public getActivePreset(): ThemeAtmospherePreset {
    return this.activePreset;
  }

  public refreshQualityBudgets(focusPos?: THREE.Vector3): void {
    const q = this.core.getQuality();
    const res = shadowResForQuality(
      q,
      this.core.isMobile(),
      this.core.getFrameRateMode() === 'high_refresh'
    );
    this.setShadowQuality(res, q !== 'low');
    this.rebuildPointLights(this.lastSceneMeta, focusPos);
    const center = focusPos ?? new THREE.Vector3(this.lastIsWorldMap ? -240 : 0, 0, this.lastIsWorldMap ? 240 : 0);
    this.rebuildGodRays(center, this.lastSceneMeta, this.lastIsWorldMap);
    this.rebuildParticles(center, this.lastIsWorldMap ? 90 : 28, this.activePreset);
  }

  public applySceneAtmosphere(
    theme: SceneTheme,
    opts: {
      isWorldMap?: boolean;
      sceneMeta?: Jyx2SceneMeta | null;
      center?: THREE.Vector3;
      overrides?: SceneAtmosphereOverrides;
    } = {}
  ): void {
    const resolvedTheme = opts.overrides?.theme ?? theme;
    this.currentTheme = resolvedTheme;
    const preset = { ...THEME_PRESETS[resolvedTheme] };
    this.activePreset = preset;
    if (opts.overrides) this.overrides = { ...this.overrides, ...opts.overrides };

    const meta = opts.sceneMeta ?? this.lastSceneMeta;
    const isWorldMap = opts.isWorldMap ?? this.lastIsWorldMap;
    this.lastSceneMeta = meta;
    this.lastIsWorldMap = isWorldMap;

    const isNextGen =
      (this.overrides.visualStyle ?? this.core.getVisualStyle()) === 'nextgen_aa';
    this.configureShadowFrustum(Boolean(isWorldMap));

    const elev = this.overrides.sunElevation ?? preset.sunElevation;
    const azim = this.overrides.sunAzimuth ?? preset.sunAzimuth;
    const phi = THREE.MathUtils.degToRad(90 - elev);
    const theta = THREE.MathUtils.degToRad(azim);
    this.sunDir.setFromSphericalCoords(1, phi, theta).normalize();

    const dirLights = (meta?.lights || []).filter((l) => l.type === 'directional');
    const unityPrimary =
      dirLights.find((l) => l.castShadows === true) ?? dirLights[0];
    const unitySecondary = dirLights.find((l) => l !== unityPrimary);
    if (
      unityPrimary &&
      this.overrides.sunElevation === undefined &&
      this.overrides.sunAzimuth === undefined
    ) {
      const uVec = new THREE.Vector3(
        unityPrimary.direction.x,
        unityPrimary.direction.y,
        unityPrimary.direction.z
      );
      if (uVec.lengthSq() > 0.001) {
        uVec.normalize().negate();
        if (!preset.isNight && uVec.y < 0.22) uVec.y = 0.28;
        this.sunDir.copy(uVec.normalize());
      }
      this.sunLight.color.set(unityPrimary.color || preset.sunColor);
      this.sunLight.intensity = THREE.MathUtils.clamp(
        unityPrimary.intensity * (isNextGen ? 1.15 : 1.0),
        0.65,
        1.75
      );
    } else {
      this.sunLight.color.set(preset.sunColor);
      this.sunLight.intensity = preset.sunIntensity;
    }

    if (unitySecondary) {
      const sVec = new THREE.Vector3(
        unitySecondary.direction.x,
        unitySecondary.direction.y,
        unitySecondary.direction.z
      );
      if (sVec.lengthSq() > 0.001) {
        sVec.normalize().negate().multiplyScalar(42);
        this.fillLight.position.copy(sVec);
      }
      this.fillLight.color.set(unitySecondary.color || '#DAE5FF');
      this.fillLight.intensity = THREE.MathUtils.clamp(unitySecondary.intensity, 0.15, 0.75);
    } else {
      this.fillLight.position.set(-28, 22, -24);
      this.fillLight.color.set(preset.skyColor);
      this.fillLight.intensity = preset.isNight ? 0.14 : 0.22;
    }

    this.sunOffset.copy(this.sunDir).multiplyScalar(56);
    this.sunLight.position.copy(this.sunOffset);

    if (meta?.ambient) {
      const eq = new THREE.Color(meta.ambient.equator || meta.ambient.sky || '#1D2022');
      const skyC = new THREE.Color(meta.ambient.sky || '#363A42').lerp(eq, 0.35);
      const groundC = new THREE.Color(meta.ambient.ground || '#0C0B09').lerp(eq, 0.45);
      this.hemiLight.color.copy(skyC);
      this.hemiLight.groundColor.copy(groundC);
      this.hemiLight.intensity = isWorldMap
        ? 1.55
        : preset.isNight
          ? 0.95
          : isNextGen
            ? 1.45
            : 1.7;
    } else {
      this.hemiLight.color.set(preset.skyColor);
      this.hemiLight.groundColor.set(preset.groundColor);
      this.hemiLight.intensity = preset.hemiIntensity;
    }

    if (meta?.skybox?.baseUrl) {
      this.core.scene.background = loadSkyboxCubemap(meta.skybox.baseUrl);
      this.sky.visible = false;
    } else if (meta && !isWorldMap && (preset.isNight || (meta.lights?.some((l) => l.type === 'point') ?? false))) {
      // Indoor dungeons / crypts (like 83_shengtang) without a skybox use calm deep slate outside walls
      this.sky.visible = false;
      this.core.scene.background = new THREE.Color('#131722');
    } else {
      this.sky.visible = true;
      const skyUniforms = this.sky.material.uniforms;
      skyUniforms['turbidity'].value = preset.turbidity;
      skyUniforms['rayleigh'].value = preset.rayleigh;
      skyUniforms['mieCoefficient'].value = 0.0025;
      skyUniforms['mieDirectionalG'].value = 0.76;
      skyUniforms['sunPosition'].value.copy(this.sunDir);
      this.core.scene.background = new THREE.Color(preset.skyColor);
    }

    // Cloud dome active on outdoor sky scenes in Next-Gen AA
    const showClouds =
      isNextGen &&
      !preset.isNight &&
      (Boolean(meta?.skybox?.baseUrl) || !meta);
    this.cloudDome.mesh.visible = showClouds;
    this.cloudDome.mat.uniforms.uSunDir.value.copy(this.sunDir);
    this.cloudDome.mat.uniforms.uSunColor.value.copy(this.sunLight.color);
    this.cloudDome.mat.uniforms.uOpacity.value = isWorldMap ? 0.34 : 0.42;

    // HDR PMREM IBL Dome (enabled both day and night in Next-Gen AA!)
    const domeMat = this.iblDome.material as THREE.ShaderMaterial;
    domeMat.uniforms.uSkyTop.value.set(preset.skyColor);
    domeMat.uniforms.uSkyHorizon.value.set(preset.fogColor).lerp(new THREE.Color(preset.skyColor), 0.5);
    domeMat.uniforms.uGround.value.set(preset.groundColor);
    domeMat.uniforms.uSunDir.value.copy(this.sunDir);
    domeMat.uniforms.uSunColor.value.copy(this.sunLight.color);
    domeMat.uniforms.uSunEnergy.value = preset.isNight ? 0.9 : 5.2;

    if (isNextGen) {
      const envTarget = this.core.pmrem.fromScene(this.skyScene, 0.035);
      this.core.setEnvironmentTarget(envTarget);
      const iblDefault =
        resolvedTheme === 'snow'
          ? 0.85
          : preset.isNight
            ? 0.48
            : isWorldMap
              ? 0.62
              : 0.72;
      this.core.scene.environmentIntensity = this.overrides.iblIntensity ?? iblDefault;
    } else if (preset.isNight) {
      const envTarget = this.core.pmrem.fromScene(this.skyScene, 0.04);
      this.core.setEnvironmentTarget(envTarget);
      this.core.scene.environmentIntensity = 0.14;
    } else {
      this.core.setEnvironmentTarget(null);
      this.core.scene.environmentIntensity = 0.0;
    }

    // Fog & atmospheric depth
    if (this.overrides.fogDensity !== undefined) {
      this.core.scene.fog =
        this.overrides.fogDensity > 0.00005
          ? new THREE.FogExp2(new THREE.Color(preset.fogColor).getHex(), this.overrides.fogDensity)
          : null;
    } else if (meta?.fog?.enabled) {
      const fogCol = new THREE.Color(meta.fog.color || preset.fogColor).getHex();
      this.core.scene.fog =
        meta.fog.end > meta.fog.start
          ? new THREE.Fog(fogCol, Math.max(25, meta.fog.start), Math.max(120, meta.fog.end))
          : new THREE.FogExp2(fogCol, Math.min(0.003, meta.fog.density || 0.0015));
    } else if (isWorldMap) {
      this.core.scene.fog = new THREE.Fog('#8bc1eb', 165, 480);
    } else if (!meta) {
      this.core.scene.fog = new THREE.Fog(preset.fogColor, 65, 220);
    } else if (isNextGen) {
      // Subtle atmospheric perspective on large outdoor/altar GLB scenes without obscuring foreground
      this.core.scene.fog = new THREE.FogExp2(
        new THREE.Color(preset.fogColor).getHex(),
        preset.isNight ? 0.0065 : 0.0022
      );
    } else {
      this.core.scene.fog = null;
    }

    this.core.setExposure(this.overrides.exposure ?? (preset.isNight ? 1.02 : 1.04));
    this.post.setDefaultBloomStrength(
      isNextGen ? (preset.isNight ? 0.34 : 0.22) : preset.isNight ? 0.22 : 0.12
    );
    this.post.setBloomStrength(this.overrides.bloomStrength);
    this.post.setColorGrade({
      tint: preset.gradeTint,
      shadowTint: preset.gradeShadow,
      contrast: isNextGen ? (isWorldMap ? 1.05 : 1.07) : 1.03,
      saturation: isNextGen ? (isWorldMap ? 1.08 : 1.09) : isWorldMap ? 1.05 : 1.04,
      vignette: preset.isNight ? 0.2 : isWorldMap ? 0.04 : 0.07,
    });
    this.windStrength = this.overrides.windStrength ?? 1.0;

    const center =
      opts.center ?? new THREE.Vector3(isWorldMap ? -240 : 0, 0, isWorldMap ? 240 : 0);

    this.rebuildPointLights(meta, center);
    if (!meta) {
      this.rebuildHorizon(center, isWorldMap ? 680 : 190, preset);
    } else {
      this.clearHorizon();
    }
    this.rebuildGodRays(center, meta, isWorldMap);
    this.rebuildParticles(center, isWorldMap ? 90 : 28, preset);
  }

  public setOverrides(overrides: SceneAtmosphereOverrides, center?: THREE.Vector3): void {
    this.overrides = { ...overrides };
    this.applySceneAtmosphere(overrides.theme ?? this.currentTheme, {
      center,
      overrides: this.overrides,
    });
  }

  public followFocusPoint(pos: THREE.Vector3): void {
    const res = Math.max(512, this.sunLight.shadow.mapSize.x);
    const texelSize = (this.shadowHalfExtent * 2) / res;

    const upRef = Math.abs(this.sunDir.y) > 0.98 ? this.fallbackUp : this.worldUp;
    this.snapRight.crossVectors(upRef, this.sunDir).normalize();
    this.snapUp.crossVectors(this.sunDir, this.snapRight).normalize();

    const u = Math.round(pos.dot(this.snapRight) / texelSize) * texelSize;
    const v = Math.round(pos.dot(this.snapUp) / texelSize) * texelSize;
    const w = pos.dot(this.sunDir);

    this.snappedFocus
      .set(0, 0, 0)
      .addScaledVector(this.snapRight, u)
      .addScaledVector(this.snapUp, v)
      .addScaledVector(this.sunDir, w);

    this.sunLight.target.position.copy(this.snappedFocus);
    this.sunLight.position.copy(this.snappedFocus).add(this.sunOffset);
    this.sunLight.target.updateMatrixWorld();

    this.fillLight.target.position.copy(pos);
    this.fillLight.target.updateMatrixWorld();

    this.cloudDome.mesh.position.set(pos.x, 0, pos.z);
  }

  public setShadowQuality(shadowRes: number, enabled: boolean): void {
    this.sunLight.castShadow = enabled;
    if (this.sunLight.shadow.mapSize.x !== shadowRes) {
      this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  private getMaxActivePointLights(): number {
    if (this.core.getQuality() === 'low') return 2;
    if (this.core.isMobile()) {
      return this.core.getFrameRateMode() === 'high_refresh' ? 2 : 4;
    }
    return 6;
  }

  private rebuildPointLights(meta?: Jyx2SceneMeta | null, focusPos?: THREE.Vector3): void {
    while (this.pointLightsGroup.children.length > 0) {
      this.pointLightsGroup.remove(this.pointLightsGroup.children[0]);
    }
    if (this.flameHalosMesh) {
      this.flameHalosMesh.geometry.dispose();
      (this.flameHalosMesh.material as THREE.Material).dispose();
      this.flameHalosMesh = null;
    }
    this.pointLightPool = [];
    this.pointLightSpecs = [];
    this.lastSortPos.set(Infinity, 0, Infinity);

    if (!meta?.lights) return;
    for (let i = 0; i < meta.lights.length; i++) {
      const l = meta.lights[i];
      if (l.type !== 'point') continue;
      this.pointLightSpecs.push({
        pos: new THREE.Vector3(l.position.x, l.position.y, l.position.z),
        color: new THREE.Color(l.color || '#ffae66'),
        intensity: Math.min(4.8, l.intensity * 1.25),
        range: Math.max(5.5, l.range * 1.9),
        phase: i * 1.37,
      });
    }
    if (this.pointLightSpecs.length === 0) return;

    const poolSize = Math.min(this.getMaxActivePointLights(), this.pointLightSpecs.length);
    for (let i = 0; i < poolSize; i++) {
      const pl = new THREE.PointLight('#ffae66', 0, 8, 1.5);
      this.pointLightsGroup.add(pl);
      this.pointLightPool.push(pl);
    }

    // Batched HDR torch/lantern halos at EVERY point light (even when culled from dynamic shading)
    if (this.core.getVisualStyle() === 'nextgen_aa') {
      const p1 = new THREE.PlaneGeometry(0.84, 0.84);
      const p2 = new THREE.PlaneGeometry(0.84, 0.84);
      p2.rotateY(Math.PI / 2);
      const p3 = new THREE.PlaneGeometry(0.72, 0.72);
      p3.rotateX(Math.PI / 2);
      const haloGeo = mergeGeometries([p1, p2, p3], false) ?? new THREE.PlaneGeometry(0.84, 0.84);
      p1.dispose();
      p2.dispose();
      p3.dispose();

      const haloMat = new THREE.MeshBasicMaterial({
        map: getSoftParticleTexture(),
        color: new THREE.Color(2.2, 1.45, 0.72),
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const halos = new THREE.InstancedMesh(haloGeo, haloMat, this.pointLightSpecs.length);
      halos.name = 'BatchedPointLightHalos';
      const dummy = new THREE.Object3D();
      for (let i = 0; i < this.pointLightSpecs.length; i++) {
        dummy.position.copy(this.pointLightSpecs[i].pos);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.updateMatrix();
        halos.setMatrixAt(i, dummy.matrix);
        halos.setColorAt(i, this.pointLightSpecs[i].color);
      }
      halos.instanceMatrix.needsUpdate = true;
      if (halos.instanceColor) halos.instanceColor.needsUpdate = true;
      this.flameHalosMesh = halos;
      this.pointLightsGroup.add(halos);
    }

    if (focusPos) {
      this.updatePointLights(focusPos, 0);
    } else {
      this.updatePointLights(new THREE.Vector3(), 0);
    }
  }

  public updatePointLights(focusPos: THREE.Vector3, elapsed: number): void {
    if (this.pointLightSpecs.length === 0 || this.pointLightPool.length === 0) return;

    if (this.lastSortPos.distanceToSquared(focusPos) > 0.25) {
      this.lastSortPos.copy(focusPos);
      this.pointLightSpecs.sort(
        (a, b) => a.pos.distanceToSquared(focusPos) - b.pos.distanceToSquared(focusPos)
      );
      for (let i = 0; i < this.pointLightPool.length; i++) {
        const spec = this.pointLightSpecs[i];
        const pl = this.pointLightPool[i];
        pl.position.copy(spec.pos);
        pl.color.copy(spec.color);
        pl.distance = spec.range;
      }
    }

    for (let i = 0; i < this.pointLightPool.length; i++) {
      const spec = this.pointLightSpecs[i];
      const pl = this.pointLightPool[i];
      const flicker =
        1.0 +
        0.055 * Math.sin(elapsed * 6.5 + spec.phase) +
        0.03 * Math.cos(elapsed * 11.2 + spec.phase * 1.7);
      pl.intensity = spec.intensity * flicker;
    }
  }

  private clearGodRays(): void {
    while (this.godRaysGroup.children.length > 0) {
      const c = this.godRaysGroup.children[0] as THREE.Mesh;
      this.godRaysGroup.remove(c);
      c.geometry.dispose();
      (c.material as THREE.Material).dispose();
    }
  }

  private rebuildGodRays(
    center: THREE.Vector3,
    meta: Jyx2SceneMeta | null,
    isWorldMap: boolean
  ): void {
    this.clearGodRays();
    const isNextGen =
      (this.overrides.visualStyle ?? this.core.getVisualStyle()) === 'nextgen_aa';
    const enabled =
      this.overrides.godRaysEnabled ??
      (isNextGen &&
        !isWorldMap &&
        this.currentTheme !== 'snow' &&
        this.currentTheme !== 'altar' &&
        this.core.getQuality() !== 'low' &&
        this.core.getQuality() !== 'medium' &&
        this.core.getFrameRateMode() !== 'high_refresh');
    if (!enabled) return;

    const rayCount = this.activePreset.isNight ? 2 : 3;
    const shaftGeo = new THREE.PlaneGeometry(5.2, 16);
    const sunColor = new THREE.Color(this.activePreset.sunColor);
    const beamDir = this.sunDir.clone().negate().normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), beamDir);

    const span = meta?.bounds
      ? Math.min(18, Math.max(8, (meta.bounds.max.x - meta.bounds.min.x) * 0.22))
      : 10;

    for (let i = 0; i < rayCount; i++) {
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: {
          uColor: { value: sunColor },
          uTime: { value: 0 },
          uSeed: { value: i * 1.7 },
          uFloorY: { value: center.y + 0.6 },
          uOpacity: { value: this.activePreset.isNight ? 0.045 : 0.055 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vFacing;
          varying float vWorldY;
          void main() {
            vUv = uv;
            vec3 n = normalize(normalMatrix * normal);
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldY = wp.y;
            vec4 mv = viewMatrix * wp;
            vec3 v = normalize(-mv.xyz);
            vFacing = abs(dot(n, v));
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uSeed;
          uniform float uFloorY;
          uniform float uOpacity;
          varying vec2 vUv;
          varying float vFacing;
          varying float vWorldY;
          void main() {
            float xEdge = pow(smoothstep(0.0, 0.48, vUv.x) * smoothstep(1.0, 0.52, vUv.x), 1.4);
            float yFade = smoothstep(0.0, 0.42, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
            float groundFade = smoothstep(uFloorY, uFloorY + 3.2, vWorldY);
            float shimmer = 0.85 + 0.15 * sin(uTime * 0.45 + uSeed + vUv.x * 2.5);
            float a = xEdge * yFade * groundFade * vFacing * shimmer * uOpacity;
            if (a < 0.004) discard;
            gl_FragColor = vec4(uColor, a);
          }
        `,
      });
      const shaft = new THREE.Mesh(shaftGeo.clone(), mat);
      const ang = (i / rayCount) * Math.PI * 2 + 0.4;
      shaft.position.set(
        center.x + Math.cos(ang) * span * 0.55,
        center.y + 11.2,
        center.z + Math.sin(ang) * span * 0.55
      );
      shaft.quaternion.copy(q);
      shaft.rotateY(ang * 0.5);
      shaft.name = `GodRayShaft_${i}`;
      shaft.renderOrder = 7;
      this.godRaysGroup.add(shaft);
    }
    shaftGeo.dispose();
  }

  private clearHorizon(): void {
    while (this.horizonGroup.children.length > 0) {
      const c = this.horizonGroup.children[0] as THREE.Mesh;
      this.horizonGroup.remove(c);
      c.geometry.dispose();
      (c.material as THREE.Material).dispose();
    }
  }

  private rebuildHorizon(
    center: THREE.Vector3,
    baseRadius: number,
    preset: ThemeAtmospherePreset
  ): void {
    this.clearHorizon();
    const r1 = buildShanshuiHorizonRing(
      center,
      baseRadius,
      baseRadius * 0.24,
      0.5,
      preset.mountainNearColor,
      preset.mountainFarColor,
      preset.fogColor
    );
    const r2 = buildShanshuiHorizonRing(
      center,
      baseRadius * 1.55,
      baseRadius * 0.36,
      2.3,
      preset.mountainNearColor,
      preset.mountainFarColor,
      preset.fogColor
    );
    this.horizonGroup.add(r1, r2);
  }

  private rebuildParticles(
    center: THREE.Vector3,
    span: number,
    preset: ThemeAtmospherePreset
  ): void {
    if (this.particleMesh) {
      this.root.remove(this.particleMesh);
      this.particleMesh.geometry.dispose();
      (this.particleMesh.material as THREE.Material).dispose();
      this.particleMesh = null;
      this.particleState = null;
    }

    const isNextGen =
      (this.overrides.visualStyle ?? this.core.getVisualStyle()) === 'nextgen_aa';
    if (!isNextGen && preset.particleMode === 'motes') {
      return;
    }

    const baseCount = preset.particleMode === 'blossom' ? 56 : preset.particleCount;
    const mult =
      this.core.getQuality() === 'low'
        ? 0.3
        : this.core.isMobile()
          ? this.core.getFrameRateMode() === 'high_refresh'
            ? 0.45
            : 0.65
          : 1.0;
    const count = Math.max(12, Math.floor(baseCount * mult));
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const rot = new Float32Array(count * 3);
    const scale = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      pos[i * 3] = center.x + (Math.random() - 0.5) * span * 2;
      pos[i * 3 + 1] = center.y + Math.random() * 14 + 0.5;
      pos[i * 3 + 2] = center.z + (Math.random() - 0.5) * span * 2;
      vel[i * 3] = (Math.random() - 0.5) * 0.42;
      vel[i * 3 + 1] =
        preset.particleMode === 'embers'
          ? 0.45 + Math.random() * 0.65
          : preset.particleMode === 'snow'
            ? -(0.65 + Math.random() * 0.85)
            : preset.particleMode === 'motes'
              ? (Math.random() - 0.45) * 0.16
              : -(0.2 + Math.random() * 0.28);
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.42;
      rot[i * 3] = Math.random() * Math.PI * 2;
      rot[i * 3 + 1] = Math.random() * Math.PI * 2;
      rot[i * 3 + 2] = Math.random() * Math.PI * 2;
      scale[i] = 0.65 + Math.random() * 0.75;
    }

    const geo = createInstancedParticleGeometry();
    const isAdditive =
      preset.particleMode === 'firefly' ||
      preset.particleMode === 'embers' ||
      preset.particleMode === 'motes';
    const col = new THREE.Color(preset.particleColor);
    if (isAdditive) col.multiplyScalar(1.45);
    const mat = new THREE.MeshBasicMaterial({
      map: getSoftParticleTexture(),
      color: col,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.02,
      opacity: preset.isNight ? 0.85 : preset.particleMode === 'motes' ? 0.42 : 0.74,
      blending: isAdditive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    });

    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.name = 'InstancedAtmosphereParticles';
    inst.frustumCulled = false;
    this.particleMesh = inst;
    this.particleState = { center: center.clone(), span, pos, vel, rot, scale, count };
    this.root.add(inst);
    this.syncParticleMatrices();
  }

  private syncParticleMatrices(): void {
    if (!this.particleMesh || !this.particleState) return;
    const { pos, rot, scale, count } = this.particleState;
    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      this.pDummy.position.set(pos[ix], pos[ix + 1], pos[ix + 2]);
      this.pDummy.rotation.set(rot[ix], rot[ix + 1], rot[ix + 2]);
      this.pDummy.scale.setScalar(scale[i]);
      this.pDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.pDummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
  }

  public update(dt: number, elapsed: number): void {
    if (this.cloudDome.mesh.visible) {
      this.cloudDome.mat.uniforms.uTime.value = elapsed;
    }
    for (const c of this.godRaysGroup.children) {
      const mat = (c as THREE.Mesh).material as THREE.ShaderMaterial;
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = elapsed;
    }

    if (!this.particleMesh || !this.particleState) return;
    const { center, span, pos, vel, rot, count } = this.particleState;
    const isUp = this.activePreset.particleMode === 'embers';
    const isFloat = this.activePreset.particleMode === 'motes';

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      pos[ix] += (vel[ix] + Math.sin(elapsed * 0.9 + i) * 0.16 * this.windStrength) * dt;
      pos[ix + 1] += vel[ix + 1] * dt;
      pos[ix + 2] += (vel[ix + 2] + Math.cos(elapsed * 0.75 + i) * 0.16) * dt;
      rot[ix] += 1.4 * dt;
      rot[ix + 1] += 1.1 * dt;

      if ((isUp || isFloat) && pos[ix + 1] > center.y + 15) {
        pos[ix + 1] = center.y + 0.4;
      } else if (!isUp && pos[ix + 1] < center.y + 0.1) {
        pos[ix + 1] = center.y + 14.5;
        pos[ix] = center.x + (Math.random() - 0.5) * span * 2;
        pos[ix + 2] = center.z + (Math.random() - 0.5) * span * 2;
      }
    }
    this.syncParticleMatrices();
  }

  public dispose(): void {
    this.core.scene.remove(this.root);
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.cloudDome.mesh.geometry.dispose();
    this.cloudDome.mat.dispose();
    this.iblDome.geometry.dispose();
    (this.iblDome.material as THREE.Material).dispose();
    this.clearGodRays();
    this.clearHorizon();
    if (this.flameHalosMesh) {
      this.flameHalosMesh.geometry.dispose();
      (this.flameHalosMesh.material as THREE.Material).dispose();
    }
    if (this.particleMesh) {
      this.particleMesh.geometry.dispose();
      (this.particleMesh.material as THREE.Material).dispose();
    }
  }
}
